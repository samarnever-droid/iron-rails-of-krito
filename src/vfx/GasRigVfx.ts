import * as THREE from 'three';
import type { QualityTier, Vec3 } from '../game/types';
import {
  bindDepthUniforms,
  clamp01,
  createBlastConeGeometry,
  createCatenaryCableStrip,
  createEnergyRibbonMaterial,
  createInstancedGlintMaterial,
  createInstancedSoftSmokeMaterial,
  createRibbonTrail,
  createSeededRng,
  DEPTH_FADE_GLSL,
  easeOutCubic,
  easeOutExpo,
  lerp,
  makeDepthUniforms,
  rngRange,
  type DepthSharedUniforms,
  type DynamicCatenaryCable,
  type DynamicRibbonTrail,
  type VfxTextureAtlas,
} from './kit';

const COL_STEAM_SHADOW = new THREE.Color('#5a6672');
const COL_STEAM_LIGHT = new THREE.Color('#dce6ee');
const COL_NOZZLE_CORE = new THREE.Color('#fff6e0');
const COL_STEEL_SPARK = new THREE.Color('#9ec5e8');
const COL_LOCK_SPARK = new THREE.Color('#ffd070');
const COL_CANYON_DUST = new THREE.Color('#9e7e5c');
const COL_GOLD_BOOST = new THREE.Color('#f4c44e');

export interface GasRigHookInput {
  active: boolean;
  origin: Vec3;
  anchor: Vec3;
  tension?: number;
  onTitan?: boolean;
}

export interface GasRigUpdateInput {
  position: Vec3;
  velocity?: Vec3;
  forward?: Vec3;
  up?: Vec3;
  speedMs?: number;
  isBoosting?: boolean;
  hasGasRig?: boolean;
  overdriveActive?: boolean;
  jetSocketPos?: Vec3;
  jetSocketDir?: Vec3;
  leftHookSocketPos?: Vec3;
  rightHookSocketPos?: Vec3;
  leftHook?: GasRigHookInput | null;
  rightHook?: GasRigHookInput | null;
}

interface HookAnimState {
  active: boolean;
  age: number;
  origin: THREE.Vector3;
  anchor: THREE.Vector3;
  tension: number;
  onTitan: boolean;
  sparkAccum: number;
}

interface SteamPuff {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scaleStart: number;
  scaleEnd: number;
  opacity: number;
  rot: number;
  rotSpeed: number;
  color: THREE.Color;
}

interface RigSpark {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  gravity: number;
  size: number;
  hdr: number;
  color: THREE.Color;
}

