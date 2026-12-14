/**
 * Color Science & Look-Dev Contract for "IRON RAILS OF KRITO — Ashen Vow: Act I".
 *
 * Shared contract between `@color-grader` (preset tuning & screenshot validation)
 * and `@shader-engineer` (`UnrealPostPass` + `RenderPipeline` integration).
 *
 * All RGB tuples are linear-space multipliers/offsets unless noted:
 *  - `lift`: additive shadow offset in linear space (~ -0.05 to +0.05)
 *  - `gamma`: midtone power/multiplier around 1.0 (~ 0.85 to 1.15)
 *  - `gain`: highlight multiplier around 1.0 (~ 0.85 to 1.20)
 *  - `shadowTint` / `highlightTint`: split-toning multipliers around [1, 1, 1]
 */

export type ToneMapperMode = 'aces' | 'agx' | 'pbrNeutral';

export interface ColorLayerConfig {
  id: string;
  name: string;
  description: string;
  inspiration: string;

  /** Filmic display transform executed in UnrealPostPass */
  toneMapper: ToneMapperMode;
  /** Multiplicative exposure scale applied before tone mapping (1.0 = neutral) */
  exposure: number;

  /** Midtone-pivoted S-curve contrast (1.0 = neutral, >1 punchier) */
  contrast: number;
  /** Global chrominance scale (1.0 = neutral, 0.0 = monochrome) */
  saturation: number;
  /** Selective saturation boost favoring muted colors while protecting skin tones (-1..+1) */
  vibrance: number;

  /** White-balance color temperature (-1 cool blue to +1 warm amber) */
  temperature: number;
  /** Green-magenta tint balance (-1 green/verdigris to +1 magenta/plum) */
  tint: number;

  /** 3-way ASC-CDL style Lift / Gamma / Gain */
  lift: [number, number, number];
  gamma: [number, number, number];
  gain: [number, number, number];

  /** Split-toning shadow/highlight RGB multipliers & balance pivot (-1..+1) */
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
  splitBalance: number;

  /** Physical Unreal-style bloom controls */
  bloomStrength: number;
  bloomThreshold: number;
  bloomRadius: number;
  bloomTint: [number, number, number];

  /** Lens vignette & finishing optics */
  vignetteIntensity: number;
  vignetteSoftness: number;
  filmGrain: number;
  chromaticAberration: number;
  sharpen: number;

  /** Atmospheric fog tint multiplier & density scale applied by LightingRig/RenderPipeline */
  fogColorTint: [number, number, number];
  fogDensityScale: number;
}

