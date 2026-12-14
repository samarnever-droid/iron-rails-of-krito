import * as THREE from 'three';
import type {
  AABB,
  HookState,
  PlayerStats,
  SpellCutId,
  UpgradeLevels,
  Vec3,
} from '../game/types';
import {
  calculateSlashDamage,
  computePlayerStats,
  computeSmartSlingSteer,
  evaluateTimedStrikeWindow,
  evaluateTitanStrike,
  getSpellCutSpec,
  selectGrappleCandidate,
  stepCoyoteJumpBuffer,
  stepHallwaySprint,
  stepOdmPhysics,
  type CoyoteJumpBufferState,
  type GrappleAnchorCandidate,
  type HallwayBeamObstacle,
  type SelectedGrappleCandidate,
} from '../game/physics';
import type { FrameInputSnapshot } from '../game/InputController';
import type { GrappleAnchorPoint, SupplyStation } from '../scenes/SceneContract';
import type { EventBus, GameEventMap } from '../core/EventBus';
import { DisposableRegistry } from '../core/DisposableRegistry';
import type { AssetRegistry } from '../assets/AssetRegistry';
import { CharacterActor } from './CharacterActor';
import type { TitanEntity } from './TitanEntity';

export type PlayerControlMode =
  | 'cutscene'
  | 'hallway_sprint'
  | 'garrison_unarmed'
  | 'gas_rig_combat';

export interface PlayerHitFeedback {
  worldPos: Vec3;
  damage: number;
  tier: 'normal' | 'crit' | 'devastating';
  isNape: boolean;
  killed: boolean;
  armorBroken: boolean;
  targetId: string;
  calloutText: string;
}

export interface PlayerUpdateContext {
  dt: number;
  elapsed: number;
  input: FrameInputSnapshot;
  cameraForward: Vec3;
  cameraRight: Vec3;
  colliders: AABB[];
  grappleAnchors: GrappleAnchorPoint[];
  supplyStations: SupplyStation[];
  titans: TitanEntity[];
  arenaRadius: number;
  hallwayObstacles?: HallwayBeamObstacle[];
  unlockedSpells: SpellCutId[];
}

export interface PlayerStepFeedback {
  hits: PlayerHitFeedback[];
  hitBeamId: string | null;
  reachedDiveZone: boolean;
  hallwayProgress: number;
  firedHookThisFrame: boolean;
  wallKickedThisFrame: boolean;
  artilleryRequested: boolean;
  reloadedThisFrame: boolean;
}

function makeEmptyHook(): HookState {
  return {
    active: false,
    anchor: { x: 0, y: 0, z: 0 },
    ropeLength: 0,
    targetTitanId: null,
    targetPart: 'world',
  };
}

/**
 * Kreepa's Dual-Mode Player Controller:
 * - Mode A (Grounded Survival): Scene 1A 28m collapsing hallway sprint + obstacle dodge + slow-mo dive;
 *   Scene 3 Phase 1 unarmed arrival & evasion from Ahil.
 * - Mode B (Full Gas Rig ODM Combat): Dual independent Q/E grapple cables, F/RMB reel, Shift gas boost,
 *   Space jump/coyote/wall-kick/air-sling, Tab smart obstacle-aware nape sling, LMB/J velocity-scaled
 *   twin-blade slashes & Gold-Ring flank severs, 1/2/3 Blade Arts, R reload, G Railway Artillery / Overdrive.
 */
export class PlayerController {
  readonly actor: CharacterActor;
  readonly vfxGroup = new THREE.Group();

  mode: PlayerControlMode = 'cutscene';
  stats: PlayerStats;

  pos: Vec3 = { x: 0, y: 0, z: 0 };
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  grounded = true;
  wallStanding = false;
  wallNormal: Vec3 = { x: 0, y: 0, z: 0 };

  hp = 100;
  gas = 100;
  bladeDurability = 100;
  spareBlades = 4;
  speedMs = 0;
  peakSpeedMs = 0;
  damageTaken = 0;

  hasGasRig = false;
  hasBlades = false;
  hasHiddenKnife = false;

  activeSpell: SpellCutId = 'rift_spiral';
  spellCooldown = 0;
  artilleryCharge = 35; // 0..100
  overdriveActive = false;
  overdriveTimer = 0;
  readonly overdriveMaxSec = 9.0;

  leftHook: HookState = makeEmptyHook();
  rightHook: HookState = makeEmptyHook();
  leftCandidate: SelectedGrappleCandidate | null = null;
  rightCandidate: SelectedGrappleCandidate | null = null;
  lockedTitanId: string | null = null;
  slingActive = false;
  nearSupply = false;

  strikeRing: {
    progress: number;
    zone: 'approaching' | 'good' | 'perfect';
    isFlank: boolean;
  } | null = null;

  private readonly bus: EventBus<GameEventMap>;
  private readonly disposables = new DisposableRegistry();

