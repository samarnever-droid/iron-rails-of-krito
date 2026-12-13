import * as THREE from 'three';

/**
 * Strictly HDR NaN-safe stylized VFX ShaderMaterials with WebGL2 DepthTexture
 * soft particles & glowing scene-intersection contact rims.
 *
 * Every shader enforces:
 *  - pow(max(0.0001, x), p) and x * x for squares
 *  - sqrt(max(0.0, x))
 *  - normalize(v + vec3(1e-5))
 *  - clamp(col, vec3(0.0), vec3(8.0)) so UnrealBloomPass never blacks out on NaN/Inf.
 *
 * Adapted & extended from threejs-aaa-vfx-builder/assets/vfx-kit/VfxShaders.ts.
 */

export interface DepthSharedUniforms {
  tDepth: THREE.IUniform<THREE.DepthTexture | null>;
  uResolution: THREE.IUniform<THREE.Vector2>;
  uCameraNear: THREE.IUniform<number>;
  uCameraFar: THREE.IUniform<number>;
  uHasDepth: THREE.IUniform<number>;
}

export const DEPTH_FADE_GLSL = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 uResolution;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uHasDepth;

  float linearizeSceneDepth(float z) {
    float ndc = z * 2.0 - 1.0;
    return (2.0 * uCameraNear * uCameraFar) /
           max(0.0001, uCameraFar + uCameraNear - ndc * (uCameraFar - uCameraNear));
  }

  float getSceneDepthDiff() {
    if (uHasDepth < 0.5) return 99.0;
    vec2 suv = clamp(gl_FragCoord.xy / max(uResolution, vec2(1.0)), vec2(0.001), vec2(0.999));
    float rawScene = texture2D(tDepth, suv).r;
    float sceneZ = linearizeSceneDepth(rawScene);
    float fragZ = linearizeSceneDepth(gl_FragCoord.z);
    return max(0.0, sceneZ - fragZ);
  }
