/**
 * Line drawings for the tool results. Pure functions returning SVG strings: no canvas, no
 * images, no layout measurement, so they render the same on any device and stay crisp.
 *
 * Both figures are decorative-but-informative: the surrounding text already states the
 * numbers, so each figure carries a <title> and role="img" and no interactive content.
 */

const num = (value, digits = 0) => (Number.isFinite(value) ? value.toFixed(digits) : '0');

const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Two wedges seen from above: the field of view before and after a change.
 * Angles are drawn to scale against a half circle (180°), so a wider wedge is a wider wedge.
 */
export function fovDiagram({ hFrom, hTo, v, title, fromLabel = '', toLabel = '' }) {
  const cx = 160;
  const cy = 104;
  const r = 86;
  const wedge = (deg, fill) => {
    const half = (Math.min(178, Math.max(1, deg)) / 2) * (Math.PI / 180);
    const x1 = cx - Math.sin(half) * r;
    const x2 = cx + Math.sin(half) * r;
    const y = cy - Math.cos(half) * r;
    return `<path d="M${cx} ${cy} L${num(x1, 1)} ${num(y, 1)} A${r} ${r} 0 0 1 ${num(x2, 1)} ${num(y, 1)} Z" fill="${fill}" stroke="none"/>`;
  };
  return `<svg viewBox="0 0 320 130" role="img" aria-labelledby="fov-fig-title" class="tool-figure">
  <title id="fov-fig-title">${esc(title)}</title>
  <line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - r - 6}" stroke="#3fd6c5" stroke-width="1.5" stroke-dasharray="4 3"/>
  ${wedge(hFrom, 'rgba(255,176,32,.28)')}
  ${wedge(hTo, 'rgba(63,214,197,.22)')}
  <path d="M${cx - Math.sin((Math.min(178, Math.max(1, hFrom)) / 2) * Math.PI / 180) * r} ${num(cy - Math.cos((Math.min(178, Math.max(1, hFrom)) / 2) * Math.PI / 180) * r, 1)} A${r} ${r} 0 0 1 ${cx + Math.sin((Math.min(178, Math.max(1, hFrom)) / 2) * Math.PI / 180) * r} ${num(cy - Math.cos((Math.min(178, Math.max(1, hFrom)) / 2) * Math.PI / 180) * r, 1)}" fill="none" stroke="#ffb020" stroke-width="1.6"/>
  <path d="M${cx - Math.sin((Math.min(178, Math.max(1, hTo)) / 2) * Math.PI / 180) * r} ${num(cy - Math.cos((Math.min(178, Math.max(1, hTo)) / 2) * Math.PI / 180) * r, 1)} A${r} ${r} 0 0 1 ${cx + Math.sin((Math.min(178, Math.max(1, hTo)) / 2) * Math.PI / 180) * r} ${num(cy - Math.cos((Math.min(178, Math.max(1, hTo)) / 2) * Math.PI / 180) * r, 1)}" fill="none" stroke="#3fd6c5" stroke-width="1.6"/>
  <circle cx="${cx}" cy="${cy}" r="3.2" fill="#eef1f7"/>
  <text x="10" y="20" fill="#ffc855" font-family="monospace" font-size="11">${esc(fromLabel)} ${num(hFrom, 1)}°</text>
  <text x="10" y="36" fill="#86ebe0" font-family="monospace" font-size="11">${esc(toLabel)} ${num(hTo, 1)}°</text>
  <text x="238" y="20" fill="#8791a8" font-family="monospace" font-size="11">v ${num(v, 1)}°</text>
</svg>`;
}

/**
 * A ruler for "how far the mouse travels for one full turn". Ticks every 10 cm, with the
 * mouse at the origin and a marker at the measured distance.
 */
export function cm360Ruler({ cm, title, mouseLabel = '0' }) {
  const width = 300;
  const x0 = 24;
  const span = Math.max(20, Math.ceil((Number.isFinite(cm) && cm > 0 ? cm : 0) / 10) * 10);
  const px = (value) => x0 + (Math.min(span, Math.max(0, value)) / span) * width;
  const ticks = [];
  for (let value = 0; value <= span; value += 10) {
    const x = px(value);
    ticks.push(`<line x1="${num(x, 1)}" y1="64" x2="${num(x, 1)}" y2="71" stroke="#3a4668" stroke-width="1"/>`);
    ticks.push(`<text x="${num(x, 1)}" y="86" text-anchor="middle" fill="#8791a8" font-family="monospace" font-size="9">${value}</text>`);
  }
  return `<svg viewBox="0 0 360 100" role="img" aria-labelledby="cm-fig-title" class="tool-figure">
  <title id="cm-fig-title">${esc(title)}</title>
  <line x1="${x0}" y1="64" x2="${x0 + width}" y2="64" stroke="#202944" stroke-width="2"/>
  ${ticks.join('')}
  <circle cx="${x0}" cy="64" r="4" fill="#eef1f7"/>
  <text x="${x0}" y="52" text-anchor="middle" fill="#8791a8" font-family="monospace" font-size="9">${esc(mouseLabel)}</text>
  <g>
    <line x1="${num(px(cm), 1)}" y1="40" x2="${num(px(cm), 1)}" y2="64" stroke="#ffb020" stroke-width="1.6"/>
    <path d="M${num(px(cm) - 5, 1)} 40 h10 l-5 7 z" fill="#ffb020"/>
    <text x="${num(px(cm), 1)}" y="32" text-anchor="middle" fill="#ffc855" font-family="monospace" font-size="12">${num(cm, 1)} cm</text>
  </g>
</svg>`;
}
