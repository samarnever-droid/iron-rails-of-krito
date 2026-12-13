import type { EventBus, GameEventMap } from '../core/EventBus';
import type { InteractiveBeatId, QteDisplayState, Vec3 } from '../game/types';

export type InteractiveBeatPhase = 'idle' | 'active' | 'resolving' | 'complete';

export type InteractiveBeatRating = 'perfect' | 'good' | 'completed';

export interface InteractiveBeatOutcome {
  beatId: InteractiveBeatId;
  rating: InteractiveBeatRating;
  retries: number;
  elapsedSec: number;
}

export interface InteractiveActionResult {
  handled: boolean;
  succeeded: boolean;
  rating?: InteractiveBeatRating;
}

export interface InteractiveBeatUpdateContext {
  /** Normalized 0..1 progress along the collapsing hallway for `hallway_escape` */
  hallwayProgress?: number;
  /** Optional raw player Z coordinate inside farmhouse hallway (`0` -> `-22m`) */
  playerZ?: number;
}

export interface InteractiveBeatCallbacks {
  onSuccess?: (beatId: InteractiveBeatId, rating: InteractiveBeatRating) => void;
  onRetry?: (beatId: InteractiveBeatId, retryCount: number) => void;
  onComplete?: (outcome: InteractiveBeatOutcome) => void;
}

interface HallwayBeamThreshold {
  beamIndex: number;
  progressThreshold: number;
  position: Vec3;
  triggered: boolean;
}

const HALLWAY_START_Z = -1.5;
const HALLWAY_TARGET_Z = -21.5;

const DEFAULT_HALLWAY_BEAMS: readonly Omit<HallwayBeamThreshold, 'triggered'>[] = [
  { beamIndex: 0, progressThreshold: 0.24, position: { x: -0.45, y: 3.6, z: -6.5 } },
  { beamIndex: 1, progressThreshold: 0.54, position: { x: 0.5, y: 3.6, z: -13.2 } },
  { beamIndex: 2, progressThreshold: 0.82, position: { x: -0.2, y: 3.6, z: -19.2 } },
];

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Dedicated interactive sequence controller for all 5 Act I narrative beats:
 *  - `knife_hide`: Concealing the small steel dinner knife beneath Kreepa's skirt (tap or hold)
 *  - `hallway_escape`: Playable frantic 28m hallway sprint with 3 telegraphed falling ceiling beams
 *  - `almirah_dive`: Slow-motion (`0.32x`) dive beneath the massive falling wooden almirah
 *  - `knife_defiance_qte`: Slow-motion (`0.25x`) shrinking ring strike down on Soldier 1 (hitstop + failsafe retry)
 *  - `check_skirt_empty`: Interactive shock check aboard the Armored Train + steel bulkhead slam
 *
 * Strictly deterministic (zero Math.random()), zero soft-lock guarantee, and emits
 * both `story:qte` and `story:beatPrompt` for complete cross-system compatibility.
 */
export class InteractiveBeatManager {
  private readonly bus: EventBus<GameEventMap>;
  private callbacks: InteractiveBeatCallbacks = {};

  private activeBeatId: InteractiveBeatId | null = null;
  private phase: InteractiveBeatPhase = 'idle';
  private elapsedSec = 0;
  private resolveTimerSec = 0;
  private resolveDurationSec = 0;
  private retries = 0;
  private rating: InteractiveBeatRating = 'good';

  // Per-beat runtime state
  private actionHeld = false;
  private tapLocked = false;
  private chargeProgress = 0;
  private ringElapsedSec = 0;
  private ringDurationSec = 3.0;
  private hallwayProgress = 0;
  private hallwayTremorCooldown = 0;
  private hallwayBeams: HallwayBeamThreshold[] = [];
  private doorSlamFired = false;

  private displayState: QteDisplayState | null = null;
  private readonly history: Partial<Record<InteractiveBeatId, InteractiveBeatOutcome>> = {};

