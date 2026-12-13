import React, { useEffect, useMemo, useState } from 'react';
import type { ChapterId, CodexEntry, SaveData } from '../game/types';
import { CODEX_ENTRIES } from '../story/CodexData';
import {
  CODEX_PORTRAIT_MAP,
  type CodexCategoryFilter,
  DEFAULT_CODEX_ENTRIES,
} from '../ui/HudTypes';
import { getPortraitUrl, SPEAKER_VISUAL_META } from '../ui/theme';
import {
  BrassDividerClasp,
  CodexIcon,
  CompassRoseWatermark,
  CrossedChainsPadlock,
  DossierCornerBrackets,
  LockIcon,
  OctagonPortraitFrame,
  WaxSealBadge,
} from './Emblems';

export interface CodexModalProps {
  save: SaveData;
  entries?: readonly CodexEntry[];
  initialEntryId?: string;
  onClose: () => void;
}

const UNLOCK_LABELS: Record<ChapterId | 'always', string> = {
  always: 'Available',
  scene_1a_krito_feast: 'Complete Scene 1A — Village Krito',
  scene_1b_railway_rubble: 'Complete Scene 1B — The Railway Cannons & Rubble',
  scene_2_armored_train: 'Complete Scene 2 — The Armored Train',
  scene_3_garrison_yard: 'Complete Scene 3 — Southern Garrison & Breach',
  mode_training_yard: 'Complete Gas Rig Training Yard',
  mode_canyon_breach: 'Complete Canyon Railway Defense',
  mode_endless_hunt: 'Survive Southern Frontier Endless Hunt',
};

const FILTER_TABS: Array<{ id: CodexCategoryFilter; label: string }> = [
  { id: 'all', label: 'All Files' },
  { id: 'character', label: 'Dossiers' },
  { id: 'location', label: 'Locations' },
  { id: 'faction', label: 'Ordnance' },
  { id: 'shadow_file', label: 'Shadow File' },
];