function createSteamJetConeMaterial(
  atlas: VfxTextureAtlas,
  depthShared?: DepthSharedUniforms | null,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      ...makeDepthUniforms(depthShared),
      uNoise: { value: atlas.noise },
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uOverdrive: { value: 0 },
      uColorEdge: { value: new THREE.Color('#6a737d') },
      uColorSteam: { value: COL_STEAM_LIGHT.clone() },
      uColorCore: { value: COL_NOZZLE_CORE.clone() },
      uColorOverdrive: { value: COL_GOLD_BOOST.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal + vec3(1e-5));
        vViewDir = normalize(cameraPosition - wp.xyz + vec3(1e-5));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${DEPTH_FADE_GLSL}
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform float uIntensity;
      uniform float uOverdrive;
      uniform vec3 uColorEdge;
      uniform vec3 uColorSteam;
      uniform vec3 uColorCore;
      uniform vec3 uColorOverdrive;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;

      void main() {
        if (uIntensity <= 0.004) discard;

        // High-speed pressurized jet streaks + Mach-diamond shock rings along vUv.y
        vec2 nUv = vec2(vUv.x * 2.5, vUv.y * 2.2 - uTime * 7.5);
        vec4 n = texture2D(uNoise, nUv);

        float mach = pow(max(0.0001, 0.5 + 0.5 * cos(vUv.y * 24.0 - uTime * 22.0)), 3.0) * (1.0 - vUv.y);
        float axial = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y + (n.b - 0.5) * 0.25));
        float ndotv = clamp(abs(dot(normalize(vNormalW + vec3(1e-5)), normalize(vViewDir + vec3(1e-5)))), 0.0, 1.0);
        float softSide = pow(max(0.0001, ndotv), 0.65);

        float core = clamp((1.0 - vUv.y) * 0.68 + mach * 0.55 + n.b * 0.35, 0.0, 1.0);
        float softDepth = smoothstep(0.0, 0.45, getSceneDepthDiff());
        float alpha = clamp(axial * softSide * softDepth * (0.42 + 0.58 * core) * uIntensity, 0.0, 1.0);
        if (alpha < 0.01) discard;

        vec3 hotCol = mix(uColorCore, uColorOverdrive, clamp(uOverdrive, 0.0, 1.0));
        vec3 col = mix(uColorEdge, uColorSteam * 1.15, smoothstep(0.12, 0.55, core));
        col = mix(col, hotCol * 1.65, smoothstep(0.58, 0.94, core));
        col = clamp(col, vec3(0.0), vec3(4.5));

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createSteelCableMaterial(atlas: VfxTextureAtlas): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uNoise: { value: atlas.noise },
      uTime: { value: 0 },
      uTension: { value: 0.5 },
      uFlash: { value: 0 },
      uColorDark: { value: new THREE.Color('#2a3440') },
      uColorSteel: { value: COL_STEEL_SPARK.clone() },
      uColorGlint: { value: COL_LOCK_SPARK.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform float uTension;
      uniform float uFlash;
      uniform vec3 uColorDark;
      uniform vec3 uColorSteel;
      uniform vec3 uColorGlint;
      varying vec2 vUv;

      void main() {
        float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
        float braid = 0.5 + 0.5 * sin(vUv.x * 110.0 - uTime * 18.0 * (0.3 + uTension));
        float spec = pow(max(0.0001, across), 1.8) * (0.65 + 0.35 * braid);
        float pulsePos = fract(uTime * 2.6);
        float pulseDist = (vUv.x - pulsePos) * 14.0;
        float tensionPulse = exp(-(pulseDist * pulseDist)) * (uTension * 0.85 + uFlash * 1.4);

        vec3 col = mix(uColorDark, uColorSteel * 1.25, spec);
        col += uColorGlint * (tensionPulse * 1.5 + uFlash * 1.1) * across;
        col = clamp(col, vec3(0.0), vec3(4.5));

        float alpha = clamp(smoothstep(0.04, 0.35, across), 0.0, 1.0);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createSpeedlineTunnelMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uOverdrive: { value: 0 },
      uColorWind: { value: COL_STEAM_LIGHT.clone() },
      uColorSteel: { value: COL_STEEL_SPARK.clone() },
      uColorGold: { value: COL_GOLD_BOOST.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uOverdrive;
      uniform vec3 uColorWind;
      uniform vec3 uColorSteel;
      uniform vec3 uColorGold;
      varying vec2 vUv;

      float hash11(float p) {
        p = fract(p * 0.1031);
        p *= p + 33.33;
        p *= p + p;
        return fract(p);
      }

      void main() {
        if (uIntensity <= 0.004) discard;
        // High-frequency crisp anime/cinematic peripheral streaks
        float seg = floor(vUv.x * 96.0);
        float segF = fract(vUv.x * 96.0);
        float rnd = hash11(seg + floor(uTime * 18.0) * 13.7);
        float rnd2 = hash11(seg * 1.7 + 5.1);

        float lineWidth = 0.12 + 0.18 * rnd2;
        float across = 1.0 - smoothstep(0.0, lineWidth, abs(segF - 0.5));
        float streakGate = step(0.62 - uIntensity * 0.24, rnd);

        // Keep center screen completely clear — only outer peripheral cone band illuminates
        float zSlide = fract(vUv.y * 1.8 - uTime * (3.2 + uIntensity * 4.0) + rnd2);
        float zFade = smoothstep(0.0, 0.25, zSlide) * (1.0 - smoothstep(0.55, 1.0, zSlide));
        float rimFade = smoothstep(0.04, 0.28, vUv.y) * (1.0 - smoothstep(0.72, 0.98, vUv.y));

        float mask = across * streakGate * zFade * rimFade * uIntensity;
        if (mask < 0.015) discard;

        vec3 baseCol = mix(uColorSteel, uColorWind, rnd2);
        vec3 col = mix(baseCol, uColorGold * 1.25, clamp(uOverdrive, 0.0, 1.0));
        col = clamp(col * 1.35, vec3(0.0), vec3(3.2));
        gl_FragColor = vec4(col, clamp(mask * 0.62, 0.0, 0.72));
      }
    `,
  });
}

/**
 * Pressurized Gas Rig traversal VFX:
 *  - Dual-nozzle white pressurized steam jet cones + depth-softened steam wake trails
 *  - Dual catenary-to-straight braided steel grapple cables + anchor metallic tension sparks
 *  - Velocity-driven twin aerial wind ribbons + dynamic peripheral anime/cinematic speedlines
 */
export class GasRigVfx {
  private readonly root: THREE.Group;
  private rng: () => number;
  private elapsed = 0;
  private qualityTier: QualityTier;
  private reducedMotion = false;

  // Dual-nozzle steam jet cones
  private readonly jetConeGeo: THREE.BufferGeometry;
  private readonly jetConeMat: THREE.ShaderMaterial;
  private readonly jetLeftMesh: THREE.Mesh;
  private readonly jetRightMesh: THREE.Mesh;
  private boostImpulse = 0;
  private steamSpawnAccum = 0;

  // Pressurized steam wake puffs (1 InstancedMesh)
  private readonly maxSteamPuffs: number;
  private readonly steamPuffs: SteamPuff[] = [];
  private steamCursor = 0;
  private readonly steamMesh: THREE.InstancedMesh;
  private readonly steamMat: THREE.ShaderMaterial;
  private readonly steamParamAttr: THREE.InstancedBufferAttribute;

  // Dual catenary-to-straight steel grapple cables
  private readonly cableMatL: THREE.ShaderMaterial;
  private readonly cableMatR: THREE.ShaderMaterial;
  private readonly cableL: DynamicCatenaryCable;
  private readonly cableR: DynamicCatenaryCable;
  private readonly hookStateL: HookAnimState = {
    active: false,
    age: 0,
    origin: new THREE.Vector3(),
    anchor: new THREE.Vector3(),
    tension: 0,
    onTitan: false,
    sparkAccum: 0,
  };
  private readonly hookStateR: HookAnimState = {
    active: false,
    age: 0,
    origin: new THREE.Vector3(),
    anchor: new THREE.Vector3(),
    tension: 0,
    onTitan: false,
    sparkAccum: 0,
  };

  // Anchor tension sparks & boot sparks (1 InstancedMesh)
  private readonly maxSparks: number;
  private readonly sparks: RigSpark[] = [];
  private sparkCursor = 0;
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly sparkParamAttr: THREE.InstancedBufferAttribute;

  // Twin velocity-driven aerial wind ribbons
  private readonly windRibbonMat: THREE.ShaderMaterial;
  private readonly windRibbonL: DynamicRibbonTrail;
  private readonly windRibbonR: DynamicRibbonTrail;
  private windInitialized = false;
  private readonly lastPlayerPos = new THREE.Vector3();

  // Dynamic peripheral anime/cinematic speedlines tunnel (camera-tracked)
  private readonly speedlineGeo: THREE.BufferGeometry;
  private readonly speedlineMat: THREE.ShaderMaterial;
  private readonly speedlineMesh: THREE.Mesh;

  // Pre-allocated scratch math
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpPos2 = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly yAxis = new THREE.Vector3(0, 1, 0);
  private readonly zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  private activeDrawCalls = 0;

  constructor(
    parent: THREE.Group,
    atlas: VfxTextureAtlas,
    depthShared: DepthSharedUniforms | null,
    qualityTier: QualityTier = 'high',
    seed = 223007,
  ) {
    this.qualityTier = qualityTier;
    this.rng = createSeededRng(seed);

    this.root = new THREE.Group();
    this.root.name = 'Vfx_GasRig';
    parent.add(this.root);

    this.maxSteamPuffs = qualityTier === 'high' ? 96 : 52;
    this.maxSparks = qualityTier === 'high' ? 96 : 52;

    // Dual-nozzle pressurized steam jet cones
    this.jetConeGeo = createBlastConeGeometry(0.07, 0.44, 2.8, 16, 8, 0.85);
    this.jetConeMat = createSteamJetConeMaterial(atlas, depthShared);
    this.jetLeftMesh = new THREE.Mesh(this.jetConeGeo, this.jetConeMat);
    this.jetLeftMesh.visible = false;
    this.jetLeftMesh.frustumCulled = false;
    this.root.add(this.jetLeftMesh);

    this.jetRightMesh = new THREE.Mesh(this.jetConeGeo, this.jetConeMat);
    this.jetRightMesh.visible = false;
    this.jetRightMesh.frustumCulled = false;
    this.root.add(this.jetRightMesh);

    // Pressurized steam wake puffs InstancedMesh
    const steamGeo = new THREE.PlaneGeometry(1, 1);
    const steamParams = new Float32Array(this.maxSteamPuffs * 4);
    this.steamParamAttr = new THREE.InstancedBufferAttribute(steamParams, 4);
    this.steamParamAttr.setUsage(THREE.DynamicDrawUsage);
    steamGeo.setAttribute('aParam', this.steamParamAttr);

    this.steamMat = createInstancedSoftSmokeMaterial(atlas.smokePuff, {
      depthShared,
      colorShadow: '#5b6774',
      colorLit: '#dce6ee',
      softRange: 0.75,
    });
    this.steamMesh = new THREE.InstancedMesh(steamGeo, this.steamMat, this.maxSteamPuffs);
    this.steamMesh.frustumCulled = false;
    this.steamMesh.visible = false;
    for (let i = 0; i < this.maxSteamPuffs; i += 1) {
      this.steamMesh.setMatrixAt(i, this.zeroMat);
      this.steamMesh.setColorAt(i, COL_STEAM_LIGHT);
      this.steamPuffs.push({
        active: false,
        age: 0,
        life: 0.7,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scaleStart: 0.4,
        scaleEnd: 2.0,
        opacity: 0.65,
        rot: 0,
        rotSpeed: 0,
        color: COL_STEAM_LIGHT.clone(),
      });
    }
    this.steamMesh.instanceMatrix.needsUpdate = true;
    if (this.steamMesh.instanceColor) this.steamMesh.instanceColor.needsUpdate = true;
    this.root.add(this.steamMesh);

    // Dual catenary-to-straight steel grapple cables
    this.cableMatL = createSteelCableMaterial(atlas);
    this.cableMatR = createSteelCableMaterial(atlas);
    this.cableL = createCatenaryCableStrip(22, this.cableMatL);
    this.cableR = createCatenaryCableStrip(22, this.cableMatR);
    this.cableL.mesh.visible = false;
    this.cableR.mesh.visible = false;
    this.root.add(this.cableL.mesh);
    this.root.add(this.cableR.mesh);

    // Metallic anchor & wall-kick sparks InstancedMesh
    const sparkGeo = new THREE.PlaneGeometry(1, 1);
    const sparkParams = new Float32Array(this.maxSparks * 4);
    this.sparkParamAttr = new THREE.InstancedBufferAttribute(sparkParams, 4);
    this.sparkParamAttr.setUsage(THREE.DynamicDrawUsage);
    sparkGeo.setAttribute('aParam', this.sparkParamAttr);

    this.sparkMat = createInstancedGlintMaterial(atlas.starGlint, depthShared);
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, this.sparkMat, this.maxSparks);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.visible = false;
    for (let i = 0; i < this.maxSparks; i += 1) {
      this.sparkMesh.setMatrixAt(i, this.zeroMat);
      this.sparkMesh.setColorAt(i, COL_STEEL_SPARK);
      this.sparks.push({
        active: false,
        age: 0,
        life: 0.4,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        gravity: 14,
        size: 0.25,
        hdr: 2.2,
        color: COL_STEEL_SPARK.clone(),
      });
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    this.root.add(this.sparkMesh);

    // Velocity-driven twin aerial wind ribbons
    this.windRibbonMat = createEnergyRibbonMaterial(atlas.noise, {
      colorOuter: '#6a737d',
      colorMid: '#dce6ee',
      colorHot: '#fff6e0',
      scrollSpeed: 4.5,
      hdrBoost: 1.35,
      additive: true,
    });
    this.windRibbonMat.uniforms.uOpacity.value = 0;
    this.windRibbonL = createRibbonTrail(18, this.windRibbonMat);
    this.windRibbonR = createRibbonTrail(18, this.windRibbonMat);
    this.windRibbonL.mesh.visible = false;
    this.windRibbonR.mesh.visible = false;
    this.root.add(this.windRibbonL.mesh);
    this.root.add(this.windRibbonR.mesh);

    // Peripheral anime/cinematic 3D speedlines cone (aligned along -Z in camera local space)
    this.speedlineGeo = new THREE.CylinderGeometry(1.75, 2.35, 3.8, 36, 1, true);
    this.speedlineGeo.rotateX(Math.PI / 2);
    this.speedlineGeo.translate(0, 0, -2.5);
    this.speedlineMat = createSpeedlineTunnelMaterial();
    this.speedlineMesh = new THREE.Mesh(this.speedlineGeo, this.speedlineMat);
    this.speedlineMesh.visible = false;
    this.speedlineMesh.frustumCulled = false;
    this.speedlineMesh.renderOrder = 999;
    this.root.add(this.speedlineMesh);
  }

  public setDepthShared(depthShared: DepthSharedUniforms | null): void {
    bindDepthUniforms(this.jetConeMat, depthShared);
    bindDepthUniforms(this.steamMat, depthShared);
    bindDepthUniforms(this.sparkMat, depthShared);
  }

  public setQualityTier(tier: QualityTier): void {
    this.qualityTier = tier;
  }

  public setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    if (on) {
      this.speedlineMesh.visible = false;
    }
  }

  public seed(n: number): void {
    this.rng = createSeededRng(n ^ 0x91e2a7);
  }

  /**
   * Snap-launch steel grapple cable + anchor lock impact burst & metallic tension sparks.
   */
  public triggerHookFire(
    side: 'left' | 'right',
    origin: Vec3,
    anchor: Vec3,
    onTitan: boolean,
  ): void {
    const hs = side === 'left' ? this.hookStateL : this.hookStateR;
    hs.active = true;
    hs.age = 0;
    hs.origin.set(origin.x, origin.y, origin.z);
    hs.anchor.set(anchor.x, anchor.y, anchor.z);
    hs.tension = 0.25;
    hs.onTitan = onTitan;
    hs.sparkAccum = 0;

    // Anchor impact spark fountain + steel cross glint
    const count = this.qualityTier === 'high' ? 22 : 12;
    this.tmpDir.subVectors(hs.origin, hs.anchor);
    if (this.tmpDir.lengthSq() < 1e-6) this.tmpDir.set(0, 1, 0);
    else this.tmpDir.normalize();

    for (let i = 0; i < count; i += 1) {
      const spd = rngRange(this.rng, 6, 20);
      this.spawnSpark(
        anchor.x,
        anchor.y,
        anchor.z,
        this.tmpDir.x * spd * 0.55 + rngRange(this.rng, -8, 8),
        this.tmpDir.y * spd * 0.55 + rngRange(this.rng, -3, 9),
        this.tmpDir.z * spd * 0.55 + rngRange(this.rng, -8, 8),
        rngRange(this.rng, 0.22, 0.52),
        rngRange(this.rng, 0.18, 0.36),
        14,
        onTitan ? 2.6 : 2.1,
        i % 2 === 0 ? COL_LOCK_SPARK : COL_STEEL_SPARK,
      );
    }

    // Small dust/steam puff at anchor bite point
    for (let i = 0; i < 4; i += 1) {
      this.spawnSteamPuff(
        anchor.x,
        anchor.y,
        anchor.z,
        this.tmpDir.x * 2.5 + rngRange(this.rng, -1.8, 1.8),
        rngRange(this.rng, 0.5, 2.2),
        this.tmpDir.z * 2.5 + rngRange(this.rng, -1.8, 1.8),
        0.55,
        0.45,
        1.65,
        0.52,
        onTitan ? COL_STEAM_LIGHT : COL_CANYON_DUST,
      );
    }
  }

  public triggerHookRelease(side: 'left' | 'right'): void {
    const hs = side === 'left' ? this.hookStateL : this.hookStateR;
    if (hs.active) {
      // Quick tension-release steam hiss at hip winch
      this.spawnSteamPuff(
        hs.origin.x,
        hs.origin.y,
        hs.origin.z,
        rngRange(this.rng, -1.5, 1.5),
        rngRange(this.rng, 0.4, 1.8),
        rngRange(this.rng, -1.5, 1.5),
        0.42,
        0.35,
        1.2,
        0.45,
        COL_STEAM_LIGHT,
      );
    }
    hs.active = false;
  }

  public triggerBoostStart(position: Vec3, dir: Vec3): void {
    this.boostImpulse = 1.0;
    const count = this.qualityTier === 'high' ? 12 : 6;
    for (let i = 0; i < count; i += 1) {
      const backSpd = rngRange(this.rng, 6, 15);
      this.spawnSteamPuff(
        position.x - dir.x * 0.4,
        position.y - dir.y * 0.4,
        position.z - dir.z * 0.4,
        -dir.x * backSpd + rngRange(this.rng, -2.5, 2.5),
        -dir.y * backSpd + rngRange(this.rng, -1.5, 2.5),
        -dir.z * backSpd + rngRange(this.rng, -2.5, 2.5),
        rngRange(this.rng, 0.42, 0.82),
        0.55,
        rngRange(this.rng, 2.1, 3.4),
        0.72,
        COL_STEAM_LIGHT,
      );
    }
  }

  public triggerBoostStop(): void {
    this.boostImpulse = Math.min(this.boostImpulse, 0.25);
  }

  public triggerWallKick(position: Vec3, normal: Vec3): void {
    for (let i = 0; i < 10; i += 1) {
      this.spawnSpark(
        position.x,
        position.y,
        position.z,
        normal.x * rngRange(this.rng, 4, 12) + rngRange(this.rng, -4, 4),
        normal.y * rngRange(this.rng, 2, 8) + rngRange(this.rng, 0, 5),
        normal.z * rngRange(this.rng, 4, 12) + rngRange(this.rng, -4, 4),
        rngRange(this.rng, 0.2, 0.44),
        0.22,
        14,
        2.0,
        i % 3 === 0 ? COL_LOCK_SPARK : COL_STEEL_SPARK,
      );
    }
    for (let i = 0; i < 6; i += 1) {
      this.spawnSteamPuff(
        position.x,
        position.y,
        position.z,
        normal.x * rngRange(this.rng, 2, 6) + rngRange(this.rng, -2, 2),
        rngRange(this.rng, 0.5, 2.5),
        normal.z * rngRange(this.rng, 2, 6) + rngRange(this.rng, -2, 2),
        0.65,
        0.5,
        2.1,
        0.58,
        COL_CANYON_DUST,
      );
    }
  }

  public triggerLanding(position: Vec3, speed: number, skid: boolean): void {
    const intensity = clamp01(speed / 28);
    const puffCount = Math.round(lerp(5, 14, intensity));
    for (let i = 0; i < puffCount; i += 1) {
      const ang = (i / puffCount) * Math.PI * 2 + rngRange(this.rng, -0.2, 0.2);
      const radSpd = rngRange(this.rng, 3.0, 9.5) * (0.5 + intensity);
      this.spawnSteamPuff(
        position.x + Math.cos(ang) * 0.4,
        position.y + 0.15,
        position.z + Math.sin(ang) * 0.4,
        Math.cos(ang) * radSpd,
        rngRange(this.rng, 0.6, 2.6),
        Math.sin(ang) * radSpd,
        rngRange(this.rng, 0.55, 1.05),
        0.45,
        rngRange(this.rng, 1.8, 3.2),
        0.6,
        COL_CANYON_DUST,
      );
    }
    if (skid) {
      for (let i = 0; i < 12; i += 1) {
        this.spawnSpark(
          position.x,
          position.y + 0.1,
          position.z,
          rngRange(this.rng, -6, 6),
          rngRange(this.rng, 2, 7),
          rngRange(this.rng, -6, 6),
          0.32,
          0.2,
          16,
          2.0,
          COL_LOCK_SPARK,
        );
      }
    }
  }

  public triggerResupply(position: Vec3): void {
    for (let i = 0; i < 14; i += 1) {
      const ang = (i / 14) * Math.PI * 2;
      this.spawnSteamPuff(
        position.x + Math.cos(ang) * 0.5,
        position.y + 0.8,
        position.z + Math.sin(ang) * 0.5,
        Math.cos(ang) * 3.2,
        rngRange(this.rng, 2.2, 5.2),
        Math.sin(ang) * 3.2,
        0.85,
        0.5,
        2.4,
        0.65,
        COL_STEAM_LIGHT,
      );
    }
    for (let i = 0; i < 16; i += 1) {
      const ang = rngRange(this.rng, 0, Math.PI * 2);
      this.spawnSpark(
        position.x + Math.cos(ang) * 0.6,
        position.y + 0.9,
        position.z + Math.sin(ang) * 0.6,
        Math.cos(ang) * 4.0,
        rngRange(this.rng, 3.5, 8.5),
        Math.sin(ang) * 4.0,
        0.55,
        0.26,
        6.0,
        2.3,
        i % 2 === 0 ? COL_GOLD_BOOST : COL_STEEL_SPARK,
      );
    }
  }

  private spawnSteamPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    scaleStart: number,
    scaleEnd: number,
    opacity: number,
    color: THREE.Color,
  ): void {
    const p = this.steamPuffs[this.steamCursor];
    this.steamCursor = (this.steamCursor + 1) % this.maxSteamPuffs;

    p.active = true;
    p.age = 0;
    p.life = life;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.scaleStart = scaleStart;
    p.scaleEnd = scaleEnd;
    p.opacity = opacity;
    p.rot = rngRange(this.rng, 0, Math.PI * 2);
    p.rotSpeed = rngRange(this.rng, -1.8, 1.8);
    p.color.copy(color);
  }

  private spawnSpark(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    gravity: number,
    hdr: number,
    color: THREE.Color,
  ): void {
    const s = this.sparks[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;

    s.active = true;
    s.age = 0;
    s.life = life;
    s.pos.set(x, y, z);
    s.vel.set(vx, vy, vz);
    s.gravity = gravity;
    s.size = size;
    s.hdr = hdr;
    s.color.copy(color);
  }

  public update(dt: number, camera: THREE.Camera, player?: GasRigUpdateInput | null): void {
    this.elapsed += dt;
    let drawCalls = 0;

    this.boostImpulse = Math.max(0, this.boostImpulse - dt * 2.8);

    // Determine player basis & speed safely even when optional fields omitted
    const hasPlayer = Boolean(player);
    const hasRig = Boolean(player && player.hasGasRig !== false);
    const speedMs = player?.speedMs ?? (player?.velocity
      ? Math.hypot(player.velocity.x, player.velocity.y, player.velocity.z)
      : 0);
    const isBoosting = Boolean(player?.isBoosting);
    const overdrive = player?.overdriveActive ? 1.0 : 0.0;

    if (player && hasRig) {
      // Forward & right vectors
      if (player.forward) {
        this.tmpDir.set(player.forward.x, player.forward.y, player.forward.z);
      } else if (player.velocity && speedMs > 0.5) {
        this.tmpDir.set(player.velocity.x, player.velocity.y, player.velocity.z);
      } else {
        this.tmpDir.set(0, 0, 1);
      }
      if (this.tmpDir.lengthSq() < 1e-6) this.tmpDir.set(0, 0, 1);
      else this.tmpDir.normalize();

      this.tmpUp.set(
        player.up?.x ?? 0,
        player.up?.y ?? 1,
        player.up?.z ?? 0,
      );
      if (this.tmpUp.lengthSq() < 1e-6) this.tmpUp.set(0, 1, 0);
      else this.tmpUp.normalize();

      this.tmpRight.crossVectors(this.tmpDir, this.tmpUp);
      if (this.tmpRight.lengthSq() < 1e-6) this.tmpRight.set(1, 0, 0);
      else this.tmpRight.normalize();

      // 1. Dual-nozzle pressurized steam jets
      const jetIntensity = clamp01(
        (isBoosting ? 1.0 : 0.0) +
          this.boostImpulse * 0.85 +
          clamp01((speedMs - 14) / 36) * 0.45,
      );
      if (jetIntensity > 0.04) {
        const basePos = player.jetSocketPos
          ? this.tmpPos.set(player.jetSocketPos.x, player.jetSocketPos.y, player.jetSocketPos.z)
          : this.tmpPos
              .set(player.position.x, player.position.y + 0.92, player.position.z)
              .addScaledVector(this.tmpDir, -0.32);

        const exhaustDir = player.jetSocketDir
          ? this.tmpPos2.set(player.jetSocketDir.x, player.jetSocketDir.y, player.jetSocketDir.z).normalize()
          : this.tmpPos2.copy(this.tmpDir).negate();

        this.tmpQuat.setFromUnitVectors(this.zAxis, exhaustDir);
        const coneLen = lerp(0.55, 1.55, jetIntensity) * (isBoosting ? 1.35 : 0.95);
        const coneRad = lerp(0.65, 1.25, jetIntensity);

        this.jetLeftMesh.position.copy(basePos).addScaledVector(this.tmpRight, -0.22);
        this.jetLeftMesh.quaternion.copy(this.tmpQuat);
        this.jetLeftMesh.scale.set(coneRad, coneRad, coneLen);
        this.jetLeftMesh.visible = true;

        this.jetRightMesh.position.copy(basePos).addScaledVector(this.tmpRight, 0.22);
        this.jetRightMesh.quaternion.copy(this.tmpQuat);
        this.jetRightMesh.scale.set(coneRad, coneRad, coneLen);
        this.jetRightMesh.visible = true;

        this.jetConeMat.uniforms.uTime.value = this.elapsed;
        this.jetConeMat.uniforms.uIntensity.value = jetIntensity;
        this.jetConeMat.uniforms.uOverdrive.value = overdrive;
        drawCalls += 2;

        // Continuous dual-nozzle white steam wake puffs
        const spawnInterval = isBoosting ? 0.022 : 0.055;
        this.steamSpawnAccum += dt;
        if (this.steamSpawnAccum >= spawnInterval) {
          this.steamSpawnAccum = 0;
          const sideSign = this.steamCursor % 2 === 0 ? -0.22 : 0.22;
          const nozzleX = basePos.x + this.tmpRight.x * sideSign;
          const nozzleY = basePos.y + this.tmpRight.y * sideSign;
          const nozzleZ = basePos.z + this.tmpRight.z * sideSign;
          const ejectSpd = isBoosting ? 9.0 : 4.0;
          this.spawnSteamPuff(
            nozzleX,
            nozzleY,
            nozzleZ,
            exhaustDir.x * ejectSpd + rngRange(this.rng, -1.2, 1.2),
            exhaustDir.y * ejectSpd + rngRange(this.rng, -0.4, 1.4),
            exhaustDir.z * ejectSpd + rngRange(this.rng, -1.2, 1.2),
            rngRange(this.rng, 0.38, 0.72),
            isBoosting ? 0.42 : 0.28,
            isBoosting ? 2.4 : 1.5,
            isBoosting ? 0.62 : 0.38,
            overdrive > 0.5 ? COL_NOZZLE_CORE : COL_STEAM_LIGHT,
          );
        }
      } else {
        this.jetLeftMesh.visible = false;
        this.jetRightMesh.visible = false;
      }

      // 2. Sync hook state from playerState if supplied directly
      this.syncHookFromPlayer(this.hookStateL, player.leftHook, player.leftHookSocketPos, player.position, -0.28);
      this.syncHookFromPlayer(this.hookStateR, player.rightHook, player.rightHookSocketPos, player.position, 0.28);

      // 3. Velocity-driven twin aerial wind ribbons
      const pPos = this.tmpPos.set(player.position.x, player.position.y + 1.05, player.position.z);
      if (!this.windInitialized || pPos.distanceToSquared(this.lastPlayerPos) > 144) {
        this.windRibbonL.reset(pPos);
        this.windRibbonR.reset(pPos);
        this.windInitialized = true;
      }
      this.lastPlayerPos.copy(pPos);

      const windAlpha = clamp01((speedMs - 16) / 28);
      if (windAlpha > 0.02) {
        this.tmpPos2.copy(pPos).addScaledVector(this.tmpRight, -0.52);
        this.windRibbonL.push(this.tmpPos2, camera.position, lerp(0.14, 0.34, windAlpha));
        this.tmpPos2.copy(pPos).addScaledVector(this.tmpRight, 0.52);
        this.windRibbonR.push(this.tmpPos2, camera.position, lerp(0.14, 0.34, windAlpha));

        this.windRibbonMat.uniforms.uTime.value = this.elapsed;
        this.windRibbonMat.uniforms.uOpacity.value = windAlpha * 0.72;
        this.windRibbonL.mesh.visible = true;
        this.windRibbonR.mesh.visible = true;
        drawCalls += 2;
      } else {
        this.windRibbonL.mesh.visible = false;
        this.windRibbonR.mesh.visible = false;
      }
    } else {
      this.jetLeftMesh.visible = false;
      this.jetRightMesh.visible = false;
      this.windRibbonL.mesh.visible = false;
      this.windRibbonR.mesh.visible = false;
    }

    // 4. Update left & right catenary-to-straight steel grapple cables
    drawCalls += this.updateCable(this.hookStateL, this.cableL, this.cableMatL, camera.position, dt);
    drawCalls += this.updateCable(this.hookStateR, this.cableR, this.cableMatR, camera.position, dt);

    // 5. Dynamic peripheral anime/cinematic speedlines tunnel tracked to camera
    const speedlineIntensity =
      !this.reducedMotion && hasPlayer && hasRig
        ? clamp01((speedMs - 24) / 38 + (isBoosting ? 0.25 : 0))
        : 0;
    if (speedlineIntensity > 0.02) {
      this.speedlineMesh.position.copy(camera.position);
      this.speedlineMesh.quaternion.copy(camera.quaternion);
      this.speedlineMat.uniforms.uTime.value = this.elapsed;
      this.speedlineMat.uniforms.uIntensity.value = speedlineIntensity;
      this.speedlineMat.uniforms.uOverdrive.value = overdrive;
      this.speedlineMesh.visible = true;
      drawCalls += 1;
    } else {
      this.speedlineMesh.visible = false;
    }

    // 6. Update pressurized steam wake puffs InstancedMesh
    let activeSteam = 0;
    const sArr = this.steamParamAttr.array as Float32Array;
    for (let i = 0; i < this.maxSteamPuffs; i += 1) {
      const p = this.steamPuffs[i];
      if (!p.active) {
        sArr[i * 4 + 0] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        sArr[i * 4 + 0] = 0;
        this.steamMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }
      const t = p.age / p.life;
      p.vel.multiplyScalar(Math.exp(-2.2 * dt));
      p.vel.y += 1.4 * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.rot += p.rotSpeed * dt;

      const scale = lerp(p.scaleStart, p.scaleEnd, easeOutCubic(t));
      const opacity = p.opacity * clamp01(t / 0.14) * (1.0 - clamp01((t - 0.3) / 0.7));
      const dissolve = clamp01((t - 0.25) / 0.75) * 0.85;

      this.tmpScale.set(scale, scale, scale);
      this.tmpQuat.identity();
      this.tmpMat.compose(p.pos, this.tmpQuat, this.tmpScale);
      this.steamMesh.setMatrixAt(i, this.tmpMat);
      this.steamMesh.setColorAt(i, p.color);

      const off = i * 4;
      sArr[off + 0] = opacity;
      sArr[off + 1] = dissolve;
      sArr[off + 2] = 0;
      sArr[off + 3] = p.rot;
      activeSteam += 1;
    }
    this.steamMesh.visible = activeSteam > 0;
    if (activeSteam > 0) {
      this.steamMesh.instanceMatrix.needsUpdate = true;
      if (this.steamMesh.instanceColor) this.steamMesh.instanceColor.needsUpdate = true;
      this.steamParamAttr.needsUpdate = true;
      drawCalls += 1;
    }

    // 7. Update steel sparks InstancedMesh
    let activeSparks = 0;
    const kArr = this.sparkParamAttr.array as Float32Array;
    for (let i = 0; i < this.maxSparks; i += 1) {
      const s = this.sparks[i];
      if (!s.active) {
        kArr[i * 4 + 0] = 0;
        continue;
      }
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        kArr[i * 4 + 0] = 0;
        this.sparkMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }
      const t = s.age / s.life;
      s.vel.y -= s.gravity * dt;
      s.vel.multiplyScalar(Math.exp(-1.2 * dt));
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.05) {
        s.pos.y = 0.05;
        s.vel.y = Math.abs(s.vel.y) * 0.3;
      }

      const spd = s.vel.length();
      if (spd > 1.2) {
        this.tmpDir.copy(s.vel).divideScalar(spd);
        this.tmpQuat.setFromUnitVectors(this.yAxis, this.tmpDir);
        this.tmpScale.set(s.size * 0.42, Math.min(2.1, s.size * (1.0 + spd * 0.14)), s.size * 0.42);
      } else {
        this.tmpQuat.identity();
        this.tmpScale.set(s.size, s.size, s.size);
      }
      this.tmpMat.compose(s.pos, this.tmpQuat, this.tmpScale);
      this.sparkMesh.setMatrixAt(i, this.tmpMat);
      this.sparkMesh.setColorAt(i, s.color);

      const off = i * 4;
      kArr[off + 0] = 1.0 - t * t;
      kArr[off + 1] = s.hdr;
      kArr[off + 2] = spd > 1.2 ? 1.0 : 0.0;
      kArr[off + 3] = 0;
      activeSparks += 1;
    }
    this.sparkMesh.visible = activeSparks > 0;
    if (activeSparks > 0) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
      this.sparkParamAttr.needsUpdate = true;
      drawCalls += 1;
    }

    this.activeDrawCalls = drawCalls;
  }

  private syncHookFromPlayer(
    hs: HookAnimState,
    hookInput: GasRigHookInput | null | undefined,
    socketPos: Vec3 | undefined,
    playerPos: Vec3,
    lateralOffset: number,
  ): void {
    if (hookInput) {
      if (hookInput.active) {
        if (!hs.active) {
          hs.age = 0;
        }
        hs.active = true;
        hs.origin.set(hookInput.origin.x, hookInput.origin.y, hookInput.origin.z);
        hs.anchor.set(hookInput.anchor.x, hookInput.anchor.y, hookInput.anchor.z);
        hs.tension = hookInput.tension ?? Math.min(1, hs.age * 3.5);
        hs.onTitan = Boolean(hookInput.onTitan);
      } else {
        hs.active = false;
      }
    } else if (hs.active) {
      // Follow live hip winch socket when hook was triggered via EventBus
      if (socketPos) {
        hs.origin.set(socketPos.x, socketPos.y, socketPos.z);
      } else {
        hs.origin.set(
          playerPos.x + this.tmpRight.x * lateralOffset,
          playerPos.y + 0.92,
          playerPos.z + this.tmpRight.z * lateralOffset,
        );
      }
      hs.tension = clamp01(hs.age / 0.28);
    }
  }

  private updateCable(
    hs: HookAnimState,
    cable: DynamicCatenaryCable,
    mat: THREE.ShaderMaterial,
    cameraPos: THREE.Vector3,
    dt: number,
  ): number {
    if (!hs.active) {
      cable.mesh.visible = false;
      return 0;
    }
    hs.age += dt;
    const dist = hs.origin.distanceTo(hs.anchor);
    if (dist < 0.15) {
      cable.mesh.visible = false;
      return 0;
    }

    // Rapid whip launch (0.09s) -> catenary sag pulls taut into straight vibrating steel
    const launchT = easeOutExpo(clamp01(hs.age / 0.09));
    this.tmpPos2.lerpVectors(hs.origin, hs.anchor, launchT);

    const taut = clamp01(Math.max(hs.tension, (hs.age - 0.08) / 0.24));
    const maxSag = Math.min(2.2, dist * 0.095);
    const sag = lerp(maxSag, 0.03, easeOutCubic(taut));
    const vibAmp = (1.0 - taut * 0.65) * 0.085 + taut * 0.025;

    mat.uniforms.uTime.value = this.elapsed;
    mat.uniforms.uTension.value = taut;
    mat.uniforms.uFlash.value = Math.exp(-hs.age * 11.0);

    cable.update(hs.origin, this.tmpPos2, {
      cameraPos,
      sag,
      width: 0.058,
      vibrationAmp: vibAmp,
      vibrationPhase: this.elapsed * 42.0,
    });

    // Periodic metallic tension sparks at anchor point while taut
    if (launchT > 0.95 && taut > 0.65) {
      hs.sparkAccum += dt;
      if (hs.sparkAccum >= 0.16) {
        hs.sparkAccum = 0;
        this.spawnSpark(
          hs.anchor.x,
          hs.anchor.y,
          hs.anchor.z,
          rngRange(this.rng, -3.5, 3.5),
          rngRange(this.rng, 1.5, 5.0),
          rngRange(this.rng, -3.5, 3.5),
          0.26,
          0.18,
          12,
          2.0,
          COL_LOCK_SPARK,
        );
      }
    }

    return 1;
  }

  public getActiveDrawCalls(): number {
    return this.activeDrawCalls;
  }

  public reset(): void {
    this.boostImpulse = 0;
    this.hookStateL.active = false;
    this.hookStateR.active = false;
    this.cableL.mesh.visible = false;
    this.cableR.mesh.visible = false;
    this.jetLeftMesh.visible = false;
    this.jetRightMesh.visible = false;
    this.windRibbonL.mesh.visible = false;
    this.windRibbonR.mesh.visible = false;
    this.windInitialized = false;
    this.speedlineMesh.visible = false;

    for (let i = 0; i < this.maxSteamPuffs; i += 1) {
      this.steamPuffs[i].active = false;
      this.steamMesh.setMatrixAt(i, this.zeroMat);
    }
    this.steamMesh.visible = false;
    this.steamMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.maxSparks; i += 1) {
      this.sparks[i].active = false;
      this.sparkMesh.setMatrixAt(i, this.zeroMat);
    }
    this.sparkMesh.visible = false;
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.activeDrawCalls = 0;
  }

  public dispose(): void {
    this.jetConeGeo.dispose();
    this.jetConeMat.dispose();
    this.steamMesh.geometry.dispose();
    this.steamMat.dispose();
    this.cableL.dispose();
    this.cableR.dispose();
    this.cableMatL.dispose();
    this.cableMatR.dispose();
    this.sparkMesh.geometry.dispose();
    this.sparkMat.dispose();
    this.windRibbonL.dispose();
    this.windRibbonR.dispose();
    this.windRibbonMat.dispose();
    this.speedlineGeo.dispose();
    this.speedlineMat.dispose();
    this.root.removeFromParent();
  }
}
