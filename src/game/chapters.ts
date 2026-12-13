import type {
  ChapterConfig,
  ChapterId,
  ControlSettings,
  QualityTier,
  SaveData,
  SpellCutId,
  UpgradeKey,
  UpgradeLevels,
} from './types';

export const SAVE_STORAGE_KEY = 'iron_rails_of_krito_save_v1';

export const MAX_UPGRADE_LEVEL = 5;

export const DEFAULT_CONTROL_SETTINGS: ControlSettings = {
  sensitivity: 0.75,
  invertX: false,
  invertY: false,
  reducedMotion: false,
  qualityTier: 'high',
  masterVolume: 0.85,
  musicVolume: 0.65,
  sfxVolume: 0.9,
};

export interface UpgradeSpec {
  key: UpgradeKey;
  name: string;
  role: string;
  baseCost: number;
  costStep: number;
  statLabel: (level: number) => string;
}

export const UPGRADE_SPECS: UpgradeSpec[] = [
  {
    key: 'gasCapacity',
    name: 'Pressurized Gas Cylinders',
    role: 'Extends Gas Rig flight pressure reserve and Blade Art surge fuel',
    baseCost: 120,
    costStep: 90,
    statLabel: (lvl) => `${100 + lvl * 25} Bar`,
  },
  {
    key: 'winchTorque',
    name: 'Braided Steel Winches',
    role: 'Faster cable zip-reel pull and extended grapple hook range',
    baseCost: 140,
    costStep: 100,
    statLabel: (lvl) => `${58 + lvl * 7}m / +${lvl * 14}% pull`,
  },
  {
    key: 'bladeSteel',
    name: 'Frontier Tempered Blades',
    role: 'Higher nape sever multiplier, edge durability, and spare scabbards',
    baseCost: 150,
    costStep: 110,
    statLabel: (lvl) => `${(1 + lvl * 0.22).toFixed(2)}x edge`,
  },
  {
    key: 'thrusterOutput',
    name: 'Steam Nozzle Thrusters',
    role: 'Greater burst velocity and tighter aerial flanking arcs',
    baseCost: 130,
    costStep: 95,
    statLabel: (lvl) => `+${lvl * 12}% thrust`,
  },
];

export interface SpellCutCatalogEntry {
  id: SpellCutId;
  keyBind: '1' | '2' | '3';
  name: string;
  shortTag: string;
  description: string;
  cost: number;
  accentHex: string;
}

export const SPELL_CUT_CATALOG: SpellCutCatalogEntry[] = [
  {
    id: 'rift_spiral',
    keyBind: '1',
    name: 'Spiral Sever',
    shortTag: 'Corkscrew Cut',
    description: 'High-velocity spinning twin-blade cleave that vents back gas on Gold Ring severs.',
    cost: 0,
    accentHex: '#e8a048',
  },
  {
    id: 'ash_blink',
    keyBind: '2',
    name: 'Ash Dash',
    shortTag: 'Flank Surge',
    description: 'Overpressure steam burst that snaps Kreepa behind a locked beast’s nape.',
    cost: 160,
    accentHex: '#8ca8c4',
  },
  {
    id: 'crimson_arc',
    keyBind: '3',
    name: 'Crimson Cleave',
    shortTag: 'Carapace Break',
    description: 'Wide superheated steel crescent that cracks Colossus bone armor and scatters packs.',
    cost: 260,
    accentHex: '#e05228',
  },
];

