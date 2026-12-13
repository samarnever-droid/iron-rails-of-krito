/**
 * Real-Time Procedural Adaptive Music Synthesizer
 * for IRON RAILS OF KRITO — Ashen Vow: Act I.
 *
 * Uses a tempo-locked lookahead Web Audio step scheduler with dual crossfading
 * gain rails, procedurally generated stereo hall reverb, expressive dark-industrial
 * orchestral instruments (bowed cello, dark brass, plucked frontier lute, wooden flute,
 * taiko war drums, iron anvil/bells), dynamic gameplay intensity modulation, and
 * dialogue/hitstop ducking.
 */

import { AudioRng, SharedAudioBuffers, midiToFreq, rampGain, smoothParam } from './SfxSynth';

/** Canonical MusicMood values matching ARCHITECTURE.md Section 4.2 */
export type CanonicalMusicMood =
  | 'silent'
  | 'title_theme'
  | 'krito_warmth'
  | 'stampede_dread'
  | 'rubble_cannons'
  | 'armored_train'
  | 'garrison_drill'
  | 'breach_combat'
  | 'victory_stinger'
  | 'defeat_stinger';

/** Accepts both ARCHITECTURE.md Section 4.2 names and brief alias names */
export type MusicMoodInput =
  | CanonicalMusicMood
  | 'title'
  | 'farmhouse_warm'
  | 'dread_stampede'
  | 'rubble_tragedy'
  | 'train_tension'
  | 'combat_garrison'
  | 'boss_siege';

export function normalizeMusicMood(mood: MusicMoodInput): CanonicalMusicMood {
  switch (mood) {
    case 'title':
      return 'title_theme';
    case 'farmhouse_warm':
      return 'krito_warmth';
    case 'dread_stampede':
      return 'stampede_dread';
    case 'rubble_tragedy':
      return 'rubble_cannons';
    case 'train_tension':
      return 'armored_train';
    case 'combat_garrison':
      return 'garrison_drill';
    case 'boss_siege':
      return 'breach_combat';
    default:
      return mood;
  }
}

export interface DynamicMusicTelemetry {
  speedMs?: number;
  combo?: number;
  bossPhase?: number; // 0 = no boss, 1 = phase 1, 2 = phase 2 enraged
  bossHpRatio?: number | null;
  overdriveActive?: boolean;
}

interface MusicRail {
  id: 'A' | 'B';
  gain: GainNode;
  active: boolean;
  mood: CanonicalMusicMood;
  step: number;
  bar: number;
  nextNoteTime: number;
  fadeOutTimer: number | null;
}

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.14;

export class AdaptiveMusicSynth {
  private readonly ctx: AudioContext;
  private readonly buffers: SharedAudioBuffers;
  private readonly rng: AudioRng;

  private readonly masterFilter: BiquadFilterNode;
  private readonly dialogueDuckGain: GainNode;
  private readonly hitstopDuckGain: GainNode;
  private readonly pauseGain: GainNode;
  private readonly dryMix: GainNode;
  private readonly reverbSend: GainNode;
  private readonly reverbNode: ConvolverNode;

  private readonly rails: [MusicRail, MusicRail];
  private activeRailIdx: 0 | 1 = 0;

  private currentMood: CanonicalMusicMood = 'silent';
  private intensity = 0.35;
  private targetIntensity = 0.35;
  private paused = false;
  private dialogueDucked = false;
  private disposed = false;

  private schedulerTimer: number | null = null;
  private readonly activeSources = new Set<AudioScheduledSourceNode>();

  constructor(
    ctx: AudioContext,
    musicBus: GainNode,
    buffers: SharedAudioBuffers,
    rng: AudioRng,
  ) {
    this.ctx = ctx;
    this.buffers = buffers;
    this.rng = rng;

    // Master music tone-shaping + ducking chain
    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = 5200;
    this.masterFilter.Q.value = 0.7;

    this.dialogueDuckGain = ctx.createGain();
    this.dialogueDuckGain.gain.value = 1.0;

    this.hitstopDuckGain = ctx.createGain();
    this.hitstopDuckGain.gain.value = 1.0;

    this.pauseGain = ctx.createGain();
    this.pauseGain.gain.value = 1.0;

    this.dryMix = ctx.createGain();
    this.dryMix.gain.value = 0.78;

    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.44;

    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = buffers.reverbImpulse;

    this.masterFilter.connect(this.dryMix);
    this.masterFilter.connect(this.reverbSend);
    this.reverbSend.connect(this.reverbNode);

    this.dryMix.connect(this.dialogueDuckGain);
    this.reverbNode.connect(this.dialogueDuckGain);
    this.dialogueDuckGain.connect(this.hitstopDuckGain);
    this.hitstopDuckGain.connect(this.pauseGain);
    this.pauseGain.connect(musicBus);

    // Dual crossfading rails
    const gainA = ctx.createGain();
    gainA.gain.value = 0;
    gainA.connect(this.masterFilter);

    const gainB = ctx.createGain();
    gainB.gain.value = 0;
    gainB.connect(this.masterFilter);

    this.rails = [
      { id: 'A', gain: gainA, active: false, mood: 'silent', step: 0, bar: 0, nextNoteTime: 0, fadeOutTimer: null },
      { id: 'B', gain: gainB, active: false, mood: 'silent', step: 0, bar: 0, nextNoteTime: 0, fadeOutTimer: null },
    ];
  }

