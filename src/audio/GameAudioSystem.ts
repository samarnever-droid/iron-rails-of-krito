/**
 * AAA 6-Bus Procedural Web Audio Engine & EventBus Bridge
 * for IRON RAILS OF KRITO — Ashen Vow: Act I.
 *
 * Architecture:
 * - 6 independent mix buses: `master`, `music`, `ambience`, `sfx`, `ui`, `dialogue`
 *   (with `voice` aliased to `dialogue` per ARCHITECTURE.md Section 7.1).
 * - Master DynamicsCompressorNode + 2x-oversampled tanh soft-clipper so simultaneous
 *   railway cannon barrages, titan stomps, steam jets, and orchestral war drums punch
 *   loudly and cleanly with ZERO distortion or digital clipping.
 * - Bulletproof autoplay-policy unlock (pointerdown/keydown/touchstart + Safari
 *   1-sample silent wake), pending mood/ambience replay upon unlock (ZERO silence),
 *   visibilitychange auto-suspend/resume, instant `M` mute toggle, hitstop ducking,
 *   dialogue music ducking, deterministic SeededRng integration, and full EventBus
 *   auto-wiring with clean `dispose()`.
 */

import type { ControlSettings, SpeakerId } from '../game/types';
import {
  EventBus,
  type AmbiencePreset,
  type GameEventMap,
  type MusicMood,
} from '../core/EventBus';
import { getNamedRng } from '../core/SeededRng';
import {
  AdaptiveMusicSynth,
  type CanonicalMusicMood,
  type DynamicMusicTelemetry,
  type MusicMoodInput,
  normalizeMusicMood,
} from './AdaptiveMusicSynth';
import {
  AmbienceSynth,
  type AmbiencePresetInput,
  type CanonicalAmbiencePreset,
  normalizeAmbiencePreset,
} from './AmbienceSynth';
import {
  AudioRng,
  SfxSynth,
  type SfxId,
  type SfxPlayOptions,
  type SharedAudioBuffers,
  type SpeakerVoiceId,
  type VfxAudioCue,
  createSharedAudioBuffers,
  rampGain,
  smoothParam,
} from './SfxSynth';

export type AudioBusName =
  | 'master'
  | 'music'
  | 'ambience'
  | 'sfx'
  | 'ui'
  | 'dialogue'
  | 'voice';

export type CanonicalAudioBus = 'master' | 'music' | 'ambience' | 'sfx' | 'ui' | 'dialogue';

export interface GameAudioOptions {
  /** Optional EventBus to auto-wire immediately upon construction */
  eventBus?: EventBus<GameEventMap>;
  /** Initial deterministic PRNG seed */
  seed?: number;
  /** Enable built-in `M` keyboard mute toggle (default: true; ignores input fields & defaultPrevented) */
  enableMuteHotkey?: boolean;
  /** Initial control settings (masterVolume, musicVolume, sfxVolume) */
  controls?: Partial<ControlSettings>;
}

const DEFAULT_BUS_BASE_GAIN: Record<CanonicalAudioBus, number> = {
  master: 0.88,
  music: 0.48,
  ambience: 0.55,
  sfx: 0.9,
  ui: 0.65,
  dialogue: 0.85,
};

const VALID_SFX_IDS = new Set<string>([
  'knife_hide',
  'knife_tuck',
  'plate_shatter',
  'tremor_rumble',
  'tremor_boom',
  'wood_splinter',
  'beam_crash',
  'almirah_crash',
  'almirah_slam',
  'titan_footstep',
  'train_brake_screech',
  'cannon_charge',
  'railway_cannon_charge',
  'railway_cannon_fire',
  'cannon_boom',
  'cannon_impact',
  'chains_clink',
  'chains_rattle',
  'knife_strike',
  'knife_strike_qte',
  'rifle_cock',
  'gloved_shove',
  'cloth_check_empty',
  'steel_door_slam',
  'train_whistle',
  'ragged_breathing',
  'dialogue_blip',
  'codex_unlock',
  'grapple_fire',
  'hook_fire',
  'grapple_latch',
  'hook_latch',
  'grapple_release',
  'grapple_reel',
  'cable_reel_loop',
  'gas_boost',
  'gas_boost_burst',
  'wall_kick',
  'landing_impact',
  'landing_skid',
  'ring_pass',
  'ring_chime',
  'gas_resupply',
  'blade_slash',
  'blade_spin_cleave',
  'gold_ring_sever',
  'nape_sever_perfect',
  'blade_hit',
  'blade_reload',
  'titan_roar',
  'titan_telegraph',
  'titan_stomp',
  'titan_slam',
  'titan_dissolve_steam',
  'player_hurt',
  'colossus_awaken',
  'sabotage_zap',
  'sabotage_alarm',
  'ui_hover',
  'ui_click',
  'ui_confirm',
  'ui_cancel',
  'ui_steel',
  'victory_fanfare',
  'defeat_sting',
]);