export const CHAPTERS: ChapterConfig[] = [
  {
    id: 'scene_1a_krito_feast',
    index: 0,
    category: 'story',
    actLabel: 'Act I · Scene 1A',
    title: 'Village Krito — The Last Meal',
    subtitle: 'Canyon Road Farmhouse',
    location: 'Village Krito Farmhouse',
    environmentId: 'farmhouse',
    sceneBanner: 'ACT I — SCENE 1A // VILLAGE KRITO: THE LAST MEAL',
    briefing:
      'Lantern light warms the wealthiest farmhouse along the southern canyon road. Conceal the small steel knife beneath your skirt, survive the sudden monster stampede tearing through Krito, and dive beneath the falling heirloom almirah before the roof collapses.',
    objectiveLabel: 'Survive the Stampede on Village Krito',
    isStoryScene: true,
    startsWithGasRig: false,
    startsWithBlades: false,
    meritReward: 150,
    parTimeSeconds: 120,
    nextChapterId: 'scene_1b_railway_rubble',
    titans: [],
    relics: [],
  },
  {
    id: 'scene_1b_railway_rubble',
    index: 1,
    category: 'story',
    actLabel: 'Act I · Scene 1B',
    title: 'The Railway Cannons & The Rubble',
    subtitle: 'Scorched Canyon Embankment',
    location: 'Ruins of Village Krito',
    environmentId: 'canyon_rubble',
    sceneBanner: 'ACT I — SCENE 1B // THE RAILWAY CANNONS & THE RUBBLE',
    briefing:
      'Armored railway cannons screech to a halt above the smoking ruins of Krito and obliterate the stampede. Dragged from the collapsed almirah by military scavengers, defy enslavement with the hidden dinner knife when iron chains close in.',
    objectiveLabel: 'Defy Military Captivity in the Ruins',
    isStoryScene: true,
    startsWithGasRig: false,
    startsWithBlades: false,
    meritReward: 180,
    parTimeSeconds: 110,
    nextChapterId: 'scene_2_armored_train',
    titans: [],
    relics: [],
  },
  {
    id: 'scene_2_armored_train',
    index: 2,
    category: 'story',
    actLabel: 'Act I · Scene 2',
    title: 'The Armored Train',
    subtitle: 'Southbound Steel Troop Car',
    location: 'Armored Military Railway',
    environmentId: 'armored_train',
    sceneBanner: 'ACT I — SCENE 2 // THE ARMORED TRAIN — BOUND SOUTH',
    briefing:
      'Hurtling south past basalt cliffs inside a dim, rattling riveted-steel troop car, face the Regional General and Judge beneath the swaying cage lantern while Ahil glares across the aisle.',
    objectiveLabel: 'Confront the General Aboard the Armored Train',
    isStoryScene: true,
    startsWithGasRig: false,
    startsWithBlades: false,
    meritReward: 160,
    parTimeSeconds: 95,
    nextChapterId: 'scene_3_garrison_yard',
    titans: [],
    relics: [],
  },
  {
    id: 'scene_3_garrison_yard',
    index: 3,
    category: 'story',
    actLabel: 'Act I · Scene 3',
    title: 'Southern Garrison & Breach',
    subtitle: 'Gas Rig Training Yard',
    location: 'Southern Garrison Fortress',
    environmentId: 'garrison_yard',
    sceneBanner: 'ACT I — SCENE 3 // SOUTHERN GARRISON: GAS RIG TRAINING YARD',
    briefing:
      'Dropped unarmed into the fortified Southern Garrison under Ahil’s watchful hatred, master the pressurized Gas Rig and twin steel blades, survive Ahil’s sabotage ambush, and hold the Southern Breach alongside the Armored Railway Cannon against a colossal titan stampede.',
    objectiveLabel: 'Master the Gas Rig & Repel the Southern Breach',
    isStoryScene: false,
    isTutorial: true,
    startsWithGasRig: false,
    startsWithBlades: false,
    meritReward: 480,
    parTimeSeconds: 240,
    nextChapterId: 'mode_canyon_breach',
    titans: [
      { archetype: 'timber_dummy', x: -16, z: -20, height: 7.4, patrolRadius: 0, name: 'TIMBER TARGET I', wave: 1 },
      { archetype: 'timber_dummy', x: 16, z: -20, height: 7.4, patrolRadius: 0, name: 'TIMBER TARGET II', wave: 1 },
      { archetype: 'timber_dummy', x: -24, z: -42, height: 8.2, patrolRadius: 0, name: 'TIMBER TARGET III', wave: 1 },
      { archetype: 'timber_dummy', x: 24, z: -42, height: 8.2, patrolRadius: 0, name: 'TIMBER TARGET IV', wave: 1 },
      { archetype: 'ahil_rival', x: 0, z: -36, height: 1.85, patrolRadius: 18, name: 'CORPORAL AHIL', wave: 2 },
      { archetype: 'titan_runner', x: -26, z: -56, height: 7.5, patrolRadius: 22, wave: 3 },
      { archetype: 'titan_runner', x: 26, z: -56, height: 7.8, patrolRadius: 22, wave: 3 },
      { archetype: 'titan_runner', x: -12, z: -64, height: 8.2, patrolRadius: 24, wave: 3 },
      { archetype: 'titan_runner', x: 14, z: -64, height: 8.0, patrolRadius: 24, wave: 3 },
      { archetype: 'titan_colossus', x: 0, z: -72, height: 15.0, patrolRadius: 20, name: 'ASHEN BREACH COLOSSUS', wave: 3 },
    ],
    relics: [
      { x: -28, y: 18.5, z: -12, loreTitle: 'Krito Canyon Ledger', codexId: 'village_krito' },
      { x: 28, y: 20.5, z: -28, loreTitle: 'Gas Rig Pressure Blueprint', codexId: 'gas_rig' },
      { x: 0, y: 24.0, z: -58, loreTitle: 'General’s Sealed Dispatch', codexId: 'shadow_file' },
    ],
  },
  {
    id: 'mode_training_yard',
    index: 4,
    category: 'frontier',
    actLabel: 'Frontier Mode · Drill',
    title: 'Gas Rig Training Yard',
    subtitle: 'Free Flight & Blade Drills',
    location: 'Southern Garrison Yard',
    environmentId: 'garrison_yard',
    sceneBanner: 'FRONTIER DRILL // GAS RIG TRAINING YARD',
    briefing:
      'Unlimited aerial maneuvering practice: chain dual grapple swings up to 78 m/s through elevated gate rings, practice wall-kicks off stone monoliths, and sever respawnable timber titan targets.',
    objectiveLabel: 'Complete Aerial Flight Course & Sever Timber Targets',
    isStoryScene: false,
    isTutorial: true,
    startsWithGasRig: true,
    startsWithBlades: true,
    meritReward: 220,
    parTimeSeconds: 95,
    nextChapterId: 'mode_canyon_breach',
    titans: [
      { archetype: 'timber_dummy', x: 0, z: -24, height: 7.8, patrolRadius: 0, name: 'GARRISON DUMMY I' },
      { archetype: 'timber_dummy', x: -24, z: -38, height: 8.4, patrolRadius: 0, name: 'GARRISON DUMMY II' },
      { archetype: 'timber_dummy', x: 24, z: -38, height: 8.4, patrolRadius: 0, name: 'GARRISON DUMMY III' },
      { archetype: 'timber_dummy', x: 0, z: -54, height: 9.2, patrolRadius: 0, name: 'GARRISON DUMMY IV' },
    ],
    relics: [
      { x: -22, y: 16.5, z: 6, loreTitle: 'Winch Tension Manual' },
      { x: 22, y: 16.5, z: 6, loreTitle: 'Blade Temper Stamp' },
      { x: 0, y: 22.0, z: -52, loreTitle: 'Garrison Crest' },
    ],
  },
  {
    id: 'mode_canyon_breach',
    index: 5,
    category: 'frontier',
    actLabel: 'Frontier Mode · Siege',
    title: 'Canyon Railway Defense',
    subtitle: 'Fortified Southern Spur',
    location: 'Canyon Railway Spur',
    environmentId: 'garrison_yard',
    sceneBanner: 'FRONTIER SIEGE // CANYON RAILWAY DEFENSE',
    briefing:
      'Hold the fortified railway line against escalating waves of agile Titan Runners, flanking Stalkers, and an Armored Colossus. Charge the Railway Cannon Volley [G] to shatter heavy carapace plates.',
    objectiveLabel: 'Defend the Armored Railway Line',
    isStoryScene: false,
    startsWithGasRig: true,
    startsWithBlades: true,
    meritReward: 380,
    parTimeSeconds: 150,
    nextChapterId: 'mode_endless_hunt',
    titans: [
      { archetype: 'titan_runner', x: -22, z: -32, height: 7.4, patrolRadius: 20 },
      { archetype: 'titan_runner', x: 22, z: -34, height: 7.8, patrolRadius: 20 },
      { archetype: 'titan_stalker', x: -30, z: -52, height: 10.2, patrolRadius: 24 },
      { archetype: 'titan_stalker', x: 30, z: -52, height: 10.5, patrolRadius: 24 },
      { archetype: 'titan_colossus', x: 0, z: -64, height: 15.0, patrolRadius: 20, name: 'CANYON BREACH COLOSSUS' },
    ],
    relics: [
      { x: -26, y: 18.0, z: -10, loreTitle: 'Artillery Spotter Lens' },
      { x: 26, y: 21.0, z: -34, loreTitle: 'Railroad Engineer Seal' },
      { x: 0, y: 25.0, z: -62, loreTitle: 'Southern Watch Token' },
    ],
  },
  {
    id: 'mode_endless_hunt',
    index: 6,
    category: 'frontier',
    actLabel: 'Frontier Mode · Endless',
    title: 'Southern Frontier — Endless Hunt',
    subtitle: 'Infinite Escalating Stampede',
    location: 'Southern Frontier Gorge',
    environmentId: 'garrison_yard',
    sceneBanner: 'ENDLESS HUNT // SOUTHERN FRONTIER',
    briefing:
      'Infinite escalating waves of monsters pouring out of the south. Chain high-velocity Gold Ring nape severs, call armored railway artillery strikes, gather canyon relics, and farm Merit for the Armory Forge.',
    objectiveLabel: 'Survive & Hunt Endless Southern Stampedes',
    isStoryScene: false,
    isFreeroam: true,
    startsWithGasRig: true,
    startsWithBlades: true,
    meritReward: 550,
    parTimeSeconds: 210,
    nextChapterId: null,
    titans: [
      { archetype: 'titan_runner', x: -20, z: -30, height: 7.5, patrolRadius: 22 },
      { archetype: 'titan_runner', x: 20, z: -32, height: 7.8, patrolRadius: 22 },
      { archetype: 'titan_stalker', x: -28, z: -52, height: 10.4, patrolRadius: 26 },
      { archetype: 'titan_stalker', x: 28, z: -54, height: 10.8, patrolRadius: 26 },
      { archetype: 'titan_colossus', x: 0, z: -66, height: 15.5, patrolRadius: 22, name: 'SOVEREIGN COLOSSUS' },
    ],
    relics: [
      { x: -24, y: 15.0, z: 14, loreTitle: 'Surveyor’s Compass' },
      { x: 24, y: 16.0, z: 14, loreTitle: 'Krito Harvest Seal' },
      { x: -34, y: 24.0, z: -22, loreTitle: 'West Bastion Spike' },
      { x: 34, y: 24.0, z: -22, loreTitle: 'East Bastion Spike' },
      { x: 0, y: 28.0, z: -68, loreTitle: 'Southern Breach Banner' },
    ],
  },
];

