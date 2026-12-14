import * as THREE from 'three';
import {
  DEPTH_FADE_GLSL,
  makeDepthUniforms,
  type DepthSharedUniforms,
} from '../vfx/kit/VfxShaders';

export interface VolumetricGodRayOptions {
  colorTop?: THREE.ColorRepresentation;
  colorBottom?: THREE.ColorRepresentation;
  intensity?: number;
  dustScale?: number;
  scrollSpeed?: number;
  depthShared?: DepthSharedUniforms | null;
}

/**
 * True Unreal-style volumetric god-ray light shaft cone shader:
 * - Soft view-angle Fresnel edge fade (zero hard polygon silhouettes!)
 * - Dual-layer animated FBM dust motes drifting through the beam
 * - Axial vertical attenuation + depth-buffer soft floor intersection
 */
export function createVolumetricGodRayMaterial(
  options: VolumetricGodRayOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      ...makeDepthUniforms(options.depthShared),
      uTime: { value: 0 },
      uIntensity: { value: options.intensity ?? 0.36 },
      uDustScale: { value: options.dustScale ?? 2.8 },
      uScrollSpeed: { value: options.scrollSpeed ?? 0.14 },
      uColorTop: { value: new THREE.Color(options.colorTop ?? '#ffd28a') },
      uColorBottom: { value: new THREE.Color(options.colorBottom ?? '#e88b44') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal + vec3(1e-5));
        vViewDir = normalize(cameraPosition - wp.xyz + vec3(1e-5));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${DEPTH_FADE_GLSL}
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDustScale;
      uniform float uScrollSpeed;
      uniform vec3 uColorTop;
      uniform vec3 uColorBottom;

      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      float rayHash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      float rayNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(rayHash(i), rayHash(i + vec2(1.0, 0.0)), u.x),
          mix(rayHash(i + vec2(0.0, 1.0)), rayHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        if (uIntensity <= 0.002) discard;

        // Soft Fresnel fade hides cone edges at grazing viewing angles
        float ndotv = clamp(abs(dot(normalize(vNormalW + vec3(1e-5)), normalize(vViewDir + vec3(1e-5)))), 0.0, 1.0);
        float edgeSoft = pow(max(0.0001, ndotv), 1.85);

        // Smooth top emission collar and bottom volumetric dissipation
        float axial = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.42, 1.0, vUv.y));

        // Dual-layer volumetric dust streaks & drifting turbulence
        vec2 dustUv1 = vec2(vUv.x * uDustScale * 2.0 + uTime * uScrollSpeed * 0.4, vUv.y * uDustScale - uTime * uScrollSpeed);
        vec2 dustUv2 = vec2(vUv.x * uDustScale * 3.4 - uTime * uScrollSpeed * 0.25, vUv.y * uDustScale * 1.8 - uTime * uScrollSpeed * 0.65);
        float n1 = rayNoise(dustUv1);
        float n2 = rayNoise(dustUv2);
        // Subtle vertical light striations inside the shaft
        float striations = 0.78 + 0.22 * sin(vUv.x * 25.1327 + n1 * 2.2);
        float dust = (0.58 + 0.42 * (n1 * 0.6 + n2 * 0.4)) * striations;

        // Soft camera near-plane fade & depth-buffer scene intersection fade
        float camDist = length(cameraPosition - vWorldPos);
        float nearFade = smoothstep(0.65, 2.2, camDist);
        float softDepth = smoothstep(0.0, 0.95, getSceneDepthDiff());

        float alpha = clamp(edgeSoft * axial * dust * nearFade * softDepth * uIntensity, 0.0, 0.52);
        if (alpha < 0.005) discard;

        vec3 col = mix(uColorTop, uColorBottom, clamp(vUv.y, 0.0, 1.0));
        col *= 0.85 + 0.45 * (1.0 - vUv.y);
        col = clamp(col, vec3(0.0), vec3(2.8));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export interface VolumetricSteamPlumeOptions {
  colorShadow?: THREE.ColorRepresentation;
  colorLit?: THREE.ColorRepresentation;
  colorBacklight?: THREE.ColorRepresentation;
  opacity?: number;
  backlightStrength?: number;
  depthShared?: DepthSharedUniforms | null;
}

/**
 * Volumetric swirling FBM steam / locomotive boiler smoke plume billboard shader
 * with directional backlit Mie silver-lining & warm furnace ember under-scatter.
 */