  private coyoteState: CoyoteJumpBufferState = { coyoteTimer: 0, jumpBufferTimer: 0 };
  private slashCooldown = 0;
  private slashComboAlt = false;
  private invulnTimer = 0;
  private hallwayStumbleTimer = 0;
  private flankSign: 1 | -1 = 1;
  private wasBoosting = false;
  private wasGrounded = true;

  // Lightweight 3D steel grapple cable lines (zero-alloc geometry updates)
  private readonly leftCableLine: THREE.Line;
  private readonly rightCableLine: THREE.Line;
  private readonly leftCablePositions: Float32Array;
  private readonly rightCablePositions: Float32Array;

  private readonly tmpMuzzleL: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpMuzzleR: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpNape: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpBody: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpTitanFwd: Vec3 = { x: 0, y: 0, z: 1 };

  constructor(
    assets: AssetRegistry,
    bus: EventBus<GameEventMap>,
    upgrades: UpgradeLevels,
  ) {
    this.bus = bus;
    this.stats = computePlayerStats(upgrades);
    this.actor = new CharacterActor('kreepa', assets);
    this.vfxGroup.name = 'PlayerRigVfx';

    this.hp = this.stats.maxHp;
    this.gas = this.stats.maxGas;
    this.bladeDurability = this.stats.maxBladeDurability;
    this.spareBlades = this.stats.maxSpareBlades;

    // 10-segment catenary steel cable lines for crisp silhouette clarity alongside GasRigVfx
    const cableMat = this.disposables.track(
      new THREE.LineBasicMaterial({ color: '#b4c6d8', transparent: true, opacity: 0.92 }),
    );
    this.leftCablePositions = new Float32Array(10 * 3);
    const leftGeo = this.disposables.track(new THREE.BufferGeometry());
    leftGeo.setAttribute('position', new THREE.BufferAttribute(this.leftCablePositions, 3));
    this.leftCableLine = new THREE.Line(leftGeo, cableMat);
    this.leftCableLine.frustumCulled = false;
    this.leftCableLine.visible = false;
    this.vfxGroup.add(this.leftCableLine);

    this.rightCablePositions = new Float32Array(10 * 3);
    const rightGeo = this.disposables.track(new THREE.BufferGeometry());
    rightGeo.setAttribute('position', new THREE.BufferAttribute(this.rightCablePositions, 3));
    this.rightCableLine = new THREE.Line(rightGeo, cableMat);
    this.rightCableLine.frustumCulled = false;
    this.rightCableLine.visible = false;
    this.vfxGroup.add(this.rightCableLine);
  }

  async init(attachGasRig = false): Promise<void> {
    await this.actor.load({ cloneMaterials: true, attachGasRig });
    this.setEquipment(attachGasRig, attachGasRig);
  }

  initSync(attachGasRig = false): void {
    this.actor.loadSync({ cloneMaterials: true, attachGasRig });
    this.setEquipment(attachGasRig, attachGasRig);
  }

  applyUpgrades(upgrades: UpgradeLevels): void {
    this.stats = computePlayerStats(upgrades);
    this.hp = Math.min(this.hp, this.stats.maxHp);
    this.gas = Math.min(this.gas, this.stats.maxGas);
    this.bladeDurability = Math.min(this.bladeDurability, this.stats.maxBladeDurability);
    this.spareBlades = Math.min(this.spareBlades, this.stats.maxSpareBlades);
  }

  resetForSpawn(spawn: Vec3, yaw: number, hasGasRig: boolean, hasBlades: boolean): void {
    this.pos = { ...spawn };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = yaw;
    this.grounded = spawn.y <= 0.05;
    this.wasGrounded = this.grounded;
    this.wallStanding = false;
    this.wallNormal = { x: 0, y: 0, z: 0 };
    this.hp = this.stats.maxHp;
    this.gas = this.stats.maxGas;
    this.bladeDurability = this.stats.maxBladeDurability;
    this.spareBlades = this.stats.maxSpareBlades;
    this.speedMs = 0;
    this.peakSpeedMs = 0;
    this.damageTaken = 0;
    this.artilleryCharge = 40;
    this.overdriveActive = false;
    this.overdriveTimer = 0;
    this.spellCooldown = 0;
    this.slashCooldown = 0;
    this.invulnTimer = 0;
    this.hallwayStumbleTimer = 0;
    this.slingActive = false;
    this.lockedTitanId = null;
    this.strikeRing = null;
    this.releaseAllHooks();
    this.setEquipment(hasGasRig, hasBlades);
    this.syncActorTransform();
  }

  setMode(mode: PlayerControlMode): void {
    this.mode = mode;
    if (mode !== 'gas_rig_combat') {
      this.releaseAllHooks();
      this.slingActive = false;
      this.strikeRing = null;
      if (this.wasBoosting) {
        this.wasBoosting = false;
        this.bus.emit('rig:boostStop', {});
      }
    }
  }