  constructor(bus: EventBus<GameEventMap>, callbacks?: InteractiveBeatCallbacks) {
    this.bus = bus;
    if (callbacks) {
      this.callbacks = callbacks;
    }
  }

  setCallbacks(callbacks: InteractiveBeatCallbacks): void {
    this.callbacks = callbacks;
  }

  startBeat(beatId: InteractiveBeatId): QteDisplayState {
    this.activeBeatId = beatId;
    this.phase = 'active';
    this.elapsedSec = 0;
    this.resolveTimerSec = 0;
    this.resolveDurationSec = 0;
    this.retries = 0;
    this.rating = 'good';
    this.actionHeld = false;
    this.tapLocked = false;
    this.chargeProgress = 0;
    this.ringElapsedSec = 0;
    this.hallwayProgress = 0;
    this.hallwayTremorCooldown = 0.25;
    this.doorSlamFired = false;

    if (beatId === 'almirah_dive') {
      this.ringDurationSec = 3.2;
    } else if (beatId === 'knife_defiance_qte') {
      this.ringDurationSec = 2.8;
    } else {
      this.ringDurationSec = 1.0;
    }

    if (beatId === 'hallway_escape') {
      this.hallwayBeams = DEFAULT_HALLWAY_BEAMS.map((beam) => ({
        ...beam,
        position: { ...beam.position },
        triggered: false,
      }));
    } else {
      this.hallwayBeams = [];
    }

    const initialState = this.buildActiveDisplayState(beatId);
    this.displayState = initialState;
    this.bus.emit('story:beatTrigger', { beatId, phase: 'start' });
    this.emitPromptState(initialState);
    return initialState;
  }

  cancel(): void {
    if (this.activeBeatId === null && this.displayState === null) return;
    this.activeBeatId = null;
    this.phase = 'idle';
    this.actionHeld = false;
    this.tapLocked = false;
    this.displayState = null;
    this.emitPromptState(null);
  }

  /**
   * Immediately finalizes the active interactive beat (used for Skip Scene or QA state jumps).
   */
  completeImmediately(): void {
    if (!this.activeBeatId || this.phase === 'idle' || this.phase === 'complete') return;
    const beatId = this.activeBeatId;
    this.rating = 'completed';
    if (beatId === 'check_skirt_empty' && !this.doorSlamFired) {
      this.fireTrainDoorSlam();
    }
    this.finishBeat(beatId);
  }

  setActionHeld(held: boolean): void {
    this.actionHeld = held;
  }

  /**
   * Handles discrete player interaction (`E`, `Space`, `F`, `Enter`, `LMB`, or `ui:qteAction`).
   */
  triggerAction(): InteractiveActionResult {
    if (!this.activeBeatId || this.phase !== 'active') {
      return { handled: false, succeeded: false };
    }

    switch (this.activeBeatId) {
      case 'knife_hide': {
        this.tapLocked = true;
        this.bus.emit('story:audioCue', { cue: 'knife_tuck', speaker: 'kreepa', volume: 0.85 });
        return { handled: true, succeeded: true, rating: 'perfect' };
      }

      case 'hallway_escape': {
        // Allows accessibility/keyboard tap bursts to surge forward along the hallway
        const nextProgress = clamp01(this.hallwayProgress + 0.28);
        this.applyHallwayProgress(nextProgress);
        this.bus.emit('feel:fovPunch', { degrees: 3.5 });
        return { handled: true, succeeded: true, rating: 'good' };
      }

      case 'almirah_dive': {
        const progress = clamp01(this.ringElapsedSec / this.ringDurationSec);
        const isPerfect = progress >= 0.42 && progress <= 0.82;
        const isValid = progress >= 0.04 && progress <= 0.98;
        if (!isValid) {
          this.triggerRetry('almirah_dive');
          return { handled: true, succeeded: false };
        }
        const rating: InteractiveBeatRating = isPerfect ? 'perfect' : 'good';
        this.enterAlmirahResolve(rating);
        return { handled: true, succeeded: true, rating };
      }

      case 'knife_defiance_qte': {
        const progress = clamp01(this.ringElapsedSec / this.ringDurationSec);
        const isPerfect = progress >= 0.5 && progress <= 0.84;
        const isValid = progress >= 0.05 && progress <= 0.98;
        if (!isValid) {
          this.triggerRetry('knife_defiance_qte');
          return { handled: true, succeeded: false };
        }
        const rating: InteractiveBeatRating = isPerfect ? 'perfect' : 'good';
        this.enterKnifeDefianceResolve(rating);
        return { handled: true, succeeded: true, rating };
      }

      case 'check_skirt_empty': {
        this.enterCheckSkirtResolve();
        return { handled: true, succeeded: true, rating: 'completed' };
      }
    }
  }

