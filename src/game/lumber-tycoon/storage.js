/**
 * Save storage with a memory fallback.
 *
 * localStorage throws in a few real situations — private windows, a full quota, an embedded
 * webview with storage disabled. Losing a run silently is the worst outcome, so writes fall
 * back to memory for the session and the UI is told that progress will not survive a reload.
 *
 * All functions swallow exceptions: storage is a convenience, never a reason the game stops.
 */

const memory = new Map();

/** Where writes currently land: 'local' survives a reload, 'memory' does not. */
let mode = 'local';

export function storageMode() {
  return mode;
}

export function readSave(key) {
  try {
    const value = localStorage.getItem(key);
    if (value !== null) return value;
  } catch {
    mode = 'memory';
  }
  return memory.has(key) ? memory.get(key) : null;
}

export function writeSave(key, value) {
  try {
    localStorage.setItem(key, value);
    mode = 'local';
    return true;
  } catch {
    // QuotaExceededError, SecurityError (private mode) and the rest end up here.
    memory.set(key, value);
    mode = 'memory';
    return false;
  }
}

export function clearSave(key) {
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch { /* nothing left to clear */ }
}

/** Save the code as a file. Used when the player wants a backup outside the browser. */
export function downloadSave(filename, text) {
  try {
    const blob = new Blob([text], { type: 'application/json' });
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

/** Read a file the player picked. Resolves to its text, or null when it cannot be read. */
export function readFile(input) {
  return new Promise((resolve) => {
    const file = input && input.files && input.files[0];
    if (!file) { resolve(null); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve(null);
    reader.readAsText(file);
  });
}
