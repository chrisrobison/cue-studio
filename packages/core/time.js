// Cue Core: time parsing and shared error type. No DOM, no I/O.

export class CueError extends Error {
  constructor(line, detail) {
    super(line ? `Line ${line}: ${detail}` : detail);
    this.name = 'CueError';
    this.line = line || null;
    this.detail = detail;
  }
}
export const fail = (line, msg) => { throw new CueError(line, msg); };

const UNIT = { ms: .001, s: 1, m: 60, h: 3600 };

/** Convert '1.5s', '250ms', '2m', '1h', '4 bars' (4/4) or a number of seconds into seconds. */
export function seconds(token, bpm = 85) {
  if (typeof token === 'number') return token;
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h|bars?)$/.exec(String(token ?? '').replace(/\s+/g, ''));
  if (!m) throw new Error(`Invalid duration '${token}'`);
  return +m[1] * (m[2].startsWith('bar') ? 240 / bpm : UNIT[m[2]]);
}

export const isTime = t => /^\d+(?:\.\d+)?(?:ms|s|m|h|bars?)$/.test(String(t ?? ''));
export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
