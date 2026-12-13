import type { AmbiencePreset, MusicMood, StoryCameraCuePayload } from '../core/EventBus';
import type {
  ChapterId,
  InteractiveBeatId,
  SceneEnvironmentId,
  SpeakerId,
  Vec3,
} from '../game/types';
import { SHADOW_FILE_CODEX_ID } from './CodexData';

export type PortraitAssetKey =
  | 'portrait_kreepa'
  | 'portrait_kreepa_angry'
  | 'portrait_ahil'
  | 'portrait_general'
  | 'portrait_dad'
  | 'portrait_mom'
  | 'portrait_soldier';

export interface SpeakerProfile {
  speakerId: SpeakerId;
  defaultName: string;
  defaultRole: string;
  portraitKey: PortraitAssetKey | null;
  portraitFile: string | null;
  voicePitchHz: number;
}

export type CameraTransitionMode = 'cut' | 'ease' | 'dolly' | 'whip_pan' | 'handheld';

export interface CameraShotCue extends StoryCameraCuePayload {
  fov: number;
  blendSec: number;
  transition: CameraTransitionMode;
  handheldAmp?: number;
  dofFocusDist?: number;
  dofAperture?: number;
  letterbox?: number;
  orbitDrift?: Vec3;
}

export type StoryActorId =
  | 'kreepa'
  | 'dad'
  | 'mom'
  | 'soldier'
  | 'ahil'
  | 'general'
  | 'almirah'
  | 'train_door'
  | 'railway_cannon';

export type ActorPosePreset =
  | 'seated_feast'
  | 'twirl_knife'
  | 'tuck_knife_skirt'
  | 'brace_table'
  | 'sprint_to_window'
  | 'point_south'
  | 'hallway_sprint'
  | 'dive_shelter'
  | 'huddled_rubble'
  | 'heave_timber'
  | 'patrol_ruins'
  | 'scramble_up'
  | 'hold_chains'
  | 'lunge_chains'
  | 'draw_knife_strike'
  | 'collapse_ash'
  | 'aim_rifle_head'
  | 'shove_rifle_up'
  | 'command_stance'
  | 'seated_train'
  | 'glare_train'
  | 'smirk_train'
  | 'check_skirt_shock'
  | 'walk_aisle'
  | 'catwalk_taunt'
  | 'gas_rig_ready';

export type ActorExpression =
  | 'warm'
  | 'stern'
  | 'playful'
  | 'alarmed'
  | 'terrified'
  | 'grief'
  | 'defiant'
  | 'furious'
  | 'cold'
  | 'smirk'
  | 'shocked'
  | 'stoic';

export interface ActorPropState {
  knifeLocation?: 'hand' | 'table' | 'skirt' | 'confiscated';
  chainsRaised?: boolean;
  rifleAimed?: boolean;
  gasRigEquipped?: boolean;
  bladesEquipped?: boolean;
  almirahState?: 'upright' | 'falling' | 'collapsed_shelter' | 'heaved_aside';
  trainDoorOpen?: boolean;
}

export interface ActorPoseCue {
  actorId: StoryActorId;
  pose: ActorPosePreset;
  expression?: ActorExpression;
  position?: Vec3;
  lookAt?: Vec3;
  visible?: boolean;
  propState?: ActorPropState;
}

export interface StoryVfxCueSpec {
  cue: string;
  position?: Vec3;
  intensity?: number;
  delaySec?: number;
  /** Optional canonical EventBus dispatch mapped automatically by StoryDirector */
  event?:
    | { kind: 'tremor'; intensity: number; durationSec: number }
    | { kind: 'beamFall'; position: Vec3; beamIndex: number }
    | { kind: 'almirahCrash'; position: Vec3 }
    | { kind: 'doorSlam'; position: Vec3 }
    | { kind: 'cannonCharge'; muzzlePos: Vec3; dir: Vec3; turretIndex: number }
    | { kind: 'cannonFire'; muzzlePos: Vec3; dir: Vec3; impactPos: Vec3; turretIndex: number }
    | { kind: 'cannonImpact'; position: Vec3; radius: number }
    | { kind: 'shake'; trauma: number }
    | { kind: 'fovPunch'; degrees: number }
    | { kind: 'hitstop'; durationMs: number; timeScale?: number }
    | {
        kind: 'impactPost';
        mode: 'shockwave' | 'slash_cut' | 'eclipse' | 'cannon_blast' | 'heat_haze';
        worldPos?: Vec3;
        strength?: number;
      };
}

export interface StoryAudioCueSpec {
  cue: string;
  speaker?: SpeakerId;
  volume?: number;
  delaySec?: number;
}

export interface StoryFlagsPatch {
  hasHiddenKnife?: boolean;
  hasGasRig?: boolean;
  hasBlades?: boolean;
  almirahCollapsed?: boolean;
  soldierDefeated?: boolean;
  knifeConfiscated?: boolean;
  ahilRepelled?: boolean;
  breachActive?: boolean;
}

export type Scene3MilestoneId =
  | 'garrison_arrived'
  | 'garrison_rig_equipped'
  | 'garrison_hooks_fired'
  | 'garrison_rings_cleared'
  | 'garrison_blades_claimed'
  | 'garrison_dummies_cleared'
  | 'garrison_ahil_sabotage'
  | 'garrison_ahil_repelled'
  | 'garrison_breach_started'
  | 'garrison_colossus_exposed'
  | 'garrison_breach_victory';

interface StoryStepBase {
  id: string;
  camera?: CameraShotCue;
  actorPoses?: readonly ActorPoseCue[];
  vfxCues?: readonly StoryVfxCueSpec[];
  audioCues?: readonly StoryAudioCueSpec[];
  musicMood?: MusicMood;
  musicFadeSec?: number;
  ambience?: AmbiencePreset;
  ambienceIntensity?: number;
  flagsOnEnter?: StoryFlagsPatch;
  flagsOnExit?: StoryFlagsPatch;
  codexUnlocks?: readonly string[];
  objectiveText?: string;
  subObjectiveText?: string | null;
}

export interface DialogueStoryStep extends StoryStepBase {
  kind: 'dialogue';
  speakerId: SpeakerId;
  speakerName?: string;
  speakerRole?: string;
  text: string;
  /** Comfortable auto-advance reading pace in seconds */
  autoAdvanceSec: number;
  /** Minimum display time before accidental double-tap advance */
  minDisplaySec?: number;
  /** True for widescreen cinematic dialogue; false for live Scene 3 combat/training comms */
  letterbox: boolean;
  /** True pauses player control until advanced; false overlays cleanly during live gameplay */
  blocking: boolean;
  /** Optional Scene 3 gameplay milestone that triggers this non-blocking callout */
  milestoneTrigger?: Scene3MilestoneId;
}

export interface CinemaStoryStep extends StoryStepBase {
  kind: 'cinema';
  durationSec: number;
  skippable: boolean;
  letterbox: boolean;
  caption?: string;
}

export interface InteractiveStoryStep extends StoryStepBase {
  kind: 'interactive';
  beatId: InteractiveBeatId;
  letterbox: boolean;
  /** Actor poses applied immediately upon successful beat execution */
  successActorPoses?: readonly ActorPoseCue[];
  successCamera?: CameraShotCue;
  successVfxCues?: readonly StoryVfxCueSpec[];
  successAudioCues?: readonly StoryAudioCueSpec[];
}

export interface GameplayGateStep extends StoryStepBase {
  kind: 'gameplay_gate';
  milestoneId: Scene3MilestoneId;
  objectiveText: string;
  subObjectiveText?: string | null;
}

export type StoryStep =
  | DialogueStoryStep
  | CinemaStoryStep
  | InteractiveStoryStep
  | GameplayGateStep;

export interface StorySceneScript {
  chapterId: ChapterId;
  environmentId: SceneEnvironmentId;
  banner: string;
  title: string;
  initialMood: MusicMood;
  initialAmbience: AmbiencePreset;
  nextChapterId: ChapterId | null;
  initialFlags: StoryFlagsPatch;
  /** Applied automatically if the player skips the scene so continuity never breaks */
  skipSummaryFlags: StoryFlagsPatch;
  skipCodexUnlocks: readonly string[];
  steps: readonly StoryStep[];
  /** On-demand live gameplay callouts indexed by milestone (primarily Scene 3 & Frontier modes) */
  milestoneCallouts?: Readonly<Partial<Record<Scene3MilestoneId, readonly DialogueStoryStep[]>>>;
}

function resolveArtAssetUrl(filename: string): string {
  const env =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: { BASE_URL?: string } }).env
      : undefined;
  const base = env?.BASE_URL && env.BASE_URL.length > 0 ? env.BASE_URL : './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}art/${filename}`;
}

export const SPEAKER_PROFILES: Readonly<Record<SpeakerId, SpeakerProfile>> = {
  kreepa: {
    speakerId: 'kreepa',
    defaultName: 'Kreepa',
    defaultRole: 'Daughter of Village Krito',
    portraitKey: 'portrait_kreepa',
    portraitFile: 'portrait_kreepa.png',
    voicePitchHz: 420,
  },
  kreepa_angry: {
    speakerId: 'kreepa_angry',
    defaultName: 'Kreepa',
    defaultRole: 'Unbroken — Village Krito',
    portraitKey: 'portrait_kreepa_angry',
    portraitFile: 'portrait_kreepa_angry.png',
    voicePitchHz: 465,
  },
  ahil: {
    speakerId: 'ahil',
    defaultName: 'Ahil',
    defaultRole: 'Armored Railway Trooper',
    portraitKey: 'portrait_ahil',
    portraitFile: 'portrait_ahil.png',
    voicePitchHz: 235,
  },
  general: {
    speakerId: 'general',
    defaultName: 'The General',
    defaultRole: 'Local General & Regional Judge',
    portraitKey: 'portrait_general',
    portraitFile: 'portrait_general.png',
    voicePitchHz: 155,
  },
  dad: {
    speakerId: 'dad',
    defaultName: 'Father',
    defaultRole: 'Krito Estate Patriarch',
    portraitKey: 'portrait_dad',
    portraitFile: 'portrait_dad.png',
    voicePitchHz: 185,
  },
  mom: {
    speakerId: 'mom',
    defaultName: 'Mother',
    defaultRole: 'Krito Estate Matriarch',
    portraitKey: 'portrait_mom',
    portraitFile: 'portrait_mom.png',
    voicePitchHz: 345,
  },
  soldier: {
    speakerId: 'soldier',
    defaultName: 'Soldier 1',
    defaultRole: 'Armored Railway Garrison',
    portraitKey: 'portrait_soldier',
    portraitFile: 'portrait_soldier.png',
    voicePitchHz: 210,
  },
  narrator: {
    speakerId: 'narrator',
    defaultName: 'Chronicle',
    defaultRole: 'Ashen Vow — Act I',
    portraitKey: null,
    portraitFile: null,
    voicePitchHz: 170,
  },
};

export function getPortraitKey(speakerId: SpeakerId): PortraitAssetKey | null {
  return SPEAKER_PROFILES[speakerId].portraitKey;
}

