import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { VirtualAction } from '../game/types';

export interface TouchControlsProps {
  hasGasRig: boolean;
  hasBlades: boolean;
  artilleryReady: boolean;
  nearSupply: boolean;
  lowBlade: boolean;
  onVirtualMove: (forward: number, right: number) => void;
  onVirtualHold: (action: 'boost' | 'swing', active: boolean) => void;
  onVirtualAction: (action: VirtualAction) => void;
}

export function TouchControls({
  hasGasRig,
  hasBlades,
  artilleryReady,
  nearSupply,
  lowBlade,
  onVirtualMove,
  onVirtualHold,
  onVirtualAction,
}: TouchControlsProps) {
  const [stickKnob, setStickKnob] = useState({ x: 0, y: 0 });
  const [activeHolds, setActiveHolds] = useState<{ boost: boolean; swing: boolean }>({
    boost: false,
    swing: false,
  });

  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const stickPointerId = useRef<number | null>(null);
  const holdPointersRef = useRef<Map<number, 'boost' | 'swing'>>(new Map());

  const releaseStick = useCallback(() => {
    stickPointerId.current = null;
    setStickKnob({ x: 0, y: 0 });
    onVirtualMove(0, 0);
  }, [onVirtualMove]);

  const releaseAllHolds = useCallback(() => {
    holdPointersRef.current.clear();
    setActiveHolds({ boost: false, swing: false });
    onVirtualHold('boost', false);
    onVirtualHold('swing', false);
  }, [onVirtualHold]);

  const releaseAll = useCallback(() => {
    releaseStick();
    releaseAllHolds();
  }, [releaseStick, releaseAllHolds]);

  // Guarantee zero stuck touch controls on blur, visibility change, or unmount
  useEffect(() => {
    const onBlur = () => releaseAll();
    const onVisibility = () => {
      if (document.hidden) releaseAll();
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      releaseAll();
    };
  }, [releaseAll]);

  const updateStickFromPoint = (clientX: number, clientY: number) => {
    const el = stickBaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.36;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0.001) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setStickKnob({ x: dx, y: dy });
    onVirtualMove(-dy / maxR, dx / maxR);
  };

  const startHold = (action: 'boost' | 'swing', e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture may fail in synthetic tests
    }
    holdPointersRef.current.set(e.pointerId, action);
    setActiveHolds((prev) => ({ ...prev, [action]: true }));
    onVirtualHold(action, true);
  };

  const endHold = (action: 'boost' | 'swing', e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    holdPointersRef.current.delete(e.pointerId);
    let stillHeld = false;
    for (const v of holdPointersRef.current.values()) {
      if (v === action) stillHeld = true;
    }
    if (!stillHeld) {
      setActiveHolds((prev) => ({ ...prev, [action]: false }));
      onVirtualHold(action, false);
    }
  };

  const fireTap = (action: VirtualAction, e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onVirtualAction(action);
  };

  return (
    <div
      data-testid="touch-controls"
      className="fixed inset-x-0 bottom-0 z-20 pointer-events-none select-none flex items-end justify-between px-3 pb-3"
      style={{
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
      }}
    >
      {/* Left Virtual Movement Thumbstick */}
      <div
        ref={stickBaseRef}
        role="application"
        aria-label="Movement joystick"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          stickPointerId.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          updateStickFromPoint(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (stickPointerId.current !== e.pointerId) return;
          e.preventDefault();
          updateStickFromPoint(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (stickPointerId.current === e.pointerId) releaseStick();
        }}
        onPointerCancel={(e) => {
          if (stickPointerId.current === e.pointerId) releaseStick();
        }}
        onLostPointerCapture={() => releaseStick()}
        style={{ touchAction: 'none' }}
        className="pointer-events-auto relative w-[110px] h-[110px] rounded-full bg-[#0E1115]/78 border-2 border-[#B38A4C]/55 shadow-[0_6px_22px_rgba(7,9,12,0.75)] flex items-center justify-center"
      >
        <div
          aria-hidden="true"
          className="absolute inset-2.5 rounded-full border border-[#3B444E]/70"
        />
        <span aria-hidden="true" className="absolute top-2 text-[9px] font-bold text-[#777B80]">
          ▲
        </span>
        <span aria-hidden="true" className="absolute bottom-2 text-[9px] font-bold text-[#777B80]">
          ▼
        </span>
        <div
          className="w-11 h-11 rounded-full border-2 border-[#E89B3C] bg-gradient-to-b from-[#2B3340] to-[#141920] shadow-[0_3px_10px_rgba(7,9,12,0.85)]"
          style={{
            transform: `translate3d(${stickKnob.x.toFixed(1)}px, ${stickKnob.y.toFixed(1)}px, 0)`,
          }}
        />
      </div>

      {/* Right Action Cluster — >= 44px touch targets, clear spacing */}
      <div
        className="pointer-events-auto flex flex-col items-end gap-2"
        style={{ touchAction: 'none' }}
      >
        {/* Contextual utility row */}
        <div className="flex items-center gap-2">
          {artilleryReady && hasBlades && (
            <button
              type="button"
              onPointerDown={(e) => fireTap('artillery', e)}
              className="forged-btn-primary min-w-[54px] min-h-[44px] px-2.5 text-[11px] font-display font-bold uppercase tracking-wider"
            >
              VOLLEY
            </button>
          )}
          {(lowBlade || nearSupply) && hasBlades && (
            <button
              type="button"
              onPointerDown={(e) => fireTap('reload', e)}
              className="forged-btn-brass min-w-[52px] min-h-[44px] px-2.5 text-[11px] font-bold uppercase"
            >
              {nearSupply ? 'FILL' : 'BLADE'}
            </button>
          )}
          {hasGasRig && (
            <button
              type="button"
              onPointerDown={(e) => fireTap('tab', e)}
              className="forged-btn min-w-[48px] min-h-[44px] px-2 text-[11px] font-bold uppercase text-[#E3A84B]"
            >
              SLING
            </button>
          )}
          <button
            type="button"
            onPointerDown={(e) => fireTap('interact', e)}
            className="forged-btn min-w-[48px] min-h-[44px] px-2.5 text-[11px] font-bold uppercase text-[#EDE2D0]"
          >
            ACT
          </button>
        </div>

        {/* Core combat & flight cluster */}
        <div className="grid grid-cols-3 gap-2">
          {hasGasRig ? (
            <>
              <button
                type="button"
                onPointerDown={(e) => fireTap('hookLeft', e)}
                className="forged-btn min-w-[50px] min-h-[46px] text-xs font-bold text-[#6D9BB5]"
              >
                L-HK
              </button>
              <button
                type="button"
                onPointerDown={(e) => startHold('swing', e)}
                onPointerUp={(e) => endHold('swing', e)}
                onPointerCancel={(e) => endHold('swing', e)}
                onLostPointerCapture={(e) => endHold('swing', e)}
                className={`min-w-[50px] min-h-[46px] text-xs font-bold uppercase rounded-[2px] border ${
                  activeHolds.swing
                    ? 'bg-[#4E6B80] border-[#FFB85C] text-[#FFF3D6]'
                    : 'forged-btn text-[#EDE2D0]'
                }`}
              >
                REEL
              </button>
              <button
                type="button"
                onPointerDown={(e) => fireTap('hookRight', e)}
                className="forged-btn min-w-[50px] min-h-[46px] text-xs font-bold text-[#6D9BB5]"
              >
                R-HK
              </button>
            </>
          ) : null}

          <button
            type="button"
            onPointerDown={(e) => fireTap('jump', e)}
            className="forged-btn min-w-[50px] min-h-[48px] text-xs font-bold uppercase text-[#EDE2D0]"
          >
            {hasGasRig ? 'JUMP' : 'DIVE'}
          </button>

          <button
            type="button"
            onPointerDown={(e) => startHold('boost', e)}
            onPointerUp={(e) => endHold('boost', e)}
            onPointerCancel={(e) => endHold('boost', e)}
            onLostPointerCapture={(e) => endHold('boost', e)}
            className={`min-w-[50px] min-h-[48px] text-xs font-bold uppercase rounded-[2px] border ${
              activeHolds.boost
                ? 'bg-[#D94E28] border-[#FFB85C] text-[#FFF3D6]'
                : 'forged-btn-brass text-[#FFB85C]'
            }`}
          >
            {hasGasRig ? 'GAS' : 'RUN'}
          </button>

          {hasBlades ? (
            <button
              type="button"
              onPointerDown={(e) => fireTap('slash', e)}
              className="forged-btn-primary min-w-[54px] min-h-[48px] text-xs font-display font-bold uppercase"
            >
              CUT
            </button>
          ) : (
            <button
              type="button"
              onPointerDown={(e) => fireTap('interact', e)}
              className="forged-btn-primary min-w-[54px] min-h-[48px] text-xs font-display font-bold uppercase"
            >
              USE
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
