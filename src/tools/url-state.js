/**
 * Query-string state for the tool pages.
 *
 * A conversion is only useful to other people if it can be sent to them: without this, the
 * only way to share "0.4 in Valorant is 1.2727 in CS2" is a screenshot. Every tool declares a
 * schema; values that fail validation fall back to the default instead of showing an error,
 * because a mangled link should still open a working tool.
 */

/**
 * schema: { key: { type: 'number'|'select'|'text', min?, max?, options?, fallback, maxLength? } }
 * Returns an object with every key present, already validated.
 */
export function readParams(schema) {
  const params = new URLSearchParams(location.search);
  const out = {};
  for (const [key, rule] of Object.entries(schema)) {
    const raw = params.get(key);
    if (raw === null) { out[key] = rule.fallback; continue; }
    if (rule.type === 'number') {
      const value = Number(raw);
      const min = rule.min === undefined ? -Infinity : rule.min;
      const max = rule.max === undefined ? Infinity : rule.max;
      out[key] = Number.isFinite(value) && value >= min && value <= max ? value : rule.fallback;
    } else if (rule.type === 'select') {
      out[key] = (rule.options || []).includes(raw) ? raw : rule.fallback;
    } else {
      out[key] = String(raw).slice(0, rule.maxLength || 160);
    }
  }
  return out;
}

/**
 * Write only what differs from the defaults, so a plain visit leaves a clean address.
 * replaceState keeps the back button meaning "leave the page", not "undo my typing".
 */
export function writeParams(values, schema) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    const rule = schema[key];
    if (!rule) continue;
    if (value === '' || value === null || value === undefined) continue;
    if (String(value) === String(rule.fallback)) continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  try {
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
  } catch { /* some embeddings block history writes; the tool still works */ }
}

/** Absolute share link for the current state. */
export function permalink() {
  try { return location.href; } catch { return ''; }
}
