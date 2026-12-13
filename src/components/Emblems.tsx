import React from 'react';
import type { SpellCutId } from '../game/types';

/**
 * Sculpted Iron & Tarnished Brass Title Lockup for IRON RAILS OF KRITO — Ashen Vow: Act I.
 * Non-italic engraved industrial display typography designed to sit cleanly in upper-left storm sky.
 */
export function IronRailsLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3 sm:gap-3.5 select-none">
      {/* Riveted Iron Railway & Crossed Snap-Blades Crest */}
      <svg
        viewBox="0 0 88 96"
        className={compact ? 'w-12 h-13 shrink-0' : 'w-14 h-15 sm:w-16 sm:h-17 shrink-0'}
        role="img"
        aria-label="Iron Rails of Krito Crest"
      >
        <defs>
          <linearGradient id="irkBrass" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFB85C" />
            <stop offset="50%" stopColor="#B38A4C" />
            <stop offset="100%" stopColor="#6D5028" />
          </linearGradient>
          <linearGradient id="irkSteel" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#EDE2D0" />
            <stop offset="50%" stopColor="#C8D1D8" />
            <stop offset="100%" stopColor="#4E6B80" />
          </linearGradient>
          <linearGradient id="irkEmber" x1="50%" y1="0%" x2="50%" y2="100%">
            <stop offset="0%" stopColor="#FFB85C" />
            <stop offset="55%" stopColor="#D94E28" />
            <stop offset="100%" stopColor="#7A1D18" />
          </linearGradient>
        </defs>

        {/* Outer Forged Iron Shield */}
        <path
          d="M44 4 L80 16 L74 66 L44 92 L14 66 L8 16 Z"
          fill="#11151B"
          stroke="url(#irkBrass)"
          strokeWidth="2.6"
        />
        <path
          d="M44 10 L74 20 L69 63 L44 85 L19 63 L14 20 Z"
          fill="#161B21"
          stroke="#3B444E"
          strokeWidth="1.2"
        />
        {/* Corner Rivets */}
        <circle cx="20" cy="24" r="2" fill="#B38A4C" />
        <circle cx="68" cy="24" r="2" fill="#B38A4C" />
        <circle cx="44" cy="80" r="2" fill="#B38A4C" />

        {/* Crossed Frontier Snap-Blades */}
        <path
          d="M17 69 L68 18 L73 23 L22 74 Z"
          fill="url(#irkSteel)"
          stroke="#07090C"
          strokeWidth="1.3"
        />
        <path
          d="M71 69 L20 18 L15 23 L66 74 Z"
          fill="url(#irkSteel)"
          stroke="#07090C"
          strokeWidth="1.3"
        />

        {/* Central Iron Rail I-Beam + Ember Lantern Core */}
        <path
          d="M31 28 H57 V34 H48 V58 H57 V64 H31 V58 H40 V34 H31 Z"
          fill="#0E1115"
          stroke="url(#irkBrass)"
          strokeWidth="1.6"
        />
        <polygon points="44,35 51,46 44,57 37,46" fill="url(#irkEmber)" />
        <polygon points="44,40 47,46 44,52 41,46" fill="#FFF3D6" opacity="0.88" />
      </svg>

      {/* Engraved Typography */}
      <div className="flex flex-col min-w-0">
        <div className="flex items-center gap-2">
          <span className="h-[1px] w-4 bg-[#B38A4C]" aria-hidden="true" />
          <span className="text-[10px] sm:text-[11px] font-semibold tracking-[0.26em] uppercase text-[#E89B3C] hud-text-shadow">
            ASHEN VOW · ACT I
          </span>
        </div>
        <h1
          className={`font-display font-extrabold uppercase text-[#EDE2D0] leading-[1.06] hud-text-shadow ${
            compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-[32px]'
          }`}
          style={{ letterSpacing: '0.09em' }}
        >
          IRON RAILS OF KRITO
        </h1>
        <div className="mt-1.5 h-[2px] w-full max-w-[300px] brass-hairline" aria-hidden="true" />
      </div>
    </div>
  );
}

/** Compatibility alias if referenced by legacy wrappers */
export const AshenVowLockup = IronRailsLockup;

/**
 * 3-state Forged Vitality Socket (Full Crimson / Fractured Amber / Hollow Iron)
 */
