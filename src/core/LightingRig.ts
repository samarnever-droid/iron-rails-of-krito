import * as THREE from 'three';
import type { SceneEnvironmentId, Vec3 } from '../game/types';
import type { EventBus, GameEventMap } from './EventBus';

export type LightingPresetId = SceneEnvironmentId | 'frontier_storm';

export interface SceneAtmosphereSpec {
  id: LightingPresetId;
  exposure: number;
  envIntensity: number;
  fogColor: string;
  fogDensity: number;
  skyTop: string;
  skyHorizon: string;
  skyGround: string;
  sunColor: string;
  sunDir: Vec3;
  useSkyTexture: boolean;
  skyTextureTint: string;
  keyColor: string;
  keyIntensity: number;
  keyPosition: Vec3;
  keyCastsShadow: boolean;
  shadowExtent: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  rimColor: string;
  rimIntensity: number;
  rimPosition: Vec3;
  practicalEnabled: boolean;
  practicalColor: string;
  practicalIntensity: number;
  practicalDistance: number;
  practicalPosition: Vec3;
  practicalCastsShadow: boolean;
  practicalFlicker: number;
  practicalSwingAmp: number;
  practicalSwingFreq: number;
}

const ATMOSPHERE_PRESETS: Record<LightingPresetId, SceneAtmosphereSpec> = {
  // Scene 1A: Warm Lantern Farmhouse (Village Krito — The Last Meal)
  farmhouse: {
    id: 'farmhouse',
    exposure: 0.95,
    envIntensity: 0.46,
    fogColor: '#1d140e',
    fogDensity: 0.022,
    skyTop: '#1c2434',
    skyHorizon: '#6e4934',
    skyGround: '#1a120d',
    sunColor: '#e88b52',
    sunDir: { x: 0.15, y: 0.18, z: -0.95 },
    useSkyTexture: true,
    skyTextureTint: '#b89476',
    // Moonlight/dusk rim through WindowSouth
    keyColor: '#6a88b5',
    keyIntensity: 1.25,
    keyPosition: { x: 4, y: 9, z: -22 },
    keyCastsShadow: false,
    shadowExtent: 26,
    hemiSky: '#9a643c',
    hemiGround: '#24150d',
    hemiIntensity: 0.58,
    // Subtle hearth bounce fill
    rimColor: '#8c4820',
    rimIntensity: 1.15,
    rimPosition: { x: -6, y: 3.0, z: 3 },
    // Hero overhead BrassLantern PointLight
    practicalEnabled: true,
    practicalColor: '#ffaa48',
    practicalIntensity: 14.0,
    practicalDistance: 24,
    practicalPosition: { x: 0, y: 3.15, z: 0 },
    practicalCastsShadow: true,
    practicalFlicker: 0.08,
    practicalSwingAmp: 0.05,
    practicalSwingFreq: 1.4,
  },

  // Scene 1B: Smoky Dusk Krito Rubble & Railway Cannon Flash
  canyon_rubble: {
    id: 'canyon_rubble',
    exposure: 1.04,
    envIntensity: 0.58,
    fogColor: '#241c1a',
    fogDensity: 0.011,
    skyTop: '#242c38',
    skyHorizon: '#9e5938',
    skyGround: '#1e1715',
    sunColor: '#f08642',
    sunDir: { x: -0.52, y: 0.22, z: -0.82 },
    useSkyTexture: true,
    skyTextureTint: '#d6baa4',
    keyColor: '#e88246',
    keyIntensity: 2.6,
    keyPosition: { x: -38, y: 28, z: -48 },
    keyCastsShadow: true,
    shadowExtent: 58,
    hemiSky: '#4b647d',
    hemiGround: '#261f1b',
    hemiIntensity: 0.72,
    // Smoldering ember rim
    rimColor: '#c95628',
    rimIntensity: 0.95,
    rimPosition: { x: 26, y: 12, z: 24 },
    // Smoldering rubble glow near the almirah ruins
    practicalEnabled: true,
    practicalColor: '#e86828',
    practicalIntensity: 6.5,
    practicalDistance: 22,
    practicalPosition: { x: -2.5, y: 1.8, z: -3.5 },
    practicalCastsShadow: false,
    practicalFlicker: 0.18,
    practicalSwingAmp: 0,
    practicalSwingFreq: 0,
  },

  // Scene 2: Dim Rattling Riveted-Steel Troop Car
  armored_train: {
    id: 'armored_train',
    exposure: 0.90,
    envIntensity: 0.42,
    fogColor: '#101419',
    fogDensity: 0.045,
    skyTop: '#16202e',
    skyHorizon: '#5c463c',
    skyGround: '#121216',
    sunColor: '#9c7864',
    sunDir: { x: 0.0, y: 0.18, z: -0.98 },
    useSkyTexture: true,
    skyTextureTint: '#7a8a9e',
    // Cool steel slit-window shafts pulsing as cliffs streak past
    keyColor: '#4e6a85',
    keyIntensity: 1.35,
    keyPosition: { x: 0, y: 5, z: -12 },
    keyCastsShadow: false,
    shadowExtent: 18,
    hemiSky: '#3b4f66',
    hemiGround: '#181412',
    hemiIntensity: 0.48,
    rimColor: '#5c7894',
    rimIntensity: 0.85,
    rimPosition: { x: 6, y: 2.5, z: 10 },
    // Swaying overhead cage lantern casting shifting rivet shadows
    practicalEnabled: true,
    practicalColor: '#ffa844',
    practicalIntensity: 9.5,
    practicalDistance: 16,
    practicalPosition: { x: 0, y: 2.85, z: 0 },
    practicalCastsShadow: true,
    practicalFlicker: 0.10,
    practicalSwingAmp: 0.34,
    practicalSwingFreq: 2.15,
  },

  // Scene 3: Southern Garrison — Golden-Ash Canyon Daylight & Breach
  garrison_yard: {
    id: 'garrison_yard',
    exposure: 1.06,
    envIntensity: 0.68,
    fogColor: '#362b26',
    fogDensity: 0.0042,
    skyTop: '#314459',
    skyHorizon: '#c48658',
    skyGround: '#30251f',
    sunColor: '#ffd49c',
    sunDir: { x: -0.45, y: 0.42, z: -0.78 },
    useSkyTexture: true,
    skyTextureTint: '#f2e4d6',
    keyColor: '#f2b274',
    keyIntensity: 3.1,
    keyPosition: { x: -48, y: 62, z: -56 },
    keyCastsShadow: true,
    shadowExtent: 75,
    hemiSky: '#6f8ca8',
    hemiGround: '#4f3a29',
    hemiIntensity: 0.85,
    rimColor: '#84a4c4',
    rimIntensity: 0.78,
    rimPosition: { x: 42, y: 26, z: 48 },
    practicalEnabled: false,
    practicalColor: '#ffaa48',
    practicalIntensity: 0,
    practicalDistance: 18,
    practicalPosition: { x: 0, y: 4, z: 0 },
    practicalCastsShadow: false,
    practicalFlicker: 0,
    practicalSwingAmp: 0,
    practicalSwingFreq: 0,
  },

  // Bonus Frontier Storm / Night Preset
  frontier_storm: {
    id: 'frontier_storm',
    exposure: 0.96,
    envIntensity: 0.48,
    fogColor: '#161b22',
    fogDensity: 0.0068,
    skyTop: '#0d1522',
    skyHorizon: '#354558',
    skyGround: '#111418',
    sunColor: '#a4c2e0',
    sunDir: { x: 0.32, y: 0.46, z: -0.82 },
    useSkyTexture: true,
    skyTextureTint: '#5e7694',
    keyColor: '#7fa6d4',
    keyIntensity: 2.15,
    keyPosition: { x: 35, y: 55, z: -50 },
    keyCastsShadow: true,
    shadowExtent: 72,
    hemiSky: '#32455c',
    hemiGround: '#1c1714',
    hemiIntensity: 0.58,
    rimColor: '#d46a34',
    rimIntensity: 0.75,
    rimPosition: { x: -38, y: 18, z: 36 },
    practicalEnabled: false,
    practicalColor: '#ff9640',
    practicalIntensity: 0,
    practicalDistance: 20,
    practicalPosition: { x: 0, y: 4, z: 0 },
    practicalCastsShadow: false,
    practicalFlicker: 0,
    practicalSwingAmp: 0,
    practicalSwingFreq: 0,
  },
};

