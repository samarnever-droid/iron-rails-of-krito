import * as THREE from 'three';

export type IndustrialSurfaceKind =
  | 'brass'
  | 'wet_iron'
  | 'stone'
  | 'timber'
  | 'none';

export interface IndustrialEnhancerOptions {
  forceKind?: IndustrialSurfaceKind;
  /** World-space micro-detail modulation intensity (default 1.0). */
  detailStrength?: number;
  /** Wetness/damp specular sheen multiplier for iron & stone (default 1.0). */
  wetness?: number;
  /** Warm furnace/hearth or cool canyon sky rim bounce color. */
  bounceColor?: THREE.ColorRepresentation;
  /** Bounce intensity (default 1.0). */
  bounceStrength?: number;
}

const ENHANCED_FLAG = '__unrealIndustrialEnhanced';

/**
 * Classifies industrial prop & architecture materials by name and PBR properties.
 * Skips HDR emissives (lanterns, nape cores, ember beds) and transparent glass.
 */
export function classifyIndustrialMaterial(
  material: THREE.Material,
  meshName = '',
): IndustrialSurfaceKind {
  if (!(material instanceof THREE.MeshStandardMaterial)) return 'none';
  if (material.transparent && material.opacity < 0.85) return 'none';
  if (material.emissiveIntensity >= 1.0) return 'none';

  const matName = (material.name || '').toLowerCase();
  const mName = meshName.toLowerCase();
  const combined = `${matName} ${mName}`;

  if (/(glow|flame|ember|glass|hdr|gauge|nape|target|core|eye|skin|hair|coat|shawl|dress|skirt|tunic|pants|shirt|cape)/i.test(matName)) {
    return 'none';
  }
  if (/(brass|gold|bronze|copper)/i.test(combined)) return 'brass';
  if (/(steel|iron|chassis|rail|blade|cable|cannon|train|locomotive|chain|knife|pewter)/i.test(combined)) {
    return 'wet_iron';
  }
  if (/(stone|rock|rubble|basalt|carapace|plaster|wall|ground|canyon|floor|yard|ash|masonry)/i.test(combined)) {
    return 'stone';
  }
  if (/(wood|timber|oak|walnut|almirah|beam|plank|table|chair|bench|farmhouse)/i.test(combined)) {
    return 'timber';
  }

  // Fallback PBR property heuristic for untagged props
  if (material.metalness >= 0.65) {
    const isWarmMetal = material.color.r > material.color.b * 1.25;
    return isWarmMetal ? 'brass' : 'wet_iron';
  }
  if (material.roughness >= 0.72 && material.metalness <= 0.15) {
    return 'stone';
  }
  return 'none';
}

function chainOnBeforeCompile(
  material: THREE.Material,
  patch: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
  cacheKeySuffix: string,
): void {
  const prevCompile = material.onBeforeCompile;
  const prevCacheKey = material.customProgramCacheKey?.bind(material);

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile.call(material, shader, renderer);
    }
    patch(shader);
  };

  material.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey() : '';
    return base ? `${base}|${cacheKeySuffix}` : cacheKeySuffix;
  };
  material.needsUpdate = true;
}

const VERTEX_WORLD_PARS = /* glsl */ `
varying vec3 vIrIndWorldPos;
varying vec3 vIrIndWorldNormal;
`;

const VERTEX_WORLD_NORMAL_INJECT = /* glsl */ `
#include <defaultnormal_vertex>
vec3 _irIndObjN = objectNormal;
#ifdef USE_INSTANCING
  _irIndObjN = mat3( instanceMatrix ) * _irIndObjN;
#endif
vIrIndWorldNormal = normalize( mat3( modelMatrix ) * _irIndObjN + vec3( 1e-5 ) );
`;

const VERTEX_WORLD_POS_INJECT = /* glsl */ `
#include <project_vertex>
vec4 _irIndWp = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  _irIndWp = batchingMatrix * _irIndWp;
#endif
#ifdef USE_INSTANCING
  _irIndWp = instanceMatrix * _irIndWp;
#endif
_irIndWp = modelMatrix * _irIndWp;
vIrIndWorldPos = _irIndWp.xyz;
`;

