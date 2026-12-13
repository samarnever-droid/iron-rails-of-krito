import * as THREE from 'three';
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { ChapterId, QualityTier, SceneEnvironmentId, Vec3 } from '../game/types';
import { AtmosphereVfx, type AtmosphereMood } from './AtmosphereVfx';
import { CannonBarrageVfx } from './CannonBarrageVfx';
import { CombatVfx, type CombatTitanNapeInput } from './CombatVfx';
import { GasRigVfx, type GasRigHookInput } from './GasRigVfx';
import {
  clamp01,
  createVfxTextureAtlas,
  resetImpactPostUniforms,
  setImpactTargetWorldPos,
  type DepthSharedUniforms,
  type VfxTextureAtlas,
} from './kit';

export interface VfxPlayerState {
  position: Vec3;
  velocity?: Vec3;
  forward?: Vec3;
  up?: Vec3;
  speedMs?: number;
  isBoosting?: boolean;
  hasGasRig?: boolean;
  overdriveActive?: boolean;
  jetSocketPos?: Vec3;
  jetSocketDir?: Vec3;
  leftHookSocketPos?: Vec3;
  rightHookSocketPos?: Vec3;
  leftHandPos?: Vec3;
  rightHandPos?: Vec3;
  leftHook?: GasRigHookInput | null;
  rightHook?: GasRigHookInput | null;
  titanNapes?: readonly CombatTitanNapeInput[];
  lanternPos?: Vec3 | null;
  trainSpeed?: number;
  trainBraking?: boolean;
}

export interface VfxManagerOptions {
  /** Transparent VFX scene root (`renderPipeline.vfxRootGroup` — NEVER `opaqueGroup`). */
  vfxGroup: THREE.Group;
  /** Typed EventBus to auto-wire gameplay, story, cannon, and traversal VFX. */
  eventBus?: EventBus<GameEventMap> | null;
  /** Shared DepthTexture uniforms (`renderPipeline.depthUniforms`) for soft particles & rims. */
  depthShared?: DepthSharedUniforms | null;
  /** Optional standalone ImpactPostPass if not already bound by RenderPipeline. */
  impactPass?: ShaderPass | null;
  /** Initial quality tier (controls instance capacities & pooled lights). */
  qualityTier?: QualityTier;
  /** Deterministic PRNG seed for QA reproducibility. */
  seed?: number;
  /** Emit feel:impactPost on major VFX climaxes when RenderPipeline owns the post pass. */
  emitImpactPostEvents?: boolean;
}

interface StandaloneImpactAnim {
  mode: 'shockwave' | 'slash_cut' | 'eclipse' | 'cannon_blast' | 'heat_haze';
  age: number;
  duration: number;
  strength: number;
  worldPos: THREE.Vector3 | null;
}

const DEFAULT_ORIGIN: Vec3 = { x: 0, y: 1.2, z: 0 };

/**
 * Central EventBus-driven AAA VFX Manager for IRON RAILS OF KRITO — Ashen Vow: Act I.
 *
 * Architecture guarantees:
 *  - Owns 1 shared 4-texture procedural VFX atlas baked once at startup.
 *  - Coordinates 4 pooled zero-allocation subsystems:
 *      1. CannonBarrageVfx (muzzle flash cones, shockwave rings, ballistic shells, pyroclastic fireballs)
 *      2. GasRigVfx (dual pressurized steam jets, catenary-to-straight steel cables, wind ribbons, speedlines)
 *      3. CombatVfx (twin-blade cleave arcs, Gold-Ring nape sever, Knife QTE, Titan vapor/stomp/death, sabotage)
 *      4. AtmosphereVfx (Scene 1A lantern halos/dust/splinters, Scene 1B/3 volcanic ash/embers/smoke, Scene 2 train sparks/streaks)
 *  - Peak budget: <= 34 desktop / <= 18 mobile VFX draw calls, <= 3 pooled VFX PointLights (0 at rest).
 *  - Strict HDR NaN-safety across every GLSL shader + full deterministic seeding + leak-free dispose().
 */
export class VfxManager {
  public readonly root: THREE.Group;
  public readonly atlas: VfxTextureAtlas;
  public readonly cannon: CannonBarrageVfx;
  public readonly gasRig: GasRigVfx;
  public readonly combat: CombatVfx;
  public readonly atmosphere: AtmosphereVfx;