  /**
   * Advances interactive beat timers using real (unscaled) delta time so slow-motion
   * dilation never stalls the shrinking ring or resolution animation.
   */
  update(rawDt: number, context?: InteractiveBeatUpdateContext): void {
    if (!this.activeBeatId || this.phase === 'idle' || this.phase === 'complete') return;
    const dt = Math.max(0, Math.min(rawDt, 0.1));
    this.elapsedSec += dt;

    if (this.phase === 'resolving') {
      this.resolveTimerSec += dt;
      if (
        this.activeBeatId === 'check_skirt_empty' &&
        !this.doorSlamFired &&
        this.resolveTimerSec >= 0.48
      ) {
        this.fireTrainDoorSlam();
      }
      if (this.resolveTimerSec >= this.resolveDurationSec) {
        this.finishBeat(this.activeBeatId);
      }
      return;
    }

    switch (this.activeBeatId) {
      case 'knife_hide': {
        if (this.tapLocked) {
          this.chargeProgress = clamp01(this.chargeProgress + dt / 0.34);
        } else if (this.actionHeld) {
          this.chargeProgress = clamp01(this.chargeProgress + dt / 0.42);
        } else if (this.chargeProgress > 0) {
          this.chargeProgress = clamp01(this.chargeProgress - dt * 0.65);
        }

        this.displayState = this.buildDisplayState();
        this.emitPromptState(this.displayState);

        if (this.chargeProgress >= 1.0) {
          this.rating = 'perfect';
          this.phase = 'resolving';
          this.resolveTimerSec = 0;
          this.resolveDurationSec = 0.25;
          this.bus.emit('story:beatTrigger', { beatId: 'knife_hide', phase: 'success' });
          this.bus.emit('story:vfxCue', {
            cue: 'knife_glint_subtle',
            position: { x: 0.52, y: 0.76, z: 1.02 },
            intensity: 0.75,
          });
          this.callbacks.onSuccess?.('knife_hide', this.rating);
          this.emitPromptState(null);
        }
        break;
      }

      case 'hallway_escape': {
        if (context?.hallwayProgress !== undefined) {
          this.applyHallwayProgress(Math.max(this.hallwayProgress, clamp01(context.hallwayProgress)));
        } else if (context?.playerZ !== undefined) {
          const normalized = clamp01(
            (HALLWAY_START_Z - context.playerZ) / (HALLWAY_START_Z - HALLWAY_TARGET_Z)
          );
          this.applyHallwayProgress(Math.max(this.hallwayProgress, normalized));
        }

        this.hallwayTremorCooldown -= dt;
        if (this.hallwayTremorCooldown <= 0) {
          this.hallwayTremorCooldown = 1.15;
          this.bus.emit('story:tremor', { intensity: 0.38, durationSec: 0.55 });
          this.bus.emit('feel:shake', { trauma: 0.26 });
          this.bus.emit('story:audioCue', { cue: 'titan_footstep', volume: 0.65 });
        }

        this.displayState = this.buildDisplayState();
        this.emitPromptState(this.displayState);

        if (this.hallwayProgress >= 0.99) {
          this.rating = 'completed';
          this.bus.emit('story:beatTrigger', { beatId: 'hallway_escape', phase: 'success' });
          this.callbacks.onSuccess?.('hallway_escape', 'completed');
          this.finishBeat('hallway_escape');
        }
        break;
      }

      case 'almirah_dive': {
        this.ringElapsedSec += dt;
        if (this.ringElapsedSec >= this.ringDurationSec) {
          this.triggerRetry('almirah_dive');
        } else {
          this.displayState = this.buildDisplayState();
          this.emitPromptState(this.displayState);
        }
        break;
      }

      case 'knife_defiance_qte': {
        this.ringElapsedSec += dt;
        if (this.ringElapsedSec >= this.ringDurationSec) {
          this.triggerRetry('knife_defiance_qte');
        } else {
          this.displayState = this.buildDisplayState();
          this.emitPromptState(this.displayState);
        }
        break;
      }

      case 'check_skirt_empty': {
        // Gentle breathing urgency pulse until player presses E / Click
        this.displayState = this.buildDisplayState();
        this.emitPromptState(this.displayState);
        break;
      }
    }
  }

