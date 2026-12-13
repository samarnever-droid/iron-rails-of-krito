/**
 * Seamless Procedural Environmental Ambience Synthesizer
 * for IRON RAILS OF KRITO — Ashen Vow: Act I.
 *
 * Features smooth click-free crossfades between multi-layered looping beds,
 * deterministic periodic environmental accents (lantern crackles, timber creaks,
 * steel rail clacks, distant steam valves, storm thunder), and strict teardown
 * so scene transitions never stack loops or leak timers.
 */

import { AudioRng, SharedAudioBuffers, rampGain, smoothParam } from './SfxSynth';

/** Canonical ambience presets matching ARCHITECTURE.md Section 4.2 + brief aliases */
export type CanonicalAmbiencePreset =
  | 'none'
  | 'farmhouse_hearth'
  | 'collapse_rumble'
  | 'canyon_dusk_ash'
  | 'moving_train_car'
  | 'garrison_wind'
  | 'southern_breach';

export type AmbiencePresetInput =
  | CanonicalAmbiencePreset
  | 'krito_rubble'
  | 'armored_train'
  | 'garrison_yard';

export function normalizeAmbiencePreset(preset: AmbiencePresetInput): CanonicalAmbiencePreset {
  switch (preset) {
    case 'krito_rubble':
      return 'canyon_dusk_ash';
    case 'armored_train':
      return 'moving_train_car';
    case 'garrison_yard':
      return 'garrison_wind';
    default:
      return preset;
  }
}

interface ActiveAmbienceRig {
  preset: CanonicalAmbiencePreset;
  rootGain: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
  timers: number[];
  disposed: boolean;
}

export class AmbienceSynth {
  private readonly ctx: AudioContext;
  private readonly outputBus: GainNode;
  private readonly buffers: SharedAudioBuffers;
  private readonly rng: AudioRng;
  private readonly reverbNode: ConvolverNode;
  private readonly reverbSend: GainNode;
  private readonly duckGain: GainNode;

  private activeRig: ActiveAmbienceRig | null = null;
  private readonly fadingRigs = new Set<ActiveAmbienceRig>();
  private currentPreset: CanonicalAmbiencePreset = 'none';
  private intensity = 1.0;
  private paused = false;
  private disposed = false;

  constructor(
    ctx: AudioContext,
    ambienceBus: GainNode,
    buffers: SharedAudioBuffers,
    rng: AudioRng,
  ) {
    this.ctx = ctx;
    this.buffers = buffers;
    this.rng = rng;

    this.duckGain = ctx.createGain();
    this.duckGain.gain.value = 1.0;
    this.duckGain.connect(ambienceBus);
    this.outputBus = this.duckGain;

    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.24;
    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = buffers.reverbImpulse;
    this.reverbSend.connect(this.reverbNode);
    this.reverbNode.connect(this.outputBus);
  }

  public getPreset(): CanonicalAmbiencePreset {
    return this.currentPreset;
  }

  /** Crossfade smoothly to a new environmental bed (or 'none' to fade out) */
  public setPreset(
    presetInput: AmbiencePresetInput,
    intensity = 1.0,
    fadeSec = 1.35,
  ): void {
    if (this.disposed) return;
    const preset = normalizeAmbiencePreset(presetInput);
    const clampedIntensity = Math.max(0, Math.min(1.5, Number.isFinite(intensity) ? intensity : 1));
    this.intensity = clampedIntensity;

    if (preset === this.currentPreset && this.activeRig && !this.activeRig.disposed) {
      rampGain(this.activeRig.rootGain.gain, this.paused ? 0 : clampedIntensity, this.ctx.currentTime, 0.35);
      return;
    }

    const dur = Math.max(0.15, fadeSec);
    if (this.activeRig) {
      this.fadeOutAndRetireRig(this.activeRig, dur);
      this.activeRig = null;
    }

    this.currentPreset = preset;
    if (preset === 'none') return;

    const rig = this.createRig(preset);
    this.activeRig = rig;
    const t = this.ctx.currentTime;
    rig.rootGain.gain.setValueAtTime(0.0001, t);
    if (!this.paused) {
      rampGain(rig.rootGain.gain, clampedIntensity, t, dur);
    }
  }