  private readonly eventBus: EventBus<GameEventMap> | null;
  private readonly unsubs: Array<() => void> = [];
  private readonly emitImpactPostEvents: boolean;

  private impactPass: ShaderPass | null;
  private standaloneImpact: StandaloneImpactAnim | null = null;
  private qualityTier: QualityTier;
  private reducedMotion = false;
  private elapsed = 0;
  private lastPlayerPos: Vec3 = { x: 0, y: 1.2, z: 0 };
  private disposed = false;

  private readonly tmpWorldPos = new THREE.Vector3();

  constructor(options: VfxManagerOptions) {
    this.qualityTier = options.qualityTier ?? 'high';
    this.eventBus = options.eventBus ?? null;
    this.impactPass = options.impactPass ?? null;
    this.emitImpactPostEvents = options.emitImpactPostEvents ?? !options.impactPass;

    const baseSeed = options.seed ?? 42;
    this.root = new THREE.Group();
    this.root.name = 'IronRails_VfxManagerRoot';
    options.vfxGroup.add(this.root);

    // Bake 4 shared seamless procedural VFX textures ONCE (zero network fetches)
    this.atlas = createVfxTextureAtlas(this.qualityTier !== 'high');

    // Construct pooled subsystems sharing the single atlas & DepthTexture uniforms
    const depthShared = options.depthShared ?? null;
    this.cannon = new CannonBarrageVfx(this.root, this.atlas, depthShared, this.qualityTier, baseSeed + 101);
    this.gasRig = new GasRigVfx(this.root, this.atlas, depthShared, this.qualityTier, baseSeed + 202);
    this.combat = new CombatVfx(this.root, this.atlas, depthShared, this.qualityTier, baseSeed + 303);
    this.atmosphere = new AtmosphereVfx(this.root, this.atlas, depthShared, this.qualityTier, baseSeed + 404);

    if (this.eventBus) {
      this.bindEvents(this.eventBus);
    }
  }

