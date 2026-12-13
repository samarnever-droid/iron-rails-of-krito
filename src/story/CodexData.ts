import type { ChapterId, CodexEntry } from '../game/types';

export const SHADOW_FILE_CODEX_ID = 'shadow_file_general_truth';

export const CODEX_CATEGORY_LABELS: Readonly<Record<CodexEntry['category'], string>> = {
  character: 'Dossiers & Cast',
  location: 'Frontier Geography',
  faction: 'Ordnance & Doctrine',
  shadow_file: 'Classified Shadow Files',
};

/**
 * Complete Act I Lore Codex for IRON RAILS OF KRITO — Ashen Vow: Act I.
 * Includes characters, Village Krito, Bomb-Protected Armored Railway Cannons,
 * Gas Rig Engineering, and the unlockable Classified Shadow File revealing
 * the hidden truth behind the General's intervention.
 */
export const CODEX_ENTRIES: readonly CodexEntry[] = [
  // ── Characters ──────────────────────────────────────────────────────────────
  {
    id: 'char_kreepa',
    title: 'Kreepa of Village Krito',
    category: 'character',
    unlockedAfter: 'always',
    summary:
      'Sole survivor of Village Krito’s wealthiest canyon-road estate. Fierce, defiant, and sworn never to wear military chains.',
    body: [
      'Raised in the warm lantern-lit timber farmhouse overlooking Village Krito’s canyon trade road, Kreepa grew up with stubborn pride and restless hands—constantly spinning frontier dinner steel beneath her mother’s watchful eyes.',
      'When a southern monster stampede pulverized Krito in a single night, a falling heirloom wooden almirah wedged diagonally over her shoulders and spared her life while claiming her parents and every neighbor.',
      'Dragged from the ash by railway troopers who mocked her as military chattel, Kreepa drew her hidden knife and struck down Soldier 1 rather than kneel in iron chains. Now weaponless aboard the southern train, she carries only ash on her cheeks and an unbreakable vow into the Gas Rig Training Yard.',
    ].join('\n\n'),
  },
  {
    id: 'char_dad',
    title: 'Kreepa’s Father — Patriarch of Krito',
    category: 'character',
    unlockedAfter: 'always',
    summary:
      'Prosperous canyon-road landowner whose doubled southern harvest was meant to secure Krito’s future before the stampede struck.',
    body: [
      'A broad-shouldered frontier farmer whose timber estate stood as the wealthiest household in Village Krito. Two bumper harvests along the southern basin had positioned his family to buy half the canyon road before winter.',
      'Unlike his wife’s insistence on parlor decorum, he indulged Kreepa’s sharp edge—“A little bite isn’t bad in times like these.” On the night of the last meal, he was the first to sprint to the south window and spot the monster stampede boiling up the canyon pass.',
    ].join('\n\n'),
  },
  {
    id: 'char_mom',
    title: 'Kreepa’s Mother — Matriarch of Krito',
    category: 'character',
    unlockedAfter: 'always',
    summary:
      'Composed, warm matriarch of the Krito farmhouse whose final cry drove Kreepa down the collapsing hallway to safety.',
    body: [
      'Keeper of Krito’s grand dining hearth, she chided Kreepa gently for twirling steel at the feast table—believing a daughter of their house should never need to carry a blade.',
      'Yet long before the southern harvests made Krito rich, her circle reached beyond the canyon farms into the regional command offices along the inner frontier. When the rafters cracked under monstrous weight, her last command—“Kreepa, run! Inside—get down!”—saved her daughter’s life.',
    ].join('\n\n'),
  },
  {
    id: 'char_ahil',
    title: 'Ahil — Armored Railway Trooper',
    category: 'character',
    unlockedAfter: 'scene_1a_krito_feast',
    summary:
      'Cold-eyed railway soldier consumed by vengeance after Kreepa killed his comrade in the rubble of Krito.',
    body: [
      'Stationed aboard the southern armored artillery train, Ahil views border-village survivors as expendable military property. After sweeping the smoldering ash of Village Krito alongside Soldier 1, he laughed as his partner stepped forward with iron chains.',
      'Seconds later, Kreepa’s concealed knife felled Soldier 1 at his boots. Only the Regional General’s gloved hand kept Ahil from blowing Kreepa’s head off in the dust. Now bound for the Southern Garrison together, Ahil has marked Kreepa for death—and intends to collect in blood during training.',
    ].join('\n\n'),
  },
  {
    id: 'char_general',
    title: 'The General — Local Commander & Regional Judge',
    category: 'character',
    unlockedAfter: 'scene_1b_railway_rubble',
    summary:
      'Imposing silver-haired military magistrate who overruled Ahil’s execution attempt and ordered Kreepa aboard the southern train.',
    body: [
      'Wielding twin authority as field commander of the Armored Railway Division and Regional Judge of the Canyon Sector, the General speaks few words and expects immediate obedience.',
      'In the ruins of Krito, he shoved Ahil’s rifle barrel skyward and spared Kreepa without explanation. Aboard the rattling steel troop car, he spoke with chilling candor: he saved her for a reason he cannot disclose, warned her that Ahil will try to kill her without rescue, and revealed that her hidden knife was already gone from her skirt.',
    ].join('\n\n'),
  },
  {
    id: 'char_soldier_one',
    title: 'Soldier 1 — Krito Sweep Trooper',
    category: 'character',
    unlockedAfter: 'scene_1b_railway_rubble',
    summary:
      'Armored railway trooper killed in the ash of Village Krito while attempting to shackle Kreepa in military chains.',
    body: [
      'Part of the sweep detail sent into the smoking ruins after the railway cannons annihilated the southern stampede. He heard Kreepa’s ragged breathing beneath the collapsed wooden almirah and pulled her into the dusk.',
      'Dismissing her grief with a cruel sneer—“Your village doesn’t exist anymore, baby”—he lunged forward with iron shackles and paid with his life against a hidden dinner knife.',
    ].join('\n\n'),
  },

  // ── Locations ───────────────────────────────────────────────────────────────
  {
    id: 'loc_village_krito',
    title: 'Village Krito & The Canyon Road',
    category: 'location',
    unlockedAfter: 'always',
    summary:
      'Once a thriving ochre-canyon agricultural settlement, erased to ash and splintered timber by a southern monster stampede.',
    body: [
      'Nestled along the southern canyon trade road, Village Krito prospered from rich volcanic silt washes and heavy timber estates. Its grandest farmhouse—Kreepa’s home—held carved heirloom woodwork, a stone hearth, and broad south-facing mullioned windows looking down the gorge.',
      'Before the new armored railway cannons could intercept the pack, a sudden stampede of colossal beasts tore straight through the village basin, grinding beams, roofs, and families into a single smoldering ash field.',
    ].join('\n\n'),
  },
  {
    id: 'loc_armored_railway',
    title: 'The Southern Armored Railway Line',
    category: 'location',
    unlockedAfter: 'scene_1a_krito_feast',
    summary:
      'Elevated heavy-gauge iron rail carved across basalt embankments to deploy artillery faster than any stampede.',
    body: [
      'Laid along fortified stone berms overlooking the canyon floor, the new railway line represents the military’s lifeline against southern incursions. Riveted locomotives haul both armored troop cars and bomb-protected cannon flatcars directly to active breach zones.',
      'Though built too late to save Village Krito, the line halted the stampede before it could spill into the inner towns—and serves as the bleak iron corridor carrying conscripts south to the Garrison.',
    ].join('\n\n'),
  },
  {
    id: 'loc_southern_garrison',
    title: 'Southern Garrison — Gas Rig Training Yard',
    category: 'location',
    unlockedAfter: 'scene_2_armored_train',
    summary:
      'Fortified frontier stronghold and vertical Gas Rig proving ground built directly against the Southern Breach.',
    body: [
      'Ringed by weathered ochre-grey stone ramparts, 26-meter timber grapple towers, pressurized refill manifolds, and an elevated artillery spur, the Southern Garrison turns frightened conscripts into airborne hunters—or buries them.',
      'Recruits begin weaponless, earning twin frontier steel blades only after threading the aerial flight course and mastering high-speed nape severs against rigged wooden titan effigies. Just beyond the south gate lies the breached canyon pass where real monsters still pour north.',
    ].join('\n\n'),
  },

  // ── Factions, Ordnance & Engineering ────────────────────────────────────────
  {
    id: 'fac_railway_cannons',
    title: 'Bomb-Protected Armored Railway Cannons',
    category: 'faction',
    unlockedAfter: 'scene_1b_railway_rubble',
    summary:
      'Sloped-steel rotating artillery flatcars engineered to survive blast debris and shatter monster stampedes.',
    body: [
      'Each artillery car mounts a heavy recoil-damped siege barrel beneath a thick riveted blast shield hood, protecting gun crews from collapsing rock, shell fragments, and leaping beasts.',
      'Firing pressurized high-explosive rounds along marked ballistic corridors, a two-volley railway barrage can vaporize an entire pack of Titan Runners—and strip the basalt bone carapace from a fifteen-meter Armored Colossus so Gas Rig hunters can sever its exposed nape.',
    ].join('\n\n'),
  },
  {
    id: 'fac_gas_rig_engineering',
    title: 'Gas Rig Engineering & Twin-Blade Doctrine',
    category: 'faction',
    unlockedAfter: 'scene_2_armored_train',
    summary:
      'Pressurized twin-cylinder aerial grapple harness and replaceable frontier steel blades built for 78 m/s nape strikes.',
    body: [
      'Engineered by the Garrison Corps to fight towering beasts where infantry formations fail, the Gas Rig straps dual compressed-gas canisters, braided steel grapple winches, a rear thruster nozzle, and hip blade holsters around the hunter’s waist.',
      'Dual independent hooks ([Q]/[E]) anchor onto stone towers, canyon cliffs, or titan hides while pressurized bursts ([SHIFT]) whip the wearer upward at lethal velocity. Twin honed frontier blades snap cleanly into the grip sockets and eject when dulled ([R]), designed to strike inside a flanking Gold Ring window across a beast’s glowing cervical nape.',
    ].join('\n\n'),
  },
  {
    id: 'fac_southern_monsters',
    title: 'The Southern Stampede & Colossus Beasts',
    category: 'faction',
    unlockedAfter: 'scene_1a_krito_feast',
    summary:
      'Unexplained monstrous predators that pour endlessly from the south—dissolving into scalding steam when their nape core is severed.',
    body: [
      'As Ahil noted over the ruins of Krito, nobody knows where the monsters come from—only that they always pour out of the south. Scout logs classify them from agile 7-meter Titan Runners and flanking Stalkers up to towering 15-meter volcanic-armored Colossi.',
      'Conventional rifle fire barely slows them. Only concentrated armored railway artillery or a high-velocity deep sever through the superheated cervical nape weak spot terminates their regeneration, evaporating the entire carcass in billowing columns of white-gold steam.',
    ].join('\n\n'),
  },
  {
    id: 'fac_frontier_conscription',
    title: 'Wartime Servitude & Regional Tribunal Law',
    category: 'faction',
    unlockedAfter: 'scene_1b_railway_rubble',
    summary:
      'Harsh military emergency decrees empowering garrison officers to impress displaced border survivors.',
    body: [
      'Under Frontier Emergency Edict IV, civilians left stateless after a village annihilation are legally classed as military wards—frequently pressed into servitude hauling munitions, tending rail lines, or filling Southern Garrison recruit rosters.',
      'Killing a uniformed railway trooper carries an automatic summary death sentence before any Regional Judge whenever physical murder evidence is logged.',
    ].join('\n\n'),
  },

  // ── Classified Shadow File (Hidden Truth) ───────────────────────────────────
  {
    id: SHADOW_FILE_CODEX_ID,
    title: 'SHADOW FILE // THE CONFISCATED KNIFE',
    category: 'shadow_file',
    unlockedAfter: 'scene_2_armored_train',
    classified: true,
    summary:
      'SEALED TRIBUNAL RECORD — The hidden bond between the Regional General and Kreepa’s mother, and why he took her steel.',
    body: [
      'CLASSIFICATION: EYES ONLY — REGIONAL JUDGE ARCHIVE (SECTOR IV).',
      'Years before the southern harvests enriched Village Krito, the Local General & Regional Judge shared a quiet, enduring friendship with Kreepa’s mother. He knew the Krito farmhouse, knew the stubborn fire in her daughter’s eyes, and recognized Kreepa the instant soldiers pulled her from beneath the splintered wooden almirah.',
      'Under martial tribunal statutes, any civilian arrested with blood-stained steel after killing a railway trooper is executed by firing squad before sunset—even a Regional Judge cannot legally suppress a logged murder weapon once clerk witnesses see it.',
      'By personally confiscating the small dinner knife from Kreepa’s skirt fold before the troop car inspection—and warning her loudly within earshot of Ahil that she would never be saved—the General erased the sole physical evidence that would have condemned her to the military court.',
      'He could not protect her openly without exposing the favoritism and signing both their warrants. Instead, he put her on the train to the Southern Garrison, stripped of the weapon that would have hanged her, gambling everything that her mother’s daughter would master the Gas Rig before Ahil’s hatred could finish her.',
    ].join('\n\n'),
  },
];

export function getCodexEntryById(id: string): CodexEntry | undefined {
  return CODEX_ENTRIES.find((entry) => entry.id === id);
}

export function getCodexEntriesByCategory(category: CodexEntry['category']): CodexEntry[] {
  return CODEX_ENTRIES.filter((entry) => entry.category === category);
}

export function isCodexEntryUnlocked(
  entry: CodexEntry,
  completedChapters: readonly ChapterId[],
  explicitlyUnlockedIds: readonly string[] = []
): boolean {
  if (entry.unlockedAfter === 'always') return true;
  if (explicitlyUnlockedIds.includes(entry.id)) return true;
  return completedChapters.includes(entry.unlockedAfter);
}

export function getUnlockedCodexEntries(
  completedChapters: readonly ChapterId[],
  explicitlyUnlockedIds: readonly string[] = []
): CodexEntry[] {
  return CODEX_ENTRIES.filter((entry) =>
    isCodexEntryUnlocked(entry, completedChapters, explicitlyUnlockedIds)
  );
}

export function getCodexEntriesUnlockedByChapter(chapterId: ChapterId): CodexEntry[] {
  return CODEX_ENTRIES.filter((entry) => entry.unlockedAfter === chapterId);
}
