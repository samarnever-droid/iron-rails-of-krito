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
  BrassDividerClasp,
  ChaptersIcon,
  CodexIcon,
  CompassRoseWatermark,
  ControlsIcon,
  CrossedBladesIcon,
  DossierCornerBrackets,
  ForgeIcon,
  IronRailsLockup,
  MuteIcon,
  RestartIcon,
  SettingsIcon,
  WaxSealBadge,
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
      <section className="dossier-card p-4">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <h3 className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#E3C27A]">
            Graphics Quality
          </h3>
          <span className="text-[11px] text-[#BFB2A0]">Applies immediately</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {QUALITY_OPTIONS.map((opt) => {
            const active = controls.qualityTier === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => update({ qualityTier: opt.value })}
                className={`p-2.5 border text-left cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#2B2014] border-[#E3C27A] text-[#EDE2D0] shadow-[inset_0_0_12px_rgba(232,155,60,0.16)]'
                    : 'bg-[#14181E] border-[#353C45] text-[#BFB2A0] hover:border-[#C79A54]'
                }`}
              >
                <div className="text-xs font-display font-bold uppercase">{opt.label}</div>
                <div className="mt-0.5 text-[10px] text-[#7C8086] hidden sm:block">{opt.hint}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Audio Mix */}
      <section className="dossier-card p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#E3C27A]">
            Audio Mix
          </h3>
          {onToggleMute && (
            <button
              type="button"
              onClick={onToggleMute}
              className="forged-ghost-brass px-3 py-1 text-[10.5px] font-display font-semibold uppercase tracking-wider"
            >
              <MuteIcon muted={Boolean(muted)} className="w-3.5 h-3.5" />
              <span>{muted ? 'Unmute' : 'Mute All'}</span>
            </button>
          )}
        </div>

        <label className="flex flex-col gap-1">
          <div className="flex justify-between text-xs">
            <span className="text-[#EDE2D0]">Master Volume</span>
            <span className="font-mono-num text-[#E3C27A]">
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
              <span className="text-[#BFB2A0]">Adaptive Score (Music)</span>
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
              <span className="text-[#BFB2A0]">Combat & Rig SFX</span>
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
              <span className="text-[#BFB2A0]">Scene Ambience</span>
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
      <section className="dossier-card p-4 flex flex-col gap-3">
        <h3 className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#E3C27A]">
          Camera & Accessibility
        </h3>

        <label className="flex flex-col gap-1">
          <div className="flex justify-between text-xs">
            <span className="text-[#EDE2D0]">Look Sensitivity</span>
            <span className="font-mono-num text-[#E3C27A]">{controls.sensitivity.toFixed(2)}×</span>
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
            className={`px-3 py-2 text-xs font-semibold border flex items-center justify-between cursor-pointer ${
              controls.invertX
                ? 'bg-[#2B2014] border-[#E3C27A] text-[#FFB85C]'
                : 'bg-[#14181E] border-[#353C45] text-[#BFB2A0]'
            }`}
          >
            <span>Invert Horizontal (X)</span>
            <span className="font-mono-num">{controls.invertX ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => update({ invertY: !controls.invertY })}
            className={`px-3 py-2 text-xs font-semibold border flex items-center justify-between cursor-pointer ${
              controls.invertY
                ? 'bg-[#2B2014] border-[#E3C27A] text-[#FFB85C]'
                : 'bg-[#14181E] border-[#353C45] text-[#BFB2A0]'
            }`}
          >
            <span>Invert Vertical (Y)</span>
            <span className="font-mono-num">{controls.invertY ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => update({ reducedMotion: !controls.reducedMotion })}
            className={`px-3 py-2 text-xs font-semibold border flex items-center justify-between cursor-pointer ${
              controls.reducedMotion
                ? 'bg-[#182732] border-[#9FD0E6] text-[#EDE2D0]'
                : 'bg-[#14181E] border-[#353C45] text-[#BFB2A0]'
            }`}
          >
            <span>Reduced Motion</span>
            <span className="font-mono-num">{controls.reducedMotion ? 'ON' : 'OFF'}</span>
          </button>

          {showTouchControls !== undefined && onToggleTouchControls && (
            <button
              type="button"
              onClick={() => onToggleTouchControls(!showTouchControls)}
              className={`px-3 py-2 text-xs font-semibold border flex items-center justify-between cursor-pointer ${
                showTouchControls
                  ? 'bg-[#182732] border-[#9FD0E6] text-[#EDE2D0]'
                  : 'bg-[#14181E] border-[#353C45] text-[#BFB2A0]'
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
        <section key={group.id} className="dossier-card p-4 flex flex-col gap-2.5">
          <h3 className="text-xs font-display font-bold uppercase tracking-[0.14em] text-[#E3C27A] pb-1.5">
            {group.title}
          </h3>
          <div className="w-full brass-rule-left -mt-1.5 mb-0.5" aria-hidden="true" />
          <div className="flex flex-col gap-2.5">
            {group.bindings.map((row) => (
              <div key={row.action} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#EDE2D0]">{row.action}</div>
                  <div className="text-[11px] text-[#7C8086] leading-snug">{row.detail}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0 mt-0.5">
                  {row.keys.map((k) => (
                    <span key={k} className="keycap-brass text-[10px]">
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
      className="fixed inset-0 z-40 flex items-center justify-center war-table-bg p-3 sm:p-5 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Game Settings"
      onClick={onClose}
    >
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -left-10 w-48 h-48 opacity-65" />
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -right-10 w-48 h-48 opacity-65" />

      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in relative w-full max-w-2xl max-h-[90vh] flex flex-col dossier-plate overflow-hidden"
      >
        <DossierCornerBrackets size={26} />

        <div className="px-5 py-3.5 sm:px-7 sm:py-4 border-b border-[#C79A54]/30 flex items-center justify-between gap-4 bg-[#0E1115]/90">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 portrait-octagon bg-[#1D2228] border border-[#C79A54]/70 flex items-center justify-center">
              <SettingsIcon className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[9.5px] font-display font-bold tracking-[0.2em] uppercase text-[#C79A54]">
                GARRISON CALIBRATION
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold uppercase text-[#EDE2D0]">
                Settings
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="forged-ghost-brass px-3.5 py-2 text-[11px] font-display font-semibold uppercase tracking-[0.12em] min-h-[38px]"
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
      className="fixed inset-0 z-40 flex items-center justify-center war-table-bg p-3 sm:p-5 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Controls Reference"
      onClick={onClose}
    >
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -left-10 w-48 h-48 opacity-65" />
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -right-10 w-48 h-48 opacity-65" />

      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in relative w-full max-w-3xl max-h-[90vh] flex flex-col dossier-plate overflow-hidden"
      >
        <DossierCornerBrackets size={26} />

        <div className="px-5 py-3.5 sm:px-7 sm:py-4 border-b border-[#C79A54]/30 flex items-center justify-between gap-4 bg-[#0E1115]/90">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 portrait-octagon bg-[#1D2228] border border-[#C79A54]/70 flex items-center justify-center">
              <ControlsIcon className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[9.5px] font-display font-bold tracking-[0.2em] uppercase text-[#C79A54]">
                MANUAL // GAS RIG & BLADES
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold uppercase text-[#EDE2D0]">
                Field Controls & Rig Operations
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="forged-ghost-brass px-3.5 py-2 text-[11px] font-display font-semibold uppercase tracking-[0.12em] min-h-[38px]"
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
      className="fixed inset-0 z-40 flex items-center justify-center war-table-bg p-3 sm:p-5 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Garrison Armory Forge"
      onClick={onClose}
    >
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -left-10 w-52 h-52 opacity-70" />
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -right-10 w-52 h-52 opacity-70" />

      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in relative w-full max-w-3xl max-h-[90vh] flex flex-col dossier-plate overflow-hidden"
      >
        <DossierCornerBrackets size={28} />

        {/* Header */}
        <div className="px-5 py-3.5 sm:px-7 sm:py-4 border-b border-[#C79A54]/30 flex flex-wrap items-center justify-between gap-3 bg-[#0E1115]/90">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 portrait-octagon bg-[#241B12] border border-[#E3C27A]/75 flex items-center justify-center shrink-0">
              <ForgeIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[9.5px] font-display font-bold tracking-[0.2em] uppercase text-[#C79A54]">
                ARMORY & REQUISITIONS
              </div>
              <h2 className="font-display text-lg sm:text-2xl font-bold uppercase text-[#EDE2D0]">
                Garrison Armory Forge
              </h2>
              <p className="text-xs text-[#BFB2A0] truncate">
                {rank.title} · {save.relicsCollected} Relics Recovered · {save.completedChapters.length} Sectors Cleared
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="px-3.5 py-1.5 bg-[#161A20] border border-[#C79A54]/60 text-right">
              <div className="text-[9px] font-display font-bold tracking-[0.18em] uppercase text-[#C79A54]">
                WAR FUNDS // MERIT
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
              className="forged-ghost-brass px-3.5 py-2 text-[11px] font-display font-semibold uppercase tracking-[0.12em] min-h-[40px]"
            >
              Close
            </button>
          </div>
        </div>

        {/* Scrollable Forge Content */}
        <div className="p-4 sm:p-6 overflow-y-auto iron-scroll flex flex-col gap-6">
          {/* Blade Arts */}
          <section>
            <div className="flex items-center gap-2 mb-2.5">
              <span className="w-1.5 h-1.5 rotate-45 bg-[#E3C27A]" aria-hidden="true" />
              <div className="text-[11px] font-display font-bold tracking-[0.16em] uppercase text-[#E3C27A]">
                Garrison Blade Arts (Keys 1 / 2 / 3)
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {SPELL_CUT_CATALOG.map((sp) => {
                const unlocked = save.unlockedSpells.includes(sp.id);
                const canAfford = !unlocked && save.merit >= sp.cost;
                return (
                  <div
                    key={sp.id}
                    className="dossier-card p-3.5 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2.5">
                        <BladeArtIcon art={sp.id} unlocked={unlocked} className="w-8 h-8" />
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
                      <p className="mt-2.5 text-[11px] leading-relaxed text-[#BFB2A0]">
                        {sp.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={unlocked || !canAfford}
                      onClick={() => onUnlockSpell(sp.id)}
                      className={`w-full py-2 text-[11px] font-display font-bold uppercase tracking-[0.12em] transition-colors ${
                        unlocked
                          ? 'bg-[#19261E] text-[#E3C27A] border border-[#C79A54]/60 cursor-default'
                          : canAfford
                            ? 'forged-cta'
                            : 'bg-[#14181E] text-[#7C8086] border border-[#353C45] cursor-not-allowed'
                      }`}
                    >
                      {unlocked ? 'Mastered' : `Forge (${sp.cost} Merit)`}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <BrassDividerClasp className="opacity-70" />

          {/* Gas Rig Hardware Upgrades */}
          <section>
            <div className="flex items-center gap-2 mb-2.5">
              <span className="w-1.5 h-1.5 rotate-45 bg-[#E3C27A]" aria-hidden="true" />
              <div className="text-[11px] font-display font-bold tracking-[0.16em] uppercase text-[#E3C27A]">
                Pressurized Gas Rig Hardware
              </div>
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
                    className="dossier-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <h3 className="font-display text-sm font-bold text-[#EDE2D0]">{spec.name}</h3>
                        <span className="font-mono-num text-xs font-bold text-[#9FD0E6]">
                          {spec.statLabel(lvl)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#BFB2A0]">{spec.role}</p>

                      {/* 5-segment hardware calibration bar */}
                      <div className="mt-2 flex items-center gap-1.5 max-w-[200px]">
                        {Array.from({ length: MAX_UPGRADE_LEVEL }).map((_, idx) => (
                          <span
                            key={idx}
                            className={`h-1.5 flex-1 ${
                              idx < lvl
                                ? 'bg-gradient-to-r from-[#C79A54] to-[#FFB85C]'
                                : 'bg-[#212730]'
                            }`}
                          />
                        ))}
                        <span className="ml-1 font-mono-num text-[10px] text-[#7C8086]">
                          {lvl}/{MAX_UPGRADE_LEVEL}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={maxed || !canAfford}
                      onClick={() => onPurchase(spec.key)}
                      className={`px-4 py-2 min-h-[40px] min-w-[148px] text-[11px] font-display font-bold uppercase tracking-[0.1em] shrink-0 ${
                        maxed
                          ? 'bg-[#19261E] text-[#E3C27A] border border-[#C79A54]/60 cursor-default'
                          : canAfford
                            ? 'forged-ghost-brass text-[#FFB85C]'
                            : 'bg-[#14181E] text-[#7C8086] border border-[#353C45] cursor-not-allowed'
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
      className="fixed inset-0 z-35 flex items-center justify-center war-table-bg p-3 sm:p-5 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Mission Paused"
    >
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -left-10 w-48 h-48 opacity-65" />
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -right-10 w-48 h-48 opacity-65" />

      <div className="animate-modal-in relative w-full max-w-2xl max-h-[90vh] flex flex-col dossier-plate overflow-hidden">
        <DossierCornerBrackets size={26} />

        {/* Header */}
        <div className="px-5 py-3.5 sm:px-7 sm:py-4 border-b border-[#C79A54]/30 bg-[#0E1115]/90 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-display font-bold tracking-[0.22em] uppercase text-[#E3C27A]">
              OPERATION PAUSED
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold uppercase text-[#EDE2D0] truncate">
              {chapterTitle}
            </h2>
          </div>

          {/* Compact Telemetry Readout */}
          <div className="flex items-center gap-3 text-xs font-mono-num text-[#BFB2A0] bg-[#14181E] border border-[#C79A54]/45 px-3 py-1.5">
            <span>{formatClock(elapsedSeconds)}</span>
            {!isStoryScene && totalTargets > 0 && (
              <>
                <span className="text-[#C79A54]/50">◆</span>
                <span className="text-[#E89B3C]">
                  {kills}/{totalTargets} Slain
                </span>
              </>
            )}
            {totalRelics > 0 && (
              <>
                <span className="text-[#C79A54]/50">◆</span>
                <span className="text-[#9FD0E6]">
                  {relicsFound}/{totalRelics} Relics
                </span>
              </>
            )}
          </div>
        </div>

        {/* Notched Brass Sub-View Navigation Rail */}
        <div className="px-5 sm:px-7 py-2.5 bg-[#12161C] border-b border-[#C79A54]/25 flex items-center gap-3.5">
          {(['menu', 'settings', 'controls'] as PauseSubView[]).map((tab, idx) => (
            <React.Fragment key={tab}>
              {idx > 0 && (
                <span className="text-[#C79A54]/45 text-[9px]" aria-hidden="true">
                  ◆
                </span>
              )}
              <button
                key={tab}
                type="button"
                onClick={() => setSubView(tab)}
                className={`relative pb-1 px-1.5 text-[11px] font-display font-bold uppercase tracking-[0.14em] cursor-pointer bg-transparent border-0 border-b-2 transition-colors ${
                  subView === tab
                    ? 'border-[#E89B3C] text-[#FFB85C]'
                    : 'border-transparent text-[#BFB2A0] hover:text-[#EDE2D0]'
                }`}
              >
                {tab === 'menu' ? 'Mission Menu' : tab === 'settings' ? 'Settings' : 'Controls'}
                {subView === tab && (
                  <span
                    aria-hidden="true"
                    className="absolute left-1/2 -bottom-[5px] -translate-x-1/2 w-1.5 h-1.5 rotate-45 bg-[#FFB85C]"
                  />
                )}
              </button>
            </React.Fragment>
          ))}
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto iron-scroll">
          {subView === 'menu' && (
            <div className="flex flex-col gap-3">
              <button
                type="button"
                data-testid="pause-resume-btn"
                onClick={onResume}
                className="forged-cta w-full py-3.5 min-h-[48px] font-display text-sm sm:text-base font-bold uppercase tracking-[0.14em]"
              >
                <CrossedBladesIcon className="w-4 h-4" />
                <span>Resume Mission</span>
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onRestart}
                  className="forged-ghost-brass py-3 min-h-[44px] text-xs font-display font-semibold uppercase tracking-[0.12em]"
                >
                  <RestartIcon className="w-4 h-4" />
                  <span>Restart Scene</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenChapterSelect}
                  className="forged-ghost-brass py-3 min-h-[44px] text-xs font-display font-semibold uppercase tracking-[0.12em]"
                >
                  <ChaptersIcon className="w-4 h-4 text-[#E89B3C]" />
                  <span>Chapter Select</span>
                </button>

                {onOpenArmory && (
                  <button
                    type="button"
                    onClick={onOpenArmory}
                    className="forged-ghost-brass py-3 min-h-[44px] text-xs font-display font-semibold uppercase tracking-[0.12em]"
                  >
                    <ForgeIcon className="w-4 h-4 text-[#E3C27A]" />
                    <span>Armory Forge</span>
                  </button>
                )}

                {onOpenCodex && (
                  <button
                    type="button"
                    onClick={onOpenCodex}
                    className="forged-ghost-brass py-3 min-h-[44px] text-xs font-display font-semibold uppercase tracking-[0.12em]"
                  >
                    <CodexIcon className="w-4 h-4 text-[#C79A54]" />
                    <span>Codex & Lore</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSubView('settings')}
                  className="forged-ghost-brass py-3 min-h-[44px] text-xs font-display font-semibold uppercase tracking-[0.12em]"
                >
                  <SettingsIcon className="w-4 h-4" />
                  <span>Audio & Quality</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSubView('controls')}
                  className="forged-ghost-brass py-3 min-h-[44px] text-xs font-display font-semibold uppercase tracking-[0.12em]"
                >
                  <ControlsIcon className="w-4 h-4 text-[#6D9BB5]" />
                  <span>Controls Reference</span>
                </button>
              </div>

              <BrassDividerClasp className="my-1 opacity-60" />

              <button
                type="button"
                onClick={onReturnTitle}
                className="forged-ghost-brass w-full py-2.5 min-h-[42px] text-xs font-display font-semibold uppercase tracking-[0.12em] text-[#BFB2A0] hover:text-[#EDE2D0]"
              >
                Return to Title Screen
              </button>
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

/* ── Dramatic Victory / Defeat Outcome Modal (with Crimson Wax Seal Rank Stamp) ── */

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
      className="fixed inset-0 z-40 flex items-center justify-center war-table-bg p-3 sm:p-5 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={isVictory ? 'Mission Victory' : 'Mission Defeat'}
    >
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -left-10 w-52 h-52 opacity-70" />
      <CompassRoseWatermark className="hidden sm:block fixed -bottom-10 -right-10 w-52 h-52 opacity-70" />

      <div
        className="animate-modal-in relative w-full max-w-2xl max-h-[92vh] overflow-y-auto iron-scroll dossier-plate"
        style={{
          borderColor: isVictory ? 'rgba(227, 194, 122, 0.72)' : 'rgba(184, 51, 36, 0.82)',
        }}
      >
        <DossierCornerBrackets size={28} />

        {/* Top Accent Strip */}
        <div
          className="h-1 w-full"
          style={{
            background: isVictory
              ? 'linear-gradient(90deg, #8A6936 0%, #FFB85C 50%, #C84D24 100%)'
              : 'linear-gradient(90deg, #5A1512 0%, #B83324 50%, #D94E28 100%)',
          }}
        />

        <div className="p-5 sm:p-7 flex flex-col gap-5">
          {/* Headline + Stamped Crimson Wax Seal Rank */}
          <div className="flex items-start justify-between gap-4 pb-2">
            <div className="min-w-0">
              <div
                className="text-[10.5px] font-display font-bold tracking-[0.22em] uppercase"
                style={{ color: isVictory ? '#E3C27A' : '#D94E28' }}
              >
                {isActFinale
                  ? 'ACT I COMPLETE // SOUTHERN BREACH HELD'
                  : isVictory
                    ? 'OPERATION COMMENDATION'
                    : 'FALLEN ON THE FRONTIER'}
              </div>
              <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold uppercase text-[#EDE2D0]">
                {isVictory ? 'Victory' : 'Defeat'}
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-[#BFB2A0]">{summary.chapterTitle}</p>
            </div>

            {isVictory && (
              <div
                data-testid="outcome-rank"
                className="relative flex flex-col items-center shrink-0"
                style={{ filter: 'drop-shadow(0 0 22px rgba(232,155,60,0.35))' }}
              >
                <WaxSealBadge label={`Rank ${summary.rank}`} glyph={summary.rank} size="lg" />
                <span className="-mt-2 text-[9px] font-display font-bold tracking-[0.2em] uppercase text-[#E3C27A]">
                  RANK {summary.rank}
                </span>
              </div>
            )}
          </div>

          <BrassDividerClasp className="-my-2 opacity-75" />

          {/* Explicit Cause of Defeat Banner */}
          {!isVictory && summary.causeOfDefeat && (
            <div className="px-4 py-2.5 bg-[#281312] border border-[#B83324]/80 text-xs sm:text-sm text-[#EDE2D0]">
              <span className="font-display font-bold uppercase tracking-wider text-[#FFB85C] mr-2">
                Cause:
              </span>
              <span>{summary.causeOfDefeat}</span>
            </div>
          )}

          {/* Fixed-Width Mission Telemetry Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="dossier-card p-3">
              <div className="text-[10px] font-display font-semibold uppercase tracking-[0.14em] text-[#7C8086]">
                Clear Time
              </div>
              <div className="mt-1 font-mono-num text-lg font-bold text-[#EDE2D0]">
                {formatClock(summary.clearTimeSeconds)}
              </div>
            </div>

            <div className="dossier-card p-3">
              <div className="text-[10px] font-display font-semibold uppercase tracking-[0.14em] text-[#7C8086]">
                Peak Speed
              </div>
              <div className="mt-1 font-mono-num text-lg font-bold text-[#9FD0E6]">
                {Math.round(summary.peakSpeedMs)} m/s
              </div>
            </div>

            <div className="dossier-card p-3">
              <div className="text-[10px] font-display font-semibold uppercase tracking-[0.14em] text-[#7C8086]">
                Nape Severs
              </div>
              <div className="mt-1 font-mono-num text-lg font-bold text-[#E89B3C]">
                {summary.totalTargets > 0 ? `${summary.kills}/${summary.totalTargets}` : summary.kills}
              </div>
            </div>

            <div className="dossier-card p-3">
              <div className="text-[10px] font-display font-semibold uppercase tracking-[0.14em] text-[#7C8086]">
                Score / Best
              </div>
              <div className="mt-1 font-mono-num text-base font-bold text-[#EDE2D0] truncate">
                {summary.score.toLocaleString()}
                <span className="text-xs text-[#7C8086] font-normal ml-1.5">
                  / {Math.max(summary.score, summary.bestScore).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="dossier-card p-3">
              <div className="text-[10px] font-display font-semibold uppercase tracking-[0.14em] text-[#7C8086]">
                Completion
              </div>
              <div className="mt-1 font-mono-num text-lg font-bold text-[#C8D1D8]">
                {accuracyPct}%
              </div>
            </div>

            <div className="dossier-card p-3 border-[#C79A54]/65">
              <div className="text-[10px] font-display font-semibold uppercase tracking-[0.14em] text-[#E3C27A]">
                Rewards Earned
              </div>
              <div className="mt-1 font-mono-num text-base font-bold text-[#FFB85C]">
                +{summary.meritEarned} Merit
                <span className="text-xs text-[#BFB2A0] font-normal ml-1.5">
                  +{summary.xpEarned} XP
                </span>
              </div>
            </div>
          </div>

          {/* Actions (Primary Forged-Copper CTA First) */}
          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              data-testid="outcome-primary-btn"
              onClick={onPrimaryAction}
              className="forged-cta w-full py-3.5 min-h-[48px] font-display text-sm sm:text-base font-bold uppercase tracking-[0.14em]"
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
                className="forged-ghost-brass py-2.5 min-h-[42px] text-xs font-display font-semibold uppercase tracking-wider"
              >
                Replay
              </button>

              {onOpenArmory && (
                <button
                  type="button"
                  onClick={onOpenArmory}
                  className="forged-ghost-brass py-2.5 min-h-[42px] text-xs font-display font-semibold uppercase tracking-wider text-[#E3C27A]"
                >
                  Armory
                </button>
              )}

              {onOpenChapterSelect && (
                <button
                  type="button"
                  onClick={onOpenChapterSelect}
                  className="forged-ghost-brass py-2.5 min-h-[42px] text-xs font-display font-semibold uppercase tracking-wider"
                >
                  Chapters
                </button>
              )}

              <button
                type="button"
                onClick={onReturnTitle}
                className="forged-ghost-brass py-2.5 min-h-[42px] text-xs font-display font-semibold uppercase tracking-wider text-[#BFB2A0]"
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
      className="fixed inset-0 z-50 flex flex-col items-center justify-center war-table-bg p-6 select-none overflow-hidden"
      role="status"
      aria-live="polite"
    >
      <CompassRoseWatermark className="w-64 h-64 opacity-45 mb-2" />

      <div className="relative max-w-md w-full flex flex-col items-center gap-5">
        <IronRailsLockup compact />

        <div className="w-full flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-[#BFB2A0]">
            <span className="font-display tracking-[0.14em] uppercase">{label}</span>
            {progress !== undefined && (
              <span className="font-mono-num text-[#E3C27A]">{pct}%</span>
            )}
          </div>
          <div className="h-2 w-full bg-[#0B0D10] border border-[#C79A54]/55 overflow-hidden">
            <div
              className="h-full transition-[width] duration-200"
              style={{
                width: `${pct}%`,
                background: 'linear-gradient(90deg, #8A6936 0%, #E89B3C 65%, #FFB85C 100%)',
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