export function createVolumetricSteamPlumeMaterial(
  options: VolumetricSteamPlumeOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      ...makeDepthUniforms(options.depthShared),
      uTime: { value: 0 },
      uOpacity: { value: options.opacity ?? 0.62 },
      uBacklightStrength: { value: options.backlightStrength ?? 0.45 },
      uColorShadow: { value: new THREE.Color(options.colorShadow ?? '#231f1e') },
      uColorLit: { value: new THREE.Color(options.colorLit ?? '#9aa4ad') },
      uColorBacklight: { value: new THREE.Color(options.colorBacklight ?? '#f09446') },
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
      uniform float uOpacity;
      uniform float uBacklightStrength;
      uniform vec3 uColorShadow;
      uniform vec3 uColorLit;
      uniform vec3 uColorBacklight;
      varying vec2 vUv;

      float stHash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      float stNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(stHash(i), stHash(i + vec2(1.0, 0.0)), u.x),
          mix(stHash(i + vec2(0.0, 1.0)), stHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float stFbm(vec2 p) {
        float v = 0.0;
        float a = 0.54;
        for (int i = 0; i < 3; i++) {
          v += a * stNoise(p);
          p = p * 2.1 + vec2(4.2, -1.8);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        if (uOpacity <= 0.004) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r >= 1.0) discard;

        // Swirl UVs upward like pressurized locomotive/Gas Rig steam
        float swirl = stFbm(vUv * 2.8 + vec2(0.0, -uTime * 0.55));
        float density = stFbm(vUv * 4.2 + vec2((swirl - 0.5) * 0.65, -uTime * 0.9));

        float radial = smoothstep(1.0, 0.24, r + (density - 0.5) * 0.36);
        float softDepth = smoothstep(0.0, 0.85, getSceneDepthDiff());
        float alpha = clamp(radial * smoothstep(0.22, 0.78, density) * softDepth * uOpacity, 0.0, 0.88);
        if (alpha < 0.008) discard;

        // Top-lit volumetric shading + warm backlit rim scatter around thin edges
        float topLight = clamp(0.45 + p.y * 0.35 + (density - 0.45) * 0.55, 0.0, 1.0);
        float rimScatter = smoothstep(0.25, 0.85, r) * (1.0 - smoothstep(0.85, 1.0, r)) * uBacklightStrength;
        vec3 col = mix(uColorShadow, uColorLit, topLight);
        col += uColorBacklight * rimScatter * (0.45 + 0.55 * swirl);
        col = clamp(col, vec3(0.0), vec3(4.0));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export interface AnimatedEmberOptions {
  coreColor?: THREE.ColorRepresentation;
  edgeColor?: THREE.ColorRepresentation;
  hdrIntensity?: number;
  depthShared?: DepthSharedUniforms | null;
}

/**
 * Animated ember & furnace spark shader with blackbody white-gold core to deep crimson rim,
 * organic flicker pulse, and soft depth fade.
 */
export function createAnimatedEmberSparkMaterial(
  options: AnimatedEmberOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      ...makeDepthUniforms(options.depthShared),
      uTime: { value: 0 },
      uHdrIntensity: { value: options.hdrIntensity ?? 2.4 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? '#fff0b8') },
      uEdgeColor: { value: new THREE.Color(options.edgeColor ?? '#ff5218') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vPhase = fract(sin(dot(wp.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${DEPTH_FADE_GLSL}
      uniform float uTime;
      uniform float uHdrIntensity;
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;
      varying float vPhase;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;

        float core = exp(-r2 * 10.5);
        float halo = exp(-r2 * 2.8) * 0.55;
        float flicker = 0.72 + 0.28 * sin(uTime * 11.0 + vPhase);
        float softDepth = smoothstep(0.0, 0.35, getSceneDepthDiff());

        vec3 col = mix(uEdgeColor, uCoreColor, smoothstep(0.18, 0.78, core));
        col *= (core * 1.45 + halo * 0.65) * uHdrIntensity * flicker;
        col = clamp(col, vec3(0.0), vec3(6.0));
        float alpha = clamp((core + halo * 0.6) * softDepth * flicker, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Localized rising thermal heat-haze shimmer ribbon/billboard shader for
 * hearth embers, locomotive boilers, and railway cannon barrels.
 */
export function createHeatHazePlumeMaterial(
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
      uIntensity: { value: 0.16 },
      uTint: { value: new THREE.Color('#ff9442') },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.x += sin(p.y * 5.0 - uTime * 7.5) * 0.045 * uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${DEPTH_FADE_GLSL}
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uTint;
      varying vec2 vUv;

      void main() {
        if (uIntensity <= 0.002) discard;
        float xFade = 1.0 - abs(vUv.x * 2.0 - 1.0);
        xFade = smoothstep(0.0, 0.75, xFade);
        float yFade = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float shimmer = 0.5 + 0.5 * sin(vUv.y * 28.0 - uTime * 11.0 + sin(vUv.x * 14.0) * 1.5);
        float softDepth = smoothstep(0.0, 0.55, getSceneDepthDiff());
        float alpha = clamp(xFade * yFade * shimmer * softDepth * uIntensity, 0.0, 0.26);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(clamp(uTint * (0.65 + 0.45 * shimmer), vec3(0.0), vec3(1.8)), alpha);
      }
    `,
  });
}
