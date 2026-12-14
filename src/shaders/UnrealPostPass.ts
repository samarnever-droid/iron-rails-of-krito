import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  DEFAULT_COLOR_LAYER,
  getColorLayerById,
  type ColorLayerConfig,
  type ToneMapperMode,
} from './colorLayers';

export function toneMapperModeToInt(mode: ToneMapperMode): number {
  if (mode === 'agx') return 1;
  if (mode === 'pbrNeutral') return 2;
  return 0; // 'aces'
}

/**
 * Unreal Engine 5-grade Cinematic Post-Processing & Color Grading Pass.
 *
 * Replaces Three.js OutputPass so there is ZERO double tone-mapping and ZERO double sRGB encoding:
 *   1. Optional depth-aware aerial perspective haze (safely guarded by uHasDepth)
 *   2. Physical tinted soft-threshold bloom halo (complements UnrealBloomPass on GPU and provides
 *      full bloom fidelity on software/SwiftShader renderers)
 *   3. Pre-tonemap linear exposure + White Balance (Temperature & Tint) + 3-way ASC-CDL Lift/Gamma/Gain
 *   4. Selectable Filmic Display Transform:
 *        0 = ACES Filmic (Stephen Hill RRT + ODT fitted matrix)
 *        1 = AgX Punchy (Troy Sobotka / UE 5.4+ inset/outset sigmoid)
 *        2 = Khronos PBR Neutral
 *   5. Calibrated perceptual display-space finishing:
 *        Split Toning (shadowTint / highlightTint / splitBalance),
 *        Midtone-pivoted S-curve Contrast, Skin-Safe Vibrance + Saturation,
 *        Clarity Unsharp Mask, Edge Chromatic Aberration, Radial Lens Vignette,
 *        and Organic Animated Film Grain.
 *
 * Strictly NaN-safe and 100% WebGL2 + SwiftShader compatible.
 */