const SKY_DOME_VERTEX = /* glsl */ `
  varying vec3 vDir;
  varying vec2 vUv;
  void main() {
    vDir = normalize(position + vec3(1e-5));
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_DOME_FRAGMENT = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform sampler2D uSkyMap;
  uniform float uHasSkyMap;
  uniform vec3 uSkyTint;
  varying vec3 vDir;
  varying vec2 vUv;

  void main() {
    vec3 dir = normalize(vDir + vec3(1e-5));
    float up = clamp(dir.y, 0.0, 1.0);
    float down = clamp(-dir.y, 0.0, 1.0);

    vec3 grad = mix(uHorizon, uTop, pow(max(0.0001, up), 0.58));
    grad = mix(grad, uGround, pow(max(0.0001, down), 0.52));

    // Subtle painterly sun glow & atmospheric dusk band
    vec3 sunN = normalize(uSunDir + vec3(1e-5));
    float sunDot = clamp(dot(dir, sunN), 0.0, 1.0);
    float sunHalo = pow(max(0.0001, sunDot), 9.0) * 0.28;
    float sunDisc = pow(max(0.0001, sunDot), 420.0) * 0.95;
    grad += uSunColor * (sunHalo + sunDisc);

    if (uHasSkyMap > 0.5) {
      // Equirectangular-like panorama wrap for 16:9 painted canyon sky
      float u = fract(atan(dir.x, -dir.z) / 6.2831853 + 0.5);
      float v = clamp(dir.y * 1.15 + 0.42, 0.02, 0.98);
      vec3 texCol = texture2D(uSkyMap, vec2(u, v)).rgb * uSkyTint;
      float blendMask = smoothstep(-0.18, 0.14, dir.y) * (1.0 - smoothstep(0.68, 0.96, dir.y));
      grad = mix(grad, texCol + uSunColor * sunHalo * 0.45, blendMask * 0.78);
    }

    gl_FragColor = vec4(max(grad, vec3(0.0)), 1.0);
  }
`;

