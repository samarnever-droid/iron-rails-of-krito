import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { QualityTier, Vec3 } from '../game/types';
import {
  COLOR_LAYERS,
  DEFAULT_COLOR_LAYER,
  getColorLayerById,
  type ColorLayerConfig,
} from '../shaders/colorLayers';
import {
  applyColorLayerToUnrealPostPass,
  createUnrealPostPass,
} from '../shaders/UnrealPostPass';
import type { EventBus, GameEventMap } from './EventBus';
import { detectGpuProfile, type GpuProfile } from './QualityDiagnostics';

export type QualityPreset = QualityTier | 'medium' | 'ultra';

export interface QualityPresetConfig {
  tier: QualityTier;
  preset: QualityPreset;
  dprCap: number;
  useComposer: boolean;
  msaaSamples: number;
  useDepthPrepass: boolean;
  useBloom: boolean;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  shadowMapSize: number;
  envIntensityMultiplier: number;
}

export interface DepthUniforms {
  tDepth: { value: THREE.DepthTexture | null };
  uHasDepth: { value: number };
  uCameraNear: { value: number };
  uCameraFar: { value: number };
  uResolution: { value: THREE.Vector2 };
}

export interface RenderPipelineOptions {
  canvas?: HTMLCanvasElement;
  container?: HTMLElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  qualityPreset?: QualityPreset;
  bus?: EventBus<GameEventMap>;
}

/**
 * Strictly NaN-safe display-space optical impact & cinematic finishing pass (placed AFTER OutputPass).
 * Supports radial shockwaves, slash-cut/eclipse impact frames, heat-haze, chromatic hit flash,
 * dynamic speed vignette, subtle film grain, damage edge tint, and widescreen letterbox bars.
 */
