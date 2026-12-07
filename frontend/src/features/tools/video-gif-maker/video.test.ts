import { describe, expect, it } from 'vitest';
import { buildAudioArgs, buildConvertArgs, buildFfmpegEditArgs, buildGifArgs, buildTrimArgs } from './args';
import { classifyHardware, computeLiveEta, estimateRenderPlan, formatDurationShort } from './hardware';
import {
  applyEdgeInset,
  buildCanvasFilterString,
  computeCropRect,
  createInitialSegments,
  DEFAULT_COLOR_GRADE,
  EMPTY_OVERLAY,
  FULL_CROP,
  hasActiveVideoEdits,
  keptDuration,
  keptSegments,
  normalizedCropFromPreset,
  normalizedCropToPixelRect,
  splitSegmentsAt,
  toggleSegmentKeep,
} from './themes';
import { clampRange, estimateOutputBytes, formatTimestamp, parseTimestamp } from './time';

describe('video-gif-maker time & range helpers', () => {
  it('parses and formats timestamps reliably', () => {
    expect(parseTimestamp('12.5')).toBeCloseTo(12.5);
    expect(parseTimestamp('01:05.250')).toBeCloseTo(65.25);
    expect(parseTimestamp('1:02:03')).toBeCloseTo(3723);
    expect(parseTimestamp('bad')).toBeNull();
    expect(parseTimestamp('-5')).toBeNull();

    expect(formatTimestamp(65.25)).toBe('01:05.250');
    expect(formatTimestamp(3723.5)).toBe('01:02:03.500');
  });

  it('clamps timeline ranges inside duration bounds', () => {
    expect(clampRange(-2, 99, 10)).toEqual({ start: 0, end: 10 });
    expect(clampRange(4, 2, 10)).toEqual({ start: 4, end: 4.1 });
    expect(clampRange(0, 5, 0)).toEqual({ start: 0, end: 0 });
  });

  it('estimates proportional trim size and flags heavy GIF configurations', () => {
    const trimBytes = estimateOutputBytes({
      mode: 'trim',
      durationSec: 5,
      sourceBytes: 20_000_000,
      sourceDurationSec: 20,
    });
    expect(trimBytes).toBe(5_000_000);

    const heavyGif = estimateOutputBytes({
      mode: 'gif',
      durationSec: 20,
      width: 720,
      fps: 24,
    });
    expect(heavyGif).toBeGreaterThan(10 * 1024 * 1024);

    const wavBytes = estimateOutputBytes({
      mode: 'audio',
      durationSec: 10,
      audioAction: 'extract-wav',
    });
    expect(wavBytes).toBe(1_764_000);
  });
});

