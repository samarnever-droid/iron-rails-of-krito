import * as THREE from 'three';
import { AssetRegistry } from '../assets/AssetRegistry';
import { GameAudioSystem } from '../audio';
import {
  FpsTracker,
  GameFeel,
  GameLoop,
  LightingRig,
  RenderPipeline,
  createEventBus,
  registerDiagnostics,
  registerTestHooks,
  type GameEventMap,
  type EventBus,
} from '../core';
import { StoryDirector } from '../story';
import { VfxManager } from '../vfx';
import { loadSaveData } from './chapters';
import { GameplayManager } from './GameplayManager';
import type {
  ChapterId,
  ControlSettings,
  GamePhase,
  HudSnapshot,
  RunSummary,
  SaveData,
  VirtualAction,
} from './types';

export type AppSubModal = 'none' | 'chapters' | 'codex' | 'armory' | 'settings' | 'controls';

export interface GameCoordinatorOptions {
  container: HTMLElement;
  saveData?: SaveData;
  onHudSnapshot?: (snapshot: HudSnapshot) => void;
  onRunComplete?: (summary: RunSummary) => void;
  onPhaseChange?: (prev: GamePhase, next: GamePhase) => void;
  onSubModalChange?: (modal: AppSubModal) => void;
}

/**
 * Owns every long-lived engine subsystem and wires them into one frame loop.
 * The React shell talks to the game exclusively through this class.
 */
