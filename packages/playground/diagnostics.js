// Cue Playground: turn compiler errors and warnings into positioned, human-readable diagnostics.
// The compiler reports a line; the column is a best effort (the token the message quotes, else the first word on the line).

/** @returns {{severity:'error'|'warning', line:number|null, column:number|null, endColumn:number|null, message:string}} */
export function fromError(source, err) {
  const line = err?.line ?? null, message = err?.detail ?? String(err?.message ?? err);
  let column = null, endColumn = null;
  if (line) {
    const text = source.split('\n')[line - 1] ?? '';
    const quoted = /'([^']+)'/.exec(message)?.[1];
    const at = quoted ? text.indexOf(quoted) : -1;
    if (at >= 0) { column = at + 1; endColumn = at + quoted.length + 1; }
    else { const first = text.search(/\S/); column = first < 0 ? 1 : first + 1; endColumn = text.trimEnd().length + 1; }
  }
  return { severity: 'error', line, column, endColumn, message };
}

export function fromWarning(w) { return { severity: 'warning', line: w.line ?? null, column: null, endColumn: null, message: w.message }; }

/** `Line 7, column 5` / `Line 7` / '' */
export function where(d) { return d.line ? `Line ${d.line}${d.column ? `, column ${d.column}` : ''}` : ''; }
