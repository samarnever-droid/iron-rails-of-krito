import * as THREE from 'three';

export type CharacterSurfaceKind =
  | 'skin'
  | 'cloth'
  | 'hair'
  | 'eye'
  | 'leather'
  | 'brass'
  | 'steel'
  | 'titan_hide'
  | 'none';

export interface CharacterEnhancerOptions {
  /** Overrides automatic surface detection when provided. */
  forceKind?: CharacterSurfaceKind;
  /** Warm subsurface scattering intensity for skin (default 1.0). */
  sssStrength?: number;
  /** Rim-light separation multiplier (default 1.0). */
  rimStrength?: number;
  /** Subtle warm key/hearth bounce color for skin & cloth rim separation. */
  rimColor?: THREE.ColorRepresentation;
}

const ENHANCED_FLAG = '__unrealCharacterEnhanced';

/**
 * Classifies a character material by GLB material name and mesh name.
 * Matches all Iron Rails human GLBs (Kreepa, Ahil, General, Soldier, Dad, Mom)
 * as well as procedural fallbacks and Titan organic hide.
 */
export function classifyCharacterMaterial(
  material: THREE.Material,
  meshName = '',
): CharacterSurfaceKind {
  const matName = (material.name || '').toLowerCase();
  const mName = meshName.toLowerCase();
  const combined = `${matName} ${mName}`;

  if (/(eye|cornea|iris|pupil)/i.test(matName)) return 'eye';
  if (/(skin|face|head|hand)/i.test(matName)) return 'skin';
  if (/(hair|braid|beard|brow)/i.test(combined)) return 'hair';
  if (/(monsterhide|sinew|flesh|titan.*hide)/i.test(combined)) return 'titan_hide';
  if (/(leather|belt|boot|harness|strap|glove)/i.test(matName)) return 'leather';
  if (/(brass|gold|buckle|medal|button)/i.test(matName)) return 'brass';
  if (/(steel|iron|blade|rifle|chain|metal)/i.test(matName)) return 'steel';
  if (/(coat|shawl|dress|skirt|tunic|pants|shirt|cape|cloth|scarf|trouser|vest)/i.test(combined)) {
    return 'cloth';
  }

  // Heuristic fallback for unnamed procedural character materials
  if (material instanceof THREE.MeshStandardMaterial) {
    const c = material.color;
    const isSkinTone =
      material.metalness < 0.15 &&
      c.r > 0.42 &&
      c.g > 0.22 &&
      c.b > 0.12 &&
      c.r > c.g * 1.05 &&
      c.g > c.b * 1.02;
    if (isSkinTone && /(head|body|face|skin)/i.test(mName)) return 'skin';
    if (material.metalness < 0.2 && material.roughness >= 0.65) return 'cloth';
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
varying vec3 vIrWorldPos;
varying vec3 vIrWorldNormal;
`;

const VERTEX_WORLD_NORMAL_INJECT = /* glsl */ `
#include <defaultnormal_vertex>
vec3 _irCharObjN = objectNormal;
#ifdef USE_INSTANCING
  _irCharObjN = mat3( instanceMatrix ) * _irCharObjN;
#endif
vIrWorldNormal = normalize( mat3( modelMatrix ) * _irCharObjN + vec3( 1e-5 ) );
`;

const VERTEX_WORLD_POS_INJECT = /* glsl */ `
#include <project_vertex>
vec4 _irCharWp = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  _irCharWp = batchingMatrix * _irCharWp;
#endif
#ifdef USE_INSTANCING
  _irCharWp = instanceMatrix * _irCharWp;
#endif
_irCharWp = modelMatrix * _irCharWp;
vIrWorldPos = _irCharWp.xyz;
`;

const FRAG_COMMON_HELPERS = /* glsl */ `
varying vec3 vIrWorldPos;
varying vec3 vIrWorldNormal;

// Fast 4-op organic world-space micro-detail (0..1), 8x faster than 3D lattice noise on SwiftShader
float _irCharMicro(vec3 p) {
  float a = sin(p.x * 1.13 + sin(p.z * 1.47 + p.y * 0.83));
  float b = cos(p.y * 1.31 - sin(p.x * 1.21 - p.z * 1.07));
  return 0.5 + 0.25 * (a + b);
}
`;

function injectWorldVaryings(shader: THREE.WebGLProgramParametersWithUniforms): void {
  if (!shader.vertexShader.includes('vIrWorldPos')) {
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
 * Enhances a single MeshStandardMaterial / MeshPhysicalMaterial with Unreal-grade
 * character shading (Pre-Integrated Wrap SSS Skin, Charlie Velvet Cloth Sheen,
 * Kajiya-Kay Anisotropic Hair, Corneal Eye Glint, Oiled Leather, or Volcanic Titan Hide).
 * Idempotent and preserves skinning, morph targets, shadows, and all GLB textures.
 */
export function enhanceCharacterMaterial(
  material: THREE.Material,
  kind: CharacterSurfaceKind,
  options: CharacterEnhancerOptions = {},
): boolean {
  if (kind === 'none' || kind === 'brass' || kind === 'steel') return false;
  if (!(material instanceof THREE.MeshStandardMaterial)) return false;
  if (material.userData[ENHANCED_FLAG]) return false;

  const sssStrength = options.sssStrength ?? 1.0;
  const rimStrength = options.rimStrength ?? 1.0;
  const rimColor = new THREE.Color(options.rimColor ?? '#d6a47c');

  material.userData[ENHANCED_FLAG] = kind;

  if (kind === 'skin' || kind === 'titan_hide') {
    const isTitan = kind === 'titan_hide';
    const sssTint = isTitan ? new THREE.Color('#c83416') : new THREE.Color('#cf4c2e');
    const sssWrap = isTitan ? 0.44 : 0.42;
    const sssPower = (isTitan ? 0.36 : 0.20) * sssStrength;

    // Gentle PBR roughness range so skin looks natural, never wet plastic
    if (!isTitan) {
      material.roughness = Math.max(0.46, Math.min(0.74, material.roughness || 0.60));
      material.metalness = Math.min(0.03, material.metalness || 0.0);
    }

    chainOnBeforeCompile(
      material,
      (shader) => {
        shader.uniforms.uIrSssColor = { value: sssTint };
        shader.uniforms.uIrSssStrength = { value: sssPower };
        shader.uniforms.uIrSssWrap = { value: sssWrap };
        shader.uniforms.uIrRimColor = { value: rimColor.clone() };
        shader.uniforms.uIrRimStrength = { value: (isTitan ? 0.28 : 0.16) * rimStrength };

        injectWorldVaryings(shader);

        shader.fragmentShader =
          FRAG_COMMON_HELPERS +
          `uniform vec3 uIrSssColor;\nuniform float uIrSssStrength;\nuniform float uIrSssWrap;\nuniform vec3 uIrRimColor;\nuniform float uIrRimStrength;\n` +
          shader.fragmentShader;

        // Micro-roughness pore modulation & grazing specular softening
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float _irSkinMicro = _irCharMicro(vIrWorldPos * ${isTitan ? '7.5' : '48.0'});
           roughnessFactor = clamp(roughnessFactor + (_irSkinMicro - 0.5) * ${isTitan ? '0.14' : '0.08'}, 0.34, 0.94);`,
        );

        // Pre-integrated terminator-only wrap SSS + soft Reinhard light compression
        // (prevents over-glowing skin right next to high-intensity lanterns!)
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             vec3 _irN = normalize(geometryNormal + vec3(1e-5));
             vec3 _irV = normalize(geometryViewDir + vec3(1e-5));
             float _irNdV = clamp(dot(_irN, _irV), 0.0, 1.0);
             vec3 _irSssAccum = vec3(0.0);

             #if NUM_DIR_LIGHTS > 0
               for (int _di = 0; _di < NUM_DIR_LIGHTS; _di++) {
                 vec3 _irL = normalize(directionalLights[_di].direction + vec3(1e-5));
                 float _irNdL = dot(_irN, _irL);
                 // Strictly concentrated along the shadow terminator (never washes out front-lit skin)
                 float _irTerm = exp(-pow((_irNdL - 0.02) / max(0.18, uIrSssWrap), 2.0)) * (1.0 - smoothstep(0.18, 0.72, _irNdL));
                 float _irBack = pow(clamp(dot(_irV, normalize(-_irL + _irN * 0.45 + vec3(1e-5))), 0.0, 1.0), 3.4) * 0.28;
                 vec3 _irLCol = directionalLights[_di].color / (vec3(1.0) + directionalLights[_di].color * 0.65);
                 _irSssAccum += _irLCol * (_irTerm * 0.78 + _irBack);
               }
             #endif

             #if NUM_POINT_LIGHTS > 0
               for (int _pi = 0; _pi < NUM_POINT_LIGHTS; _pi++) {
                 vec3 _irLV = pointLights[_pi].position - geometryPosition;
                 float _irDist = length(_irLV);
                 vec3 _irL = _irLV / max(_irDist, 1e-4);
                 float _irAtten = getDistanceAttenuation(_irDist, pointLights[_pi].distance, pointLights[_pi].decay);
                 float _irNdL = dot(_irN, _irL);
                 float _irTerm = exp(-pow((_irNdL - 0.02) / max(0.18, uIrSssWrap), 2.0)) * (1.0 - smoothstep(0.16, 0.68, _irNdL));
                 float _irBack = pow(clamp(dot(_irV, normalize(-_irL + _irN * 0.45 + vec3(1e-5))), 0.0, 1.0), 3.2) * 0.24;
                 vec3 _irPCol = pointLights[_pi].color * _irAtten;
                 // Soft compress high-intensity lantern proximity so cheeks/hands never turn neon orange
                 _irPCol = _irPCol / (vec3(1.0) + _irPCol * 0.95);
                 _irSssAccum += _irPCol * (_irTerm * 0.72 + _irBack);
               }
             #endif

             vec3 _irSssSoft = _irSssAccum / (vec3(1.0) + _irSssAccum * 1.15);
             vec3 _irSssContrib = min(_irSssSoft * uIrSssColor * diffuseColor.rgb * uIrSssStrength, vec3(0.42));
             reflectedLight.directDiffuse += _irSssContrib;

             // Subtle grazing skin peach-fuzz / silhouette separation rim
             float _irRim = pow(max(0.0001, 1.0 - _irNdV), 3.8);
             float _irUpMask = smoothstep(-0.25, 0.75, vIrWorldNormal.y);
             reflectedLight.indirectSpecular += min(uIrRimColor * _irRim * (0.45 + 0.55 * _irUpMask) * uIrRimStrength * (0.35 + 0.65 * diffuseColor.rgb), vec3(0.32));
           }`,
        );
      },
      `unreal-char-${kind}-v2`,
    );
    return true;
  }

  if (kind === 'cloth') {
    material.roughness = Math.max(0.72, material.roughness || 0.86);
    chainOnBeforeCompile(
      material,
      (shader) => {
        shader.uniforms.uIrSheenStrength = { value: 0.28 * rimStrength };
        shader.uniforms.uIrRimTint = { value: rimColor.clone() };

        injectWorldVaryings(shader);

        shader.fragmentShader =
          FRAG_COMMON_HELPERS +
          `uniform float uIrSheenStrength;\nuniform vec3 uIrRimTint;\n` +
          shader.fragmentShader;

        // Micro-weave fabric roughness modulation
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float _irWeave = _irCharMicro(vIrWorldPos * 64.0);
           roughnessFactor = clamp(roughnessFactor + (_irWeave - 0.5) * 0.12, 0.58, 0.98);`,
        );

        // Charlie / velvet grazing cloth sheen + crisp silhouette separation on dark greatcoats
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             vec3 _irN = normalize(geometryNormal + vec3(1e-5));
             vec3 _irV = normalize(geometryViewDir + vec3(1e-5));
             float _irNdV = clamp(dot(_irN, _irV), 0.0, 1.0);
             float _irSinT = sqrt(max(0.0001, 1.0 - _irNdV * _irNdV));
             float _irVelvet = pow(_irSinT, 2.8);
             vec3 _irSheenTint = mix(diffuseColor.rgb + vec3(0.07), uIrRimTint, 0.30);
             vec3 _irLightBias = vec3(0.24);
             #if NUM_DIR_LIGHTS > 0
               float _irKeyMask = clamp(dot(_irN, normalize(directionalLights[0].direction + vec3(1e-5))) * 0.5 + 0.5, 0.0, 1.0);
               _irLightBias += (directionalLights[0].color / (vec3(1.0) + directionalLights[0].color * 0.5)) * (0.24 + 0.50 * _irKeyMask);
             #endif
             #if NUM_POINT_LIGHTS > 0
               vec3 _irPLV = pointLights[0].position - geometryPosition;
               float _irPDist = length(_irPLV);
               float _irPAtten = getDistanceAttenuation(_irPDist, pointLights[0].distance, pointLights[0].decay);
               vec3 _irPCol = pointLights[0].color * _irPAtten;
               _irLightBias += (_irPCol / (vec3(1.0) + _irPCol * 0.85)) * 0.34;
             #endif
             reflectedLight.indirectSpecular += min(_irSheenTint * _irLightBias * _irVelvet * uIrSheenStrength, vec3(0.45));
           }`,
        );
      },
      'unreal-char-cloth-v2',
    );
    return true;
  }

  if (kind === 'hair') {
    material.roughness = Math.max(0.44, Math.min(0.72, material.roughness || 0.58));
    chainOnBeforeCompile(
      material,
      (shader) => {
        shader.uniforms.uIrHairSheen = { value: 0.18 * rimStrength };

        injectWorldVaryings(shader);

        shader.fragmentShader =
          FRAG_COMMON_HELPERS +
          `uniform float uIrHairSheen;\n` +
          shader.fragmentShader;

        // Kajiya-Kay-inspired shifted anisotropic strand specular highlight (soft-compressed)
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             vec3 _irN = normalize(geometryNormal + vec3(1e-5));
             vec3 _irV = normalize(geometryViewDir + vec3(1e-5));
             vec3 _irUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz + vec3(1e-5));
             vec3 _irT = normalize(_irUpV - _irN * dot(_irUpV, _irN) + vec3(1e-5));
             float _irStrandShift = (_irCharMicro(vec3(vIrWorldPos.x * 55.0, vIrWorldPos.y * 10.0, vIrWorldPos.z * 55.0)) - 0.5) * 0.20;
             vec3 _irT1 = normalize(_irT + _irN * (_irStrandShift - 0.08) + vec3(1e-5));
             vec3 _irT2 = normalize(_irT + _irN * (_irStrandShift + 0.14) + vec3(1e-5));

             vec3 _irHairSpec = vec3(0.0);
             #if NUM_DIR_LIGHTS > 0
               {
                 vec3 _irL = normalize(directionalLights[0].direction + vec3(1e-5));
                 vec3 _irH = normalize(_irL + _irV + vec3(1e-5));
                 float _irSinTH1 = sqrt(max(0.0001, 1.0 - dot(_irT1, _irH) * dot(_irT1, _irH)));
                 float _irSinTH2 = sqrt(max(0.0001, 1.0 - dot(_irT2, _irH) * dot(_irT2, _irH)));
                 float _irVis = smoothstep(-0.10, 0.38, dot(_irN, _irL));
                 float _irP1 = pow(_irSinTH1, 42.0) * 0.42;
                 float _irP2 = pow(_irSinTH2, 16.0) * 0.28;
                 vec3 _irLCol = directionalLights[0].color / (vec3(1.0) + directionalLights[0].color * 0.6);
                 _irHairSpec += _irLCol * _irVis * (vec3(_irP1) + (diffuseColor.rgb + vec3(0.10, 0.06, 0.04)) * _irP2);
               }
             #endif
             #if NUM_POINT_LIGHTS > 0
               {
                 vec3 _irLV = pointLights[0].position - geometryPosition;
                 float _irDist = length(_irLV);
                 vec3 _irL = _irLV / max(_irDist, 1e-4);
                 float _irAtten = getDistanceAttenuation(_irDist, pointLights[0].distance, pointLights[0].decay);
                 vec3 _irH = normalize(_irL + _irV + vec3(1e-5));
                 float _irSinTH = sqrt(max(0.0001, 1.0 - dot(_irT1, _irH) * dot(_irT1, _irH)));
                 float _irVis = smoothstep(-0.10, 0.38, dot(_irN, _irL));
                 vec3 _irPCol = pointLights[0].color * _irAtten;
                 _irPCol = _irPCol / (vec3(1.0) + _irPCol * 1.15);
                 _irHairSpec += _irPCol * _irVis * pow(_irSinTH, 32.0) * 0.36;
               }
             #endif

             reflectedLight.directSpecular += min(_irHairSpec * uIrHairSheen, vec3(0.35));
           }`,
        );
      },
      'unreal-char-hair-v2',
    );
    return true;
  }

  if (kind === 'eye') {
    material.roughness = Math.min(0.14, material.roughness || 0.12);
    material.metalness = 0.0;
    material.envMapIntensity = Math.max(1.35, material.envMapIntensity || 1.35);

    chainOnBeforeCompile(
      material,
      (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             vec3 _irN = normalize(geometryNormal + vec3(1e-5));
             vec3 _irV = normalize(geometryViewDir + vec3(1e-5));
             float _irNdV = clamp(dot(_irN, _irV), 0.0, 1.0);
             float _irCorneaFres = pow(max(0.0001, 1.0 - _irNdV), 4.0) * 0.35;
             vec3 _irGlint = vec3(0.0);
             #if NUM_DIR_LIGHTS > 0
               {
                 vec3 _irH = normalize(normalize(directionalLights[0].direction + vec3(1e-5)) + _irV + vec3(1e-5));
                 float _irSpec = pow(max(0.0001, dot(_irN, _irH)), 220.0);
                 _irGlint += directionalLights[0].color * _irSpec * 1.65;
               }
             #endif
             #if NUM_POINT_LIGHTS > 0
               {
                 vec3 _irLV = pointLights[0].position - geometryPosition;
                 float _irDist = length(_irLV);
                 float _irAtten = getDistanceAttenuation(_irDist, pointLights[0].distance, pointLights[0].decay);
                 vec3 _irH = normalize((_irLV / max(_irDist, 1e-4)) + _irV + vec3(1e-5));
                 float _irSpec = pow(max(0.0001, dot(_irN, _irH)), 180.0);
                 _irGlint += pointLights[0].color * _irAtten * _irSpec * 1.45;
               }
             #endif
             // Subtle upper catchlight so eyes always sparkle even in low-key dramatic shots
             vec3 _irCatchH = normalize(normalize(vec3(0.22, 0.55, 0.80)) + _irV + vec3(1e-5));
             _irGlint += vec3(0.95, 0.90, 0.82) * pow(max(0.0001, dot(_irN, _irCatchH)), 160.0) * 0.55;
             reflectedLight.directSpecular += min(_irGlint + vec3(_irCorneaFres), vec3(2.4));
           }`,
        );
      },
      'unreal-char-eye-v1',
    );
    return true;
  }

  if (kind === 'leather') {
    material.roughness = Math.max(0.38, Math.min(0.68, material.roughness || 0.52));
    chainOnBeforeCompile(
      material,
      (shader) => {
        injectWorldVaryings(shader);
        shader.fragmentShader = FRAG_COMMON_HELPERS + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float _irGrain = _irCharMicro(vIrWorldPos * 38.0);
           float _irCrease = _irCharMicro(vIrWorldPos * 12.0);
           roughnessFactor = clamp(roughnessFactor + (_irGrain - 0.5) * 0.14 + (_irCrease - 0.5) * 0.10, 0.28, 0.86);`,
        );
      },
      'unreal-char-leather-v2',
    );
    return true;
  }

  return false;
}

/**
 * Traverses a loaded human/creature model hierarchy and automatically enhances
 * skin (SSS), cloth (Charlie velvet sheen), hair (Kajiya-Kay specular),
 * eyes (corneal glint), leather, and returns the count of enhanced materials.
 */
export function enhanceCharacterHierarchy(
  root: THREE.Object3D,
  options: CharacterEnhancerOptions = {},
): number {
  let count = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (let i = 0; i < mats.length; i++) {
      const mat = mats[i];
      if (!mat) continue;
      const kind = options.forceKind ?? classifyCharacterMaterial(mat, obj.name);
      if (enhanceCharacterMaterial(mat, kind, options)) {
        count += 1;
      }
    }
  });
  return count;
}