export const UnrealPostShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.DepthTexture | null },
    uHasDepth: { value: 0 },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 900.0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uTime: { value: 0 },

    // Tone mapping & exposure
    uToneMapper: { value: 1 }, // 0=aces, 1=agx, 2=pbrNeutral
    uSceneExposure: { value: 1.0 },
    uLayerExposure: { value: 1.06 },

    // Grading
    uContrast: { value: 1.09 },
    uSaturation: { value: 1.02 },
    uVibrance: { value: 0.18 },
    uTemperature: { value: 0.09 },
    uTint: { value: 0.03 },

    // 3-way ASC-CDL
    uLift: { value: new THREE.Vector3(-0.01, -0.007, 0.007) },
    uGamma: { value: new THREE.Vector3(1.03, 1.0, 0.96) },
    uGain: { value: new THREE.Vector3(1.05, 1.01, 0.94) },

    // Split toning
    uShadowTint: { value: new THREE.Vector3(0.9, 0.95, 1.04) },
    uHighlightTint: { value: new THREE.Vector3(1.07, 0.98, 0.89) },
    uSplitBalance: { value: 0.08 },

    // Physical bloom halo (tints + reinforces bloom on both GPU and SwiftShader)
    uBloomStrength: { value: 0.36 },
    uBloomThreshold: { value: 1.02 },
    uBloomRadius: { value: 0.32 },
    uBloomTint: { value: new THREE.Vector3(1.08, 0.9, 0.72) },
    uInlineBloomScale: { value: 0.42 },

    // Optical finishing
    uVignetteIntensity: { value: 0.26 },
    uVignetteSoftness: { value: 0.58 },
    uFilmGrain: { value: 0.016 },
    uChromaticAberration: { value: 0.001 },
    uSharpen: { value: 0.2 },

    // Depth-aware atmospheric aerial fog boost
    uFogColor: { value: new THREE.Color('#241c1a') },
    uFogColorTint: { value: new THREE.Vector3(1.0, 0.97, 0.94) },
    uFogDensityScale: { value: 1.0 },
    uAerialHazeStrength: { value: 0.18 },
  },

  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float uHasDepth;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform vec2 uResolution;
    uniform float uTime;

    uniform float uToneMapper;
    uniform float uSceneExposure;
    uniform float uLayerExposure;

    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVibrance;
    uniform float uTemperature;
    uniform float uTint;

    uniform vec3 uLift;
    uniform vec3 uGamma;
    uniform vec3 uGain;

    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uSplitBalance;

    uniform float uBloomStrength;
    uniform float uBloomThreshold;
    uniform float uBloomRadius;
    uniform vec3 uBloomTint;
    uniform float uInlineBloomScale;

    uniform float uVignetteIntensity;
    uniform float uVignetteSoftness;
    uniform float uFilmGrain;
    uniform float uChromaticAberration;
    uniform float uSharpen;

    uniform vec3 uFogColor;
    uniform vec3 uFogColorTint;
    uniform float uFogDensityScale;
    uniform float uAerialHazeStrength;

    varying vec2 vUv;

    float upHash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float upLuma(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    vec3 linearToSrgbSafe(vec3 c) {
      vec3 clamped = max(c, vec3(0.0));
      vec3 lo = clamped * 12.92;
      vec3 hi = 1.055 * pow(max(clamped, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), clamped));
    }

    // -------------------------------------------------------------------------
    // 1. ACES Filmic (Stephen Hill fitted RRT + ODT sRGB matrix)
    // -------------------------------------------------------------------------
    vec3 acesRrtAndOdtFit(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / max(b, vec3(1e-5));
    }

    vec3 toneMapACESFitted(vec3 color) {
      const mat3 ACESInputMat = mat3(
        0.59719, 0.07600, 0.02840,
        0.35458, 0.90834, 0.13383,
        0.04823, 0.01566, 0.83777
      );
      const mat3 ACESOutputMat = mat3(
        1.60475, -0.10208, -0.00327,
        -0.53108,  1.10813, -0.07276,
        -0.07367, -0.00605,  1.07602
      );
      vec3 v = ACESInputMat * max(color, vec3(0.0));
      v = acesRrtAndOdtFit(v);
      v = ACESOutputMat * v;
      return linearToSrgbSafe(clamp(v, 0.0, 1.0));
    }

    // -------------------------------------------------------------------------
    // 2. AgX Punchy (Troy Sobotka / Unreal Engine 5.4+ AgX sigmoid)
    // -------------------------------------------------------------------------
    vec3 agxDefaultContrastApprox(vec3 x) {
      vec3 x2 = x * x;
      vec3 x4 = x2 * x2;
      return + 15.5     * x4 * x2
             - 40.14    * x4 * x
             + 31.96    * x4
             - 6.868    * x2 * x
             + 0.4298   * x2
             + 0.1191   * x
             - 0.00232;
    }

    vec3 toneMapAgXPunchy(vec3 color) {
      const mat3 agxMat = mat3(
        0.842479062253094,  0.0423282422610123, 0.0423756549057051,
        0.0784335999999992, 0.878468636469772,  0.0784336,
        0.0792237451477643, 0.0791661274605434, 0.879142973793104
      );
      const mat3 agxMatInv = mat3(
        1.19687900512017,   -0.0528968517574562, -0.0529716355144438,
        -0.0980208811401368,  1.15190312990417,   -0.0980434501171241,
        -0.0990297440797205, -0.0989611768448433,  1.15107367264116
      );
      const float minEv = -12.47393;
      const float maxEv = 4.026069;

      vec3 val = agxMat * max(color, vec3(1e-6));
      val = clamp(log2(max(val, vec3(1e-6))), minEv, maxEv);
      val = (val - minEv) / (maxEv - minEv);
      val = agxDefaultContrastApprox(val);
      val = clamp(agxMatInv * val, 0.0, 1.0);

      // Subtle AgX Punchy look (preserves rich skin while deepening blacks slightly)
      float l = upLuma(val);
      vec3 punchy = pow(max(val, vec3(1e-6)), vec3(1.12));
      val = mix(vec3(l), punchy, 1.08);
      return clamp(val, 0.0, 1.0);
    }

    // -------------------------------------------------------------------------
    // 3. Khronos PBR Neutral
    // -------------------------------------------------------------------------
    vec3 toneMapPBRNeutral(vec3 color) {
      vec3 c = max(color, vec3(0.0));
      const float startCompression = 0.8 - 0.04;
      const float desaturation = 0.15;

      float x = min(c.r, min(c.g, c.b));
      float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
      c -= offset;

      float peak = max(c.r, max(c.g, c.b));
      if (peak < startCompression) {
        return linearToSrgbSafe(clamp(c, 0.0, 1.0));
      }

      const float d = 1.0 - startCompression;
      float newPeak = 1.0 - d * d / max(peak + d - startCompression, 1e-5);
      c *= newPeak / max(peak, 1e-5);

      float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
      c = mix(c, vec3(newPeak), g);
      return linearToSrgbSafe(clamp(c, 0.0, 1.0));
    }

    // Soft-knee bloom extraction in linear HDR space
    vec3 extractBloomSample(vec3 c, float thresh) {
      float br = max(c.r, max(c.g, c.b));
      float knee = max(0.25, thresh * 0.45);
      float soft = br - thresh + knee;
      soft = clamp(soft, 0.0, 2.0 * knee);
      soft = soft * soft / max(4.0 * knee, 1e-4);
      float contrib = max(soft, br - thresh) / max(br, 1e-4);
      return max(c, vec3(0.0)) * max(0.0, contrib);
    }

    float linearizeDepth(float z) {
      float ndc = z * 2.0 - 1.0;
      return (2.0 * uCameraNear * uCameraFar) /
             max(0.0001, uCameraFar + uCameraNear - ndc * (uCameraFar - uCameraNear));
    }

    void main() {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec2 centered = vUv - vec2(0.5);
      float distSq = dot(centered, centered);

      // 1. Sample scene color with subtle radial optical chromatic aberration at frame edges
      vec3 centerRaw = texture2D(tDiffuse, vUv).rgb;
      vec3 col = centerRaw;
      float caAmt = clamp(uChromaticAberration, 0.0, 0.012);
      if (caAmt > 0.0001) {
        vec2 caOffset = centered * (caAmt * (0.4 + distSq * 2.6));
        col.r = texture2D(tDiffuse, clamp(vUv + caOffset, vec2(0.001), vec2(0.999))).r;
        col.b = texture2D(tDiffuse, clamp(vUv - caOffset, vec2(0.001), vec2(0.999))).b;
      }
      col = max(col, vec3(0.0));

      // 2. Optional depth-aware aerial perspective haze (hardware GPU depth pre-pass)
      if (uHasDepth > 0.5 && uAerialHazeStrength > 0.001) {
        float rawD = texture2D(tDepth, vUv).r;
        if (rawD < 0.9995) {
          float linZ = linearizeDepth(rawD);
          float haze = 1.0 - exp(-linZ * 0.0042 * clamp(uFogDensityScale, 0.3, 2.5));
          float verticalWeight = smoothstep(0.0, 0.65, vUv.y);
          vec3 aerialCol = uFogColor * uFogColorTint;
          col = mix(col, max(aerialCol, col * 0.45 + aerialCol * 0.65), clamp(haze * uAerialHazeStrength * (0.45 + 0.55 * verticalWeight), 0.0, 0.48));
        }
      }

      // 3. Tinted physical soft-knee bloom halo (lean 4-tap rotated diamond + center; works on GPU & SwiftShader)
      float effBloom = clamp(uBloomStrength * uInlineBloomScale, 0.0, 1.2);
      if (effBloom > 0.005) {
        float r1 = max(2.0, uBloomRadius * 18.0);
        vec3 bSum = extractBloomSample(centerRaw, uBloomThreshold) * 0.85;
        bSum += extractBloomSample(texture2D(tDiffuse, clamp(vUv + vec2( r1,  r1 * 0.55) * texel, 0.001, 0.999)).rgb, uBloomThreshold);
        bSum += extractBloomSample(texture2D(tDiffuse, clamp(vUv + vec2(-r1, -r1 * 0.55) * texel, 0.001, 0.999)).rgb, uBloomThreshold);
        bSum += extractBloomSample(texture2D(tDiffuse, clamp(vUv + vec2(-r1 * 0.55,  r1) * texel, 0.001, 0.999)).rgb, uBloomThreshold);
        bSum += extractBloomSample(texture2D(tDiffuse, clamp(vUv + vec2( r1 * 0.55, -r1) * texel, 0.001, 0.999)).rgb, uBloomThreshold);
        vec3 bloomHalo = (bSum / 4.85) * uBloomTint * effBloom;
        col += min(bloomHalo, vec3(2.2));
      }

      // 4. Pre-tonemap exposure
      col *= max(0.25, uSceneExposure * uLayerExposure);

      // 5. Luminance-preserving White Balance (Temperature & Tint)
      float temp = clamp(uTemperature, -1.0, 1.0);
      float tint = clamp(uTint, -1.0, 1.0);
      vec3 wb = vec3(
        1.0 + temp * 0.22 + tint * 0.10,
        1.0 + temp * 0.02 - tint * 0.12,
        1.0 - temp * 0.22 + tint * 0.10
      );
      wb /= max(upLuma(wb), 0.25);
      col *= wb;

      // 6. 3-Way ASC-CDL Lift (shadow offset) / Gamma (midtone power) / Gain (highlight mult)
      float linLum = upLuma(col);
      float liftMask = 1.0 - smoothstep(0.0, 0.55, linLum);
      col = max(col + uLift * liftMask, vec3(0.0));
      col = pow(max(col, vec3(1e-6)), 1.0 / max(uGamma, vec3(0.25)));
      col *= max(uGain, vec3(0.1));

      // 7. Filmic Display Transform -> Calibrated Perceptual sRGB [0, 1]
      if (uToneMapper > 1.5) {
        col = toneMapPBRNeutral(col);
      } else if (uToneMapper > 0.5) {
        col = toneMapAgXPunchy(col);
      } else {
        col = toneMapACESFitted(col);
      }

      // 8. Split Toning (Shadows vs Highlights pivoted by uSplitBalance)
      float lumSrgb = upLuma(col);
      float splitPivot = clamp(0.5 - uSplitBalance * 0.28, 0.16, 0.84);
      float hiMask = smoothstep(splitPivot - 0.34, splitPivot + 0.34, lumSrgb);
      float shMask = 1.0 - hiMask;
      vec3 splitMult = mix(uShadowTint, uHighlightTint, hiMask);
      // Apply with gentle midtone preservation so skin tones stay natural
      float splitWeight = 0.68 * (shMask * smoothstep(0.0, 0.16, lumSrgb) + hiMask * (1.0 - smoothstep(0.92, 1.0, lumSrgb) * 0.5));
      col = mix(col, col * splitMult, clamp(splitWeight, 0.0, 0.85));

      // 9. Midtone-pivoted S-curve Contrast
      float cFactor = clamp(uContrast, 0.65, 1.55);
      vec3 contrasted = (col - vec3(0.5)) * cFactor + vec3(0.5);
      // Soft shoulder & toe blend prevents harsh shadow/highlight clipping
      col = mix(col, clamp(contrasted, 0.0, 1.0), 0.92);

      // 10. Skin-preserving Vibrance + Global Saturation
      float cMax = max(col.r, max(col.g, col.b));
      float cMin = min(col.r, min(col.g, col.b));
      float satCur = cMax - cMin;
      float gray = upLuma(col);
      // Protect warm orange-peach skin hues from oversaturation under high vibrance
      float skinGuard = 1.0 - 0.45 * smoothstep(0.05, 0.25, col.r - col.b) * smoothstep(0.02, 0.18, col.r - col.g);
      float vibBoost = clamp(uVibrance, -0.8, 0.8) * (1.0 - satCur) * skinGuard;
      float finalSat = max(0.0, uSaturation + vibBoost);
      col = mix(vec3(gray), col, finalSat);

      // 11. Subtle Clarity / Unsharp Mask (edge-clamped to eliminate halo ringing)
      float sharpAmt = clamp(uSharpen, 0.0, 0.6);
      if (sharpAmt > 0.01) {
        vec3 nL = texture2D(tDiffuse, clamp(vUv + vec2(-texel.x, 0.0), 0.001, 0.999)).rgb;
        vec3 nR = texture2D(tDiffuse, clamp(vUv + vec2( texel.x, 0.0), 0.001, 0.999)).rgb;
        vec3 nU = texture2D(tDiffuse, clamp(vUv + vec2(0.0,  texel.y), 0.001, 0.999)).rgb;
        vec3 nD = texture2D(tDiffuse, clamp(vUv + vec2(0.0, -texel.y), 0.001, 0.999)).rgb;
        float lap = upLuma(centerRaw) - upLuma((nL + nR + nU + nD) * 0.25);
        float clampedLap = clamp(lap * 1.4, -0.09, 0.09);
        col += vec3(clampedLap * sharpAmt);
      }

      // 12. Radial Optical Lens Vignette
      float vigInt = clamp(uVignetteIntensity, 0.0, 0.85);
      if (vigInt > 0.002) {
        float distCenter = length(centered * vec2(1.12, 1.0));
        float soft = clamp(uVignetteSoftness, 0.15, 0.9);
        float innerR = max(0.12, 0.72 - soft * 0.55);
        float outerR = min(1.08, innerR + soft * 0.85);
        float vig = 1.0 - smoothstep(innerR, outerR, distCenter);
        col *= mix(1.0, vig, vigInt);
      }

      // 13. Organic Animated Film Grain (midtone-weighted like real cinema stock)
      float grainAmt = clamp(uFilmGrain, 0.0, 0.08);
      if (grainAmt > 0.0005) {
        float g1 = upHash12(gl_FragCoord.xy + fract(uTime * 19.37) * 512.0);
        float g2 = upHash12(gl_FragCoord.xy * 0.73 - fract(uTime * 11.13) * 384.0);
        float grain = ((g1 + g2) * 0.5 - 0.5) * 2.0;
        float midMask = 1.0 - abs(upLuma(col) * 2.0 - 1.0) * 0.55;
        col += vec3(grain * grainAmt * midMask);
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export function createUnrealPostPass(
  initialConfig: ColorLayerConfig = getColorLayerById(DEFAULT_COLOR_LAYER),
): ShaderPass {
  const pass = new ShaderPass(UnrealPostShader);
  applyColorLayerToUnrealPostPass(pass, initialConfig);
  return pass;
}

export function applyColorLayerToUnrealPostPass(
  pass: ShaderPass,
  config: ColorLayerConfig,
): void {
  const u = pass.uniforms;
  u.uToneMapper.value = toneMapperModeToInt(config.toneMapper);
  u.uLayerExposure.value = config.exposure;

  u.uContrast.value = config.contrast;
  u.uSaturation.value = config.saturation;
  u.uVibrance.value = config.vibrance;
  u.uTemperature.value = config.temperature;
  u.uTint.value = config.tint;

  (u.uLift.value as THREE.Vector3).set(config.lift[0], config.lift[1], config.lift[2]);
  (u.uGamma.value as THREE.Vector3).set(config.gamma[0], config.gamma[1], config.gamma[2]);
  (u.uGain.value as THREE.Vector3).set(config.gain[0], config.gain[1], config.gain[2]);

  (u.uShadowTint.value as THREE.Vector3).set(
    config.shadowTint[0],
    config.shadowTint[1],
    config.shadowTint[2],
  );
  (u.uHighlightTint.value as THREE.Vector3).set(
    config.highlightTint[0],
    config.highlightTint[1],
    config.highlightTint[2],
  );
  u.uSplitBalance.value = config.splitBalance;

  u.uBloomStrength.value = config.bloomStrength;
  u.uBloomThreshold.value = config.bloomThreshold;
  u.uBloomRadius.value = config.bloomRadius;
  (u.uBloomTint.value as THREE.Vector3).set(
    config.bloomTint[0],
    config.bloomTint[1],
    config.bloomTint[2],
  );

  u.uVignetteIntensity.value = config.vignetteIntensity;
  u.uVignetteSoftness.value = config.vignetteSoftness;
  u.uFilmGrain.value = config.filmGrain;
  u.uChromaticAberration.value = config.chromaticAberration;
  u.uSharpen.value = config.sharpen;

  (u.uFogColorTint.value as THREE.Vector3).set(
    config.fogColorTint[0],
    config.fogColorTint[1],
    config.fogColorTint[2],
  );
  u.uFogDensityScale.value = config.fogDensityScale;
}
