'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banner, DropZone, EmptyState, ErrorBanner, Field, Icon, ProgressBar, SegmentedControl, SliderField, StatTile, Tabs, useToast,
} from '@/components/ui';
import { downloadBlob, formatBytes, outputName, readFirstBytes, sniffType } from '@/lib/files';
import {
  buildAudioArgs, buildConvertArgs, buildFfmpegEditArgs, buildGifArgs, buildTrimArgs,
  type AudioAction, type ConvertFormat, type ConvertResolution, type GifDither,
} from './args';
import { runFfmpegJob, terminateFfmpeg } from './ffmpegClient';
import {
  computeLiveEta, defaultHardwareProfile, estimateRenderPlan, formatDurationShort, MODE_INFO, probeHardware,
  type HardwareProfile, type PerformanceMode,
} from './hardware';
import {
  applyEdgeInset, buildCanvasFilterString, clampNormalizedCrop, COLOR_THEMES, createInitialSegments,
  CROP_PRESETS, DEFAULT_COLOR_GRADE, EMPTY_OVERLAY, FULL_CROP, hasActiveVideoEdits, keptDuration,
  keptSegments, normalizedCropFromPreset, normalizedCropToPixelRect, splitSegmentsAt, toggleSegmentKeep,
  type ClipSegment, type ColorGrade, type CropPreset, type NormalizedCrop, type VideoOverlay,
} from './themes';
import { clampRange, estimateOutputBytes, formatTimestamp, parseTimestamp } from './time';
import { runWebCodecsExport, type ExportQualityTier } from './webcodecsEngine';
import styles from './styles.module.css';

type EditorTab = 'edit' | 'audio' | 'convert' | 'gif';
type CropDragHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

interface SourceMedia {
  file: File;
  url: string;
  name: string;
  size: number;
  isAudioOnly: boolean;
}

interface OutputResult {
  blob: Blob;
  url: string;
  filename: string;
  kind: 'video' | 'audio' | 'gif';
  engineUsed: string;
}

const ACCEPT_MEDIA = [
  'video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska',
  'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', '.mov', '.mkv',
];
const HARD_WARN_BYTES = 1500 * 1024 * 1024;
const PERF_MODES: PerformanceMode[] = ['eco', 'balanced', 'turbo'];

function writeWavToneBuffer(seconds = 3): File {
  const sampleRate = 22050;
  const numSamples = Math.floor(sampleRate * seconds);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const freq = 261.63 + Math.floor(t * 2) * 65;
    const sample = Math.sin(2 * Math.PI * freq * t) * 0.35;
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  return new File([buffer], 'sample-tone.wav', { type: 'audio/wav' });
}

async function createSampleClipFile(): Promise<File> {
  if (typeof MediaRecorder === 'undefined') {
    return writeWavToneBuffer(3);
  }
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 360;
  const ctx = c.getContext('2d');
  if (!ctx || typeof c.captureStream !== 'function') {
    return writeWavToneBuffer(3);
  }

  try {
    const stream = c.captureStream(24);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const done = new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
    });
    rec.start();
    const start = performance.now();
    await new Promise<void>((resolve) => {
      const drawFrame = () => {
        const elapsed = (performance.now() - start) / 1000;
        const grad = ctx.createLinearGradient(0, 0, c.width, c.height);
        grad.addColorStop(0, '#0f172a');
        grad.addColorStop(1, '#1e3a8a');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, c.width, c.height);
        const x = 90 + ((Math.sin(elapsed * 2.4) + 1) / 2) * 420;
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(x, 180, 48, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 24px system-ui, sans-serif';
        ctx.fillText(`Demo Clip · ${elapsed.toFixed(1)}s`, 28, 46);
        if (elapsed < 3.0) {
          requestAnimationFrame(drawFrame);
        } else {
          rec.stop();
          resolve();
        }
      };
      requestAnimationFrame(drawFrame);
    });
    const blob = await done;
    return new File([blob], 'sample-tutorial.webm', { type: 'video/webm' });
  } catch {
    return writeWavToneBuffer(3);
  }
}

