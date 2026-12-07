import { GIFEncoder, applyPalette, quantize } from 'gifenc';

export interface GifFrameInput {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  delayMs: number;
}

/** Encodes RGBA frames into an animated GIF89a Uint8Array using fast PNN quantization + LZW. */
export function encodeFramesToGif(frames: GifFrameInput[], repeat = 0): Uint8Array {
  if (frames.length === 0) throw new Error('Add at least one frame to build an animated GIF.');
  const gif = GIFEncoder();
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]!;
    const palette = quantize(f.rgba, 256);
    const index = applyPalette(f.rgba, palette);
    gif.writeFrame(index, f.width, f.height, {
      palette,
      delay: Math.max(20, Math.round(f.delayMs)),
      repeat: i === 0 ? repeat : undefined,
    });
  }
  gif.finish();
  return gif.bytes();
}

export function renderCanvasForGif(src: HTMLCanvasElement, targetWidth: number, targetHeight: number): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(targetWidth));
  c.height = Math.max(2, Math.round(targetHeight));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return new Uint8ClampedArray(ctx.getImageData(0, 0, c.width, c.height).data);
}
