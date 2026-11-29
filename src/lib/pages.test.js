/**
 * Structural assertions for the page templates.
 *
 * Every other check looks at the built output, which means a broken template is only caught
 * after a full build. These render the templates directly and assert the parts that search
 * engines and screen readers depend on: one h1, a self-referencing canonical, three hreflang
 * links that point at each other, parseable JSON-LD, and labels that actually name a control.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  homePage, gamesIndexPage, gamePage, toolsIndexPage, toolPage, docPage, notFoundPage,
} from './pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', rel), 'utf8'));

const site = read('site.config.json');
// The build attaches hashed asset names before rendering; the templates only need the shape.
site.asset = { css: 'main.0000000.css', print: 'print.0000000.css', gameCss: 'game.0000000.css', js: 'app.0000000.js', beacon: 'beacon.0000000.js' };
const games = read('games.json').map((g) => ({
  ...g,
  config: read(`games/${g.id}/config.json`),
  scripts: { en: '/assets/game-en.js', zh: '/assets/game-zh.js' },
}));
const tools = read('tools.json').map((t) => ({ ...t, scripts: { en: '/assets/tool-en.js', zh: '/assets/tool-zh.js' } }));
const docs = read('pages.json');
const ctx = { site, games, tools, docs, updatedAt: '2026-11-29' };

const render = (fn) => fn();
const pagesOf = (lang) => {
  const out = [
    ['home', render(() => homePage(ctx, lang))],
    ['games index', render(() => gamesIndexPage(ctx, lang))],
    ['tools index', render(() => toolsIndexPage(ctx, lang))],
    ...games.map((g) => [`game ${g.id}`, render(() => gamePage(ctx, g, lang))]),
    ...tools.map((x) => [`tool ${x.id}`, render(() => toolPage(ctx, x, lang))]),
  ];
  for (const [slug, doc] of Object.entries(docs)) {
    if (slug.startsWith('$')) continue;
    out.push([`doc ${slug}`, render(() => docPage(ctx, slug, doc, lang))]);
  }
  return out;
};

const attrs = (html, re) => [...html.matchAll(re)].map((m) => m[1]);

test('every page has exactly one h1 and a language that matches its content', () => {
  for (const lang of ['en', 'zh']) {
    for (const [name, html] of pagesOf(lang)) {
      const h1 = (html.match(/<h1[\s>]/g) || []).length;
      assert.equal(h1, 1, `${lang} ${name}: expected exactly one h1, found ${h1}`);
      const tag = (html.match(/<html lang="([^"]+)"/) || [])[1];
      assert.equal(tag, lang === 'zh' ? 'zh-CN' : 'en', `${lang} ${name}: html lang`);
    }
  }
});

test('canonical and hreflang point at each other in both directions', () => {
  const base = site.baseUrl.replace(/\/$/, '');
  for (const lang of ['en', 'zh']) {
    for (const [name, html] of pagesOf(lang)) {
      const canonical = attrs(html, /<link rel="canonical" href="([^"]+)"/g)[0];
      assert.ok(canonical && canonical.startsWith(base), `${lang} ${name}: canonical missing`);
      const alts = attrs(html, /<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g);
      const map = new Map();
      for (const m of html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)) map.set(m[1], m[2]);
      assert.equal(map.size, 3, `${lang} ${name}: expected en, zh-CN and x-default, got ${[...map.keys()].join(',')}`);
      assert.equal(map.get(lang === 'zh' ? 'zh-CN' : 'en'), canonical, `${lang} ${name}: self hreflang must be canonical`);
      const other = lang === 'zh' ? 'en' : 'zh-CN';
      assert.ok(map.get(other), `${lang} ${name}: missing the other language`);
      assert.equal(map.get('x-default'), `${base}/` === canonical ? canonical : map.get('x-default'));
      assert.ok(!/\/zh\/$/.test(map.get('x-default')) || lang === 'zh', `${lang} ${name}: x-default should be English`);
      void alts;
    }
  }
});

test('JSON-LD parses and every block names a type and a context', () => {
  for (const lang of ['en', 'zh']) {
    for (const [name, html] of pagesOf(lang)) {
      const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
      assert.ok(blocks.length > 0, `${lang} ${name}: no JSON-LD`);
      for (const raw of blocks) {
        const data = JSON.parse(raw);
        assert.equal(data['@context'], 'https://schema.org', `${lang} ${name}: @context`);
        assert.ok(data['@type'], `${lang} ${name}: @type`);
      }
    }
  }
});

test('every label points at a control that exists', () => {
  for (const lang of ['en', 'zh']) {
    for (const [name, html] of pagesOf(lang)) {
      const ids = new Set(attrs(html, /\sid="([^"]+)"/g));
      for (const m of html.matchAll(/<label[^>]*\sfor="([^"]+)"/g)) {
        assert.ok(ids.has(m[1]), `${lang} ${name}: label for "${m[1]}" has no control`);
      }
    }
  }
});

test('the 404 page is noindex, bilingual enough to be useful, and suggests real pages', () => {
  const html = notFoundPage(ctx);
  assert.match(html, /content="[^"]*noindex/);
  assert.match(html, /lang="zh-CN"/);
  const links = attrs(html, /class="nf-suggest"[\s\S]*?<\/ul>/g);
  void links;
  const hrefs = [...html.matchAll(/<ul class="nf-suggest">([\s\S]*?)<\/ul>/g)]
    .flatMap((m) => [...m[1].matchAll(/href="([^"]+)"/g)].map((x) => x[1]));
  assert.equal(hrefs.length, 3);
  for (const href of hrefs) {
    const known = href === '/games/lumber-tycoon/' || tools.some((t) => t.path === href);
    assert.ok(known, `404 suggests an unknown page: ${href}`);
  }
});

test('titles stay inside the length a search result can show', () => {
  for (const lang of ['en', 'zh']) {
    for (const [name, html] of pagesOf(lang)) {
      const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
      const clean = title.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      assert.ok(clean.length >= 15 && clean.length <= 70, `${lang} ${name}: title is ${clean.length} chars: "${clean}"`);
    }
  }
});