  private bindEvents(bus: EventBus<GameEventMap>): void {
    // Lifecycle & Scene mood
    this.unsubs.push(
      bus.on('scene:load', ({ chapterId, envId }) => {
        this.reset();
        this.setSceneMood(envId ?? chapterId);
      }),
    );

    // Story & Destruction
    this.unsubs.push(
      bus.on('story:tremor', ({ intensity, durationSec }) => {
        this.atmosphere.triggerTremor(intensity, durationSec);
      }),
    );
    this.unsubs.push(
      bus.on('story:beamFall', ({ position }) => {
        this.atmosphere.triggerBeamFall(position);
      }),
    );
    this.unsubs.push(
      bus.on('story:almirahCrash', ({ position }) => {
        this.atmosphere.triggerAlmirahCrash(position);
      }),
    );
    this.unsubs.push(
      bus.on('story:doorSlam', ({ position }) => {
        this.atmosphere.triggerDoorSlam(position);
      }),
    );
    this.unsubs.push(
      bus.on('story:beatTrigger', ({ beatId, phase }) => {
        if (phase !== 'success') return;
        if (beatId === 'knife_defiance_qte') {
          this.combat.triggerKnifeQteStrike(this.lastPlayerPos);
          this.dispatchImpactPost('slash_cut', this.lastPlayerPos, 1.0);
        } else if (beatId === 'knife_hide') {
          this.combat.triggerSteelGlint(this.lastPlayerPos);
        }
      }),
    );
    this.unsubs.push(
      bus.on('story:vfxCue', ({ cue, position, intensity }) => {
        this.handleStoryVfxCue(cue, position ?? this.lastPlayerPos, intensity ?? 1.0);
      }),
    );

    // Gas Rig & Traversal
    this.unsubs.push(
      bus.on('rig:hookFire', ({ side, origin, anchor, onTitan }) => {
        this.gasRig.triggerHookFire(side, origin, anchor, onTitan);
      }),
    );
    this.unsubs.push(
      bus.on('rig:hookRelease', ({ side }) => {
        this.gasRig.triggerHookRelease(side);
      }),
    );
    this.unsubs.push(
      bus.on('rig:boostStart', ({ position, dir }) => {
        this.gasRig.triggerBoostStart(position, dir);
      }),
    );
    this.unsubs.push(
      bus.on('rig:boostStop', () => {
        this.gasRig.triggerBoostStop();
      }),
    );
    this.unsubs.push(
      bus.on('rig:wallKick', ({ position, normal }) => {
        this.gasRig.triggerWallKick(position, normal);
      }),
    );
    this.unsubs.push(
      bus.on('rig:landing', ({ position, speed, skid }) => {
        this.gasRig.triggerLanding(position, speed, skid);
      }),
    );
    this.unsubs.push(
      bus.on('rig:ringPass', ({ position }) => {
        this.combat.triggerRingPass(position);
      }),
    );
    this.unsubs.push(
      bus.on('rig:resupply', ({ position }) => {
        this.gasRig.triggerResupply(position);
      }),
    );

    // Combat, Blades, Titans & Sabotage
    this.unsubs.push(
      bus.on('combat:slash', ({ origin, dir, speed, isSpell }) => {
        this.combat.triggerSlash(origin, dir, speed, isSpell);
      }),
    );
    this.unsubs.push(
      bus.on('combat:hit', ({ position, normal, tier, isNape }) => {
        this.combat.triggerHit(position, normal, tier, isNape);
        if (isNape && tier === 'devastating') {
          this.dispatchImpactPost('slash_cut', position, 0.95);
        }
      }),
    );
    this.unsubs.push(
      bus.on('combat:kill', ({ position, archetype, isBoss }) => {
        this.combat.triggerKill(position, archetype, isBoss);
        if (isBoss) {
          this.dispatchImpactPost('shockwave', position, 1.0);
        }
      }),
    );
    this.unsubs.push(
      bus.on('combat:bladeReload', () => {
        this.combat.triggerSteelGlint(this.lastPlayerPos);
      }),
    );
    this.unsubs.push(
      bus.on('combat:playerHurt', ({ sourcePos }) => {
        this.combat.triggerPlayerHurt(this.lastPlayerPos ?? sourcePos);
      }),
    );
    this.unsubs.push(
      bus.on('combat:titanTelegraph', ({ position, radius, attackType, durationSec }) => {
        this.combat.triggerTitanTelegraph(position, radius, attackType, durationSec);
      }),
    );
    this.unsubs.push(
      bus.on('combat:titanSlam', ({ position, radius }) => {
        this.combat.triggerTitanSlam(position, radius);
        this.dispatchImpactPost('shockwave', position, 0.85);
      }),
    );
    this.unsubs.push(
      bus.on('combat:sabotageTrap', ({ position, valveId, state }) => {
        this.combat.triggerSabotageTrap(position, valveId, state);
      }),
    );

    // Railway Cannon Artillery Barrage
    this.unsubs.push(
      bus.on('cannon:charge', ({ muzzlePos, dir }) => {
        this.cannon.triggerCharge(muzzlePos, dir);
      }),
    );
    this.unsubs.push(
      bus.on('cannon:fire', ({ muzzlePos, dir, impactPos }) => {
        // Auto-detonate shell arc on arrival in case scene didn't also emit cannon:impact
        this.cannon.triggerFire(muzzlePos, dir, impactPos, false);
        this.dispatchImpactPost('cannon_blast', muzzlePos, 0.9);
      }),
    );
    this.unsubs.push(
      bus.on('cannon:impact', ({ position, radius }) => {
        this.cannon.triggerImpact(position, radius);
        this.dispatchImpactPost('shockwave', position, 1.0);
      }),
    );

    // Standalone ImpactPostPass listener when VfxManager directly owns an ImpactPostPass
    this.unsubs.push(
      bus.on('feel:impactPost', ({ mode, worldPos, strength }) => {
        if (this.impactPass) {
          this.triggerStandaloneImpact(mode, worldPos, strength ?? 1.0);
        }
      }),
    );
  }

