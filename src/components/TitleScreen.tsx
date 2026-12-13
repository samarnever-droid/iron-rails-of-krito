import React, { useMemo, useState } from 'react';
import { computeHunterRank } from '../game/physics';
import type { ChapterConfig, ChapterId, SaveData } from '../game/types';
import { TITLE_KEYART_URL } from '../ui/theme';
import {
  ChaptersIcon,
  CodexIcon,
  ControlsIcon,
  CrossedBladesIcon,
  ForgeIcon,
  IronRailsLockup,
  MuteIcon,
  SettingsIcon,
} from './Emblems';

export interface TitleScreenProps {
  selectedChapter: ChapterConfig;
  save: SaveData;
  muted?: boolean;
  audioUnlocked?: boolean;
  reducedMotion?: boolean;
  onBeginStory: () => void;
  onContinueChapter?: (chapterId: ChapterId) => void;
  onOpenChapterSelect: () => void;
  onOpenCodex: () => void;
  onOpenArmory: () => void;
  onOpenSettings: () => void;
  onOpenControls: () => void;
  onToggleMute?: () => void;
  onUnlockAudio?: () => void;
}

interface EmberSpec {
  left: string;
  bottom: string;
  size: number;
  delay: string;
  duration: string;
  color: string;
}

const EMBER_MOTES: EmberSpec[] = [
  { left: '7%', bottom: '8%', size: 4, delay: '0s', duration: '5.2s', color: '#FFB85C' },
  { left: '14%', bottom: '12%', size: 3, delay: '1.1s', duration: '6.4s', color: '#D94E28' },
  { left: '22%', bottom: '6%', size: 5, delay: '2.4s', duration: '5.8s', color: '#E89B3C' },
  { left: '34%', bottom: '10%', size: 3, delay: '0.6s', duration: '7.1s', color: '#FFB85C' },
  { left: '61%', bottom: '16%', size: 4, delay: '1.7s', duration: '4.9s', color: '#D94E28' },
  { left: '74%', bottom: '12%', size: 3, delay: '2.9s', duration: '6.1s', color: '#E89B3C' },
  { left: '84%', bottom: '9%', size: 4, delay: '0.9s', duration: '5.5s', color: '#FFB85C' },
  { left: '92%', bottom: '14%', size: 3, delay: '3.3s', duration: '6.8s', color: '#D94E28' },
];

