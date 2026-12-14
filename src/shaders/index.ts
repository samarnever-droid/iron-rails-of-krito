export {
  COLOR_LAYERS,
  DEFAULT_COLOR_LAYER,
  getColorLayerById,
  type ColorLayerConfig,
  type ToneMapperMode,
} from './colorLayers';

export {
  UnrealPostShader,
  applyColorLayerToUnrealPostPass,
  createUnrealPostPass,
  toneMapperModeToInt,
} from './UnrealPostPass';

export {
  classifyCharacterMaterial,
  enhanceCharacterHierarchy,
  enhanceCharacterMaterial,
  type CharacterEnhancerOptions,
  type CharacterSurfaceKind,
} from './CharacterMaterialEnhancer';

export {
  classifyIndustrialMaterial,
  enhanceIndustrialHierarchy,
  enhanceIndustrialMaterial,
  type IndustrialEnhancerOptions,
  type IndustrialSurfaceKind,
} from './IndustrialMetalEnhancer';

export {
  createAtmosphericSkyMaterial,
  type AtmosphericSkyOptions,
} from './AtmosphericSkyShader';

export {
  createAnimatedEmberSparkMaterial,
  createHeatHazePlumeMaterial,
  createVolumetricGodRayMaterial,
  createVolumetricSteamPlumeMaterial,
  type AnimatedEmberOptions,
  type VolumetricGodRayOptions,
  type VolumetricSteamPlumeOptions,
} from './VolumetricAtmosphere';
