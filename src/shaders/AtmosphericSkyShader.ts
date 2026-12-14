import * as THREE from 'three';

export interface AtmosphericSkyOptions {
  topColor?: THREE.ColorRepresentation;
  horizonColor?: THREE.ColorRepresentation;
  groundColor?: THREE.ColorRepresentation;
  sunColor?: THREE.ColorRepresentation;
  sunDir?: THREE.Vector3;
  skyTint?: THREE.ColorRepresentation;
  cloudDensity?: number;
  smogEmberGlow?: number;
}

const ATMOSPHERIC_SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
varying vec2 vUv;
void main() {
  vDir = normalize(position + vec3(1e-5));
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * Unreal Engine 5-inspired Rayleigh + Mie Twilight Atmospheric Sky Shader:
 * - Physical Rayleigh zenith/horizon airmass gradient
 * - Henyey-Greenstein Mie forward scattering aureole + crisp limb-darkened solar/lunar disc
 * - Procedural 4-octave domain-warped FBM industrial storm clouds with backlit silver-lining
 *   and warm under-lit horizon ember glow
 * - Seamless blend with painted canyon dusk panorama when uHasSkyMap > 0.5
 * Strictly NaN-safe and SwiftShader/WebGL2 compatible.
 */
const ATMOSPHERIC_SKY_FRAGMENT = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform sampler2D uSkyMap;
uniform float uHasSkyMap;
uniform vec3 uSkyTint;
uniform float uTime;
uniform float uCloudDensity;
uniform float uSmogEmberGlow;

varying vec3 vDir;
varying vec2 vUv;

float skyHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float skyNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(skyHash(i + vec2(0.0, 0.0)), skyHash(i + vec2(1.0, 0.0)), u.x),
    mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float skyFbm3(vec2 p) {
  float val = 0.0;
  float amp = 0.54;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    val += amp * skyNoise(p);
    p = rot * p * 2.08 + vec2(3.7, 1.9);
    amp *= 0.48;
  }
  return val;
}

// Henyey-Greenstein Mie phase function (g in [0.65, 0.88])
float miePhase(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(0.015, 1.0 + g2 - 2.0 * g * cosTheta);
  return (1.0 - g2) / (4.0 * 3.14159265 * pow(denom, 1.5));
}

