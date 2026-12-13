import React, { useEffect, useRef, useState } from 'react';
import { SPELL_CUT_CATALOG } from '../game/chapters';
import type { ChapterId, HudSnapshot, VirtualAction } from '../game/types';
import { clamp01, clampPct, formatClock } from '../ui/theme';
import {
  BladeArtIcon,
  GamepadIcon,
  GasTankIcon,
  GrappleHookIcon,
  KnifeEmblemIcon,
  MuteIcon,
  PauseIcon,
  RailwayCrestIcon,
  RestartIcon,
  SnapBladeIcon,
  VitalitySocketIcon,
} from './Emblems';
import { TouchControls } from './TouchControls';

export interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  reducedMotion?: boolean;
  forceTouchControls?: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onToggleTouchControls?: () => void;
  onTransferZone?: (chapterId: ChapterId) => void;
  onVirtualMove: (forward: number, right: number) => void;
  onVirtualHold: (action: 'boost' | 'swing', active: boolean) => void;
  onVirtualAction: (action: VirtualAction) => void;
}

/**
 * Curved Brass-and-Steel Pressurized Gas Gauge (240° industrial pressure dial).
 */
function GasPressureDial({
  gasPct,
  ghostPct,
  gasValue,
  lowGas,
}: {
  gasPct: number;
  ghostPct: number;
  gasValue: number;
  lowGas: boolean;
}) {
  const radius = 38;
  const cx = 48;
  const cy = 48;
  const startAngle = 150; // bottom-left
  const sweepAngle = 240; // clockwise to bottom-right

  const polar = (deg: number, r = radius) => {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  };

  const arcPath = (pct: number) => {
    const clamped = clampPct(pct) / 100;
    if (clamped <= 0.005) return '';
    const endDeg = startAngle + sweepAngle * clamped;
    const p1 = polar(startAngle);
    const p2 = polar(endDeg);
    const largeArc = sweepAngle * clamped > 180 ? 1 : 0;
    return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${radius} ${radius} 0 ${largeArc} 1 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  };

  const needleDeg = startAngle + (sweepAngle * clampPct(gasPct)) / 100;
  const needleTip = polar(needleDeg, radius - 6);
  const strokeColor = lowGas ? '#D94E28' : gasPct < 45 ? '#E89B3C' : '#6D9BB5';

  return (
    <div className="relative w-[94px] h-[82px] shrink-0">
      <svg viewBox="0 0 96 86" className="w-full h-full overflow-visible" aria-hidden="true">
        {/* Outer riveted brass housing */}
        <circle cx="48" cy="48" r="44" fill="#10141A" fillOpacity="0.92" stroke="#3B444E" strokeWidth="1.6" />
        <circle cx="48" cy="48" r="41" fill="none" stroke="#B38A4C" strokeOpacity="0.4" strokeWidth="1" />

        {/* Track */}
        <path
          d={arcPath(100)}
          fill="none"
          stroke="#222933"
          strokeWidth="6.5"
          strokeLinecap="butt"
        />

        {/* Ghost burn trail */}
        {ghostPct > gasPct + 0.5 && (
          <path
            d={arcPath(ghostPct)}
            fill="none"
            stroke="#EDE2D0"
            strokeOpacity="0.32"
            strokeWidth="6.5"
            strokeLinecap="butt"
          />
        )}

        {/* Active gas fill */}
        {gasPct > 0.5 && (
          <path
            d={arcPath(gasPct)}
            fill="none"
            stroke={strokeColor}
            strokeWidth="6.5"
            strokeLinecap="butt"
          />
        )}

        {/* Tick graduations */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const deg = startAngle + sweepAngle * t;
          const inner = polar(deg, radius - 9);
          const outer = polar(deg, radius - 3);
          return (
            <line
              key={t}
              x1={inner.x}
              y1={inner.y}
              x2={outer.x}
              y2={outer.y}
              stroke="#B38A4C"
              strokeWidth={t === 0 || t === 1 ? '1.6' : '1.1'}
              strokeOpacity="0.7"
            />
          );
        })}

        {/* Pressure needle */}
        <line
          x1={cx}
          y1={cy}
          x2={needleTip.x}
          y2={needleTip.y}
          stroke={lowGas ? '#FFB85C' : '#EDE2D0'}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="3.4" fill="#B38A4C" stroke="#0E1115" strokeWidth="1.2" />
      </svg>

      {/* Center Digital Bar Readout */}
      <div className="absolute inset-x-0 bottom-[6px] flex flex-col items-center pointer-events-none">
        <span
          className={`font-mono-num text-[14px] font-bold leading-none hud-text-shadow ${
            lowGas ? 'text-[#FFB85C] animate-low-warn' : 'text-[#EDE2D0]'
          }`}
        >
          {Math.round(gasValue)}
        </span>
        <span className="text-[8.5px] font-bold tracking-[0.14em] uppercase text-[#6D9BB5] mt-0.5">
          {lowGas ? 'LOW GAS' : 'GAS BAR'}
        </span>
      </div>
    </div>
  );
}

/**
 * Circular Riveted-Brass Tactical Radar (shows Titans, Boss, Rival Ahil, Dummies, Relics).
 */
