// Apple TV sends some album pictures as HEIC, which browsers on Windows cannot show.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let last = { id: null, picture: null };

/** The picture as a JPEG. The last one is kept, because converting takes a moment. */
export function artJpeg(id, heic) {
  if (last.id !== id) {
    const picture = Promise.resolve().then(() => require('heic-convert')({ buffer: heic, format: 'JPEG', quality: 0.9 })).then(Buffer.from);
    last = { id, picture };
    picture.catch(() => { if (last.picture === picture) last = { id: null, picture: null }; });
  }
  return last.picture;
}