  public setIntensity(intensity: number, timeConstant = 0.2): void {
    if (this.disposed) return;
    this.intensity = Math.max(0, Math.min(1.5, Number.isFinite(intensity) ? intensity : 1));
    if (this.activeRig && !this.activeRig.disposed && !this.paused) {
      smoothParam(this.activeRig.rootGain.gain, this.intensity, this.ctx.currentTime, timeConstant);
    }
  }

  /** Temporary ducking during hitstop / cinematic shock beats */
  public setDuck(factor: number, timeConstant = 0.06): void {
    if (this.disposed) return;
    const clamped = Math.max(0.05, Math.min(1, factor));
    smoothParam(this.duckGain.gain, clamped, this.ctx.currentTime, timeConstant);
  }

  public setPaused(paused: boolean): void {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;
    if (this.activeRig && !this.activeRig.disposed) {
      rampGain(
        this.activeRig.rootGain.gain,
        paused ? 0 : this.intensity,
        this.ctx.currentTime,
        0.18,
      );
    }
  }

  public stop(fadeSec = 0.35): void {
    if (this.disposed) return;
    this.currentPreset = 'none';
    if (this.activeRig) {
      this.fadeOutAndRetireRig(this.activeRig, fadeSec);
      this.activeRig = null;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.currentPreset = 'none';
    if (this.activeRig) {
      this.teardownRigImmediate(this.activeRig);
      this.activeRig = null;
    }
    for (const rig of this.fadingRigs) {
      this.teardownRigImmediate(rig);
    }
    this.fadingRigs.clear();
    try {
      this.reverbSend.disconnect();
      this.reverbNode.disconnect();
      this.duckGain.disconnect();
    } catch {
      // Ignore
    }
  }

  // ---------------------------------------------------------------------------
  // Rig Lifecycle Helpers
  // ---------------------------------------------------------------------------

  private fadeOutAndRetireRig(rig: ActiveAmbienceRig, fadeSec: number): void {
    if (rig.disposed) return;
    // Clear periodic accent timers immediately so fading ambience stops spawning new events
    for (const tid of rig.timers) {
      window.clearTimeout(tid);
      window.clearInterval(tid);
    }
    rig.timers.length = 0;

    this.fadingRigs.add(rig);
    const dur = Math.max(0.08, fadeSec);
    rampGain(rig.rootGain.gain, 0, this.ctx.currentTime, dur);

    const cleanupTimer = window.setTimeout(() => {
      this.fadingRigs.delete(rig);
      this.teardownRigImmediate(rig);
    }, Math.ceil((dur + 0.08) * 1000));
    rig.timers.push(cleanupTimer);
  }

  private teardownRigImmediate(rig: ActiveAmbienceRig): void {
    if (rig.disposed) return;
    rig.disposed = true;
    for (const tid of rig.timers) {
      window.clearTimeout(tid);
      window.clearInterval(tid);
    }
    rig.timers.length = 0;

    for (const src of rig.sources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Already stopped
      }
    }
    rig.sources.length = 0;

    for (const node of rig.nodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    rig.nodes.length = 0;
  }

  private addLoopBed(
    rig: ActiveAmbienceRig,
    cfg: {
      color: 'white' | 'pink' | 'brown';
      filterType: BiquadFilterType;
      freq: number;
      Q?: number;
      gain: number;
      lfoRate?: number;
      lfoDepth?: number;
      lfoTarget?: 'freq' | 'gain';
      reverb?: number;
    },
  ): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer =
      cfg.color === 'brown'
        ? this.buffers.brownNoise
        : cfg.color === 'pink'
          ? this.buffers.pinkNoise
          : this.buffers.whiteNoise;
    src.loop = true;

    const flt = ctx.createBiquadFilter();
    flt.type = cfg.filterType;
    flt.frequency.value = cfg.freq;
    if (cfg.Q !== undefined) flt.Q.value = cfg.Q;

    const g = ctx.createGain();
    g.gain.value = cfg.gain;

    src.connect(flt);
    flt.connect(g);
    g.connect(rig.rootGain);

    rig.sources.push(src);
    rig.nodes.push(flt, g);

    if (cfg.reverb && cfg.reverb > 0.01) {
      const rs = ctx.createGain();
      rs.gain.value = cfg.reverb;
      g.connect(rs);
      rs.connect(this.reverbSend);
      rig.nodes.push(rs);
    }

    if (cfg.lfoRate && cfg.lfoDepth) {
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = cfg.lfoRate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = cfg.lfoDepth;
      lfo.connect(lfoGain);
      if (cfg.lfoTarget === 'gain') {
        lfoGain.connect(g.gain);
      } else {
        lfoGain.connect(flt.frequency);
      }
      lfo.start();
      rig.sources.push(lfo);
      rig.nodes.push(lfoGain);
    }

    const offset = this.rng.range(0, Math.max(0.1, src.buffer.duration - 0.1));
    src.start(ctx.currentTime, offset);
  }

