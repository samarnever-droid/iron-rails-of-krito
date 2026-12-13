import React, { useEffect, useMemo, useState } from 'react';
import type { ChapterId, CodexEntry, SaveData } from '../game/types';
import { CODEX_ENTRIES } from '../story/CodexData';
import {
  CODEX_PORTRAIT_MAP,
  type CodexCategoryFilter,
  DEFAULT_CODEX_ENTRIES,
} from '../ui/HudTypes';
import { getPortraitUrl, SPEAKER_VISUAL_META } from '../ui/theme';
import { CodexIcon, LockIcon } from './Emblems';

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
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#07090C]/88 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Lore Codex and Character Dossiers"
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
              <CodexIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg sm:text-2xl font-bold uppercase text-[#EDE2D0]">
                Garrison Archive & Lore Codex
              </h2>
              <p className="mt-0.5 text-xs text-[#B3A797]">
                Character dossiers, armored railway engineering notes, and sealed judicial dispatches ·{' '}
                <span className="font-mono-num text-[#E89B3C]">
                  {unlockedCount}/{catalog.length}
                </span>{' '}
                Decrypted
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

        {/* Filter Bar */}
        <div className="px-4 sm:px-6 py-2.5 bg-[#12171E] border-b border-[#3B444E]/75 flex flex-wrap items-center gap-1.5">
          {FILTER_TABS.map((t) => {
            const active = filter === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`px-3 py-1.5 text-[11px] font-semibold tracking-[0.1em] uppercase rounded-[2px] border cursor-pointer transition-colors ${
                  active
                    ? t.id === 'shadow_file'
                      ? 'bg-[#2E1614] border-[#D94E28] text-[#FFB85C]'
                      : 'bg-[#2B2016] border-[#E89B3C] text-[#FFB85C]'
                    : 'bg-[#161B21] border-[#3B444E] text-[#B3A797] hover:text-[#EDE2D0]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Two-Column Dossier Browser (stacks cleanly on mobile) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[260px_1fr] overflow-hidden">
          {/* Left Index List */}
          <div className="border-b md:border-b-0 md:border-r border-[#3B444E]/80 bg-[#10141A] overflow-y-auto iron-scroll max-h-[210px] md:max-h-none p-2.5 flex flex-col gap-1.5">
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
                  className={`w-full text-left p-2.5 rounded-[2px] border flex items-center gap-2.5 cursor-pointer transition-colors ${
                    selected
                      ? entry.classified
                        ? 'bg-[#2A1614] border-[#D94E28]'
                        : 'bg-[#241E17] border-[#E89B3C]'
                      : 'bg-[#151A21] border-[#3B444E]/75 hover:border-[#B38A4C]/70'
                  }`}
                >
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt=""
                      aria-hidden="true"
                      className="w-9 h-9 rounded-[2px] object-cover object-top border border-[#B38A4C]/55 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-[2px] bg-[#0E1115] border border-[#3B444E] flex items-center justify-center shrink-0">
                      {!unlocked ? (
                        <LockIcon className="w-4 h-4" />
                      ) : (
                        <CodexIcon className="w-4 h-4 text-[#B38A4C]" />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-semibold truncate ${
                        entry.classified ? 'text-[#FFB85C]' : 'text-[#EDE2D0]'
                      }`}
                    >
                      {unlocked ? entry.title : entry.classified ? 'CLASSIFIED SHADOW FILE' : 'LOCKED ARCHIVE'}
                    </div>
                    <div className="text-[10px] uppercase tracking-[0.1em] text-[#777B80] truncate">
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
          <div className="p-4 sm:p-6 overflow-y-auto iron-scroll bg-[#141920]">
            {!activeEntry ? (
              <div className="text-sm text-[#777B80]">Select a dossier record to inspect.</div>
            ) : !activeUnlocked ? (
              <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center px-4 py-8 border border-[#A82A24]/45 bg-[#111318] rounded-[2px]">
                <div className="w-14 h-14 rounded-[2px] bg-[#241413] border border-[#B38A4C]/70 flex items-center justify-center mb-3">
                  <LockIcon className="w-7 h-7" />
                </div>
                <span className="text-[10px] font-bold tracking-[0.22em] uppercase text-[#D94E28]">
                  {activeEntry.classified ? 'RESTRICTED // REGIONAL JUDGE SEAL' : 'RECORD LOCKED'}
                </span>
                <h3 className="mt-1.5 font-display text-lg sm:text-xl font-bold uppercase text-[#EDE2D0]">
                  {activeEntry.classified ? 'General’s Shadow File' : activeEntry.title}
                </h3>
                <p className="mt-2 max-w-md text-xs leading-relaxed text-[#B3A797]">
                  This archive remains sealed until you witness the events on the southbound railway.
                </p>
                <div className="mt-4 px-3.5 py-2 bg-[#1A1F27] border border-[#B38A4C]/45 rounded-[2px] text-xs font-semibold text-[#E89B3C]">
                  Unlock Condition: {UNLOCK_LABELS[activeEntry.unlockedAfter]}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {/* Dossier Header with optional Painterly Portrait */}
                <div className="flex flex-col sm:flex-row sm:items-start gap-4 pb-4 border-b border-[#3B444E]/80">
                  {activePortraitUrl && (
                    <div
                      className="w-[104px] h-[104px] sm:w-[124px] sm:h-[124px] shrink-0 rounded-[2px] overflow-hidden border-2 bg-[#0E1115]"
                      style={{
                        borderColor: speakerMeta?.accent ?? '#B38A4C',
                        boxShadow: `0 0 22px ${speakerMeta?.rimGlow ?? 'rgba(179,138,76,0.28)'}`,
                      }}
                    >
                      <img
                        src={activePortraitUrl}
                        alt={activeEntry.title}
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold tracking-[0.14em] uppercase rounded-[2px] border ${
                          activeEntry.classified
                            ? 'bg-[#331614] border-[#D94E28] text-[#FFB85C]'
                            : 'bg-[#1D242E] border-[#B38A4C]/55 text-[#E89B3C]'
                        }`}
                      >
                        {activeEntry.classified ? 'DECLASSIFIED TRIBUNAL FILE' : activeEntry.category}
                      </span>
                      {speakerMeta && (
                        <span className="text-[11px] font-medium text-[#B3A797]">
                          {speakerMeta.defaultRole}
                        </span>
                      )}
                    </div>

                    <h3 className="mt-2 font-display text-xl sm:text-2xl font-bold uppercase text-[#EDE2D0]">
                      {activeEntry.title}
                    </h3>

                    <p className="mt-1.5 text-xs sm:text-sm font-medium text-[#E3A84B] leading-relaxed">
                      {activeEntry.summary}
                    </p>
                  </div>
                </div>

                {/* Dossier Narrative Copy */}
                <div className="text-sm leading-[1.72] text-[#EDE2D0]/92 whitespace-pre-line">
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