`;

export function makeDepthUniforms(depthShared?: DepthSharedUniforms | null): DepthSharedUniforms {
  if (depthShared) {
    return {
      tDepth: depthShared.tDepth,
      uResolution: depthShared.uResolution,
      uCameraNear: depthShared.uCameraNear,
      uCameraFar: depthShared.uCameraFar,
      uHasDepth: depthShared.uHasDepth,
    };
  }
  return {
    tDepth: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 240.0 },
    uHasDepth: { value: 0.0 },
  };
}

/**
 * Rebinds an existing ShaderMaterial's depth uniforms to a live DepthSharedUniforms
 * object from RenderPipeline without reallocating the material.
 */
export function bindDepthUniforms(
  mat: THREE.ShaderMaterial,
  depthShared: DepthSharedUniforms | null,
): void {
  if (!depthShared || !mat.uniforms.tDepth) return;
  mat.uniforms.tDepth = depthShared.tDepth;
  mat.uniforms.uResolution = depthShared.uResolution;
  mat.uniforms.uCameraNear = depthShared.uCameraNear;
  mat.uniforms.uCameraFar = depthShared.uCameraFar;
  mat.uniforms.uHasDepth = depthShared.uHasDepth;
}

export interface GroundVortexOptions {
  flowTex?: THREE.Texture | null;
  colorOuter?: THREE.ColorRepresentation;
  colorMid?: THREE.ColorRepresentation;
  colorInner?: THREE.ColorRepresentation;
  colorHot?: THREE.ColorRepresentation;
  swirlTwist?: number;
  spinSpeed?: number;
  radialSpeed?: number;
  flowStrength?: number;
  noiseScaleU?: number;
  noiseScaleV?: number;
  innerFade?: number;
  outerFade?: number;
  serration?: number;
  hdrBoost?: number;
  additive?: boolean;
}

/**
 * Polar-twisted stylized shockwave / blast crown / stomp crack disc with 2-phase
 * curl flowmap advection and hot dissolve rim. Pair with createPolarRingGeometry().
 */
export function createGroundVortexMaterial(
  noiseTex: THREE.Texture,
  {
    flowTex = null,
    colorOuter = '#1a1614',
    colorMid = '#ff5a1f',
    colorInner = '#ff9e3d',
    colorHot = '#fff4c4',
    swirlTwist = 1.6,
    spinSpeed = 1.1,
    radialSpeed = 0.55,
    flowStrength = 0.14,
    noiseScaleU = 3.0,
    noiseScaleV = 1.8,
    innerFade = 0.08,
    outerFade = 0.96,
    serration = 0.22,
    hdrBoost = 1.85,
    additive = false,
  }: GroundVortexOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uNoise: { value: noiseTex },
      uFlow: { value: flowTex ?? noiseTex },
      uUseFlow: { value: flowTex ? 1.0 : 0.0 },
      uFlowStrength: { value: flowStrength },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uDissolve: { value: 0 },
      uSwirlTwist: { value: swirlTwist },
      uSpinSpeed: { value: spinSpeed },
      uRadialSpeed: { value: radialSpeed },
      uScaleUV: { value: new THREE.Vector2(noiseScaleU, noiseScaleV) },
      uFades: { value: new THREE.Vector2(innerFade, outerFade) },
      uSerration: { value: serration },
      uHdrBoost: { value: hdrBoost },
      uColorOuter: { value: new THREE.Color(colorOuter) },
      uColorMid: { value: new THREE.Color(colorMid) },
      uColorInner: { value: new THREE.Color(colorInner) },
      uColorHot: { value: new THREE.Color(colorHot) },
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
      uniform sampler2D uFlow;
      uniform float uUseFlow;
      uniform float uFlowStrength;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uDissolve;
      uniform float uSwirlTwist;
      uniform float uSpinSpeed;
      uniform float uRadialSpeed;
      uniform vec2 uScaleUV;
      uniform vec2 uFades;
      uniform float uSerration;
      uniform float uHdrBoost;
      uniform vec3 uColorOuter;
      uniform vec3 uColorMid;
      uniform vec3 uColorInner;
      uniform vec3 uColorHot;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.001) discard;
        float angle = vUv.x;
        float rad = clamp(vUv.y, 0.0, 1.0);

        float twist = pow(max(0.0001, 1.0 - rad), 1.35) * uSwirlTwist;
        vec2 baseUV = vec2(angle * uScaleUV.x + twist - uTime * uSpinSpeed, rad * uScaleUV.y + uTime * uRadialSpeed);

        vec4 n1;
        if (uUseFlow > 0.5) {
          vec2 flowVec = (texture2D(uFlow, vec2(angle * 2.0, rad * 1.5)).rg * 2.0 - 1.0) * uFlowStrength;
          float fTime = uTime * 0.65;
          float p0 = fract(fTime);
          float p1 = fract(fTime + 0.5);
          float blend = abs(p0 * 2.0 - 1.0);
          n1 = mix(texture2D(uNoise, baseUV + flowVec * p0), texture2D(uNoise, baseUV + flowVec * p1), blend);
        } else {
          n1 = texture2D(uNoise, baseUV);
        }

        vec2 warpUV = vec2(
          angle * (uScaleUV.x * 1.5) + twist * 1.3 - uTime * (uSpinSpeed * 1.25) + (n1.r - 0.5) * 0.24,
          rad * (uScaleUV.y * 1.35) - uTime * (uRadialSpeed * 0.6) + (n1.g - 0.5) * 0.16
        );
        vec4 n2 = texture2D(uNoise, warpUV);

        float rDist = rad + (n2.g - 0.45) * uSerration + (n1.b - 0.4) * (uSerration * 0.65);
        float radialMask = smoothstep(uFades.x, uFades.x + 0.14, rDist) *
                           (1.0 - smoothstep(uFades.y - 0.18, uFades.y, rDist));

        float energy = clamp(n1.r * 0.42 + n2.g * 0.36 + n1.b * 0.32, 0.0, 1.0) * radialMask;
        float mask = smoothstep(uDissolve, uDissolve + 0.16, energy);
        float erodeEdge = smoothstep(uDissolve, uDissolve + 0.04, energy) *
                          (1.0 - smoothstep(uDissolve + 0.04, uDissolve + 0.16, energy));

        vec3 col = mix(uColorOuter, uColorMid, smoothstep(0.14, 0.48, energy));
        col = mix(col, uColorInner, smoothstep(0.48, 0.78, energy));
        col = mix(col, uColorHot * uHdrBoost, smoothstep(0.78, 0.96, energy));
        col += uColorHot * erodeEdge * uHdrBoost * 0.85;
        col = clamp(col, vec3(0.0), vec3(6.5));

        float alpha = clamp(mask * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export interface EnergyRibbonOptions {
  colorOuter?: THREE.ColorRepresentation;
  colorMid?: THREE.ColorRepresentation;
  colorHot?: THREE.ColorRepresentation;
  scrollSpeed?: number;
  hdrBoost?: number;
  additive?: boolean;
}

/**
 * Calligraphic sweeping ribbon shader for twin-blade cleave arcs, knife glints, and aerial wind trails.
 */
export function createEnergyRibbonMaterial(
  noiseTex: THREE.Texture,
  {
    colorOuter = '#3d1418',
    colorMid = '#d8e4f0',
    colorHot = '#ffe28a',
    scrollSpeed = 2.4,
    hdrBoost = 2.1,
    additive = true,
  }: EnergyRibbonOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uNoise: { value: noiseTex },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uDissolve: { value: 0 },
      uHeadProgress: { value: 1 },
      uScrollSpeed: { value: scrollSpeed },
      uHdrBoost: { value: hdrBoost },
      uColorOuter: { value: new THREE.Color(colorOuter) },
      uColorMid: { value: new THREE.Color(colorMid) },
      uColorHot: { value: new THREE.Color(colorHot) },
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
      uniform float uDissolve;
      uniform float uHeadProgress;
      uniform float uScrollSpeed;
      uniform float uHdrBoost;
      uniform vec3 uColorOuter;
      uniform vec3 uColorMid;
      uniform vec3 uColorHot;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.001) discard;
        if (vUv.x > uHeadProgress + 0.04) discard;

        vec2 uv1 = vec2(vUv.x * 2.4 - uTime * uScrollSpeed, vUv.y * 1.15);
        vec4 n = texture2D(uNoise, uv1);

        float headCutoff = 1.0 - smoothstep(max(0.0, uHeadProgress - 0.08), uHeadProgress + 0.02, vUv.x);
        float endFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.80, 1.0, vUv.x)) * headCutoff;
        float crossCenter = clamp(1.0 - abs(vUv.y * 2.0 - 1.0), 0.0, 1.0);
        float coreBand = pow(max(0.0001, crossCenter), 1.65);
        // Razor leading blade edge bias toward outer radius (vUv.y near 0.78)
        float edgeDelta = (vUv.y - 0.76) * 6.5;
        float razorEdge = exp(-(edgeDelta * edgeDelta)) * 0.58;

        float energy = clamp((coreBand * 0.65 + razorEdge + n.g * 0.34 + n.b * 0.26) * endFade, 0.0, 1.0);
        float mask = smoothstep(uDissolve, uDissolve + 0.18, energy);

        vec3 col = mix(uColorOuter, uColorMid, smoothstep(0.16, 0.54, energy));
        col = mix(col, uColorHot * uHdrBoost, smoothstep(0.56, 0.88, energy));
        col = clamp(col, vec3(0.0), vec3(7.0));

        float alpha = clamp(mask * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export interface SoftSmokeOptions {
  depthShared?: DepthSharedUniforms | null;
  colorShadow?: THREE.ColorRepresentation;
  colorLit?: THREE.ColorRepresentation;
  softRange?: number;
}

/**
 * Depth-softened painterly cel-smoke material for instanced billboards (pyroclastic fireballs,
 * steam wakes, titan evaporation columns, collapsing dust curtains).
 * Supports per-instance `aParam` (x = opacity, y = dissolve, z = heat 0..1, w = rotation)
 * AND `instanceColor`!
 */
export function createInstancedSoftSmokeMaterial(
  smokeTex: THREE.Texture,
  {
    depthShared = null,
    colorShadow = '#24201e',
    colorLit = '#dce6ee',
    softRange = 0.85,
  }: SoftSmokeOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      ...makeDepthUniforms(depthShared),
      uSmoke: { value: smokeTex },
      uSoftRange: { value: softRange },
      uColorShadow: { value: new THREE.Color(colorShadow) },
      uColorLit: { value: new THREE.Color(colorLit) },
      uColorFire: { value: new THREE.Color('#ff5a1f') },
      uColorCore: { value: new THREE.Color('#fff4c4') },
      uHdrBoost: { value: 2.6 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aParam;
      varying vec2 vUv;
      varying vec4 vParam;
      varying vec3 vTint;

      void main() {
        vParam = aParam;
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #else
          vTint = vec3(1.0);
        #endif

        float ang = aParam.w;
        float ca = cos(ang);
        float sa = sin(ang);
        vec2 cUv = uv - 0.5;
        vUv = vec2(cUv.x * ca - cUv.y * sa, cUv.x * sa + cUv.y * ca) + 0.5;

        // World-space camera-facing billboard extracted from instanceMatrix translation + scale
        vec3 instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float sx = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
        float sy = length(vec3(instanceMatrix[1][0], instanceMatrix[1][1], instanceMatrix[1][2]));

        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 worldPos = instOrigin + camRight * (position.x * sx) + camUp * (position.y * sy);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${DEPTH_FADE_GLSL}
      uniform sampler2D uSmoke;
      uniform float uSoftRange;
      uniform vec3 uColorShadow;
      uniform vec3 uColorLit;
      uniform vec3 uColorFire;
      uniform vec3 uColorCore;
      uniform float uHdrBoost;
      varying vec2 vUv;
      varying vec4 vParam;
      varying vec3 vTint;

      void main() {
        float opacity = vParam.x;
        if (opacity <= 0.004) discard;
        if (vUv.x < 0.0 || vUv.x > 1.0 || vUv.y < 0.0 || vUv.y > 1.0) discard;

        vec4 s = texture2D(uSmoke, vUv);
        float dissolve = clamp(vParam.y, 0.0, 0.96);
        float heat = clamp(vParam.z, 0.0, 1.0);

        float shape = smoothstep(dissolve, dissolve + 0.26, s.a);
        float softFade = smoothstep(0.0, max(0.01, uSoftRange), getSceneDepthDiff());
        float alpha = clamp(shape * softFade * opacity, 0.0, 1.0);
        if (alpha < 0.01) discard;

        // Painterly top-lit smoke base
        vec3 smokeCol = mix(uColorShadow, uColorLit, smoothstep(0.22, 0.78, s.r)) * vTint;

        // Pyroclastic fire core glow for explosions/cannon fireballs (heat > 0)
        float coreMask = smoothstep(0.32, 0.85, s.g * 0.55 + s.a * 0.55) * heat;
        float hotMask = smoothstep(0.62, 0.94, s.b * 0.5 + s.a * 0.65) * heat * heat;
        vec3 fireCol = mix(uColorFire * 1.45, uColorCore * uHdrBoost, hotMask);

        vec3 col = mix(smokeCol, fireCol, clamp(coreMask * 1.25, 0.0, 1.0));
        col = clamp(col, vec3(0.0), vec3(6.5));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Depth-softened additive star-glint instanced billboard shader for sparks, embers,
 * golden dust motes, steel anchor bursts, and velocity-stretched cinder streaks.
 * Uses per-instance `aParam` (x = opacity, y = hdrScale, z = stretchRatio, w = roll).
 */
export function createInstancedGlintMaterial(
  glintTex: THREE.Texture,
  depthShared?: DepthSharedUniforms | null,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      ...makeDepthUniforms(depthShared),
      uGlint: { value: glintTex },
      uSoftRange: { value: 0.35 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aParam;
      varying vec2 vUv;
      varying vec4 vParam;
      varying vec3 vColor;

      void main() {
        vUv = uv;
        vParam = aParam;
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(1.0);
        #endif

        // If stretchRatio (z) > 0.5, orient using instanceMatrix directly (stretched streak along velocity);
        // otherwise billboard cleanly to camera.
        vec3 worldPos;
        if (aParam.z > 0.5) {
          worldPos = (instanceMatrix * vec4(position, 1.0)).xyz;
        } else {
          vec3 instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float sx = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
          float sy = length(vec3(instanceMatrix[1][0], instanceMatrix[1][1], instanceMatrix[1][2]));
          float ang = aParam.w;
          float ca = cos(ang);
          float sa = sin(ang);
          vec2 rp = vec2(position.x * ca - position.y * sa, position.x * sa + position.y * ca);
          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          worldPos = instOrigin + camRight * (rp.x * sx) + camUp * (rp.y * sy);
        }

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${DEPTH_FADE_GLSL}
      uniform sampler2D uGlint;
      uniform float uSoftRange;
      varying vec2 vUv;
      varying vec4 vParam;
      varying vec3 vColor;

      void main() {
        float opacity = vParam.x;
        if (opacity <= 0.004) discard;
        vec4 g = texture2D(uGlint, vUv);
        float softFade = smoothstep(0.0, max(0.01, uSoftRange), getSceneDepthDiff());
        float alpha = clamp(g.a * opacity * softFade, 0.0, 1.0);
        if (alpha < 0.008) discard;

        float hdr = clamp(vParam.y, 0.5, 4.5);
        vec3 col = clamp(vColor * g.rgb * hdr, vec3(0.0), vec3(7.5));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export type SdfSigilStyle = 0 | 1 | 2 | 3 | 4 | 5;

export interface SdfSigilOptions {
  style?: SdfSigilStyle;
  coreColor?: THREE.ColorRepresentation;
  primaryColor?: THREE.ColorRepresentation;
  secondaryColor?: THREE.ColorRepresentation;
  spinDir?: number;
}

/**
 * Texture-free procedural SDF reticle / flash burst / Gold-Ring impact sigil shader.
 */
export function createSdfSigilMaterial({
  style = 1,
  coreColor = '#fff8dc',
  primaryColor = '#f4c44e',
  secondaryColor = '#ff5a1f',
  spinDir = 1.0,
}: SdfSigilOptions = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1 },
      uStyle: { value: style },
      uSpinDir: { value: spinDir },
      uCoreColor: { value: new THREE.Color(coreColor) },
      uPrimaryColor: { value: new THREE.Color(primaryColor) },
      uSecondaryColor: { value: new THREE.Color(secondaryColor) },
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
      uniform float uStyle;
      uniform float uSpinDir;
      uniform vec3 uCoreColor;
      uniform vec3 uPrimaryColor;
      uniform vec3 uSecondaryColor;
      varying vec2 vUv;

      float sdPolygon(vec2 p, float r, float n) {
        float a = atan(p.y, p.x);
        float seg = 6.2831853 / max(n, 3.0);
        return cos(floor(0.5 + a / seg) * seg - a) * length(p) - r;
      }

      float glowLine(float d, float sharp) {
        float x = d * sharp;
        return exp(-(x * x));
      }

      void main() {
        if (uIntensity <= 0.001) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.02) discard;

        float a0 = atan(p.y, p.x);
        float rot1 = uTime * 2.0 * uSpinDir;
        float rot2 = -uTime * 2.9 * uSpinDir;
        vec2 p1 = vec2(p.x * cos(rot1) - p.y * sin(rot1), p.x * sin(rot1) + p.y * cos(rot1));
        vec2 p2 = vec2(p.x * cos(rot2) - p.y * sin(rot2), p.x * sin(rot2) + p.y * cos(rot2));

        float line = 0.0;
        float accent = 0.0;

        if (uStyle < 0.5) {
          line = glowLine(abs(sdPolygon(p1, 0.72, 6.0)), 26.0) * 1.1 +
                 glowLine(abs(sdPolygon(p2, 0.48, 6.0)), 30.0) * 0.85 +
                 glowLine(r - 0.88, 28.0) * 0.7;
          accent = smoothstep(0.92, 0.99, cos(atan(p1.y, p1.x) * 6.0)) *
                   smoothstep(0.46, 0.52, r) * (1.0 - smoothstep(0.84, 0.92, r)) * 1.2;
        } else if (uStyle < 1.5) {
          // Brass industrial compass / Gold-Ring sever dial
          float teeth = smoothstep(0.45, 0.75, cos(atan(p1.y, p1.x) * 12.0)) *
                        smoothstep(0.76, 0.81, r) * (1.0 - smoothstep(0.90, 0.94, r));
          line = glowLine(r - 0.82, 30.0) + glowLine(r - 0.58, 34.0) * 0.85 + teeth * 0.95;
          accent = (exp(-abs(p2.x) * 34.0) + exp(-abs(p2.y) * 34.0)) * (1.0 - smoothstep(0.42, 0.88, r));
        } else if (uStyle < 2.5) {
          // Crossed steel glint star
          float cross1 = exp(-abs(p1.x) * 28.0) * (1.0 - smoothstep(0.12, 0.96, abs(p1.y)));
          float cross2 = exp(-abs(p1.y) * 28.0) * (1.0 - smoothstep(0.12, 0.96, abs(p1.x)));
          float core = exp(-r * r * 18.0);
          line = (cross1 + cross2) * 1.35 + glowLine(r - 0.72, 24.0) * 0.8;
          accent = core * 1.5;
        } else {
          // Radial artillery warning corona
          float corona = glowLine(r - 0.68, 20.0) * (0.75 + 0.35 * sin(a0 * 8.0 + uTime * 6.0));
          line = corona * 1.25 + glowLine(r - 0.88, 26.0) * 0.7;
          accent = glowLine(r - 0.45, 24.0) * 1.05;
        }

        float edgeFade = 1.0 - smoothstep(0.92, 1.0, r);
        vec3 col = uPrimaryColor * line * 1.35 + uSecondaryColor * accent * 1.45 +
                   uCoreColor * max(line, accent) * 0.55;
        col = clamp(col * uIntensity, vec3(0.0), vec3(7.5));
        float alpha = clamp((line + accent) * edgeFade * uIntensity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}
