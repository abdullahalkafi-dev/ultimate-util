export type ColorThemeId =
  | 'original'
  | 'clean-tutorial'
  | 'cinematic-warm'
  | 'high-contrast'
  | 'vibrant-meme'
  | 'cool-tech'
  | 'noir';

export interface ColorGrade {
  themeId: ColorThemeId;
  brightness: number; // -50..50 (%)
  contrast: number; // -50..50 (%)
  saturation: number; // -100..100 (%)
  warmth: number; // -50..50 (sepia/hue feel)
}

export const DEFAULT_COLOR_GRADE: ColorGrade = {
  themeId: 'original',
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
};

export const COLOR_THEMES: { id: ColorThemeId; label: string; grade: ColorGrade }[] = [
  { id: 'original', label: 'Original', grade: { themeId: 'original', brightness: 0, contrast: 0, saturation: 0, warmth: 0 } },
  { id: 'clean-tutorial', label: 'Clean Tutorial', grade: { themeId: 'clean-tutorial', brightness: 6, contrast: 12, saturation: 8, warmth: -4 } },
  { id: 'cinematic-warm', label: 'Cinematic Warm', grade: { themeId: 'cinematic-warm', brightness: 2, contrast: 16, saturation: -8, warmth: 24 } },
  { id: 'high-contrast', label: 'High Contrast', grade: { themeId: 'high-contrast', brightness: 4, contrast: 28, saturation: 14, warmth: 0 } },
  { id: 'vibrant-meme', label: 'Vibrant Meme', grade: { themeId: 'vibrant-meme', brightness: 6, contrast: 18, saturation: 36, warmth: 6 } },
  { id: 'cool-tech', label: 'Cool Tech', grade: { themeId: 'cool-tech', brightness: 4, contrast: 12, saturation: 6, warmth: -22 } },
  { id: 'noir', label: 'Noir B&W', grade: { themeId: 'noir', brightness: 2, contrast: 28, saturation: -100, warmth: 0 } },
];

export type CropPreset = 'original' | 'free' | '16:9' | '9:16' | '1:1' | '4:5';

export const CROP_PRESETS: { id: CropPreset; label: string; ratio: number | null }[] = [
  { id: 'original', label: 'Original (Full)', ratio: null },
  { id: 'free', label: 'Free Crop', ratio: null },
  { id: '16:9', label: '16:9 YouTube', ratio: 16 / 9 },
  { id: '9:16', label: '9:16 Shorts / Reels', ratio: 9 / 16 },
  { id: '1:1', label: '1:1 Square', ratio: 1 },
  { id: '4:5', label: '4:5 Feed', ratio: 4 / 5 },
];

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NormalizedCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FULL_CROP: NormalizedCrop = { x: 0, y: 0, w: 1, h: 1 };

export function isFullCrop(norm: NormalizedCrop): boolean {
  return norm.x <= 0.001 && norm.y <= 0.001 && norm.w >= 0.999 && norm.h >= 0.999;
}

export function clampNormalizedCrop(crop: NormalizedCrop, minSize = 0.05): NormalizedCrop {
  const m = Math.max(0.01, Math.min(0.5, minSize));
  const x = Math.max(0, Math.min(1 - m, crop.x));
  const y = Math.max(0, Math.min(1 - m, crop.y));
  const w = Math.max(m, Math.min(1 - x, crop.w));
  const h = Math.max(m, Math.min(1 - y, crop.h));
  return { x, y, w, h };
}

export function normalizedCropFromPreset(srcW: number, srcH: number, preset: CropPreset): NormalizedCrop {
  const ratio = CROP_PRESETS.find((p) => p.id === preset)?.ratio ?? null;
  if (!ratio || srcW <= 0 || srcH <= 0) return { ...FULL_CROP };

  let nw = 1;
  let nh = (srcW / ratio) / srcH;
  if (nh > 1) {
    nh = 1;
    nw = (srcH * ratio) / srcW;
  }
  return clampNormalizedCrop({
    x: (1 - nw) / 2,
    y: (1 - nh) / 2,
    w: nw,
    h: nh,
  });
}

export function normalizedCropToPixelRect(
  srcW: number,
  srcH: number,
  norm: NormalizedCrop,
): CropRect | null {
  if (isFullCrop(norm)) return null;
  const sw = even(Math.max(2, srcW));
  const sh = even(Math.max(2, srcH));
  const c = clampNormalizedCrop(norm);

  let x = Math.round(c.x * sw) & ~1;
  let y = Math.round(c.y * sh) & ~1;
  let w = even(Math.round(c.w * sw), 2);
  let h = even(Math.round(c.h * sh), 2);

  x = Math.max(0, Math.min(sw - 2, x));
  y = Math.max(0, Math.min(sh - 2, y));
  if (x + w > sw) w = even(sw - x, 2);
  if (y + h > sh) h = even(sh - y, 2);

  if (x === 0 && y === 0 && w >= sw && h >= sh) return null;
  return { x, y, w, h };
}

