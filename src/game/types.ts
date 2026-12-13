export type GamePhase =
  | 'loading'
  | 'title'
  | 'cutscene'
  | 'playing'
  | 'qte'
  | 'paused'
  | 'victory'
  | 'defeat';

export type ChapterId =
  | 'scene_1a_krito_feast'
  | 'scene_1b_railway_rubble'
  | 'scene_2_armored_train'
  | 'scene_3_garrison_yard'
  | 'mode_training_yard'
  | 'mode_canyon_breach'
  | 'mode_endless_hunt';

export type ChapterCategory = 'story' | 'frontier';

export type SceneEnvironmentId =
  | 'farmhouse'
  | 'canyon_rubble'
  | 'armored_train'
  | 'garrison_yard';

export type QualityTier = 'high' | 'mid' | 'low';

export type SpeakerId =
  | 'kreepa'
  | 'kreepa_angry'
  | 'ahil'
  | 'general'
  | 'dad'
  | 'mom'
  | 'soldier'
  | 'narrator';

export type InteractiveBeatId =
  | 'knife_hide'
  | 'hallway_escape'
  | 'almirah_dive'
  | 'knife_defiance_qte'
  | 'check_skirt_empty';

export type TitanArchetype =
  | 'timber_dummy'
  | 'titan_runner'
  | 'titan_stalker'
  | 'titan_colossus'
  | 'ahil_rival';

export type SpellCutId = 'rift_spiral' | 'ash_blink' | 'crimson_arc';
export type UpgradeKey = 'gasCapacity' | 'winchTorque' | 'bladeSteel' | 'thrusterOutput';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  isClimbable?: boolean;
  isGrappleable?: boolean;
  tag?: string;
}

export interface UpgradeLevels {
  gasCapacity: number;
  winchTorque: number;
  bladeSteel: number;
  thrusterOutput: number;
}

export interface ControlSettings {
  sensitivity: number;
  invertX: boolean;
  invertY: boolean;
  reducedMotion: boolean;
  qualityTier: QualityTier;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
}

export interface PlayerStats {
  maxGas: number;
  reelAccel: number;
  maxHookRange: number;
  thrusterForce: number;
  maxBladeDurability: number;
  maxSpareBlades: number;
  damageMultiplier: number;
  maxHp: number;
}

export interface HookState {
  active: boolean;
  anchor: Vec3;
  ropeLength: number;
  targetTitanId: string | null;
  targetPart: 'world' | 'body' | 'nape';
}

export interface ChapterTitanSpawn {
  archetype: TitanArchetype;
  x: number;
  z: number;
  height: number;
  patrolRadius: number;
  name?: string;
  wave?: number;
}

export interface ChapterRelicSpawn {
  x: number;
  y: number;
  z: number;
  loreTitle: string;
  codexId?: string;
}

export interface ChapterConfig {
  id: ChapterId;
  index: number;
  category: ChapterCategory;
  actLabel: string;
  title: string;
  subtitle: string;
  location: string;
  environmentId: SceneEnvironmentId;
  sceneBanner: string;
  briefing: string;
  objectiveLabel: string;
  isStoryScene: boolean;
  isFreeroam?: boolean;
  isTutorial?: boolean;
  startsWithGasRig: boolean;
  startsWithBlades: boolean;
  meritReward: number;
  parTimeSeconds: number;
  nextChapterId: ChapterId | null;
  titans: ChapterTitanSpawn[];
  relics: ChapterRelicSpawn[];
}

export interface DialogueDisplayState {
  active: boolean;
  lineId: string;
  speakerId: SpeakerId;
  speakerName: string;
  speakerRole: string;
  portraitUrl: string | null;
  text: string;
  canAdvance: boolean;
  lineIndex: number;
  totalLines: number;
  letterbox: boolean;
}

export interface QteDisplayState {
  active: boolean;
  beatId: InteractiveBeatId;
  promptLabel: string;
  keyHint: string;
  subText?: string;
  progress: number; // 0..1 remaining or ring convergence
  windowStart: number; // 0..1
  windowEnd: number; // 0..1
  urgent: boolean;
  screenX: number; // 0..1 viewport anchor
  screenY: number; // 0..1 viewport anchor
}

export interface CodexEntry {
  id: string;
  title: string;
  category: 'character' | 'location' | 'faction' | 'shadow_file';
  unlockedAfter: ChapterId | 'always';
  classified?: boolean;
  summary: string;
  body: string;
}