export function getChapterById(id: ChapterId): ChapterConfig {
  return CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
}

export function getNextChapterId(id: ChapterId): ChapterId | null {
  return getChapterById(id).nextChapterId;
}

export function getStoryChapters(): ChapterConfig[] {
  return CHAPTERS.filter((c) => c.category === 'story');
}

export function getFrontierChapters(): ChapterConfig[] {
  return CHAPTERS.filter((c) => c.category === 'frontier');
}

export function getDefaultSaveData(): SaveData {
  return {
    highestUnlockedChapter: CHAPTERS.length - 1,
    merit: 200,
    hunterXp: 0,
    relicsCollected: 0,
    unlockedSpells: ['rift_spiral', 'ash_blink'],
    unlockedCodexIds: ['kreepa', 'village_krito', 'armored_railway'],
    upgrades: {
      gasCapacity: 0,
      winchTorque: 0,
      bladeSteel: 0,
      thrusterOutput: 0,
    },
    controls: { ...DEFAULT_CONTROL_SETTINGS },
    bestScores: {},
    completedChapters: [],
  };
}

function clampQualityTier(val: unknown): QualityTier {
  if (val === 'low' || val === 'mid' || val === 'high') return val;
  if (val === 'medium') return 'mid';
  if (val === 'ultra') return 'high';
  return DEFAULT_CONTROL_SETTINGS.qualityTier;
}

