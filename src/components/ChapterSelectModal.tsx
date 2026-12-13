import React, { useEffect, useState } from 'react';
import { getFrontierChapters, getStoryChapters } from '../game/chapters';
import type { ChapterConfig, ChapterId, SaveData } from '../game/types';
import { CHAPTER_ART_META, formatClock, resolveArtUrl } from '../ui/theme';
import {
  BrassDividerClasp,
  ChaptersIcon,
  CompassRoseWatermark,
  CrossedBladesIcon,
  DossierCornerBrackets,
  RailwayCrestIcon,
  WaxSealBadge,
} from './Emblems';

export interface ChapterSelectModalProps {
  save: SaveData;
  selectedChapterId: ChapterId;
  onSelectChapter?: (id: ChapterId) => void;
  onDeployChapter: (id: ChapterId) => void;
  onClose: () => void;
}

type ChapterTab = 'story' | 'frontier';

export function ChapterSelectModal({
  save,
  selectedChapterId,
  onSelectChapter,
  onDeployChapter,
  onClose,
}: ChapterSelectModalProps) {
  const storyChapters = getStoryChapters();
  const frontierChapters = getFrontierChapters();

  const initialTab: ChapterTab = frontierChapters.some((c) => c.id === selectedChapterId)
    ? 'frontier'
    : 'story';
  const [tab, setTab] = useState<ChapterTab>(initialTab);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const activeList = tab === 'story' ? storyChapters : frontierChapters;

  const renderCard = (ch: ChapterConfig) => {
    const completed = save.completedChapters.includes(ch.id);
    const selected = ch.id === selectedChapterId;
    const best = save.bestScores[ch.id] ?? 0;
    const art = CHAPTER_ART_META[ch.id];
    const backdropUrl = resolveArtUrl(art.backdropFile);
    const portraitUrl = resolveArtUrl(art.featuredPortraitFile);

    return (
      <article
        key={ch.id}
        data-testid={`chapter-card-${ch.id}`}
        className={`dossier-card group relative p-2.5 sm:p-3 flex flex-col sm:flex-row items-stretch gap-3.5 transition-all ${
          selected
            ? 'border-[#E3C27A] shadow-[0_0_24px_rgba(232,155,60,0.22)]'
            : 'hover:border-[#C79A54]/75'
        }`}
      >
        <DossierCornerBrackets size={18} />

        {/* Left: Beveled Painted Scene Thumbnail Frame */}
        <div className="relative w-full sm:w-[215px] h-[112px] sm:h-auto min-h-[112px] shrink-0 overflow-hidden border border-[#C79A54]/55 bg-[#0B0D10]">
          {backdropUrl && (
            <img
              src={backdropUrl}
              alt=""
              aria-hidden="true"
              className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-300"
            />
          )}
          <div className="absolute inset-0" style={{ background: art.gradientCss }} />
          <div
            aria-hidden="true"
            className="absolute inset-0 shadow-[inset_0_0_22px_rgba(7,9,12,0.88)]"
          />

          {/* Top-left Mode Tag */}
          <span
            className="absolute top-2 left-2 px-1.5 py-0.5 text-[9px] font-display font-bold tracking-[0.14em] uppercase bg-[#0B0D10]/88 border border-[#C79A54]/50 text-[#EDE2D0]"
          >
            {art.tag}
          </span>

          {/* Bottom-right Character Portrait Medallion Inset */}
          {portraitUrl && (
            <div
              className="absolute bottom-2 right-2 w-10 h-11 portrait-octagon overflow-hidden border bg-[#0B0D10]"
              style={{ borderColor: art.accentColor }}
            >
              <img
                src={portraitUrl}
                alt=""
                aria-hidden="true"
                className="w-full h-full object-cover object-top"
              />
            </div>
          )}
        </div>

        {/* Middle & Right: Dossier Metadata + Crimson Wax Seal + Launch Action */}
        <div className="relative flex-1 min-w-0 flex flex-col justify-between gap-2.5 pr-1">
          {/* Stamped Crimson Wax Seal on Cleared Operations */}
          {completed && (
            <div className="absolute -top-2 right-0 z-10">
              <WaxSealBadge label="Operation Cleared" glyph="✓" size="sm" />
            </div>
          )}

          <div className={completed ? 'pr-12' : ''}>
            <div className="flex items-center gap-2">
              <span
                className="inline-block w-1.5 h-1.5 rotate-45 shrink-0"
                style={{ backgroundColor: art.accentColor }}
              />
              <span
                className="font-display text-[10.5px] font-bold tracking-[0.18em] uppercase"
                style={{ color: art.accentColor }}
              >
                {ch.actLabel}
              </span>
              <span className="text-[#7C8086]" aria-hidden="true">//</span>
              <span className="text-[11px] text-[#BFB2A0] truncate">{ch.location}</span>
            </div>

            <h3 className="mt-0.5 font-display text-base sm:text-lg font-bold uppercase text-[#EDE2D0] leading-tight">
              {ch.title}
            </h3>

            <p className="mt-1 text-xs leading-relaxed text-[#BFB2A0] line-clamp-2">
              {ch.briefing}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#C79A54]/20">
            {/* Telemetry Strip */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#BFB2A0]">
              <span className="font-mono-num font-bold text-[#E3C27A]">+{ch.meritReward} Merit</span>
              <span className="text-[#C79A54]/50">◆</span>
              <span className="font-mono-num">Par {formatClock(ch.parTimeSeconds)}</span>
              {ch.titans.length > 0 && (
                <>
                  <span className="text-[#C79A54]/50">◆</span>
                  <span className="font-mono-num">
                    {ch.isFreeroam ? 'Endless Waves' : `${ch.titans.length} Threats`}
                  </span>
                </>
              )}
              {best > 0 && (
                <>
                  <span className="text-[#C79A54]/50">◆</span>
                  <span className="font-mono-num text-[#9FD0E6]">Best {best.toLocaleString()}</span>
                </>
              )}
            </div>

            {/* Action Row */}
            <div className="flex items-center gap-2 ml-auto">
              {onSelectChapter && (
                <button
                  type="button"
                  onClick={() => onSelectChapter(ch.id)}
                  className={`forged-ghost-brass px-3 py-1.5 text-[10.5px] font-display font-semibold tracking-[0.12em] uppercase min-h-[34px] ${
                    selected ? 'border-[#E3C27A] text-[#FFB85C]' : ''
                  }`}
                >
                  {selected ? 'Selected' : 'Focus'}
                </button>
              )}
              <button
                type="button"
                data-testid={`deploy-chapter-${ch.id}`}
                onClick={() => onDeployChapter(ch.id)}
                className="forged-cta px-4 py-1.5 text-[11px] font-display font-bold tracking-[0.12em] uppercase min-h-[34px]"
              >
                <CrossedBladesIcon className="w-3.5 h-3.5" />
                <span>{ch.category === 'story' ? 'Launch Scene' : 'Deploy Mode'}</span>
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div
      data-testid="chapter-select-modal"
      className="fixed inset-0 z-40 flex items-center justify-center war-table-bg p-3 sm:p-5 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Chapter Select and Frontier Modes"
      onClick={onClose}
    >
      {/* Subtle War-Table Compass Rose Watermarks */}
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -left-10 w-52 h-52 opacity-70" />
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -right-10 w-52 h-52 opacity-70" />

      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in relative w-full max-w-4xl max-h-[90vh] flex flex-col dossier-plate overflow-hidden"
      >
        <DossierCornerBrackets size={28} />

        {/* Header */}
        <div className="px-5 py-3.5 sm:px-7 sm:py-4 border-b border-[#C79A54]/30 flex items-start justify-between gap-4 bg-[#0E1115]/90">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 portrait-octagon bg-[#1D2228] border border-[#C79A54]/70 flex items-center justify-center shrink-0 mt-0.5">
              <RailwayCrestIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-display font-bold tracking-[0.22em] uppercase text-[#C79A54]">
                WAR-TABLE // SOUTHERN CANYON SECTOR
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold uppercase text-[#EDE2D0]">
                Chapter Select & Frontier Modes
              </h2>
              <p className="mt-0.5 text-xs text-[#BFB2A0]">
                Deploy into any Act I story chapter or launch replayable Southern Frontier combat operations.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="forged-ghost-brass px-3.5 py-2 text-[11px] font-display font-semibold tracking-[0.12em] uppercase min-h-[36px] shrink-0"
          >
            Close
          </button>
        </div>

        {/* Notched Brass Tab Bar (modeled on ui_concept_menus.png) */}
        <div className="px-5 sm:px-7 py-2.5 bg-[#12161C] border-b border-[#C79A54]/25 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setTab('story')}
              className={`relative pb-1.5 px-2 text-xs font-display font-bold uppercase tracking-[0.14em] cursor-pointer bg-transparent border-0 border-b-2 transition-colors ${
                tab === 'story'
                  ? 'border-[#E89B3C] text-[#FFB85C]'
                  : 'border-transparent text-[#BFB2A0] hover:text-[#EDE2D0]'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <ChaptersIcon className="w-3.5 h-3.5" />
                Act I Story ({storyChapters.length})
              </span>
              {tab === 'story' && (
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 -bottom-[5px] -translate-x-1/2 w-2 h-2 rotate-45 bg-[#FFB85C]"
                />
              )}
            </button>

            <span className="text-[#C79A54]/50 text-[10px]" aria-hidden="true">◆</span>

            <button
              type="button"
              onClick={() => setTab('frontier')}
              className={`relative pb-1.5 px-2 text-xs font-display font-bold uppercase tracking-[0.14em] cursor-pointer bg-transparent border-0 border-b-2 transition-colors ${
                tab === 'frontier'
                  ? 'border-[#E89B3C] text-[#FFB85C]'
                  : 'border-transparent text-[#BFB2A0] hover:text-[#EDE2D0]'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <CrossedBladesIcon className="w-3.5 h-3.5" />
                Frontier Modes ({frontierChapters.length})
              </span>
              {tab === 'frontier' && (
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 -bottom-[5px] -translate-x-1/2 w-2 h-2 rotate-45 bg-[#FFB85C]"
                />
              )}
            </button>
          </div>

          <div className="hidden md:block text-[10.5px] font-mono-num text-[#BFB2A0]">
            SECTORS CLEARED: <span className="text-[#E3C27A] font-bold">{save.completedChapters.length}/7</span>
          </div>
        </div>

        {/* Scrollable Horizontal Dossier Cards */}
        <div className="p-4 sm:p-5 overflow-y-auto iron-scroll flex flex-col gap-3">
          {activeList.map(renderCard)}
          <BrassDividerClasp className="mt-1 opacity-70" />
        </div>
      </div>
    </div>
  );
}
