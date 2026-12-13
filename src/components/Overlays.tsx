import React, { useEffect, useState } from 'react';
import {
  getUpgradeCost,
  MAX_UPGRADE_LEVEL,
  SPELL_CUT_CATALOG,
  UPGRADE_SPECS,
} from '../game/chapters';
import { computeHunterRank } from '../game/physics';
import type {
  ControlSettings,
  QualityTier,
  RunSummary,
  SaveData,
  SpellCutId,
  UpgradeKey,
} from '../game/types';
import { CONTROL_BINDING_GROUPS } from '../ui/HudTypes';
import { formatClock } from '../ui/theme';
import {
  BladeArtIcon,
  ChaptersIcon,
  CodexIcon,
  ControlsIcon,
  CrossedBladesIcon,
  ForgeIcon,
  IronRailsLockup,
  MuteIcon,
  RestartIcon,
  SettingsIcon,
} from './Emblems';
import { ChapterSelectModal } from './ChapterSelectModal';

/* ── Shared Settings Panel (used in both standalone SettingsModal & PauseModal) ── */

export interface SettingsPanelProps {
  controls: ControlSettings;
  ambienceVolume?: number;
  showTouchControls?: boolean;
  muted?: boolean;
  onChangeControls: (controls: ControlSettings) => void;
  onChangeAmbienceVolume?: (volume: number) => void;
  onToggleTouchControls?: (enabled: boolean) => void;
  onToggleMute?: () => void;
}

const QUALITY_OPTIONS: Array<{ value: QualityTier; label: string; hint: string }> = [
  { value: 'low', label: 'Low', hint: 'Fastest · 1024px Shadows' },
  { value: 'mid', label: 'Medium', hint: 'Balanced · Bloom On' },
  { value: 'high', label: 'High', hint: 'AAA · MSAA + Depth VFX' },
];

