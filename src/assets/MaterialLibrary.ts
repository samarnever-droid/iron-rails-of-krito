import * as THREE from 'three';
import { SeededRng } from '../core/SeededRng';
import { enhanceCharacterMaterial } from '../shaders/CharacterMaterialEnhancer';
import { enhanceIndustrialMaterial } from '../shaders/IndustrialMetalEnhancer';

export type SurfaceTextureKey =
  | 'canyon_rock'
  | 'farmhouse_wood'
  | 'armored_steel'
  | 'ash_rubble'
  | 'garrison_stone'
  | 'monster_hide';

export type MaterialRole =
  | 'farmhouseWood'
  | 'darkTimber'
  | 'armoredSteel'
  | 'rivetedBrass'
  | 'canyonRock'
  | 'garrisonStone'
  | 'ashRubble'
  | 'monsterHide'
  | 'titanArmor'
  | 'napeCoreEmissive'
  | 'lanternFlameEmissive'
  | 'lanternGlass'
  | 'frontierCloth'
  | 'militaryGreatcoat'
  | 'temperedBladeSteel'
  | 'leatherHarness'
  | 'groundContact'
  | 'hazardEmber'
  | 'flightRingEmissive'
  | 'supplyBrass'
  | 'ironChains';

const TEXTURE_FILENAMES: Record<SurfaceTextureKey, string> = {
  canyon_rock: 'tex_canyon_rock.png',
  farmhouse_wood: 'tex_farmhouse_wood.png',
  armored_steel: 'tex_armored_steel.png',
  ash_rubble: 'tex_ash_rubble.png',
  garrison_stone: 'tex_garrison_stone.png',
  monster_hide: 'tex_monster_hide.png',
};

export interface DissolveController {
  setProgress: (progress: number) => void;
  setEdgeColor: (colorHex: THREE.ColorRepresentation) => void;
}

/**
 * Injects a NaN-safe view-space Fresnel rim glow into any MeshStandard/PhysicalMaterial.
 */
export function applyFresnelRim(
  material: THREE.MeshStandardMaterial,
  colorHex: THREE.ColorRepresentation = '#e8a048',
  power = 3.0,
  strength = 1.25,
): THREE.MeshStandardMaterial {
  const rimColor = new THREE.Color(colorHex);
  const key = `iron-rails-fresnel-rim-${rimColor.getHexString()}-${power.toFixed(1)}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimColor.clone() };
    shader.uniforms.uRimPower = { value: Math.max(0.5, power) };
    shader.uniforms.uRimStrength = { value: Math.max(0, strength) };
    material.userData.rimShader = shader;
    shader.fragmentShader =
      'uniform vec3 uRimColor;\nuniform float uRimPower;\nuniform float uRimStrength;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float _nDotV = clamp(dot(normalize(vNormal + vec3(1e-5)), normalize(vViewPosition + vec3(1e-5))), 0.0, 1.0);
         float _fres = pow(max(0.0001, 1.0 - _nDotV), uRimPower);
         totalEmissiveRadiance += min(uRimColor * _fres * uRimStrength, vec3(6.0));`,
      );
  };
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
  return material;
}

/**
 * Injects an upward ember/steam dissolve shader for Titan death evaporation (Section 6.4).
 * Strictly NaN-safe and keyed with a unique customProgramCacheKey.
 */
export function applyTitanDissolve(
  material: THREE.MeshStandardMaterial,
  edgeColorHex: THREE.ColorRepresentation = '#ff7828',
): DissolveController {
  const edgeColor = new THREE.Color(edgeColorHex);
  const state = { progress: 0, edgeColor };

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDissolveProgress = { value: state.progress };
    shader.uniforms.uDissolveEdgeColor = { value: state.edgeColor };
    material.userData.dissolveShader = shader;

    shader.vertexShader =
      'varying vec3 vDisLocalPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vDisLocalPos = position;',
      );

    shader.fragmentShader =
      `uniform float uDissolveProgress;\nuniform vec3 uDissolveEdgeColor;\nvarying vec3 vDisLocalPos;\n` +
      `float _irHash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `if (uDissolveProgress > 0.001) {
           float _n = _irHash13(floor(vDisLocalPos * 9.0)) * 0.72 + clamp(vDisLocalPos.y * 0.04, 0.0, 0.28);
           if (_n < uDissolveProgress) discard;
           float _edge = smoothstep(uDissolveProgress, uDissolveProgress + 0.09, _n);
           gl_FragColor.rgb += min(uDissolveEdgeColor * (1.0 - _edge) * 2.4, vec3(6.0));
         }
         #include <dithering_fragment>`,
      );
  };
  material.customProgramCacheKey = () => 'iron-rails-titan-dissolve-v1';
  material.needsUpdate = true;

  return {
    setProgress(progress: number) {
      state.progress = Math.max(0, Math.min(1, progress));
      const sh = material.userData.dissolveShader as
        | { uniforms: { uDissolveProgress: { value: number } } }
        | undefined;
      if (sh) sh.uniforms.uDissolveProgress.value = state.progress;
    },
    setEdgeColor(colorHex: THREE.ColorRepresentation) {
      state.edgeColor.set(colorHex);
    },
  };
}