  /**
   * External gameplay hook allowing `Scene1AFarmhouse` / `GameplayManager` to stream
   * Kreepa's hallway Z position directly into `hallway_escape`.
   */
  updateHallwayPosition(playerZ: number): void {
    if (this.activeBeatId !== 'hallway_escape' || this.phase !== 'active') return;
    const normalized = clamp01(
      (HALLWAY_START_Z - playerZ) / (HALLWAY_START_Z - HALLWAY_TARGET_Z)
    );
    this.applyHallwayProgress(Math.max(this.hallwayProgress, normalized));
  }

  getActiveBeatId(): InteractiveBeatId | null {
    return this.activeBeatId;
  }

  getPhase(): InteractiveBeatPhase {
    return this.phase;
  }

  getDisplayState(): QteDisplayState | null {
    return this.displayState ? { ...this.displayState } : null;
  }

  /**
   * Returns recommended world simulation timeScale so the engine slows motion
   * dramatically during `almirah_dive` (0.32x) and `knife_defiance_qte` (0.25x).
   */
  getRecommendedTimeScale(): number {
    if (this.phase !== 'active') return 1.0;
    if (this.activeBeatId === 'almirah_dive') return 0.32;
    if (this.activeBeatId === 'knife_defiance_qte') return 0.25;
    return 1.0;
  }

  getResultHistory(): Readonly<Partial<Record<InteractiveBeatId, InteractiveBeatOutcome>>> {
    return { ...this.history };
  }

  private applyHallwayProgress(nextProgress: number): void {
    this.hallwayProgress = clamp01(nextProgress);
    for (let i = 0; i < this.hallwayBeams.length; i++) {
      const beam = this.hallwayBeams[i];
      if (!beam.triggered && this.hallwayProgress >= beam.progressThreshold) {
        beam.triggered = true;
        this.bus.emit('story:beamFall', {
          position: { ...beam.position },
          beamIndex: beam.beamIndex,
        });
        this.bus.emit('feel:shake', { trauma: 0.56 });
        this.bus.emit('story:vfxCue', {
          cue: 'beam_fall_dust_curtain',
          position: { ...beam.position },
          intensity: 0.95,
        });
        this.bus.emit('story:audioCue', { cue: 'beam_crash', volume: 0.92 });
      }
    }
  }

  private enterAlmirahResolve(rating: InteractiveBeatRating): void {
    this.rating = rating;
    this.phase = 'resolving';
    this.resolveTimerSec = 0;
    this.resolveDurationSec = 0.65;

    const crashPos: Vec3 = { x: 0, y: 1.2, z: -24.0 };
    this.bus.emit('story:beatTrigger', { beatId: 'almirah_dive', phase: 'success' });
    this.bus.emit('story:almirahCrash', { position: crashPos });
    this.bus.emit('feel:hitstop', { durationMs: 65, timeScale: 0.1 });
    this.bus.emit('feel:shake', { trauma: 0.85 });
    this.bus.emit('feel:fovPunch', { degrees: 7 });
    this.bus.emit('story:vfxCue', {
      cue: 'almirah_impact_dust_blackout',
      position: crashPos,
      intensity: 1.0,
    });
    this.bus.emit('story:audioCue', { cue: 'almirah_slam', volume: 1.0 });

    this.displayState = null;
    this.emitPromptState(null);
    this.callbacks.onSuccess?.('almirah_dive', rating);
  }

