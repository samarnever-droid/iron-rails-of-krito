/**
 * Procedural Layered SFX Synthesizer & Shared Web Audio DSP Primitives
 * for IRON RAILS OF KRITO — Ashen Vow: Act I.
 *
 * Zero external audio assets, zero Math.random() calls (100% deterministic
 * seeded PRNG for QA reproducibility), zero-click envelopes, voice-capped
 * auto-disconnecting graphs, and continuous velocity-modulated Gas Rig loops.
 */

export type SpeakerVoiceId =
  | 'kreepa'
  | 'kreepa_angry'
  | 'ahil'
  | 'general'
  | 'dad'
  | 'mom'
  | 'soldier'
  | 'narrator';

export type SpellCutTone = 'rift_spiral' | 'ash_blink' | 'crimson_arc';

/**
 * Compatible with threejs-aaa-vfx-builder/assets/vfx-kit/VfxTimeline.ts
 */
export interface VfxAudioCue {
  id: string;
  at: number;
  volume?: number;
  pitchJitter?: number;
}

/**
 * Deterministic LCG PRNG so audio micro-randomization (pitch/filter jitter,
 * noise buffers, crackles) stays 100% reproducible under QA `seed(n)`.
 */
export class AudioRng {
  private state: number;

  constructor(seed = 133742) {
    this.state = seed | 0 || 1;
  }

  public setSeed(seed: number): void {
    this.state = seed | 0 || 1;
  }

  /** Uniform float in [0, 1) */
  public next(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) | 0;
    return ((this.state >>> 0) % 1_000_000) / 1_000_000;
  }

  /** Uniform float in [min, max) */
  public range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Signed float in [-1, 1) */
  public signed(): number {
    return this.next() * 2 - 1;
  }

  /** Pitch multiplier with ±pct deterministic jitter (default ±6%) */
  public jitter(pct = 0.06): number {
    return 1 + this.signed() * pct;
  }

  /** Pick deterministic element from non-empty array */
  public pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length) % items.length];
  }
}

export interface SharedAudioBuffers {
  whiteNoise: AudioBuffer;
  pinkNoise: AudioBuffer;
  brownNoise: AudioBuffer;
  reverbImpulse: AudioBuffer;
  chamberImpulse: AudioBuffer;
}

/**
 * Smoothly crossfade the tail of a buffer into its head so looping
 * AudioBufferSourceNodes produce ZERO boundary clicks.
 */
function makeSeamlessLoopBuffer(data: Float32Array, fadeSamples: number): void {
  const len = data.length;
  const f = Math.min(fadeSamples, Math.floor(len * 0.2));
  if (f <= 1) return;
  for (let i = 0; i < f; i++) {
    const t = i / f;
    // Equal-power fade blend between start and wrapped tail
    const wIn = Math.sin(t * Math.PI * 0.5);
    const wOut = Math.cos(t * Math.PI * 0.5);
    const tailIdx = len - f + i;
    data[i] = data[i] * wIn + data[tailIdx] * wOut;
    data[tailIdx] *= wIn;
  }
}

/**
 * Generates all shared procedural noise & stereo convolution impulse buffers
 * once per AudioContext using deterministic AudioRng.
 */
export function createSharedAudioBuffers(
  ctx: AudioContext,
  rng: AudioRng,
): SharedAudioBuffers {
  const sr = ctx.sampleRate;
  const noiseRng = new AudioRng(771931);
  // Mix caller rng state lightly while keeping buffers crisp and deterministic
  noiseRng.setSeed((rng.next() * 1_000_000) | 0 || 771931);

  // 1. White noise (3.0s, seamless loop)
  const whiteLen = Math.floor(sr * 3.0);
  const whiteNoise = ctx.createBuffer(1, whiteLen, sr);
  const wData = whiteNoise.getChannelData(0);
  for (let i = 0; i < whiteLen; i++) {
    wData[i] = noiseRng.signed() * 0.85;
  }
  makeSeamlessLoopBuffer(wData, Math.floor(sr * 0.064));

  // 2. Pink noise (3.0s, Paul Kellet filter, seamless loop)
  const pinkLen = Math.floor(sr * 3.0);
  const pinkNoise = ctx.createBuffer(1, pinkLen, sr);
  const pData = pinkNoise.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let maxPink = 0.001;
  for (let i = 0; i < pinkLen; i++) {
    const white = noiseRng.signed();
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const sample = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    pData[i] = sample;
    const abs = Math.abs(sample);
    if (abs > maxPink) maxPink = abs;
  }
  const pinkNorm = 0.85 / maxPink;
  for (let i = 0; i < pinkLen; i++) pData[i] *= pinkNorm;
  makeSeamlessLoopBuffer(pData, Math.floor(sr * 0.064));

  // 3. Brown noise (4.0s, DC-blocked deep rumble, seamless loop)
  const brownLen = Math.floor(sr * 4.0);
  const brownNoise = ctx.createBuffer(1, brownLen, sr);
  const brData = brownNoise.getChannelData(0);
  let lastOut = 0;
  let dcPrevIn = 0;
  let dcPrevOut = 0;
  let maxBrown = 0.001;
  for (let i = 0; i < brownLen; i++) {
    const white = noiseRng.signed();
    lastOut = (lastOut + 0.024 * white) / 1.024;
    // 1-pole DC blocker (~18Hz) prevents sub-DC clicks
    const hp = lastOut - dcPrevIn + 0.996 * dcPrevOut;
    dcPrevIn = lastOut;
    dcPrevOut = hp;
    brData[i] = hp;
    const abs = Math.abs(hp);
    if (abs > maxBrown) maxBrown = abs;
  }
  const brownNorm = 0.88 / maxBrown;
  for (let i = 0; i < brownLen; i++) brData[i] *= brownNorm;
  makeSeamlessLoopBuffer(brData, Math.floor(sr * 0.1));

  // 4. Cinematic Canyon / Stone Hall Reverb Impulse (2.4s stereo)
  const revLen = Math.floor(sr * 2.4);
  const reverbImpulse = ctx.createBuffer(2, revLen, sr);
  for (let ch = 0; ch < 2; ch++) {
    const chData = reverbImpulse.getChannelData(ch);
    let lp = 0;
    const earlyOffsets = ch === 0 ? [0.013, 0.029, 0.053, 0.089] : [0.017, 0.037, 0.061, 0.097];
    for (const sec of earlyOffsets) {
      const idx = Math.floor(sec * sr);
      if (idx < revLen) chData[idx] += 0.34 * (1 - sec * 3);
    }
    for (let i = 0; i < revLen; i++) {
      const t = i / revLen;
      // Progressive high-frequency air damping over decay
      const damp = 0.16 + 0.55 * (1 - t);
      const raw = noiseRng.signed();
      lp = lp + damp * (raw - lp);
      const env = Math.pow(1 - t, 2.75) * (1 - Math.exp(-i / (sr * 0.012)));
      chData[i] += lp * env * 0.34;
    }
  }

  // 5. Tight Industrial Chamber Impulse (0.85s stereo — train car / timber room)
  const chmLen = Math.floor(sr * 0.85);
  const chamberImpulse = ctx.createBuffer(2, chmLen, sr);
  for (let ch = 0; ch < 2; ch++) {
    const chData = chamberImpulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < chmLen; i++) {
      const t = i / chmLen;
      const raw = noiseRng.signed();
      lp = lp + 0.38 * (raw - lp);
      const env = Math.pow(1 - t, 3.2) * (1 - Math.exp(-i / (sr * 0.006)));
      chData[i] = lp * env * 0.32;
    }
  }

  return {
    whiteNoise,
    pinkNoise,
    brownNoise,
    reverbImpulse,
    chamberImpulse,
  };
}

/** Smooth click-free exponential parameter transition */
export function smoothParam(
  param: AudioParam,
  target: number,
  now: number,
  timeConstant = 0.04,
): void {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const safeNow = Math.max(0, now);
  try {
    param.cancelScheduledValues(safeNow);
    param.setTargetAtTime(safeTarget, safeNow, Math.max(0.004, timeConstant));
  } catch {
    param.value = safeTarget;
  }
}