export function getPortraitUrl(speakerId: SpeakerId): string | null {
  const file = SPEAKER_PROFILES[speakerId].portraitFile;
  return file ? resolveArtAssetUrl(file) : null;
}

/**
 * Estimates comfortable auto-advance reading duration from line word count.
 * Minimum 2.4s so short punchy lines ("Now.", "Okaaay...") land with dramatic weight.
 */
export function computeReadingDurationSec(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2.4, Number((1.45 + words * 0.34).toFixed(2)));
}

// ──────────────────────────────────────────────────────────────────────────────
// SCENE 1A: VILLAGE KRITO — THE LAST MEAL
// ──────────────────────────────────────────────────────────────────────────────
export const SCENE_1A_SCRIPT: StorySceneScript = {
  chapterId: 'scene_1a_krito_feast',
  environmentId: 'farmhouse',
  banner: 'ACT I — SCENE 1A // VILLAGE KRITO: THE LAST MEAL',
  title: 'Village Krito — The Last Meal',
  initialMood: 'krito_warmth',
  initialAmbience: 'farmhouse_hearth',
  nextChapterId: 'scene_1b_railway_rubble',
  initialFlags: {
    hasHiddenKnife: false,
    hasGasRig: false,
    hasBlades: false,
    almirahCollapsed: false,
  },
  skipSummaryFlags: {
    hasHiddenKnife: true,
    almirahCollapsed: true,
  },
  skipCodexUnlocks: ['char_ahil', 'loc_armored_railway', 'fac_southern_monsters'],
  steps: [
    {
      kind: 'dialogue',
      id: '1a_00_intro',
      speakerId: 'narrator',
      speakerName: 'Village Krito',
      speakerRole: 'Canyon Road — Dusk Before the Fall',
      text: 'In the wealthiest timber farmhouse along the canyon road, golden brass lantern light spills across a warm harvest feast—Village Krito’s last quiet evening.',
      autoAdvanceSec: 5.8,
      minDisplaySec: 0.3,
      letterbox: true,
      blocking: true,
      musicMood: 'krito_warmth',
      ambience: 'farmhouse_hearth',
      objectiveText: 'Share the evening meal with your family',
      camera: {
        shotId: '1a_crane_feast_intro',
        position: { x: 3.6, y: 2.35, z: 3.1 },
        target: { x: 0.0, y: 1.05, z: 0.0 },
        fov: 48,
        transition: 'dolly',
        blendSec: 1.8,
        dofFocusDist: 4.5,
        dofAperture: 0.25,
        letterbox: 1,
        orbitDrift: { x: -0.6, y: -0.18, z: -0.35 },
      },
      actorPoses: [
        {
          actorId: 'dad',
          pose: 'seated_feast',
          expression: 'warm',
          position: { x: -1.55, y: 0, z: 0.0 },
          lookAt: { x: 0.4, y: 1.15, z: 0.0 },
        },
        {
          actorId: 'mom',
          pose: 'seated_feast',
          expression: 'warm',
          position: { x: 0.0, y: 0, z: -1.05 },
          lookAt: { x: 0.2, y: 1.05, z: 0.8 },
        },
        {
          actorId: 'kreepa',
          pose: 'twirl_knife',
          expression: 'playful',
          position: { x: 0.55, y: 0, z: 1.05 },
          lookAt: { x: 0.0, y: 0.95, z: -0.4 },
          propState: { knifeLocation: 'hand' },
        },
        {
          actorId: 'almirah',
          pose: 'seated_feast',
          position: { x: -1.4, y: 0, z: -24.0 },
          propState: { almirahState: 'upright' },
        },
      ],
      vfxCues: [{ cue: 'lantern_dust_warm', position: { x: 0, y: 2.5, z: 0 }, intensity: 0.8 }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'narrator', volume: 0.5 }],
    },
    {
      kind: 'dialogue',
      id: '1a_01_dad',
      speakerId: 'dad',
      text: "The southern harvest came in double this year. By winter, we'll be buying half the canyon road.",
      autoAdvanceSec: 5.6,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1a_dad_feast_warm',
        position: { x: 0.85, y: 1.55, z: 1.75 },
        target: { x: -1.45, y: 1.32, z: 0.0 },
        fov: 40,
        transition: 'ease',
        blendSec: 0.85,
        dofFocusDist: 2.9,
        dofAperture: 0.35,
        letterbox: 1,
        orbitDrift: { x: -0.15, y: 0.02, z: -0.1 },
      },
      actorPoses: [
        { actorId: 'dad', pose: 'seated_feast', expression: 'warm' },
        { actorId: 'kreepa', pose: 'twirl_knife', expression: 'playful', propState: { knifeLocation: 'hand' } },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'dad', volume: 0.7 }],
    },
    {
      kind: 'dialogue',
      id: '1a_02_mom',
      speakerId: 'mom',
      text: "Kreepa. Don't play with the knife.",
      autoAdvanceSec: 3.6,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1a_mom_two_shot',
        position: { x: -1.1, y: 1.48, z: 1.9 },
        target: { x: 0.15, y: 1.24, z: -0.6 },
        fov: 38,
        transition: 'ease',
        blendSec: 0.55,
        dofFocusDist: 2.8,
        dofAperture: 0.4,
        letterbox: 1,
      },
      actorPoses: [
        { actorId: 'mom', pose: 'seated_feast', expression: 'stern', lookAt: { x: 0.55, y: 1.15, z: 1.05 } },
        { actorId: 'kreepa', pose: 'twirl_knife', expression: 'playful', propState: { knifeLocation: 'hand' } },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'mom', volume: 0.7 }],
    },
    {
      kind: 'dialogue',
      id: '1a_03_kreepa',
      speakerId: 'kreepa',
      text: 'Okaaay...',
      autoAdvanceSec: 2.8,
      minDisplaySec: 0.2,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1a_kreepa_knife_closeup',
        position: { x: -0.35, y: 1.22, z: -0.25 },
        target: { x: 0.52, y: 1.05, z: 1.02 },
        fov: 36,
        transition: 'ease',
        blendSec: 0.45,
        dofFocusDist: 1.6,
        dofAperture: 0.5,
        letterbox: 1,
      },
      actorPoses: [
        { actorId: 'kreepa', pose: 'twirl_knife', expression: 'playful', propState: { knifeLocation: 'hand' } },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'kreepa', volume: 0.7 }],
    },
    {
      kind: 'interactive',
      id: '1a_beat_knife_hide',
      beatId: 'knife_hide',
      letterbox: true,
      objectiveText: 'Hide the small steel dinner knife beneath your skirt',
      camera: {
        shotId: '1a_knife_hide_table_edge',
        position: { x: 1.48, y: 0.92, z: 1.55 },
        target: { x: 0.52, y: 0.78, z: 1.02 },
        fov: 38,
        transition: 'dolly',
        blendSec: 0.5,
        dofFocusDist: 1.15,
        dofAperture: 0.55,
        letterbox: 1,
      },
      actorPoses: [
        { actorId: 'kreepa', pose: 'twirl_knife', expression: 'playful', propState: { knifeLocation: 'hand' } },
      ],
      successActorPoses: [
        { actorId: 'kreepa', pose: 'tuck_knife_skirt', expression: 'stoic', propState: { knifeLocation: 'skirt' } },
      ],
      flagsOnExit: { hasHiddenKnife: true },
    },
    {
      kind: 'dialogue',
      id: '1a_04_mom',
      speakerId: 'mom',
      text: "A lady of this house shouldn't carry steel at the table.",
      autoAdvanceSec: 4.6,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1a_mom_portrait',
        position: { x: 0.45, y: 1.46, z: 0.75 },
        target: { x: 0.0, y: 1.32, z: -1.02 },
        fov: 38,
        transition: 'ease',
        blendSec: 0.6,
        dofFocusDist: 1.9,
        dofAperture: 0.42,
        letterbox: 1,
      },
      actorPoses: [
        { actorId: 'mom', pose: 'seated_feast', expression: 'warm' },
        { actorId: 'kreepa', pose: 'seated_feast', expression: 'playful', propState: { knifeLocation: 'skirt' } },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'mom', volume: 0.7 }],
    },
    {
      kind: 'dialogue',
      id: '1a_05_dad',
      speakerId: 'dad',
      text: "Let her be. A little bite isn't bad in times like these.",
      autoAdvanceSec: 4.8,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1a_dad_chuckle',
        position: { x: 0.6, y: 1.48, z: 1.45 },
        target: { x: -1.5, y: 1.32, z: 0.0 },
        fov: 40,
        transition: 'ease',
        blendSec: 0.55,
        dofFocusDist: 2.5,
        dofAperture: 0.35,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'dad', pose: 'seated_feast', expression: 'warm' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'dad', volume: 0.7 }],
    },
    {
      kind: 'cinema',
      id: '1a_beat_tremor',
      durationSec: 2.4,
      skippable: true,
      letterbox: true,
      caption: 'A violent seismic shock tears across the canyon floor—plates rattle and shatter off the feast table.',
      musicMood: 'stampede_dread',
      musicFadeSec: 0.5,
      ambience: 'collapse_rumble',
      ambienceIntensity: 0.85,
      camera: {
        shotId: '1a_tremor_dutch_shake',
        position: { x: 2.8, y: 1.72, z: 2.45 },
        target: { x: 0.0, y: 1.15, z: 0.0 },
        fov: 54,
        transition: 'whip_pan',
        blendSec: 0.25,
        dutchRollDeg: -8,
        shake: 0.62,
        handheldAmp: 0.65,
        letterbox: 1,
      },
      actorPoses: [
        { actorId: 'dad', pose: 'brace_table', expression: 'alarmed' },
        { actorId: 'mom', pose: 'brace_table', expression: 'alarmed' },
        { actorId: 'kreepa', pose: 'brace_table', expression: 'alarmed', propState: { knifeLocation: 'skirt' } },
      ],
      vfxCues: [
        {
          cue: 'farmhouse_tremor_plates',
          position: { x: 0, y: 0.9, z: 0 },
          intensity: 0.85,
          event: { kind: 'tremor', intensity: 0.65, durationSec: 2.2 },
        },
        {
          cue: 'ceiling_dust_cascade',
          position: { x: 0, y: 3.8, z: 0 },
          intensity: 0.9,
          event: { kind: 'shake', trauma: 0.62 },
        },
      ],
      audioCues: [
        { cue: 'tremor_boom', volume: 0.95 },
        { cue: 'plate_shatter', volume: 0.9, delaySec: 0.35 },
      ],
    },
    {
      kind: 'dialogue',
      id: '1a_06_mom',
      speakerId: 'mom',
      text: 'What was that?! Another tremor?',
      autoAdvanceSec: 3.2,
      minDisplaySec: 0.2,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1a_mom_alarmed_whip',
        position: { x: -0.95, y: 1.48, z: 1.15 },
        target: { x: 0.0, y: 1.32, z: -1.0 },
        fov: 44,
        transition: 'whip_pan',
        blendSec: 0.22,
        dutchRollDeg: 5,
        shake: 0.3,
        handheldAmp: 0.45,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'mom', pose: 'brace_table', expression: 'terrified' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'mom', volume: 0.8 }],
    },
    {
      kind: 'dialogue',
      id: '1a_07_dad',
      speakerId: 'dad',
      text: 'No... look south! Monsters—a whole stampede heading straight for Krito!',
      autoAdvanceSec: 4.8,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1a_dad_window_south',
        position: { x: -0.6, y: 1.65, z: 1.1 },
        target: { x: 0.0, y: 1.75, z: 6.5 },
        fov: 58,
        transition: 'dolly',
        blendSec: 0.45,
        dutchRollDeg: -4,
        shake: 0.45,
        handheldAmp: 0.5,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'dad',
          pose: 'sprint_to_window',
          expression: 'terrified',
          position: { x: -0.35, y: 0, z: 3.25 },
          lookAt: { x: 0.0, y: 2.4, z: 14.0 },
        },
      ],
      vfxCues: [
        {
          cue: 'south_window_stampede_silhouettes',
          position: { x: 0, y: 2.2, z: 8.0 },
          intensity: 1.0,
          event: { kind: 'tremor', intensity: 0.72, durationSec: 1.8 },
        },
      ],
      audioCues: [
        { cue: 'titan_roar', volume: 0.85 },
        { cue: 'dialogue_blip', speaker: 'dad', volume: 0.8 },
      ],
    },
    {
      kind: 'dialogue',
      id: '1a_08_mom',
      speakerId: 'mom',
      text: 'Kreepa, run! Inside—get down!',
      autoAdvanceSec: 3.1,
      minDisplaySec: 0.2,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1a_mom_wall_splinter',
        position: { x: 1.8, y: 1.52, z: 1.7 },
        target: { x: 0.0, y: 1.35, z: -1.4 },
        fov: 52,
        transition: 'whip_pan',
        blendSec: 0.2,
        dutchRollDeg: 9,
        shake: 0.68,
        letterbox: 1,
      },
      actorPoses: [
        { actorId: 'mom', pose: 'point_south', expression: 'terrified', lookAt: { x: 0.0, y: 1.2, z: -6.0 } },
        {
          actorId: 'kreepa',
          pose: 'hallway_sprint',
          expression: 'terrified',
          position: { x: 0.0, y: 0, z: -2.2 },
          lookAt: { x: 0.0, y: 1.1, z: -22.0 },
          propState: { knifeLocation: 'skirt' },
        },
      ],
      vfxCues: [
        {
          cue: 'wood_splinter_burst',
          position: { x: -3.2, y: 2.1, z: 2.0 },
          intensity: 1.0,
          event: { kind: 'shake', trauma: 0.68 },
        },
      ],
      audioCues: [
        { cue: 'wood_splinter', volume: 0.95 },
        { cue: 'dialogue_blip', speaker: 'mom', volume: 0.85 },
      ],
    },
    {
      kind: 'interactive',
      id: '1a_beat_hallway_escape',
      beatId: 'hallway_escape',
      letterbox: false,
      objectiveText: 'Sprint down the collapsing hallway!',
      subObjectiveText: 'Hold [W + SHIFT] and dodge the falling ceiling beams toward the wooden almirah.',
      camera: {
        shotId: '1a_hallway_chase_cam',
        position: { x: 0.0, y: 1.85, z: 1.6 },
        target: { x: 0.0, y: 1.45, z: -16.0 },
        fov: 68,
        transition: 'ease',
        blendSec: 0.35,
        shake: 0.42,
        handheldAmp: 0.55,
        letterbox: 0,
      },
      actorPoses: [
        {
          actorId: 'kreepa',
          pose: 'hallway_sprint',
          expression: 'terrified',
          position: { x: 0.0, y: 0, z: -2.5 },
          lookAt: { x: 0.0, y: 1.2, z: -24.0 },
          propState: { knifeLocation: 'skirt' },
        },
      ],
      vfxCues: [
        {
          cue: 'hallway_collapse_dust',
          position: { x: 0, y: 3.4, z: -12.0 },
          intensity: 0.9,
          event: { kind: 'tremor', intensity: 0.55, durationSec: 5.0 },
        },
      ],
      audioCues: [{ cue: 'titan_footstep', volume: 0.85 }],
    },
    {
      kind: 'interactive',
      id: '1a_beat_almirah_dive',
      beatId: 'almirah_dive',
      letterbox: true,
      objectiveText: 'Dive beneath the falling wooden almirah!',
      subObjectiveText: 'Press [SPACE / E] in slow motion before the ceiling caves in!',
      camera: {
        shotId: '1a_almirah_slowmo_dive',
        position: { x: 1.55, y: 1.15, z: -19.2 },
        target: { x: -0.35, y: 1.25, z: -24.0 },
        fov: 56,
        transition: 'dolly',
        blendSec: 0.25,
        dutchRollDeg: -10,
        shake: 0.5,
        letterbox: 0.85,
      },
      actorPoses: [
        {
          actorId: 'almirah',
          pose: 'dive_shelter',
          position: { x: -1.4, y: 0, z: -24.0 },
          propState: { almirahState: 'falling' },
        },
        {
          actorId: 'kreepa',
          pose: 'dive_shelter',
          expression: 'terrified',
          position: { x: 0.0, y: 0, z: -21.8 },
          lookAt: { x: -0.4, y: 0.6, z: -24.0 },
          propState: { knifeLocation: 'skirt' },
        },
      ],
      successActorPoses: [
        {
          actorId: 'almirah',
          pose: 'dive_shelter',
          position: { x: -0.85, y: 0, z: -24.0 },
          propState: { almirahState: 'collapsed_shelter' },
        },
        {
          actorId: 'kreepa',
          pose: 'huddled_rubble',
          expression: 'terrified',
          position: { x: -0.15, y: 0, z: -23.7 },
          propState: { knifeLocation: 'skirt' },
        },
      ],
      successCamera: {
        shotId: '1a_almirah_shelter_dark',
        position: { x: 0.35, y: 0.68, z: -22.2 },
        target: { x: -0.25, y: 0.65, z: -24.0 },
        fov: 46,
        transition: 'cut',
        blendSec: 0,
        dutchRollDeg: 7,
        shake: 0.85,
        letterbox: 1,
      },
      flagsOnExit: { almirahCollapsed: true },
    },
    {
      kind: 'dialogue',
      id: '1a_09_narrator_blackout',
      speakerId: 'narrator',
      speakerName: 'Village Krito',
      speakerRole: 'Beneath the Almirah',
      text: 'The heirloom timber wedges diagonally overhead as colossal footsteps thunder past, grinding Village Krito into splintered wood, choking ash, and darkness.',
      autoAdvanceSec: 5.8,
      minDisplaySec: 0.35,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1a_dark_shelter_fade',
        position: { x: 0.12, y: 0.62, z: -22.8 },
        target: { x: -0.18, y: 0.58, z: -24.0 },
        fov: 42,
        transition: 'dolly',
        blendSec: 1.6,
        shake: 0.25,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'kreepa',
          pose: 'huddled_rubble',
          expression: 'terrified',
          propState: { knifeLocation: 'skirt' },
        },
      ],
      vfxCues: [
        {
          cue: 'choking_ash_darkness',
          position: { x: 0, y: 0.8, z: -23.5 },
          intensity: 0.9,
          event: { kind: 'tremor', intensity: 0.4, durationSec: 2.0 },
        },
      ],
      audioCues: [
        { cue: 'titan_footstep', volume: 0.8 },
        { cue: 'dialogue_blip', speaker: 'narrator', volume: 0.5 },
      ],
      codexUnlocks: ['char_ahil', 'loc_armored_railway', 'fac_southern_monsters'],
    },
  ],
};