  private enterKnifeDefianceResolve(rating: InteractiveBeatRating): void {
    this.rating = rating;
    this.phase = 'resolving';
    this.resolveTimerSec = 0;
    this.resolveDurationSec = 0.72;

    const impactPos: Vec3 = { x: 0.72, y: 1.32, z: 0.42 };
    this.bus.emit('story:beatTrigger', { beatId: 'knife_defiance_qte', phase: 'success' });
    this.bus.emit('feel:hitstop', { durationMs: 85, timeScale: 0.05 });
    this.bus.emit('feel:impactPost', {
      mode: 'slash_cut',
      worldPos: impactPos,
      strength: 1.0,
    });
    this.bus.emit('feel:shake', { trauma: 0.78 });
    this.bus.emit('feel:fovPunch', { degrees: 8 });
    this.bus.emit('story:vfxCue', {
      cue: 'knife_defiance_slash_arc',
      position: impactPos,
      intensity: 1.0,
    });
    this.bus.emit('story:audioCue', { cue: 'knife_strike', speaker: 'kreepa_angry', volume: 1.0 });

    this.displayState = null;
    this.emitPromptState(null);
    this.callbacks.onSuccess?.('knife_defiance_qte', rating);
  }

  private enterCheckSkirtResolve(): void {
    this.rating = 'completed';
    this.phase = 'resolving';
    this.resolveTimerSec = 0;
    this.resolveDurationSec = 0.95;

    this.bus.emit('story:beatTrigger', { beatId: 'check_skirt_empty', phase: 'success' });
    this.bus.emit('story:audioCue', {
      cue: 'cloth_check_empty',
      speaker: 'kreepa',
      volume: 0.85,
    });
    this.bus.emit('feel:fovPunch', { degrees: -4 });

    this.displayState = null;
    this.emitPromptState(null);
    this.callbacks.onSuccess?.('check_skirt_empty', 'completed');
  }

  private fireTrainDoorSlam(): void {
    this.doorSlamFired = true;
    const doorPos: Vec3 = { x: 5.4, y: 1.4, z: 0.0 };
    this.bus.emit('story:doorSlam', { position: doorPos });
    this.bus.emit('feel:shake', { trauma: 0.58 });
    this.bus.emit('story:vfxCue', {
      cue: 'steel_door_slam_sparks',
      position: doorPos,
      intensity: 0.9,
    });
    this.bus.emit('story:audioCue', { cue: 'steel_door_slam', volume: 1.0 });
  }

  /**
   * Zero soft-lock failsafe: resets the converging ring after a visceral struggle pulse
   * and widens the response window slightly so players feel intense pressure without getting stuck.
   */
  private triggerRetry(beatId: 'almirah_dive' | 'knife_defiance_qte'): void {
    this.retries += 1;
    this.ringElapsedSec = 0;
    this.ringDurationSec = beatId === 'knife_defiance_qte' ? 3.2 : 3.5;

    this.bus.emit('story:beatTrigger', { beatId, phase: 'retry' });
    this.bus.emit('feel:shake', { trauma: 0.42 });
    this.bus.emit('story:audioCue', {
      cue: beatId === 'knife_defiance_qte' ? 'chains_clink' : 'wood_splinter',
      volume: 0.85,
    });
    this.callbacks.onRetry?.(beatId, this.retries);

    this.displayState = this.buildDisplayState();
    this.emitPromptState(this.displayState);
  }

