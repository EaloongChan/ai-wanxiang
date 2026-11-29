import { convert } from './core.js';
import { bindCopy, fillText, mountShareCard, showError, setText, trackTool } from '../shared-ui.js';
import { readParams, writeParams } from '../url-state.js';
import { saveCard } from '../share-card.js';

const SCHEMA = { q: { type: 'text', maxLength: 200, fallback: '' } };
const MAX_LINES = 20;

const input = document.getElementById('steamInput');
const result = document.getElementById('toolResult');

// The batch table lives in the result area but is created here: the shell stays a single
// markup shape for one conversion, and a list of twenty is an addition, not a variant.
let batch = document.getElementById('resBatch');
if (result && !batch) {
  batch = document.createElement('div');
  batch.id = 'resBatch';
  batch.hidden = true;
  result.insertBefore(batch, result.firstChild);
}

function single(text) {
  result.classList.remove('is-batch');
  if (batch) { batch.hidden = true; batch.innerHTML = ''; }
  const r = convert(text);
  showError(document.getElementById('toolError'), r.code ? STR[r.code] || r.code : '', r.code ? 'steamInput' : null);
  if (!r.ok) {
    result.hidden = true;
    if (r.code) trackTool('tool_error', { code: r.code });
    return;
  }
  result.hidden = false;
  trackTool('tool_use');
  setText(document.getElementById('resAccount'), r.accountId);
  setText(document.getElementById('resId64'), r.id64);
  setText(document.getElementById('resId3'), r.id3);
  setText(document.getElementById('resId2'), r.id2);
  setText(document.getElementById('resUrl'), r.url);
  setText(document.getElementById('resMeta'), fillText(STR['tu.steam.meta'], { via: r.via }));
}

function render() {
  const lines = [...new Set(input.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))].slice(0, MAX_LINES);
  writeParams({ q: lines[0] || '' }, SCHEMA);

  if (lines.length <= 1) {
    single(lines[0] || '');
    return;
  }

  // Batch: one row per pasted line, failures shown in place so the reader can see which
  // of twenty IDs was the bad one.
  const rows = lines.map((line) => ({ line, r: convert(line) }));
  const ok = rows.filter((x) => x.r.ok).length;
  trackTool(ok ? 'tool_use' : 'tool_error', ok ? {} : { code: 'batch' });
  result.hidden = false;
  result.classList.add('is-batch');
  batch.hidden = false;
  batch.innerHTML = `<h2 class="result-sub">${fillText(STR['tu.steam.batch'], { n: rows.length, ok })}</h2>
<table class="result-table"><thead><tr><th scope="col">${STR['tu.steam.colInput']}</th><th scope="col">${STR['tu.steam.colAccount']}</th><th scope="col">${STR['tu.steam.col64']}</th></tr></thead>
<tbody>${rows.map(({ line, r }) => (r.ok
    ? `<tr><td>${line}</td><td>${r.accountId}</td><td>${r.id64}</td></tr>`
    : `<tr class="is-bad"><td>${line}</td><td colspan="2">${STR[r.code] || STR['err.steamNotId']}</td></tr>`)).join('')}</tbody></table>`;
  showError(document.getElementById('toolError'), '', 'steamInput');
}

if (input && result) {
  const fromLink = readParams(SCHEMA);
  if (fromLink.q) input.value = fromLink.q;
  input.addEventListener('input', render);
  document.getElementById('toolForm').addEventListener('submit', (e) => { e.preventDefault(); render(); });
  bindCopy(result);
  const textOf = (id) => (document.getElementById(id) || {}).textContent || '';
  mountShareCard(result, () => ({
    title: textOf('resId64'),
    subtitle: `Account ${textOf('resAccount')}`,
    rows: [['SteamID64', textOf('resId64')], ['SteamID3', textOf('resId3')], ['SteamID', textOf('resId2')], ['Profile', textOf('resUrl')]],
    footer: 'Steam ID converter · ealoongchan.top',
    accent: '#3fd6c5',
  }), saveCard, 'steam-id.png');
  render();
}