// ──────────────────────────────────────────────────────────────────────────────
// SCENE 1B: THE RAILWAY CANNONS & THE RUBBLE
// ──────────────────────────────────────────────────────────────────────────────
export const SCENE_1B_SCRIPT: StorySceneScript = {
  chapterId: 'scene_1b_railway_rubble',
  environmentId: 'canyon_rubble',
  banner: 'ACT I — SCENE 1B // THE RAILWAY CANNONS & THE RUBBLE',
  title: 'The Railway Cannons & The Rubble',
  initialMood: 'rubble_cannons',
  initialAmbience: 'canyon_dusk_ash',
  nextChapterId: 'scene_2_armored_train',
  initialFlags: {
    hasHiddenKnife: true,
    hasGasRig: false,
    hasBlades: false,
    almirahCollapsed: true,
    soldierDefeated: false,
  },
  skipSummaryFlags: {
    hasHiddenKnife: true,
    almirahCollapsed: true,
    soldierDefeated: true,
  },
  skipCodexUnlocks: [
    'char_general',
    'char_soldier_one',
    'fac_railway_cannons',
    'fac_frontier_conscription',
  ],
  steps: [
    {
      kind: 'dialogue',
      id: '1b_00_intro',
      speakerId: 'narrator',
      speakerName: 'Ruins of Krito',
      speakerRole: 'Smoky Dusk — Southern Railway Embankment',
      text: 'Smoky dusk blankets the flattened ruins of Village Krito. Along the elevated basalt embankment, iron brakes scream as an armored railway train grinds to a halt.',
      autoAdvanceSec: 5.4,
      minDisplaySec: 0.3,
      letterbox: true,
      blocking: true,
      musicMood: 'rubble_cannons',
      ambience: 'canyon_dusk_ash',
      camera: {
        shotId: '1b_dusk_ruins_wide',
        position: { x: -16.0, y: 6.2, z: 18.0 },
        target: { x: 4.0, y: 4.2, z: -8.0 },
        fov: 52,
        transition: 'dolly',
        blendSec: 1.6,
        letterbox: 1,
        orbitDrift: { x: 2.2, y: -0.4, z: -1.4 },
      },
      actorPoses: [
        {
          actorId: 'almirah',
          pose: 'huddled_rubble',
          position: { x: 0.0, y: 0, z: 0.0 },
          propState: { almirahState: 'collapsed_shelter' },
        },
        {
          actorId: 'kreepa',
          pose: 'huddled_rubble',
          expression: 'grief',
          position: { x: 0.0, y: 0, z: 0.0 },
          visible: false,
          propState: { knifeLocation: 'skirt' },
        },
      ],
      audioCues: [{ cue: 'train_brake_screech', volume: 0.9 }],
    },
    {
      kind: 'cinema',
      id: '1b_beat_cannon_barrage',
      durationSec: 3.4,
      skippable: true,
      letterbox: true,
      caption: 'Bomb-protected railway cannons swivel south and unleash a blinding barrage, wiping out the retreating monster stampede in fire and steam.',
      camera: {
        shotId: '1b_railway_cannon_barrage',
        position: { x: -11.5, y: 4.6, z: 9.5 },
        target: { x: 2.0, y: 5.2, z: -12.0 },
        fov: 56,
        transition: 'ease',
        blendSec: 0.45,
        shake: 0.72,
        dutchRollDeg: -3,
        letterbox: 1,
      },
      vfxCues: [
        {
          cue: 'railway_cannon_charge',
          position: { x: 2.0, y: 5.8, z: -12.0 },
          intensity: 1.0,
          event: {
            kind: 'cannonCharge',
            muzzlePos: { x: 2.0, y: 5.8, z: -12.0 },
            dir: { x: 0.2, y: 0.08, z: 0.97 },
            turretIndex: 0,
          },
        },
        {
          cue: 'railway_cannon_volley_1',
          position: { x: 2.0, y: 5.8, z: -12.0 },
          intensity: 1.0,
          delaySec: 0.65,
          event: {
            kind: 'cannonFire',
            muzzlePos: { x: 2.0, y: 5.8, z: -12.0 },
            dir: { x: 0.15, y: 0.04, z: 0.98 },
            impactPos: { x: 9.0, y: 1.0, z: 34.0 },
            turretIndex: 0,
          },
        },
        {
          cue: 'railway_cannon_shockwave',
          position: { x: 9.0, y: 1.5, z: 34.0 },
          intensity: 1.0,
          delaySec: 1.15,
          event: { kind: 'cannonImpact', position: { x: 9.0, y: 1.0, z: 34.0 }, radius: 14 },
        },
        {
          cue: 'railway_cannon_post',
          position: { x: 2.0, y: 5.8, z: -12.0 },
          intensity: 0.95,
          delaySec: 0.68,
          event: {
            kind: 'impactPost',
            mode: 'cannon_blast',
            worldPos: { x: 2.0, y: 5.8, z: -12.0 },
            strength: 0.95,
          },
        },
        {
          cue: 'railway_cannon_volley_2',
          position: { x: 4.5, y: 5.8, z: -12.0 },
          intensity: 1.0,
          delaySec: 1.85,
          event: {
            kind: 'cannonFire',
            muzzlePos: { x: 4.5, y: 5.8, z: -12.0 },
            dir: { x: -0.1, y: 0.04, z: 0.99 },
            impactPos: { x: -4.0, y: 1.0, z: 38.0 },
            turretIndex: 1,
          },
        },
        {
          cue: 'railway_cannon_impact_2',
          position: { x: -4.0, y: 1.0, z: 38.0 },
          intensity: 1.0,
          delaySec: 2.35,
          event: { kind: 'cannonImpact', position: { x: -4.0, y: 1.0, z: 38.0 }, radius: 14 },
        },
      ],
      audioCues: [
        { cue: 'cannon_charge', volume: 0.85 },
        { cue: 'railway_cannon_fire', volume: 1.0, delaySec: 0.65 },
        { cue: 'railway_cannon_fire', volume: 0.95, delaySec: 1.85 },
        { cue: 'titan_dissolve_steam', volume: 0.8, delaySec: 2.4 },
      ],
    },
    {
      kind: 'dialogue',
      id: '1b_01_soldier',
      speakerId: 'soldier',
      text: 'This village is completely destroyed.',
      autoAdvanceSec: 3.6,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_soldiers_sweep_ruins',
        position: { x: -4.4, y: 1.85, z: 4.2 },
        target: { x: 1.8, y: 1.45, z: -0.6 },
        fov: 46,
        transition: 'ease',
        blendSec: 0.9,
        letterbox: 1,
        orbitDrift: { x: 0.4, y: -0.05, z: -0.2 },
      },
      actorPoses: [
        {
          actorId: 'soldier',
          pose: 'patrol_ruins',
          expression: 'cold',
          position: { x: 1.4, y: 0, z: 1.2 },
          lookAt: { x: -1.5, y: 0.8, z: -1.0 },
        },
        {
          actorId: 'ahil',
          pose: 'patrol_ruins',
          expression: 'cold',
          position: { x: 2.8, y: 0, z: 0.4 },
          lookAt: { x: 0.0, y: 1.1, z: 0.0 },
        },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'soldier', volume: 0.7 }],
    },
    {
      kind: 'dialogue',
      id: '1b_02_ahil',
      speakerId: 'ahil',
      text: 'Thanks to the new railway line, we stopped them before they reached the inner towns. Nobody knows where they come from... only that they always pour out of the south.',
      autoAdvanceSec: 7.4,
      minDisplaySec: 0.3,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_ahil_pan_cannon',
        position: { x: 0.2, y: 1.75, z: 3.4 },
        target: { x: 2.75, y: 1.55, z: 0.2 },
        fov: 42,
        transition: 'dolly',
        blendSec: 0.9,
        dofFocusDist: 4.1,
        dofAperture: 0.3,
        letterbox: 1,
      },
      actorPoses: [
        { actorId: 'ahil', pose: 'patrol_ruins', expression: 'cold', lookAt: { x: 0.0, y: 1.4, z: 8.0 } },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'ahil', volume: 0.7 }],
    },
    {
      kind: 'cinema',
      id: '1b_beat_breathing',
      durationSec: 1.7,
      skippable: true,
      letterbox: true,
      caption: 'Beneath a charred, tilted wooden almirah, faint ragged breathing stirs the settling ash.',
      camera: {
        shotId: '1b_almirah_breathing_closeup',
        position: { x: -1.6, y: 0.85, z: 1.9 },
        target: { x: 0.0, y: 0.55, z: 0.0 },
        fov: 38,
        transition: 'dolly',
        blendSec: 0.8,
        dofFocusDist: 2.3,
        dofAperture: 0.48,
        letterbox: 1,
      },
      vfxCues: [{ cue: 'ash_dust_drift', position: { x: 0, y: 0.5, z: 0 }, intensity: 0.7 }],
      audioCues: [{ cue: 'ragged_breathing', speaker: 'kreepa', volume: 0.8 }],
    },
    {
      kind: 'dialogue',
      id: '1b_03_soldier_hear',
      speakerId: 'soldier',
      text: "Someone's here. Do you hear breathing?",
      autoAdvanceSec: 3.4,
      minDisplaySec: 0.2,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_soldier_turns_almirah',
        position: { x: -0.6, y: 1.55, z: 2.7 },
        target: { x: 1.35, y: 1.5, z: 1.1 },
        fov: 40,
        transition: 'ease',
        blendSec: 0.45,
        letterbox: 1,
      },
      actorPoses: [
        { actorId: 'soldier', pose: 'patrol_ruins', expression: 'stern', lookAt: { x: 0, y: 0.5, z: 0 } },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'soldier', volume: 0.7 }],
    },
    {
      kind: 'dialogue',
      id: '1b_04_ahil_timber',
      speakerId: 'ahil',
      text: 'Yeah... under that timber.',
      autoAdvanceSec: 3.0,
      minDisplaySec: 0.2,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_ahil_points_timber',
        position: { x: 0.4, y: 1.6, z: 2.6 },
        target: { x: 2.2, y: 1.5, z: 0.5 },
        fov: 40,
        transition: 'ease',
        blendSec: 0.4,
        letterbox: 1,
      },
      actorPoses: [
        { actorId: 'ahil', pose: 'patrol_ruins', expression: 'cold', lookAt: { x: 0, y: 0.5, z: 0 } },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'ahil', volume: 0.7 }],
    },
    {
      kind: 'cinema',
      id: '1b_beat_heave_almirah',
      durationSec: 1.9,
      skippable: true,
      letterbox: true,
      caption: 'The two soldiers brace their shoulders and heave the heavy charred almirah aside, spilling ash across the ground.',
      camera: {
        shotId: '1b_heave_almirah_reveal',
        position: { x: -2.4, y: 1.35, z: 2.4 },
        target: { x: 0.1, y: 0.9, z: 0.0 },
        fov: 44,
        transition: 'dolly',
        blendSec: 0.65,
        shake: 0.25,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'soldier',
          pose: 'heave_timber',
          position: { x: 1.05, y: 0, z: 0.6 },
          lookAt: { x: 0, y: 0.7, z: 0 },
        },
        {
          actorId: 'ahil',
          pose: 'heave_timber',
          position: { x: 1.75, y: 0, z: -0.4 },
          lookAt: { x: 0, y: 0.7, z: 0 },
        },
        {
          actorId: 'almirah',
          pose: 'heave_timber',
          position: { x: -1.8, y: 0, z: -1.6 },
          propState: { almirahState: 'heaved_aside' },
        },
        {
          actorId: 'kreepa',
          pose: 'huddled_rubble',
          expression: 'shocked',
          position: { x: 0.0, y: 0, z: 0.0 },
          lookAt: { x: 1.2, y: 1.4, z: 0.6 },
          visible: true,
          propState: { knifeLocation: 'skirt' },
        },
      ],
      vfxCues: [
        {
          cue: 'almirah_heave_dust_spill',
          position: { x: 0, y: 0.7, z: 0 },
          intensity: 0.85,
          event: { kind: 'shake', trauma: 0.28 },
        },
      ],
      audioCues: [{ cue: 'wood_splinter', volume: 0.75 }],
    },
    {
      kind: 'dialogue',
      id: '1b_05_soldier_found',
      speakerId: 'soldier',
      text: "Found one! It's a girl—she's alive!",
      autoAdvanceSec: 3.4,
      minDisplaySec: 0.2,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_soldier_found_her',
        position: { x: -1.2, y: 1.1, z: 1.8 },
        target: { x: 0.9, y: 1.45, z: 0.5 },
        fov: 42,
        transition: 'ease',
        blendSec: 0.4,
        letterbox: 1,
      },
      actorPoses: [
        { actorId: 'soldier', pose: 'patrol_ruins', expression: 'stern', position: { x: 1.35, y: 0, z: 0.85 } },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'soldier', volume: 0.75 }],
    },
    {
      kind: 'dialogue',
      id: '1b_06_kreepa_parents',
      speakerId: 'kreepa',
      speakerRole: 'Sole Survivor of Krito',
      text: 'Dad?! Mom?! Where are they?! Are they safe—please!',
      autoAdvanceSec: 4.5,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_kreepa_scramble_low',
        position: { x: 1.35, y: 0.95, z: 1.55 },
        target: { x: 0.0, y: 1.05, z: 0.0 },
        fov: 38,
        transition: 'ease',
        blendSec: 0.4,
        dofFocusDist: 2.0,
        dofAperture: 0.45,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'kreepa',
          pose: 'scramble_up',
          expression: 'grief',
          position: { x: 0.0, y: 0, z: 0.0 },
          lookAt: { x: 1.35, y: 1.55, z: 0.85 },
          propState: { knifeLocation: 'skirt' },
        },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'kreepa', volume: 0.8 }],
    },
    {
      kind: 'dialogue',
      id: '1b_07_soldier_destroyed',
      speakerId: 'soldier',
      text: 'The whole village is destroyed. Nobody else made it.',
      autoAdvanceSec: 4.4,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_soldier_cold_looming',
        position: { x: -0.45, y: 0.9, z: 1.1 },
        target: { x: 1.35, y: 1.6, z: 0.85 },
        fov: 40,
        transition: 'cut',
        blendSec: 0,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'soldier', pose: 'patrol_ruins', expression: 'cold' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'soldier', volume: 0.7 }],
    },
    {
      kind: 'dialogue',
      id: '1b_08_kreepa_where',
      speakerId: 'kreepa',
      speakerRole: 'Sole Survivor of Krito',
      text: "Where will I go... where will I go?! There's nobody left for me!",
      autoAdvanceSec: 5.0,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_kreepa_grief_closeup',
        position: { x: 1.05, y: 1.12, z: 1.1 },
        target: { x: 0.0, y: 1.18, z: 0.0 },
        fov: 35,
        transition: 'ease',
        blendSec: 0.45,
        handheldAmp: 0.28,
        dofFocusDist: 1.5,
        dofAperture: 0.52,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'kreepa', pose: 'scramble_up', expression: 'grief' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'kreepa', volume: 0.78 }],
    },
    {
      kind: 'dialogue',
      id: '1b_09_ahil_slave',
      speakerId: 'ahil',
      text: "You'll be a slave. Work for the military.",
      autoAdvanceSec: 3.8,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_ahil_cold_step',
        position: { x: -0.2, y: 1.25, z: 1.5 },
        target: { x: 2.0, y: 1.55, z: -0.2 },
        fov: 38,
        transition: 'ease',
        blendSec: 0.4,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'ahil',
          pose: 'patrol_ruins',
          expression: 'smirk',
          position: { x: 2.05, y: 0, z: -0.25 },
          lookAt: { x: 0.0, y: 1.2, z: 0.0 },
        },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'ahil', volume: 0.75 }],
    },
    {
      kind: 'dialogue',
      id: '1b_10_kreepa_richest',
      speakerId: 'kreepa_angry',
      speakerRole: 'Sole Survivor of Krito',
      text: 'We had two slaves in our farmhouse! We are the richest family in this village!',
      autoAdvanceSec: 5.0,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_kreepa_defiant_glare',
        position: { x: 1.15, y: 1.22, z: 1.05 },
        target: { x: 0.0, y: 1.32, z: 0.0 },
        fov: 36,
        transition: 'cut',
        blendSec: 0,
        dutchRollDeg: -3,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'kreepa',
          pose: 'scramble_up',
          expression: 'defiant',
          propState: { knifeLocation: 'skirt' },
        },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'kreepa_angry', volume: 0.85 }],
    },
    {
      kind: 'dialogue',
      id: '1b_11_soldier_baby',
      speakerId: 'soldier',
      text: "Your village doesn't exist anymore, baby.",
      autoAdvanceSec: 3.6,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_soldier_chains_lift',
        position: { x: -0.3, y: 1.2, z: 1.65 },
        target: { x: 1.15, y: 1.48, z: 0.7 },
        fov: 38,
        transition: 'ease',
        blendSec: 0.35,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'soldier',
          pose: 'hold_chains',
          expression: 'smirk',
          position: { x: 1.15, y: 0, z: 0.7 },
          lookAt: { x: 0, y: 1.25, z: 0 },
          propState: { chainsRaised: true },
        },
      ],
      audioCues: [
        { cue: 'chains_clink', volume: 0.9 },
        { cue: 'dialogue_blip', speaker: 'soldier', volume: 0.75 },
      ],
    },
    {
      kind: 'dialogue',
      id: '1b_12_ahil_laugh',
      speakerId: 'ahil',
      text: "You're just a slave now. Ha ha ha!",
      autoAdvanceSec: 3.6,
      minDisplaySec: 0.2,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_ahil_mocking_laugh',
        position: { x: 0.3, y: 1.38, z: 1.4 },
        target: { x: 2.05, y: 1.56, z: -0.25 },
        fov: 36,
        transition: 'cut',
        blendSec: 0,
        dutchRollDeg: 4,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'ahil', pose: 'patrol_ruins', expression: 'smirk' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'ahil', volume: 0.8 }],
    },
    {
      kind: 'dialogue',
      id: '1b_13_soldier_chains',
      speakerId: 'soldier',
      text: 'Quit crying and hold still—',
      autoAdvanceSec: 2.6,
      minDisplaySec: 0.2,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_soldier_lunge_chains',
        position: { x: -0.65, y: 1.25, z: 1.2 },
        target: { x: 0.85, y: 1.42, z: 0.5 },
        fov: 44,
        transition: 'whip_pan',
        blendSec: 0.18,
        dutchRollDeg: -6,
        shake: 0.22,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'soldier',
          pose: 'lunge_chains',
          expression: 'stern',
          position: { x: 0.82, y: 0, z: 0.45 },
          lookAt: { x: 0.0, y: 1.25, z: 0.0 },
          propState: { chainsRaised: true },
        },
      ],
      audioCues: [
        { cue: 'chains_clink', volume: 0.95 },
        { cue: 'dialogue_blip', speaker: 'soldier', volume: 0.8 },
      ],
    },
    {
      kind: 'dialogue',
      id: '1b_14_kreepa_defiance',
      speakerId: 'kreepa_angry',
      speakerRole: 'Unbroken — Village Krito',
      text: 'I am NOT a slave!',
      autoAdvanceSec: 2.4,
      minDisplaySec: 0.18,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_kreepa_smash_cut_eyes',
        position: { x: 0.72, y: 1.32, z: 0.65 },
        target: { x: 0.0, y: 1.36, z: 0.0 },
        fov: 32,
        transition: 'cut',
        blendSec: 0,
        dutchRollDeg: -8,
        shake: 0.35,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'kreepa',
          pose: 'draw_knife_strike',
          expression: 'furious',
          position: { x: 0.0, y: 0, z: 0.0 },
          lookAt: { x: 0.82, y: 1.4, z: 0.45 },
          propState: { knifeLocation: 'hand' },
        },
      ],
      vfxCues: [
        {
          cue: 'knife_draw_crimson_glint',
          position: { x: 0.22, y: 1.05, z: 0.15 },
          intensity: 1.0,
          event: { kind: 'fovPunch', degrees: -5 },
        },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'kreepa_angry', volume: 0.95 }],
    },
    {
      kind: 'interactive',
      id: '1b_beat_knife_qte',
      beatId: 'knife_defiance_qte',
      letterbox: true,
      objectiveText: 'Draw your hidden dinner knife and strike down Soldier 1!',
      subObjectiveText: 'Press [LMB / SPACE / F] inside the converging crimson ring!',
      camera: {
        shotId: '1b_qte_defiance_freeze',
        position: { x: -0.95, y: 1.35, z: 1.75 },
        target: { x: 0.45, y: 1.32, z: 0.25 },
        fov: 48,
        transition: 'whip_pan',
        blendSec: 0.18,
        dutchRollDeg: -10,
        shake: 0.28,
        letterbox: 0.85,
      },
      actorPoses: [
        {
          actorId: 'kreepa',
          pose: 'draw_knife_strike',
          expression: 'furious',
          position: { x: 0.05, y: 0, z: 0.05 },
          lookAt: { x: 0.82, y: 1.4, z: 0.45 },
          propState: { knifeLocation: 'hand' },
        },
        {
          actorId: 'soldier',
          pose: 'lunge_chains',
          expression: 'shocked',
          position: { x: 0.82, y: 0, z: 0.45 },
          lookAt: { x: 0.05, y: 1.3, z: 0.05 },
          propState: { chainsRaised: true },
        },
      ],
      successCamera: {
        shotId: '1b_qte_strike_impact',
        position: { x: -0.75, y: 1.25, z: 1.55 },
        target: { x: 0.72, y: 1.12, z: 0.4 },
        fov: 54,
        transition: 'cut',
        blendSec: 0,
        dutchRollDeg: 9,
        shake: 0.78,
        letterbox: 1,
      },
      successActorPoses: [
        {
          actorId: 'kreepa',
          pose: 'draw_knife_strike',
          expression: 'defiant',
          position: { x: 0.35, y: 0, z: 0.2 },
          propState: { knifeLocation: 'skirt' },
        },
        {
          actorId: 'soldier',
          pose: 'collapse_ash',
          expression: 'shocked',
          position: { x: 1.05, y: 0, z: 0.65 },
          propState: { chainsRaised: false },
        },
      ],
      successVfxCues: [
        {
          cue: 'ash_fall_plume',
          position: { x: 1.05, y: 0.2, z: 0.65 },
          intensity: 0.9,
          delaySec: 0.25,
        },
      ],
      flagsOnExit: { soldierDefeated: true, hasHiddenKnife: true },
    },
    {
      kind: 'dialogue',
      id: '1b_15_ahil_rifle',
      speakerId: 'ahil',
      text: "You little—! You killed him! I'll blow your head off right here!",
      autoAdvanceSec: 4.4,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_ahil_rifle_aim',
        position: { x: -0.35, y: 1.38, z: 1.15 },
        target: { x: 1.95, y: 1.54, z: -0.25 },
        fov: 42,
        transition: 'whip_pan',
        blendSec: 0.2,
        dutchRollDeg: 6,
        shake: 0.35,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'ahil',
          pose: 'aim_rifle_head',
          expression: 'furious',
          position: { x: 1.85, y: 0, z: -0.25 },
          lookAt: { x: 0.35, y: 1.35, z: 0.2 },
          propState: { rifleAimed: true },
        },
      ],
      audioCues: [
        { cue: 'rifle_cock', volume: 0.95 },
        { cue: 'dialogue_blip', speaker: 'ahil', volume: 0.9 },
      ],
    },
    {
      kind: 'cinema',
      id: '1b_beat_general_intervene',
      durationSec: 2.1,
      skippable: true,
      letterbox: true,
      caption: 'A heavy leather-gloved hand slams down from beside the train, shoving Ahil’s rifle barrel skyward.',
      camera: {
        shotId: '1b_general_hero_reveal',
        position: { x: 0.55, y: 1.05, z: 1.45 },
        target: { x: 2.15, y: 1.72, z: -1.1 },
        fov: 40,
        transition: 'dolly',
        blendSec: 0.65,
        dutchRollDeg: 0,
        shake: 0.35,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'general',
          pose: 'shove_rifle_up',
          expression: 'stoic',
          position: { x: 2.25, y: 0, z: -1.05 },
          lookAt: { x: 1.85, y: 1.55, z: -0.25 },
          visible: true,
        },
        {
          actorId: 'ahil',
          pose: 'shove_rifle_up',
          expression: 'shocked',
          propState: { rifleAimed: false },
        },
      ],
      vfxCues: [
        {
          cue: 'gloved_shove_dust',
          position: { x: 1.85, y: 1.65, z: -0.35 },
          intensity: 0.7,
          event: { kind: 'shake', trauma: 0.32 },
        },
      ],
      audioCues: [{ cue: 'gloved_shove', volume: 0.9 }],
    },
    {
      kind: 'dialogue',
      id: '1b_16_general_lower',
      speakerId: 'general',
      text: 'Lower your gun, Ahil.',
      autoAdvanceSec: 3.1,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_general_closeup',
        position: { x: 0.95, y: 1.62, z: 0.35 },
        target: { x: 2.25, y: 1.76, z: -1.05 },
        fov: 36,
        transition: 'ease',
        blendSec: 0.4,
        dofFocusDist: 1.9,
        dofAperture: 0.42,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'general', pose: 'command_stance', expression: 'stern' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'general', volume: 0.8 }],
    },
    {
      kind: 'dialogue',
      id: '1b_17_ahil_murdered',
      speakerId: 'ahil',
      text: 'Sir! This filthy brat just murdered—',
      autoAdvanceSec: 3.4,
      minDisplaySec: 0.2,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_ahil_seething',
        position: { x: 0.55, y: 1.52, z: 0.9 },
        target: { x: 1.85, y: 1.58, z: -0.25 },
        fov: 38,
        transition: 'cut',
        blendSec: 0,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'ahil', pose: 'shove_rifle_up', expression: 'furious' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'ahil', volume: 0.8 }],
    },
    {
      kind: 'dialogue',
      id: '1b_18_general_shutup',
      speakerId: 'general',
      text: 'Shut up. Put her on the train.',
      autoAdvanceSec: 3.4,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_general_unblinking',
        position: { x: 1.05, y: 1.68, z: 0.25 },
        target: { x: 2.25, y: 1.76, z: -1.05 },
        fov: 34,
        transition: 'cut',
        blendSec: 0,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'general', pose: 'command_stance', expression: 'stern' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'general', volume: 0.85 }],
    },
    {
      kind: 'dialogue',
      id: '1b_19_ahil_butsir',
      speakerId: 'ahil',
      text: 'But sir—!',
      autoAdvanceSec: 2.4,
      minDisplaySec: 0.18,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_ahil_protest',
        position: { x: 0.65, y: 1.54, z: 0.85 },
        target: { x: 1.85, y: 1.58, z: -0.25 },
        fov: 38,
        transition: 'cut',
        blendSec: 0,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'ahil', pose: 'shove_rifle_up', expression: 'furious' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'ahil', volume: 0.8 }],
    },
    {
      kind: 'dialogue',
      id: '1b_20_general_now',
      speakerId: 'general',
      text: 'Now.',
      autoAdvanceSec: 2.8,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '1b_general_now_tight',
        position: { x: 1.25, y: 1.72, z: 0.05 },
        target: { x: 2.25, y: 1.78, z: -1.05 },
        fov: 30,
        transition: 'cut',
        blendSec: 0,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'general', pose: 'command_stance', expression: 'cold' }],
      audioCues: [
        { cue: 'dialogue_blip', speaker: 'general', volume: 0.9 },
        { cue: 'train_whistle', volume: 0.75, delaySec: 0.45 },
      ],
      codexUnlocks: [
        'char_general',
        'char_soldier_one',
        'fac_railway_cannons',
        'fac_frontier_conscription',
      ],
    },
  ],
};