describe('video-gif-maker FFmpeg command builders', () => {
  it('builds stream-copy and frame-accurate trim arguments', () => {
    expect(
      buildTrimArgs({ inputName: 'in.mp4', outputName: 'out.mp4', startSec: 1.5, endSec: 6, accurate: false }),
    ).toEqual(['-ss', '1.500', '-to', '6.000', '-i', 'in.mp4', '-c', 'copy', '-avoid_negative_ts', 'make_zero', 'out.mp4']);

    const reencode = buildTrimArgs({ inputName: 'in.mp4', outputName: 'out.mp4', startSec: 0, endSec: 4, accurate: true });
    expect(reencode).toContain('libx264');
    expect(reencode).toContain('ultrafast');
  });

  it('builds audio manipulation commands', () => {
    expect(buildAudioArgs({ inputName: 'in.mp4', outputName: 'muted.mp4', action: 'mute' })).toEqual([
      '-i', 'in.mp4', '-c:v', 'copy', '-an', 'muted.mp4',
    ]);
    expect(buildAudioArgs({ inputName: 'in.mp4', outputName: 'a.mp3', action: 'extract-mp3' })).toContain('libmp3lame');
    expect(buildAudioArgs({ inputName: 'in.mp4', outputName: 'v.mp4', action: 'volume', volumeDb: -6 })).toContain('volume=-6dB');
  });

  it('builds convert commands with aspect-preserving even scaling', () => {
    const mp4 = buildConvertArgs({
      inputName: 'in.mov',
      outputName: 'out.mp4',
      format: 'mp4',
      resolution: '720',
      crf: 24,
    });
    expect(mp4).toContain("scale=-2:'min(720,ih)'");
    expect(mp4).toContain('yuv420p');

    const webm = buildConvertArgs({
      inputName: 'in.mp4',
      outputName: 'out.webm',
      format: 'webm',
      resolution: 'original',
    });
    expect(webm).toContain('libvpx');
    expect(webm).toContain('libvorbis');
  });

  it('builds single-pass palettegen/paletteuse GIF filtergraph args', () => {
    const gif = buildGifArgs({
      inputName: 'in.mp4',
      outputName: 'clip.gif',
      startSec: 2,
      endSec: 5.5,
      fps: 12,
      width: 480,
      dither: 'bayer',
      loop: 0,
    });
    expect(gif[gif.indexOf('-filter_complex') + 1]).toContain('palettegen');
    expect(gif[gif.indexOf('-filter_complex') + 1]).toContain('paletteuse=dither=bayer');
    expect(gif).toContain('clip.gif');

    const croppedGif = buildGifArgs({
      inputName: 'in.mp4',
      outputName: 'clip.gif',
      startSec: 0,
      endSec: 3,
      fps: 10,
      width: 480,
      dither: 'bayer',
      loop: 0,
      crop: { x: 0, y: 0, w: 1280, h: 580 },
    });
    expect(croppedGif[croppedGif.indexOf('-filter_complex') + 1]).toContain('crop=1280:580:0:0,fps=10');
  });

  it('builds FFmpeg fallback edit args for multi-segment concat, crop, and color grade', () => {
    let segs = createInitialSegments(30);
    segs = splitSegmentsAt(segs, 10);
    segs = splitSegmentsAt(segs, 20);
    const middleId = segs[1]!.id;
    segs = toggleSegmentKeep(segs, middleId);
    const args = buildFfmpegEditArgs({
      inputName: 'in.mp4',
      outputName: 'edited.mp4',
      segments: segs,
      crop: { x: 100, y: 0, w: 608, h: 1080 },
      grade: { themeId: 'cinematic-warm', brightness: 10, contrast: 20, saturation: -10, warmth: 20 },
      maxHeight: 720,
      format: 'mp4',
    });
    const fc = args[args.indexOf('-filter_complex') + 1];
    expect(fc).toContain('concat=n=2:v=1:a=1');
    expect(fc).toContain('crop=608:1080:100:0');
    expect(fc).toContain('eq=');
  });
});

describe('hardware gating & performance estimation', () => {
  it('locks Balanced & Turbo on 4 GB RAM or mobile browsers and unlocks Turbo on 8+ GB GPU desktops', () => {
    const lowRam = classifyHardware({
      hasWebCodecs: true,
      hasHardwareEncode: true,
      hasWebGpu: false,
      hasWebGl2: true,
      cores: 4,
      deviceMemoryGb: 4,
      isMobile: false,
    });
    expect(lowRam.availableModes).toEqual(['eco']);
    expect(lowRam.recommendedMode).toBe('eco');
    expect(lowRam.lockedReasons.turbo).toBeTruthy();

    const phone = classifyHardware({
      hasWebCodecs: true,
      hasHardwareEncode: true,
      hasWebGpu: true,
      hasWebGl2: true,
      cores: 8,
      deviceMemoryGb: 8,
      isMobile: true,
    });
    expect(phone.availableModes).toEqual(['eco']);

    const powerhouse = classifyHardware({
      hasWebCodecs: true,
      hasHardwareEncode: true,
      hasWebGpu: true,
      hasWebGl2: true,
      cores: 16,
      deviceMemoryGb: 8,
      isMobile: false,
    });
    expect(powerhouse.preferredEngine).toBe('webcodecs-gpu');
    expect(powerhouse.availableModes).toEqual(['eco', 'balanced', 'turbo']);
    expect(powerhouse.recommendedMode).toBe('turbo');
  });

  it('estimates RAM & render duration across stream copy and GPU/CPU modes and tracks live ETA', () => {
    const gpuProfile = classifyHardware({
      hasWebCodecs: true,
      hasHardwareEncode: true,
      hasWebGpu: true,
      hasWebGl2: true,
      cores: 12,
      deviceMemoryGb: 8,
      isMobile: false,
    });
    const copyEst = estimateRenderPlan({
      mode: 'turbo',
      durationSec: 600,
      width: 1920,
      height: 1080,
      hasFilters: false,
      isStreamCopy: true,
      profile: gpuProfile,
    });
    expect(copyEst.estimatedRamMb).toBeLessThan(150);

    const turboEst = estimateRenderPlan({
      mode: 'turbo',
      durationSec: 600,
      width: 1920,
      height: 1080,
      hasFilters: true,
      isStreamCopy: false,
      profile: gpuProfile,
    });
    const ecoEst = estimateRenderPlan({
      mode: 'eco',
      durationSec: 600,
      width: 1920,
      height: 1080,
      hasFilters: true,
      isStreamCopy: false,
      profile: gpuProfile,
    });
    expect(turboEst.estimatedRamMb).toBeGreaterThan(ecoEst.estimatedRamMb);
    expect(turboEst.minSeconds).toBeLessThan(ecoEst.minSeconds);

    expect(computeLiveEta(25, 10)).toEqual({ etaSeconds: 30, speedLabel: '25%' });
    expect(computeLiveEta(1, 0.2)).toBeNull();
    expect(formatDurationShort(85)).toBe('1m 25s');
  });
});

