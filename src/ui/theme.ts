import type { ChapterId, SpeakerId } from '../game/types';

/**
 * Harmonized dark-industrial & forged-brass palette tokens synchronized with
 * /home/antigravity/Tit-assets/art/manifest.json and UI_REDESIGN_SPEC.md.
 */
export const UI_PALETTE = {
  bgObsidian: '#0B0D10',
  panelSurface: '#14181E',
  panelSurfaceMid: '#1D2228',
  panelSurfaceAlpha: 'rgba(18, 22, 28, 0.88)',
  panelBorder: '#353C45',
  panelAccentBrass: '#C79A54',
  brassHighlight: '#E3C27A',
  brassTarnished: '#8A6936',
  textPrimary: '#EDE2D0',
  textSecondary: '#BFB2A0',
  textMuted: '#7C8086',
  accentLanternAmber: '#E89B3C',
  accentLanternGlow: '#FFB85C',
  accentCopper: '#C84D24',
  accentEmberOrange: '#D94E28',
  accentCrimsonWax: '#8E2420',
  accentDangerCrimson: '#B83324',
  accentSteelBlue: '#4E6B80',
  accentGasGauge: '#6D9BB5',
  accentSteamBright: '#9FD0E6',
  accentBladeSilver: '#C8D1D8',
  accentObjectiveGold: '#E3C27A',
  shadowDeep: '#07090C',
} as const;

/** Resolve a runtime public/art/ asset URL compatible with Vite base './'. */
export function resolveArtUrl(filenameOrPath: string | null | undefined): string | null {
  if (!filenameOrPath) return null;
  if (
    filenameOrPath.startsWith('http://') ||
    filenameOrPath.startsWith('https://') ||
    filenameOrPath.startsWith('data:') ||
    filenameOrPath.startsWith('./art/') ||
    filenameOrPath.startsWith('/art/')
  ) {
    return filenameOrPath;
  }
  const base =
    typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL
      ? import.meta.env.BASE_URL
      : './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const cleanName = filenameOrPath.replace(/^(\.\/|\/)?art\//, '');
  return `${normalizedBase}art/${cleanName}`;
}

export const TITLE_KEYART_URL = resolveArtUrl('title_keyart.png') ?? './art/title_keyart.png';
export const SKY_CANYON_DUSK_URL =
  resolveArtUrl('sky_canyon_dusk.png') ?? './art/sky_canyon_dusk.png';
export const UI_ORNAMENT_URL =
  resolveArtUrl('ui_frame_ornament.png') ?? './art/ui_frame_ornament.png';

export const PORTRAIT_FILENAMES: Record<SpeakerId, string | null> = {
  kreepa: 'portrait_kreepa.png',
  kreepa_angry: 'portrait_kreepa_angry.png',
  ahil: 'portrait_ahil.png',
  general: 'portrait_general.png',
  dad: 'portrait_dad.png',
  mom: 'portrait_mom.png',
  soldier: 'portrait_soldier.png',
  narrator: null,
};

export interface SpeakerVisualMeta {
  defaultName: string;
  defaultRole: string;
  accent: string;
  rimGlow: string;
  plateTint: string;
  intense?: boolean;
}

export const SPEAKER_VISUAL_META: Record<SpeakerId, SpeakerVisualMeta> = {
  kreepa: {
    defaultName: 'Kreepa',
    defaultRole: 'Survivor of Village Krito',
    accent: '#E3C27A',
    rimGlow: 'rgba(232, 155, 60, 0.44)',
    plateTint: 'rgba(232, 155, 60, 0.14)',
  },
  kreepa_angry: {
    defaultName: 'Kreepa',
    defaultRole: 'Defiant Frontier Blade',
    accent: '#D94E28',
    rimGlow: 'rgba(217, 78, 40, 0.58)',
    plateTint: 'rgba(217, 78, 40, 0.2)',
    intense: true,
  },
  ahil: {
    defaultName: 'Corporal Ahil',
    defaultRole: 'Southern Garrison Officer',
    accent: '#6D9BB5',
    rimGlow: 'rgba(109, 155, 181, 0.46)',
    plateTint: 'rgba(78, 107, 128, 0.18)',
  },
  general: {
    defaultName: 'Regional General',
    defaultRole: 'Military Judge & Commander',
    accent: '#C79A54',
    rimGlow: 'rgba(199, 154, 84, 0.48)',
    plateTint: 'rgba(199, 154, 84, 0.16)',
  },
  dad: {
    defaultName: 'Father',
    defaultRole: 'Krito Canyon Patriarch',
    accent: '#E89B3C',
    rimGlow: 'rgba(232, 155, 60, 0.38)',
    plateTint: 'rgba(232, 155, 60, 0.12)',
  },
  mom: {
    defaultName: 'Mother',
    defaultRole: 'Mistress of the Farmhouse',
    accent: '#E3C27A',
    rimGlow: 'rgba(227, 194, 122, 0.38)',
    plateTint: 'rgba(227, 194, 122, 0.12)',
  },
  soldier: {
    defaultName: 'Armored Trooper',
    defaultRole: 'Railway Infantry',
    accent: '#9FD0E6',
    rimGlow: 'rgba(109, 155, 181, 0.36)',
    plateTint: 'rgba(78, 107, 128, 0.16)',
  },
  narrator: {
    defaultName: 'Chronicle',
    defaultRole: 'Ashen Vow — Act I',
    accent: '#C79A54',
    rimGlow: 'rgba(199, 154, 84, 0.28)',
    plateTint: 'rgba(199, 154, 84, 0.1)',
  },
};