export function applyEdgeInset(
  norm: NormalizedCrop,
  edge: 'top' | 'bottom' | 'left' | 'right',
  insetRatio: number,
  minSize = 0.05,
): NormalizedCrop {
  const inset = Math.max(0, Math.min(1 - minSize, insetRatio));
  const right = norm.x + norm.w;
  const bottom = norm.y + norm.h;

  switch (edge) {
    case 'left': {
      const nextX = Math.min(inset, right - minSize);
      return clampNormalizedCrop({ x: nextX, y: norm.y, w: right - nextX, h: norm.h }, minSize);
    }
    case 'right': {
      const nextRight = Math.max(norm.x + minSize, 1 - inset);
      return clampNormalizedCrop({ x: norm.x, y: norm.y, w: nextRight - norm.x, h: norm.h }, minSize);
    }
    case 'top': {
      const nextY = Math.min(inset, bottom - minSize);
      return clampNormalizedCrop({ x: norm.x, y: nextY, w: norm.w, h: bottom - nextY }, minSize);
    }
    case 'bottom': {
      const nextBottom = Math.max(norm.y + minSize, 1 - inset);
      return clampNormalizedCrop({ x: norm.x, y: norm.y, w: norm.w, h: nextBottom - norm.y }, minSize);
    }
  }
}

const even = (n: number, min = 2) => Math.max(min, Math.floor(n) & ~1);

export function computeCropRect(
  srcW: number,
  srcH: number,
  preset: CropPreset,
  panX = 0, // -1..1
  panY = 0, // -1..1
): CropRect {
  const sw = even(Math.max(2, srcW));
  const sh = even(Math.max(2, srcH));
  const ratio = CROP_PRESETS.find((p) => p.id === preset)?.ratio ?? null;
  if (!ratio) return { x: 0, y: 0, w: sw, h: sh };

  let w = sw;
  let h = even(w / ratio);
  if (h > sh) {
    h = sh;
    w = even(h * ratio);
  }
  const maxDx = Math.max(0, sw - w);
  const maxDy = Math.max(0, sh - h);
  const x = Math.round(((Math.max(-1, Math.min(1, panX)) + 1) / 2) * maxDx) & ~1;
  const y = Math.round(((Math.max(-1, Math.min(1, panY)) + 1) / 2) * maxDy) & ~1;
  return { x, y, w, h };
}

export interface ClipSegment {
  id: string;
  startSec: number;
  endSec: number;
  keep: boolean;
}

export function createInitialSegments(durationSec: number): ClipSegment[] {
  const end = Number.isFinite(durationSec) && durationSec > 0 ? Number(durationSec.toFixed(3)) : 0;
  return end > 0 ? [{ id: 'seg-0', startSec: 0, endSec: end, keep: true }] : [];
}

export function splitSegmentsAt(segments: ClipSegment[], timeSec: number): ClipSegment[] {
  const t = Number(timeSec.toFixed(3));
  const idx = segments.findIndex((s) => t > s.startSec + 0.15 && t < s.endSec - 0.15);
  if (idx < 0) return segments;
  const target = segments[idx]!;
  const next = segments.slice();
  next.splice(
    idx,
    1,
    { id: `${target.id}-a-${Math.round(t * 1000)}`, startSec: target.startSec, endSec: t, keep: target.keep },
    { id: `${target.id}-b-${Math.round(t * 1000)}`, startSec: t, endSec: target.endSec, keep: target.keep },
  );
  return next;
}

export function toggleSegmentKeep(segments: ClipSegment[], id: string): ClipSegment[] {
  const keptCount = segments.filter((s) => s.keep).length;
  return segments.map((s) => {
    if (s.id !== id) return s;
    if (s.keep && keptCount <= 1) return s; // Always keep at least one segment
    return { ...s, keep: !s.keep };
  });
}