// ──────────────────────────────────────────────────────────────────────────────
// SCENE 2: THE ARMORED TRAIN
// ──────────────────────────────────────────────────────────────────────────────
export const SCENE_2_SCRIPT: StorySceneScript = {
  chapterId: 'scene_2_armored_train',
  environmentId: 'armored_train',
  banner: 'ACT I — SCENE 2 // THE ARMORED TRAIN — BOUND SOUTH',
  title: 'The Armored Train',
  initialMood: 'armored_train',
  initialAmbience: 'moving_train_car',
  nextChapterId: 'scene_3_garrison_yard',
  initialFlags: {
    hasHiddenKnife: true,
    hasGasRig: false,
    hasBlades: false,
    soldierDefeated: true,
    knifeConfiscated: false,
  },
  skipSummaryFlags: {
    hasHiddenKnife: false,
    knifeConfiscated: true,
  },
  skipCodexUnlocks: [
    SHADOW_FILE_CODEX_ID,
    'loc_southern_garrison',
    'fac_gas_rig_engineering',
  ],
  steps: [
    {
      kind: 'dialogue',
      id: '2_00_intro',
      speakerId: 'narrator',
      speakerName: 'Armored Troop Car',
      speakerRole: 'Hurtling South Through Basalt Canyon',
      text: 'Inside a dim, rattling steel troop car bound south, an overhead cage lantern swings across riveted walls. Across the aisle, Ahil glares in cold venom as the bulkhead slides open for the General.',
      autoAdvanceSec: 6.0,
      minDisplaySec: 0.3,
      letterbox: true,
      blocking: true,
      musicMood: 'armored_train',
      ambience: 'moving_train_car',
      camera: {
        shotId: '2_train_aisle_push',
        position: { x: -4.2, y: 1.58, z: 0.05 },
        target: { x: 2.8, y: 1.45, z: 0.0 },
        fov: 46,
        transition: 'dolly',
        blendSec: 1.6,
        handheldAmp: 0.25,
        letterbox: 1,
        orbitDrift: { x: 0.85, y: -0.04, z: 0.0 },
      },
      actorPoses: [
        {
          actorId: 'kreepa',
          pose: 'seated_train',
          expression: 'defiant',
          position: { x: -0.8, y: 0, z: -1.15 },
          lookAt: { x: 2.2, y: 1.6, z: 0.0 },
          propState: { knifeLocation: 'confiscated' },
        },
        {
          actorId: 'ahil',
          pose: 'glare_train',
          expression: 'furious',
          position: { x: -0.3, y: 0, z: 1.18 },
          lookAt: { x: -0.8, y: 1.15, z: -1.15 },
        },
        {
          actorId: 'general',
          pose: 'walk_aisle',
          expression: 'stoic',
          position: { x: 2.4, y: 0, z: 0.0 },
          lookAt: { x: -0.8, y: 1.15, z: -1.15 },
        },
        {
          actorId: 'train_door',
          pose: 'command_stance',
          position: { x: 5.4, y: 0, z: 0.0 },
          propState: { trainDoorOpen: true },
        },
      ],
      vfxCues: [{ cue: 'train_canyon_dust_streaks', position: { x: 0, y: 1.6, z: 0 }, intensity: 0.75 }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'narrator', volume: 0.5 }],
    },
    {
      kind: 'dialogue',
      id: '2_01_kreepa',
      speakerId: 'kreepa',
      speakerRole: 'Prisoner — Armored Troop Car',
      text: "Why didn't you let him kill me?",
      autoAdvanceSec: 3.6,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '2_kreepa_lantern_swing',
        position: { x: 0.65, y: 1.24, z: 0.25 },
        target: { x: -0.8, y: 1.18, z: -1.12 },
        fov: 36,
        transition: 'ease',
        blendSec: 0.5,
        handheldAmp: 0.22,
        dofFocusDist: 2.0,
        dofAperture: 0.46,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'kreepa', pose: 'seated_train', expression: 'defiant' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'kreepa', volume: 0.75 }],
    },
    {
      kind: 'dialogue',
      id: '2_02_general_reason',
      speakerId: 'general',
      text: "I saved you for a reason I can't tell you.",
      autoAdvanceSec: 4.2,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '2_general_half_lit',
        position: { x: 0.1, y: 1.56, z: -0.55 },
        target: { x: 1.95, y: 1.72, z: 0.0 },
        fov: 36,
        transition: 'ease',
        blendSec: 0.55,
        handheldAmp: 0.18,
        dofFocusDist: 2.0,
        dofAperture: 0.42,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'general',
          pose: 'command_stance',
          expression: 'stoic',
          position: { x: 1.85, y: 0, z: 0.0 },
          lookAt: { x: -0.8, y: 1.18, z: -1.12 },
        },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'general', volume: 0.8 }],
    },
    {
      kind: 'dialogue',
      id: '2_03_general_warning',
      speakerId: 'general',
      text: "Ahil—the one standing right beside the bastard you killed—is going to kill you. And don't think for a second you'll get saved.",
      autoAdvanceSec: 6.6,
      minDisplaySec: 0.3,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '2_ahil_glance_to_general',
        position: { x: -1.65, y: 1.48, z: -0.65 },
        target: { x: 0.85, y: 1.52, z: 0.65 },
        fov: 40,
        transition: 'dolly',
        blendSec: 0.85,
        handheldAmp: 0.22,
        letterbox: 1,
        orbitDrift: { x: 0.35, y: 0.05, z: -0.15 },
      },
      actorPoses: [
        { actorId: 'ahil', pose: 'glare_train', expression: 'furious' },
        { actorId: 'general', pose: 'command_stance', expression: 'cold' },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'general', volume: 0.82 }],
    },
    {
      kind: 'dialogue',
      id: '2_04_general_knife',
      speakerId: 'general',
      text: 'Your knife is not in your skirt. You can check.',
      autoAdvanceSec: 4.4,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '2_general_cold_drop',
        position: { x: 0.25, y: 1.58, z: -0.45 },
        target: { x: 1.85, y: 1.72, z: 0.0 },
        fov: 34,
        transition: 'cut',
        blendSec: 0,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'general', pose: 'command_stance', expression: 'cold' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'general', volume: 0.85 }],
    },
    {
      kind: 'interactive',
      id: '2_beat_check_skirt',
      beatId: 'check_skirt_empty',
      letterbox: true,
      objectiveText: 'Check the hidden fold beneath your skirt',
      subObjectiveText: 'Press [E / CLICK] to feel for your steel knife.',
      camera: {
        shotId: '2_kreepa_check_skirt_prompt',
        position: { x: 0.45, y: 1.05, z: -0.05 },
        target: { x: -0.8, y: 0.92, z: -1.15 },
        fov: 38,
        transition: 'ease',
        blendSec: 0.4,
        handheldAmp: 0.28,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'kreepa',
          pose: 'seated_train',
          expression: 'alarmed',
          propState: { knifeLocation: 'confiscated' },
        },
      ],
      successCamera: {
        shotId: '2_ahil_smirk_door_slam',
        position: { x: -1.4, y: 1.35, z: -0.4 },
        target: { x: 1.6, y: 1.45, z: 0.55 },
        fov: 46,
        transition: 'whip_pan',
        blendSec: 0.28,
        dutchRollDeg: 5,
        shake: 0.55,
        letterbox: 1,
      },
      successActorPoses: [
        {
          actorId: 'kreepa',
          pose: 'check_skirt_shock',
          expression: 'shocked',
          propState: { knifeLocation: 'confiscated' },
        },
        {
          actorId: 'ahil',
          pose: 'smirk_train',
          expression: 'smirk',
        },
        {
          actorId: 'general',
          pose: 'walk_aisle',
          expression: 'stoic',
          position: { x: 5.1, y: 0, z: 0.0 },
          visible: false,
        },
        {
          actorId: 'train_door',
          pose: 'command_stance',
          position: { x: 5.4, y: 0, z: 0.0 },
          propState: { trainDoorOpen: false },
        },
      ],
      successAudioCues: [{ cue: 'train_whistle', volume: 0.7, delaySec: 0.65 }],
      flagsOnExit: { hasHiddenKnife: false, knifeConfiscated: true },
      codexUnlocks: [
        SHADOW_FILE_CODEX_ID,
        'loc_southern_garrison',
        'fac_gas_rig_engineering',
      ],
    },
    {
      kind: 'dialogue',
      id: '2_05_narrator_south',
      speakerId: 'narrator',
      speakerName: 'Bound South',
      speakerRole: 'Shadow File Unlocked in Lore Codex',
      text: 'The heavy steel bulkhead slams shut and bolts home. Weaponless beneath Ahil’s cold smirk, Kreepa rides into the canyon dark—straight toward the Gas Rig Training Yard.',
      autoAdvanceSec: 5.8,
      minDisplaySec: 0.35,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '2_blackout_bulkhead',
        position: { x: 0.2, y: 1.38, z: 0.0 },
        target: { x: 5.4, y: 1.38, z: 0.0 },
        fov: 44,
        transition: 'dolly',
        blendSec: 1.4,
        handheldAmp: 0.3,
        letterbox: 1,
      },
      audioCues: [{ cue: 'dialogue_blip', speaker: 'narrator', volume: 0.5 }],
    },
  ],
};

