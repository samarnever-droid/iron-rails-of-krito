import type { CodexEntry, SpeakerId } from '../game/types';

export type ActiveUiModal =
  | 'none'
  | 'chapters'
  | 'codex'
  | 'armory'
  | 'settings'
  | 'controls';

export type CodexCategoryFilter = 'all' | 'character' | 'location' | 'faction' | 'shadow_file';

export interface ControlBindingRow {
  keys: string[];
  action: string;
  detail: string;
}

export interface ControlBindingGroup {
  id: string;
  title: string;
  bindings: ControlBindingRow[];
}

export const CONTROL_BINDING_GROUPS: ControlBindingGroup[] = [
  {
    id: 'movement',
    title: 'Movement & Survival Beats',
    bindings: [
      { keys: ['W', 'A', 'S', 'D'], action: 'Move / Sprint Hallway', detail: 'Navigate farmhouse corridors and garrison stone yards' },
      { keys: ['MOUSE'], action: 'Aim Camera', detail: 'Click canvas to lock pointer; drag or arrows also supported' },
      { keys: ['SPACE'], action: 'Jump / Wall-Kick / Dive', detail: 'Dive beneath falling almirah or kick off fortress monoliths' },
      { keys: ['E', 'CLICK'], action: 'Interact / Story Beat', detail: 'Conceal dinner knife, check skirt fold, trigger QTE strike' },
    ],
  },
  {
    id: 'gas_rig',
    title: 'Pressurized Gas Rig Traversal',
    bindings: [
      { keys: ['Q', 'E'], action: 'Left / Right Grapple Hooks', detail: 'Independent barbed steel cables onto towers, cliffs, or titans' },
      { keys: ['F', 'RMB'], action: 'Dual Zip-Reel', detail: 'Anchor both winches and whip forward at high speed' },
      { keys: ['SHIFT'], action: 'Pressurized Gas Boost', detail: 'Fire rear steam nozzle for 45–78 m/s lethal sever velocity' },
      { keys: ['TAB'], action: 'Smart Nape Sling', detail: 'Lock target and steer clean flanking arcs behind monster napes' },
    ],
  },
  {
    id: 'combat',
    title: 'Twin-Blade Combat & Artillery',
    bindings: [
      { keys: ['LMB', 'J'], action: 'Twin-Blade Sever', detail: 'Strike inside the Gold Ring flank window for critical nape severs' },
      { keys: ['1', '2', '3'], action: 'Blade Arts', detail: 'Spiral Sever, Ash Dash flank surge, and Crimson Cleave carapace break' },
      { keys: ['G'], action: 'Railway Cannon Volley', detail: 'Unleash armored railway artillery barrage / Overdrive at 100% charge' },
      { keys: ['R'], action: 'Reload Blades / Resupply', detail: 'Swap dulled snap-blades or refill canisters at gas stations' },
    ],
  },
  {
    id: 'system',
    title: 'Tactical & Interface',
    bindings: [
      { keys: ['V'], action: 'Recenter Camera', detail: 'Snap camera behind Kreepa or toward active threat' },
      { keys: ['P', 'ESC'], action: 'Pause & Settings', detail: 'Open mission pause menu, graphics quality, and controls' },
      { keys: ['M'], action: 'Mute Audio', detail: 'Toggle master Web Audio output' },
    ],
  },
];

/**
 * Maps codex entry IDs to character portraits when applicable.
 */
export const CODEX_PORTRAIT_MAP: Record<string, SpeakerId> = {
  kreepa: 'kreepa',
  char_kreepa: 'kreepa',
  ahil: 'ahil',
  char_ahil: 'ahil',
  general: 'general',
  char_general: 'general',
  dad: 'dad',
  char_dad: 'dad',
  mom: 'mom',
  char_mom: 'mom',
  soldier: 'soldier',
  soldier_1: 'soldier',
  char_soldier: 'soldier',
  char_soldier_one: 'soldier',
  shadow_file: 'general',
  generals_shadow_file: 'general',
  shadow_file_general_truth: 'general',
};

/**
 * Canonical fallback Codex entries used if CodexModal is rendered without
 * an external array from StoryDirector / CodexData.ts.
 */