  public getMood(): CanonicalMusicMood {
    return this.currentMood;
  }

  /**
   * Crossfade seamlessly to the requested musical mood via dual gain rails.
   */
  public setMood(moodInput: MusicMoodInput, fadeSec?: number): void {
    if (this.disposed) return;
    const mood = normalizeMusicMood(moodInput);

    const currentRail = this.rails[this.activeRailIdx];
    if (mood === this.currentMood && currentRail.active) {
      return;
    }

    const defaultFade =
      mood === 'stampede_dread' || mood === 'victory_stinger' || mood === 'defeat_stinger'
        ? 0.5
        : 1.55;
    const dur = Math.max(0.15, fadeSec ?? defaultFade);
    const t = this.ctx.currentTime;

    // Fade out currently active rail cleanly
    if (currentRail.active) {
      if (currentRail.fadeOutTimer !== null) {
        window.clearTimeout(currentRail.fadeOutTimer);
      }
      rampGain(currentRail.gain.gain, 0, t, dur);
      const railToRetire = currentRail;
      railToRetire.fadeOutTimer = window.setTimeout(() => {
        railToRetire.active = false;
        railToRetire.mood = 'silent';
        railToRetire.fadeOutTimer = null;
        this.maybeStopScheduler();
      }, Math.ceil((dur + 0.08) * 1000));
    }

    this.currentMood = mood;

    if (mood === 'silent') {
      return;
    }

    // Activate opposite rail cleanly
    const nextIdx: 0 | 1 = this.activeRailIdx === 0 ? 1 : 0;
    this.activeRailIdx = nextIdx;
    const nextRail = this.rails[nextIdx];

    if (nextRail.fadeOutTimer !== null) {
      window.clearTimeout(nextRail.fadeOutTimer);
      nextRail.fadeOutTimer = null;
    }

    nextRail.mood = mood;
    nextRail.step = 0;
    nextRail.bar = 0;
    nextRail.nextNoteTime = t + 0.04;
    nextRail.active = true;

    nextRail.gain.gain.setValueAtTime(0.0001, t);
    rampGain(nextRail.gain.gain, 1.0, t, dur);

    // Fire stinger immediately as a musical phrase if stinger mood
    if (mood === 'victory_stinger') {
      this.scheduleVictoryStinger(nextRail.gain, t + 0.04);
      nextRail.fadeOutTimer = window.setTimeout(() => {
        nextRail.active = false;
        nextRail.fadeOutTimer = null;
        this.maybeStopScheduler();
      }, 4800);
      return;
    }
    if (mood === 'defeat_stinger') {
      this.scheduleDefeatStinger(nextRail.gain, t + 0.04);
      nextRail.fadeOutTimer = window.setTimeout(() => {
        nextRail.active = false;
        nextRail.fadeOutTimer = null;
        this.maybeStopScheduler();
      }, 4400);
      return;
    }

    this.ensureSchedulerRunning();
  }