void main() {
  vec3 dir = normalize(vDir + vec3(1e-5));
  float up = clamp(dir.y, 0.0, 1.0);
  float down = clamp(-dir.y, 0.0, 1.0);

  // 1. Rayleigh optical airmass zenith-to-horizon scatter
  float opticalDepth = exp(-up * 3.2);
  vec3 grad = mix(uTop, uHorizon, pow(max(0.0001, opticalDepth), 0.72));
  // Deep twilight zenith enrichment
  grad = mix(grad, uTop * 0.72, smoothstep(0.38, 0.98, up) * 0.55);
  // Ground hemisphere canyon shadow
  grad = mix(grad, uGround, pow(max(0.0001, down), 0.48));

  // 2. Mie forward scattering + solar/lunar disc
  vec3 sunN = normalize(uSunDir + vec3(1e-5));
  float sunDot = clamp(dot(dir, sunN), -1.0, 1.0);
  float sunPos = max(0.0, sunDot);
  float mieWide = miePhase(sunDot, 0.64) * 0.42;
  float mieTight = miePhase(sunDot, 0.88) * 0.14;
  float sunDisc = smoothstep(0.9968, 0.9994, sunDot) * 1.45;
  float horizonMask = smoothstep(-0.08, 0.08, dir.y);
  vec3 sunScatter = uSunColor * (mieWide + mieTight + sunDisc * horizonMask);

  // 3. Horizon industrial smog & distant furnace ember glow band
  float smogBand = exp(-abs(dir.y - 0.035) * 9.5);
  float sunAzimuthBias = 0.55 + 0.45 * pow(max(0.0001, sunPos), 2.0);
  vec3 emberGlow = mix(uHorizon, uSunColor, 0.45) * smogBand * sunAzimuthBias * uSmogEmberGlow;

  grad += sunScatter + emberGlow;

  // 4. Blend optional painted canyon panorama beneath dynamic volumetric clouds
  if (uHasSkyMap > 0.5) {
    float u = fract(atan(dir.x, -dir.z) / 6.2831853 + 0.5);
    float v = clamp(dir.y * 1.15 + 0.42, 0.02, 0.98);
    vec3 texCol = texture2D(uSkyMap, vec2(u, v)).rgb * uSkyTint;
    float blendMask = smoothstep(-0.16, 0.12, dir.y) * (1.0 - smoothstep(0.62, 0.94, dir.y));
    grad = mix(grad, texCol + sunScatter * 0.48 + emberGlow * 0.4, blendMask * 0.72);
  }

  // 5. Procedural volumetric-style twilight storm clouds (4 total octaves: 1 warp + 3-octave FBM)
  if (dir.y > 0.015 && uCloudDensity > 0.01) {
    vec2 cloudUv = dir.xz / (dir.y + 0.24) * 0.62;
    vec2 drift = vec2(uTime * 0.009, -uTime * 0.005);
    float warp = skyNoise(cloudUv * 1.5 + drift);
    float nBase = skyFbm3(cloudUv * 2.2 + drift * 1.6 + vec2(warp * 0.65, -warp * 0.45));

    float coverage = smoothstep(0.40, 0.80, nBase) * uCloudDensity;
    float horizonFade = smoothstep(0.02, 0.22, dir.y) * (1.0 - smoothstep(0.76, 0.99, dir.y) * 0.35);
    float cloudAlpha = clamp(coverage * horizonFade * 0.76, 0.0, 0.84);

    // Directional sun-side silver lining & warm horizon under-lighting
    float silverLining = pow(max(0.0001, sunPos), 5.0) * (1.0 - nBase * 0.65) * 0.95;
    float underLit = exp(-dir.y * 3.8) * (0.4 + 0.6 * uSmogEmberGlow);

    vec3 cloudShadow = mix(uTop * 0.32, uGround * 0.55, 0.45);
    vec3 cloudLit = mix(uHorizon * 1.05, uSunColor * 1.22, 0.52);
    vec3 cloudCol = mix(cloudShadow, cloudLit, clamp(warp * 0.52 + underLit * 0.48, 0.0, 1.0));
    cloudCol += uSunColor * silverLining * 0.72;

    grad = mix(grad, cloudCol, cloudAlpha);
  }

  // Strictly HDR-safe clamp so bloom never NaN-poisons
  grad = clamp(grad, vec3(0.0), vec3(4.5));
  gl_FragColor = vec4(grad, 1.0);
}
`;

export function createAtmosphericSkyMaterial(
  options: AtmosphericSkyOptions = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(options.topColor ?? '#314459') },
      uHorizon: { value: new THREE.Color(options.horizonColor ?? '#c48658') },
      uGround: { value: new THREE.Color(options.groundColor ?? '#30251f') },
      uSunColor: { value: new THREE.Color(options.sunColor ?? '#ffd49c') },
      uSunDir: {
        value: (options.sunDir ?? new THREE.Vector3(-0.45, 0.42, -0.78)).clone().normalize(),
      },
      uSkyMap: { value: null as THREE.Texture | null },
      uHasSkyMap: { value: 0 },
      uSkyTint: { value: new THREE.Color(options.skyTint ?? '#f2e4d6') },
      uTime: { value: 0 },
      uCloudDensity: { value: options.cloudDensity ?? 0.65 },
      uSmogEmberGlow: { value: options.smogEmberGlow ?? 0.42 },
    },
    vertexShader: ATMOSPHERIC_SKY_VERTEX,
    fragmentShader: ATMOSPHERIC_SKY_FRAGMENT,
  });
}