// ──────────────────────────────────────────────────────────────────────────────
// SCENE 3: SOUTHERN GARRISON — GAS RIG TRAINING YARD & SOUTHERN BREACH
// ──────────────────────────────────────────────────────────────────────────────
const SCENE_3_MILESTONE_CALLOUTS: Readonly<
  Partial<Record<Scene3MilestoneId, readonly DialogueStoryStep[]>>
> = {
  garrison_rig_equipped: [
    {
      kind: 'dialogue',
      id: '3_callout_hooks',
      speakerId: 'soldier',
      speakerName: 'Garrison Quartermaster',
      speakerRole: 'Gas Rig Engineering Corps',
      text: 'Gas Rig locked! Fire independent left and right grapple hooks with [Q] and [E], reel tight with [F] or [SPACE], and hit [SHIFT] to ignite pressurized thrusters through all five aerial gate rings!',
      autoAdvanceSec: 6.8,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      milestoneTrigger: 'garrison_rig_equipped',
      flagsOnEnter: { hasGasRig: true },
      objectiveText: 'Clear the Gas Rig Aerial Flight Course',
      subObjectiveText: 'Fire [Q]/[E] hooks, boost [SHIFT] through 5 aerial rings, and wall-kick monoliths.',
      audioCues: [{ cue: 'dialogue_blip', speaker: 'soldier', volume: 0.7 }],
    },
  ],
  garrison_hooks_fired: [
    {
      kind: 'dialogue',
      id: '3_callout_wallkick',
      speakerId: 'soldier',
      speakerName: 'Garrison Quartermaster',
      speakerRole: 'Gas Rig Engineering Corps',
      text: 'Good swing! Press [SHIFT] mid-arc to punch past 50 m/s, and kick off the stone grapple towers with [WASD + SPACE] to hold altitude!',
      autoAdvanceSec: 5.4,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      milestoneTrigger: 'garrison_hooks_fired',
      audioCues: [{ cue: 'dialogue_blip', speaker: 'soldier', volume: 0.65 }],
    },
  ],
  garrison_rings_cleared: [
    {
      kind: 'dialogue',
      id: '3_callout_blades_claim',
      speakerId: 'soldier',
      speakerName: 'Garrison Quartermaster',
      speakerRole: 'Gas Rig Engineering Corps',
      text: 'All five aerial rings cleared! Not bad for a canyon farmer. Claim twin frontier steel blades at the weapon rack—time for Twin-Blade Mastery!',
      autoAdvanceSec: 5.8,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      milestoneTrigger: 'garrison_rings_cleared',
      objectiveText: 'Claim Twin Frontier Blades at the Weapon Rack',
      subObjectiveText: 'Equip blades and sever all 4 timber titan dummies.',
      audioCues: [{ cue: 'dialogue_blip', speaker: 'soldier', volume: 0.75 }],
    },
  ],
  garrison_blades_claimed: [
    {
      kind: 'dialogue',
      id: '3_callout_dummy_drill',
      speakerId: 'soldier',
      speakerName: 'Garrison Quartermaster',
      speakerRole: 'Gas Rig Engineering Corps',
      text: 'Lock a timber titan with [TAB], swing behind its glowing nape, and slash inside the converging Gold Ring with [LMB]! Test Blade Arts [1][2][3] and swap dulled steel with [R].',
      autoAdvanceSec: 6.6,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      milestoneTrigger: 'garrison_blades_claimed',
      flagsOnEnter: { hasBlades: true },
      objectiveText: 'Sever 4 Timber Titan Dummies',
      subObjectiveText: '[TAB] Smart Sling -> Flank Behind -> [LMB] Gold Ring Nape Sever!',
      audioCues: [{ cue: 'dialogue_blip', speaker: 'soldier', volume: 0.75 }],
    },
  ],
  garrison_ahil_sabotage: [
    {
      kind: 'dialogue',
      id: '3_callout_ahil_sabotage',
      speakerId: 'ahil',
      speakerRole: 'Armored Railway Trooper — Command Catwalk',
      text: "Drills are over, little murderer! I blew your gas conduits—let's see you fly through scalding steam while I line up this rifle shot!",
      autoAdvanceSec: 5.8,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      milestoneTrigger: 'garrison_ahil_sabotage',
      musicMood: 'breach_combat',
      musicFadeSec: 0.8,
      objectiveText: 'Survive Ahil’s Ambush & Shatter the Sabotaged Valves',
      subObjectiveText: 'Stay airborne above steam geysers, dodge rifle sights, and drive Ahil off the catwalk!',
      audioCues: [
        { cue: 'sabotage_zap', volume: 0.9 },
        { cue: 'dialogue_blip', speaker: 'ahil', volume: 0.85 },
      ],
    },
    {
      kind: 'dialogue',
      id: '3_callout_kreepa_retort',
      speakerId: 'kreepa_angry',
      speakerRole: 'Gas Rig Recruit — Southern Garrison',
      text: "Hide behind rifles and ruptured valves all you want, Ahil—I'm coming straight up there!",
      autoAdvanceSec: 4.4,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      milestoneTrigger: 'garrison_ahil_sabotage',
      audioCues: [{ cue: 'dialogue_blip', speaker: 'kreepa_angry', volume: 0.85 }],
    },
  ],
  garrison_ahil_repelled: [
    {
      kind: 'dialogue',
      id: '3_callout_ahil_repelled',
      speakerId: 'ahil',
      speakerRole: 'Armored Railway Trooper',
      text: "Tch—! Don't get cocky, Krito brat! Hear that alarm?! The southern pass just broke!",
      autoAdvanceSec: 4.8,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      milestoneTrigger: 'garrison_ahil_repelled',
      flagsOnEnter: { ahilRepelled: true },
      audioCues: [{ cue: 'dialogue_blip', speaker: 'ahil', volume: 0.8 }],
    },
  ],
  garrison_breach_started: [
    {
      kind: 'dialogue',
      id: '3_callout_breach_alarm',
      speakerId: 'soldier',
      speakerName: 'Garrison Watch Officer',
      speakerRole: 'Southern Breach Rampart',
      text: 'SOUTHERN BREACH! Titan Runners pouring through the canyon gate—and a fifteen-meter Armored Colossus right behind them!',
      autoAdvanceSec: 5.4,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      milestoneTrigger: 'garrison_breach_started',
      musicMood: 'breach_combat',
      musicFadeSec: 0.6,
      flagsOnEnter: { breachActive: true },
      objectiveText: 'Defend the Southern Breach & Slay the Armored Colossus',
      subObjectiveText: 'Carve Runners to fill Artillery Charge, then press [G] for Railway Cannon Barrage!',
      audioCues: [
        { cue: 'colossus_awaken', volume: 0.95 },
        { cue: 'dialogue_blip', speaker: 'soldier', volume: 0.85 },
      ],
    },
    {
      kind: 'dialogue',
      id: '3_callout_general_artillery',
      speakerId: 'general',
      text: 'Armored Railway Battery is on the Garrison spur! Cut down the Runners to pressurize target charge—then press [G] to call the Railway Cannon Barrage and crack that Colossus’s armor!',
      autoAdvanceSec: 6.6,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      milestoneTrigger: 'garrison_breach_started',
      audioCues: [{ cue: 'dialogue_blip', speaker: 'general', volume: 0.85 }],
    },
  ],
  garrison_colossus_exposed: [
    {
      kind: 'dialogue',
      id: '3_callout_colossus_exposed',
      speakerId: 'kreepa_angry',
      speakerRole: 'Hunter of the Southern Breach',
      text: 'The railway cannon blew its bone armor apart! Its glowing nape is wide open—finishing it NOW!',
      autoAdvanceSec: 4.8,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      milestoneTrigger: 'garrison_colossus_exposed',
      objectiveText: 'Sever the Armored Colossus’s Exposed Nape!',
      subObjectiveText: 'Hook high ([Q]/[E]) and execute a Gold Ring Nape Sever ([LMB])!',
      audioCues: [{ cue: 'dialogue_blip', speaker: 'kreepa_angry', volume: 0.9 }],
    },
  ],
  garrison_breach_victory: [
    {
      kind: 'dialogue',
      id: '3_callout_victory_finale',
      speakerId: 'kreepa',
      speakerRole: 'Hunter of the Southern Breach',
      text: "Village Krito is ash... and I will never wear their chains. As long as beasts pour out of the south, my blades won't stop.",
      autoAdvanceSec: 5.8,
      minDisplaySec: 0.3,
      letterbox: true,
      blocking: true,
      milestoneTrigger: 'garrison_breach_victory',
      musicMood: 'victory_stinger',
      audioCues: [{ cue: 'dialogue_blip', speaker: 'kreepa', volume: 0.85 }],
    },
  ],
};

