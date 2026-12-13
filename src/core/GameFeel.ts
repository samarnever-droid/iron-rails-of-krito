import * as THREE from 'three';
import type { EventBus, GameEventMap } from './EventBus';

export interface CameraShakeOffset {
  offset: THREE.Vector3;
  rollRad: number;
  pitchRad: number;
  yawRad: number;
}

interface ActiveTween {
  duration: number;
  elapsed: number;
  from: number;
  to: number;
  ease: (t: number) => number;
  onUpdate: (value: number) => void;
  onComplete?: () => void;
}

export const Easing = {
  linear: (t: number) => t,
  easeOutQuad: (t: number) => 1 - (1 - t) * (1 - t),
  easeOutCubic: (t: number) => 1 - (1 - t) * (1 - t) * (1 - t),
  easeInOutCubic: (t: number) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  easeOutBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const u = t - 1;
    return 1 + c3 * u * u * u + c1 * u * u;
  },
};

/**
 * Kinesthetic Game Feel manager:
 * - Hitstop / time dilation (subscribes to `feel:hitstop`)
 * - Trauma-squared 3-axis harmonic camera shake (subscribes to `feel:shake` & `story:tremor`)
 * - Dynamic FOV velocity boost + punch recovery (subscribes to `feel:fovPunch`)
 * - Lightweight TweenManager & reduced-motion compliance
 */
export class GameFeel {
  private hitstopRemaining = 0;
  private hitstopScale = 0.05;
  private baseTimeScale = 1.0;

  private trauma = 0;
  private tremorFloor = 0;
  private tremorTimer = 0;
  private shakeClock = 0;

  private baseFov = 66;
  private speedFovBonus = 0;
  private fovPunch = 0;
  private currentFov = 66;

  private reducedMotion = false;
  private readonly tweens: ActiveTween[] = [];
  private readonly unsubs: Array<() => void> = [];

  private readonly shakeOutput: CameraShakeOffset = {
    offset: new THREE.Vector3(),
    rollRad: 0,
    pitchRad: 0,
    yawRad: 0,
  };

  constructor(bus?: EventBus<GameEventMap>) {
    if (bus) {
      this.bindEvents(bus);
    }
  }

  bindEvents(bus: EventBus<GameEventMap>): void {
    this.unbindEvents();
    this.unsubs.push(
      bus.on('feel:hitstop', ({ durationMs, timeScale }) => {
        this.triggerHitstop(durationMs, timeScale ?? 0.04);
      }),
      bus.on('feel:shake', ({ trauma }) => {
        this.addTrauma(trauma);
      }),
      bus.on('feel:fovPunch', ({ degrees }) => {
        this.punchFov(degrees);
      }),
      bus.on('story:tremor', ({ intensity, durationSec }) => {
        this.triggerTremor(intensity, durationSec);
      }),
    );
  }

  unbindEvents(): void {
    for (let i = 0; i < this.unsubs.length; i++) {
      this.unsubs[i]();
    }
    this.unsubs.length = 0;
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    if (on) {
      this.trauma = Math.min(this.trauma, 0.2);
      this.fovPunch = 0;
    }
  }

  setBaseFov(fovDegrees: number): void {
    this.baseFov = Math.max(40, Math.min(95, fovDegrees));
  }

  setBaseTimeScale(scale: number): void {
    this.baseTimeScale = Math.max(0.05, Math.min(2.0, scale));
  }

  triggerHitstop(durationMs: number, timeScale = 0.04): void {
    const durSec = Math.max(0, Math.min(durationMs / 1000, 0.35));
    if (durSec > this.hitstopRemaining) {
      this.hitstopRemaining = durSec;
      this.hitstopScale = Math.max(0.01, Math.min(0.5, timeScale));
    }
  }

  addTrauma(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    const scaled = this.reducedMotion ? amount * 0.25 : amount;
    this.trauma = Math.min(1.0, this.trauma + scaled);
  }

  triggerTremor(intensity: number, durationSec: number): void {
    const clamped = Math.max(0, Math.min(1, intensity));
    this.tremorFloor = Math.max(this.tremorFloor, this.reducedMotion ? clamped * 0.25 : clamped);
    this.tremorTimer = Math.max(this.tremorTimer, Math.max(0.1, durationSec));
  }

  punchFov(degrees: number): void {
    if (!Number.isFinite(degrees)) return;
    const scale = this.reducedMotion ? 0.25 : 1.0;
    this.fovPunch = Math.max(-12, Math.min(18, this.fovPunch + degrees * scale));
  }