const FRAG_WORLD_NOISE = /* glsl */ `
varying vec3 vIrIndWorldPos;
varying vec3 vIrIndWorldNormal;

// Fast organic world-space procedural micro-detail (0..1)
float _irIndNoise3(vec3 p) {
  float a = sin(p.x * 1.17 + sin(p.z * 1.43 + p.y * 0.89));
  float b = cos(p.y * 1.37 - sin(p.x * 1.19 - p.z * 1.11));
  return 0.5 + 0.25 * (a + b);
}

float _irIndFbm2(vec3 p) {
  return _irIndNoise3(p) * 0.65 + _irIndNoise3(p * 2.17 + vec3(2.3, 1.7, 3.1)) * 0.35;
}
`;

function injectWorldVaryings(shader: THREE.WebGLProgramParametersWithUniforms): void {
  if (!shader.vertexShader.includes('vIrIndWorldPos')) {
    shader.vertexShader = VERTEX_WORLD_PARS + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <defaultnormal_vertex>',
      VERTEX_WORLD_NORMAL_INJECT,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      VERTEX_WORLD_POS_INJECT,
    );
  }
}

/**
 * Enhances industrial metals, weathered stone, and oiled/charred timber with
 * Unreal-grade procedural world-space micro-detail, anisotropic brushed brass sheen,
 * wet/rusted iron breakup, edge-wear metallic rim, and warm hearth / cool canyon bounce.
 */