export interface ScreenProjection {
  visible: boolean;
  x: number;
  y: number;
  distance: number;
  label?: string;
}

export interface WorldDamagePopup {
  id: number;
  x: number;
  y: number;
  text: string;
  tone: 'normal' | 'crit' | 'devastating' | 'score';
  progress: number;
}

export interface ObjectiveStepItem {
  id: string;
  label: string;
  keyHint: string;
  completed: boolean;
  progressText?: string;
}

export interface GrappleLockIndicator {
  x: number;
  y: number;
  distance: number;
  inRange: boolean;
  side: 'left' | 'right' | 'center';
}

export interface HudSnapshot {
  phase: GamePhase;
  chapterId: ChapterId;
  chapterIndex: number;
  chapterTitle: string;
  sceneBanner: string | null; // Brief fade-in location title card
  objectiveText: string;
  subObjectiveText: string | null;
  isStoryScene: boolean;
  hasGasRig: boolean;
  hasBlades: boolean;
  hasHiddenKnife: boolean;
  kills: number;
  totalTargets: number;
  waveNumber: number;
  relicsFound: number;
  totalRelics: number;
  hunterRankTitle: string;
  hunterXp: number;
  hp: number;
  maxHp: number;
  gas: number;
  maxGas: number;
  bladeDurability: number;
  maxBladeDurability: number;
  spareBlades: number;
  maxSpareBlades: number;
  speedMs: number;
  altitude: number;
  wallStanding: boolean;
  score: number;
  combo: number;
  comboTimer: number;
  elapsedSeconds: number;
  activeSpell: SpellCutId;
  unlockedSpells: SpellCutId[];
  spellCooldown: number;
  artilleryCharge: number; // 0..100 (Railway Cannon Volley / Overdrive)
  artilleryReady: boolean;
  overdriveActive: boolean;
  overdriveTimeLeft: number; // 0..1
  leftHookActive: boolean;
  rightHookActive: boolean;
  leftCandidate: ScreenProjection | null;
  rightCandidate: ScreenProjection | null;
  grappleLock: GrappleLockIndicator | null;
  napeTarget: ScreenProjection | null;
  bossHpRatio: number | null;
  bossName: string | null;
  nearSupply: boolean;
  pointerLocked: boolean;
  lockedOn: boolean;
  slingActive: boolean;
  strikeRing: {
    progress: number;
    zone: 'approaching' | 'good' | 'perfect';
    isFlank: boolean;
  } | null;
  dialogue: DialogueDisplayState | null;
  qte: QteDisplayState | null;
  damageFlash: number;
  cinemaLetterbox: number;
  speedLines: number;
  callout: { text: string; tier: 'normal' | 'crit' | 'devastating'; id: number } | null;
  worldPopups: WorldDamagePopup[];
  objectiveSteps: ObjectiveStepItem[];
  titanRadar: Array<{
    dx: number;
    dz: number;
    isBoss: boolean;
    isRival: boolean;
    isDummy: boolean;
  }>;
  relicRadar: Array<{ dx: number; dz: number }>;
}

export type VirtualAction =
  | 'tab'
  | 'slash'
  | 'jump'
  | 'boost'
  | 'hookLeft'
  | 'hookRight'
  | 'reel'
  | 'spell1'
  | 'spell2'
  | 'spell3'
  | 'artillery'
  | 'reload'
  | 'interact';

export interface RunSummary {
  outcome: 'victory' | 'defeat';
  chapterId: ChapterId;
  chapterTitle: string;
  causeOfDefeat?: string;
  kills: number;
  totalTargets: number;
  relicsFound: number;
  totalRelics: number;
  clearTimeSeconds: number;
  score: number;
  bestScore: number;
  peakSpeedMs: number;
  damageTaken: number;
  meritEarned: number;
  xpEarned: number;
  rank: 'S' | 'A' | 'B' | 'C';
  nextChapterId: ChapterId | null;
}

export interface SaveData {
  highestUnlockedChapter: number;
  merit: number;
  hunterXp: number;
  relicsCollected: number;
  unlockedSpells: SpellCutId[];
  unlockedCodexIds: string[];
  upgrades: UpgradeLevels;
  controls: ControlSettings;
  bestScores: Partial<Record<ChapterId, number>>;
  completedChapters: ChapterId[];
}