/** Smooth click-free linear gain ramp */
export function rampGain(
  param: AudioParam,
  target: number,
  now: number,
  durationSec: number,
): void {
  const safeNow = Math.max(0, now);
  const safeTarget = Math.max(0, Number.isFinite(target) ? target : 0);
  const dur = Math.max(0.005, durationSec);
  const current = Number.isFinite(param.value) ? param.value : 0;
  try {
    param.cancelScheduledValues(safeNow);
    param.setValueAtTime(current, safeNow);
    param.linearRampToValueAtTime(safeTarget, safeNow + dur);
  } catch {
    param.value = safeTarget;
  }
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Every canonical SFX identifier + aliases across ARCHITECTURE.md Section 7.3
 * and the Audio Engineer specification.
 */
export type SfxId =
  // Story & Environmental
  | 'knife_hide'
  | 'knife_tuck'
  | 'plate_shatter'
  | 'tremor_rumble'
  | 'tremor_boom'
  | 'wood_splinter'
  | 'beam_crash'
  | 'almirah_crash'
  | 'almirah_slam'
  | 'titan_footstep'
  | 'train_brake_screech'
  | 'cannon_charge'
  | 'railway_cannon_charge'
  | 'railway_cannon_fire'
  | 'cannon_boom'
  | 'cannon_impact'
  | 'chains_clink'
  | 'chains_rattle'
  | 'knife_strike'
  | 'knife_strike_qte'
  | 'rifle_cock'
  | 'gloved_shove'
  | 'cloth_check_empty'
  | 'steel_door_slam'
  | 'train_whistle'
  | 'ragged_breathing'
  | 'dialogue_blip'
  | 'codex_unlock'
  // Gas Rig & Traversal
  | 'grapple_fire'
  | 'hook_fire'
  | 'grapple_latch'
  | 'hook_latch'
  | 'grapple_release'
  | 'grapple_reel'
  | 'cable_reel_loop'
  | 'gas_boost'
  | 'gas_boost_burst'
  | 'wall_kick'
  | 'landing_impact'
  | 'landing_skid'
  | 'ring_pass'
  | 'ring_chime'
  | 'gas_resupply'
  // Combat, Titans, Ahil & UI
  | 'blade_slash'
  | 'blade_spin_cleave'
  | 'gold_ring_sever'
  | 'nape_sever_perfect'
  | 'blade_hit'
  | 'blade_reload'
  | 'titan_roar'
  | 'titan_telegraph'
  | 'titan_stomp'
  | 'titan_slam'
  | 'titan_dissolve_steam'
  | 'player_hurt'
  | 'colossus_awaken'
  | 'sabotage_zap'
  | 'sabotage_alarm'
  | 'ui_hover'
  | 'ui_click'
  | 'ui_confirm'
  | 'ui_cancel'
  | 'ui_steel'
  | 'victory_fanfare'
  | 'defeat_sting';

export interface SfxPlayOptions {
  volume?: number;
  pitch?: number;
  pitchJitter?: number;
  intensity?: number;
  durationSec?: number;
  speaker?: SpeakerVoiceId;
  onTitan?: boolean;
  isBoss?: boolean;
  isSpin?: boolean;
  devastating?: boolean;
  skid?: boolean;
  ringIndex?: number;
  spell?: SpellCutTone;
  withDistantDetonation?: boolean;
  pan?: number; // -1..1 stereo pan
}

const MAX_ACTIVE_VOICES = 42;

const CUE_COOLDOWN_MS: Partial<Record<SfxId, number>> = {
  dialogue_blip: 46,
  ui_hover: 38,
  ui_click: 35,
  ui_confirm: 35,
  blade_slash: 50,
  blade_hit: 40,
  grapple_fire: 40,
  hook_fire: 40,
  grapple_latch: 35,
  hook_latch: 35,
  plate_shatter: 70,
  wood_splinter: 55,
  titan_footstep: 110,
  railway_cannon_fire: 90,
  cannon_boom: 90,
  cannon_impact: 80,
};

const SPEAKER_PROFILES: Record<
  SpeakerVoiceId,
  { freq: number; type: OscillatorType; filterHz: number; dur: number; gain: number }
> = {
  kreepa: { freq: 415, type: 'triangle', filterHz: 1750, dur: 0.048, gain: 0.14 },
  kreepa_angry: { freq: 468, type: 'sawtooth', filterHz: 1550, dur: 0.052, gain: 0.13 },
  ahil: { freq: 218, type: 'sawtooth', filterHz: 880, dur: 0.054, gain: 0.12 },
  general: { freq: 122, type: 'triangle', filterHz: 560, dur: 0.068, gain: 0.17 },
  dad: { freq: 172, type: 'triangle', filterHz: 780, dur: 0.062, gain: 0.15 },
  mom: { freq: 318, type: 'sine', filterHz: 1350, dur: 0.055, gain: 0.14 },
  soldier: { freq: 186, type: 'sawtooth', filterHz: 720, dur: 0.056, gain: 0.12 },
  narrator: { freq: 256, type: 'sine', filterHz: 940, dur: 0.044, gain: 0.10 },
};

export class SfxSynth {
  private readonly ctx: AudioContext;
  private readonly sfxOut: GainNode;
  private readonly uiOut: GainNode;
  private readonly dialogueOut: GainNode;
  private readonly buffers: SharedAudioBuffers;
  private readonly rng: AudioRng;

  // Shared subtle reverb send for monumental SFX (cannons, doors, bells, roars)
  private readonly reverbSend: GainNode;
  private readonly reverbNode: ConvolverNode;
  private readonly chamberSend: GainNode;
  private readonly chamberNode: ConvolverNode;

  // Continuous Gas Rig loops (wind rush + pressurized gas jet + steel winch reel)
  private windSrc: AudioBufferSourceNode | null = null;
  private windLowFilter: BiquadFilterNode | null = null;
  private windHighFilter: BiquadFilterNode | null = null;
  private windLowGain: GainNode | null = null;
  private windHighGain: GainNode | null = null;

  private gasSrc: AudioBufferSourceNode | null = null;
  private gasBpFilter: BiquadFilterNode | null = null;
  private gasLowFilter: BiquadFilterNode | null = null;
  private gasGain: GainNode | null = null;
  private gasSubGain: GainNode | null = null;

  private reelSrc: AudioBufferSourceNode | null = null;
  private reelOsc: OscillatorNode | null = null;
  private reelFilter: BiquadFilterNode | null = null;
  private reelGain: GainNode | null = null;

  private readonly activeSources = new Set<AudioScheduledSourceNode>();
  private readonly lastCueTimeMs = new Map<string, number>();
  private timeScale = 1.0;
  private disposed = false;

  constructor(
    ctx: AudioContext,
    buses: { sfx: GainNode; ui: GainNode; dialogue: GainNode },
    buffers: SharedAudioBuffers,
    rng: AudioRng,
  ) {
    this.ctx = ctx;
    this.sfxOut = buses.sfx;
    this.uiOut = buses.ui;
    this.dialogueOut = buses.dialogue;
    this.buffers = buffers;
    this.rng = rng;

    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.28;
    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = buffers.reverbImpulse;
    this.reverbSend.connect(this.reverbNode);
    this.reverbNode.connect(this.sfxOut);

    this.chamberSend = ctx.createGain();
    this.chamberSend.gain.value = 0.26;
    this.chamberNode = ctx.createConvolver();
    this.chamberNode.buffer = buffers.chamberImpulse;
    this.chamberSend.connect(this.chamberNode);
    this.chamberNode.connect(this.sfxOut);

    this.initContinuousLoops();
  }

  private initContinuousLoops(): void {
    const ctx = this.ctx;

    // 1. Continuous Velocity-Modulated Wind Rush (dual-band buffeting + slipstream whistle)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.buffers.pinkNoise;
    windSrc.loop = true;

    const windLowFilter = ctx.createBiquadFilter();
    windLowFilter.type = 'lowpass';
    windLowFilter.frequency.value = 320;
    windLowFilter.Q.value = 0.8;

    const windHighFilter = ctx.createBiquadFilter();
    windHighFilter.type = 'bandpass';
    windHighFilter.frequency.value = 1100;
    windHighFilter.Q.value = 2.6;

    const windLowGain = ctx.createGain();
    windLowGain.gain.value = 0;
    const windHighGain = ctx.createGain();
    windHighGain.gain.value = 0;

    windSrc.connect(windLowFilter);
    windLowFilter.connect(windLowGain);
    windLowGain.connect(this.sfxOut);

    windSrc.connect(windHighFilter);
    windHighFilter.connect(windHighGain);
    windHighGain.connect(this.sfxOut);

    windSrc.start();
    this.windSrc = windSrc;
    this.windLowFilter = windLowFilter;
    this.windHighFilter = windHighFilter;
    this.windLowGain = windLowGain;
    this.windHighGain = windHighGain;

    // 2. Continuous Pressurized Gas Rig Steam Jet (bandpass hiss + low thruster rumble)
    const gasSrc = ctx.createBufferSource();
    gasSrc.buffer = this.buffers.whiteNoise;
    gasSrc.loop = true;

    const gasBpFilter = ctx.createBiquadFilter();
    gasBpFilter.type = 'bandpass';
    gasBpFilter.frequency.value = 2200;
    gasBpFilter.Q.value = 1.25;

    const gasLowFilter = ctx.createBiquadFilter();
    gasLowFilter.type = 'lowpass';
    gasLowFilter.frequency.value = 220;

    const gasGain = ctx.createGain();
    gasGain.gain.value = 0;
    const gasSubGain = ctx.createGain();
    gasSubGain.gain.value = 0;

    gasSrc.connect(gasBpFilter);
    gasBpFilter.connect(gasGain);
    gasGain.connect(this.sfxOut);

    gasSrc.connect(gasLowFilter);
    gasLowFilter.connect(gasSubGain);
    gasSubGain.connect(this.sfxOut);

    gasSrc.start();
    this.gasSrc = gasSrc;
    this.gasBpFilter = gasBpFilter;
    this.gasLowFilter = gasLowFilter;
    this.gasGain = gasGain;
    this.gasSubGain = gasSubGain;

    // 3. Continuous Steel Grapple Winch Reel Loop
    const reelSrc = ctx.createBufferSource();
    reelSrc.buffer = this.buffers.whiteNoise;
    reelSrc.loop = true;

    const reelOsc = ctx.createOscillator();
    reelOsc.type = 'sawtooth';
    reelOsc.frequency.value = 210;

    const reelFilter = ctx.createBiquadFilter();
    reelFilter.type = 'bandpass';
    reelFilter.frequency.value = 1550;
    reelFilter.Q.value = 3.2;

    const reelOscGain = ctx.createGain();
    reelOscGain.gain.value = 0.25;

    const reelGain = ctx.createGain();
    reelGain.gain.value = 0;

    reelSrc.connect(reelFilter);
    reelOsc.connect(reelOscGain);
    reelOscGain.connect(reelFilter);
    reelFilter.connect(reelGain);
    reelGain.connect(this.sfxOut);

    reelSrc.start();
    reelOsc.start();
    this.reelSrc = reelSrc;
    this.reelOsc = reelOsc;
    this.reelFilter = reelFilter;
    this.reelGain = reelGain;
  }

  /** Set global hitstop/slow-mo playback scaling for new SFX */
  public setTimeScale(scale: number): void {
    this.timeScale = Math.max(0.25, Math.min(1.5, scale));
  }

  /**
   * Real-time continuous modulation for Gas Rig steam jets, high-speed wind rush,
   * and taut winch reeling. Call every frame during gameplay.
   */
  public updateContinuous(gasIntensity: number, speedMs: number, reelIntensity = 0): void {
    if (this.disposed) return;
    const t = this.ctx.currentTime;

    const gas = Math.max(0, Math.min(1, Number.isFinite(gasIntensity) ? gasIntensity : 0));
    if (this.gasGain && this.gasSubGain && this.gasBpFilter) {
      smoothParam(this.gasGain.gain, gas * 0.24, t, 0.035);
      smoothParam(this.gasSubGain.gain, gas * 0.18, t, 0.04);
      smoothParam(this.gasBpFilter.frequency, 1750 + gas * 1950, t, 0.045);
    }

    const safeSpeed = Math.max(0, Number.isFinite(speedMs) ? speedMs : 0);
    const speedRatio = Math.max(0, Math.min(1, (safeSpeed - 12) / 62));
    if (this.windLowGain && this.windHighGain && this.windLowFilter && this.windHighFilter) {
      smoothParam(this.windLowGain.gain, speedRatio * 0.22, t, 0.07);
      smoothParam(this.windLowFilter.frequency, 240 + speedRatio * 880, t, 0.07);
      const whistleRatio = Math.max(0, Math.min(1, (safeSpeed - 28) / 48));
      smoothParam(this.windHighGain.gain, whistleRatio * 0.085, t, 0.08);
      smoothParam(this.windHighFilter.frequency, 880 + whistleRatio * 1420, t, 0.08);
    }

    const reel = Math.max(0, Math.min(1, Number.isFinite(reelIntensity) ? reelIntensity : 0));
    if (this.reelGain && this.reelOsc && this.reelFilter) {
      smoothParam(this.reelGain.gain, reel * 0.14, t, 0.035);
      smoothParam(this.reelOsc.frequency, 150 + reel * 240 + speedRatio * 120, t, 0.04);
      smoothParam(this.reelFilter.frequency, 1200 + reel * 1500, t, 0.04);
    }
  }

  /** Smoothly silence all continuous movement loops (pause, cutscene, scene swap) */
  public silenceContinuous(): void {
    if (this.disposed) return;
    const t = this.ctx.currentTime;
    if (this.gasGain) smoothParam(this.gasGain.gain, 0, t, 0.03);
    if (this.gasSubGain) smoothParam(this.gasSubGain.gain, 0, t, 0.03);
    if (this.windLowGain) smoothParam(this.windLowGain.gain, 0, t, 0.04);
    if (this.windHighGain) smoothParam(this.windHighGain.gain, 0, t, 0.04);
    if (this.reelGain) smoothParam(this.reelGain.gain, 0, t, 0.03);
  }

  /** Play a VFX-timeline beat cue (matches VfxTimeline.ts `collectCrossedCues`) */
  public playVfxCue(cue: VfxAudioCue): void {
    const id = cue.id as SfxId;
    this.play(id, {
      volume: cue.volume ?? 1,
      pitchJitter: cue.pitchJitter,
    });
  }

  /** Master SFX dispatcher with cooldown protection & voice limiting */
  public play(id: SfxId, opts: SfxPlayOptions = {}): void {
    if (this.disposed) return;
    if (this.activeSources.size >= MAX_ACTIVE_VOICES) return;

    const nowMs = this.ctx.currentTime * 1000;
    const cooldown = CUE_COOLDOWN_MS[id] ?? 20;
    const prev = this.lastCueTimeMs.get(id) ?? -9999;
    if (nowMs - prev < cooldown) return;
    this.lastCueTimeMs.set(id, nowMs);

    const vol = Math.max(0, Math.min(2, opts.volume ?? 1));
    if (vol <= 0.001) return;

    const jitterAmt = opts.pitchJitter ?? 0.06;
    const pitch = (opts.pitch ?? 1) * this.rng.jitter(jitterAmt) * (0.65 + 0.35 * this.timeScale);

    switch (id) {
      case 'knife_hide':
      case 'knife_tuck':
        this.sfxKnifeHide(vol, pitch);
        break;
      case 'plate_shatter':
        this.sfxPlateShatter(vol, pitch);
        break;
      case 'tremor_rumble':
      case 'tremor_boom':
        this.sfxTremorRumble(vol, opts.intensity ?? 0.7, opts.durationSec ?? 1.4);
        break;
      case 'wood_splinter':
        this.sfxWoodSplinter(vol, pitch);
        break;
      case 'beam_crash':
        this.sfxBeamCrash(vol, pitch);
        break;
      case 'almirah_crash':
      case 'almirah_slam':
        this.sfxAlmirahCrash(vol, pitch);
        break;
      case 'titan_footstep':
        this.sfxTitanFootstep(vol, pitch, opts.isBoss ?? false);
        break;
      case 'train_brake_screech':
        this.sfxTrainBrakeScreech(vol, opts.durationSec ?? 2.1);
        break;
      case 'cannon_charge':
      case 'railway_cannon_charge':
        this.sfxCannonCharge(vol, opts.durationSec ?? 0.6);
        break;
      case 'railway_cannon_fire':
      case 'cannon_boom':
        this.sfxRailwayCannonFire(vol, pitch, opts.withDistantDetonation ?? true);
        break;
      case 'cannon_impact':
        this.sfxCannonImpact(vol, pitch);
        break;
      case 'chains_clink':
      case 'chains_rattle':
        this.sfxChainsClink(vol, pitch);
        break;
      case 'knife_strike':
      case 'knife_strike_qte':
        this.sfxKnifeStrike(vol, pitch);
        break;
      case 'rifle_cock':
        this.sfxRifleCock(vol, pitch);
        break;
      case 'gloved_shove':
        this.sfxGlovedShove(vol, pitch);
        break;
      case 'cloth_check_empty':
        this.sfxClothCheckEmpty(vol);
        break;
      case 'steel_door_slam':
        this.sfxSteelDoorSlam(vol, pitch);
        break;
      case 'train_whistle':
        this.sfxTrainWhistle(vol);
        break;
      case 'ragged_breathing':
        this.sfxRaggedBreathing(vol);
        break;
      case 'dialogue_blip':
        this.sfxDialogueBlip(vol, opts.speaker ?? 'kreepa');
        break;
      case 'codex_unlock':
        this.sfxCodexUnlock(vol);
        break;
      case 'grapple_fire':
      case 'hook_fire':
        this.sfxGrappleFire(vol, pitch, opts.pan ?? 0);
        break;
      case 'grapple_latch':
      case 'hook_latch':
        this.sfxGrappleLatch(vol, pitch, opts.onTitan ?? false, opts.pan ?? 0);
        break;
      case 'grapple_release':
        this.sfxGrappleRelease(vol, pitch);
        break;
      case 'grapple_reel':
      case 'cable_reel_loop':
        this.sfxGrappleReelBurst(vol, pitch);
        break;
      case 'gas_boost':
      case 'gas_boost_burst':
        this.sfxGasBoost(vol, pitch);
        break;
      case 'wall_kick':
        this.sfxWallKick(vol, pitch);
        break;
      case 'landing_impact':
      case 'landing_skid':
        this.sfxLandingImpact(vol, pitch, opts.intensity ?? 0.6, opts.skid ?? id === 'landing_skid');
        break;
      case 'ring_pass':
      case 'ring_chime':
        this.sfxRingPass(vol, opts.ringIndex ?? 0);
        break;
      case 'gas_resupply':
        this.sfxGasResupply(vol);
        break;
      case 'blade_slash':
        this.sfxBladeSlash(vol, pitch, opts.isSpin ?? false, opts.spell);
        break;
      case 'blade_spin_cleave':
        this.sfxBladeSlash(vol, pitch, true, opts.spell ?? 'rift_spiral');
        break;
      case 'blade_hit':
        this.sfxBladeHit(vol, pitch, opts.devastating ?? false);
        break;
      case 'gold_ring_sever':
      case 'nape_sever_perfect':
        this.sfxGoldRingSever(vol, pitch, opts.devastating ?? true);
        break;
      case 'blade_reload':
        this.sfxBladeReload(vol, pitch);
        break;
      case 'titan_roar':
        this.sfxTitanRoar(vol, pitch, opts.isBoss ?? false);
        break;
      case 'titan_telegraph':
        this.sfxTitanTelegraph(vol, pitch, opts.isBoss ?? false);
        break;
      case 'titan_stomp':
      case 'titan_slam':
        this.sfxTitanStomp(vol, pitch, opts.isBoss ?? false);
        break;
      case 'titan_dissolve_steam':
        this.sfxTitanDissolveSteam(vol, pitch);
        break;
      case 'player_hurt':
        this.sfxPlayerHurt(vol, pitch);
        break;
      case 'colossus_awaken':
        this.sfxColossusAwaken(vol);
        break;
      case 'sabotage_zap':
      case 'sabotage_alarm':
        this.sfxSabotageZap(vol, pitch, id === 'sabotage_alarm');
        break;
      case 'ui_hover':
        this.sfxUiHover(vol);
        break;
      case 'ui_click':
      case 'ui_confirm':
        this.sfxUiClick(vol, 'confirm');
        break;
      case 'ui_cancel':
        this.sfxUiClick(vol, 'cancel');
        break;
      case 'ui_steel':
        this.sfxUiClick(vol, 'steel');
        break;
      case 'victory_fanfare':
        this.sfxVictoryFanfare(vol);
        break;
      case 'defeat_sting':
        this.sfxDefeatSting(vol);
        break;
    }
  }

  /** Stop all active one-shot SFX cleanly (e.g. on scene teardown/scrub) */
  public stopAllOneShots(): void {
    const t = this.ctx.currentTime;
    for (const src of this.activeSources) {
      try {
        src.stop(t + 0.005);
      } catch {
        // Already stopped
      }
    }
    this.activeSources.clear();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopAllOneShots();

    const loopNodes: Array<AudioScheduledSourceNode | null> = [
      this.windSrc,
      this.gasSrc,
      this.reelSrc,
      this.reelOsc,
    ];
    for (const n of loopNodes) {
      if (!n) continue;
      try {
        n.stop();
        n.disconnect();
      } catch {
        // Ignore teardown errors
      }
    }

    const auxNodes: Array<AudioNode | null> = [
      this.windLowFilter,
      this.windHighFilter,
      this.windLowGain,
      this.windHighGain,
      this.gasBpFilter,
      this.gasLowFilter,
      this.gasGain,
      this.gasSubGain,
      this.reelFilter,
      this.reelGain,
      this.reverbSend,
      this.reverbNode,
      this.chamberSend,
      this.chamberNode,
    ];
    for (const n of auxNodes) {
      if (!n) continue;
      try {
        n.disconnect();
      } catch {
        // Ignore
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Internal Node Spawners (zero-click, auto-tracked, auto-disconnecting)
  // ---------------------------------------------------------------------------

  private createBusTap(
    dest: AudioNode,
    pan = 0,
    reverbAmount = 0,
    chamberAmount = 0,
  ): GainNode {
    const tap = this.ctx.createGain();
    tap.gain.value = 1;

    if (Math.abs(pan) > 0.02 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      tap.connect(panner);
      panner.connect(dest);
    } else {
      tap.connect(dest);
    }

    if (reverbAmount > 0.005) {
      const rs = this.ctx.createGain();
      rs.gain.value = reverbAmount;
      tap.connect(rs);
      rs.connect(this.reverbSend);
    }
    if (chamberAmount > 0.005) {
      const cs = this.ctx.createGain();
      cs.gain.value = chamberAmount;
      tap.connect(cs);
      cs.connect(this.chamberSend);
    }
    return tap;
  }

  private trackSource(src: AudioScheduledSourceNode, cleanupNodes: AudioNode[]): void {
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      for (const n of cleanupNodes) {
        try {
          n.disconnect();
        } catch {
          // Already disconnected
        }
      }
      try {
        src.disconnect();
      } catch {
        // Already disconnected
      }
    };
  }

  private spawnTone(cfg: {
    dest: AudioNode;
    type: OscillatorType;
    f0: number;
    f1?: number;
    startOffset?: number;
    attack?: number;
    duration: number;
    gain: number;
    filterType?: BiquadFilterType;
    filterF0?: number;
    filterF1?: number;
    filterQ?: number;
    detune?: number;
  }): void {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + (cfg.startOffset ?? 0);
    const dur = Math.max(0.015, cfg.duration);
    const atk = Math.min(dur * 0.45, Math.max(0.002, cfg.attack ?? 0.004));

    const osc = ctx.createOscillator();
    osc.type = cfg.type;
    osc.frequency.setValueAtTime(Math.max(18, cfg.f0), t0);
    if (cfg.f1 !== undefined && cfg.f1 !== cfg.f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(18, cfg.f1), t0 + dur);
    }
    if (cfg.detune) osc.detune.setValueAtTime(cfg.detune, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, cfg.gain), t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    const cleanup: AudioNode[] = [g];
    if (cfg.filterType && cfg.filterF0) {
      const flt = ctx.createBiquadFilter();
      flt.type = cfg.filterType;
      flt.frequency.setValueAtTime(Math.max(30, cfg.filterF0), t0);
      if (cfg.filterF1 && cfg.filterF1 !== cfg.filterF0) {
        flt.frequency.exponentialRampToValueAtTime(Math.max(30, cfg.filterF1), t0 + dur);
      }
      if (cfg.filterQ) flt.Q.setValueAtTime(cfg.filterQ, t0);
      osc.connect(flt);
      flt.connect(g);
      cleanup.push(flt);
    } else {
      osc.connect(g);
    }

    g.connect(cfg.dest);
    this.trackSource(osc, cleanup);
    osc.start(t0);
    osc.stop(t0 + dur + 0.015);
  }

  private spawnNoise(cfg: {
    dest: AudioNode;
    color?: 'white' | 'pink' | 'brown';
    startOffset?: number;
    attack?: number;
    duration: number;
    gain: number;
    filterType: BiquadFilterType;
    filterF0: number;
    filterF1?: number;
    filterQ?: number;
    playbackRate?: number;
  }): void {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + (cfg.startOffset ?? 0);
    const dur = Math.max(0.015, cfg.duration);
    const atk = Math.min(dur * 0.45, Math.max(0.002, cfg.attack ?? 0.005));

    const src = ctx.createBufferSource();
    src.buffer =
      cfg.color === 'brown'
        ? this.buffers.brownNoise
        : cfg.color === 'pink'
          ? this.buffers.pinkNoise
          : this.buffers.whiteNoise;
    src.loop = true;
    if (cfg.playbackRate) src.playbackRate.setValueAtTime(cfg.playbackRate, t0);

    const flt = ctx.createBiquadFilter();
    flt.type = cfg.filterType;
    flt.frequency.setValueAtTime(Math.max(25, cfg.filterF0), t0);
    if (cfg.filterF1 && cfg.filterF1 !== cfg.filterF0) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(25, cfg.filterF1), t0 + dur);
    }
    if (cfg.filterQ) flt.Q.setValueAtTime(cfg.filterQ, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, cfg.gain), t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(cfg.dest);

    // Randomize buffer offset deterministically to prevent phase-locked metallic flanging
    const maxOffset = Math.max(0.05, src.buffer.duration - 0.1);
    const bufOffset = this.rng.range(0, maxOffset);
    this.trackSource(src, [flt, g]);
    src.start(t0, bufOffset);
    src.stop(t0 + dur + 0.02);
  }

  // ---------------------------------------------------------------------------
  // STORY & ENVIRONMENTAL SFX IMPLEMENTATIONS
  // ---------------------------------------------------------------------------

  private sfxKnifeHide(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0, 0.25);
    // Subtle honed steel slide
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.14,
      attack: 0.012,
      gain: 0.16 * vol,
      filterType: 'bandpass',
      filterF0: 4200 * pitch,
      filterF1: 2400 * pitch,
      filterQ: 5.5,
    });
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 2750 * pitch,
      f1: 1980 * pitch,
      duration: 0.11,
      attack: 0.006,
      gain: 0.07 * vol,
    });
    // Soft pleated cloth fold rustle
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.045,
      duration: 0.19,
      attack: 0.025,
      gain: 0.22 * vol,
      filterType: 'bandpass',
      filterF0: 1200,
      filterF1: 680,
      filterQ: 1.4,
    });
  }

  private sfxPlateShatter(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.12, 0.45);
    // Initial ceramic impact crack
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.075,
      attack: 0.002,
      gain: 0.34 * vol,
      filterType: 'highpass',
      filterF0: 2600,
    });
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 1950 * pitch,
      f1: 920 * pitch,
      duration: 0.06,
      gain: 0.18 * vol,
    });
    // Staggered tumbling porcelain shards
    const shardFreqs = [3420, 4880, 2940, 5620, 4120, 6240];
    for (let i = 0; i < shardFreqs.length; i++) {
      const delay = 0.02 + i * 0.038 + this.rng.range(0, 0.022);
      const decay = 0.07 + this.rng.range(0, 0.08);
      this.spawnTone({
        dest: out,
        type: 'sine',
        f0: shardFreqs[i] * pitch * this.rng.jitter(0.08),
        f1: shardFreqs[i] * 0.94 * pitch,
        startOffset: delay,
        duration: decay,
        attack: 0.002,
        gain: (0.11 - i * 0.012) * vol,
      });
    }
  }

  private sfxTremorRumble(vol: number, intensity: number, durationSec: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.35, 0.3);
    const dur = Math.max(0.6, Math.min(4.0, durationSec));
    const amp = Math.max(0.3, Math.min(1.2, intensity)) * vol;

    // Sub-bass seismic wave
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 68,
      f1: 26,
      duration: dur,
      attack: dur * 0.14,
      gain: 0.44 * amp,
    });
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 44,
      f1: 31,
      duration: dur * 0.95,
      attack: dur * 0.18,
      gain: 0.28 * amp,
      filterType: 'lowpass',
      filterF0: 110,
    });
    // Roaring earth rumble
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: dur,
      attack: dur * 0.12,
      gain: 0.48 * amp,
      filterType: 'lowpass',
      filterF0: 210,
      filterF1: 75,
      filterQ: 1.3,
    });
    // Table/rafter vibration rattle
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.08,
      duration: dur * 0.72,
      attack: 0.08,
      gain: 0.16 * amp,
      filterType: 'bandpass',
      filterF0: 540,
      filterF1: 320,
      filterQ: 2.2,
    });
  }

  private sfxWoodSplinter(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.18, 0.4);
    // Sharp dry crack snaps
    const snaps = [0, 0.032, 0.074, 0.13];
    snaps.forEach((delay, idx) => {
      const scale = 1 - idx * 0.18;
      this.spawnNoise({
        dest: out,
        color: 'white',
        startOffset: delay,
        duration: 0.065 + idx * 0.015,
        attack: 0.002,
        gain: 0.34 * scale * vol,
        filterType: 'bandpass',
        filterF0: (1450 + idx * 320) * pitch,
        filterF1: 620 * pitch,
        filterQ: 2.0,
      });
      this.spawnTone({
        dest: out,
        type: 'triangle',
        f0: (480 - idx * 55) * pitch,
        f1: 140 * pitch,
        startOffset: delay,
        duration: 0.07,
        attack: 0.002,
        gain: 0.22 * scale * vol,
      });
    });
  }

  private sfxBeamCrash(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.32, 0.45);
    // Heavy overhead timber strike
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 125 * pitch,
      f1: 32,
      duration: 0.42,
      attack: 0.003,
      gain: 0.52 * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: 0.52,
      attack: 0.004,
      gain: 0.44 * vol,
      filterType: 'lowpass',
      filterF0: 420,
      filterF1: 95,
    });
    this.sfxWoodSplinter(vol * 0.85, pitch * 0.92);
    // Falling dust billow tail
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.06,
      duration: 0.65,
      attack: 0.05,
      gain: 0.18 * vol,
      filterType: 'bandpass',
      filterF0: 850,
      filterF1: 320,
      filterQ: 0.9,
    });
  }

  private sfxAlmirahCrash(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.4, 0.55);
    // Monumental hollow wardrobe impact
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 98 * pitch,
      f1: 26,
      duration: 0.65,
      attack: 0.004,
      gain: 0.58 * vol,
    });
    // Hollow wooden cabinet cavity resonances
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 178 * pitch,
      f1: 118 * pitch,
      duration: 0.34,
      attack: 0.004,
      gain: 0.26 * vol,
    });
    // Secondary door slam bounce at 135ms
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 145 * pitch,
      f1: 42,
      startOffset: 0.135,
      duration: 0.28,
      attack: 0.003,
      gain: 0.34 * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: 0.85,
      attack: 0.006,
      gain: 0.5 * vol,
      filterType: 'lowpass',
      filterF0: 360,
      filterF1: 85,
    });
    this.sfxWoodSplinter(vol * 0.9, pitch * 0.88);
    // Choking dust cloud settle
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.12,
      duration: 1.25,
      attack: 0.08,
      gain: 0.22 * vol,
      filterType: 'lowpass',
      filterF0: 980,
      filterF1: 240,
    });
  }

  private sfxTitanFootstep(vol: number, pitch: number, isBoss: boolean): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.45, 0.15);
    const scale = isBoss ? 1.25 : 0.9;
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: (isBoss ? 58 : 76) * pitch,
      f1: 21,
      duration: isBoss ? 0.65 : 0.42,
      attack: 0.006,
      gain: 0.52 * scale * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: isBoss ? 0.72 : 0.45,
      attack: 0.008,
      gain: 0.44 * scale * vol,
      filterType: 'lowpass',
      filterF0: isBoss ? 220 : 300,
      filterF1: 65,
    });
    // Crushed gravel/debris crunch
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.02,
      duration: 0.22,
      attack: 0.005,
      gain: 0.18 * scale * vol,
      filterType: 'bandpass',
      filterF0: 950,
      filterF1: 420,
      filterQ: 1.2,
    });
  }

  private sfxTrainBrakeScreech(vol: number, durationSec: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.55, 0.15);
    const dur = Math.max(1.0, Math.min(3.2, durationSec));

    // Harsh iron-on-iron flanged wheel squeal partials pitching downward as train halts
    const partials = [
      { f0: 2140, f1: 1580, g: 0.095 },
      { f0: 2890, f1: 2110, g: 0.075 },
      { f0: 3680, f1: 2740, g: 0.05 },
    ];
    for (const p of partials) {
      this.spawnTone({
        dest: out,
        type: 'sawtooth',
        f0: p.f0,
        f1: p.f1,
        duration: dur * 0.88,
        attack: 0.14,
        gain: p.g * vol,
        filterType: 'bandpass',
        filterF0: p.f0,
        filterF1: p.f1,
        filterQ: 9.0,
      });
    }
    // Grinding steel rail friction
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: dur * 0.9,
      attack: 0.1,
      gain: 0.18 * vol,
      filterType: 'bandpass',
      filterF0: 2600,
      filterF1: 1300,
      filterQ: 3.4,
    });
    // Heavy locomotive deceleration rumble
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: dur,
      attack: 0.08,
      gain: 0.34 * vol,
      filterType: 'lowpass',
      filterF0: 180,
      filterF1: 68,
    });
    // Pressurized pneumatic air-brake hiss release at halt
    this.spawnNoise({
      dest: out,
      color: 'white',
      startOffset: dur * 0.68,
      duration: 0.72,
      attack: 0.03,
      gain: 0.26 * vol,
      filterType: 'bandpass',
      filterF0: 3100,
      filterF1: 1400,
      filterQ: 1.5,
    });
  }

  private sfxCannonCharge(vol: number, durationSec: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.3, 0.25);
    const dur = Math.max(0.35, durationSec);
    // Heavy breech lock clunk
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 240,
      f1: 95,
      duration: 0.12,
      attack: 0.003,
      gain: 0.32 * vol,
    });
    // Pressurized breech steam suction & rising turbine whine
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.04,
      duration: dur,
      attack: dur * 0.65,
      gain: 0.24 * vol,
      filterType: 'bandpass',
      filterF0: 420,
      filterF1: 2800,
      filterQ: 2.6,
    });
    this.spawnTone({
      dest: out,
      type: 'sawtooth',
      f0: 78,
      f1: 195,
      startOffset: 0.04,
      duration: dur,
      attack: dur * 0.7,
      gain: 0.16 * vol,
      filterType: 'lowpass',
      filterF0: 320,
      filterF1: 1100,
    });
  }

  /**
   * Signature 4-layer Railway Artillery Cannon Fire:
   * (1) Muzzle crack + steel breech ring
   * (2) Colossal chest-thumping sub-bass cannon blast
   * (3) Outgoing whistling artillery shell Doppler glide
   * (4) Optional distant canyon detonation boom
   */
  private sfxRailwayCannonFire(vol: number, pitch: number, withDistantDetonation: boolean): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.72, 0.15);

    // Layer 1: Blistering transient muzzle crack + armored breech ping
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.14,
      attack: 0.0015,
      gain: 0.62 * vol,
      filterType: 'bandpass',
      filterF0: 2400 * pitch,
      filterF1: 540,
      filterQ: 0.75,
    });
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 420 * pitch,
      f1: 148 * pitch,
      duration: 0.24,
      attack: 0.002,
      gain: 0.26 * vol,
    });

    // Layer 2: Colossal sub-bass cannon boom + rolling canyon roar
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 122 * pitch,
      f1: 24,
      startOffset: 0.004,
      duration: 0.85,
      attack: 0.005,
      gain: 0.72 * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'brown',
      startOffset: 0.004,
      duration: 1.35,
      attack: 0.008,
      gain: 0.66 * vol,
      filterType: 'lowpass',
      filterF0: 480,
      filterF1: 68,
    });
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.02,
      duration: 1.05,
      attack: 0.015,
      gain: 0.34 * vol,
      filterType: 'lowpass',
      filterF0: 1250,
      filterF1: 220,
    });

    // Layer 3: Outgoing whistling artillery shell Doppler trajectory
    this.spawnNoise({
      dest: out,
      color: 'white',
      startOffset: 0.065,
      duration: 0.56,
      attack: 0.04,
      gain: 0.16 * vol,
      filterType: 'bandpass',
      filterF0: 1750 * pitch,
      filterF1: 520 * pitch,
      filterQ: 7.5,
    });

    // Layer 4: Distant impact detonation echo
    if (withDistantDetonation) {
      this.spawnTone({
        dest: out,
        type: 'sine',
        f0: 84 * pitch,
        f1: 22,
        startOffset: 0.56,
        duration: 0.78,
        attack: 0.012,
        gain: 0.42 * vol,
      });
      this.spawnNoise({
        dest: out,
        color: 'brown',
        startOffset: 0.56,
        duration: 1.05,
        attack: 0.015,
        gain: 0.38 * vol,
        filterType: 'lowpass',
        filterF0: 320,
        filterF1: 70,
      });
    }
  }

  private sfxCannonImpact(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.75, 0.1);
    // Shockwave crack + massive explosion
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.18,
      attack: 0.002,
      gain: 0.56 * vol,
      filterType: 'highpass',
      filterF0: 950,
    });
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 105 * pitch,
      f1: 21,
      duration: 0.92,
      attack: 0.005,
      gain: 0.7 * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: 1.4,
      attack: 0.01,
      gain: 0.62 * vol,
      filterType: 'lowpass',
      filterF0: 520,
      filterF1: 65,
    });
    // Scorching fire billow + falling basalt debris
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.05,
      duration: 1.15,
      attack: 0.04,
      gain: 0.3 * vol,
      filterType: 'bandpass',
      filterF0: 780,
      filterF1: 190,
      filterQ: 0.9,
    });
  }

  private sfxChainsClink(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.25, 0.35);
    const links = [
      { delay: 0, freqs: [1480, 2640, 4120] },
      { delay: 0.075, freqs: [1620, 2910, 4560] },
      { delay: 0.16, freqs: [1390, 2480, 3890] },
      { delay: 0.245, freqs: [1740, 3150, 4880] },
    ];
    for (const link of links) {
      for (let i = 0; i < link.freqs.length; i++) {
        this.spawnTone({
          dest: out,
          type: i === 0 ? 'triangle' : 'sine',
          f0: link.freqs[i] * pitch * this.rng.jitter(0.05),
          f1: link.freqs[i] * 0.97 * pitch,
          startOffset: link.delay,
          duration: 0.11 - i * 0.02,
          attack: 0.002,
          gain: (0.095 - i * 0.022) * vol,
        });
      }
      this.spawnNoise({
        dest: out,
        color: 'white',
        startOffset: link.delay,
        duration: 0.045,
        attack: 0.002,
        gain: 0.12 * vol,
        filterType: 'highpass',
        filterF0: 3600,
      });
    }
  }

  private sfxKnifeStrike(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.45, 0.35);
    // Razor steel unsheathe flash
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 2180 * pitch,
      f1: 4250 * pitch,
      duration: 0.14,
      attack: 0.004,
      gain: 0.15 * vol,
    });
    // High-speed slash air cut
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.18,
      attack: 0.002,
      gain: 0.42 * vol,
      filterType: 'bandpass',
      filterF0: 3600 * pitch,
      filterF1: 720,
      filterQ: 1.8,
    });
    // Visceral impact punch + resonant dark steel sting
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 195 * pitch,
      f1: 36,
      startOffset: 0.022,
      duration: 0.34,
      attack: 0.003,
      gain: 0.54 * vol,
    });
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 1174.66 * pitch, // D6 defiant steel ring
      f1: 1150 * pitch,
      startOffset: 0.025,
      duration: 0.55,
      attack: 0.004,
      gain: 0.13 * vol,
    });
  }

  private sfxRifleCock(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.15, 0.35);
    // Stage 1: bolt pull back
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.045,
      attack: 0.002,
      gain: 0.25 * vol,
      filterType: 'bandpass',
      filterF0: 2600 * pitch,
      filterF1: 1800 * pitch,
      filterQ: 4.0,
    });
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 1920 * pitch,
      f1: 860 * pitch,
      duration: 0.045,
      attack: 0.002,
      gain: 0.18 * vol,
    });
    // Stage 2: steel bolt lock forward (CLACK)
    this.spawnNoise({
      dest: out,
      color: 'white',
      startOffset: 0.085,
      duration: 0.06,
      attack: 0.0015,
      gain: 0.34 * vol,
      filterType: 'bandpass',
      filterF0: 3500 * pitch,
      filterF1: 1650 * pitch,
      filterQ: 4.5,
    });
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 2840 * pitch,
      f1: 1120 * pitch,
      startOffset: 0.085,
      duration: 0.065,
      attack: 0.0015,
      gain: 0.22 * vol,
    });
  }

  private sfxGlovedShove(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.18, 0.3);
    // Heavy leather-gloved palm strike
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 175 * pitch,
      f1: 58,
      duration: 0.14,
      attack: 0.002,
      gain: 0.42 * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'pink',
      duration: 0.11,
      attack: 0.002,
      gain: 0.3 * vol,
      filterType: 'lowpass',
      filterF0: 950,
      filterF1: 280,
    });
    // Rifle barrel metallic clank upward
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 1580 * pitch,
      f1: 1410 * pitch,
      startOffset: 0.012,
      duration: 0.16,
      attack: 0.002,
      gain: 0.14 * vol,
    });
  }

  private sfxClothCheckEmpty(vol: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.22, 0.35);
    // Frantic double pat on empty skirt fold
    for (const offset of [0, 0.13]) {
      this.spawnNoise({
        dest: out,
        color: 'pink',
        startOffset: offset,
        duration: 0.095,
        attack: 0.012,
        gain: 0.24 * vol,
        filterType: 'bandpass',
        filterF0: 1250,
        filterF1: 680,
        filterQ: 1.4,
      });
    }
    // Hollow dread heartbeat double-thump + cold minor tension sting
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 66,
      f1: 38,
      startOffset: 0.22,
      duration: 0.22,
      attack: 0.01,
      gain: 0.36 * vol,
    });
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 58,
      f1: 34,
      startOffset: 0.42,
      duration: 0.28,
      attack: 0.01,
      gain: 0.32 * vol,
    });
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 311.13, // Eb4 eerie semitone dread over D
      f1: 293.66,
      startOffset: 0.24,
      duration: 0.9,
      attack: 0.08,
      gain: 0.09 * vol,
    });
  }

  private sfxSteelDoorSlam(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.42, 0.65);
    // Scraping heavy rail slide (0 -> 95ms)
    this.spawnNoise({
      dest: out,
      color: 'pink',
      duration: 0.11,
      attack: 0.01,
      gain: 0.24 * vol,
      filterType: 'bandpass',
      filterF0: 1450 * pitch,
      filterF1: 920 * pitch,
      filterQ: 2.8,
    });
    // Thunderous riveted blast-door slam at 95ms
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 138 * pitch,
      f1: 34,
      startOffset: 0.092,
      duration: 0.52,
      attack: 0.002,
      gain: 0.62 * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'brown',
      startOffset: 0.092,
      duration: 0.62,
      attack: 0.003,
      gain: 0.54 * vol,
      filterType: 'lowpass',
      filterF0: 620,
      filterF1: 95,
    });
    // Cold metallic resonance + deadbolt lock
    const ringFreqs = [412, 685, 1140];
    ringFreqs.forEach((f, idx) => {
      this.spawnTone({
        dest: out,
        type: 'sine',
        f0: f * pitch,
        f1: f * 0.98 * pitch,
        startOffset: 0.095,
        duration: 0.58 - idx * 0.12,
        attack: 0.003,
        gain: (0.14 - idx * 0.03) * vol,
      });
    });
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 2150 * pitch,
      f1: 980 * pitch,
      startOffset: 0.21,
      duration: 0.07,
      attack: 0.002,
      gain: 0.2 * vol,
    });
  }

  private sfxTrainWhistle(vol: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.7, 0.1);
    // Dark industrial twin-chime steam horn (D4 + F4 + A4 haunting chord)
    const freqs = [293.66, 349.23, 440.0];
    for (const f of freqs) {
      this.spawnTone({
        dest: out,
        type: 'sawtooth',
        f0: f * 0.985,
        f1: f * 0.96,
        duration: 1.75,
        attack: 0.18,
        gain: 0.095 * vol,
        filterType: 'bandpass',
        filterF0: f * 2.1,
        filterF1: f * 1.5,
        filterQ: 2.2,
      });
    }
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 1.65,
      attack: 0.14,
      gain: 0.12 * vol,
      filterType: 'bandpass',
      filterF0: 1850,
      filterF1: 1100,
      filterQ: 1.8,
    });
  }

  private sfxRaggedBreathing(vol: number): void {
    const out = this.createBusTap(this.dialogueOut, 0, 0.25, 0.45);
    // Faint trembling inhale + ragged dusty exhale beneath collapsed almirah
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.0,
      duration: 0.42,
      attack: 0.16,
      gain: 0.14 * vol,
      filterType: 'bandpass',
      filterF0: 780,
      filterF1: 1180,
      filterQ: 3.4,
    });
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.56,
      duration: 0.62,
      attack: 0.12,
      gain: 0.16 * vol,
      filterType: 'bandpass',
      filterF0: 1050,
      filterF1: 640,
      filterQ: 3.0,
    });
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 1.38,
      duration: 0.36,
      attack: 0.14,
      gain: 0.12 * vol,
      filterType: 'bandpass',
      filterF0: 840,
      filterF1: 1220,
      filterQ: 3.6,
    });
  }

  private sfxDialogueBlip(vol: number, speaker: SpeakerVoiceId): void {
    const profile = SPEAKER_PROFILES[speaker] ?? SPEAKER_PROFILES.kreepa;
    const f = profile.freq * this.rng.jitter(0.08);
    this.spawnTone({
      dest: this.dialogueOut,
      type: profile.type,
      f0: f,
      f1: f * 0.92,
      duration: profile.dur,
      attack: 0.005,
      gain: profile.gain * vol,
      filterType: 'lowpass',
      filterF0: profile.filterHz,
    });
  }

  private sfxCodexUnlock(vol: number): void {
    const out = this.createBusTap(this.uiOut, 0, 0.35, 0);
    // Classified dark-brass dossier reveal chord (D4 - A4 - E5)
    const notes = [293.66, 440.0, 659.25];
    notes.forEach((f, idx) => {
      this.spawnTone({
        dest: out,
        type: 'triangle',
        f0: f,
        startOffset: idx * 0.075,
        duration: 0.65,
        attack: 0.012,
        gain: 0.13 * vol,
        filterType: 'lowpass',
        filterF0: 2100,
      });
    });
  }

  // ---------------------------------------------------------------------------
  // GAS RIG & TRAVERSAL SFX IMPLEMENTATIONS
  // ---------------------------------------------------------------------------

  private sfxGrappleFire(vol: number, pitch: number, pan: number): void {
    const out = this.createBusTap(this.sfxOut, pan, 0.12, 0.1);
    // Pneumatic launcher pop
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.055,
      attack: 0.002,
      gain: 0.28 * vol,
      filterType: 'bandpass',
      filterF0: 2800 * pitch,
      filterF1: 1200,
      filterQ: 1.6,
    });
    // High-speed braided steel anchor zip
    this.spawnTone({
      dest: out,
      type: 'sawtooth',
      f0: 1720 * pitch,
      f1: 420 * pitch,
      duration: 0.095,
      attack: 0.002,
      gain: 0.16 * vol,
      filterType: 'bandpass',
      filterF0: 2200 * pitch,
      filterF1: 850 * pitch,
      filterQ: 1.8,
    });
    // Mechanical spring release snap
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 540 * pitch,
      f1: 180 * pitch,
      duration: 0.05,
      attack: 0.0015,
      gain: 0.2 * vol,
    });
  }

  private sfxGrappleLatch(vol: number, pitch: number, onTitan: boolean, pan: number): void {
    const out = this.createBusTap(this.sfxOut, pan, 0.18, 0.15);
    // Hardened anchor steel bite clack
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: (onTitan ? 1950 : 2720) * pitch,
      f1: (onTitan ? 640 : 940) * pitch,
      duration: 0.085,
      attack: 0.0015,
      gain: 0.22 * vol,
    });
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: (onTitan ? 240 : 320) * pitch,
      f1: 95,
      duration: 0.075,
      attack: 0.002,
      gain: (onTitan ? 0.34 : 0.22) * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.055,
      attack: 0.0015,
      gain: 0.2 * vol,
      filterType: 'highpass',
      filterF0: onTitan ? 1400 : 2800,
    });
  }

  private sfxGrappleRelease(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.06, 0);
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 980 * pitch,
      f1: 1620 * pitch,
      duration: 0.055,
      attack: 0.002,
      gain: 0.1 * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.05,
      attack: 0.002,
      gain: 0.1 * vol,
      filterType: 'bandpass',
      filterF0: 2400,
      filterQ: 2.2,
    });
  }

  private sfxGrappleReelBurst(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.08, 0);
    this.spawnTone({
      dest: out,
      type: 'sawtooth',
      f0: 240 * pitch,
      f1: 420 * pitch,
      duration: 0.14,
      attack: 0.01,
      gain: 0.1 * vol,
      filterType: 'bandpass',
      filterF0: 1500,
      filterF1: 2400,
      filterQ: 3.0,
    });
  }

  private sfxGasBoost(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.22, 0.1);
    // Pressurized brass valve punch
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 165 * pitch,
      f1: 58,
      duration: 0.18,
      attack: 0.003,
      gain: 0.34 * vol,
    });
    // High-pressure white-hot steam roar
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.34,
      attack: 0.006,
      gain: 0.34 * vol,
      filterType: 'bandpass',
      filterF0: 3200 * pitch,
      filterF1: 1450,
      filterQ: 1.1,
    });
    // Thruster bass ignition rush
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: 0.28,
      attack: 0.005,
      gain: 0.32 * vol,
      filterType: 'lowpass',
      filterF0: 380,
      filterF1: 140,
    });
  }

  private sfxWallKick(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.15, 0.1);
    // Stone boot launch impact
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 155 * pitch,
      f1: 52,
      duration: 0.12,
      attack: 0.002,
      gain: 0.34 * vol,
    });
    // Grit scrape + mini gas kick
    this.spawnNoise({
      dest: out,
      color: 'pink',
      duration: 0.14,
      attack: 0.003,
      gain: 0.24 * vol,
      filterType: 'bandpass',
      filterF0: 1550 * pitch,
      filterF1: 680,
      filterQ: 1.2,
    });
  }

  private sfxLandingImpact(vol: number, pitch: number, intensity: number, skid: boolean): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.18, 0.15);
    const amp = Math.max(0.25, Math.min(1.2, intensity)) * vol;
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 118 * pitch,
      f1: 34,
      duration: 0.18,
      attack: 0.003,
      gain: 0.42 * amp,
    });
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: 0.2,
      attack: 0.004,
      gain: 0.32 * amp,
      filterType: 'lowpass',
      filterF0: 420,
      filterF1: 120,
    });
    if (skid) {
      this.spawnNoise({
        dest: out,
        color: 'pink',
        startOffset: 0.02,
        duration: 0.28,
        attack: 0.015,
        gain: 0.24 * amp,
        filterType: 'bandpass',
        filterF0: 1450 * pitch,
        filterF1: 540,
        filterQ: 1.5,
      });
    }
  }

  private sfxRingPass(vol: number, ringIndex: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.4, 0);
    // Ascending D-major/Dorian harmonic chime steps across the 5 training rings
    const scaleSemis = [0, 2, 4, 7, 12, 14, 16];
    const semi = scaleSemis[Math.max(0, ringIndex) % scaleSemis.length];
    const baseFreq = 587.33 * Math.pow(2, semi / 12); // D5 upwards

    // Aerodynamic gate whoosh
    this.spawnNoise({
      dest: out,
      color: 'pink',
      duration: 0.22,
      attack: 0.02,
      gain: 0.18 * vol,
      filterType: 'bandpass',
      filterF0: 950,
      filterF1: 2600,
      filterQ: 2.0,
    });
    // Resonant brass/bell confirmation pair
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: baseFreq,
      duration: 0.42,
      attack: 0.005,
      gain: 0.18 * vol,
    });
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: baseFreq * 1.5,
      startOffset: 0.045,
      duration: 0.48,
      attack: 0.006,
      gain: 0.12 * vol,
    });
  }

  private sfxGasResupply(vol: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.25, 0.15);
    // Brass canister clamp + compressed refill hiss
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 360,
      f1: 140,
      duration: 0.08,
      attack: 0.002,
      gain: 0.24 * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'white',
      startOffset: 0.04,
      duration: 0.42,
      attack: 0.03,
      gain: 0.2 * vol,
      filterType: 'bandpass',
      filterF0: 1400,
      filterF1: 3600,
      filterQ: 2.0,
    });
    // Warm D-major resupply chime
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((f, idx) => {
      this.spawnTone({
        dest: out,
        type: 'triangle',
        f0: f,
        startOffset: 0.06 + idx * 0.055,
        duration: 0.28,
        attack: 0.005,
        gain: 0.12 * vol,
      });
    });
  }

  // ---------------------------------------------------------------------------
  // COMBAT, TITANS, AHIL & UI SFX IMPLEMENTATIONS
  // ---------------------------------------------------------------------------

  private sfxBladeSlash(vol: number, pitch: number, isSpin: boolean, spell?: SpellCutTone): void {
    const out = this.createBusTap(this.sfxOut, 0, isSpin || spell ? 0.3 : 0.12, 0.15);
    const dur = isSpin ? 0.28 : 0.17;

    // Razor steel aerodynamic whoosh
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: dur,
      attack: 0.003,
      gain: (isSpin ? 0.36 : 0.26) * vol,
      filterType: 'bandpass',
      filterF0: (isSpin ? 3400 : 2500) * pitch,
      filterF1: 580,
      filterQ: isSpin ? 2.2 : 1.5,
    });
    // Tempered steel harmonic gleam
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: (isSpin ? 2150 : 1620) * pitch,
      f1: (isSpin ? 940 : 740) * pitch,
      duration: dur * 0.85,
      attack: 0.003,
      gain: 0.13 * vol,
    });

    if (isSpin || spell) {
      // Twin-blade second swirling offset arc
      this.spawnNoise({
        dest: out,
        color: 'pink',
        startOffset: 0.055,
        duration: 0.22,
        attack: 0.008,
        gain: 0.28 * vol,
        filterType: 'bandpass',
        filterF0: 2900 * pitch,
        filterF1: 760,
        filterQ: 2.6,
      });
      // Distinct Blade Art harmonic signature
      const spellFreq =
        spell === 'crimson_arc' ? 587.33 : spell === 'ash_blink' ? 880.0 : 739.99;
      this.spawnTone({
        dest: out,
        type: 'triangle',
        f0: spellFreq * pitch,
        f1: spellFreq * 1.45 * pitch,
        startOffset: 0.02,
        duration: 0.24,
        attack: 0.005,
        gain: 0.14 * vol,
      });
      // Air-vortex kinetic punch
      this.spawnTone({
        dest: out,
        type: 'sine',
        f0: 155 * pitch,
        f1: 48,
        duration: 0.18,
        attack: 0.004,
        gain: 0.24 * vol,
      });
    }
  }

  private sfxBladeHit(vol: number, pitch: number, devastating: boolean): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.22, 0.2);
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: (devastating ? 210 : 165) * pitch,
      f1: 42,
      duration: devastating ? 0.24 : 0.16,
      attack: 0.002,
      gain: (devastating ? 0.46 : 0.34) * vol,
    });
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.11,
      attack: 0.002,
      gain: 0.28 * vol,
      filterType: 'bandpass',
      filterF0: 2400 * pitch,
      filterF1: 880,
      filterQ: 1.4,
    });
  }

  /**
   * Signature Gold-Ring Nape Sever: visceral steel cut + kinetic sub-punch +
   * heroic golden resonant steel harmonic chord + arterial steam hiss!
   */
  private sfxGoldRingSever(vol: number, pitch: number, devastating: boolean): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.52, 0.2);

    // 1. Razor steel flash transient
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.15,
      attack: 0.0015,
      gain: 0.42 * vol,
      filterType: 'bandpass',
      filterF0: 4200 * pitch,
      filterF1: 1100,
      filterQ: 2.0,
    });

    // 2. Massive visceral sub-bass kinetic impact punch
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: (devastating ? 235 : 185) * pitch,
      f1: 32,
      duration: 0.34,
      attack: 0.002,
      gain: (devastating ? 0.62 : 0.46) * vol,
    });

    // 3. Heroic golden steel chime chord (D5 - A5 - D6 - F#6)
    const chord = devastating ? [587.33, 880.0, 1174.66, 1479.98] : [587.33, 880.0, 1174.66];
    chord.forEach((f, idx) => {
      this.spawnTone({
        dest: out,
        type: idx === 0 ? 'triangle' : 'sine',
        f0: f * pitch,
        f1: f * 0.996 * pitch,
        startOffset: 0.015 + idx * 0.028,
        duration: 0.48 + idx * 0.08,
        attack: 0.004,
        gain: (0.145 - idx * 0.018) * vol,
      });
    });

    // 4. High-pressure titan nape steam burst tail
    this.spawnNoise({
      dest: out,
      color: 'white',
      startOffset: 0.045,
      duration: 0.62,
      attack: 0.02,
      gain: 0.28 * vol,
      filterType: 'highpass',
      filterF0: 1550,
    });
  }

  private sfxBladeReload(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.15, 0.25);
    // 1. Eject worn steel blades
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.055,
      attack: 0.002,
      gain: 0.2 * vol,
      filterType: 'highpass',
      filterF0: 2900,
    });
    // 2. Mechanical holster latch + fresh blade slide SHING!
    const stages = [
      { delay: 0.0, f0: 1120, f1: 1450, dur: 0.075 },
      { delay: 0.068, f0: 1840, f1: 2320, dur: 0.095 },
      { delay: 0.135, f0: 2560, f1: 3180, dur: 0.14 },
    ];
    for (const s of stages) {
      this.spawnTone({
        dest: out,
        type: 'triangle',
        f0: s.f0 * pitch,
        f1: s.f1 * pitch,
        startOffset: s.delay,
        duration: s.dur,
        attack: 0.002,
        gain: 0.14 * vol,
      });
    }
  }

  private sfxTitanRoar(vol: number, pitch: number, isBoss: boolean): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.65, 0.1);
    const dur = isBoss ? 1.45 : 0.85;
    const base = (isBoss ? 62 : 94) * pitch;

    // Dual detuned vocal-chord saw/square growl through sweeping throat formant
    this.spawnTone({
      dest: out,
      type: 'sawtooth',
      f0: base * 1.42,
      f1: base * 0.68,
      duration: dur,
      attack: 0.09,
      gain: (isBoss ? 0.34 : 0.24) * vol,
      filterType: 'bandpass',
      filterF0: isBoss ? 540 : 760,
      filterF1: isBoss ? 175 : 260,
      filterQ: 2.2,
    });
    this.spawnTone({
      dest: out,
      type: 'square',
      f0: base * 1.01,
      f1: base * 0.52,
      duration: dur * 0.95,
      attack: 0.11,
      gain: (isBoss ? 0.24 : 0.16) * vol,
      filterType: 'lowpass',
      filterF0: isBoss ? 440 : 620,
      filterF1: 150,
    });
    // Sub-chest vibration
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: base * 0.75,
      f1: 28,
      duration: dur,
      attack: 0.08,
      gain: (isBoss ? 0.36 : 0.22) * vol,
    });
    // Breathy guttural roar grit
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.04,
      duration: dur * 0.92,
      attack: 0.12,
      gain: (isBoss ? 0.3 : 0.2) * vol,
      filterType: 'bandpass',
      filterF0: isBoss ? 680 : 980,
      filterF1: 240,
      filterQ: 1.6,
    });
  }

  private sfxTitanTelegraph(vol: number, pitch: number, isBoss: boolean): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.35, 0);
    // Low ominous tension rise warning of impending lunge/slam/sweep
    this.spawnTone({
      dest: out,
      type: 'sawtooth',
      f0: (isBoss ? 72 : 105) * pitch,
      f1: (isBoss ? 148 : 210) * pitch,
      duration: 0.42,
      attack: 0.22,
      gain: 0.18 * vol,
      filterType: 'lowpass',
      filterF0: 320,
      filterF1: 920,
    });
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: 0.4,
      attack: 0.18,
      gain: 0.22 * vol,
      filterType: 'lowpass',
      filterF0: 190,
      filterF1: 420,
    });
  }

  private sfxTitanStomp(vol: number, pitch: number, isBoss: boolean): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.62, 0.15);
    const scale = isBoss ? 1.2 : 0.95;
    // Devastating shockwave sub drop
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: (isBoss ? 92 : 114) * pitch,
      f1: 22,
      duration: 0.72,
      attack: 0.003,
      gain: 0.64 * scale * vol,
    });
    // Shattering stone crack
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.16,
      attack: 0.002,
      gain: 0.38 * scale * vol,
      filterType: 'bandpass',
      filterF0: 1850,
      filterF1: 480,
      filterQ: 1.0,
    });
    // Rolling earth shockwave
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: 0.95,
      attack: 0.006,
      gain: 0.56 * scale * vol,
      filterType: 'lowpass',
      filterF0: 440,
      filterF1: 68,
    });
  }

  private sfxTitanDissolveSteam(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.55, 0);
    // Billowing superheated evaporation column
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 1.55,
      attack: 0.08,
      gain: 0.32 * vol,
      filterType: 'bandpass',
      filterF0: 2400 * pitch,
      filterF1: 920,
      filterQ: 0.9,
    });
    this.spawnNoise({
      dest: out,
      color: 'pink',
      startOffset: 0.06,
      duration: 1.7,
      attack: 0.16,
      gain: 0.24 * vol,
      filterType: 'lowpass',
      filterF0: 1200,
      filterF1: 280,
    });
    // Ethereal fading ember resonance
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 293.66 * pitch,
      f1: 146.83 * pitch,
      duration: 1.2,
      attack: 0.12,
      gain: 0.08 * vol,
    });
  }

  private sfxPlayerHurt(vol: number, pitch: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.2, 0.25);
    this.spawnTone({
      dest: out,
      type: 'sawtooth',
      f0: 155 * pitch,
      f1: 38,
      duration: 0.28,
      attack: 0.003,
      gain: 0.42 * vol,
      filterType: 'lowpass',
      filterF0: 620,
      filterF1: 140,
    });
    this.spawnNoise({
      dest: out,
      color: 'pink',
      duration: 0.14,
      attack: 0.002,
      gain: 0.32 * vol,
      filterType: 'lowpass',
      filterF0: 1400,
      filterF1: 320,
    });
    // Subtle ringing stun ear ping
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 1980 * pitch,
      f1: 1740 * pitch,
      startOffset: 0.02,
      duration: 0.32,
      attack: 0.015,
      gain: 0.065 * vol,
    });
  }

  private sfxColossusAwaken(vol: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.8, 0);
    // Monolithic dread horn (D1 + A1 + Eb2 dark brass cluster)
    const freqs = [36.71, 55.0, 77.78, 110.0];
    for (const f of freqs) {
      this.spawnTone({
        dest: out,
        type: 'sawtooth',
        f0: f * 0.97,
        f1: f,
        duration: 2.2,
        attack: 0.35,
        gain: 0.16 * vol,
        filterType: 'lowpass',
        filterF0: 240,
        filterF1: 720,
      });
    }
    // Grinding volcanic carapace plates + subterranean rumble
    this.spawnNoise({
      dest: out,
      color: 'brown',
      duration: 2.3,
      attack: 0.2,
      gain: 0.48 * vol,
      filterType: 'lowpass',
      filterF0: 280,
      filterF1: 85,
    });
    // Boss roar layered on top at 0.32s
    this.spawnNoise({
      dest: out,
      color: 'white',
      startOffset: 0.35,
      duration: 1.5,
      attack: 0.12,
      gain: 0.24 * vol,
      filterType: 'bandpass',
      filterF0: 1850,
      filterF1: 620,
      filterQ: 1.4,
    });
  }

  private sfxSabotageZap(vol: number, pitch: number, isAlarm: boolean): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.3, 0.2);
    if (isAlarm) {
      // Two-pulse urgent industrial brass valve klaxon
      for (const offset of [0, 0.17]) {
        this.spawnTone({
          dest: out,
          type: 'sawtooth',
          f0: 660 * pitch,
          f1: 520 * pitch,
          startOffset: offset,
          duration: 0.13,
          attack: 0.008,
          gain: 0.18 * vol,
          filterType: 'bandpass',
          filterF0: 1350,
          filterQ: 2.4,
        });
      }
    }
    // High-voltage / flint sabotage spark snap
    this.spawnNoise({
      dest: out,
      color: 'white',
      duration: 0.09,
      attack: 0.0015,
      gain: 0.34 * vol,
      filterType: 'highpass',
      filterF0: 2400,
    });
    this.spawnTone({
      dest: out,
      type: 'sawtooth',
      f0: 1480 * pitch,
      f1: 310 * pitch,
      duration: 0.14,
      attack: 0.002,
      gain: 0.18 * vol,
      filterType: 'bandpass',
      filterF0: 2100,
      filterQ: 3.5,
    });
    // Pressurized gas pipe rupture hiss eruption
    this.spawnNoise({
      dest: out,
      color: 'white',
      startOffset: 0.05,
      duration: 0.65,
      attack: 0.02,
      gain: 0.28 * vol,
      filterType: 'bandpass',
      filterF0: 3200,
      filterF1: 1200,
      filterQ: 1.4,
    });
  }

  private sfxUiHover(vol: number): void {
    this.spawnTone({
      dest: this.uiOut,
      type: 'triangle',
      f0: 1280 * this.rng.jitter(0.03),
      f1: 980,
      duration: 0.038,
      attack: 0.003,
      gain: 0.08 * vol,
      filterType: 'lowpass',
      filterF0: 2200,
    });
  }

  private sfxUiClick(vol: number, tone: 'confirm' | 'cancel' | 'steel'): void {
    const out = this.uiOut;
    if (tone === 'cancel') {
      this.spawnTone({
        dest: out,
        type: 'triangle',
        f0: 420,
        f1: 240,
        duration: 0.085,
        attack: 0.003,
        gain: 0.16 * vol,
      });
      this.spawnNoise({
        dest: out,
        color: 'pink',
        duration: 0.04,
        attack: 0.002,
        gain: 0.09 * vol,
        filterType: 'bandpass',
        filterF0: 1100,
        filterQ: 1.5,
      });
      return;
    }

    if (tone === 'steel') {
      this.spawnTone({
        dest: out,
        type: 'triangle',
        f0: 1480,
        f1: 2210,
        duration: 0.09,
        attack: 0.002,
        gain: 0.14 * vol,
      });
      this.spawnNoise({
        dest: out,
        color: 'white',
        duration: 0.045,
        attack: 0.002,
        gain: 0.12 * vol,
        filterType: 'highpass',
        filterF0: 2800,
      });
      return;
    }

    // Riveted brass latch confirm click
    this.spawnTone({
      dest: out,
      type: 'triangle',
      f0: 880,
      f1: 587.33,
      duration: 0.065,
      attack: 0.002,
      gain: 0.17 * vol,
    });
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 1174.66,
      startOffset: 0.028,
      duration: 0.11,
      attack: 0.003,
      gain: 0.09 * vol,
    });
  }

  private sfxVictoryFanfare(vol: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.7, 0);
    // Heroic D-major frontier brass & iron bell triumph chord
    const notes = [
      { f: 293.66, delay: 0.0, dur: 1.4, g: 0.17 }, // D4
      { f: 369.99, delay: 0.09, dur: 1.35, g: 0.15 }, // F#4
      { f: 440.0, delay: 0.18, dur: 1.45, g: 0.17 }, // A4
      { f: 587.33, delay: 0.28, dur: 1.65, g: 0.18 }, // D5
      { f: 880.0, delay: 0.42, dur: 1.8, g: 0.13 }, // A5
    ];
    for (const n of notes) {
      this.spawnTone({
        dest: out,
        type: 'sawtooth',
        f0: n.f,
        startOffset: n.delay,
        duration: n.dur,
        attack: 0.045,
        gain: n.g * 0.72 * vol,
        filterType: 'lowpass',
        filterF0: 1850,
        filterF1: 920,
      });
      this.spawnTone({
        dest: out,
        type: 'triangle',
        f0: n.f,
        startOffset: n.delay,
        duration: n.dur * 0.9,
        attack: 0.012,
        gain: n.g * 0.65 * vol,
      });
    }
    // Deep triumph taiko strike
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 110,
      f1: 36.71,
      duration: 0.75,
      attack: 0.005,
      gain: 0.44 * vol,
    });
  }

  private sfxDefeatSting(vol: number): void {
    const out = this.createBusTap(this.sfxOut, 0, 0.75, 0);
    // Somber descending D-minor low brass & tolling iron bell
    const notes = [
      { f: 293.66, delay: 0.0, dur: 0.65 }, // D4
      { f: 261.63, delay: 0.22, dur: 0.65 }, // C4
      { f: 233.08, delay: 0.46, dur: 0.75 }, // Bb3
      { f: 146.83, delay: 0.74, dur: 1.55 }, // D3
    ];
    for (const n of notes) {
      this.spawnTone({
        dest: out,
        type: 'sawtooth',
        f0: n.f,
        f1: n.f * 0.99,
        startOffset: n.delay,
        duration: n.dur,
        attack: 0.035,
        gain: 0.16 * vol,
        filterType: 'lowpass',
        filterF0: 640,
        filterF1: 280,
      });
    }
    // Heavy dull iron bell toll on resolution
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 146.83,
      startOffset: 0.74,
      duration: 1.9,
      attack: 0.01,
      gain: 0.24 * vol,
    });
    this.spawnTone({
      dest: out,
      type: 'sine',
      f0: 350.0, // inharmonic iron overtone
      startOffset: 0.74,
      duration: 1.1,
      attack: 0.008,
      gain: 0.075 * vol,
    });
  }
}