function clampUnit(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function clampUpgrade(val: unknown): number {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_UPGRADE_LEVEL, Math.floor(n)));
}

export function loadSaveData(): SaveData {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return getDefaultSaveData();
    }
    const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return getDefaultSaveData();
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const def = getDefaultSaveData();
    const rawSens = Number(parsed.controls?.sensitivity ?? DEFAULT_CONTROL_SETTINGS.sensitivity);
    const sensitivity = Number.isFinite(rawSens)
      ? Math.max(0.25, Math.min(2.5, Math.round(rawSens * 20) / 20))
      : DEFAULT_CONTROL_SETTINGS.sensitivity;

    const validSpells: SpellCutId[] = Array.isArray(parsed.unlockedSpells)
      ? parsed.unlockedSpells.filter(
          (s): s is SpellCutId =>
            s === 'rift_spiral' || s === 'ash_blink' || s === 'crimson_arc',
        )
      : def.unlockedSpells;
    if (!validSpells.includes('rift_spiral')) validSpells.unshift('rift_spiral');

    const unlockedCodexIds = Array.isArray(parsed.unlockedCodexIds)
      ? Array.from(new Set([...def.unlockedCodexIds, ...parsed.unlockedCodexIds.map(String)]))
      : def.unlockedCodexIds;

    const validChapterIds = new Set<string>(CHAPTERS.map((c) => c.id));
    const completedChapters: ChapterId[] = Array.isArray(parsed.completedChapters)
      ? parsed.completedChapters.filter((id): id is ChapterId => validChapterIds.has(String(id)))
      : [];

    return {
      highestUnlockedChapter: Math.max(
        CHAPTERS.length - 1,
        Math.min(CHAPTERS.length - 1, Number(parsed.highestUnlockedChapter ?? CHAPTERS.length - 1)),
      ),
      merit: Math.max(0, Number(parsed.merit ?? def.merit)),
      hunterXp: Math.max(0, Number(parsed.hunterXp ?? 0)),
      relicsCollected: Math.max(0, Number(parsed.relicsCollected ?? 0)),
      unlockedSpells: validSpells,
      unlockedCodexIds,
      upgrades: {
        gasCapacity: clampUpgrade(parsed.upgrades?.gasCapacity),
        winchTorque: clampUpgrade(parsed.upgrades?.winchTorque),
        bladeSteel: clampUpgrade(parsed.upgrades?.bladeSteel),
        thrusterOutput: clampUpgrade(parsed.upgrades?.thrusterOutput),
      },
      controls: {
        sensitivity,
        invertX: Boolean(parsed.controls?.invertX ?? DEFAULT_CONTROL_SETTINGS.invertX),
        invertY: Boolean(parsed.controls?.invertY ?? DEFAULT_CONTROL_SETTINGS.invertY),
        reducedMotion: Boolean(parsed.controls?.reducedMotion ?? DEFAULT_CONTROL_SETTINGS.reducedMotion),
        qualityTier: clampQualityTier(parsed.controls?.qualityTier),
        masterVolume: clampUnit(parsed.controls?.masterVolume, DEFAULT_CONTROL_SETTINGS.masterVolume),
        musicVolume: clampUnit(parsed.controls?.musicVolume, DEFAULT_CONTROL_SETTINGS.musicVolume),
        sfxVolume: clampUnit(parsed.controls?.sfxVolume, DEFAULT_CONTROL_SETTINGS.sfxVolume),
      },
      bestScores: parsed.bestScores ?? {},
      completedChapters,
    };
  } catch {
    return getDefaultSaveData();
  }
}