export function CodexModal({
  save,
  entries,
  initialEntryId,
  onClose,
}: CodexModalProps) {
  const catalog: readonly CodexEntry[] =
    entries && entries.length > 0
      ? entries
      : CODEX_ENTRIES.length > 0
        ? CODEX_ENTRIES
        : DEFAULT_CODEX_ENTRIES;
  const [filter, setFilter] = useState<CodexCategoryFilter>('all');
  const [selectedId, setSelectedId] = useState<string>(initialEntryId ?? catalog[0]?.id ?? '');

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

  const isUnlocked = (entry: CodexEntry): boolean => {
    if (entry.unlockedAfter === 'always') return true;
    if (save.unlockedCodexIds.includes(entry.id)) return true;
    if (save.completedChapters.includes(entry.unlockedAfter)) return true;
    return false;
  };

  const filteredEntries = useMemo(() => {
    if (filter === 'all') return catalog;
    return catalog.filter((e) => e.category === filter);
  }, [catalog, filter]);

  useEffect(() => {
    if (!filteredEntries.some((e) => e.id === selectedId) && filteredEntries.length > 0) {
      setSelectedId(filteredEntries[0].id);
    }
  }, [filteredEntries, selectedId]);

  const activeEntry =
    filteredEntries.find((e) => e.id === selectedId) ?? filteredEntries[0] ?? null;
  const activeUnlocked = activeEntry ? isUnlocked(activeEntry) : false;

  const activeSpeaker = activeEntry ? CODEX_PORTRAIT_MAP[activeEntry.id] : undefined;
  const activePortraitUrl = activeSpeaker ? getPortraitUrl(activeSpeaker) : null;
  const speakerMeta = activeSpeaker ? SPEAKER_VISUAL_META[activeSpeaker] : null;

  const unlockedCount = catalog.filter(isUnlocked).length;

  return (
    <div
      data-testid="codex-modal"
      className="fixed inset-0 z-40 flex items-center justify-center war-table-bg p-3 sm:p-5 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Lore Codex and Character Dossiers"
      onClick={onClose}
    >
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
              <CodexIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-display font-bold tracking-[0.22em] uppercase text-[#C79A54]">
                MILITARY DOSSIER // ARCHIVE
              </div>
              <h2 className="font-display text-lg sm:text-2xl font-bold uppercase text-[#EDE2D0]">
                Garrison Archive & Lore Codex
              </h2>
              <p className="mt-0.5 text-xs text-[#BFB2A0]">
                Character dossiers, railway ordnance notes, and sealed tribunal dispatches ·{' '}
                <span className="font-mono-num font-bold text-[#E3C27A]">
                  {unlockedCount}/{catalog.length}
                </span>{' '}
                Decrypted
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="forged-ghost-brass px-3.5 py-2 text-[11px] font-display font-semibold tracking-[0.12em] uppercase min-h-[38px] shrink-0"
          >
            Close
          </button>
        </div>

        {/* Notched Brass Filter Rail */}
        <div className="px-5 sm:px-7 py-2.5 bg-[#12161C] border-b border-[#C79A54]/25 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {FILTER_TABS.map((t, idx) => {
            const active = filter === t.id;
            return (
              <React.Fragment key={t.id}>
                {idx > 0 && (
                  <span className="hidden sm:inline text-[#C79A54]/45 text-[9px]" aria-hidden="true">
                    ◆
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setFilter(t.id)}
                  className={`relative pb-1 px-1.5 text-[11px] font-display font-bold tracking-[0.14em] uppercase cursor-pointer bg-transparent border-0 border-b-2 transition-colors ${
                    active
                      ? t.id === 'shadow_file'
                        ? 'border-[#D94E28] text-[#FFB85C]'
                        : 'border-[#E89B3C] text-[#FFB85C]'
                      : 'border-transparent text-[#BFB2A0] hover:text-[#EDE2D0]'
                  }`}
                >
                  {t.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className={`absolute left-1/2 -bottom-[5px] -translate-x-1/2 w-1.5 h-1.5 rotate-45 ${
                        t.id === 'shadow_file' ? 'bg-[#D94E28]' : 'bg-[#FFB85C]'
                      }`}
                    />
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        {/* Two-Column Dossier Browser */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[270px_1fr] overflow-hidden">
          {/* Left Index List */}
          <div className="border-b md:border-b-0 md:border-r border-[#C79A54]/25 bg-[#0E1115]/95 overflow-y-auto iron-scroll max-h-[210px] md:max-h-none p-2.5 flex flex-col gap-1.5">
            {filteredEntries.map((entry) => {
              const unlocked = isUnlocked(entry);
              const selected = activeEntry?.id === entry.id;
              const entrySpeaker = CODEX_PORTRAIT_MAP[entry.id];
              const thumbUrl = unlocked && entrySpeaker ? getPortraitUrl(entrySpeaker) : null;

              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setSelectedId(entry.id)}
                  className={`w-full text-left p-2.5 border flex items-center gap-2.5 cursor-pointer transition-colors ${
                    selected
                      ? entry.classified
                        ? 'bg-[#2A1513] border-[#D94E28]'
                        : 'bg-[#241E16] border-[#E3C27A]'
                      : 'bg-[#14181E]/90 border-[#353C45]/80 hover:border-[#C79A54]/70'
                  }`}
                >
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt=""
                      aria-hidden="true"
                      className="w-9 h-10 portrait-octagon object-cover object-top border border-[#C79A54]/65 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-10 portrait-octagon bg-[#0B0D10] border border-[#C79A54]/40 flex items-center justify-center shrink-0">
                      {!unlocked ? (
                        <LockIcon className="w-4 h-4" />
                      ) : (
                        <CodexIcon className="w-4 h-4 text-[#C79A54]" />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div
                      className={`font-display text-xs font-bold truncate ${
                        entry.classified ? 'text-[#FFB85C]' : 'text-[#EDE2D0]'
                      }`}
                    >
                      {unlocked ? entry.title : entry.classified ? 'CLASSIFIED SHADOW FILE' : 'LOCKED ARCHIVE'}
                    </div>
                    <div className="text-[10px] uppercase tracking-[0.12em] text-[#7C8086] truncate">
                      {entry.classified
                        ? unlocked
                          ? 'Seal Broken'
                          : 'Sealed Tribunal Record'
                        : entry.category}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Dossier Reader Sheet */}
          <div className="p-4 sm:p-6 overflow-y-auto iron-scroll bg-[#12161C]/92">
            {!activeEntry ? (
              <div className="text-sm text-[#7C8086]">Select a dossier record to inspect.</div>
            ) : !activeUnlocked ? (
              /* Locked Shadow File / Archive with Crossed Chains & Brass Padlock */
              <div className="relative h-full min-h-[260px] dossier-card border-[#8E2420]/65 flex flex-col items-center justify-center text-center px-6 py-8 overflow-hidden">
                <DossierCornerBrackets size={20} />
                <CrossedChainsPadlock className="w-48 h-32 mb-2" />

                <span className="text-[10px] font-display font-bold tracking-[0.24em] uppercase text-[#D94E28]">
                  {activeEntry.classified ? 'CLASSIFIED // REGIONAL JUDGE SEAL' : 'STATUS: CLASSIFIED'}
                </span>
                <h3 className="mt-1.5 font-display text-lg sm:text-xl font-bold uppercase text-[#EDE2D0]">
                  {activeEntry.classified ? 'General’s Shadow File' : activeEntry.title}
                </h3>
                <p className="mt-2 max-w-md text-xs leading-relaxed text-[#BFB2A0]">
                  This dossier remains chained and wax-sealed until you survive the southbound armored train tribunal.
                </p>
                <div className="mt-4 px-4 py-2 bg-[#0B0D10]/90 border border-[#C79A54]/55 text-xs font-display font-semibold tracking-[0.08em] text-[#E3C27A]">
                  {UNLOCK_LABELS[activeEntry.unlockedAfter]}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {/* Dossier Header with Octagonal Portrait & Crimson Wax Seal on Classified File */}
                <div className="relative flex flex-col sm:flex-row sm:items-start gap-5 pb-4">
                  {activePortraitUrl && (
                    <OctagonPortraitFrame
                      src={activePortraitUrl}
                      alt={activeEntry.title}
                      accentColor={speakerMeta?.accent ?? '#C79A54'}
                      rimGlow={speakerMeta?.rimGlow ?? 'rgba(199,154,84,0.34)'}
                      sizeClass="w-[104px] h-[120px] sm:w-[122px] sm:h-[140px]"
                    />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-display font-bold tracking-[0.16em] uppercase border ${
                          activeEntry.classified
                            ? 'bg-[#331614] border-[#D94E28] text-[#FFB85C]'
                            : 'bg-[#1A1F26] border-[#C79A54]/55 text-[#E3C27A]'
                        }`}
                      >
                        {activeEntry.classified ? 'DECLASSIFIED TRIBUNAL FILE' : activeEntry.category}
                      </span>
                      {speakerMeta && (
                        <span className="text-[11px] font-medium tracking-[0.08em] uppercase text-[#BFB2A0]">
                          {speakerMeta.defaultRole}
                        </span>
                      )}
                    </div>

                    <h3 className="mt-2 font-display text-xl sm:text-2xl font-bold uppercase text-[#EDE2D0]">
                      {activeEntry.title}
                    </h3>

                    <div className="my-2 w-full brass-rule-left" aria-hidden="true" />

                    <p className="font-serif-dialogue text-base sm:text-lg italic text-[#E3C27A] leading-relaxed">
                      {activeEntry.summary}
                    </p>
                  </div>

                  {activeEntry.classified && (
                    <div className="hidden sm:block shrink-0">
                      <WaxSealBadge label="Seal Broken" glyph="⚖" size="sm" />
                    </div>
                  )}
                </div>

                <BrassDividerClasp className="opacity-75" />

                {/* Dossier Narrative Copy */}
                <div className="font-serif-dialogue text-[17px] sm:text-[18.5px] leading-[1.68] text-[#EDE2D0]/95 whitespace-pre-line">
                  {activeEntry.body}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
