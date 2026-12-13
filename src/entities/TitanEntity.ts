import * as THREE from 'three';
import type { TitanArchetype, Vec3 } from '../game/types';
import type { AssetRegistry, LoadedModelInstance } from '../assets/AssetRegistry';
import { applyTitanDissolve, type DissolveController } from '../assets/MaterialLibrary';
import { ProceduralWorldKit } from '../assets/ProceduralWorldKit';
import { DisposableRegistry } from '../core/DisposableRegistry';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { SeededRng } from '../core/SeededRng';
import { findAnimationClip, findNodeByPattern, getNodeWorldPosition } from './NodeLookup';

export type TitanAiState =
  | 'patrol'
  | 'chase'
  | 'telegraph'
  | 'attack_lunge'
  | 'attack_sweep'
  | 'attack_slam'
  | 'attack_rifle'
  | 'stagger'
  | 'death_dissolve'
  | 'dead';

export interface TitanSpawnOptions {
  id: string;
  archetype: TitanArchetype;
  position: Vec3;
  height: number;
  patrolRadius: number;
  name?: string;
}

export interface TitanAttackStrike {
  damage: number;
  sourcePos: Vec3;
  cause: string;
  radius: number;
}

/**
 * Articulated Titan / Rival / Timber-Dummy combat entity.
 * - Loads `titan_runner.glb`, `titan_colossus.glb`, `ahil.glb`, or rigged Timber Target Dummy.
 * - Runs a deterministic SeededRng AI state machine with readable ground telegraphs.
 * - Exposes exact world-space `NapeWeakSpot` coordinates for Gold-Ring flank severs.
 * - Supports destructible Colossus carapace armor, stagger windows, and upward steam dissolve.
 */
export class TitanEntity {
  readonly id: string;
  readonly archetype: TitanArchetype;
  readonly displayName: string;
  readonly isBoss: boolean;
  readonly isRival: boolean;
  readonly isDummy: boolean;

  readonly group = new THREE.Group();
  readonly vfxGroup = new THREE.Group();

  readonly height: number;
  readonly napeRadius: number;
  readonly bodyRadius: number;
  readonly homePos: Vec3;
  readonly patrolRadius: number;

  hp: number;
  maxHp: number;
  armorHp: number;
  maxArmorHp: number;
  state: TitanAiState = 'patrol';
  staggerTimer = 0;

  private readonly assets: AssetRegistry;
  private readonly bus: EventBus<GameEventMap>;
  private readonly rng: SeededRng;
  private readonly disposables = new DisposableRegistry();

  private instance: LoadedModelInstance | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private activeAction: THREE.AnimationAction | null = null;

  private napeNode: THREE.Object3D | null = null;
  private armorNode: THREE.Object3D | null = null;
  private spineNode: THREE.Object3D | null = null;
  private headNode: THREE.Object3D | null = null;
  private jawNode: THREE.Object3D | null = null;
  private armLNode: THREE.Object3D | null = null;
  private armRNode: THREE.Object3D | null = null;
  private legLNode: THREE.Object3D | null = null;
  private legRNode: THREE.Object3D | null = null;

  private readonly dissolveControllers: DissolveController[] = [];
  private readonly hitFlashMaterials: THREE.MeshStandardMaterial[] = [];
  private hitFlashTimer = 0;

  // Ground telegraph ring/wedge (rendered in vfxGroup)
  private telegraphMesh: THREE.Mesh | null = null;
  private telegraphMat: THREE.MeshBasicMaterial | null = null;

  // AI timers & motion
  private stateTimer = 0;
  private attackCooldown = 1.6;
  private pendingAttack: 'lunge' | 'sweep' | 'slam' | 'rifle' = 'lunge';
  private attackRadius = 5.5;
  private attackApplied = false;
  private patrolAngle = 0;
  private moveSpeed = 7.2;
  private yaw = 0;
  private dissolveProgress = 0;
  private disposed = false;