export function VitalitySocketIcon({
  state,
  className = 'w-5 h-5',
}: {
  state: 'full' | 'half' | 'empty';
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path
        d="M12 2.5 L20 6 L18.5 15.5 L12 21.5 L5.5 15.5 L4 6 Z"
        fill={state === 'empty' ? '#10141A' : '#2A1214'}
        stroke={state === 'empty' ? '#3B444E' : '#B38A4C'}
        strokeWidth="1.6"
      />
      {state === 'full' && (
        <>
          <path d="M12 4.4 L18 7.1 L16.8 14.6 L12 19.3 L7.2 14.6 L6 7.1 Z" fill="#A82A24" />
          <path d="M12 4.4 L18 7.1 L12 11.4 L6 7.1 Z" fill="#D94E28" opacity="0.82" />
          <path d="M12 6 L15 7.6 L12 9.4 L9 7.6 Z" fill="#FFB85C" opacity="0.45" />
        </>
      )}
      {state === 'half' && (
        <>
          <path d="M12 4.4 L12 19.3 L7.2 14.6 L6 7.1 Z" fill="#E89B3C" />
          <path
            d="M12 5 L10.2 10 L13.4 13.2 L11.2 18.2"
            fill="none"
            stroke="#0E1115"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </>
      )}
      {state === 'empty' && (
        <path
          d="M12 5.4 L17 7.6 L15.9 14.1 L12 18 L8.1 14.1 L7 7.6 Z"
          fill="none"
          stroke="#2E3640"
          strokeWidth="1.2"
        />
      )}
    </svg>
  );
}

/** Pressurized Dual Gas Cylinder Tank Icon */
export function GasTankIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <rect x="4" y="6" width="6.5" height="14" rx="2" fill="#4E6B80" stroke="#0E1115" strokeWidth="1.5" />
      <rect x="13.5" y="6" width="6.5" height="14" rx="2" fill="#6D9BB5" stroke="#0E1115" strokeWidth="1.5" />
      <path d="M7.2 6 V3.5 H16.8 V6" fill="none" stroke="#B38A4C" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="12" cy="3.5" r="1.8" fill="#E89B3C" stroke="#0E1115" strokeWidth="1" />
      <line x1="6.4" y1="9.5" x2="6.4" y2="16.5" stroke="#C8D1D8" strokeWidth="1.3" strokeLinecap="round" />
      <line x1="16" y1="9.5" x2="16" y2="16.5" stroke="#EDE2D0" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
export const GasCanisterIcon = GasTankIcon;

/** Frontier Tempered Snap-Blade Icon */
export function SnapBladeIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path
        d="M20.5 3 L21.5 6.5 L9.5 18.5 L6.2 15.2 L18.2 3.2 Z"
        fill="#C8D1D8"
        stroke="#0E1115"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <line x1="11.5" y1="12.5" x2="18.2" y2="5.8" stroke="#EDE2D0" strokeWidth="1.2" />
      <line x1="13.8" y1="14.2" x2="15.4" y2="12.6" stroke="#3B444E" strokeWidth="1.2" />
      <line x1="16.2" y1="11.8" x2="17.8" y2="10.2" stroke="#3B444E" strokeWidth="1.2" />
      <path d="M5.5 14.5 L9.8 18.8 L6.2 21.5 L3.2 18.5 Z" fill="#B38A4C" stroke="#0E1115" strokeWidth="1.5" />
    </svg>
  );
}
export const BladeIcon = SnapBladeIcon;

/** Crossed Frontier Twin Snap-Blades */
export function CrossedBladesIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path d="M4 18 L18 4 L20 6 L6 20 Z" fill="#C8D1D8" stroke="#0E1115" strokeWidth="1.3" />
      <path d="M20 18 L6 4 L4 6 L18 20 Z" fill="#9FB0BE" stroke="#0E1115" strokeWidth="1.3" />
      <rect x="3" y="17" width="4" height="4" transform="rotate(-45 5 19)" fill="#B38A4C" stroke="#0E1115" strokeWidth="1.2" />
      <rect x="17" y="17" width="4" height="4" transform="rotate(45 19 19)" fill="#B38A4C" stroke="#0E1115" strokeWidth="1.2" />
    </svg>
  );
}

/** Barbed Steel Grapple Hook Icon */
export function GrappleHookIcon({
  active = false,
  className = 'w-4 h-4',
}: {
  active?: boolean;
  className?: string;
}) {
  const strokeColor = active ? '#FFB85C' : '#9CA8B3';
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path
        d="M12 4 V16 M12 4 L6 10 L8.5 11.2 M12 4 L18 10 L15.5 11.2"
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="18.5" r="2.5" fill="none" stroke={active ? '#E89B3C' : '#6D9BB5'} strokeWidth="1.8" />
    </svg>
  );
}

/** Armored Railway Cannon & Track Crest */
export function RailwayCrestIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path d="M3 19 H21" stroke="#B38A4C" strokeWidth="2" strokeLinecap="round" />
      <path d="M5 17 H19 L17.5 12 H6.5 Z" fill="#4E6B80" stroke="#0E1115" strokeWidth="1.4" />
      <path d="M8.5 12 L10 8 H16 L17 12 Z" fill="#C8D1D8" stroke="#0E1115" strokeWidth="1.3" />
      <path d="M15 9.2 L22 6.8" stroke="#E89B3C" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="8" cy="17.5" r="1.8" fill="#B38A4C" stroke="#0E1115" strokeWidth="1" />
      <circle cx="16" cy="17.5" r="1.8" fill="#B38A4C" stroke="#0E1115" strokeWidth="1" />
    </svg>
  );
}