export function keptSegments(segments: ClipSegment[]): ClipSegment[] {
  // Merge touching kept segments so contiguous regions stay single-range
  const kept = segments.filter((s) => s.keep && s.endSec > s.startSec);
  const merged: ClipSegment[] = [];
  for (const seg of kept) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(last.endSec - seg.startSec) < 0.02) {
      merged[merged.length - 1] = { ...last, endSec: seg.endSec };
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

export function keptDuration(segments: ClipSegment[]): number {
  return keptSegments(segments).reduce((sum, s) => sum + (s.endSec - s.startSec), 0);
}

export interface VideoOverlay {
  topText: string;
  bottomText: string;
  cornerTag: string;
  style: 'meme' | 'clean';
}

export const EMPTY_OVERLAY: VideoOverlay = {
  topText: '',
  bottomText: '',
  cornerTag: '',
  style: 'meme',
};

export function isIdentityGrade(grade: ColorGrade): boolean {
  return (
    grade.brightness === 0 &&
    grade.contrast === 0 &&
    grade.saturation === 0 &&
    grade.warmth === 0
  );
}

export function buildCanvasFilterString(grade: ColorGrade): string {
  if (isIdentityGrade(grade)) return 'none';
  const parts: string[] = [];
  if (grade.brightness !== 0) parts.push(`brightness(${Math.max(20, 100 + grade.brightness)}%)`);
  if (grade.contrast !== 0) parts.push(`contrast(${Math.max(20, 100 + grade.contrast)}%)`);
  if (grade.saturation !== 0) parts.push(`saturate(${Math.max(0, 100 + grade.saturation)}%)`);
  if (grade.warmth > 0) parts.push(`sepia(${Math.min(45, Math.round(grade.warmth * 0.75))}%)`);
  if (grade.warmth < 0) parts.push(`hue-rotate(${Math.round(grade.warmth * 0.5)}deg)`);
  return parts.length ? parts.join(' ') : 'none';
}

export function hasVideoOverlay(o: VideoOverlay): boolean {
  return Boolean(o.topText.trim() || o.bottomText.trim() || o.cornerTag.trim());
}

export function hasActiveVideoEdits(opts: {
  cropPreset?: CropPreset;
  hasCrop?: boolean;
  grade: ColorGrade;
  overlay: VideoOverlay;
  segments: ClipSegment[];
  durationSec: number;
}): boolean {
  const merged = keptSegments(opts.segments);
  const multiCut = merged.length > 1;
  const cropActive =
    opts.hasCrop !== undefined ? opts.hasCrop : opts.cropPreset !== undefined && opts.cropPreset !== 'original';
  return (
    cropActive ||
    !isIdentityGrade(opts.grade) ||
    hasVideoOverlay(opts.overlay) ||
    multiCut
  );
}

export function drawVideoOverlay(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  overlay: VideoOverlay,
): void {
  const top = overlay.topText.trim();
  const bottom = overlay.bottomText.trim();
  const corner = overlay.cornerTag.trim();
  if (!top && !bottom && !corner) return;

  ctx.save();
  const baseFontSize = Math.max(18, Math.round(Math.min(w, h) * 0.068));

  const paintCaption = (text: string, y: number, baseline: CanvasTextBaseline) => {
    if (overlay.style === 'meme') {
      const upper = text.toUpperCase();
      ctx.font = `900 ${baseFontSize}px Impact, "Arial Black", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = baseline;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(3, Math.round(baseFontSize * 0.14));
      ctx.fillStyle = '#ffffff';
      ctx.strokeText(upper, w / 2, y, w * 0.92);
      ctx.fillText(upper, w / 2, y, w * 0.92);
    } else {
      const size = Math.max(15, Math.round(baseFontSize * 0.72));
      ctx.font = `700 ${size}px system-ui, sans-serif`;
      const metrics = ctx.measureText(text);
      const padX = Math.round(size * 0.75);
      const padY = Math.round(size * 0.45);
      const boxW = Math.min(w * 0.92, metrics.width + padX * 2);
      const boxH = size + padY * 2;
      const boxY = baseline === 'top' ? y - padY * 0.35 : y - boxH + padY * 0.35;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.beginPath();
      ctx.roundRect((w - boxW) / 2, boxY, boxW, boxH, 10);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, boxY + boxH / 2, w * 0.88);
    }
  };

  if (top) paintCaption(top, Math.round(h * 0.05), 'top');
  if (bottom) paintCaption(bottom, Math.round(h * 0.95), 'bottom');

  if (corner) {
    const tagSize = Math.max(12, Math.round(Math.min(w, h) * 0.03));
    ctx.font = `700 ${tagSize}px system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const x = Math.round(w * 0.96);
    const y = Math.round(h * 0.04);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    const tw = ctx.measureText(corner).width;
    ctx.fillRect(x - tw - 14, y - 5, tw + 20, tagSize + 12);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(corner, x - 4, y);
  }
  ctx.restore();
}