function normalizeBusName(bus: AudioBusName): CanonicalAudioBus {
  return bus === 'voice' ? 'dialogue' : bus;
}

/**
 * Generates a smooth soft-clipper WaveShaper curve (`tanh` ceiling)
 * so extreme peak transients saturate warmly instead of hard-clipping.
 */
function createSoftClipCurve(samples = 1025, drive = 1.18): Float32Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const norm = 1 / Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive) * norm * 0.96;
  }
  return curve;
}

export class GameAudioSystem {
  private ctx: AudioContext | null = null;
  private buffers: SharedAudioBuffers | null = null;
  private readonly rng: AudioRng;

  // 6-bus mixer nodes
  private buses: Record<CanonicalAudioBus, GainNode> | null = null;
  private muteGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private softClipper: WaveShaperNode | null = null;

  // Sub-synthesizers
  private sfxSynth: SfxSynth | null = null;
  private ambienceSynth: AmbienceSynth | null = null;
  private musicSynth: AdaptiveMusicSynth | null = null;

  // User-configured per-bus volume multipliers [0..1]
  private readonly busVolumes: Record<CanonicalAudioBus, number> = {
    master: 1.0,
    music: 1.0,
    ambience: 1.0,
    sfx: 1.0,
    ui: 1.0,
    dialogue: 1.0,
  };

  private muted = false;
  private paused = false;
  private unlocked = false;
  private disposed = false;
  private readonly enableMuteHotkey: boolean;

  // Queued state before first user gesture unlocks AudioContext (guarantees ZERO silence!)
  private desiredMood: CanonicalMusicMood = 'silent';
  private desiredMoodFadeSec = 1.4;
  private desiredAmbience: CanonicalAmbiencePreset = 'none';
  private desiredAmbienceIntensity = 1.0;
  private desiredAmbienceFadeSec = 1.3;
  private desiredDialogueDuck = false;
  private lastDialogueLineId: string | null = null;

  // Timers & listener cleanup
  private hitstopTimer: number | null = null;
  private readonly pendingLatchTimers = new Set<number>();
  private readonly eventUnsubs: Array<() => void> = [];
  private readonly muteListeners = new Set<(muted: boolean) => void>();

  // Bound DOM listeners
  private readonly onGestureUnlock: () => void;
  private readonly onKeyDown: (e: KeyboardEvent) => void;
  private readonly onVisibilityChange: () => void;