export class GameCoordinator {
  readonly bus: EventBus<GameEventMap>;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 900);
  readonly pipeline: RenderPipeline;
  readonly lighting: LightingRig;
  readonly feel: GameFeel;
  readonly audio: GameAudioSystem;
  readonly vfx: VfxManager;
  readonly story: StoryDirector;
  readonly assets: AssetRegistry;
  readonly gameplay: GameplayManager;

  private readonly loop: GameLoop;
  private readonly fps = new FpsTracker();
  private readonly container: HTMLElement;
  private readonly cleanup: Array<() => void> = [];
  private resizeObserver: ResizeObserver | null = null;
  private lastFps = 0;
  private disposed = false;
  private ready = false;

  constructor(options: GameCoordinatorOptions) {
    this.container = options.container;
    this.bus = createEventBus();
    this.pipeline = new RenderPipeline({
      container: options.container,
      scene: this.scene,
      camera: this.camera,
      bus: this.bus,
    });
    this.assets = new AssetRegistry();
    this.feel = new GameFeel(this.bus);
    this.lighting = new LightingRig({
      scene: this.scene,
      opaqueGroup: this.pipeline.opaqueGroup,
      shadowMapSize: this.pipeline.qualityConfig.shadowMapSize,
      bus: this.bus,
      onExposureChange: (exposure, env) => {
        this.pipeline.setExposure(exposure);
        this.pipeline.setEnvironmentIntensity(env);
      },
      onFogChange: (fogColorHex, fogDensity) => {
        this.pipeline.syncBaseFog(fogColorHex, fogDensity);
      },
    });
    this.audio = new GameAudioSystem();
    this.audio.bindEventBus(this.bus);
    this.vfx = new VfxManager({
      vfxGroup: this.pipeline.vfxRootGroup,
      eventBus: this.bus,
      depthShared: this.pipeline.depthUniforms as never,
      impactPass: null,
      emitImpactPostEvents: true,
    });
    this.story = new StoryDirector(this.bus);

    const save = options.saveData ?? loadSaveData();
    this.gameplay = new GameplayManager({
      canvas: this.pipeline.renderer.domElement,
      camera: this.camera,
      opaqueGroup: this.pipeline.opaqueGroup,
      vfxGroup: this.pipeline.vfxRootGroup,
      bus: this.bus,
      assets: this.assets,
      lighting: this.lighting,
      feel: this.feel,
      story: this.story,
      vfx: this.vfx,
      audio: this.audio,
      saveData: save,
      onHudSnapshot: options.onHudSnapshot,
      onRunComplete: options.onRunComplete,
      onPhaseChange: options.onPhaseChange,
      onSubModalChange: options.onSubModalChange,
    });

    this.loop = new GameLoop(
      {
        onUpdate: (dt, elapsed, rawDt) => {
          this.gameplay.update(dt, elapsed, rawDt);
          this.lighting.update(dt, elapsed, undefined, this.camera.position as never);
          this.vfx.update(dt, this.camera);
          this.lastFps = this.fps.record(rawDt);
        },
        onRender: (rawDt) => {
          this.pipeline.render(rawDt);
        },
      },
      { softwareTargetFps: this.pipeline.gpuProfile.isSoftwareRenderer ? 20 : 0 },
    );

    this.cleanup.push(
      registerDiagnostics(this.pipeline.renderer, () => ({
        phase: this.gameplay.getPhase(),
        chapterId: this.gameplay.getChapterId(),
        fps: this.lastFps,
        qualityTier: this.pipeline.gpuProfile.recommendedTier,
        activeEntities: this.gameplay.getActiveEntityCount(),
        vfxDrawCalls: this.vfx.getActiveDrawCalls(),
        playerPos: { ...this.gameplay.player.pos },
        cameraPos: {
          x: this.camera.position.x,
          y: this.camera.position.y,
          z: this.camera.position.z,
        },
        loadedGlbs: this.assets.getLoadedGlbNames(),
      })),
      registerTestHooks({
        seed: (n) => this.gameplay.setSeed(n),
        setPausedForScreenshot: (p) => this.loop.setPausedForScreenshot(p),
        setReducedMotion: (on) => this.gameplay.setReducedMotion(on),
        hideDebugUi: () => {},
        setState: (name) => this.gameplay.applyTestState(name),
        getAvailableStates: () => this.gameplay.getAvailableTestStates(),
        setColorLayer: (idOrConfig) => this.pipeline.setColorLayer(idOrConfig),
        getColorLayer: () => this.pipeline.getColorLayer(),
        listColorLayers: () => this.pipeline.listColorLayers(),
      }),
    );

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pipeline.resize(w, h);
  }

  /** Initialises gameplay (loads player, enters title backdrop) and starts the loop. */
  async start(): Promise<void> {
    if (this.disposed) return;
    this.loop.start();
    await this.gameplay.init();
    this.ready = true;
  }

  isReady(): boolean {
    return this.ready;
  }

  async startChapter(id: ChapterId): Promise<void> {
    await this.audio.unlock();
    await this.gameplay.startChapter(id);
  }

  returnToTitle(): Promise<void> {
    return this.gameplay.enterTitleScreen();
  }

  unlockAudio(): Promise<boolean> {
    return this.audio.unlock();
  }

  togglePause(): void {
    this.gameplay.togglePause();
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  setControls(c: Partial<ControlSettings>): void {
    this.gameplay.setControls(c);
    this.audio.applyControlSettings(c);
  }

  updateSave(save: SaveData): void {
    this.gameplay.updateSaveData(save);
  }

  advanceDialogue(): void {
    this.story.advance();
  }

  skipScene(): void {
    this.story.skipScene();
  }

  triggerQte(): void {
    this.story.triggerInteractiveAction();
  }

  setVirtualStick(x: number, y: number): void {
    this.gameplay.setVirtualStick(x, y);
  }

  setVirtualAction(action: VirtualAction, active: boolean): void {
    this.gameplay.setVirtualAction(action, active);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    this.resizeObserver?.disconnect();
    for (const fn of this.cleanup) fn();
    this.gameplay.dispose();
    this.story.dispose();
    this.vfx.dispose();
    this.audio.dispose();
    this.lighting.dispose();
    this.feel.dispose();
    this.assets.dispose();
    this.pipeline.dispose();
  }
}
