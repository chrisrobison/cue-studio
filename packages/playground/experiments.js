// Guided experiments: a suggested change to the *source text*. Nothing hidden changes, so the editor stays authoritative.
// Manifest shape (examples/index.json):
//   "experiments": [{ "label": "Longer title", "hint": "…what to notice…", "seek": 6,
//                     "edits": [{ "find": "duration 5s", "replace": "duration 8s", "all": false }] }]

/** Apply an experiment's edits to `source`. Never partially applies: if any `find` text is gone, the source is returned unchanged. */
export function applyExperiment(source, exp) {
  let out = source;
  const missing = [];
  for (const { find, replace, all } of exp.edits ?? []) {
    if (!find || !out.includes(find)) { missing.push(find); continue; }
    out = all ? out.split(find).join(replace) : out.replace(find, () => replace);
  }
  return missing.length ? { ok: false, source, missing } : { ok: true, source: out, missing };
}