  private scheduleRecurringAccent(
    rig: ActiveAmbienceRig,
    minDelayMs: number,
    maxDelayMs: number,
    fn: () => void,
  ): void {
    const tick = () => {
      if (rig.disposed || this.disposed) return;
      if (!this.paused && this.ctx.state === 'running') {
        fn();
      }
      const nextMs = Math.round(this.rng.range(minDelayMs, maxDelayMs));
      const tid = window.setTimeout(tick, nextMs);
      rig.timers.push(tid);
    };
    const initialMs = Math.round(this.rng.range(minDelayMs * 0.4, maxDelayMs * 0.7));
    const tid = window.setTimeout(tick, initialMs);
    rig.timers.push(tid);
  }

  private spawnAmbientOneShotNoise(
    rig: ActiveAmbienceRig,
    cfg: {
      color?: 'white' | 'pink' | 'brown';
      delay?: number;
      attack?: number;
      dur: number;
      gain: number;
      filterType: BiquadFilterType;
      f0: number;
      f1?: number;
      Q?: number;
      reverb?: boolean;
    },
  ): void {
    if (rig.disposed || this.disposed) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + (cfg.delay ?? 0);
    const dur = Math.max(0.02, cfg.dur);
    const atk = Math.min(dur * 0.45, Math.max(0.003, cfg.attack ?? 0.008));

    const src = ctx.createBufferSource();
    src.buffer =
      cfg.color === 'brown'
        ? this.buffers.brownNoise
        : cfg.color === 'pink'
          ? this.buffers.pinkNoise
          : this.buffers.whiteNoise;
    src.loop = true;

    const flt = ctx.createBiquadFilter();
    flt.type = cfg.filterType;
    flt.frequency.setValueAtTime(Math.max(25, cfg.f0), t0);
    if (cfg.f1 && cfg.f1 !== cfg.f0) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(25, cfg.f1), t0 + dur);
    }
    if (cfg.Q) flt.Q.setValueAtTime(cfg.Q, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, cfg.gain), t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(rig.rootGain);
    if (cfg.reverb) g.connect(this.reverbSend);

    src.onended = () => {
      try {
        src.disconnect();
        flt.disconnect();
        g.disconnect();
      } catch {
        // Ignore
      }
    };

    const offset = this.rng.range(0, Math.max(0.1, src.buffer.duration - 0.1));
    src.start(t0, offset);
    src.stop(t0 + dur + 0.02);
  }

  private spawnAmbientOneShotTone(
    rig: ActiveAmbienceRig,
    cfg: {
      type: OscillatorType;
      f0: number;
      f1?: number;
      delay?: number;
      attack?: number;
      dur: number;
      gain: number;
      filterType?: BiquadFilterType;
      filterF?: number;
      filterQ?: number;
      reverb?: boolean;
    },
  ): void {
    if (rig.disposed || this.disposed) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + (cfg.delay ?? 0);
    const dur = Math.max(0.02, cfg.dur);
    const atk = Math.min(dur * 0.45, Math.max(0.003, cfg.attack ?? 0.01));

    const osc = ctx.createOscillator();
    osc.type = cfg.type;
    osc.frequency.setValueAtTime(Math.max(20, cfg.f0), t0);
    if (cfg.f1 && cfg.f1 !== cfg.f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, cfg.f1), t0 + dur);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, cfg.gain), t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    let flt: BiquadFilterNode | null = null;
    if (cfg.filterType && cfg.filterF) {
      flt = ctx.createBiquadFilter();
      flt.type = cfg.filterType;
      flt.frequency.setValueAtTime(cfg.filterF, t0);
      if (cfg.filterQ) flt.Q.setValueAtTime(cfg.filterQ, t0);
      osc.connect(flt);
      flt.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(rig.rootGain);
    if (cfg.reverb) g.connect(this.reverbSend);

    osc.onended = () => {
      try {
        osc.disconnect();
        flt?.disconnect();
        g.disconnect();
      } catch {
        // Ignore
      }
    };

    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  // ---------------------------------------------------------------------------
  // 6 PROCEDURAL SCENE AMBIENCE RECIPES
  // ---------------------------------------------------------------------------

  private createRig(preset: CanonicalAmbiencePreset): ActiveAmbienceRig {
    const rootGain = this.ctx.createGain();
    rootGain.gain.value = 0.0001;
    rootGain.connect(this.outputBus);

    const rig: ActiveAmbienceRig = {
      preset,
      rootGain,
      sources: [],
      nodes: [rootGain],
      timers: [],
      disposed: false,
    };

    switch (preset) {
      case 'farmhouse_hearth':
        this.buildFarmhouseHearth(rig);
        break;
      case 'collapse_rumble':
        this.buildCollapseRumble(rig);
        break;
      case 'canyon_dusk_ash':
        this.buildCanyonDuskAsh(rig);
        break;
      case 'moving_train_car':
        this.buildMovingTrainCar(rig);
        break;
      case 'garrison_wind':
        this.buildGarrisonWind(rig);
        break;
      case 'southern_breach':
        this.buildSouthernBreach(rig);
        break;
      case 'none':
        break;
    }

    return rig;
  }

  /** Scene 1A Dining Room: warm hearth fire + soft canyon night breeze + wooden timber creaks */
  private buildFarmhouseHearth(rig: ActiveAmbienceRig): void {
    // Cozy low hearth fire draft
    this.addLoopBed(rig, {
      color: 'brown',
      filterType: 'lowpass',
      freq: 145,
      gain: 0.24,
      lfoRate: 0.22,
      lfoDepth: 35,
      lfoTarget: 'freq',
    });
    // Soft canyon dusk breeze outside south window
    this.addLoopBed(rig, {
      color: 'pink',
      filterType: 'bandpass',
      freq: 360,
      Q: 2.2,
      gain: 0.075,
      lfoRate: 0.14,
      lfoDepth: 115,
      lfoTarget: 'freq',
      reverb: 0.3,
    });
    // Warm hearth crackles & lantern pops
    this.scheduleRecurringAccent(rig, 240, 1150, () => {
      const burstCount = this.rng.next() > 0.65 ? 2 : 1;
      for (let i = 0; i < burstCount; i++) {
        this.spawnAmbientOneShotNoise(rig, {
          color: 'white',
          delay: i * 0.055,
          attack: 0.002,
          dur: this.rng.range(0.018, 0.048),
          gain: this.rng.range(0.045, 0.12),
          filterType: 'bandpass',
          f0: this.rng.range(2400, 5200),
          Q: 2.8,
        });
      }
    });
    // Occasional warm settling timber beam creak
    this.scheduleRecurringAccent(rig, 4200, 9200, () => {
      const f = this.rng.range(185, 290);
      this.spawnAmbientOneShotTone(rig, {
        type: 'triangle',
        f0: f,
        f1: f * this.rng.range(0.84, 0.94),
        attack: 0.08,
        dur: this.rng.range(0.28, 0.55),
        gain: 0.032,
        filterType: 'bandpass',
        filterF: f * 1.4,
        filterQ: 4.5,
      });
    });
  }

  /** Scene 1A Hallway Escape: seismic rumble + strained groaning rafters + distant titan steps */
  private buildCollapseRumble(rig: ActiveAmbienceRig): void {
    this.addLoopBed(rig, {
      color: 'brown',
      filterType: 'lowpass',
      freq: 120,
      Q: 1.5,
      gain: 0.42,
      lfoRate: 0.85,
      lfoDepth: 42,
      lfoTarget: 'freq',
    });
    this.addLoopBed(rig, {
      color: 'pink',
      filterType: 'bandpass',
      freq: 520,
      Q: 1.4,
      gain: 0.14,
      lfoRate: 0.55,
      lfoDepth: 190,
      lfoTarget: 'freq',
    });
    // Strained collapsing wood rafters groaning & cracking
    this.scheduleRecurringAccent(rig, 900, 2200, () => {
      this.spawnAmbientOneShotTone(rig, {
        type: 'sawtooth',
        f0: this.rng.range(120, 210),
        f1: this.rng.range(78, 130),
        attack: 0.06,
        dur: 0.42,
        gain: 0.065,
        filterType: 'bandpass',
        filterF: 360,
        filterQ: 5.0,
      });
    });
    // Heavy distant stampede footsteps shaking the floorboards
    this.scheduleRecurringAccent(rig, 680, 1280, () => {
      this.spawnAmbientOneShotTone(rig, {
        type: 'sine',
        f0: this.rng.range(62, 82),
        f1: 24,
        attack: 0.008,
        dur: 0.42,
        gain: 0.28,
      });
    });
  }

  /** Scene 1B Ruins of Krito: whistling canyon ash wind + smoldering embers + distant train steam */
  private buildCanyonDuskAsh(rig: ActiveAmbienceRig): void {
    // Low desolate canyon wind floor
    this.addLoopBed(rig, {
      color: 'brown',
      filterType: 'lowpass',
      freq: 185,
      gain: 0.25,
      lfoRate: 0.11,
      lfoDepth: 55,
      lfoTarget: 'freq',
    });
    // Hollow whistling canyon ash gusts
    this.addLoopBed(rig, {
      color: 'pink',
      filterType: 'bandpass',
      freq: 640,
      Q: 4.2,
      gain: 0.12,
      lfoRate: 0.16,
      lfoDepth: 240,
      lfoTarget: 'freq',
      reverb: 0.45,
    });
    // Secondary high eerie ruin wind whistle
    this.addLoopBed(rig, {
      color: 'pink',
      filterType: 'bandpass',
      freq: 1180,
      Q: 6.5,
      gain: 0.045,
      lfoRate: 0.09,
      lfoDepth: 320,
      lfoTarget: 'freq',
      reverb: 0.5,
    });
    // Smoldering charred ruins ember crackle
    this.scheduleRecurringAccent(rig, 320, 1350, () => {
      this.spawnAmbientOneShotNoise(rig, {
        color: 'white',
        attack: 0.002,
        dur: this.rng.range(0.022, 0.055),
        gain: this.rng.range(0.04, 0.095),
        filterType: 'highpass',
        f0: this.rng.range(2800, 4800),
      });
    });
    // Distant armored locomotive steam valve vent across embankment
    this.scheduleRecurringAccent(rig, 4800, 9500, () => {
      this.spawnAmbientOneShotNoise(rig, {
        color: 'white',
        attack: 0.08,
        dur: this.rng.range(0.75, 1.45),
        gain: 0.075,
        filterType: 'bandpass',
        f0: 2150,
        f1: 1150,
        Q: 1.8,
        reverb: true,
      });
    });
  }

  /** Scene 2 Armored Train: heavy diesel/steam bogie rumble + rhythmic clack-clack rail joints + bolt rattle */
  private buildMovingTrainCar(rig: ActiveAmbienceRig): void {
    // Heavy steel carriage floor & locomotive diesel/steam rumble
    this.addLoopBed(rig, {
      color: 'brown',
      filterType: 'lowpass',
      freq: 145,
      Q: 1.2,
      gain: 0.36,
      lfoRate: 0.42,
      lfoDepth: 28,
      lfoTarget: 'freq',
    });
    // Deep continuous locomotive engine chug hum (58Hz + 87Hz)
    const hum1 = this.ctx.createOscillator();
    hum1.type = 'triangle';
    hum1.frequency.value = 56;
    const hum2 = this.ctx.createOscillator();
    hum2.type = 'sawtooth';
    hum2.frequency.value = 84;
    const humFlt = this.ctx.createBiquadFilter();
    humFlt.type = 'lowpass';
    humFlt.frequency.value = 140;
    const humGain = this.ctx.createGain();
    humGain.gain.value = 0.085;
    hum1.connect(humFlt);
    hum2.connect(humFlt);
    humFlt.connect(humGain);
    humGain.connect(rig.rootGain);
    hum1.start();
    hum2.start();
    rig.sources.push(hum1, hum2);
    rig.nodes.push(humFlt, humGain);

    // Subtle rattling riveted steel carriage bolts & wall shudder
    this.addLoopBed(rig, {
      color: 'white',
      filterType: 'bandpass',
      freq: 2450,
      Q: 5.5,
      gain: 0.032,
      lfoRate: 6.2,
      lfoDepth: 0.018,
      lfoTarget: 'gain',
    });

    // Authentic rhythmic steel rail joint cadence: "clack-clack ... clack-clack"
    const railIntervalMs = 920; // Syncs seamlessly with industrial momentum
    const railTimer = window.setInterval(() => {
      if (rig.disposed || this.disposed || this.paused || this.ctx.state !== 'running') return;
      const pVar = this.rng.jitter(0.035);
      // Bogie axle 1 + axle 2 tight double-tap (0ms & 155ms)
      const taps = [
        { delay: 0, gain: 1.0 },
        { delay: 0.155, gain: 0.82 },
      ];
      for (const tap of taps) {
        this.spawnAmbientOneShotTone(rig, {
          type: 'triangle',
          f0: 112 * pVar,
          f1: 42,
          delay: tap.delay,
          attack: 0.002,
          dur: 0.095,
          gain: 0.24 * tap.gain,
        });
        this.spawnAmbientOneShotNoise(rig, {
          color: 'white',
          delay: tap.delay,
          attack: 0.002,
          dur: 0.055,
          gain: 0.12 * tap.gain,
          filterType: 'bandpass',
          f0: 1850 * pVar,
          f1: 880,
          Q: 2.6,
        });
      }
      // Subtle carriage metal creak on occasional rail joints
      if (this.rng.next() > 0.62) {
        this.spawnAmbientOneShotTone(rig, {
          type: 'sine',
          f0: this.rng.range(640, 920),
          f1: this.rng.range(520, 740),
          delay: 0.18,
          attack: 0.015,
          dur: 0.14,
          gain: 0.035,
        });
      }
    }, railIntervalMs);
    rig.timers.push(railTimer);

    // Canyon basalt pillars rushing past narrow armored slit windows
    this.scheduleRecurringAccent(rig, 1900, 4200, () => {
      this.spawnAmbientOneShotNoise(rig, {
        color: 'pink',
        attack: 0.09,
        dur: 0.34,
        gain: 0.11,
        filterType: 'bandpass',
        f0: 920,
        f1: 310,
        Q: 1.3,
      });
    });
  }

  /** Scene 3 Garrison Training Yard: open canyon gusts + fluttering banners + distant steam valves */
  private buildGarrisonWind(rig: ActiveAmbienceRig): void {
    // Open sunlit/dusk canyon air gusts
    this.addLoopBed(rig, {
      color: 'pink',
      filterType: 'bandpass',
      freq: 440,
      Q: 1.8,
      gain: 0.15,
      lfoRate: 0.18,
      lfoDepth: 220,
      lfoTarget: 'freq',
      reverb: 0.35,
    });
    this.addLoopBed(rig, {
      color: 'brown',
      filterType: 'lowpass',
      freq: 165,
      gain: 0.19,
      lfoRate: 0.12,
      lfoDepth: 45,
      lfoTarget: 'freq',
    });
    // Fluttering garrison canvas banners (low-rate AM modulation)
    this.addLoopBed(rig, {
      color: 'pink',
      filterType: 'bandpass',
      freq: 310,
      Q: 2.5,
      gain: 0.055,
      lfoRate: 4.8,
      lfoDepth: 0.035,
      lfoTarget: 'gain',
    });
    // Distant industrial pressurized gas refilling valve hiss + piston clunk
    this.scheduleRecurringAccent(rig, 3800, 8200, () => {
      this.spawnAmbientOneShotNoise(rig, {
        color: 'white',
        attack: 0.04,
        dur: this.rng.range(0.45, 0.95),
        gain: 0.068,
        filterType: 'bandpass',
        f0: this.rng.range(2200, 3400),
        f1: 1100,
        Q: 1.9,
        reverb: true,
      });
      this.spawnAmbientOneShotTone(rig, {
        type: 'triangle',
        f0: 195,
        f1: 72,
        delay: 0.02,
        attack: 0.004,
        dur: 0.12,
        gain: 0.07,
        reverb: true,
      });
    });
  }

  /** Scene 3.4 Southern Breach Climax: howling storm wind + monstrous canyon rumbles + distant cannon echoes */
  private buildSouthernBreach(rig: ActiveAmbienceRig): void {
    // Howling gale wind through southern rampart breach
    this.addLoopBed(rig, {
      color: 'brown',
      filterType: 'lowpass',
      freq: 210,
      gain: 0.32,
      lfoRate: 0.24,
      lfoDepth: 75,
      lfoTarget: 'freq',
    });
    this.addLoopBed(rig, {
      color: 'pink',
      filterType: 'bandpass',
      freq: 780,
      Q: 3.4,
      gain: 0.16,
      lfoRate: 0.27,
      lfoDepth: 380,
      lfoTarget: 'freq',
      reverb: 0.5,
    });
    // Distant monstrous canyon rumbles & muted frontier artillery echoes
    this.scheduleRecurringAccent(rig, 3600, 7800, () => {
      const isCannonEcho = this.rng.next() > 0.48;
      if (isCannonEcho) {
        this.spawnAmbientOneShotTone(rig, {
          type: 'sine',
          f0: 82,
          f1: 24,
          attack: 0.02,
          dur: 0.95,
          gain: 0.22,
          reverb: true,
        });
        this.spawnAmbientOneShotNoise(rig, {
          color: 'brown',
          attack: 0.025,
          dur: 1.25,
          gain: 0.2,
          filterType: 'lowpass',
          f0: 260,
          f1: 68,
          reverb: true,
        });
      } else {
        // Distant deep titan canyon growl echo
        this.spawnAmbientOneShotTone(rig, {
          type: 'sawtooth',
          f0: this.rng.range(64, 88),
          f1: 42,
          attack: 0.18,
          dur: 1.35,
          gain: 0.09,
          filterType: 'lowpass',
          filterF: 240,
          reverb: true,
        });
      }
    });
  }
}
