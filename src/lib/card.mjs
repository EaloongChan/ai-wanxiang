/**
 * The share card: a 1200×630 drawing shared by the game and the tools.
 *
 * Why a canvas and not an image: the numbers change every session, and a screenshot of the
 * page carries the UI chrome and the theme the reader happens to use. This draws a fixed,
 * branded card that looks the same wherever it is posted, and costs nothing to ship.
 *
 * Pure drawing only — no DOM, no download, no globals — so the layout can be reasoned about
 * (and later tested) without a browser.
 */
export const CARD = { width: 1200, height: 630 };

const FONT_SANS = '"IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const FONT_MONO = '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace';

/** Where the card is drawn: used for the corner label, not as a link. */
const HOME = 'ealoongchan.top';

export function paintCard(ctx, { title, subtitle = '', rows = [], footer = '', accent = '#ffb020' }) {
  const { width: w, height: h } = CARD;
  ctx.save();

  // Background: deep navy with a faint grid, so a card still reads as "ours" in a timeline.
  ctx.fillStyle = '#0b1020';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(63,214,197,0.06)';
  ctx.lineWidth = 1;
  for (let x = 40; x < w; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 40; y < h; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Top band: brand on the left, accent rule under it.
  ctx.fillStyle = accent;
  ctx.fillRect(72, 66, 46, 46);
  ctx.fillStyle = '#1a1200';
  ctx.font = `700 26px ${FONT_MONO}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('EA', 80, 90);

  ctx.fillStyle = '#eef1f7';
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('Ealoong Arcade', 134, 98);

  // Title and subtitle.
  ctx.fillStyle = accent;
  ctx.font = `600 56px ${FONT_SANS}`;
  const titleLines = wrap(ctx, title, w - 144, 2);
  titleLines.forEach((line, i) => ctx.fillText(line, 72, 196 + i * 66));

  let cursor = 196 + titleLines.length * 66;
  if (subtitle) {
    ctx.fillStyle = '#b4bdd0';
    ctx.font = `400 26px ${FONT_SANS}`;
    const subLines = wrap(ctx, subtitle, w - 144, 2);
    subLines.forEach((line, i) => ctx.fillText(line, 72, cursor + 12 + i * 34));
    cursor += 12 + subLines.length * 34;
  }

  // Rows: label left in grey, value right in the accent colour and mono, like the HUD.
  if (rows.length) {
    cursor = Math.max(cursor + 44, 300);
    const rowGap = 54;
    for (const [label, value] of rows.slice(0, 5)) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(72, cursor - 30, w - 144, 44);
      ctx.fillStyle = '#8791a8';
      ctx.font = `400 22px ${FONT_SANS}`;
      ctx.fillText(String(label), 92, cursor);
      ctx.fillStyle = '#eef1f7';
      ctx.font = `600 26px ${FONT_MONO}`;
      const text = String(value);
      const width = ctx.measureText(text).width;
      ctx.fillText(text, w - 92 - width, cursor);
      cursor += rowGap;
    }
  }

  // Footer.
  ctx.fillStyle = '#3a4668';
  ctx.fillRect(72, h - 76, w - 144, 1);
  ctx.fillStyle = '#8791a8';
  ctx.font = `400 20px ${FONT_MONO}`;
  ctx.fillText(footer || HOME, 72, h - 42);
  const homeWidth = ctx.measureText(HOME).width;
  ctx.fillStyle = accent;
  ctx.fillText(HOME, w - 72 - homeWidth, h - 42);

  ctx.restore();
}

/** Greedy wrap by measured width; the caller caps the line count so a long title cannot
 *  overflow the card. */
function wrap(ctx, text, maxWidth, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else {
      line = next;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}
