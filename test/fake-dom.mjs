// Tiny DOM stand-in so the renderer's sync logic can be tested in Node.
export class El {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase(); this.ownerDocument = doc; this.style = {}; this.children = []; this.parent = null;
    this.currentTime = 0; this.paused = true; this.volume = 1; this.duration = NaN; this.src = ''; this.textContent = '';
    this.playCalls = 0; this.clientWidth = 0;
  }
  append(...c) { for (const x of c) { x.parent?.children.splice(x.parent.children.indexOf(x), 1); x.parent = this; this.children.push(x); } }
  remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } }
  addEventListener() {}
  removeAttribute(k) { if (k === 'src') this.src = ''; }
  load() {}
  play() { this.paused = false; this.playCalls++; return Promise.resolve(); }
  pause() { this.paused = true; }
}
export function makeDom(mediaDuration = 10) {
  const doc = { baseURI: 'http://test/', created: [] };
  doc.createElement = tag => { const e = new El(tag, doc); if (tag === 'video' || tag === 'audio') e.duration = mediaDuration; doc.created.push(e); return e; };
  return { doc, container: new El('div', doc) };
}
