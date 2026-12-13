import * as THREE from 'three';
import type { QualityTier, Vec3 } from '../game/types';
import {
  bindDepthUniforms,
  clamp01,
  createBlastConeGeometry,
  createGroundVortexMaterial,
  createInstancedGlintMaterial,
  createInstancedSoftSmokeMaterial,
  createMuzzleRingGeometry,
  createPolarRingGeometry,
  createSeededRng,
  DEPTH_FADE_GLSL,
  easeOutCubic,
  easeOutExpo,
  lerp,
  makeDepthUniforms,
  rngRange,
  type DepthSharedUniforms,
  type VfxTextureAtlas,
} from './kit';

/**
 * Palette tokens — grounded dark-industrial artillery (zero neon).
 */
const COL_SOOT = new THREE.Color('#1a1614');
const COL_ASH_DUST = new THREE.Color('#7a6552');
const COL_CANYON_DUST = new THREE.Color('#9e7e5c');
const COL_CANNON_FLAME = new THREE.Color('#ff5a1f');
const COL_WARM_AMBER = new THREE.Color('#ff9e3d');
const COL_HDR_CORE = new THREE.Color('#fff4c4');
const COL_STEAM = new THREE.Color('#dce6ee');

interface MuzzleBlastSlot {
  active: boolean;
  age: number;
  duration: number;
  coneMesh: THREE.Mesh;
  coneMat: THREE.ShaderMaterial;
  ringMesh: THREE.Mesh;
  ringMat: THREE.ShaderMaterial;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  smokeSpawnAccum: number;
}

interface ShockwaveSlot {
  active: boolean;
  age: number;
  duration: number;
  maxRadius: number;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
}

interface ShellArcSlot {
  active: boolean;
  age: number;
  duration: number;
  start: THREE.Vector3;
  end: THREE.Vector3;
  arcHeight: number;
  trailAccum: number;
  impactRadius: number;
  autoDetonate: boolean;
  prevPos: THREE.Vector3;
  currPos: THREE.Vector3;
}

interface BillowParticle {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  drag: number;
  buoyancy: number;
  scaleStart: number;
  scaleEnd: number;
  heatStart: number;
  heatDecay: number;
  baseOpacity: number;
  rot: number;
  rotSpeed: number;
  color: THREE.Color;
}

interface EmberParticle {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  gravity: number;
  size: number;
  hdr: number;
  stretched: boolean;
  inwardTarget: THREE.Vector3 | null;
  color: THREE.Color;
}

interface ChargeState {
  active: boolean;
  age: number;
  duration: number;
  muzzlePos: THREE.Vector3;
  dir: THREE.Vector3;
  suctionAccum: number;
}