  private finishBeat(beatId: InteractiveBeatId): void {
    const outcome: InteractiveBeatOutcome = {
      beatId,
      rating: this.rating,
      retries: this.retries,
      elapsedSec: Number(this.elapsedSec.toFixed(3)),
    };
    this.history[beatId] = outcome;
    this.phase = 'complete';
    this.activeBeatId = null;
    this.displayState = null;

    this.emitPromptState(null);
    this.bus.emit('story:beatTrigger', { beatId, phase: 'complete' });
    this.callbacks.onComplete?.(outcome);
  }

  private buildDisplayState(): QteDisplayState | null {
    if (!this.activeBeatId || this.phase !== 'active') return null;
    return this.buildActiveDisplayState(this.activeBeatId);
  }

  private buildActiveDisplayState(beatId: InteractiveBeatId): QteDisplayState {
    switch (beatId) {
      case 'knife_hide': {
        const pulse = 0.5 + 0.5 * Math.sin(this.elapsedSec * 4.2);
        return {
          active: true,
          beatId: 'knife_hide',
          promptLabel: 'SLIP STEEL KNIFE BENEATH SKIRT',
          keyHint: 'E / CLICK',
          subText: this.tapLocked || this.actionHeld ? 'Concealing frontier steel...' : 'Hide the knife before Mother notices',
          progress: this.chargeProgress > 0 ? this.chargeProgress : Number((0.18 + pulse * 0.12).toFixed(3)),
          windowStart: 0.0,
          windowEnd: 1.0,
          urgent: false,
          screenX: 0.55,
          screenY: 0.67,
        };
      }

      case 'hallway_escape': {
        return {
          active: true,
          beatId: 'hallway_escape',
          promptLabel: 'SPRINT DOWN THE COLLAPSING HALLWAY',
          keyHint: 'W + SHIFT',
          subText: `Dodge falling ceiling beams — ${Math.round(this.hallwayProgress * 100)}% to shelter`,
          progress: this.hallwayProgress,
          windowStart: 0.0,
          windowEnd: 1.0,
          urgent: true,
          screenX: 0.5,
          screenY: 0.78,
        };
      }

      case 'almirah_dive': {
        const progress = clamp01(this.ringElapsedSec / this.ringDurationSec);
        return {
          active: true,
          beatId: 'almirah_dive',
          promptLabel: 'DIVE BENEATH THE ALMIRAH!',
          keyHint: 'SPACE / E',
          subText: this.retries > 0 ? 'BRACE & DIVE NOW!' : 'Slow-motion collapse — dive into the hollow wedge!',
          progress,
          windowStart: 0.15,
          windowEnd: 0.92,
          urgent: true,
          screenX: 0.52,
          screenY: 0.58,
        };
      }

      case 'knife_defiance_qte': {
        const progress = clamp01(this.ringElapsedSec / this.ringDurationSec);
        return {
          active: true,
          beatId: 'knife_defiance_qte',
          promptLabel: 'DRAW KNIFE & STRIKE!',
          keyHint: 'LMB / SPACE / F',
          subText: this.retries > 0 ? 'WRENCH FREE — STRIKE NOW!' : 'I AM NOT A SLAVE!',
          progress,
          windowStart: 0.2,
          windowEnd: 0.9,
          urgent: true,
          screenX: 0.5,
          screenY: 0.54,
        };
      }

      case 'check_skirt_empty': {
        const pulse = 0.5 + 0.5 * Math.sin(this.elapsedSec * 3.4);
        return {
          active: true,
          beatId: 'check_skirt_empty',
          promptLabel: 'CHECK HIDDEN SKIRT FOLD',
          keyHint: 'E / CLICK',
          subText: 'Reach beneath your skirt hem...',
          progress: Number((0.25 + pulse * 0.2).toFixed(3)),
          windowStart: 0.0,
          windowEnd: 1.0,
          urgent: false,
          screenX: 0.46,
          screenY: 0.65,
        };
      }
    }
  }

  private emitPromptState(state: QteDisplayState | null): void {
    const payload = state ? { ...state } : null;
    this.bus.emit('story:qte', { state: payload });
    this.bus.emit('story:beatPrompt', { state: payload });
  }
}