export const IronRailsImpactPostShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uAspect: { value: 16 / 9 },
    uTargetUV: { value: new THREE.Vector2(0.5, 0.5) },
    // Optical impact VFX (compatible with threejs-aaa-vfx-builder ImpactPostPass)
    uImpactFrame: { value: 0 },
    uImpactMode: { value: 0 },
    uImpactAngle: { value: -0.45 },
    uColorWash: { value: 0 },
    uWashColorA: { value: new THREE.Color('#e8a048') },
    uWashColorB: { value: new THREE.Color('#fff0c8') },
    uChroma: { value: 0 },
    uFlash: { value: 0 },
    uShockwaveProgress: { value: 0 },
    uShockwaveStrength: { value: 0 },
    uHeatHaze: { value: 0 },
    uBubbleDistort: { value: 0 },
    uBubbleRadius: { value: 0.28 },
    uBlackHoleMass: { value: 0 },
    uBlackHoleRadius: { value: 0.14 },
    // Cinematic finishing controls (base vignette & grain are now owned by UnrealPostPass)
    uVignetteStrength: { value: 0 },
    uSpeedVignette: { value: 0 },
    uDamageTint: { value: 0 },
    uGrainStrength: { value: 0 },
    uLetterbox: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAspect;
    uniform vec2 uTargetUV;
    uniform float uImpactFrame;
    uniform float uImpactMode;
    uniform float uImpactAngle;
    uniform float uColorWash;
    uniform vec3 uWashColorA;
    uniform vec3 uWashColorB;
    uniform float uChroma;
    uniform float uFlash;
    uniform float uShockwaveProgress;
    uniform float uShockwaveStrength;
    uniform float uHeatHaze;
    uniform float uBubbleDistort;
    uniform float uBubbleRadius;
    uniform float uBlackHoleMass;
    uniform float uBlackHoleRadius;
    uniform float uVignetteStrength;
    uniform float uSpeedVignette;
    uniform float uDamageTint;
    uniform float uGrainStrength;
    uniform float uLetterbox;
    varying vec2 vUv;

    float sq(float x) {
      return x * x;
    }

    float hash11(float p) {
      p = fract(p * 0.1031);
      p *= p + 33.33;
      p *= p + p;
      return fract(p);
    }

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float angularNoise(float ang, float freq, float seed) {
      float x = (ang / 6.2831853 + 0.5) * freq;
      float i = floor(x);
      float f = fract(x);
      float u = f * f * (3.0 - 2.0 * f);
      float a = hash11(mod(i, freq) + seed * 37.0);
      float b = hash11(mod(i + 1.0, freq) + seed * 37.0);
      return mix(a, b, u);
    }

    float speedLinesMask(float ang, float r, float seed) {
      float l1 = angularNoise(ang, 150.0, 2.0 + seed);
      float l2 = angularNoise(ang, 290.0, 8.0 + seed);
      float base = clamp(l1 * 0.5 + l2 * 0.65, 0.0, 1.0);
      float cubed = base * base * base;
      return cubed * smoothstep(0.14, 0.38, r);
    }

    void main() {
      // Optional widescreen cinematic letterbox bars
      if (uLetterbox > 0.001) {
        float barH = clamp(uLetterbox, 0.0, 0.18);
        if (vUv.y < barH || vUv.y > 1.0 - barH) {
          gl_FragColor = vec4(0.025, 0.028, 0.035, 1.0);
          return;
        }
      }

      float opticalSum = uImpactFrame + uColorWash + uChroma + uFlash +
                         uShockwaveStrength + uHeatHaze + uBubbleDistort + uBlackHoleMass;
      float finishSum = uVignetteStrength + uSpeedVignette + uDamageTint + uGrainStrength;

      // Dormant fast-path
      if (opticalSum <= 0.001 && finishSum <= 0.001) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      vec2 uv = vUv;
      vec2 toTarget = uv - uTargetUV;
      vec2 toAspect = vec2(toTarget.x * max(uAspect, 0.25), toTarget.y);
      float r = length(toAspect);
      float ang = atan(toAspect.y, toAspect.x + 1e-5);
      float toTargetLen = length(toTarget);
      vec2 radDir = (toTargetLen > 1e-4) ? (toTarget / toTargetLen) : vec2(0.0);

      // 1. Expanding radial optical shockwave refraction
      float shockCa = 0.0;
      if (uShockwaveStrength > 0.001 && uShockwaveProgress > 0.001 && uShockwaveProgress < 0.999) {
        float waveR = uShockwaveProgress * 1.15;
        float distWave = r - waveR;
        float bandArg = distWave / 0.068;
        float waveBand = exp(-min(bandArg * bandArg, 32.0));
        float fadeWave = max(0.0, 1.0 - uShockwaveProgress) * clamp(uShockwaveStrength, 0.0, 2.0);
        uv += radDir * sin(distWave * 40.0) * waveBand * 0.022 * fadeWave;
        shockCa = waveBand * fadeWave * 0.012;
      }

      // 2. Thermal heat-haze shimmer (cannon blast / scorched rubble)
      if (uHeatHaze > 0.001) {
        float heatMask = exp(-min(r * r * 4.8, 24.0)) * clamp(uHeatHaze, 0.0, 1.5);
        float hX = sin(uv.y * 54.0 - uTime * 13.5 + uv.x * 15.0);
        float hY = cos(uv.x * 44.0 - uTime * 10.5);
        uv += vec2(hX, hY) * 0.0034 * heatMask;
      }

      // 3. Spherical distortion (optional shield/pressure lens)
      if (uBubbleDistort > 0.001 && r < max(uBubbleRadius, 0.01) * 1.08) {
        float normR = clamp(r / max(uBubbleRadius, 0.01), 0.0, 1.0);
        float lens = sin(normR * 3.14159265);
        uv -= toTarget * (lens * lens * 0.045 * clamp(uBubbleDistort, 0.0, 1.5));
      }

      // 4. Radial chromatic aberration (hit flash + speed + shockwave)
      float totalCa = clamp(uChroma + shockCa + uSpeedVignette * 0.0045, 0.0, 0.032);
      vec3 col;
      if (totalCa > 0.0004) {
        vec2 centerVec = vUv - vec2(0.5);
        vec2 caDir = (opticalSum > 0.001 && length(radDir) > 0.001) ? radDir : centerVec;
        vec2 caOff = caDir * totalCa;
        col.r = texture2D(tDiffuse, clamp(uv + caOff, 0.001, 0.999)).r;
        col.g = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).g;
        col.b = texture2D(tDiffuse, clamp(uv - caOff, 0.001, 0.999)).b;
      } else {
        col = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;
      }
      col = max(col, vec3(0.0));

      // 5. Color wash & brief radial flash
      if (uColorWash > 0.001) {
        vec3 wash = mix(uWashColorA, uWashColorB, smoothstep(0.1, 0.9, vUv.x + vUv.y * 0.35));
        col = mix(col, col * wash * 1.3 + wash * 0.12, clamp(uColorWash, 0.0, 0.8));
      }
      if (uFlash > 0.001) {
        float radialFlash = exp(-min(r * r * 2.2, 24.0)) * clamp(uFlash, 0.0, 1.5);
        col += mix(uWashColorB, vec3(1.0), 0.55) * radialFlash * 0.8;
      }

      // 6. Graphic impact frames (1-3 frame dramatic cuts: Knife QTE, Gold Ring sever, Cannon blast)
      if (uImpactFrame > 0.001) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        float lines = speedLinesMask(ang, r, floor(uImpactMode + 0.5));
        vec3 impactCol = col;

        if (uImpactMode < 0.5) {
          float ring = exp(-min(sq((r - 0.34) * 38.0), 24.0));
          float ink = step(0.38, 1.0 - lum);
          impactCol = mix(vec3(0.03, 0.035, 0.045), uWashColorB, ink) + uWashColorA * (ring + lines * 0.85);
        } else if (uImpactMode < 1.5) {
          // Mode 1: Diagonal blade slash inversion (Knife QTE & Gold Ring nape sever)
          float ca = cos(uImpactAngle);
          float sa = sin(uImpactAngle);
          vec2 rot = vec2(toAspect.x * ca - toAspect.y * sa, toAspect.x * sa + toAspect.y * ca);
          float cut = exp(-min(abs(rot.y) * 52.0, 24.0));
          float sideInvert = step(0.0, rot.y);
          vec3 hi = mix(vec3(0.04, 0.015, 0.018), uWashColorA, step(0.32, lum));
          impactCol = mix(hi, vec3(1.0) - hi, sideInvert * 0.72) + vec3(1.0, 0.96, 0.88) * cut * 1.55 + uWashColorB * lines * 0.7;
        } else {
          // Mode 2+: Pitch-black ember corona (Cannon blast / Colossus slam)
          float core = 1.0 - smoothstep(0.16, 0.20, r);
          float corona = exp(-min(sq((r - 0.21) * 18.0), 24.0)) * (1.15 + lines * 1.8);
          impactCol = mix(vec3(0.02, 0.015, 0.018), uWashColorA * 1.35, corona + lines * 0.65) * (1.0 - core);
        }
        col = mix(col, impactCol, clamp(uImpactFrame, 0.0, 1.0));
      }

      // 7. Cinematic vignette + high-speed Gas Rig edge vignette + crimson damage tint
      float distCenter = distance(vUv, vec2(0.5));
      float vigTotal = clamp(uVignetteStrength + uSpeedVignette * 0.32, 0.0, 0.72);
      if (vigTotal > 0.001) {
        float vig = smoothstep(0.84, 0.28, distCenter);
        col *= mix(1.0, vig, vigTotal);
      }

      if (uDamageTint > 0.001) {
        float edgeMask = smoothstep(0.24, 0.76, distCenter) * clamp(uDamageTint, 0.0, 1.0);
        col = mix(col, vec3(0.68, 0.08, 0.06), edgeMask * 0.62);
      }

      // 8. Subtle painterly film grain
      if (uGrainStrength > 0.0005) {
        float g = (hash12(vUv * 512.0 + fract(uTime * 17.3)) - 0.5) * clamp(uGrainStrength, 0.0, 0.08);
        col += vec3(g);
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

interface ActiveImpactAnim {
  mode: 'shockwave' | 'slash_cut' | 'eclipse' | 'cannon_blast' | 'heat_haze';
  elapsed: number;
  duration: number;
  strength: number;
  worldPos: THREE.Vector3 | null;
}

const _projTmp = new THREE.Vector3();

function resolvePresetConfig(preset: QualityPreset, isWebGL2: boolean, isSoftware: boolean): QualityPresetConfig {
  const normalized: QualityPreset = preset === 'medium' ? 'mid' : preset;
  if (normalized === 'low') {
    return {
      tier: 'low',
      preset: 'low',
      dprCap: isSoftware ? 1.0 : 1.25,
      // Always keep EffectComposer enabled so UnrealPostPass + ColorLayer grading run on SwiftShader & low tier!
      useComposer: true,
      msaaSamples: 0,
      useDepthPrepass: false,
      useBloom: false,
      bloomStrength: 0.34,
      bloomRadius: 0.28,
      bloomThreshold: 1.04,
      shadowMapSize: 1024,
      envIntensityMultiplier: 0.9,
    };
  }
  if (normalized === 'mid') {
    return {
      tier: 'mid',
      preset: 'mid',
      dprCap: isSoftware ? 1.0 : 1.5,
      useComposer: true,
      msaaSamples: 0,
      useDepthPrepass: false,
      useBloom: !isSoftware,
      bloomStrength: 0.32,
      bloomRadius: 0.28,
      bloomThreshold: 1.04,
      shadowMapSize: 1024,
      envIntensityMultiplier: 0.95,
    };
  }
  if (normalized === 'ultra') {
    return {
      tier: 'high',
      preset: 'ultra',
      dprCap: isSoftware ? 1.0 : 2.0,
      useComposer: true,
      msaaSamples: isWebGL2 && !isSoftware ? 4 : 0,
      useDepthPrepass: isWebGL2 && !isSoftware,
      useBloom: !isSoftware,
      bloomStrength: 0.38,
      bloomRadius: 0.32,
      bloomThreshold: 1.02,
      shadowMapSize: isSoftware ? 1024 : 2048,
      envIntensityMultiplier: 1.08,
    };
  }
  // Default: 'high'
  return {
    tier: 'high',
    preset: 'high',
    dprCap: isSoftware ? 1.0 : 2.0,
    useComposer: true,
    msaaSamples: isWebGL2 && !isSoftware ? 4 : 0,
    useDepthPrepass: isWebGL2 && !isSoftware,
    useBloom: !isSoftware,
    bloomStrength: 0.36,
    bloomRadius: 0.30,
    bloomThreshold: 1.02,
    shadowMapSize: isSoftware ? 1024 : 2048,
    envIntensityMultiplier: 1.0,
  };
}

/**
 * Production Unreal Engine 5-grade Three.js RenderPipeline:
 * - RoomEnvironment PMREM IBL + explicit opaqueGroup vs vfxRootGroup DepthTexture pre-pass
 * - HalfFloatType EffectComposer (with SwiftShader fallback safety) -> RenderPass ->
 *   optional UnrealBloomPass -> UnrealPostPass (ACES/AgX/PBR Neutral + 3-way CDL + Split Toning +
 *   Physical Tinted Bloom + Aerial Perspective + Clarity + Vignette + Film Grain) -> ImpactPostPass
 * - renderer.toneMapping = THREE.NoToneMapping when UnrealPostPass owns final display transform
 *   (ZERO double tone-mapping and ZERO double sRGB encoding!)
 */
export class RenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly gpuProfile: GpuProfile;
  readonly opaqueGroup: THREE.Group;
  readonly vfxRootGroup: THREE.Group;
  readonly depthUniforms: DepthUniforms;

  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private depthTarget: THREE.WebGLRenderTarget | null = null;
  private hdrTarget: THREE.WebGLRenderTarget | null = null;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private unrealPostPass: ShaderPass | null = null;
  private impactPass: ShaderPass | null = null;

  private config: QualityPresetConfig;
  private activeColorLayer: ColorLayerConfig;
  private baseFogColor = new THREE.Color('#241c1a');
  private baseFogDensity = 0.011;
  private sceneExposure = 1.02;

  private width = 1280;
  private height = 720;
  private elapsed = 0;
  private reducedMotion = false;
  private baseEnvIntensity = 0.65;
  private activeImpact: ActiveImpactAnim | null = null;
  private readonly unsubs: Array<() => void> = [];
  private disposed = false;

  constructor(options: RenderPipelineOptions) {
    this.scene = options.scene;
    this.camera = options.camera;
    this.activeColorLayer = { ...getColorLayerById(DEFAULT_COLOR_LAYER) };

    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // UnrealPostPass owns final filmic display transform (ACES/AgX/PBR Neutral) + sRGB OETF
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    if (!options.canvas && options.container) {
      this.renderer.domElement.style.display = 'block';
      this.renderer.domElement.style.width = '100%';
      this.renderer.domElement.style.height = '100%';
      options.container.appendChild(this.renderer.domElement);
    }

    this.gpuProfile = detectGpuProfile(this.renderer);

    // Split scene graph to strictly prevent WebGL2 DepthTexture feedback loops
    this.opaqueGroup = new THREE.Group();
    this.opaqueGroup.name = 'OpaqueWorldRoot';
    this.vfxRootGroup = new THREE.Group();
    this.vfxRootGroup.name = 'TransparentVfxRoot';
    this.scene.add(this.opaqueGroup);
    this.scene.add(this.vfxRootGroup);

    this.depthUniforms = {
      tDepth: { value: null },
      uHasDepth: { value: 0 },
      uCameraNear: { value: this.camera.near },
      uCameraFar: { value: this.camera.far },
      uResolution: { value: new THREE.Vector2(this.width, this.height) },
    };

    // Bake neutral RoomEnvironment PMREM for PBR metals, brass, oiled timber & steel
    this.initEnvironmentIbl();

    // Respect software WebGL auto-fallback when no explicit preset override was requested
    const initialPreset: QualityPreset =
      options.qualityPreset ?? this.gpuProfile.recommendedTier;
    this.config = resolvePresetConfig(
      initialPreset,
      this.gpuProfile.isWebGL2,
      this.gpuProfile.isSoftwareRenderer,
    );

    const rect = options.container?.getBoundingClientRect();
    const initW = Math.max(1, Math.floor(rect?.width || (typeof window !== 'undefined' ? window.innerWidth : 1280)));
    const initH = Math.max(1, Math.floor(rect?.height || (typeof window !== 'undefined' ? window.innerHeight : 720)));
    this.width = initW;
    this.height = initH;

    this.rebuildTargetsAndComposer();

    if (options.bus) {
      this.bindEvents(options.bus);
    }
  }

  private initEnvironmentIbl(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = this.baseEnvIntensity;
    roomEnv.dispose();
    pmrem.dispose();
  }

  private supportsHalfFloatRenderTarget(): boolean {
    if (!this.gpuProfile.isWebGL2) return false;
    const gl = this.renderer.getContext();
    return Boolean(
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'),
    );
  }

  bindEvents(bus: EventBus<GameEventMap>): void {
    this.unbindEvents();
    this.unsubs.push(
      bus.on('feel:impactPost', ({ mode, worldPos, strength }) => {
        this.triggerImpactPost(mode, worldPos, strength);
      }),
    );
  }

  unbindEvents(): void {
    for (let i = 0; i < this.unsubs.length; i++) {
      this.unsubs[i]();
    }
    this.unsubs.length = 0;
  }

  get qualityConfig(): Readonly<QualityPresetConfig> {
    return this.config;
  }

  get qualityTier(): QualityTier {
    return this.config.tier;
  }

  get isSoftwareRenderer(): boolean {
    return this.gpuProfile.isSoftwareRenderer;
  }

  getImpactPass(): ShaderPass | null {
    return this.impactPass;
  }

  getUnrealPostPass(): ShaderPass | null {
    return this.unrealPostPass;
  }

  getDepthTexture(): THREE.DepthTexture | null {
    return this.depthUniforms.tDepth.value;
  }

  /**
   * Switches or live-patches the active Unreal cinematic color layer.
   * Accepts a preset ID from COLOR_LAYERS or a partial ColorLayerConfig override.
   */
  setColorLayer(idOrConfig: string | Partial<ColorLayerConfig>): ColorLayerConfig {
    let next: ColorLayerConfig;
    if (typeof idOrConfig === 'string') {
      next = { ...getColorLayerById(idOrConfig) };
    } else {
      const base = idOrConfig.id ? getColorLayerById(idOrConfig.id) : this.activeColorLayer;
      next = {
        ...base,
        ...idOrConfig,
        lift: idOrConfig.lift ? [...idOrConfig.lift] : [...base.lift],
        gamma: idOrConfig.gamma ? [...idOrConfig.gamma] : [...base.gamma],
        gain: idOrConfig.gain ? [...idOrConfig.gain] : [...base.gain],
        shadowTint: idOrConfig.shadowTint ? [...idOrConfig.shadowTint] : [...base.shadowTint],
        highlightTint: idOrConfig.highlightTint
          ? [...idOrConfig.highlightTint]
          : [...base.highlightTint],
        bloomTint: idOrConfig.bloomTint ? [...idOrConfig.bloomTint] : [...base.bloomTint],
        fogColorTint: idOrConfig.fogColorTint
          ? [...idOrConfig.fogColorTint]
          : [...base.fogColorTint],
      };
    }

    this.activeColorLayer = next;
    this.syncColorLayerUniforms();
    this.applyFogWithColorLayer();
    return this.getColorLayer();
  }

  getColorLayer(): ColorLayerConfig {
    const c = this.activeColorLayer;
    return {
      ...c,
      lift: [...c.lift],
      gamma: [...c.gamma],
      gain: [...c.gain],
      shadowTint: [...c.shadowTint],
      highlightTint: [...c.highlightTint],
      bloomTint: [...c.bloomTint],
      fogColorTint: [...c.fogColorTint],
    };
  }

  listColorLayers(): ColorLayerConfig[] {
    return COLOR_LAYERS.map((layer) => ({
      ...layer,
      lift: [...layer.lift],
      gamma: [...layer.gamma],
      gain: [...layer.gain],
      shadowTint: [...layer.shadowTint],
      highlightTint: [...layer.highlightTint],
      bloomTint: [...layer.bloomTint],
      fogColorTint: [...layer.fogColorTint],
    }));
  }

  /**
   * Stores the active scene's untinted base fog color & density so ColorLayerConfig
   * fogColorTint and fogDensityScale modulate cleanly without accumulating drift.
   */
  syncBaseFog(colorHex: THREE.ColorRepresentation, density: number): void {
    this.baseFogColor.set(colorHex);
    this.baseFogDensity = Math.max(0, density);
    this.applyFogWithColorLayer();
  }

  private applyFogWithColorLayer(): void {
    const [tr, tg, tb] = this.activeColorLayer.fogColorTint;
    const tinted = this.baseFogColor.clone();
    tinted.r = Math.min(1, Math.max(0, tinted.r * tr));
    tinted.g = Math.min(1, Math.max(0, tinted.g * tg));
    tinted.b = Math.min(1, Math.max(0, tinted.b * tb));

    const scaledDensity = Math.max(0, this.baseFogDensity * this.activeColorLayer.fogDensityScale);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(tinted);
      this.scene.fog.density = scaledDensity;
    } else if (scaledDensity > 0) {
      this.scene.fog = new THREE.FogExp2(tinted.getHex(), scaledDensity);
    }
    this.scene.background = tinted;

    if (this.unrealPostPass) {
      (this.unrealPostPass.uniforms.uFogColor.value as THREE.Color).copy(this.baseFogColor);
    }
  }

  private syncColorLayerUniforms(): void {
    const layer = this.activeColorLayer;
    if (this.bloomPass) {
      this.bloomPass.strength = layer.bloomStrength;
      this.bloomPass.threshold = layer.bloomThreshold;
      this.bloomPass.radius = layer.bloomRadius;
    }
    if (this.unrealPostPass) {
      applyColorLayerToUnrealPostPass(this.unrealPostPass, layer);
      this.unrealPostPass.uniforms.uSceneExposure.value = this.sceneExposure;
      // When hardware UnrealBloomPass is active, use inline halo lightly for tinting;
      // on SwiftShader / low tier, inline soft-knee halo carries full tinted bloom.
      this.unrealPostPass.uniforms.uInlineBloomScale.value = this.bloomPass ? 0.28 : 0.85;
    }
  }

  setExposure(exposure: number): void {
    if (!Number.isFinite(exposure)) return;
    this.sceneExposure = Math.max(0.4, Math.min(2.2, exposure));
    if (this.unrealPostPass && this.config.useComposer) {
      this.unrealPostPass.uniforms.uSceneExposure.value = this.sceneExposure;
      this.renderer.toneMappingExposure = 1.0;
    } else {
      this.renderer.toneMappingExposure = this.sceneExposure;
    }
  }

  setEnvironmentIntensity(intensity: number): void {
    if (!Number.isFinite(intensity)) return;
    this.baseEnvIntensity = Math.max(0, Math.min(2.0, intensity));
    this.scene.environmentIntensity = this.baseEnvIntensity * this.config.envIntensityMultiplier;
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    if (on && this.impactPass) {
      this.impactPass.uniforms.uImpactFrame.value = 0;
      this.impactPass.uniforms.uChroma.value = 0;
      this.impactPass.uniforms.uFlash.value = 0;
      this.impactPass.uniforms.uShockwaveStrength.value = 0;
    }
  }

  setCinematicOverlay(params: {
    vignette?: number;
    speedVignette?: number;
    damageTint?: number;
    letterbox?: number;
    grain?: number;
  }): void {
    if (!this.impactPass) return;
    const u = this.impactPass.uniforms;
    if (params.vignette !== undefined) u.uVignetteStrength.value = Math.max(0, Math.min(0.7, params.vignette));
    if (params.speedVignette !== undefined) {
      u.uSpeedVignette.value = this.reducedMotion ? 0 : Math.max(0, Math.min(1, params.speedVignette));
    }
    if (params.damageTint !== undefined) u.uDamageTint.value = Math.max(0, Math.min(1, params.damageTint));
    if (params.letterbox !== undefined) u.uLetterbox.value = Math.max(0, Math.min(0.16, params.letterbox));
    if (params.grain !== undefined) u.uGrainStrength.value = Math.max(0, Math.min(0.06, params.grain));
  }

  triggerImpactPost(
    mode: 'shockwave' | 'slash_cut' | 'eclipse' | 'cannon_blast' | 'heat_haze',
    worldPos?: Vec3,
    strength = 1.0,
  ): void {
    const duration =
      mode === 'slash_cut'
        ? 0.24
        : mode === 'eclipse'
          ? 0.34
          : mode === 'cannon_blast'
            ? 0.55
            : mode === 'heat_haze'
              ? 0.9
              : 0.42;
    this.activeImpact = {
      mode,
      elapsed: 0,
      duration,
      strength: Math.max(0.1, Math.min(2.0, strength)),
      worldPos: worldPos ? new THREE.Vector3(worldPos.x, worldPos.y, worldPos.z) : null,
    };
  }

  setQualityPreset(preset: QualityPreset): void {
    const next = resolvePresetConfig(
      preset,
      this.gpuProfile.isWebGL2,
      this.gpuProfile.isSoftwareRenderer,
    );
    this.config = next;
    this.scene.environmentIntensity = this.baseEnvIntensity * next.envIntensityMultiplier;
    this.rebuildTargetsAndComposer();
  }

  /**
   * Synchronizes canvas drawing buffer, camera aspect, composer, bloom resolution, and depth target.
   */
  resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.width = w;
    this.height = h;

    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      this.config.dprCap,
    );

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    const bufferW = Math.max(1, Math.floor(w * dpr));
    const bufferH = Math.max(1, Math.floor(h * dpr));
    this.depthUniforms.uResolution.value.set(bufferW, bufferH);

    if (this.depthTarget) {
      this.depthTarget.setSize(bufferW, bufferH);
    }

    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w, h);
    }
    if (this.unrealPostPass) {
      (this.unrealPostPass.uniforms.uResolution.value as THREE.Vector2).set(bufferW, bufferH);
    }
    if (this.impactPass) {
      this.impactPass.uniforms.uAspect.value = w / h;
    }
  }

  private disposeComposerResources(): void {
    if (this.depthTarget) {
      this.depthTarget.depthTexture?.dispose();
      this.depthTarget.dispose();
      this.depthTarget = null;
    }
    this.depthUniforms.tDepth.value = null;
    this.depthUniforms.uHasDepth.value = 0;

    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    if (this.hdrTarget) {
      this.hdrTarget.dispose();
      this.hdrTarget = null;
    }
    if (this.bloomPass) {
      this.bloomPass.dispose();
      this.bloomPass = null;
    }
    if (this.unrealPostPass) {
      this.unrealPostPass.dispose();
      this.unrealPostPass = null;
    }
    if (this.impactPass) {
      this.impactPass.dispose();
      this.impactPass = null;
    }
    this.renderPass = null;
  }

  private rebuildTargetsAndComposer(): void {
    this.disposeComposerResources();

    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      this.config.dprCap,
    );
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    const bufferW = Math.max(1, Math.floor(this.width * dpr));
    const bufferH = Math.max(1, Math.floor(this.height * dpr));
    this.depthUniforms.uResolution.value.set(bufferW, bufferH);

    // Depth pre-pass target (High / Ultra on WebGL2 hardware)
    if (this.config.useDepthPrepass) {
      const depthTex = new THREE.DepthTexture(bufferW, bufferH, THREE.FloatType);
      depthTex.minFilter = THREE.NearestFilter;
      depthTex.magFilter = THREE.NearestFilter;
      this.depthTarget = new THREE.WebGLRenderTarget(bufferW, bufferH, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthBuffer: true,
        stencilBuffer: false,
      });
      this.depthTarget.depthTexture = depthTex;
      this.depthUniforms.tDepth.value = depthTex;
      this.depthUniforms.uHasDepth.value = 1;
    } else {
      this.depthUniforms.tDepth.value = null;
      this.depthUniforms.uHasDepth.value = 0;
    }

    if (!this.config.useComposer) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = this.sceneExposure;
      return;
    }

    // UnrealPostPass owns final filmic display transform — prevent double tone-mapping!
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    // Prefer HalfFloatType HDR render target whenever supported (including WebGL2 SwiftShader!)
    const rtType = this.supportsHalfFloatRenderTarget()
      ? THREE.HalfFloatType
      : THREE.UnsignedByteType;
    this.hdrTarget = new THREE.WebGLRenderTarget(bufferW, bufferH, {
      type: rtType,
      samples: this.config.msaaSamples,
    });
    this.composer = new EffectComposer(this.renderer, this.hdrTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(this.width, this.height);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    if (this.config.useBloom) {
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(this.width, this.height),
        this.activeColorLayer.bloomStrength,
        this.activeColorLayer.bloomRadius,
        this.activeColorLayer.bloomThreshold,
      );
      this.composer.addPass(this.bloomPass);
    }

    this.unrealPostPass = createUnrealPostPass(this.activeColorLayer);
    this.unrealPostPass.uniforms.tDepth = this.depthUniforms.tDepth;
    this.unrealPostPass.uniforms.uHasDepth = this.depthUniforms.uHasDepth;
    this.unrealPostPass.uniforms.uCameraNear = this.depthUniforms.uCameraNear;
    this.unrealPostPass.uniforms.uCameraFar = this.depthUniforms.uCameraFar;
    (this.unrealPostPass.uniforms.uResolution.value as THREE.Vector2).set(bufferW, bufferH);
    this.composer.addPass(this.unrealPostPass);

    this.impactPass = new ShaderPass(IronRailsImpactPostShader);
    this.impactPass.uniforms.uAspect.value = this.width / this.height;
    this.composer.addPass(this.impactPass);

    this.syncColorLayerUniforms();
    this.applyFogWithColorLayer();
  }

  private updateImpactAnimation(dt: number): void {
    if (!this.impactPass) return;
    const u = this.impactPass.uniforms;
    u.uTime.value = this.elapsed;

    if (!this.activeImpact) {
      u.uImpactFrame.value = 0;
      u.uColorWash.value = 0;
      u.uChroma.value = 0;
      u.uFlash.value = 0;
      u.uShockwaveProgress.value = 0;
      u.uShockwaveStrength.value = 0;
      u.uHeatHaze.value = 0;
      return;
    }

    const anim = this.activeImpact;
    anim.elapsed += dt;
    const p = Math.min(1, anim.elapsed / anim.duration);

    if (anim.worldPos) {
      _projTmp.copy(anim.worldPos).project(this.camera);
      if (_projTmp.z <= 1.0) {
        (u.uTargetUV.value as THREE.Vector2).set(
          Math.max(0.05, Math.min(0.95, _projTmp.x * 0.5 + 0.5)),
          Math.max(0.05, Math.min(0.95, _projTmp.y * 0.5 + 0.5)),
        );
      } else {
        (u.uTargetUV.value as THREE.Vector2).set(0.5, 0.5);
      }
    } else {
      (u.uTargetUV.value as THREE.Vector2).set(0.5, 0.5);
    }

    const s = anim.strength;
    const rm = this.reducedMotion;

    // Reset transient uniforms first
    u.uImpactFrame.value = 0;
    u.uColorWash.value = 0;
    u.uChroma.value = 0;
    u.uFlash.value = 0;
    u.uShockwaveStrength.value = 0;
    u.uHeatHaze.value = 0;

    if (anim.mode === 'slash_cut') {
      u.uImpactMode.value = 1;
      u.uImpactAngle.value = -0.52;
      (u.uWashColorA.value as THREE.Color).set('#e05228');
      (u.uWashColorB.value as THREE.Color).set('#f6cf65');
      if (!rm) {
        u.uImpactFrame.value = p < 0.28 ? (1 - p / 0.28) * 0.88 * s : 0;
        u.uChroma.value = (1 - p) * 0.012 * s;
        u.uFlash.value = Math.max(0, 1 - p * 3.5) * 0.45 * s;
      } else {
        u.uColorWash.value = (1 - p) * 0.25;
      }
    } else if (anim.mode === 'cannon_blast') {
      u.uImpactMode.value = 2;
      (u.uWashColorA.value as THREE.Color).set('#ff7c28');
      (u.uWashColorB.value as THREE.Color).set('#fff2c2');
      if (!rm) {
        u.uImpactFrame.value = p < 0.14 ? (1 - p / 0.14) * 0.72 * s : 0;
        u.uShockwaveProgress.value = p;
        u.uShockwaveStrength.value = 1.15 * s;
        u.uFlash.value = Math.max(0, 1 - p * 3.0) * 0.72 * s;
        u.uHeatHaze.value = (1 - p) * 0.9 * s;
      } else {
        u.uHeatHaze.value = (1 - p) * 0.35;
      }
    } else if (anim.mode === 'eclipse') {
      u.uImpactMode.value = 2;
      (u.uWashColorA.value as THREE.Color).set('#e8a048');
      (u.uWashColorB.value as THREE.Color).set('#fff4d6');
      if (!rm) {
        u.uImpactFrame.value = p < 0.35 ? Math.sin((p / 0.35) * Math.PI) * 0.8 * s : 0;
        u.uShockwaveProgress.value = p;
        u.uShockwaveStrength.value = 0.85 * s;
      }
    } else if (anim.mode === 'heat_haze') {
      u.uHeatHaze.value = Math.sin(p * Math.PI) * 0.85 * s;
    } else {
      // 'shockwave'
      if (!rm) {
        u.uShockwaveProgress.value = p;
        u.uShockwaveStrength.value = 1.0 * s;
        u.uChroma.value = (1 - p) * 0.008 * s;
      }
    }

    if (p >= 1) {
      this.activeImpact = null;
    }
  }

  private syncImpactPassEnabled(): void {
    if (!this.impactPass) return;
    const u = this.impactPass.uniforms;
    const active =
      this.activeImpact !== null ||
      (u.uVignetteStrength.value as number) > 0.001 ||
      (u.uSpeedVignette.value as number) > 0.001 ||
      (u.uDamageTint.value as number) > 0.001 ||
      (u.uGrainStrength.value as number) > 0.0005 ||
      (u.uLetterbox.value as number) > 0.001 ||
      (u.uImpactFrame.value as number) > 0.001 ||
      (u.uShockwaveStrength.value as number) > 0.001 ||
      (u.uHeatHaze.value as number) > 0.001;
    this.impactPass.enabled = active;
  }

  /**
   * Renders the full frame:
   * 1) Optional opaque depth pre-pass (vfxRootGroup hidden -> ZERO WebGL2 feedback loops!)
   * 2) HalfFloatType EffectComposer (Render -> optional Bloom -> UnrealPostPass -> conditional ImpactPostPass)
   */
  render(dt = 0.016): void {
    if (this.disposed) return;
    this.elapsed += Math.max(0, Math.min(dt, 0.05));

    this.depthUniforms.uCameraNear.value = this.camera.near;
    this.depthUniforms.uCameraFar.value = this.camera.far;

    if (this.depthTarget && this.config.useDepthPrepass) {
      const prevVfxVisible = this.vfxRootGroup.visible;
      this.vfxRootGroup.visible = false;
      this.renderer.setRenderTarget(this.depthTarget);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
      this.vfxRootGroup.visible = prevVfxVisible;
    }

    if (this.composer && this.config.useComposer) {
      if (this.unrealPostPass) {
        this.unrealPostPass.uniforms.uTime.value = this.elapsed;
      }
      this.updateImpactAnimation(dt);
      this.syncImpactPassEnabled();
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unbindEvents();
    this.disposeComposerResources();

    if (this.envRenderTarget) {
      if (this.scene.environment === this.envRenderTarget.texture) {
        this.scene.environment = null;
      }
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }

    this.renderer.dispose();
  }
}
