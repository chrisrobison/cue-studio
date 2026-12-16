// Qew export: asset discovery and MIME types. Pure helpers (browser + Node) plus a Node disk resolver.
export const MIME = {
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', opus: 'audio/ogg',
  css: 'text/css',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif',
};
export const mimeOf = p => MIME[String(p).split(/[?#]/)[0].split('.').pop().toLowerCase()] ?? 'application/octet-stream';
export const isRemote = s => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(s);

/** Unique local media sources (and stylesheets) of a timeline with the script lines using them. Text has none. */
export function collectSources(timeline) {
  const m = new Map();
  for (const c of timeline.clips) {
    if (!c.source || isRemote(c.source)) continue;
    if (!m.has(c.source)) m.set(c.source, []);
    m.get(c.source).push(c.line);
  }
  for (const { path, line } of timeline.composition.css ?? []) { // stylesheets travel with the media
    if (isRemote(path)) continue;
    if (!m.has(path)) m.set(path, []);
    m.get(path).push(line);
  }
  return [...m].map(([source, lines]) => ({ source, lines }));
}

/** source -> `folder/name`, unique file names (shared by the CLI and Studio so both lay out packages identically). */
export function assetPaths(sources, folder = 'assets') {
  const map = {}, used = new Set();
  for (const source of sources) {
    const base = decodeURI(source.split(/[?#]/)[0]).split('/').pop().replace(/[^\w.-]/g, '_') || 'asset';
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${i}-${base}`;
    used.add(name); map[source] = `${folder}/${name}`;
  }
  return map;
}

/** Copy of the timeline with clip sources replaced via map (source -> new path). */
export function rewriteSources(timeline, map) {
  const t = structuredClone(timeline);
  for (const c of t.clips) if (c.source && map[c.source]) c.source = map[c.source];
  for (const c of t.composition.css ?? []) if (map[c.path]) c.path = map[c.path];
  return t;
}

/**
 * Node only. Resolve sources relative to baseDir. Returns {found:[{source,abs,mime,size}], missing:[{source,lines,reason}]}.
 * With `root`, a source that resolves (after following symlinks) to anywhere outside that folder is reported as missing
 * instead of being read. The CLI leaves it unset (the user's own files); the Studio server always sets it.
 */
export async function resolveFromDisk(timeline, baseDir, { root } = {}) {
  const { stat, realpath } = await import('node:fs/promises');
  const { resolve, isAbsolute, sep } = await import('node:path');
  const found = [], missing = [];
  const lexRoot = root ? resolve(root) : null, realRoot = root ? await realpath(lexRoot).catch(() => lexRoot) : null;
  const under = (p, r) => p === r || p.startsWith(r + sep);
  const inside = p => under(p, lexRoot) || under(p, realRoot);
  for (const { source, lines } of collectSources(timeline)) {
    const clean = decodeURI(source.split(/[?#]/)[0]);
    if (isAbsolute(clean)) { missing.push({ source, lines, reason: 'absolute paths are not allowed; use a path relative to the .qew file' }); continue; }
    const abs = resolve(baseDir, clean);
    try {
      if (realRoot && !inside(abs)) { missing.push({ source, lines, reason: 'outside the served folder' }); continue; }
      if (realRoot && !under(await realpath(abs), realRoot)) { missing.push({ source, lines, reason: 'outside the served folder' }); continue; }
      const st = await stat(abs);
      if (!st.isFile()) throw new Error('not a file');
      found.push({ source, abs, mime: mimeOf(clean), size: st.size });
    } catch { missing.push({ source, lines, reason: 'file not found' }); }
  }
  return { found, missing };
}
