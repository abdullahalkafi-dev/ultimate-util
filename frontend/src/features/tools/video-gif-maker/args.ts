import {
  hasVideoOverlay,
  isIdentityGrade,
  keptSegments,
  type ClipSegment,
  type ColorGrade,
  type CropRect,
  type VideoOverlay,
} from './themes';

export type AudioAction = 'mute' | 'extract-mp3' | 'extract-wav' | 'extract-aac' | 'normalize' | 'volume';
export type ConvertFormat = 'mp4' | 'webm';
export type ConvertResolution = 'original' | '1080' | '720' | '480';
export type GifDither = 'bayer' | 'floyd_steinberg' | 'none';

export function buildTrimArgs(opts: {
  inputName: string;
  outputName: string;
  startSec: number;
  endSec: number;
  accurate: boolean;
}): string[] {
  const args = ['-ss', opts.startSec.toFixed(3), '-to', opts.endSec.toFixed(3), '-i', opts.inputName];
  if (opts.accurate) {
    args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-c:a', 'aac');
  } else {
    args.push('-c', 'copy', '-avoid_negative_ts', 'make_zero');
  }
  args.push(opts.outputName);
  return args;
}

export function buildAudioArgs(opts: {
  inputName: string;
  outputName: string;
  action: AudioAction;
  volumeDb?: number;
}): string[] {
  switch (opts.action) {
    case 'mute':
      return ['-i', opts.inputName, '-c:v', 'copy', '-an', opts.outputName];
    case 'extract-mp3':
      return ['-i', opts.inputName, '-vn', '-c:a', 'libmp3lame', '-q:a', '2', opts.outputName];
    case 'extract-wav':
      return ['-i', opts.inputName, '-vn', '-c:a', 'pcm_s16le', opts.outputName];
    case 'extract-aac':
      return ['-i', opts.inputName, '-vn', '-c:a', 'aac', '-b:a', '192k', opts.outputName];
    case 'normalize':
      return ['-i', opts.inputName, '-c:v', 'copy', '-af', 'loudnorm', opts.outputName];
    case 'volume': {
      const db = opts.volumeDb ?? 0;
      return ['-i', opts.inputName, '-c:v', 'copy', '-af', `volume=${db}dB`, opts.outputName];
    }
  }
}

export function buildConvertArgs(opts: {
  inputName: string;
  outputName: string;
  format: ConvertFormat;
  resolution: ConvertResolution;
  crf?: number;
}): string[] {
  const args = ['-i', opts.inputName];
  if (opts.resolution !== 'original') {
    // Keep aspect ratio and force even dimensions for YUV420p encoders
    args.push('-vf', `scale=-2:'min(${opts.resolution},ih)'`);
  }
  if (opts.format === 'webm') {
    const crf = opts.crf ?? 32;
    args.push('-c:v', 'libvpx', '-crf', String(crf), '-b:v', '1M', '-c:a', 'libvorbis');
  } else {
    const crf = opts.crf ?? 23;
    args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'aac');
  }
  args.push(opts.outputName);
  return args;
}

export function buildGifArgs(opts: {
  inputName: string;
  outputName: string;
  startSec: number;
  endSec: number;
  fps: number;
  width: number;
  dither: GifDither;
  loop: number;
  crop?: CropRect | null;
}): string[] {
  const fps = Math.max(1, Math.min(30, Math.round(opts.fps)));
  const width = Math.max(120, Math.min(1280, Math.round(opts.width)));
  const paletteUse =
    opts.dither === 'none' ? 'paletteuse=dither=none' : `paletteuse=dither=${opts.dither}`;
  const cropPrefix = opts.crop ? `crop=${opts.crop.w}:${opts.crop.h}:${opts.crop.x}:${opts.crop.y},` : '';
  const filterGraph = `[0:v]${cropPrefix}fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]${paletteUse}`;
  return [
    '-ss',
    opts.startSec.toFixed(3),
    '-to',
    opts.endSec.toFixed(3),
    '-i',
    opts.inputName,
    '-filter_complex',
    filterGraph,
    '-loop',
    String(Math.max(0, Math.round(opts.loop))),
    opts.outputName,
  ];
}

