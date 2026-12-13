import { useCallback, useEffect, useRef, useState } from 'react';
import { GameCoordinator } from './game/GameCoordinator';
import {
  CHAPTERS,
  getChapterById,
  loadSaveData,
  persistSaveData,
  purchaseUpgradeInSave,
  unlockSpellInSave,
} from './game/chapters';
import type {
  ChapterId,
  ControlSettings,
  GamePhase,
  HudSnapshot,
  RunSummary,
  SaveData,
  SpellCutId,
  UpgradeKey,
  VirtualAction,
} from './game/types';
import { TitleScreen } from './components/TitleScreen';
import { GameHud } from './components/GameHud';
import { DialogueOverlay } from './components/DialogueOverlay';
import { InteractiveBeatOverlay } from './components/InteractiveBeatOverlay';
import { ChapterSelectModal } from './components/ChapterSelectModal';
import { CodexModal } from './components/CodexModal';
import {
  ArmoryModal,
  ControlsModal,
  LoadingOverlay,
  OutcomeModal,
  PauseModal,
  SettingsModal,
} from './components/Overlays';

type SubModal = 'none' | 'chapters' | 'codex' | 'armory' | 'settings' | 'controls';

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<GameCoordinator | null>(null);
  const saveRef = useRef<SaveData>(loadSaveData());
  const [save, setSave] = useState<SaveData>(saveRef.current);
  const [phase, setPhase] = useState<GamePhase>('loading');
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [selectedId, setSelectedId] = useState<ChapterId>(CHAPTERS[0].id);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const [sub, setSub] = useState<SubModal>('none');
  const [muted, setMuted] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [starting, setStarting] = useState(false);

  const commitSave = useCallback((next: SaveData) => {
    saveRef.current = next;
    persistSaveData(next);
    setSave(next);
    gameRef.current?.updateSave(next);
  }, []);

  useEffect(() => {
    if (!mountRef.current) return;
    const game = new GameCoordinator({
      container: mountRef.current,
      saveData: saveRef.current,
      onHudSnapshot: (h) => {
        setHud(h);
        setPhase(h.phase);
      },
      onRunComplete: (s) => {
        setSummary(s);
        if (s.outcome === 'victory') {
          const prev = saveRef.current;
          const completed = prev.completedChapters.includes(s.chapterId)
            ? prev.completedChapters
            : [...prev.completedChapters, s.chapterId];
          commitSave({
            ...prev,
            completedChapters: completed,
            merit: prev.merit + s.meritEarned,
            hunterXp: prev.hunterXp + s.xpEarned,
            bestScores: {
              ...prev.bestScores,
              [s.chapterId]: Math.max(prev.bestScores[s.chapterId] ?? 0, s.score),
            },
          });
        }
      },
      onPhaseChange: (_p, next) => setPhase(next),
      onSubModalChange: (modal) => setSub(modal),
    });
    gameRef.current = game;
    game.start().then(() => {
      setPhase(game.gameplay.getPhase());
      const params = new URLSearchParams(window.location.search);
      const ch = params.get('chapter') as ChapterId | null;
      if (params.get('autostart') === '1' && ch && CHAPTERS.some((c) => c.id === ch)) {
        setSelectedId(ch);
        void game.startChapter(ch);
      }
    });
    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, [commitSave]);

  const deploy = useCallback(async (id?: ChapterId) => {
    const target = id ?? selectedRef.current;
    setSelectedId(target);
    setSub('none');
    setSummary(null);
    setStarting(true);
    try {
      await gameRef.current?.startChapter(target);
    } finally {
      setStarting(false);
    }
  }, []);

  const unlockAudio = useCallback(() => {
    void gameRef.current?.unlockAudio().then((ok) => setAudioUnlocked(ok));
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      gameRef.current?.setMuted(!m);
      return !m;
    });
  }, []);

  const changeControls = useCallback(
    (controls: ControlSettings) => {
      commitSave({ ...saveRef.current, controls });
      gameRef.current?.setControls(controls);
    },
    [commitSave],
  );

  const returnTitle = useCallback(() => {
    setSub('none');
    setSummary(null);
    void gameRef.current?.returnToTitle();
  }, []);

  const closeSub = useCallback(() => setSub('none'), []);
  const selected = getChapterById(selectedId);
  const reduced = save.controls.reducedMotion;

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0c0f16]">
      <div ref={mountRef} className="fixed inset-0 w-full h-full" />

      {phase === 'loading' && <LoadingOverlay label="Forging the Iron Rails…" />}
      {starting && phase !== 'loading' && <LoadingOverlay label="Loading chapter…" />}

      {phase === 'title' && sub === 'none' && (
        <TitleScreen
          selectedChapter={selected}
          save={save}
          muted={muted}
          audioUnlocked={audioUnlocked}
          reducedMotion={reduced}
          onBeginStory={() => void deploy(CHAPTERS[0].id)}
          onContinueChapter={(id) => void deploy(id)}
          onOpenChapterSelect={() => setSub('chapters')}
          onOpenCodex={() => setSub('codex')}
          onOpenArmory={() => setSub('armory')}
          onOpenSettings={() => setSub('settings')}
          onOpenControls={() => setSub('controls')}
          onToggleMute={toggleMute}
          onUnlockAudio={unlockAudio}
        />
      )}

      {(phase === 'playing' || phase === 'cutscene' || phase === 'qte') && hud && (
        <>
          <GameHud
            hud={hud}
            muted={muted}
            reducedMotion={reduced}
            onToggleMute={toggleMute}
            onPause={() => gameRef.current?.togglePause()}
            onRestart={() => void deploy(selectedRef.current)}
            onTransferZone={(id) => void deploy(id)}
            onVirtualMove={(f, r) => gameRef.current?.setVirtualStick(r, f)}
            onVirtualHold={(a, on) => gameRef.current?.setVirtualAction(a as VirtualAction, on)}
            onVirtualAction={(a) => gameRef.current?.setVirtualAction(a, true)}
          />
          <DialogueOverlay
            dialogue={hud.dialogue ?? null}
            reducedMotion={reduced}
            onAdvance={() => gameRef.current?.advanceDialogue()}
            onSkipScene={() => gameRef.current?.skipScene()}
          />
          <InteractiveBeatOverlay
            qte={hud.qte ?? null}
            reducedMotion={reduced}
            onTriggerAction={() => gameRef.current?.triggerQte()}
          />
        </>
      )}

      {phase === 'paused' && sub === 'none' && hud && (
        <PauseModal
          chapterTitle={hud.chapterTitle}
          isStoryScene={hud.isStoryScene}
          kills={hud.kills}
          totalTargets={hud.totalTargets}
          relicsFound={hud.relicsFound}
          totalRelics={hud.totalRelics}
          elapsedSeconds={hud.elapsedSeconds}
          controls={save.controls}
          muted={muted}
          onToggleMute={toggleMute}
          onChangeControls={changeControls}
          onResume={() => gameRef.current?.togglePause()}
          onRestart={() => void deploy(selectedRef.current)}
          onOpenChapterSelect={() => setSub('chapters')}
          onOpenCodex={() => setSub('codex')}
          onOpenArmory={() => setSub('armory')}
          onReturnTitle={returnTitle}
        />
      )}

      {(phase === 'victory' || phase === 'defeat') && sub === 'none' && summary && (
        <OutcomeModal
          summary={summary}
          onPrimaryAction={() =>
            void deploy(
              summary.outcome === 'victory' && summary.nextChapterId
                ? summary.nextChapterId
                : selectedRef.current,
            )
          }
          onReplay={() => void deploy(selectedRef.current)}
          onOpenArmory={() => setSub('armory')}
          onOpenChapterSelect={() => setSub('chapters')}
          onReturnTitle={returnTitle}
        />
      )}

      {sub === 'chapters' && (
        <ChapterSelectModal
          save={save}
          selectedChapterId={selectedId}
          onSelectChapter={setSelectedId}
          onDeployChapter={(id) => void deploy(id)}
          onClose={closeSub}
        />
      )}
      {sub === 'codex' && <CodexModal save={save} onClose={closeSub} />}
      {sub === 'armory' && (
        <ArmoryModal
          save={save}
          onPurchase={(k: UpgradeKey) => {
            const next = purchaseUpgradeInSave(saveRef.current, k);
            if (next) commitSave(next);
          }}
          onUnlockSpell={(s: SpellCutId) => {
            const next = unlockSpellInSave(saveRef.current, s);
            if (next) commitSave(next);
          }}
          onClose={closeSub}
        />
      )}
      {sub === 'settings' && (
        <SettingsModal
          controls={save.controls}
          muted={muted}
          onToggleMute={toggleMute}
          onChangeControls={changeControls}
          onClose={closeSub}
        />
      )}
      {sub === 'controls' && <ControlsModal onClose={closeSub} />}
    </main>
  );
}