function createMuzzleConeMaterial(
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
      uFlow: { value: atlas.flowmap },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uDissolve: { value: 0 },
      uHdrBoost: { value: 2.75 },
      uColorSoot: { value: COL_SOOT.clone() },
      uColorFlame: { value: COL_CANNON_FLAME.clone() },
      uColorAmber: { value: COL_WARM_AMBER.clone() },
      uColorCore: { value: COL_HDR_CORE.clone() },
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
      uniform sampler2D uFlow;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uDissolve;
      uniform float uHdrBoost;
      uniform vec3 uColorSoot;
      uniform vec3 uColorFlame;
      uniform vec3 uColorAmber;
      uniform vec3 uColorCore;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;

      void main() {
        if (uOpacity <= 0.002) discard;

        // 2-phase curl flow advection along barrel jet axis (vUv.y = base->tip)
        vec2 baseUV = vec2(vUv.x * 3.0, vUv.y * 1.6 - uTime * 3.8);
        vec2 flowVec = (texture2D(uFlow, vec2(vUv.x * 2.0, vUv.y * 1.4)).rg * 2.0 - 1.0) * 0.14;
        float fTime = uTime * 1.4;
        float p0 = fract(fTime);
        float p1 = fract(fTime + 0.5);
        float blend = abs(p0 * 2.0 - 1.0);
        vec4 n = mix(
          texture2D(uNoise, baseUV + flowVec * p0),
          texture2D(uNoise, baseUV + flowVec * p1),
          blend
        );

        // Conical axial falloff: blinding core near muzzle (vUv.y ~ 0), jagged flame tongues at tip
        float baseFade = smoothstep(0.0, 0.08, vUv.y);
        float tipFade = 1.0 - smoothstep(0.45, 0.98, vUv.y + (n.g - 0.5) * 0.36);
        float ndotv = clamp(abs(dot(normalize(vNormalW + vec3(1e-5)), normalize(vViewDir + vec3(1e-5)))), 0.0, 1.0);
        float softSilhouette = pow(max(0.0001, ndotv), 0.55);

        float energy = clamp((n.g * 0.52 + n.b * 0.32 + (1.0 - vUv.y) * 0.45) * baseFade * tipFade, 0.0, 1.0);
        float mask = smoothstep(uDissolve, uDissolve + 0.20, energy);
        float softDepth = smoothstep(0.0, 0.65, getSceneDepthDiff());
        float alpha = clamp(mask * softSilhouette * softDepth * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;

        vec3 col = mix(uColorSoot, uColorFlame * 1.25, smoothstep(0.10, 0.42, energy));
        col = mix(col, uColorAmber * 1.55, smoothstep(0.42, 0.72, energy));
        col = mix(col, uColorCore * uHdrBoost, smoothstep(0.72, 0.94, energy));
        col = clamp(col, vec3(0.0), vec3(6.5));

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createShellLanceMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColorFlame: { value: COL_CANNON_FLAME.clone() },
      uColorCore: { value: COL_HDR_CORE.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorFlame;
      uniform vec3 uColorCore;
      varying vec2 vUv;
      void main() {
        // vUv.y goes 0 at tail to 1 at blazing warhead tip
        float tip = smoothstep(0.15, 0.96, vUv.y);
        float tailFade = smoothstep(0.0, 0.25, vUv.y);
        vec3 col = mix(uColorFlame * 1.6, uColorCore * 2.8, tip * tip);
        col = clamp(col, vec3(0.0), vec3(6.5));
        float alpha = clamp(tailFade * (0.55 + 0.45 * tip), 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createTelegraphLaneMaterial(atlas: VfxTextureAtlas): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uNoise: { value: atlas.noise },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uProgress: { value: 0 },
      uColorRim: { value: COL_WARM_AMBER.clone() },
      uColorFill: { value: COL_CANNON_FLAME.clone() },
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
      uniform float uOpacity;
      uniform float uProgress;
      uniform vec3 uColorRim;
      uniform vec3 uColorFill;
      varying vec2 vUv;
      void main() {
        if (uOpacity <= 0.002) discard;
        float edgeDist = abs(vUv.x - 0.5) * 2.0;
        float sideRail = smoothstep(0.76, 0.96, edgeDist) * (1.0 - smoothstep(0.96, 1.0, edgeDist));
        float chevron = fract(vUv.y * 6.0 - uTime * 3.2 - abs(vUv.x - 0.5) * 2.0);
        float chevLine = smoothstep(0.72, 0.86, chevron) * (1.0 - smoothstep(0.86, 0.96, chevron));
        float endFade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
        float fillPulse = (0.14 + 0.22 * uProgress) * (1.0 - edgeDist * edgeDist);

        float n = texture2D(uNoise, vec2(vUv.x * 2.0, vUv.y * 3.0 - uTime * 1.5)).g;
        vec3 col = uColorFill * (fillPulse + n * 0.14) + uColorRim * (sideRail * 1.6 + chevLine * 0.85);
        col = clamp(col, vec3(0.0), vec3(4.5));
        float alpha = clamp((sideRail * 0.9 + chevLine * 0.55 + fillPulse) * endFade * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Massive armored railway cannon artillery VFX:
 *  - 0.6s charge telegraph corridor + inward breech suction embers
 *  - 60-deg volumetric muzzle blast cones + flared shockwave rings + pooled HDR muzzle light
 *  - Ballistic burning artillery shell arcs trailing smoke & embers
 *  - Layered pyroclastic fireball explosion billows + ground blast dust + shockwave crowns
 */
export class CannonBarrageVfx {
  private readonly root: THREE.Group;
  private readonly atlas: VfxTextureAtlas;
  private rng: () => number;
  private elapsed = 0;
  private qualityTier: QualityTier;

  // Shared geometries
  private readonly muzzleConeGeo: THREE.BufferGeometry;
  private readonly muzzleRingGeo: THREE.BufferGeometry;
  private readonly shockwaveGeo: THREE.BufferGeometry;
  private readonly shellGeo: THREE.BufferGeometry;
  private readonly quadGeo: THREE.BufferGeometry;
  private readonly telegraphGeo: THREE.BufferGeometry;

  // Pooled muzzle blasts (2 slots for rapid twin salvos)
  private readonly muzzleSlots: MuzzleBlastSlot[] = [];
  private muzzleCursor = 0;

  // Pooled ground shockwave crowns (3 slots)
  private readonly shockwaveSlots: ShockwaveSlot[] = [];
  private shockwaveCursor = 0;

  // Ballistic burning shells (6 slots rendered in 1 InstancedMesh)
  private readonly maxShells = 6;
  private readonly shells: ShellArcSlot[] = [];
  private readonly shellMesh: THREE.InstancedMesh;
  private readonly shellMat: THREE.ShaderMaterial;

  // Telegraph corridor lane (1 mesh)
  private readonly telegraphMesh: THREE.Mesh;
  private readonly telegraphMat: THREE.ShaderMaterial;
  private readonly charge: ChargeState = {
    active: false,
    age: 0,
    duration: 0.6,
    muzzlePos: new THREE.Vector3(),
    dir: new THREE.Vector3(0, 0, 1),
    suctionAccum: 0,
  };

  // Pyroclastic fireball & blast dust billows (1 InstancedMesh)
  private readonly maxBillows: number;
  private readonly billows: BillowParticle[] = [];
  private billowCursor = 0;
  private readonly billowMesh: THREE.InstancedMesh;
  private readonly billowMat: THREE.ShaderMaterial;
  private readonly billowParamAttr: THREE.InstancedBufferAttribute;

  // Blazing cinders & inward suction sparks (1 InstancedMesh)
  private readonly maxEmbers: number;
  private readonly embers: EmberParticle[] = [];
  private emberCursor = 0;
  private readonly emberMesh: THREE.InstancedMesh;
  private readonly emberMat: THREE.ShaderMaterial;
  private readonly emberParamAttr: THREE.InstancedBufferAttribute;

  // 2 Pooled VFX PointLights (muzzle flash + explosion impact, strictly 0 at rest)
  private readonly muzzleLight: THREE.PointLight;
  private muzzleLightAge = 99;
  private readonly impactLight: THREE.PointLight;
  private impactLightAge = 99;

  // Pre-allocated scratch math (ZERO per-frame allocations)
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpColor = new THREE.Color();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly yAxis = new THREE.Vector3(0, 1, 0);
  private readonly zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  private activeDrawCalls = 0;

  constructor(
    parent: THREE.Group,
    atlas: VfxTextureAtlas,
    depthShared: DepthSharedUniforms | null,
    qualityTier: QualityTier = 'high',
    seed = 104729,
  ) {
    this.atlas = atlas;
    this.qualityTier = qualityTier;
    this.rng = createSeededRng(seed);

    this.root = new THREE.Group();
    this.root.name = 'Vfx_CannonBarrage';
    parent.add(this.root);

    this.maxBillows = qualityTier === 'high' ? 96 : 56;
    this.maxEmbers = qualityTier === 'high' ? 128 : 72;

    // Shared geometries
    this.muzzleConeGeo = createBlastConeGeometry(0.32, 3.2, 7.6, 28, 12, 0.72);
    this.muzzleRingGeo = createMuzzleRingGeometry(1.15, 0.65, Math.PI * 1.95, 48);
    this.shockwaveGeo = createPolarRingGeometry(0.18, 1.0, 64, 10, 0.16);
    this.shellGeo = new THREE.ConeGeometry(0.22, 2.8, 10, 1, true);
    this.shellGeo.rotateX(Math.PI / 2); // Tip points along +Z
    this.quadGeo = new THREE.PlaneGeometry(1, 1);
    this.telegraphGeo = new THREE.PlaneGeometry(3.2, 36.0, 2, 10);
    this.telegraphGeo.rotateX(-Math.PI / 2);
    this.telegraphGeo.translate(0, 0.08, 18.0);

    // Telegraph corridor
    this.telegraphMat = createTelegraphLaneMaterial(atlas);
    this.telegraphMesh = new THREE.Mesh(this.telegraphGeo, this.telegraphMat);
    this.telegraphMesh.visible = false;
    this.telegraphMesh.frustumCulled = false;
    this.root.add(this.telegraphMesh);

    // 2 Muzzle blast slots
    for (let i = 0; i < 2; i += 1) {
      const coneMat = createMuzzleConeMaterial(atlas, depthShared);
      const coneMesh = new THREE.Mesh(this.muzzleConeGeo, coneMat);
      coneMesh.visible = false;
      coneMesh.frustumCulled = false;
      this.root.add(coneMesh);

      const ringMat = createGroundVortexMaterial(atlas.noise, {
        flowTex: atlas.flowmap,
        colorOuter: '#1a1614',
        colorMid: '#ff5a1f',
        colorInner: '#ff9e3d',
        colorHot: '#fff4c4',
        swirlTwist: 0.4,
        spinSpeed: 0.9,
        radialSpeed: 1.6,
        hdrBoost: 2.3,
        additive: true,
      });
      const ringMesh = new THREE.Mesh(this.muzzleRingGeo, ringMat);
      ringMesh.visible = false;
      ringMesh.frustumCulled = false;
      this.root.add(ringMesh);

      this.muzzleSlots.push({
        active: false,
        age: 0,
        duration: 0.52,
        coneMesh,
        coneMat,
        ringMesh,
        ringMat,
        origin: new THREE.Vector3(),
        dir: new THREE.Vector3(0, 0, 1),
        smokeSpawnAccum: 0,
      });
    }

    // 3 Ground shockwave crown slots
    for (let i = 0; i < 3; i += 1) {
      const mat = createGroundVortexMaterial(atlas.noise, {
        flowTex: atlas.flowmap,
        colorOuter: '#1a1614',
        colorMid: '#ff5a1f',
        colorInner: '#ff9e3d',
        colorHot: '#fff4c4',
        swirlTwist: 0.85,
        spinSpeed: 0.75,
        radialSpeed: 1.25,
        innerFade: 0.14,
        outerFade: 0.98,
        serration: 0.24,
        hdrBoost: 2.2,
        additive: false,
      });
      const mesh = new THREE.Mesh(this.shockwaveGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);

      this.shockwaveSlots.push({
        active: false,
        age: 0,
        duration: 0.95,
        maxRadius: 12,
        mesh,
        mat,
      });
    }

    // Ballistic shell instanced mesh
    this.shellMat = createShellLanceMaterial();
    this.shellMesh = new THREE.InstancedMesh(this.shellGeo, this.shellMat, this.maxShells);
    this.shellMesh.frustumCulled = false;
    this.shellMesh.visible = false;
    for (let i = 0; i < this.maxShells; i += 1) {
      this.shellMesh.setMatrixAt(i, this.zeroMat);
      this.shells.push({
        active: false,
        age: 0,
        duration: 0.55,
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
        arcHeight: 8,
        trailAccum: 0,
        impactRadius: 10,
        autoDetonate: true,
        prevPos: new THREE.Vector3(),
        currPos: new THREE.Vector3(),
      });
    }
    this.shellMesh.instanceMatrix.needsUpdate = true;
    this.root.add(this.shellMesh);

    // Pyroclastic fireball & blast dust billows InstancedMesh
    const billowGeo = this.quadGeo.clone();
    const billowParams = new Float32Array(this.maxBillows * 4);
    this.billowParamAttr = new THREE.InstancedBufferAttribute(billowParams, 4);
    this.billowParamAttr.setUsage(THREE.DynamicDrawUsage);
    billowGeo.setAttribute('aParam', this.billowParamAttr);

    this.billowMat = createInstancedSoftSmokeMaterial(atlas.smokePuff, {
      depthShared,
      colorShadow: '#1c1614',
      colorLit: '#8e7762',
      softRange: 1.35,
    });
    this.billowMesh = new THREE.InstancedMesh(billowGeo, this.billowMat, this.maxBillows);
    this.billowMesh.frustumCulled = false;
    this.billowMesh.visible = false;
    for (let i = 0; i < this.maxBillows; i += 1) {
      this.billowMesh.setMatrixAt(i, this.zeroMat);
      this.billowMesh.setColorAt(i, COL_ASH_DUST);
      this.billows.push({
        active: false,
        age: 0,
        life: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        drag: 1.4,
        buoyancy: 2.0,
        scaleStart: 1,
        scaleEnd: 4,
        heatStart: 0,
        heatDecay: 1.8,
        baseOpacity: 0.85,
        rot: 0,
        rotSpeed: 0,
        color: COL_ASH_DUST.clone(),
      });
    }
    this.billowMesh.instanceMatrix.needsUpdate = true;
    if (this.billowMesh.instanceColor) this.billowMesh.instanceColor.needsUpdate = true;
    this.root.add(this.billowMesh);

    // Blazing cinders & suction sparks InstancedMesh
    const emberGeo = this.quadGeo.clone();
    const emberParams = new Float32Array(this.maxEmbers * 4);
    this.emberParamAttr = new THREE.InstancedBufferAttribute(emberParams, 4);
    this.emberParamAttr.setUsage(THREE.DynamicDrawUsage);
    emberGeo.setAttribute('aParam', this.emberParamAttr);

    this.emberMat = createInstancedGlintMaterial(atlas.starGlint, depthShared);
    this.emberMesh = new THREE.InstancedMesh(emberGeo, this.emberMat, this.maxEmbers);
    this.emberMesh.frustumCulled = false;
    this.emberMesh.visible = false;
    for (let i = 0; i < this.maxEmbers; i += 1) {
      this.emberMesh.setMatrixAt(i, this.zeroMat);
      this.emberMesh.setColorAt(i, COL_WARM_AMBER);
      this.embers.push({
        active: false,
        age: 0,
        life: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        gravity: 12,
        size: 0.4,
        hdr: 2.4,
        stretched: true,
        inwardTarget: null,
        color: COL_WARM_AMBER.clone(),
      });
    }
    this.emberMesh.instanceMatrix.needsUpdate = true;
    if (this.emberMesh.instanceColor) this.emberMesh.instanceColor.needsUpdate = true;
    this.root.add(this.emberMesh);

    // Pooled VFX PointLights (intensity 0 & hidden when idle)
    this.muzzleLight = new THREE.PointLight('#ffcf70', 0, 42, 2);
    this.muzzleLight.visible = false;
    this.root.add(this.muzzleLight);

    this.impactLight = new THREE.PointLight('#ff8c38', 0, 56, 2);
    this.impactLight.visible = false;
    this.root.add(this.impactLight);
  }

  public setDepthShared(depthShared: DepthSharedUniforms | null): void {
    bindDepthUniforms(this.billowMat, depthShared);
    bindDepthUniforms(this.emberMat, depthShared);
    for (const s of this.muzzleSlots) {
      bindDepthUniforms(s.coneMat, depthShared);
    }
  }

  public setQualityTier(tier: QualityTier): void {
    this.qualityTier = tier;
    if (tier === 'low') {
      this.muzzleLight.visible = false;
      this.impactLight.visible = false;
    }
  }

  public seed(n: number): void {
    this.rng = createSeededRng(n ^ 0x51a7c3);
  }

  /**
   * Beat 1 & 2: Breech steam suction + amber target corridor telegraph (0.6s).
   */
  public triggerCharge(muzzlePos: Vec3, dir: Vec3): void {
    this.charge.active = true;
    this.charge.age = 0;
    this.charge.duration = 0.62;
    this.charge.muzzlePos.set(muzzlePos.x, muzzlePos.y, muzzlePos.z);
    this.charge.dir.set(dir.x, dir.y, dir.z);
    if (this.charge.dir.lengthSq() < 1e-6) this.charge.dir.set(0, 0, 1);
    else this.charge.dir.normalize();
    this.charge.suctionAccum = 0;

    // Orient ground telegraph lane along XZ firing corridor
    const flatDirX = this.charge.dir.x;
    const flatDirZ = this.charge.dir.z;
    const yaw = Math.atan2(flatDirX, flatDirZ);
    this.telegraphMesh.position.set(muzzlePos.x, Math.max(0.08, muzzlePos.y - 3.2), muzzlePos.z);
    this.telegraphMesh.rotation.set(0, yaw, 0);
    this.telegraphMesh.visible = true;

    // Initial breech pressure steam puff
    for (let i = 0; i < 6; i += 1) {
      this.spawnBillow(
        muzzlePos.x + rngRange(this.rng, -0.7, 0.7),
        muzzlePos.y + rngRange(this.rng, -0.4, 0.4),
        muzzlePos.z + rngRange(this.rng, -0.7, 0.7),
        rngRange(this.rng, -2.2, 2.2),
        rngRange(this.rng, 1.0, 2.8),
        rngRange(this.rng, -2.2, 2.2),
        0.55,
        0.75,
        2.1,
        0.05,
        0.48,
        COL_STEAM,
      );
    }
  }

  /**
   * Beat 3 & 4: Massive 60-deg muzzle flash cone, muzzle shockwave ring, pooled HDR light,
   * and burning ballistic artillery shell arcing to impactPos.
   */
  public triggerFire(
    muzzlePos: Vec3,
    dir: Vec3,
    impactPos?: Vec3,
    autoDetonateOnArrival = true,
  ): void {
    this.charge.active = false;
    this.telegraphMesh.visible = false;

    const slot = this.muzzleSlots[this.muzzleCursor];
    this.muzzleCursor = (this.muzzleCursor + 1) % this.muzzleSlots.length;

    slot.active = true;
    slot.age = 0;
    slot.duration = 0.52;
    slot.smokeSpawnAccum = 0;
    slot.origin.set(muzzlePos.x, muzzlePos.y, muzzlePos.z);
    slot.dir.set(dir.x, dir.y, dir.z);
    if (slot.dir.lengthSq() < 1e-6) slot.dir.set(0, 0, 1);
    else slot.dir.normalize();

    this.tmpQuat.setFromUnitVectors(this.zAxis, slot.dir);
    slot.coneMesh.position.copy(slot.origin);
    slot.coneMesh.quaternion.copy(this.tmpQuat);
    slot.coneMesh.scale.set(0.3, 0.3, 0.3);
    slot.coneMesh.visible = true;

    slot.ringMesh.position.copy(slot.origin).addScaledVector(slot.dir, 0.9);
    slot.ringMesh.quaternion.copy(this.tmpQuat);
    slot.ringMesh.scale.set(0.4, 0.4, 0.4);
    slot.ringMesh.visible = true;

    // Pooled HDR muzzle flash light (spikes to 45 per ARCHITECTURE Section 6.3!)
    if (this.qualityTier !== 'low') {
      this.muzzleLight.position.copy(slot.origin).addScaledVector(slot.dir, 1.8);
      this.muzzleLight.intensity = 45;
      this.muzzleLight.visible = true;
      this.muzzleLightAge = 0;
    }

    // Muzzle blast soot + propellant flame billows
    const puffCount = this.qualityTier === 'high' ? 14 : 8;
    for (let i = 0; i < puffCount; i += 1) {
      const forwardBoost = rngRange(this.rng, 6.0, 18.0);
      const spread = rngRange(this.rng, 2.5, 7.5);
      const ang = rngRange(this.rng, 0, Math.PI * 2);
      const vx = slot.dir.x * forwardBoost + Math.cos(ang) * spread;
      const vy = slot.dir.y * forwardBoost + rngRange(this.rng, 0.6, 3.8);
      const vz = slot.dir.z * forwardBoost + Math.sin(ang) * spread;
      const isHot = i < puffCount * 0.45;
      this.spawnBillow(
        slot.origin.x + slot.dir.x * rngRange(this.rng, 0.4, 2.0),
        slot.origin.y + slot.dir.y * rngRange(this.rng, 0.4, 2.0),
        slot.origin.z + slot.dir.z * rngRange(this.rng, 0.4, 2.0),
        vx,
        vy,
        vz,
        rngRange(this.rng, 0.85, 1.65),
        rngRange(this.rng, 0.9, 1.6),
        rngRange(this.rng, 3.2, 5.4),
        isHot ? 0.92 : 0.08,
        isHot ? 0.88 : 0.68,
        isHot ? COL_WARM_AMBER : COL_ASH_DUST,
      );
    }

    // Muzzle incandescent sparks
    const sparkCount = this.qualityTier === 'high' ? 28 : 14;
    for (let i = 0; i < sparkCount; i += 1) {
      const spd = rngRange(this.rng, 16, 42);
      const sx = slot.dir.x * spd + rngRange(this.rng, -8, 8);
      const sy = slot.dir.y * spd + rngRange(this.rng, -4, 9);
      const sz = slot.dir.z * spd + rngRange(this.rng, -8, 8);
      this.spawnEmber(
        slot.origin.x + slot.dir.x * 0.8,
        slot.origin.y + slot.dir.y * 0.8,
        slot.origin.z + slot.dir.z * 0.8,
        sx,
        sy,
        sz,
        rngRange(this.rng, 0.32, 0.78),
        rngRange(this.rng, 0.25, 0.55),
        14,
        2.8,
        true,
        null,
        i % 3 === 0 ? COL_HDR_CORE : COL_WARM_AMBER,
      );
    }

    // Launch burning ballistic artillery shell along arc to impactPos
    const target = impactPos
      ? this.tmpPos.set(impactPos.x, impactPos.y, impactPos.z)
      : this.tmpPos.copy(slot.origin).addScaledVector(slot.dir, 42);
    this.launchShellArc(slot.origin, target, autoDetonateOnArrival);
  }

  /**
   * Beat 4 & 5: Layered pyroclastic fireball explosion billows, ground blast dust cloud,
   * cupped expanding shockwave crown, and blazing cinder shower.
   */
  public triggerImpact(position: Vec3, radius = 10): void {
    const scaleFactor = clamp01(radius / 12) * 0.7 + 0.55;

    // 1. Expanding cupped GLSL shockwave crown
    const sw = this.shockwaveSlots[this.shockwaveCursor];
    this.shockwaveCursor = (this.shockwaveCursor + 1) % this.shockwaveSlots.length;
    sw.active = true;
    sw.age = 0;
    sw.duration = 0.92;
    sw.maxRadius = Math.max(6.5, radius * 1.45);
    sw.mesh.position.set(position.x, Math.max(0.12, position.y + 0.14), position.z);
    sw.mesh.scale.set(0.6, 0.6, 0.6);
    sw.mesh.visible = true;

    // 2. Pooled impact explosion PointLight
    if (this.qualityTier !== 'low') {
      this.impactLight.position.set(position.x, position.y + 2.4, position.z);
      this.impactLight.intensity = 38 * scaleFactor;
      this.impactLight.visible = true;
      this.impactLightAge = 0;
    }

    // 3. Layered pyroclastic fireball explosion billows:
    //    (a) Blinding incandescent rising mushroom stem & core
    const coreCount = this.qualityTier === 'high' ? 14 : 8;
    for (let i = 0; i < coreCount; i += 1) {
      const ang = rngRange(this.rng, 0, Math.PI * 2);
      const rad = rngRange(this.rng, 0.2, 2.2) * scaleFactor;
      this.spawnBillow(
        position.x + Math.cos(ang) * rad,
        position.y + rngRange(this.rng, 0.5, 2.6) * scaleFactor,
        position.z + Math.sin(ang) * rad,
        Math.cos(ang) * rngRange(this.rng, 1.5, 5.2),
        rngRange(this.rng, 5.5, 13.5) * scaleFactor,
        Math.sin(ang) * rngRange(this.rng, 1.5, 5.2),
        rngRange(this.rng, 1.25, 2.2),
        rngRange(this.rng, 1.6, 2.6) * scaleFactor,
        rngRange(this.rng, 5.5, 9.2) * scaleFactor,
        1.0,
        0.92,
        COL_SOOT,
      );
    }

    //    (b) Toroidal ground blast dust ring (ochre canyon dust & dark soot, DEPTH_FADE_GLSL)
    const dustCount = this.qualityTier === 'high' ? 16 : 9;
    for (let i = 0; i < dustCount; i += 1) {
      const ang = (i / dustCount) * Math.PI * 2 + rngRange(this.rng, -0.18, 0.18);
      const spd = rngRange(this.rng, 9.0, 18.0) * scaleFactor;
      this.spawnBillow(
        position.x + Math.cos(ang) * 1.4,
        position.y + rngRange(this.rng, 0.35, 1.15),
        position.z + Math.sin(ang) * 1.4,
        Math.cos(ang) * spd,
        rngRange(this.rng, 1.2, 4.2),
        Math.sin(ang) * spd,
        rngRange(this.rng, 1.35, 2.35),
        rngRange(this.rng, 1.4, 2.3) * scaleFactor,
        rngRange(this.rng, 4.8, 8.0) * scaleFactor,
        i % 3 === 0 ? 0.45 : 0.0,
        0.74,
        i % 2 === 0 ? COL_CANYON_DUST : COL_ASH_DUST,
      );
    }

    // 4. Blazing cinder shrapnel shower
    const cinderCount = this.qualityTier === 'high' ? 42 : 22;
    for (let i = 0; i < cinderCount; i += 1) {
      const ang = rngRange(this.rng, 0, Math.PI * 2);
      const horiz = rngRange(this.rng, 4.0, 22.0) * scaleFactor;
      const vert = rngRange(this.rng, 8.0, 24.0) * scaleFactor;
      this.spawnEmber(
        position.x + Math.cos(ang) * 0.9,
        position.y + rngRange(this.rng, 0.5, 2.2),
        position.z + Math.sin(ang) * 0.9,
        Math.cos(ang) * horiz,
        vert,
        Math.sin(ang) * horiz,
        rngRange(this.rng, 0.65, 1.55),
        rngRange(this.rng, 0.32, 0.72),
        19.5,
        2.9,
        true,
        null,
        i % 4 === 0 ? COL_HDR_CORE : i % 2 === 0 ? COL_WARM_AMBER : COL_CANNON_FLAME,
      );
    }
  }

  private launchShellArc(
    start: THREE.Vector3,
    end: THREE.Vector3,
    autoDetonate: boolean,
  ): void {
    let slot: ShellArcSlot | null = null;
    for (let i = 0; i < this.maxShells; i += 1) {
      if (!this.shells[i].active) {
        slot = this.shells[i];
        break;
      }
    }
    if (!slot) slot = this.shells[0];

    const dist = start.distanceTo(end);
    slot.active = true;
    slot.age = 0;
    slot.duration = Math.max(0.24, Math.min(0.85, dist / 68));
    slot.start.copy(start);
    slot.end.copy(end);
    slot.arcHeight = Math.max(2.0, Math.min(14.0, dist * 0.18));
    slot.trailAccum = 0;
    slot.impactRadius = 11;
    slot.autoDetonate = autoDetonate;
    slot.prevPos.copy(start);
    slot.currPos.copy(start);
  }

  private spawnBillow(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    scaleStart: number,
    scaleEnd: number,
    heatStart: number,
    baseOpacity: number,
    color: THREE.Color,
  ): void {
    const p = this.billows[this.billowCursor];
    this.billowCursor = (this.billowCursor + 1) % this.maxBillows;

    p.active = true;
    p.age = 0;
    p.life = life;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.drag = 1.65;
    p.buoyancy = heatStart > 0.3 ? 3.8 : 0.85;
    p.scaleStart = scaleStart;
    p.scaleEnd = scaleEnd;
    p.heatStart = heatStart;
    p.heatDecay = heatStart > 0.5 ? 2.1 : 1.4;
    p.baseOpacity = baseOpacity;
    p.rot = rngRange(this.rng, 0, Math.PI * 2);
    p.rotSpeed = rngRange(this.rng, -1.3, 1.3);
    p.color.copy(color);
  }

  private spawnEmber(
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
    stretched: boolean,
    inwardTarget: THREE.Vector3 | null,
    color: THREE.Color,
  ): void {
    const e = this.embers[this.emberCursor];
    this.emberCursor = (this.emberCursor + 1) % this.maxEmbers;

    e.active = true;
    e.age = 0;
    e.life = life;
    e.pos.set(x, y, z);
    e.vel.set(vx, vy, vz);
    e.gravity = gravity;
    e.size = size;
    e.hdr = hdr;
    e.stretched = stretched;
    e.inwardTarget = inwardTarget;
    e.color.copy(color);
  }

  public update(dt: number): void {
    this.elapsed += dt;
    let drawCalls = 0;

    // 1. Charge telegraph & inward suction
    if (this.charge.active) {
      this.charge.age += dt;
      const t = clamp01(this.charge.age / this.charge.duration);
      this.telegraphMat.uniforms.uTime.value = this.elapsed;
      this.telegraphMat.uniforms.uProgress.value = t;
      this.telegraphMat.uniforms.uOpacity.value = Math.sin(t * Math.PI) * 0.85;
      drawCalls += 1;

      this.charge.suctionAccum += dt;
      if (this.charge.suctionAccum > 0.035) {
        this.charge.suctionAccum = 0;
        const ang = rngRange(this.rng, 0, Math.PI * 2);
        const r = rngRange(this.rng, 1.8, 3.6);
        const sx = this.charge.muzzlePos.x + Math.cos(ang) * r;
        const sy = this.charge.muzzlePos.y + rngRange(this.rng, -1.2, 1.4);
        const sz = this.charge.muzzlePos.z + Math.sin(ang) * r;
        this.spawnEmber(
          sx,
          sy,
          sz,
          (this.charge.muzzlePos.x - sx) * 2.8,
          (this.charge.muzzlePos.y - sy) * 2.8,
          (this.charge.muzzlePos.z - sz) * 2.8,
          0.32,
          0.36,
          0,
          2.6,
          false,
          this.charge.muzzlePos,
          COL_WARM_AMBER,
        );
      }

      if (this.charge.age >= this.charge.duration) {
        this.charge.active = false;
        this.telegraphMesh.visible = false;
      }
    }

    // 2. Muzzle blast cones + crescent shock rings + lingering barrel smoke
    for (let i = 0; i < this.muzzleSlots.length; i += 1) {
      const slot = this.muzzleSlots[i];
      if (!slot.active) continue;
      slot.age += dt;
      const t = clamp01(slot.age / slot.duration);

      const snap = easeOutExpo(clamp01(slot.age / 0.08));
      const coneScaleLen = lerp(0.35, 1.25, snap);
      const coneScaleRad = lerp(0.5, 1.18, easeOutCubic(t));
      slot.coneMesh.scale.set(coneScaleRad, coneScaleRad, coneScaleLen);
      slot.coneMat.uniforms.uTime.value = this.elapsed;
      slot.coneMat.uniforms.uOpacity.value = t < 0.22 ? 1.0 : Math.max(0, 1.0 - (t - 0.22) / 0.78);
      slot.coneMat.uniforms.uDissolve.value = clamp01((t - 0.18) / 0.82) * 0.92;
      drawCalls += 1;

      const ringT = clamp01(slot.age / 0.34);
      if (ringT < 1) {
        const ringScale = lerp(0.55, 3.8, easeOutExpo(ringT));
        slot.ringMesh.scale.set(ringScale, ringScale, lerp(0.7, 1.5, ringT));
        slot.ringMesh.position.copy(slot.origin).addScaledVector(slot.dir, 0.7 + ringT * 3.8);
        slot.ringMat.uniforms.uTime.value = this.elapsed;
        slot.ringMat.uniforms.uOpacity.value = (1.0 - ringT) * 0.95;
        slot.ringMat.uniforms.uDissolve.value = ringT * 0.88;
        slot.ringMesh.visible = true;
        drawCalls += 1;
      } else {
        slot.ringMesh.visible = false;
      }

      // Lingering barrel aftermath smoke
      slot.smokeSpawnAccum += dt;
      if (slot.smokeSpawnAccum > 0.08 && t > 0.2) {
        slot.smokeSpawnAccum = 0;
        this.spawnBillow(
          slot.origin.x + slot.dir.x * 0.8,
          slot.origin.y + slot.dir.y * 0.8,
          slot.origin.z + slot.dir.z * 0.8,
          slot.dir.x * 2.2 + rngRange(this.rng, -0.8, 0.8),
          rngRange(this.rng, 1.6, 3.0),
          slot.dir.z * 2.2 + rngRange(this.rng, -0.8, 0.8),
          1.2,
          0.9,
          2.8,
          0.0,
          0.42,
          COL_ASH_DUST,
        );
      }

      if (slot.age >= slot.duration) {
        slot.active = false;
        slot.coneMesh.visible = false;
        slot.ringMesh.visible = false;
      }
    }

    // 3. Expanding ground shockwave crowns
    for (let i = 0; i < this.shockwaveSlots.length; i += 1) {
      const sw = this.shockwaveSlots[i];
      if (!sw.active) continue;
      sw.age += dt;
      const t = clamp01(sw.age / sw.duration);
      const r = lerp(1.1, sw.maxRadius, easeOutExpo(t));
      sw.mesh.scale.set(r, lerp(0.9, 2.2, easeOutCubic(t)), r);
      sw.mat.uniforms.uTime.value = this.elapsed;
      sw.mat.uniforms.uOpacity.value = (1.0 - t * t) * 0.92;
      sw.mat.uniforms.uDissolve.value = clamp01((t - 0.14) / 0.86) * 0.95;
      drawCalls += 1;

      if (sw.age >= sw.duration) {
        sw.active = false;
        sw.mesh.visible = false;
      }
    }

    // 4. Ballistic burning artillery shells
    let activeShellCount = 0;
    for (let i = 0; i < this.maxShells; i += 1) {
      const sh = this.shells[i];
      if (!sh.active) {
        this.shellMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }
      sh.age += dt;
      const t = clamp01(sh.age / sh.duration);
      sh.prevPos.copy(sh.currPos);
      sh.currPos.lerpVectors(sh.start, sh.end, t);
      sh.currPos.y += Math.sin(t * Math.PI) * sh.arcHeight;

      this.tmpDir.subVectors(sh.currPos, sh.prevPos);
      if (this.tmpDir.lengthSq() < 1e-6) {
        this.tmpDir.subVectors(sh.end, sh.start).normalize();
      } else {
        this.tmpDir.normalize();
      }

      this.tmpQuat.setFromUnitVectors(this.zAxis, this.tmpDir);
      this.tmpScale.set(1.0, 1.0, 1.65);
      this.tmpMat.compose(sh.currPos, this.tmpQuat, this.tmpScale);
      this.shellMesh.setMatrixAt(i, this.tmpMat);
      activeShellCount += 1;

      // Shed incendiary smoke + embers along ballistic arc
      sh.trailAccum += dt;
      if (sh.trailAccum >= 0.025) {
        sh.trailAccum = 0;
        this.spawnBillow(
          sh.currPos.x,
          sh.currPos.y,
          sh.currPos.z,
          rngRange(this.rng, -0.8, 0.8),
          rngRange(this.rng, 0.6, 1.8),
          rngRange(this.rng, -0.8, 0.8),
          0.62,
          0.55,
          2.2,
          0.68,
          0.65,
          COL_SOOT,
        );
        this.spawnEmber(
          sh.currPos.x,
          sh.currPos.y,
          sh.currPos.z,
          -this.tmpDir.x * 4 + rngRange(this.rng, -2.5, 2.5),
          rngRange(this.rng, -1.5, 2.5),
          -this.tmpDir.z * 4 + rngRange(this.rng, -2.5, 2.5),
          0.35,
          0.32,
          8.0,
          2.6,
          false,
          null,
          COL_WARM_AMBER,
        );
      }

      if (sh.age >= sh.duration) {
        sh.active = false;
        this.shellMesh.setMatrixAt(i, this.zeroMat);
        if (sh.autoDetonate) {
          this.triggerImpact(sh.end, sh.impactRadius);
        }
      }
    }
    this.shellMesh.visible = activeShellCount > 0;
    if (activeShellCount > 0) {
      this.shellMesh.instanceMatrix.needsUpdate = true;
      drawCalls += 1;
    }

    // 5. Pyroclastic fireball & blast dust billows
    let activeBillowCount = 0;
    const bArr = this.billowParamAttr.array as Float32Array;
    for (let i = 0; i < this.maxBillows; i += 1) {
      const p = this.billows[i];
      if (!p.active) {
        bArr[i * 4 + 0] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        bArr[i * 4 + 0] = 0;
        this.billowMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }

      const t = p.age / p.life;
      const damp = Math.exp(-p.drag * dt);
      p.vel.multiplyScalar(damp);
      p.vel.y += p.buoyancy * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.35) p.pos.y = 0.35;
      p.rot += p.rotSpeed * dt;

      const scale = lerp(p.scaleStart, p.scaleEnd, easeOutCubic(t));
      const fadeIn = clamp01(t / 0.12);
      const fadeOut = 1.0 - clamp01((t - 0.35) / 0.65);
      const opacity = p.baseOpacity * fadeIn * fadeOut;
      const dissolve = clamp01((t - 0.28) / 0.72) * 0.88;
      const heat = p.heatStart * Math.exp(-t * p.heatDecay * 2.2);

      this.tmpScale.set(scale, scale, scale);
      this.tmpQuat.identity();
      this.tmpMat.compose(p.pos, this.tmpQuat, this.tmpScale);
      this.billowMesh.setMatrixAt(i, this.tmpMat);
      this.billowMesh.setColorAt(i, p.color);

      const off = i * 4;
      bArr[off + 0] = opacity;
      bArr[off + 1] = dissolve;
      bArr[off + 2] = heat;
      bArr[off + 3] = p.rot;
      activeBillowCount += 1;
    }
    this.billowMesh.visible = activeBillowCount > 0;
    if (activeBillowCount > 0) {
      this.billowMesh.instanceMatrix.needsUpdate = true;
      if (this.billowMesh.instanceColor) this.billowMesh.instanceColor.needsUpdate = true;
      this.billowParamAttr.needsUpdate = true;
      drawCalls += 1;
    }

    // 6. Blazing cinders & breech suction sparks
    let activeEmberCount = 0;
    const eArr = this.emberParamAttr.array as Float32Array;
    for (let i = 0; i < this.maxEmbers; i += 1) {
      const e = this.embers[i];
      if (!e.active) {
        eArr[i * 4 + 0] = 0;
        continue;
      }
      e.age += dt;
      if (e.age >= e.life) {
        e.active = false;
        eArr[i * 4 + 0] = 0;
        this.emberMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }

      const t = e.age / e.life;
      if (e.inwardTarget) {
        this.tmpDir.subVectors(e.inwardTarget, e.pos);
        e.pos.addScaledVector(this.tmpDir, Math.min(1, dt * 6.5));
      } else {
        e.vel.y -= e.gravity * dt;
        e.vel.multiplyScalar(Math.exp(-0.65 * dt));
        e.pos.addScaledVector(e.vel, dt);
        if (e.pos.y < 0.08) {
          e.pos.y = 0.08;
          e.vel.y = Math.abs(e.vel.y) * 0.35;
          e.vel.x *= 0.68;
          e.vel.z *= 0.68;
        }
      }

      const opacity = 1.0 - t * t;
      const spd = e.vel.length();
      if (e.stretched && spd > 1.5) {
        this.tmpDir.copy(e.vel).divideScalar(spd);
        this.tmpQuat.setFromUnitVectors(this.yAxis, this.tmpDir);
        const streakLen = Math.min(3.4, e.size * (1.2 + spd * 0.12));
        this.tmpScale.set(e.size * 0.45, streakLen, e.size * 0.45);
      } else {
        this.tmpQuat.identity();
        const sz = e.size * (1.0 - t * 0.45);
        this.tmpScale.set(sz, sz, sz);
      }
      this.tmpMat.compose(e.pos, this.tmpQuat, this.tmpScale);
      this.emberMesh.setMatrixAt(i, this.tmpMat);
      this.emberMesh.setColorAt(i, e.color);

      const off = i * 4;
      eArr[off + 0] = opacity;
      eArr[off + 1] = e.hdr;
      eArr[off + 2] = e.stretched && spd > 1.5 ? 1.0 : 0.0;
      eArr[off + 3] = e.age * 5.0;
      activeEmberCount += 1;
    }
    this.emberMesh.visible = activeEmberCount > 0;
    if (activeEmberCount > 0) {
      this.emberMesh.instanceMatrix.needsUpdate = true;
      if (this.emberMesh.instanceColor) this.emberMesh.instanceColor.needsUpdate = true;
      this.emberParamAttr.needsUpdate = true;
      drawCalls += 1;
    }

    // 7. Decay pooled HDR PointLights cleanly to 0
    if (this.muzzleLight.visible) {
      this.muzzleLightAge += dt;
      const intensity = 45 * Math.exp(-this.muzzleLightAge * 9.5);
      if (intensity < 0.08) {
        this.muzzleLight.intensity = 0;
        this.muzzleLight.visible = false;
      } else {
        this.muzzleLight.intensity = intensity;
      }
    }
    if (this.impactLight.visible) {
      this.impactLightAge += dt;
      const intensity = 38 * Math.exp(-this.impactLightAge * 4.8);
      if (intensity < 0.08) {
        this.impactLight.intensity = 0;
        this.impactLight.visible = false;
      } else {
        this.impactLight.intensity = intensity;
      }
    }

    this.activeDrawCalls = drawCalls;
  }

  public getActiveDrawCalls(): number {
    return this.activeDrawCalls;
  }

  public reset(): void {
    this.charge.active = false;
    this.telegraphMesh.visible = false;
    for (const s of this.muzzleSlots) {
      s.active = false;
      s.coneMesh.visible = false;
      s.ringMesh.visible = false;
    }
    for (const sw of this.shockwaveSlots) {
      sw.active = false;
      sw.mesh.visible = false;
    }
    for (let i = 0; i < this.maxShells; i += 1) {
      this.shells[i].active = false;
      this.shellMesh.setMatrixAt(i, this.zeroMat);
    }
    this.shellMesh.visible = false;
    this.shellMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.maxBillows; i += 1) {
      this.billows[i].active = false;
      this.billowMesh.setMatrixAt(i, this.zeroMat);
    }
    this.billowMesh.visible = false;
    this.billowMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.maxEmbers; i += 1) {
      this.embers[i].active = false;
      this.emberMesh.setMatrixAt(i, this.zeroMat);
    }
    this.emberMesh.visible = false;
    this.emberMesh.instanceMatrix.needsUpdate = true;

    this.muzzleLight.intensity = 0;
    this.muzzleLight.visible = false;
    this.impactLight.intensity = 0;
    this.impactLight.visible = false;
    this.activeDrawCalls = 0;
  }

  public dispose(): void {
    this.muzzleConeGeo.dispose();
    this.muzzleRingGeo.dispose();
    this.shockwaveGeo.dispose();
    this.shellGeo.dispose();
    this.quadGeo.dispose();
    this.telegraphGeo.dispose();

    this.telegraphMat.dispose();
    for (const s of this.muzzleSlots) {
      s.coneMat.dispose();
      s.ringMat.dispose();
    }
    for (const sw of this.shockwaveSlots) {
      sw.mat.dispose();
    }
    this.shellMat.dispose();
    this.billowMesh.geometry.dispose();
    this.billowMat.dispose();
    this.emberMesh.geometry.dispose();
    this.emberMat.dispose();

    this.root.removeFromParent();
  }
}