  setEquipment(hasGasRig: boolean, hasBlades: boolean): void {
    this.hasGasRig = hasGasRig;
    this.hasBlades = hasBlades;
    this.actor.setGasRigEquipped(hasGasRig);
    this.actor.setBladesEquipped(hasBlades);
  }

  setHiddenKnife(hasKnife: boolean, visibleInHand = false): void {
    this.hasHiddenKnife = hasKnife;
    if (visibleInHand) {
      this.actor.setKnifeState('hand');
    } else if (hasKnife) {
      this.actor.setKnifeState('skirt');
    } else {
      this.actor.setKnifeState('none');
    }
  }

  releaseAllHooks(): void {
    if (this.leftHook.active) {
      this.leftHook.active = false;
      this.bus.emit('rig:hookRelease', { side: 'left' });
    }
    if (this.rightHook.active) {
      this.rightHook.active = false;
      this.bus.emit('rig:hookRelease', { side: 'right' });
    }
    this.leftCableLine.visible = false;
    this.rightCableLine.visible = false;
  }

  applyPlayerDamage(damage: number, sourcePos: Vec3, cause: string): boolean {
    if (this.invulnTimer > 0 || this.hp <= 0) return false;
    const applied = Math.max(1, Math.round(this.overdriveActive ? damage * 0.55 : damage));
    this.hp = Math.max(0, this.hp - applied);
    this.damageTaken += applied;
    this.invulnTimer = 0.72;

    // Knockback away from impact source
    const dx = this.pos.x - sourcePos.x;
    const dz = this.pos.z - sourcePos.z;
    const len = Math.hypot(dx, dz) || 1;
    this.vel.x += (dx / len) * 14;
    this.vel.z += (dz / len) * 14;
    this.vel.y = Math.max(this.vel.y, 7.5);
    this.grounded = false;

    this.actor.playAnimation('hurt', 0.08);
    this.actor.triggerSquashStretch(0.84, 0.22);
    this.bus.emit('combat:playerHurt', { damage: applied, sourcePos, cause });
    this.bus.emit('feel:hitstop', { durationMs: 65, timeScale: 0.06 });
    this.bus.emit('feel:shake', { trauma: 0.45 });
    return true;
  }