export const SCENE_3_SCRIPT: StorySceneScript = {
  chapterId: 'scene_3_garrison_yard',
  environmentId: 'garrison_yard',
  banner: 'ACT I — SCENE 3 // SOUTHERN GARRISON: GAS RIG TRAINING YARD',
  title: 'Southern Garrison — Gas Rig Training Yard & Southern Breach',
  initialMood: 'garrison_drill',
  initialAmbience: 'garrison_wind',
  nextChapterId: null,
  initialFlags: {
    hasHiddenKnife: false,
    hasGasRig: false,
    hasBlades: false,
    knifeConfiscated: true,
    ahilRepelled: false,
    breachActive: false,
  },
  skipSummaryFlags: {
    hasGasRig: true,
    hasBlades: true,
  },
  skipCodexUnlocks: [],
  steps: [
    {
      kind: 'dialogue',
      id: '3_00_intro',
      speakerId: 'narrator',
      speakerName: 'Southern Garrison',
      speakerRole: 'Gas Rig Training Yard',
      text: 'Fortified ochre stone walls and twenty-six-meter timber grapple towers rise against the southern canyon wind. Weaponless, Kreepa steps off the armored rail spur into the proving yard.',
      autoAdvanceSec: 5.6,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      musicMood: 'garrison_drill',
      ambience: 'garrison_wind',
      objectiveText: 'Report to the Gas Rig Training Yard',
      camera: {
        shotId: '3_garrison_yard_establish',
        position: { x: 0.0, y: 12.0, z: 34.0 },
        target: { x: 0.0, y: 5.5, z: -18.0 },
        fov: 54,
        transition: 'dolly',
        blendSec: 1.5,
        letterbox: 1,
        orbitDrift: { x: 0.0, y: -2.0, z: -5.0 },
      },
      actorPoses: [
        {
          actorId: 'kreepa',
          pose: 'gas_rig_ready',
          expression: 'defiant',
          position: { x: 0.0, y: 0, z: 22.0 },
          lookAt: { x: 0.0, y: 4.0, z: -8.0 },
          propState: { gasRigEquipped: false, bladesEquipped: false, knifeLocation: 'confiscated' },
        },
        {
          actorId: 'ahil',
          pose: 'catwalk_taunt',
          expression: 'smirk',
          position: { x: -16.0, y: 11.5, z: 4.0 },
          lookAt: { x: 0.0, y: 1.5, z: 22.0 },
        },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'narrator', volume: 0.5 }],
    },
    {
      kind: 'dialogue',
      id: '3_01_ahil_stalk',
      speakerId: 'ahil',
      speakerRole: 'Armored Railway Trooper — Command Catwalk',
      text: "No knife. No daddy's coin. Let's see how long Krito's richest brat lasts without steel.",
      autoAdvanceSec: 4.4,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '3_ahil_catwalk_low',
        position: { x: -11.5, y: 8.8, z: 10.5 },
        target: { x: -16.0, y: 12.8, z: 4.0 },
        fov: 40,
        transition: 'ease',
        blendSec: 0.55,
        letterbox: 1,
      },
      actorPoses: [{ actorId: 'ahil', pose: 'catwalk_taunt', expression: 'smirk' }],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'ahil', volume: 0.8 }],
    },
    {
      kind: 'dialogue',
      id: '3_02_quartermaster_rig',
      speakerId: 'soldier',
      speakerName: 'Garrison Quartermaster',
      speakerRole: 'Gas Rig Engineering Corps',
      text: "Quit gawking and strap into the Gas Rig. Dual grapple winches on [Q] and [E], pressurized thruster on [SHIFT]. If you don't clear the aerial gate rings, you don't earn blades.",
      autoAdvanceSec: 6.2,
      minDisplaySec: 0.25,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '3_quartermaster_fitting',
        position: { x: 3.4, y: 2.1, z: 23.2 },
        target: { x: 0.0, y: 1.5, z: 21.5 },
        fov: 44,
        transition: 'ease',
        blendSec: 0.55,
        letterbox: 1,
      },
      flagsOnExit: { hasGasRig: true },
      audioCues: [{ cue: 'dialogue_blip', speaker: 'soldier', volume: 0.75 }],
    },
    {
      kind: 'dialogue',
      id: '3_03_kreepa_vow',
      speakerId: 'kreepa_angry',
      speakerRole: 'Gas Rig Recruit — Southern Garrison',
      text: "Give me the harness. I'll fly circles around all of you.",
      autoAdvanceSec: 3.6,
      minDisplaySec: 0.2,
      letterbox: true,
      blocking: true,
      camera: {
        shotId: '3_kreepa_harness_lock',
        position: { x: 1.4, y: 1.45, z: 20.2 },
        target: { x: 0.0, y: 1.38, z: 22.0 },
        fov: 38,
        transition: 'ease',
        blendSec: 0.4,
        letterbox: 1,
      },
      actorPoses: [
        {
          actorId: 'kreepa',
          pose: 'gas_rig_ready',
          expression: 'defiant',
          propState: { gasRigEquipped: true, bladesEquipped: false },
        },
      ],
      audioCues: [{ cue: 'dialogue_blip', speaker: 'kreepa_angry', volume: 0.85 }],
    },
    {
      kind: 'gameplay_gate',
      id: '3_gate_flight_course',
      milestoneId: 'garrison_rings_cleared',
      objectiveText: 'Phase 3.1 — Gas Rig Aerial Flight Course',
      subObjectiveText: 'Fire [Q]/[E] grapple hooks, boost [SHIFT] through 5 aerial gate rings, and wall-kick monoliths.',
      flagsOnEnter: { hasGasRig: true },
    },
    {
      kind: 'gameplay_gate',
      id: '3_gate_blade_mastery',
      milestoneId: 'garrison_dummies_cleared',
      objectiveText: 'Phase 3.2 — Twin-Blade Mastery',
      subObjectiveText: 'Claim twin blades and sever 4 timber titan dummies inside the Gold Ring ([TAB] -> [LMB]).',
      flagsOnEnter: { hasGasRig: true, hasBlades: true },
    },
    {
      kind: 'gameplay_gate',
      id: '3_gate_ahil_ambush',
      milestoneId: 'garrison_ahil_repelled',
      objectiveText: 'Phase 3.3 — Ahil’s Ambush & Sabotage',
      subObjectiveText: 'Evade ruptured gas valves and sniper fire; shatter the sabotaged valves to drive Ahil back!',
      musicMood: 'breach_combat',
    },
    {
      kind: 'gameplay_gate',
      id: '3_gate_southern_breach',
      milestoneId: 'garrison_breach_victory',
      objectiveText: 'Phase 3.4 — Southern Breach & Armored Colossus',
      subObjectiveText: 'Slay the Runner pack, call Railway Cannon Barrages ([G]), and sever the Colossus’s nape!',
      musicMood: 'breach_combat',
      flagsOnEnter: { breachActive: true },
    },
  ],
  milestoneCallouts: SCENE_3_MILESTONE_CALLOUTS,
};

