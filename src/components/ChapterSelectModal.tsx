import React, { useEffect, useState } from 'react';
import { getFrontierChapters, getStoryChapters } from '../game/chapters';
import type { ChapterConfig, ChapterId, SaveData } from '../game/types';
import { CHAPTER_ART_META, formatClock, resolveArtUrl } from '../ui/theme';
import { ChaptersIcon, CrossedBladesIcon, RailwayCrestIcon } from './Emblems';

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
        className={`group rounded-[2px] border overflow-hidden flex flex-col justify-between bg-[#13181F] transition-colors ${
          selected
            ? 'border-[#E89B3C] shadow-[0_0_20px_rgba(232,155,60,0.2)]'
            : 'border-[#3B444E] hover:border-[#B38A4C]/80'
        }`}
      >
        {/* Illustrated Card Banner */}
        <div>
          <div className="relative h-[96px] sm:h-[108px] overflow-hidden border-b border-[#3B444E]/80 bg-[#0E1115]">
            {backdropUrl && (
              <img
                src={backdropUrl}
                alt=""
                aria-hidden="true"
                className="w-full h-full object-cover opacity-55 group-hover:scale-105 transition-transform duration-300"
              />
            )}
            <div className="absolute inset-0" style={{ background: art.gradientCss }} />

            {/* Banner Content */}
            <div className="absolute inset-0 p-3 flex items-end justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className="inline-block w-1.5 h-1.5 rotate-45 shrink-0"
                    style={{ backgroundColor: art.accentColor }}
                  />
                  <span
                    className="text-[10px] font-bold tracking-[0.14em] uppercase hud-text-shadow"
                    style={{ color: art.accentColor }}
                  >
                    {ch.actLabel}
                  </span>
                </div>
                <h3 className="mt-0.5 font-display text-sm sm:text-base font-bold text-[#EDE2D0] leading-tight hud-text-shadow truncate">
                  {ch.title}
                </h3>
                <div className="text-[11px] text-[#B3A797] truncate">{ch.location}</div>
              </div>

              {portraitUrl && (
                <div
                  className="w-12 h-12 sm:w-14 sm:h-14 shrink-0 rounded-[2px] overflow-hidden border bg-[#0E1115]"
                  style={{ borderColor: `${art.accentColor}AA` }}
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

            {/* Top-right completion / mode tag */}
            <div className="absolute top-2 right-2 flex items-center gap-1.5">
              {completed && (
                <span className="px-1.5 py-0.5 text-[9.5px] font-bold tracking-[0.12em] uppercase bg-[#1B2B20]/90 border border-[#B38A4C] text-[#FFB85C] rounded-[2px]">
                  CLEARED
                </span>
              )}
              <span className="px-1.5 py-0.5 text-[9.5px] font-semibold tracking-[0.1em] uppercase bg-[#0E1115]/85 border border-[#3B444E] text-[#EDE2D0] rounded-[2px]">
                {art.tag}
              </span>
            </div>
          </div>

          {/* Card Body */}
          <div className="p-3.5">
            <p className="text-xs leading-relaxed text-[#B3A797]">{ch.briefing}</p>

            {/* Telemetry Chips */}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#B3A797]">
              <span className="font-mono-num text-[#E89B3C]">+{ch.meritReward} Merit</span>
              <span className="text-[#3B444E]">•</span>
              <span className="font-mono-num">Par {formatClock(ch.parTimeSeconds)}</span>
              {ch.titans.length > 0 && (
                <>
                  <span className="text-[#3B444E]">•</span>
                  <span className="font-mono-num">
                    {ch.isFreeroam ? 'Endless Waves' : `${ch.titans.length} Threats`}
                  </span>
                </>
              )}
              {best > 0 && (
                <>
                  <span className="text-[#3B444E]">•</span>
                  <span className="font-mono-num text-[#6D9BB5]">Best {best.toLocaleString()}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Action Row */}
        <div className="px-3.5 pb-3.5 pt-1 flex items-center justify-end gap-2">
          {onSelectChapter && (
            <button
              type="button"
              onClick={() => onSelectChapter(ch.id)}
              className="forged-btn px-3 py-2 text-[11px] font-semibold tracking-[0.08em] uppercase min-h-[38px]"
            >
              {selected ? 'Selected' : 'Focus'}
            </button>
          )}
          <button
            type="button"
            data-testid={`deploy-chapter-${ch.id}`}
            onClick={() => onDeployChapter(ch.id)}
            className="forged-btn-primary px-4 py-2 text-[11px] font-display font-bold tracking-[0.1em] uppercase min-h-[38px]"
          >
            <CrossedBladesIcon className="w-3.5 h-3.5" />
            <span>{ch.category === 'story' ? 'Launch Scene' : 'Deploy Mode'}</span>
          </button>
        </div>
      </article>
    );
  };

  return (
    <div
      data-testid="chapter-select-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#07090C]/86 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Chapter Select and Frontier Modes"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-4xl max-h-[90vh] flex flex-col iron-panel rounded-[2px] overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#B38A4C]/30 flex items-start justify-between gap-4 bg-[#11151B]">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[2px] bg-[#1D242E] border border-[#B38A4C]/60 flex items-center justify-center shrink-0 mt-0.5">
              <RailwayCrestIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg sm:text-2xl font-bold uppercase text-[#EDE2D0]">
                Chapter Select & Frontier Modes
              </h2>
              <p className="mt-0.5 text-xs text-[#B3A797]">
                Jump directly into any Act I story scene or launch replayable Southern Frontier combat drills.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="forged-btn px-3.5 py-2 text-xs font-semibold tracking-[0.08em] uppercase min-h-[40px] shrink-0"
          >
            Close
          </button>
        </div>

        {/* Category Tabs */}
        <div className="px-4 sm:px-6 pt-3 pb-2 bg-[#12171E] border-b border-[#3B444E]/75 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('story')}
            className={`px-4 py-2 text-xs font-display font-bold uppercase tracking-[0.1em] rounded-[2px] border cursor-pointer transition-colors ${
              tab === 'story'
                ? 'bg-[#2B2016] border-[#E89B3C] text-[#FFB85C]'
                : 'bg-[#161B21] border-[#3B444E] text-[#B3A797] hover:text-[#EDE2D0]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <ChaptersIcon className="w-3.5 h-3.5" />
              Act I Story ({storyChapters.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTab('frontier')}
            className={`px-4 py-2 text-xs font-display font-bold uppercase tracking-[0.1em] rounded-[2px] border cursor-pointer transition-colors ${
              tab === 'frontier'
                ? 'bg-[#2B2016] border-[#E89B3C] text-[#FFB85C]'
                : 'bg-[#161B21] border-[#3B444E] text-[#B3A797] hover:text-[#EDE2D0]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <CrossedBladesIcon className="w-3.5 h-3.5" />
              Frontier Modes ({frontierChapters.length})
            </span>
          </button>
        </div>

        {/* Scrollable Chapter Grid */}
        <div className="p-4 sm:p-6 overflow-y-auto iron-scroll grid grid-cols-1 md:grid-cols-2 gap-4">
          {activeList.map(renderCard)}
        </div>
      </div>
    </div>
  );
}