export function persistSaveData(save: SaveData): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
    }
  } catch {
    // Ignore storage quota errors in sandboxed iframes
  }
}

export function getUpgradeCost(key: UpgradeKey, currentLevel: number): number {
  const spec = UPGRADE_SPECS.find((s) => s.key === key);
  if (!spec) return 9999;
  return spec.baseCost + currentLevel * spec.costStep;
}

export function purchaseUpgradeInSave(save: SaveData, key: UpgradeKey): SaveData | null {
  const current = save.upgrades[key];
  if (current >= MAX_UPGRADE_LEVEL) return null;
  const cost = getUpgradeCost(key, current);
  if (save.merit < cost) return null;
  const nextUpgrades: UpgradeLevels = {
    ...save.upgrades,
    [key]: current + 1,
  };
  return {
    ...save,
    merit: save.merit - cost,
    upgrades: nextUpgrades,
  };
}

export function unlockSpellInSave(save: SaveData, spellId: SpellCutId): SaveData | null {
  if (save.unlockedSpells.includes(spellId)) return null;
  const spec = SPELL_CUT_CATALOG.find((s) => s.id === spellId);
  if (!spec || save.merit < spec.cost) return null;
  return {
    ...save,
    merit: save.merit - spec.cost,
    unlockedSpells: [...save.unlockedSpells, spellId],
  };
}

export function unlockCodexEntryInSave(save: SaveData, entryId: string): SaveData {
  if (save.unlockedCodexIds.includes(entryId)) return save;
  return {
    ...save,
    unlockedCodexIds: [...save.unlockedCodexIds, entryId],
  };
}