/**
 * Builds an FFmpeg fallback CLI command for multi-segment cuts, crop, color adjustments, and scaling.
 */
export function buildFfmpegEditArgs(opts: {
  inputName: string;
  outputName: string;
  segments: ClipSegment[];
  crop: CropRect | null;
  grade: ColorGrade;
  maxHeight?: number | null;
  crf?: number;
  format: ConvertFormat;
  overlay?: VideoOverlay;
}): string[] {
  const kept = keptSegments(opts.segments);
  const vFilters: string[] = [];

  if (opts.crop) {
    vFilters.push(`crop=${opts.crop.w}:${opts.crop.h}:${opts.crop.x}:${opts.crop.y}`);
  }
  if (opts.maxHeight) {
    vFilters.push(`scale=-2:'min(${opts.maxHeight},ih)'`);
  }
  if (!isIdentityGrade(opts.grade)) {
    const brightness = Number((opts.grade.brightness / 200).toFixed(3));
    const contrast = Number((1 + opts.grade.contrast / 100).toFixed(3));
    const saturation = Number(Math.max(0, 1 + opts.grade.saturation / 100).toFixed(3));
    vFilters.push(`eq=brightness=${brightness}:contrast=${contrast}:saturation=${saturation}`);
    if (opts.grade.warmth > 0) {
      const rBoost = Number((opts.grade.warmth * 0.004).toFixed(3));
      const bDrop = Number((-opts.grade.warmth * 0.004).toFixed(3));
      vFilters.push(`colorbalance=rs=${rBoost}:bs=${bDrop}`);
    } else if (opts.grade.warmth < 0) {
      const bBoost = Number((-opts.grade.warmth * 0.004).toFixed(3));
      const rDrop = Number((opts.grade.warmth * 0.004).toFixed(3));
      vFilters.push(`colorbalance=rs=${rDrop}:bs=${bBoost}`);
    }
  }

  const encodeFlags =
    opts.format === 'webm'
      ? ['-c:v', 'libvpx', '-crf', String(opts.crf ?? 30), '-b:v', '1.5M', '-c:a', 'libvorbis']
      : ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', String(opts.crf ?? 22), '-pix_fmt', 'yuv420p', '-c:a', 'aac'];

  // Single continuous kept range: fast -ss / -to + -vf
  if (kept.length <= 1) {
    const seg = kept[0];
    const args: string[] = [];
    if (seg) {
      args.push('-ss', seg.startSec.toFixed(3), '-to', seg.endSec.toFixed(3));
    }
    args.push('-i', opts.inputName);
    if (vFilters.length > 0) {
      args.push('-vf', vFilters.join(','));
    }
    args.push(...encodeFlags, opts.outputName);
    return args;
  }

  // Multi-segment timeline: concat via filter_complex
  const chains: string[] = [];
  const concatInputs: string[] = [];
  kept.forEach((seg, i) => {
    const post = vFilters.length > 0 ? `,${vFilters.join(',')}` : '';
    chains.push(`[0:v]trim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},setpts=PTS-STARTPTS${post}[v${i}]`);
    chains.push(`[0:a]atrim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
    concatInputs.push(`[v${i}][a${i}]`);
  });
  chains.push(`${concatInputs.join('')}concat=n=${kept.length}:v=1:a=1[outv][outa]`);

  // Ensure valid UTF-8 even if overlay text exists in caller (canvas WebCodecs renders overlays directly)
  void hasVideoOverlay;

  return ['-i', opts.inputName, '-filter_complex', chains.join(';'), '-map', '[outv]', '-map', '[outa]', ...encodeFlags, opts.outputName];
}
