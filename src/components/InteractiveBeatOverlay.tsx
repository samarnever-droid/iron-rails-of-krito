import React, { useEffect, useState } from 'react';
import type { QteDisplayState } from '../game/types';
import { clamp01, clampPct } from '../ui/theme';
import { IronChainIcon, KnifeEmblemIcon } from './Emblems';

export interface InteractiveBeatOverlayProps {
  qte: QteDisplayState | null;
  reducedMotion?: boolean;
  onTriggerAction: () => void;
}

/**
 * Sleek Forged-Iron & Glowing Ember Urgency Filament (modeled on ui_concept_dialogue_qte.png top bar).
 * Cardless, narrow, pointed spearhead endcaps — zero collision with top-left/top-right HUD.
 */
function UrgencyFilament({
  progress,
  label,
  keyHint,
  subText,
  urgent = false,
  invertDanger = false,
}: {
  progress: number;
  label: string;
  keyHint: string;
  subText?: string;
  urgent?: boolean;
  invertDanger?: boolean;
}) {
  const pct = Math.round(clamp01(progress) * 100);
  const dangerHot = invertDanger ? pct < 35 : urgent;

  return (
    <div className="w-[min(78vw,390px)] flex flex-col items-center select-none pointer-events-none">
      {/* Center Diamond Crest + Spearpoint Filament Bar */}
      <div className="relative w-full flex items-center">
        {/* Left Spearhead Finial */}
        <svg viewBox="0 0 24 18" className="w-5 h-4 shrink-0 -mr-1 z-10" aria-hidden="true">
          <polygon points="0,9 12,2 22,9 12,16" fill="#1D2228" stroke="#C79A54" strokeWidth="1.3" />
          <polygon points="5,9 12,5 17,9 12,13" fill="#E3C27A" />
        </svg>

        {/* Filament Track */}
        <div className="relative flex-1 h-[9px] bg-[#0B0D10]/90 border-y border-[#C79A54]/65 shadow-[0_3px_14px_rgba(4,5,7,0.88)] overflow-visible">
          {/* Top Center Filigree Peak */}
          <svg
            viewBox="0 0 36 12"
            className="w-8 h-3 absolute left-1/2 -top-[9px] -translate-x-1/2 pointer-events-none"
            aria-hidden="true"
          >
            <path d="M2 11 L12 6 L18 1 L24 6 L34 11 Z" fill="#14181E" stroke="#C79A54" strokeWidth="1.2" />
            <polygon points="18,3 21,7 18,10 15,7" fill="#E3C27A" />
          </svg>

          {/* Ember Progress Fill */}
          <div className="relative w-full h-full overflow-hidden">
            <div
              className="h-full transition-[width] duration-75"
              style={{
                width: `${pct}%`,
                background: dangerHot
                  ? 'linear-gradient(90deg, #8E2420 0%, #D94E28 60%, #FFB85C 100%)'
                  : 'linear-gradient(90deg, #C84D24 0%, #E89B3C 68%, #FFF0C8 100%)',
                boxShadow: '0 0 12px rgba(255, 184, 92, 0.72)',
              }}
            />
          </div>

          {/* Glowing Spark Flare at Progress Tip */}
          {pct > 2 && pct < 99 && (
            <span
              aria-hidden="true"
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-3.5 rounded-full pointer-events-none"
              style={{
                left: `${pct}%`,
                background: 'radial-gradient(circle, #FFF6DF 0%, #FFB85C 45%, transparent 75%)',
              }}
            />
          )}
        </div>

        {/* Right Spearhead Finial */}
        <svg viewBox="0 0 24 18" className="w-5 h-4 shrink-0 -ml-1 z-10" aria-hidden="true">
          <polygon points="24,9 12,2 2,9 12,16" fill="#1D2228" stroke="#C79A54" strokeWidth="1.3" />
          <polygon points="19,9 12,5 7,9 12,13" fill="#E3C27A" />
        </svg>
      </div>

      {/* Engraved Keycap + Label Below Filament */}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-center px-2">
        <span className="keycap-brass text-[10px] border-[#E3C27A]">{keyHint}</span>
        <span className="font-display text-[11px] sm:text-xs font-bold uppercase tracking-[0.14em] text-[#EDE2D0] hud-text-shadow">
          {label}
        </span>
      </div>
      {subText && (
        <div className="mt-0.5 text-[10.5px] font-medium text-[#E3C27A]/90 hud-text-shadow text-center">
          {subText}
        </div>
      )}
    </div>
  );
}

