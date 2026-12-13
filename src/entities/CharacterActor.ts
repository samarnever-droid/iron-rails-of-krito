import * as THREE from 'three';
import type { Vec3 } from '../game/types';
import type { ActorPoseCue, ActorPosePreset } from '../story/Act1Script';
import type { AssetRegistry, LoadedModelInstance, ModelAssetId } from '../assets/AssetRegistry';
import { DisposableRegistry } from '../core/DisposableRegistry';
import { stepSpring } from '../game/physics';
import { findAnimationClip, findNodeByPattern, getNodeWorldPosition } from './NodeLookup';

export type CharacterModelId = 'kreepa' | 'ahil' | 'general' | 'soldier' | 'dad' | 'mom';

export type CharacterAnimState =
  | 'idle'
  | 'idle_seated'
  | 'walk'
  | 'run'
  | 'air_glide'
  | 'wall_run'
  | 'dive'
  | 'crouch'
  | 'slash_left'
  | 'slash_right'
  | 'spin_cleave'
  | 'aim_rifle'
  | 'raise_hand_stop'
  | 'collapse_dead'
  | 'step_chains'
  | 'smirk_lean'
  | 'stand_alarm'
  | 'check_skirt'
  | 'sabotage'
  | 'hurt'
  | 'command';

interface RigNodes {
  hips: THREE.Object3D | null;
  torso: THREE.Object3D | null;
  head: THREE.Object3D | null;
  armL: THREE.Object3D | null;
  forearmL: THREE.Object3D | null;
  handL: THREE.Object3D | null;
  armR: THREE.Object3D | null;
  forearmR: THREE.Object3D | null;
  handR: THREE.Object3D | null;
  legL: THREE.Object3D | null;
  shinL: THREE.Object3D | null;
  legR: THREE.Object3D | null;
  shinR: THREE.Object3D | null;
  hair: THREE.Object3D | null;
  skirt: THREE.Object3D | null;
  coat: THREE.Object3D | null;
  rifle: THREE.Object3D | null;
  chains: THREE.Object3D | null;
  socketHandL: THREE.Object3D | null;
  socketHandR: THREE.Object3D | null;
  socketSkirtFold: THREE.Object3D | null;
  socketHipRig: THREE.Object3D | null;
  socketMuzzle: THREE.Object3D | null;
}

const CLIP_ALIAS_MAP: Record<CharacterAnimState, string[]> = {
  idle: ['idle', 'stand', 'breathe'],
  idle_seated: ['idle_seated', 'seated', 'sit'],
  walk: ['walk', 'patrol', 'step'],
  run: ['run', 'sprint', 'jog'],
  air_glide: ['air_glide', 'glide', 'fly', 'jump', 'fall'],
  wall_run: ['wall_run', 'run', 'air_glide'],
  dive: ['dive', 'roll', 'crouch'],
  crouch: ['crouch', 'huddle', 'kneel', 'dive'],
  slash_left: ['slash_left', 'slash', 'attack'],
  slash_right: ['slash_right', 'slash', 'attack'],
  spin_cleave: ['slash_right', 'slash_left', 'slash', 'attack'],
  aim_rifle: ['aim_rifle', 'aim', 'shoot', 'idle'],
  raise_hand_stop: ['raise_hand_stop', 'command', 'stop', 'idle'],
  collapse_dead: ['collapse_dead', 'death', 'collapse', 'fall'],
  step_chains: ['step_chains', 'walk', 'lunge', 'idle'],
  smirk_lean: ['smirk_lean', 'lean', 'idle'],
  stand_alarm: ['stand_alarm', 'alarm', 'stand', 'idle'],
  check_skirt: ['check_skirt', 'shock', 'crouch', 'idle'],
  sabotage: ['sabotage', 'crouch', 'aim_rifle', 'idle'],
  hurt: ['hurt', 'hit', 'stagger', 'idle'],
  command: ['command', 'raise_hand_stop', 'idle'],
};