export function TitleScreen({
  selectedChapter,
  save,
  muted = false,
  audioUnlocked = false,
  reducedMotion = false,
  onBeginStory,
  onContinueChapter,
  onOpenChapterSelect,
  onOpenCodex,
  onOpenArmory,
  onOpenSettings,
  onOpenControls,
  onToggleMute,
  onUnlockAudio,
}: TitleScreenProps) {
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const rank = useMemo(() => computeHunterRank(save.hunterXp), [save.hunterXp]);

  const hasStoryProgress =
    save.completedChapters.length > 0 && selectedChapter.id !== 'scene_1a_krito_feast';
  const disableMotion = reducedMotion || save.controls.reducedMotion;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disableMotion) return;
    const nx = e.clientX / Math.max(1, window.innerWidth) - 0.5;
    const ny = e.clientY / Math.max(1, window.innerHeight) - 0.5;
    setParallax({ x: -nx * 12, y: -ny * 8 });
  };

  const handlePrimaryStart = () => {
    onUnlockAudio?.();
    if (hasStoryProgress && onContinueChapter) {
      onContinueChapter(selectedChapter.id);
      return;
    }
    onBeginStory();
  };

  return (
    <div
      data-testid="title-screen"
      onPointerMove={handlePointerMove}
      className="fixed inset-0 z-20 flex flex-col justify-between overflow-hidden select-none bg-[#0E1115]"
    >
      {/* Full-Bleed Painterly Key Art Backdrop with subtle parallax (never hides Kreepa or Railway Cannon) */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <img
          src={TITLE_KEYART_URL}
          alt="Kreepa overlooking the firing Armored Railway Cannon and Southern Colossi"
          className="w-full h-full object-cover object-[36%_24%] sm:object-center transition-transform duration-300 ease-out will-change-transform"
          style={
            disableMotion
              ? undefined
              : {
                  transform: `scale(1.035) translate3d(${parallax.x.toFixed(1)}px, ${parallax.y.toFixed(1)}px, 0)`,
                }
          }
        />

        {/* Upper-left storm-sky scrim for razor-sharp title typography + bottom command rail scrim */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(10, 13, 17, 0.78) 0%, rgba(10, 13, 17, 0.14) 24%, rgba(10, 13, 17, 0.04) 60%, rgba(10, 13, 17, 0.90) 90%, rgba(7, 9, 12, 0.97) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 52% 44%, rgba(14, 17, 21, 0) 48%, rgba(7, 9, 12, 0.62) 100%)',
          }}
        />

        {/* Subtle drifting ember sparks */}
        {!disableMotion &&
          EMBER_MOTES.map((mote, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="absolute rounded-full animate-ember"
              style={{
                left: mote.left,
                bottom: mote.bottom,
                width: mote.size,
                height: mote.size,
                backgroundColor: mote.color,
                boxShadow: `0 0 8px ${mote.color}`,
                animationDelay: mote.delay,
                animationDuration: mote.duration,
              }}
            />
          ))}
      </div>

      {/* TOP BAR: Compact Engraved Title Lockup (top-left storm sky) + Compact Audio/Rank Strip (top-right) */}
      <header className="relative z-10 flex items-start justify-between gap-3 px-4 pt-3.5 sm:px-8 sm:pt-6 pointer-events-none">
        <div className="pointer-events-auto max-w-[78vw] sm:max-w-none">
          <IronRailsLockup />
        </div>

        <div className="pointer-events-auto flex items-center gap-2 shrink-0">
          {/* Compact Garrison Ledger Badge (desktop/tablet) */}
          <div className="hidden md:flex items-center gap-2.5 px-3 py-1.5 iron-plate rounded-[2px] text-xs">
            <span className="text-[#B3A797] font-medium">{rank.title}</span>
            <span className="h-3 w-[1px] bg-[#3B444E]" aria-hidden="true" />
            <span className="font-mono-num font-bold text-[#E89B3C]">{save.merit}</span>
            <span className="text-[10px] tracking-[0.14em] uppercase text-[#777B80]">MERIT</span>
          </div>

          {/* Audio Unlock / Mute Control */}
          {onToggleMute && (
            <button
              type="button"
              onClick={() => {
                onUnlockAudio?.();
                onToggleMute();
              }}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="forged-btn px-2.5 py-2 text-[11px] font-semibold tracking-wider uppercase min-h-[40px]"
            >
              <MuteIcon muted={muted} className="w-4 h-4" />
              <span className="hidden sm:inline text-[#EDE2D0]">
                {muted ? 'MUTED' : audioUnlocked ? 'AUDIO ON' : 'SOUND'}
              </span>
            </button>
          )}
        </div>
      </header>

      {/* BOTTOM COMMAND RAIL: Leaves full 16:9 hero art completely unobstructed in the center */}
      <footer
        className="relative z-10 px-4 pb-4 sm:px-8 sm:pb-6 pointer-events-none"
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
      >
        <div className="pointer-events-auto max-w-6xl mx-auto flex flex-col gap-2.5">
          {/* Concise active chapter cue + audio unlock indicator */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#B3A797] px-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-block w-1.5 h-1.5 bg-[#E89B3C] rotate-45 shrink-0" aria-hidden="true" />
              <span className="font-semibold uppercase tracking-[0.14em] text-[#E3A84B] shrink-0">
                {selectedChapter.actLabel}
              </span>
              <span className="text-[#777B80]" aria-hidden="true">
                /
              </span>
              <span className="truncate text-[#EDE2D0] font-medium hud-text-shadow">
                {selectedChapter.title}
              </span>
            </div>

            <button
              type="button"
              onClick={() => onUnlockAudio?.()}
              className="hidden sm:inline-flex items-center gap-2 text-[11px] tracking-[0.12em] uppercase text-[#B3A797] hover:text-[#EDE2D0] cursor-pointer"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  muted ? 'bg-[#A82A24]' : audioUnlocked ? 'bg-[#E89B3C]' : 'bg-[#6D9BB5]'
                }`}
              />
              <span>
                {muted
                  ? 'Audio muted'
                  : audioUnlocked
                    ? 'Score & SFX active · Enter to launch'
                    : 'Click any control to unlock audio'}
              </span>
            </button>
          </div>

          {/* Primary + Secondary Forged Navigation Bar */}
          <div className="iron-panel rounded-[2px] p-2 sm:p-2.5 flex flex-col lg:flex-row lg:items-center gap-2">
            {/* Primary Story Action */}
            <div className="flex items-stretch gap-2 shrink-0">
              <button
                type="button"
                data-testid="begin-story-btn"
                onClick={handlePrimaryStart}
                className="forged-btn-primary flex-1 lg:flex-none px-5 sm:px-7 py-3 min-h-[48px] font-display text-sm sm:text-[15px] font-bold tracking-[0.1em] uppercase whitespace-nowrap"
              >
                <CrossedBladesIcon className="w-4 h-4" />
                <span>{hasStoryProgress ? 'Continue Act I' : 'Begin Act I Story'}</span>
              </button>

              {hasStoryProgress && (
                <button
                  type="button"
                  onClick={() => {
                    onUnlockAudio?.();
                    onBeginStory();
                  }}
                  className="forged-btn-brass px-3.5 py-3 min-h-[48px] text-xs font-semibold tracking-[0.08em] uppercase whitespace-nowrap"
                  title="Start from Scene 1A: Village Krito"
                >
                  Scene 1A
                </button>
              )}
            </div>

            <div className="hidden lg:block w-[1px] h-8 bg-[#3B444E]/80 mx-1" aria-hidden="true" />

            {/* Secondary Menu Buttons */}
            <nav
              aria-label="Main Menu"
              className="grid grid-cols-2 sm:grid-cols-5 lg:flex lg:flex-1 lg:items-center gap-1.5 sm:gap-2"
            >
              <button
                type="button"
                data-testid="open-chapters-btn"
                onClick={() => {
                  onUnlockAudio?.();
                  onOpenChapterSelect();
                }}
                className="forged-btn lg:flex-1 px-3 py-2.5 min-h-[44px] text-xs font-semibold tracking-[0.08em] uppercase whitespace-nowrap"
              >
                <ChaptersIcon className="w-3.5 h-3.5 text-[#E89B3C]" />
                <span>Chapter Select</span>
              </button>

              <button
                type="button"
                data-testid="open-codex-btn"
                onClick={() => {
                  onUnlockAudio?.();
                  onOpenCodex();
                }}
                className="forged-btn lg:flex-1 px-3 py-2.5 min-h-[44px] text-xs font-semibold tracking-[0.08em] uppercase whitespace-nowrap"
              >
                <CodexIcon className="w-3.5 h-3.5 text-[#B38A4C]" />
                <span>Codex & Lore</span>
              </button>

              <button
                type="button"
                data-testid="open-armory-btn"
                onClick={() => {
                  onUnlockAudio?.();
                  onOpenArmory();
                }}
                className="forged-btn lg:flex-1 px-3 py-2.5 min-h-[44px] text-xs font-semibold tracking-[0.08em] uppercase whitespace-nowrap"
              >
                <ForgeIcon className="w-3.5 h-3.5 text-[#E3A84B]" />
                <span>Armory</span>
              </button>

              <button
                type="button"
                data-testid="open-controls-btn"
                onClick={() => {
                  onUnlockAudio?.();
                  onOpenControls();
                }}
                className="forged-btn lg:flex-1 px-3 py-2.5 min-h-[44px] text-xs font-semibold tracking-[0.08em] uppercase whitespace-nowrap"
              >
                <ControlsIcon className="w-3.5 h-3.5 text-[#6D9BB5]" />
                <span>Controls</span>
              </button>

              <button
                type="button"
                data-testid="open-settings-btn"
                onClick={() => {
                  onUnlockAudio?.();
                  onOpenSettings();
                }}
                className="forged-btn col-span-2 sm:col-span-1 lg:flex-1 px-3 py-2.5 min-h-[44px] text-xs font-semibold tracking-[0.08em] uppercase whitespace-nowrap"
              >
                <SettingsIcon className="w-3.5 h-3.5 text-[#C8D1D8]" />
                <span>Settings</span>
              </button>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