/** Concealed Frontier Steel Dinner Knife (Act I Story Signature Emblem) */
export function KnifeEmblemIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path
        d="M20.5 3.5 C17.5 4.2, 13.5 7.4, 10.2 11.6 L12.4 13.8 C16.6 10.5, 19.8 6.5, 20.5 3.5 Z"
        fill="#DCE4EA"
        stroke="#0E1115"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M9.6 11 L13 14.4" stroke="#B38A4C" strokeWidth="2.2" strokeLinecap="round" />
      <path
        d="M10.2 13.8 L5.2 18.8 C4.4 19.6, 4.4 20.4, 5.2 21 C5.8 21.4, 6.8 21.2, 7.6 20.4 L12.2 15.8 Z"
        fill="#6D4B33"
        stroke="#0E1115"
        strokeWidth="1.4"
      />
      <circle cx="7.4" cy="18.6" r="0.9" fill="#E89B3C" />
    </svg>
  );
}

/** Heavy Iron Shackle Chain Icon */
export function IronChainIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <rect
        x="4"
        y="11"
        width="8.5"
        height="5.2"
        rx="2.6"
        transform="rotate(-35 8.2 13.6)"
        fill="none"
        stroke="#C8D1D8"
        strokeWidth="2.2"
      />
      <rect
        x="11.5"
        y="7.8"
        width="8.5"
        height="5.2"
        rx="2.6"
        transform="rotate(-35 15.7 10.4)"
        fill="none"
        stroke="#B38A4C"
        strokeWidth="2.2"
      />
    </svg>
  );
}

/**
 * Dark-industrial forged Blade Art & Railway Artillery Volley Medallions.
 */
export function BladeArtIcon({
  art,
  unlocked = true,
  className = 'w-5 h-5',
}: {
  art: SpellCutId | 'artillery' | 'colossus';
  unlocked?: boolean;
  className?: string;
}) {
  const ringStroke = !unlocked
    ? '#3B444E'
    : art === 'rift_spiral'
      ? '#E89B3C'
      : art === 'ash_blink'
        ? '#6D9BB5'
        : art === 'crimson_arc'
          ? '#D94E28'
          : '#E3A84B';

  const bgFill = !unlocked
    ? '#11151A'
    : art === 'rift_spiral'
      ? '#24190F'
      : art === 'ash_blink'
        ? '#121E28'
        : art === 'crimson_arc'
          ? '#291310'
          : '#2A1A10';

  return (
    <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
      <polygon
        points="16,2 28,9 28,23 16,30 4,23 4,9"
        fill={bgFill}
        stroke={ringStroke}
        strokeWidth="1.9"
      />
      <polygon
        points="16,5 25,10.2 25,21.8 16,27 7,21.8 7,10.2"
        fill="none"
        stroke="#B38A4C"
        strokeOpacity={unlocked ? 0.42 : 0.16}
        strokeWidth="0.9"
      />

      {art === 'rift_spiral' && (
        <g opacity={unlocked ? 1 : 0.4}>
          <path
            d="M9 21 C8.5 13, 14.5 8.5, 22 10.2 C24.6 15, 20.5 23, 13 22"
            fill="none"
            stroke="#FFB85C"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path d="M11 21 L22 10" stroke="#EDE2D0" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}

      {art === 'ash_blink' && (
        <g opacity={unlocked ? 1 : 0.4}>
          <path
            d="M8 20 L15 10 L17 15 L24 11 L17 22 L15 17 Z"
            fill="#6D9BB5"
            stroke="#EDE2D0"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </g>
      )}

      {art === 'crimson_arc' && (
        <g opacity={unlocked ? 1 : 0.4}>
          <path
            d="M8 21.5 C10.5 12, 18.5 9, 25 11 C21.5 15.5, 16 19.5, 10 22.5 Z"
            fill="#D94E28"
          />
          <path
            d="M9.5 19.5 C13 13.8, 18.5 11.4, 23.5 11.8"
            fill="none"
            stroke="#FFB85C"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </g>
      )}

      {(art === 'artillery' || art === 'colossus') && (
        <g opacity={unlocked ? 1 : 0.4}>
          <path d="M8 21 H24" stroke="#B38A4C" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M9.5 19 H21.5 L20 14 H11 Z" fill="#C8D1D8" stroke="#0E1115" strokeWidth="1" />
          <path d="M17.5 14 L25 9.5" stroke="#FFB85C" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="25.5" cy="9.2" r="2.2" fill="#D94E28" />
        </g>
      )}
    </svg>
  );
}

/** Compatibility alias */
export function SpellMedallionIcon({
  spell,
  unlocked = true,
}: {
  spell: SpellCutId | 'colossus' | 'artillery';
  unlocked?: boolean;
}) {
  return <BladeArtIcon art={spell} unlocked={unlocked} />;
}

export function MuteIcon({ muted, className = 'w-4 h-4' }: { muted: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path
        d="M4 9 H8 L13 4.5 V19.5 L8 15 H4 Z"
        fill="#EDE2D0"
        stroke="#0E1115"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {muted ? (
        <path d="M16 9 L21 15 M21 9 L16 15" stroke="#D94E28" strokeWidth="2.2" strokeLinecap="round" />
      ) : (
        <path
          d="M16.2 8.8 C17.9 10.4, 17.9 13.6, 16.2 15.2 M18.8 6.4 C21.5 9.4, 21.5 14.6, 18.8 17.6"
          fill="none"
          stroke="#B38A4C"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function PauseIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <rect x="6" y="4.5" width="4.5" height="15" rx="0.8" fill="#EDE2D0" stroke="#0E1115" strokeWidth="1.2" />
      <rect x="13.5" y="4.5" width="4.5" height="15" rx="0.8" fill="#EDE2D0" stroke="#0E1115" strokeWidth="1.2" />
    </svg>
  );
}

export function RestartIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path
        d="M19 12 A7 7 0 1 1 16.5 6.6"
        fill="none"
        stroke="#EDE2D0"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M16.5 3.5 V7.5 H20.5"
        fill="none"
        stroke="#E89B3C"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LockIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <rect x="5" y="10.5" width="14" height="10" rx="1.5" fill="#2A231B" stroke="#B38A4C" strokeWidth="1.7" />
      <path
        d="M8.5 10.5 V7.5 A3.5 3.5 0 0 1 15.5 7.5 V10.5"
        fill="none"
        stroke="#B38A4C"
        strokeWidth="1.8"
      />
      <circle cx="12" cy="15.2" r="1.4" fill="#E89B3C" />
    </svg>
  );
}

export function GamepadIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path
        d="M6 8 H18 L20.5 15.5 C21 17, 19.6 18.5, 18.2 17.5 L15.5 15.5 H8.5 L5.8 17.5 C4.4 18.5, 3 17, 3.5 15.5 Z"
        fill="none"
        stroke="#EDE2D0"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M8.5 10.5 V13.5 M7 12 H10" stroke="#E89B3C" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="15.5" cy="11.2" r="0.9" fill="#E89B3C" />
      <circle cx="17.2" cy="12.8" r="0.9" fill="#C8D1D8" />
    </svg>
  );
}

