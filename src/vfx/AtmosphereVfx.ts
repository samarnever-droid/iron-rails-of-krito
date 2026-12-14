import * as THREE from 'three';
import type { ChapterId, QualityTier, SceneEnvironmentId, Vec3 } from '../game/types';
import {
  createHeatHazePlumeMaterial,
  createVolumetricGodRayMaterial,
} from '../shaders/VolumetricAtmosphere';
import {
  bindDepthUniforms,
  clamp01,
  createInstancedGlintMaterial,
  createInstancedSoftSmokeMaterial,
  createSeededRng,
  createWoodSplinterGeometry,
  DEPTH_FADE_GLSL,
  easeOutCubic,
  lerp,
  makeDepthUniforms,
  rngRange,
  type DepthSharedUniforms,
  type VfxTextureAtlas,
} from './kit';

export type AtmosphereMood = 'farmhouse' | 'canyon_rubble' | 'armored_train' | 'garrison_yard';

const COL_LANTERN_AMBER = new THREE.Color('#ff9e3d');
const COL_LANTERN_CORE = new THREE.Color('#fff2cc');
const COL_GOLDEN_MOTE = new THREE.Color('#f0c47a');
const COL_EMBER_ORANGE = new THREE.Color('#ff5a1f');
const COL_EMBER_AMBER = new THREE.Color('#ff9e3d');
const COL_ASH_FLAKE = new THREE.Color('#8c827a');
const COL_STEEL_SPARK = new THREE.Color('#9ec5e8');
const COL_CANYON_DUST = new THREE.Color('#9e7e5c');
const COL_RUIN_SMOKE = new THREE.Color('#342b26');
const COL_WOOD_DARK = new THREE.Color('#4a3121');
const COL_WOOD_SPLIT = new THREE.Color('#7a5335');

interface AmbientMote {
  kind: 'mote' | 'ember' | 'ash' | 'canyon_streak' | 'brake_spark';
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  phase: number;
  size: number;
  hdr: number;
  life: number;
  age: number;
  transient: boolean;
  color: THREE.Color;
}

interface DustPlume {
  active: boolean;
  persistent: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  basePos: THREE.Vector3;
  vel: THREE.Vector3;
  scaleStart: number;
  scaleEnd: number;
  opacity: number;
  heat: number;
  rot: number;
  rotSpeed: number;
  color: THREE.Color;
}

interface WoodSplinter {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: THREE.Vector3;
  color: THREE.Color;
}