export interface LightingRigOptions {
  scene: THREE.Scene;
  opaqueGroup: THREE.Group;
  shadowMapSize?: number;
  onExposureChange?: (exposure: number, envIntensity: number) => void;
  bus?: EventBus<GameEventMap>;
}

/**
 * Per-scene atmospheric lighting & sky dome rig matching ARCHITECTURE.md Section 6.3.
 * Handles dynamic shadow frustum tracking, lantern swing/flicker, train slit-window strobes,
 * stampede crimson window flare, and pooled HDR cannon muzzle flash lighting.
 */
export class LightingRig {
  readonly root: THREE.Group;
  readonly keyLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly rimLight: THREE.DirectionalLight;
  readonly practicalLight: THREE.PointLight;
  readonly flashLight: THREE.PointLight;
  readonly skyDome: THREE.Mesh;

  private readonly scene: THREE.Scene;
  private readonly onExposureChange?: (exposure: number, envIntensity: number) => void;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private skyTexture: THREE.Texture | null = null;
  private activePreset: SceneAtmosphereSpec = ATMOSPHERE_PRESETS.garrison_yard;
  private keyOffset = new THREE.Vector3(-48, 62, -56);
  private practicalAnchor = new THREE.Vector3(0, 3.15, 0);

  private shadowMapSize: number;
  private flashIntensity = 0;
  private tremorBoost = 0;
  private stampedeFlare = 0;
  private readonly unsubs: Array<() => void> = [];
  private disposed = false;