export function CodexIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path
        d="M4.5 5.5 C7.5 4.8, 10 5.3, 12 6.8 C14 5.3, 16.5 4.8, 19.5 5.5 V18.5 C16.5 17.8, 14 18.3, 12 19.8 C10 18.3, 7.5 17.8, 4.5 18.5 Z"
        fill="none"
        stroke="#EDE2D0"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <line x1="12" y1="6.8" x2="12" y2="19.5" stroke="#B38A4C" strokeWidth="1.5" />
    </svg>
  );
}

export function SettingsIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <circle cx="12" cy="12" r="3.4" fill="none" stroke="#E89B3C" strokeWidth="1.9" />
      <path
        d="M12 3.5 V6 M12 18 V20.5 M3.5 12 H6 M18 12 H20.5 M6 6 L7.8 7.8 M16.2 16.2 L18 18 M18 6 L16.2 7.8 M7.8 16.2 L6 18"
        stroke="#EDE2D0"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ControlsIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <rect x="3" y="6" width="18" height="12" rx="1.5" fill="none" stroke="#EDE2D0" strokeWidth="1.7" />
      <rect x="6" y="9" width="2.4" height="2" fill="#B38A4C" />
      <rect x="10.8" y="9" width="2.4" height="2" fill="#B38A4C" />
      <rect x="15.6" y="9" width="2.4" height="2" fill="#B38A4C" />
      <rect x="7.5" y="13.5" width="9" height="2" fill="#E89B3C" />
    </svg>
  );
}

export function ChaptersIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path d="M4 6 H20 M4 12 H20 M4 18 H14" stroke="#EDE2D0" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="18.5" cy="18" r="2" fill="#E89B3C" />
    </svg>
  );
}

export function ForgeIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} aria-hidden="true">
      <path
        d="M4 11 H20 L17.5 15 H9 L7 19 H17"
        fill="none"
        stroke="#EDE2D0"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M12 4 L14.2 8.2 L12 9.5 L9.8 8.2 Z" fill="#E89B3C" />
    </svg>
  );
}
