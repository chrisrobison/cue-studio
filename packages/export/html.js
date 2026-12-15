// Qew export: compiled timeline -> a complete HTML document. Browser-safe (no fs).
// The document hosts a <qew-player> (the same element and renderer as the web component) and contains no
// Qew source or parser.
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// JSON safe inside <script>: no "</script", "<!--" or line separators can terminate or confuse it.
const safeJson = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, c => (c === '\u2028' ? '\\u2028' : '\\u2029'));

/**
 * @param {object} o
 * @param {object} o.timeline          compiled timeline (sources already rewritten if needed)
 * @param {Object<string,string>} [o.assets]  source -> data:/http URL, embedded in the page
 * @param {string} [o.runtime]         bundled runtime JavaScript to inline
 * @param {string} [o.runtimeUrl]      OR: URL of a hosted qew-player.js module (external runtime mode)
 */
export function buildHtml({ timeline, assets, runtime, runtimeUrl, controls = true, autohide = false, autoplay = false, loop = false, muted = false, webAudio = false }) {
  if (!runtime && !runtimeUrl) throw new Error('buildHtml: need runtime source or runtimeUrl');
  const { title, width, height } = timeline.composition;
  const attrs = [controls && 'controls', controls && autohide && 'autohide', autoplay && 'autoplay', loop && 'loop', muted && 'muted', webAudio && 'webaudio'].filter(Boolean).join(' ');
  const script = runtimeUrl ? `<script type="module" src="${esc(runtimeUrl)}"></script>` : `<script type="module">\n${runtime.replace(/<\/script/gi, '<\\/script')}\n</script>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="generator" content="Qew ${esc(timeline.version)}">
<style>
html,body{margin:0;height:100%;background:#000}
body{display:flex;align-items:center;justify-content:center;overflow:hidden}
/* scale to fit the window (or iframe) while keeping the composition's ${width}x${height} aspect ratio */
qew-player{width:min(100vw,calc(100vh * ${width} / ${height}))}
</style>
</head>
<body>
<!-- Autoplay note: browsers block unmuted autoplay until the user interacts with the page. The player then
     shows a play button instead of starting. Add the "muted" attribute to allow silent autoplay. -->
<qew-player ${attrs}>
<script type="application/qew-timeline+json">${safeJson(timeline)}</script>${assets && Object.keys(assets).length ? `\n<script type="application/qew-assets+json">${safeJson(assets)}</script>` : ''}
</qew-player>
${script}
</body>
</html>
`;
}