export function SettingsPanel({
  controls,
  ambienceVolume,
  showTouchControls,
  muted,
  onChangeControls,
  onChangeAmbienceVolume,
  onToggleTouchControls,
  onToggleMute,
}: SettingsPanelProps) {
  const update = (patch: Partial<ControlSettings>) => {
    onChangeControls({ ...controls, ...patch });
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Graphics Quality */}
      <section className="p-3.5 rounded-[2px] bg-[#12171E] border border-[#3B444E]">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[#E89B3C]">
            Graphics Quality
          </h3>
          <span className="text-[11px] text-[#777B80]">Applies immediately</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {QUALITY_OPTIONS.map((opt) => {
            const active = controls.qualityTier === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => update({ qualityTier: opt.value })}
                className={`p-2 rounded-[2px] border text-left cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#2B2016] border-[#E89B3C] text-[#EDE2D0]'
                    : 'bg-[#161B21] border-[#3B444E] text-[#B3A797] hover:border-[#B38A4C]'
                }`}
              >
                <div className="text-xs font-display font-bold uppercase">{opt.label}</div>
                <div className="mt-0.5 text-[10px] text-[#777B80] hidden sm:block">{opt.hint}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Audio Mix */}
      <section className="p-3.5 rounded-[2px] bg-[#12171E] border border-[#3B444E] flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[#E89B3C]">
            Audio Mix
          </h3>
          {onToggleMute && (
            <button
              type="button"
              onClick={onToggleMute}
              className="forged-btn px-2.5 py-1 text-[11px] font-semibold uppercase"
            >
              <MuteIcon muted={Boolean(muted)} className="w-3.5 h-3.5" />
              <span>{muted ? 'Unmute' : 'Mute All'}</span>
            </button>
          )}
        </div>

        <label className="flex flex-col gap-1">
          <div className="flex justify-between text-xs">
            <span className="text-[#EDE2D0]">Master Volume</span>
            <span className="font-mono-num text-[#E89B3C]">
              {Math.round(controls.masterVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={controls.masterVolume}
            onChange={(e) => update({ masterVolume: Number(e.target.value) })}
            className="iron-slider w-full"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-[#B3A797]">Adaptive Score (Music)</span>
              <span className="font-mono-num text-[#EDE2D0]">
                {Math.round(controls.musicVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={controls.musicVolume}
              onChange={(e) => update({ musicVolume: Number(e.target.value) })}
              className="iron-slider w-full"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-[#B3A797]">Combat & Rig SFX</span>
              <span className="font-mono-num text-[#EDE2D0]">
                {Math.round(controls.sfxVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={controls.sfxVolume}
              onChange={(e) => update({ sfxVolume: Number(e.target.value) })}
              className="iron-slider w-full"
            />
          </label>
        </div>

        {ambienceVolume !== undefined && onChangeAmbienceVolume && (
          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-[#B3A797]">Scene Ambience</span>
              <span className="font-mono-num text-[#EDE2D0]">
                {Math.round(ambienceVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={ambienceVolume}
              onChange={(e) => onChangeAmbienceVolume(Number(e.target.value))}
              className="iron-slider w-full"
            />
          </label>
        )}
      </section>

      {/* Camera & Accessibility */}
      <section className="p-3.5 rounded-[2px] bg-[#12171E] border border-[#3B444E] flex flex-col gap-3">
        <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[#E89B3C]">
          Camera & Accessibility
        </h3>

        <label className="flex flex-col gap-1">
          <div className="flex justify-between text-xs">
            <span className="text-[#EDE2D0]">Look Sensitivity</span>
            <span className="font-mono-num text-[#E89B3C]">{controls.sensitivity.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min={0.25}
            max={2.5}
            step={0.05}
            value={controls.sensitivity}
            onChange={(e) => update({ sensitivity: Number(e.target.value) })}
            className="iron-slider w-full"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => update({ invertX: !controls.invertX })}
            className={`px-3 py-2 text-xs font-semibold rounded-[2px] border flex items-center justify-between cursor-pointer ${
              controls.invertX
                ? 'bg-[#2B2016] border-[#E89B3C] text-[#FFB85C]'
                : 'bg-[#161B21] border-[#3B444E] text-[#B3A797]'
            }`}
          >
            <span>Invert Horizontal (X)</span>
            <span className="font-mono-num">{controls.invertX ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => update({ invertY: !controls.invertY })}
            className={`px-3 py-2 text-xs font-semibold rounded-[2px] border flex items-center justify-between cursor-pointer ${
              controls.invertY
                ? 'bg-[#2B2016] border-[#E89B3C] text-[#FFB85C]'
                : 'bg-[#161B21] border-[#3B444E] text-[#B3A797]'
            }`}
          >
            <span>Invert Vertical (Y)</span>
            <span className="font-mono-num">{controls.invertY ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => update({ reducedMotion: !controls.reducedMotion })}
            className={`px-3 py-2 text-xs font-semibold rounded-[2px] border flex items-center justify-between cursor-pointer ${
              controls.reducedMotion
                ? 'bg-[#182732] border-[#6D9BB5] text-[#EDE2D0]'
                : 'bg-[#161B21] border-[#3B444E] text-[#B3A797]'
            }`}
          >
            <span>Reduced Motion</span>
            <span className="font-mono-num">{controls.reducedMotion ? 'ON' : 'OFF'}</span>
          </button>

          {showTouchControls !== undefined && onToggleTouchControls && (
            <button
              type="button"
              onClick={() => onToggleTouchControls(!showTouchControls)}
              className={`px-3 py-2 text-xs font-semibold rounded-[2px] border flex items-center justify-between cursor-pointer ${
                showTouchControls
                  ? 'bg-[#182732] border-[#6D9BB5] text-[#EDE2D0]'
                  : 'bg-[#161B21] border-[#3B444E] text-[#B3A797]'
              }`}
            >
              <span>Touch Controls Pad</span>
              <span className="font-mono-num">{showTouchControls ? 'SHOWN' : 'AUTO'}</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

/* ── Shared Controls Reference Panel ── */

export function ControlsReferencePanel() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
      {CONTROL_BINDING_GROUPS.map((group) => (
        <section
          key={group.id}
          className="p-3.5 rounded-[2px] bg-[#12171E] border border-[#3B444E] flex flex-col gap-2.5"
        >
          <h3 className="text-xs font-display font-bold uppercase tracking-[0.12em] text-[#E89B3C] pb-1.5 border-b border-[#3B444E]/75">
            {group.title}
          </h3>
          <div className="flex flex-col gap-2">
            {group.bindings.map((row) => (
              <div key={row.action} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#EDE2D0]">{row.action}</div>
                  <div className="text-[11px] text-[#777B80] leading-snug">{row.detail}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0 mt-0.5">
                  {row.keys.map((k) => (
                    <span key={k} className="key-cap text-[10px]">
                      {k}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ── Standalone Settings Modal (callable from Title Screen) ── */

export interface SettingsModalProps extends SettingsPanelProps {
  onClose: () => void;
}

export function SettingsModal({ onClose, ...panelProps }: SettingsModalProps) {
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

  return (
    <div
      data-testid="settings-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#07090C]/86 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Game Settings"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-2xl max-h-[90vh] flex flex-col iron-panel rounded-[2px] overflow-hidden"
      >
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#B38A4C]/30 flex items-center justify-between gap-4 bg-[#11151B]">
          <div className="flex items-center gap-2.5">
            <SettingsIcon className="w-5 h-5" />
            <h2 className="font-display text-lg sm:text-xl font-bold uppercase text-[#EDE2D0]">
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="forged-btn px-3.5 py-2 text-xs font-semibold uppercase min-h-[38px]"
          >
            Done
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto iron-scroll">
          <SettingsPanel {...panelProps} />
        </div>
      </div>
    </div>
  );
}

/* ── Standalone Controls Reference Modal (callable from Title Screen) ── */

export interface ControlsModalProps {
  onClose: () => void;
}

export function ControlsModal({ onClose }: ControlsModalProps) {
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

  return (
    <div
      data-testid="controls-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#07090C]/86 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Controls Reference"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-3xl max-h-[90vh] flex flex-col iron-panel rounded-[2px] overflow-hidden"
      >
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#B38A4C]/30 flex items-center justify-between gap-4 bg-[#11151B]">
          <div className="flex items-center gap-2.5">
            <ControlsIcon className="w-5 h-5" />
            <h2 className="font-display text-lg sm:text-xl font-bold uppercase text-[#EDE2D0]">
              Field Controls & Rig Operations
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="forged-btn px-3.5 py-2 text-xs font-semibold uppercase min-h-[38px]"
          >
            Close
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto iron-scroll">
          <ControlsReferencePanel />
        </div>
      </div>
    </div>
  );
}

/* ── Garrison Armory Forge Modal (Upgrades & Blade Arts) ── */

export interface ArmoryModalProps {
  save: SaveData;
  onPurchase: (key: UpgradeKey) => void;
  onUnlockSpell: (spellId: SpellCutId) => void;
  onClose: () => void;
}

export function ArmoryModal({ save, onPurchase, onUnlockSpell, onClose }: ArmoryModalProps) {
  const rank = computeHunterRank(save.hunterXp);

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

  return (
    <div
      data-testid="armory-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#07090C]/86 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Garrison Armory Forge"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in w-full max-w-3xl max-h-[90vh] flex flex-col iron-panel rounded-[2px] overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#B38A4C]/30 flex flex-wrap items-center justify-between gap-3 bg-[#11151B]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[2px] bg-[#241B12] border border-[#E89B3C]/70 flex items-center justify-center shrink-0">
              <ForgeIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg sm:text-2xl font-bold uppercase text-[#EDE2D0]">
                Garrison Armory Forge
              </h2>
              <p className="text-xs text-[#B3A797] truncate">
                {rank.title} · {save.relicsCollected} Relics Recovered · {save.completedChapters.length} Sectors Cleared
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="px-3 py-1.5 rounded-[2px] bg-[#181D24] border border-[#B38A4C]/55 text-right">
              <div className="text-[9.5px] font-bold tracking-[0.16em] uppercase text-[#B38A4C]">
                MERIT
              </div>
              <div
                data-testid="armory-merit"
                className="font-mono-num text-lg font-extrabold text-[#FFB85C] leading-none"
              >
                {save.merit}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="forged-btn px-3.5 py-2 text-xs font-semibold uppercase min-h-[40px]"
            >
              Close
            </button>
          </div>
        </div>

        {/* Scrollable Forge Content */}
        <div className="p-4 sm:p-6 overflow-y-auto iron-scroll flex flex-col gap-6">
          {/* Blade Arts */}
          <section>
            <div className="text-[11px] font-display font-bold tracking-[0.14em] uppercase text-[#E89B3C] mb-2.5">
              Garrison Blade Arts (Keys 1 / 2 / 3)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {SPELL_CUT_CATALOG.map((sp) => {
                const unlocked = save.unlockedSpells.includes(sp.id);
                const canAfford = !unlocked && save.merit >= sp.cost;
                return (
                  <div
                    key={sp.id}
                    className="p-3.5 rounded-[2px] bg-[#13181F] border border-[#3B444E] flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <BladeArtIcon art={sp.id} unlocked={unlocked} className="w-7 h-7" />
                        <div className="min-w-0">
                          <div className="font-display text-xs font-bold uppercase text-[#EDE2D0] truncate">
                            [{sp.keyBind}] {sp.name}
                          </div>
                          <div
                            className="text-[10px] font-semibold uppercase tracking-wider"
                            style={{ color: sp.accentHex }}
                          >
                            {sp.shortTag}
                          </div>
                        </div>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-[#B3A797]">
                        {sp.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={unlocked || !canAfford}
                      onClick={() => onUnlockSpell(sp.id)}
                      className={`w-full py-2 text-xs font-semibold uppercase tracking-wider rounded-[2px] border transition-colors ${
                        unlocked
                          ? 'bg-[#19261E] text-[#E3A84B] border-[#B38A4C]/55 cursor-default'
                          : canAfford
                            ? 'forged-btn-primary'
                            : 'bg-[#171C23] text-[#777B80] border-[#2C333D] cursor-not-allowed'
                      }`}
                    >
                      {unlocked ? 'Mastered' : `Forge (${sp.cost} Merit)`}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Gas Rig Hardware Upgrades */}
          <section>
            <div className="text-[11px] font-display font-bold tracking-[0.14em] uppercase text-[#E89B3C] mb-2.5">
              Pressurized Gas Rig Hardware
            </div>
            <div className="flex flex-col gap-2.5">
              {UPGRADE_SPECS.map((spec) => {
                const lvl = save.upgrades[spec.key];
                const maxed = lvl >= MAX_UPGRADE_LEVEL;
                const cost = getUpgradeCost(spec.key, lvl);
                const canAfford = !maxed && save.merit >= cost;

                return (
                  <div
                    key={spec.key}
                    className="p-3.5 rounded-[2px] bg-[#13181F] border border-[#3B444E] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <h3 className="text-sm font-semibold text-[#EDE2D0]">{spec.name}</h3>
                        <span className="font-mono-num text-xs font-bold text-[#6D9BB5]">
                          {spec.statLabel(lvl)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#B3A797]">{spec.role}</p>

                      {/* 5-segment hardware calibration bar */}
                      <div className="mt-2 flex items-center gap-1.5 max-w-[200px]">
                        {Array.from({ length: MAX_UPGRADE_LEVEL }).map((_, idx) => (
                          <span
                            key={idx}
                            className={`h-1.5 flex-1 rounded-[1px] ${
                              idx < lvl ? 'bg-[#E89B3C]' : 'bg-[#262E38]'
                            }`}
                          />
                        ))}
                        <span className="ml-1 font-mono-num text-[10px] text-[#777B80]">
                          {lvl}/{MAX_UPGRADE_LEVEL}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={maxed || !canAfford}
                      onClick={() => onPurchase(spec.key)}
                      className={`px-4 py-2 min-h-[40px] min-w-[144px] text-xs font-semibold uppercase tracking-wider rounded-[2px] border shrink-0 ${
                        maxed
                          ? 'bg-[#19261E] text-[#E3A84B] border-[#B38A4C]/55 cursor-default'
                          : canAfford
                            ? 'forged-btn-brass text-[#FFB85C]'
                            : 'bg-[#171C23] text-[#777B80] border-[#2C333D] cursor-not-allowed'
                      }`}
                    >
                      {maxed ? 'Max Calibrated' : `Upgrade (${cost})`}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/** Section 8.2 alias */
export const ArmoryForgeModal = ArmoryModal;

/* ── Mission Pause Modal (with embedded Settings & Controls tabs) ── */

export interface PauseModalProps {
  chapterTitle: string;
  isStoryScene?: boolean;
  kills: number;
  totalTargets: number;
  relicsFound: number;
  totalRelics: number;
  elapsedSeconds: number;
  controls: ControlSettings;
  ambienceVolume?: number;
  showTouchControls?: boolean;
  muted?: boolean;
  onChangeControls: (controls: ControlSettings) => void;
  onChangeAmbienceVolume?: (volume: number) => void;
  onToggleTouchControls?: (enabled: boolean) => void;
  onToggleMute?: () => void;
  onResume: () => void;
  onRestart: () => void;
  onOpenChapterSelect: () => void;
  onOpenCodex?: () => void;
  onOpenArmory?: () => void;
  onReturnTitle: () => void;
}

type PauseSubView = 'menu' | 'settings' | 'controls';

export function PauseModal({
  chapterTitle,
  isStoryScene = false,
  kills,
  totalTargets,
  relicsFound,
  totalRelics,
  elapsedSeconds,
  controls,
  ambienceVolume,
  showTouchControls,
  muted,
  onChangeControls,
  onChangeAmbienceVolume,
  onToggleTouchControls,
  onToggleMute,
  onResume,
  onRestart,
  onOpenChapterSelect,
  onOpenCodex,
  onOpenArmory,
  onReturnTitle,
}: PauseModalProps) {
  const [subView, setSubView] = useState<PauseSubView>('menu');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (subView !== 'menu') {
          setSubView('menu');
        } else {
          onResume();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onResume, subView]);

  return (
    <div
      data-testid="pause-modal"
      className="fixed inset-0 z-35 flex items-center justify-center bg-[#07090C]/82 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Mission Paused"
    >
      <div className="animate-modal-in w-full max-w-2xl max-h-[90vh] flex flex-col iron-panel rounded-[2px] overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#B38A4C]/30 bg-[#11151B] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-bold tracking-[0.2em] uppercase text-[#E89B3C]">
              MISSION PAUSED
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold uppercase text-[#EDE2D0] truncate">
              {chapterTitle}
            </h2>
          </div>

          {/* Compact Telemetry Strip */}
          <div className="flex items-center gap-3 text-xs font-mono-num text-[#B3A797] bg-[#161B21] border border-[#3B444E] rounded-[2px] px-3 py-1.5">
            <span>{formatClock(elapsedSeconds)}</span>
            {!isStoryScene && totalTargets > 0 && (
              <>
                <span className="text-[#3B444E]">|</span>
                <span className="text-[#E89B3C]">
                  {kills}/{totalTargets} Slain
                </span>
              </>
            )}
            {totalRelics > 0 && (
              <>
                <span className="text-[#3B444E]">|</span>
                <span className="text-[#6D9BB5]">
                  {relicsFound}/{totalRelics} Relics
                </span>
              </>
            )}
          </div>
        </div>

        {/* Sub-view navigation rail */}
        <div className="px-4 sm:px-6 py-2 bg-[#12171E] border-b border-[#3B444E]/75 flex items-center gap-2">
          {(['menu', 'settings', 'controls'] as PauseSubView[]).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSubView(tab)}
              className={`px-3.5 py-1.5 text-[11px] font-display font-bold uppercase tracking-[0.1em] rounded-[2px] border cursor-pointer ${
                subView === tab
                  ? 'bg-[#2B2016] border-[#E89B3C] text-[#FFB85C]'
                  : 'bg-[#161B21] border-[#3B444E] text-[#B3A797] hover:text-[#EDE2D0]'
              }`}
            >
              {tab === 'menu' ? 'Mission Menu' : tab === 'settings' ? 'Settings' : 'Controls'}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto iron-scroll">
          {subView === 'menu' && (
            <div className="flex flex-col gap-3">
              {/* Primary Action First */}
              <button
                type="button"
                data-testid="pause-resume-btn"
                onClick={onResume}
                className="forged-btn-primary w-full py-3.5 min-h-[48px] font-display text-sm sm:text-base font-bold uppercase tracking-[0.12em]"
              >
                <CrossedBladesIcon className="w-4 h-4" />
                <span>Resume Mission</span>
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onRestart}
                  className="forged-btn py-3 min-h-[44px] text-xs font-semibold uppercase tracking-[0.1em]"
                >
                  <RestartIcon className="w-4 h-4" />
                  <span>Restart Scene</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenChapterSelect}
                  className="forged-btn py-3 min-h-[44px] text-xs font-semibold uppercase tracking-[0.1em]"
                >
                  <ChaptersIcon className="w-4 h-4 text-[#E89B3C]" />
                  <span>Chapter Select</span>
                </button>

                {onOpenArmory && (
                  <button
                    type="button"
                    onClick={onOpenArmory}
                    className="forged-btn py-3 min-h-[44px] text-xs font-semibold uppercase tracking-[0.1em]"
                  >
                    <ForgeIcon className="w-4 h-4 text-[#E3A84B]" />
                    <span>Armory Forge</span>
                  </button>
                )}

                {onOpenCodex && (
                  <button
                    type="button"
                    onClick={onOpenCodex}
                    className="forged-btn py-3 min-h-[44px] text-xs font-semibold uppercase tracking-[0.1em]"
                  >
                    <CodexIcon className="w-4 h-4 text-[#B38A4C]" />
                    <span>Codex & Lore</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSubView('settings')}
                  className="forged-btn py-3 min-h-[44px] text-xs font-semibold uppercase tracking-[0.1em]"
                >
                  <SettingsIcon className="w-4 h-4" />
                  <span>Audio & Quality</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSubView('controls')}
                  className="forged-btn py-3 min-h-[44px] text-xs font-semibold uppercase tracking-[0.1em]"
                >
                  <ControlsIcon className="w-4 h-4 text-[#6D9BB5]" />
                  <span>Controls Reference</span>
                </button>
              </div>

              <div className="pt-2 mt-1 border-t border-[#3B444E]/75">
                <button
                  type="button"
                  onClick={onReturnTitle}
                  className="forged-btn w-full py-2.5 min-h-[42px] text-xs font-semibold uppercase tracking-[0.1em] text-[#B3A797] hover:text-[#EDE2D0]"
                >
                  Return to Title Screen
                </button>
              </div>
            </div>
          )}

          {subView === 'settings' && (
            <SettingsPanel
              controls={controls}
              ambienceVolume={ambienceVolume}
              showTouchControls={showTouchControls}
              muted={muted}
              onChangeControls={onChangeControls}
              onChangeAmbienceVolume={onChangeAmbienceVolume}
              onToggleTouchControls={onToggleTouchControls}
              onToggleMute={onToggleMute}
            />
          )}

          {subView === 'controls' && <ControlsReferencePanel />}
        </div>
      </div>
    </div>
  );
}

/** Section 8.2 alias */
export const SettingsPauseModal = PauseModal;

/* ── Dramatic Victory / Defeat Outcome Modal ── */

export interface OutcomeModalProps {
  summary: RunSummary;
  onPrimaryAction: () => void;
  onReplay: () => void;
  onOpenArmory?: () => void;
  onOpenChapterSelect?: () => void;
  onReturnTitle: () => void;
}

export function OutcomeModal({
  summary,
  onPrimaryAction,
  onReplay,
  onOpenArmory,
  onOpenChapterSelect,
  onReturnTitle,
}: OutcomeModalProps) {
  const isVictory = summary.outcome === 'victory';
  const isActFinale = isVictory && summary.chapterId === 'scene_3_garrison_yard';

  const rankColors: Record<RunSummary['rank'], { border: string; text: string; bg: string }> = {
    S: { border: '#FFB85C', text: '#FFB85C', bg: 'rgba(232, 155, 60, 0.16)' },
    A: { border: '#E89B3C', text: '#E89B3C', bg: 'rgba(179, 138, 76, 0.16)' },
    B: { border: '#6D9BB5', text: '#6D9BB5', bg: 'rgba(78, 107, 128, 0.18)' },
    C: { border: '#777B80', text: '#C8D1D8', bg: 'rgba(59, 68, 78, 0.25)' },
  };
  const rankStyle = rankColors[summary.rank];

  const accuracyPct =
    summary.totalTargets > 0
      ? Math.min(100, Math.round((summary.kills / summary.totalTargets) * 100))
      : isVictory
        ? 100
        : 0;

  return (
    <div
      data-testid="outcome-modal"
      data-outcome={summary.outcome}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#07090C]/86 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={isVictory ? 'Mission Victory' : 'Mission Defeat'}
    >
      <div
        className="animate-modal-in w-full max-w-2xl max-h-[92vh] overflow-y-auto iron-scroll iron-panel rounded-[2px]"
        style={{
          borderColor: isVictory ? 'rgba(232, 155, 60, 0.68)' : 'rgba(168, 42, 36, 0.78)',
        }}
      >
        {/* Top Accent Strip */}
        <div
          className="h-1 w-full"
          style={{
            background: isVictory
              ? 'linear-gradient(90deg, #B38A4C 0%, #FFB85C 50%, #D94E28 100%)'
              : 'linear-gradient(90deg, #5A1512 0%, #A82A24 50%, #D94E28 100%)',
          }}
        />

        <div className="p-5 sm:p-7 flex flex-col gap-5">
          {/* Headline + Forged Rank Stamp */}
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#3B444E]/80">
            <div className="min-w-0">
              <div
                className="text-[11px] font-bold tracking-[0.22em] uppercase"
                style={{ color: isVictory ? '#E89B3C' : '#D94E28' }}
              >
                {isActFinale
                  ? 'ACT I COMPLETE // SOUTHERN BREACH HELD'
                  : isVictory
                    ? 'OBJECTIVE COMPLETE'
                    : 'FALLEN ON THE FRONTIER'}
              </div>
              <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold uppercase text-[#EDE2D0]">
                {isVictory ? 'Victory' : 'Defeat'}
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#B3A797]">{summary.chapterTitle}</p>
            </div>

            {isVictory && (
              <div
                data-testid="outcome-rank"
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-[2px] border-2 flex flex-col items-center justify-center shrink-0"
                style={{
                  borderColor: rankStyle.border,
                  backgroundColor: rankStyle.bg,
                  boxShadow: `0 0 22px ${rankStyle.bg}`,
                }}
              >
                <span className="text-[9px] font-bold tracking-[0.18em] uppercase text-[#B3A797]">
                  RANK
                </span>
                <span
                  className="font-display text-3xl sm:text-4xl font-extrabold leading-none"
                  style={{ color: rankStyle.text }}
                >
                  {summary.rank}
                </span>
              </div>
            )}
          </div>

          {/* Explicit Cause of Defeat Banner */}
          {!isVictory && summary.causeOfDefeat && (
            <div className="px-3.5 py-2.5 rounded-[2px] bg-[#281312] border border-[#A82A24]/80 text-xs sm:text-sm text-[#EDE2D0]">
              <span className="font-bold uppercase tracking-wider text-[#FFB85C] mr-2">
                Cause:
              </span>
              <span>{summary.causeOfDefeat}</span>
            </div>
          )}

          {/* Fixed-Width Mission Telemetry Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-[2px] bg-[#12171E] border border-[#3B444E]">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#777B80]">
                Clear Time
              </div>
              <div className="mt-1 font-mono-num text-lg font-bold text-[#EDE2D0]">
                {formatClock(summary.clearTimeSeconds)}
              </div>
            </div>

            <div className="p-3 rounded-[2px] bg-[#12171E] border border-[#3B444E]">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#777B80]">
                Peak Speed
              </div>
              <div className="mt-1 font-mono-num text-lg font-bold text-[#6D9BB5]">
                {Math.round(summary.peakSpeedMs)} m/s
              </div>
            </div>

            <div className="p-3 rounded-[2px] bg-[#12171E] border border-[#3B444E]">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#777B80]">
                Nape Severs
              </div>
              <div className="mt-1 font-mono-num text-lg font-bold text-[#E89B3C]">
                {summary.totalTargets > 0 ? `${summary.kills}/${summary.totalTargets}` : summary.kills}
              </div>
            </div>

            <div className="p-3 rounded-[2px] bg-[#12171E] border border-[#3B444E]">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#777B80]">
                Score / Best
              </div>
              <div className="mt-1 font-mono-num text-base font-bold text-[#EDE2D0] truncate">
                {summary.score.toLocaleString()}
                <span className="text-xs text-[#777B80] font-normal ml-1.5">
                  / {Math.max(summary.score, summary.bestScore).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-[2px] bg-[#12171E] border border-[#3B444E]">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#777B80]">
                Completion
              </div>
              <div className="mt-1 font-mono-num text-lg font-bold text-[#C8D1D8]">
                {accuracyPct}%
              </div>
            </div>

            <div className="p-3 rounded-[2px] bg-[#12171E] border border-[#B38A4C]/55">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#B38A4C]">
                Rewards Earned
              </div>
              <div className="mt-1 font-mono-num text-base font-bold text-[#FFB85C]">
                +{summary.meritEarned} Merit
                <span className="text-xs text-[#B3A797] font-normal ml-1.5">
                  +{summary.xpEarned} XP
                </span>
              </div>
            </div>
          </div>

          {/* Actions (Primary First) */}
          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              data-testid="outcome-primary-btn"
              onClick={onPrimaryAction}
              className="forged-btn-primary w-full py-3.5 min-h-[48px] font-display text-sm sm:text-base font-bold uppercase tracking-[0.12em]"
            >
              <CrossedBladesIcon className="w-4 h-4" />
              <span>
                {isVictory && summary.nextChapterId
                  ? 'Continue to Next Chapter'
                  : isVictory
                    ? 'Deploy Again'
                    : 'Retry Immediately'}
              </span>
            </button>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={onReplay}
                className="forged-btn py-2.5 min-h-[42px] text-xs font-semibold uppercase tracking-wider"
              >
                Replay
              </button>

              {onOpenArmory && (
                <button
                  type="button"
                  onClick={onOpenArmory}
                  className="forged-btn-brass py-2.5 min-h-[42px] text-xs font-semibold uppercase tracking-wider"
                >
                  Armory
                </button>
              )}

              {onOpenChapterSelect && (
                <button
                  type="button"
                  onClick={onOpenChapterSelect}
                  className="forged-btn py-2.5 min-h-[42px] text-xs font-semibold uppercase tracking-wider"
                >
                  Chapters
                </button>
              )}

              <button
                type="button"
                onClick={onReturnTitle}
                className="forged-btn py-2.5 min-h-[42px] text-xs font-semibold uppercase tracking-wider text-[#B3A797]"
              >
                Title
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Atmospheric Loading Veil (covers required 'loading' phase) ── */

export interface LoadingOverlayProps {
  label?: string;
  progress?: number; // 0..1 optional determinate bar
}

export function LoadingOverlay({
  label = 'Stoking Armored Railway Boilers...',
  progress,
}: LoadingOverlayProps) {
  const pct = progress !== undefined ? Math.max(4, Math.min(100, Math.round(progress * 100))) : 68;

  return (
    <div
      data-testid="loading-overlay"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0E1115] p-6 select-none"
      role="status"
      aria-live="polite"
    >
      <div className="max-w-md w-full flex flex-col items-center gap-5">
        <IronRailsLockup compact />

        <div className="w-full flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-[#B3A797]">
            <span className="tracking-[0.1em] uppercase">{label}</span>
            {progress !== undefined && (
              <span className="font-mono-num text-[#E89B3C]">{pct}%</span>
            )}
          </div>
          <div className="h-2 w-full bg-[#161B21] border border-[#3B444E] rounded-[1px] overflow-hidden">
            <div
              className="h-full transition-[width] duration-200"
              style={{
                width: `${pct}%`,
                background: 'linear-gradient(90deg, #B38A4C 0%, #E89B3C 65%, #FFB85C 100%)',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Legacy compatibility alias */
export const StoryTimelineModal = ChapterSelectModal;