describe('video crop, timeline segments & themes', () => {
  it('computes even-pixel clamped crop rectangles for aspect presets', () => {
    const portrait = computeCropRect(1920, 1080, '9:16', 0, 0);
    expect(portrait.w % 2).toBe(0);
    expect(portrait.h % 2).toBe(0);
    expect(portrait.h).toBe(1080);
    expect(portrait.w).toBeCloseTo(608, -1);

    const panned = computeCropRect(1920, 1080, '1:1', 1, 0);
    expect(panned.x + panned.w).toBeLessThanOrEqual(1920);
  });

  it('splits and toggles clip segments while keeping at least one kept segment', () => {
    let segs = createInitialSegments(20);
    segs = splitSegmentsAt(segs, 6);
    segs = splitSegmentsAt(segs, 12);
    expect(segs).toHaveLength(3);
    segs = toggleSegmentKeep(segs, segs[1]!.id);
    expect(keptSegments(segs)).toHaveLength(2);
    expect(keptDuration(segs)).toBeCloseTo(14);

    // Turning off last remaining segment should keep one active
    segs = toggleSegmentKeep(segs, segs[0]!.id);
    expect(keptSegments(segs)).toHaveLength(1);
    segs = toggleSegmentKeep(segs, segs[2]!.id);
    expect(keptSegments(segs)).toHaveLength(1);
  });

  it('supports freeform normalized edge insets and maps to even pixel crop rectangles', () => {
    expect(normalizedCropToPixelRect(1920, 1080, FULL_CROP)).toBeNull();

    // Trim bottom 15% strip and top 5% strip off 1920x1080
    let norm = applyEdgeInset(FULL_CROP, 'bottom', 0.15);
    norm = applyEdgeInset(norm, 'top', 0.05);
    const rect = normalizedCropToPixelRect(1920, 1080, norm);
    expect(rect).not.toBeNull();
    expect(rect!.x).toBe(0);
    expect(rect!.w).toBe(1920);
    expect(rect!.y % 2).toBe(0);
    expect(rect!.h % 2).toBe(0);
    expect(rect!.h).toBeLessThan(1080);
    expect(rect!.y + rect!.h).toBeLessThanOrEqual(1080);

    // Edge inset clamps so remaining region never collapses below minSize
    const extreme = applyEdgeInset(FULL_CROP, 'bottom', 0.99);
    expect(extreme.h).toBeGreaterThanOrEqual(0.049);

    const portraitNorm = normalizedCropFromPreset(1920, 1080, '9:16');
    const portraitRect = normalizedCropToPixelRect(1920, 1080, portraitNorm);
    expect(portraitRect).not.toBeNull();
    expect(portraitRect!.h).toBe(1080);
    expect(portraitRect!.w).toBeCloseTo(608, -1);

    expect(
      hasActiveVideoEdits({
        cropPreset: 'free',
        hasCrop: false,
        grade: DEFAULT_COLOR_GRADE,
        overlay: EMPTY_OVERLAY,
        segments: createInitialSegments(10),
        durationSec: 10,
      }),
    ).toBe(false);
    expect(
      hasActiveVideoEdits({
        cropPreset: 'free',
        hasCrop: true,
        grade: DEFAULT_COLOR_GRADE,
        overlay: EMPTY_OVERLAY,
        segments: createInitialSegments(10),
        durationSec: 10,
      }),
    ).toBe(true);
  });

  it('builds CSS/Canvas filter strings for color themes', () => {
    expect(buildCanvasFilterString(DEFAULT_COLOR_GRADE)).toBe('none');
    expect(
      buildCanvasFilterString({ themeId: 'vibrant-meme', brightness: 6, contrast: 18, saturation: 36, warmth: 6 }),
    ).toContain('saturate(136%)');
    expect(EMPTY_OVERLAY.topText).toBe('');
  });
});
