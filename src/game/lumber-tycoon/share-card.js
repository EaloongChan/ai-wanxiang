/**
 * The game's share card: the numbers a player actually wants to show someone — best combo,
 * trees felled, districts, mainsprings — not a screenshot of the canvas.
 */
import { CARD, paintCard } from '../../lib/card.mjs';

export function gameCardData({ lang, rows, footer }) {
  return {
    title: lang === 'zh' ? '发条森林 · 我的记录' : 'Clockwork Grove · my run',
    subtitle: lang === 'zh' ? '机械森林里的放置伐木' : 'An idle lumber tycoon in a clockwork forest',
    rows,
    footer,
    accent: '#ffb020',
  };
}

/** Save the card as a PNG. Resolves to whether a file was produced; never throws. */
export async function saveGameCard(data, filename = 'clockwork-grove.png') {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = CARD.width;
    canvas.height = CARD.height;
    paintCard(canvas.getContext('2d'), data);
    const blob = await new Promise((resolve) => {
      if (canvas.toBlob) canvas.toBlob((b) => resolve(b), 'image/png');
      else resolve(null);
    });
    if (!blob) return false;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch {
    return false;
  }
}