function createLanternHaloMaterial(
  depthShared?: DepthSharedUniforms | null,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      ...makeDepthUniforms(depthShared),
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uFlicker: { value: 1.0 },
      uColorOuter: { value: new THREE.Color('#ff5a1f') },
      uColorMid: { value: COL_LANTERN_AMBER.clone() },
      uColorCore: { value: COL_LANTERN_CORE.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${DEPTH_FADE_GLSL}
      uniform float uTime;
      uniform float uIntensity;
      uniform float uFlicker;
      uniform vec3 uColorOuter;
      uniform vec3 uColorMid;
      uniform vec3 uColorCore;
      varying vec2 vUv;

      void main() {
        if (uIntensity <= 0.002) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float core = exp(-r * r * 14.0);
        float halo = exp(-r * r * 3.2) * 0.52;
        float warmAura = pow(max(0.0001, 1.0 - r), 2.2) * 0.24;
        float softDepth = smoothstep(0.0, 0.55, getSceneDepthDiff());

        float pulse = (0.94 + 0.06 * sin(uTime * 7.5) * cos(uTime * 4.3)) * uFlicker;
        vec3 col = uColorOuter * warmAura + uColorMid * halo * 1.2 + uColorCore * core * 1.85;
        col = clamp(col * pulse * uIntensity, vec3(0.0), vec3(4.2));
        float alpha = clamp((core * 0.85 + halo * 0.55 + warmAura) * softDepth * uIntensity * pulse, 0.0, 0.88);
        if (alpha < 0.008) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createVolumetricShaftMaterial(
  _atlas: VfxTextureAtlas,
  depthShared?: DepthSharedUniforms | null,
): THREE.ShaderMaterial {
  return createVolumetricGodRayMaterial({
    colorTop: '#ffd690',
    colorBottom: '#e88b44',
    intensity: 0.34,
    dustScale: 2.8,
    scrollSpeed: 0.14,
    depthShared,
  });
}

export function normalizeAtmosphereMood(sceneId: SceneEnvironmentId | ChapterId): AtmosphereMood {
  switch (sceneId) {
    case 'farmhouse':
    case 'scene_1a_krito_feast':
      return 'farmhouse';
    case 'canyon_rubble':
    case 'scene_1b_railway_rubble':
      return 'canyon_rubble';
    case 'armored_train':
    case 'scene_2_armored_train':
      return 'armored_train';
    case 'garrison_yard':
    case 'scene_3_garrison_yard':
    case 'mode_training_yard':
    case 'mode_canyon_breach':
    case 'mode_endless_hunt':
    default:
      return 'garrison_yard';
  }
}

/**
 * Scene-aware environmental & narrative destruction VFX:
 *  - Scene 1A (Farmhouse): Warm volumetric lantern glow halos + golden dust motes + collapsing wood splinter bursts & blinding dust clouds
 *  - Scene 1B / 3 (Rubble & Garrison): Rising volcanic embers + falling ash flakes + towering horizon smoke plumes
 *  - Scene 2 (Armored Train): Swaying cage lantern halo + train brake sparks + rushing canyon dust streaks outside slit windows
 */
export class AtmosphereVfx {
  private readonly root: THREE.Group;
  private rng: () => number;
  private elapsed = 0;
  private qualityTier: QualityTier;
  private mood: AtmosphereMood = 'garrison_yard';

  // Tremor flicker & ceiling dust cascade timer
  private tremorTimeLeft = 0;
  private tremorIntensity = 0;
  private tremorDustAccum = 0;
  private brakeSparkAccum = 0;

  // Lantern volumetric halo + downward warm volumetric light cone
  private readonly quadGeo: THREE.BufferGeometry;
  private readonly lanternHaloMat: THREE.ShaderMaterial;
  private readonly lanternHaloMesh: THREE.Mesh;
  private readonly shaftGeo: THREE.BufferGeometry;
  private readonly shaftMat: THREE.ShaderMaterial;
  private readonly shaftMesh: THREE.Mesh;

  // Dramatic angled twilight / window volumetric god-ray shaft + rising thermal heat-haze plume
  private readonly sunShaftGeo: THREE.BufferGeometry;
  private readonly sunShaftMat: THREE.ShaderMaterial;
  private readonly sunShaftMesh: THREE.Mesh;
  private readonly heatHazeMat: THREE.ShaderMaterial;
  private readonly heatHazeMesh: THREE.Mesh;

  // Unified InstancedMesh for golden dust motes / volcanic embers / ash flakes / canyon streaks / brake sparks
  private readonly maxMotes: number;
  private readonly motes: AmbientMote[] = [];
  private transientCursor = 0;
  private readonly moteMesh: THREE.InstancedMesh;
  private readonly moteMat: THREE.ShaderMaterial;
  private readonly moteParamAttr: THREE.InstancedBufferAttribute;

  // Unified InstancedMesh for beam dust curtains / blinding almirah dust cloud / horizon smoke plumes
  private readonly maxPlumes: number;
  private readonly plumes: DustPlume[] = [];
  private plumeCursor = 0;
  private readonly plumeMesh: THREE.InstancedMesh;
  private readonly plumeMat: THREE.ShaderMaterial;
  private readonly plumeParamAttr: THREE.InstancedBufferAttribute;

  // Collapsing wood splinters InstancedMesh (Scene 1A beams & almirah)
  private readonly maxSplinters: number;
  private readonly splinters: WoodSplinter[] = [];
  private splinterCursor = 0;
  private readonly splinterGeo: THREE.BufferGeometry;
  private readonly splinterMat: THREE.MeshStandardMaterial;
  private readonly splinterMesh: THREE.InstancedMesh;

  // Scratch math
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);
  private readonly zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  private activeDrawCalls = 0;

  constructor(
    parent: THREE.Group,
    atlas: VfxTextureAtlas,
    depthShared: DepthSharedUniforms | null,
    qualityTier: QualityTier = 'high',
    seed = 509123,
  ) {
    this.qualityTier = qualityTier;
    this.rng = createSeededRng(seed);

    this.root = new THREE.Group();
    this.root.name = 'Vfx_Atmosphere';
    parent.add(this.root);

    this.maxMotes = qualityTier === 'high' ? 160 : 88;
    this.maxPlumes = qualityTier === 'high' ? 72 : 40;
    this.maxSplinters = qualityTier === 'high' ? 96 : 48;

    // 1. Volumetric lantern glow halo & light shaft
    this.quadGeo = new THREE.PlaneGeometry(1, 1);
    this.lanternHaloMat = createLanternHaloMaterial(depthShared);
    this.lanternHaloMesh = new THREE.Mesh(this.quadGeo, this.lanternHaloMat);
    this.lanternHaloMesh.visible = false;
    this.lanternHaloMesh.frustumCulled = false;
    this.root.add(this.lanternHaloMesh);

    this.shaftGeo = new THREE.CylinderGeometry(0.18, 2.3, 3.1, 20, 1, true);
    this.shaftGeo.translate(0, -1.55, 0);
    this.shaftMat = createVolumetricShaftMaterial(atlas, depthShared);
    this.shaftMesh = new THREE.Mesh(this.shaftGeo, this.shaftMat);
    this.shaftMesh.visible = false;
    this.shaftMesh.frustumCulled = false;
    this.root.add(this.shaftMesh);

    // 1b. Angled twilight/window volumetric god-ray cone & thermal heat-haze plume
    this.sunShaftGeo = new THREE.CylinderGeometry(0.9, 5.2, 18.0, 20, 1, true);
    this.sunShaftGeo.translate(0, -9.0, 0);
    this.sunShaftMat = createVolumetricGodRayMaterial({
      colorTop: '#f5b878',
      colorBottom: '#c96b38',
      intensity: 0.22,
      dustScale: 2.2,
      scrollSpeed: 0.1,
      depthShared,
    });
    this.sunShaftMesh = new THREE.Mesh(this.sunShaftGeo, this.sunShaftMat);
    this.sunShaftMesh.visible = false;
    this.sunShaftMesh.frustumCulled = false;
    this.root.add(this.sunShaftMesh);

    this.heatHazeMat = createHeatHazePlumeMaterial(depthShared);
    this.heatHazeMesh = new THREE.Mesh(this.quadGeo, this.heatHazeMat);
    this.heatHazeMesh.visible = false;
    this.heatHazeMesh.frustumCulled = false;
    this.root.add(this.heatHazeMesh);

    // 2. Ambient motes / embers / ash / canyon streaks / brake sparks InstancedMesh
    const moteGeo = this.quadGeo.clone();
    const moteParams = new Float32Array(this.maxMotes * 4);
    this.moteParamAttr = new THREE.InstancedBufferAttribute(moteParams, 4);
    this.moteParamAttr.setUsage(THREE.DynamicDrawUsage);
    moteGeo.setAttribute('aParam', this.moteParamAttr);

    this.moteMat = createInstancedGlintMaterial(atlas.starGlint, depthShared);
    this.moteMesh = new THREE.InstancedMesh(moteGeo, this.moteMat, this.maxMotes);
    this.moteMesh.frustumCulled = false;
    for (let i = 0; i < this.maxMotes; i += 1) {
      this.moteMesh.setMatrixAt(i, this.zeroMat);
      this.moteMesh.setColorAt(i, COL_GOLDEN_MOTE);
      this.motes.push({
        kind: 'mote',
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        phase: rngRange(this.rng, 0, Math.PI * 2),
        size: 0.14,
        hdr: 1.5,
        life: 0,
        age: 0,
        transient: false,
        color: COL_GOLDEN_MOTE.clone(),
      });
    }
    this.moteMesh.instanceMatrix.needsUpdate = true;
    if (this.moteMesh.instanceColor) this.moteMesh.instanceColor.needsUpdate = true;
    this.root.add(this.moteMesh);

    // 3. Dust clouds, beam dust curtains & horizon smoke plumes InstancedMesh
    const plumeGeo = this.quadGeo.clone();
    const plumeParams = new Float32Array(this.maxPlumes * 4);
    this.plumeParamAttr = new THREE.InstancedBufferAttribute(plumeParams, 4);
    this.plumeParamAttr.setUsage(THREE.DynamicDrawUsage);
    plumeGeo.setAttribute('aParam', this.plumeParamAttr);

    this.plumeMat = createInstancedSoftSmokeMaterial(atlas.smokePuff, {
      depthShared,
      colorShadow: '#241e1a',
      colorLit: '#9e7e5c',
      softRange: 1.25,
    });
    this.plumeMesh = new THREE.InstancedMesh(plumeGeo, this.plumeMat, this.maxPlumes);
    this.plumeMesh.frustumCulled = false;
    this.plumeMesh.visible = false;
    for (let i = 0; i < this.maxPlumes; i += 1) {
      this.plumeMesh.setMatrixAt(i, this.zeroMat);
      this.plumeMesh.setColorAt(i, COL_CANYON_DUST);
      this.plumes.push({
        active: false,
        persistent: false,
        age: 0,
        life: 2.0,
        pos: new THREE.Vector3(),
        basePos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scaleStart: 1.0,
        scaleEnd: 4.0,
        opacity: 0.65,
        heat: 0,
        rot: 0,
        rotSpeed: 0,
        color: COL_CANYON_DUST.clone(),
      });
    }
    this.plumeMesh.instanceMatrix.needsUpdate = true;
    if (this.plumeMesh.instanceColor) this.plumeMesh.instanceColor.needsUpdate = true;
    this.root.add(this.plumeMesh);

    // 4. Collapsing wood splinters InstancedMesh
    this.splinterGeo = createWoodSplinterGeometry();
    this.splinterMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.86,
      metalness: 0.05,
    });
    this.splinterMesh = new THREE.InstancedMesh(
      this.splinterGeo,
      this.splinterMat,
      this.maxSplinters,
    );
    this.splinterMesh.frustumCulled = false;
    this.splinterMesh.visible = false;
    for (let i = 0; i < this.maxSplinters; i += 1) {
      this.splinterMesh.setMatrixAt(i, this.zeroMat);
      this.splinterMesh.setColorAt(i, COL_WOOD_DARK);
      this.splinters.push({
        active: false,
        age: 0,
        life: 1.8,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: new THREE.Vector3(1, 1, 1),
        color: COL_WOOD_DARK.clone(),
      });
    }
    this.splinterMesh.instanceMatrix.needsUpdate = true;
    if (this.splinterMesh.instanceColor) this.splinterMesh.instanceColor.needsUpdate = true;
    this.root.add(this.splinterMesh);

    this.setSceneMood('garrison_yard');
  }

  public setDepthShared(depthShared: DepthSharedUniforms | null): void {
    bindDepthUniforms(this.lanternHaloMat, depthShared);
    bindDepthUniforms(this.shaftMat, depthShared);
    bindDepthUniforms(this.sunShaftMat, depthShared);
    bindDepthUniforms(this.heatHazeMat, depthShared);
    bindDepthUniforms(this.moteMat, depthShared);
    bindDepthUniforms(this.plumeMat, depthShared);
  }

  public setQualityTier(tier: QualityTier): void {
    this.qualityTier = tier;
  }

  public seed(n: number): void {
    this.rng = createSeededRng(n ^ 0x714ac9);
    this.repopulateMoodParticles();
  }

  public setSceneMood(sceneId: SceneEnvironmentId | ChapterId): void {
    this.mood = normalizeAtmosphereMood(sceneId);
    this.tremorTimeLeft = 0;
    this.tremorIntensity = 0;
    this.repopulateMoodParticles();
  }

  private repopulateMoodParticles(): void {
    // Clear transient splinters & non-persistent plumes
    for (let i = 0; i < this.maxSplinters; i += 1) {
      this.splinters[i].active = false;
      this.splinterMesh.setMatrixAt(i, this.zeroMat);
    }
    this.splinterMesh.visible = false;
    this.splinterMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.maxPlumes; i += 1) {
      this.plumes[i].active = false;
      this.plumes[i].persistent = false;
      this.plumeMesh.setMatrixAt(i, this.zeroMat);
    }

    // Reserve top 25% of motes for transient bursts (train brake sparks / tremor dust sparks)
    const ambientCount = Math.floor(this.maxMotes * 0.72);
    this.transientCursor = ambientCount;

    for (let i = ambientCount; i < this.maxMotes; i += 1) {
      this.motes[i].transient = true;
      this.motes[i].life = 0;
      this.motes[i].age = 1;
    }

    if (this.mood === 'farmhouse') {
      // Scene 1A: Warm golden dust motes drifting across dining room + 28m hallway
      for (let i = 0; i < ambientCount; i += 1) {
        const m = this.motes[i];
        m.transient = false;
        m.kind = 'mote';
        m.pos.set(
          rngRange(this.rng, -5.5, 5.5),
          rngRange(this.rng, 0.35, 3.8),
          rngRange(this.rng, -26.0, 4.5),
        );
        m.vel.set(
          rngRange(this.rng, -0.18, 0.18),
          rngRange(this.rng, -0.12, 0.14),
          rngRange(this.rng, -0.18, 0.18),
        );
        m.phase = rngRange(this.rng, 0, Math.PI * 2);
        m.size = rngRange(this.rng, 0.08, 0.2);
        m.hdr = 1.65;
        m.color.copy(i % 3 === 0 ? COL_LANTERN_AMBER : COL_GOLDEN_MOTE);
      }
      this.lanternHaloMesh.visible = true;
      this.shaftMesh.visible = true;
      // Cool dusk moonlight shaft pouring diagonally from south farmhouse window
      this.sunShaftMesh.visible = true;
      this.sunShaftMesh.position.set(1.8, 3.4, -3.6);
      this.sunShaftMesh.rotation.set(0.46, 0.0, 0.24);
      this.sunShaftMesh.scale.set(0.32, 0.34, 0.32);
      (this.sunShaftMat.uniforms.uColorTop.value as THREE.Color).set('#89a8d4');
      (this.sunShaftMat.uniforms.uColorBottom.value as THREE.Color).set('#49638a');
      this.sunShaftMat.uniforms.uIntensity.value = 0.18;
      // Subtle hearth heat-haze shimmer near dining room stove/hearth
      this.heatHazeMesh.visible = true;
      this.heatHazeMesh.position.set(-4.2, 1.35, 1.8);
      this.heatHazeMesh.scale.set(1.8, 2.2, 1.0);
      this.heatHazeMat.uniforms.uIntensity.value = 0.12;
    } else if (this.mood === 'armored_train') {
      // Scene 2: Rushing exterior canyon dust streaks + faint dim interior dust motes
      const streakSplit = Math.floor(ambientCount * 0.65);
      for (let i = 0; i < ambientCount; i += 1) {
        const m = this.motes[i];
        m.transient = false;
        if (i < streakSplit) {
          m.kind = 'canyon_streak';
          const side = i % 2 === 0 ? -1 : 1;
          m.pos.set(
            rngRange(this.rng, -22, 22),
            rngRange(this.rng, 0.4, 4.5),
            side * rngRange(this.rng, 2.5, 8.0),
          );
          m.vel.set(-34, rngRange(this.rng, -0.4, 0.4), 0);
          m.size = rngRange(this.rng, 0.22, 0.48);
          m.hdr = 1.35;
          m.color.copy(i % 3 === 0 ? COL_CANYON_DUST : COL_ASH_FLAKE);
        } else {
          m.kind = 'mote';
          m.pos.set(
            rngRange(this.rng, -6.5, 6.5),
            rngRange(this.rng, 0.6, 3.1),
            rngRange(this.rng, -1.7, 1.7),
          );
          m.vel.set(rngRange(this.rng, -0.2, 0.2), rngRange(this.rng, -0.1, 0.1), 0);
          m.size = rngRange(this.rng, 0.06, 0.14);
          m.hdr = 1.4;
          m.color.copy(COL_GOLDEN_MOTE);
        }
        m.phase = rngRange(this.rng, 0, Math.PI * 2);
      }
      this.lanternHaloMesh.visible = true;
      this.shaftMesh.visible = true;
      // Cool blue-steel volumetric shaft slicing in from armored slit window
      this.sunShaftMesh.visible = true;
      this.sunShaftMesh.position.set(1.2, 2.4, -1.9);
      this.sunShaftMesh.rotation.set(0.75, 0.0, -0.18);
      this.sunShaftMesh.scale.set(0.24, 0.24, 0.24);
      (this.sunShaftMat.uniforms.uColorTop.value as THREE.Color).set('#84a4c8');
      (this.sunShaftMat.uniforms.uColorBottom.value as THREE.Color).set('#3e5874');
      this.sunShaftMat.uniforms.uIntensity.value = 0.16;
      this.heatHazeMesh.visible = false;
    } else {
      // Scene 1B (canyon_rubble) & Scene 3 (garrison_yard): Rising volcanic embers + falling ash flakes + horizon smoke plumes
      const isRubble = this.mood === 'canyon_rubble';
      const spreadXZ = isRubble ? 42 : 76;
      const emberSplit = Math.floor(ambientCount * (isRubble ? 0.55 : 0.42));

      for (let i = 0; i < ambientCount; i += 1) {
        const m = this.motes[i];
        m.transient = false;
        const isEmber = i < emberSplit;
        m.kind = isEmber ? 'ember' : 'ash';
        m.pos.set(
          rngRange(this.rng, -spreadXZ, spreadXZ),
          rngRange(this.rng, 0.4, isRubble ? 18 : 34),
          rngRange(this.rng, -spreadXZ, spreadXZ),
        );
        if (isEmber) {
          m.vel.set(
            rngRange(this.rng, -1.2, 1.6),
            rngRange(this.rng, 1.6, 4.4),
            rngRange(this.rng, -1.2, 1.4),
          );
          m.size = rngRange(this.rng, 0.14, 0.34);
          m.hdr = 2.45;
          m.color.copy(i % 2 === 0 ? COL_EMBER_ORANGE : COL_EMBER_AMBER);
        } else {
          m.vel.set(
            rngRange(this.rng, -2.2, -0.6),
            rngRange(this.rng, -1.9, -0.7),
            rngRange(this.rng, -1.1, 1.1),
          );
          m.size = rngRange(this.rng, 0.12, 0.28);
          m.hdr = 0.85;
          m.color.copy(COL_ASH_FLAKE);
        }
        m.phase = rngRange(this.rng, 0, Math.PI * 2);
      }

      // Towering horizon smoke plumes around canyon perimeter & smoldering ruins
      const plumeCount = this.qualityTier === 'high' ? 24 : 14;
      const ringMin = isRubble ? 24 : 58;
      const ringMax = isRubble ? 56 : 112;
      for (let i = 0; i < plumeCount; i += 1) {
        const p = this.plumes[i];
        const ang = (i / plumeCount) * Math.PI * 2 + rngRange(this.rng, -0.25, 0.25);
        const rad = rngRange(this.rng, ringMin, ringMax);
        const baseY = rngRange(this.rng, 1.0, 5.5);
        p.active = true;
        p.persistent = true;
        p.life = rngRange(this.rng, 7.5, 13.0);
        p.age = rngRange(this.rng, 0, p.life);
        p.basePos.set(Math.cos(ang) * rad, baseY, Math.sin(ang) * rad);
        p.pos.copy(p.basePos);
        p.vel.set(rngRange(this.rng, -1.4, -0.4), rngRange(this.rng, 2.2, 4.2), rngRange(this.rng, -0.6, 0.6));
        p.scaleStart = rngRange(this.rng, 5.5, 9.5);
        p.scaleEnd = rngRange(this.rng, 15.0, 26.0);
        p.opacity = isRubble ? 0.52 : 0.36;
        p.heat = isRubble && i % 3 === 0 ? 0.35 : 0.0;
        p.rot = rngRange(this.rng, 0, Math.PI * 2);
        p.rotSpeed = rngRange(this.rng, -0.25, 0.25);
        p.color.copy(isRubble ? COL_RUIN_SMOKE : COL_CANYON_DUST);
      }
      this.plumeCursor = plumeCount;
      this.lanternHaloMesh.visible = false;
      this.shaftMesh.visible = false;

      // Sweeping twilight canyon volumetric god-ray sunbeam shaft
      this.sunShaftMesh.visible = true;
      if (isRubble) {
        this.sunShaftMesh.position.set(-14, 16, -18);
        this.sunShaftMesh.rotation.set(0.38, 0.0, -0.44);
        this.sunShaftMesh.scale.set(1.25, 1.35, 1.25);
        (this.sunShaftMat.uniforms.uColorTop.value as THREE.Color).set('#f29c58');
        (this.sunShaftMat.uniforms.uColorBottom.value as THREE.Color).set('#b84c28');
        this.sunShaftMat.uniforms.uIntensity.value = 0.22;
        this.heatHazeMesh.visible = true;
        this.heatHazeMesh.position.set(-2.5, 1.4, -3.5);
        this.heatHazeMesh.scale.set(3.2, 2.8, 1.0);
        this.heatHazeMat.uniforms.uIntensity.value = 0.14;
      } else {
        this.sunShaftMesh.position.set(-22, 28, -26);
        this.sunShaftMesh.rotation.set(0.34, 0.0, -0.38);
        this.sunShaftMesh.scale.set(2.1, 2.2, 2.1);
        (this.sunShaftMat.uniforms.uColorTop.value as THREE.Color).set('#ffd090');
        (this.sunShaftMat.uniforms.uColorBottom.value as THREE.Color).set('#c97e48');
        this.sunShaftMat.uniforms.uIntensity.value = 0.19;
        this.heatHazeMesh.visible = false;
      }
    }
  }

  /**
   * Scene 1A tremor: violent lantern flicker + ceiling dust cascade + fine wood chips.
   */
  public triggerTremor(intensity: number, durationSec: number): void {
    this.tremorIntensity = Math.max(this.tremorIntensity, clamp01(intensity));
    this.tremorTimeLeft = Math.max(this.tremorTimeLeft, durationSec);
  }

  /**
   * Scene 1A hallway beam fall: tumbling wood splinter burst + vertical floor-softened dust curtain.
   */
  public triggerBeamFall(position: Vec3): void {
    const splinterCount = this.qualityTier === 'high' ? 24 : 12;
    for (let i = 0; i < splinterCount; i += 1) {
      this.spawnSplinter(
        position.x + rngRange(this.rng, -1.4, 1.4),
        position.y + rngRange(this.rng, 0.5, 3.2),
        position.z + rngRange(this.rng, -0.8, 0.8),
        rngRange(this.rng, -5.5, 5.5),
        rngRange(this.rng, 1.0, 7.5),
        rngRange(this.rng, -5.5, 5.5),
        rngRange(this.rng, 0.7, 1.5),
      );
    }

    // Vertical falling dust curtain + floor impact billow
    for (let i = 0; i < 12; i += 1) {
      const h = (i / 12) * 3.4;
      this.spawnDustPlume(
        position.x + rngRange(this.rng, -1.5, 1.5),
        Math.max(0.3, h),
        position.z + rngRange(this.rng, -0.7, 0.7),
        rngRange(this.rng, -2.5, 2.5),
        h < 0.9 ? rngRange(this.rng, 0.6, 2.0) : rngRange(this.rng, -1.6, -0.4),
        rngRange(this.rng, -2.5, 2.5),
        rngRange(this.rng, 1.4, 2.4),
        1.0,
        3.8,
        0.66,
        COL_CANYON_DUST,
      );
    }
  }

  /**
   * Scene 1A heirloom Almirah crash: massive splinter shower + blinding hallway dust cloud!
   */
  public triggerAlmirahCrash(position: Vec3): void {
    const splinterCount = this.qualityTier === 'high' ? 38 : 20;
    for (let i = 0; i < splinterCount; i += 1) {
      const ang = rngRange(this.rng, 0, Math.PI * 2);
      const spd = rngRange(this.rng, 3.5, 12.5);
      this.spawnSplinter(
        position.x + rngRange(this.rng, -1.0, 1.0),
        position.y + rngRange(this.rng, 0.4, 2.4),
        position.z + rngRange(this.rng, -1.0, 1.0),
        Math.cos(ang) * spd,
        rngRange(this.rng, 2.5, 9.5),
        Math.sin(ang) * spd,
        rngRange(this.rng, 0.9, 1.9),
      );
    }

    // Blinding choking ochre dust cloud engulfing the collapsing timber shelter
    const cloudCount = this.qualityTier === 'high' ? 24 : 14;
    for (let i = 0; i < cloudCount; i += 1) {
      const ang = (i / cloudCount) * Math.PI * 2 + rngRange(this.rng, -0.2, 0.2);
      const spd = rngRange(this.rng, 3.0, 10.5);
      this.spawnDustPlume(
        position.x + Math.cos(ang) * 0.8,
        position.y + rngRange(this.rng, 0.3, 1.8),
        position.z + Math.sin(ang) * 0.8,
        Math.cos(ang) * spd,
        rngRange(this.rng, 0.8, 3.2),
        Math.sin(ang) * spd,
        rngRange(this.rng, 2.0, 3.4),
        1.4,
        rngRange(this.rng, 4.8, 7.6),
        0.84,
        i % 3 === 0 ? COL_RUIN_SMOKE : COL_CANYON_DUST,
      );
    }
  }

  /**
   * Scene 2 sliding steel door slam: cold dust puff & iron spark scatter.
   */
  public triggerDoorSlam(position: Vec3): void {
    for (let i = 0; i < 6; i += 1) {
      this.spawnDustPlume(
        position.x,
        position.y + rngRange(this.rng, 0.4, 2.1),
        position.z + rngRange(this.rng, -0.6, 0.6),
        rngRange(this.rng, -2.0, 2.0),
        rngRange(this.rng, 0.2, 1.2),
        rngRange(this.rng, -2.0, 2.0),
        0.95,
        0.65,
        2.2,
        0.52,
        COL_ASH_FLAKE,
      );
    }
    this.triggerTrainBrakeSparks(position, 14);
  }

  /**
   * Scene 1B / Scene 2 armored train brake rail sparks streaking backward from steel wheels.
   */
  public triggerTrainBrakeSparks(position: Vec3, count = 18): void {
    const startIdx = Math.floor(this.maxMotes * 0.72);
    const poolLen = Math.max(1, this.maxMotes - startIdx);
    for (let i = 0; i < count; i += 1) {
      const idx = startIdx + ((this.transientCursor - startIdx + i) % poolLen);
      const m = this.motes[idx];
      m.transient = true;
      m.kind = 'brake_spark';
      m.age = 0;
      m.life = rngRange(this.rng, 0.3, 0.68);
      m.pos.set(
        position.x + rngRange(this.rng, -2.5, 2.5),
        Math.max(0.12, position.y + rngRange(this.rng, 0.0, 0.45)),
        position.z + rngRange(this.rng, -1.8, 1.8),
      );
      m.vel.set(
        rngRange(this.rng, -26, -12),
        rngRange(this.rng, 1.8, 6.5),
        rngRange(this.rng, -3.5, 3.5),
      );
      m.size = rngRange(this.rng, 0.18, 0.38);
      m.hdr = 2.75;
      m.color.copy(i % 3 === 0 ? COL_STEEL_SPARK : COL_EMBER_AMBER);
    }
    this.transientCursor = startIdx + ((this.transientCursor - startIdx + count) % poolLen);
  }

  private spawnSplinter(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scaleMul: number,
  ): void {
    const s = this.splinters[this.splinterCursor];
    this.splinterCursor = (this.splinterCursor + 1) % this.maxSplinters;
    s.active = true;
    s.age = 0;
    s.life = rngRange(this.rng, 1.4, 2.6);
    s.pos.set(x, y, z);
    s.vel.set(vx, vy, vz);
    s.rot.set(
      rngRange(this.rng, 0, Math.PI * 2),
      rngRange(this.rng, 0, Math.PI * 2),
      rngRange(this.rng, 0, Math.PI * 2),
    );
    s.rotVel.set(
      rngRange(this.rng, -9, 9),
      rngRange(this.rng, -9, 9),
      rngRange(this.rng, -9, 9),
    );
    s.scale.set(
      rngRange(this.rng, 0.5, 1.2) * scaleMul,
      rngRange(this.rng, 0.65, 1.45) * scaleMul,
      rngRange(this.rng, 0.6, 1.1) * scaleMul,
    );
    s.color.copy(this.rng() < 0.5 ? COL_WOOD_DARK : COL_WOOD_SPLIT);
  }

  private spawnDustPlume(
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
    // Find next non-persistent slot
    for (let step = 0; step < this.maxPlumes; step += 1) {
      const idx = (this.plumeCursor + step) % this.maxPlumes;
      const p = this.plumes[idx];
      if (p.persistent) continue;
      this.plumeCursor = (idx + 1) % this.maxPlumes;
      p.active = true;
      p.age = 0;
      p.life = life;
      p.pos.set(x, y, z);
      p.basePos.set(x, y, z);
      p.vel.set(vx, vy, vz);
      p.scaleStart = scaleStart;
      p.scaleEnd = scaleEnd;
      p.opacity = opacity;
      p.heat = 0;
      p.rot = rngRange(this.rng, 0, Math.PI * 2);
      p.rotSpeed = rngRange(this.rng, -1.2, 1.2);
      p.color.copy(color);
      return;
    }
  }

  public update(
    dt: number,
    camera: THREE.Camera,
    opts?: {
      anchorPos?: Vec3;
      lanternPos?: Vec3 | null;
      trainSpeed?: number;
      trainBraking?: boolean;
    },
  ): void {
    this.elapsed += dt;
    let drawCalls = 0;

    // 1. Tremor dust cascade & violent lantern flicker (Scene 1A)
    let lanternFlicker = 1.0;
    if (this.tremorTimeLeft > 0) {
      this.tremorTimeLeft = Math.max(0, this.tremorTimeLeft - dt);
      lanternFlicker =
        0.68 + 0.32 * Math.sin(this.elapsed * 38.0) * Math.cos(this.elapsed * 23.0) * this.tremorIntensity;
      this.tremorDustAccum += dt;
      if (this.tremorDustAccum >= 0.08 && this.mood === 'farmhouse') {
        this.tremorDustAccum = 0;
        const ax = opts?.anchorPos?.x ?? 0;
        const az = opts?.anchorPos?.z ?? -4;
        this.spawnDustPlume(
          ax + rngRange(this.rng, -2.6, 2.6),
          3.6,
          az + rngRange(this.rng, -6.0, 4.0),
          rngRange(this.rng, -0.5, 0.5),
          rngRange(this.rng, -2.2, -0.9),
          rngRange(this.rng, -0.5, 0.5),
          1.6,
          0.9,
          2.8,
          0.42 * this.tremorIntensity,
          COL_CANYON_DUST,
        );
      }
      if (this.tremorTimeLeft <= 0) this.tremorIntensity = 0;
    }

    // 2. Volumetric lantern glow halos (Scene 1A BrassLantern & Scene 2 OverheadCageLantern)
    if (this.lanternHaloMesh.visible) {
      const lx = opts?.lanternPos?.x ?? 0;
      const ly = opts?.lanternPos?.y ?? (this.mood === 'armored_train' ? 2.82 : 3.05);
      const lz = opts?.lanternPos?.z ?? 0;
      const swayX = this.mood === 'armored_train' ? Math.sin(this.elapsed * 2.15) * 0.24 : 0;

      this.lanternHaloMesh.position.set(lx + swayX, ly, lz);
      this.lanternHaloMesh.quaternion.copy(camera.quaternion);
      const haloScale = this.mood === 'armored_train' ? 2.4 : 3.4;
      this.lanternHaloMesh.scale.setScalar(haloScale);
      this.lanternHaloMat.uniforms.uTime.value = this.elapsed;
      this.lanternHaloMat.uniforms.uFlicker.value = lanternFlicker;
      this.lanternHaloMat.uniforms.uIntensity.value = this.mood === 'armored_train' ? 0.78 : 0.92;
      drawCalls += 1;

      if (this.shaftMesh.visible) {
        this.shaftMesh.position.set(lx + swayX, ly + 0.1, lz);
        this.shaftMat.uniforms.uTime.value = this.elapsed;
        this.shaftMat.uniforms.uIntensity.value =
          (this.mood === 'armored_train' ? 0.22 : 0.28) * lanternFlicker;
        drawCalls += 1;
      }
    }

    // 2b. Volumetric twilight / window god-ray shaft & rising thermal heat-haze shimmer
    if (this.sunShaftMesh.visible) {
      this.sunShaftMat.uniforms.uTime.value = this.elapsed;
      if (this.mood === 'armored_train') {
        const pulse = 0.45 + 0.55 * Math.pow(Math.max(0.0001, Math.sin(this.elapsed * 4.8) * 0.5 + 0.5), 2.0);
        this.sunShaftMat.uniforms.uIntensity.value = 0.17 * pulse;
      }
      drawCalls += 1;
    }
    if (this.heatHazeMesh.visible) {
      this.heatHazeMesh.quaternion.copy(camera.quaternion);
      this.heatHazeMat.uniforms.uTime.value = this.elapsed;
      drawCalls += 1;
    }

    // 3. Train brake sparks when braking in Scene 1B or Scene 2
    if (opts?.trainBraking) {
      this.brakeSparkAccum += dt;
      if (this.brakeSparkAccum >= 0.045) {
        this.brakeSparkAccum = 0;
        const base = opts.anchorPos ?? { x: 0, y: 0.3, z: 0 };
        this.triggerTrainBrakeSparks({ x: base.x, y: 0.35, z: base.z }, 5);
      }
    }

    // 4. Ambient motes / rising volcanic embers / falling ash / canyon streaks / brake sparks
    const trainSpeed = opts?.trainSpeed ?? 34;
    const centerX = opts?.anchorPos?.x ?? camera.position.x;
    const centerZ = opts?.anchorPos?.z ?? camera.position.z;
    const mArr = this.moteParamAttr.array as Float32Array;
    let activeMotes = 0;

    for (let i = 0; i < this.maxMotes; i += 1) {
      const m = this.motes[i];
      if (m.transient) {
        if (m.age >= m.life || m.life <= 0) {
          mArr[i * 4 + 0] = 0;
          this.moteMesh.setMatrixAt(i, this.zeroMat);
          continue;
        }
        m.age += dt;
        const t = clamp01(m.age / m.life);
        m.vel.y -= 13.0 * dt;
        m.pos.addScaledVector(m.vel, dt);
        if (m.pos.y < 0.06) {
          m.pos.y = 0.06;
          m.vel.y = Math.abs(m.vel.y) * 0.38;
        }
        const spd = m.vel.length();
        this.tmpDir.copy(m.vel).divideScalar(Math.max(spd, 0.001));
        this.tmpQuat.setFromUnitVectors(this.yAxis, this.tmpDir);
        this.tmpScale.set(m.size * 0.38, Math.min(2.8, m.size * (1.2 + spd * 0.14)), m.size * 0.38);
        this.tmpMat.compose(m.pos, this.tmpQuat, this.tmpScale);
        this.moteMesh.setMatrixAt(i, this.tmpMat);
        this.moteMesh.setColorAt(i, m.color);
        const off = i * 4;
        mArr[off + 0] = 1.0 - t * t;
        mArr[off + 1] = m.hdr;
        mArr[off + 2] = 1.0;
        mArr[off + 3] = 0;
        activeMotes += 1;
        continue;
      }

      if (m.kind === 'mote') {
        const sway = Math.sin(this.elapsed * 0.9 + m.phase) * 0.22;
        m.pos.x += (m.vel.x + sway * 0.3) * dt;
        m.pos.y += (m.vel.y + Math.cos(this.elapsed * 0.7 + m.phase) * 0.08) * dt;
        m.pos.z += m.vel.z * dt;
        if (this.mood === 'farmhouse') {
          if (m.pos.y < 0.25) m.pos.y = 3.7;
          if (m.pos.y > 3.9) m.pos.y = 0.35;
          if (m.pos.x < -5.8) m.pos.x = 5.8;
          if (m.pos.x > 5.8) m.pos.x = -5.8;
        } else {
          if (m.pos.x < -6.8) m.pos.x = 6.8;
          if (m.pos.x > 6.8) m.pos.x = -6.8;
        }
        const twinkle = 0.45 + 0.55 * Math.sin(this.elapsed * 2.2 + m.phase);
        this.tmpQuat.identity();
        this.tmpScale.setScalar(m.size);
        this.tmpMat.compose(m.pos, this.tmpQuat, this.tmpScale);
        this.moteMesh.setMatrixAt(i, this.tmpMat);
        this.moteMesh.setColorAt(i, m.color);
        const off = i * 4;
        mArr[off + 0] = 0.62 * twinkle;
        mArr[off + 1] = m.hdr;
        mArr[off + 2] = 0;
        mArr[off + 3] = m.phase;
        activeMotes += 1;
      } else if (m.kind === 'canyon_streak') {
        m.pos.x -= trainSpeed * dt;
        if (m.pos.x < -24) {
          m.pos.x = 24;
          m.pos.y = rngRange(this.rng, 0.4, 4.6);
        }
        // Horizontal wind-streak along X axis
        this.tmpDir.set(-1, 0, 0);
        this.tmpQuat.setFromUnitVectors(this.yAxis, this.tmpDir);
        this.tmpScale.set(m.size * 0.35, m.size * (6.5 + trainSpeed * 0.14), m.size * 0.35);
        this.tmpMat.compose(m.pos, this.tmpQuat, this.tmpScale);
        this.moteMesh.setMatrixAt(i, this.tmpMat);
        this.moteMesh.setColorAt(i, m.color);
        const off = i * 4;
        mArr[off + 0] = 0.48;
        mArr[off + 1] = m.hdr;
        mArr[off + 2] = 1.0;
        mArr[off + 3] = 0;
        activeMotes += 1;
      } else {
        // Rising volcanic ember or falling ash flake around active area
        const swirl = Math.sin(this.elapsed * 1.4 + m.phase) * 0.85;
        m.pos.x += (m.vel.x + swirl) * dt;
        m.pos.y += m.vel.y * dt;
        m.pos.z += (m.vel.z + Math.cos(this.elapsed * 1.1 + m.phase) * 0.65) * dt;

        const bound = this.mood === 'canyon_rubble' ? 44 : 78;
        const maxH = this.mood === 'canyon_rubble' ? 20 : 38;
        if (m.kind === 'ember' && m.pos.y > maxH) {
          m.pos.y = 0.3;
          m.pos.x = centerX + rngRange(this.rng, -bound, bound);
          m.pos.z = centerZ + rngRange(this.rng, -bound, bound);
        } else if (m.kind === 'ash' && m.pos.y < 0.2) {
          m.pos.y = maxH;
          m.pos.x = centerX + rngRange(this.rng, -bound, bound);
          m.pos.z = centerZ + rngRange(this.rng, -bound, bound);
        }

        const flicker = m.kind === 'ember' ? 0.65 + 0.35 * Math.sin(this.elapsed * 6.5 + m.phase) : 0.65;
        this.tmpQuat.identity();
        this.tmpScale.setScalar(m.size);
        this.tmpMat.compose(m.pos, this.tmpQuat, this.tmpScale);
        this.moteMesh.setMatrixAt(i, this.tmpMat);
        this.moteMesh.setColorAt(i, m.color);
        const off = i * 4;
        mArr[off + 0] = (m.kind === 'ember' ? 0.88 : 0.45) * flicker;
        mArr[off + 1] = m.hdr;
        mArr[off + 2] = 0;
        mArr[off + 3] = this.elapsed * (m.kind === 'ash' ? 1.5 : 0.5) + m.phase;
        activeMotes += 1;
      }
    }
    this.moteMesh.visible = activeMotes > 0;
    if (activeMotes > 0) {
      this.moteMesh.instanceMatrix.needsUpdate = true;
      if (this.moteMesh.instanceColor) this.moteMesh.instanceColor.needsUpdate = true;
      this.moteParamAttr.needsUpdate = true;
      drawCalls += 1;
    }

    // 5. Dust clouds, beam curtains & horizon smoke plumes InstancedMesh
    let activePlumes = 0;
    const pArr = this.plumeParamAttr.array as Float32Array;
    for (let i = 0; i < this.maxPlumes; i += 1) {
      const p = this.plumes[i];
      if (!p.active) {
        pArr[i * 4 + 0] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        if (p.persistent) {
          p.age = p.age % p.life;
          p.pos.copy(p.basePos);
        } else {
          p.active = false;
          pArr[i * 4 + 0] = 0;
          this.plumeMesh.setMatrixAt(i, this.zeroMat);
          continue;
        }
      }

      const t = p.age / p.life;
      if (!p.persistent) {
        p.vel.multiplyScalar(Math.exp(-1.1 * dt));
      }
      p.pos.addScaledVector(p.vel, dt);
      p.rot += p.rotSpeed * dt;

      const scale = lerp(p.scaleStart, p.scaleEnd, easeOutCubic(t));
      const fadeIn = clamp01(t / 0.16);
      const fadeOut = 1.0 - clamp01((t - 0.35) / 0.65);
      const opacity = p.opacity * fadeIn * fadeOut;
      const dissolve = clamp01((t - 0.3) / 0.7) * 0.85;

      this.tmpScale.set(scale, scale, scale);
      this.tmpQuat.identity();
      this.tmpMat.compose(p.pos, this.tmpQuat, this.tmpScale);
      this.plumeMesh.setMatrixAt(i, this.tmpMat);
      this.plumeMesh.setColorAt(i, p.color);

      const off = i * 4;
      pArr[off + 0] = opacity;
      pArr[off + 1] = dissolve;
      pArr[off + 2] = p.heat * (1.0 - t);
      pArr[off + 3] = p.rot;
      activePlumes += 1;
    }
    this.plumeMesh.visible = activePlumes > 0;
    if (activePlumes > 0) {
      this.plumeMesh.instanceMatrix.needsUpdate = true;
      if (this.plumeMesh.instanceColor) this.plumeMesh.instanceColor.needsUpdate = true;
      this.plumeParamAttr.needsUpdate = true;
      drawCalls += 1;
    }

    // 6. Collapsing wood splinters InstancedMesh
    let activeSplinters = 0;
    for (let i = 0; i < this.maxSplinters; i += 1) {
      const s = this.splinters[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        this.splinterMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }
      s.vel.y -= 18.0 * dt;
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.08) {
        s.pos.y = 0.08;
        s.vel.y = Math.abs(s.vel.y) * 0.32;
        s.vel.x *= 0.62;
        s.vel.z *= 0.62;
        s.rotVel.multiplyScalar(0.65);
      }
      s.rot.x += s.rotVel.x * dt;
      s.rot.y += s.rotVel.y * dt;
      s.rot.z += s.rotVel.z * dt;

      const fadeScale = 1.0 - clamp01((s.age / s.life - 0.72) / 0.28);
      this.tmpQuat.setFromEuler(s.rot);
      this.tmpScale.copy(s.scale).multiplyScalar(fadeScale);
      this.tmpMat.compose(s.pos, this.tmpQuat, this.tmpScale);
      this.splinterMesh.setMatrixAt(i, this.tmpMat);
      this.splinterMesh.setColorAt(i, s.color);
      activeSplinters += 1;
    }
    this.splinterMesh.visible = activeSplinters > 0;
    if (activeSplinters > 0) {
      this.splinterMesh.instanceMatrix.needsUpdate = true;
      if (this.splinterMesh.instanceColor) this.splinterMesh.instanceColor.needsUpdate = true;
      drawCalls += 1;
    }

    this.activeDrawCalls = drawCalls;
  }

  public getActiveDrawCalls(): number {
    return this.activeDrawCalls;
  }

  public reset(): void {
    this.tremorTimeLeft = 0;
    this.tremorIntensity = 0;
    this.repopulateMoodParticles();
  }

  public dispose(): void {
    this.quadGeo.dispose();
    this.lanternHaloMat.dispose();
    this.shaftGeo.dispose();
    this.shaftMat.dispose();
    this.sunShaftGeo.dispose();
    this.sunShaftMat.dispose();
    this.heatHazeMat.dispose();
    this.moteMesh.geometry.dispose();
    this.moteMat.dispose();
    this.plumeMesh.geometry.dispose();
    this.plumeMat.dispose();
    this.splinterGeo.dispose();
    this.splinterMat.dispose();
    this.root.removeFromParent();
  }
}
