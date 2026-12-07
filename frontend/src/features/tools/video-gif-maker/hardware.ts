export type PerformanceMode = 'eco' | 'balanced' | 'turbo';
export type RenderEngine = 'webcodecs-gpu' | 'webcodecs-cpu' | 'ffmpeg-wasm';

export interface HardwareProbe {
  hasWebCodecs: boolean;
  hasHardwareEncode: boolean;
  hasWebGpu: boolean;
  hasWebGl2: boolean;
  cores: number;
  deviceMemoryGb: number | null;
  isMobile: boolean;
}

export interface HardwareProfile extends HardwareProbe {
  preferredEngine: RenderEngine;
  availableModes: PerformanceMode[];
  recommendedMode: PerformanceMode;
  lockedReasons: Partial<Record<PerformanceMode, string>>;
}

export interface RenderEstimate {
  engineLabel: string;
  estimatedRamMb: number;
  minSeconds: number;
  maxSeconds: number;
  realtimeFactor: number;
}

export const MODE_INFO: Record<PerformanceMode, { label: string; badge: string; summary: string }> = {
  eco: {
    label: 'Eco (Low RAM)',
    badge: '~220 MB RAM',
    summary: 'Streams one frame at a time for phones and 4–5 GB RAM laptops.',
  },
  balanced: {
    label: 'Balanced',
    badge: '~580 MB RAM',
    summary: 'Hardware-first WebCodecs with moderate buffering for smooth desktop exports.',
  },
  turbo: {
    label: 'Turbo (Super Power)',
    badge: '~1.4 GB RAM',
    summary: 'Maximum throughput: hardware GPU pipeline, larger frame queue, high-bitrate parallel decode/encode.',
  },
};

export function classifyHardware(probe: HardwareProbe): HardwareProfile {
  const preferredEngine: RenderEngine = probe.hasWebCodecs
    ? (probe.hasHardwareEncode ? 'webcodecs-gpu' : 'webcodecs-cpu')
    : 'ffmpeg-wasm';

  const lowRam = probe.deviceMemoryGb !== null && probe.deviceMemoryGb <= 4;
  const highRam = probe.deviceMemoryGb === null || probe.deviceMemoryGb >= 8;

  if (probe.isMobile || lowRam) {
    const why = probe.isMobile
      ? 'Disabled on mobile browsers to keep tab memory safe.'
      : `Requires >4 GB RAM (device reports ${probe.deviceMemoryGb} GB).`;
    return {
      ...probe,
      preferredEngine,
      availableModes: ['eco'],
      recommendedMode: 'eco',
      lockedReasons: {
        balanced: why,
        turbo: why,
      },
    };
  }

  if (!probe.hasWebCodecs || !highRam || probe.cores < 8) {
    const missing: string[] = [];
    if (!probe.hasWebCodecs) missing.push('WebCodecs API');
    if (probe.deviceMemoryGb !== null && probe.deviceMemoryGb < 8) missing.push('>=8 GB RAM');
    if (probe.cores < 8) missing.push('>=8 CPU threads');
    return {
      ...probe,
      preferredEngine,
      availableModes: ['eco', 'balanced'],
      recommendedMode: probe.hasWebCodecs ? 'balanced' : 'eco',
      lockedReasons: {
        turbo: `Requires ${missing.join(', ')}.`,
      },
    };
  }

  return {
    ...probe,
    preferredEngine,
    availableModes: ['eco', 'balanced', 'turbo'],
    recommendedMode: probe.hasHardwareEncode ? 'turbo' : 'balanced',
    lockedReasons: {},
  };
}

export function defaultHardwareProfile(): HardwareProfile {
  return classifyHardware({
    hasWebCodecs: false,
    hasHardwareEncode: false,
    hasWebGpu: false,
    hasWebGl2: false,
    cores: 4,
    deviceMemoryGb: 4,
    isMobile: false,
  });
}

