import * as THREE from 'three';
import type { QualityTier, SpellCutId, TitanArchetype, Vec3 } from '../game/types';
import {
  bindDepthUniforms,
  clamp01,
  createArcRibbonGeometry,
  createBlastConeGeometry,
  createEnergyRibbonMaterial,
  createGroundVortexMaterial,
  createGroundWedgeGeometry,
  createInstancedGlintMaterial,
  createInstancedSoftSmokeMaterial,
  createLightningStrip,
  createPolarRingGeometry,
  createSdfSigilMaterial,
  createSeededRng,
  DEPTH_FADE_GLSL,
  easeOutCubic,
  easeOutExpo,
  lerp,
  makeDepthUniforms,
  rngRange,
  type DepthSharedUniforms,
  type DynamicLightningStrip,
  type VfxTextureAtlas,
} from './kit';

// Grounded painterly dark-industrial combat palette (zero neon cyan/magenta)
const COL_IRON_CRIMSON = new THREE.Color('#3d1418');
const COL_CRIMSON_DEFIANCE = new THREE.Color('#e03131');
const COL_CRIMSON_FLARE = new THREE.Color('#ff5c38');
const COL_STEEL = new THREE.Color('#9ec5e8');
const COL_BRIGHT_STEEL = new THREE.Color('#d8e4f0');
const COL_GOLD_SEVER = new THREE.Color('#f4c44e');
const COL_GOLD_EDGE = new THREE.Color('#ffe28a');
const COL_WARM_AMBER = new THREE.Color('#ff9e3d');
const COL_CANNON_FIRE = new THREE.Color('#ff5a1f');
const COL_STEAM = new THREE.Color('#dce6ee');
const COL_ASH = new THREE.Color('#7a6c60');
const COL_SABOTAGE_GAS = new THREE.Color('#8ecae6');
const COL_ARC_WHITE = new THREE.Color('#f2f8ff');

export interface CombatTitanNapeInput {
  id: string;
  position: Vec3;
  isBoss?: boolean;
  exposed?: boolean;
  intensity?: number;
}

interface SlashSlot {
  active: boolean;
  age: number;
  duration: number;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  spinRate: number;
  baseScale: number;
}

interface SigilFlashSlot {
  active: boolean;
  age: number;
  duration: number;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  scaleStart: number;
  scaleEnd: number;
}

interface GroundFxSlot {
  active: boolean;
  kind: 'corridor' | 'wedge' | 'slam_ring' | 'chime_ring';
  age: number;
  duration: number;
  maxScale: number;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
}

interface SabotageValveState {
  valveId: string;
  position: THREE.Vector3;
  state: 'armed' | 'erupting';
  age: number;
  sparkAccum: number;
  steamAccum: number;
}

interface VaporParticle {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  buoyancy: number;
  drag: number;
  scaleStart: number;
  scaleEnd: number;
  heat: number;
  opacity: number;
  rot: number;
  rotSpeed: number;
  color: THREE.Color;
}

interface CombatSpark {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  gravity: number;
  size: number;
  hdr: number;
  stretched: boolean;
  color: THREE.Color;
}

interface DeathEvapColumn {
  active: boolean;
  age: number;
  duration: number;
  pos: THREE.Vector3;
  scale: number;
  spawnAccum: number;
}

