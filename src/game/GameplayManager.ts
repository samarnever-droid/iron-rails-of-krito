import * as THREE from 'three';
import type {
  ChapterConfig,
  ChapterId,
  ControlSettings,
  GamePhase,
  GrappleLockIndicator,
  HudSnapshot,
  ObjectiveStepItem,
  RunSummary,
  SaveData,
  ScreenProjection,
  Vec3,
  VirtualAction,
  WorldDamagePopup,
} from './types';
import {
  CHAPTERS,
  DEFAULT_CONTROL_SETTINGS,
  getChapterById,
  getDefaultSaveData,
  getNextChapterId,
} from './chapters';
import { computeChapterRank, computeHunterRank } from './physics';
import { InputController } from './InputController';
import { CameraDirector } from './CameraDirector';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { GameFeel } from '../core/GameFeel';
import type { LightingRig } from '../core/LightingRig';
import { SeededRng, reseedAllRng } from '../core/SeededRng';
import type { AssetRegistry } from '../assets/AssetRegistry';
import type { StoryDirector } from '../story/StoryDirector';
import type { VfxManager, VfxPlayerState } from '../vfx/VfxManager';
import type { GameAudioSystem } from '../audio/GameAudioSystem';
import { PlayerController, TitanEntity } from '../entities';
import {
  createSceneForChapter,
  createTitleBackdropScene,
  FrontierModesScene,
  Scene3GarrisonYard,
  type IRailScene,
} from '../scenes';

export interface GameplayManagerOptions {
  canvas: HTMLElement;
  camera: THREE.PerspectiveCamera;
  opaqueGroup: THREE.Group;
  vfxGroup: THREE.Group;
  bus: EventBus<GameEventMap>;
  assets: AssetRegistry;
  lighting: LightingRig;
  feel: GameFeel;
  story: StoryDirector;
  rng?: SeededRng;
  vfx?: VfxManager | null;
  audio?: GameAudioSystem | null;
  saveData?: SaveData;
  onHudSnapshot?: (snapshot: HudSnapshot) => void;
  onRunComplete?: (summary: RunSummary) => void;
  onPhaseChange?: (prev: GamePhase, next: GamePhase) => void;
  onSubModalChange?: (modal: 'none' | 'chapters' | 'codex' | 'armory' | 'settings' | 'controls') => void;
}

interface ActivePopup {
  id: number;
  worldPos: Vec3;
  text: string;
  tone: 'normal' | 'crit' | 'devastating' | 'score';
  age: number;
  duration: number;
}

export const QA_AVAILABLE_STATES = [
  'title',
  'chapter-select',
  'codex',
  'scene-1a-feast',
  'scene-1a-hallway',
  'scene-1a-almirah',
  'scene-1b-rubble',
  'scene-1b-qte',
  'scene-2-train',
  'scene-3-training',
  'scene-3-combat',
  'pause',
  'victory',
] as const;

/**
 * Central gameplay orchestrator tying InputController, CameraDirector, PlayerController,
 * active IRailScene, TitanEntity waves, RailwayCannon artillery, StoryDirector, VfxManager,
 * and GameAudioSystem cleanly together for GameCoordinator & React HUD.
 */
export class GameplayManager {
  readonly input: InputController;
  readonly cameraDirector: CameraDirector;
  readonly player: PlayerController;

  private readonly opaqueGroup: THREE.Group;
  private readonly vfxGroup: THREE.Group;
  private readonly bus: EventBus<GameEventMap>;
  private readonly assets: AssetRegistry;
  private readonly lighting: LightingRig;
  private readonly feel: GameFeel;
  private readonly story: StoryDirector;
  private readonly rng: SeededRng;
  private readonly vfx: VfxManager | null;
  private readonly audio: GameAudioSystem | null;

  private readonly onHudSnapshot?: (snapshot: HudSnapshot) => void;
  private readonly onRunComplete?: (summary: RunSummary) => void;
  private readonly onPhaseChange?: (prev: GamePhase, next: GamePhase) => void;
  private readonly onSubModalChange?: (modal: 'none' | 'chapters' | 'codex' | 'armory' | 'settings' | 'controls') => void;

  private save: SaveData;
  private controls: ControlSettings;
  private phase: GamePhase = 'title';
  private prePausePhase: GamePhase = 'playing';
  private chapterId: ChapterId = 'scene_1a_krito_feast';
  private chapterCfg: ChapterConfig = CHAPTERS[0];

  private activeScene: IRailScene | null = null;
  private titans: TitanEntity[] = [];
  private loadSeq = 0;

  // Run score, combo, popups, objective tracking
  private elapsedRunSec = 0;
  private score = 0;
  private kills = 0;
  private totalTargets = 0;
  private waveNumber = 1;
  private relicsFound = 0;
  private totalRelics = 0;
  private combo = 0;
  private comboTimer = 0;
  private damageFlash = 0;
  private lastCauseOfDefeat = '';
  private lastRunSummary: RunSummary | null = null;
  private callout: { text: string; tier: 'normal' | 'crit' | 'devastating'; id: number; timer: number } | null = null;
  private nextPopupId = 1;
  private popups: ActivePopup[] = [];

  // Scene 3 tutorial milestones
  private hookedOnce = false;
  private wallKickedOnce = false;
  private ringsCleared = 0;
  private colossusArmorNotified = false;
  private autoCannonTimer = 0;

  // Reusable vectors
  private readonly tmpCamFwd: Vec3 = { x: 0, y: 0, z: -1 };
  private readonly tmpCamRight: Vec3 = { x: 1, y: 0, z: 0 };
  private readonly unsubs: Array<() => void> = [];
  private disposed = false;

  constructor(options: GameplayManagerOptions) {
    this.opaqueGroup = options.opaqueGroup;
    this.vfxGroup = options.vfxGroup;
    this.bus = options.bus;
    this.assets = options.assets;
    this.lighting = options.lighting;
    this.feel = options.feel;
    this.story = options.story;
    this.rng = options.rng ?? new SeededRng(1337);
    this.vfx = options.vfx ?? null;
    this.audio = options.audio ?? null;
    this.onHudSnapshot = options.onHudSnapshot;
    this.onRunComplete = options.onRunComplete;
    this.onPhaseChange = options.onPhaseChange;
    this.onSubModalChange = options.onSubModalChange;

    this.save = options.saveData ?? getDefaultSaveData();
    this.controls = { ...DEFAULT_CONTROL_SETTINGS, ...this.save.controls };

    this.input = new InputController(options.canvas, this.controls);
    this.cameraDirector = new CameraDirector(options.camera, this.feel, this.bus);
    this.player = new PlayerController(this.assets, this.bus, this.save.upgrades);

    this.bindSubsystems();
  }

