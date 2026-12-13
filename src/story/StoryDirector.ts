import type { EventBus, GameEventMap, MusicMood, AmbiencePreset } from '../core/EventBus';
import type {
  ChapterId,
  DialogueDisplayState,
  InteractiveBeatId,
  QteDisplayState,
  SpeakerId,
} from '../game/types';
import {
  getPortraitKey,
  getPortraitUrl,
  getSceneScript,
  QA_STORY_STATE_PRESETS,
  SPEAKER_PROFILES,
  type ActorPoseCue,
  type CameraShotCue,
  type DialogueStoryStep,
  type InteractiveStoryStep,
  type PortraitAssetKey,
  type Scene3MilestoneId,
  type StoryAudioCueSpec,
  type StoryFlagsPatch,
  type StorySceneScript,
  type StoryStep,
  type StoryVfxCueSpec,
} from './Act1Script';
import {
  InteractiveBeatManager,
  type InteractiveActionResult,
  type InteractiveBeatOutcome,
  type InteractiveBeatUpdateContext,
} from './InteractiveBeats';

export type StoryDirectorMode =
  | 'idle'
  | 'dialogue'
  | 'cinema'
  | 'interactive'
  | 'gameplay_wait'
  | 'complete';

export interface StoryFlags {
  hasHiddenKnife: boolean;
  hasGasRig: boolean;
  hasBlades: boolean;
  almirahCollapsed: boolean;
  soldierDefeated: boolean;
  knifeConfiscated: boolean;
  ahilRepelled: boolean;
  breachActive: boolean;
}

export interface StoryDirectorOptions {
  /**
   * When true, blocking cutscene dialogue automatically advances after each line's
   * comfortable reading duration (`autoAdvanceSec`). Default false so players advance
   * cutscenes at their own pace with Space / Enter / Click; non-blocking Scene 3
   * gameplay callouts always auto-advance.
   */
  autoAdvanceBlocking?: boolean;
  /** Multiplier applied to reading pace durations (1.0 = canonical default) */
  readingPaceScale?: number;
  /** Banner display duration in seconds when entering a new scene */
  bannerDurationSec?: number;
}

export interface StorySceneCompleteEvent {
  chapterId: ChapterId;
  nextChapterId: ChapterId | null;
  flags: Readonly<StoryFlags>;
  skipped: boolean;
}

export interface StorySnapshot {
  chapterId: ChapterId | null;
  mode: StoryDirectorMode;
  stepIndex: number;
  totalSteps: number;
  stepId: string | null;
  banner: string | null;
  objectiveText: string;
  subObjectiveText: string | null;
  dialogue: DialogueDisplayState | null;
  activePortraitKey: PortraitAssetKey | null;
  qte: QteDisplayState | null;
  cameraCue: CameraShotCue | null;
  actorPoses: readonly ActorPoseCue[];
  flags: Readonly<StoryFlags>;
  letterboxWeight: number;
  recommendedTimeScale: number;
  isBlockingGameplay: boolean;
  autoAdvanceBlocking: boolean;
  autoAdvanceProgress: number;
}

interface ScheduledVfxCue {
  triggerAtSec: number;
  spec: StoryVfxCueSpec;
  fired: boolean;
}

interface ScheduledAudioCue {
  triggerAtSec: number;
  spec: StoryAudioCueSpec;
  fired: boolean;
}

const DEFAULT_STORY_FLAGS: StoryFlags = {
  hasHiddenKnife: false,
  hasGasRig: false,
  hasBlades: false,
  almirahCollapsed: false,
  soldierDefeated: false,
  knifeConfiscated: false,
  ahilRepelled: false,
  breachActive: false,
};

const INTERACTIVE_ACTION_KEYS = new Set(['Space', 'KeyE', 'KeyF', 'Enter']);
const ADVANCE_DIALOGUE_KEYS = new Set(['Space', 'Enter']);

/**
 * Narrative state machine for IRON RAILS OF KRITO — Ashen Vow: Act I.
 *
 * Drives all Act I scenes (1A, 1B, 2, 3) and Frontier Mode intros, emitting typed
 * `EventBus` events (`story:dialogue`, `story:qte`, `story:beatPrompt`,
 * `story:beatTrigger`, `story:cameraCue`, `story:vfxCue`, `story:audioCue`,
 * `story:sceneComplete`, `story:codexUnlock`, `music:mood`, `ambience:set`, etc.),
 * managing Space/Enter/Click advance, comfortable auto-advance reading pacing,
 * camera/pose/VFX/audio choreography, interactive beat delegation, Skip Scene,
 * and deterministic Jump-to-Beat QA snapshots.
 */
export class StoryDirector {
  private readonly bus: EventBus<GameEventMap>;
  private readonly beats: InteractiveBeatManager;
  private readonly unsubscribers: Array<() => void> = [];

  // Local typed listener sets for direct subsystem integration (CameraDirector, NpcActor, GameCoordinator)
  private readonly cameraListeners = new Set<(cue: CameraShotCue) => void>();
  private readonly poseListeners = new Set<(poses: readonly ActorPoseCue[]) => void>();
  private readonly vfxListeners = new Set<(cue: StoryVfxCueSpec) => void>();
  private readonly audioListeners = new Set<(cue: StoryAudioCueSpec) => void>();
  private readonly bannerListeners = new Set<(banner: string | null) => void>();
  private readonly completeListeners = new Set<(ev: StorySceneCompleteEvent) => void>();
  private readonly flagListeners = new Set<(flags: Readonly<StoryFlags>) => void>();

