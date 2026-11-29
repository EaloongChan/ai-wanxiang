import { resolveFov } from './core.js';
import { fillText, format, mountShareCard, onInput, readNumber, setText, showError, str, trackTool } from '../shared-ui.js';
import { saveCard } from '../share-card.js';
import { readParams, writeParams } from '../url-state.js';
import { fovDiagram } from '../diagrams.js';

/* Aspect changes people make: a new monitor, or a stretched 4:3 habit. */
const PRESETS = [['4:3', '16:9'], ['16:9', '4:3'], ['16:9', '21:9'], ['21:9', '16:9']];

const fill = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

const SCHEMA = {
  fov: { type: 'number', min: 2, max: 178, fallback: 103 },
  type: { type: 'select', options: ['h', 'v'], fallback: 'h' },
  from: { type: 'select', options: TOOL.aspects.map((a) => a.id), fallback: '16:9' },
  to: { type: 'select', options: TOOL.aspects.map((a) => a.id), fallback: '21:9' },
};

function render() {
  writeParams({
    fov: document.getElementById('fov').value,
    type: document.getElementById('fovType').value,
    from: document.getElementById('fromAspect').value,
    to: document.getElementById('toAspect').value,
  }, SCHEMA);
  const shapes = TOOL.aspects;
  const find = (id) => shapes.find((s) => s.id === id);
  const from = find(document.getElementById('fromAspect').value);
  const to = find(document.getElementById('toAspect').value);
  const r = resolveFov({ fov: readNumber('fov'), type: document.getElementById('fovType').value, from, to });
  const box = document.getElementById('toolResult');
  if (!r.ok) {
    const field = { 'err.fovNumber': 'fov', 'err.fovRange': 'fov', 'err.pickDisplays': 'fromAspect' }[r.code];
    showError(document.getElementById('toolError'), STR[r.code] || r.code, field);
    box.hidden = true;
    trackTool('tool_error', { code: r.code });
    return;
  }
  showError(document.getElementById('toolError'), '');
  box.hidden = false;
  trackTool('tool_use');
  const degText = (x) => `${format(x, 2)}°`;
  setText(document.getElementById('resV'), degText(r.v));
  setText(document.getElementById('resHFrom'), degText(r.hFrom));
  setText(document.getElementById('resHTo'), degText(r.hTo));
  setText(document.getElementById('resH169'), degText(r.h169));
  setText(document.getElementById('resFromLabel'), from.id);
  setText(document.getElementById('resToLabel'), to.id);
  const figure = document.getElementById('fovDiagram');
  if (figure) {
    figure.innerHTML = fovDiagram({
      hFrom: r.hFrom,
      hTo: r.hTo,
      v: r.v,
      fromLabel: from.id,
      toLabel: to.id,
      title: fillText(str('tu.fov.diagram'), { from: format(r.hFrom, 1), to: format(r.hTo, 1), v: format(r.v, 1) }),
    });
  }
  setText(document.getElementById('fovNote'), fill(STR['tu.fov.multNote'], {
    from: degText(r.hFrom), to: degText(r.hTo), mult: format(r.sensMult, 4),
  }));
}

const form = document.getElementById('toolForm');
if (form) {
  const initial = readParams(SCHEMA);
  document.getElementById('fov').value = initial.fov;
  document.getElementById('fovType').value = initial.type;
  document.getElementById('fromAspect').value = initial.from;
  document.getElementById('toAspect').value = initial.to;
  onInput(form, render);

  const box = document.getElementById('fovPresets');
  if (box) {
    const known = new Set(TOOL.aspects.map((a) => a.id));
    box.innerHTML = PRESETS.filter(([a, b]) => known.has(a) && known.has(b))
      .map(([a, b]) => `<button class="chip-btn" type="button" data-pair="${a}|${b}">${a} → ${b}</button>`)
      .join('');
    box.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-pair]');
      if (!chip) return;
      const [fromAspect, toAspect] = chip.dataset.pair.split('|');
      document.getElementById('fromAspect').value = fromAspect;
      document.getElementById('toAspect').value = toAspect;
      render();
    });
  }

  const textOf = (id) => (document.getElementById(id) || {}).textContent || '';
  mountShareCard(document.getElementById('toolResult'), () => ({
    title: `${textOf('resHFrom')} → ${textOf('resHTo')}`,
    subtitle: `${textOf('resFromLabel')} to ${textOf('resToLabel')} · vertical ${textOf('resV')}`,
    rows: [['Vertical FOV', textOf('resV')], ['Horizontal (this display)', textOf('resHTo')], ['On 16:9', textOf('resH169')]],
    footer: 'FOV calculator · ealoongchan.top',
    accent: '#3fd6c5',
  }), saveCard, 'fov.png');

  render();
}