  private bindSubsystems(): void {
    this.unsubs.push(
      this.story.onActorPoseCue((poses) => {
        this.activeScene?.applyStoryPoses?.(poses);
        for (let i = 0; i < poses.length; i++) {
          const p = poses[i];
          if (p.actorId === 'kreepa' && this.player.mode === 'cutscene') {
            this.player.actor.applyStoryPoseCue(p);
            if (p.position) {
              this.player.pos = { ...p.position };
            }
          }
        }
      }),
      this.story.onVfxCue((spec) => {
        this.activeScene?.handleStoryCue?.(spec.cue, spec.position, spec.intensity);
        if (spec.cue === 'stampede_silhouettes' || spec.cue === 'window_stampede') {
          this.lighting.setStampedeFlare(0.95);
        }
      }),
      this.story.onFlagsChange((flags) => {
        this.player.setHiddenKnife(flags.hasHiddenKnife, false);
        if (flags.hasGasRig && !this.player.hasGasRig) {
          this.player.setEquipment(true, this.player.hasBlades);
        }
        if (flags.hasBlades && !this.player.hasBlades) {
          this.player.setEquipment(this.player.hasGasRig, true);
        }
      }),
      this.story.onSceneComplete((ev) => {
        if (this.phase === 'victory' || this.phase === 'defeat' || this.phase === 'title') return;
        if (ev.chapterId === 'scene_3_garrison_yard') {
          this.finishRun('victory');
          return;
        }
        if (ev.nextChapterId) {
          void this.startChapter(ev.nextChapterId);
        } else {
          this.finishRun('victory');
        }
      }),
      this.bus.on('ui:startChapter', ({ chapterId }) => {
        void this.startChapter(chapterId);
      }),
      this.bus.on('ui:pauseToggle', () => {
        this.togglePause();
      }),
      this.bus.on('ui:restart', () => {
        void this.startChapter(this.chapterId);
      }),
      this.bus.on('ui:returnTitle', () => {
        void this.enterTitleScreen();
      }),
      this.bus.on('ui:skipCutscene', () => {
        this.syncModeFromStory();
        this.emitHudSnapshot();
      }),
      this.bus.on('combat:playerHurt', ({ cause }) => {
        this.damageFlash = 0.85;
        this.lastCauseOfDefeat = cause;
      }),
      this.bus.on('story:almirahCrash', ({ position }) => {
        this.activeScene?.handleStoryCue?.('almirah_crash', position, 1.0);
      }),
      this.bus.on('story:beamFall', ({ position, beamIndex }) => {
        this.activeScene?.handleStoryCue?.(`beam_fall_${beamIndex}`, position, 1.0);
      }),
    );
  }

  // ── PUBLIC LIFECYCLE & CONFIGURATION ────────────────────────────────────────

  async init(): Promise<void> {
    await this.player.init(false);
    await this.enterTitleScreen();
  }

  getPhase(): GamePhase {
    return this.phase;
  }

  getChapterId(): ChapterId {
    return this.chapterId;
  }

  getLastRunSummary(): RunSummary | null {
    return this.lastRunSummary;
  }

  getActiveEntityCount(): number {
    return this.titans.filter((t) => t.isAlive()).length + 1;
  }

  updateSaveData(save: SaveData): void {
    this.save = save;
    this.player.applyUpgrades(save.upgrades);
    this.setControls(save.controls);
  }

  setControls(settings: Partial<ControlSettings>): void {
    this.controls = { ...this.controls, ...settings };
    this.input.setSettings(this.controls);
    this.feel.setReducedMotion(this.controls.reducedMotion);
    this.cameraDirector.setReducedMotion(this.controls.reducedMotion);
    this.vfx?.setReducedMotion(this.controls.reducedMotion);
    this.audio?.applyControlSettings(this.controls);
  }

  setReducedMotion(on: boolean): void {
    this.setControls({ reducedMotion: on });
  }

  setSeed(seed: number): void {
    reseedAllRng(seed);
    this.rng.setSeed(seed);
    this.vfx?.seed(seed);
    this.audio?.setSeed(seed);
  }

  setVirtualStick(x: number, y: number): void {
    this.input.setVirtualStick(x, y);
  }

  setVirtualAction(action: VirtualAction, active: boolean): void {
    this.input.setVirtualAction(action, active);
  }

  addVirtualLookDelta(dx: number, dy: number): void {
    this.input.addVirtualLookDelta(dx, dy);
  }

  requestPointerLock(): void {
    this.input.requestPointerLock();
  }

  togglePause(): void {
    if (this.phase === 'title' || this.phase === 'victory' || this.phase === 'defeat' || this.phase === 'loading') {
      return;
    }
    if (this.phase === 'paused') {
      this.setPhase(this.prePausePhase);
      this.story.setPaused(false);
      this.audio?.setPaused(false);
    } else {
      this.prePausePhase = this.phase;
      this.setPhase('paused');
      this.story.setPaused(true);
      this.input.clearHeldStates();
      this.input.exitPointerLock();
      this.audio?.setPaused(true);
    }
  }

  // ── SCENE TRANSITIONS (STRICT ZERO-LEAK TEARDOWN) ───────────────────────────

  private teardownActiveScene(): void {
    this.player.releaseAllHooks();
    if (this.player.actor.group.parent) {
      this.player.actor.group.parent.remove(this.player.actor.group);
    }
    if (this.player.vfxGroup.parent) {
      this.player.vfxGroup.parent.remove(this.player.vfxGroup);
    }
    for (let i = 0; i < this.titans.length; i++) {
      this.titans[i].dispose();
    }
    this.titans = [];

    if (this.activeScene) {
      this.activeScene.dispose();
      this.activeScene = null;
    }
    this.vfx?.reset();
    this.feel.reset();
    this.popups = [];
    this.callout = null;
  }

  async enterTitleScreen(): Promise<void> {
    const seq = ++this.loadSeq;
    this.teardownActiveScene();
    this.setPhase('title');
    this.input.setEnabled(false);
    this.input.exitPointerLock();
    this.story.setPaused(true);

    const backdrop = createTitleBackdropScene(this.assets, this.bus, this.rng.fork('title'));
    await backdrop.load();
    if (seq !== this.loadSeq || this.disposed) {
      backdrop.dispose();
      return;
    }

    this.activeScene = backdrop;
    this.opaqueGroup.add(backdrop.opaqueGroup);
    this.vfxGroup.add(backdrop.vfxGroup);

    this.lighting.applyPreset('canyon_rubble');
    this.vfx?.setSceneMood('canyon_rubble');
    this.bus.emit('music:mood', { mood: 'title_theme', fadeSec: 1.4 });
    this.bus.emit('ambience:set', { preset: 'canyon_dusk_ash', intensity: 0.65 });
    this.cameraDirector.setMode('title_orbit');
    this.cameraDirector.snapTo({ x: 18, y: 7.4, z: 22 }, { x: 0, y: 3.6, z: -4 }, 52, 0);
    this.emitHudSnapshot();
  }

  async startChapter(chapterId: ChapterId, options?: { skipStoryAutoStart?: boolean }): Promise<void> {
    const seq = ++this.loadSeq;
    this.teardownActiveScene();
    this.setPhase('loading');

    this.chapterId = chapterId;
    this.chapterCfg = getChapterById(chapterId);
    this.lastRunSummary = null;
    this.elapsedRunSec = 0;
    this.score = 0;
    this.kills = 0;
    this.waveNumber = 1;
    this.relicsFound = 0;
    this.totalRelics = this.chapterCfg.relics.length;
    this.combo = 0;
    this.comboTimer = 0;
    this.damageFlash = 0;
    this.hookedOnce = false;
    this.wallKickedOnce = false;
    this.ringsCleared = 0;
    this.colossusArmorNotified = false;
    this.autoCannonTimer = 0;

    this.bus.emit('scene:load', {
      chapterId: this.chapterCfg.id,
      envId: this.chapterCfg.environmentId,
    });

    const scene = createSceneForChapter(
      chapterId,
      this.assets,
      this.bus,
      this.rng.fork(chapterId),
    );
    await scene.load?.();
    if (seq !== this.loadSeq || this.disposed) {
      scene.dispose();
      return;
    }

    this.activeScene = scene;
    this.opaqueGroup.add(scene.opaqueGroup);
    this.vfxGroup.add(scene.vfxGroup);

    // Mount Kreepa & her Gas Rig cables in open playable scenes (story scenes own their own cast or mirror Kreepa)
    const isActionScene =
      chapterId === 'scene_3_garrison_yard' ||
      chapterId === 'mode_training_yard' ||
      chapterId === 'mode_canyon_breach' ||
      chapterId === 'mode_endless_hunt' ||
      chapterId === 'scene_1a_krito_feast';

    this.player.resetForSpawn(
      scene.spawnPoint,
      scene.spawnYaw,
      this.chapterCfg.startsWithGasRig,
      this.chapterCfg.startsWithBlades,
    );

    if (isActionScene && chapterId !== 'scene_1a_krito_feast') {
      this.opaqueGroup.add(this.player.actor.group);
      this.vfxGroup.add(this.player.vfxGroup);
    }

    this.lighting.applyPreset(this.chapterCfg.environmentId);
    this.vfx?.setSceneMood(chapterId);
    this.story.setPaused(false);
    this.audio?.setPaused(false);

    // Spawn initial targets for Frontier Modes immediately
    if (scene instanceof FrontierModesScene) {
      const waveTitans = scene.createInitialWave(this.rng.fork(`${chapterId}_w1`));
      await this.mountTitans(waveTitans);
      if (seq !== this.loadSeq || this.disposed) return;
      this.totalTargets = waveTitans.length;
    } else if (scene instanceof Scene3GarrisonYard) {
      this.totalTargets = 10; // 4 dummies + Ahil + 4 runners + 1 Colossus
    } else {
      this.totalTargets = 0;
    }

    this.cameraDirector.setAngles(scene.spawnYaw + Math.PI, 0.22);

    if (!options?.skipStoryAutoStart) {
      this.story.loadChapter(chapterId, { autoStart: true });
    }

    this.syncModeFromStory();
    this.input.setEnabled(true);
    this.bus.emit('scene:ready', { chapterId });
    this.emitHudSnapshot();
  }

