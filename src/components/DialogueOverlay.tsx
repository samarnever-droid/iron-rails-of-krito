import React, { useCallback, useEffect, useState } from 'react';
import type { DialogueDisplayState } from '../game/types';
import { getPortraitUrl, SPEAKER_VISUAL_META } from '../ui/theme';

export interface DialogueOverlayProps {
  dialogue: DialogueDisplayState | null;
  reducedMotion?: boolean;
  instantText?: boolean;
  onAdvance: () => void;
  onSkipScene?: () => void;
}

const CHARS_PER_SECOND = 42;

export function DialogueOverlay({
  dialogue,
  reducedMotion = false,
  instantText = false,
  onAdvance,
  onSkipScene,
}: DialogueOverlayProps) {
  const [revealedCount, setRevealedCount] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);

  const fullText = dialogue?.text ?? '';
  const showInstant = reducedMotion || instantText;

  // Reset typewriter and trigger expressive portrait shake on shouting/intense lines
  useEffect(() => {
    if (!dialogue || !dialogue.active) {
      setRevealedCount(0);
      return;
    }

    const meta = SPEAKER_VISUAL_META[dialogue.speakerId];
    const isShouting =
      Boolean(meta?.intense) ||
      dialogue.text.includes('!') ||
      dialogue.text.includes('NOT') ||
      dialogue.text.includes('Now.');

    if (isShouting && !reducedMotion) {
      setShakeKey((k) => k + 1);
    }

    if (showInstant) {
      setRevealedCount(dialogue.text.length);
      return;
    }

    setRevealedCount(0);
    let current = 0;
    const intervalMs = Math.max(16, Math.round(1000 / CHARS_PER_SECOND));
    const timer = window.setInterval(() => {
      current += 1;
      if (current >= dialogue.text.length) {
        setRevealedCount(dialogue.text.length);
        window.clearInterval(timer);
      } else {
        setRevealedCount(current);
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [dialogue?.lineId, dialogue?.active, dialogue?.text, dialogue?.speakerId, showInstant, reducedMotion]);

  const isFullyRevealed = revealedCount >= fullText.length;

  const handleInteraction = useCallback(() => {
    if (!dialogue || !dialogue.active) return;
    if (!isFullyRevealed) {
      setRevealedCount(fullText.length);
      return;
    }
    if (dialogue.canAdvance) {
      onAdvance();
    }
  }, [dialogue, fullText.length, isFullyRevealed, onAdvance]);

  // Space / Enter keyboard advance support while dialogue overlay is active
  useEffect(() => {
    if (!dialogue || !dialogue.active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        handleInteraction();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialogue, handleInteraction]);

  if (!dialogue || !dialogue.active) {
    return null;
  }

  const meta = SPEAKER_VISUAL_META[dialogue.speakerId] ?? SPEAKER_VISUAL_META.narrator;
  const portraitUrl =
    dialogue.speakerId === 'narrator'
      ? null
      : getPortraitUrl(dialogue.speakerId, dialogue.portraitUrl);
  const speakerName = dialogue.speakerName || meta.defaultName;
  const speakerRole = dialogue.speakerRole || meta.defaultRole;
  const visibleText = fullText.slice(0, revealedCount);
  const lineNumberText =
    dialogue.totalLines > 0
      ? `${String(dialogue.lineIndex + 1).padStart(2, '0')} / ${String(dialogue.totalLines).padStart(2, '0')}`
      : null;

  return (
    <div
      data-testid="dialogue-overlay"
      className="fixed inset-0 z-25 pointer-events-none select-none flex flex-col justify-between overflow-hidden"
    >
      {/* Top Cinematic Letterbox Bar */}
      <div
        aria-hidden="true"
        className={`w-full bg-[#07090C] border-b border-[#B38A4C]/28 transition-all duration-300 flex items-center justify-end px-4 sm:px-7 ${
          dialogue.letterbox ? 'h-[6.5vh] min-h-[36px] max-h-[54px] opacity-100' : 'h-0 opacity-0 border-b-0'
        }`}
      />

      {/* Top-right Skip Scene & Line Index Bar */}
      <div
        className="fixed right-3 sm:right-6 z-30 flex items-center gap-2 pointer-events-auto"
        style={{
          top: dialogue.letterbox
            ? 'max(0.5rem, min(1.25vh, 10px))'
            : 'max(0.75rem, env(safe-area-inset-top))',
        }}
      >
        {lineNumberText && (
          <span className="hidden sm:inline-block px-2 py-1 text-[11px] font-mono-num text-[#B3A797] bg-[#161B21]/85 border border-[#3B444E]/75 rounded-[2px]">
            {lineNumberText}
          </span>
        )}
        {onSkipScene && (
          <button
            type="button"
            data-testid="skip-scene-btn"
            onClick={(e) => {
              e.stopPropagation();
              onSkipScene();
            }}
            className="forged-btn px-3 py-1.5 text-[11px] font-semibold tracking-[0.12em] uppercase text-[#B3A797] hover:text-[#EDE2D0]"
          >
            Skip Scene
          </button>
        )}
      </div>

      {/* Bottom Dialogue Rail */}
      <div
        className="relative z-20 w-full px-3 sm:px-6 flex flex-col items-center pointer-events-none"
        style={{
          marginBottom: dialogue.letterbox
            ? 'max(0.6rem, 1.4vh)'
            : 'max(1rem, env(safe-area-inset-bottom))',
        }}
      >
        <div
          role="button"
          tabIndex={0}
          aria-label="Advance dialogue"
          onClick={handleInteraction}
          onKeyDown={(e) => {
            if (e.code === 'Space' || e.code === 'Enter') {
              e.preventDefault();
              handleInteraction();
            }
          }}
          className="pointer-events-auto w-full max-w-[860px] iron-panel rounded-[2px] cursor-pointer transition-colors hover:border-[#E89B3C]/60"
          style={{
            borderColor: `${meta.accent}66`,
            boxShadow: `0 16px 42px rgba(7, 9, 12, 0.86), 0 0 24px ${meta.rimGlow}`,
          }}
        >
          {/* Top thin character-accent brass edge */}
          <div
            className="h-[2px] w-full"
            style={{
              background: `linear-gradient(90deg, ${meta.accent} 0%, rgba(179,138,76,0.4) 60%, rgba(14,17,21,0) 100%)`,
            }}
          />

          <div className="p-3 sm:p-4 flex items-start gap-3 sm:gap-4">
            {/* Painterly Character Portrait Frame */}
            {portraitUrl && (
              <div
                key={shakeKey}
                className={`relative shrink-0 w-[72px] h-[72px] sm:w-[104px] sm:h-[104px] rounded-[2px] overflow-hidden bg-[#0E1115] ${
                  shakeKey > 0 ? 'animate-portrait-shake' : ''
                }`}
                style={{
                  border: `1.5px solid ${meta.accent}`,
                  boxShadow: `0 0 18px ${meta.rimGlow}, inset 0 0 14px rgba(7, 9, 12, 0.72)`,
                }}
              >
                <img
                  src={portraitUrl}
                  alt={speakerName}
                  className="w-full h-full object-cover object-top"
                />
                {/* Subtle forged brass corner ticks */}
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-0 w-2.5 h-2.5 border-t-2 border-l-2"
                  style={{ borderColor: meta.accent }}
                />
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 right-0 w-2.5 h-2.5 border-b-2 border-r-2"
                  style={{ borderColor: meta.accent }}
                />
              </div>
            )}

            {/* Speaker Plate + Dialogue Copy */}
            <div className="flex-1 min-w-0 flex flex-col justify-between min-h-[72px] sm:min-h-[104px]">
              <div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span
                    className="font-display text-sm sm:text-base font-bold uppercase tracking-[0.09em] hud-text-shadow"
                    style={{ color: meta.accent }}
                  >
                    {speakerName}
                  </span>
                  {speakerRole && (
                    <span
                      className="px-2 py-0.5 text-[10px] font-semibold tracking-[0.12em] uppercase rounded-[2px] border text-[#EDE2D0]/90"
                      style={{
                        backgroundColor: meta.plateTint,
                        borderColor: `${meta.accent}48`,
                      }}
                    >
                      {speakerRole}
                    </span>
                  )}
                </div>

                {/* Fixed minimum height prevents vertical jitter during typewriter reveal */}
                <p
                  data-testid="dialogue-text"
                  className="mt-1.5 sm:mt-2 text-[13.5px] sm:text-[15.5px] leading-[1.52] text-[#EDE2D0] min-h-[2.8em] sm:min-h-[3.1em]"
                >
                  {visibleText}
                  {!isFullyRevealed && (
                    <span
                      aria-hidden="true"
                      className="inline-block w-[6px] h-[1em] ml-0.5 align-middle bg-[#E89B3C]/85"
                    />
                  )}
                </p>
              </div>

              {/* Advance Indicator Footer */}
              <div className="mt-2 flex items-center justify-end gap-2 text-[11px] text-[#B3A797]">
                {dialogue.canAdvance || !isFullyRevealed ? (
                  <span className="inline-flex items-center gap-1.5 tracking-[0.1em] uppercase font-semibold">
                    <span className="key-cap text-[10px] px-1.5">SPACE</span>
                    <span className="text-[#777B80]">/</span>
                    <span className="text-[#E89B3C]">
                      {isFullyRevealed ? 'CLICK TO CONTINUE' : 'CLICK TO REVEAL'}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`text-[#FFB85C] ${isFullyRevealed ? 'animate-low-warn' : ''}`}
                    >
                      ▸
                    </span>
                  </span>
                ) : (
                  <span className="text-[#777B80] tracking-[0.1em] uppercase">Hold...</span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Cinematic Letterbox Bar */}
      <div
        aria-hidden="true"
        className={`w-full bg-[#07090C] border-t border-[#B38A4C]/28 transition-all duration-300 ${
          dialogue.letterbox ? 'h-[6vh] min-h-[30px] max-h-[48px] opacity-100' : 'h-0 opacity-0 border-t-0'
        }`}
      />
    </div>
  );
}