export function getPortraitUrl(speakerId: SpeakerId, explicitUrl?: string | null): string | null {
  if (explicitUrl) return resolveArtUrl(explicitUrl);
  const file = PORTRAIT_FILENAMES[speakerId];
  return file ? resolveArtUrl(file) : null;
}

export interface ChapterArtMeta {
  backdropFile: string;
  featuredPortraitFile: string | null;
  accentColor: string;
  gradientCss: string;
  tag: string;
}

export const CHAPTER_ART_META: Record<ChapterId, ChapterArtMeta> = {
  scene_1a_krito_feast: {
    backdropFile: 'tex_farmhouse_wood.png',
    featuredPortraitFile: 'portrait_dad.png',
    accentColor: '#E89B3C',
    gradientCss:
      'linear-gradient(115deg, rgba(20, 16, 12, 0.45) 0%, rgba(18, 14, 11, 0.72) 55%, rgba(11, 13, 16, 0.94) 100%)',
    tag: 'SURVIVAL PROLOGUE',
  },
  scene_1b_railway_rubble: {
    backdropFile: 'sky_canyon_dusk.png',
    featuredPortraitFile: 'portrait_kreepa_angry.png',
    accentColor: '#D94E28',
    gradientCss:
      'linear-gradient(115deg, rgba(22, 18, 16, 0.38) 0%, rgba(28, 17, 14, 0.7) 55%, rgba(11, 13, 16, 0.95) 100%)',
    tag: 'ARTILLERY & DEFIANCE',
  },
  scene_2_armored_train: {
    backdropFile: 'tex_armored_steel.png',
    featuredPortraitFile: 'portrait_general.png',
    accentColor: '#C79A54',
    gradientCss:
      'linear-gradient(115deg, rgba(16, 20, 26, 0.42) 0%, rgba(22, 28, 36, 0.75) 55%, rgba(11, 13, 16, 0.95) 100%)',
    tag: 'INTERROGATION',
  },
  scene_3_garrison_yard: {
    backdropFile: 'title_keyart.png',
    featuredPortraitFile: 'portrait_kreepa.png',
    accentColor: '#9FD0E6',
    gradientCss:
      'linear-gradient(115deg, rgba(16, 22, 28, 0.32) 0%, rgba(18, 22, 28, 0.68) 55%, rgba(11, 13, 16, 0.94) 100%)',
    tag: 'ACT I CLIMAX',
  },
  mode_training_yard: {
    backdropFile: 'tex_garrison_stone.png',
    featuredPortraitFile: 'portrait_kreepa.png',
    accentColor: '#6D9BB5',
    gradientCss:
      'linear-gradient(115deg, rgba(18, 24, 30, 0.4) 0%, rgba(18, 24, 30, 0.74) 55%, rgba(11, 13, 16, 0.95) 100%)',
    tag: 'GAS RIG TIME TRIAL',
  },
  mode_canyon_breach: {
    backdropFile: 'sky_canyon_dusk.png',
    featuredPortraitFile: 'portrait_ahil.png',
    accentColor: '#E3C27A',
    gradientCss:
      'linear-gradient(115deg, rgba(20, 22, 27, 0.38) 0%, rgba(22, 20, 18, 0.72) 55%, rgba(11, 13, 16, 0.95) 100%)',
    tag: 'TITAN HUNT SIEGE',
  },
  mode_endless_hunt: {
    backdropFile: 'title_keyart.png',
    featuredPortraitFile: 'portrait_kreepa_angry.png',
    accentColor: '#C84D24',
    gradientCss:
      'linear-gradient(115deg, rgba(24, 15, 16, 0.36) 0%, rgba(24, 14, 14, 0.72) 55%, rgba(11, 13, 16, 0.95) 100%)',
    tag: 'ENDLESS RAILWAY SIEGE',
  },
};

export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

export function clampPct(val: number, min = 0, max = 100): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}
