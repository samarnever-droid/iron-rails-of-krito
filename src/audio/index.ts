/**
 * Barrel export for IRON RAILS OF KRITO Procedural Web Audio Engine (`src/audio/*`).
 */

export {
  GameAudioSystem,
  type AudioBusName,
  type CanonicalAudioBus,
  type GameAudioOptions,
} from './GameAudioSystem';

export {
  AdaptiveMusicSynth,
  normalizeMusicMood,
  type CanonicalMusicMood,
  type DynamicMusicTelemetry,
  type MusicMoodInput,
} from './AdaptiveMusicSynth';

export {
  AmbienceSynth,
  normalizeAmbiencePreset,
  type AmbiencePresetInput,
  type CanonicalAmbiencePreset,
} from './AmbienceSynth';

export {
  AudioRng,
  SfxSynth,
  createSharedAudioBuffers,
  midiToFreq,
  rampGain,
  smoothParam,
  type SfxId,
  type SfxPlayOptions,
  type SharedAudioBuffers,
  type SpeakerVoiceId,
  type SpellCutTone,
  type VfxAudioCue,
} from './SfxSynth';