export function InteractiveBeatOverlay({
  qte,
  reducedMotion = false,
  onTriggerAction,
}: InteractiveBeatOverlayProps) {
  const [hitFlashId, setHitFlashId] = useState(0);

  // Reset hit flash whenever beat changes
  useEffect(() => {
    setHitFlashId(0);
  }, [qte?.beatId, qte?.active]);

  if (!qte || !qte.active) {
    return null;
  }

  const progress = clamp01(qte.progress);
  const windowStart = clamp01(qte.windowStart);
  const windowEnd = clamp01(qte.windowEnd);
  const inSweetSpot = progress >= windowStart && progress <= windowEnd;

  // Clamp viewport anchor safely inside desktop & mobile safe bounds
  const anchorX = clampPct(qte.screenX * 100, 18, 82);
  const anchorY = clampPct(qte.screenY * 100, 22, 74);

  const handleTrigger = (e: React.MouseEvent | React.PointerEvent) => {
    e.stopPropagation();
    setHitFlashId((n) => n + 1);
    onTriggerAction();
  };

  // BEAT 1A-C: Collapsing Hallway Escape — Sleek top-center filament (ZERO overlap with top-left objective!)
  if (qte.beatId === 'hallway_escape') {
    return (
      <div
        data-testid="interactive-beat-overlay"
        data-beat={qte.beatId}
        className="fixed inset-0 z-25 pointer-events-none select-none overflow-hidden"
      >
        <div className="fixed top-3.5 sm:top-4 left-1/2 -translate-x-1/2 flex justify-center">
          <UrgencyFilament
            progress={progress}
            label={qte.promptLabel || 'SPRINT DOWN THE HALLWAY'}
            keyHint={qte.keyHint || 'W + SHIFT'}
            subText={qte.subText}
            urgent={qte.urgent}
          />
        </div>
      </div>
    );
  }

  // BEAT 1B-C: Defiance Knife QTE — Notched Antique-Brass Compass Strike Ring (ui_concept_dialogue_qte.png)
  if (qte.beatId === 'knife_defiance_qte') {
    const outerRadius = 40 + progress * 34; // Shrinks from 74 -> 40
    const targetRadius = 40 + ((windowStart + windowEnd) * 0.5) * 34;
    const bandWidth = Math.max(6, Math.abs(windowEnd - windowStart) * 34);
    const sparkDeg = -90 + (1 - progress) * 360;
    const sparkRad = (sparkDeg * Math.PI) / 180;
    const sx = 90 + Math.cos(sparkRad) * outerRadius;
    const sy = 90 + Math.sin(sparkRad) * outerRadius;

    return (
      <div
        data-testid="interactive-beat-overlay"
        data-beat={qte.beatId}
        className="fixed inset-0 z-25 pointer-events-none select-none overflow-hidden"
      >
        {/* High-tension crimson vignette */}
        <div
          aria-hidden="true"
          className="fixed inset-0"
          style={{
            background:
              'radial-gradient(circle at center, rgba(14,17,21,0) 46%, rgba(142,36,32,0.44) 100%)',
          }}
        />

        {/* Hit confirmation slash burst */}
        {hitFlashId > 0 && !reducedMotion && (
          <div
            key={hitFlashId}
            aria-hidden="true"
            className="fixed inset-0 animate-hit-burst"
            style={{
              background:
                'radial-gradient(circle at center, rgba(255,184,92,0.52) 0%, rgba(217,78,40,0.22) 55%, rgba(14,17,21,0) 80%)',
            }}
          />
        )}

        <div
          className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-auto"
          style={{ left: `${anchorX}%`, top: `${anchorY}%` }}
        >
          <button
            type="button"
            data-testid="qte-action-btn"
            onClick={handleTrigger}
            className={`relative w-[178px] h-[178px] sm:w-[196px] sm:h-[196px] flex items-center justify-center cursor-pointer bg-transparent border-0 p-0 ${
              qte.urgent && !reducedMotion ? 'animate-qte-pulse' : ''
            }`}
            aria-label={qte.promptLabel}
          >
            <svg viewBox="0 0 180 180" className="w-full h-full overflow-visible" aria-hidden="true">
              {/* Outer Notched Brass Compass Halo */}
              <circle cx="90" cy="90" r="76" fill="rgba(11,13,16,0.28)" stroke="#C79A54" strokeOpacity="0.45" strokeWidth="1.2" />
              {/* 4 Cardinal Compass Diamond Notches */}
              <polygon points="90,6 94,14 90,20 86,14" fill="#E3C27A" />
              <polygon points="90,174 94,166 90,160 86,166" fill="#E3C27A" />
              <polygon points="6,90 14,86 20,90 14,94" fill="#E3C27A" />
              <polygon points="174,90 166,86 160,90 166,94" fill="#E3C27A" />

              {/* Target Sweet-Spot Gold Ring */}
              <circle
                cx="90"
                cy="90"
                r={targetRadius}
                fill="none"
                stroke={inSweetSpot ? '#FFB85C' : '#C79A54'}
                strokeWidth={bandWidth}
                strokeOpacity={inSweetSpot ? 0.36 : 0.16}
              />
              <circle
                cx="90"
                cy="90"
                r={targetRadius}
                fill="none"
                stroke={inSweetSpot ? '#FFF0C8' : '#E3C27A'}
                strokeWidth="1.6"
                strokeDasharray="7 5"
              />

              {/* Shrinking Ember Timing Ring */}
              <circle
                cx="90"
                cy="90"
                r={outerRadius}
                fill="none"
                stroke={inSweetSpot ? '#FFB85C' : '#D94E28'}
                strokeWidth="3.5"
              />

              {/* Spark Flare on Ring */}
              <circle cx={sx} cy={sy} r="4.5" fill="#FFF3D6" opacity={0.92} />
              <circle cx={sx} cy={sy} r="9" fill="#FFB85C" opacity={0.35} />

              {/* Inner Dark-Ink Core */}
              <circle
                cx="90"
                cy="90"
                r="38"
                fill="rgba(11, 13, 16, 0.86)"
                stroke={inSweetSpot ? '#E3C27A' : '#8E2420'}
                strokeWidth="2"
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
              <KnifeEmblemIcon className="w-6 h-6" />
              <span className="font-display text-xs font-extrabold tracking-[0.16em] uppercase text-[#FFF3D6] hud-text-shadow">
                STRIKE
              </span>
              <span className="keycap-brass text-[9.5px] border-[#E3C27A]">
                {qte.keyHint || 'SPACE / LMB'}
              </span>
            </div>
          </button>

          {/* Clean Borderless Etched Caption */}
          <div className="mt-1 flex flex-col items-center text-center max-w-[280px]">
            <div className="font-display text-xs font-bold uppercase tracking-[0.13em] text-[#EDE2D0] hud-text-shadow">
              {qte.promptLabel || 'DRAW HIDDEN KNIFE & DEFY!'}
            </div>
            {qte.subText && (
              <div className="mt-0.5 text-[11px] font-medium text-[#FFB85C] hud-text-shadow">
                {qte.subText}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // BEAT 1A-D: Urgent Slow-Mo Dive Beneath Almirah — Cardless Forged Urgency Filament
  if (qte.beatId === 'almirah_dive') {
    return (
      <div
        data-testid="interactive-beat-overlay"
        data-beat={qte.beatId}
        className="fixed inset-0 z-25 pointer-events-none select-none overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="fixed inset-0"
          style={{
            background:
              'radial-gradient(circle at center, rgba(14,17,21,0) 52%, rgba(217,78,40,0.36) 100%)',
          }}
        />

        <div
          className="fixed -translate-x-1/2 -translate-y-1/2 pointer-events-auto flex flex-col items-center"
          style={{ left: `${anchorX}%`, top: `${anchorY}%` }}
        >
          <button
            type="button"
            data-testid="qte-action-btn"
            onClick={handleTrigger}
            className={`bg-transparent border-0 p-2 cursor-pointer flex flex-col items-center ${
              qte.urgent && !reducedMotion ? 'animate-qte-pulse' : ''
            }`}
          >
            <UrgencyFilament
              progress={progress}
              label={qte.promptLabel || 'DIVE UNDER ALMIRAH!'}
              keyHint={qte.keyHint || 'SPACE / E'}
              subText={qte.subText || 'Roof timber collapsing — take shelter now'}
              urgent={qte.urgent}
              invertDanger
            />
          </button>
        </div>
      </div>
    );
  }

  // BEAT 2-B: Empty Skirt Check (Armored Train) — Chamfered Brass Dossier Prompt
  if (qte.beatId === 'check_skirt_empty') {
    const isShockReveal =
      progress <= 0.04 ||
      Boolean(qte.subText && /empty|gone|confiscated|missing/i.test(qte.subText));

    return (
      <div
        data-testid="interactive-beat-overlay"
        data-beat={qte.beatId}
        className="fixed inset-0 z-25 pointer-events-none select-none overflow-hidden"
      >
        {isShockReveal && (
          <div
            aria-hidden="true"
            className="fixed inset-0 transition-opacity duration-300"
            style={{
              background:
                'radial-gradient(circle at center, rgba(14,17,21,0) 44%, rgba(142,36,32,0.48) 100%)',
            }}
          />
        )}

        <div
          className="fixed -translate-x-1/2 -translate-y-1/2 pointer-events-auto"
          style={{ left: `${anchorX}%`, top: `${anchorY}%` }}
        >
          <button
            type="button"
            data-testid="qte-action-btn"
            onClick={handleTrigger}
            className="dossier-card px-4 py-3 flex items-center gap-3 cursor-pointer transition-colors hover:border-[#E3C27A]"
            style={{
              borderColor: isShockReveal ? '#B83324' : '#C79A54',
              boxShadow: isShockReveal
                ? '0 0 28px rgba(142, 36, 32, 0.55)'
                : '0 12px 28px rgba(7, 9, 12, 0.85)',
            }}
          >
            <div
              className="w-9 h-9 portrait-octagon flex items-center justify-center border shrink-0"
              style={{
                backgroundColor: isShockReveal ? 'rgba(142,36,32,0.28)' : 'rgba(78,107,128,0.22)',
                borderColor: isShockReveal ? '#D94E28' : '#C79A54',
              }}
            >
              {isShockReveal ? (
                <IronChainIcon className="w-4 h-4" />
              ) : (
                <KnifeEmblemIcon className="w-4 h-4 opacity-85" />
              )}
            </div>

            <div className="text-left min-w-0">
              <div className="font-display text-xs sm:text-sm font-bold uppercase tracking-[0.1em] text-[#EDE2D0]">
                {qte.promptLabel || 'CHECK HIDDEN SKIRT FOLD'}
              </div>
              <div
                className="text-[11px] mt-0.5"
                style={{ color: isShockReveal ? '#FFB85C' : '#BFB2A0' }}
              >
                {qte.subText || 'Feel beneath the hem for the steel knife'}
              </div>
            </div>

            <span className="keycap-brass px-2 text-[10.5px] shrink-0">
              {qte.keyHint || 'E / SPACE'}
            </span>
          </button>
        </div>
      </div>
    );
  }

  // BEAT 1A-A (Default): Stealth Slip-Knife Notched Brass Compass Ring (`knife_hide`)
  const ringCircumference = 2 * Math.PI * 38;
  const dashOffset = ringCircumference * (1 - progress);

  return (
    <div
      data-testid="interactive-beat-overlay"
      data-beat={qte.beatId}
      className="fixed inset-0 z-25 pointer-events-none select-none overflow-hidden"
    >
      <div
        className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-auto"
        style={{ left: `${anchorX}%`, top: `${anchorY}%` }}
      >
        <button
          type="button"
          data-testid="qte-action-btn"
          onClick={handleTrigger}
          className="relative w-[120px] h-[120px] flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer group"
          aria-label={qte.promptLabel}
        >
          <svg viewBox="0 0 100 100" className="w-full h-full overflow-visible" aria-hidden="true">
            <circle cx="50" cy="50" r="44" fill="none" stroke="#C79A54" strokeOpacity="0.45" strokeWidth="1" />
            <polygon points="50,2 53,8 50,12 47,8" fill="#E3C27A" />
            <polygon points="50,98 53,92 50,88 47,92" fill="#E3C27A" />
            <polygon points="2,50 8,47 12,50 8,53" fill="#E3C27A" />
            <polygon points="98,50 92,47 88,50 92,53" fill="#E3C27A" />
            <circle cx="50" cy="50" r="38" fill="rgba(11,13,16,0.78)" stroke="#353C45" strokeWidth="3.5" />
            <circle
              cx="50"
              cy="50"
              r="38"
              fill="none"
              stroke="#E89B3C"
              strokeWidth="4"
              strokeLinecap="butt"
              strokeDasharray={ringCircumference}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 50 50)"
              className="transition-[stroke-dashoffset] duration-75"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 group-hover:scale-105 transition-transform">
            <KnifeEmblemIcon className="w-5 h-5" />
            <span className="keycap-brass text-[9.5px] border-[#E3C27A]">
              {qte.keyHint || 'E / CLICK'}
            </span>
          </div>
        </button>

        <div className="mt-1 flex flex-col items-center text-center max-w-[260px]">
          <div className="font-display text-xs font-bold uppercase tracking-[0.12em] text-[#EDE2D0] hud-text-shadow">
            {qte.promptLabel || 'SLIP KNIFE BENEATH SKIRT'}
          </div>
          {qte.subText && (
            <div className="mt-0.5 text-[11px] text-[#BFB2A0] hud-text-shadow">{qte.subText}</div>
          )}
        </div>
      </div>
    </div>
  );
}
