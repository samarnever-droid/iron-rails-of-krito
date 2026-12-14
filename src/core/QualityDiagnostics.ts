import type * as THREE from 'three';
import type { ChapterId, GamePhase, QualityTier, Vec3 } from '../game/types';
import type { ColorLayerConfig } from '../shaders/colorLayers';

export interface DiagnosticsStateSnapshot {
  phase: GamePhase;
  chapterId: ChapterId;
  fps: number;
  qualityTier: QualityTier;
  activeEntities: number;
  vfxDrawCalls: number;
  playerPos: Vec3;
  cameraPos: Vec3;
  loadedGlbs: string[];
}

export interface ThreeGameDiagnostics {
  renderer: THREE.WebGLInfo;
  readonly state: DiagnosticsStateSnapshot;
}

export interface ThreeGameTestHooks {
  seed: (n: number) => void;
  setPausedForScreenshot: (paused: boolean) => void;
  setReducedMotion: (on: boolean) => void;
  hideDebugUi: (on: boolean) => void;
  setState: (name: string) => Promise<{ state: string }>;
  getAvailableStates: () => string[];
  setColorLayer: (idOrConfig: string | Partial<ColorLayerConfig>) => ColorLayerConfig;
  getColorLayer: () => ColorLayerConfig;
  listColorLayers: () => ColorLayerConfig[];
}

declare global {
  interface Window {
    __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics;
    __THREE_GAME_TEST_HOOKS__?: ThreeGameTestHooks;
  }
}

export interface GpuProfile {
  rendererName: string;
  vendorName: string;
  isSoftwareRenderer: boolean;
  isWebGL2: boolean;
  maxTextureSize: number;
  maxAnisotropy: number;
  recommendedTier: QualityTier;
}

const SOFTWARE_GPU_PATTERN =
  /(swiftshader|llvmpipe|softpipe|lavapipe|mesa offscreen|microsoft basic render|virtualbox|vmware svga)/i;

/**
 * Probes the active WebGL context for software rasterizers (e.g., headless SwiftShader/llvmpipe)
 * and mobile/constrained screens so RenderPipeline automatically picks a smooth, glitch-free tier.
 */
export function detectGpuProfile(renderer: THREE.WebGLRenderer): GpuProfile {
  const gl = renderer.getContext();
  let rendererName = 'unknown';
  let vendorName = 'unknown';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      rendererName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? 'unknown');
      vendorName = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) ?? 'unknown');
    } else {
      rendererName = String(gl.getParameter(gl.RENDERER) ?? 'unknown');
      vendorName = String(gl.getParameter(gl.VENDOR) ?? 'unknown');
    }
  } catch {
    // Some locked-down browsers disallow renderer info queries
  }

  const isSoftwareRenderer = SOFTWARE_GPU_PATTERN.test(rendererName) || SOFTWARE_GPU_PATTERN.test(vendorName);
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const maxTextureSize = renderer.capabilities.maxTextureSize || 2048;
  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);

  const isSmallViewport =
    typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 520;

  let recommendedTier: QualityTier = 'high';
  if (isSoftwareRenderer || !isWebGL2) {
    recommendedTier = 'low';
  } else if (isSmallViewport || maxTextureSize < 4096) {
    recommendedTier = 'mid';
  }

  return {
    rendererName,
    vendorName,
    isSoftwareRenderer,
    isWebGL2,
    maxTextureSize,
    maxAnisotropy,
    recommendedTier,
  };
}

/**
 * Rolling frame-time ring buffer for stable FPS telemetry without per-frame allocations.
 */
export class FpsTracker {
  private readonly samples: Float32Array;
  private cursor = 0;
  private count = 0;
  private sum = 0;

  constructor(windowSize = 45) {
    this.samples = new Float32Array(Math.max(4, windowSize));
  }

  record(dtSeconds: number): number {
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) {
      return this.fps;
    }
    const clamped = Math.min(Math.max(dtSeconds, 0.001), 0.5);
    if (this.count === this.samples.length) {
      this.sum -= this.samples[this.cursor];
    } else {
      this.count += 1;
    }
    this.samples[this.cursor] = clamped;
    this.sum += clamped;
    this.cursor = (this.cursor + 1) % this.samples.length;
    return this.fps;
  }

  get fps(): number {
    if (this.count === 0 || this.sum <= 0) return 60;
    return Math.round((this.count / this.sum) * 10) / 10;
  }

  reset(): void {
    this.samples.fill(0);
    this.cursor = 0;
    this.count = 0;
    this.sum = 0;
  }
}

export function registerDiagnostics(
  renderer: THREE.WebGLRenderer,
  getState: () => DiagnosticsStateSnapshot,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const payload: ThreeGameDiagnostics = {
    renderer: renderer.info,
    get state() {
      return getState();
    },
  };
  window.__THREE_GAME_DIAGNOSTICS__ = payload;
  return () => {
    if (window.__THREE_GAME_DIAGNOSTICS__ === payload) {
      delete window.__THREE_GAME_DIAGNOSTICS__;
    }
  };
}

export function registerTestHooks(hooks: ThreeGameTestHooks): () => void {
  if (typeof window === 'undefined') return () => {};
  window.__THREE_GAME_TEST_HOOKS__ = hooks;
  return () => {
    if (window.__THREE_GAME_TEST_HOOKS__ === hooks) {
      delete window.__THREE_GAME_TEST_HOOKS__;
    }
  };
}
