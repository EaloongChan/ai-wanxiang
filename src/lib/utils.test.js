import test from 'node:test';
import assert from 'node:assert/strict';
import { esc, fmtDuration, fmtInt, fmtPct, hostOf, jsonEmbed, metaExcerpt } from './utils.mjs';

test('esc neutralises every character that can end an attribute or a tag', () => {
  assert.equal(esc(`<a href="x" & 'y'>`), '&lt;a href=&quot;x&quot; &amp; &#39;y&#39;&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc(0), '0');
});

test('jsonEmbed cannot close the script tag or break the line', () => {
  const out = jsonEmbed({ a: '</script>', b: 'line\u2028break' });
  assert.ok(!out.includes('</script>'), 'a closing tag must be escaped');
  assert.ok(!out.includes('\u2028'), 'a line separator must be escaped');
  assert.equal(JSON.parse(out.replace(/\\u003c/g, '<').replace(/\\u003e/g, '>')).a, '</script>');
});

test('metaExcerpt cuts at a sentence, then at a space, and never exceeds the budget by much', () => {
  assert.equal(metaExcerpt('Short one.'), 'Short one.');
  const long = 'A sentence that ends. ' + 'Then a long tail without a full stop that keeps going and going and going.';
  const cut = metaExcerpt(long, 40);
  assert.ok(cut.length <= 41, cut);
  assert.ok(cut.endsWith('.') || cut.endsWith('…'), cut);
  // No sentence boundary in range: cut on a word, not mid-word.
  const words = metaExcerpt('word '.repeat(40), 50);
  assert.ok(!/\swor$/.test(words), words);
});

test('numbers and durations read the way a person says them', () => {
  assert.equal(fmtInt(1234.6), '1,235');
  assert.equal(fmtInt('nonsense'), '0');
  assert.equal(fmtDuration(1), '1 second');
  assert.equal(fmtDuration(45), '45 seconds');
  assert.equal(fmtDuration(60), '1 minute');
  assert.equal(fmtDuration(3600), '1 hour');
  assert.equal(fmtDuration(7200), '2 hours');
});

test('hostOf drops the scheme and the path', () => {
  assert.equal(hostOf('https://www.example.com/a/b'), 'www.example.com');
  assert.equal(hostOf(''), '');
});

test('fmtPct keeps the digits it is asked for', () => {
  assert.equal(fmtPct(0.5), '50%');
  assert.equal(fmtPct(0.1234, 1), '12.3%');
});