  /** Set dynamic combat/traversal intensity [0..1] */
  public setIntensity(level: number): void {
    if (this.disposed) return;
    this.targetIntensity = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0.35));
    this.intensity += (this.targetIntensity - this.intensity) * 0.25;
    this.updateMasterFilter();
  }

  /** Drive musical intensity smoothly from live Gas Rig & Boss telemetry */
  public updateDynamicState(telemetry: DynamicMusicTelemetry): void {
    if (this.disposed) return;
    const speedFactor = Math.max(0, Math.min(1, ((telemetry.speedMs ?? 0) - 10) / 58));
    const comboFactor = Math.max(0, Math.min(1, (telemetry.combo ?? 0) / 8));
    let bossFactor = 0;
    if (telemetry.bossPhase && telemetry.bossPhase > 0) {
      bossFactor = telemetry.bossPhase >= 2 ? 0.95 : 0.65;
    } else if (telemetry.bossHpRatio !== null && telemetry.bossHpRatio !== undefined) {
      bossFactor = telemetry.bossHpRatio < 0.45 ? 0.95 : 0.65;
    }
    const overdriveBoost = telemetry.overdriveActive ? 0.3 : 0;

    const combined = Math.max(
      bossFactor,
      Math.min(1, 0.22 + speedFactor * 0.42 + comboFactor * 0.36 + overdriveBoost),
    );
    this.setIntensity(combined);
  }

  /** Duck music gently under dialogue (ARCHITECTURE.md Section 7.1: 0.48 -> ~0.22) */
  public setDialogueDuck(ducked: boolean): void {
    if (this.disposed || this.dialogueDucked === ducked) return;
    this.dialogueDucked = ducked;
    const t = this.ctx.currentTime;
    smoothParam(this.dialogueDuckGain.gain, ducked ? 0.46 : 1.0, t, 0.16);
    this.updateMasterFilter();
  }

  /** Brief dramatic duck during hitstop/impact frames (0.48 -> ~0.30) */
  public setHitstopDuck(ducked: boolean): void {
    if (this.disposed) return;
    smoothParam(this.hitstopDuckGain.gain, ducked ? 0.62 : 1.0, this.ctx.currentTime, ducked ? 0.025 : 0.14);
  }

  public setPaused(paused: boolean): void {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;
    const t = this.ctx.currentTime;
    rampGain(this.pauseGain.gain, paused ? 0.0001 : 1.0, t, 0.18);
    if (!paused) {
      // Re-anchor nextNoteTime so waking from pause never plays a burst of missed steps
      for (const rail of this.rails) {
        if (rail.active) {
          rail.nextNoteTime = Math.max(rail.nextNoteTime, t + 0.05);
        }
      }
    }
  }

  public stop(fadeSec = 0.4): void {
    this.setMood('silent', fadeSec);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    for (const rail of this.rails) {
      rail.active = false;
      if (rail.fadeOutTimer !== null) {
        window.clearTimeout(rail.fadeOutTimer);
        rail.fadeOutTimer = null;
      }
      try {
        rail.gain.disconnect();
      } catch {
        // Ignore
      }
    }
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Already stopped
      }
    }
    this.activeSources.clear();

    const nodes: AudioNode[] = [
      this.masterFilter,
      this.dialogueDuckGain,
      this.hitstopDuckGain,
      this.pauseGain,
      this.dryMix,
      this.reverbSend,
      this.reverbNode,
    ];
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        // Ignore
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Scheduler Loop
  // ---------------------------------------------------------------------------

  private updateMasterFilter(): void {
    const baseHz = this.dialogueDucked ? 2100 : 3400 + this.intensity * 4200;
    smoothParam(this.masterFilter.frequency, baseHz, this.ctx.currentTime, 0.18);
  }

  private ensureSchedulerRunning(): void {
    if (this.schedulerTimer !== null || this.disposed) return;
    this.schedulerTimer = window.setInterval(() => this.schedulerTick(), LOOKAHEAD_MS);
  }

  private maybeStopScheduler(): void {
    const anyActive = this.rails[0].active || this.rails[1].active;
    if (!anyActive && this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private schedulerTick(): void {
    if (this.disposed || this.paused || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const horizon = now + SCHEDULE_AHEAD_SEC;

    for (const rail of this.rails) {
      if (!rail.active || rail.mood === 'silent' || rail.mood === 'victory_stinger' || rail.mood === 'defeat_stinger') {
        continue;
      }
      // Guard against runaway catchup after background tab suspension
      if (rail.nextNoteTime < now - 0.25) {
        rail.nextNoteTime = now + 0.04;
      }

      const { stepDurSec, stepsPerBar } = this.getMoodTiming(rail.mood);
      let safety = 0;
      while (rail.nextNoteTime < horizon && safety < 8) {
        this.scheduleStep(rail, rail.nextNoteTime, stepDurSec);
        rail.step += 1;
        if (rail.step >= stepsPerBar) {
          rail.step = 0;
          rail.bar = (rail.bar + 1) % 8;
        }
        rail.nextNoteTime += stepDurSec;
        safety++;
      }
    }
  }

  private getMoodTiming(mood: CanonicalMusicMood): { stepDurSec: number; stepsPerBar: number } {
    switch (mood) {
      case 'title_theme':
        return { stepDurSec: 60 / 68 / 2, stepsPerBar: 8 }; // 8th notes @ 68 BPM
      case 'krito_warmth':
        return { stepDurSec: 60 / 84 / 2, stepsPerBar: 8 }; // 8th notes @ 84 BPM
      case 'stampede_dread':
        return { stepDurSec: 60 / 132 / 4, stepsPerBar: 16 }; // 16th notes @ 132 BPM
      case 'rubble_cannons':
        return { stepDurSec: 60 / 62 / 2, stepsPerBar: 8 }; // 8th notes @ 62 BPM
      case 'armored_train':
        return { stepDurSec: 60 / 116 / 2, stepsPerBar: 14 }; // 7/8 asymmetric rail meter!
      case 'garrison_drill':
        return { stepDurSec: 60 / 126 / 4, stepsPerBar: 16 }; // 16th notes @ 126 BPM
      case 'breach_combat':
        return { stepDurSec: 60 / 144 / 4, stepsPerBar: 16 }; // 16th notes @ 144 BPM
      default:
        return { stepDurSec: 0.25, stepsPerBar: 8 };
    }
  }

  // ---------------------------------------------------------------------------
  // 7 COMPOSITIONAL MOOD SEQUENCERS
  // ---------------------------------------------------------------------------

  private scheduleStep(rail: MusicRail, time: number, stepDur: number): void {
    switch (rail.mood) {
      case 'title_theme':
        this.seqTitleTheme(rail.gain, rail.bar, rail.step, time, stepDur);
        break;
      case 'krito_warmth':
        this.seqKritoWarmth(rail.gain, rail.bar, rail.step, time, stepDur);
        break;
      case 'stampede_dread':
        this.seqStampedeDread(rail.gain, rail.bar, rail.step, time, stepDur);
        break;
      case 'rubble_cannons':
        this.seqRubbleCannons(rail.gain, rail.bar, rail.step, time, stepDur);
        break;
      case 'armored_train':
        this.seqArmoredTrain(rail.gain, rail.bar, rail.step, time, stepDur);
        break;
      case 'garrison_drill':
        this.seqGarrisonDrill(rail.gain, rail.bar, rail.step, time, stepDur);
        break;
      case 'breach_combat':
        this.seqBreachCombat(rail.gain, rail.bar, rail.step, time, stepDur);
        break;
    }
  }

  /**
   * 1. TITLE THEME (68 BPM, D Minor):
   * Haunting dark-industrial bowed cello drone + distant iron anvil pulse + soaring minor horn motif.
   */
  private seqTitleTheme(dest: AudioNode, bar: number, step: number, t: number, d: number): void {
    // Sustained low bowed cello drone (Dm -> Bb -> Gm -> A7sus4)
    const droneRoots = [38, 38, 34, 34, 43, 43, 45, 45]; // D2, Bb1, G2, A2
    const fifths = [45, 45, 41, 41, 50, 50, 52, 52];
    if (step === 0) {
      this.playBowedString(dest, midiToFreq(droneRoots[bar]), t, d * 8.4, 0.22, 620);
      this.playBowedString(dest, midiToFreq(fifths[bar]), t, d * 8.2, 0.11, 880);
    }

    // Distant resonant iron anvil pulse on step 0 & step 5
    if (step === 0) {
      this.playWarDrum(dest, t, 0.22, 0.85);
    }
    if (step === 4 && bar % 2 === 1) {
      this.playIronAnvil(dest, t, 0.085, 0.92);
    }
    if (step === 6) {
      this.playWarDrum(dest, t, 0.11, 0.72);
    }

    // Haunting soaring minor horn / cello motif across 8 bars
    const motif: Record<string, number> = {
      '0:2': 62, // D4
      '0:5': 65, // F4
      '1:0': 69, // A4
      '1:4': 67, // G4
      '2:0': 65, // F4
      '2:4': 62, // D4
      '3:0': 64, // E4
      '4:2': 62, // D4
      '4:5': 65, // F4
      '5:0': 70, // Bb4
      '5:4': 69, // A4
      '6:0': 67, // G4
      '6:4': 65, // F4
      '7:0': 64, // E4
      '7:4': 61, // C#4 (harmonic minor pull back to D!)
    };
    const note = motif[`${bar}:${step}`];
    if (note !== undefined) {
      const isLong = step === 0 || step === 4;
      this.playDarkBrass(dest, midiToFreq(note), t, d * (isLong ? 3.8 : 2.6), 0.125, 1150);
    }
  }

  /**
   * 2. KRITO WARMTH / FARMHOUSE HEARTH (84 BPM, D Major / B Minor warmth):
   * Intimate acoustic plucked frontier lute arpeggios & gentle warm wooden flute.
   */
  private seqKritoWarmth(dest: AudioNode, bar: number, step: number, t: number, d: number): void {
    // 4-bar chord cycle: Dmaj (D F# A D), Aadd9 (A E B E), Bm7 (B F# A D), Gmaj7 (G D F# B)
    const chords = [
      [50, 57, 62, 66, 69, 66, 62, 57], // D
      [45, 52, 57, 61, 64, 61, 57, 52], // A
      [47, 54, 59, 62, 66, 62, 59, 54], // Bm
      [43, 50, 55, 59, 62, 59, 55, 50], // G
    ];
    const chord = chords[bar % 4];
    const note = chord[step];
    const humanize = this.rng.range(-0.006, 0.008);
    const vel = step === 0 ? 0.17 : step === 4 ? 0.14 : 0.11;
    this.playPluckedString(dest, midiToFreq(note), t + Math.max(0, humanize), d * 2.4, vel);

    // Warm low cello hearth pad on bar downbeat
    if (step === 0) {
      const bassRoot = [38, 45, 47, 43][bar % 4];
      this.playBowedString(dest, midiToFreq(bassRoot), t, d * 8.2, 0.12, 480);
    }

    // Gentle lyrical wooden canyon flute phrase
    const flute: Record<string, { n: number; len: number }> = {
      '0:4': { n: 74, len: 3.5 }, // D5
      '1:0': { n: 73, len: 2.5 }, // C#5
      '1:3': { n: 69, len: 4.0 }, // A4
      '2:2': { n: 71, len: 3.0 }, // B4
      '2:6': { n: 74, len: 2.0 }, // D5
      '3:0': { n: 71, len: 3.8 }, // B4
      '3:4': { n: 69, len: 3.5 }, // A4
      '4:2': { n: 78, len: 3.2 }, // F#5
      '5:0': { n: 76, len: 3.5 }, // E5
      '5:4': { n: 73, len: 3.5 }, // C#5
      '6:0': { n: 74, len: 4.5 }, // D5
      '7:2': { n: 71, len: 3.0 }, // B4
      '7:5': { n: 69, len: 3.0 }, // A4
    };
    const fNote = flute[`${bar}:${step}`];
    if (fNote) {
      this.playWoodwind(dest, midiToFreq(fNote.n), t, d * fNote.len, 0.088);
    }
  }

  /**
   * 3. STAMPEDE DREAD (132 BPM, D Phrygian):
   * Rising sub-bass ostinato, frantic polyrhythmic war drums, dissonant brass swells!
   */
  private seqStampedeDread(dest: AudioNode, bar: number, step: number, t: number, d: number): void {
    // Urgent 16th-note Phrygian bass ostinato (D1 - Eb1 - D1 - F1 - G1 - Eb1)
    const bassPattern = [38, 38, 39, 38, 38, 41, 38, 39, 38, 38, 43, 38, 39, 38, 41, 39];
    if (step % 2 === 0 || step === 15) {
      const m = bassPattern[step] + (bar >= 4 ? 1 : 0);
      this.playSubBass(dest, midiToFreq(m), t, d * 1.9, step % 4 === 0 ? 0.28 : 0.19);
    }

    // Frantic floor-shaking polyrhythmic taiko war drums
    if (step === 0 || step === 3 || step === 6 || step === 8 || step === 11 || step === 14) {
      const accent = step === 0 || step === 8 ? 0.32 : 0.21;
      this.playWarDrum(dest, t, accent, step === 0 ? 1.0 : 1.18);
    }
    if (step === 4 || step === 12) {
      this.playRailPerc(dest, t, 0.14, true);
    }

    // Dissonant swelling dark brass tritone / minor-2nd clusters (Eb + A / D + Ab)
    if (step === 0 && bar % 2 === 0) {
      const cluster = bar % 4 === 0 ? [50, 51, 56] : [50, 56, 57];
      for (const m of cluster) {
        this.playDarkBrass(dest, midiToFreq(m), t, d * 15.0, 0.095, 1380);
      }
    }
    // Screaming tense high string tremolo stabs
    if ((step === 0 || step === 8) && bar % 2 === 1) {
      this.playBowedString(dest, midiToFreq(bar >= 4 ? 75 : 74), t, d * 7.5, 0.07, 1950);
    }
  }

  /**
   * 4. RUBBLE CANNONS / TRAGEDY (62 BPM, D Minor):
   * Sparse mournful solo cello melody over cold ash-wind harmonic pad & heavy iron bell tolls.
   */
  private seqRubbleCannons(dest: AudioNode, bar: number, step: number, t: number, d: number): void {
    // Heavy distant iron bell tolling every 2 bars
    if (step === 0 && bar % 2 === 0) {
      this.playIronBell(dest, midiToFreq(bar % 4 === 0 ? 50 : 45), t, 0.14);
    }
    // Cold sparse low tension bass breath
    if (step === 0) {
      const roots = [38, 38, 33, 34, 38, 36, 34, 33]; // D2, A1, Bb1, C2
      this.playBowedString(dest, midiToFreq(roots[bar]), t, d * 8.5, 0.16, 460);
    }
    // Eerie high string harmonic shimmer (A4/D5)
    if (step === 4 && bar % 2 === 1) {
      this.playBowedString(dest, midiToFreq(bar % 4 === 1 ? 69 : 74), t, d * 6.5, 0.055, 1400);
    }

    // Mournful solo cello lament
    const cello: Record<string, { n: number; len: number }> = {
      '0:2': { n: 50, len: 3.5 }, // D3
      '0:6': { n: 53, len: 2.2 }, // F3
      '1:0': { n: 52, len: 4.5 }, // E3
      '2:2': { n: 53, len: 3.0 }, // F3
      '2:5': { n: 55, len: 2.8 }, // G3
      '3:0': { n: 57, len: 5.0 }, // A3
      '4:2': { n: 58, len: 3.2 }, // Bb3
      '4:6': { n: 57, len: 2.2 }, // A3
      '5:0': { n: 55, len: 4.0 }, // G3
      '6:2': { n: 53, len: 3.0 }, // F3
      '6:5': { n: 52, len: 2.8 }, // E3
      '7:0': { n: 50, len: 6.0 }, // D3
    };
    const cNote = cello[`${bar}:${step}`];
    if (cNote) {
      this.playBowedString(dest, midiToFreq(cNote.n), t, d * cNote.len, 0.155, 1180);
    }
  }

  /**
   * 5. ARMORED TRAIN TENSION (116 BPM, 7/8 asymmetric rail meter = 14 8th-steps: 2+2+3 × 2):
   * Claustrophobic industrial rail pulse + cold metallic harmonics + brooding low brass.
   */
  private seqArmoredTrain(dest: AudioNode, bar: number, step: number, t: number, d: number): void {
    // 7/8 industrial pulse accents: 0, 2, 4, 7, 9, 11
    const isStrong = step === 0 || step === 7;
    const isPulse = step === 0 || step === 2 || step === 4 || step === 7 || step === 9 || step === 11;

    if (isStrong) {
      this.playWarDrum(dest, t, 0.24, 0.88);
    }
    if (isPulse) {
      this.playRailPerc(dest, t, isStrong ? 0.13 : 0.08, step === 4 || step === 11);
    }

    // Relentless brooding bass ostinato in C# / D dark minor
    const bassSeq = [38, 38, 41, 38, 40, 38, 37, 38, 38, 41, 38, 43, 41, 40];
    if (isPulse || step === 6 || step === 13) {
      this.playSubBass(dest, midiToFreq(bassSeq[step]), t, d * 1.4, isStrong ? 0.25 : 0.16);
    }

    // Cold metallic harmonic pings synced to odd beats
    if (step === 4 || step === 11) {
      this.playIronAnvil(dest, t, 0.055, bar % 2 === 0 ? 1.0 : 0.88);
    }

    // Brooding low brass tension swell under General's warning
    if (step === 0 && bar % 2 === 0) {
      const chord = bar % 4 === 0 ? [50, 57] : [49, 55]; // D3+A3 -> C#3+G3 dark tension
      for (const m of chord) {
        this.playDarkBrass(dest, midiToFreq(m), t, d * 12.5, 0.095, 860);
      }
    }
  }

  /**
   * 6. GARRISON DRILL / COMBAT GARRISON (126 BPM, D Dorian / Minor heroic):
   * Driving orchestral strings/brass ostinato + martial percussion + soaring fifths
   * that dynamically intensify with speed & combo!
   */
  private seqGarrisonDrill(dest: AudioNode, bar: number, step: number, t: number, d: number): void {
    const energy = this.intensity;

    // Driving 16th-note frontier cello/string ostinato (D -> C -> Bb -> A)
    const rootByBar = [50, 50, 48, 48, 46, 46, 45, 45];
    const root = rootByBar[bar];
    const ostiOffsets = [0, 0, 7, 0, 5, 0, 7, 10, 0, 0, 7, 0, 12, 10, 7, 5];
    if (step % 2 === 0 || (energy > 0.4 && step % 4 === 3)) {
      this.playPluckedString(
        dest,
        midiToFreq(root + ostiOffsets[step]),
        t,
        d * 1.7,
        step % 4 === 0 ? 0.14 : 0.095,
      );
    }
    if (step === 0 || step === 8) {
      this.playSubBass(dest, midiToFreq(root - 12), t, d * 7.5, 0.24);
    }

    // Martial frontier war percussion (scales with intensity)
    if (step === 0 || step === 6 || step === 8 || (energy > 0.35 && step === 14)) {
      this.playWarDrum(dest, t, step === 0 ? 0.28 : 0.2, 1.0);
    }
    if (step === 4 || step === 12 || (energy > 0.55 && (step === 10 || step === 15))) {
      this.playRailPerc(dest, t, 0.12 + energy * 0.06, step === 12);
    }

    // Heroic soaring brass fifths motif (brighter and louder as speed/combo climb!)
    const brassMelody: Record<string, { n: number; len: number }> = {
      '0:0': { n: 62, len: 6 }, // D4
      '0:6': { n: 69, len: 6 }, // A4
      '1:0': { n: 67, len: 4 }, // G4
      '1:4': { n: 65, len: 4 }, // F4
      '1:8': { n: 69, len: 7 }, // A4
      '2:0': { n: 60, len: 6 }, // C4
      '2:6': { n: 67, len: 6 }, // G4
      '3:0': { n: 65, len: 4 }, // F4
      '3:4': { n: 64, len: 4 }, // E4
      '3:8': { n: 62, len: 7 }, // D4
      '4:0': { n: 58, len: 6 }, // Bb3
      '4:6': { n: 65, len: 6 }, // F4
      '5:0': { n: 67, len: 8 }, // G4
      '5:8': { n: 69, len: 7 }, // A4
      '6:0': { n: 64, len: 8 }, // E4
      '6:8': { n: 69, len: 7 }, // A4
      '7:0': { n: 74, len: 10 }, // D5 heroic peak!
    };
    const mNote = brassMelody[`${bar}:${step}`];
    if (mNote) {
      const cutoff = 1100 + energy * 1450;
      this.playDarkBrass(dest, midiToFreq(mNote.n), t, d * mNote.len, 0.11 + energy * 0.055, cutoff);
    }
  }

  /**
   * 7. BREACH COMBAT / BOSS SIEGE (144 BPM, D Minor / Phrygian intense):
   * Full-throttle double-time war drums, iron anvil accents, ferocious 16th ostinato,
   * and heroic Kreepa high brass lead unlocking dynamically with boss phase & combo!
   */
  private seqBreachCombat(dest: AudioNode, bar: number, step: number, t: number, d: number): void {
    const energy = Math.max(0.45, this.intensity);

    // Aggressive 4-bar chord root progression: D -> Bb -> G -> A (classic epic action minor!)
    const roots = [38, 38, 34, 34, 43, 43, 45, 45];
    const root = roots[bar];

    // Relentless driving bass & staccato cello 16ths
    const ostinato = [0, 0, 12, 0, 7, 0, 10, 0, 0, 0, 12, 0, 7, 10, 12, 7];
    this.playSubBass(
      dest,
      midiToFreq(root + (step % 4 === 2 ? 12 : 0)),
      t,
      d * (step % 2 === 0 ? 1.5 : 0.9),
      step % 4 === 0 ? 0.3 : 0.17,
    );
    if (step % 2 === 0 || energy > 0.7) {
      this.playPluckedString(
        dest,
        midiToFreq(root + 12 + ostinato[step]),
        t,
        d * 1.4,
        step % 4 === 0 ? 0.14 : 0.095,
      );
    }

    // Relentless double-time taiko war percussion + iron anvil strikes
    if (step === 0 || step === 3 || step === 6 || step === 8 || step === 10 || step === 14) {
      this.playWarDrum(dest, t, step === 0 || step === 8 ? 0.35 : 0.24, step === 0 ? 0.96 : 1.15);
    }
    if (step === 4 || step === 12 || (energy > 0.65 && (step === 11 || step === 15))) {
      this.playRailPerc(dest, t, 0.17, true);
    }
    if (step === 4 || (energy > 0.75 && step === 12)) {
      this.playIronAnvil(dest, t, 0.085, bar % 2 === 0 ? 1.0 : 1.12);
    }

    // Power brass chords on bar downbeats
    if (step === 0) {
      this.playDarkBrass(dest, midiToFreq(root + 12), t, d * 7.5, 0.13, 1450 + energy * 1200);
      this.playDarkBrass(dest, midiToFreq(root + 19), t, d * 7.5, 0.11, 1550 + energy * 1200);
    }

    // Heroic soaring Kreepa counter-melody (intensifies strongly in boss phase / high combo!)
    const heroLead: Record<string, { n: number; len: number }> = {
      '0:0': { n: 74, len: 6 }, // D5
      '0:6': { n: 77, len: 4 }, // F5
      '0:10': { n: 81, len: 6 }, // A5
      '1:0': { n: 79, len: 4 }, // G5
      '1:4': { n: 77, len: 4 }, // F5
      '1:8': { n: 76, len: 8 }, // E5
      '2:0': { n: 74, len: 6 }, // D5
      '2:6': { n: 70, len: 4 }, // Bb4
      '2:10': { n: 74, len: 6 }, // D5
      '3:0': { n: 77, len: 8 }, // F5
      '3:8': { n: 74, len: 8 }, // D5
      '4:0': { n: 79, len: 6 }, // G5
      '4:6': { n: 82, len: 4 }, // Bb5
      '4:10': { n: 81, len: 6 }, // A5
      '5:0': { n: 79, len: 4 }, // G5
      '5:4': { n: 77, len: 4 }, // F5
      '5:8': { n: 74, len: 8 }, // D5
      '6:0': { n: 76, len: 6 }, // E5
      '6:6': { n: 81, len: 6 }, // A5
      '7:0': { n: 85, len: 6 }, // C#6 -> climactic turnaround
      '7:8': { n: 81, len: 8 }, // A5
    };
    const lead = heroLead[`${bar}:${step}`];
    if (lead) {
      this.playDarkBrass(
        dest,
        midiToFreq(lead.n),
        t,
        d * lead.len,
        0.075 + energy * 0.07,
        1600 + energy * 1800,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // ONE-SHOT ORCHESTRAL STINGERS
  // ---------------------------------------------------------------------------

  private scheduleVictoryStinger(dest: AudioNode, t0: number): void {
    // Heroic D-major frontier brass fanfare + taiko + bell resolve
    this.playWarDrum(dest, t0, 0.34, 0.92);
    this.playWarDrum(dest, t0 + 0.28, 0.28, 1.08);
    this.playWarDrum(dest, t0 + 0.56, 0.38, 0.85);

    const melody = [
      { m: 62, at: 0.0, dur: 0.28 }, // D4
      { m: 69, at: 0.28, dur: 0.28 }, // A4
      { m: 74, at: 0.56, dur: 2.8 }, // D5
      { m: 78, at: 0.92, dur: 2.4 }, // F#5
      { m: 81, at: 1.28, dur: 2.3 }, // A5
    ];
    for (const n of melody) {
      this.playDarkBrass(dest, midiToFreq(n.m), t0 + n.at, n.dur, 0.145, 2200);
    }
    this.playBowedString(dest, midiToFreq(38), t0 + 0.56, 3.2, 0.22, 900);
    this.playBowedString(dest, midiToFreq(45), t0 + 0.56, 3.1, 0.16, 1100);
    this.playIronBell(dest, midiToFreq(62), t0 + 0.56, 0.15);
  }

  private scheduleDefeatStinger(dest: AudioNode, t0: number): void {
    // Somber descending D-minor low brass + hollow iron bell
    const notes = [
      { m: 62, at: 0.0, dur: 0.72 }, // D4
      { m: 60, at: 0.52, dur: 0.72 }, // C4
      { m: 58, at: 1.04, dur: 0.82 }, // Bb3
      { m: 57, at: 1.56, dur: 0.82 }, // A3
      { m: 50, at: 2.1, dur: 1.9 }, // D3
    ];
    for (const n of notes) {
      this.playDarkBrass(dest, midiToFreq(n.m), t0 + n.at, n.dur, 0.14, 720);
    }
    this.playBowedString(dest, midiToFreq(38), t0 + 2.0, 2.1, 0.22, 420);
    this.playIronBell(dest, midiToFreq(50), t0 + 2.1, 0.16);
  }

  // ---------------------------------------------------------------------------
  // PROCEDURAL ORCHESTRAL & INDUSTRIAL INSTRUMENTS
  // ---------------------------------------------------------------------------

  private track(src: AudioScheduledSourceNode, cleanup: AudioNode[]): void {
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      for (const n of cleanup) {
        try {
          n.disconnect();
        } catch {
          // Ignore
        }
      }
      try {
        src.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  private playBowedString(
    dest: AudioNode,
    freq: number,
    t: number,
    dur: number,
    gain: number,
    cutoffHz: number,
  ): void {
    const ctx = this.ctx;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq, t);
    osc1.detune.setValueAtTime(-5.5, t);
    osc2.detune.setValueAtTime(6.0, t);

    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.Q.setValueAtTime(1.1, t);
    flt.frequency.setValueAtTime(Math.max(140, cutoffHz * 0.45), t);
    flt.frequency.exponentialRampToValueAtTime(cutoffHz, t + Math.min(0.45, dur * 0.35));
    flt.frequency.exponentialRampToValueAtTime(Math.max(120, cutoffHz * 0.55), t + dur);

    const g = ctx.createGain();
    const atk = Math.min(0.32, dur * 0.28);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + atk);
    g.gain.setValueAtTime(gain * 0.85, t + Math.max(atk, dur * 0.72));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(flt);
    osc2.connect(flt);
    flt.connect(g);
    g.connect(dest);

    this.track(osc1, [flt, g]);
    this.track(osc2, []);
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.03);
    osc2.stop(t + dur + 0.03);
  }

  private playDarkBrass(
    dest: AudioNode,
    freq: number,
    t: number,
    dur: number,
    gain: number,
    cutoffHz: number,
  ): void {
    const ctx = this.ctx;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq, t);
    osc1.detune.setValueAtTime(-4.0, t);
    osc2.detune.setValueAtTime(4.5, t);

    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.Q.setValueAtTime(1.5, t);
    const atk = Math.min(0.11, dur * 0.22);
    flt.frequency.setValueAtTime(240, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(400, cutoffHz), t + atk * 1.15);
    flt.frequency.exponentialRampToValueAtTime(Math.max(240, cutoffHz * 0.48), t + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + atk);
    g.gain.setValueAtTime(gain * 0.82, t + Math.max(atk + 0.01, dur * 0.7));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(flt);
    osc2.connect(flt);
    flt.connect(g);
    g.connect(dest);

    this.track(osc1, [flt, g]);
    this.track(osc2, []);
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.03);
    osc2.stop(t + dur + 0.03);
  }

  private playPluckedString(
    dest: AudioNode,
    freq: number,
    t: number,
    dur: number,
    gain: number,
  ): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);

    const harm = ctx.createOscillator();
    harm.type = 'sine';
    harm.frequency.setValueAtTime(freq * 2, t);

    const harmGain = ctx.createGain();
    harmGain.gain.setValueAtTime(0.26, t);

    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.Q.setValueAtTime(1.2, t);
    flt.frequency.setValueAtTime(Math.min(4800, freq * 6.5), t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(280, freq * 1.4), t + dur * 0.65);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(flt);
    harm.connect(harmGain);
    harmGain.connect(flt);
    flt.connect(g);
    g.connect(dest);

    this.track(osc, [harmGain, flt, g]);
    this.track(harm, []);
    osc.start(t);
    harm.start(t);
    osc.stop(t + dur + 0.02);
    harm.stop(t + dur + 0.02);
  }

  private playWoodwind(
    dest: AudioNode,
    freq: number,
    t: number,
    dur: number,
    gain: number,
  ): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);

    // Gentle expressive vibrato
    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.setValueAtTime(4.8, t);
    const vibDepth = ctx.createGain();
    vibDepth.gain.setValueAtTime(0.0001, t);
    vibDepth.gain.linearRampToValueAtTime(freq * 0.009, t + Math.min(0.45, dur * 0.5));
    vib.connect(vibDepth);
    vibDepth.connect(osc.frequency);

    const g = ctx.createGain();
    const atk = Math.min(0.16, dur * 0.25);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + atk);
    g.gain.setValueAtTime(gain * 0.85, t + Math.max(atk, dur * 0.72));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(g);
    g.connect(dest);

    this.track(osc, [vibDepth, g]);
    this.track(vib, []);
    osc.start(t);
    vib.start(t);
    osc.stop(t + dur + 0.03);
    vib.stop(t + dur + 0.03);
  }

  private playSubBass(
    dest: AudioNode,
    freq: number,
    t: number,
    dur: number,
    gain: number,
  ): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);

    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(Math.max(140, freq * 3.2), t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(flt);
    flt.connect(g);
    g.connect(dest);

    this.track(osc, [flt, g]);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private playWarDrum(dest: AudioNode, t: number, gain: number, pitch = 1.0): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(142 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(41 * pitch, t + 0.14);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);

    osc.connect(g);
    g.connect(dest);
    this.track(osc, [g]);
    osc.start(t);
    osc.stop(t + 0.36);

    // Drum skin transient slap
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.pinkNoise;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(480 * pitch, t);
    flt.Q.setValueAtTime(1.4, t);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(gain * 0.45, t + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    src.connect(flt);
    flt.connect(ng);
    ng.connect(dest);
    this.track(src, [flt, ng]);
    src.start(t, this.rng.range(0, 1.5));
    src.stop(t + 0.09);
  }

  private playRailPerc(dest: AudioNode, t: number, gain: number, metallic: boolean): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.whiteNoise;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(metallic ? 2650 : 1450, t);
    flt.Q.setValueAtTime(metallic ? 3.2 : 1.3, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (metallic ? 0.095 : 0.075));

    src.connect(flt);
    flt.connect(g);
    g.connect(dest);
    this.track(src, [flt, g]);
    src.start(t, this.rng.range(0, 1.8));
    src.stop(t + 0.11);
  }

  private playIronAnvil(dest: AudioNode, t: number, gain: number, pitch = 1.0): void {
    const ctx = this.ctx;
    const ratios = [1.0, 1.58, 2.41, 3.19];
    const base = 587.33 * pitch;
    ratios.forEach((r, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base * r, t);
      const g = ctx.createGain();
      const dur = 0.62 - idx * 0.12;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain / (idx + 1), t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(dest);
      this.track(osc, [g]);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    });
  }

  private playIronBell(dest: AudioNode, baseFreq: number, t: number, gain: number): void {
    const ctx = this.ctx;
    const partials = [
      { r: 1.0, g: 1.0, dur: 2.3 },
      { r: 2.0, g: 0.45, dur: 1.5 },
      { r: 2.42, g: 0.32, dur: 1.1 },
      { r: 3.91, g: 0.18, dur: 0.7 },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * p.r, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain * p.g, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + p.dur);
      osc.connect(g);
      g.connect(dest);
      this.track(osc, [g]);
      osc.start(t);
      osc.stop(t + p.dur + 0.02);
    }
  }
}