const POSE_TO_ANIM: Record<ActorPosePreset, CharacterAnimState> = {
  seated_feast: 'idle_seated',
  twirl_knife: 'idle_seated',
  tuck_knife_skirt: 'check_skirt',
  brace_table: 'stand_alarm',
  sprint_to_window: 'run',
  point_south: 'stand_alarm',
  hallway_sprint: 'run',
  dive_shelter: 'dive',
  huddled_rubble: 'crouch',
  heave_timber: 'step_chains',
  patrol_ruins: 'walk',
  scramble_up: 'crouch',
  hold_chains: 'step_chains',
  lunge_chains: 'step_chains',
  draw_knife_strike: 'slash_right',
  collapse_ash: 'collapse_dead',
  aim_rifle_head: 'aim_rifle',
  shove_rifle_up: 'raise_hand_stop',
  command_stance: 'command',
  seated_train: 'idle_seated',
  glare_train: 'smirk_lean',
  smirk_train: 'smirk_lean',
  check_skirt_shock: 'check_skirt',
  walk_aisle: 'walk',
  catwalk_taunt: 'smirk_lean',
  gas_rig_ready: 'idle',
};

/**
 * CharacterActor:
 * Wraps any humanoid Blender GLB (`kreepa`, `ahil`, `general`, `soldier`, `dad`, `mom`)
 * with AnimationMixer clip crossfading, procedural articulated bone fallback,
 * secondary cloth/hair spring dynamics, Gas Rig + twin-blade + hidden knife attachments,
 * and exact world-space socket getters.
 */
export class CharacterActor {
  readonly id: CharacterModelId;
  readonly group = new THREE.Group();

  private readonly assets: AssetRegistry;
  private readonly disposables = new DisposableRegistry();
  private instance: LoadedModelInstance | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private readonly actions = new Map<CharacterAnimState, THREE.AnimationAction>();
  private activeAction: THREE.AnimationAction | null = null;
  private activeAnim: CharacterAnimState = 'idle';
  private activeStoryPose: ActorPosePreset | null = null;

  private nodes: RigNodes = {
    hips: null,
    torso: null,
    head: null,
    armL: null,
    forearmL: null,
    handL: null,
    armR: null,
    forearmR: null,
    handR: null,
    legL: null,
    shinL: null,
    legR: null,
    shinR: null,
    hair: null,
    skirt: null,
    coat: null,
    rifle: null,
    chains: null,
    socketHandL: null,
    socketHandR: null,
    socketSkirtFold: null,
    socketHipRig: null,
    socketMuzzle: null,
  };

  // Initial rest poses captured once so procedural blending never accumulates drift
  private readonly restRotations = new Map<THREE.Object3D, THREE.Euler>();
  private readonly restPositions = new Map<THREE.Object3D, THREE.Vector3>();

  // Optional wearable Gas Rig & weapon attachments
  private gasRigInstance: LoadedModelInstance | null = null;
  private gasRigNode: THREE.Object3D | null = null;
  private hookMuzzleL: THREE.Object3D | null = null;
  private hookMuzzleR: THREE.Object3D | null = null;
  private steamExhaustNode: THREE.Object3D | null = null;
  private gasRigEquipped = false;

  private bladeL: THREE.Object3D | null = null;
  private bladeR: THREE.Object3D | null = null;
  private bladesEquipped = false;

  private knifeMesh: THREE.Object3D | null = null;
  private knifeState: 'none' | 'hand' | 'skirt' = 'none';

  // Procedural motion & secondary spring state
  private animTime = 0;
  private speedRatio = 0;
  private slashPulse = 0;
  private slashSide: 1 | -1 = 1;
  private hairSpringVal = 0;
  private hairSpringVel = 0;
  private skirtSpringVal = 0;
  private skirtSpringVel = 0;
  private baseScaleY = 1;
  private squashTimer = 0;
  private squashAmp = 0;

  private disposed = false;

  constructor(id: CharacterModelId, assets: AssetRegistry) {
    this.id = id;
    this.assets = assets;
    this.group.name = `Actor_${id}`;
  }