/**
 * Injects deterministic vertex wind sway for banners and cloth strips (instancing-safe).
 */
export function applyWindSway(
  material: THREE.MeshStandardMaterial,
  amplitude = 0.09,
): { update: (elapsed: number) => void } {
  const amp = Math.max(0, amplitude);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = { value: 0 };
    shader.uniforms.uWindAmp = { value: amp };
    material.userData.windShader = shader;
    shader.vertexShader =
      'uniform float uWindTime;\nuniform float uWindAmp;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         #ifdef USE_INSTANCING
           float _wPhase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.53;
         #else
           float _wPhase = 0.0;
         #endif
         float _wHeight = max(position.y, 0.0);
         transformed.x += sin(uWindTime * 1.9 + _wPhase + position.y * 0.6) * uWindAmp * _wHeight;
         transformed.z += cos(uWindTime * 1.4 + _wPhase) * (uWindAmp * 0.65) * _wHeight;`,
      );
  };
  material.customProgramCacheKey = () => `iron-rails-wind-sway-${amp.toFixed(2)}`;
  material.needsUpdate = true;

  return {
    update(elapsed: number) {
      const sh = material.userData.windShader as
        | { uniforms: { uWindTime: { value: number } } }
        | undefined;
      if (sh) sh.uniforms.uWindTime.value = elapsed;
    },
  };
}

/**
 * Generates deterministic, tileable Canvas2D fallback textures so every surface renders rich
 * painterly grain, rivets, masonry, rock strata, ash, or hide immediately — and hot-swaps
 * seamlessly when public/art/tex_*.png resolves.
 */
function createProceduralSurfaceTexture(key: SurfaceTextureKey, anisotropy: number): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([92, 80, 68, 255, 76, 66, 56, 255, 76, 66, 56, 255, 92, 80, 68, 255]);
    const tex = new THREE.DataTexture(data, 2, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = new SeededRng(
    key.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7919),
  );

  if (ctx) {
    if (key === 'farmhouse_wood') {
      ctx.fillStyle = '#4e3522';
      ctx.fillRect(0, 0, size, size);
      const planks = 6;
      const plankH = size / planks;
      for (let p = 0; p < planks; p++) {
        const y0 = p * plankH;
        const shade = rng.range(-12, 12);
        ctx.fillStyle = `rgb(${78 + shade}, ${52 + shade * 0.7}, ${34 + shade * 0.5})`;
        ctx.fillRect(0, y0, size, plankH - 2);
        // Wood grain lines
        for (let g = 0; g < 18; g++) {
          ctx.strokeStyle = `rgba(34, 20, 12, ${rng.range(0.08, 0.24)})`;
          ctx.lineWidth = rng.range(1, 2.2);
          ctx.beginPath();
          const gy = y0 + rng.range(2, plankH - 3);
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(size * 0.33, gy + rng.range(-3, 3), size * 0.66, gy + rng.range(-3, 3), size, gy);
          ctx.stroke();
        }
        // Dark seam & iron nail heads
        ctx.fillStyle = '#1f130c';
        ctx.fillRect(0, y0 + plankH - 2, size, 2);
        ctx.fillStyle = '#2c2928';
        ctx.beginPath();
        ctx.arc(18, y0 + plankH * 0.5, 2.4, 0, Math.PI * 2);
        ctx.arc(size - 18, y0 + plankH * 0.5, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (key === 'armored_steel') {
      ctx.fillStyle = '#384654';
      ctx.fillRect(0, 0, size, size);
      // Brushed metal streaks & soot grime
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = rng.chance(0.5)
          ? `rgba(18, 22, 28, ${rng.range(0.05, 0.2)})`
          : `rgba(130, 152, 174, ${rng.range(0.04, 0.14)})`;
        ctx.fillRect(rng.range(0, size), rng.range(0, size), rng.range(20, 90), rng.range(1, 3));
      }
      // Riveted armor plate seams
      ctx.strokeStyle = '#1a222b';
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, size - 4, size / 2 - 2);
      ctx.strokeRect(2, size / 2 + 1, size - 4, size / 2 - 3);
      for (let rx = 14; rx < size; rx += 26) {
        for (const ry of [12, size / 2 - 12, size / 2 + 12, size - 12]) {
          ctx.fillStyle = '#1c242d';
          ctx.beginPath();
          ctx.arc(rx + 1, ry + 1, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#6c7e90';
          ctx.beginPath();
          ctx.arc(rx, ry, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (key === 'canyon_rock') {
      ctx.fillStyle = '#6b5340';
      ctx.fillRect(0, 0, size, size);
      // Stratified ochre & basalt bands
      for (let y = 0; y < size; y += 8) {
        const tone = rng.range(-18, 18);
        ctx.fillStyle = `rgb(${106 + tone}, ${81 + tone * 0.8}, ${61 + tone * 0.6})`;
        ctx.fillRect(0, y, size, rng.range(5, 11));
      }
      for (let i = 0; i < 240; i++) {
        ctx.fillStyle = rng.chance(0.5)
          ? `rgba(38, 28, 22, ${rng.range(0.08, 0.25)})`
          : `rgba(168, 130, 94, ${rng.range(0.06, 0.18)})`;
        ctx.fillRect(rng.range(0, size), rng.range(0, size), rng.range(8, 34), rng.range(2, 7));
      }
    } else if (key === 'garrison_stone') {
      ctx.fillStyle = '#5c5850';
      ctx.fillRect(0, 0, size, size);
      const rows = 6;
      const rowH = size / rows;
      for (let r = 0; r < rows; r++) {
        const y0 = r * rowH;
        const offset = (r % 2) * 32;
        for (let x = -32; x < size + 32; x += 64) {
          const s = rng.range(-14, 14);
          ctx.fillStyle = `rgb(${94 + s}, ${88 + s}, ${78 + s})`;
          ctx.fillRect(x + offset + 2, y0 + 2, 60, rowH - 4);
        }
      }
      for (let i = 0; i < 180; i++) {
        ctx.fillStyle = `rgba(30, 26, 22, ${rng.range(0.05, 0.16)})`;
        ctx.fillRect(rng.range(0, size), rng.range(0, size), rng.range(4, 16), rng.range(4, 16));
      }
    } else if (key === 'ash_rubble') {
      ctx.fillStyle = '#2a2422';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 420; i++) {
        const grey = Math.floor(rng.range(28, 72));
        ctx.fillStyle = `rgba(${grey}, ${grey - 4}, ${grey - 6}, ${rng.range(0.25, 0.65)})`;
        ctx.fillRect(rng.range(0, size), rng.range(0, size), rng.range(3, 14), rng.range(3, 12));
      }
      // Subtle smoldering ember flecks
      for (let e = 0; e < 24; e++) {
        ctx.fillStyle = `rgba(232, 92, 34, ${rng.range(0.35, 0.78)})`;
        ctx.fillRect(rng.range(0, size), rng.range(0, size), rng.range(2, 4), rng.range(2, 4));
      }
    } else {
      // monster_hide: dark weathered fibrous muscle striations
      ctx.fillStyle = '#4f352e';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 180; i++) {
        ctx.strokeStyle = rng.chance(0.45)
          ? `rgba(116, 62, 48, ${rng.range(0.18, 0.45)})`
          : `rgba(34, 20, 18, ${rng.range(0.2, 0.5)})`;
        ctx.lineWidth = rng.range(1.5, 4);
        ctx.beginPath();
        const x = rng.range(0, size);
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + rng.range(-18, 18), size * 0.35, x + rng.range(-18, 18), size * 0.7, x, size);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared dark-industrial PBR material & Nano Banana texture library.
 * - Immediately provides seamless deterministic procedural Canvas2D textures at frame 0.
 * - Asynchronously upgrades textures with high-res Nano Banana PNGs from `public/art/tex_*.png`.
 * - Enforces SRGBColorSpace, RepeatWrapping, anisotropic filtering, and clean .dispose().
 */
export class MaterialLibrary {
  private readonly textures = new Map<SurfaceTextureKey, THREE.Texture>();
  private readonly loadedTextures = new Set<SurfaceTextureKey>();
  private readonly materials = new Map<MaterialRole, THREE.Material>();
  private readonly textureListeners = new Map<SurfaceTextureKey, Array<(tex: THREE.Texture) => void>>();
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly maxAnisotropy: number;
  private disposed = false;

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = Math.max(1, Math.min(8, maxAnisotropy));
    this.initProceduralFallbacks();
    this.initSharedMaterials();
    this.loadExternalSurfaceTextures();
  }

  private initProceduralFallbacks(): void {
    const keys = Object.keys(TEXTURE_FILENAMES) as SurfaceTextureKey[];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const tex = createProceduralSurfaceTexture(key, this.maxAnisotropy);
      this.textures.set(key, tex);
    }
  }

  private loadExternalSurfaceTextures(): void {
    if (typeof document === 'undefined') return;
    const base = import.meta.env?.BASE_URL ?? './';
    const keys = Object.keys(TEXTURE_FILENAMES) as SurfaceTextureKey[];

    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const url = `${base}art/${TEXTURE_FILENAMES[key]}`;
      this.textureLoader.load(
        url,
        (tex) => {
          if (this.disposed) {
            tex.dispose();
            return;
          }
          const prev = this.textures.get(key);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.anisotropy = this.maxAnisotropy;
          if (prev) {
            tex.repeat.copy(prev.repeat);
          }
          tex.needsUpdate = true;

          this.textures.set(key, tex);
          this.loadedTextures.add(key);

          // Hot-swap texture onto any shared materials referencing this key
          const listeners = this.textureListeners.get(key);
          if (listeners) {
            for (let j = 0; j < listeners.length; j++) {
              listeners[j](tex);
            }
          }
          if (prev && prev !== tex) {
            prev.dispose();
          }
        },
        undefined,
        () => {
          // Keep seamless procedural fallback silently if texture is absent
        },
      );
    }
  }

  private bindTextureToMaterial(
    key: SurfaceTextureKey,
    mat: THREE.MeshStandardMaterial,
    repeatX = 1,
    repeatY = 1,
  ): void {
    const assign = (baseTex: THREE.Texture) => {
      if (repeatX === 1 && repeatY === 1) {
        mat.map = baseTex;
      } else {
        const cloned = baseTex.clone();
        cloned.repeat.set(repeatX, repeatY);
        cloned.needsUpdate = true;
        if (mat.map && mat.map !== baseTex) {
          mat.map.dispose();
        }
        mat.map = cloned;
      }
      mat.needsUpdate = true;
    };

    const current = this.textures.get(key);
    if (current) assign(current);

    let list = this.textureListeners.get(key);
    if (!list) {
      list = [];
      this.textureListeners.set(key, list);
    }
    list.push(assign);
  }

  private initSharedMaterials(): void {
    const farmhouseWood = new THREE.MeshStandardMaterial({
      color: '#c9a684',
      roughness: 0.72,
      metalness: 0.04,
      envMapIntensity: 0.65,
    });
    this.bindTextureToMaterial('farmhouse_wood', farmhouseWood);
    this.materials.set('farmhouseWood', farmhouseWood);

    const darkTimber = new THREE.MeshStandardMaterial({
      color: '#73543d',
      roughness: 0.78,
      metalness: 0.04,
      envMapIntensity: 0.52,
    });
    this.bindTextureToMaterial('farmhouse_wood', darkTimber);
    this.materials.set('darkTimber', darkTimber);

    const armoredSteel = new THREE.MeshStandardMaterial({
      color: '#9db0c2',
      roughness: 0.36,
      metalness: 0.86,
      envMapIntensity: 1.15,
    });
    this.bindTextureToMaterial('armored_steel', armoredSteel);
    this.materials.set('armoredSteel', armoredSteel);

    const rivetedBrass = new THREE.MeshStandardMaterial({
      color: '#c49652',
      roughness: 0.34,
      metalness: 0.88,
      envMapIntensity: 1.15,
    });
    this.materials.set('rivetedBrass', rivetedBrass);

    const canyonRock = new THREE.MeshStandardMaterial({
      color: '#b09174',
      roughness: 0.88,
      metalness: 0.03,
      envMapIntensity: 0.45,
    });
    this.bindTextureToMaterial('canyon_rock', canyonRock);
    this.materials.set('canyonRock', canyonRock);

    const garrisonStone = new THREE.MeshStandardMaterial({
      color: '#b5ada0',
      roughness: 0.84,
      metalness: 0.05,
      envMapIntensity: 0.55,
    });
    this.bindTextureToMaterial('garrison_stone', garrisonStone);
    this.materials.set('garrisonStone', garrisonStone);

    const ashRubble = new THREE.MeshStandardMaterial({
      color: '#8e827c',
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.35,
    });
    this.bindTextureToMaterial('ash_rubble', ashRubble);
    this.materials.set('ashRubble', ashRubble);

    const monsterHide = new THREE.MeshStandardMaterial({
      color: '#c29382',
      roughness: 0.76,
      metalness: 0.06,
      envMapIntensity: 0.58,
    });
    this.bindTextureToMaterial('monster_hide', monsterHide);
    this.materials.set('monsterHide', monsterHide);

    const titanArmor = new THREE.MeshStandardMaterial({
      color: '#524944',
      roughness: 0.62,
      metalness: 0.28,
      envMapIntensity: 0.75,
    });
    this.bindTextureToMaterial('canyon_rock', titanArmor);
    this.materials.set('titanArmor', titanArmor);

    // True HDR emissive (>1.0) so selective UnrealBloomPass (threshold 1.06) catches weak spots cleanly
    this.materials.set(
      'napeCoreEmissive',
      new THREE.MeshStandardMaterial({
        color: '#2c0e06',
        emissive: '#ff6e24',
        emissiveIntensity: 2.35,
        roughness: 0.35,
        metalness: 0.0,
      }),
    );

    this.materials.set(
      'lanternFlameEmissive',
      new THREE.MeshStandardMaterial({
        color: '#2b1908',
        emissive: '#ffb24c',
        emissiveIntensity: 2.8,
        roughness: 0.25,
        metalness: 0.0,
      }),
    );

    this.materials.set(
      'lanternGlass',
      new THREE.MeshPhysicalMaterial({
        color: '#ffd9a0',
        roughness: 0.14,
        metalness: 0.0,
        transparent: true,
        opacity: 0.32,
        clearcoat: 1.0,
        envMapIntensity: 1.4,
        depthWrite: false,
      }),
    );

    this.materials.set(
      'frontierCloth',
      new THREE.MeshPhysicalMaterial({
        color: '#465468',
        roughness: 0.9,
        metalness: 0.0,
        sheen: 0.7,
        sheenRoughness: 0.6,
        sheenColor: new THREE.Color('#7c8ca2'),
        envMapIntensity: 0.45,
      }),
    );

    this.materials.set(
      'militaryGreatcoat',
      new THREE.MeshPhysicalMaterial({
        color: '#2b323b',
        roughness: 0.86,
        metalness: 0.02,
        sheen: 0.55,
        sheenRoughness: 0.65,
        sheenColor: new THREE.Color('#5a6675'),
        envMapIntensity: 0.5,
      }),
    );

    this.materials.set(
      'temperedBladeSteel',
      new THREE.MeshStandardMaterial({
        color: '#dce4ec',
        roughness: 0.2,
        metalness: 0.96,
        envMapIntensity: 1.45,
      }),
    );

    this.materials.set(
      'leatherHarness',
      new THREE.MeshStandardMaterial({
        color: '#4d3321',
        roughness: 0.56,
        metalness: 0.08,
        envMapIntensity: 0.62,
      }),
    );

    this.materials.set(
      'groundContact',
      new THREE.MeshStandardMaterial({
        color: '#241e1a',
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.25,
      }),
    );

    this.materials.set(
      'hazardEmber',
      new THREE.MeshStandardMaterial({
        color: '#260d08',
        emissive: '#e05228',
        emissiveIntensity: 2.1,
        roughness: 0.4,
        metalness: 0.1,
      }),
    );

    this.materials.set(
      'flightRingEmissive',
      new THREE.MeshStandardMaterial({
        color: '#332412',
        emissive: '#f6cf65',
        emissiveIntensity: 1.9,
        roughness: 0.28,
        metalness: 0.65,
      }),
    );

    this.materials.set(
      'supplyBrass',
      new THREE.MeshStandardMaterial({
        color: '#c89a4e',
        emissive: '#6e4714',
        emissiveIntensity: 0.45,
        roughness: 0.32,
        metalness: 0.85,
        envMapIntensity: 1.15,
      }),
    );

    this.materials.set(
      'ironChains',
      new THREE.MeshStandardMaterial({
        color: '#505860',
        roughness: 0.46,
        metalness: 0.9,
        envMapIntensity: 1.0,
      }),
    );

    // Apply Unreal-grade procedural micro-detail, anisotropic brass, wet iron, cloth sheen, and organic hide
    enhanceIndustrialMaterial(this.materials.get('farmhouseWood')!, 'timber', { bounceColor: '#e8964c' });
    enhanceIndustrialMaterial(this.materials.get('darkTimber')!, 'timber', { bounceColor: '#d48244' });
    enhanceIndustrialMaterial(this.materials.get('armoredSteel')!, 'wet_iron', { wetness: 0.95 });
    enhanceIndustrialMaterial(this.materials.get('rivetedBrass')!, 'brass', { bounceColor: '#e6a250' });
    enhanceIndustrialMaterial(this.materials.get('temperedBladeSteel')!, 'wet_iron', { wetness: 0.7, detailStrength: 0.75 });
    enhanceIndustrialMaterial(this.materials.get('supplyBrass')!, 'brass', { bounceColor: '#e6a250' });
    enhanceIndustrialMaterial(this.materials.get('ironChains')!, 'wet_iron', { wetness: 0.85 });
    enhanceIndustrialMaterial(this.materials.get('canyonRock')!, 'stone', { wetness: 0.65 });
    enhanceIndustrialMaterial(this.materials.get('garrisonStone')!, 'stone', { wetness: 0.75 });
    enhanceIndustrialMaterial(this.materials.get('ashRubble')!, 'stone', { wetness: 0.45 });
    enhanceCharacterMaterial(this.materials.get('frontierCloth')!, 'cloth');
    enhanceCharacterMaterial(this.materials.get('militaryGreatcoat')!, 'cloth');
    enhanceCharacterMaterial(this.materials.get('leatherHarness')!, 'leather');
    enhanceCharacterMaterial(this.materials.get('monsterHide')!, 'titan_hide');
  }

  getTexture(key: SurfaceTextureKey): THREE.Texture {
    return this.textures.get(key)!;
  }

  isExternalTextureLoaded(key: SurfaceTextureKey): boolean {
    return this.loadedTextures.has(key);
  }

  getMaterial(role: MaterialRole): THREE.Material {
    return this.materials.get(role)!;
  }

  /** Creates a tiled StandardMaterial backed by a live Nano Banana / procedural surface texture. */
  createTiledSurfaceMaterial(
    key: SurfaceTextureKey,
    repeatX: number,
    repeatY: number,
    overrides: THREE.MeshStandardMaterialParameters = {},
  ): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.82,
      metalness: 0.05,
      envMapIntensity: 0.6,
      ...overrides,
    });
    this.bindTextureToMaterial(key, mat, repeatX, repeatY);
    return mat;
  }

  /** Checks if a given material/texture is owned by this shared library (so scenes won't dispose it). */
  ownsResource(resource: unknown): boolean {
    if (resource instanceof THREE.Material) {
      for (const mat of this.materials.values()) {
        if (mat === resource) return true;
      }
    }
    if (resource instanceof THREE.Texture) {
      for (const tex of this.textures.values()) {
        if (tex === resource) return true;
      }
    }
    return false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.textureListeners.clear();

    for (const mat of this.materials.values()) {
      mat.dispose();
    }
    this.materials.clear();

    for (const tex of this.textures.values()) {
      tex.dispose();
    }
    this.textures.clear();
    this.loadedTextures.clear();
  }
}