  /**
   * Main simulation step. Returns frame events/hits so GameplayManager can update HUD, score, and objectives.
   */
  update(ctx: PlayerUpdateContext): PlayerStepFeedback {
    const dt = Math.min(Math.max(ctx.dt, 0.0001), 0.05);
    const feedback: PlayerStepFeedback = {
      hits: [],
      hitBeamId: null,
      reachedDiveZone: false,
      hallwayProgress: 0,
      firedHookThisFrame: false,
      wallKickedThisFrame: false,
      artilleryRequested: false,
      reloadedThisFrame: false,
    };

    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.slashCooldown = Math.max(0, this.slashCooldown - dt);
    this.spellCooldown = Math.max(0, this.spellCooldown - dt);

    if (this.overdriveActive) {
      this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
      this.gas = Math.min(this.stats.maxGas, this.gas + 16 * dt);
      if (this.overdriveTimer <= 0) {
        this.overdriveActive = false;
      }
    }

    if (this.mode === 'cutscene') {
      this.actor.update(dt, ctx.elapsed);
      this.leftCableLine.visible = false;
      this.rightCableLine.visible = false;
      return feedback;
    }

    // ── MODE A1: SCENE 1A COLLAPSING HALLWAY SPRINT ─────────────────────────
    if (this.mode === 'hallway_sprint') {
      const res = stepHallwaySprint({
        pos: this.pos,
        vel: this.vel,
        moveForward: Math.max(0.18, ctx.input.moveForward), // gentle urgency momentum forward
        moveRight: ctx.input.moveRight,
        sprintHeld: ctx.input.boostHeld,
        jumpPressed: ctx.input.jumpPressed,
        stumbleTimer: this.hallwayStumbleTimer,
        obstacles: ctx.hallwayObstacles ?? [],
        halfWidth: 1.85,
        startZ: -1.6,
        diveTriggerZ: -21.5,
        endZ: -23.6,
        dt,
      });

      this.pos = res.pos;
      this.vel = res.vel;
      this.speedMs = res.speed;
      this.hallwayStumbleTimer = res.stumbleTimer;
      feedback.hitBeamId = res.hitBeamId;
      feedback.reachedDiveZone = res.reachedDiveZone;
      feedback.hallwayProgress = res.progress;

      if (res.hitBeamId) {
        this.bus.emit('feel:shake', { trauma: 0.48 });
        this.bus.emit('feel:fovPunch', { degrees: 4.5 });
        this.bus.emit('story:vfxCue', {
          cue: 'wood_splinter',
          position: { x: this.pos.x, y: this.pos.y + 0.55, z: this.pos.z - 0.35 },
          intensity: 1.0,
        });
        this.actor.playAnimation('hurt', 0.08);
      } else if (this.pos.y > 0.14) {
        this.actor.playAnimation('air_glide', 0.08);
      } else {
        this.actor.playAnimation(res.speed > 1.2 ? 'run' : 'idle', 0.12);
      }

      if (Math.hypot(this.vel.x, this.vel.z) > 0.4) {
        this.yaw = Math.atan2(this.vel.x, this.vel.z);
      } else {
        this.yaw = Math.PI; // facing -Z down hallway
      }
      this.syncActorTransform();
      this.actor.update(dt, ctx.elapsed, this.vel);
      return feedback;
    }

    // ── SPELL SLOT SELECTION & BLADE RELOAD ─────────────────────────────────
    if (ctx.input.spellSlotPressed !== null) {
      const slotMap: Record<1 | 2 | 3, SpellCutId> = {
        1: 'rift_spiral',
        2: 'ash_blink',
        3: 'crimson_arc',
      };
      const desired = slotMap[ctx.input.spellSlotPressed];
      if (ctx.unlockedSpells.includes(desired)) {
        this.activeSpell = desired;
      }
    }

    if (
      ctx.input.reloadPressed &&
      this.hasBlades &&
      this.spareBlades > 0 &&
      this.bladeDurability < this.stats.maxBladeDurability * 0.96
    ) {
      this.spareBlades -= 1;
      this.bladeDurability = this.stats.maxBladeDurability;
      feedback.reloadedThisFrame = true;
      this.bus.emit('combat:bladeReload', { spareRemaining: this.spareBlades });
    }

    // ── GAS REFILL / SUPPLY STATION PROXIMITY ───────────────────────────────
    this.nearSupply = false;
    for (let i = 0; i < ctx.supplyStations.length; i++) {
      const st = ctx.supplyStations[i];
      const d = Math.hypot(this.pos.x - st.position.x, this.pos.z - st.position.z);
      if (d <= st.radius + 2.4) {
        this.nearSupply = true;
        const needsFill =
          this.gas < this.stats.maxGas * 0.98 ||
          this.spareBlades < this.stats.maxSpareBlades ||
          this.bladeDurability < this.stats.maxBladeDurability * 0.98;
        if (needsFill) {
          this.gas = this.stats.maxGas;
          this.spareBlades = this.stats.maxSpareBlades;
          this.bladeDurability = this.stats.maxBladeDurability;
          this.bus.emit('rig:resupply', { position: { ...st.position } });
        }
        break;
      }
    }

    // ── LOCK-ON & CANDIDATE GRAPPLE ANCHORS ─────────────────────────────────
    const aliveTitans = ctx.titans.filter((t) => t.isAlive());
    if (ctx.input.cycleLockPressed && aliveTitans.length > 0) {
      const idx = aliveTitans.findIndex((t) => t.id === this.lockedTitanId);
      this.lockedTitanId = aliveTitans[(idx + 1) % aliveTitans.length].id;
    }

    let lockedTitan = aliveTitans.find((t) => t.id === this.lockedTitanId) ?? null;
    if (!lockedTitan && aliveTitans.length > 0) {
      // Auto-select closest alive Titan within 72m
      let bestDist = 72;
      for (let i = 0; i < aliveTitans.length; i++) {
        const t = aliveTitans[i];
        const d = Math.hypot(t.group.position.x - this.pos.x, t.group.position.z - this.pos.z);
        if (d < bestDist) {
          bestDist = d;
          lockedTitan = t;
        }
      }
      this.lockedTitanId = lockedTitan?.id ?? null;
    }

    // Build combined world + titan anchor pool
    const anchorPool: GrappleAnchorCandidate[] = [];
    if (this.hasGasRig && this.mode === 'gas_rig_combat') {
      for (let i = 0; i < ctx.grappleAnchors.length; i++) {
        anchorPool.push({ position: ctx.grappleAnchors[i].position, targetPart: 'world' });
      }
      for (let i = 0; i < aliveTitans.length; i++) {
        const t = aliveTitans[i];
        const nape = t.getNapeWorldPos({ x: 0, y: 0, z: 0 });
        anchorPool.push({
          position: nape,
          targetTitanId: t.id,
          targetPart: 'nape',
          priorityBonus: t.id === this.lockedTitanId ? 0.45 : 0.2,
        });
      }

      const origin: Vec3 = { x: this.pos.x, y: this.pos.y + 1.15, z: this.pos.z };
      this.leftCandidate = selectGrappleCandidate(
        origin,
        ctx.cameraForward,
        ctx.cameraRight,
        anchorPool,
        this.stats.maxHookRange,
        'left',
        ctx.colliders,
      );
      this.rightCandidate = selectGrappleCandidate(
        origin,
        ctx.cameraForward,
        ctx.cameraRight,
        anchorPool,
        this.stats.maxHookRange,
        'right',
        ctx.colliders,
      );

      // Fire / release independent Q (left) & E (right) grapple hooks
      if (ctx.input.leftHookPressed && this.leftCandidate) {
        this.latchHook('left', this.leftCandidate);
        feedback.firedHookThisFrame = true;
      }
      if (ctx.input.rightHookPressed && this.rightCandidate) {
        this.latchHook('right', this.rightCandidate);
        feedback.firedHookThisFrame = true;
      }
      if (ctx.input.leftHookReleased && this.leftHook.active) {
        this.leftHook.active = false;
        this.bus.emit('rig:hookRelease', { side: 'left' });
      }
      if (ctx.input.rightHookReleased && this.rightHook.active) {
        this.rightHook.active = false;
        this.bus.emit('rig:hookRelease', { side: 'right' });
      }

      // Tab Smart Obstacle-Aware Nape Sling!
      if (ctx.input.tabPressed && lockedTitan) {
        const nape = lockedTitan.getNapeWorldPos(this.tmpNape);
        const dist = Math.hypot(nape.x - this.pos.x, nape.y - this.pos.y, nape.z - this.pos.z);
        if (dist <= this.stats.maxHookRange * 1.15) {
          this.flankSign = this.flankSign === 1 ? -1 : 1;
          this.slingActive = true;
          const steer = computeSmartSlingSteer({
            playerPos: this.pos,
            playerVel: this.vel,
            targetPos: nape,
            flankSign: this.flankSign,
            colliders: ctx.colliders,
          });
          this.flankSign = steer.recommendedFlankSign >= 0 ? 1 : -1;
          const wpCandidate: SelectedGrappleCandidate = {
            position: steer.obstructed ? steer.waypoint : { ...nape },
            distance: dist,
            score: 10,
            targetTitanId: steer.obstructed ? null : lockedTitan.id,
            targetPart: steer.obstructed ? 'world' : 'nape',
          };
          this.latchHook('left', wpCandidate);
          this.latchHook('right', wpCandidate);
          this.vel.x += steer.steerAccel.x * 0.14;
          this.vel.y += Math.max(6.5, steer.steerAccel.y * 0.2);
          this.vel.z += steer.steerAccel.z * 0.14;
          this.grounded = false;
          feedback.firedHookThisFrame = true;
        }
      }

      // Update moving Titan hook anchors every frame so cables stay riveted to the Titan!
      this.refreshMovingHookAnchor(this.leftHook, aliveTitans);
      this.refreshMovingHookAnchor(this.rightHook, aliveTitans);

      // Continuous smart-sling steering assistance while both hooks pull toward locked Titan
      if (this.slingActive && lockedTitan && (this.leftHook.active || this.rightHook.active)) {
        const nape = lockedTitan.getNapeWorldPos(this.tmpNape);
        const steer = computeSmartSlingSteer({
          playerPos: this.pos,
          playerVel: this.vel,
          targetPos: nape,
          flankSign: this.flankSign,
          colliders: ctx.colliders,
        });
        this.vel.x += steer.steerAccel.x * dt;
        this.vel.y += steer.steerAccel.y * dt;
        this.vel.z += steer.steerAccel.z * dt;
      } else {
        this.slingActive = false;
      }
    } else {
      this.leftCandidate = null;
      this.rightCandidate = null;
      this.slingActive = false;
    }

    // ── COYOTE JUMP & AIR-SLING RELEASE ─────────────────────────────────────
    const coyoteNext = stepCoyoteJumpBuffer(
      this.coyoteState,
      this.grounded || this.wallStanding,
      ctx.input.jumpPressed,
      dt,
    );
    this.coyoteState = {
      coyoteTimer: coyoteNext.coyoteTimer,
      jumpBufferTimer: coyoteNext.jumpBufferTimer,
    };

    let jumpTrigger = coyoteNext.shouldJump;
    if (
      ctx.input.jumpPressed &&
      !this.grounded &&
      !this.wallStanding &&
      (this.leftHook.active || this.rightHook.active)
    ) {
      // Mid-air Space while hooked launches a crisp upward sling release!
      this.releaseAllHooks();
      this.vel.y = Math.max(this.vel.y + 8.5, 14.5);
      this.bus.emit('feel:fovPunch', { degrees: 4.0 });
      jumpTrigger = false;
    }

    // ── CORE ODM / GROUNDED PHYSICS STEP ────────────────────────────────────
    const physicsRes = stepOdmPhysics({
      pos: this.pos,
      vel: this.vel,
      grounded: this.grounded,
      wallStanding: this.hasGasRig ? this.wallStanding : false,
      wallNormal: this.wallNormal,
      gas: this.gas,
      stats: this.stats,
      moveForward: ctx.input.moveForward,
      moveRight: ctx.input.moveRight,
      cameraForward: ctx.cameraForward,
      cameraRight: ctx.cameraRight,
      jumpPressed: jumpTrigger,
      reelHeld: this.hasGasRig && (ctx.input.reelHeld || this.slingActive),
      boostHeld: this.hasGasRig && ctx.input.boostHeld,
      leftHook: this.hasGasRig ? this.leftHook : makeEmptyHook(),
      rightHook: this.hasGasRig ? this.rightHook : makeEmptyHook(),
      colliders: ctx.colliders,
      arenaRadius: ctx.arenaRadius,
      dt,
    });

    this.pos = physicsRes.pos;
    this.vel = physicsRes.vel;
    this.grounded = physicsRes.grounded;
    this.wallStanding = this.hasGasRig ? physicsRes.wallStanding : false;
    this.wallNormal = physicsRes.wallNormal;
    this.gas = physicsRes.gas;
    this.speedMs = physicsRes.speed;
    if (this.speedMs > this.peakSpeedMs) {
      this.peakSpeedMs = this.speedMs;
    }

    // Emit kinesthetic traversal events
    if (physicsRes.wallKicked) {
      feedback.wallKickedThisFrame = true;
      this.actor.triggerSquashStretch(1.16, 0.18);
      this.bus.emit('rig:wallKick', { position: { ...this.pos }, normal: { ...this.wallNormal } });
      this.bus.emit('feel:fovPunch', { degrees: 4.5 });
    }
    if (this.grounded && !this.wasGrounded) {
      this.actor.triggerSquashStretch(0.88, 0.16);
      this.bus.emit('rig:landing', {
        position: { ...this.pos },
        speed: this.speedMs,
        skid: physicsRes.skidLanding,
      });
      if (physicsRes.skidLanding) {
        this.bus.emit('feel:shake', { trauma: 0.22 });
      }
    }
    this.wasGrounded = this.grounded;

    if (physicsRes.boosting && !this.wasBoosting) {
      const exhaust = this.actor.getSteamExhaustWorld({ x: 0, y: 0, z: 0 });
      this.bus.emit('rig:boostStart', { position: exhaust, dir: { ...ctx.cameraForward } });
      this.bus.emit('feel:fovPunch', { degrees: 5.0 });
    } else if (!physicsRes.boosting && this.wasBoosting) {
      this.bus.emit('rig:boostStop', {});
    }
    this.wasBoosting = physicsRes.boosting;

    // ── GOLD-RING TIMED STRIKE WINDOW COMPUTATION ───────────────────────────
    this.strikeRing = null;
    if (this.hasBlades && lockedTitan) {
      const nape = lockedTitan.getNapeWorldPos(this.tmpNape);
      const titanFwd = lockedTitan.getForwardXZ(this.tmpTitanFwd);
      const dx = this.pos.x - nape.x;
      const dy = this.pos.y + 1.0 - nape.y;
      const dz = this.pos.z - nape.z;
      const dist = Math.hypot(dx, dy, dz);
      const horiz = Math.hypot(dx, dz) || 1;
      const dotFront = (dx / horiz) * titanFwd.x + (dz / horiz) * titanFwd.z;
      const isFlank = dotFront < 0.55 || this.pos.y + 1.0 >= nape.y - 0.6;

      if (dist <= 24.0) {
        const progress = Math.max(0, Math.min(1, 1 - (dist - 3.0) / 21.0));
        const zone =
          dist <= 10.5 && isFlank ? 'perfect' : dist <= 16.5 && isFlank ? 'good' : 'approaching';
        this.strikeRing = { progress, zone, isFlank };
      }
    }

    // ── TWIN-BLADE SLASH & BLADE ARTS ───────────────────────────────────────
    if (this.hasBlades && ctx.input.slashPressed && this.slashCooldown <= 0) {
      this.executeBladeSlash(ctx, aliveTitans, lockedTitan, feedback);
    }

    // ── RAILWAY ARTILLERY VOLLEY / OVERDRIVE [G] ────────────────────────────
    if (ctx.input.artilleryPressed && this.artilleryCharge >= 100 && this.mode === 'gas_rig_combat') {
      this.artilleryCharge = 0;
      this.overdriveActive = true;
      this.overdriveTimer = this.overdriveMaxSec;
      feedback.artilleryRequested = true;
      this.bus.emit('feel:fovPunch', { degrees: 6.5 });
      this.bus.emit('feel:shake', { trauma: 0.35 });
    }

    // ── ORIENTATION, ANIMATION & CABLE VISUAL UPDATE ────────────────────────
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (horizSpeed > 0.65) {
      const desiredYaw = Math.atan2(this.vel.x, this.vel.z);
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 14);
    }

