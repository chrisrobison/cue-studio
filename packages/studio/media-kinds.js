// Which file names Qew treats as images, video and audio. Shared by Studio's library (browser) and the media scan (Node).
export const KIND_RE = {
  video: /\.(mp4|webm|mov|m4v)$/i,
  audio: /\.(mp3|wav|ogg|m4a|aac)$/i,
  image: /\.(png|jpe?g|gif|webp|svg)$/i,
};
/** 'image' | 'video' | 'audio' for a file name or path, or null when it is not media. */
export const kindOf = name => Object.keys(KIND_RE).find(k => KIND_RE[k].test(name)) ?? null;