function TacticalRadar({
  titanRadar,
  relicRadar,
  compact = false,
}: {
  titanRadar: HudSnapshot['titanRadar'];
  relicRadar: HudSnapshot['relicRadar'];
  compact?: boolean;
}) {
  const size = compact ? 74 : 98;
  const half = size / 2;
  const maxBlipR = half - 8;

  return (
    <div
      aria-label="Tactical radar"
      className="relative rounded-full bg-[#0E1115]/88 border border-[#B38A4C]/55 shadow-[0_6px_18px_rgba(7,9,12,0.75)] shrink-0"
      style={{ width: size, height: size }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full" aria-hidden="true">
        <circle cx={half} cy={half} r={half - 4} fill="none" stroke="#3B444E" strokeWidth="1" />
        <circle cx={half} cy={half} r={(half - 4) * 0.55} fill="none" stroke="#3B444E" strokeOpacity="0.55" strokeWidth="0.9" strokeDasharray="3 3" />
        <line x1={half} y1={5} x2={half} y2={size - 5} stroke="#3B444E" strokeOpacity="0.45" strokeWidth="0.8" />
        <line x1={5} y1={half} x2={size - 5} y2={half} stroke="#3B444E" strokeOpacity="0.45" strokeWidth="0.8" />

        {/* Player heading cone (up = forward) */}
        <path
          d={`M ${half} ${half} L ${half - 14} ${half - 24} A 28 28 0 0 1 ${half + 14} ${half - 24} Z`}
          fill="#6D9BB5"
          fillOpacity="0.14"
        />

        {/* Relics */}
        {relicRadar.map((r, idx) => {
          const bx = half + Math.max(-1, Math.min(1, r.dx)) * maxBlipR;
          const by = half + Math.max(-1, Math.min(1, r.dz)) * maxBlipR;
          return <circle key={`rel-${idx}`} cx={bx} cy={by} r="2.2" fill="#E3A84B" />;
        })}

        {/* Titans / Boss / Rival / Dummies */}
        {titanRadar.map((t, idx) => {
          const bx = half + Math.max(-1, Math.min(1, t.dx)) * maxBlipR;
          const by = half + Math.max(-1, Math.min(1, t.dz)) * maxBlipR;
          if (t.isBoss) {
            return (
              <polygon
                key={`tit-${idx}`}
                points={`${bx},${by - 5} ${bx + 5},${by} ${bx},${by + 5} ${bx - 5},${by}`}
                fill="#D94E28"
                stroke="#FFB85C"
                strokeWidth="1.2"
              />
            );
          }
          if (t.isRival) {
            return (
              <polygon
                key={`tit-${idx}`}
                points={`${bx},${by - 4} ${bx + 4},${by + 3.5} ${bx - 4},${by + 3.5}`}
                fill="#6D9BB5"
                stroke="#EDE2D0"
                strokeWidth="1"
              />
            );
          }
          if (t.isDummy) {
            return (
              <circle
                key={`tit-${idx}`}
                cx={bx}
                cy={by}
                r="3"
                fill="none"
                stroke="#E89B3C"
                strokeWidth="1.5"
              />
            );
          }
          return <circle key={`tit-${idx}`} cx={bx} cy={by} r="3.1" fill="#A82A24" stroke="#FFB85C" strokeWidth="0.7" />;
        })}

        {/* Player center chevron */}
        <polygon
          points={`${half},${half - 4.5} ${half + 3.4},${half + 3.5} ${half},${half + 1.5} ${half - 3.4},${half + 3.5}`}
          fill="#EDE2D0"
        />
      </svg>
      <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 px-1 bg-[#0E1115] text-[8px] font-bold tracking-widest text-[#B38A4C]">
        S
      </span>
    </div>
  );
}

export function GameHud({
  hud,
  muted,
  reducedMotion = false,
  forceTouchControls,
  onToggleMute,
  onPause,
  onRestart,
  onToggleTouchControls,
  onVirtualMove,
  onVirtualHold,
  onVirtualAction,
}: GameHudProps) {
  const ghostGasRef = useRef(hud.gas);
  const [stepsExpanded, setStepsExpanded] = useState(() => {
    if (typeof window === 'undefined') return true;
    return window.innerWidth >= 768;
  });
  const [localTouchMode, setLocalTouchMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 820 || window.matchMedia('(pointer: coarse)').matches;
  });

  const touchActive = forceTouchControls !== undefined ? forceTouchControls : localTouchMode;

  useEffect(() => {
    const onResize = () => {
      const narrow = window.innerWidth < 820 || window.matchMedia('(pointer: coarse)').matches;
      setLocalTouchMode(narrow);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      ghostGasRef.current = hud.gas;
    }, 170);
    return () => window.clearTimeout(id);
  }, [hud.gas]);

  const gasPct = clampPct((hud.gas / Math.max(1, hud.maxGas)) * 100);
  const ghostGasPct = Math.max(gasPct, clampPct((ghostGasRef.current / Math.max(1, hud.maxGas)) * 100));
  const bladePct = clampPct((hud.bladeDurability / Math.max(1, hud.maxBladeDurability)) * 100);
  const hpRatio = clamp01(hud.hp / Math.max(1, hud.maxHp));
  const artilleryPct = clampPct(hud.artilleryCharge);

  const lowHp = hpRatio <= 0.3;
  const lowGas = hud.hasGasRig && gasPct <= 22;
  const lowBlade = hud.hasBlades && bladePct <= 22;
  const lethalSpeed = hud.speedMs >= 42;

  const vitalityStates: Array<'full' | 'half' | 'empty'> = [];
  for (let i = 0; i < 5; i++) {
    const segLow = i * 0.2;
    const segHigh = (i + 1) * 0.2;
    if (hpRatio >= segHigh - 0.04) vitalityStates.push('full');
    else if (hpRatio > segLow + 0.01) vitalityStates.push('half');
    else vitalityStates.push('empty');
  }

  const showRadar =
    !hud.isStoryScene || hud.titanRadar.length > 0 || hud.relicRadar.length > 0;
  const showCombatClusters = hud.hasGasRig || hud.hasBlades;
  const showLetterboxFromHud =
    hud.cinemaLetterbox > 0.05 && !(hud.dialogue && hud.dialogue.active);

  const artilleryCirc = 2 * Math.PI * 22;
  const artilleryProgress = hud.overdriveActive ? clamp01(hud.overdriveTimeLeft) : artilleryPct / 100;
  const artilleryOffset = artilleryCirc * (1 - artilleryProgress);

  return (
    <div
      data-testid="game-hud"
      className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden"
    >
      {/* ── SCREEN-SPACE FEEDBACK LAYER (strictly pointer-events-none) ── */}
      {(lowHp || hud.damageFlash > 0.02) && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none transition-opacity duration-150"
          style={{
            background:
              'radial-gradient(circle at center, rgba(168,42,36,0) 54%, rgba(168,42,36,0.52) 100%)',
            opacity: Math.max(lowHp ? 0.5 : 0, clamp01(hud.damageFlash)),
          }}
        />
      )}

      {/* Overdrive / Railway Artillery Active Amber Edge Aura */}
      {hud.overdriveActive && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at center, rgba(232,155,60,0) 62%, rgba(217,78,40,0.26) 100%)',
          }}
        />
      )}

      {/* Refined outer-rim high-speed wind streaks (keeps center play area 100% clear) */}
      {!reducedMotion && hud.speedLines > 0.08 && (
        <svg
          viewBox="0 0 1440 900"
          preserveAspectRatio="none"
          className="fixed inset-0 w-full h-full pointer-events-none"
          style={{ opacity: Math.min(0.68, hud.speedLines * 0.72) }}
          aria-hidden="true"
        >
          {Array.from({ length: 28 }).map((_, i) => {
            const ang = (i / 28) * Math.PI * 2 + 0.04;
            const innerR = 635 + (i % 3) * 34;
            const outerR = 960;
            const x1 = 720 + Math.cos(ang) * innerR;
            const y1 = 450 + Math.sin(ang) * innerR * 0.72;
            const x2 = 720 + Math.cos(ang) * outerR;
            const y2 = 450 + Math.sin(ang) * outerR * 0.72;
            const spread = 0.0065 + (i % 2) * 0.003;
            const x3 = 720 + Math.cos(ang + spread) * outerR;
            const y3 = 450 + Math.sin(ang + spread) * outerR * 0.72;
            return (
              <polygon
                key={i}
                points={`${x1},${y1} ${x2},${y2} ${x3},${y3}`}
                fill={i % 4 === 0 ? '#FFB85C' : '#C8D1D8'}
                opacity={i % 3 === 0 ? 0.58 : 0.34}
              />
            );
          })}
        </svg>
      )}

      {/* Dynamic Cinema Letterbox Bars (during non-dialogue high-impact beats) */}
      {showLetterboxFromHud && (
        <>
          <div
            aria-hidden="true"
            className="fixed top-0 inset-x-0 bg-[#07090C] pointer-events-none transition-[height] duration-150"
            style={{ height: `${Math.round(hud.cinemaLetterbox * 44)}px` }}
          />
          <div
            aria-hidden="true"
            className="fixed bottom-0 inset-x-0 bg-[#07090C] pointer-events-none transition-[height] duration-150"
            style={{ height: `${Math.round(hud.cinemaLetterbox * 44)}px` }}
          />
        </>
      )}

      {/* ── WORLD-PROJECTED 3D HUD MARKERS LAYER ── */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        {/* Left Grapple Anchor Candidate [Q] */}
        {hud.hasGasRig && hud.leftCandidate?.visible && (
          <div
            className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
            style={{
              left: `${clampPct(hud.leftCandidate.x * 100, 4, 96)}%`,
              top: `${clampPct(hud.leftCandidate.y * 100, 6, 92)}%`,
            }}
          >
            <div
              className={`w-6 h-6 rotate-45 border flex items-center justify-center ${
                hud.leftHookActive
                  ? 'border-[#FFB85C] bg-[#E89B3C]/30 shadow-[0_0_12px_rgba(255,184,92,0.55)]'
                  : 'border-[#6D9BB5]/85 bg-[#0E1115]/60'
              }`}
            >
              <span className="-rotate-45 text-[9px] font-bold text-[#EDE2D0]">Q</span>
            </div>
            <span className="mt-1 font-mono-num text-[9px] text-[#C8D1D8] hud-text-shadow">
              {Math.round(hud.leftCandidate.distance)}m
            </span>
          </div>
        )}

        {/* Right Grapple Anchor Candidate [E] */}
        {hud.hasGasRig && hud.rightCandidate?.visible && (
          <div
            className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
            style={{
              left: `${clampPct(hud.rightCandidate.x * 100, 4, 96)}%`,
              top: `${clampPct(hud.rightCandidate.y * 100, 6, 92)}%`,
            }}
          >
            <div
              className={`w-6 h-6 rotate-45 border flex items-center justify-center ${
                hud.rightHookActive
                  ? 'border-[#FFB85C] bg-[#E89B3C]/30 shadow-[0_0_12px_rgba(255,184,92,0.55)]'
                  : 'border-[#6D9BB5]/85 bg-[#0E1115]/60'
              }`}
            >
              <span className="-rotate-45 text-[9px] font-bold text-[#EDE2D0]">E</span>
            </div>
            <span className="mt-1 font-mono-num text-[9px] text-[#C8D1D8] hud-text-shadow">
              {Math.round(hud.rightCandidate.distance)}m
            </span>
          </div>
        )}

        {/* Primary Grapple Lock Reticle */}
        {hud.hasGasRig && hud.grappleLock && (
          <div
            className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
            style={{
              left: `${clampPct(hud.grappleLock.x * 100, 5, 95)}%`,
              top: `${clampPct(hud.grappleLock.y * 100, 7, 90)}%`,
            }}
          >
            <svg viewBox="0 0 36 36" className="w-8 h-8" aria-hidden="true">
              <path
                d="M6 12 V6 H12 M24 6 H30 V12 M30 24 V30 H24 M12 30 H6 V24"
                fill="none"
                stroke={hud.grappleLock.inRange ? '#E89B3C' : '#777B80'}
                strokeWidth="2"
              />
              <circle
                cx="18"
                cy="18"
                r="2.4"
                fill={hud.grappleLock.inRange ? '#FFB85C' : '#777B80'}
              />
            </svg>
            <span
              className={`font-mono-num text-[9px] font-bold hud-text-shadow ${
                hud.grappleLock.inRange ? 'text-[#FFB85C]' : 'text-[#777B80]'
              }`}
            >
              {Math.round(hud.grappleLock.distance)}m
            </span>
          </div>
        )}

        {/* Converging Gold-Ring Nape Sever Reticle */}
        {hud.napeTarget?.visible && (
          <div
            data-testid="nape-sever-reticle"
            className="fixed -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
            style={{
              left: `${clampPct(hud.napeTarget.x * 100, 8, 92)}%`,
              top: `${clampPct(hud.napeTarget.y * 100, 10, 86)}%`,
            }}
          >
            {(() => {
              const ring = hud.strikeRing;
              const zone = ring?.zone ?? 'approaching';
              const isPerfect = zone === 'perfect';
              const isGood = zone === 'good';
              const ringColor = isPerfect ? '#FFB85C' : isGood ? '#E89B3C' : '#D94E28';
              const shrinkRadius = ring ? 17 + clamp01(1 - ring.progress) * 26 : 30;
              return (
                <>
                  <svg viewBox="0 0 92 92" className="w-20 h-20 overflow-visible" aria-hidden="true">
                    {/* Inner Sever Sweet-Spot Circle */}
                    <circle
                      cx="46"
                      cy="46"
                      r="17"
                      fill={isPerfect ? 'rgba(255,184,92,0.18)' : 'rgba(14,17,21,0.22)'}
                      stroke={ringColor}
                      strokeWidth={isPerfect ? '2.6' : '1.8'}
                    />
                    {/* Converging Timing Ring */}
                    <circle
                      cx="46"
                      cy="46"
                      r={shrinkRadius}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth={isPerfect ? '3' : '2'}
                      strokeDasharray={isPerfect ? undefined : '7 4'}
                    />
                    {/* Crosshair fangs */}
                    <path
                      d="M46 18 V26 M46 66 V74 M18 46 H26 M66 46 H74"
                      stroke={ringColor}
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                  <div className="-mt-2 px-2 py-0.5 bg-[#0E1115]/88 border border-[#E3A84B]/75 rounded-[2px] flex items-center gap-1.5">
                    <span
                      className="text-[9.5px] font-display font-bold uppercase tracking-[0.1em]"
                      style={{ color: ringColor }}
                    >
                      {isPerfect
                        ? 'SEVER NOW [LMB]'
                        : ring?.isFlank
                          ? 'FLANK NAPE'
                          : hud.napeTarget.label || 'NAPE LOCK'}
                    </span>
                    <span className="font-mono-num text-[9.5px] text-[#B3A797]">
                      {Math.round(hud.napeTarget.distance)}m
                    </span>
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {/* Center Subtle Crosshair Dot (when playing with Gas Rig / Blades and no full-lock ring) */}
        {showCombatClusters && (
          <div
            aria-hidden="true"
            className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          >
            <div className="w-1.5 h-1.5 rounded-full bg-[#EDE2D0]/70 shadow-[0_0_4px_#07090C]" />
          </div>
        )}

        {/* Floating Velocity-Scaled World Damage Popups */}
        {hud.worldPopups.map((popup) => {
          const liftPx = clamp01(popup.progress) * 44;
          const opacity = popup.progress < 0.7 ? 1 : clamp01((1 - popup.progress) / 0.3);
          const color =
            popup.tone === 'devastating'
              ? '#FFB85C'
              : popup.tone === 'crit'
                ? '#E89B3C'
                : popup.tone === 'score'
                  ? '#6D9BB5'
                  : '#EDE2D0';
          const sizeClass =
            popup.tone === 'devastating'
              ? 'text-lg sm:text-xl font-extrabold'
              : popup.tone === 'crit'
                ? 'text-base sm:text-lg font-bold'
                : 'text-xs sm:text-sm font-semibold';

          return (
            <div
              key={popup.id}
              className={`fixed -translate-x-1/2 -translate-y-1/2 font-mono-num hud-stroke whitespace-nowrap ${sizeClass}`}
              style={{
                left: `${clampPct(popup.x * 100, 8, 92)}%`,
                top: `${clampPct(popup.y * 100, 10, 88)}%`,
                color,
                opacity,
                transform: `translate(-50%, calc(-50% - ${liftPx.toFixed(1)}px))`,
              }}
            >
              {popup.text}
            </div>
          );
        })}
      </div>

      {/* ── TOP HUD ZONE (Objective Top-Left · Boss/Banner Top-Center · Radar/Score/Controls Top-Right) ── */}
      <div className="fixed inset-x-0 top-0 z-15 safe-inset-hud flex items-start justify-between gap-2 pointer-events-none">
        {/* TOP-LEFT: Compact Riveted Objective & Training Drill Tracker */}
        <div className="pointer-events-auto flex flex-col gap-1.5 max-w-[235px] sm:max-w-[305px] min-w-0">
          <div className="iron-plate rounded-[2px] px-2.5 py-2 border-l-2 border-l-[#E89B3C]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9.5px] font-bold tracking-[0.14em] uppercase text-[#E3A84B] truncate">
                {hud.chapterTitle}
              </span>
              {hud.objectiveSteps.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStepsExpanded((prev) => !prev)}
                  className="text-[10px] font-semibold tracking-wider uppercase text-[#B3A797] hover:text-[#EDE2D0] px-1 cursor-pointer shrink-0"
                  aria-expanded={stepsExpanded}
                >
                  {stepsExpanded ? '▾' : '▸'}
                </button>
              )}
            </div>
            <div
              data-testid="hud-objective"
              className="mt-0.5 text-xs sm:text-[13px] font-semibold leading-snug text-[#EDE2D0] hud-text-shadow"
            >
              {hud.objectiveText}
            </div>
            {hud.subObjectiveText && (
              <div className="mt-0.5 text-[11px] text-[#B3A797] leading-tight">
                {hud.subObjectiveText}
              </div>
            )}

            {/* Collapsible Mission / Training Steps */}
            {stepsExpanded && hud.objectiveSteps.length > 0 && (
              <ul className="mt-2 pt-1.5 border-t border-[#3B444E]/70 flex flex-col gap-1">
                {hud.objectiveSteps.map((step) => (
                  <li
                    key={step.id}
                    className={`flex items-center justify-between gap-2 text-[11px] leading-tight ${
                      step.completed ? 'text-[#777B80] line-through' : 'text-[#EDE2D0]'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-[1px] border shrink-0 flex items-center justify-center text-[8px] ${
                          step.completed
                            ? 'bg-[#B38A4C]/30 border-[#E89B3C] text-[#FFB85C]'
                            : 'border-[#4E6B80]'
                        }`}
                      >
                        {step.completed ? '✓' : ''}
                      </span>
                      <span className="truncate">{step.label}</span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {step.progressText && (
                        <span className="font-mono-num text-[10px] text-[#E89B3C]">
                          {step.progressText}
                        </span>
                      )}
                      {step.keyHint && !step.completed && (
                        <span className="key-cap text-[9px] h-[18px] min-w-[18px] px-1">
                          {step.keyHint}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Hidden Knife Story Indicator (Scenes 1A / 1B when carrying concealed steel) */}
          {hud.hasHiddenKnife && !hud.hasBlades && (
            <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 iron-plate rounded-[2px] border-[#B38A4C]/65">
              <KnifeEmblemIcon className="w-3.5 h-3.5" />
              <span className="text-[10px] font-semibold tracking-[0.12em] uppercase text-[#E89B3C]">
                Knife Concealed
              </span>
            </div>
          )}
        </div>

        {/* TOP-CENTER: Boss Health Bar OR Transient Scene Banner + Combat Callout (never stacked!) */}
        <div className="hidden md:flex flex-col items-center gap-1.5 max-w-[420px] flex-1 mx-2 pointer-events-none">
          {hud.bossHpRatio !== null && hud.bossName ? (
            <div
              data-testid="boss-health-bar"
              className="w-full iron-panel rounded-[2px] px-3.5 py-2 border-[#A82A24]/80"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-xs font-bold uppercase tracking-[0.12em] text-[#EDE2D0] truncate">
                  {hud.bossName}
                </span>
                <span className="font-mono-num text-[11px] font-bold text-[#FFB85C]">
                  {Math.round(clamp01(hud.bossHpRatio) * 100)}%
                </span>
              </div>
              <div className="mt-1.5 h-2.5 w-full bg-[#0A0D11] border border-[#3B444E] rounded-[1px] overflow-hidden">
                <div
                  className="h-full transition-[width] duration-120"
                  style={{
                    width: `${Math.round(clamp01(hud.bossHpRatio) * 100)}%`,
                    background:
                      hud.bossHpRatio < 0.3
                        ? 'linear-gradient(90deg, #A82A24 0%, #FFB85C 100%)'
                        : 'linear-gradient(90deg, #7A1D18 0%, #A82A24 55%, #D94E28 100%)',
                  }}
                />
              </div>
            </div>
          ) : hud.sceneBanner ? (
            <div
              data-testid="scene-banner"
              className="animate-banner-in px-4 py-1.5 iron-panel rounded-[2px] border-[#B38A4C]/55 text-center"
            >
              <span className="font-display text-[11px] font-bold uppercase tracking-[0.18em] text-[#EDE2D0]">
                {hud.sceneBanner}
              </span>
            </div>
          ) : null}

          {/* Transient Combat Callout */}
          {hud.callout && (
            <div
              key={hud.callout.id}
              data-testid="hud-callout"
              className="animate-banner-in px-3.5 py-1 rounded-[2px] bg-[#0E1115]/90 border"
              style={{
                borderColor:
                  hud.callout.tier === 'devastating'
                    ? '#FFB85C'
                    : hud.callout.tier === 'crit'
                      ? '#D94E28'
                      : '#6D9BB5',
              }}
            >
              <span
                className="font-display text-xs font-extrabold uppercase tracking-[0.14em]"
                style={{
                  color:
                    hud.callout.tier === 'devastating'
                      ? '#FFB85C'
                      : hud.callout.tier === 'crit'
                        ? '#E89B3C'
                        : '#EDE2D0',
                }}
              >
                {hud.callout.text}
              </span>
            </div>
          )}

          {/* Contextual Supply Station Prompt */}
          {hud.nearSupply && hud.hasGasRig && (
            <div className="px-3 py-1 iron-plate rounded-[2px] border-[#E89B3C]/70 flex items-center gap-2">
              <span className="key-cap text-[10px] border-[#E89B3C]">R</span>
              <span className="text-[11px] font-semibold tracking-wider uppercase text-[#FFB85C]">
                Resupply Gas & Blades
              </span>
            </div>
          )}
        </div>

        {/* TOP-RIGHT: Icon Controls + Fixed-Width Score/Timer + Compact Tactical Radar */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5 shrink-0">
          {/* Action icon bar */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title={muted ? 'Unmute [M]' : 'Mute [M]'}
              className="forged-btn w-9 h-9 p-0"
            >
              <MuteIcon muted={muted} />
            </button>
            <button
              type="button"
              onClick={() => {
                if (onToggleTouchControls) onToggleTouchControls();
                else setLocalTouchMode((prev) => !prev);
              }}
              aria-label="Toggle touch pad controls"
              title="Toggle Touch Pad"
              className={`forged-btn h-9 px-2 text-[10px] font-bold tracking-wider uppercase ${
                touchActive ? 'border-[#E89B3C] text-[#FFB85C]' : 'text-[#B3A797]'
              }`}
            >
              <GamepadIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">PAD</span>
            </button>
            <button
              type="button"
              onClick={onRestart}
              aria-label="Restart scene"
              title="Restart Scene"
              className="forged-btn w-9 h-9 p-0"
            >
              <RestartIcon />
            </button>
            <button
              type="button"
              data-testid="hud-pause-btn"
              onClick={onPause}
              aria-label="Pause game"
              title="Pause [P / Esc]"
              className="forged-btn w-9 h-9 p-0 border-[#B38A4C]/70"
            >
              <PauseIcon />
            </button>
          </div>

          {/* Score, Kills, Wave, Timer + Radar Row */}
          {!hud.isStoryScene && (
            <div className="flex items-start gap-2">
              <div className="iron-plate rounded-[2px] px-2.5 py-1.5 text-right min-w-[96px] sm:min-w-[116px]">
                <div className="font-mono-num text-sm sm:text-base font-bold text-[#EDE2D0] leading-none">
                  {hud.score.toLocaleString()}
                </div>
                <div className="mt-1 flex items-center justify-end gap-2 text-[10px] font-mono-num text-[#B3A797]">
                  <span>{formatClock(hud.elapsedSeconds)}</span>
                  {hud.totalTargets > 0 && (
                    <span className="text-[#E89B3C]">
                      {hud.kills}/{hud.totalTargets}
                    </span>
                  )}
                  {hud.waveNumber > 0 && (
                    <span className="text-[#6D9BB5]">W{hud.waveNumber}</span>
                  )}
                </div>

                {/* Combo multiplier with decay bar */}
                {hud.combo > 1 && (
                  <div className="mt-1 pt-1 border-t border-[#3B444E]/70">
                    <div className="font-mono-num text-[11px] font-extrabold text-[#FFB85C]">
                      {hud.combo}x CHAIN
                    </div>
                    <div className="mt-0.5 h-1 w-full bg-[#0A0D11] overflow-hidden">
                      <div
                        className="h-full bg-[#E89B3C]"
                        style={{ width: `${Math.round(clamp01(hud.comboTimer) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {showRadar && (
                <div className="hidden sm:block">
                  <TacticalRadar titanRadar={hud.titanRadar} relicRadar={hud.relicRadar} />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Boss Bar (compact strip cleanly below top header on <md screens) */}
      {hud.bossHpRatio !== null && hud.bossName && (
        <div className="md:hidden fixed top-[74px] inset-x-3 z-15 pointer-events-none">
          <div className="iron-panel rounded-[2px] px-2.5 py-1.5 border-[#A82A24]/80">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-display font-bold uppercase tracking-wider text-[#EDE2D0] truncate">
                {hud.bossName}
              </span>
              <span className="font-mono-num font-bold text-[#FFB85C]">
                {Math.round(clamp01(hud.bossHpRatio) * 100)}%
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full bg-[#0A0D11] overflow-hidden">
              <div
                className="h-full bg-[#D94E28]"
                style={{ width: `${Math.round(clamp01(hud.bossHpRatio) * 100)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ── BOTTOM HUD ZONES (Lifted above touch controls when PAD active on mobile) ── */}
      <div
        className={`fixed inset-x-0 z-15 px-3 sm:px-5 flex items-end justify-between gap-3 pointer-events-none ${
          touchActive ? 'bottom-[150px] sm:bottom-4' : 'bottom-3 sm:bottom-5'
        }`}
        style={
          touchActive
            ? undefined
            : { paddingBottom: 'max(0.25rem, env(safe-area-inset-bottom))' }
        }
      >
        {/* BOTTOM-LEFT: Vitality Sockets + Twin-Blade Durability + Blade Arts + Railway Artillery [G] */}
        <div className="flex flex-col items-start gap-2 max-w-[54vw] sm:max-w-[390px]">
          {/* Vitality Sockets (always shown in combat or if damaged during survival) */}
          {(showCombatClusters || hpRatio < 0.99) && (
            <div
              data-testid="hud-vitality"
              className={`iron-plate rounded-[2px] px-2.5 py-1.5 flex items-center gap-1.5 ${
                lowHp ? 'border-[#A82A24]' : ''
              }`}
            >
              <div className="flex items-center gap-1">
                {vitalityStates.map((st, idx) => (
                  <VitalitySocketIcon key={idx} state={st} className="w-4 h-4 sm:w-5 sm:h-5" />
                ))}
              </div>
              <span className="ml-1 font-mono-num text-[11px] font-bold text-[#EDE2D0] w-[36px] text-right">
                {Math.ceil(hud.hp)}
              </span>
            </div>
          )}

          {/* Twin-Blade Durability & Spare Blades */}
          {hud.hasBlades && (
            <div
              data-testid="hud-blades"
              className={`iron-plate rounded-[2px] px-2.5 py-2 w-[184px] sm:w-[238px] ${
                lowBlade ? 'border-[#D94E28]' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <SnapBladeIcon className="w-4 h-4" />
                  <span className="text-[10px] font-bold tracking-[0.12em] uppercase text-[#C8D1D8]">
                    Snap-Blades
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {lowBlade && (
                    <span className="text-[9.5px] font-bold tracking-wider uppercase text-[#FFB85C] animate-low-warn">
                      [R] RELOAD
                    </span>
                  )}
                  <span className="font-mono-num text-[11px] font-bold text-[#EDE2D0]">
                    ×{hud.spareBlades}
                  </span>
                </div>
              </div>

              {/* Tempered Steel Edge Bar */}
              <div className="mt-1.5 h-2 w-full bg-[#0A0D11] border border-[#3B444E] rounded-[1px] overflow-hidden">
                <div
                  className="h-full transition-[width] duration-100"
                  style={{
                    width: `${bladePct}%`,
                    background: lowBlade
                      ? 'linear-gradient(90deg, #A82A24 0%, #D94E28 100%)'
                      : 'linear-gradient(90deg, #6D9BB5 0%, #C8D1D8 65%, #EDE2D0 100%)',
                  }}
                />
              </div>

              {/* Spare scabbard pips */}
              <div className="mt-1.5 flex items-center gap-1">
                {Array.from({ length: Math.max(1, Math.min(8, hud.maxSpareBlades)) }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-1 flex-1 rounded-[1px] ${
                      i < hud.spareBlades ? 'bg-[#C8D1D8]' : 'bg-[#262E38]'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Blade Arts [1][2][3] & Armored Railway Cannon Volley [G] (desktop / tablet) */}
          {hud.hasBlades && (
            <div className="hidden sm:flex items-center gap-2">
              {/* Railway Artillery / Overdrive Circular Brass Gauge [G] */}
              <button
                type="button"
                onClick={() => onVirtualAction('artillery')}
                disabled={!hud.artilleryReady && !hud.overdriveActive}
                title="Armored Railway Cannon Volley / Overdrive [G]"
                className={`pointer-events-auto relative w-[56px] h-[56px] rounded-[2px] flex items-center justify-center border transition-colors ${
                  hud.overdriveActive
                    ? 'bg-[#361A10] border-[#FFB85C] shadow-[0_0_18px_rgba(255,184,92,0.45)]'
                    : hud.artilleryReady
                      ? 'bg-[#2A1912] border-[#E89B3C] cursor-pointer shadow-[0_0_16px_rgba(232,155,60,0.4)]'
                      : 'bg-[#11151B]/90 border-[#3B444E] cursor-default'
                }`}
              >
                <svg viewBox="0 0 52 52" className="w-12 h-12 -rotate-90" aria-hidden="true">
                  <circle cx="26" cy="26" r="22" fill="none" stroke="#222933" strokeWidth="3.2" />
                  <circle
                    cx="26"
                    cy="26"
                    r="22"
                    fill="none"
                    stroke={hud.overdriveActive || hud.artilleryReady ? '#FFB85C' : '#B38A4C'}
                    strokeWidth="3.2"
                    strokeDasharray={artilleryCirc}
                    strokeDashoffset={artilleryOffset}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <RailwayCrestIcon className="w-4 h-4" />
                  <span className="font-mono-num text-[9px] font-bold text-[#EDE2D0]">
                    {hud.overdriveActive ? 'LIVE' : hud.artilleryReady ? '[G]' : `${Math.round(artilleryPct)}%`}
                  </span>
                </div>
              </button>

              {/* Blade Arts [1] / [2] / [3] */}
              <div className="flex items-center gap-1.5">
                {SPELL_CUT_CATALOG.map((art) => {
                  const unlocked = hud.unlockedSpells.includes(art.id);
                  const active = hud.activeSpell === art.id;
                  const onCooldown = hud.spellCooldown > 0.05;
                  const vAction: VirtualAction =
                    art.keyBind === '1' ? 'spell1' : art.keyBind === '2' ? 'spell2' : 'spell3';

                  return (
                    <button
                      key={art.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => onVirtualAction(vAction)}
                      title={`[${art.keyBind}] ${art.name} — ${art.shortTag}`}
                      className={`pointer-events-auto relative px-2 py-1.5 rounded-[2px] border flex items-center gap-1.5 transition-colors ${
                        !unlocked
                          ? 'bg-[#10141A]/75 border-[#2A313B] opacity-45 cursor-not-allowed'
                          : active
                            ? 'bg-[#25211B]/95 border-[#E89B3C] cursor-pointer'
                            : 'bg-[#151A21]/90 border-[#3B444E] hover:border-[#B38A4C] cursor-pointer'
                      }`}
                    >
                      <BladeArtIcon art={art.id} unlocked={unlocked} className="w-6 h-6" />
                      <div className="text-left leading-tight">
                        <div className="flex items-center gap-1">
                          <span className="font-mono-num text-[10px] font-bold text-[#E89B3C]">
                            [{art.keyBind}]
                          </span>
                          <span className="text-[10px] font-semibold text-[#EDE2D0] whitespace-nowrap">
                            {art.name.split(' ')[0]}
                          </span>
                        </div>
                        <div className="font-mono-num text-[9px] text-[#B3A797]">
                          {!unlocked
                            ? 'LOCKED'
                            : onCooldown && active
                              ? `${hud.spellCooldown.toFixed(1)}s`
                              : 'READY'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* BOTTOM-RIGHT: Diegetic Pressurized Gas Gauge + Airspeed Arc + Dual Hook [Q]/[E] LEDs */}
        {hud.hasGasRig && (
          <div className="flex items-end gap-2">
            {/* Airspeed Velocity, Altitude & Dual Hook Latch LEDs */}
            <div className="flex flex-col items-end gap-1.5">
              {/* Velocity & Altitude Plate */}
              <div
                data-testid="hud-velocity"
                className={`iron-plate rounded-[2px] px-2.5 py-1.5 flex items-baseline gap-2.5 ${
                  lethalSpeed ? 'border-[#E89B3C]' : ''
                }`}
              >
                <div className="flex items-baseline gap-1">
                  <span
                    className={`font-mono-num text-lg sm:text-2xl font-extrabold leading-none w-[44px] text-right ${
                      lethalSpeed ? 'text-[#FFB85C]' : 'text-[#EDE2D0]'
                    }`}
                  >
                    {Math.round(hud.speedMs)}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#B3A797]">
                    m/s
                  </span>
                </div>
                <span className="h-3.5 w-[1px] bg-[#3B444E]" aria-hidden="true" />
                <div className="flex items-baseline gap-1">
                  <span className="font-mono-num text-xs font-bold text-[#6D9BB5] w-[28px] text-right">
                    {Math.max(0, Math.round(hud.altitude))}
                  </span>
                  <span className="text-[9.5px] uppercase tracking-wider text-[#777B80]">ALT</span>
                </div>
                {hud.wallStanding && (
                  <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-[#2C2419] border border-[#E89B3C]/70 text-[#FFB85C] rounded-[2px]">
                    WALL
                  </span>
                )}
              </div>

              {/* Dual Grapple Hook Latch Status [Q] / [E] */}
              <div className="hidden sm:flex items-center gap-1.5">
                <div
                  className={`iron-plate rounded-[2px] px-2 py-1 flex items-center gap-1.5 ${
                    hud.leftHookActive ? 'border-[#E89B3C] bg-[#281F15]/95' : ''
                  }`}
                >
                  <GrappleHookIcon active={hud.leftHookActive} className="w-3.5 h-3.5" />
                  <span className="text-[10px] font-bold tracking-wider text-[#EDE2D0]">[Q] L</span>
                  <span
                    className={`w-2 h-2 rounded-full ${
                      hud.leftHookActive ? 'bg-[#FFB85C] shadow-[0_0_6px_#FFB85C]' : 'bg-[#3B444E]'
                    }`}
                  />
                </div>
                <div
                  className={`iron-plate rounded-[2px] px-2 py-1 flex items-center gap-1.5 ${
                    hud.rightHookActive ? 'border-[#E89B3C] bg-[#281F15]/95' : ''
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      hud.rightHookActive ? 'bg-[#FFB85C] shadow-[0_0_6px_#FFB85C]' : 'bg-[#3B444E]'
                    }`}
                  />
                  <span className="text-[10px] font-bold tracking-wider text-[#EDE2D0]">R [E]</span>
                  <GrappleHookIcon active={hud.rightHookActive} className="w-3.5 h-3.5" />
                </div>
              </div>
            </div>

            {/* Curved Gas Pressure Dial (desktop/tablet) + Compact Gas Bar (narrow mobile) */}
            <div data-testid="hud-gas-gauge" className="hidden sm:block">
              <GasPressureDial
                gasPct={gasPct}
                ghostPct={ghostGasPct}
                gasValue={hud.gas}
                lowGas={lowGas}
              />
            </div>

            <div className="sm:hidden iron-plate rounded-[2px] px-2.5 py-1.5 w-[108px]">
              <div className="flex items-center justify-between text-[10px]">
                <span className="flex items-center gap-1 text-[#6D9BB5] font-bold">
                  <GasTankIcon className="w-3.5 h-3.5" />
                  GAS
                </span>
                <span className={`font-mono-num font-bold ${lowGas ? 'text-[#FFB85C]' : 'text-[#EDE2D0]'}`}>
                  {Math.round(hud.gas)}
                </span>
              </div>
              <div className="mt-1 h-2 w-full bg-[#0A0D11] border border-[#3B444E] overflow-hidden">
                <div
                  className="h-full"
                  style={{
                    width: `${gasPct}%`,
                    backgroundColor: lowGas ? '#D94E28' : '#6D9BB5',
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── POINTER LOCK SUBTLE HINT (desktop non-touch only, bottom-center slim badge) ── */}
      {!touchActive && !hud.pointerLocked && showCombatClusters && (
        <div className="hidden sm:flex fixed bottom-3 left-1/2 -translate-x-1/2 z-15 pointer-events-none">
          <div className="px-3 py-1 iron-plate rounded-[2px] text-[10px] tracking-[0.12em] uppercase text-[#B3A797]">
            Click arena to lock aim · <span className="text-[#E89B3C]">P</span> Pause
          </div>
        </div>
      )}

      {/* ── RESPONSIVE TOUCH CONTROLS (coarse pointer or toggled PAD) ── */}
      {touchActive && (
        <TouchControls
          hasGasRig={hud.hasGasRig}
          hasBlades={hud.hasBlades}
          artilleryReady={hud.artilleryReady}
          nearSupply={hud.nearSupply}
          lowBlade={lowBlade}
          onVirtualMove={onVirtualMove}
          onVirtualHold={onVirtualHold}
          onVirtualAction={onVirtualAction}
        />
      )}
    </div>
  );
}