  constructor(
    options: TitanSpawnOptions,
    assets: AssetRegistry,
    bus: EventBus<GameEventMap>,
    rng: SeededRng,
  ) {
    this.id = options.id;
    this.archetype = options.archetype;
    this.assets = assets;
    this.bus = bus;
    this.rng = rng;

    this.isBoss = options.archetype === 'titan_colossus';
    this.isRival = options.archetype === 'ahil_rival';
    this.isDummy = options.archetype === 'timber_dummy';
    this.height = options.height;
    this.homePos = { ...options.position };
    this.patrolRadius = options.patrolRadius;
    this.patrolAngle = rng.range(0, Math.PI * 2);

    this.displayName =
      options.name ??
      (this.isBoss
        ? 'ASHEN BREACH COLOSSUS'
        : this.isRival
          ? 'CORPORAL AHIL'
          : this.isDummy
            ? 'TIMBER TARGET'
            : options.archetype === 'titan_stalker'
              ? 'CANYON STALKER'
              : 'SOUTHERN RUNNER');

    if (this.isDummy) {
      this.maxHp = 120;
      this.maxArmorHp = 0;
      this.napeRadius = 1.65;
      this.bodyRadius = 1.8;
      this.moveSpeed = 0;
    } else if (this.isRival) {
      this.maxHp = 320;
      this.maxArmorHp = 0;
      this.napeRadius = 1.45;
      this.bodyRadius = 1.1;
      this.moveSpeed = 8.4;
    } else if (this.isBoss) {
      this.maxHp = 1450;
      this.maxArmorHp = 420;
      this.napeRadius = 2.65;
      this.bodyRadius = 4.5;
      this.moveSpeed = 5.2;
    } else if (options.archetype === 'titan_stalker') {
      this.maxHp = 420;
      this.maxArmorHp = 0;
      this.napeRadius = 1.85;
      this.bodyRadius = 2.8;
      this.moveSpeed = 9.4;
    } else {
      this.maxHp = 260;
      this.maxArmorHp = 0;
      this.napeRadius = 1.65;
      this.bodyRadius = 2.2;
      this.moveSpeed = 8.2;
    }

    this.hp = this.maxHp;
    this.armorHp = this.maxArmorHp;

    this.group.name = `Titan_${this.id}`;
    this.group.position.set(options.position.x, options.position.y, options.position.z);
    this.vfxGroup.name = `TitanVfx_${this.id}`;

    this.createTelegraphIndicator();
  }

  async load(): Promise<void> {
    if (this.disposed) return;

    if (this.isDummy) {
      const kit = new ProceduralWorldKit(this.assets.materials);
      const dummyRoot = kit.createTimberTargetDummy({ x: 0, y: 0, z: 0 }, this.height, `Dummy_${this.id}`);
      this.disposables.trackObject3D(dummyRoot, {
        geometries: true,
        materials: false,
        textures: false,
      });
      this.group.add(dummyRoot);
      this.napeNode = findNodeByPattern(dummyRoot, ['Socket_Nape', 'NapeWeakSpot']);
      return;
    }

    const modelId =
      this.isBoss ? 'titan_colossus' : this.isRival ? 'ahil' : 'titan_runner';

    const inst = await this.assets.loadModel(modelId, { cloneMaterials: true });
    if (this.disposed) {
      inst.dispose();
      return;
    }
    this.bindInstance(inst);
  }

  loadSync(): void {
    if (this.disposed) return;
    if (this.isDummy) {
      const kit = new ProceduralWorldKit(this.assets.materials);
      const dummyRoot = kit.createTimberTargetDummy({ x: 0, y: 0, z: 0 }, this.height, `Dummy_${this.id}`);
      this.disposables.trackObject3D(dummyRoot, { geometries: true, materials: false });
      this.group.add(dummyRoot);
      this.napeNode = findNodeByPattern(dummyRoot, ['Socket_Nape', 'NapeWeakSpot']);
      return;
    }
    const modelId =
      this.isBoss ? 'titan_colossus' : this.isRival ? 'ahil' : 'titan_runner';
    const inst = this.assets.instantiateSync(modelId, { cloneMaterials: true });
    this.bindInstance(inst);
  }