export function enhanceIndustrialMaterial(
  material: THREE.Material,
  kind: IndustrialSurfaceKind,
  options: IndustrialEnhancerOptions = {},
): boolean {
  if (kind === 'none') return false;
  if (!(material instanceof THREE.MeshStandardMaterial)) return false;
  if (material.userData[ENHANCED_FLAG]) return false;
  // Do not collide with dissolve/wind custom shaders that rewrite fragment output
  if (material.userData.dissolveShader || material.userData.windShader) return false;

  const detail = options.detailStrength ?? 1.0;
  const wetness = options.wetness ?? 1.0;
  const bounceColor = new THREE.Color(options.bounceColor ?? '#d48244');
  const bounceStrength = options.bounceStrength ?? 1.0;

  material.userData[ENHANCED_FLAG] = kind;

  if (kind === 'brass') {
    chainOnBeforeCompile(
      material,
      (shader) => {
        shader.uniforms.uIrDetail = { value: detail };
        shader.uniforms.uIrBounceCol = { value: bounceColor.clone() };
        shader.uniforms.uIrBounceStr = { value: 0.28 * bounceStrength };

        injectWorldVaryings(shader);
        shader.fragmentShader =
          FRAG_WORLD_NOISE +
          `uniform float uIrDetail;\nuniform vec3 uIrBounceCol;\nuniform float uIrBounceStr;\n` +
          shader.fragmentShader;

        // Brushed anisotropic directional streaks + oxidized patina crevices
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float _irBrush = _irIndNoise3(vec3(vIrIndWorldPos.x * 26.0, vIrIndWorldPos.y * 5.0, vIrIndWorldPos.z * 26.0));
           float _irTarnish = _irIndFbm2(vIrIndWorldPos * 2.4);
           float _irPatinaMask = smoothstep(0.60, 0.88, _irTarnish) * uIrDetail;
           roughnessFactor = clamp(roughnessFactor + (_irBrush - 0.5) * 0.16 * uIrDetail + _irPatinaMask * 0.24, 0.14, 0.88);
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.56, 0.62, 0.52), _irPatinaMask * 0.38);`,
        );

        // Anisotropic brushed brass stretched highlight + warm furnace edge glint
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             vec3 _irN = normalize(geometryNormal + vec3(1e-5));
             vec3 _irV = normalize(geometryViewDir + vec3(1e-5));
             float _irNdV = clamp(dot(_irN, _irV), 0.0, 1.0);
             vec3 _irAxis = normalize((viewMatrix * vec4(1.0, 0.18, 0.0, 0.0)).xyz + vec3(1e-5));
             vec3 _irT = normalize(_irAxis - _irN * dot(_irAxis, _irN) + vec3(1e-5));
             vec3 _irAnisoSpec = vec3(0.0);

             #if NUM_DIR_LIGHTS > 0
               {
                 vec3 _irL = normalize(directionalLights[0].direction + vec3(1e-5));
                 vec3 _irH = normalize(_irL + _irV + vec3(1e-5));
                 float _irDotTH = dot(_irT, _irH);
                 float _irSinTH = sqrt(max(0.0001, 1.0 - _irDotTH * _irDotTH));
                 float _irNdL = clamp(dot(_irN, _irL), 0.0, 1.0);
                 _irAnisoSpec += directionalLights[0].color * pow(_irSinTH, 26.0) * _irNdL * 0.36;
               }
             #endif
             #if NUM_POINT_LIGHTS > 0
               {
                 vec3 _irLV = pointLights[0].position - geometryPosition;
                 float _irDist = length(_irLV);
                 vec3 _irL = _irLV / max(_irDist, 1e-4);
                 float _irAtten = getDistanceAttenuation(_irDist, pointLights[0].distance, pointLights[0].decay);
                 vec3 _irH = normalize(_irL + _irV + vec3(1e-5));
                 float _irDotTH = dot(_irT, _irH);
                 float _irSinTH = sqrt(max(0.0001, 1.0 - _irDotTH * _irDotTH));
                 _irAnisoSpec += pointLights[0].color * _irAtten * pow(_irSinTH, 22.0) * 0.30;
               }
             #endif

             float _irEdgeFres = pow(max(0.0001, 1.0 - _irNdV), 3.6);
             vec3 _irBrassTint = mix(vec3(0.95, 0.74, 0.40), diffuseColor.rgb, 0.45);
             reflectedLight.directSpecular += min(_irAnisoSpec * _irBrassTint * uIrDetail, vec3(1.25));
             reflectedLight.indirectSpecular += min(uIrBounceCol * _irEdgeFres * uIrBounceStr, vec3(0.65));
           }`,
        );
      },
      'unreal-ind-brass-v1',
    );
    return true;
  }

  if (kind === 'wet_iron') {
    chainOnBeforeCompile(
      material,
      (shader) => {
        shader.uniforms.uIrDetail = { value: detail };
        shader.uniforms.uIrWetness = { value: wetness };
        shader.uniforms.uIrBounceCol = { value: bounceColor.clone() };
        shader.uniforms.uIrBounceStr = { value: 0.24 * bounceStrength };

        injectWorldVaryings(shader);
        shader.fragmentShader =
          FRAG_WORLD_NOISE +
          `uniform float uIrDetail;\nuniform float uIrWetness;\nuniform vec3 uIrBounceCol;\nuniform float uIrBounceStr;\n` +
          shader.fragmentShader;

        // World-space damp sheen patches + rust/soot oxidation breakup
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float _irMacro = _irIndFbm2(vIrIndWorldPos * 0.85);
           float _irMicro = _irIndNoise3(vIrIndWorldPos * 14.0);
           float _irRustMask = smoothstep(0.62, 0.86, _irMacro) * uIrDetail;
           float _irWetPatch = smoothstep(0.56, 0.78, 1.0 - _irMacro) * smoothstep(-0.1, 0.65, vIrIndWorldNormal.y) * uIrWetness;
           roughnessFactor = clamp(
             roughnessFactor + (_irMicro - 0.5) * 0.16 * uIrDetail + _irRustMask * 0.28 - _irWetPatch * 0.22,
             0.12,
             0.94
           );
           // Subtle warm oxide rust tint in oxidized patches
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 0.66, 0.48) + vec3(0.04, 0.015, 0.008), _irRustMask * 0.32);
           // Wet iron darkens diffuse slightly while sharpening specular
           diffuseColor.rgb *= (1.0 - _irWetPatch * 0.14);`,
        );

        // Edge-wear metallic glint & environmental rim bounce
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             vec3 _irN = normalize(geometryNormal + vec3(1e-5));
             vec3 _irV = normalize(geometryViewDir + vec3(1e-5));
             float _irNdV = clamp(dot(_irN, _irV), 0.0, 1.0);
             float _irEdgeWear = pow(max(0.0001, 1.0 - _irNdV), 4.2);
             float _irWearNoise = 0.65 + 0.35 * _irIndNoise3(vIrIndWorldPos * 9.0);
             vec3 _irRimTint = mix(vec3(0.72, 0.80, 0.88), uIrBounceCol, 0.42);
             reflectedLight.indirectSpecular += min(_irRimTint * _irEdgeWear * _irWearNoise * uIrBounceStr, vec3(0.72));
           }`,
        );
      },
      'unreal-ind-wet-iron-v1',
    );
    return true;
  }

  if (kind === 'stone') {
    chainOnBeforeCompile(
      material,
      (shader) => {
        shader.uniforms.uIrDetail = { value: detail };
        shader.uniforms.uIrWetness = { value: wetness };

        injectWorldVaryings(shader);
        shader.fragmentShader =
          FRAG_WORLD_NOISE +
          `uniform float uIrDetail;\nuniform float uIrWetness;\n` +
          shader.fragmentShader;

        // World-space micro-grain + damp stone sheen patches + upward dust/ash settle
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float _irStoneMacro = _irIndFbm2(vIrIndWorldPos * 0.45);
           float _irStoneGrain = _irIndNoise3(vIrIndWorldPos * 9.5);
           float _irDamp = smoothstep(0.62, 0.84, _irStoneMacro) * smoothstep(0.3, 0.85, vIrIndWorldNormal.y) * uIrWetness;
           float _irUpDust = smoothstep(0.68, 0.96, vIrIndWorldNormal.y) * (0.35 + 0.65 * _irStoneGrain) * uIrDetail;
           roughnessFactor = clamp(roughnessFactor + (_irStoneGrain - 0.5) * 0.14 * uIrDetail - _irDamp * 0.30, 0.28, 0.98);
           diffuseColor.rgb *= (0.90 + 0.18 * _irStoneGrain) * (1.0 - _irDamp * 0.16);
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.88 + vec3(0.055, 0.048, 0.042), _irUpDust * 0.20);`,
        );
      },
      'unreal-ind-stone-v1',
    );
    return true;
  }

  if (kind === 'timber') {
    chainOnBeforeCompile(
      material,
      (shader) => {
        shader.uniforms.uIrDetail = { value: detail };
        shader.uniforms.uIrBounceCol = { value: bounceColor.clone() };
        shader.uniforms.uIrBounceStr = { value: 0.16 * bounceStrength };

        injectWorldVaryings(shader);
        shader.fragmentShader =
          FRAG_WORLD_NOISE +
          `uniform float uIrDetail;\nuniform vec3 uIrBounceCol;\nuniform float uIrBounceStr;\n` +
          shader.fragmentShader;

        // Stretched wood-grain roughness variation & subtle oil patina
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float _irGrain = _irIndFbm2(vec3(vIrIndWorldPos.x * 4.5, vIrIndWorldPos.y * 16.0, vIrIndWorldPos.z * 4.5));
           roughnessFactor = clamp(roughnessFactor + (_irGrain - 0.5) * 0.22 * uIrDetail, 0.36, 0.95);
           diffuseColor.rgb *= (0.88 + 0.22 * _irGrain);`,
        );

        // Warm hearth grazing wood sheen
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             vec3 _irN = normalize(geometryNormal + vec3(1e-5));
             vec3 _irV = normalize(geometryViewDir + vec3(1e-5));
             float _irGrazing = pow(max(0.0001, 1.0 - clamp(dot(_irN, _irV), 0.0, 1.0)), 4.0);
             reflectedLight.indirectSpecular += min(uIrBounceCol * _irGrazing * uIrBounceStr, vec3(0.35));
           }`,
        );
      },
      'unreal-ind-timber-v1',
    );
    return true;
  }

  return false;
}

/**
 * Traverses an environment or industrial prop hierarchy and enhances brass,
 * wet weathered iron/steel, damp stone/basalt, and oiled/charred timber.
 */
export function enhanceIndustrialHierarchy(
  root: THREE.Object3D,
  options: IndustrialEnhancerOptions = {},
): number {
  let count = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (let i = 0; i < mats.length; i++) {
      const mat = mats[i];
      if (!mat) continue;
      const kind = options.forceKind ?? classifyIndustrialMaterial(mat, obj.name);
      if (enhanceIndustrialMaterial(mat, kind, options)) {
        count += 1;
      }
    }
  });
  return count;
}