export const DEFAULT_CODEX_ENTRIES: CodexEntry[] = [
  {
    id: 'kreepa',
    title: 'Kreepa of Village Krito',
    category: 'character',
    unlockedAfter: 'always',
    summary: 'Lone survivor of the wealthiest farmhouse on the southern canyon road.',
    body:
      'Raised behind heavy cedar trusses along the canyon trade road, Kreepa survived the annihilation of Village Krito by diving beneath a collapsing heirloom wooden almirah. When military scavengers tried to shackle her as a camp slave, she drew the small dinner knife she had concealed in her skirt fold and struck back—drawing the calculating interest of the Regional General.',
  },
  {
    id: 'ahil',
    title: 'Corporal Ahil',
    category: 'character',
    unlockedAfter: 'always',
    summary: 'Cold-eyed garrison officer sworn to settle a blood debt in the training yard.',
    body:
      'Stationed aboard the armored southern railway escort, Ahil stood inches from his fallen comrade when Kreepa drew her hidden knife in the ash of Krito. Only the General’s leather-gloved hand stopped Ahil from executing her on the embankment. Now stationed at the Southern Garrison, he waits for a single unguarded moment—or a sabotaged pressure valve—to finish what he started.',
  },
  {
    id: 'general',
    title: 'The Local General & Regional Judge',
    category: 'character',
    unlockedAfter: 'always',
    summary: 'Iron-willed commander of the Southern Railway Line and frontier tribunal.',
    body:
      'Wearing both military brass epaulettes and the judicial seal of the southern border provinces, the General commands the armored artillery trains that keep monsters from breaching the inner towns. He spared Kreepa aboard the rubble embankment without explanation, confiscating her hidden knife silently before sealing her inside the southbound troop car.',
  },
  {
    id: 'dad',
    title: 'Father — Krito Harvest Patriarch',
    category: 'character',
    unlockedAfter: 'always',
    summary: 'Prosperous canyon-road farmer whose last meal ended under falling timber.',
    body:
      'With the southern harvest coming in double, Kreepa’s father planned to buy half the canyon road before winter. Kind, sharp-eyed, and amused by his daughter’s restless grip on steel at the dining table, he was the first to sprint to the southern window when the tremors shook the floorboards—and the first to sight the monster stampede.',
  },
  {
    id: 'mom',
    title: 'Mother — Mistress of Krito Farmhouse',
    category: 'character',
    unlockedAfter: 'always',
    summary: 'Composed canyon-road matriarch who urged Kreepa into the inner hallway.',
    body:
      'Strict about table decorum even at the edge of the frontier, she warned Kreepa not to play with steel at dinner. When the first colossal silhouette smashed against the outer walls, her final command sent Kreepa sprinting down the collapsing timber hallway toward the heirloom almirah.',
  },
  {
    id: 'soldier',
    title: 'Armored Railway Trooper',
    category: 'character',
    unlockedAfter: 'scene_1b_railway_rubble',
    summary: 'Frontline infantryman tasked with sweeping scorched frontier ruins.',
    body:
      'Hardened by years along the smoking canyon rail, railway troopers answer monster stampedes with artillery fire first and iron shackles second. Underestimating an ash-streaked survivor beneath a collapsed wardrobe proved fatal.',
  },
  {
    id: 'village_krito',
    title: 'Village Krito & The Canyon Road',
    category: 'location',
    unlockedAfter: 'always',
    summary: 'Once-prosperous frontier farming settlement reduced to smoldering timber and ash.',
    body:
      'Perched just north of the basalt canyon narrows, Village Krito supplied grain and cured meat to caravans traveling the southern road. Its heavy cedar farmhouses stood for three generations until a sudden stampede of colossal beasts poured out of the southern gorge, flattening every roof before the armored train could reach firing range.',
  },
  {
    id: 'armored_railway',
    title: 'The Armored Railway Line & Cannons',
    category: 'faction',
    unlockedAfter: 'always',
    summary: 'Bomb-protected mobile artillery trains defending the inner border towns.',
    body:
      'Laid atop elevated stone embankments carved into the canyon rim, the Armored Railway carries sloped steel turret cars engineered to survive direct titan impacts. Its high-velocity shell barrages can halt a charging stampede in seconds—yet the line stops short of the deep southern wastes, leaving frontier settlements exposed.',
  },
  {
    id: 'gas_rig',
    title: 'Pressurized Gas Rig & Snap-Blades',
    category: 'faction',
    unlockedAfter: 'always',
    summary: 'Dual-winch compressed-vapor harness built to sever high cervical titan napes.',
    body:
      'Twin riveted pressure cylinders feed braided steel grapple winches and a rear directional steam thruster, allowing trained garrison fighters to whip across fortress towers and canyon walls at speeds exceeding 70 m/s. Detachable frontier-tempered snap-blades lock into hip scabbards so dulled edges can be ejected and replaced mid-flight.',
  },
  {
    id: 'shadow_file',
    title: 'CLASSIFIED // General’s Shadow File',
    category: 'shadow_file',
    unlockedAfter: 'scene_2_armored_train',
    classified: true,
    summary: 'Sealed tribunal memorandum concerning Survivor K-04 ("Kreepa").',
    body:
      'TRANSCRIPT SEALED BY ORDER OF THE REGIONAL JUDGE:\n\n"The southern stampedes are accelerating, and three Gas Rig squads have already broken at the Breach Wall. Obedient conscripts freeze the instant a 15-meter Colossus clears the smoke. The girl pulled from Krito’s rubble did not freeze—she concealed steel before the attack even began, survived a roof collapse alone, and struck an armored trooper without hesitation when chains touched her wrist.\n\nI stripped her dinner knife on the train not to disarm her, but to force her into the Garrison Gas Rig before Ahil finishes his vendetta. If she survives Ahil and masters the blades, she will hold the Southern Breach. If she does not—the canyon keeps its secrets."',
  },
];
