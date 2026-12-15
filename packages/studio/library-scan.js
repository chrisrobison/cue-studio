// List the media files under a folder (for Studio's Library panel and examples/library.json). Node only.
// Walks at most `depth` levels, never follows symlinks, skips dot folders and node_modules, and stops at `limit` files, so
// pointing it at a big folder stays cheap and cannot escape the folder it was given.
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { kindOf } from './media-kinds.js';

/** @returns {Promise<{path: string, kind: string, size: number}[]>} paths are POSIX-style and relative to `dir`, sorted. */
export async function scanMedia(dir, { depth = 3, limit = 400 } = {}) {
  const out = [];
  async function walk(abs, rel, d) {
    let entries;
    try { entries = await readdir(abs, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (out.length >= limit) return;
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (d < depth) await walk(join(abs, e.name), p, d + 1); }
      else if (e.isFile()) {
        const kind = kindOf(e.name);
        if (kind) out.push({ path: p, kind, size: (await stat(join(abs, e.name))).size });
      }
    }
  }
  await walk(dir, '', 1);
  return out;
}
