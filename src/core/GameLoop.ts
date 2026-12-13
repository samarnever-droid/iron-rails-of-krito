import { FpsTracker } from './QualityDiagnostics';

export interface GameLoopCallbacks {
  /** Advance simulation with clamped, time-scaled delta (skipped when pausedForScreenshot is true). */
  onUpdate: (dt: number, elapsed: number, rawDt: number) => void;
  /** Render the current frame (always runs even when pausedForScreenshot is true so screenshots stay fresh!). */
  onRender: (rawDt: number) => void;
}

export interface GameLoopOptions {
  /** Maximum unscaled delta accepted per frame (prevents tab-sleep tunneling). Default: 0.05s. */
  maxDt?: number;
  /** Optional FPS throttle for software rasterizers (e.g., 30). 0 = uncapped rAF. */
  softwareTargetFps?: number;
}

/**
 * Single authoritative requestAnimationFrame game loop.
 * Enforces delta clamping, time-dilation/hitstop scaling, tab-visibility safety,
 * and screenshot-freeze mode (halts simulation while keeping rendering live for QA).
 */
export class GameLoop {
  private readonly callbacks: GameLoopCallbacks;
  private readonly maxDt: number;
  private softwareMinFrameMs: number;
  private readonly fpsTracker = new FpsTracker(45);

  private rafId: number | null = null;
  private running = false;
  private lastTimestamp = 0;
  private lastRenderTimestamp = 0;
  private elapsed = 0;
  private timeScale = 1.0;
  private pausedForScreenshot = false;
  private simulationPaused = false;
  private visibilityCleanup: (() => void) | null = null;

  constructor(callbacks: GameLoopCallbacks, options: GameLoopOptions = {}) {
    this.callbacks = callbacks;
    this.maxDt = options.maxDt ?? 0.05;
    this.softwareMinFrameMs =
      options.softwareTargetFps && options.softwareTargetFps > 0
        ? 1000 / options.softwareTargetFps
        : 0;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimestamp = performance.now();
    this.lastRenderTimestamp = this.lastTimestamp;

    if (typeof document !== 'undefined' && !this.visibilityCleanup) {
      const onVisibility = () => {
        if (!document.hidden) {
          this.lastTimestamp = performance.now();
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      this.visibilityCleanup = () => document.removeEventListener('visibilitychange', onVisibility);
    }

    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.visibilityCleanup) {
      this.visibilityCleanup();
      this.visibilityCleanup = null;
    }
  }

  setTimeScale(scale: number): void {
    if (!Number.isFinite(scale)) return;
    this.timeScale = Math.max(0, Math.min(4, scale));
  }

  getTimeScale(): number {
    return this.timeScale;
  }

  setSimulationPaused(paused: boolean): void {
    this.simulationPaused = paused;
  }

  isSimulationPaused(): boolean {
    return this.simulationPaused;
  }

  /**
   * Required by threejs-qa-release (`inspect-threejs-canvas.mjs`):
   * immediately freezes simulation/timers while continuing to render the frozen canvas.
   */
  setPausedForScreenshot(paused: boolean): void {
    this.pausedForScreenshot = paused;
    if (!paused) {
      this.lastTimestamp = performance.now();
    }
  }

  isPausedForScreenshot(): boolean {
    return this.pausedForScreenshot;
  }

  setSoftwarePacingFps(fps: number): void {
    this.softwareMinFrameMs = fps > 0 ? 1000 / fps : 0;
  }

  get fps(): number {
    return this.fpsTracker.fps;
  }

  get elapsedSeconds(): number {
    return this.elapsed;
  }

  /** Forces an immediate render pass (useful right after setState() in QA hooks). */
  renderNow(): void {
    this.callbacks.onRender(0);
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);

    if (this.softwareMinFrameMs > 0 && now - this.lastRenderTimestamp < this.softwareMinFrameMs) {
      return;
    }

    const rawMs = now - this.lastTimestamp;
    this.lastTimestamp = now;
    this.lastRenderTimestamp = now;

    const rawDt = Math.min(Math.max(rawMs / 1000, 0.0001), this.maxDt);
    this.fpsTracker.record(rawDt);

    if (!this.pausedForScreenshot && !this.simulationPaused) {
      const scaledDt = rawDt * this.timeScale;
      this.elapsed += scaledDt;
      this.callbacks.onUpdate(scaledDt, this.elapsed, rawDt);
    }

    this.callbacks.onRender(rawDt);
  };
}
