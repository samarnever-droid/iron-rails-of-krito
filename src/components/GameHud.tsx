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
 * Sculpted Antique-Brass Analog Gas Pressure Dial + Central Airspeed + Flanking L/R Hook Medallions
 * Modeled directly on ui_concept_hud.png bottom-right hero gauge.
 */
function SculptedBrassPressureCluster({
  gasPct,
  ghostPct,
  gasValue,
  lowGas,
  speedMs,
  altitude,
  wallStanding,
  lethalSpeed,
  leftHookActive,
  rightHookActive,
}: {
  gasPct: number;
  ghostPct: number;
  gasValue: number;
  lowGas: boolean;
  speedMs: number;
  altitude: number;
  wallStanding: boolean;
  lethalSpeed: boolean;
  leftHookActive: boolean;
  rightHookActive: boolean;
}) {
  const cx = 74;
  const cy = 74;
  const radius = 50;
  const startAngle = 142; // bottom-left
  const sweepAngle = 256; // clockwise to bottom-right

  const polar = (deg: number, r = radius) => {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  };

  const arcPath = (startFrac: number, endFrac: number, r = radius) => {
    const f1 = clamp01(startFrac);
    const f2 = clamp01(endFrac);
    if (f2 - f1 <= 0.004) return '';
    const a1 = startAngle + sweepAngle * f1;
    const a2 = startAngle + sweepAngle * f2;
    const p1 = polar(a1, r);
    const p2 = polar(a2, r);
    const largeArc = a2 - a1 > 180 ? 1 : 0;
    return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  };

  const pct01 = clampPct(gasPct) / 100;
  const ghost01 = clampPct(ghostPct) / 100;
  const needleDeg = startAngle + sweepAngle * pct01;
  const needleTip = polar(needleDeg, radius - 9);
  const needleTail = polar(needleDeg + 180, 11);

  return (
    <div className="relative flex items-end select-none">
      {/* Left Grapple Hook Medallion [Q] */}
      <div
        className={`relative z-10 -mr-4 mb-1.5 flex flex-col items-center transition-transform ${
          leftHookActive ? 'scale-105' : ''
        }`}
      >
        <div
          className={`w-11 h-11 rounded-full flex items-center justify-center border-2 transition-all ${
            leftHookActive
              ? 'bg-[#2B2013] border-[#FFB85C] shadow-[0_0_16px_rgba(255,184,92,0.58)]'
              : 'bg-[#14181E]/95 border-[#C79A54]/70 shadow-[0_4px_12px_rgba(4,5,7,0.85)]'
          }`}
        >
          <GrappleHookIcon active={leftHookActive} className="w-5 h-5" />
        </div>
        <span
          className={`-mt-2 px-1.5 py-[1px] font-mono-num text-[9px] font-bold tracking-wider border rounded-[1px] ${
            leftHookActive
              ? 'bg-[#382512] border-[#FFB85C] text-[#FFF3D6]'
              : 'bg-[#11151B] border-[#C79A54]/60 text-[#EDE2D0]'
          }`}
        >
          L·Q
        </span>
      </div>

      {/* Main Antique-Brass Analog Pressure Dial */}
      <div
        data-testid="hud-gas-gauge"
        className="relative w-[134px] h-[134px] sm:w-[148px] sm:h-[148px] shrink-0"
        style={{ filter: 'drop-shadow(0 10px 24px rgba(4, 5, 7, 0.88))' }}
      >
        <svg viewBox="0 0 148 148" className="w-full h-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id="brassBezel" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#E3C27A" />
              <stop offset="48%" stopColor="#C79A54" />
              <stop offset="100%" stopColor="#6D5028" />
            </linearGradient>
            <radialGradient id="dialFace" cx="50%" cy="46%" r="54%">
              <stop offset="0%" stopColor="#1D2228" />
              <stop offset="72%" stopColor="#10141A" />
              <stop offset="100%" stopColor="#090B0E" />
            </radialGradient>
            <linearGradient id="steamArcGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#B83324" />
              <stop offset="35%" stopColor="#E89B3C" />
              <stop offset="70%" stopColor="#6D9BB5" />
              <stop offset="100%" stopColor="#9FD0E6" />
            </linearGradient>
          </defs>

          {/* Upper-right Steam Vent Pipe Shoulder Detail */}
          <path
            d="M114 34 L126 22 L133 29 L121 41 Z"
            fill="#8A6936"
            stroke="#0B0D10"
            strokeWidth="1.4"
          />
          <circle cx="131" cy="24" r="3.5" fill="#C79A54" stroke="#0B0D10" strokeWidth="1.2" />

          {/* Outer Tarnished Brass Housing Ring */}
          <circle cx={cx} cy={cy} r="64" fill="url(#dialFace)" stroke="url(#brassBezel)" strokeWidth="5.2" />
          <circle cx={cx} cy={cy} r="58" fill="none" stroke="#8A6936" strokeWidth="1.3" strokeOpacity="0.8" />
          <circle
            cx={cx}
            cy={cy}
            r="41"
            fill="none"
            stroke={lowGas ? '#B83324' : '#C79A54'}
            strokeOpacity={lowGas ? 0.65 : 0.28}
            strokeWidth="1"
          />

          {/* 6 Brass Bezel Rivets */}
          {[30, 90, 150, 210, 270, 330].map((deg) => {
            const p = polar(deg, 61);
            return <circle key={deg} cx={p.x} cy={p.y} r="1.9" fill="#E3C27A" stroke="#14181E" strokeWidth="0.8" />;
          })}

          {/* Recessed Arc Track */}
          <path d={arcPath(0, 1)} fill="none" stroke="#1D232C" strokeWidth="8.5" strokeLinecap="butt" />

          {/* Ghost Burn Trail */}
          {ghost01 > pct01 + 0.01 && (
            <path
              d={arcPath(0, ghost01)}
              fill="none"
              stroke="#EDE2D0"
              strokeOpacity="0.28"
              strokeWidth="8.5"
              strokeLinecap="butt"
            />
          )}

          {/* Active Multi-Zone Gas Pressure Arc (Crimson -> Amber -> Steam Cyan) */}
          {pct01 > 0.005 && (
            <path
              d={arcPath(0, pct01)}
              fill="none"
              stroke={lowGas ? '#D94E28' : 'url(#steamArcGrad)'}
              strokeWidth="8.5"
              strokeLinecap="butt"
            />
          )}

          {/* Graduated Dial Ticks */}
          {[0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1].map((t, i) => {
            const deg = startAngle + sweepAngle * t;
            const major = i % 2 === 0;
            const inner = polar(deg, radius - (major ? 10 : 7));
            const outer = polar(deg, radius - 3);
            return (
              <line
                key={t}
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                stroke={t <= 0.25 ? '#D94E28' : '#E3C27A'}
                strokeWidth={major ? '1.6' : '1'}
                strokeOpacity={major ? '0.88' : '0.48'}
              />
            );
          })}

          {/* Physical Rotating Brass Pressure Needle */}
          <line
            x1={needleTail.x}
            y1={needleTail.y}
            x2={needleTip.x}
            y2={needleTip.y}
            stroke={lowGas ? '#FFB85C' : '#E3C27A'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx={cx} cy={cy} r="5.2" fill="#C79A54" stroke="#0B0D10" strokeWidth="1.6" />
          <circle cx={cx} cy={cy} r="2" fill="#EDE2D0" />
        </svg>

        {/* Central Airspeed + Altitude + Gas Bar Readout */}
        <div
          data-testid="hud-velocity"
          className="absolute inset-x-0 bottom-[16px] flex flex-col items-center pointer-events-none"
        >
          <div className="flex items-baseline gap-0.5 leading-none">
            <span
              className={`font-mono-num text-[22px] sm:text-[25px] font-extrabold hud-text-shadow ${
                lethalSpeed ? 'text-[#FFB85C]' : 'text-[#EDE2D0]'
              }`}
            >
              {Math.round(speedMs)}
            </span>
            <span className="text-[9px] font-bold tracking-[0.14em] uppercase text-[#BFB2A0]">
              M/S
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[9px] font-mono-num">
            <span className="text-[#9FD0E6]">{Math.max(0, Math.round(altitude))}m</span>
            <span className="text-[#7C8086]">·</span>
            <span className={lowGas ? 'text-[#FFB85C] font-bold animate-low-warn' : 'text-[#E3C27A]'}>
              {Math.round(gasValue)} BAR
            </span>
          </div>
          {wallStanding && (
            <span className="mt-0.5 px-1.5 py-[1px] text-[8px] font-bold uppercase tracking-wider bg-[#2C2419] border border-[#E3C27A]/70 text-[#FFB85C]">
              WALL
            </span>
          )}
        </div>
      </div>

      {/* Right Grapple Hook Medallion [E] */}
      <div
        className={`relative z-10 -ml-4 mb-1.5 flex flex-col items-center transition-transform ${
          rightHookActive ? 'scale-105' : ''
        }`}
      >
        <div
          className={`w-11 h-11 rounded-full flex items-center justify-center border-2 transition-all ${
            rightHookActive
              ? 'bg-[#2B2013] border-[#FFB85C] shadow-[0_0_16px_rgba(255,184,92,0.58)]'
              : 'bg-[#14181E]/95 border-[#C79A54]/70 shadow-[0_4px_12px_rgba(4,5,7,0.85)]'
          }`}
        >
          <GrappleHookIcon active={rightHookActive} className="w-5 h-5" />
        </div>
        <span
          className={`-mt-2 px-1.5 py-[1px] font-mono-num text-[9px] font-bold tracking-wider border rounded-[1px] ${
            rightHookActive
              ? 'bg-[#382512] border-[#FFB85C] text-[#FFF3D6]'
              : 'bg-[#11151B] border-[#C79A54]/60 text-[#EDE2D0]'
          }`}
        >
          R·E
        </span>
      </div>
    </div>
  );
}

/**
 * Spearpoint Riveted Boss Health Bar (modeled on ui_concept_hud.png top-center).
 */
function SpearpointBossBar({
  name,
  hpRatio,
  compact = false,
}: {
  name: string;
  hpRatio: number;
  compact?: boolean;
}) {
  const pct = Math.round(clamp01(hpRatio) * 100);
  return (
    <div data-testid="boss-health-bar" className="w-full flex flex-col items-center select-none">
      {/* Beveled Trapezoidal Nameplate Crest */}
      <div
        className="relative z-10 -mb-[1px] px-5 py-1 bg-gradient-to-b from-[#232931] to-[#13171D] border border-[#C79A54]/75 flex items-center gap-2.5 shadow-[0_4px_14px_rgba(4,5,7,0.85)]"
        style={{
          clipPath: 'polygon(10px 0, calc(100% - 10px) 0, 100% 100%, 0 100%)',
        }}
      >
        <span className={`font-display font-bold uppercase tracking-[0.14em] text-[#EDE2D0] truncate ${compact ? 'text-[10.5px]' : 'text-xs'}`}>
          {name}
        </span>
        <span className="font-mono-num text-[10.5px] font-bold text-[#E3C27A]">{pct}%</span>
      </div>

      {/* Forged Iron Channel with Pointed Spearhead Finials */}
      <div className="w-full flex items-center">
        <svg viewBox="0 0 28 20" className="w-6 h-4.5 shrink-0 -mr-1 z-10" aria-hidden="true">
          <polygon points="0,10 15,2 26,10 15,18" fill="#2A313B" stroke="#C79A54" strokeWidth="1.4" />
          <polygon points="6,10 15,5 20,10 15,15" fill="#C8D1D8" />
        </svg>

        <div className="flex-1 flex flex-col gap-[2px] p-[2px] bg-[#0B0D10]/94 border-y border-[#C79A54]/70 shadow-[0_6px_18px_rgba(4,5,7,0.88)]">
          {/* Primary Crimson Health */}
          <div className={`${compact ? 'h-2' : 'h-2.5'} w-full bg-[#151920] overflow-hidden`}>
            <div
              className="h-full transition-[width] duration-120"
              style={{
                width: `${pct}%`,
                background:
                  hpRatio < 0.3
                    ? 'linear-gradient(90deg, #8E2420 0%, #D94E28 60%, #FFB85C 100%)'
                    : 'linear-gradient(90deg, #6B1714 0%, #A82A24 55%, #D94E28 100%)',
              }}
            />
          </div>
          {/* Lower Stagger / Armor Filament */}
          <div className="h-[3px] w-full bg-[#11151B] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#8A6936] via-[#E89B3C] to-[#FFB85C] transition-[width] duration-200"
              style={{ width: `${Math.min(100, Math.round(pct * 0.92 + 8))}%` }}
            />
          </div>
        </div>

        <svg viewBox="0 0 28 20" className="w-6 h-4.5 shrink-0 -ml-1 z-10" aria-hidden="true">
          <polygon points="28,10 13,2 2,10 13,18" fill="#2A313B" stroke="#C79A54" strokeWidth="1.4" />
          <polygon points="22,10 13,5 8,10 13,15" fill="#C8D1D8" />
        </svg>
      </div>
    </div>
  );
}

/**
 * Circular Riveted-Brass Tactical Radar (no heavy square box behind it).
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
  const size = compact ? 72 : 90;
  const half = size / 2;
  const maxBlipR = half - 8;

  return (
    <div
      aria-label="Tactical radar"
      className="relative rounded-full bg-[#0B0D10]/82 border-[1.5px] border-[#C79A54]/65 shadow-[0_6px_20px_rgba(4,5,7,0.82)] shrink-0"
      style={{ width: size, height: size }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full" aria-hidden="true">
        <circle cx={half} cy={half} r={half - 4} fill="none" stroke="#353C45" strokeWidth="1" />
        <circle
          cx={half}
          cy={half}
          r={(half - 4) * 0.55}
          fill="none"
          stroke="#C79A54"
          strokeOpacity="0.28"
          strokeWidth="0.8"
          strokeDasharray="3 3"
        />
        <line x1={half} y1={5} x2={half} y2={size - 5} stroke="#353C45" strokeOpacity="0.5" strokeWidth="0.8" />
        <line x1={5} y1={half} x2={size - 5} y2={half} stroke="#353C45" strokeOpacity="0.5" strokeWidth="0.8" />

        {/* Player heading cone */}
        <path
          d={`M ${half} ${half} L ${half - 13} ${half - 22} A 26 26 0 0 1 ${half + 13} ${half - 22} Z`}
          fill="#6D9BB5"
          fillOpacity="0.16"
        />

        {/* Relics */}
        {relicRadar.map((r, idx) => {
          const bx = half + Math.max(-1, Math.min(1, r.dx)) * maxBlipR;
          const by = half + Math.max(-1, Math.min(1, r.dz)) * maxBlipR;
          return <circle key={`rel-${idx}`} cx={bx} cy={by} r="2.2" fill="#E3C27A" />;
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
          return (
            <circle key={`tit-${idx}`} cx={bx} cy={by} r="3.1" fill="#A82A24" stroke="#FFB85C" strokeWidth="0.7" />
          );
        })}

        <polygon
          points={`${half},${half - 4.5} ${half + 3.4},${half + 3.5} ${half},${half + 1.5} ${half - 3.4},${half + 3.5}`}
          fill="#EDE2D0"
        />
      </svg>
      <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 px-1 bg-[#0B0D10] text-[8px] font-display font-bold tracking-widest text-[#E3C27A]">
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

  const isBeatActive = Boolean(hud.qte?.active);
  const showRadar =
    !hud.isStoryScene && (hud.titanRadar.length > 0 || hud.relicRadar.length > 0 || hud.hasGasRig);
  const showTopRightTelemetry =
    !hud.isStoryScene &&
    hud.phase !== 'cutscene' &&
    (hud.hasGasRig || hud.hasBlades || hud.totalTargets > 0 || hud.score > 0 || hud.titanRadar.length > 0);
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

      {/* Refined outer-rim high-speed wind streaks */}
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
                  : 'border-[#9FD0E6]/85 bg-[#0B0D10]/65'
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
                  : 'border-[#9FD0E6]/85 bg-[#0B0D10]/65'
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
              <circle
                cx="18"
                cy="18"
                r="13"
                fill="none"
                stroke={hud.grappleLock.inRange ? '#E3C27A' : '#7C8086'}
                strokeOpacity="0.6"
                strokeWidth="1.2"
              />
              <path
                d="M18 2 V8 M18 28 V34 M2 18 H8 M28 18 H34"
                stroke={hud.grappleLock.inRange ? '#FFB85C' : '#7C8086'}
                strokeWidth="1.8"
              />
              <circle
                cx="18"
                cy="18"
                r="2.4"
                fill={hud.grappleLock.inRange ? '#FFB85C' : '#7C8086'}
              />
            </svg>
            <span
              className={`font-mono-num text-[9px] font-bold hud-text-shadow ${
                hud.grappleLock.inRange ? 'text-[#FFB85C]' : 'text-[#7C8086]'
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
                    <circle
                      cx="46"
                      cy="46"
                      r="17"
                      fill={isPerfect ? 'rgba(255,184,92,0.18)' : 'rgba(11,13,16,0.22)'}
                      stroke={ringColor}
                      strokeWidth={isPerfect ? '2.6' : '1.8'}
                    />
                    <circle
                      cx="46"
                      cy="46"
                      r={shrinkRadius}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth={isPerfect ? '3' : '2'}
                      strokeDasharray={isPerfect ? undefined : '7 4'}
                    />
                    <path
                      d="M46 18 V26 M46 66 V74 M18 46 H26 M66 46 H74"
                      stroke={ringColor}
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                  <div className="-mt-2 px-2 py-0.5 bg-[#0B0D10]/85 border border-[#C79A54]/75 flex items-center gap-1.5">
                    <span
                      className="text-[9.5px] font-display font-bold uppercase tracking-[0.12em]"
                      style={{ color: ringColor }}
                    >
                      {isPerfect
                        ? 'SEVER NOW [LMB]'
                        : ring?.isFlank
                          ? 'FLANK NAPE'
                          : hud.napeTarget.label || 'NAPE LOCK'}
                    </span>
                    <span className="font-mono-num text-[9.5px] text-[#BFB2A0]">
                      {Math.round(hud.napeTarget.distance)}m
                    </span>
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {/* Center Subtle Crosshair Dot */}
        {showCombatClusters && (
          <div
            aria-hidden="true"
            className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          >
            <div className="w-1.5 h-1.5 rounded-full bg-[#EDE2D0]/75 shadow-[0_0_4px_#07090C]" />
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
                  ? '#9FD0E6'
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

      {/* ── TOP HUD ZONE (Floating Compass & Objective Top-Left · Spearpoint Boss Bar Top-Center · Etched Controls/Radar Top-Right) ── */}
      <div className="fixed inset-x-0 top-0 z-15 safe-inset-hud flex items-start justify-between gap-2 pointer-events-none">
        {/* TOP-LEFT: Borderless Minimal Compass Ribbon & Floating Objective Strip (hidden in cutscenes/dialogue) */}
        <div
          className={`pointer-events-auto flex flex-col gap-1.5 max-w-[225px] sm:max-w-[310px] min-w-0 transition-opacity duration-200 ${
            isBeatActive ? 'opacity-55' : 'opacity-100'
          }`}
        >
          {hud.phase !== 'cutscene' && !hud.dialogue?.active && (
            <div className="objective-inkwash pr-6 pb-3 pt-0.5 pl-0.5">
              {/* Row 1: Ultra-Minimal Compass Ribbon (hidden on narrow mobile & during QTE beats) */}
              {!isBeatActive && (
                <div className="hidden sm:flex items-center gap-2 mb-1.5 text-[10px] font-display tracking-[0.22em] text-[#BFB2A0] hud-text-shadow">
                  <span className="w-4 h-[1px] bg-gradient-to-r from-transparent to-[#C79A54]/70" aria-hidden="true" />
                  <span>N</span>
                  <span className="text-[#C79A54]">·</span>
                  <span className="text-[#E3C27A] font-bold">NE</span>
                  <span className="text-[#C79A54]">·</span>
                  <span>E</span>
                  <span className="w-8 h-[1px] bg-gradient-to-r from-[#C79A54]/70 to-transparent" aria-hidden="true" />
                </div>
              )}

              {/* Row 2: Brass Diamond + Objective Headline */}
              <div className="flex items-start gap-2">
                <span
                  aria-hidden="true"
                  className="mt-1 w-2.5 h-2.5 rotate-45 border border-[#E3C27A] bg-[#1D2228] flex items-center justify-center shrink-0 shadow-[0_0_8px_rgba(227,194,122,0.45)]"
                >
                  <span className="w-1 h-1 bg-[#E3C27A]" />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[9.5px] font-display font-bold tracking-[0.16em] uppercase text-[#E3C27A] truncate hud-text-shadow">
                      {hud.chapterTitle}
                    </span>
                    {!isBeatActive && hud.objectiveSteps.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setStepsExpanded((prev) => !prev)}
                        className="text-[10px] font-semibold text-[#BFB2A0] hover:text-[#EDE2D0] px-1 cursor-pointer shrink-0 bg-transparent border-0"
                        aria-expanded={stepsExpanded}
                        aria-label="Toggle objective steps"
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

                  {!isBeatActive && hud.subObjectiveText && (
                    <div className="mt-0.5 text-[11px] text-[#BFB2A0] leading-tight hud-text-shadow">
                      {hud.subObjectiveText}
                    </div>
                  )}

                  {/* Collapsible Mission Steps (auto-collapsed during top-center QTE beats to avoid clutter) */}
                  {!isBeatActive && stepsExpanded && hud.objectiveSteps.length > 0 && (
                    <ul className="mt-2 pt-1.5 border-t border-[#C79A54]/25 flex flex-col gap-1">
                      {hud.objectiveSteps.map((step) => (
                        <li
                          key={step.id}
                          className={`flex items-center justify-between gap-2 text-[11px] leading-tight hud-text-shadow ${
                            step.completed ? 'text-[#7C8086] line-through' : 'text-[#EDE2D0]'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-2 h-2 rotate-45 border shrink-0 ${
                                step.completed
                                  ? 'bg-[#C79A54] border-[#E3C27A]'
                                  : 'border-[#C79A54]/65 bg-transparent'
                              }`}
                            />
                            <span className="truncate">{step.label}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            {step.progressText && (
                              <span className="font-mono-num text-[10px] text-[#E89B3C]">
                                {step.progressText}
                              </span>
                            )}
                            {step.keyHint && !step.completed && (
                              <span className="keycap-brass text-[9px] h-[17px] min-w-[18px] px-1">
                                {step.keyHint}
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Hidden Knife Story Indicator (sleek etched brass ribbon, no bulky box) */}
          {hud.hasHiddenKnife && !hud.hasBlades && hud.phase !== 'cutscene' && !hud.dialogue?.active && (
            <div className="inline-flex items-center gap-1.5 self-start pl-1 pr-3 py-0.5 border-l-2 border-[#E3C27A] bg-gradient-to-r from-[#0B0D10]/75 to-transparent">
              <KnifeEmblemIcon className="w-3.5 h-3.5" />
              <span className="font-display text-[10px] font-semibold tracking-[0.14em] uppercase text-[#E3C27A] hud-text-shadow">
                Knife Concealed
              </span>
            </div>
          )}
        </div>

        {/* TOP-CENTER: Spearpoint Boss Bar OR Scene Banner + Combat Callout (hidden when QTE filament occupies top-center) */}
        <div className="hidden md:flex flex-col items-center gap-1.5 max-w-[440px] flex-1 mx-2 pointer-events-none">
          {hud.bossHpRatio !== null && hud.bossName ? (
            <SpearpointBossBar name={hud.bossName} hpRatio={hud.bossHpRatio} />
          ) : !isBeatActive && hud.sceneBanner ? (
            <div
              data-testid="scene-banner"
              className="animate-banner-in px-5 py-1 flex flex-col items-center"
            >
              <span className="font-display text-[11px] font-bold uppercase tracking-[0.22em] text-[#EDE2D0] hud-text-shadow">
                {hud.sceneBanner}
              </span>
              <span className="mt-1 w-40 brass-hairline h-[1px]" aria-hidden="true" />
            </div>
          ) : null}

          {/* Transient Combat Callout */}
          {hud.callout && (
            <div
              key={hud.callout.id}
              data-testid="hud-callout"
              className="animate-banner-in px-4 py-1 dossier-card"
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
            <div className="px-3 py-1 dossier-card border-[#E3C27A]/75 flex items-center gap-2">
              <span className="keycap-brass text-[10px] border-[#E3C27A]">R</span>
              <span className="font-display text-[10.5px] font-semibold tracking-[0.12em] uppercase text-[#FFB85C]">
                Resupply Gas & Blades
              </span>
            </div>
          )}
        </div>

        {/* TOP-RIGHT: Notched Etched Utility Icons + Floating Score/Radar (NEVER shown with empty/stray pills!) */}
        <div className="pointer-events-auto flex flex-col items-end gap-2 shrink-0">
          {/* Action icon bar */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title={muted ? 'Unmute [M]' : 'Mute [M]'}
              className="forged-ghost-brass w-8 h-8 sm:w-9 sm:h-9 p-0"
            >
              <MuteIcon muted={muted} className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (onToggleTouchControls) onToggleTouchControls();
                else setLocalTouchMode((prev) => !prev);
              }}
              aria-label="Toggle touch pad controls"
              title="Toggle Touch Pad"
              className={`forged-ghost-brass h-8 sm:h-9 px-2 text-[10px] font-bold tracking-wider uppercase ${
                touchActive ? 'border-[#E3C27A] text-[#FFB85C]' : 'text-[#BFB2A0]'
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
              className="forged-ghost-brass w-8 h-8 sm:w-9 sm:h-9 p-0"
            >
              <RestartIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="hud-pause-btn"
              onClick={onPause}
              aria-label="Pause game"
              title="Pause [P / Esc]"
              className="forged-ghost-brass w-8 h-8 sm:w-9 sm:h-9 p-0 border-[#C79A54]/75"
            >
              <PauseIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Score, Kills, Wave, Timer + Circular Radar (strictly combat/frontier only — zero stray pills in Act I narrative!) */}
          {showTopRightTelemetry && (
            <div className="topright-inkwash pl-6 pb-3 pt-0.5 flex items-start gap-2.5">
              <div className="text-right pt-0.5">
                <div className="font-mono-num text-sm sm:text-base font-extrabold text-[#EDE2D0] leading-none hud-text-shadow">
                  {hud.score.toLocaleString()}
                </div>
                <div className="mt-1 flex items-center justify-end gap-2 text-[10px] font-mono-num text-[#BFB2A0] hud-text-shadow">
                  <span>{formatClock(hud.elapsedSeconds)}</span>
                  {hud.totalTargets > 0 && (
                    <span className="text-[#E89B3C] font-bold">
                      {hud.kills}/{hud.totalTargets}
                    </span>
                  )}
                  {hud.waveNumber > 0 && (
                    <span className="text-[#9FD0E6]">W{hud.waveNumber}</span>
                  )}
                </div>

                {hud.combo > 1 && (
                  <div className="mt-1 pt-1 border-t border-[#C79A54]/30">
                    <div className="font-mono-num text-[10.5px] font-extrabold text-[#FFB85C] hud-text-shadow">
                      {hud.combo}x CHAIN
                    </div>
                    <div className="mt-0.5 h-[3px] w-full bg-[#0B0D10]/85 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#C84D24] to-[#FFB85C]"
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

      {/* Mobile Spearpoint Boss Bar (compact strip cleanly below top header on <md screens) */}
      {hud.bossHpRatio !== null && hud.bossName && (
        <div className="md:hidden fixed top-[74px] inset-x-3 z-15 pointer-events-none">
          <SpearpointBossBar name={hud.bossName} hpRatio={hud.bossHpRatio} compact />
        </div>
      )}

      {/* ── BOTTOM HUD ZONES (Lifted above touch controls when PAD active on mobile) ── */}
      <div
        className={`fixed inset-x-0 z-15 px-3 sm:px-6 flex items-end justify-between gap-3 pointer-events-none ${
          touchActive ? 'bottom-[152px] sm:bottom-4' : 'bottom-3 sm:bottom-5'
        }`}
        style={
          touchActive
            ? undefined
            : { paddingBottom: 'max(0.25rem, env(safe-area-inset-bottom))' }
        }
      >
        {/* BOTTOM-LEFT: Diamond Vitality Crest + Angled Forged Snap-Blade Rack + Circular Blade Art Medallions */}
        <div className="flex flex-col items-start gap-2.5 max-w-[58vw] sm:max-w-[420px]">
          {/* Diamond Vitality Crest + Angled Health Rail (ui_concept_hud.png bottom-left) */}
          {(showCombatClusters || hpRatio < 0.99) && (
            <div data-testid="hud-vitality" className="flex items-center gap-2">
              {/* Beveled Brass Diamond Crest */}
              <div
                className={`relative w-10 h-10 sm:w-11 sm:h-11 rotate-45 border-2 flex items-center justify-center shrink-0 shadow-[0_4px_14px_rgba(4,5,7,0.85)] ${
                  lowHp
                    ? 'bg-[#381010] border-[#FFB85C] animate-low-warn'
                    : 'bg-gradient-to-br from-[#2B1514] to-[#120B0C] border-[#C79A54]'
                }`}
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5 -rotate-45" aria-hidden="true">
                  <path
                    d="M12 20.5 C12 20.5 4.5 15.2 4.5 9.4 C4.5 6.8 6.5 4.8 9 4.8 C10.6 4.8 11.6 5.6 12 6.6 C12.4 5.6 13.4 4.8 15 4.8 C17.5 4.8 19.5 6.8 19.5 9.4 C19.5 15.2 12 20.5 12 20.5 Z"
                    fill="#A82A24"
                    stroke="#E3C27A"
                    strokeWidth="1.2"
                  />
                </svg>
              </div>

              <div className="flex flex-col gap-1 -ml-1">
                {/* Angled Crimson Health Bar */}
                <div className="flex items-center gap-2">
                  <div className="w-[126px] sm:w-[172px] h-3 bg-[#0B0D10]/90 border border-[#C79A54]/65 snap-blade-clip p-[1.5px] shadow-[0_3px_10px_rgba(4,5,7,0.85)]">
                    <div
                      className="h-full snap-blade-clip transition-[width] duration-120"
                      style={{
                        width: `${Math.round(hpRatio * 100)}%`,
                        background: lowHp
                          ? 'linear-gradient(90deg, #7A1412 0%, #D94E28 100%)'
                          : 'linear-gradient(90deg, #8E2420 0%, #C84D24 68%, #E89B3C 100%)',
                      }}
                    />
                  </div>
                  <span className="font-mono-num text-xs font-extrabold text-[#EDE2D0] hud-text-shadow">
                    {Math.ceil(hud.hp)}
                  </span>
                </div>

                {/* 5 Vitality Diamond Pips */}
                <div className="flex items-center gap-1 pl-1">
                  {vitalityStates.map((st, idx) => (
                    <VitalitySocketIcon key={idx} state={st} className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Compact Mobile Gas Bar (aligned cleanly above touch stick on <sm screens) */}
          {hud.hasGasRig && (
            <div className="sm:hidden flex flex-col gap-1 w-[178px] pl-1">
              <div className="flex items-center justify-between text-[10px] hud-text-shadow">
                <span className="flex items-center gap-1 text-[#9FD0E6] font-display font-bold tracking-wider">
                  <GasTankIcon className="w-3.5 h-3.5" />
                  GAS RIG
                </span>
                <span className={`font-mono-num font-bold ${lowGas ? 'text-[#FFB85C]' : 'text-[#EDE2D0]'}`}>
                  {Math.round(hud.gas)} BAR
                </span>
              </div>
              <div className="h-2 w-full bg-[#0B0D10]/90 border border-[#C79A54]/60 snap-blade-clip overflow-hidden">
                <div
                  className="h-full snap-blade-clip"
                  style={{
                    width: `${gasPct}%`,
                    backgroundColor: lowGas ? '#D94E28' : '#6D9BB5',
                  }}
                />
              </div>
            </div>
          )}

          {/* Angled Forged-Steel Snap-Blade Rack (ZERO bulky opaque box!) */}
          {hud.hasBlades && (
            <div data-testid="hud-blades" className="flex flex-col gap-1.5 pl-1 w-[184px] sm:w-[244px]">
              <div className="flex items-center justify-between gap-2 hud-text-shadow">
                <div className="flex items-center gap-1.5">
                  <SnapBladeIcon className="w-4 h-4" />
                  <span className="font-display text-[10px] font-bold tracking-[0.16em] uppercase text-[#C8D1D8]">
                    Snap-Blades
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {lowBlade && (
                    <span className="text-[9.5px] font-bold tracking-wider uppercase text-[#FFB85C] animate-low-warn">
                      [R] RELOAD
                    </span>
                  )}
                  <span className="font-mono-num text-xs font-extrabold text-[#EDE2D0]">
                    ×{hud.spareBlades}
                  </span>
                </div>
              </div>

              {/* Angled Brushed Steel Primary Blade */}
              <div className="h-2.5 w-full bg-[#0B0D10]/90 border border-[#C79A54]/55 snap-blade-clip p-[1px] shadow-[0_3px_10px_rgba(4,5,7,0.8)]">
                <div
                  className="h-full snap-blade-clip transition-[width] duration-100"
                  style={{
                    width: `${bladePct}%`,
                    background: lowBlade
                      ? 'linear-gradient(90deg, #8E2420 0%, #D94E28 100%)'
                      : 'linear-gradient(90deg, #6D9BB5 0%, #C8D1D8 65%, #EDE2D0 100%)',
                  }}
                />
              </div>

              {/* Spare Scabbard Forged Steel Segments */}
              <div className="flex items-center gap-1">
                {Array.from({ length: Math.max(1, Math.min(8, hud.maxSpareBlades)) }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-1.5 flex-1 snap-blade-clip border ${
                      i < hud.spareBlades
                        ? 'bg-gradient-to-r from-[#9FB0BE] to-[#EDE2D0] border-[#C79A54]/45'
                        : 'bg-[#14181E]/75 border-[#353C45]/50'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Circular Weathered-Iron & Brass Ability Medallions: [G] Cannon + [1][2][3] Blade Arts */}
          {hud.hasBlades && (
            <div className="hidden sm:flex items-center gap-2.5 pt-0.5 pl-1">
              {/* [G] Armored Railway Cannon / Overdrive Circular Brass Gauge */}
              <button
                type="button"
                onClick={() => onVirtualAction('artillery')}
                disabled={!hud.artilleryReady && !hud.overdriveActive}
                title="Armored Railway Cannon Volley / Overdrive [G]"
                className={`pointer-events-auto relative w-[52px] h-[52px] rounded-full flex items-center justify-center border-2 transition-all ${
                  hud.overdriveActive
                    ? 'bg-[#361A10] border-[#FFB85C] shadow-[0_0_18px_rgba(255,184,92,0.5)]'
                    : hud.artilleryReady
                      ? 'bg-[#2A1912] border-[#E3C27A] cursor-pointer shadow-[0_0_16px_rgba(232,155,60,0.45)]'
                      : 'bg-[#11151B]/92 border-[#C79A54]/45 cursor-default'
                }`}
              >
                <svg viewBox="0 0 52 52" className="w-12 h-12 -rotate-90" aria-hidden="true">
                  <circle cx="26" cy="26" r="22" fill="none" stroke="#222933" strokeWidth="3" />
                  <circle
                    cx="26"
                    cy="26"
                    r="22"
                    fill="none"
                    stroke={hud.overdriveActive || hud.artilleryReady ? '#FFB85C' : '#C79A54'}
                    strokeWidth="3"
                    strokeDasharray={artilleryCirc}
                    strokeDashoffset={artilleryOffset}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <RailwayCrestIcon className="w-4 h-4" />
                  <span className="font-mono-num text-[8.5px] font-bold text-[#EDE2D0]">
                    {hud.overdriveActive ? 'LIVE' : hud.artilleryReady ? 'G' : `${Math.round(artilleryPct)}%`}
                  </span>
                </div>
              </button>

              {/* Blade Arts [1] / [2] / [3] Circular Medallions */}
              <div className="flex items-center gap-2">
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
                      className={`pointer-events-auto relative flex flex-col items-center bg-transparent border-0 p-0 transition-transform ${
                        !unlocked
                          ? 'opacity-45 cursor-not-allowed'
                          : active
                            ? 'scale-105 cursor-pointer'
                            : 'hover:scale-105 cursor-pointer'
                      }`}
                    >
                      <div
                        className={`relative w-11 h-11 rounded-full flex items-center justify-center border-2 transition-colors ${
                          !unlocked
                            ? 'bg-[#10141A]/90 border-[#353C45]'
                            : active
                              ? 'bg-[#261E14] border-[#E3C27A] shadow-[0_0_14px_rgba(232,155,60,0.42)]'
                              : 'bg-[#14181E]/92 border-[#C79A54]/65 hover:border-[#E3C27A]'
                        }`}
                      >
                        <BladeArtIcon art={art.id} unlocked={unlocked} className="w-8 h-8" />
                        {onCooldown && active && unlocked && (
                          <span className="absolute inset-0 rounded-full bg-[#0B0D10]/75 flex items-center justify-center font-mono-num text-[10px] font-bold text-[#FFB85C]">
                            {hud.spellCooldown.toFixed(0)}s
                          </span>
                        )}
                      </div>
                      <span className="-mt-2 px-1.5 py-[1px] font-mono-num text-[9px] font-bold bg-[#11151B] border border-[#C79A54]/70 text-[#E3C27A] rounded-[1px]">
                        {art.keyBind}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* BOTTOM-RIGHT: Sculpted Antique-Brass Pressure Dial + Airspeed + L/R Grapple Medallions (desktop/tablet) */}
        {hud.hasGasRig && (
          <div className="hidden sm:block pointer-events-auto">
            <SculptedBrassPressureCluster
              gasPct={gasPct}
              ghostPct={ghostGasPct}
              gasValue={hud.gas}
              lowGas={lowGas}
              speedMs={hud.speedMs}
              altitude={hud.altitude}
              wallStanding={hud.wallStanding}
              lethalSpeed={lethalSpeed}
              leftHookActive={hud.leftHookActive}
              rightHookActive={hud.rightHookActive}
            />
          </div>
        )}
      </div>

      {/* ── POINTER LOCK WHISPER-QUIET HINT (desktop non-touch only, NO bulky box) ── */}
      {!touchActive && !hud.pointerLocked && showCombatClusters && (
        <div className="hidden sm:flex fixed bottom-3 left-1/2 -translate-x-1/2 z-15 pointer-events-none">
          <div className="text-[10px] font-display tracking-[0.18em] uppercase text-[#EDE2D0]/75 hud-text-shadow">
            Click arena to lock aim <span className="text-[#C79A54] mx-1">◆</span>{' '}
            <span className="text-[#E3C27A]">[P]</span> Pause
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