  constructor(options: LightingRigOptions) {
    this.scene = options.scene;
    this.shadowMapSize = options.shadowMapSize ?? 2048;
    this.onExposureChange = options.onExposureChange;

    this.root = new THREE.Group();
    this.root.name = 'LightingRigRoot';
    this.scene.add(this.root);

    // 1. Primary Key / Sun DirectionalLight
    this.keyLight = new THREE.DirectionalLight('#f2b274', 3.1);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 260;
    this.keyLight.shadow.bias = -0.00045;
    this.keyLight.shadow.normalBias = 0.035;
    this.root.add(this.keyLight);
    this.root.add(this.keyLight.target);

    // 2. Sky / Ground Bounce HemisphereLight
    this.hemiLight = new THREE.HemisphereLight('#6f8ca8', '#4f3a29', 0.85);
    this.root.add(this.hemiLight);

    // 3. Secondary Rim / Hearth Fill DirectionalLight (no shadow to stay <= 2 shadow casters)
    this.rimLight = new THREE.DirectionalLight('#84a4c4', 0.78);
    this.rimLight.castShadow = false;
    this.root.add(this.rimLight);

    // 4. Hero Practical PointLight (Scene 1A BrassLantern / Scene 2 CageLantern / Scene 1B Ember)
    this.practicalLight = new THREE.PointLight('#ffaa48', 0, 24, 2);
    this.practicalLight.castShadow = false;
    this.practicalLight.shadow.mapSize.set(1024, 1024);
    this.practicalLight.shadow.bias = -0.0012;
    this.practicalLight.shadow.camera.near = 0.2;
    this.practicalLight.shadow.camera.far = 22;
    this.root.add(this.practicalLight);

    // 5. Pooled HDR Cannon Muzzle / Impact Flash PointLight (always available, zero alloc)
    this.flashLight = new THREE.PointLight('#ffcf70', 0, 95, 1.6);
    this.flashLight.castShadow = false;
    this.root.add(this.flashLight);

    // 6. Painterly Sky Dome (lives in opaqueGroup so depth pre-pass sees clear horizon)
    this.skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color('#314459') },
        uHorizon: { value: new THREE.Color('#c48658') },
        uGround: { value: new THREE.Color('#30251f') },
        uSunColor: { value: new THREE.Color('#ffd49c') },
        uSunDir: { value: new THREE.Vector3(-0.45, 0.42, -0.78).normalize() },
        uSkyMap: { value: null },
        uHasSkyMap: { value: 0 },
        uSkyTint: { value: new THREE.Color('#f2e4d6') },
      },
      vertexShader: SKY_DOME_VERTEX,
      fragmentShader: SKY_DOME_FRAGMENT,
    });

    const skyGeo = new THREE.SphereGeometry(420, 32, 18);
    this.skyDome = new THREE.Mesh(skyGeo, this.skyMaterial);
    this.skyDome.name = 'CanyonSkyDome';
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -100;
    options.opaqueGroup.add(this.skyDome);

    this.loadSkyPanorama();
    this.applyPreset('garrison_yard');

    if (options.bus) {
      this.bindEvents(options.bus);
    }
  }

  private loadSkyPanorama(): void {
    if (typeof document === 'undefined') return;
    const base = import.meta.env?.BASE_URL ?? './';
    const url = `${base}art/sky_canyon_dusk.png`;
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        if (this.disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        this.skyTexture = tex;
        this.skyMaterial.uniforms.uSkyMap.value = tex;
        this.skyMaterial.uniforms.uHasSkyMap.value = this.activePreset.useSkyTexture ? 1 : 0;
      },
      undefined,
      () => {
        // Procedural gradient sky remains active seamlessly if panorama isn't present
      },
    );
  }

  bindEvents(bus: EventBus<GameEventMap>): void {
    this.unbindEvents();
    this.unsubs.push(
      bus.on('cannon:fire', ({ muzzlePos }) => {
        this.triggerFlash(muzzlePos, '#ffcf70', 46);
      }),
      bus.on('cannon:impact', ({ position }) => {
        this.triggerFlash(position, '#ff8636', 38);
      }),
      bus.on('story:tremor', ({ intensity }) => {
        this.tremorBoost = Math.max(this.tremorBoost, Math.min(1, intensity));
      }),
    );
  }

  unbindEvents(): void {
    for (let i = 0; i < this.unsubs.length; i++) {
      this.unsubs[i]();
    }
    this.unsubs.length = 0;
  }

  getPresetId(): LightingPresetId {
    return this.activePreset.id;
  }

  setShadowMapSize(size: number): void {
    const clamped = size >= 2048 ? 2048 : 1024;
    if (this.shadowMapSize === clamped) return;
    this.shadowMapSize = clamped;
    this.keyLight.shadow.mapSize.set(clamped, clamped);
    if (this.keyLight.shadow.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  applyPreset(id: LightingPresetId): SceneAtmosphereSpec {
    const spec = ATMOSPHERE_PRESETS[id] ?? ATMOSPHERE_PRESETS.garrison_yard;
    this.activePreset = spec;
    this.stampedeFlare = 0;
    this.tremorBoost = 0;

    // Scene FogExp2 & fallback background color
    const fogColor = new THREE.Color(spec.fogColor);
    this.scene.fog = new THREE.FogExp2(fogColor.getHex(), spec.fogDensity);
    this.scene.background = fogColor;

    // Key directional light
    this.keyLight.color.set(spec.keyColor);
    this.keyLight.intensity = spec.keyIntensity;
    this.keyOffset.set(spec.keyPosition.x, spec.keyPosition.y, spec.keyPosition.z);
    this.keyLight.position.copy(this.keyOffset);
    this.keyLight.target.position.set(0, 0, 0);
    this.keyLight.castShadow = spec.keyCastsShadow;
    const ext = spec.shadowExtent;
    const cam = this.keyLight.shadow.camera;
    cam.left = -ext;
    cam.right = ext;
    cam.top = ext;
    cam.bottom = -ext;
    cam.updateProjectionMatrix();

    // Hemisphere & Rim
    this.hemiLight.color.set(spec.hemiSky);
    this.hemiLight.groundColor.set(spec.hemiGround);
    this.hemiLight.intensity = spec.hemiIntensity;

    this.rimLight.color.set(spec.rimColor);
    this.rimLight.intensity = spec.rimIntensity;
    this.rimLight.position.set(spec.rimPosition.x, spec.rimPosition.y, spec.rimPosition.z);

    // Practical Lantern / Rubble Light
    this.practicalLight.visible = spec.practicalEnabled;
    this.practicalLight.color.set(spec.practicalColor);
    this.practicalLight.intensity = spec.practicalEnabled ? spec.practicalIntensity : 0;
    this.practicalLight.distance = spec.practicalDistance;
    this.practicalAnchor.set(
      spec.practicalPosition.x,
      spec.practicalPosition.y,
      spec.practicalPosition.z,
    );
    this.practicalLight.position.copy(this.practicalAnchor);
    this.practicalLight.castShadow = spec.practicalEnabled && spec.practicalCastsShadow;

    // Sky Dome uniforms
    const u = this.skyMaterial.uniforms;
    (u.uTop.value as THREE.Color).set(spec.skyTop);
    (u.uHorizon.value as THREE.Color).set(spec.skyHorizon);
    (u.uGround.value as THREE.Color).set(spec.skyGround);
    (u.uSunColor.value as THREE.Color).set(spec.sunColor);
    (u.uSunDir.value as THREE.Vector3)
      .set(spec.sunDir.x, spec.sunDir.y, spec.sunDir.z)
      .normalize();
    (u.uSkyTint.value as THREE.Color).set(spec.skyTextureTint);
    u.uHasSkyMap.value = this.skyTexture && spec.useSkyTexture ? 1 : 0;

    this.onExposureChange?.(spec.exposure, spec.envIntensity);
    return spec;
  }

  /** Shifts Scene 1A south window rim toward ominous crimson-ash dusk when monsters stampede. */
  setStampedeFlare(intensity: number): void {
    this.stampedeFlare = Math.max(0, Math.min(1, intensity));
  }

  /** Overrides practical lantern anchor (e.g., to match an animated GLB lantern node). */
  setPracticalAnchor(pos: Vec3): void {
    this.practicalAnchor.set(pos.x, pos.y, pos.z);
  }

  /** Triggers a pooled HDR flash (cannon muzzle blast, lightning, or titan slam flare). */
  triggerFlash(pos: Vec3, colorHex = '#ffcf70', peakIntensity = 45): void {
    this.flashLight.position.set(pos.x, pos.y, pos.z);
    this.flashLight.color.set(colorHex);
    this.flashIntensity = Math.max(this.flashIntensity, peakIntensity);
    this.flashLight.intensity = this.flashIntensity;
  }

  /**
   * Updates player-following shadow frustum (texel-snapped to kill shimmer),
   * infinite sky dome centering, lantern sway/flicker, train slit-window light pulses,
   * and HDR flash decay.
   */
  update(dt: number, elapsed: number, focusTarget?: Vec3, cameraPos?: Vec3): void {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
    const spec = this.activePreset;

    // 1. Keep sky dome centered on camera
    if (cameraPos) {
      this.skyDome.position.set(cameraPos.x, cameraPos.y, cameraPos.z);
    }

    // 2. Texel-snapped shadow frustum follow for open outdoor scenes
    if (focusTarget && spec.keyCastsShadow) {
      const worldUnitsPerTexel = (spec.shadowExtent * 2) / Math.max(256, this.shadowMapSize);
      const snapX = Math.round(focusTarget.x / worldUnitsPerTexel) * worldUnitsPerTexel;
      const snapZ = Math.round(focusTarget.z / worldUnitsPerTexel) * worldUnitsPerTexel;
      this.keyLight.target.position.set(snapX, 0, snapZ);
      this.keyLight.position.set(
        snapX + this.keyOffset.x,
        this.keyOffset.y,
        snapZ + this.keyOffset.z,
      );
      this.keyLight.target.updateMatrixWorld();
    }

    // 3. Decay tremor disturbance
    if (this.tremorBoost > 0) {
      this.tremorBoost = Math.max(0, this.tremorBoost - safeDt * 0.45);
    }

    // 4. Practical lantern flicker & pendulum motion (Scene 1A & Scene 2)
    if (spec.practicalEnabled) {
      const flickerWave =
        Math.sin(elapsed * 11.3) * 0.5 +
        Math.sin(elapsed * 23.7) * 0.3 +
        Math.cos(elapsed * 37.1) * 0.2;
      const flickerScale = 1 + flickerWave * (spec.practicalFlicker + this.tremorBoost * 0.16);
      this.practicalLight.intensity = Math.max(0.5, spec.practicalIntensity * flickerScale);

      const swingAmp = spec.practicalSwingAmp + this.tremorBoost * 0.42;
      if (swingAmp > 0.001) {
        const freq = spec.practicalSwingFreq + this.tremorBoost * 2.2;
        const swingX = Math.sin(elapsed * freq) * swingAmp;
        const swingZ = Math.cos(elapsed * freq * 0.72) * swingAmp * 0.35;
        this.practicalLight.position.set(
          this.practicalAnchor.x + swingX,
          this.practicalAnchor.y - Math.abs(swingX) * 0.14,
          this.practicalAnchor.z + swingZ,
        );
      } else {
        this.practicalLight.position.copy(this.practicalAnchor);
      }
    }

    // 5. Scene-specific dynamic lighting signatures
    if (spec.id === 'armored_train') {
      // Passing canyon rock pillars strobe the slit-window key shaft rhythmically
      const pillarPulse = 0.55 + 0.45 * Math.pow(Math.max(0.0001, Math.sin(elapsed * 4.8) * 0.5 + 0.5), 2.2);
      this.keyLight.intensity = spec.keyIntensity * pillarPulse;
    } else if (spec.id === 'farmhouse' && this.stampedeFlare > 0.001) {
      // Shift south window rim to ominous crimson-ash dusk flare during monster approach
      this.keyLight.color
        .set(spec.keyColor)
        .lerp(new THREE.Color('#e05428'), this.stampedeFlare * 0.85);
      this.keyLight.intensity = spec.keyIntensity * (1 + this.stampedeFlare * 1.4);
    }

    // 6. Pooled HDR Cannon / Impact Flash decay
    if (this.flashIntensity > 0.01) {
      this.flashIntensity *= Math.exp(-safeDt * 11.5);
      if (this.flashIntensity < 0.05) this.flashIntensity = 0;
      this.flashLight.intensity = this.flashIntensity;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unbindEvents();

    if (this.skyTexture) {
      this.skyTexture.dispose();
      this.skyTexture = null;
    }
    this.skyDome.geometry.dispose();
    this.skyMaterial.dispose();
    if (this.skyDome.parent) {
      this.skyDome.parent.remove(this.skyDome);
    }

    this.keyLight.shadow.map?.dispose();
    this.practicalLight.shadow.map?.dispose();
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
    this.root.clear();
  }
}