  async load(options: { cloneMaterials?: boolean; attachGasRig?: boolean } = {}): Promise<void> {
    if (this.disposed) return;
    const inst = await this.assets.loadModel(this.id as ModelAssetId, {
      cloneMaterials: options.cloneMaterials ?? true,
    });
    if (this.disposed) {
      inst.dispose();
      return;
    }
    this.bindModelInstance(inst);

    if (options.attachGasRig || this.id === 'kreepa') {
      await this.loadGasRigAttachment();
      this.setGasRigEquipped(Boolean(options.attachGasRig));
    }

    if (this.id === 'kreepa') {
      this.buildWeaponAttachments();
    }
  }

  /** Synchronous bootstrap (uses cached GLB if preloaded, else stylized fallback immediately). */
  loadSync(options: { cloneMaterials?: boolean; attachGasRig?: boolean } = {}): void {
    if (this.disposed) return;
    const inst = this.assets.instantiateSync(this.id as ModelAssetId, {
      cloneMaterials: options.cloneMaterials ?? true,
    });
    this.bindModelInstance(inst);
    if (this.id === 'kreepa') {
      const rigInst = this.assets.instantiateSync('gas_rig', { cloneMaterials: false });
      this.attachGasRigInstance(rigInst);
      this.setGasRigEquipped(Boolean(options.attachGasRig));
      this.buildWeaponAttachments();
    }
  }

  private bindModelInstance(inst: LoadedModelInstance): void {
    if (this.instance) {
      this.group.remove(this.instance.root);
      this.instance.dispose();
    }
    this.instance = inst;
    this.group.add(inst.root);
    this.restRotations.clear();
    this.restPositions.clear();

    const find = (patterns: (string | RegExp)[]) =>
      findNodeByPattern(inst.root, patterns, inst.nodes);

    this.nodes = {
      hips: find(['Hips', 'Pelvis', /^hips/i]),
      torso: find(['Torso', 'Spine', 'Chest', /^spine/i]),
      head: find(['Head', /^head/i]),
      armL: find(['ArmL', 'UpperArmL', 'LeftArm', /^arm[_.]?l/i]),
      forearmL: find(['ForearmL', 'LowerArmL', /^forearm[_.]?l/i]),
      handL: find(['HandL', 'LeftHand', /^hand[_.]?l/i]),
      armR: find(['ArmR', 'UpperArmR', 'RightArm', /^arm[_.]?r/i]),
      forearmR: find(['ForearmR', 'LowerArmR', /^forearm[_.]?r/i]),
      handR: find(['HandR', 'RightHand', /^hand[_.]?r/i]),
      legL: find(['LegL', 'ThighL', /^leg[_.]?l/i]),
      shinL: find(['ShinL', 'CalfL', /^shin[_.]?l/i]),
      legR: find(['LegR', 'ThighR', /^leg[_.]?r/i]),
      shinR: find(['ShinR', 'CalfR', /^shin[_.]?r/i]),
      hair: find(['HairBack', 'Hair', /^hair/i]),
      skirt: find(['Skirt', /^skirt/i]),
      coat: find(['CoatTail', 'GreatcoatCape', 'Cape', /^coat/i]),
      rifle: find(['RifleMesh', 'Rifle', /^rifle/i]),
      chains: find(['IronChains', 'Chains', /^chain/i]),
      socketHandL: find(['Socket_HandL', 'HandL']),
      socketHandR: find(['Socket_HandR', 'HandR']),
      socketSkirtFold: find(['Socket_SkirtFold', 'Skirt']),
      socketHipRig: find(['Socket_HipRig', 'Socket_Back', 'Hips']),
      socketMuzzle: find(['Socket_Muzzle', 'RifleMuzzle', 'Muzzle']),
    };

    // Snapshot rest transforms for clean procedural blending
    const boneList = Object.values(this.nodes);
    for (let i = 0; i < boneList.length; i++) {
      const b = boneList[i];
      if (b) {
        this.restRotations.set(b, b.rotation.clone());
        this.restPositions.set(b, b.position.clone());
      }
    }

    // Bind AnimationMixer if GLB carries baked clips
    this.actions.clear();
    this.activeAction = null;
    if (inst.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(inst.root);
      const states = Object.keys(CLIP_ALIAS_MAP) as CharacterAnimState[];
      for (let i = 0; i < states.length; i++) {
        const st = states[i];
        const clip = findAnimationClip(inst.animations, CLIP_ALIAS_MAP[st]);
        if (clip) {
          const action = this.mixer.clipAction(clip);
          if (st === 'collapse_dead' || st === 'dive' || st === 'slash_left' || st === 'slash_right') {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = st === 'collapse_dead';
          }
          this.actions.set(st, action);
        }
      }
      const idleAction = this.actions.get('idle') ?? this.actions.values().next().value ?? null;
      if (idleAction) {
        idleAction.reset().setEffectiveWeight(1).play();
        this.activeAction = idleAction;
        this.mixer.update(0);
      }
    } else {
      this.mixer = null;
    }
  }