  private bindInstance(inst: LoadedModelInstance): void {
    this.instance = inst;
    const nativeH = this.isBoss ? 15.0 : this.isRival ? 1.8 : 7.5;
    const scale = this.height / nativeH;
    inst.root.scale.setScalar(scale);
    this.group.add(inst.root);

    const find = (patterns: (string | RegExp)[]) =>
      findNodeByPattern(inst.root, patterns, inst.nodes);

    this.napeNode = find(['Socket_Nape', 'NapeWeakSpot', 'NapeCore', /nape/i]);
    this.armorNode = find(['NapeArmorPlates', /armor.*plate/i]);
    this.spineNode = find(['Spine', 'Torso', 'Chest', /^spine/i]);
    this.headNode = find(['Head', /^head/i]);
    this.jawNode = find(['Jaw', /^jaw/i]);
    this.armLNode = find(['ArmL', /^arm[_.]?l/i]);
    this.armRNode = find(['ArmR', /^arm[_.]?r/i]);
    this.legLNode = find(['LegL', /^leg[_.]?l/i]);
    this.legRNode = find(['LegR', /^leg[_.]?r/i]);

    // Inject upward ember dissolve + collect hit-flash materials on cloned entity materials
    inst.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (m instanceof THREE.MeshStandardMaterial) {
          this.hitFlashMaterials.push(m);
          if (!this.isRival) {
            this.dissolveControllers.push(applyTitanDissolve(m, '#ff7828'));
          }
        }
      }
    });

    if (inst.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(inst.root);
      const clipMap: Record<string, string[]> = {
        idle: ['idle', 'stand'],
        run: ['run', 'march', 'walk'],
        telegraph: ['telegraph_slam', 'telegraph', 'roar', 'aim_rifle'],
        attack: ['attack_slam', 'attack_lunge', 'attack_sweep', 'attack', 'aim_rifle'],
        stagger: ['stagger', 'hurt'],
        death: ['death', 'collapse_dead'],
      };
      for (const [key, patterns] of Object.entries(clipMap)) {
        const clip = findAnimationClip(inst.animations, patterns);
        if (clip) {
          const action = this.mixer.clipAction(clip);
          if (key === 'death' || key === 'attack') {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = key === 'death';
          }
          this.actions.set(key, action);
        }
      }
      this.playClip('idle');
      if (!this.activeAction) this.playClip('run');
      if (!this.activeAction && inst.animations[0]) {
        const fallback = this.mixer.clipAction(inst.animations[0]);
        fallback.reset().play();
        this.activeAction = fallback;
      }
      this.mixer.update(0);
    }
  }

  private playClip(name: string): void {
    if (!this.mixer) return;
    const next = this.actions.get(name);
    if (!next || next === this.activeAction) return;
    next.reset().play();
    if (this.activeAction) {
      this.activeAction.crossFadeTo(next, 0.18, false);
    }
    this.activeAction = next;
  }

  private createTelegraphIndicator(): void {
    const ringGeo = this.disposables.track(new THREE.RingGeometry(0.76, 1.0, 32));
    ringGeo.rotateX(-Math.PI / 2);
    const mat = this.disposables.track(
      new THREE.MeshBasicMaterial({
        color: this.isRival ? '#ff5c38' : '#e05228',
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.position.y = 0.08;
    mesh.visible = false;
    this.telegraphMesh = mesh;
    this.telegraphMat = mat;
    this.vfxGroup.add(mesh);
  }

  isAlive(): boolean {
    return this.state !== 'death_dissolve' && this.state !== 'dead';
  }

  isDead(): boolean {
    return this.state === 'dead';
  }

  getNapeWorldPos(out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    const defaultLocal: Vec3 = this.isRival
      ? { x: 0, y: 1.42, z: -0.18 }
      : { x: 0, y: this.height * 0.81, z: -this.bodyRadius * 0.34 };
    return getNodeWorldPosition(this.napeNode, this.group, defaultLocal, out);
  }

  getBodyCenterWorldPos(out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    out.x = this.group.position.x;
    out.y = this.group.position.y + this.height * 0.52;
    out.z = this.group.position.z;
    return out;
  }

  getForwardXZ(out: Vec3 = { x: 0, y: 0, z: 1 }): Vec3 {
    out.x = Math.sin(this.yaw);
    out.y = 0;
    out.z = Math.cos(this.yaw);
    return out;
  }

  /**
   * Applies slash, spell, or railway artillery damage.
   * Returns actual damage dealt, whether armor cracked, and whether this hit killed the entity.
   */
  applyDamage(
    rawDamage: number,
    options: { isNape: boolean; piercesArmor?: boolean; isArtillery?: boolean },
  ): { appliedDamage: number; armorBroken: boolean; killed: boolean } {
    if (!this.isAlive()) {
      return { appliedDamage: 0, armorBroken: false, killed: false };
    }

    let armorBroken = false;
    let effectiveDamage = rawDamage;

    if (this.armorHp > 0 && !options.piercesArmor) {
      const armorDmg = options.isArtillery ? rawDamage * 1.65 : rawDamage * 0.72;
      this.armorHp = Math.max(0, this.armorHp - armorDmg);
      effectiveDamage = options.isArtillery ? rawDamage * 0.55 : rawDamage * 0.32;
      if (this.armorHp === 0) {
        armorBroken = true;
        if (this.armorNode) this.armorNode.visible = false;
        this.stagger(3.2);
      }
    } else if (this.armorHp > 0 && options.piercesArmor) {
      this.armorHp = Math.max(0, this.armorHp - rawDamage * 0.85);
      if (this.armorHp === 0) {
        armorBroken = true;
        if (this.armorNode) this.armorNode.visible = false;
        this.stagger(2.8);
      }
    }

    const appliedDamage = Math.max(1, Math.round(effectiveDamage));
    this.hp = Math.max(0, this.hp - appliedDamage);
    this.hitFlashTimer = 0.22;

    if (options.isNape && !this.isBoss && this.hp > 0) {
      this.stagger(0.85);
    }

    if (this.hp <= 0) {
      this.enterDeathState();
      return { appliedDamage, armorBroken, killed: true };
    }

    return { appliedDamage, armorBroken, killed: false };
  }

  stagger(durationSec: number): void {
    if (!this.isAlive() || this.isDummy) return;
    this.state = 'stagger';
    this.staggerTimer = Math.max(this.staggerTimer, durationSec);
    this.hideTelegraph();
    this.playClip('stagger');
  }

  private enterDeathState(): void {
    this.state = 'death_dissolve';
    this.stateTimer = 0;
    this.dissolveProgress = 0;
    this.hideTelegraph();
    this.playClip('death');

    this.bus.emit('combat:kill', {
      position: {
        x: this.group.position.x,
        y: this.group.position.y + this.height * 0.65,
        z: this.group.position.z,
      },
      archetype: this.archetype,
      isBoss: this.isBoss,
    });
  }

  private hideTelegraph(): void {
    if (this.telegraphMesh) this.telegraphMesh.visible = false;
    if (this.telegraphMat) this.telegraphMat.opacity = 0;
  }

  /**
   * Advances Titan AI, movement, telegraphs, animation, and dissolve.
   * Returns a TitanAttackStrike if an attack hits the player this frame.
   */
  update(
    dt: number,
    elapsed: number,
    playerPos: Vec3,
    arenaRadius: number,
  ): TitanAttackStrike | null {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);

    if (this.mixer) {
      this.mixer.update(safeDt);
    }

    // Impact emissive flash decay
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - safeDt);
      const pulse = (this.hitFlashTimer / 0.22) * 1.4;
      for (let i = 0; i < this.hitFlashMaterials.length; i++) {
        const m = this.hitFlashMaterials[i];
        if (m.userData.baseEmissiveIntensity === undefined) {
          m.userData.baseEmissiveIntensity = m.emissiveIntensity;
        }
        if (m.emissive.r === 0 && m.emissive.g === 0 && m.emissive.b === 0) {
          m.emissive.set('#ff6a2c');
        }
        m.emissiveIntensity = (m.userData.baseEmissiveIntensity as number) + pulse;
      }
    }

    if (this.state === 'dead') return null;

    if (this.state === 'death_dissolve') {
      this.stateTimer += safeDt;
      const dur = this.isDummy ? 0.55 : this.isBoss ? 2.4 : 1.6;
      this.dissolveProgress = Math.min(1, this.stateTimer / dur);

      for (let i = 0; i < this.dissolveControllers.length; i++) {
        this.dissolveControllers[i].setProgress(this.dissolveProgress);
      }

      if (this.isDummy || this.isRival) {
        this.group.rotation.x = -this.dissolveProgress * 1.35;
        this.group.position.y = Math.max(-0.4, -this.dissolveProgress * 0.4);
      } else {
        this.group.position.y = -this.dissolveProgress * 1.1;
      }

      if (this.dissolveProgress >= 1) {
        this.state = 'dead';
        this.group.visible = false;
        this.vfxGroup.visible = false;
      }
      return null;
    }

    // Timber dummy gently sways on its pulley rig and does not chase/attack
    if (this.isDummy) {
      this.group.rotation.y = Math.sin(elapsed * 0.9 + this.patrolAngle) * 0.14;
      return null;
    }

    const dx = playerPos.x - this.group.position.x;
    const dz = playerPos.z - this.group.position.z;
    const horizDist = Math.hypot(dx, dz) || 0.001;
    const targetYaw = Math.atan2(dx, dz);

    this.attackCooldown = Math.max(0, this.attackCooldown - safeDt);
    let strikeResult: TitanAttackStrike | null = null;

    if (this.state === 'stagger') {
      this.staggerTimer -= safeDt;
      if (this.spineNode) {
        this.spineNode.rotation.x = 0.48 + Math.sin(elapsed * 9) * 0.05;
      }
      if (this.staggerTimer <= 0) {
        this.state = 'chase';
        this.playClip('run');
      }
      return null;
    }

    if (this.state === 'patrol') {
      const aggroRange = this.isBoss ? 92 : this.isRival ? 44 : 62;
      if (horizDist <= aggroRange) {
        this.state = 'chase';
        this.playClip('run');
      } else if (this.patrolRadius > 1) {
        this.patrolAngle += safeDt * 0.35;
        const px = this.homePos.x + Math.cos(this.patrolAngle) * this.patrolRadius * 0.55;
        const pz = this.homePos.z + Math.sin(this.patrolAngle) * this.patrolRadius * 0.55;
        const pdx = px - this.group.position.x;
        const pdz = pz - this.group.position.z;
        const pDist = Math.hypot(pdx, pdz) || 1;
        this.group.position.x += (pdx / pDist) * this.moveSpeed * 0.45 * safeDt;
        this.group.position.z += (pdz / pDist) * this.moveSpeed * 0.45 * safeDt;
        this.yaw = Math.atan2(pdx, pdz);
      }
    } else if (this.state === 'chase') {
      this.turnToward(targetYaw, safeDt * (this.isBoss ? 1.8 : 3.2));

      const preferredRange = this.isRival ? 16.0 : this.isBoss ? 13.5 : 8.2;
      if (horizDist > preferredRange * 0.78) {
        this.group.position.x += Math.sin(this.yaw) * this.moveSpeed * safeDt;
        this.group.position.z += Math.cos(this.yaw) * this.moveSpeed * safeDt;
      } else if (this.isRival && horizDist < 8.5) {
        // Ahil backpedals to maintain rifle line-of-sight
        this.group.position.x -= Math.sin(this.yaw) * this.moveSpeed * 0.65 * safeDt;
        this.group.position.z -= Math.cos(this.yaw) * this.moveSpeed * 0.65 * safeDt;
      }

      const triggerDist = this.isRival ? 28.0 : this.isBoss ? 16.5 : 11.2;
      if (horizDist <= triggerDist && this.attackCooldown <= 0) {
        this.beginTelegraph(playerPos);
      }
    } else if (this.state === 'telegraph') {
      this.stateTimer -= safeDt;
      this.turnToward(targetYaw, safeDt * 1.4);

      const dur = this.isBoss ? 1.15 : this.isRival ? 0.95 : 0.78;
      const frac = 1 - Math.max(0, this.stateTimer / dur);

      if (this.telegraphMesh && this.telegraphMat) {
        this.telegraphMesh.visible = true;
        const pos = this.pendingAttack === 'rifle' ? playerPos : this.group.position;
        this.telegraphMesh.position.set(pos.x, 0.12, pos.z);
        const rad = this.attackRadius * (0.45 + frac * 0.55);
        this.telegraphMesh.scale.set(rad, 1, rad);
        this.telegraphMat.opacity = 0.25 + frac * 0.55;
      }

      if (this.stateTimer <= 0) {
        this.state =
          this.pendingAttack === 'slam'
            ? 'attack_slam'
            : this.pendingAttack === 'sweep'
              ? 'attack_sweep'
              : this.pendingAttack === 'rifle'
                ? 'attack_rifle'
                : 'attack_lunge';
        this.stateTimer = this.isBoss ? 0.62 : 0.45;
        this.attackApplied = false;
        this.playClip('attack');
      }
    } else if (
      this.state === 'attack_lunge' ||
      this.state === 'attack_sweep' ||
      this.state === 'attack_slam' ||
      this.state === 'attack_rifle'
    ) {
      this.stateTimer -= safeDt;

      if (this.state === 'attack_lunge') {
        this.group.position.x += Math.sin(this.yaw) * this.moveSpeed * 1.9 * safeDt;
        this.group.position.z += Math.cos(this.yaw) * this.moveSpeed * 1.9 * safeDt;
      }

      if (!this.attackApplied && this.stateTimer <= 0.26) {
        this.attackApplied = true;
        this.hideTelegraph();

        if (this.state === 'attack_slam') {
          this.bus.emit('combat:titanSlam', {
            position: { x: this.group.position.x, y: 0.2, z: this.group.position.z },
            radius: this.attackRadius,
          });
          this.bus.emit('feel:shake', { trauma: this.isBoss ? 0.65 : 0.38 });
        }

        const strikeDist = Math.hypot(
          playerPos.x - this.group.position.x,
          playerPos.z - this.group.position.z,
        );
        const playerLowEnough =
          this.state === 'attack_rifle'
            ? true
            : playerPos.y < (this.isBoss ? 9.5 : 5.2);

        const hit =
          this.state === 'attack_rifle'
            ? strikeDist < 32 && this.rng.chance(0.55)
            : strikeDist <= this.attackRadius && playerLowEnough;

        if (hit) {
          strikeResult = {
            damage: this.isBoss ? 28 : this.isRival ? 16 : 20,
            sourcePos: {
              x: this.group.position.x,
              y: this.group.position.y + this.height * 0.45,
              z: this.group.position.z,
            },
            cause:
              this.state === 'attack_slam'
                ? `${this.displayName} Seismic Slam`
                : this.state === 'attack_rifle'
                  ? 'Ahil’s Military Rifle Ambush'
                  : `${this.displayName} Claw Lunge`,
            radius: this.attackRadius,
          };
        }
      }

      if (this.stateTimer <= 0) {
        this.state = 'chase';
        this.attackCooldown = this.rng.range(this.isBoss ? 2.4 : 1.7, this.isBoss ? 3.5 : 2.7);
        this.playClip('run');
      }
    }

    // Clamp cleanly inside arena boundary
    const r = Math.hypot(this.group.position.x, this.group.position.z);
    const maxR = Math.max(12, arenaRadius - 5);
    if (r > maxR) {
      const s = maxR / r;
      this.group.position.x *= s;
      this.group.position.z *= s;
    }

    this.group.rotation.y = this.yaw;
    if (!this.mixer) {
      this.applyProceduralRigMotion(elapsed);
    }

    return strikeResult;
  }

  private beginTelegraph(playerPos: Vec3): void {
    this.state = 'telegraph';
    if (this.isRival) {
      this.pendingAttack = 'rifle';
      this.attackRadius = 2.6;
      this.stateTimer = 0.95;
    } else if (this.isBoss) {
      this.pendingAttack = this.rng.chance(0.58) ? 'slam' : 'sweep';
      this.attackRadius = this.pendingAttack === 'slam' ? 14.5 : 12.0;
      this.stateTimer = 1.15;
    } else {
      this.pendingAttack = this.rng.chance(0.55) ? 'lunge' : 'sweep';
      this.attackRadius = 7.4;
      this.stateTimer = 0.78;
    }

    this.playClip('telegraph');
    this.bus.emit('combat:titanTelegraph', {
      position:
        this.pendingAttack === 'rifle'
          ? { x: playerPos.x, y: 0.1, z: playerPos.z }
          : { x: this.group.position.x, y: 0.1, z: this.group.position.z },
      radius: this.attackRadius,
      attackType: this.pendingAttack === 'rifle' ? 'lunge' : this.pendingAttack,
      durationSec: this.stateTimer,
    });
  }

  private turnToward(targetYaw: number, maxStep: number): void {
    let diff = targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += Math.max(-maxStep, Math.min(maxStep, diff));
  }

  private applyProceduralRigMotion(elapsed: number): void {
    const strideFreq = this.isBoss ? 3.2 : 6.4;
    const isMoving = this.state === 'chase' || this.state === 'patrol' || this.state === 'attack_lunge';
    const stride = isMoving ? Math.sin(elapsed * strideFreq) : 0;

    if (this.legLNode) this.legLNode.rotation.x = stride * 0.55;
    if (this.legRNode) this.legRNode.rotation.x = -stride * 0.55;
    if (this.spineNode) {
      this.spineNode.rotation.x =
        this.state === 'telegraph' ? -0.22 : this.state === 'attack_slam' ? 0.52 : 0.18 + Math.abs(stride) * 0.06;
    }
    if (this.armLNode) {
      this.armLNode.rotation.x =
        this.state === 'telegraph' ? -1.85 : this.state === 'attack_slam' ? 0.55 : -stride * 0.45;
    }
    if (this.armRNode) {
      this.armRNode.rotation.x =
        this.state === 'telegraph' ? -1.85 : this.state === 'attack_slam' ? 0.55 : stride * 0.45;
    }
    if (this.jawNode) {
      this.jawNode.rotation.x =
        this.state === 'telegraph' ? 0.55 : 0.12 + Math.sin(elapsed * 3.1) * 0.08;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.actions.clear();
    this.instance?.dispose();
    this.instance = null;
    this.disposables.disposeAll();
    if (this.group.parent) this.group.parent.remove(this.group);
    if (this.vfxGroup.parent) this.vfxGroup.parent.remove(this.vfxGroup);
    this.group.clear();
    this.vfxGroup.clear();
  }
}
