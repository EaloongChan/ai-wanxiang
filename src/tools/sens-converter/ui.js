import { convertAll } from './core.js';
import { bindCopy, fillText, format, mountShareCard, onInput, readNumber, showError, str, setText, trackTool } from '../shared-ui.js';
import { saveCard } from '../share-card.js';
import { readParams, writeParams } from '../url-state.js';
import { cm360Ruler } from '../diagrams.js';

/* Pairs people actually ask about. Game names are proper nouns, so the chips need no
   translation; the group label is localised in the shell. */
const PRESETS = [['cs2', 'valorant'], ['valorant', 'cs2'], ['cs2', 'apex'], ['apex', 'cs2']];

const SCHEMA = {
  from: { type: 'select', options: TOOL.games.map((g) => g.id), fallback: 'cs2' },
  to: { type: 'select', options: TOOL.games.map((g) => g.id), fallback: 'valorant' },
  sens: { type: 'number', min: 0.001, max: 1000, fallback: 1.5 },
  dpi: { type: 'number', min: 1, max: 64000, fallback: 800 },
  dpiTo: { type: 'number', min: 1, max: 64000, fallback: '' },
};

/** The form is the source of truth; the address bar is written from it after every change. */
function syncUrl() {
  writeParams({
    from: document.getElementById('fromGame').value,
    to: document.getElementById('toGame').value,
    sens: document.getElementById('sens').value,
    dpi: document.getElementById('dpi').value,
    dpiTo: document.getElementById('dpiTo').value.trim(),
  }, SCHEMA);
}

function render() {
  syncUrl();
  const games = TOOL.games;
  const from = games.find((g) => g.id === document.getElementById('fromGame').value);
  const to = games.find((g) => g.id === document.getElementById('toGame').value);
  const dpiToRaw = document.getElementById('dpiTo').value.trim();
  const result = convertAll({ sens: readNumber('sens'), dpi: readNumber('dpi'), dpiTo: dpiToRaw === '' ? '' : Number(dpiToRaw), from, to, games });
  const box = document.getElementById('toolResult');
  if (!result.ok) {
    const field = { 'err.sensPositive': 'sens', 'err.dpiPositive': 'dpi', 'err.dpiTarget': 'dpiTo', 'err.pickGames': 'fromGame' }[result.code];
    showError(document.getElementById('toolError'), STR[result.code] || result.code, field);
    box.hidden = true;
    trackTool('tool_error', { code: result.code });
    return;
  }
  showError(document.getElementById('toolError'), '');
  box.hidden = false;
  trackTool('tool_use');
  setText(document.getElementById('resToName'), to.name);
  setText(document.getElementById('resSens'), format(result.toSens, 4));
  setText(document.getElementById('resCm'), `${format(result.cm, 2)} cm`);
  setText(document.getElementById('resIn'), `${format(result.inches, 2)} in`);
  setText(document.getElementById('resCounts'), format(result.counts, 0));
  setText(document.getElementById('resEdpi'), format(result.edpi, 1));
  const ruler = document.getElementById('sensRuler');
  if (ruler) {
    ruler.innerHTML = cm360Ruler({
      cm: result.cm,
      title: fillText(str('tu.sens.ruler'), { cm: format(result.cm, 1) }),
      mouseLabel: from.name,
    });
  }
  document.getElementById('resTable').innerHTML = result.rows.map((r) => `<tr${r.id === to.id ? ' class="is-target"' : ''}><td>${r.name}</td><td>${format(r.sens, 4)}</td><td>${r.yaw}</td></tr>`).join('');
}

const form = document.getElementById('toolForm');
if (form) {
  // A link with settings restores them; anything invalid quietly falls back to the default.
  const initial = readParams(SCHEMA);
  document.getElementById('fromGame').value = initial.from;
  document.getElementById('toGame').value = initial.to;
  document.getElementById('sens').value = initial.sens;
  document.getElementById('dpi').value = initial.dpi;
  document.getElementById('dpiTo').value = initial.dpiTo;

  onInput(form, render);
  bindCopy(document.getElementById('toolResult'));

  // One-click pairs: two selects and a name search is more work than picking the case you
  // are actually in.
  const box = document.getElementById('sensPresets');
  if (box) {
    const known = new Set(TOOL.games.map((g) => g.id));
    box.innerHTML = PRESETS.filter(([a, b]) => known.has(a) && known.has(b))
      .map(([a, b]) => `<button class="chip-btn" type="button" data-pair="${a}|${b}">${a} → ${b}</button>`)
      .join('');
    box.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-pair]');
      if (!chip) return;
      const [from, to] = chip.dataset.pair.split('|');
      document.getElementById('fromGame').value = from;
      document.getElementById('toGame').value = to;
      render();
    });
  }

  // Share card: read the rendered numbers, so what is saved is exactly what is on screen.
  const textOf = (id) => (document.getElementById(id) || {}).textContent || '';
  mountShareCard(document.getElementById('toolResult'), () => ({
    title: `${textOf('resSens')} · ${textOf('resToName')}`,
    subtitle: `${document.getElementById('fromGame').value} → ${document.getElementById('toGame').value}, same feel`,
    rows: [['cm / 360°', textOf('resCm')], ['in / 360°', textOf('resIn')], ['eDPI', textOf('resEdpi')], ['counts / 360°', textOf('resCounts')]],
    footer: 'Sensitivity converter · ealoongchan.top',
    accent: '#3fd6c5',
  }), saveCard, 'sensitivity.png');

  render();
}
