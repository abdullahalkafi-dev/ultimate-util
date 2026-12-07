import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  WebMOutputFormat,
} from 'mediabunny';
import type { HardwareProfile, PerformanceMode } from './hardware';
import {
  buildCanvasFilterString,
  drawVideoOverlay,
  hasVideoOverlay,
  isIdentityGrade,
  type ColorGrade,
  type CropRect,
  type VideoOverlay,
} from './themes';

export type ExportQualityTier = 'high' | 'balanced' | 'compact';

export interface WebCodecsExportRequest {
  file: File;
  format: 'mp4' | 'webm';
  startSec: number;
  endSec: number;
  crop: CropRect | null;
  maxHeight: number | null;
  grade: ColorGrade;
  overlay: VideoOverlay;
  qualityTier: ExportQualityTier;
  mode: PerformanceMode;
  profile: HardwareProfile;
  streamCopy: boolean;
  onProgress?: (pct: number) => void;
  onReadyCancel?: (cancel: () => Promise<void>) => void;
}

export async function runWebCodecsExport(req: WebCodecsExportRequest): Promise<{ bytes: Uint8Array; engineUsed: string }> {
  const input = new Input({
    source: new BlobSource(req.file),
    formats: ALL_FORMATS,
  });

  const target = new BufferTarget();
  const outputFormat =
    req.format === 'webm'
      ? new WebMOutputFormat()
      : new Mp4OutputFormat({
          // Eco mode avoids buffering the full output chunks before header rewrite when possible
          fastStart: req.mode === 'eco' ? false : 'in-memory',
        });

  const output = new Output({
    format: outputFormat,
    target,
  });

  const needsCanvasProcess = !isIdentityGrade(req.grade) || hasVideoOverlay(req.overlay);
  const quality =
    req.qualityTier === 'high' ? QUALITY_HIGH : req.qualityTier === 'compact' ? QUALITY_LOW : QUALITY_MEDIUM;
  const hwAccel: 'prefer-hardware' | 'prefer-software' | 'no-preference' =
    req.profile.preferredEngine === 'webcodecs-gpu' ? 'prefer-hardware' : 'no-preference';

  let reusableCanvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  let reusableCtx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null = null;
  const filterCss = buildCanvasFilterString(req.grade);

  const needsTranscode = needsCanvasProcess || Boolean(req.crop) || Boolean(req.maxHeight) || !req.streamCopy;

  try {
    const conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      showWarnings: false,
      trim:
        req.endSec > req.startSec
          ? { start: Math.max(0, req.startSec), end: req.endSec }
          : undefined,
      copy: req.streamCopy && !needsTranscode ? { mode: 'preferred' } : false,
      video: (track) => {
        const trackW = Math.max(2, track.displayWidth & ~1);
        const trackH = Math.max(2, track.displayHeight & ~1);
        let safeCrop: { left: number; top: number; width: number; height: number } | undefined;
        if (req.crop) {
          const left = Math.max(0, Math.min(trackW - 2, req.crop.x & ~1));
          const top = Math.max(0, Math.min(trackH - 2, req.crop.y & ~1));
          const width = Math.max(2, Math.min(trackW - left, req.crop.w & ~1));
          const height = Math.max(2, Math.min(trackH - top, req.crop.h & ~1));
          safeCrop = { left, top, width, height };
        }
        const baseW = safeCrop ? safeCrop.width : track.displayWidth;
        const baseH = safeCrop ? safeCrop.height : track.displayHeight;
        let targetH: number | undefined;
        let targetW: number | undefined;
        if (req.maxHeight && baseH > req.maxHeight) {
          targetH = req.maxHeight & ~1;
          targetW = Math.max(2, Math.round((baseW * targetH) / Math.max(1, baseH)) & ~1);
        }

        return {
          crop: safeCrop,
          width: targetW,
          height: targetH,
          codec: req.format === 'webm' ? 'vp9' : 'avc',
          quality,
          hardwareAcceleration: hwAccel,
          forceTranscode: needsTranscode,
          process: needsCanvasProcess
            ? (sample) => {
                const w = sample.displayWidth;
                const h = sample.displayHeight;
                if (!reusableCanvas || reusableCanvas.width !== w || reusableCanvas.height !== h) {
                  reusableCanvas =
                    typeof OffscreenCanvas !== 'undefined'
                      ? new OffscreenCanvas(w, h)
                      : Object.assign(document.createElement('canvas'), { width: w, height: h });
                  reusableCtx = reusableCanvas.getContext('2d') as
                    | OffscreenCanvasRenderingContext2D
                    | CanvasRenderingContext2D
                    | null;
                }
                if (!reusableCtx || !reusableCanvas) return sample;
                reusableCtx.clearRect(0, 0, w, h);
                if ('filter' in reusableCtx) {
                  reusableCtx.filter = filterCss;
                }
                sample.draw(reusableCtx, 0, 0, w, h);
                if ('filter' in reusableCtx) {
                  reusableCtx.filter = 'none';
                }
                drawVideoOverlay(reusableCtx, w, h, req.overlay);
                return reusableCanvas;
              }
            : undefined,
        };
      },
      audio: {
        codec: req.format === 'webm' ? 'opus' : 'aac',
        forceTranscode: !req.streamCopy,
      },
    });

    if (!conversion.isValid) {
      const reasons = conversion.discardedTracks.map((d) => `${d.track.type}: ${d.reason}`).join(', ');
      throw new Error(`WebCodecs cannot export this combination (${reasons || 'unsupported codec'}).`);
    }

    conversion.onProgress = (progress) => {
      req.onProgress?.(Math.min(100, Math.max(0, progress * 100)));
    };

    req.onReadyCancel?.(() => conversion.cancel());
    await conversion.execute();

    const buf = target.buffer;
    if (!buf) throw new Error('WebCodecs export produced an empty buffer.');

    const engineUsed =
      req.streamCopy && !needsTranscode
        ? 'Instant Stream Copy'
        : req.profile.preferredEngine === 'webcodecs-gpu'
          ? 'GPU WebCodecs'
          : 'CPU WebCodecs';

    return { bytes: new Uint8Array(buf), engineUsed };
  } finally {
    input.dispose();
  }
}