  constructor(options: GameAudioOptions = {}) {
    const coreRng = getNamedRng('audio');
    const initialSeed = options.seed ?? coreRng.getSeed() ?? 133742;
    this.rng = new AudioRng(initialSeed);
    this.enableMuteHotkey = options.enableMuteHotkey ?? true;

    if (options.controls) {
      this.applyControlSettings(options.controls);
    }

    this.onGestureUnlock = () => {
      void this.unlock();
    };
    this.onKeyDown = (e: KeyboardEvent) => {
      // Unlock audio on any keypress
      void this.unlock();

      if (!this.enableMuteHotkey || this.disposed) return;
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'KeyM' || e.key === 'm' || e.key === 'M') {
        this.toggleMute();
      }
    };
    this.onVisibilityChange = () => {
      this.handleVisibilityChange();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onGestureUnlock, { capture: true, passive: true });
      window.addEventListener('touchstart', this.onGestureUnlock, { capture: true, passive: true });
      window.addEventListener('keydown', this.onKeyDown, { capture: false });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }

    if (options.eventBus) {
      this.bindEventBus(options.eventBus);
    }
  }

  // ---------------------------------------------------------------------------
  // Lifecycle, Unlock & Visibility Handling
  // ---------------------------------------------------------------------------

  /**
   * Unlocks or creates the Web Audio context from a user gesture and
   * immediately kicks off any queued mood or ambience preset.
   */
  public async unlock(): Promise<boolean> {
    if (this.disposed) return false;
    if (typeof window === 'undefined') return false;

    try {
      if (!this.ctx) {
        this.initAudioGraph();
      }
      if (!this.ctx) return false;

      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }

      if (!this.unlocked && this.ctx.state === 'running') {
        this.unlocked = true;
        // 1-sample silent buffer pulse for iOS/WebKit Safari audio unlock reliability
        try {
          const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
          const src = this.ctx.createBufferSource();
          src.buffer = silent;
          src.connect(this.ctx.destination);
          src.start(0);
        } catch {
          // Non-fatal
        }

        // Start any queued music mood & ambience immediately so ZERO silence ever occurs
        this.syncQueuedPlayback();

        // Remove pointer/touch unlock listeners once unlocked (keep keydown only if hotkey active)
        window.removeEventListener('pointerdown', this.onGestureUnlock, { capture: true });
        window.removeEventListener('touchstart', this.onGestureUnlock, { capture: true });
      }
      return this.ctx.state === 'running';
    } catch {
      // Gracefully ignore restricted headless Web Audio environments
      return false;
    }
  }

  public isUnlocked(): boolean {
    return this.unlocked && this.ctx?.state === 'running';
  }

  public setSeed(seed: number): void {
    this.rng.setSeed(seed);
  }

  private initAudioGraph(): void {
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return;

    const ctx = new AudioCtxCtor();
    this.ctx = ctx;

    // Master dynamics safety chain: masterGain -> muteGain -> compressor -> softClipper -> destination
    const masterGain = ctx.createGain();
    masterGain.gain.value = DEFAULT_BUS_BASE_GAIN.master * this.busVolumes.master;

    const muteGain = ctx.createGain();
    muteGain.gain.value = this.muted ? 0 : 1;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -11;
    compressor.knee.value = 14;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.18;

    const clipper = ctx.createWaveShaper();
    clipper.curve = createSoftClipCurve(1025, 1.18);
    clipper.oversample = '2x';

    masterGain.connect(muteGain);
    muteGain.connect(compressor);
    compressor.connect(clipper);
    clipper.connect(ctx.destination);

    // 5 sub-buses feeding masterGain
    const music = ctx.createGain();
    music.gain.value = DEFAULT_BUS_BASE_GAIN.music * this.busVolumes.music;
    music.connect(masterGain);

    const ambience = ctx.createGain();
    ambience.gain.value = DEFAULT_BUS_BASE_GAIN.ambience * this.busVolumes.ambience;
    ambience.connect(masterGain);

    const sfx = ctx.createGain();
    sfx.gain.value = DEFAULT_BUS_BASE_GAIN.sfx * this.busVolumes.sfx;
    sfx.connect(masterGain);

    const ui = ctx.createGain();
    ui.gain.value = DEFAULT_BUS_BASE_GAIN.ui * this.busVolumes.ui;
    ui.connect(masterGain);

    const dialogue = ctx.createGain();
    dialogue.gain.value = DEFAULT_BUS_BASE_GAIN.dialogue * this.busVolumes.dialogue;
    dialogue.connect(masterGain);

    this.buses = { master: masterGain, music, ambience, sfx, ui, dialogue };
    this.muteGain = muteGain;
    this.masterCompressor = compressor;
    this.softClipper = clipper;

    // Generate shared seamless noise & stereo reverb impulse buffers once
    this.buffers = createSharedAudioBuffers(ctx, this.rng);

    this.sfxSynth = new SfxSynth(ctx, { sfx, ui, dialogue }, this.buffers, this.rng);
    this.ambienceSynth = new AmbienceSynth(ctx, ambience, this.buffers, this.rng);
    this.musicSynth = new AdaptiveMusicSynth(ctx, music, this.buffers, this.rng);

    if (this.paused) {
      this.ambienceSynth.setPaused(true);
      this.musicSynth.setPaused(true);
    }
  }

  private syncQueuedPlayback(): void {
    if (!this.ctx || this.disposed) return;
    if (this.musicSynth) {
      this.musicSynth.setDialogueDuck(this.desiredDialogueDuck);
      if (this.desiredMood !== 'silent') {
        this.musicSynth.setMood(this.desiredMood, this.desiredMoodFadeSec);
      }
    }
    if (this.ambienceSynth && this.desiredAmbience !== 'none') {
      this.ambienceSynth.setPreset(
        this.desiredAmbience,
        this.desiredAmbienceIntensity,
        this.desiredAmbienceFadeSec,
      );
    }
  }

  private handleVisibilityChange(): void {
    if (!this.ctx || this.disposed) return;
    if (typeof document === 'undefined') return;

    if (document.hidden) {
      this.sfxSynth?.silenceContinuous();
      if (this.muteGain) {
        rampGain(this.muteGain.gain, 0, this.ctx.currentTime, 0.08);
      }
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else {
      if (this.ctx.state === 'suspended' && this.unlocked) {
        void this.ctx
          .resume()
          .then(() => {
            if (this.muteGain && this.ctx && !this.disposed) {
              rampGain(this.muteGain.gain, this.muted ? 0 : 1, this.ctx.currentTime, 0.14);
            }
          })
          .catch(() => {});
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Volume, Mute & Settings Controls
  // ---------------------------------------------------------------------------

  public setBusVolume(bus: AudioBusName, volume: number): void {
    const key = normalizeBusName(bus);
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
    this.busVolumes[key] = clamped;

    if (this.buses && this.ctx) {
      const target = DEFAULT_BUS_BASE_GAIN[key] * clamped;
      smoothParam(this.buses[key].gain, target, this.ctx.currentTime, 0.03);
    }
  }

  public getBusVolume(bus: AudioBusName): number {
    return this.busVolumes[normalizeBusName(bus)];
  }

  /** Apply volume sliders from `ControlSettings` cleanly */
  public applyControlSettings(settings: Partial<ControlSettings>): void {
    if (settings.masterVolume !== undefined) {
      this.setBusVolume('master', settings.masterVolume);
    }
    if (settings.musicVolume !== undefined) {
      this.setBusVolume('music', settings.musicVolume);
    }
    if (settings.sfxVolume !== undefined) {
      this.setBusVolume('sfx', settings.sfxVolume);
      this.setBusVolume('ui', settings.sfxVolume);
      this.setBusVolume('dialogue', settings.sfxVolume);
      // Keep ambience balanced nicely with SFX slider unless explicitly overridden
      this.setBusVolume('ambience', Math.min(1, settings.sfxVolume * 0.95 + 0.05));
    }
  }

  public setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    if (this.muteGain && this.ctx) {
      rampGain(this.muteGain.gain, muted ? 0 : 1, this.ctx.currentTime, 0.045);
    }
    for (const cb of this.muteListeners) {
      cb(muted);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /** Subscribe to mute toggle changes (e.g. for HUD mute icon state) */
  public onMuteChange(listener: (muted: boolean) => void): () => void {
    this.muteListeners.add(listener);
    return () => {
      this.muteListeners.delete(listener);
    };
  }

  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.sfxSynth?.silenceContinuous();
    }
    this.ambienceSynth?.setPaused(paused);
    this.musicSynth?.setPaused(paused);
  }

  // ---------------------------------------------------------------------------
  // Direct High-Level Audio API (Music, Ambience, SFX, Continuous, Hitstop)
  // ---------------------------------------------------------------------------

  public setMusicMood(mood: MusicMoodInput, fadeSec?: number): void {
    const canonical = normalizeMusicMood(mood);
    this.desiredMood = canonical;
    this.desiredMoodFadeSec = fadeSec ?? (canonical === 'stampede_dread' ? 0.5 : 1.5);
    if (this.musicSynth && this.isUnlocked()) {
      this.musicSynth.setMood(canonical, fadeSec);
    }
  }

  public getMusicMood(): CanonicalMusicMood {
    return this.musicSynth?.getMood() ?? this.desiredMood;
  }

  public setMusicIntensity(level: number): void {
    this.musicSynth?.setIntensity(level);
  }

  public updateMusicTelemetry(telemetry: DynamicMusicTelemetry): void {
    this.musicSynth?.updateDynamicState(telemetry);
  }

  public setAmbience(preset: AmbiencePresetInput, intensity = 1.0, fadeSec = 1.3): void {
    const canonical = normalizeAmbiencePreset(preset);
    this.desiredAmbience = canonical;
    this.desiredAmbienceIntensity = intensity;
    this.desiredAmbienceFadeSec = fadeSec;
    if (this.ambienceSynth && this.isUnlocked()) {
      this.ambienceSynth.setPreset(canonical, intensity, fadeSec);
    }
  }

  public getAmbience(): CanonicalAmbiencePreset {
    return this.ambienceSynth?.getPreset() ?? this.desiredAmbience;
  }

  public playSfx(id: SfxId, opts?: SfxPlayOptions): void {
    if (!this.sfxSynth || !this.isUnlocked() || this.disposed) return;
    this.sfxSynth.play(id, opts);
  }

  public playDialogueBlip(speaker: SpeakerId = 'kreepa', volume = 0.75): void {
    this.playSfx('dialogue_blip', { speaker, volume });
  }

  /** Sync discrete VFX timeline beats (`VfxTimeline.ts` `collectCrossedCues`) */
  public playVfxCue(cue: VfxAudioCue): void {
    if (!this.sfxSynth || !this.isUnlocked() || this.disposed) return;
    if (VALID_SFX_IDS.has(cue.id)) {
      this.sfxSynth.playVfxCue(cue);
    }
  }

  /** Real-time continuous modulation for Gas Rig steam jet, wind rush, and winch reel */
  public updateContinuous(gasIntensity: number, speedMs: number, reelIntensity = 0): void {
    if (!this.sfxSynth || !this.isUnlocked() || this.paused || this.disposed) return;
    this.sfxSynth.updateContinuous(gasIntensity, speedMs, reelIntensity);
  }

  public silenceContinuous(): void {
    this.sfxSynth?.silenceContinuous();
  }

  /** Duck music & ambience cleanly during impact hitstop frames */
  public applyHitstop(durationMs: number, timeScale = 0.2): void {
    if (this.disposed || !this.isUnlocked()) return;
    const ms = Math.max(30, Math.min(600, durationMs));
    this.musicSynth?.setHitstopDuck(true);
    this.ambienceSynth?.setDuck(0.55, 0.025);
    this.sfxSynth?.setTimeScale(Math.max(0.45, Math.min(1.0, timeScale)));

    if (this.hitstopTimer !== null) {
      window.clearTimeout(this.hitstopTimer);
    }
    this.hitstopTimer = window.setTimeout(() => {
      this.hitstopTimer = null;
      if (this.disposed) return;
      this.musicSynth?.setHitstopDuck(false);
      this.ambienceSynth?.setDuck(1.0, 0.14);
      this.sfxSynth?.setTimeScale(1.0);
    }, ms);
  }

  // ---------------------------------------------------------------------------
  // Complete EventBus Auto-Wiring
  // ---------------------------------------------------------------------------

  /**
   * Automatically subscribes to all gameplay, story, traversal, combat, cannon,
   * hitstop, and UI events on the shared `EventBus<GameEventMap>`.
   */
  public bindEventBus(bus: EventBus<GameEventMap>): () => void {
    const unsubs: Array<() => void> = [];
    const sub = <K extends keyof GameEventMap>(
      event: K,
      handler: (payload: GameEventMap[K]) => void,
    ) => {
      const u = bus.on(event, handler);
      unsubs.push(u);
      this.eventUnsubs.push(u);
    };

    // 1. Lifecycle, Scene, Music & Ambience
    sub('scene:load', ({ chapterId, envId }) => {
      this.sfxSynth?.silenceContinuous();
      this.sfxSynth?.stopAllOneShots();
      this.lastDialogueLineId = null;

      // Apply sensible scene defaults immediately (StoryDirector can refine anytime)
      if (envId === 'farmhouse') {
        this.setAmbience('farmhouse_hearth', 0.95, 1.0);
        this.setMusicMood('krito_warmth', 1.4);
      } else if (envId === 'canyon_rubble') {
        this.setAmbience('canyon_dusk_ash', 1.0, 1.2);
        this.setMusicMood('rubble_cannons', 1.4);
      } else if (envId === 'armored_train') {
        this.setAmbience('moving_train_car', 1.0, 1.0);
        this.setMusicMood('armored_train', 1.3);
      } else if (envId === 'garrison_yard') {
        const isHighSiege =
          chapterId === 'mode_canyon_breach' || chapterId === 'mode_endless_hunt';
        this.setAmbience(isHighSiege ? 'southern_breach' : 'garrison_wind', 1.0, 1.2);
        this.setMusicMood(isHighSiege ? 'breach_combat' : 'garrison_drill', 1.4);
      }
    });

    sub('scene:ready', () => {
      this.sfxSynth?.silenceContinuous();
    });

    sub('phase:change', ({ prev, next }) => {
      if (next === 'paused') {
        this.setPaused(true);
        return;
      }
      if (prev === 'paused') {
        this.setPaused(false);
      }

      if (next === 'title') {
        this.sfxSynth?.silenceContinuous();
        this.setDialogueDuckInternal(false);
        this.setAmbience('canyon_dusk_ash', 0.48, 1.5);
        this.setMusicMood('title_theme', 1.6);
      } else if (next === 'victory') {
        this.sfxSynth?.silenceContinuous();
        this.setDialogueDuckInternal(false);
        this.setMusicMood('victory_stinger', 0.4);
        this.playSfx('victory_fanfare', { volume: 0.9 });
      } else if (next === 'defeat') {
        this.sfxSynth?.silenceContinuous();
        this.setDialogueDuckInternal(false);
        this.setMusicMood('defeat_stinger', 0.4);
        this.playSfx('defeat_sting', { volume: 0.9 });
      } else if (next === 'playing') {
        this.setDialogueDuckInternal(false);
      }
    });

    sub('music:mood', ({ mood, fadeSec }: { mood: MusicMood; fadeSec?: number }) => {
      this.setMusicMood(mood, fadeSec);
    });

    sub('ambience:set', ({ preset, intensity }: { preset: AmbiencePreset; intensity?: number }) => {
      this.setAmbience(preset, intensity ?? 1.0, 1.25);
    });

    // 2. Story, Dialogue & Interactive Beats
    sub('story:dialogue', ({ state }) => {
      const active = Boolean(state && state.active);
      this.setDialogueDuckInternal(active);
      if (active && state && state.lineId !== this.lastDialogueLineId) {
        this.lastDialogueLineId = state.lineId;
        this.playDialogueBlip(state.speakerId, 0.72);
      } else if (!active) {
        this.lastDialogueLineId = null;
      }
    });

    sub('story:audioCue', ({ cue, speaker, volume }) => {
      this.handleStoryAudioCue(cue, speaker, volume);
    });

    sub('story:beatTrigger', ({ beatId, phase }) => {
      if (phase === 'success') {
        if (beatId === 'knife_hide') this.playSfx('knife_hide', { volume: 0.9 });
        else if (beatId === 'almirah_dive') this.playSfx('almirah_crash', { volume: 1.0 });
        else if (beatId === 'knife_defiance_qte') this.playSfx('knife_strike', { volume: 1.0 });
        else if (beatId === 'check_skirt_empty') this.playSfx('cloth_check_empty', { volume: 0.95 });
      } else if (phase === 'retry') {
        if (beatId === 'knife_defiance_qte') this.playSfx('chains_clink', { volume: 0.85 });
        else if (beatId === 'almirah_dive') this.playSfx('wood_splinter', { volume: 0.85 });
      } else if (phase === 'start') {
        if (beatId === 'hallway_escape') {
          this.setAmbience('collapse_rumble', 1.0, 0.65);
          this.setMusicMood('stampede_dread', 0.45);
        }
      }
    });

    sub('story:tremor', ({ intensity, durationSec }) => {
      this.playSfx('tremor_rumble', { volume: 0.95, intensity, durationSec });
    });

    sub('story:beamFall', () => {
      this.playSfx('beam_crash', { volume: 0.92 });
    });

    sub('story:almirahCrash', () => {
      this.playSfx('almirah_crash', { volume: 1.0 });
    });

    sub('story:doorSlam', () => {
      this.playSfx('steel_door_slam', { volume: 1.0 });
    });

    sub('story:codexUnlock', () => {
      this.playSfx('codex_unlock', { volume: 0.88 });
    });

    // 3. Gas Rig & Traversal
    sub('rig:hookFire', ({ side, onTitan }) => {
      const pan = side === 'left' ? -0.45 : 0.45;
      this.playSfx('grapple_fire', { volume: 0.9, pan });
      const tid = window.setTimeout(() => {
        this.pendingLatchTimers.delete(tid);
        if (!this.disposed) {
          this.playSfx('grapple_latch', { volume: 0.88, onTitan, pan });
        }
      }, 42);
      this.pendingLatchTimers.add(tid);
    });

    sub('rig:hookRelease', () => {
      this.playSfx('grapple_release', { volume: 0.72 });
    });

    sub('rig:boostStart', () => {
      this.playSfx('gas_boost', { volume: 0.92 });
    });

    sub('rig:boostStop', () => {
      // Continuous loop naturally decays via updateContinuous; no click!
    });

    sub('rig:wallKick', () => {
      this.playSfx('wall_kick', { volume: 0.85 });
    });

    sub('rig:landing', ({ speed, skid }) => {
      const intensity = Math.max(0.3, Math.min(1.15, speed / 26));
      this.playSfx('landing_impact', { volume: 0.85, intensity, skid });
    });

    sub('rig:ringPass', ({ ringIndex }) => {
      this.playSfx('ring_pass', { volume: 0.9, ringIndex });
    });

    sub('rig:resupply', () => {
      this.playSfx('gas_resupply', { volume: 0.9 });
    });

    // 4. Combat, Blades, Titans, Ahil & Railway Artillery
    sub('combat:slash', ({ speed, isSpell }) => {
      const isSpin = Boolean(isSpell) || speed >= 34;
      this.playSfx(isSpin ? 'blade_spin_cleave' : 'blade_slash', {
        volume: isSpin ? 0.96 : 0.85,
        isSpin,
        spell: isSpell,
      });
    });

    sub('combat:hit', ({ tier, isNape }) => {
      if (isNape || tier === 'devastating') {
        this.playSfx('gold_ring_sever', {
          volume: tier === 'devastating' ? 1.05 : 0.9,
          devastating: tier === 'devastating',
        });
      } else {
        this.playSfx('blade_hit', {
          volume: tier === 'crit' ? 0.92 : 0.8,
          devastating: tier === 'crit',
        });
      }
    });

    sub('combat:kill', ({ isBoss }) => {
      this.playSfx('titan_dissolve_steam', { volume: isBoss ? 1.05 : 0.88 });
      if (isBoss) {
        this.playSfx('titan_roar', { volume: 0.95, isBoss: true });
      }
    });

    sub('combat:bladeReload', () => {
      this.playSfx('blade_reload', { volume: 0.9 });
    });

    sub('combat:playerHurt', () => {
      this.playSfx('player_hurt', { volume: 0.95 });
    });

    sub('combat:titanTelegraph', ({ radius, attackType }) => {
      const isBoss = radius >= 7.5;
      this.playSfx('titan_telegraph', { volume: 0.85, isBoss });
      if (attackType === 'slam' || attackType === 'grab') {
        this.playSfx('titan_roar', { volume: isBoss ? 0.9 : 0.72, isBoss });
      }
    });

    sub('combat:titanSlam', ({ radius }) => {
      this.playSfx('titan_stomp', { volume: 1.0, isBoss: radius >= 7.5 });
    });

    sub('combat:sabotageTrap', ({ state }) => {
      if (state === 'armed') {
        this.playSfx('sabotage_alarm', { volume: 0.9 });
      } else if (state === 'erupting') {
        this.playSfx('sabotage_zap', { volume: 0.95 });
      } else if (state === 'destroyed') {
        this.playSfx('blade_hit', { volume: 0.88, devastating: true });
      }
    });

    sub('cannon:charge', () => {
      this.playSfx('cannon_charge', { volume: 0.92, durationSec: 0.6 });
    });

    sub('cannon:fire', () => {
      this.playSfx('railway_cannon_fire', {
        volume: 1.0,
        withDistantDetonation: false,
      });
    });

    sub('cannon:impact', () => {
      this.playSfx('cannon_impact', { volume: 1.0 });
    });

    // 5. Kinesthetic Game Feel & UI
    sub('feel:hitstop', ({ durationMs, timeScale }) => {
      this.applyHitstop(durationMs, timeScale ?? 0.25);
    });

    sub('ui:click', ({ tone }) => {
      if (tone === 'hover') this.playSfx('ui_hover', { volume: 0.75 });
      else if (tone === 'cancel') this.playSfx('ui_cancel', { volume: 0.85 });
      else if (tone === 'steel') this.playSfx('ui_steel', { volume: 0.88 });
      else this.playSfx('ui_click', { volume: 0.85 });
    });

    return () => {
      for (const u of unsubs) u();
    };
  }

  private setDialogueDuckInternal(ducked: boolean): void {
    this.desiredDialogueDuck = ducked;
    this.musicSynth?.setDialogueDuck(ducked);
  }

  private handleStoryAudioCue(cue: string, speaker?: string, volume = 0.88): void {
    if (this.disposed || !this.isUnlocked()) return;
    const validSpeaker = speaker as SpeakerVoiceId | undefined;

    if (VALID_SFX_IDS.has(cue)) {
      this.playSfx(cue as SfxId, {
        speaker: validSpeaker,
        volume,
        withDistantDetonation: cue === 'railway_cannon_fire' || cue === 'cannon_boom',
      });
      return;
    }

    // Resilient fallback mapping for any compound story cue names
    if (cue.includes('cannon_charge')) {
      this.playSfx('cannon_charge', { volume });
    } else if (cue.includes('cannon_impact')) {
      this.playSfx('cannon_impact', { volume });
    } else if (cue.includes('cannon')) {
      this.playSfx('railway_cannon_fire', { volume, withDistantDetonation: true });
    } else if (cue.includes('knife')) {
      this.playSfx('knife_strike', { volume });
    } else if (cue.includes('almirah')) {
      this.playSfx('almirah_crash', { volume });
    } else if (cue.includes('door')) {
      this.playSfx('steel_door_slam', { volume });
    } else if (cue.includes('tremor')) {
      this.playSfx('tremor_rumble', { volume });
    } else if (cue.includes('plate')) {
      this.playSfx('plate_shatter', { volume });
    } else if (cue.includes('wood') || cue.includes('beam')) {
      this.playSfx('wood_splinter', { volume });
    }
  }

  // ---------------------------------------------------------------------------
  // Complete Teardown (Zero Leaks)
  // ---------------------------------------------------------------------------

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onGestureUnlock, { capture: true });
      window.removeEventListener('touchstart', this.onGestureUnlock, { capture: true });
      window.removeEventListener('keydown', this.onKeyDown, { capture: false });
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }

    for (const unsub of this.eventUnsubs) {
      unsub();
    }
    this.eventUnsubs.length = 0;
    this.muteListeners.clear();

    if (this.hitstopTimer !== null) {
      window.clearTimeout(this.hitstopTimer);
      this.hitstopTimer = null;
    }
    for (const tid of this.pendingLatchTimers) {
      window.clearTimeout(tid);
    }
    this.pendingLatchTimers.clear();

    this.sfxSynth?.dispose();
    this.ambienceSynth?.dispose();
    this.musicSynth?.dispose();
    this.sfxSynth = null;
    this.ambienceSynth = null;
    this.musicSynth = null;

    if (this.buses) {
      for (const bus of Object.values(this.buses)) {
        try {
          bus.disconnect();
        } catch {
          // Ignore
        }
      }
      this.buses = null;
    }
    try {
      this.muteGain?.disconnect();
      this.masterCompressor?.disconnect();
      this.softClipper?.disconnect();
    } catch {
      // Ignore
    }
    this.muteGain = null;
    this.masterCompressor = null;
    this.softClipper = null;
    this.buffers = null;

    if (this.ctx) {
      const ctxToClose = this.ctx;
      this.ctx = null;
      void ctxToClose.close().catch(() => {});
    }
    this.unlocked = false;
  }
}
