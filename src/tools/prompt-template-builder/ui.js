import { blankLabel, extractVars, fillVars } from './core.js';
import { copyOn, fillText, showError, str, trackTool } from '../shared-ui.js';

const S = str;

const pick = document.getElementById('ptPick');
const custom = document.getElementById('ptCustom');
const vars = document.getElementById('ptVars');
const out = document.getElementById('ptOut');
const err = document.getElementById('toolError');

const MAX_TEMPLATE = 20000;
const MAX_BLANKS = 40;
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function renderVars() {
  // Blank names come from whatever the visitor pasted, so they are text, never markup,
  // and the number of inputs is capped: a pathological template must not build a page
  // with thousands of fields.
  const all = extractVars(custom.value.slice(0, MAX_TEMPLATE));
  const names = all.slice(0, MAX_BLANKS);
  if (!names.length) {
    vars.innerHTML = `<p class="hint">${S('tu.pt.noBlanks')}</p>`;
    return;
  }
  // Keep what the player typed when only the text around the blanks changed.
  const before = {};
  for (const input of vars.querySelectorAll('input')) before[input.dataset.var] = input.value;
  vars.innerHTML = names.map((name, i) => `<label class="field" for="v-${i}">${escAttr(blankLabel(name))}<input class="field" type="text" id="v-${i}" data-var="${escAttr(name)}" autocomplete="off"></label>`).join('');
  for (const input of vars.querySelectorAll('input')) input.value = before[input.dataset.var] || '';
}

function render() {
  const values = {};
  for (const input of vars.querySelectorAll('input')) values[input.dataset.var] = input.value;
  if (custom.value.length > MAX_TEMPLATE) {
    out.textContent = '';
    showError(err, S('tu.pt.tooLong'));
    trackTool('tool_error', { code: 'too_long' });
    return;
  }
  const filled = fillVars(custom.value, values);
  out.textContent = filled.text;
  if (filled.text && filled.missing.length === 0) trackTool('tool_use');
  const tooMany = extractVars(custom.value).length > MAX_BLANKS;
  showError(err, tooMany
    ? S('tu.pt.tooManyBlanks')
    : (filled.missing.length
      ? fillText(S(filled.missing.length === 1 ? 'tu.pt.missingOne' : 'tu.pt.missingMany'), { n: filled.missing.length })
      : ''));
  // Missing blanks are pointed at the first empty field, not just described.
  if (!tooMany && filled.missing.length) {
    const first = vars.querySelector(`input[data-var="${CSS.escape(filled.missing[0])}"]`);
    if (first) first.setAttribute('aria-invalid', 'true');
  }
}

if (pick && custom && vars && out) {
  // The full texts are fetched after the page is interactive, so the page itself stays light.
  let full = [];
  let loading = null;
  const loadTexts = () => {
    if (!loading) {
      loading = fetch(PROMPTS_URL)
        .then((r) => r.json())
        .then((list) => { full = list; return list; })
        .catch(() => []);
    }
    return loading;
  };

  const applyPick = () => {
    const chosen = full.find((p) => p.id === pick.value);
    custom.value = chosen ? chosen.prompt : '';
    renderVars();
    render();
  };

  // 86 templates in one dropdown is a wall; a search box narrows it to what the reader
  // already has in mind. Filtering only rebuilds the options, it never replaces the text
  // the reader is editing.
  const fillPick = (query = '') => {
    const q = query.trim().toLowerCase();
    const list = q ? PROMPT_INDEX.filter((p) => p.title.toLowerCase().includes(q)) : PROMPT_INDEX;
    const keep = pick.value;
    pick.innerHTML = list.length
      ? list.map((p) => `<option value="${p.id}">${p.title}</option>`).join('')
      : `<option value="">${S('tu.pt.noMatch')}</option>`;
    if (list.some((p) => p.id === keep)) pick.value = keep;
  };

  const search = document.getElementById('ptSearch');
  if (search) search.addEventListener('input', () => fillPick(search.value));
  fillPick();
  pick.addEventListener('change', () => { loadTexts().then(applyPick); });
  custom.addEventListener('input', () => { renderVars(); render(); });
  vars.addEventListener('input', render);
  document.getElementById('toolForm').addEventListener('submit', (e) => e.preventDefault());
  copyOn(document.getElementById('ptCopy'), () => out.textContent);
  renderVars();
  loadTexts().then(applyPick);
}