  private autoAdvanceBlocking: boolean;
  private readingPaceScale: number;
  private bannerDurationSec: number;

  private script: StorySceneScript | null = null;
  private mode: StoryDirectorMode = 'idle';
  private stepIndex = -1;
  private stepElapsedSec = 0;
  private paused = false;

  private bannerText: string | null = null;
  private bannerRemainingSec = 0;
  private objectiveText = '';
  private subObjectiveText: string | null = null;

  private flags: StoryFlags = { ...DEFAULT_STORY_FLAGS };
  private activeDialogue: DialogueDisplayState | null = null;
  private activePortraitKey: PortraitAssetKey | null = null;
  private activeCameraCue: CameraShotCue | null = null;
  private activeActorPoses: readonly ActorPoseCue[] = [];
  private letterboxWeight = 0;

  // Non-blocking callout queue for live Scene 3 gameplay comms
  private calloutQueue: DialogueStoryStep[] = [];
  private activeCallout: DialogueStoryStep | null = null;
  private calloutElapsedSec = 0;
  private calloutIndex = 0;
  private calloutTotal = 0;

  // Delayed per-step choreography cues (deterministic, zero setTimeout leaks)
  private scheduledVfx: ScheduledVfxCue[] = [];
  private scheduledAudio: ScheduledAudioCue[] = [];

  // Cached dialogue counts for clean UI progress counters ("Line 4 / 12")
  private totalDialogueLinesInScript = 0;
  private dialogueOrderByStepId = new Map<string, number>();

  constructor(bus: EventBus<GameEventMap>, options?: StoryDirectorOptions) {
    this.bus = bus;
    this.autoAdvanceBlocking = options?.autoAdvanceBlocking ?? false;
    this.readingPaceScale = Math.max(0.4, options?.readingPaceScale ?? 1.0);
    this.bannerDurationSec = options?.bannerDurationSec ?? 3.8;

    this.beats = new InteractiveBeatManager(bus, {
      onSuccess: (beatId) => this.handleInteractiveSuccess(beatId),
      onComplete: (outcome) => this.handleInteractiveComplete(outcome),
    });

    this.attachBusListeners();
  }

  private attachBusListeners(): void {
    this.unsubscribers.push(
      this.bus.on('ui:advanceDialogue', () => {
        this.advance();
      }),
      this.bus.on('ui:skipCutscene', () => {
        this.skipScene();
      }),
      this.bus.on('ui:qteAction', () => {
        this.triggerInteractiveAction();
      })
    );
  }

  // ── Direct Typed Subscriptions ──────────────────────────────────────────────

  onCameraCue(listener: (cue: CameraShotCue) => void): () => void {
    this.cameraListeners.add(listener);
    return () => this.cameraListeners.delete(listener);
  }

  onActorPoseCue(listener: (poses: readonly ActorPoseCue[]) => void): () => void {
    this.poseListeners.add(listener);
    return () => this.poseListeners.delete(listener);
  }

  onVfxCue(listener: (cue: StoryVfxCueSpec) => void): () => void {
    this.vfxListeners.add(listener);
    return () => this.vfxListeners.delete(listener);
  }

  onAudioCue(listener: (cue: StoryAudioCueSpec) => void): () => void {
    this.audioListeners.add(listener);
    return () => this.audioListeners.delete(listener);
  }

  onBanner(listener: (banner: string | null) => void): () => void {
    this.bannerListeners.add(listener);
    return () => this.bannerListeners.delete(listener);
  }

  onSceneComplete(listener: (ev: StorySceneCompleteEvent) => void): () => void {
    this.completeListeners.add(listener);
    return () => this.completeListeners.delete(listener);
  }

  onFlagsChange(listener: (flags: Readonly<StoryFlags>) => void): () => void {
    this.flagListeners.add(listener);
    return () => this.flagListeners.delete(listener);
  }

  // ── Configuration & Lifecycle ───────────────────────────────────────────────

  setAutoAdvance(enabled: boolean): void {
    this.autoAdvanceBlocking = enabled;
  }