  private async loadGasRigAttachment(): Promise<void> {
    if (this.gasRigInstance || this.disposed) return;
    const rigInst = await this.assets.loadModel('gas_rig', { cloneMaterials: false });
    if (this.disposed) {
      rigInst.dispose();
      return;
    }
    this.attachGasRigInstance(rigInst);
  }

  private attachGasRigInstance(rigInst: LoadedModelInstance): void {
    this.gasRigInstance = rigInst;
    this.gasRigNode = rigInst.root;
    const mount = this.nodes.socketHipRig ?? this.nodes.hips ?? this.group;
    mount.add(rigInst.root);

    // If mounted directly on root instead of waist socket, lift to Kreepa's waist height
    if (mount === this.group) {
      rigInst.root.position.set(0, 0.92, -0.08);
    } else {
      rigInst.root.position.set(0, 0, -0.02);
    }

    this.hookMuzzleL = findNodeByPattern(
      rigInst.root,
      ['Socket_HookL', 'WinchL', 'HookL', /hook.*l/i],
      rigInst.nodes,
    );
    this.hookMuzzleR = findNodeByPattern(
      rigInst.root,
      ['Socket_HookR', 'WinchR', 'HookR', /hook.*r/i],
      rigInst.nodes,
    );
    this.steamExhaustNode = findNodeByPattern(
      rigInst.root,
      ['Socket_Jet', 'NozzleMain', 'Exhaust', /nozzle|jet/i],
      rigInst.nodes,
    );
    this.gasRigNode.visible = this.gasRigEquipped;
  }