function createTelegraphSurfaceMaterial(
  atlas: VfxTextureAtlas,
  colorHex: string,
  rimHex: string,
): THREE.ShaderMaterial {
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
      uColorFill: { value: new THREE.Color(colorHex) },
      uColorRim: { value: new THREE.Color(rimHex) },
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
      uniform vec3 uColorFill;
      uniform vec3 uColorRim;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.002) discard;
        // Crisp perimeter outline + advancing fill wave matching exact attack duration
        float edgeX = max(smoothstep(0.0, 0.07, 1.0 - vUv.x), smoothstep(0.0, 0.07, vUv.x));
        float borderX = (1.0 - smoothstep(0.0, 0.06, vUv.x)) + (1.0 - smoothstep(0.0, 0.06, 1.0 - vUv.x));
        float borderY = (1.0 - smoothstep(0.0, 0.07, 1.0 - vUv.y)) + (1.0 - smoothstep(0.0, 0.06, vUv.y));
        float border = clamp(borderX + borderY, 0.0, 1.0);

        float fillMask = 1.0 - smoothstep(uProgress - 0.05, uProgress + 0.02, vUv.y);
        float frontDelta = (vUv.y - uProgress) * 18.0;
        float frontWave = exp(-(frontDelta * frontDelta));
        float crack = texture2D(uNoise, vec2(vUv.x * 2.5, vUv.y * 2.5 - uTime * 0.8)).a;

        vec3 col = uColorFill * (0.28 + fillMask * 0.45 + crack * 0.25) +
                   uColorRim * (border * 1.65 + frontWave * 1.45);
        col = clamp(col, vec3(0.0), vec3(4.5));
        float alpha = clamp((0.18 + fillMask * 0.25 + border * 0.85 + frontWave * 0.65) * edgeX * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createLightningArcMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: 0 },
      uColorOuter: { value: COL_SABOTAGE_GAS.clone() },
      uColorCore: { value: COL_ARC_WHITE.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uColorOuter;
      uniform vec3 uColorCore;
      varying vec2 vUv;
      void main() {
        if (uOpacity <= 0.002) discard;
        float across = clamp(1.0 - abs(vUv.y * 2.0 - 1.0), 0.0, 1.0);
        float core = pow(max(0.0001, across), 2.4);
        float endFade = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x));
        vec3 col = mix(uColorOuter * 1.5, uColorCore * 2.8, core);
        col = clamp(col, vec3(0.0), vec3(6.5));
        float alpha = clamp((across * 0.55 + core * 0.85) * endFade * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createGeyserConeMaterial(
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
      uColorOuter: { value: COL_SABOTAGE_GAS.clone() },
      uColorCore: { value: COL_ARC_WHITE.clone() },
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
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColorOuter;
      uniform vec3 uColorCore;
      varying vec2 vUv;
      void main() {
        if (uIntensity <= 0.003) discard;
        vec4 n = texture2D(uNoise, vec2(vUv.x * 2.4, vUv.y * 2.5 - uTime * 5.2));
        float axial = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float softDepth = smoothstep(0.0, 0.5, getSceneDepthDiff());
        float energy = clamp((n.b * 0.55 + n.g * 0.35 + (1.0 - vUv.y) * 0.45) * axial, 0.0, 1.0);
        vec3 col = mix(uColorOuter * 1.15, uColorCore * 2.1, smoothstep(0.45, 0.9, energy));
        col = clamp(col, vec3(0.0), vec3(5.0));
        float alpha = clamp(energy * softDepth * uIntensity * 0.85, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Combat, Blade, Titan & Sabotage VFX:
 *  - Custom GLSL curved twin-blade luminous cleave arcs + Blade Arts
 *  - Gold-Ring nape sever radial burst + SDF compass flash + arterial steam
 *  - Knife QTE crimson glint overhead arc + ash dust plume
 *  - Titan glowing nape weak-spot vapor
 *  - Anti-circle ground telegraphs (corridor, 70-deg wedge, jagged slam fault ring) & stomp shockwaves
 *  - Titan death towering scalding steam evaporation columns
 *  - Ahil sabotage 24fps stepped fractal electrical arcs + vertical high-pressure steam geyser
 *  - Training ring pass brass bursts
 */
export class CombatVfx {
  private readonly root: THREE.Group;
  private rng: () => number;
  private elapsed = 0;
  private qualityTier: QualityTier;

  // Curved twin-blade cleave arc pool (4 meshes)
  private readonly slashGeo: THREE.BufferGeometry;
  private readonly slashSlots: SlashSlot[] = [];
  private slashCursor = 0;

  // Tight overhead Knife QTE crimson glint arc (1 mesh)
  private readonly knifeArcGeo: THREE.BufferGeometry;
  private readonly knifeArcMat: THREE.ShaderMaterial;
  private readonly knifeArcMesh: THREE.Mesh;
  private knifeArcAge = 99;
  private readonly knifeArcDuration = 0.36;

  // Camera-facing SDF impact sigil pool (2 quads: Gold-Ring sever + Knife/Ring star flash)
  private readonly quadGeo: THREE.BufferGeometry;
  private readonly sigilSlots: SigilFlashSlot[] = [];
  private sigilCursor = 0;

  // Ground telegraph & shockwave pool (corridor, 70-deg wedge, 2x jagged slam/chime rings)
  private readonly corridorGeo: THREE.BufferGeometry;
  private readonly wedgeGeo: THREE.BufferGeometry;
  private readonly ringGeo: THREE.BufferGeometry;
  private readonly groundSlots: GroundFxSlot[] = [];

  // Ahil sabotage pressure valves (tracked up to 4 valves; rendered via 2 fractal lightning strips + 1 geyser cone)
  private readonly sabotageValves = new Map<string, SabotageValveState>();
  private readonly lightningMat: THREE.ShaderMaterial;
  private readonly lightningA: DynamicLightningStrip;
  private readonly lightningB: DynamicLightningStrip;
  private readonly geyserGeo: THREE.BufferGeometry;
  private readonly geyserMat: THREE.ShaderMaterial;
  private readonly geyserMesh: THREE.Mesh;

  // Titan death steam evaporation columns (up to 4 concurrent dissolving titans)
  private readonly deathColumns: DeathEvapColumn[] = [];
  private napeVaporAccum = 0;

  // Pooled Combat Vapor/Steam/Dust InstancedMesh
  private readonly maxVapors: number;
  private readonly vapors: VaporParticle[] = [];
  private vaporCursor = 0;
  private readonly vaporMesh: THREE.InstancedMesh;
  private readonly vaporMat: THREE.ShaderMaterial;
  private readonly vaporParamAttr: THREE.InstancedBufferAttribute;

  // Pooled Combat Sparks/Shards InstancedMesh
  private readonly maxSparks: number;
  private readonly sparks: CombatSpark[] = [];
  private sparkCursor = 0;
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly sparkParamAttr: THREE.InstancedBufferAttribute;

  // 1 Pooled Combat PointLight (Gold-Ring sever / Knife QTE / Sabotage zap — 0 at rest)
  private readonly combatLight: THREE.PointLight;
  private combatLightAge = 99;
  private combatLightPeak = 0;

  // Scratch math
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpPos2 = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpQuat2 = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  private activeDrawCalls = 0;

  constructor(
    parent: THREE.Group,
    atlas: VfxTextureAtlas,
    depthShared: DepthSharedUniforms | null,
    qualityTier: QualityTier = 'high',
    seed = 337901,
  ) {
    this.qualityTier = qualityTier;
    this.rng = createSeededRng(seed);

    this.root = new THREE.Group();
    this.root.name = 'Vfx_Combat';
    parent.add(this.root);

    this.maxVapors = qualityTier === 'high' ? 112 : 64;
    this.maxSparks = qualityTier === 'high' ? 128 : 72;

    // 1. Curved twin-blade luminous cleave arc pool
    this.slashGeo = createArcRibbonGeometry({
      radiusStart: 2.15,
      radiusEnd: 2.55,
      width: 1.05,
      arcAngle: Math.PI * 1.45,
      yArch: 0.25,
      bankAngle: 0.42,
      bankTwist: 0.35,
      segsU: 56,
      segsV: 4,
      widthTaper: 0.65,
    });
    for (let i = 0; i < 4; i += 1) {
      const mat = createEnergyRibbonMaterial(atlas.noise, {
        colorOuter: '#3d1418',
        colorMid: '#d8e4f0',
        colorHot: '#ffe28a',
        scrollSpeed: 3.4,
        hdrBoost: 2.5,
        additive: true,
      });
      const mesh = new THREE.Mesh(this.slashGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.slashSlots.push({
        active: false,
        age: 0,
        duration: 0.26,
        mesh,
        mat,
        spinRate: 4.5,
        baseScale: 1.0,
      });
    }

    // 2. Knife QTE tight overhead crimson glint arc
    this.knifeArcGeo = createArcRibbonGeometry({
      radiusStart: 0.85,
      radiusEnd: 1.15,
      width: 0.48,
      arcAngle: Math.PI * 1.15,
      yArch: 0.18,
      bankAngle: 0.65,
      segsU: 44,
      segsV: 3,
      widthTaper: 0.72,
    });
    this.knifeArcMat = createEnergyRibbonMaterial(atlas.noise, {
      colorOuter: '#161214',
      colorMid: '#dce6f0',
      colorHot: '#e03131',
      scrollSpeed: 4.2,
      hdrBoost: 2.55,
      additive: true,
    });
    this.knifeArcMesh = new THREE.Mesh(this.knifeArcGeo, this.knifeArcMat);
    this.knifeArcMesh.visible = false;
    this.knifeArcMesh.frustumCulled = false;
    this.root.add(this.knifeArcMesh);

    // 3. Camera-facing SDF Impact Sigils (Gold-Ring sever + Crimson Knife glint)
    this.quadGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 2; i += 1) {
      const mat = createSdfSigilMaterial({
        style: i === 0 ? 1 : 2,
        coreColor: '#fff8dc',
        primaryColor: i === 0 ? '#f4c44e' : '#e03131',
        secondaryColor: i === 0 ? '#ff9e3d' : '#dce6ee',
        spinDir: i === 0 ? 1.0 : -1.2,
      });
      const mesh = new THREE.Mesh(this.quadGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.sigilSlots.push({
        active: false,
        age: 0,
        duration: 0.42,
        mesh,
        mat,
        scaleStart: 0.8,
        scaleEnd: 4.2,
      });
    }

    // 4. Anti-circle ground telegraphs & radial stomp/chime rings
    this.corridorGeo = new THREE.PlaneGeometry(3.4, 14.0, 2, 6);
    this.corridorGeo.rotateX(-Math.PI / 2);
    this.corridorGeo.translate(0, 0.08, 7.0);

    this.wedgeGeo = createGroundWedgeGeometry(0.8, 1.0, (70 * Math.PI) / 180, 28, 6);
    this.ringGeo = createPolarRingGeometry(0.18, 1.0, 64, 10, 0.14);

    const corridorMat = createTelegraphSurfaceMaterial(atlas, '#8c2218', '#ff9e3d');
    const corridorMesh = new THREE.Mesh(this.corridorGeo, corridorMat);
    corridorMesh.visible = false;
    corridorMesh.frustumCulled = false;
    this.root.add(corridorMesh);
    this.groundSlots.push({
      active: false,
      kind: 'corridor',
      age: 0,
      duration: 1.0,
      maxScale: 1.0,
      mesh: corridorMesh,
      mat: corridorMat,
    });

    const wedgeMat = createTelegraphSurfaceMaterial(atlas, '#8c2218', '#ff5a1f');
    const wedgeMesh = new THREE.Mesh(this.wedgeGeo, wedgeMat);
    wedgeMesh.visible = false;
    wedgeMesh.frustumCulled = false;
    this.root.add(wedgeMesh);
    this.groundSlots.push({
      active: false,
      kind: 'wedge',
      age: 0,
      duration: 1.0,
      maxScale: 8.0,
      mesh: wedgeMesh,
      mat: wedgeMat,
    });

    for (let i = 0; i < 2; i += 1) {
      const slamMat = createGroundVortexMaterial(atlas.noise, {
        flowTex: atlas.flowmap,
        colorOuter: '#1c1614',
        colorMid: i === 0 ? '#e03131' : '#f4c44e',
        colorInner: i === 0 ? '#ff9e3d' : '#ffe28a',
        colorHot: '#fff4c4',
        swirlTwist: 0.45,
        spinSpeed: 0.65,
        radialSpeed: 1.4,
        serration: 0.28,
        hdrBoost: 2.1,
        additive: i === 1,
      });
      const slamMesh = new THREE.Mesh(this.ringGeo, slamMat);
      slamMesh.visible = false;
      slamMesh.frustumCulled = false;
      this.root.add(slamMesh);
      this.groundSlots.push({
        active: false,
        kind: i === 0 ? 'slam_ring' : 'chime_ring',
        age: 0,
        duration: 0.78,
        maxScale: 10.0,
        mesh: slamMesh,
        mat: slamMat,
      });
    }

    // 5. Ahil sabotage fractal electrical arcs + vertical high-pressure steam geyser
    this.lightningMat = createLightningArcMaterial();
    this.lightningA = createLightningStrip(18, this.lightningMat);
    this.lightningB = createLightningStrip(16, this.lightningMat);
    this.lightningA.mesh.visible = false;
    this.lightningB.mesh.visible = false;
    this.root.add(this.lightningA.mesh);
    this.root.add(this.lightningB.mesh);

    this.geyserGeo = createBlastConeGeometry(0.28, 1.9, 13.5, 22, 10, 0.75);
    this.geyserGeo.rotateX(-Math.PI / 2); // Orient straight UP along +Y!
    this.geyserMat = createGeyserConeMaterial(atlas, depthShared);
    this.geyserMesh = new THREE.Mesh(this.geyserGeo, this.geyserMat);
    this.geyserMesh.visible = false;
    this.geyserMesh.frustumCulled = false;
    this.root.add(this.geyserMesh);

    // 6. Death evaporation column slots
    for (let i = 0; i < 4; i += 1) {
      this.deathColumns.push({
        active: false,
        age: 0,
        duration: 3.2,
        pos: new THREE.Vector3(),
        scale: 1.0,
        spawnAccum: 0,
      });
    }

    // 7. Combat Steam/Vapor/Ash InstancedMesh
    const vaporGeo = this.quadGeo.clone();
    const vaporParams = new Float32Array(this.maxVapors * 4);
    this.vaporParamAttr = new THREE.InstancedBufferAttribute(vaporParams, 4);
    this.vaporParamAttr.setUsage(THREE.DynamicDrawUsage);
    vaporGeo.setAttribute('aParam', this.vaporParamAttr);

    this.vaporMat = createInstancedSoftSmokeMaterial(atlas.smokePuff, {
      depthShared,
      colorShadow: '#3a3432',
      colorLit: '#dce6ee',
      softRange: 1.05,
    });
    this.vaporMesh = new THREE.InstancedMesh(vaporGeo, this.vaporMat, this.maxVapors);
    this.vaporMesh.frustumCulled = false;
    this.vaporMesh.visible = false;
    for (let i = 0; i < this.maxVapors; i += 1) {
      this.vaporMesh.setMatrixAt(i, this.zeroMat);
      this.vaporMesh.setColorAt(i, COL_STEAM);
      this.vapors.push({
        active: false,
        age: 0,
        life: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        buoyancy: 3,
        drag: 1.2,
        scaleStart: 0.6,
        scaleEnd: 3.0,
        heat: 0,
        opacity: 0.7,
        rot: 0,
        rotSpeed: 0,
        color: COL_STEAM.clone(),
      });
    }
    this.vaporMesh.instanceMatrix.needsUpdate = true;
    if (this.vaporMesh.instanceColor) this.vaporMesh.instanceColor.needsUpdate = true;
    this.root.add(this.vaporMesh);

    // 8. Combat Sparks/Shards InstancedMesh
    const sparkGeo = this.quadGeo.clone();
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
      this.sparkMesh.setColorAt(i, COL_GOLD_SEVER);
      this.sparks.push({
        active: false,
        age: 0,
        life: 0.45,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        gravity: 14,
        size: 0.25,
        hdr: 2.5,
        stretched: true,
        color: COL_GOLD_SEVER.clone(),
      });
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    this.root.add(this.sparkMesh);

    // 9. Pooled Combat PointLight (3rd and final VFX PointLight in entire engine!)
    this.combatLight = new THREE.PointLight('#f4c44e', 0, 26, 2);
    this.combatLight.visible = false;
    this.root.add(this.combatLight);
  }

  public setDepthShared(depthShared: DepthSharedUniforms | null): void {
    bindDepthUniforms(this.vaporMat, depthShared);
    bindDepthUniforms(this.sparkMat, depthShared);
    bindDepthUniforms(this.geyserMat, depthShared);
  }

  public setQualityTier(tier: QualityTier): void {
    this.qualityTier = tier;
    if (tier === 'low') {
      this.combatLight.visible = false;
    }
  }

  public seed(n: number): void {
    this.rng = createSeededRng(n ^ 0x4bc819);
  }

  /**
   * Curved twin-blade luminous cleave arcs (standard steel X-cleave or Blade Art variants).
   */
  public triggerSlash(origin: Vec3, dir: Vec3, speed = 24, isSpell?: SpellCutId): void {
    this.tmpDir.set(dir.x, dir.y, dir.z);
    if (this.tmpDir.lengthSq() < 1e-6) this.tmpDir.set(0, 0, 1);
    else this.tmpDir.normalize();

    const speedScale = 0.9 + clamp01(speed / 55) * 0.65;
    const pairCount = isSpell ? 2 : 2; // Twin-blade crossed crescent cleave!

    for (let k = 0; k < pairCount; k += 1) {
      const slot = this.slashSlots[this.slashCursor];
      this.slashCursor = (this.slashCursor + 1) % this.slashSlots.length;

      slot.active = true;
      slot.age = 0;
      slot.duration = isSpell ? 0.34 : 0.24;
      slot.baseScale = speedScale * (isSpell ? 1.38 : 1.0);
      slot.spinRate = k === 0 ? 4.8 : -4.8;

      // Orient arc toward attack direction with dramatic twin-blade cross bank
      const yaw = Math.atan2(this.tmpDir.x, this.tmpDir.z);
      const pitch = -Math.asin(Math.max(-0.95, Math.min(0.95, this.tmpDir.y)));
      const roll = k === 0 ? 0.38 : -0.44;
      slot.mesh.position.set(
        origin.x + this.tmpDir.x * 0.55,
        origin.y + this.tmpDir.y * 0.55,
        origin.z + this.tmpDir.z * 0.55,
      );
      slot.mesh.rotation.set(pitch, yaw - Math.PI * 0.65 + k * 0.35, roll);
      slot.mesh.scale.setScalar(slot.baseScale);
      slot.mesh.visible = true;

      // Palette per Blade Art (grounded dark-industrial, zero neon!)
      const u = slot.mat.uniforms;
      if (isSpell === 'crimson_arc') {
        (u.uColorOuter.value as THREE.Color).copy(COL_IRON_CRIMSON);
        (u.uColorMid.value as THREE.Color).copy(COL_CRIMSON_DEFIANCE);
        (u.uColorHot.value as THREE.Color).copy(COL_WARM_AMBER);
        u.uHdrBoost.value = 2.6;
      } else if (isSpell === 'ash_blink') {
        (u.uColorOuter.value as THREE.Color).set('#24140e');
        (u.uColorMid.value as THREE.Color).copy(COL_CANNON_FIRE);
        (u.uColorHot.value as THREE.Color).copy(COL_GOLD_EDGE);
        u.uHdrBoost.value = 2.65;
      } else if (isSpell === 'rift_spiral') {
        (u.uColorOuter.value as THREE.Color).set('#263240');
        (u.uColorMid.value as THREE.Color).copy(COL_STEEL);
        (u.uColorHot.value as THREE.Color).copy(COL_GOLD_SEVER);
        u.uHdrBoost.value = 2.55;
      } else {
        (u.uColorOuter.value as THREE.Color).copy(COL_IRON_CRIMSON);
        (u.uColorMid.value as THREE.Color).copy(COL_BRIGHT_STEEL);
        (u.uColorHot.value as THREE.Color).copy(COL_GOLD_EDGE);
        u.uHdrBoost.value = 2.35;
      }
      u.uDissolve.value = 0;
      u.uHeadProgress.value = 0.05;
      u.uOpacity.value = 1;
    }

    // Crisp steel cleave micro-sparks
    const sparkCount = isSpell ? 16 : 8;
    for (let i = 0; i < sparkCount; i += 1) {
      this.spawnSpark(
        origin.x + this.tmpDir.x * 1.1 + rngRange(this.rng, -0.7, 0.7),
        origin.y + rngRange(this.rng, -0.4, 0.6),
        origin.z + this.tmpDir.z * 1.1 + rngRange(this.rng, -0.7, 0.7),
        this.tmpDir.x * rngRange(this.rng, 6, 16) + rngRange(this.rng, -5, 5),
        rngRange(this.rng, -2, 6),
        this.tmpDir.z * rngRange(this.rng, 6, 16) + rngRange(this.rng, -5, 5),
        rngRange(this.rng, 0.18, 0.38),
        0.22,
        10,
        2.3,
        true,
        isSpell === 'crimson_arc' ? COL_CRIMSON_FLARE : COL_BRIGHT_STEEL,
      );
    }
  }

  /**
   * Combat hit & Gold-Ring nape sever radial burst + flash + arterial scalding steam.
   */
  public triggerHit(
    position: Vec3,
    normal: Vec3,
    tier: 'normal' | 'crit' | 'devastating',
    isNape: boolean,
  ): void {
    const isGoldSever = isNape && (tier === 'devastating' || tier === 'crit');

    // 1. Directional steel/gold spark burst
    const count = isGoldSever ? (this.qualityTier === 'high' ? 42 : 24) : tier === 'crit' ? 22 : 12;
    for (let i = 0; i < count; i += 1) {
      const ang = rngRange(this.rng, 0, Math.PI * 2);
      const radSpd = rngRange(this.rng, 5, isGoldSever ? 26 : 15);
      const vx = normal.x * radSpd * 0.5 + Math.cos(ang) * radSpd;
      const vy = normal.y * radSpd * 0.4 + rngRange(this.rng, 1.5, isGoldSever ? 14 : 7);
      const vz = normal.z * radSpd * 0.5 + Math.sin(ang) * radSpd;
      const col = isGoldSever
        ? i % 3 === 0
          ? COL_GOLD_EDGE
          : i % 3 === 1
            ? COL_GOLD_SEVER
            : COL_CRIMSON_FLARE
        : i % 2 === 0
          ? COL_BRIGHT_STEEL
          : COL_WARM_AMBER;
      this.spawnSpark(
        position.x,
        position.y,
        position.z,
        vx,
        vy,
        vz,
        rngRange(this.rng, 0.28, isGoldSever ? 0.72 : 0.44),
        rngRange(this.rng, 0.22, isGoldSever ? 0.52 : 0.34),
        14,
        isGoldSever ? 3.1 : 2.3,
        true,
        col,
      );
    }

    // 2. Gold-Ring Nape Sever SDF flash sigil + arterial crimson/scalding steam spray
    if (isGoldSever || isNape) {
      this.spawnSigilFlash(
        position,
        1,
        COL_GOLD_EDGE,
        COL_GOLD_SEVER,
        COL_CRIMSON_FLARE,
        0.9,
        isGoldSever ? 5.2 : 3.2,
        isGoldSever ? 0.45 : 0.32,
      );
      this.flashCombatLight(position, COL_GOLD_SEVER, isGoldSever ? 32 : 18);

      const steamCount = isGoldSever ? 14 : 7;
      for (let i = 0; i < steamCount; i += 1) {
        const ang = rngRange(this.rng, 0, Math.PI * 2);
        this.spawnVapor(
          position.x,
          position.y,
          position.z,
          normal.x * 5 + Math.cos(ang) * rngRange(this.rng, 2, 7),
          rngRange(this.rng, 2.5, 8.5),
          normal.z * 5 + Math.sin(ang) * rngRange(this.rng, 2, 7),
          rngRange(this.rng, 0.75, 1.45),
          0.7,
          rngRange(this.rng, 2.8, 4.8),
          i < 4 ? 0.55 : 0.0,
          0.74,
          i % 3 === 0 ? COL_CRIMSON_DEFIANCE : COL_STEAM,
        );
      }
    }
  }

  /**
   * Scene 1B Knife Defiance QTE: tight overhead crimson-steel dagger glint arc + ash dust plume.
   */
  public triggerKnifeQteStrike(position: Vec3, dir: Vec3 = { x: 0, y: 0, z: 1 }): void {
    this.knifeArcAge = 0;
    const yaw = Math.atan2(dir.x, dir.z);
    this.knifeArcMesh.position.set(position.x, position.y + 1.15, position.z);
    this.knifeArcMesh.rotation.set(0.35, yaw - Math.PI * 0.45, 0.88);
    this.knifeArcMesh.scale.setScalar(1.25);
    this.knifeArcMesh.visible = true;

    this.spawnSigilFlash(
      { x: position.x, y: position.y + 1.15, z: position.z },
      2,
      '#fff4e0',
      COL_CRIMSON_DEFIANCE,
      COL_BRIGHT_STEEL,
      0.5,
      3.6,
      0.38,
    );
    this.flashCombatLight({ x: position.x, y: position.y + 1.2, z: position.z }, COL_CRIMSON_FLARE, 26);

    // Crimson defiance spark glint + radial ash dust plume
    for (let i = 0; i < 26; i += 1) {
      const ang = rngRange(this.rng, 0, Math.PI * 2);
      const spd = rngRange(this.rng, 4, 14);
      this.spawnSpark(
        position.x,
        position.y + 1.1,
        position.z,
        Math.cos(ang) * spd,
        rngRange(this.rng, 1.0, 8.5),
        Math.sin(ang) * spd,
        rngRange(this.rng, 0.28, 0.62),
        0.28,
        12,
        2.8,
        true,
        i % 2 === 0 ? COL_CRIMSON_FLARE : COL_BRIGHT_STEEL,
      );
    }
    for (let i = 0; i < 10; i += 1) {
      const ang = (i / 10) * Math.PI * 2;
      this.spawnVapor(
        position.x + Math.cos(ang) * 0.4,
        position.y + 0.2,
        position.z + Math.sin(ang) * 0.4,
        Math.cos(ang) * 4.5,
        rngRange(this.rng, 0.8, 2.4),
        Math.sin(ang) * 4.5,
        1.1,
        0.7,
        2.9,
        0.0,
        0.66,
        COL_ASH,
      );
    }
  }

  /**
   * Crisp metallic glint on blade reload or knife concealment.
   */
  public triggerSteelGlint(position: Vec3): void {
    this.spawnSigilFlash(position, 2, '#ffffff', COL_BRIGHT_STEEL, COL_STEEL, 0.25, 1.35, 0.26);
    for (let i = 0; i < 8; i += 1) {
      this.spawnSpark(
        position.x,
        position.y,
        position.z,
        rngRange(this.rng, -3.5, 3.5),
        rngRange(this.rng, 1.0, 4.5),
        rngRange(this.rng, -3.5, 3.5),
        0.26,
        0.16,
        10,
        2.2,
        false,
        COL_BRIGHT_STEEL,
      );
    }
  }

  /**
   * Player hurt impact feedback burst.
   */
  public triggerPlayerHurt(position: Vec3): void {
    for (let i = 0; i < 16; i += 1) {
      const ang = rngRange(this.rng, 0, Math.PI * 2);
      this.spawnSpark(
        position.x,
        position.y + 1.0,
        position.z,
        Math.cos(ang) * rngRange(this.rng, 3, 10),
        rngRange(this.rng, 1, 6),
        Math.sin(ang) * rngRange(this.rng, 3, 10),
        0.35,
        0.24,
        12,
        2.4,
        true,
        COL_CRIMSON_DEFIANCE,
      );
    }
  }

  /**
   * Anti-circle Titan attack telegraphs:
   *  - lunge -> linear corridor
   *  - sweep -> 70-deg ground wedge
   *  - slam / grab -> jagged fault-line ring
   */
  public triggerTitanTelegraph(
    position: Vec3,
    radius: number,
    attackType: 'lunge' | 'sweep' | 'slam' | 'grab',
    durationSec: number,
    yaw = 0,
  ): void {
    if (attackType === 'lunge') {
      const slot = this.groundSlots[0];
      slot.active = true;
      slot.age = 0;
      slot.duration = Math.max(0.35, durationSec);
      slot.maxScale = Math.max(1.0, radius / 6.0);
      slot.mesh.position.set(position.x, Math.max(0.08, position.y + 0.08), position.z);
      slot.mesh.rotation.set(0, yaw, 0);
      slot.mesh.scale.set(slot.maxScale, 1, slot.maxScale);
      slot.mesh.visible = true;
    } else if (attackType === 'sweep') {
      const slot = this.groundSlots[1];
      slot.active = true;
      slot.age = 0;
      slot.duration = Math.max(0.35, durationSec);
      slot.maxScale = Math.max(4.5, radius);
      slot.mesh.position.set(position.x, Math.max(0.08, position.y + 0.08), position.z);
      slot.mesh.rotation.set(0, yaw, 0);
      slot.mesh.scale.set(slot.maxScale, 1, slot.maxScale);
      slot.mesh.visible = true;
    } else {
      const slot = this.groundSlots[2];
      slot.active = true;
      slot.age = 0;
      slot.duration = Math.max(0.4, durationSec);
      slot.maxScale = Math.max(4.0, radius);
      slot.mesh.position.set(position.x, Math.max(0.08, position.y + 0.1), position.z);
      slot.mesh.scale.setScalar(slot.maxScale);
      slot.mesh.visible = true;
    }
  }

  /**
   * Titan stomp radial jagged shockwave ring + erupting ground dust crown.
   */
  public triggerTitanSlam(position: Vec3, radius: number): void {
    const slot = this.groundSlots[2];
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.78;
    slot.maxScale = Math.max(6.0, radius * 1.35);
    slot.mesh.position.set(position.x, Math.max(0.1, position.y + 0.12), position.z);
    slot.mesh.scale.setScalar(0.8);
    slot.mesh.visible = true;

    const ringCount = this.qualityTier === 'high' ? 16 : 9;
    for (let i = 0; i < ringCount; i += 1) {
      const ang = (i / ringCount) * Math.PI * 2 + rngRange(this.rng, -0.15, 0.15);
      const spd = rngRange(this.rng, 6, 14);
      this.spawnVapor(
        position.x + Math.cos(ang) * 1.2,
        position.y + 0.3,
        position.z + Math.sin(ang) * 1.2,
        Math.cos(ang) * spd,
        rngRange(this.rng, 1.8, 5.2),
        Math.sin(ang) * spd,
        rngRange(this.rng, 0.85, 1.55),
        0.9,
        rngRange(this.rng, 3.2, 5.4),
        i % 4 === 0 ? 0.45 : 0.0,
        0.74,
        COL_ASH,
      );
    }

    for (let i = 0; i < 20; i += 1) {
      const ang = rngRange(this.rng, 0, Math.PI * 2);
      this.spawnSpark(
        position.x + Math.cos(ang) * 1.5,
        position.y + 0.25,
        position.z + Math.sin(ang) * 1.5,
        Math.cos(ang) * rngRange(this.rng, 5, 16),
        rngRange(this.rng, 5, 14),
        Math.sin(ang) * rngRange(this.rng, 5, 16),
        rngRange(this.rng, 0.4, 0.85),
        0.34,
        18,
        2.5,
        true,
        i % 2 === 0 ? COL_WARM_AMBER : COL_CANNON_FIRE,
      );
    }
  }

  /**
   * Titan death towering scalding steam evaporation column (dissolving titan body into vapor).
   */
  public triggerKill(position: Vec3, archetype: TitanArchetype, isBoss: boolean): void {
    const scale = isBoss || archetype === 'titan_colossus' ? 2.1 : archetype === 'timber_dummy' ? 0.65 : 1.15;

    let colSlot = this.deathColumns[0];
    for (let i = 0; i < this.deathColumns.length; i += 1) {
      if (!this.deathColumns[i].active) {
        colSlot = this.deathColumns[i];
        break;
      }
    }
    colSlot.active = true;
    colSlot.age = 0;
    colSlot.duration = isBoss ? 4.2 : 2.6;
    colSlot.pos.set(position.x, position.y, position.z);
    colSlot.scale = scale;
    colSlot.spawnAccum = 0;

    // Immediate scalding evaporation burst
    const burstCount = this.qualityTier === 'high' ? 16 : 9;
    for (let i = 0; i < burstCount; i += 1) {
      const ang = rngRange(this.rng, 0, Math.PI * 2);
      const rad = rngRange(this.rng, 0.3, 2.2) * scale;
      this.spawnVapor(
        position.x + Math.cos(ang) * rad,
        position.y + rngRange(this.rng, 0.5, 4.5) * scale,
        position.z + Math.sin(ang) * rad,
        Math.cos(ang) * rngRange(this.rng, 1.5, 4.5),
        rngRange(this.rng, 5.5, 11.5) * scale,
        Math.sin(ang) * rngRange(this.rng, 1.5, 4.5),
        rngRange(this.rng, 1.3, 2.4),
        1.2 * scale,
        4.8 * scale,
        i < 5 && archetype !== 'timber_dummy' ? 0.55 : 0.0,
        0.78,
        archetype === 'timber_dummy' ? COL_ASH : COL_STEAM,
      );
    }
  }

  /**
   * Ahil sabotage pressure valves: armed warning -> erupting fractal electrical arcs & vertical steam geyser -> destroyed.
   */
  public triggerSabotageTrap(
    position: Vec3,
    valveId: string,
    state: 'armed' | 'erupting' | 'destroyed',
  ): void {
    if (state === 'destroyed') {
      this.sabotageValves.delete(valveId);
      // Blowout spark & steam dissipation
      this.flashCombatLight(position, COL_SABOTAGE_GAS, 24);
      for (let i = 0; i < 20; i += 1) {
        const ang = rngRange(this.rng, 0, Math.PI * 2);
        this.spawnSpark(
          position.x,
          position.y + 0.8,
          position.z,
          Math.cos(ang) * rngRange(this.rng, 4, 14),
          rngRange(this.rng, 4, 12),
          Math.sin(ang) * rngRange(this.rng, 4, 14),
          0.55,
          0.3,
          14,
          2.6,
          true,
          i % 2 === 0 ? COL_ARC_WHITE : COL_WARM_AMBER,
        );
      }
      for (let i = 0; i < 10; i += 1) {
        this.spawnVapor(
          position.x,
          position.y + 0.8,
          position.z,
          rngRange(this.rng, -3, 3),
          rngRange(this.rng, 3, 9),
          rngRange(this.rng, -3, 3),
          1.1,
          0.9,
          3.5,
          0,
          0.7,
          COL_STEAM,
        );
      }
      return;
    }

    const existing = this.sabotageValves.get(valveId);
    if (existing) {
      existing.position.set(position.x, position.y, position.z);
      existing.state = state;
      existing.age = 0;
    } else {
      this.sabotageValves.set(valveId, {
        valveId,
        position: new THREE.Vector3(position.x, position.y, position.z),
        state,
        age: 0,
        sparkAccum: 0,
        steamAccum: 0,
      });
    }

    if (state === 'erupting') {
      this.flashCombatLight(position, COL_WARM_AMBER, 28);
    }
  }

  /**
   * Training yard aerial flight ring pass celebratory brass-gold burst.
   */
  public triggerRingPass(position: Vec3): void {
    const slot = this.groundSlots[3];
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.62;
    slot.maxScale = 5.4;
    slot.mesh.position.set(position.x, position.y, position.z);
    slot.mesh.scale.setScalar(0.8);
    slot.mesh.visible = true;

    this.spawnSigilFlash(position, 1, '#fff8dc', COL_GOLD_SEVER, COL_WARM_AMBER, 0.8, 3.8, 0.36);

    for (let i = 0; i < 24; i += 1) {
      const ang = (i / 24) * Math.PI * 2;
      const spd = rngRange(this.rng, 6, 14);
      this.spawnSpark(
        position.x + Math.cos(ang) * 1.4,
        position.y + Math.sin(ang) * 1.4,
        position.z,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        rngRange(this.rng, -5, 5),
        rngRange(this.rng, 0.35, 0.65),
        0.28,
        5,
        2.6,
        true,
        i % 2 === 0 ? COL_GOLD_EDGE : COL_WARM_AMBER,
      );
    }
  }

  private spawnSigilFlash(
    position: Vec3,
    style: number,
    coreColor: THREE.ColorRepresentation,
    primaryColor: THREE.ColorRepresentation,
    secondaryColor: THREE.ColorRepresentation,
    scaleStart: number,
    scaleEnd: number,
    duration: number,
  ): void {
    const slot = this.sigilSlots[this.sigilCursor];
    this.sigilCursor = (this.sigilCursor + 1) % this.sigilSlots.length;
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.scaleStart = scaleStart;
    slot.scaleEnd = scaleEnd;
    slot.mesh.position.set(position.x, position.y, position.z);
    slot.mesh.scale.setScalar(scaleStart);
    slot.mesh.visible = true;
    slot.mat.uniforms.uStyle.value = style;
    (slot.mat.uniforms.uCoreColor.value as THREE.Color).set(coreColor);
    (slot.mat.uniforms.uPrimaryColor.value as THREE.Color).set(primaryColor);
    (slot.mat.uniforms.uSecondaryColor.value as THREE.Color).set(secondaryColor);
    slot.mat.uniforms.uIntensity.value = 1.6;
  }

  private flashCombatLight(position: Vec3, color: THREE.Color, peakIntensity: number): void {
    if (this.qualityTier === 'low') return;
    this.combatLight.position.set(position.x, position.y, position.z);
    this.combatLight.color.copy(color);
    this.combatLight.intensity = peakIntensity;
    this.combatLight.visible = true;
    this.combatLightAge = 0;
    this.combatLightPeak = peakIntensity;
  }

  private spawnVapor(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    scaleStart: number,
    scaleEnd: number,
    heat: number,
    opacity: number,
    color: THREE.Color,
  ): void {
    const p = this.vapors[this.vaporCursor];
    this.vaporCursor = (this.vaporCursor + 1) % this.maxVapors;
    p.active = true;
    p.age = 0;
    p.life = life;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.buoyancy = 3.2;
    p.drag = 1.4;
    p.scaleStart = scaleStart;
    p.scaleEnd = scaleEnd;
    p.heat = heat;
    p.opacity = opacity;
    p.rot = rngRange(this.rng, 0, Math.PI * 2);
    p.rotSpeed = rngRange(this.rng, -1.5, 1.5);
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
    stretched: boolean,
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
    s.stretched = stretched;
    s.color.copy(color);
  }

  public update(
    dt: number,
    camera: THREE.Camera,
    titanNapes?: readonly CombatTitanNapeInput[],
  ): void {
    this.elapsed += dt;
    let drawCalls = 0;

    // 1. Twin-blade cleave arcs
    for (let i = 0; i < this.slashSlots.length; i += 1) {
      const s = this.slashSlots[i];
      if (!s.active) continue;
      s.age += dt;
      const t = clamp01(s.age / s.duration);
      const head = easeOutExpo(clamp01(s.age / (s.duration * 0.34)));
      s.mesh.rotateY(s.spinRate * dt);
      const sc = s.baseScale * lerp(0.88, 1.18, easeOutCubic(t));
      s.mesh.scale.setScalar(sc);
      s.mat.uniforms.uTime.value = this.elapsed;
      s.mat.uniforms.uHeadProgress.value = head;
      s.mat.uniforms.uDissolve.value = clamp01((t - 0.25) / 0.75) * 0.96;
      s.mat.uniforms.uOpacity.value = 1.0 - clamp01((t - 0.45) / 0.55);
      drawCalls += 1;

      if (s.age >= s.duration) {
        s.active = false;
        s.mesh.visible = false;
      }
    }

    // 2. Knife QTE crimson glint arc
    if (this.knifeArcMesh.visible) {
      this.knifeArcAge += dt;
      const t = clamp01(this.knifeArcAge / this.knifeArcDuration);
      this.knifeArcMesh.rotateY(6.2 * dt);
      this.knifeArcMat.uniforms.uTime.value = this.elapsed;
      this.knifeArcMat.uniforms.uHeadProgress.value = easeOutExpo(clamp01(t / 0.32));
      this.knifeArcMat.uniforms.uDissolve.value = clamp01((t - 0.28) / 0.72) * 0.95;
      this.knifeArcMat.uniforms.uOpacity.value = 1.0 - t * t;
      drawCalls += 1;
      if (this.knifeArcAge >= this.knifeArcDuration) {
        this.knifeArcMesh.visible = false;
      }
    }

    // 3. Billboarded SDF impact sigils
    for (let i = 0; i < this.sigilSlots.length; i += 1) {
      const s = this.sigilSlots[i];
      if (!s.active) continue;
      s.age += dt;
      const t = clamp01(s.age / s.duration);
      s.mesh.quaternion.copy(camera.quaternion);
      s.mesh.scale.setScalar(lerp(s.scaleStart, s.scaleEnd, easeOutExpo(t)));
      s.mat.uniforms.uTime.value = this.elapsed;
      s.mat.uniforms.uIntensity.value = (1.0 - t * t) * 1.75;
      drawCalls += 1;
      if (s.age >= s.duration) {
        s.active = false;
        s.mesh.visible = false;
      }
    }

    // 4. Anti-circle telegraphs & radial stomp/chime rings
    for (let i = 0; i < this.groundSlots.length; i += 1) {
      const g = this.groundSlots[i];
      if (!g.active) continue;
      g.age += dt;
      const t = clamp01(g.age / g.duration);
      g.mat.uniforms.uTime.value = this.elapsed;
      if (g.kind === 'corridor' || g.kind === 'wedge') {
        g.mat.uniforms.uProgress.value = t;
        g.mat.uniforms.uOpacity.value = Math.sin(clamp01(t / 0.12) * Math.PI * 0.5) * (1.0 - clamp01((t - 0.85) / 0.15));
      } else {
        const r = lerp(0.8, g.maxScale, easeOutExpo(t));
        g.mesh.scale.set(r, lerp(0.8, 1.8, t), r);
        g.mat.uniforms.uOpacity.value = (1.0 - t * t) * 0.95;
        g.mat.uniforms.uDissolve.value = clamp01((t - 0.18) / 0.82) * 0.94;
      }
      drawCalls += 1;
      if (g.age >= g.duration) {
        g.active = false;
        g.mesh.visible = false;
      }
    }

    // 5. Titan glowing nape weak-spot vapor wisps & embers
    if (titanNapes && titanNapes.length > 0) {
      this.napeVaporAccum += dt;
      const interval = this.qualityTier === 'high' ? 0.09 : 0.16;
      if (this.napeVaporAccum >= interval) {
        this.napeVaporAccum = 0;
        for (let i = 0; i < titanNapes.length; i += 1) {
          const nape = titanNapes[i];
          const inten = nape.intensity ?? 1.0;
          if (inten <= 0.05) continue;
          const sc = nape.isBoss ? 1.55 : 0.95;
          this.spawnVapor(
            nape.position.x + rngRange(this.rng, -0.45, 0.45) * sc,
            nape.position.y + rngRange(this.rng, -0.2, 0.4) * sc,
            nape.position.z + rngRange(this.rng, -0.45, 0.45) * sc,
            rngRange(this.rng, -0.6, 0.6),
            rngRange(this.rng, 2.2, 4.4) * sc,
            rngRange(this.rng, -0.6, 0.6),
            0.78,
            0.55 * sc,
            1.9 * sc,
            nape.exposed !== false ? 0.62 * inten : 0.2,
            0.48 * inten,
            COL_STEAM,
          );
          if (nape.exposed !== false && this.rng() < 0.65) {
            this.spawnSpark(
              nape.position.x + rngRange(this.rng, -0.35, 0.35),
              nape.position.y + rngRange(this.rng, -0.2, 0.3),
              nape.position.z + rngRange(this.rng, -0.35, 0.35),
              rngRange(this.rng, -1.2, 1.2),
              rngRange(this.rng, 2.4, 5.2),
              rngRange(this.rng, -1.2, 1.2),
              0.52,
              0.24 * sc,
              -2.5,
              2.5,
              false,
              nape.isBoss ? COL_CANNON_FIRE : COL_WARM_AMBER,
            );
          }
        }
      }
    }

    // 6. Titan death towering steam evaporation columns
    for (let i = 0; i < this.deathColumns.length; i += 1) {
      const col = this.deathColumns[i];
      if (!col.active) continue;
      col.age += dt;
      col.spawnAccum += dt;
      const t = clamp01(col.age / col.duration);
      const spawnStep = this.qualityTier === 'high' ? 0.06 : 0.11;
      if (col.spawnAccum >= spawnStep && t < 0.85) {
        col.spawnAccum = 0;
        const ang = rngRange(this.rng, 0, Math.PI * 2);
        const rad = rngRange(this.rng, 0.2, 2.4) * col.scale * (1.0 - t * 0.4);
        this.spawnVapor(
          col.pos.x + Math.cos(ang) * rad,
          col.pos.y + rngRange(this.rng, 0.4, 3.2) * col.scale,
          col.pos.z + Math.sin(ang) * rad,
          Math.cos(ang) * 1.1,
          rngRange(this.rng, 6.0, 12.0) * col.scale,
          Math.sin(ang) * 1.1,
          rngRange(this.rng, 1.2, 2.1),
          1.1 * col.scale,
          4.4 * col.scale,
          (1.0 - t) * 0.35,
          0.66 * (1.0 - t * 0.6),
          COL_STEAM,
        );
      }
      if (col.age >= col.duration) {
        col.active = false;
      }
    }

    // 7. Ahil sabotage pressure valves (24fps stepped fractal electrical arcs + vertical gas geyser)
    let eruptingValve: SabotageValveState | null = null;
    for (const v of this.sabotageValves.values()) {
      v.age += dt;
      v.sparkAccum += dt;
      v.steamAccum += dt;
      if (v.state === 'erupting') {
        if (!eruptingValve) eruptingValve = v;
        if (v.sparkAccum >= 0.055) {
          v.sparkAccum = 0;
          const ang = rngRange(this.rng, 0, Math.PI * 2);
          this.spawnSpark(
            v.position.x + Math.cos(ang) * 0.3,
            v.position.y + 0.6,
            v.position.z + Math.sin(ang) * 0.3,
            Math.cos(ang) * rngRange(this.rng, 3, 9),
            rngRange(this.rng, 5, 14),
            Math.sin(ang) * rngRange(this.rng, 3, 9),
            0.35,
            0.24,
            16,
            2.7,
            true,
            this.rng() < 0.5 ? COL_ARC_WHITE : COL_WARM_AMBER,
          );
        }
        if (v.steamAccum >= 0.05) {
          v.steamAccum = 0;
          this.spawnVapor(
            v.position.x + rngRange(this.rng, -0.35, 0.35),
            v.position.y + 0.5,
            v.position.z + rngRange(this.rng, -0.35, 0.35),
            rngRange(this.rng, -1.2, 1.2),
            rngRange(this.rng, 11, 18),
            rngRange(this.rng, -1.2, 1.2),
            0.78,
            0.7,
            3.1,
            0,
            0.58,
            COL_SABOTAGE_GAS,
          );
        }
      } else if (v.sparkAccum >= 0.22) {
        // Armed warning strobe spark & pressure hiss
        v.sparkAccum = 0;
        this.spawnSpark(
          v.position.x,
          v.position.y + 0.7,
          v.position.z,
          rngRange(this.rng, -2.5, 2.5),
          rngRange(this.rng, 2.0, 5.5),
          rngRange(this.rng, -2.5, 2.5),
          0.32,
          0.26,
          10,
          2.6,
          false,
          COL_WARM_AMBER,
        );
      }
    }

    if (eruptingValve) {
      const stepFrame = Math.floor(this.elapsed * 24);
      this.tmpPos.copy(eruptingValve.position).add(this.tmpPos2.set(0, 0.35, 0));
      this.tmpPos2
        .copy(eruptingValve.position)
        .set(
          eruptingValve.position.x + Math.cos(stepFrame * 1.7) * 1.45,
          eruptingValve.position.y + 3.6 + Math.sin(stepFrame * 2.3) * 1.1,
          eruptingValve.position.z + Math.sin(stepFrame * 1.7) * 1.45,
        );
      this.lightningMat.uniforms.uOpacity.value = 0.92;
      this.lightningA.update(this.tmpPos, this.tmpPos2, {
        cameraPos: camera.position,
        seed: stepFrame * 31 + 7,
        jitter: 0.42,
        widthStart: 0.14,
        widthEnd: 0.04,
      });

      this.tmpPos2.set(
        eruptingValve.position.x - Math.sin(stepFrame * 1.9) * 1.3,
        eruptingValve.position.y + 2.4,
        eruptingValve.position.z + Math.cos(stepFrame * 1.3) * 1.3,
      );
      this.lightningB.update(this.tmpPos, this.tmpPos2, {
        cameraPos: camera.position,
        seed: stepFrame * 47 + 19,
        jitter: 0.36,
        widthStart: 0.11,
        widthEnd: 0.03,
      });

      this.geyserMesh.position.copy(eruptingValve.position);
      this.geyserMat.uniforms.uTime.value = this.elapsed;
      this.geyserMat.uniforms.uIntensity.value = 0.95;
      this.geyserMesh.visible = true;
      drawCalls += 3;
    } else {
      this.lightningA.mesh.visible = false;
      this.lightningB.mesh.visible = false;
      this.geyserMesh.visible = false;
    }

    // 8. Update Combat Vapor InstancedMesh
    let activeVapors = 0;
    const vArr = this.vaporParamAttr.array as Float32Array;
    for (let i = 0; i < this.maxVapors; i += 1) {
      const p = this.vapors[i];
      if (!p.active) {
        vArr[i * 4 + 0] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        vArr[i * 4 + 0] = 0;
        this.vaporMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }
      const t = p.age / p.life;
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.vel.y += p.buoyancy * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.rot += p.rotSpeed * dt;

      const scale = lerp(p.scaleStart, p.scaleEnd, easeOutCubic(t));
      const opacity = p.opacity * clamp01(t / 0.12) * (1.0 - clamp01((t - 0.32) / 0.68));
      const dissolve = clamp01((t - 0.24) / 0.76) * 0.88;
      const heat = p.heat * (1.0 - t);

      this.tmpScale.set(scale, scale, scale);
      this.tmpQuat.identity();
      this.tmpMat.compose(p.pos, this.tmpQuat, this.tmpScale);
      this.vaporMesh.setMatrixAt(i, this.tmpMat);
      this.vaporMesh.setColorAt(i, p.color);

      const off = i * 4;
      vArr[off + 0] = opacity;
      vArr[off + 1] = dissolve;
      vArr[off + 2] = heat;
      vArr[off + 3] = p.rot;
      activeVapors += 1;
    }
    this.vaporMesh.visible = activeVapors > 0;
    if (activeVapors > 0) {
      this.vaporMesh.instanceMatrix.needsUpdate = true;
      if (this.vaporMesh.instanceColor) this.vaporMesh.instanceColor.needsUpdate = true;
      this.vaporParamAttr.needsUpdate = true;
      drawCalls += 1;
    }

    // 9. Update Combat Sparks InstancedMesh
    let activeSparks = 0;
    const sArr = this.sparkParamAttr.array as Float32Array;
    for (let i = 0; i < this.maxSparks; i += 1) {
      const s = this.sparks[i];
      if (!s.active) {
        sArr[i * 4 + 0] = 0;
        continue;
      }
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        sArr[i * 4 + 0] = 0;
        this.sparkMesh.setMatrixAt(i, this.zeroMat);
        continue;
      }
      const t = s.age / s.life;
      s.vel.y -= s.gravity * dt;
      s.vel.multiplyScalar(Math.exp(-0.9 * dt));
      s.pos.addScaledVector(s.vel, dt);

      const spd = s.vel.length();
      if (s.stretched && spd > 1.5) {
        this.tmpDir.copy(s.vel).divideScalar(spd);
        this.tmpQuat.setFromUnitVectors(this.yAxis, this.tmpDir);
        this.tmpScale.set(s.size * 0.44, Math.min(2.6, s.size * (1.1 + spd * 0.14)), s.size * 0.44);
      } else {
        this.tmpQuat.identity();
        const sz = s.size * (1.0 - t * 0.35);
        this.tmpScale.set(sz, sz, sz);
      }
      this.tmpMat.compose(s.pos, this.tmpQuat, this.tmpScale);
      this.sparkMesh.setMatrixAt(i, this.tmpMat);
      this.sparkMesh.setColorAt(i, s.color);

      const off = i * 4;
      sArr[off + 0] = 1.0 - t * t;
      sArr[off + 1] = s.hdr;
      sArr[off + 2] = s.stretched && spd > 1.5 ? 1.0 : 0.0;
      sArr[off + 3] = 0;
      activeSparks += 1;
    }
    this.sparkMesh.visible = activeSparks > 0;
    if (activeSparks > 0) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
      this.sparkParamAttr.needsUpdate = true;
      drawCalls += 1;
    }

    // 10. Decay pooled combat PointLight to 0
    if (this.combatLight.visible) {
      this.combatLightAge += dt;
      const inten = this.combatLightPeak * Math.exp(-this.combatLightAge * 10.5);
      if (inten < 0.08) {
        this.combatLight.intensity = 0;
        this.combatLight.visible = false;
      } else {
        this.combatLight.intensity = inten;
      }
    }

    this.activeDrawCalls = drawCalls;
  }

  public getActiveDrawCalls(): number {
    return this.activeDrawCalls;
  }

  public reset(): void {
    for (const s of this.slashSlots) {
      s.active = false;
      s.mesh.visible = false;
    }
    this.knifeArcMesh.visible = false;
    for (const s of this.sigilSlots) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const g of this.groundSlots) {
      g.active = false;
      g.mesh.visible = false;
    }
    this.sabotageValves.clear();
    this.lightningA.mesh.visible = false;
    this.lightningB.mesh.visible = false;
    this.geyserMesh.visible = false;

    for (const c of this.deathColumns) c.active = false;
    for (let i = 0; i < this.maxVapors; i += 1) {
      this.vapors[i].active = false;
      this.vaporMesh.setMatrixAt(i, this.zeroMat);
    }
    this.vaporMesh.visible = false;
    this.vaporMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.maxSparks; i += 1) {
      this.sparks[i].active = false;
      this.sparkMesh.setMatrixAt(i, this.zeroMat);
    }
    this.sparkMesh.visible = false;
    this.sparkMesh.instanceMatrix.needsUpdate = true;

    this.combatLight.intensity = 0;
    this.combatLight.visible = false;
    this.activeDrawCalls = 0;
  }

  public dispose(): void {
    this.slashGeo.dispose();
    for (const s of this.slashSlots) s.mat.dispose();
    this.knifeArcGeo.dispose();
    this.knifeArcMat.dispose();
    this.quadGeo.dispose();
    for (const s of this.sigilSlots) s.mat.dispose();
    this.corridorGeo.dispose();
    this.wedgeGeo.dispose();
    this.ringGeo.dispose();
    for (const g of this.groundSlots) g.mat.dispose();
    this.lightningA.dispose();
    this.lightningB.dispose();
    this.lightningMat.dispose();
    this.geyserGeo.dispose();
    this.geyserMat.dispose();
    this.vaporMesh.geometry.dispose();
    this.vaporMat.dispose();
    this.sparkMesh.geometry.dispose();
    this.sparkMat.dispose();
    this.root.removeFromParent();
  }
}