// ──────────────────────────────────────────────────────────────────────────────
// FRONTIER MODES (Lightweight non-blocking opener comms for instant replayability)
// ──────────────────────────────────────────────────────────────────────────────
export const FRONTIER_MODE_SCRIPTS: Readonly<
  Record<'mode_training_yard' | 'mode_canyon_breach' | 'mode_endless_hunt', StorySceneScript>
> = {
  mode_training_yard: {
    chapterId: 'mode_training_yard',
    environmentId: 'garrison_yard',
    banner: 'FRONTIER MODE // GAS RIG TRAINING YARD — FREE DRILL',
    title: 'Gas Rig Training Yard',
    initialMood: 'garrison_drill',
    initialAmbience: 'garrison_wind',
    nextChapterId: null,
    initialFlags: { hasGasRig: true, hasBlades: true },
    skipSummaryFlags: { hasGasRig: true, hasBlades: true },
    skipCodexUnlocks: [],
    steps: [
      {
        kind: 'dialogue',
        id: 'mode_train_01',
        speakerId: 'soldier',
        speakerName: 'Garrison Quartermaster',
        speakerRole: 'Free Practice — Unlimited Gas & Targets',
        text: 'Training yard is live. Practice dual grapple hooks [Q]/[E], pressurized boost [SHIFT], wall-kicks, Blade Arts [1][2][3], and Gold Ring severs at your own pace.',
        autoAdvanceSec: 5.8,
        minDisplaySec: 0.2,
        letterbox: false,
        blocking: false,
        objectiveText: 'Free Practice — Aerial Rings & Timber Titan Dummies',
      },
    ],
  },
  mode_canyon_breach: {
    chapterId: 'mode_canyon_breach',
    environmentId: 'canyon_rubble',
    banner: 'FRONTIER MODE // CANYON RAILWAY DEFENSE',
    title: 'Canyon Railway Defense',
    initialMood: 'breach_combat',
    initialAmbience: 'canyon_dusk_ash',
    nextChapterId: null,
    initialFlags: { hasGasRig: true, hasBlades: true, breachActive: true },
    skipSummaryFlags: { hasGasRig: true, hasBlades: true, breachActive: true },
    skipCodexUnlocks: [],
    steps: [
      {
        kind: 'dialogue',
        id: 'mode_canyon_01',
        speakerId: 'general',
        text: 'Stampede waves incoming along the basalt rail line. Hold the embankment and call Railway Cannon Volleys [G] whenever artillery pressure hits peak!',
        autoAdvanceSec: 5.5,
        minDisplaySec: 0.2,
        letterbox: false,
        blocking: false,
        objectiveText: 'Defend the Armored Railway Line from Escalating Waves',
      },
    ],
  },
  mode_endless_hunt: {
    chapterId: 'mode_endless_hunt',
    environmentId: 'garrison_yard',
    banner: 'FRONTIER MODE // SOUTHERN FRONTIER — ENDLESS TITAN HUNT',
    title: 'Southern Frontier — Endless Hunt',
    initialMood: 'breach_combat',
    initialAmbience: 'garrison_wind',
    nextChapterId: null,
    initialFlags: { hasGasRig: true, hasBlades: true, breachActive: true },
    skipSummaryFlags: { hasGasRig: true, hasBlades: true, breachActive: true },
    skipCodexUnlocks: [],
    steps: [
      {
        kind: 'dialogue',
        id: 'mode_endless_01',
        speakerId: 'kreepa_angry',
        speakerRole: 'Frontier Hunter',
        text: 'They keep pouring out of the south... fine. Let them come. Every sever earns steel and merit.',
        autoAdvanceSec: 4.8,
        minDisplaySec: 0.2,
        letterbox: false,
        blocking: false,
        objectiveText: 'Survive Infinite Escalating Titan Waves & Farm Merit',
      },
    ],
  },
};