  private buildWeaponAttachments(): void {
    if (this.bladeL || this.bladeR) return;
    const steelMat = this.assets.materials.getMaterial('temperedBladeSteel');
    const gripMat = this.assets.materials.getMaterial('leatherHarness');
    const brassMat = this.assets.materials.getMaterial('rivetedBrass');

    const makeSnapBlade = (name: string): THREE.Group => {
      const g = new THREE.Group();
      g.name = name;
      const grip = new THREE.Mesh(
        this.disposables.track(new THREE.CylinderGeometry(0.018, 0.02, 0.18, 8)),
        gripMat,
      );
      grip.rotation.x = Math.PI * 0.5;
      g.add(grip);

      const guard = new THREE.Mesh(
        this.disposables.track(new THREE.BoxGeometry(0.032, 0.09, 0.06)),
        brassMat,
      );
      guard.position.set(0, 0.01, 0.09);
      g.add(guard);

      const blade = new THREE.Mesh(
        this.disposables.track(new THREE.BoxGeometry(0.014, 0.055, 0.92)),
        steelMat,
      );
      blade.position.set(0, 0.015, 0.56);
      blade.castShadow = true;
      g.add(blade);
      return g;
    };

    this.bladeL = makeSnapBlade('KreepaSnapBladeL');
    this.bladeR = makeSnapBlade('KreepaSnapBladeR');
    const parentL = this.nodes.socketHandL ?? this.nodes.handL ?? this.group;
    const parentR = this.nodes.socketHandR ?? this.nodes.handR ?? this.group;
    parentL.add(this.bladeL);
    parentR.add(this.bladeR);
    this.bladeL.visible = this.bladesEquipped;
    this.bladeR.visible = this.bladesEquipped;

    // Hero small forged-steel dinner knife (Scene 1A & 1B defiance strike!)
    const knife = new THREE.Group();
    knife.name = 'KreepaSteelKnife';
    const handle = new THREE.Mesh(
      this.disposables.track(new THREE.CylinderGeometry(0.012, 0.014, 0.11, 8)),
      gripMat,
    );
    handle.rotation.x = Math.PI * 0.5;
    knife.add(handle);
    const kBlade = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(0.006, 0.024, 0.17)),
      steelMat,
    );
    kBlade.position.set(0, 0, 0.13);
    knife.add(kBlade);
    this.knifeMesh = knife;
    parentR.add(knife);
    knife.visible = false;
  }

  setGasRigEquipped(equipped: boolean): void {
    this.gasRigEquipped = equipped;
    if (this.gasRigNode) {
      this.gasRigNode.visible = equipped;
    }
  }

  isGasRigEquipped(): boolean {
    return this.gasRigEquipped;
  }

  setBladesEquipped(equipped: boolean): void {
    this.bladesEquipped = equipped;
    if (this.bladeL) this.bladeL.visible = equipped;
    if (this.bladeR) this.bladeR.visible = equipped;
  }

  setKnifeState(state: 'none' | 'hand' | 'skirt'): void {
    this.knifeState = state;
    if (!this.knifeMesh) return;
    if (state === 'none') {
      this.knifeMesh.visible = false;
      return;
    }
    this.knifeMesh.visible = true;
    const targetParent =
      state === 'skirt'
        ? this.nodes.socketSkirtFold ?? this.nodes.hips ?? this.group
        : this.nodes.socketHandR ?? this.nodes.handR ?? this.group;
    if (this.knifeMesh.parent !== targetParent) {
      targetParent.add(this.knifeMesh);
    }
    if (state === 'skirt') {
      this.knifeMesh.position.set(0, 0, 0);
      this.knifeMesh.rotation.set(Math.PI * 0.45, 0, 0.2);
    } else {
      this.knifeMesh.position.set(0, 0, 0.02);
      this.knifeMesh.rotation.set(0, 0, 0);
    }
  }

  setRifleVisible(visible: boolean): void {
    if (this.nodes.rifle) this.nodes.rifle.visible = visible;
  }

  setChainsVisible(visible: boolean): void {
    if (this.nodes.chains) this.nodes.chains.visible = visible;
  }

  playAnimation(state: CharacterAnimState, fadeSec = 0.16): void {
    if (this.activeAnim === state && state !== 'slash_left' && state !== 'slash_right') {
      return;
    }
    this.activeAnim = state;
    if (state === 'slash_left' || state === 'slash_right' || state === 'spin_cleave') {
      this.slashPulse = 1.0;
      this.slashSide = state === 'slash_left' ? -1 : 1;
    }

    if (this.mixer) {
      const next = this.actions.get(state);
      if (next) {
        if (this.activeAction && this.activeAction !== next) {
          next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          this.activeAction.crossFadeTo(next, Math.max(0.04, fadeSec), false);
        } else {
          next.reset().play();
        }
        this.activeAction = next;
      }
    }
  }

  /** Applies an authored Act1Script ActorPoseCue cleanly (position, facing, animation, props). */
  applyStoryPoseCue(cue: ActorPoseCue): void {
    this.activeStoryPose = cue.pose;
    if (cue.visible !== undefined) {
      this.group.visible = cue.visible;
    }
    if (cue.position) {
      this.group.position.set(cue.position.x, cue.position.y, cue.position.z);
    }
    if (cue.lookAt) {
      const dx = cue.lookAt.x - this.group.position.x;
      const dz = cue.lookAt.z - this.group.position.z;
      if (Math.hypot(dx, dz) > 0.01) {
        this.group.rotation.y = Math.atan2(dx, dz);
      }
    }
    if (cue.propState) {
      if (cue.propState.gasRigEquipped !== undefined) {
        this.setGasRigEquipped(cue.propState.gasRigEquipped);
      }
      if (cue.propState.bladesEquipped !== undefined) {
        this.setBladesEquipped(cue.propState.bladesEquipped);
      }
      if (cue.propState.knifeLocation) {
        if (cue.propState.knifeLocation === 'hand') this.setKnifeState('hand');
        else if (cue.propState.knifeLocation === 'skirt') this.setKnifeState('skirt');
        else this.setKnifeState('none');
      }
      if (cue.propState.chainsRaised !== undefined) {
        this.setChainsVisible(cue.propState.chainsRaised);
      }
    }
    const mapped = POSE_TO_ANIM[cue.pose] ?? 'idle';
    this.playAnimation(mapped, 0.22);
  }

  triggerSquashStretch(squashY = 0.88, durationSec = 0.18): void {
    this.squashAmp = squashY - 1;
    this.squashTimer = durationSec;
  }

  setMovementSpeedRatio(ratio: number): void {
    this.speedRatio = Math.max(0, Math.min(2, ratio));
  }

  update(dt: number, elapsed: number, velocity?: Vec3): void {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
    this.animTime += safeDt;

    if (this.mixer) {
      this.mixer.update(safeDt);
    }

    if (this.slashPulse > 0) {
      this.slashPulse = Math.max(0, this.slashPulse - safeDt * 4.2);
    }

    // Volume-preserving squash & stretch
    if (this.squashTimer > 0) {
      this.squashTimer = Math.max(0, this.squashTimer - safeDt);
      const t = this.squashTimer / 0.18;
      const sy = this.baseScaleY + this.squashAmp * t;
      const sxz = 1 / Math.sqrt(Math.max(0.5, sy));
      this.group.scale.set(sxz, sy, sxz);
    } else {
      this.group.scale.set(1, this.baseScaleY, 1);
    }

    // Apply procedural articulation whenever no dedicated baked clip is playing for this state
    const hasDedicatedClip = Boolean(this.mixer && this.actions.has(this.activeAnim));
    if (!hasDedicatedClip) {
      this.applyProceduralPose(elapsed);
    }

    // Always run secondary cloth/hair spring physics for lively silhouette motion
    const speedMag = velocity ? Math.hypot(velocity.x, velocity.y, velocity.z) : this.speedRatio * 10;
    const targetLag = Math.min(0.65, speedMag * 0.022);
    const hairNext = stepSpring(this.hairSpringVal, this.hairSpringVel, targetLag, 75, 9.5, safeDt);
    this.hairSpringVal = hairNext.value;
    this.hairSpringVel = hairNext.velocity;

    const skirtNext = stepSpring(
      this.skirtSpringVal,
      this.skirtSpringVel,
      targetLag * 0.7,
      62,
      8.5,
      safeDt,
    );
    this.skirtSpringVal = skirtNext.value;
    this.skirtSpringVel = skirtNext.velocity;

    if (this.nodes.hair) {
      const rest = this.restRotations.get(this.nodes.hair);
      if (rest) {
        this.nodes.hair.rotation.x = rest.x + this.hairSpringVal + Math.sin(elapsed * 4.5) * 0.04;
      }
    }
    if (this.nodes.skirt) {
      const rest = this.restRotations.get(this.nodes.skirt);
      if (rest) {
        this.nodes.skirt.rotation.x = rest.x + this.skirtSpringVal * 0.45;
      }
    }
    if (this.nodes.coat) {
      const rest = this.restRotations.get(this.nodes.coat);
      if (rest) {
        this.nodes.coat.rotation.x = rest.x + this.hairSpringVal * 0.65 + Math.sin(elapsed * 2.8) * 0.05;
      }
    }
  }

  private resetNodeToRest(node: THREE.Object3D | null): void {
    if (!node) return;
    const r = this.restRotations.get(node);
    const p = this.restPositions.get(node);
    if (r) node.rotation.copy(r);
    if (p) node.position.copy(p);
  }

  private applyProceduralPose(elapsed: number): void {
    const n = this.nodes;
    this.resetNodeToRest(n.hips);
    this.resetNodeToRest(n.torso);
    this.resetNodeToRest(n.head);
    this.resetNodeToRest(n.armL);
    this.resetNodeToRest(n.forearmL);
    this.resetNodeToRest(n.armR);
    this.resetNodeToRest(n.forearmR);
    this.resetNodeToRest(n.legL);
    this.resetNodeToRest(n.shinL);
    this.resetNodeToRest(n.legR);
    this.resetNodeToRest(n.shinR);

    const breathe = Math.sin(elapsed * 2.4) * 0.03;

    switch (this.activeAnim) {
      case 'idle_seated': {
        if (n.hips) n.hips.position.y -= 0.36;
        if (n.legL) n.legL.rotation.x -= 1.38;
        if (n.legR) n.legR.rotation.x -= 1.38;
        if (n.shinL) n.shinL.rotation.x += 1.35;
        if (n.shinR) n.shinR.rotation.x += 1.35;
        if (n.torso) n.torso.rotation.x += 0.05 + breathe;
        if (this.activeStoryPose === 'twirl_knife' && n.armR && n.forearmR) {
          n.armR.rotation.x -= 0.65;
          n.forearmR.rotation.x -= 0.55 + Math.sin(elapsed * 6.5) * 0.14;
        }
        break;
      }
      case 'run':
      case 'walk': {
        const freq = this.activeAnim === 'run' ? 11.5 : 6.2;
        const amp = this.activeAnim === 'run' ? 0.72 : 0.36;
        const stride = Math.sin(this.animTime * freq);
        if (n.hips) n.hips.position.y += Math.abs(stride) * (this.activeAnim === 'run' ? 0.07 : 0.03);
        if (n.torso) n.torso.rotation.x += this.activeAnim === 'run' ? 0.24 : 0.06;
        if (n.legL) n.legL.rotation.x += stride * amp;
        if (n.legR) n.legR.rotation.x -= stride * amp;
        if (n.shinL) n.shinL.rotation.x += Math.max(0, -stride) * amp * 0.85;
        if (n.shinR) n.shinR.rotation.x += Math.max(0, stride) * amp * 0.85;
        if (n.armL) n.armL.rotation.x -= stride * amp * 0.85;
        if (n.armR) n.armR.rotation.x += stride * amp * 0.85;
        if (n.forearmL) n.forearmL.rotation.x -= 0.55;
        if (n.forearmR) n.forearmR.rotation.x -= 0.55;
        break;
      }
      case 'air_glide':
      case 'wall_run': {
        if (n.torso) n.torso.rotation.x += 0.42;
        if (n.head) n.head.rotation.x -= 0.25;
        if (n.armL) {
          n.armL.rotation.x += 0.45;
          n.armL.rotation.z += 0.42;
        }
        if (n.armR) {
          n.armR.rotation.x += 0.45;
          n.armR.rotation.z -= 0.42;
        }
        if (n.legL) n.legL.rotation.x += 0.32;
        if (n.legR) n.legR.rotation.x -= 0.22;
        if (n.shinL) n.shinL.rotation.x += 0.45;
        if (n.shinR) n.shinR.rotation.x += 0.65;
        break;
      }
      case 'dive': {
        if (n.hips) n.hips.position.y -= 0.56;
        if (n.torso) n.torso.rotation.x += 1.25;
        if (n.armL) n.armL.rotation.x -= 1.3;
        if (n.armR) n.armR.rotation.x -= 1.3;
        if (n.legL) n.legL.rotation.x += 0.7;
        if (n.legR) n.legR.rotation.x += 0.5;
        break;
      }
      case 'crouch': {
        if (n.hips) n.hips.position.y -= 0.44;
        if (n.torso) n.torso.rotation.x += 0.42;
        if (n.legL) n.legL.rotation.x -= 1.1;
        if (n.legR) n.legR.rotation.x -= 1.0;
        if (n.shinL) n.shinL.rotation.x += 1.5;
        if (n.shinR) n.shinR.rotation.x += 1.4;
        if (n.armL) n.armL.rotation.x -= 0.65;
        if (n.armR) n.armR.rotation.x -= 0.65;
        break;
      }
      case 'slash_left':
      case 'slash_right':
      case 'spin_cleave': {
        const swing = Math.sin(this.slashPulse * Math.PI);
        if (n.torso) {
          n.torso.rotation.y += this.slashSide * (0.9 - swing * 1.8);
          n.torso.rotation.x += 0.28;
        }
        if (n.armR) {
          n.armR.rotation.x -= 1.25;
          n.armR.rotation.z -= 0.5 + swing * 0.9;
        }
        if (n.armL) {
          n.armL.rotation.x -= 0.95;
          n.armL.rotation.z += 0.5 + swing * 0.7;
        }
        break;
      }
      case 'aim_rifle': {
        if (n.torso) n.torso.rotation.y -= 0.28;
        if (n.armR) n.armR.rotation.x -= 1.35;
        if (n.forearmR) n.forearmR.rotation.x -= 0.35;
        if (n.armL) {
          n.armL.rotation.x -= 1.25;
          n.armL.rotation.z -= 0.35;
        }
        break;
      }
      case 'raise_hand_stop':
      case 'command': {
        if (n.armR) {
          n.armR.rotation.x -= 1.48;
          n.armR.rotation.z -= 0.22;
        }
        if (n.torso) n.torso.rotation.x += breathe;
        break;
      }
      case 'collapse_dead': {
        if (n.hips) {
          n.hips.position.y -= 0.74;
          n.hips.rotation.x -= 1.46;
        }
        if (n.armL) n.armL.rotation.z += 0.7;
        if (n.armR) n.armR.rotation.z -= 0.6;
        break;
      }
      case 'step_chains': {
        if (n.torso) n.torso.rotation.x += 0.16;
        if (n.armL) n.armL.rotation.x -= 1.05;
        if (n.armR) n.armR.rotation.x -= 0.85;
        break;
      }
      case 'check_skirt': {
        if (n.hips) n.hips.position.y -= 0.12;
        if (n.torso) n.torso.rotation.x += 0.24;
        if (n.head) n.head.rotation.x += 0.38;
        if (n.armR) {
          n.armR.rotation.x -= 0.45;
          n.armR.rotation.z += 0.25;
        }
        if (n.armL) {
          n.armL.rotation.x -= 0.45;
          n.armL.rotation.z -= 0.25;
        }
        break;
      }
      default: {
        if (n.torso) n.torso.rotation.x += breathe;
        if (n.armL) n.armL.rotation.z += 0.08 + breathe * 0.5;
        if (n.armR) n.armR.rotation.z -= 0.08 + breathe * 0.5;
        break;
      }
    }
  }

  getHookMuzzleWorld(side: 'left' | 'right', out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    const node = side === 'left' ? this.hookMuzzleL : this.hookMuzzleR;
    const xOff = side === 'left' ? 0.32 : -0.32;
    return getNodeWorldPosition(node, this.group, { x: xOff, y: 0.96, z: 0.1 }, out);
  }

  getSteamExhaustWorld(out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    return getNodeWorldPosition(this.steamExhaustNode, this.group, { x: 0, y: 0.92, z: -0.32 }, out);
  }

  getHandWorld(side: 'left' | 'right', out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    const node =
      side === 'left'
        ? this.nodes.socketHandL ?? this.nodes.handL
        : this.nodes.socketHandR ?? this.nodes.handR;
    const xOff = side === 'left' ? 0.35 : -0.35;
    return getNodeWorldPosition(node, this.group, { x: xOff, y: 1.05, z: 0.25 }, out);
  }

  getRifleMuzzleWorld(out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    return getNodeWorldPosition(this.nodes.socketMuzzle, this.group, { x: -0.22, y: 1.38, z: 0.95 }, out);
  }

  getHeadWorld(out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    return getNodeWorldPosition(this.nodes.head, this.group, { x: 0, y: 1.48, z: 0 }, out);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.actions.clear();
    this.gasRigInstance?.dispose();
    this.gasRigInstance = null;
    this.instance?.dispose();
    this.instance = null;
    this.disposables.disposeAll();
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
    this.group.clear();
  }
}