  setReadingPaceScale(scale: number): void {
    this.readingPaceScale = Math.max(0.4, Math.min(2.5, scale));
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  /**
   * Loads an Act I scene or Frontier Mode script, initializes mood/ambience/flags/banner,
   * and starts at step 0 unless `autoStart: false`.
   */
  loadChapter(
    chapterId: ChapterId,
    options?: { autoStart?: boolean; preserveFlags?: boolean }
  ): StorySnapshot {
    const nextScript = getSceneScript(chapterId);
    this.resetRuntimeState(options?.preserveFlags ?? false);

    this.script = nextScript;
    this.indexDialogueSteps(nextScript);
    this.applyFlagPatch(nextScript.initialFlags);

    this.bannerText = nextScript.banner;
    this.bannerRemainingSec = this.bannerDurationSec;
    this.emitBanner(this.bannerText);

    this.emitMusic(nextScript.initialMood, 1.2);
    this.emitAmbience(nextScript.initialAmbience, 0.8);

    if (options?.autoStart !== false) {
      if (nextScript.steps.length > 0) {
        this.enterStep(0);
      } else {
        this.completeCurrentScene(false);
      }
    }

    return this.getSnapshot();
  }

  /**
   * Deterministically jumps to a specific step ID or step index within a chapter.
   * Replays all preceding flag patches and mood/ambience changes so scene state is 100% consistent
   * for QA screenshots (`__THREE_GAME_TEST_HOOKS__.setState`) and chapter replayability.
   */
  jumpToBeat(chapterId: ChapterId, stepIdOrIndex: string | number): StorySnapshot {
    const nextScript = getSceneScript(chapterId);
    this.resetRuntimeState(false);

    this.script = nextScript;
    this.indexDialogueSteps(nextScript);
    this.applyFlagPatch(nextScript.initialFlags);

    let targetIndex = 0;
    if (typeof stepIdOrIndex === 'number') {
      targetIndex = Math.max(0, Math.min(nextScript.steps.length - 1, stepIdOrIndex));
    } else {
      const found = nextScript.steps.findIndex((step) => step.id === stepIdOrIndex);
      targetIndex = found >= 0 ? found : 0;
    }

    // Deterministically fold flags, mood, ambience, and last known poses up to targetIndex
    let mood: MusicMood = nextScript.initialMood;
    let ambience: AmbiencePreset = nextScript.initialAmbience;
    const accumulatedPoses = new Map<string, ActorPoseCue>();

    for (let i = 0; i < targetIndex; i++) {
      const prev = nextScript.steps[i];
      if (prev.musicMood) mood = prev.musicMood;
      if (prev.ambience) ambience = prev.ambience;
      if (prev.flagsOnEnter) this.applyFlagPatch(prev.flagsOnEnter);
      if (prev.flagsOnExit) this.applyFlagPatch(prev.flagsOnExit);
      if (prev.actorPoses) {
        for (const pose of prev.actorPoses) {
          accumulatedPoses.set(pose.actorId, pose);
        }
      }
      if (prev.kind === 'interactive' && prev.successActorPoses) {
        for (const pose of prev.successActorPoses) {
          accumulatedPoses.set(pose.actorId, pose);
        }
      }
    }

    this.emitMusic(mood, 0.25);
    this.emitAmbience(ambience, 0.8);

    if (accumulatedPoses.size > 0) {
      const folded = Array.from(accumulatedPoses.values());
      this.activeActorPoses = folded;
      this.emitActorPoses(folded);
    }

    this.bannerText = null;
    this.bannerRemainingSec = 0;
    this.emitBanner(null);

    if (nextScript.steps.length > 0) {
      this.enterStep(targetIndex);
    }

    return this.getSnapshot();
  }

  /**
   * Convenience jump helper for Section 9.1 QA state names
   * (e.g. `'scene-1a-feast'`, `'scene-1b-qte'`, `'scene-2-train'`, `'scene-3-combat'`).
   */
  jumpToQaState(qaStateName: string): StorySnapshot | null {
    const preset = QA_STORY_STATE_PRESETS[qaStateName];
    if (!preset) return null;
    return this.jumpToBeat(preset.chapterId, preset.stepId);
  }

  // ── Per-Frame Update ────────────────────────────────────────────────────────

  update(rawDt: number, interactiveContext?: InteractiveBeatUpdateContext): void {
    if (this.paused) return;
    const dt = Math.max(0, Math.min(rawDt, 0.1));

    // Fade location banner cleanly
    if (this.bannerRemainingSec > 0) {
      this.bannerRemainingSec = Math.max(0, this.bannerRemainingSec - dt);
      if (this.bannerRemainingSec === 0 && this.bannerText !== null) {
        this.bannerText = null;
        this.emitBanner(null);
      }
    }

    // Update live non-blocking Scene 3 callout overlay if active
    if (this.activeCallout) {
      this.calloutElapsedSec += dt;
      const limit = this.activeCallout.autoAdvanceSec * this.readingPaceScale;
      if (this.calloutElapsedSec >= limit) {
        this.advanceCalloutQueue();
      }
    }

    if (!this.script || this.mode === 'idle' || this.mode === 'complete') return;

    this.stepElapsedSec += dt;
    this.flushScheduledCues(this.stepElapsedSec);

    if (this.mode === 'interactive') {
      this.beats.update(dt, interactiveContext);
      return;
    }

    const current = this.getCurrentStep();
    if (!current) return;

    if (this.mode === 'cinema' && current.kind === 'cinema') {
      if (this.stepElapsedSec >= current.durationSec) {
        this.finishCurrentStepAndAdvance();
      }
      return;
    }

    if (this.mode === 'dialogue' && current.kind === 'dialogue') {
      const shouldAutoAdvance = !current.blocking || this.autoAdvanceBlocking;
      const autoLimit = current.autoAdvanceSec * this.readingPaceScale;
      if (shouldAutoAdvance && this.stepElapsedSec >= autoLimit) {
        this.finishCurrentStepAndAdvance();
      }
    }
  }

  // ── Input & Player Control ──────────────────────────────────────────────────

  /**
   * Advances dialogue, skips a skippable cinema beat, or confirms an active interactive beat.
   * Pass `force = true` to bypass the `minDisplaySec` anti-bounce guard.
   */
  advance(force = false): boolean {
    if (this.paused) return false;

    // If a non-blocking live callout is displayed during gameplay_wait, allow advancing it
    if (this.mode === 'gameplay_wait' && this.activeCallout) {
      if (force || this.calloutElapsedSec >= (this.activeCallout.minDisplaySec ?? 0.2)) {
        this.advanceCalloutQueue();
        return true;
      }
      return false;
    }

    const current = this.getCurrentStep();
    if (!current) return false;

    if (this.mode === 'dialogue' && current.kind === 'dialogue') {
      const minSec = current.minDisplaySec ?? 0.22;
      if (!force && this.stepElapsedSec < minSec) return false;
      this.finishCurrentStepAndAdvance();
      return true;
    }

    if (this.mode === 'cinema' && current.kind === 'cinema') {
      if (!current.skippable && !force) return false;
      if (!force && this.stepElapsedSec < 0.35) return false;
      this.flushAllRemainingStepCues();
      this.finishCurrentStepAndAdvance();
      return true;
    }

    if (this.mode === 'interactive' && current.kind === 'interactive') {
      // Forward tap to interactive controller for non-hallway beats so Space/Enter/Click always feels snappy
      if (current.beatId !== 'hallway_escape') {
        return this.beats.triggerAction().handled;
      }
    }

    return false;
  }

  triggerInteractiveAction(): InteractiveActionResult {
    if (this.paused) return { handled: false, succeeded: false };
    if (this.mode !== 'interactive') {
      return { handled: false, succeeded: false };
    }
    return this.beats.triggerAction();
  }

  setInteractiveActionHeld(held: boolean): void {
    this.beats.setActionHeld(held);
  }

  /**
   * Updates Kreepa's hallway Z position during `hallway_escape` (`0` -> `-22m`).
   */
  updateHallwayPosition(playerZ: number): void {
    if (this.mode === 'interactive') {
      this.beats.updateHallwayPosition(playerZ);
    }
  }

  /**
   * Convenience keyboard handler (`Space`, `Enter`, `KeyE`, `KeyF`) for cutscenes and QTEs.
   * Returns true if the StoryDirector consumed the key input.
   */
  handleKeyDown(code: string): boolean {
    if (this.paused) return false;
    if (this.mode === 'interactive' && INTERACTIVE_ACTION_KEYS.has(code)) {
      const beatId = this.beats.getActiveBeatId();
      if (beatId === 'knife_hide') {
        this.beats.setActionHeld(true);
      }
      if (beatId && beatId !== 'hallway_escape') {
        return this.beats.triggerAction().handled;
      }
    }
    if ((this.mode === 'dialogue' || this.mode === 'cinema') && ADVANCE_DIALOGUE_KEYS.has(code)) {
      return this.advance();
    }
    return false;
  }

  handleKeyUp(code: string): void {
    if (INTERACTIVE_ACTION_KEYS.has(code)) {
      this.beats.setActionHeld(false);
    }
  }

  handlePrimaryClick(): boolean {
    if (this.paused) return false;
    if (this.mode === 'interactive') {
      const beatId = this.beats.getActiveBeatId();
      if (beatId && beatId !== 'hallway_escape') {
        return this.beats.triggerAction().handled;
      }
      return false;
    }
    if (this.mode === 'dialogue' || this.mode === 'cinema') {
      return this.advance();
    }
    return false;
  }

  /**
   * Skips the remainder of the active story scene cleanly: applies canonical summary flags
   * and codex unlocks so narrative continuity is never broken, clears UI overlays, and emits
   * `story:sceneComplete`.
   */
  skipScene(): void {
    if (!this.script || this.mode === 'idle' || this.mode === 'complete') return;

    // If this chapter has an upcoming gameplay_gate (e.g. Scene 3 Southern Garrison intro dialogue
    // leading into playable Gas Rig Training Yard), skip ONLY the intro dialogue/cinema straight
    // into playable gameplay instead of finishing the entire chapter as a victory!
    const nextGateIdx = this.script.steps.findIndex(
      (step, idx) => idx >= Math.max(0, this.stepIndex) && step.kind === 'gameplay_gate',
    );
    if (nextGateIdx >= 0 && this.mode !== 'gameplay_wait') {
      this.beats.cancel();
      this.clearCalloutQueue();
      this.clearDialogueOverlay();

      const fromIdx = Math.max(0, this.stepIndex);
      for (let i = fromIdx; i < nextGateIdx; i++) {
        const skippedStep = this.script.steps[i];
        if (skippedStep.flagsOnEnter) this.applyFlagPatch(skippedStep.flagsOnEnter);
        if (skippedStep.flagsOnExit) this.applyFlagPatch(skippedStep.flagsOnExit);
      }

      this.letterboxWeight = 0;
      this.enterStep(nextGateIdx);
      return;
    }

    this.beats.cancel();
    this.clearCalloutQueue();
    this.clearDialogueOverlay();

    this.applyFlagPatch(this.script.skipSummaryFlags);
    for (const entryId of this.script.skipCodexUnlocks) {
      this.bus.emit('story:codexUnlock', { entryId });
    }

    this.completeCurrentScene(true);
  }

  // ── Scene 3 Live Gameplay Milestone & Callout Hooks ─────────────────────────

  /**
   * Called by `GameplayManager` / `GameCoordinator` when a Scene 3 gameplay milestone
   * is reached (e.g., equipping Gas Rig, clearing 5 rings, Ahil's sabotage, Colossus exposed).
   * Plays any associated non-blocking comms callouts and advances matching `gameplay_gate` steps.
   */
  notifyGameplayMilestone(milestoneId: Scene3MilestoneId): void {
    if (!this.script) return;

    const callouts = this.script.milestoneCallouts?.[milestoneId];
    if (callouts && callouts.length > 0) {
      this.enqueueCallouts(callouts);
    }

    const current = this.getCurrentStep();
    if (this.mode === 'gameplay_wait' && current?.kind === 'gameplay_gate') {
      if (current.milestoneId === milestoneId) {
        this.finishCurrentStepAndAdvance();
      } else {
        // Also support jumping forward if an advanced milestone fired directly
        const laterGateIdx = this.script.steps.findIndex(
          (step, idx) =>
            idx > this.stepIndex &&
            step.kind === 'gameplay_gate' &&
            step.milestoneId === milestoneId
        );
        if (laterGateIdx >= 0) {
          this.stepIndex = laterGateIdx;
          this.finishCurrentStepAndAdvance();
        }
      }
    }
  }

  /**
   * Triggers a single custom live dialogue callout (e.g., boss telegraph taunt or resupply tip).
   */
  triggerAdHocCallout(params: {
    id: string;
    speakerId: SpeakerId;
    text: string;
    speakerName?: string;
    speakerRole?: string;
    durationSec?: number;
  }): void {
    const step: DialogueStoryStep = {
      kind: 'dialogue',
      id: params.id,
      speakerId: params.speakerId,
      speakerName: params.speakerName,
      speakerRole: params.speakerRole,
      text: params.text,
      autoAdvanceSec: params.durationSec ?? 4.6,
      minDisplaySec: 0.2,
      letterbox: false,
      blocking: false,
      audioCues: [{ cue: 'dialogue_blip', speaker: params.speakerId, volume: 0.7 }],
    };
    this.enqueueCallouts([step]);
  }

  // ── State Inspection ────────────────────────────────────────────────────────

  getMode(): StoryDirectorMode {
    return this.mode;
  }

  getActiveCameraCue(): CameraShotCue | null {
    return this.activeCameraCue ? { ...this.activeCameraCue } : null;
  }

  getActiveActorPoses(): readonly ActorPoseCue[] {
    return this.activeActorPoses;
  }

  getActiveDialogue(): DialogueDisplayState | null {
    return this.activeDialogue ? { ...this.activeDialogue } : null;
  }

  getActiveQte(): QteDisplayState | null {
    return this.beats.getDisplayState();
  }

  getFlags(): Readonly<StoryFlags> {
    return { ...this.flags };
  }

  getInteractiveManager(): InteractiveBeatManager {
    return this.beats;
  }

  getRecommendedTimeScale(): number {
    return this.mode === 'interactive' ? this.beats.getRecommendedTimeScale() : 1.0;
  }

  /**
   * True when the StoryDirector currently owns camera & player input (blocking dialogue,
   * timed cinema beats, or fixed-camera interactive beats like `knife_hide`, `almirah_dive`,
   * `knife_defiance_qte`, `check_skirt_empty`). False during `hallway_escape`, `gameplay_wait`,
   * and non-blocking Scene 3 callouts so player movement stays live!
   */
  isBlockingGameplay(): boolean {
    if (this.mode === 'cinema') return true;
    if (this.mode === 'dialogue') {
      const step = this.getCurrentStep();
      return step?.kind === 'dialogue' ? step.blocking : false;
    }
    if (this.mode === 'interactive') {
      const beatId = this.beats.getActiveBeatId();
      return beatId !== 'hallway_escape';
    }
    return false;
  }

  getSnapshot(): StorySnapshot {
    const current = this.getCurrentStep();
    let autoAdvanceProgress = 0;
    if (this.mode === 'dialogue' && current?.kind === 'dialogue') {
      const limit = current.autoAdvanceSec * this.readingPaceScale;
      autoAdvanceProgress = limit > 0 ? Math.min(1, this.stepElapsedSec / limit) : 1;
    } else if (this.mode === 'cinema' && current?.kind === 'cinema') {
      autoAdvanceProgress =
        current.durationSec > 0 ? Math.min(1, this.stepElapsedSec / current.durationSec) : 1;
    }

    return {
      chapterId: this.script?.chapterId ?? null,
      mode: this.mode,
      stepIndex: this.stepIndex,
      totalSteps: this.script?.steps.length ?? 0,
      stepId: current?.id ?? this.activeCallout?.id ?? null,
      banner: this.bannerText,
      objectiveText: this.objectiveText,
      subObjectiveText: this.subObjectiveText,
      dialogue: this.getActiveDialogue(),
      activePortraitKey: this.activePortraitKey,
      qte: this.beats.getDisplayState(),
      cameraCue: this.getActiveCameraCue(),
      actorPoses: this.activeActorPoses,
      flags: this.getFlags(),
      letterboxWeight: this.letterboxWeight,
      recommendedTimeScale: this.getRecommendedTimeScale(),
      isBlockingGameplay: this.isBlockingGameplay(),
      autoAdvanceBlocking: this.autoAdvanceBlocking,
      autoAdvanceProgress,
    };
  }

  dispose(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.beats.cancel();
    this.clearCalloutQueue();
    this.cameraListeners.clear();
    this.poseListeners.clear();
    this.vfxListeners.clear();
    this.audioListeners.clear();
    this.bannerListeners.clear();
    this.completeListeners.clear();
    this.flagListeners.clear();
    this.resetRuntimeState(false);
  }

  // ── Internal Step Execution ─────────────────────────────────────────────────

  private getCurrentStep(): StoryStep | null {
    if (!this.script || this.stepIndex < 0 || this.stepIndex >= this.script.steps.length) {
      return null;
    }
    return this.script.steps[this.stepIndex];
  }

  private enterStep(index: number): void {
    if (!this.script) return;
    if (index < 0 || index >= this.script.steps.length) {
      this.completeCurrentScene(false);
      return;
    }

    this.stepIndex = index;
    this.stepElapsedSec = 0;
    this.scheduledVfx = [];
    this.scheduledAudio = [];

    const step = this.script.steps[index];

    // Apply common step cues
    if (step.musicMood) {
      this.emitMusic(step.musicMood, step.musicFadeSec ?? 1.0);
    }
    if (step.ambience) {
      this.emitAmbience(step.ambience, step.ambienceIntensity ?? 0.85);
    }
    if (step.flagsOnEnter) {
      this.applyFlagPatch(step.flagsOnEnter);
    }
    if (step.objectiveText !== undefined) {
      this.objectiveText = step.objectiveText;
    }
    if (step.subObjectiveText !== undefined) {
      this.subObjectiveText = step.subObjectiveText;
    }
    if (step.camera) {
      this.emitCameraCue(step.camera);
    }
    if (step.actorPoses && step.actorPoses.length > 0) {
      this.activeActorPoses = step.actorPoses;
      this.emitActorPoses(step.actorPoses);
    }
    if (step.vfxCues) {
      this.scheduleVfxCues(step.vfxCues);
    }
    if (step.audioCues) {
      this.scheduleAudioCues(step.audioCues);
    }

    // Fire 0-delay cues immediately on step entry
    this.flushScheduledCues(0);

    switch (step.kind) {
      case 'dialogue': {
        this.mode = 'dialogue';
        this.letterboxWeight = step.letterbox ? 1 : 0;
        const lineIndex = this.dialogueOrderByStepId.get(step.id) ?? 0;
        const dialogueState = this.buildDialogueState(
          step,
          lineIndex,
          Math.max(1, this.totalDialogueLinesInScript)
        );
        this.activeDialogue = dialogueState;
        this.activePortraitKey = getPortraitKey(step.speakerId);
        this.bus.emit('story:dialogue', { state: { ...dialogueState } });
        break;
      }

      case 'cinema': {
        this.mode = 'cinema';
        this.letterboxWeight = step.letterbox ? 1 : 0;
        this.clearDialogueOverlay();
        break;
      }

      case 'interactive': {
        this.mode = 'interactive';
        this.letterboxWeight = step.letterbox ? (step.camera?.letterbox ?? 0.85) : 0;
        this.clearDialogueOverlay();
        this.beats.startBeat(step.beatId);
        break;
      }

      case 'gameplay_gate': {
        this.mode = 'gameplay_wait';
        this.letterboxWeight = 0;
        this.clearDialogueOverlay();
        break;
      }
    }
  }

  private finishCurrentStepAndAdvance(): void {
    const current = this.getCurrentStep();
    if (!current || !this.script) return;

    if (current.flagsOnExit) {
      this.applyFlagPatch(current.flagsOnExit);
    }
    if (current.codexUnlocks) {
      for (const entryId of current.codexUnlocks) {
        this.bus.emit('story:codexUnlock', { entryId });
      }
    }

    const nextIndex = this.stepIndex + 1;
    if (nextIndex >= this.script.steps.length) {
      this.completeCurrentScene(false);
    } else {
      this.enterStep(nextIndex);
    }
  }

  private handleInteractiveSuccess(beatId: InteractiveBeatId): void {
    const current = this.getCurrentStep();
    if (!current || current.kind !== 'interactive' || current.beatId !== beatId) return;

    const interactiveStep: InteractiveStoryStep = current;
    if (interactiveStep.successCamera) {
      this.emitCameraCue(interactiveStep.successCamera);
    }
    if (interactiveStep.successActorPoses && interactiveStep.successActorPoses.length > 0) {
      this.activeActorPoses = interactiveStep.successActorPoses;
      this.emitActorPoses(interactiveStep.successActorPoses);
    }
    if (interactiveStep.successVfxCues) {
      for (const spec of interactiveStep.successVfxCues) {
        if ((spec.delaySec ?? 0) <= 0) {
          this.dispatchVfxCue(spec);
        } else {
          this.scheduledVfx.push({
            triggerAtSec: this.stepElapsedSec + (spec.delaySec ?? 0),
            spec,
            fired: false,
          });
        }
      }
    }
    if (interactiveStep.successAudioCues) {
      for (const spec of interactiveStep.successAudioCues) {
        if ((spec.delaySec ?? 0) <= 0) {
          this.dispatchAudioCue(spec);
        } else {
          this.scheduledAudio.push({
            triggerAtSec: this.stepElapsedSec + (spec.delaySec ?? 0),
            spec,
            fired: false,
          });
        }
      }
    }
  }

  private handleInteractiveComplete(_outcome: InteractiveBeatOutcome): void {
    if (this.mode !== 'interactive') return;
    this.flushAllRemainingStepCues();
    this.finishCurrentStepAndAdvance();
  }

  private completeCurrentScene(skipped: boolean): void {
    if (!this.script) return;
    const chapterId = this.script.chapterId;
    const nextChapterId = this.script.nextChapterId;

    this.mode = 'complete';
    this.letterboxWeight = 0;
    this.clearDialogueOverlay();

    this.bus.emit('story:sceneComplete', { chapterId, nextChapterId });

    const payload: StorySceneCompleteEvent = {
      chapterId,
      nextChapterId,
      flags: this.getFlags(),
      skipped,
    };
    for (const listener of this.completeListeners) {
      listener(payload);
    }
  }

  // ── Non-Blocking Live Gameplay Callout Queue (Scene 3) ──────────────────────

  private enqueueCallouts(callouts: readonly DialogueStoryStep[]): void {
    if (callouts.length === 0) return;
    this.calloutQueue.push(...callouts);
    if (!this.activeCallout) {
      this.calloutIndex = 0;
      this.calloutTotal = this.calloutQueue.length;
      this.advanceCalloutQueue();
    } else {
      this.calloutTotal = this.calloutIndex + 1 + this.calloutQueue.length;
    }
  }

  private advanceCalloutQueue(): void {
    const next = this.calloutQueue.shift();
    if (!next) {
      this.activeCallout = null;
      this.calloutElapsedSec = 0;
      this.calloutIndex = 0;
      this.calloutTotal = 0;
      if (this.mode === 'gameplay_wait') {
        this.clearDialogueOverlay();
      }
      return;
    }

    this.activeCallout = next;
    this.calloutElapsedSec = 0;

    if (next.musicMood) {
      this.emitMusic(next.musicMood, next.musicFadeSec ?? 0.8);
    }
    if (next.flagsOnEnter) {
      this.applyFlagPatch(next.flagsOnEnter);
    }
    if (next.objectiveText !== undefined) {
      this.objectiveText = next.objectiveText;
    }
    if (next.subObjectiveText !== undefined) {
      this.subObjectiveText = next.subObjectiveText;
    }
    if (next.audioCues) {
      for (const audio of next.audioCues) {
        this.dispatchAudioCue(audio);
      }
    }

    const display = this.buildDialogueState(
      next,
      this.calloutIndex,
      Math.max(1, this.calloutTotal)
    );
    this.calloutIndex += 1;
    this.activeDialogue = display;
    this.activePortraitKey = getPortraitKey(next.speakerId);
    this.bus.emit('story:dialogue', { state: { ...display } });
  }

  private clearCalloutQueue(): void {
    this.calloutQueue = [];
    this.activeCallout = null;
    this.calloutElapsedSec = 0;
    this.calloutIndex = 0;
    this.calloutTotal = 0;
  }

  // ── Choreography Dispatch Helpers ───────────────────────────────────────────

  private buildDialogueState(
    step: DialogueStoryStep,
    lineIndex: number,
    totalLines: number
  ): DialogueDisplayState {
    const profile = SPEAKER_PROFILES[step.speakerId];
    return {
      active: true,
      lineId: step.id,
      speakerId: step.speakerId,
      speakerName: step.speakerName ?? profile.defaultName,
      speakerRole: step.speakerRole ?? profile.defaultRole,
      portraitUrl: getPortraitUrl(step.speakerId),
      text: step.text,
      canAdvance: true,
      lineIndex,
      totalLines,
      letterbox: step.letterbox,
    };
  }

  private clearDialogueOverlay(): void {
    if (this.activeDialogue === null) return;
    this.activeDialogue = null;
    this.activePortraitKey = null;
    this.bus.emit('story:dialogue', { state: null });
  }

  private emitCameraCue(cue: CameraShotCue): void {
    this.activeCameraCue = { ...cue };
    this.bus.emit('story:cameraCue', {
      shotId: cue.shotId,
      position: { ...cue.position },
      target: { ...cue.target },
      fov: cue.fov,
      dutchRollDeg: cue.dutchRollDeg,
      shake: cue.shake,
      blendSec: cue.blendSec,
    });
    for (const listener of this.cameraListeners) {
      listener(this.activeCameraCue);
    }
  }

  private emitActorPoses(poses: readonly ActorPoseCue[]): void {
    for (const listener of this.poseListeners) {
      listener(poses);
    }
  }

  private scheduleVfxCues(cues: readonly StoryVfxCueSpec[]): void {
    for (const spec of cues) {
      this.scheduledVfx.push({
        triggerAtSec: Math.max(0, spec.delaySec ?? 0),
        spec,
        fired: false,
      });
    }
  }

  private scheduleAudioCues(cues: readonly StoryAudioCueSpec[]): void {
    for (const spec of cues) {
      this.scheduledAudio.push({
        triggerAtSec: Math.max(0, spec.delaySec ?? 0),
        spec,
        fired: false,
      });
    }
  }

  private flushScheduledCues(nowSec: number): void {
    for (let i = 0; i < this.scheduledVfx.length; i++) {
      const item = this.scheduledVfx[i];
      if (!item.fired && nowSec >= item.triggerAtSec) {
        item.fired = true;
        this.dispatchVfxCue(item.spec);
      }
    }
    for (let i = 0; i < this.scheduledAudio.length; i++) {
      const item = this.scheduledAudio[i];
      if (!item.fired && nowSec >= item.triggerAtSec) {
        item.fired = true;
        this.dispatchAudioCue(item.spec);
      }
    }
  }

  private flushAllRemainingStepCues(): void {
    this.flushScheduledCues(Number.POSITIVE_INFINITY);
  }

  private dispatchVfxCue(spec: StoryVfxCueSpec): void {
    this.bus.emit('story:vfxCue', {
      cue: spec.cue,
      position: spec.position ? { ...spec.position } : undefined,
      intensity: spec.intensity,
    });

    if (spec.event) {
      switch (spec.event.kind) {
        case 'tremor':
          this.bus.emit('story:tremor', {
            intensity: spec.event.intensity,
            durationSec: spec.event.durationSec,
          });
          break;
        case 'beamFall':
          this.bus.emit('story:beamFall', {
            position: { ...spec.event.position },
            beamIndex: spec.event.beamIndex,
          });
          break;
        case 'almirahCrash':
          this.bus.emit('story:almirahCrash', { position: { ...spec.event.position } });
          break;
        case 'doorSlam':
          this.bus.emit('story:doorSlam', { position: { ...spec.event.position } });
          break;
        case 'cannonCharge':
          this.bus.emit('cannon:charge', {
            muzzlePos: { ...spec.event.muzzlePos },
            dir: { ...spec.event.dir },
            turretIndex: spec.event.turretIndex,
          });
          break;
        case 'cannonFire':
          this.bus.emit('cannon:fire', {
            muzzlePos: { ...spec.event.muzzlePos },
            dir: { ...spec.event.dir },
            impactPos: { ...spec.event.impactPos },
            turretIndex: spec.event.turretIndex,
          });
          break;
        case 'cannonImpact':
          this.bus.emit('cannon:impact', {
            position: { ...spec.event.position },
            radius: spec.event.radius,
          });
          break;
        case 'shake':
          this.bus.emit('feel:shake', { trauma: spec.event.trauma });
          break;
        case 'fovPunch':
          this.bus.emit('feel:fovPunch', { degrees: spec.event.degrees });
          break;
        case 'hitstop':
          this.bus.emit('feel:hitstop', {
            durationMs: spec.event.durationMs,
            timeScale: spec.event.timeScale,
          });
          break;
        case 'impactPost':
          this.bus.emit('feel:impactPost', {
            mode: spec.event.mode,
            worldPos: spec.event.worldPos ? { ...spec.event.worldPos } : undefined,
            strength: spec.event.strength,
          });
          break;
      }
    }

    for (const listener of this.vfxListeners) {
      listener(spec);
    }
  }

  private dispatchAudioCue(spec: StoryAudioCueSpec): void {
    this.bus.emit('story:audioCue', {
      cue: spec.cue,
      speaker: spec.speaker,
      volume: spec.volume,
    });
    for (const listener of this.audioListeners) {
      listener(spec);
    }
  }

  private emitMusic(mood: MusicMood, fadeSec: number): void {
    this.bus.emit('music:mood', { mood, fadeSec });
  }

  private emitAmbience(preset: AmbiencePreset, intensity: number): void {
    this.bus.emit('ambience:set', { preset, intensity });
  }

  private emitBanner(banner: string | null): void {
    for (const listener of this.bannerListeners) {
      listener(banner);
    }
  }

  private applyFlagPatch(patch: StoryFlagsPatch): void {
    let changed = false;
    const next: StoryFlags = { ...this.flags };

    if (patch.hasHiddenKnife !== undefined && next.hasHiddenKnife !== patch.hasHiddenKnife) {
      next.hasHiddenKnife = patch.hasHiddenKnife;
      changed = true;
    }
    if (patch.hasGasRig !== undefined && next.hasGasRig !== patch.hasGasRig) {
      next.hasGasRig = patch.hasGasRig;
      changed = true;
    }
    if (patch.hasBlades !== undefined && next.hasBlades !== patch.hasBlades) {
      next.hasBlades = patch.hasBlades;
      changed = true;
    }
    if (patch.almirahCollapsed !== undefined && next.almirahCollapsed !== patch.almirahCollapsed) {
      next.almirahCollapsed = patch.almirahCollapsed;
      changed = true;
    }
    if (patch.soldierDefeated !== undefined && next.soldierDefeated !== patch.soldierDefeated) {
      next.soldierDefeated = patch.soldierDefeated;
      changed = true;
    }
    if (patch.knifeConfiscated !== undefined && next.knifeConfiscated !== patch.knifeConfiscated) {
      next.knifeConfiscated = patch.knifeConfiscated;
      changed = true;
    }
    if (patch.ahilRepelled !== undefined && next.ahilRepelled !== patch.ahilRepelled) {
      next.ahilRepelled = patch.ahilRepelled;
      changed = true;
    }
    if (patch.breachActive !== undefined && next.breachActive !== patch.breachActive) {
      next.breachActive = patch.breachActive;
      changed = true;
    }

    if (changed) {
      this.flags = next;
      const frozen = this.getFlags();
      for (const listener of this.flagListeners) {
        listener(frozen);
      }
    }
  }

  private indexDialogueSteps(script: StorySceneScript): void {
    this.dialogueOrderByStepId.clear();
    let count = 0;
    for (const step of script.steps) {
      if (step.kind === 'dialogue') {
        this.dialogueOrderByStepId.set(step.id, count);
        count += 1;
      }
    }
    this.totalDialogueLinesInScript = count;
  }

  private resetRuntimeState(preserveFlags: boolean): void {
    this.beats.cancel();
    this.clearCalloutQueue();
    this.clearDialogueOverlay();

    this.script = null;
    this.mode = 'idle';
    this.stepIndex = -1;
    this.stepElapsedSec = 0;
    this.bannerText = null;
    this.bannerRemainingSec = 0;
    this.objectiveText = '';
    this.subObjectiveText = null;
    this.activeCameraCue = null;
    this.activeActorPoses = [];
    this.letterboxWeight = 0;
    this.scheduledVfx = [];
    this.scheduledAudio = [];
    if (!preserveFlags) {
      this.flags = { ...DEFAULT_STORY_FLAGS };
    }
  }
}