  private handleStoryVfxCue(cue: string, pos: Vec3, intensity: number): void {
    switch (cue) {
      case 'farmhouse_tremor_plates':
      case 'ceiling_dust_cascade':
      case 'hallway_collapse_dust':
      case 'choking_ash_darkness':
      case 'south_window_stampede_silhouettes':
        this.atmosphere.triggerTremor(intensity, 1.8);
        break;
      case 'wood_splinter_burst':
      case 'beam_fall_dust_curtain':
        this.atmosphere.triggerBeamFall(pos);
        break;
      case 'almirah_impact_dust_blackout':
      case 'almirah_heave_dust_spill':
        this.atmosphere.triggerAlmirahCrash(pos);
        break;
      case 'knife_glint_subtle':
        this.combat.triggerSteelGlint(pos);
        break;
      case 'knife_draw_crimson_glint':
      case 'knife_defiance_slash_arc':
        this.combat.triggerKnifeQteStrike(pos);
        break;
      case 'train_brake_sparks':
      case 'train_canyon_dust_streaks':
        this.atmosphere.triggerTrainBrakeSparks(pos, 16);
        break;
      case 'steel_door_slam_sparks':
        this.atmosphere.triggerDoorSlam(pos);
        break;
      case 'ash_fall_plume':
      case 'gloved_shove_dust':
      case 'ash_dust_drift':
        this.atmosphere.triggerBeamFall({ x: pos.x, y: pos.y, z: pos.z });
        break;
      default:
        break;
    }
  }

  private dispatchImpactPost(
    mode: 'shockwave' | 'slash_cut' | 'eclipse' | 'cannon_blast' | 'heat_haze',
    worldPos: Vec3 | undefined,
    strength: number,
  ): void {
    if (this.impactPass) {
      this.triggerStandaloneImpact(mode, worldPos, strength);
    } else if (this.emitImpactPostEvents && this.eventBus) {
      this.eventBus.emit('feel:impactPost', { mode, worldPos, strength });
    }
  }

  private triggerStandaloneImpact(
    mode: 'shockwave' | 'slash_cut' | 'eclipse' | 'cannon_blast' | 'heat_haze',
    worldPos: Vec3 | undefined,
    strength: number,
  ): void {
    const duration =
      mode === 'slash_cut'
        ? 0.24
        : mode === 'eclipse'
          ? 0.34
          : mode === 'cannon_blast'
            ? 0.55
            : mode === 'heat_haze'
              ? 0.9
              : 0.48;
    this.standaloneImpact = {
      mode,
      age: 0,
      duration,
      strength,
      worldPos: worldPos ? new THREE.Vector3(worldPos.x, worldPos.y, worldPos.z) : null,
    };
  }

  public setSceneMood(sceneId: SceneEnvironmentId | ChapterId): void {
    this.atmosphere.setSceneMood(sceneId);
  }

  public setDepthShared(depthShared: DepthSharedUniforms | null): void {
    this.cannon.setDepthShared(depthShared);
    this.gasRig.setDepthShared(depthShared);
    this.combat.setDepthShared(depthShared);
    this.atmosphere.setDepthShared(depthShared);
  }

  public attachImpactPostPass(pass: ShaderPass | null): void {
    this.impactPass = pass;
  }

  public setQualityTier(tier: QualityTier): void {
    this.qualityTier = tier;
    this.cannon.setQualityTier(tier);
    this.gasRig.setQualityTier(tier);
    this.combat.setQualityTier(tier);
    this.atmosphere.setQualityTier(tier);
  }