  private async mountTitans(newTitans: TitanEntity[]): Promise<void> {
    await Promise.all(newTitans.map((t) => t.load()));
    for (let i = 0; i < newTitans.length; i++) {
      const t = newTitans[i];
      this.titans.push(t);
      this.opaqueGroup.add(t.group);
      this.vfxGroup.add(t.vfxGroup);
    }
  }

  private syncModeFromStory(): void {
    const snap = this.story.getSnapshot();
    const activeBeat = snap.qte?.beatId ?? null;

    if (this.phase === 'paused' || this.phase === 'victory' || this.phase === 'defeat' || this.phase === 'title') {
      return;
    }

    if (activeBeat === 'hallway_escape') {
      // Scene 1A Playable 28m Hallway Collapse Sprint!
      if (!this.player.actor.group.parent) {
        this.opaqueGroup.add(this.player.actor.group);
        this.vfxGroup.add(this.player.vfxGroup);
        this.player.resetForSpawn({ x: 0, y: 0, z: -2.2 }, Math.PI, false, false);
        this.player.setHiddenKnife(snap.flags.hasHiddenKnife, false);
      }
      this.player.setMode('hallway_sprint');
      this.cameraDirector.setMode('hallway');
      this.setPhase('playing');
      return;
    }

    if (snap.qte && snap.qte.active) {
      this.player.setMode('cutscene');
      if (this.chapterId === 'scene_1a_krito_feast' && this.player.actor.group.parent) {
        // Prevent duplicate Kreepa mesh during almirah_dive / knife_hide QTEs
        this.player.actor.group.parent.remove(this.player.actor.group);
      }
      this.setPhase('qte');
      return;
    }

    if (snap.isBlockingGameplay) {
      this.player.setMode('cutscene');
      if (this.chapterId === 'scene_1a_krito_feast' && this.player.actor.group.parent) {
        // Let Scene1AKritoFeast's cast Kreepa lead the seated dining shots cleanly
        this.player.actor.group.parent.remove(this.player.actor.group);
      }
      this.setPhase('cutscene');
      return;
    }

    // Live gameplay!
    this.setPhase('playing');
    this.cameraDirector.setMode('action');
    if (this.activeScene instanceof Scene3GarrisonYard && !this.activeScene.rigClaimed) {
      if (this.player.hasGasRig || snap.flags.hasGasRig) {
        this.activeScene.claimGasRig();
        this.player.setEquipment(true, this.player.hasBlades || snap.flags.hasBlades);
        this.player.setMode('gas_rig_combat');
      } else {
        this.player.setMode('garrison_unarmed');
      }
    } else {
      this.player.setMode('gas_rig_combat');
    }
  }

  // ── MAIN PER-FRAME UPDATE LOOP ──────────────────────────────────────────────