export const COLOR_LAYERS: readonly ColorLayerConfig[] = [
  {
    id: 'aces-iron-hearth',
    name: 'ACES Iron Hearth',
    description:
      'Unreal Engine ACES Filmic baseline: deep soot-indigo shadows, warm hearth-amber highlights, and crisp industrial micro-contrast.',
    inspiration: 'Unreal Engine 5 ACES Filmic Industrial Epic',
    toneMapper: 'aces',
    exposure: 1.04,
    contrast: 1.11,
    saturation: 1.04,
    vibrance: 0.14,
    temperature: 0.08,
    tint: 0.02,
    lift: [-0.014, -0.010, 0.010],
    gamma: [1.02, 1.00, 0.96],
    gain: [1.06, 1.00, 0.92],
    shadowTint: [0.88, 0.93, 1.05],
    highlightTint: [1.08, 0.98, 0.88],
    splitBalance: 0.05,
    bloomStrength: 0.34,
    bloomThreshold: 1.04,
    bloomRadius: 0.28,
    bloomTint: [1.06, 0.92, 0.78],
    vignetteIntensity: 0.28,
    vignetteSoftness: 0.54,
    filmGrain: 0.018,
    chromaticAberration: 0.0012,
    sharpen: 0.22,
    fogColorTint: [0.96, 0.94, 0.98],
    fogDensityScale: 1.0,
  },
  {
    id: 'agx-ashen-vow',
    name: 'AgX Ashen Vow',
    description:
      'Unreal 5.4 AgX Punchy signature look: organic warm skin tones, velvety rolled-off highlights, desaturated steel shadows, and glowing ember brass.',
    inspiration: 'Unreal 5.4 AgX Punchy / Frostpunk × AOT Cinematic',
    toneMapper: 'agx',
    exposure: 1.06,
    contrast: 1.09,
    saturation: 1.02,
    vibrance: 0.18,
    temperature: 0.09,
    tint: 0.03,
    lift: [-0.010, -0.007, 0.007],
    gamma: [1.03, 1.00, 0.96],
    gain: [1.05, 1.01, 0.94],
    shadowTint: [0.90, 0.95, 1.04],
    highlightTint: [1.07, 0.98, 0.89],
    splitBalance: 0.08,
    bloomStrength: 0.36,
    bloomThreshold: 1.02,
    bloomRadius: 0.32,
    bloomTint: [1.08, 0.90, 0.72],
    vignetteIntensity: 0.26,
    vignetteSoftness: 0.58,
    filmGrain: 0.016,
    chromaticAberration: 0.0010,
    sharpen: 0.20,
    fogColorTint: [1.00, 0.97, 0.94],
    fogDensityScale: 0.96,
  },
  {
    id: 'arcane-oil-canvas',
    name: 'Arcane Oil Canvas',
    description:
      'Painterly hand-crafted contrast: cool teal-slate shadow lift balanced by molten ochre and crimson highlights with rich, alive skin warmth.',
    inspiration: 'Arcane (Fortiche) Painterly Split-Tone',
    toneMapper: 'agx',
    exposure: 1.07,
    contrast: 1.13,
    saturation: 1.08,
    vibrance: 0.24,
    temperature: 0.12,
    tint: 0.05,
    lift: [-0.016, 0.004, 0.020],
    gamma: [1.04, 1.00, 0.95],
    gain: [1.08, 0.99, 0.90],
    shadowTint: [0.84, 0.98, 1.07],
    highlightTint: [1.10, 0.94, 0.83],
    splitBalance: 0.04,
    bloomStrength: 0.38,
    bloomThreshold: 1.00,
    bloomRadius: 0.35,
    bloomTint: [1.10, 0.88, 0.70],
    vignetteIntensity: 0.30,
    vignetteSoftness: 0.55,
    filmGrain: 0.022,
    chromaticAberration: 0.0014,
    sharpen: 0.24,
    fogColorTint: [0.94, 0.99, 1.05],
    fogDensityScale: 1.02,
  },
  {
    id: 'dishonored-whale-oil',
    name: 'Dishonored Whale-Oil',
    description:
      'Industrial oil-painting palette: moody Prussian-blue shadows, oxidized verdigris midtones, and tarnished whale-oil gold highlights.',
    inspiration: 'Dishonored / Dunwall Industrial Oil Painting',
    toneMapper: 'aces',
    exposure: 1.03,
    contrast: 1.12,
    saturation: 0.96,
    vibrance: 0.15,
    temperature: -0.04,
    tint: -0.07,
    lift: [-0.018, -0.004, 0.022],
    gamma: [0.97, 1.02, 0.99],
    gain: [1.06, 1.01, 0.88],
    shadowTint: [0.81, 0.95, 1.09],
    highlightTint: [1.08, 1.00, 0.84],
    splitBalance: -0.02,
    bloomStrength: 0.35,
    bloomThreshold: 1.02,
    bloomRadius: 0.33,
    bloomTint: [1.04, 0.96, 0.74],
    vignetteIntensity: 0.34,
    vignetteSoftness: 0.52,
    filmGrain: 0.024,
    chromaticAberration: 0.0015,
    sharpen: 0.25,
    fogColorTint: [0.88, 0.98, 1.03],
    fogDensityScale: 1.08,
  },
  {
    id: 'aot-twilight-steel',
    name: 'AOT Twilight Steel',
    description:
      'Dramatic siege dusk: deep charcoal-navy shadows collided against burning sunset amber-crimson rim highlights and high-tension contrast.',
    inspiration: 'Attack on Titan: Final Season Siege Dusk',
    toneMapper: 'aces',
    exposure: 1.05,
    contrast: 1.16,
    saturation: 1.05,
    vibrance: 0.16,
    temperature: 0.11,
    tint: 0.04,
    lift: [-0.017, -0.012, 0.014],
    gamma: [1.02, 0.99, 0.95],
    gain: [1.09, 0.96, 0.87],
    shadowTint: [0.84, 0.90, 1.08],
    highlightTint: [1.12, 0.90, 0.80],
    splitBalance: 0.02,
    bloomStrength: 0.40,
    bloomThreshold: 0.98,
    bloomRadius: 0.34,
    bloomTint: [1.12, 0.84, 0.66],
    vignetteIntensity: 0.32,
    vignetteSoftness: 0.50,
    filmGrain: 0.020,
    chromaticAberration: 0.0016,
    sharpen: 0.26,
    fogColorTint: [1.05, 0.92, 0.88],
    fogDensityScale: 1.04,
  },
  {
    id: 'bleach-bypass-war',
    name: 'Bleach Bypass War',
    description:
      'Gritty silver-retained war film: crushed iron shadows, desaturated steel midtones, razor-sharp clarity, and restrained blood-rust warmth.',
    inspiration: 'Saving Private Ryan / 1917 Silver-Retention Bleach Bypass',
    toneMapper: 'aces',
    exposure: 1.02,
    contrast: 1.22,
    saturation: 0.72,
    vibrance: -0.08,
    temperature: -0.05,
    tint: -0.03,
    lift: [-0.024, -0.022, -0.018],
    gamma: [1.01, 0.99, 0.96],
    gain: [1.04, 1.02, 0.99],
    shadowTint: [0.90, 0.93, 0.98],
    highlightTint: [1.03, 0.99, 0.93],
    splitBalance: 0.0,
    bloomStrength: 0.24,
    bloomThreshold: 1.12,
    bloomRadius: 0.22,
    bloomTint: [1.00, 0.96, 0.90],
    vignetteIntensity: 0.36,
    vignetteSoftness: 0.48,
    filmGrain: 0.034,
    chromaticAberration: 0.0018,
    sharpen: 0.34,
    fogColorTint: [0.92, 0.94, 0.96],
    fogDensityScale: 1.05,
  },
  {
    id: 'elden-gilded-ash',
    name: 'Elden Gilded Ash',
    description:
      'Dark-fantasy gilded ash: atmospheric smoky-gold haze, antique bronze midtones, luminous soft bloom, and brooding cinders.',
    inspiration: 'Elden Ring: Shadow of the Erdtree Gilded Ash',
    toneMapper: 'agx',
    exposure: 1.05,
    contrast: 1.08,
    saturation: 0.98,
    vibrance: 0.14,
    temperature: 0.15,
    tint: -0.02,
    lift: [-0.012, -0.010, -0.006],
    gamma: [1.04, 1.00, 0.90],
    gain: [1.07, 1.01, 0.87],
    shadowTint: [0.94, 0.92, 0.90],
    highlightTint: [1.10, 1.00, 0.80],
    splitBalance: 0.12,
    bloomStrength: 0.44,
    bloomThreshold: 0.95,
    bloomRadius: 0.42,
    bloomTint: [1.12, 0.96, 0.68],
    vignetteIntensity: 0.31,
    vignetteSoftness: 0.56,
    filmGrain: 0.019,
    chromaticAberration: 0.0011,
    sharpen: 0.18,
    fogColorTint: [1.10, 1.01, 0.85],
    fogDensityScale: 1.14,
  },
  {
    id: 'noir-ember-split',
    name: 'Noir Ember Split',
    description:
      'High-contrast neo-noir teal & orange split: cold midnight cyan shadows carved against searing forge-orange highlights and heavy vignette.',
    inspiration: 'Blade Runner 2049 / Neo-Noir Forge Split Tone',
    toneMapper: 'aces',
    exposure: 1.04,
    contrast: 1.18,
    saturation: 1.06,
    vibrance: 0.16,
    temperature: 0.02,
    tint: 0.0,
    lift: [-0.022, 0.001, 0.024],
    gamma: [1.00, 0.99, 0.98],
    gain: [1.10, 0.97, 0.84],
    shadowTint: [0.76, 0.96, 1.14],
    highlightTint: [1.14, 0.88, 0.72],
    splitBalance: 0.0,
    bloomStrength: 0.39,
    bloomThreshold: 1.00,
    bloomRadius: 0.32,
    bloomTint: [1.14, 0.84, 0.62],
    vignetteIntensity: 0.40,
    vignetteSoftness: 0.46,
    filmGrain: 0.028,
    chromaticAberration: 0.0020,
    sharpen: 0.26,
    fogColorTint: [0.84, 0.95, 1.08],
    fogDensityScale: 1.06,
  },
  {
    id: 'pbr-neutral-cinema',
    name: 'PBR Neutral Cinema',
    description:
      'Khronos PBR Neutral reference grade: faithful material albedo and skin accuracy with subtle highlight compression and minimal bias.',
    inspiration: 'Khronos PBR Neutral Reference Standard',
    toneMapper: 'pbrNeutral',
    exposure: 1.04,
    contrast: 1.04,
    saturation: 1.00,
    vibrance: 0.05,
    temperature: 0.03,
    tint: 0.0,
    lift: [0.0, 0.0, 0.0],
    gamma: [1.01, 1.00, 0.99],
    gain: [1.01, 1.00, 0.99],
    shadowTint: [0.98, 0.99, 1.01],
    highlightTint: [1.02, 1.00, 0.98],
    splitBalance: 0.0,
    bloomStrength: 0.28,
    bloomThreshold: 1.08,
    bloomRadius: 0.25,
    bloomTint: [1.02, 0.98, 0.94],
    vignetteIntensity: 0.20,
    vignetteSoftness: 0.62,
    filmGrain: 0.010,
    chromaticAberration: 0.0005,
    sharpen: 0.14,
    fogColorTint: [1.0, 1.0, 1.0],
    fogDensityScale: 1.0,
  },
  {
    id: 'velvet-crimson-dusk',
    name: 'Velvet Crimson Dusk',
    description:
      'Gothic industrial twilight: subtle plum-violet shadow lift, smoky copper midtones, and dramatic glowing ember highlights.',
    inspiration: 'Bloodborne / Castlevania Gothic Industrial Dusk',
    toneMapper: 'agx',
    exposure: 1.05,
    contrast: 1.13,
    saturation: 1.03,
    vibrance: 0.17,
    temperature: 0.06,
    tint: 0.12,
    lift: [0.006, -0.012, 0.014],
    gamma: [1.04, 0.97, 0.96],
    gain: [1.08, 0.96, 0.89],
    shadowTint: [1.02, 0.88, 1.08],
    highlightTint: [1.10, 0.92, 0.86],
    splitBalance: 0.03,
    bloomStrength: 0.37,
    bloomThreshold: 1.00,
    bloomRadius: 0.35,
    bloomTint: [1.10, 0.82, 0.74],
    vignetteIntensity: 0.34,
    vignetteSoftness: 0.50,
    filmGrain: 0.022,
    chromaticAberration: 0.0015,
    sharpen: 0.21,
    fogColorTint: [1.04, 0.90, 0.98],
    fogDensityScale: 1.05,
  },
] as const;

export const DEFAULT_COLOR_LAYER = 'agx-ashen-vow';

const COLOR_LAYER_MAP: ReadonlyMap<string, ColorLayerConfig> = new Map(
  COLOR_LAYERS.map((layer) => [layer.id, layer]),
);

export function getColorLayerById(id: string): ColorLayerConfig {
  return COLOR_LAYER_MAP.get(id) ?? COLOR_LAYER_MAP.get(DEFAULT_COLOR_LAYER)!;
}
