/**
 * Tool-side wrapper: draw the shared card and hand it to the browser as a download.
 * The drawing itself lives in src/lib/card.mjs, which the game bundle uses too.
 */
import { CARD, paintCard } from '../lib/card.mjs';

/** Draw without downloading — used by tests and by the caller that wants to preview. */
export function buildCard(data) {
  const canvas = document.createElement('canvas');
  canvas.width = CARD.width;
  canvas.height = CARD.height;
  paintCard(canvas.getContext('2d'), data);
  return canvas;
}

function blobOf(canvas) {
  return new Promise((resolve) => {
    if (canvas.toBlob) canvas.toBlob((blob) => resolve(blob), 'image/png');
    else resolve(null);
  });
}

/** Save the card as a PNG. Resolves to whether a file was produced; never throws. */
export async function saveCard(data, filename = 'ealoong-arcade.png') {
  try {
    const canvas = buildCard(data);
    const blob = await blobOf(canvas);
    if (!blob) return false;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Revoking immediately can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch {
    return false;
  }
}