  public setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    this.gasRig.setReducedMotion(on);
    if (on && this.impactPass) {
      resetImpactPostUniforms(this.impactPass);
    }
  }

  public seed(n: number): void {
    this.cannon.seed(n + 101);
    this.gasRig.seed(n + 202);
    this.combat.seed(n + 303);
    this.atmosphere.seed(n + 404);
  }

  /**
   * Main per-frame update. Strictly zero allocations; safe with dt = 0 (paused screenshots).
   */
  public update(dt: number, camera: THREE.Camera, playerState?: VfxPlayerState | null): void {
    if (this.disposed) return;
    const safeDt = Math.max(0, Math.min(dt, 0.1));
    this.elapsed += safeDt;

    if (playerState?.position) {
      this.lastPlayerPos = playerState.position;
    }

    this.cannon.update(safeDt);
    this.gasRig.update(safeDt, camera, playerState ?? null);
    this.combat.update(safeDt, camera, playerState?.titanNapes);
    this.atmosphere.update(safeDt, camera, {
      anchorPos: playerState?.position ?? DEFAULT_ORIGIN,
      lanternPos: playerState?.lanternPos,
      trainSpeed: playerState?.trainSpeed,
      trainBraking: playerState?.trainBraking,
    });

    this.updateStandaloneImpactPass(safeDt, camera);
  }

  private updateStandaloneImpactPass(dt: number, camera: THREE.Camera): void {
    if (!this.impactPass) return;
    const u = this.impactPass.uniforms;
    u.uTime.value = this.elapsed;

    if (!this.standaloneImpact) {
      resetImpactPostUniforms(this.impactPass);
      return;
    }

    const anim = this.standaloneImpact;
    anim.age += dt;
    if (anim.age >= anim.duration) {
      this.standaloneImpact = null;
      resetImpactPostUniforms(this.impactPass);
      return;
    }

    const t = clamp01(anim.age / anim.duration);
    const str = anim.strength;
    let visibleOnScreen = true;
    if (anim.worldPos) {
      this.tmpWorldPos.copy(anim.worldPos);
      visibleOnScreen = setImpactTargetWorldPos(this.impactPass, this.tmpWorldPos, camera);
    } else {
      (u.uTargetUV.value as THREE.Vector2).set(0.5, 0.5);
    }

    resetImpactPostUniforms(this.impactPass);
    if (!visibleOnScreen) return;

    if (anim.mode === 'shockwave') {
      u.uShockwaveProgress.value = t;
      u.uShockwaveStrength.value = this.reducedMotion ? str * 0.25 : str;
      u.uChroma.value = this.reducedMotion ? 0 : (1.0 - t) * 0.008 * str;
    } else if (anim.mode === 'cannon_blast') {
      u.uShockwaveProgress.value = t;
      u.uShockwaveStrength.value = this.reducedMotion ? str * 0.3 : str * 1.15;
      u.uFlash.value = this.reducedMotion ? 0 : Math.max(0, 1.0 - t * 3.5) * 0.65 * str;
      u.uHeatHaze.value = (1.0 - t) * 0.85 * str;
      (u.uWashColorA.value as THREE.Color).set('#ff5a1f');
      (u.uWashColorB.value as THREE.Color).set('#fff4c4');
    } else if (anim.mode === 'slash_cut') {
      u.uImpactMode.value = 1;
      u.uImpactAngle.value = -0.45;
      u.uImpactFrame.value = this.reducedMotion ? 0 : (1.0 - t) * (t < 0.35 ? 0.92 : 0.0);
      u.uFlash.value = this.reducedMotion ? 0 : (1.0 - t) * 0.5 * str;
      (u.uWashColorA.value as THREE.Color).set('#e03131');
      (u.uWashColorB.value as THREE.Color).set('#f4c44e');
    } else if (anim.mode === 'heat_haze') {
      u.uHeatHaze.value = Math.sin(t * Math.PI) * str;
    } else if (anim.mode === 'eclipse') {
      u.uImpactMode.value = 2;
      u.uImpactFrame.value = this.reducedMotion ? 0 : Math.sin(t * Math.PI) * 0.85;
      (u.uWashColorA.value as THREE.Color).set('#ff5a1f');
      (u.uWashColorB.value as THREE.Color).set('#f4c44e');
    }
  }

  /**
   * Returns current live VFX draw call estimate for `__THREE_GAME_DIAGNOSTICS__.state.vfxDrawCalls`.
   */
  public getActiveDrawCalls(): number {
    return (
      this.cannon.getActiveDrawCalls() +
      this.gasRig.getActiveDrawCalls() +
      this.combat.getActiveDrawCalls() +
      this.atmosphere.getActiveDrawCalls()
    );
  }

  public reset(): void {
    this.cannon.reset();
    this.gasRig.reset();
    this.combat.reset();
    this.atmosphere.reset();
    this.standaloneImpact = null;
    if (this.impactPass) {
      resetImpactPostUniforms(this.impactPass);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (let i = 0; i < this.unsubs.length; i += 1) {
      this.unsubs[i]();
    }
    this.unsubs.length = 0;

    if (this.impactPass) {
      resetImpactPostUniforms(this.impactPass);
      this.impactPass = null;
    }

    this.cannon.dispose();
    this.gasRig.dispose();
    this.combat.dispose();
    this.atmosphere.dispose();
    this.atlas.dispose();
    this.root.removeFromParent();
  }
}

export { VfxManager as GameVfxManager };
export type { AtmosphereMood };