export default function VideoGifMakerTool() {
  const toast = useToast();
  const [profile, setProfile] = useState<HardwareProfile>(() => defaultHardwareProfile());
  const [perfMode, setPerfMode] = useState<PerformanceMode>('eco');

  const [source, setSource] = useState<SourceMedia | null>(null);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });
  const [durationSec, setDurationSec] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [startText, setStartText] = useState('00:00.000');
  const [endText, setEndText] = useState('00:00.000');
  const [segments, setSegments] = useState<ClipSegment[]>([]);

  const [tab, setTab] = useState<EditorTab>('edit');

  // Edit & Trim controls
  const [editFormat, setEditFormat] = useState<ConvertFormat>('mp4');
  const [editQuality, setEditQuality] = useState<ExportQualityTier>('balanced');
  const [editMaxHeight, setEditMaxHeight] = useState<'original' | '1080' | '720' | '480'>('original');
  const [streamCopyTrim, setStreamCopyTrim] = useState(true);
  const [cropPreset, setCropPreset] = useState<CropPreset>('original');
  const [normCrop, setNormCrop] = useState<NormalizedCrop>(FULL_CROP);
  const [showCropHandles, setShowCropHandles] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [grade, setGrade] = useState<ColorGrade>(DEFAULT_COLOR_GRADE);
  const [overlay, setOverlay] = useState<VideoOverlay>(EMPTY_OVERLAY);

  // Audio controls
  const [audioAction, setAudioAction] = useState<AudioAction>('mute');
  const [volumeDb, setVolumeDb] = useState(0);

  // Convert controls
  const [convertFormat, setConvertFormat] = useState<ConvertFormat>('mp4');
  const [convertRes, setConvertRes] = useState<ConvertResolution>('original');
  const [convertCrf, setConvertCrf] = useState(23);

  // GIF controls
  const [gifWidth, setGifWidth] = useState(480);
  const [gifFps, setGifFps] = useState(12);
  const [gifDither, setGifDither] = useState<GifDither>('bayer');
  const [gifLoop, setGifLoop] = useState(0);

  const [progress, setProgress] = useState<number | null>(null);
  const [renderLabel, setRenderLabel] = useState('Processing…');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [result, setResult] = useState<OutputResult | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mediaStageRef = useRef<HTMLDivElement | null>(null);
  const cropDragRef = useRef<{
    handle: CropDragHandle;
    startX: number;
    startY: number;
    startCrop: NormalizedCrop;
    stageW: number;
    stageH: number;
    lockedRatio: number | null;
  } | null>(null);
  const cancelWebCodecsRef = useRef<(() => Promise<void>) | null>(null);
  const renderStartedAtRef = useRef<number | null>(null);

  useEffect(() => {
    void probeHardware().then((p) => {
      setProfile(p);
      setPerfMode(p.recommendedMode);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (source?.url) URL.revokeObjectURL(source.url);
    };
  }, [source]);

  useEffect(() => {
    return () => {
      if (result?.url) URL.revokeObjectURL(result.url);
    };
  }, [result]);

  useEffect(() => {
    if (progress === null) {
      renderStartedAtRef.current = null;
      setElapsedSec(0);
      return;
    }
    if (!renderStartedAtRef.current) {
      renderStartedAtRef.current = Date.now();
    }
    const id = window.setInterval(() => {
      if (renderStartedAtRef.current) {
        setElapsedSec((Date.now() - renderStartedAtRef.current) / 1000);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [progress]);

  const handleFile = useCallback(async (file: File) => {
    setError(null);
    setWarning(null);
    setResult(null);
    setLogs([]);

    const head = await readFirstBytes(file, 32);
    const sniffed = sniffType(head);
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isAudioOnly =
      file.type.startsWith('audio/') || ['mp3', 'wav', 'aac', 'm4a', 'ogg', 'flac'].includes(ext);

    if (!isAudioOnly && sniffed === 'unknown' && !['mov', 'mkv', 'avi', 'mp4', 'webm'].includes(ext)) {
      setError(`Unsupported file "${file.name}". Drop an MP4, WebM, MOV, MKV or audio file.`);
      return;
    }

    if (file.size > HARD_WARN_BYTES) {
      setWarning(
        `Very large file (${formatBytes(file.size)}): stream-copy cuts stay instant, whereas re-encoding long files works best in Balanced or Turbo desktop mode.`,
      );
    }

    if (isAudioOnly) {
      setTab('audio');
      setAudioAction('extract-mp3');
    }

    setCropPreset('original');
    setNormCrop({ ...FULL_CROP });
    setShowCropHandles(true);
    setIsPlaying(false);
    setGrade(DEFAULT_COLOR_GRADE);
    setOverlay(EMPTY_OVERLAY);
    setDurationSec(0);
    setSegments([]);

    const url = URL.createObjectURL(file);
    setSource({ file, url, name: file.name, size: file.size, isAudioOnly });
  }, []);

  const syncLoadedMetadata = (dur: number, w?: number, h?: number) => {
    if (w && h && w > 0 && h > 0) {
      setVideoDims({ w, h });
    }
    const clean = Number.isFinite(dur) && dur > 0 ? dur : 0;
    setDurationSec(clean);
    setStartSec(0);
    setEndSec(clean);
    setStartText(formatTimestamp(0));
    setEndText(formatTimestamp(clean));
    setSegments(createInitialSegments(clean));
  };

  const applyRange = (nextStart: number, nextEnd: number) => {
    const clamped = clampRange(nextStart, nextEnd, durationSec);
    setStartSec(clamped.start);
    setEndSec(clamped.end);
    setStartText(formatTimestamp(clamped.start));
    setEndText(formatTimestamp(clamped.end));
    setSegments([{ id: 'range-0', startSec: clamped.start, endSec: clamped.end, keep: true }]);
  };

  const cropRect = useMemo(
    () => (cropPreset === 'original' ? null : normalizedCropToPixelRect(videoDims.w, videoDims.h, normCrop)),
    [cropPreset, normCrop, videoDims.h, videoDims.w],
  );

  const mergedKept = useMemo(() => keptSegments(segments), [segments]);
  const activeDuration = useMemo(() => {
    if (tab === 'edit' && segments.length > 0) return Math.max(0.1, keptDuration(segments));
    if (tab === 'gif') return Math.max(0.1, endSec - startSec);
    return Math.max(0.1, durationSec);
  }, [durationSec, endSec, segments, startSec, tab]);

  const anyVisualEdit = useMemo(
    () =>
      hasActiveVideoEdits({
        cropPreset,
        hasCrop: Boolean(cropRect),
        grade,
        overlay,
        segments,
        durationSec,
      }),
    [cropPreset, cropRect, durationSec, grade, overlay, segments],
  );

  const isStreamCopyActive =
    tab === 'edit' &&
    streamCopyTrim &&
    !anyVisualEdit &&
    editMaxHeight === 'original';

  const renderEstimate = useMemo(() => {
    const outW = cropRect ? cropRect.w : videoDims.w;
    const outH = editMaxHeight !== 'original' ? Math.min(cropRect ? cropRect.h : videoDims.h, Number(editMaxHeight)) : (cropRect ? cropRect.h : videoDims.h);
    return estimateRenderPlan({
      mode: perfMode,
      durationSec: activeDuration,
      width: outW,
      height: outH,
      hasFilters: anyVisualEdit || tab === 'gif',
      isStreamCopy: isStreamCopyActive,
      profile,
    });
  }, [activeDuration, anyVisualEdit, cropRect, editMaxHeight, isStreamCopyActive, perfMode, profile, tab, videoDims.h, videoDims.w]);

  const estimatedBytes = useMemo(() => {
    return estimateOutputBytes({
      mode: tab === 'edit' ? (isStreamCopyActive ? 'trim' : 'convert') : tab,
      durationSec: activeDuration,
      sourceBytes: source?.size,
      sourceDurationSec: durationSec,
      width: tab === 'gif' ? gifWidth : editMaxHeight === 'original' ? (cropRect?.w ?? videoDims.w) : Number(editMaxHeight),
      fps: gifFps,
      crf: tab === 'convert' ? convertCrf : editQuality === 'high' ? 19 : editQuality === 'compact' ? 28 : 23,
      audioAction,
    });
  }, [activeDuration, audioAction, convertCrf, cropRect?.w, durationSec, editMaxHeight, editQuality, gifFps, gifWidth, isStreamCopyActive, source?.size, tab, videoDims.w]);

  const previewFilterCss = useMemo(() => buildCanvasFilterString(grade), [grade]);

  const cropModeActive = cropPreset !== 'original' && (tab === 'edit' || tab === 'gif');

  const cropBoxStyle = useMemo(() => {
    if (cropPreset === 'original') return null;
    return {
      left: `${normCrop.x * 100}%`,
      top: `${normCrop.y * 100}%`,
      width: `${normCrop.w * 100}%`,
      height: `${normCrop.h * 100}%`,
    };
  }, [cropPreset, normCrop]);

  const selectCropPreset = (preset: CropPreset) => {
    setCropPreset(preset);
    if (preset === 'original') {
      setNormCrop({ ...FULL_CROP });
      return;
    }
    setShowCropHandles(true);
    if (preset === 'free') {
      return;
    }
    setNormCrop(normalizedCropFromPreset(videoDims.w, videoDims.h, preset));
  };

  const updateEdgeCut = (edge: 'top' | 'bottom' | 'left' | 'right', pct: number) => {
    if (cropPreset !== 'free') setCropPreset('free');
    setShowCropHandles(true);
    setNormCrop((prev) => applyEdgeInset(prev, edge, pct / 100));
  };

  const startCropDrag = (handle: CropDragHandle, e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const stage = mediaStageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const lockedRatio =
      ['nw', 'ne', 'sw', 'se'].includes(handle)
        ? (CROP_PRESETS.find((p) => p.id === cropPreset)?.ratio ?? null)
        : null;

    if (['n', 's', 'e', 'w'].includes(handle) && cropPreset !== 'free') {
      setCropPreset('free');
    }

    cropDragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: normCrop,
      stageW: rect.width,
      stageH: rect.height,
      lockedRatio,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const moveCropDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = cropDragRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.startX) / drag.stageW;
    const dy = (e.clientY - drag.startY) / drag.stageH;
    const sc = drag.startCrop;
    const min = 0.05;

    if (drag.handle === 'move') {
      const nx = Math.max(0, Math.min(1 - sc.w, sc.x + dx));
      const ny = Math.max(0, Math.min(1 - sc.h, sc.y + dy));
      setNormCrop({ x: nx, y: ny, w: sc.w, h: sc.h });
      return;
    }

    let left = sc.x;
    let top = sc.y;
    let right = sc.x + sc.w;
    let bottom = sc.y + sc.h;

    if (drag.handle.includes('w')) left = Math.max(0, Math.min(right - min, sc.x + dx));
    if (drag.handle.includes('e')) right = Math.min(1, Math.max(left + min, right + dx));
    if (drag.handle.includes('n')) top = Math.max(0, Math.min(bottom - min, sc.y + dy));
    if (drag.handle.includes('s')) bottom = Math.min(1, Math.max(top + min, bottom + dy));

    if (drag.lockedRatio && videoDims.w > 0 && videoDims.h > 0) {
      let nw = right - left;
      let nh = (nw * videoDims.w) / (drag.lockedRatio * videoDims.h);
      if (drag.handle.includes('n')) {
        top = bottom - nh;
        if (top < 0) {
          top = 0;
          nh = bottom;
          nw = (nh * videoDims.h * drag.lockedRatio) / videoDims.w;
          if (drag.handle.includes('w')) left = right - nw;
          else right = left + nw;
        }
      } else {
        bottom = top + nh;
        if (bottom > 1) {
          bottom = 1;
          nh = 1 - top;
          nw = (nh * videoDims.h * drag.lockedRatio) / videoDims.w;
          if (drag.handle.includes('w')) left = right - nw;
          else right = left + nw;
        }
      }
      if (left < 0) left = 0;
      if (right > 1) right = 1;
    }

    setNormCrop(clampNormalizedCrop({ x: left, y: top, w: right - left, h: bottom - top }, min));
  };

  const endCropDrag = () => {
    cropDragRef.current = null;
  };

  const handleRun = async () => {
    if (!source) return;
    setError(null);
    setResult(null);
    setLogs([]);
    setProgress(0);
    cancelWebCodecsRef.current = null;

    try {
      const inExt = source.name.split('.').pop()?.toLowerCase() || (source.isAudioOnly ? 'wav' : 'mp4');
      const inputName = `input.${inExt}`;

      if (tab === 'edit' && !source.isAudioOnly) {
        const singleSeg = mergedKept.length <= 1 ? mergedKept[0] : undefined;
        const canTryWebCodecs = profile.hasWebCodecs && mergedKept.length <= 1 && (!isStreamCopyActive || profile.hasWebCodecs);

        if (canTryWebCodecs) {
          setRenderLabel(`Rendering with ${renderEstimate.engineLabel}…`);
          try {
            const { bytes, engineUsed } = await runWebCodecsExport({
              file: source.file,
              format: editFormat,
              startSec: singleSeg ? singleSeg.startSec : startSec,
              endSec: singleSeg ? singleSeg.endSec : endSec,
              crop: cropRect,
              maxHeight: editMaxHeight === 'original' ? null : Number(editMaxHeight),
              grade,
              overlay,
              qualityTier: editQuality,
              mode: perfMode,
              profile,
              streamCopy: streamCopyTrim && !anyVisualEdit && editMaxHeight === 'original',
              onProgress: (pct) => setProgress(pct),
              onReadyCancel: (fn) => {
                cancelWebCodecsRef.current = fn;
              },
            });
            const outMime = editFormat === 'webm' ? 'video/webm' : 'video/mp4';
            const blob = new Blob([bytes.slice().buffer], { type: outMime });
            const url = URL.createObjectURL(blob);
            const friendlyName = outputName(source.name, anyVisualEdit ? 'edited' : 'trimmed', editFormat);
            setResult({ blob, url, filename: friendlyName, kind: 'video', engineUsed });
            toast(`Ready (${engineUsed}): ${friendlyName}`);
            return;
          } catch (wcErr) {
            const msg = wcErr instanceof Error ? wcErr.message : String(wcErr);
            if (msg.toLowerCase().includes('cancel')) {
              throw wcErr;
            }
            setLogs((prev) => [...prev, `WebCodecs bypassed (${msg}); falling back to FFmpeg WASM.`]);
          }
        }

        // FFmpeg fallback (handles multi-segment cuts, exotic codecs, or browsers without WebCodecs)
        setRenderLabel('Rendering with FFmpeg WASM (CPU fallback)…');
        const inputBytes = new Uint8Array(await source.file.arrayBuffer());
        const outName = isStreamCopyActive && mergedKept.length <= 1 ? `trimmed.${inExt}` : `edited.${editFormat}`;
        const args =
          isStreamCopyActive && mergedKept.length <= 1
            ? buildTrimArgs({
                inputName,
                outputName: outName,
                startSec: singleSeg ? singleSeg.startSec : startSec,
                endSec: singleSeg ? singleSeg.endSec : endSec,
                accurate: false,
              })
            : buildFfmpegEditArgs({
                inputName,
                outputName: outName,
                segments: mergedKept,
                crop: cropRect,
                grade,
                maxHeight: editMaxHeight === 'original' ? null : Number(editMaxHeight),
                crf: editQuality === 'high' ? 19 : editQuality === 'compact' ? 28 : 22,
                format: editFormat,
                overlay,
              });

        const outBytes = await runFfmpegJob({
          inputName,
          inputBytes,
          outputName: outName,
          args,
          onProgress: (pct) => setProgress(pct),
          onLog: (line) => setLogs((prev) => [...prev.slice(-140), line]),
        });
        const outExt = outName.split('.').pop()!;
        const outMime = outExt === 'webm' ? 'video/webm' : 'video/mp4';
        const blob = new Blob([outBytes.slice().buffer], { type: outMime });
        const url = URL.createObjectURL(blob);
        const friendlyName = outputName(source.name, isStreamCopyActive ? 'trimmed' : 'edited', outExt);
        setResult({
          blob,
          url,
          filename: friendlyName,
          kind: 'video',
          engineUsed: isStreamCopyActive ? 'FFmpeg Stream Copy' : 'FFmpeg WASM (CPU)',
        });
        toast(`Ready: ${friendlyName} (${formatBytes(blob.size)})`);
        return;
      }

      // Audio / Convert / GIF tabs use FFmpeg WASM
      setRenderLabel('Running FFmpeg locally…');
      const inputBytes = new Uint8Array(await source.file.arrayBuffer());
      let outName = 'output.mp4';
      let outMime = 'video/mp4';
      let kind: OutputResult['kind'] = 'video';
      let args: string[] = [];

      if (tab === 'edit' && source.isAudioOnly) {
        outName = `trimmed.${inExt}`;
        outMime = source.file.type || 'audio/wav';
        kind = 'audio';
        args = buildTrimArgs({ inputName, outputName: outName, startSec, endSec, accurate: false });
      } else if (tab === 'audio') {
        if (audioAction === 'extract-mp3') {
          outName = 'audio.mp3';
          outMime = 'audio/mpeg';
          kind = 'audio';
        } else if (audioAction === 'extract-wav') {
          outName = 'audio.wav';
          outMime = 'audio/wav';
          kind = 'audio';
        } else if (audioAction === 'extract-aac') {
          outName = 'audio.m4a';
          outMime = 'audio/mp4';
          kind = 'audio';
        } else {
          outName = `audio-updated.${inExt}`;
          outMime = source.file.type || 'video/mp4';
          kind = source.isAudioOnly ? 'audio' : 'video';
        }
        args = buildAudioArgs({ inputName, outputName: outName, action: audioAction, volumeDb });
      } else if (tab === 'convert') {
        outName = `converted.${convertFormat}`;
        outMime = convertFormat === 'webm' ? 'video/webm' : 'video/mp4';
        kind = 'video';
        args = buildConvertArgs({
          inputName,
          outputName: outName,
          format: convertFormat,
          resolution: convertRes,
          crf: convertCrf,
        });
      } else {
        outName = 'clip.gif';
        outMime = 'image/gif';
        kind = 'gif';
        args = buildGifArgs({
          inputName,
          outputName: outName,
          startSec,
          endSec,
          fps: gifFps,
          width: gifWidth,
          dither: gifDither,
          loop: gifLoop,
          crop: cropRect,
        });
      }

      const outBytes = await runFfmpegJob({
        inputName,
        inputBytes,
        outputName: outName,
        args,
        onProgress: (pct) => setProgress(pct),
        onLog: (line) => setLogs((prev) => [...prev.slice(-140), line]),
      });
      const blob = new Blob([outBytes.slice().buffer], { type: outMime });
      const url = URL.createObjectURL(blob);
      const outExt = outName.split('.').pop()!;
      const friendlyName = outputName(source.name, tab, outExt);
      setResult({ blob, url, filename: friendlyName, kind, engineUsed: 'FFmpeg WASM (CPU)' });
      toast(`Ready: ${friendlyName} (${formatBytes(blob.size)})`);
    } catch (e) {
      setError(e instanceof Error ? e.message : typeof e === 'string' && e ? e : 'Processing failed.');
    } finally {
      cancelWebCodecsRef.current = null;
      setProgress(null);
    }
  };

  const handleCancel = () => {
    if (cancelWebCodecsRef.current) {
      void cancelWebCodecsRef.current();
      cancelWebCodecsRef.current = null;
    }
    terminateFfmpeg();
    setProgress(null);
    toast('Render cancelled.');
  };

  const seekMedia = (sec: number) => {
    if (videoRef.current) videoRef.current.currentTime = sec;
    if (audioRef.current) audioRef.current.currentTime = sec;
    setCurrentSec(sec);
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play();
    else v.pause();
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setIsMuted(v.muted);
  };

  const cutTopPct = Math.round(normCrop.y * 100);
  const cutBottomPct = Math.round((1 - (normCrop.y + normCrop.h)) * 100);
  const cutLeftPct = Math.round(normCrop.x * 100);
  const cutRightPct = Math.round((1 - (normCrop.x + normCrop.w)) * 100);

  const liveEta = progress !== null ? computeLiveEta(progress, elapsedSec) : null;
  const activeOverlayPreview = (tab === 'edit' || tab === 'gif') && !source?.isAudioOnly;

  return (
    <div className="stack">
      <Banner kind="info">
        Runs 100% on your device · Detected engine: <b>{renderEstimate.engineLabel}</b> ·{' '}
        {profile.cores} CPU threads
        {profile.deviceMemoryGb ? ` · ${profile.deviceMemoryGb}+ GB device RAM` : ''}
      </Banner>

      <div className={styles.perfStrip} role="radiogroup" aria-label="Render performance mode">
        {PERF_MODES.map((m) => {
          const info = MODE_INFO[m];
          const lockedReason = profile.lockedReasons[m];
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={perfMode === m}
              aria-pressed={perfMode === m}
              disabled={Boolean(lockedReason)}
              title={lockedReason ?? info.summary}
              className={styles.perfCard}
              onClick={() => setPerfMode(m)}
            >
              <span className={styles.perfHead}>
                <span>{info.label}</span>
                <span className={styles.perfBadge}>{lockedReason ? 'Locked' : info.badge}</span>
              </span>
              <span className={styles.perfHint}>{lockedReason ?? info.summary}</span>
            </button>
          );
        })}
      </div>

      <div className="row wrap">
        <div className="grow">
          <DropZone
            accept={ACCEPT_MEDIA}
            title="Drop MP4, WebM, MOV, MKV or audio file"
            hint="Hardware GPU WebCodecs when available, with local FFmpeg WASM fallback — zero server uploads"
            onFiles={(files) => {
              const f = files[0];
              if (f) void handleFile(f);
            }}
          />
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => void createSampleClipFile().then((f) => handleFile(f))}
        >
          Try an example
        </button>
      </div>

      {progress !== null && (
        <ProgressBar
          value={progress}
          label={liveEta ? `${renderLabel} (ETA ~${formatDurationShort(liveEta.etaSeconds)})` : renderLabel}
          onCancel={handleCancel}
        />
      )}
      {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}
      {warning && <Banner kind="warn">{warning}</Banner>}

      {!source ? (
        <EmptyState icon="video" title="No media file loaded">
          Drop a tutorial recording, meme video, or audio clip above, or click Try an example.
        </EmptyState>
      ) : (
        <div className={styles.workspace}>
          <div className="panel stack">
            <div className="row wrap" style={{ justifyContent: 'space-between' }}>
              <strong className="name">{source.name}</strong>
              <span className="muted tabular">
                {!source.isAudioOnly && `${videoDims.w}×${videoDims.h} · `}
                {formatBytes(source.size)}
              </span>
            </div>

            <div className={styles.mediaWrap}>
              {source.isAudioOnly ? (
                <audio
                  ref={audioRef}
                  src={source.url}
                  controls
                  style={{ width: '90%' }}
                  onLoadedMetadata={(e) => syncLoadedMetadata(e.currentTarget.duration)}
                  onDurationChange={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0 && d !== durationSec) syncLoadedMetadata(d);
                  }}
                  onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
                />
              ) : (
                <div ref={mediaStageRef} className={styles.mediaStage}>
                  <video
                    ref={videoRef}
                    src={source.url}
                    controls={!(cropModeActive && showCropHandles)}
                    playsInline
                    className={styles.mediaEl}
                    style={{ filter: previewFilterCss }}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onVolumeChange={(e) => setIsMuted(e.currentTarget.muted)}
                    onLoadedMetadata={(e) =>
                      syncLoadedMetadata(
                        e.currentTarget.duration,
                        e.currentTarget.videoWidth,
                        e.currentTarget.videoHeight,
                      )
                    }
                    onDurationChange={(e) => {
                      const d = e.currentTarget.duration;
                      const vw = e.currentTarget.videoWidth;
                      const vh = e.currentTarget.videoHeight;
                      if ((Number.isFinite(d) && d > 0 && d !== durationSec) || (vw > 0 && vw !== videoDims.w)) {
                        syncLoadedMetadata(d > 0 ? d : durationSec, vw || undefined, vh || undefined);
                      }
                    }}
                    onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
                  />
                  {cropBoxStyle && showCropHandles && !source.isAudioOnly && (
                    <div className={styles.cropOverlay}>
                      <div
                        className={styles.cropBox}
                        style={cropBoxStyle}
                        onPointerDown={(e) => startCropDrag('move', e)}
                        onPointerMove={moveCropDrag}
                        onPointerUp={endCropDrag}
                        onPointerCancel={endCropDrag}
                      >
                        <div className={styles.cropGrid} />
                        {cropRect && (
                          <span className={styles.cropBadge}>
                            {cropRect.w} × {cropRect.h}
                          </span>
                        )}
                        <div
                          role="slider"
                          tabIndex={-1}
                          aria-label="Drag top edge to crop"
                          className={`${styles.handleEdge} ${styles.handleN}`}
                          onPointerDown={(e) => startCropDrag('n', e)}
                          onPointerMove={moveCropDrag}
                          onPointerUp={endCropDrag}
                          onPointerCancel={endCropDrag}
                        >
                          <span className={styles.handleBarH} />
                        </div>
                        <div
                          role="slider"
                          tabIndex={-1}
                          aria-label="Drag bottom edge to crop"
                          className={`${styles.handleEdge} ${styles.handleS}`}
                          onPointerDown={(e) => startCropDrag('s', e)}
                          onPointerMove={moveCropDrag}
                          onPointerUp={endCropDrag}
                          onPointerCancel={endCropDrag}
                        >
                          <span className={styles.handleBarH} />
                        </div>
                        <div
                          role="slider"
                          tabIndex={-1}
                          aria-label="Drag left edge to crop"
                          className={`${styles.handleEdge} ${styles.handleW}`}
                          onPointerDown={(e) => startCropDrag('w', e)}
                          onPointerMove={moveCropDrag}
                          onPointerUp={endCropDrag}
                          onPointerCancel={endCropDrag}
                        >
                          <span className={styles.handleBarV} />
                        </div>
                        <div
                          role="slider"
                          tabIndex={-1}
                          aria-label="Drag right edge to crop"
                          className={`${styles.handleEdge} ${styles.handleE}`}
                          onPointerDown={(e) => startCropDrag('e', e)}
                          onPointerMove={moveCropDrag}
                          onPointerUp={endCropDrag}
                          onPointerCancel={endCropDrag}
                        >
                          <span className={styles.handleBarV} />
                        </div>
                        <div
                          className={`${styles.handleCorner} ${styles.handleNW}`}
                          onPointerDown={(e) => startCropDrag('nw', e)}
                          onPointerMove={moveCropDrag}
                          onPointerUp={endCropDrag}
                          onPointerCancel={endCropDrag}
                        />
                        <div
                          className={`${styles.handleCorner} ${styles.handleNE}`}
                          onPointerDown={(e) => startCropDrag('ne', e)}
                          onPointerMove={moveCropDrag}
                          onPointerUp={endCropDrag}
                          onPointerCancel={endCropDrag}
                        />
                        <div
                          className={`${styles.handleCorner} ${styles.handleSW}`}
                          onPointerDown={(e) => startCropDrag('sw', e)}
                          onPointerMove={moveCropDrag}
                          onPointerUp={endCropDrag}
                          onPointerCancel={endCropDrag}
                        />
                        <div
                          className={`${styles.handleCorner} ${styles.handleSE}`}
                          onPointerDown={(e) => startCropDrag('se', e)}
                          onPointerMove={moveCropDrag}
                          onPointerUp={endCropDrag}
                          onPointerCancel={endCropDrag}
                        />
                      </div>
                    </div>
                  )}
                  {cropBoxStyle && !showCropHandles && <div className={styles.cropGuide} style={cropBoxStyle} />}
                  {activeOverlayPreview && overlay.topText.trim() && (
                    <div
                      className={styles.overlayTop}
                      style={
                        cropBoxStyle
                          ? {
                              top: `calc(${cropBoxStyle.top} + ${cropBoxStyle.height} * 0.05)`,
                              left: `calc(${cropBoxStyle.left} + 8px)`,
                              width: `calc(${cropBoxStyle.width} - 16px)`,
                              right: 'auto',
                            }
                          : undefined
                      }
                    >
                      <span className={overlay.style === 'meme' ? styles.memeText : styles.cleanText}>
                        {overlay.topText}
                      </span>
                    </div>
                  )}
                  {activeOverlayPreview && overlay.bottomText.trim() && (
                    <div
                      className={styles.overlayBottom}
                      style={
                        cropBoxStyle
                          ? {
                              bottom: `calc(100% - (${cropBoxStyle.top} + ${cropBoxStyle.height}) + ${cropBoxStyle.height} * 0.05)`,
                              left: `calc(${cropBoxStyle.left} + 8px)`,
                              width: `calc(${cropBoxStyle.width} - 16px)`,
                              right: 'auto',
                            }
                          : undefined
                      }
                    >
                      <span className={overlay.style === 'meme' ? styles.memeText : styles.cleanText}>
                        {overlay.bottomText}
                      </span>
                    </div>
                  )}
                  {activeOverlayPreview && overlay.cornerTag.trim() && (
                    <div className={styles.cornerTag}>{overlay.cornerTag}</div>
                  )}
                </div>
              )}
            </div>

            {!source.isAudioOnly && durationSec > 0 && (
              <div className={styles.transportBar}>
                <button type="button" className="btn sm" onClick={togglePlay}>
                  {isPlaying ? 'Pause' : 'Play'}
                </button>
                <input
                  type="range"
                  aria-label="Seek video timeline"
                  className={styles.transportRange}
                  min={0}
                  max={Number(durationSec.toFixed(2))}
                  step={0.05}
                  value={Math.min(currentSec, durationSec)}
                  onChange={(e) => seekMedia(Number(e.target.value))}
                />
                <span className="muted tabular" style={{ fontSize: 12 }}>
                  {formatTimestamp(currentSec)} / {formatTimestamp(durationSec)}
                </span>
                <button type="button" className="btn sm" onClick={toggleMute}>
                  {isMuted ? 'Unmute' : 'Mute'}
                </button>
              </div>
            )}

            <div className={styles.trimmer}>
              <div className="row wrap" style={{ justifyContent: 'space-between' }}>
                <span className="label">Timeline &amp; multi-cut</span>
                <span className="muted tabular">
                  Kept: {formatTimestamp(activeDuration)} / Total: {formatTimestamp(durationSec)}
                </span>
              </div>

              {tab === 'edit' && segments.length > 0 && durationSec > 0 && (
                <div className="stack" style={{ gap: 6 }}>
                  <div className={styles.segTrack} role="group" aria-label="Clip segments (click to toggle cut or keep)">
                    {segments.map((seg, i) => {
                      const pct = ((seg.endSec - seg.startSec) / Math.max(0.01, durationSec)) * 100;
                      return (
                        <button
                          key={seg.id}
                          type="button"
                          style={{ width: `${Math.max(4, pct)}%` }}
                          className={`${styles.segBtn} ${seg.keep ? styles.segKeep : styles.segCut}`}
                          title={`${seg.keep ? 'Keep' : 'Cut'}: ${formatTimestamp(seg.startSec)} – ${formatTimestamp(seg.endSec)} (click to toggle)`}
                          onClick={() => setSegments((prev) => toggleSegmentKeep(prev, seg.id))}
                        >
                          {seg.keep ? `Clip ${i + 1}` : 'Cut'}
                        </button>
                      );
                    })}
                  </div>
                  <div className="row wrap">
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => setSegments((prev) => splitSegmentsAt(prev, currentSec))}
                    >
                      Split at Playhead ({formatTimestamp(currentSec)})
                    </button>
                    {segments.length > 1 && (
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => setSegments(createInitialSegments(durationSec))}
                      >
                        Reset splits
                      </button>
                    )}
                    <span className="hint">Split dead pauses and click a segment to cut it out.</span>
                  </div>
                </div>
              )}

              <div className="grid-3">
                <StatTile label="Playhead" value={formatTimestamp(currentSec)} />
                <StatTile label="Start" value={formatTimestamp(startSec)} />
                <StatTile label="End" value={formatTimestamp(endSec)} />
              </div>

              {durationSec > 0 && (
                <>
                  <SliderField
                    label="Start (seconds)"
                    min={0}
                    max={Number(durationSec.toFixed(2))}
                    step={0.1}
                    value={startSec}
                    onChange={(v) => {
                      applyRange(v, endSec);
                      seekMedia(v);
                    }}
                    unit="s"
                  />
                  <SliderField
                    label="End (seconds)"
                    min={0}
                    max={Number(durationSec.toFixed(2))}
                    step={0.1}
                    value={endSec}
                    onChange={(v) => {
                      applyRange(startSec, v);
                      seekMedia(v);
                    }}
                    unit="s"
                  />
                </>
              )}

              <div className={styles.trimInputs}>
                <Field label="Start timestamp (MM:SS.mmm)">
                  {(id) => (
                    <input
                      id={id}
                      className="input mono"
                      value={startText}
                      onChange={(e) => setStartText(e.target.value)}
                      onBlur={() => {
                        const parsed = parseTimestamp(startText);
                        if (parsed !== null) applyRange(parsed, endSec);
                        else setStartText(formatTimestamp(startSec));
                      }}
                    />
                  )}
                </Field>
                <Field label="End timestamp (MM:SS.mmm)">
                  {(id) => (
                    <input
                      id={id}
                      className="input mono"
                      value={endText}
                      onChange={(e) => setEndText(e.target.value)}
                      onBlur={() => {
                        const parsed = parseTimestamp(endText);
                        if (parsed !== null) applyRange(startSec, parsed);
                        else setEndText(formatTimestamp(endSec));
                      }}
                    />
                  )}
                </Field>
              </div>

              <div className="row wrap">
                <button type="button" className="btn sm" onClick={() => applyRange(currentSec, endSec)}>
                  Set Start = Playhead
                </button>
                <button type="button" className="btn sm" onClick={() => applyRange(startSec, currentSec)}>
                  Set End = Playhead
                </button>
                <button type="button" className="btn sm" onClick={() => applyRange(0, durationSec)}>
                  Reset full range
                </button>
              </div>
            </div>

            {result && (
              <div className="panel stack">
                <div className="row wrap" style={{ justifyContent: 'space-between' }}>
                  <strong>
                    {result.filename} · <span className="muted">{result.engineUsed}</span>
                  </strong>
                  <span className="muted tabular">{formatBytes(result.blob.size)}</span>
                </div>
                {result.kind === 'gif' ? (
                  <img src={result.url} alt="Generated GIF preview" className={styles.mediaEl} />
                ) : result.kind === 'audio' ? (
                  <audio src={result.url} controls style={{ width: '100%' }} />
                ) : (
                  <video src={result.url} controls className={styles.mediaEl} />
                )}
                <div className="row">
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => downloadBlob(result.blob, result.filename)}
                  >
                    <Icon name="download" /> Download {result.filename}
                  </button>
                </div>
              </div>
            )}

            {logs.length > 0 && (
              <details>
                <summary className="muted">Engine log ({logs.length} lines)</summary>
                <pre className={styles.logPre}>{logs.join('\n')}</pre>
              </details>
            )}
          </div>

          <aside className="panel stack">
            <Tabs
              label="Video workflow"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'edit', label: 'Edit & Trim' },
                { id: 'audio', label: 'Audio' },
                { id: 'convert', label: 'Convert' },
                { id: 'gif', label: 'GIF Maker' },
              ]}
            />

            {tab === 'edit' && (
              <div className="stack">
                <SegmentedControl
                  label="Output format"
                  value={editFormat}
                  onChange={setEditFormat}
                  options={[
                    { id: 'mp4', label: 'MP4' },
                    { id: 'webm', label: 'WebM' },
                  ]}
                />

                <SegmentedControl
                  label="Render quality"
                  value={editQuality}
                  onChange={setEditQuality}
                  options={[
                    { id: 'high', label: 'High' },
                    { id: 'balanced', label: 'Balanced' },
                    { id: 'compact', label: 'Compact' },
                  ]}
                />

                <Field label="Max resolution">
                  {(id) => (
                    <select
                      id={id}
                      className="select"
                      value={editMaxHeight}
                      onChange={(e) => setEditMaxHeight(e.target.value as 'original' | '1080' | '720' | '480')}
                    >
                      <option value="original">Original resolution</option>
                      <option value="1080">1080p HD</option>
                      <option value="720">720p Fast</option>
                      <option value="480">480p Compact</option>
                    </select>
                  )}
                </Field>

                <label className="check">
                  <input
                    type="checkbox"
                    checked={streamCopyTrim}
                    disabled={anyVisualEdit || editMaxHeight !== 'original'}
                    onChange={(e) => setStreamCopyTrim(e.target.checked)}
                  />
                  <span>Instant stream copy when trimming only (no re-encode)</span>
                </label>

                <hr className="divider" />

                <div className="panel-title">Crop &amp; frame</div>
                <div className={styles.chipRow}>
                  {CROP_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`btn sm ${cropPreset === p.id ? 'primary' : ''}`}
                      onClick={() => selectCropPreset(p.id)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                {cropPreset !== 'original' && (
                  <div className="stack" style={{ gap: 8 }}>
                    <div className={styles.cropReadoutRow}>
                      <span className="tabular">
                        Output: <b>{cropRect ? `${cropRect.w} × ${cropRect.h}` : `${videoDims.w} × ${videoDims.h}`} px</b>
                      </span>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => setShowCropHandles((v) => !v)}
                        >
                          {showCropHandles ? 'Hide handles' : 'Show handles'}
                        </button>
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => selectCropPreset('original')}
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                    <SliderField label="Cut bottom strip" min={0} max={75} value={cutBottomPct} onChange={(v) => updateEdgeCut('bottom', v)} unit="%" />
                    <SliderField label="Cut top strip" min={0} max={75} value={cutTopPct} onChange={(v) => updateEdgeCut('top', v)} unit="%" />
                    <SliderField label="Cut left edge" min={0} max={75} value={cutLeftPct} onChange={(v) => updateEdgeCut('left', v)} unit="%" />
                    <SliderField label="Cut right edge" min={0} max={75} value={cutRightPct} onChange={(v) => updateEdgeCut('right', v)} unit="%" />
                    <span className="hint">
                      Drag any edge or corner directly on the video preview, or use the sliders above to cut off a bottom/top/side strip.
                    </span>
                  </div>
                )}

                <hr className="divider" />

                <div className="panel-title">Color theme</div>
                <div className={styles.chipRow}>
                  {COLOR_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`btn sm ${grade.themeId === t.id ? 'primary' : ''}`}
                      onClick={() => setGrade({ ...t.grade })}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <SliderField label="Brightness" min={-40} max={40} value={grade.brightness} onChange={(brightness) => setGrade({ ...grade, brightness })} unit="%" />
                <SliderField label="Contrast" min={-40} max={40} value={grade.contrast} onChange={(contrast) => setGrade({ ...grade, contrast })} unit="%" />
                <SliderField label="Saturation" min={-100} max={80} value={grade.saturation} onChange={(saturation) => setGrade({ ...grade, saturation })} unit="%" />
                <SliderField label="Warmth" min={-40} max={40} value={grade.warmth} onChange={(warmth) => setGrade({ ...grade, warmth })} />

                <hr className="divider" />

                <div className="panel-title">Text &amp; meme overlay</div>
                <SegmentedControl
                  label="Overlay style"
                  value={overlay.style}
                  onChange={(style) => setOverlay({ ...overlay, style })}
                  options={[
                    { id: 'meme', label: 'Meme Bold' },
                    { id: 'clean', label: 'Clean Tutorial' },
                  ]}
                />
                <Field label="Top caption">
                  {(id) => (
                    <input
                      id={id}
                      className="input"
                      placeholder="Optional top caption"
                      value={overlay.topText}
                      onChange={(e) => setOverlay({ ...overlay, topText: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="Bottom caption">
                  {(id) => (
                    <input
                      id={id}
                      className="input"
                      placeholder="Optional bottom caption"
                      value={overlay.bottomText}
                      onChange={(e) => setOverlay({ ...overlay, bottomText: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="Corner label / watermark">
                  {(id) => (
                    <input
                      id={id}
                      className="input"
                      placeholder="e.g. @channel"
                      value={overlay.cornerTag}
                      onChange={(e) => setOverlay({ ...overlay, cornerTag: e.target.value })}
                    />
                  )}
                </Field>
              </div>
            )}

            {tab === 'audio' && (
              <div className="stack">
                <Field label="Audio action">
                  {(id) => (
                    <select
                      id={id}
                      className="select"
                      value={audioAction}
                      onChange={(e) => setAudioAction(e.target.value as AudioAction)}
                    >
                      <option value="mute">Strip audio track (Mute video)</option>
                      <option value="extract-mp3">Extract audio as MP3</option>
                      <option value="extract-wav">Extract uncompressed WAV</option>
                      <option value="extract-aac">Extract AAC (.m4a)</option>
                      <option value="normalize">Normalize loudness (loudnorm)</option>
                      <option value="volume">Adjust gain (dB)</option>
                    </select>
                  )}
                </Field>
                {audioAction === 'volume' && (
                  <SliderField label="Volume offset" min={-24} max={24} value={volumeDb} onChange={setVolumeDb} unit="dB" />
                )}
              </div>
            )}

            {tab === 'convert' && (
              <div className="stack">
                <SegmentedControl
                  label="Container & codec"
                  value={convertFormat}
                  onChange={(next) => {
                    setConvertFormat(next);
                    setConvertCrf(next === 'webm' ? 32 : 23);
                  }}
                  options={[
                    { id: 'mp4', label: 'MP4 (H.264)' },
                    { id: 'webm', label: 'WebM (VP8)' },
                  ]}
                />
                <Field label="Max vertical resolution">
                  {(id) => (
                    <select
                      id={id}
                      className="select"
                      value={convertRes}
                      onChange={(e) => setConvertRes(e.target.value as ConvertResolution)}
                    >
                      <option value="original">Original dimensions</option>
                      <option value="1080">1080p max</option>
                      <option value="720">720p max</option>
                      <option value="480">480p max</option>
                    </select>
                  )}
                </Field>
                <SliderField label="CRF quality (lower = sharper)" min={15} max={42} value={convertCrf} onChange={setConvertCrf} />
              </div>
            )}

            {tab === 'gif' && (
              <div className="stack">
                <SliderField label="Width" min={160} max={960} step={20} value={gifWidth} onChange={setGifWidth} unit="px" />
                <SliderField label="Frame rate" min={5} max={25} value={gifFps} onChange={setGifFps} unit="fps" />
                <Field label="Palette dither">
                  {(id) => (
                    <select
                      id={id}
                      className="select"
                      value={gifDither}
                      onChange={(e) => setGifDither(e.target.value as GifDither)}
                    >
                      <option value="bayer">Bayer (crisp, smaller)</option>
                      <option value="floyd_steinberg">Floyd-Steinberg (smooth gradients)</option>
                      <option value="none">None (flat artwork)</option>
                    </select>
                  )}
                </Field>
                <SliderField label="Loop count (0 = infinite)" min={0} max={10} value={gifLoop} onChange={setGifLoop} />
              </div>
            )}

            <div className={styles.telemetryBox}>
              <div className={styles.telemetryCell}>
                <span className={styles.telemetryLabel}>Active engine</span>
                <strong>{mergedKept.length > 1 && tab === 'edit' ? 'FFmpeg WASM (multi-cut)' : renderEstimate.engineLabel}</strong>
              </div>
              <div className={styles.telemetryCell}>
                <span className={styles.telemetryLabel}>Est. RAM</span>
                <strong className="tabular">~{renderEstimate.estimatedRamMb} MB</strong>
              </div>
              <div className={styles.telemetryCell}>
                <span className={styles.telemetryLabel}>Est. render time</span>
                <strong className="tabular">
                  {formatDurationShort(renderEstimate.minSeconds)}–{formatDurationShort(renderEstimate.maxSeconds)} ({renderEstimate.realtimeFactor}×)
                </strong>
              </div>
              <div className={styles.telemetryCell}>
                <span className={styles.telemetryLabel}>Est. output size</span>
                <strong className="tabular">{formatBytes(estimatedBytes)}</strong>
              </div>
            </div>

            {tab === 'gif' && estimatedBytes > 10 * 1024 * 1024 && (
              <Banner kind="warn">
                <span>Estimated GIF exceeds 10 MB.</span>
                <button
                  type="button"
                  className="btn sm"
                  style={{ marginLeft: 8 }}
                  onClick={() => {
                    setGifWidth(480);
                    setGifFps(12);
                  }}
                >
                  Suggest 480px · 12 fps
                </button>
              </Banner>
            )}

            <button
              type="button"
              className="btn primary"
              disabled={progress !== null}
              onClick={() => void handleRun()}
            >
              {progress !== null ? 'Rendering…' : tab === 'edit' ? `Export ${editFormat.toUpperCase()}` : `Run ${tab.toUpperCase()}`}
            </button>
          </aside>
        </div>
      )}
    </div>
  );
}