export async function probeHardware(): Promise<HardwareProfile> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return defaultHardwareProfile();
  }
  const hasWebCodecs = typeof VideoDecoder !== 'undefined' && typeof VideoEncoder !== 'undefined';
  let hasHardwareEncode = false;
  if (hasWebCodecs) {
    try {
      const avc = await VideoEncoder.isConfigSupported({
        codec: 'avc1.4d002a',
        width: 1280,
        height: 720,
        bitrate: 2_500_000,
        framerate: 30,
        hardwareAcceleration: 'prefer-hardware',
      });
      hasHardwareEncode = Boolean(avc.supported);
      if (!hasHardwareEncode) {
        const vp8 = await VideoEncoder.isConfigSupported({
          codec: 'vp8',
          width: 1280,
          height: 720,
          bitrate: 2_000_000,
          framerate: 30,
          hardwareAcceleration: 'prefer-hardware',
        });
        hasHardwareEncode = Boolean(vp8.supported);
      }
    } catch {
      hasHardwareEncode = false;
    }
  }

  let hasWebGl2 = false;
  try {
    const c = document.createElement('canvas');
    hasWebGl2 = Boolean(c.getContext('webgl2'));
  } catch {
    hasWebGl2 = false;
  }

  const hasWebGpu = 'gpu' in navigator;
  const cores = Math.max(1, navigator.hardwareConcurrency || 4);
  const rawMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const deviceMemoryGb = typeof rawMem === 'number' && Number.isFinite(rawMem) ? rawMem : null;
  const ua = navigator.userAgent || '';
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || coarse;

  return classifyHardware({
    hasWebCodecs,
    hasHardwareEncode,
    hasWebGpu,
    hasWebGl2,
    cores,
    deviceMemoryGb,
    isMobile,
  });
}

export function estimateRenderPlan(opts: {
  mode: PerformanceMode;
  durationSec: number;
  width: number;
  height: number;
  hasFilters: boolean;
  isStreamCopy: boolean;
  profile: HardwareProfile;
}): RenderEstimate {
  const dur = Math.max(0.5, opts.durationSec);
  if (opts.isStreamCopy) {
    const sec = Math.max(1, Math.min(8, Math.round(dur * 0.015 + 1)));
    return {
      engineLabel: 'Instant Stream Copy (zero re-encode)',
      estimatedRamMb: 90,
      minSeconds: sec,
      maxSeconds: sec + 3,
      realtimeFactor: Number((dur / sec).toFixed(1)),
    };
  }

  const pixels = Math.max(320 * 240, opts.width * opts.height);
  const resScale = Math.sqrt(pixels / (1280 * 720));

  const engine = opts.profile.preferredEngine;
  const baseSpeed =
    engine === 'webcodecs-gpu' ? 2.8 :
    engine === 'webcodecs-cpu' ? 1.05 :
    0.25;

  const modeMult = opts.mode === 'turbo' ? 1.55 : opts.mode === 'balanced' ? 1.0 : 0.72;
  const filterPenalty = opts.hasFilters ? 0.78 : 1.0;

  const effectiveSpeed = Math.max(0.12, (baseSpeed * modeMult * filterPenalty) / Math.max(0.65, resScale));
  const midSeconds = Math.max(1, dur / effectiveSpeed);
  const minSeconds = Math.max(1, Math.round(midSeconds * 0.75));
  const maxSeconds = Math.max(minSeconds + 1, Math.round(midSeconds * 1.35));

  const baseRam = opts.mode === 'turbo' ? 1400 : opts.mode === 'balanced' ? 580 : 220;
  const estimatedRamMb = Math.round(baseRam * Math.min(1.6, Math.max(0.7, resScale * 0.85)));

  const engineLabel =
    engine === 'webcodecs-gpu'
      ? `GPU Hardware (WebCodecs${opts.profile.hasWebGpu ? ' · WebGPU' : opts.profile.hasWebGl2 ? ' · WebGL2' : ''})`
      : engine === 'webcodecs-cpu'
        ? 'CPU Software (WebCodecs)'
        : 'CPU Fallback (FFmpeg WASM)';

  return {
    engineLabel,
    estimatedRamMb,
    minSeconds,
    maxSeconds,
    realtimeFactor: Number(effectiveSpeed.toFixed(1)),
  };
}

export function computeLiveEta(
  progressPct: number,
  elapsedSec: number,
): { etaSeconds: number; speedLabel: string } | null {
  if (!Number.isFinite(progressPct) || !Number.isFinite(elapsedSec)) return null;
  if (progressPct < 2 || progressPct >= 100 || elapsedSec < 0.8) return null;
  const fraction = progressPct / 100;
  const remainingSec = Math.max(0, Math.round((elapsedSec * (1 - fraction)) / fraction));
  return {
    etaSeconds: remainingSec,
    speedLabel: `${Math.round(progressPct)}%`,
  };
}

export function formatDurationShort(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${m}m` : `${m}m ${rem}s`;
}