export const ACT1_SCRIPTS: Readonly<Record<ChapterId, StorySceneScript>> = {
  scene_1a_krito_feast: SCENE_1A_SCRIPT,
  scene_1b_railway_rubble: SCENE_1B_SCRIPT,
  scene_2_armored_train: SCENE_2_SCRIPT,
  scene_3_garrison_yard: SCENE_3_SCRIPT,
  mode_training_yard: FRONTIER_MODE_SCRIPTS.mode_training_yard,
  mode_canyon_breach: FRONTIER_MODE_SCRIPTS.mode_canyon_breach,
  mode_endless_hunt: FRONTIER_MODE_SCRIPTS.mode_endless_hunt,
};

export function getSceneScript(chapterId: ChapterId): StorySceneScript {
  return ACT1_SCRIPTS[chapterId];
}

/**
 * Maps Section 9.1 QA deterministic test states to exact (chapterId, beatId) targets
 * so `window.__THREE_GAME_TEST_HOOKS__.setState(...)` can snap directly to any story moment.
 */
export const QA_STORY_STATE_PRESETS: Readonly<
  Record<string, { chapterId: ChapterId; stepId: string }>
> = {
  'scene-1a-feast': { chapterId: 'scene_1a_krito_feast', stepId: '1a_02_mom' },
  'scene-1a-knife': { chapterId: 'scene_1a_krito_feast', stepId: '1a_beat_knife_hide' },
  'scene-1a-hallway': { chapterId: 'scene_1a_krito_feast', stepId: '1a_beat_hallway_escape' },
  'scene-1a-almirah': { chapterId: 'scene_1a_krito_feast', stepId: '1a_beat_almirah_dive' },
  'scene-1b-rubble': { chapterId: 'scene_1b_railway_rubble', stepId: '1b_02_ahil' },
  'scene-1b-qte': { chapterId: 'scene_1b_railway_rubble', stepId: '1b_beat_knife_qte' },
  'scene-2-train': { chapterId: 'scene_2_armored_train', stepId: '2_03_general_warning' },
  'scene-2-skirt': { chapterId: 'scene_2_armored_train', stepId: '2_beat_check_skirt' },
  'scene-3-training': { chapterId: 'scene_3_garrison_yard', stepId: '3_gate_flight_course' },
  'scene-3-combat': { chapterId: 'scene_3_garrison_yard', stepId: '3_gate_southern_breach' },
};
