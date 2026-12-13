export {
  EventBus,
  createEventBus,
  gameEvents,
  type AmbiencePreset,
  type EventHandler,
  type GameEventKey,
  type GameEventMap,
  type MusicMood,
  type StoryCameraCuePayload,
} from './EventBus';

export {
  SeededRng,
  gameRng,
  getNamedRng,
  reseedAllRng,
} from './SeededRng';

export {
  DisposableRegistry,
  disposeMaterial,
  disposeObject3D,
  type DisposableLike,
  type DisposeObjectOptions,
} from './DisposableRegistry';

export {
  GameLoop,
  type GameLoopCallbacks,
  type GameLoopOptions,
} from './GameLoop';

export {
  Easing,
  GameFeel,
  type CameraShakeOffset,
} from './GameFeel';

export {
  FpsTracker,
  detectGpuProfile,
  registerDiagnostics,
  registerTestHooks,
  type DiagnosticsStateSnapshot,
  type GpuProfile,
  type ThreeGameDiagnostics,
  type ThreeGameTestHooks,
} from './QualityDiagnostics';

export {
  IronRailsImpactPostShader,
  RenderPipeline,
  type DepthUniforms,
  type QualityPreset,
  type QualityPresetConfig,
  type RenderPipelineOptions,
} from './RenderPipeline';

export {
  LightingRig,
  type LightingPresetId,
  type SceneAtmosphereSpec,
} from './LightingRig';