  update(dt: number, elapsed: number, rawDt: number): void {
    if (this.disposed) return;

    // 1. Read player input snapshot (even while paused so Escape/P resumes cleanly)
    const inputSnap = this.input.consumeFrameInput(rawDt);

    if (inputSnap.pausePressed) {
      this.togglePause();
    }
    if (inputSnap.mutePressed) {
      this.audio?.toggleMute();
    }
    if (inputSnap.cameraPresetPressed && this.phase === 'playing') {
      this.cameraDirector.cycleDistancePreset();
    }

    if (this.phase === 'title') {
      this.activeScene?.update(rawDt, elapsed);
      this.cameraDirector.update(rawDt);
      this.lighting.update(rawDt, elapsed, { x: 0, y: 0, z: 0 }, this.cameraDirector.camera.position);
      this.vfx?.update(rawDt, this.cameraDirector.camera, { position: { x: 0, y: 2, z: 0 } });
      return;
    }

    if (this.phase === 'paused' || this.phase === 'victory' || this.phase === 'defeat') {
      this.emitHudSnapshot();
      return;
    }

    // 2. Forward cutscene / QTE actions directly into StoryDirector
    if (this.phase === 'cutscene' || this.phase === 'qte') {
      if (inputSnap.qtePressed && this.phase === 'qte') {
        this.story.triggerInteractiveAction();
      } else if (inputSnap.advanceDialoguePressed) {
        this.story.advance();
      }
    }

    // 3. Step StoryDirector & align time dilation (e.g., 0.25x on Knife QTE, 0.32x on Almirah Dive)
    this.story.update(rawDt, {
      playerZ: this.player.pos.z,
    });
    this.feel.setBaseTimeScale(this.story.getRecommendedTimeScale());
    this.syncModeFromStory();

    // 4. Step GameFeel using UNSCALED rawDt
    const feelScale = this.feel.update(rawDt, this.player.speedMs);
    const simDt = Math.min(0.05, dt * feelScale);
    this.elapsedRunSec += simDt;

    // 5. Decay HUD feedback timers
    this.damageFlash = Math.max(0, this.damageFlash - rawDt * 2.2);
    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - rawDt);
      if (this.comboTimer === 0) this.combo = 0;
    }
    if (this.callout) {
      this.callout.timer -= rawDt;
      if (this.callout.timer <= 0) this.callout = null;
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].age += rawDt;
      if (this.popups[i].age >= this.popups[i].duration) {
        this.popups.splice(i, 1);
      }
    }

    // 6. Camera look input (only active in free play)
    if (this.phase === 'playing' && this.player.mode !== 'hallway_sprint') {
      this.cameraDirector.applyLookInput(
        inputSnap.lookDx,
        inputSnap.lookDy,
        this.controls,
        inputSnap.zoomDelta,
      );
    }

    // 7. Player simulation step
    const scene = this.activeScene;
    if (scene) {
      const camFwd = this.cameraDirector.getForward(this.tmpCamFwd);
      const camRight = this.cameraDirector.getRight(this.tmpCamRight);

      const feedback = this.player.update({
        dt: simDt,
        elapsed,
        input: inputSnap,
        cameraForward: camFwd,
        cameraRight: camRight,
        colliders: scene.colliders,
        grappleAnchors: scene.grappleAnchors,
        supplyStations: scene.supplyStations,
        titans: this.titans,
        arenaRadius: scene.arenaRadius,
        hallwayObstacles: scene.getHallwayObstacles?.(),
        unlockedSpells: this.save.unlockedSpells,
      });

      // Stream hallway position to StoryDirector during Scene 1A hallway escape!
      if (this.player.mode === 'hallway_sprint') {
        this.story.updateHallwayPosition(this.player.pos.z);
      }

      // Process player blade hits, score, combo, and damage popups
      this.handlePlayerFeedback(feedback);

      // Update Titans & check incoming attacks
      for (let i = 0; i < this.titans.length; i++) {
        const t = this.titans[i];
        const strike = t.update(simDt, elapsed, this.player.pos, scene.arenaRadius);
        if (strike && this.phase === 'playing') {
          this.player.applyPlayerDamage(strike.damage, strike.sourcePos, strike.cause);
        }
      }

      // Update Scene 3 / Frontier progression, flight rings, sabotage valves, relics, & artillery
      if (scene instanceof Scene3GarrisonYard) {
        this.updateGarrisonAndFrontier(scene, simDt, elapsed, feedback);
      } else {
        scene.update(simDt, elapsed);
      }

      // Check player defeat
      if (this.phase === 'playing' && this.player.hp <= 0) {
        this.finishRun('defeat');
      }
    }

    // 8. Update CameraDirector with UNSCALED rawDt so shake & lock framing stay buttery during hitstop
    const lockedTitan = this.titans.find((t) => t.id === this.player.lockedTitanId && t.isAlive()) ?? null;
    this.cameraDirector.update(rawDt, {
      playerPos: this.player.pos,
      playerVel: this.player.vel,
      wallStanding: this.player.wallStanding,
      wallNormal: this.player.wallNormal,
      lockTargetPos: lockedTitan ? lockedTitan.getNapeWorldPos({ x: 0, y: 0, z: 0 }) : null,
      colliders: this.activeScene?.colliders ?? [],
    });

    // 9. Update LightingRig, VfxManager, and GameAudioSystem
    this.lighting.update(rawDt, elapsed, this.player.pos, this.cameraDirector.camera.position);

    if (this.vfx) {
      const vfxState: VfxPlayerState = {
        position: this.player.pos,
        velocity: this.player.vel,
        forward: this.tmpCamFwd,
        speedMs: this.player.speedMs,
        isBoosting: this.player.mode === 'gas_rig_combat' && inputSnap.boostHeld && this.player.gas > 0.5,
        hasGasRig: this.player.hasGasRig,
        overdriveActive: this.player.overdriveActive,
        jetSocketPos: this.player.actor.getSteamExhaustWorld({ x: 0, y: 0, z: 0 }),
        leftHookSocketPos: this.player.actor.getHookMuzzleWorld('left', { x: 0, y: 0, z: 0 }),
        rightHookSocketPos: this.player.actor.getHookMuzzleWorld('right', { x: 0, y: 0, z: 0 }),
        leftHandPos: this.player.actor.getHandWorld('left', { x: 0, y: 0, z: 0 }),
        rightHandPos: this.player.actor.getHandWorld('right', { x: 0, y: 0, z: 0 }),
        leftHook: this.player.leftHook.active
          ? { active: true, origin: this.player.pos, anchor: this.player.leftHook.anchor, onTitan: this.player.leftHook.targetTitanId !== null }
          : null,
        rightHook: this.player.rightHook.active
          ? { active: true, origin: this.player.pos, anchor: this.player.rightHook.anchor, onTitan: this.player.rightHook.targetTitanId !== null }
          : null,
        titanNapes: this.titans
          .filter((t) => t.isAlive())
          .map((t) => ({
            id: t.id,
            position: t.getNapeWorldPos({ x: 0, y: 0, z: 0 }),
            isBoss: t.isBoss,
            exposed: t.id === this.player.lockedTitanId,
          })),
        trainSpeed: this.chapterId === 'scene_2_armored_train' ? 28 : 0,
      };
      this.vfx.update(rawDt, this.cameraDirector.camera, vfxState);
    }

    if (this.audio) {
      const gasIntensity =
        this.phase === 'playing' && this.player.hasGasRig && inputSnap.boostHeld && this.player.gas > 0.5
          ? 1.0
          : 0.0;
      const reelIntensity =
        this.phase === 'playing' &&
        (this.player.leftHook.active || this.player.rightHook.active) &&
        (inputSnap.reelHeld || this.player.slingActive)
          ? 1.0
          : 0.0;
      this.audio.updateContinuous(gasIntensity, this.player.speedMs, reelIntensity);
    }

    // 10. Push crisp HUD snapshot to React UI
    this.emitHudSnapshot();
  }

  private handlePlayerFeedback(feedback: ReturnType<PlayerController['update']>): void {
    if (feedback.firedHookThisFrame && !this.hookedOnce) {
      this.hookedOnce = true;
      if (this.chapterId === 'scene_3_garrison_yard') {
        this.story.notifyGameplayMilestone('garrison_hooks_fired');
      }
    }
    if (feedback.wallKickedThisFrame) {
      this.wallKickedOnce = true;
    }

    for (let i = 0; i < feedback.hits.length; i++) {
      const h = feedback.hits[i];
      this.combo += 1;
      this.comboTimer = 5.5;
      const pts = Math.round(h.damage * (1 + Math.min(3, this.combo * 0.15)));
      this.score += pts;

      this.spawnPopup(h.worldPos, `${h.damage}`, h.tier);
      this.callout = { text: h.calloutText, tier: h.tier, id: this.nextPopupId++, timer: 1.5 };

      if (h.armorBroken && !this.colossusArmorNotified && this.chapterId === 'scene_3_garrison_yard') {
        this.colossusArmorNotified = true;
        this.story.notifyGameplayMilestone('garrison_colossus_exposed');
      }

      if (h.killed) {
        this.kills += 1;
        this.score += 450;
      }
    }

    // Fire allied Armored Railway Cannon barrage when [G] is pressed!
    if (feedback.artilleryRequested) {
      this.fireAlliedRailwayBarrage();
    }
  }

  private fireAlliedRailwayBarrage(): void {
    const cannon = this.activeScene?.getRailwayCannon?.();
    if (!cannon) return;
    const alive = this.titans.filter((t) => t.isAlive());
    const priorityTarget =
      alive.find((t) => t.isBoss) ??
      alive.find((t) => t.id === this.player.lockedTitanId) ??
      alive[0];
    const impactPos: Vec3 = priorityTarget
      ? { x: priorityTarget.group.position.x, y: 1.0, z: priorityTarget.group.position.z }
      : { x: 0, y: 1.0, z: -56 };

    cannon.fireBarrage({
      impactPos,
      radius: 16.5,
      onImpact: (pos, radius) => {
        for (let i = 0; i < this.titans.length; i++) {
          const t = this.titans[i];
          if (!t.isAlive()) continue;
          const dist = Math.hypot(t.group.position.x - pos.x, t.group.position.z - pos.z);
          if (dist <= radius + t.bodyRadius) {
            const res = t.applyDamage(360, { isNape: false, isArtillery: true, piercesArmor: false });
            this.spawnPopup(
              t.getBodyCenterWorldPos({ x: 0, y: 0, z: 0 }),
              `${res.appliedDamage}`,
              'devastating',
            );
            if (res.armorBroken && !this.colossusArmorNotified) {
              this.colossusArmorNotified = true;
              this.story.notifyGameplayMilestone('garrison_colossus_exposed');
            }
            if (res.killed) {
              this.kills += 1;
              this.score += 550;
            }
          }
        }
      },
    });
  }

  private updateGarrisonAndFrontier(
    scene: Scene3GarrisonYard,
    dt: number,
    elapsed: number,
    feedback: ReturnType<PlayerController['update']>,
  ): void {
    const boss = this.titans.find((t) => t.isBoss && t.isAlive());
    scene.update(dt, elapsed, boss ? boss.getBodyCenterWorldPos({ x: 0, y: 0, z: 0 }) : null);

    // 1. Collect elevated Canyon Relics
    for (let i = 0; i < scene.relics.length; i++) {
      const r = scene.relics[i];
      if (r.collected) continue;
      const d = Math.hypot(
        this.player.pos.x - r.position.x,
        this.player.pos.y + 1.0 - r.position.y,
        this.player.pos.z - r.position.z,
      );
      if (d <= 3.6) {
        r.collected = true;
        r.mesh.visible = false;
        this.relicsFound += 1;
        this.score += 300;
        this.spawnPopup(r.position, `RELIC: ${r.loreTitle}`, 'score');
        if (r.codexId) {
          this.bus.emit('story:codexUnlock', { entryId: r.codexId });
        }
      }
    }

    // 2. Check Aerial Flight Rings (Phase 1 / Training Yard)
    for (let i = 0; i < scene.flightRings.length; i++) {
      const ring = scene.flightRings[i];
      if (ring.passed || !ring.mesh.visible) continue;
      const d = Math.hypot(
        this.player.pos.x - ring.position.x,
        this.player.pos.y + 1.0 - ring.position.y,
        this.player.pos.z - ring.position.z,
      );
      if (d <= ring.radius + 1.2) {
        ring.passed = true;
        ring.mesh.visible = false;
        this.ringsCleared += 1;
        this.score += 200;
        this.player.gas = Math.min(this.player.stats.maxGas, this.player.gas + 25);
        this.bus.emit('rig:ringPass', {
          position: { ...ring.position },
          ringIndex: i,
          totalRings: scene.flightRings.length,
        });
        this.spawnPopup(ring.position, `RING ${this.ringsCleared}/${scene.flightRings.length}`, 'score');
      }
    }

    // 3. Frontier Modes Wave / Victory Management
    if (scene instanceof FrontierModesScene) {
      const aliveCount = this.titans.filter((t) => t.isAlive()).length;
      if (scene.modeId === 'mode_training_yard') {
        if (this.ringsCleared >= scene.flightRings.length && aliveCount === 0) {
          this.finishRun('victory');
        }
      } else if (scene.modeId === 'mode_canyon_breach') {
        if (aliveCount === 0) {
          this.finishRun('victory');
        }
      } else if (scene.modeId === 'mode_endless_hunt') {
        if (aliveCount === 0) {
          this.waveNumber += 1;
          const nextWave = scene.createEndlessWave(
            this.waveNumber,
            this.rng.fork(`endless_w${this.waveNumber}`),
          );
          void this.mountTitans(nextWave);
          this.totalTargets += nextWave.length;
          this.callout = {
            text: `WAVE ${this.waveNumber} — SOUTHERN STAMPEDE!`,
            tier: 'crit',
            id: this.nextPopupId++,
            timer: 2.6,
          };
        }
      }
      return;
    }

    // 4. Story Scene 3 Continuous 4-Phase Campaign Progression!
    if (scene.phase === 1) {
      // Phase 3.1: Claim Gas Rig at Quartermaster Rack -> pass 5 aerial flight rings
      if (!scene.rigClaimed) {
        const dRack = Math.hypot(
          this.player.pos.x - scene.gasRigRackPos.x,
          this.player.pos.z - scene.gasRigRackPos.z,
        );
        if (dRack <= 3.6) {
          scene.claimGasRig();
          this.player.setEquipment(true, false);
          this.player.setMode('gas_rig_combat');
          this.story.notifyGameplayMilestone('garrison_rig_equipped');
          this.callout = { text: 'GAS RIG EQUIPPED — FLY THROUGH 5 RINGS!', tier: 'crit', id: this.nextPopupId++, timer: 2.4 };
        }
      } else if (this.ringsCleared >= scene.flightRings.length) {
        scene.setPhase(2);
        this.story.notifyGameplayMilestone('garrison_rings_cleared');
        this.callout = { text: 'CLAIM TWIN BLADES AT WEAPON RACK', tier: 'crit', id: this.nextPopupId++, timer: 2.6 };
      }
    } else if (scene.phase === 2) {
      // Phase 3.2: Claim Twin Blades -> spawn & sever 4 Timber Dummies
      if (!scene.bladesClaimed) {
        const dRack = Math.hypot(
          this.player.pos.x - scene.weaponRackPos.x,
          this.player.pos.z - scene.weaponRackPos.z,
        );
        if (dRack <= 3.8) {
          scene.claimBlades();
          this.player.setEquipment(true, true);
          this.story.notifyGameplayMilestone('garrison_blades_claimed');
          const dummies = scene.spawnTitansForPhase(2, this.rng.fork('s3_p2'));
          void this.mountTitans(dummies);
        }
      } else if (this.titans.length > 0 && this.titans.every((t) => !t.isAlive())) {
        scene.setPhase(3);
        this.story.notifyGameplayMilestone('garrison_dummies_cleared');
        this.story.notifyGameplayMilestone('garrison_ahil_sabotage');
        const ahilWave = scene.spawnTitansForPhase(3, this.rng.fork('s3_p3'));
        void this.mountTitans(ahilWave);
        this.callout = { text: 'AHIL SABOTAGE AMBUSH — SHATTER VALVES & REPEL AHIL!', tier: 'devastating', id: this.nextPopupId++, timer: 2.8 };
      }
    } else if (scene.phase === 3) {
      // Phase 3.3: Ahil's Sabotage Steam Geysers & Rival Skirmish
      for (const v of scene.sabotageValves) {
        if (v.state === 'erupting') {
          const dVal = Math.hypot(this.player.pos.x - v.position.x, this.player.pos.z - v.position.z);
          if (dVal <= 2.4 && this.player.pos.y < 14) {
            // Superheated steam geyser blasts Kreepa skyward!
            this.player.vel.y = Math.max(this.player.vel.y, 18.5);
            this.player.grounded = false;
            this.player.applyPlayerDamage(8, v.position, 'Sabotaged Gas Valve Rupture');
          }
          // Slashing near a sabotaged valve shatters it!
          if (dVal <= 5.2 && (feedback.hits.length > 0 || this.player.speedMs > 18)) {
            if (scene.damageSabotageValve(v.id, 100)) {
              this.spawnPopup(v.position, 'VALVE SHATTERED', 'crit');
            }
          }
        }
      }
      const ahilAlive = this.titans.some((t) => t.isRival && t.isAlive());
      if (!ahilAlive) {
        for (const v of scene.sabotageValves) {
          if (v.state !== 'destroyed') scene.damageSabotageValve(v.id, 100);
        }
        scene.setPhase(4);
        this.story.notifyGameplayMilestone('garrison_ahil_repelled');
        this.story.notifyGameplayMilestone('garrison_breach_started');
        this.bus.emit('music:mood', { mood: 'breach_combat', fadeSec: 1.0 });
        const breachWave = scene.spawnTitansForPhase(4, this.rng.fork('s3_p4'));
        void this.mountTitans(breachWave);
        this.player.artilleryCharge = 100; // Ready to call Armored Railway Cannon immediately!
        this.callout = {
          text: 'SOUTHERN BREACH! PRESS [G] FOR RAILWAY ARTILLERY!',
          tier: 'devastating',
          id: this.nextPopupId++,
          timer: 3.2,
        };
      }
    } else if (scene.phase === 4) {
      // Phase 3.4: Southern Breach Climax (4 Runners + 15m Armored Colossus + Allied Cannon!)
      this.autoCannonTimer += dt;
      if (this.autoCannonTimer >= 16.0) {
        this.autoCannonTimer = 0;
        this.fireAlliedRailwayBarrage();
      }
      const breachAlive = this.titans.some(
        (t) => (t.archetype === 'titan_runner' || t.archetype === 'titan_colossus') && t.isAlive(),
      );
      if (this.titans.some((t) => t.isBoss) && !breachAlive) {
        scene.setPhase(5);
        this.story.notifyGameplayMilestone('garrison_breach_victory');
        this.finishRun('victory');
      }
    }
  }

  private finishRun(outcome: 'victory' | 'defeat'): void {
    if (this.phase === 'victory' || this.phase === 'defeat') return;
    this.setPhase(outcome);
    this.input.clearHeldStates();
    this.input.exitPointerLock();
    this.audio?.silenceContinuous();
    this.bus.emit('music:mood', {
      mood: outcome === 'victory' ? 'victory_stinger' : 'defeat_stinger',
      fadeSec: 0.6,
    });

    const rank = computeChapterRank(
      this.elapsedRunSec,
      this.chapterCfg.parTimeSeconds,
      this.player.damageTaken,
      this.player.peakSpeedMs,
    );
    const prevBest = this.save.bestScores[this.chapterId] ?? 0;
    const meritEarned =
      outcome === 'victory'
        ? this.chapterCfg.meritReward + (rank === 'S' ? 120 : rank === 'A' ? 60 : 0)
        : Math.round(this.score * 0.05);
    const xpEarned = outcome === 'victory' ? 180 + this.kills * 45 : 40 + this.kills * 20;

    const summary: RunSummary = {
      outcome,
      chapterId: this.chapterId,
      chapterTitle: this.chapterCfg.title,
      causeOfDefeat: outcome === 'defeat' ? this.lastCauseOfDefeat || 'Overwhelmed by the Southern Stampede' : undefined,
      kills: this.kills,
      totalTargets: Math.max(this.kills, this.totalTargets),
      relicsFound: this.relicsFound,
      totalRelics: this.totalRelics,
      clearTimeSeconds: Math.round(this.elapsedRunSec * 10) / 10,
      score: this.score,
      bestScore: Math.max(prevBest, this.score),
      peakSpeedMs: Math.round(this.player.peakSpeedMs * 10) / 10,
      damageTaken: this.player.damageTaken,
      meritEarned,
      xpEarned,
      rank,
      nextChapterId: outcome === 'victory' ? getNextChapterId(this.chapterId) : null,
    };

    this.lastRunSummary = summary;
    this.onRunComplete?.(summary);
    this.emitHudSnapshot();
  }

  // ── DETERMINISTIC QA TEST STATES (SECTION 9.1 OF ARCHITECTURE.MD) ───────────

  getAvailableTestStates(): string[] {
    return [...QA_AVAILABLE_STATES];
  }

  async applyTestState(name: string): Promise<{ state: string }> {
    this.setSeed(1337);
    this.onSubModalChange?.('none');

    if (name === 'title') {
      await this.enterTitleScreen();
      return { state: name };
    }

    if (name === 'chapter-select') {
      await this.enterTitleScreen();
      this.onSubModalChange?.('chapters');
      return { state: name };
    }

    if (name === 'codex') {
      await this.enterTitleScreen();
      this.onSubModalChange?.('codex');
      return { state: name };
    }

    if (name === 'scene-1a-feast' || name === 'scene-1a-knife' || name === 'scene-1a-almirah') {
      await this.startChapter('scene_1a_krito_feast', { skipStoryAutoStart: true });
      this.story.jumpToQaState(name);
      this.activeScene?.applyQaPreset?.(name);
      const cue = this.story.getActiveCameraCue();
      if (cue) this.cameraDirector.snapTo(cue.position, cue.target, cue.fov, cue.dutchRollDeg ?? 0);
      this.syncModeFromStory();
      this.updateOneDeterministicVisualTick();
      return { state: name };
    }

    if (name === 'scene-1a-hallway') {
      await this.startChapter('scene_1a_krito_feast', { skipStoryAutoStart: true });
      this.story.jumpToQaState('scene-1a-hallway');
      this.activeScene?.applyQaPreset?.('scene-1a-hallway');
      if (!this.player.actor.group.parent) {
        this.opaqueGroup.add(this.player.actor.group);
        this.vfxGroup.add(this.player.vfxGroup);
      }
      this.player.resetForSpawn({ x: 0.45, y: 0, z: -11.5 }, Math.PI, false, false);
      this.player.vel = { x: 0, y: 0, z: -9.5 };
      this.player.setMode('hallway_sprint');
      this.player.actor.playAnimation('run');
      this.cameraDirector.setMode('hallway');
      this.cameraDirector.snapTo({ x: 0.35, y: 1.95, z: -7.8 }, { x: 0.0, y: 1.35, z: -22.5 }, 74, 2.5);
      this.setPhase('playing');
      this.updateOneDeterministicVisualTick();
      return { state: name };
    }

    if (name === 'scene-1b-rubble' || name === 'scene-1b-qte') {
      await this.startChapter('scene_1b_railway_rubble', { skipStoryAutoStart: true });
      this.story.jumpToQaState(name);
      this.activeScene?.applyQaPreset?.(name);
      const cue = this.story.getActiveCameraCue();
      if (cue) this.cameraDirector.snapTo(cue.position, cue.target, cue.fov, cue.dutchRollDeg ?? 0);
      this.syncModeFromStory();
      this.updateOneDeterministicVisualTick();
      return { state: name };
    }

    if (name === 'scene-2-train' || name === 'scene-2-skirt') {
      await this.startChapter('scene_2_armored_train', { skipStoryAutoStart: true });
      this.story.jumpToQaState(name);
      this.activeScene?.applyQaPreset?.(name);
      const cue = this.story.getActiveCameraCue();
      if (cue) this.cameraDirector.snapTo(cue.position, cue.target, cue.fov, cue.dutchRollDeg ?? 0);
      this.syncModeFromStory();
      this.updateOneDeterministicVisualTick();
      return { state: name };
    }

    if (name === 'scene-3-training' || name === 'pause') {
      await this.startChapter('scene_3_garrison_yard', { skipStoryAutoStart: true });
      this.story.jumpToQaState('scene-3-training');
      if (this.activeScene instanceof Scene3GarrisonYard) {
        this.activeScene.applyQaPreset('scene-3-training');
        const dummies = this.activeScene.spawnTitansForPhase(2, this.rng.fork('qa_training'));
        await this.mountTitans(dummies);
      }
      this.player.resetForSpawn({ x: -3.5, y: 9.2, z: 2.5 }, Math.PI, true, true);
      this.player.vel = { x: 4.5, y: 3.2, z: -34.0 };
      this.player.speedMs = 34.4;
      this.player.setMode('gas_rig_combat');
      this.player.actor.playAnimation('air_glide');
      this.player.leftHook = {
        active: true,
        anchor: { x: -24, y: 18.8, z: -18 },
        ropeLength: 28,
        targetTitanId: null,
        targetPart: 'world',
      };
      this.player.rightHook = {
        active: true,
        anchor: { x: 24, y: 18.8, z: -18 },
        ropeLength: 32,
        targetTitanId: null,
        targetPart: 'world',
      };
      this.cameraDirector.setMode('action');
      this.cameraDirector.snapTo({ x: -1.8, y: 11.4, z: 10.5 }, { x: -3.0, y: 10.5, z: -16.0 }, 74, -4);
      this.setPhase(name === 'pause' ? 'paused' : 'playing');
      this.updateOneDeterministicVisualTick();
      return { state: name };
    }

    if (name === 'scene-3-combat' || name === 'victory') {
      await this.startChapter('scene_3_garrison_yard', { skipStoryAutoStart: true });
      this.story.jumpToQaState('scene-3-combat');
      if (this.activeScene instanceof Scene3GarrisonYard) {
        this.activeScene.applyQaPreset('scene-3-combat');
        const breach = this.activeScene.spawnTitansForPhase(4, this.rng.fork('qa_combat'));
        await this.mountTitans(breach);
      }
      const boss = this.titans.find((t) => t.isBoss);
      this.player.resetForSpawn({ x: -5.5, y: 11.8, z: -56.0 }, Math.PI, true, true);
      this.player.vel = { x: 6.5, y: 2.4, z: -42.0 };
      this.player.speedMs = 42.6;
      this.player.artilleryCharge = 100;
      this.player.lockedTitanId = boss?.id ?? null;
      this.player.setMode('gas_rig_combat');
      this.player.actor.playAnimation('spin_cleave');
      this.player.strikeRing = { progress: 0.86, zone: 'perfect', isFlank: true };
      this.score = 6450;
      this.kills = 4;
      this.combo = 5;
      this.comboTimer = 4.2;
      this.cameraDirector.setMode('action');
      this.cameraDirector.snapTo({ x: -11.5, y: 13.8, z: -46.0 }, { x: 0, y: 11.5, z: -68.0 }, 76, -5);
      if (name === 'victory') {
        this.elapsedRunSec = 94.2;
        this.player.peakSpeedMs = 58.4;
        this.kills = 10;
        this.relicsFound = 3;
        this.finishRun('victory');
      } else {
        this.setPhase('playing');
      }
      this.updateOneDeterministicVisualTick();
      return { state: name };
    }

    return { state: name };
  }

  private updateOneDeterministicVisualTick(): void {
    this.activeScene?.update(0.016, 1.0);
    this.player.actor.update(0.016, 1.0, this.player.vel);
    this.lighting.update(0.016, 1.0, this.player.pos, this.cameraDirector.camera.position);
    this.vfx?.update(0.016, this.cameraDirector.camera, {
      position: this.player.pos,
      velocity: this.player.vel,
      speedMs: this.player.speedMs,
      hasGasRig: this.player.hasGasRig,
      isBoosting: this.player.speedMs > 28,
      leftHook: this.player.leftHook.active
        ? { active: true, origin: this.player.pos, anchor: this.player.leftHook.anchor, onTitan: false }
        : null,
      rightHook: this.player.rightHook.active
        ? { active: true, origin: this.player.pos, anchor: this.player.rightHook.anchor, onTitan: false }
        : null,
    });
    this.emitHudSnapshot();
  }

  // ── HUD SNAPSHOT & PROJECTION ───────────────────────────────────────────────

  private spawnPopup(
    worldPos: Vec3,
    text: string,
    tone: 'normal' | 'crit' | 'devastating' | 'score',
  ): void {
    this.popups.push({
      id: this.nextPopupId++,
      worldPos: { ...worldPos },
      text,
      tone,
      age: 0,
      duration: 1.05,
    });
    if (this.popups.length > 10) {
      this.popups.shift();
    }
  }

  private buildObjectiveSteps(): ObjectiveStepItem[] {
    if (this.chapterId === 'scene_1a_krito_feast' && this.player.mode === 'hallway_sprint') {
      return [
        {
          id: 'hallway_run',
          label: 'Sprint down collapsing hallway & dodge or vault beams',
          keyHint: 'WASD+SHIFT+SPACE',
          completed: this.player.pos.z <= -21.5,
          progressText: `${Math.max(0, Math.round(21.5 + this.player.pos.z))}m`,
        },
      ];
    }

    if (this.activeScene instanceof FrontierModesScene) {
      const alive = this.titans.filter((t) => t.isAlive()).length;
      if (this.activeScene.modeId === 'mode_training_yard') {
        return [
          {
            id: 'rings',
            label: 'Fly through Aerial Gate Rings',
            keyHint: 'Q/E+SHIFT',
            completed: this.ringsCleared >= this.activeScene.flightRings.length,
            progressText: `${this.ringsCleared}/${this.activeScene.flightRings.length}`,
          },
          {
            id: 'dummies',
            label: 'Sever Timber Titan Dummies',
            keyHint: 'TAB+LMB',
            completed: alive === 0,
            progressText: `${this.totalTargets - alive}/${this.totalTargets}`,
          },
        ];
      }
      return [
        {
          id: 'wave',
          label:
            this.activeScene.modeId === 'mode_endless_hunt'
              ? `Survive Stampede Wave ${this.waveNumber}`
              : 'Defend the Armored Railway Spur',
          keyHint: 'G ARTILLERY',
          completed: false,
          progressText: `${alive} left`,
        },
      ];
    }

    if (this.activeScene instanceof Scene3GarrisonYard) {
      const s = this.activeScene;
      if (s.phase === 1) {
        return [
          { id: 'equip_rig', label: 'Claim Gas Rig at Quartermaster Rack', keyHint: 'WALK', completed: s.rigClaimed },
          { id: 'hooks', label: 'Fire Left / Right Grapple Hooks', keyHint: 'Q / E', completed: this.hookedOnce },
          {
            id: 'rings',
            label: 'Fly through Aerial Training Rings',
            keyHint: 'SHIFT',
            completed: this.ringsCleared >= s.flightRings.length,
            progressText: `${this.ringsCleared}/${s.flightRings.length}`,
          },
          { id: 'wall_kick', label: 'Wall-Run & Wall-Kick a Tower', keyHint: 'SPACE', completed: this.wallKickedOnce },
        ];
      }
      if (s.phase === 2) {
        const alive = this.titans.filter((t) => t.isDummy && t.isAlive()).length;
        return [
          { id: 'claim_blades', label: 'Claim Twin Steel Blades', keyHint: 'WALK', completed: s.bladesClaimed },
          {
            id: 'sever_dummies',
            label: 'Sever Timber Titan Napes (Gold Ring)',
            keyHint: 'TAB+LMB',
            completed: s.bladesClaimed && alive === 0,
            progressText: s.bladesClaimed ? `${4 - alive}/4` : '0/4',
          },
        ];
      }
      if (s.phase === 3) {
        const valvesLeft = s.sabotageValves.filter((v) => v.state !== 'destroyed').length;
        const ahilAlive = this.titans.some((t) => t.isRival && t.isAlive());
        return [
          { id: 'valves', label: 'Shatter Sabotaged Gas Valves', keyHint: 'LMB', completed: valvesLeft === 0, progressText: `${2 - valvesLeft}/2` },
          { id: 'ahil', label: 'Repel Corporal Ahil', keyHint: 'TAB+LMB', completed: !ahilAlive },
        ];
      }
      if (s.phase === 4) {
        const breachLeft = this.titans.filter((t) => t.isAlive()).length;
        return [
          { id: 'cannon', label: 'Call Armored Railway Cannon Volley', keyHint: 'G', completed: this.colossusArmorNotified },
          { id: 'breach', label: 'Slay Southern Breach & Colossus', keyHint: 'LMB', completed: breachLeft === 0, progressText: `${breachLeft} left` },
        ];
      }
    }

    return [];
  }

  getHudSnapshot(): HudSnapshot {
    const storySnap = this.story.getSnapshot();
    const hunterRank = computeHunterRank(this.save.hunterXp);

    const leftCandidate: ScreenProjection | null = this.player.leftCandidate
      ? this.cameraDirector.projectWorldToScreen(this.player.leftCandidate.position, 'Q')
      : null;
    const rightCandidate: ScreenProjection | null = this.player.rightCandidate
      ? this.cameraDirector.projectWorldToScreen(this.player.rightCandidate.position, 'E')
      : null;

    let grappleLock: GrappleLockIndicator | null = null;
    if (leftCandidate?.visible && this.player.leftCandidate) {
      grappleLock = {
        x: leftCandidate.x,
        y: leftCandidate.y,
        distance: leftCandidate.distance,
        inRange: this.player.leftCandidate.distance <= this.player.stats.maxHookRange,
        side: 'left',
      };
    } else if (rightCandidate?.visible && this.player.rightCandidate) {
      grappleLock = {
        x: rightCandidate.x,
        y: rightCandidate.y,
        distance: rightCandidate.distance,
        inRange: this.player.rightCandidate.distance <= this.player.stats.maxHookRange,
        side: 'right',
      };
    }

    const lockedTitan = this.titans.find((t) => t.id === this.player.lockedTitanId && t.isAlive()) ?? null;
    const napeTarget: ScreenProjection | null = lockedTitan
      ? this.cameraDirector.projectWorldToScreen(
          lockedTitan.getNapeWorldPos({ x: 0, y: 0, z: 0 }),
          lockedTitan.isBoss ? 'COLOSSUS NAPE' : 'NAPE',
        )
      : null;

    const activeBoss = this.titans.find((t) => (t.isBoss || t.isRival) && t.isAlive()) ?? null;

    const worldPopups: WorldDamagePopup[] = [];
    for (let i = 0; i < this.popups.length; i++) {
      const p = this.popups[i];
      const proj = this.cameraDirector.projectWorldToScreen({
        x: p.worldPos.x,
        y: p.worldPos.y + p.age * 2.2,
        z: p.worldPos.z,
      });
      if (proj.visible) {
        worldPopups.push({
          id: p.id,
          x: proj.x,
          y: proj.y,
          text: p.text,
          tone: p.tone,
          progress: Math.min(1, p.age / p.duration),
        });
      }
    }

    // Rotate titan & relic radar offsets relative to camera yaw so "up" on radar = forward!
    const cosY = Math.cos(this.cameraDirector.getYaw());
    const sinY = Math.sin(this.cameraDirector.getYaw());
    const toRadar = (wx: number, wz: number) => {
      const rx = wx - this.player.pos.x;
      const rz = wz - this.player.pos.z;
      return {
        dx: rx * cosY - rz * sinY,
        dz: rx * sinY + rz * cosY,
      };
    };

    const titanRadar = this.titans
      .filter((t) => t.isAlive())
      .map((t) => {
        const rel = toRadar(t.group.position.x, t.group.position.z);
        return {
          dx: rel.dx,
          dz: rel.dz,
          isBoss: t.isBoss,
          isRival: t.isRival,
          isDummy: t.isDummy,
        };
      });

    const relicRadar =
      this.activeScene instanceof Scene3GarrisonYard
        ? this.activeScene.relics
            .filter((r) => !r.collected)
            .map((r) => toRadar(r.position.x, r.position.z))
        : [];

    const isStoryOnly = this.chapterCfg.isStoryScene;
    const cleanSubObjective =
      storySnap.subObjectiveText &&
      storySnap.subObjectiveText.trim().length > 0 &&
      !/^[-\u2014\s]+$/.test(storySnap.subObjectiveText)
        ? storySnap.subObjectiveText.trim()
        : null;

    return {
      phase: this.phase,
      chapterId: this.chapterId,
      chapterIndex: this.chapterCfg.index,
      chapterTitle: this.chapterCfg.title,
      sceneBanner: storySnap.banner,
      objectiveText: storySnap.objectiveText || this.chapterCfg.objectiveLabel,
      subObjectiveText: cleanSubObjective,
      isStoryScene: isStoryOnly,
      hasGasRig: isStoryOnly ? false : this.player.hasGasRig,
      hasBlades: isStoryOnly ? false : this.player.hasBlades,
      hasHiddenKnife: this.player.hasHiddenKnife,
      kills: isStoryOnly ? 0 : this.kills,
      totalTargets: isStoryOnly ? 0 : this.totalTargets,
      waveNumber: this.waveNumber,
      relicsFound: isStoryOnly ? 0 : this.relicsFound,
      totalRelics: isStoryOnly ? 0 : this.totalRelics,
      hunterRankTitle: hunterRank.title,
      hunterXp: this.save.hunterXp,
      hp: Math.round(this.player.hp),
      maxHp: this.player.stats.maxHp,
      gas: isStoryOnly ? 0 : Math.round(this.player.gas),
      maxGas: this.player.stats.maxGas,
      bladeDurability: isStoryOnly ? 0 : Math.round(this.player.bladeDurability),
      maxBladeDurability: this.player.stats.maxBladeDurability,
      spareBlades: isStoryOnly ? 0 : this.player.spareBlades,
      maxSpareBlades: this.player.stats.maxSpareBlades,
      speedMs: isStoryOnly && this.player.mode !== 'hallway_sprint' ? 0 : Math.round(this.player.speedMs * 10) / 10,
      altitude: isStoryOnly ? 0 : Math.max(0, Math.round(this.player.pos.y * 10) / 10),
      wallStanding: isStoryOnly ? false : this.player.wallStanding,
      score: isStoryOnly ? 0 : this.score,
      combo: isStoryOnly ? 0 : this.combo,
      comboTimer: isStoryOnly ? 0 : this.comboTimer,
      elapsedSeconds: Math.round(this.elapsedRunSec * 10) / 10,
      activeSpell: this.player.activeSpell,
      unlockedSpells: this.save.unlockedSpells,
      spellCooldown: isStoryOnly ? 0 : Math.round(this.player.spellCooldown * 10) / 10,
      artilleryCharge: isStoryOnly ? 0 : Math.round(this.player.artilleryCharge),
      artilleryReady: isStoryOnly ? false : this.player.artilleryCharge >= 100,
      overdriveActive: isStoryOnly ? false : this.player.overdriveActive,
      overdriveTimeLeft:
        !isStoryOnly && this.player.overdriveActive
          ? this.player.overdriveTimer / this.player.overdriveMaxSec
          : 0,
      leftHookActive: isStoryOnly ? false : this.player.leftHook.active,
      rightHookActive: isStoryOnly ? false : this.player.rightHook.active,
      leftCandidate: isStoryOnly ? null : leftCandidate,
      rightCandidate: isStoryOnly ? null : rightCandidate,
      grappleLock: isStoryOnly ? null : grappleLock,
      napeTarget: isStoryOnly ? null : napeTarget,
      bossHpRatio: !isStoryOnly && activeBoss ? activeBoss.hp / Math.max(1, activeBoss.maxHp) : null,
      bossName: !isStoryOnly && activeBoss ? activeBoss.displayName : null,
      nearSupply: isStoryOnly ? false : this.player.nearSupply,
      pointerLocked: this.input.isPointerLocked(),
      lockedOn: isStoryOnly ? false : lockedTitan !== null,
      slingActive: isStoryOnly ? false : this.player.slingActive,
      strikeRing: isStoryOnly ? null : this.player.strikeRing,
      dialogue: storySnap.dialogue,
      qte: storySnap.qte,
      damageFlash: this.damageFlash,
      cinemaLetterbox: storySnap.letterboxWeight,
      speedLines:
        this.controls.reducedMotion || this.phase !== 'playing'
          ? 0
          : Math.max(0, Math.min(1, (this.player.speedMs - 24) / 36)),
      callout: this.callout
        ? { text: this.callout.text, tier: this.callout.tier, id: this.callout.id }
        : null,
      worldPopups: isStoryOnly ? [] : worldPopups,
      objectiveSteps: this.buildObjectiveSteps(),
      titanRadar: isStoryOnly ? [] : titanRadar,
      relicRadar: isStoryOnly ? [] : relicRadar,
    };
  }

  private emitHudSnapshot(): void {
    if (this.onHudSnapshot) {
      this.onHudSnapshot(this.getHudSnapshot());
    }
  }

  private setPhase(next: GamePhase): void {
    if (this.phase === next) return;
    const prev = this.phase;
    this.phase = next;
    this.bus.emit('phase:change', { prev, next });
    this.onPhaseChange?.(prev, next);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (let i = 0; i < this.unsubs.length; i++) {
      this.unsubs[i]();
    }
    this.unsubs.length = 0;
    this.teardownActiveScene();
    this.player.dispose();
    this.cameraDirector.dispose();
    this.input.dispose();
  }
}