  /** Triggers subtle gamepad rumble if supported and reduced motion is off. */
  rumble(strongMagnitude: number, weakMagnitude: number, durationMs: number): void {
    if (this.reducedMotion || typeof navigator === 'undefined' || !navigator.getGamepads) return;
    try {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) {
        const actuator = pads[i]?.vibrationActuator;
        if (actuator && typeof actuator.playEffect === 'function') {
          void actuator.playEffect('dual-rumble', {
            duration: Math.min(durationMs, 500),
            strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
            weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
          });
        }
      }
    } catch {
      // Ignore unsupported actuator implementations
    }
  }

  tween(
    from: number,
    to: number,
    durationSec: number,
    onUpdate: (value: number) => void,
    ease: (t: number) => number = Easing.easeOutCubic,
    onComplete?: () => void,
  ): void {
    if (durationSec <= 0) {
      onUpdate(to);
      onComplete?.();
      return;
    }
    this.tweens.push({
      duration: durationSec,
      elapsed: 0,
      from,
      to,
      ease,
      onUpdate,
      onComplete,
    });
  }

  /**
   * Steps hitstop, trauma decay, tremor, FOV recovery, and tweens using UNSCALED rawDt.
   * Returns the effective simulation time scale for this frame.
   */
  update(rawDt: number, playerSpeedMs = 0): number {
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
    this.shakeClock += dt;

    // 1. Hitstop timer
    let effectiveScale = this.baseTimeScale;
    if (this.hitstopRemaining > 0) {
      this.hitstopRemaining = Math.max(0, this.hitstopRemaining - dt);
      effectiveScale = Math.min(effectiveScale, this.hitstopScale);
    }

    // 2. Tremor & Trauma decay
    if (this.tremorTimer > 0) {
      this.tremorTimer = Math.max(0, this.tremorTimer - dt);
      if (this.tremorTimer === 0) {
        this.tremorFloor = 0;
      }
    }
    this.trauma = Math.max(this.tremorFloor, this.trauma - dt * 1.45);
    const shakeMag = this.trauma * this.trauma;

    // Smooth multi-frequency harmonic camera displacement (deterministic, zero Math.random)
    const t = this.shakeClock;
    const posAmp = shakeMag * 0.42;
    const rotAmp = shakeMag * 0.036;
    this.shakeOutput.offset.set(
      (Math.sin(t * 47.3) * 0.65 + Math.cos(t * 89.1) * 0.35) * posAmp,
      (Math.cos(t * 53.7) * 0.65 + Math.sin(t * 97.4) * 0.35) * posAmp,
      Math.sin(t * 38.9) * posAmp * 0.45,
    );
    this.shakeOutput.pitchRad = Math.sin(t * 61.2) * rotAmp;
    this.shakeOutput.yawRad = Math.cos(t * 57.8) * rotAmp;
    this.shakeOutput.rollRad = (Math.sin(t * 43.1) * 0.7 + Math.cos(t * 79.3) * 0.3) * rotAmp * 1.6;

    // 3. Dynamic FOV (base + speed ramp + punch decay)
    const targetSpeedBonus = this.reducedMotion
      ? 0
      : Math.min(17, Math.max(0, (playerSpeedMs - 14) * 0.3));
    this.speedFovBonus += (targetSpeedBonus - this.speedFovBonus) * Math.min(1, dt * 6.5);
    this.fovPunch *= Math.exp(-dt * 8.5);
    if (Math.abs(this.fovPunch) < 0.02) this.fovPunch = 0;

    const targetFov = Math.max(42, Math.min(96, this.baseFov + this.speedFovBonus + this.fovPunch));
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 11.0);

    // 4. Active tweens
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      tw.elapsed += dt;
      const p = Math.min(1, tw.elapsed / tw.duration);
      tw.onUpdate(tw.from + (tw.to - tw.from) * tw.ease(p));
      if (p >= 1) {
        this.tweens.splice(i, 1);
        tw.onComplete?.();
      }
    }

    return effectiveScale;
  }

  getShakeOffset(): Readonly<CameraShakeOffset> {
    return this.shakeOutput;
  }

  getCurrentFov(): number {
    return this.currentFov;
  }

  getTrauma(): number {
    return this.trauma;
  }

  reset(): void {
    this.hitstopRemaining = 0;
    this.baseTimeScale = 1.0;
    this.trauma = 0;
    this.tremorFloor = 0;
    this.tremorTimer = 0;
    this.fovPunch = 0;
    this.speedFovBonus = 0;
    this.currentFov = this.baseFov;
    this.tweens.length = 0;
  }

  dispose(): void {
    this.unbindEvents();
    this.reset();
  }
}
