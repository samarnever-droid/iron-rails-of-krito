import React, { useCallback, useEffect, useState } from 'react';
import type { DialogueDisplayState } from '../game/types';
import { getPortraitUrl, SPEAKER_VISUAL_META } from '../ui/theme';
import { OctagonPortraitFrame } from './Emblems';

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
      {/* Top Cinematic Letterbox Bar (sleek whisper-thin obsidian fade) */}
      <div
        aria-hidden="true"
        className={`w-full bg-[#07090C]/94 border-b border-[#C79A54]/22 transition-all duration-300 ${
          dialogue.letterbox ? 'h-[5.5vh] min-h-[32px] max-h-[48px] opacity-100' : 'h-0 opacity-0 border-b-0'
        }`}
      />

      {/* Top-right Skip Scene & Line Index (borderless etched typography, zero clunky boxes) */}
      <div
        className="fixed right-4 sm:right-8 z-30 flex items-center gap-3.5 pointer-events-auto topright-inkwash px-2 py-1"
        style={{
          top: dialogue.letterbox
            ? 'max(0.45rem, min(1.1vh, 9px))'
            : 'max(0.75rem, env(safe-area-inset-top))',
        }}
      >
        {lineNumberText && (
          <span className="hidden sm:inline-block text-[11px] font-mono-num tracking-[0.12em] text-[#BFB2A0] hud-text-shadow">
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
            className="group inline-flex items-center gap-1.5 py-1 px-1.5 bg-transparent border-0 border-b border-[#C79A54]/35 hover:border-[#E3C27A] font-display text-[11px] font-semibold tracking-[0.16em] uppercase text-[#BFB2A0] hover:text-[#EDE2D0] cursor-pointer transition-colors hud-text-shadow"
          >
            <span className="text-[#C79A54] text-[9px]" aria-hidden="true">◆</span>
            <span>Skip Scene</span>
          </button>
        )}
      </div>

      {/* Borderless Smoky Ink-Wash Lower-Third (matches ui_concept_dialogue_qte.png) */}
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
        className="mt-auto relative z-20 w-full dialogue-inkwash pointer-events-auto cursor-pointer pt-12 sm:pt-16 pb-4 sm:pb-6 px-4 sm:px-10"
        style={{
          paddingBottom: dialogue.letterbox
            ? 'max(0.85rem, 1.8vh)'
            : 'max(1.25rem, env(safe-area-inset-bottom))',
        }}
      >
        <div className="max-w-5xl mx-auto flex items-end gap-4 sm:gap-7">
          {/* Ornate Octagonal Riveted Brass Portrait Medallion */}
          {portraitUrl && (
            <div key={shakeKey} className="-mt-6 sm:-mt-8">
              <OctagonPortraitFrame
                src={portraitUrl}
                alt={speakerName}
                accentColor={meta.accent}
                rimGlow={meta.rimGlow}
                sizeClass="w-[86px] h-[100px] sm:w-[126px] sm:h-[146px]"
                shakeClass={shakeKey > 0 ? 'animate-portrait-shake' : ''}
              />
            </div>
          )}

          {/* Engraved Speaker Plate + Tapering Gold Hairline + Literary Dialogue Copy */}
          <div className="flex-1 min-w-0 flex flex-col justify-end pb-0.5">
            {/* Speaker Nameplate */}
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span
                className="font-display text-base sm:text-[21px] font-bold uppercase tracking-[0.11em] hud-text-shadow"
                style={{ color: meta.accent }}
              >
                {speakerName}
              </span>
              {speakerRole && (
                <span className="text-[10.5px] sm:text-[11px] font-medium tracking-[0.16em] uppercase text-[#BFB2A0]/85 hud-text-shadow">
                  {speakerRole}
                </span>
              )}
            </div>

            {/* Tapering Hammered-Gold Rule */}
            <div className="mt-1.5 mb-2.5 w-full max-w-[680px] brass-rule-left" aria-hidden="true" />

            {/* Open Dialogue Body Copy */}
            <p
              data-testid="dialogue-text"
              className="font-serif-dialogue text-[17.5px] sm:text-[21px] font-medium leading-[1.46] text-[#EDE2D0] max-w-[64ch] min-h-[2.7em] sm:min-h-[2.95em] hud-text-shadow"
            >
              {visibleText}
              {!isFullyRevealed && (
                <span
                  aria-hidden="true"
                  className="inline-block w-[5px] h-[0.92em] ml-1 align-middle bg-[#E3C27A]/85"
                />
              )}
            </p>

            {/* Bottom-Right Floating Tapering Advance Prompt */}
            <div className="mt-2 flex items-center justify-end gap-2.5 text-[11px] tracking-[0.16em] uppercase">
              <span className="hidden sm:block w-16 brass-rule-right opacity-75" aria-hidden="true" />
              {dialogue.canAdvance || !isFullyRevealed ? (
                <span
                  className={`inline-flex items-center gap-2 font-display font-semibold hud-text-shadow ${
                    isFullyRevealed ? 'animate-low-warn' : ''
                  }`}
                >
                  <span className="text-[#E3C27A] text-[10px]" aria-hidden="true">◆</span>
                  <span className="keycap-brass text-[10px] px-1.5">SPACE</span>
                  <span className="text-[#EDE2D0]/90">
                    {isFullyRevealed ? 'CONTINUE' : 'REVEAL'}
                  </span>
                  <span className="text-[#C79A54] text-[10px]" aria-hidden="true">◇</span>
                </span>
              ) : (
                <span className="font-display text-[#7C8086] tracking-[0.18em]">HOLD…</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Cinematic Letterbox Edge */}
      {dialogue.letterbox && (
        <div
          aria-hidden="true"
          className="w-full h-[2.4vh] min-h-[14px] max-h-[22px] bg-[#07090C]/96 border-t border-[#C79A54]/20"
        />
      )}
    </div>
  );
}