    if (this.slashCooldown > 0.14) {
      // Keep slash pose visible during swing window
    } else if (this.wallStanding) {
      this.actor.playAnimation('wall_run', 0.1);
    } else if (!this.grounded) {
      this.actor.playAnimation('air_glide', 0.14);
    } else if (horizSpeed > 1.2) {
      this.actor.playAnimation('run', 0.12);
    } else {
      this.actor.playAnimation('idle', 0.16);
    }

    this.actor.setMovementSpeedRatio(horizSpeed / 14);
    this.syncActorTransform();
    this.actor.update(dt, ctx.elapsed, this.vel);
    this.updateCableMeshes(ctx.elapsed);

    return feedback;
  }

  private latchHook(side: 'left' | 'right', cand: SelectedGrappleCandidate): void {
    const hook = side === 'left' ? this.leftHook : this.rightHook;
    hook.active = true;
    hook.anchor = { ...cand.position };
    hook.ropeLength = Math.max(3.5, cand.distance);
    hook.targetTitanId = cand.targetTitanId;
    hook.targetPart = cand.targetPart;

    const muzzle = this.actor.getHookMuzzleWorld(
      side,
      side === 'left' ? this.tmpMuzzleL : this.tmpMuzzleR,
    );
    this.bus.emit('rig:hookFire', {
      side,
      origin: { ...muzzle },
      anchor: { ...cand.position },
      onTitan: cand.targetTitanId !== null,
    });
  }

  private refreshMovingHookAnchor(hook: HookState, aliveTitans: TitanEntity[]): void {
    if (!hook.active || !hook.targetTitanId) return;
    const target = aliveTitans.find((t) => t.id === hook.targetTitanId);
    if (!target) {
      hook.active = false;
      return;
    }
    const pos =
      hook.targetPart === 'nape'
        ? target.getNapeWorldPos({ x: 0, y: 0, z: 0 })
        : target.getBodyCenterWorldPos({ x: 0, y: 0, z: 0 });
    hook.anchor.x = pos.x;
    hook.anchor.y = pos.y;
    hook.anchor.z = pos.z;
  }

  private executeBladeSlash(
    ctx: PlayerUpdateContext,
    aliveTitans: TitanEntity[],
    lockedTitan: TitanEntity | null,
    feedback: PlayerStepFeedback,
  ): void {
    const spell = getSpellCutSpec(this.activeSpell);
    const canUseSpell = this.spellCooldown <= 0 && this.gas >= spell.gasCost;
    const usingSpell = canUseSpell && this.activeSpell !== 'rift_spiral';

    if (usingSpell) {
      this.gas = Math.max(0, this.gas - spell.gasCost);
      this.spellCooldown = spell.cooldown;

      if (this.activeSpell === 'ash_blink' && lockedTitan) {
        // Snap Kreepa behind the locked Titan's nape for a surgical flank cut!
        const nape = lockedTitan.getNapeWorldPos(this.tmpNape);
        const fwd = lockedTitan.getForwardXZ(this.tmpTitanFwd);
        this.pos.x = nape.x - fwd.x * 4.4;
        this.pos.y = Math.max(1.2, nape.y + 0.5);
        this.pos.z = nape.z - fwd.z * 4.4;
        this.vel.x = fwd.x * 32;
        this.vel.z = fwd.z * 32;
        this.vel.y = 3.5;
        this.speedMs = Math.max(this.speedMs, 36);
        this.grounded = false;
      }
    }

    this.slashCooldown = 0.26;
    this.slashComboAlt = !this.slashComboAlt;
    const isSpin = !this.grounded && this.speedMs >= 26;
    this.actor.playAnimation(
      isSpin ? 'spin_cleave' : this.slashComboAlt ? 'slash_right' : 'slash_left',
      0.06,
    );

    const origin: Vec3 = { x: this.pos.x, y: this.pos.y + 1.15, z: this.pos.z };
    this.bus.emit('combat:slash', {
      origin,
      dir: { ...ctx.cameraForward },
      speed: Math.max(12, this.speedMs),
      isSpell: usingSpell ? this.activeSpell : undefined,
    });

    const slashRadius = (usingSpell ? spell.slashRadius : 3.8) + (this.overdriveActive ? 1.4 : 0);
    const bladeRatio = this.bladeDurability / Math.max(1, this.stats.maxBladeDurability);
    const dmgMult =
      this.stats.damageMultiplier *
      (usingSpell ? spell.damageMult : 1.0) *
      (this.overdriveActive ? 1.35 : 1.0);

    for (let i = 0; i < aliveTitans.length; i++) {
      const titan = aliveTitans[i];
      const napePos = titan.getNapeWorldPos(this.tmpNape);
      const bodyPos = titan.getBodyCenterWorldPos(this.tmpBody);
      const titanFwd = titan.getForwardXZ(this.tmpTitanFwd);

      const zone = evaluateTitanStrike(
        this.pos,
        slashRadius,
        napePos,
        titan.napeRadius,
        titanFwd,
        bodyPos,
        titan.bodyRadius,
      );
      if (zone === 'miss') continue;

      const isNape = zone === 'nape';
      const distToNape = Math.hypot(
        this.pos.x - napePos.x,
        this.pos.y + 1.0 - napePos.y,
        this.pos.z - napePos.z,
      );
      const timing = evaluateTimedStrikeWindow(distToNape, isNape, Math.max(16, this.speedMs));

      const base = calculateSlashDamage(
        Math.max(18, this.speedMs),
        bladeRatio,
        dmgMult * Math.max(0.5, timing.damageMultiplier || 1.0),
        isNape,
        isSpin,
      );

      this.bladeDurability = Math.max(0, this.bladeDurability - base.bladeWear * 0.55);
      if (timing.gasRefund > 0) {
        this.gas = Math.min(this.stats.maxGas, this.gas + timing.gasRefund);
      }

      const applied = titan.applyDamage(base.damage, {
        isNape,
        piercesArmor: usingSpell && spell.piercesArmor,
      });

      const hitPos = isNape ? { ...napePos } : { ...bodyPos };
      const tier: 'normal' | 'crit' | 'devastating' =
        timing.quality === 'perfect' && isNape ? 'devastating' : base.tier;

      // Charge Railway Artillery Volley gauge on every crisp strike!
      this.artilleryCharge = Math.min(
        100,
        this.artilleryCharge + (tier === 'devastating' ? 28 : isNape ? 18 : 9),
      );

      const hitNormal: Vec3 = {
        x: ctx.cameraForward.x * -1,
        y: 0.35,
        z: ctx.cameraForward.z * -1,
      };
      this.bus.emit('combat:hit', {
        position: hitPos,
        normal: hitNormal,
        damage: applied.appliedDamage,
        tier,
        isNape,
        targetId: titan.id,
      });

      if (tier === 'devastating') {
        this.bus.emit('feel:hitstop', { durationMs: 46, timeScale: 0.04 });
        this.bus.emit('feel:shake', { trauma: 0.44 });
        this.bus.emit('feel:fovPunch', { degrees: 6.0 });
        this.bus.emit('feel:impactPost', {
          mode: 'slash_cut',
          worldPos: hitPos,
          strength: 1.0,
        });
      } else if (tier === 'crit') {
        this.bus.emit('feel:hitstop', { durationMs: 28, timeScale: 0.06 });
        this.bus.emit('feel:shake', { trauma: 0.26 });
      } else {
        this.bus.emit('feel:shake', { trauma: 0.16 });
      }

      // Clean aerial bounce-off after nape sever so Kreepa never stalls inside the Titan's shoulders!
      if (isNape && !this.grounded) {
        this.vel.y = Math.max(this.vel.y, 11.5);
      }

      feedback.hits.push({
        worldPos: hitPos,
        damage: applied.appliedDamage,
        tier,
        isNape,
        killed: applied.killed,
        armorBroken: applied.armorBroken,
        targetId: titan.id,
        calloutText: applied.armorBroken
          ? 'CARAPACE SHATTERED!'
          : tier === 'devastating'
            ? 'PERFECT NAPE SEVER!'
            : isNape
              ? 'NAPE STRIKE!'
              : 'GLANCING CUT',
      });
    }
  }

  private syncActorTransform(): void {
    this.actor.group.position.set(this.pos.x, this.pos.y, this.pos.z);
    this.actor.group.rotation.y = this.yaw;
  }

  private updateCableMeshes(elapsed: number): void {
    const updateOne = (
      hook: HookState,
      line: THREE.Line,
      buf: Float32Array,
      side: 'left' | 'right',
    ) => {
      if (!hook.active) {
        line.visible = false;
        return;
      }
      line.visible = true;
      const start = this.actor.getHookMuzzleWorld(
        side,
        side === 'left' ? this.tmpMuzzleL : this.tmpMuzzleR,
      );
      const end = hook.anchor;
      const segs = 9;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const sag = Math.sin(t * Math.PI) * (0.28 + Math.sin(elapsed * 22 + t * 8) * 0.04);
        buf[i * 3] = start.x + (end.x - start.x) * t;
        buf[i * 3 + 1] = start.y + (end.y - start.y) * t - sag;
        buf[i * 3 + 2] = start.z + (end.z - start.z) * t;
      }
      const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
      attr.needsUpdate = true;
    };

    updateOne(this.leftHook, this.leftCableLine, this.leftCablePositions, 'left');
    updateOne(this.rightHook, this.rightCableLine, this.rightCablePositions, 'right');
  }

  dispose(): void {
    this.releaseAllHooks();
    this.actor.dispose();
    this.disposables.disposeAll();
    if (this.vfxGroup.parent) {
      this.vfxGroup.parent.remove(this.vfxGroup);
    }
    this.vfxGroup.clear();
  }
}
