import React, { useEffect, useState } from 'react';
import type { QteDisplayState } from '../game/types';
import { clamp01, clampPct } from '../ui/theme';
import { IronChainIcon, KnifeEmblemIcon } from './Emblems';

export interface InteractiveBeatOverlayProps {
  qte: QteDisplayState | null;
  reducedMotion?: boolean;
  onTriggerAction: () => void;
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

  // BEAT 1A-C: Collapsing Hallway Escape — compact upper-center urgency bar clear of sprint path
  if (qte.beatId === 'hallway_escape') {
    return (
      <div
        data-testid="interactive-beat-overlay"
        data-beat={qte.beatId}
        className="fixed inset-0 z-25 pointer-events-none select-none overflow-hidden"
      >
        <div
          className="fixed top-[10%] left-1/2 -translate-x-1/2 w-[min(92vw,420px)] iron-panel rounded-[2px] px-4 py-2.5"
          style={{ borderColor: qte.urgent ? '#D94E28' : '#E89B3C' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-xs sm:text-sm font-bold uppercase tracking-[0.1em] text-[#FFB85C]">
              {qte.promptLabel || 'SPRINT DOWN THE COLLAPSING HALLWAY'}
            </span>
            <span className="key-cap text-[10px] shrink-0">{qte.keyHint || 'WASD + SHIFT'}</span>
          </div>
          {qte.subText && (
            <p className="mt-1 text-[11px] text-[#B3A797]">{qte.subText}</p>
          )}
          <div className="mt-2 h-2 w-full bg-[#0E1115] border border-[#3B444E] rounded-[1px] overflow-hidden">
            <div
              className="h-full transition-[width] duration-75"
              style={{
                width: `${Math.round(progress * 100)}%`,
                background: 'linear-gradient(90deg, #E89B3C 0%, #D94E28 65%, #A82A24 100%)',
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  // BEAT 1B-C: Defiance Knife QTE — Visceral shrinking crimson timing ring + Gold sweet spot
  if (qte.beatId === 'knife_defiance_qte') {
    const outerRadius = 38 + progress * 34; // Shrinks from 72 -> 38
    const targetRadius = 38 + ((windowStart + windowEnd) * 0.5) * 34;
    const bandWidth = Math.max(6, Math.abs(windowEnd - windowStart) * 34);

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
              'radial-gradient(circle at center, rgba(14,17,21,0) 46%, rgba(168,42,36,0.44) 100%)',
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
            className={`relative w-[164px] h-[164px] sm:w-[184px] sm:h-[184px] flex items-center justify-center cursor-pointer bg-transparent border-0 p-0 ${
              qte.urgent && !reducedMotion ? 'animate-qte-pulse' : ''
            }`}
            aria-label={qte.promptLabel}
          >
            <svg viewBox="0 0 160 160" className="w-full h-full overflow-visible" aria-hidden="true">
              {/* Target Sweet-Spot Gold Ring */}
              <circle
                cx="80"
                cy="80"
                r={targetRadius}
                fill="none"
                stroke={inSweetSpot ? '#FFB85C' : '#B38A4C'}
                strokeWidth={bandWidth}
                strokeOpacity={inSweetSpot ? 0.42 : 0.22}
              />
              <circle
                cx="80"
                cy="80"
                r={targetRadius}
                fill="none"
                stroke={inSweetSpot ? '#FFE1A3' : '#E3A84B'}
                strokeWidth="2"
                strokeDasharray="6 4"
              />

              {/* Shrinking Crimson Timing Ring */}
              <circle
                cx="80"
                cy="80"
                r={outerRadius}
                fill="none"
                stroke={inSweetSpot ? '#FFB85C' : '#D94E28'}
                strokeWidth="3.6"
              />

              {/* Inner Riveted Strike Core */}
              <polygon
                points="80,44 111,62 111,98 80,116 49,98 49,62"
                fill="rgba(16, 14, 17, 0.94)"
                stroke={inSweetSpot ? '#FFB85C' : '#A82A24'}
                strokeWidth="2.4"
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
              <KnifeEmblemIcon className="w-7 h-7" />
              <span className="font-display text-xs font-extrabold tracking-[0.14em] uppercase text-[#FFF3D6] hud-text-shadow">
                STRIKE!
              </span>
              <span className="key-cap text-[10px] border-[#FFB85C]">{qte.keyHint || 'SPACE / LMB'}</span>
            </div>
          </button>

          <div className="mt-1.5 iron-panel px-3.5 py-1.5 rounded-[2px] text-center border-[#D94E28]/80 max-w-[280px]">
            <div className="font-display text-xs font-bold uppercase tracking-[0.1em] text-[#EDE2D0]">
              {qte.promptLabel || 'DRAW HIDDEN KNIFE & DEFY!'}
            </div>
            {qte.subText && (
              <div className="mt-0.5 text-[11px] text-[#FFB85C]">{qte.subText}</div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // BEAT 1A-D: Urgent Slow-Mo Dive Beneath Almirah
  if (qte.beatId === 'almirah_dive') {
    const barPct = Math.round(progress * 100);
    return (
      <div
        data-testid="interactive-beat-overlay"
        data-beat={qte.beatId}
        className="fixed inset-0 z-25 pointer-events-none select-none overflow-hidden"
      >
        {/* Amber-dust collapse tension frame */}
        <div
          aria-hidden="true"
          className="fixed inset-0"
          style={{
            background:
              'radial-gradient(circle at center, rgba(14,17,21,0) 52%, rgba(217,78,40,0.36) 100%)',
          }}
        />

        <div
          className="fixed -translate-x-1/2 -translate-y-1/2 pointer-events-auto w-[min(92vw,360px)]"
          style={{ left: `${anchorX}%`, top: `${anchorY}%` }}
        >
          <button
            type="button"
            data-testid="qte-action-btn"
            onClick={handleTrigger}
            className={`w-full iron-panel rounded-[2px] p-3.5 text-left cursor-pointer border-[#E89B3C] hover:border-[#FFB85C] ${
              qte.urgent && !reducedMotion ? 'animate-qte-pulse' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 flex items-center justify-center bg-[#2B1911] border border-[#E89B3C] rounded-[2px] font-display text-sm font-extrabold text-[#FFB85C] shrink-0">
                  !
                </span>
                <div className="min-w-0">
                  <div className="font-display text-xs sm:text-sm font-extrabold uppercase tracking-[0.09em] text-[#FFF3D6] truncate">
                    {qte.promptLabel || 'DIVE UNDER ALMIRAH!'}
                  </div>
                  <div className="text-[11px] text-[#E89B3C] truncate">
                    {qte.subText || 'Roof timber collapsing — take shelter now'}
                  </div>
                </div>
              </div>
              <span className="key-cap px-2 py-1 text-[11px] border-[#FFB85C] shrink-0">
                {qte.keyHint || 'SPACE / E'}
              </span>
            </div>

            {/* Danger countdown bar */}
            <div className="mt-2.5 h-2.5 w-full bg-[#0A0D11] border border-[#B38A4C]/55 rounded-[1px] overflow-hidden">
              <div
                className="h-full transition-[width] duration-75"
                style={{
                  width: `${barPct}%`,
                  background:
                    barPct < 35
                      ? 'linear-gradient(90deg, #A82A24 0%, #D94E28 100%)'
                      : 'linear-gradient(90deg, #E89B3C 0%, #FFB85C 100%)',
                }}
              />
            </div>
          </button>
        </div>
      </div>
    );
  }

  // BEAT 2-B: Empty Skirt Check (Armored Train) — Somber prompt + shock reveal pulse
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
        {/* Shock reveal crimson-obsidian heartbeat pulse */}
        {isShockReveal && (
          <div
            aria-hidden="true"
            className="fixed inset-0 transition-opacity duration-300"
            style={{
              background:
                'radial-gradient(circle at center, rgba(14,17,21,0) 44%, rgba(168,42,36,0.48) 100%)',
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
            className="iron-panel rounded-[2px] px-4 py-3 flex items-center gap-3 cursor-pointer transition-colors hover:border-[#E89B3C]"
            style={{
              borderColor: isShockReveal ? '#A82A24' : '#6D9BB5',
              boxShadow: isShockReveal
                ? '0 0 28px rgba(168, 42, 36, 0.5)'
                : '0 10px 28px rgba(7, 9, 12, 0.85)',
            }}
          >
            <div
              className="w-10 h-10 rounded-[2px] flex items-center justify-center border shrink-0"
              style={{
                backgroundColor: isShockReveal ? 'rgba(168,42,36,0.22)' : 'rgba(78,107,128,0.2)',
                borderColor: isShockReveal ? '#D94E28' : '#6D9BB5',
              }}
            >
              {isShockReveal ? (
                <IronChainIcon className="w-5 h-5" />
              ) : (
                <KnifeEmblemIcon className="w-5 h-5 opacity-75" />
              )}
            </div>

            <div className="text-left min-w-0">
              <div className="font-display text-xs sm:text-sm font-bold uppercase tracking-[0.09em] text-[#EDE2D0]">
                {qte.promptLabel || 'CHECK HIDDEN SKIRT FOLD'}
              </div>
              <div
                className="text-[11px] mt-0.5"
                style={{ color: isShockReveal ? '#FFB85C' : '#B3A797' }}
              >
                {qte.subText || 'Feel beneath the hem for the steel knife'}
              </div>
            </div>

            <span className="key-cap px-2 text-[11px] shrink-0">{qte.keyHint || 'E / SPACE'}</span>
          </button>
        </div>
      </div>
    );
  }

  // BEAT 1A-A (Default): Stealth Slip-Knife Hold/Tap Ring (`knife_hide`)
  const ringCircumference = 2 * Math.PI * 36;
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
          className="relative w-[108px] h-[108px] flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer group"
          aria-label={qte.promptLabel}
        >
          <svg viewBox="0 0 92 92" className="w-full h-full -rotate-90" aria-hidden="true">
            <circle cx="46" cy="46" r="36" fill="rgba(14,17,21,0.88)" stroke="#3B444E" strokeWidth="4" />
            <circle
              cx="46"
              cy="46"
              r="36"
              fill="none"
              stroke="#E89B3C"
              strokeWidth="4.5"
              strokeLinecap="butt"
              strokeDasharray={ringCircumference}
              strokeDashoffset={dashOffset}
              className="transition-[stroke-dashoffset] duration-75"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 group-hover:scale-105 transition-transform">
            <KnifeEmblemIcon className="w-6 h-6" />
            <span className="key-cap text-[10px] border-[#E89B3C]">{qte.keyHint || 'E / CLICK'}</span>
          </div>
        </button>

        <div className="mt-1.5 iron-panel rounded-[2px] px-3.5 py-1.5 text-center border-[#B38A4C]/70 max-w-[260px]">
          <div className="font-display text-xs font-bold uppercase tracking-[0.09em] text-[#EDE2D0]">
            {qte.promptLabel || 'SLIP KNIFE BENEATH SKIRT'}
          </div>
          {qte.subText && <div className="mt-0.5 text-[11px] text-[#B3A797]">{qte.subText}</div>}
        </div>
      </div>
    </div>
  );
}
