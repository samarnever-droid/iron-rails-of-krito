import * as THREE from 'three';
import type { AABB, Vec3 } from '../game/types';
import type { ActorPoseCue } from '../story/Act1Script';
import type { FlightRingTarget, GrappleAnchorPoint, SupplyStation } from './SceneContract';
import { makeCenteredAABB, type IRailScene } from './SceneUtils';
import type { AssetRegistry, LoadedModelInstance } from '../assets/AssetRegistry';
import { DisposableRegistry } from '../core/DisposableRegistry';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { SeededRng } from '../core/SeededRng';
import { CharacterActor, findNodeByPattern } from '../entities';

type TrainActorId = 'kreepa' | 'ahil' | 'general';

/**
 * Scene 2: The Armored Train — dim rattling riveted-steel troop car hurtling south.
 * Loads the real 45.7k-tri Blender `armored_train.glb` and aligns its hollow
 * `TroopCarInterior` cleanly around origin (X: -8.2..+8.2, Y: 0..3.0, Z: -1.86..+1.86)
 * so every Act1Script camera shot and actor pose frames cleanly with zero clipping.
 *
 * Named objects: armoredTrain, trainDoor, train_door, lantern, kreepa, ahil, general.
 */
export class Scene2ArmoredTrain implements IRailScene {
  readonly id = 'armored_train' as const;
  readonly opaqueGroup = new THREE.Group();
  readonly vfxGroup = new THREE.Group();
  readonly colliders: AABB[] = [];
  readonly grappleAnchors: GrappleAnchorPoint[] = [];
  readonly flightRings: FlightRingTarget[] = [];
  readonly supplyStations: SupplyStation[] = [];
  readonly arenaRadius = 8;
  readonly spawnPoint: Vec3 = { x: -0.8, y: 0, z: -1.15 };
  readonly spawnYaw = 0;

  private readonly assets: AssetRegistry;
  private readonly bus: EventBus<GameEventMap>;
  private readonly rng: SeededRng;
  private readonly disposables = new DisposableRegistry();
  private readonly namedObjects = new Map<string, THREE.Object3D>();
  private readonly actors = new Map<TrainActorId, CharacterActor>();
  private readonly cliffs: THREE.Mesh[] = [];
  private readonly unsubs: Array<() => void> = [];

  private readonly trainContainer = new THREE.Group();
  private readonly fallbackGroup = new THREE.Group();
  private trainModel: LoadedModelInstance | null = null;

  private lanternPivot: THREE.Object3D | null = null;
  private lanternLight: THREE.PointLight | null = null;
  private slitRimLightL: THREE.PointLight | null = null;
  private slitRimLightR: THREE.PointLight | null = null;

  private slidingDoorNode: THREE.Object3D | null = null;
  private doorClosedX = 0;
  private doorSlideOffset = 0;
  private doorTargetSlide = -1.75; // Open as General enters, slams to 0 on door_slam!
  private doorSlamPulse = 0;

  private trainBaseY = 0;
  private disposed = false;

  constructor(assets: AssetRegistry, bus: EventBus<GameEventMap>, rng: SeededRng) {
    this.assets = assets;
    this.bus = bus;
    this.rng = rng;
    this.opaqueGroup.name = 'Scene2_Opaque';
    this.vfxGroup.name = 'Scene2_Vfx';
    this.trainContainer.name = 'armoredTrain';
    this.fallbackGroup.name = 'Scene2_ProceduralFallback';

    this.opaqueGroup.add(this.trainContainer);
    this.trainContainer.add(this.fallbackGroup);
    this.namedObjects.set('armoredTrain', this.trainContainer);

    this.buildProceduralFallback();
    this.buildExteriorCanyonParallax();
    this.buildInteriorLights();

    this.unsubs.push(
      this.bus.on('story:doorSlam', () => {
        this.handleStoryCue('door_slam');
      }),
    );
  }

  private addFallbackBox(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    matKey: 'darkTimber' | 'armoredSteel' | 'rivetedBrass',
  ): THREE.Mesh {
    const m = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(w, h, d)),
      this.assets.materials.getMaterial(matKey),
    );
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    this.fallbackGroup.add(m);
    return m;
  }

  /**
   * Procedural troop car fallback aligned along the X axis (matching `armored_train.glb`
   * `TroopCarInterior` and `SCENE_2_SCRIPT`). Hidden as soon as `armored_train.glb` loads.
   */
  private buildProceduralFallback(): void {
    // Hollow car along X: -8.5..+8.5, Y: 0..3.0, Z: -1.9..+1.9
    this.addFallbackBox(17.2, 0.25, 4.0, 0, -0.125, 0, 'darkTimber');
    this.addFallbackBox(17.2, 0.25, 4.0, 0, 3.05, 0, 'armoredSteel');
    this.addFallbackBox(17.2, 3.1, 0.2, 0, 1.55, -1.95, 'armoredSteel');
    this.addFallbackBox(17.2, 3.1, 0.2, 0, 1.55, 1.95, 'armoredSteel');
    this.addFallbackBox(0.25, 3.1, 4.0, -8.5, 1.55, 0, 'armoredSteel');
    this.addFallbackBox(0.25, 3.1, 4.0, 8.5, 1.55, 0, 'armoredSteel');

    // Interior benches along Z = ±1.42
    this.addFallbackBox(13.5, 0.52, 0.58, -0.4, 0.26, -1.42, 'darkTimber');
    this.addFallbackBox(11.5, 0.52, 0.58, -1.2, 0.26, 1.42, 'darkTimber');

    // Structural riveted ribs
    for (let x = -6; x <= 6; x += 3) {
      this.addFallbackBox(0.22, 0.22, 3.8, x, 2.85, 0, 'armoredSteel');
    }

    // Fallback cage lantern
    const fallbackLantern = new THREE.Group();
    fallbackLantern.name = 'FallbackLantern';
    fallbackLantern.position.set(-0.4, 2.88, 0);
    const chain = new THREE.Mesh(
      this.disposables.track(new THREE.CylinderGeometry(0.02, 0.02, 0.65, 6)),
      this.assets.materials.getMaterial('armoredSteel'),
    );
    chain.position.y = -0.32;
    const cage = new THREE.Mesh(
      this.disposables.track(new THREE.CylinderGeometry(0.14, 0.16, 0.34, 8)),
      this.disposables.track(
        new THREE.MeshStandardMaterial({
          color: '#ffb44c',
          emissive: '#ff9630',
          emissiveIntensity: 2.2,
          roughness: 0.3,
        }),
      ),
    );
    cage.position.y = -0.78;
    fallbackLantern.add(chain, cage);
    this.fallbackGroup.add(fallbackLantern);
    this.lanternPivot = fallbackLantern;
    this.namedObjects.set('lantern', fallbackLantern);

    // Fallback sliding door
    const fallbackDoor = this.addFallbackBox(2.1, 2.4, 0.16, 5.4, 1.2, 1.85, 'armoredSteel');
    fallbackDoor.name = 'FallbackSteelDoor';
    this.slidingDoorNode = fallbackDoor;
    this.doorClosedX = fallbackDoor.position.x;
    this.namedObjects.set('trainDoor', fallbackDoor);
    this.namedObjects.set('train_door', fallbackDoor);

    // Colliders keeping any free camera/entity cleanly inside the troop car
    this.colliders.push(
      makeCenteredAABB(0, 0, -1.95, 17.2, 3.2, 0.3, { tag: 'train_wall' }),
      makeCenteredAABB(0, 0, 1.95, 17.2, 3.2, 0.3, { tag: 'train_wall' }),
      makeCenteredAABB(-8.5, 0, 0, 0.3, 3.2, 4.0, { tag: 'train_wall' }),
      makeCenteredAABB(8.5, 0, 0, 0.3, 3.2, 4.0, { tag: 'train_wall' }),
    );
  }

  /**
   * Dark stratified basalt canyon cliffs rushing past outside the barred slit windows
   * (`SlitWindowsL` at Z < -2.2 and `SlitWindowsR` at Z > +2.2) along the X travel axis.
   */
  private buildExteriorCanyonParallax(): void {
    const cliffMat = this.assets.materials.getMaterial('canyonRock');
    const spireGeo = this.disposables.track(new THREE.CylinderGeometry(2.6, 5.4, 24, 7));

    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const cliff = new THREE.Mesh(spireGeo, cliffMat);
      const laneIdx = Math.floor(i / 2);
      const sx = 1.0 + this.rng.range(0, 0.9);
      const sy = 0.8 + this.rng.range(0, 0.7);
      const sz = 0.9 + this.rng.range(0, 0.6);
      cliff.scale.set(sx, sy, sz);
      cliff.position.set(
        -56 + laneIdx * 16 + this.rng.range(-3, 3),
        3.5 + this.rng.range(-2, 3),
        side * (8.5 + this.rng.range(0, 5.5)),
      );
      cliff.rotation.y = this.rng.range(0, Math.PI * 2);
      this.opaqueGroup.add(cliff);
      this.cliffs.push(cliff);
    }
  }

  private buildInteriorLights(): void {
    // Warm flickering practical inside the swaying overhead cage lantern
    this.lanternLight = new THREE.PointLight('#ffa844', 12.5, 15, 1.55);
    this.lanternLight.position.set(0, -0.78, 0);
    this.lanternLight.castShadow = false;
    if (this.lanternPivot) {
      this.lanternPivot.add(this.lanternLight);
    }

    // Cool steel-blue rim accents pulsing softly through the barred slit windows
    this.slitRimLightL = new THREE.PointLight('#4e6f8f', 4.2, 10, 1.6);
    this.slitRimLightL.position.set(-1.2, 1.9, -2.6);
    this.opaqueGroup.add(this.slitRimLightL);

    this.slitRimLightR = new THREE.PointLight('#4e6f8f', 4.2, 10, 1.6);
    this.slitRimLightR.position.set(1.4, 1.9, 2.6);
    this.opaqueGroup.add(this.slitRimLightR);
  }

  async load(): Promise<void> {
    if (this.disposed) return;

    // 1. Load real 45.7k-tri Blender armored_train.glb
    try {
      const train = await this.assets.loadModel('armored_train', { cloneMaterials: false });
      if (this.disposed) {
        train.dispose();
        return;
      }

      this.trainModel = train;
      this.alignTroopCarInteriorToOrigin(train);
      this.trainContainer.add(train.root);
      this.fallbackGroup.visible = false;

      // Wire real OverheadCageLantern / CageLantern
      const overheadLantern = findNodeByPattern(
        train.root,
        ['OverheadCageLantern', 'CageLantern', /lantern/i],
        train.nodes,
      );
      if (overheadLantern) {
        this.lanternPivot = overheadLantern;
        this.namedObjects.set('lantern', overheadLantern);
        if (this.lanternLight) {
          overheadLantern.add(this.lanternLight);
          this.lanternLight.position.set(0, -0.68, 0);
        }
      }

      // Wire real TroopSlidingDoor / SteelDoor
      const slidingDoor = findNodeByPattern(
        train.root,
        ['TroopSlidingDoor', 'SteelDoor', /sliding.*door/i, /door/i],
        train.nodes,
      );
      if (slidingDoor) {
        this.slidingDoorNode = slidingDoor;
        this.doorClosedX = slidingDoor.position.x;
        this.namedObjects.set('trainDoor', slidingDoor);
        this.namedObjects.set('train_door', slidingDoor);
      }

      // Register cannon turret node if queried
      const turret = findNodeByPattern(train.root, ['CannonTurretBase', /turret/i], train.nodes);
      if (turret) {
        this.namedObjects.set('cannonTurret_0', turret);
      }
    } catch {
      // Procedural fallback remains visible and playable if GLB fails.
    }

    // 2. Load real Blender cast: Kreepa, Ahil, and General (zero nonexistent 'judge'!)
    const castSpecs: Array<{
      id: TrainActorId;
      pos: Vec3;
      yaw: number;
      anim: 'idle_seated' | 'idle';
    }> = [
      { id: 'kreepa', pos: { x: -0.8, y: 0, z: -1.26 }, yaw: 0.15, anim: 'idle_seated' },
      { id: 'ahil', pos: { x: -0.3, y: 0, z: 1.18 }, yaw: Math.PI - 0.25, anim: 'idle_seated' },
      { id: 'general', pos: { x: 2.4, y: 0, z: 0.0 }, yaw: -Math.PI * 0.5, anim: 'idle' },
    ];

    for (const spec of castSpecs) {
      if (this.disposed) return;
      try {
        const actor = new CharacterActor(spec.id, this.assets);
        await actor.load({ cloneMaterials: true });
        if (this.disposed) {
          actor.dispose();
          return;
        }
        actor.group.position.set(spec.pos.x, spec.pos.y, spec.pos.z);
        actor.group.rotation.y = spec.yaw;
        actor.playAnimation(spec.anim);
        this.opaqueGroup.add(actor.group);
        this.actors.set(spec.id, actor);
        this.namedObjects.set(spec.id, actor.group);
      } catch {
        // Scene remains playable if an individual character model fails.
      }
    }
  }

  /**
   * Computes the exact bounding box of `TroopCarInterior` inside `armored_train.glb`
   * and shifts `train.root` so the interior floor sits cleanly at `Y = 0` centered at
   * `(X = 0, Z = 0)`. Guarantees zero wall/floor clipping for all `SCENE_2_SCRIPT` shots.
   */
  private alignTroopCarInteriorToOrigin(train: LoadedModelInstance): void {
    train.root.updateMatrixWorld(true);
    const interior = findNodeByPattern(
      train.root,
      ['TroopCarInterior', 'TroopCar', /troop.*interior/i],
      train.nodes,
    );

    if (interior) {
      const box = new THREE.Box3().setFromObject(interior);
      if (!box.isEmpty()) {
        const centerX = (box.min.x + box.max.x) * 0.5;
        const centerZ = (box.min.z + box.max.z) * 0.5;
        const floorY = box.min.y;
        train.root.position.set(-centerX, -floorY, -centerZ);
        this.trainBaseY = train.root.position.y;
        train.root.updateMatrixWorld(true);
        return;
      }
    }

    // Verified fallback offset from armored_train.glb (`TroopCarInterior` [-20.06, 1.29, -1.86]..[-3.54, 4.26, 1.86])
    train.root.position.set(11.8, -1.29, 0);
    this.trainBaseY = -1.29;
    train.root.updateMatrixWorld(true);
  }

  getNamedObject(name: string): THREE.Object3D | null {
    return this.namedObjects.get(name) ?? null;
  }

  applyStoryPoses(poses: readonly ActorPoseCue[]): void {
    for (const p of poses) {
      if (p.propState?.trainDoorOpen !== undefined) {
        this.doorTargetSlide = p.propState.trainDoorOpen ? -1.75 : 0;
        if (!p.propState.trainDoorOpen) {
          this.doorSlamPulse = 0.45;
        }
      }
      if (p.actorId === 'train_door') continue;
      if (p.actorId === 'kreepa' || p.actorId === 'ahil' || p.actorId === 'general') {
        const actor = this.actors.get(p.actorId);
        if (actor) {
          let adjustedCue = p;
          if (p.position) {
            const clampedX = Math.max(-6.8, Math.min(6.8, p.position.x));
            let clampedZ = Math.max(-1.32, Math.min(1.32, p.position.z));
            if (p.actorId === 'kreepa' && (p.pose === 'seated_train' || p.pose === 'check_skirt_shock')) {
              clampedZ = -1.26;
            }
            adjustedCue = {
              ...p,
              position: { x: clampedX, y: Math.max(0, p.position.y), z: clampedZ },
            };
          }
          actor.applyStoryPoseCue(adjustedCue);
          if (p.visible !== undefined) actor.group.visible = p.visible;
        }
      }
    }
  }

  handleStoryCue(cue: string): void {
    if (cue === 'door_slam' || cue === 'steel_door_slam') {
      this.doorTargetSlide = 0;
      this.doorSlamPulse = 0.85;
    }
  }

  applyQaPreset(stateName: string): void {
    if (stateName === 'scene-2-train') {
      this.doorTargetSlide = -1.75;
      this.doorSlideOffset = -1.75;
    } else if (stateName === 'scene-2-skirt') {
      this.doorTargetSlide = 0;
      this.doorSlideOffset = 0;
    }
    if (this.slidingDoorNode) {
      this.slidingDoorNode.position.x = this.doorClosedX + this.doorSlideOffset;
    }
  }

  update(dt: number, elapsed: number): void {
    const d = Math.min(Math.max(dt, 0.0001), 0.05);

    // 1. Pendulum sway + warm coal-lantern flicker on OverheadCageLantern
    if (this.lanternPivot) {
      this.lanternPivot.rotation.z = Math.sin(elapsed * 1.85) * 0.14;
      this.lanternPivot.rotation.x = Math.sin(elapsed * 1.25 + 0.9) * 0.07;
    }
    if (this.lanternLight) {
      this.lanternLight.intensity =
        12.2 + Math.sin(elapsed * 11.3) * 0.95 + Math.cos(elapsed * 23.7) * 0.45;
    }

    // 2. Rhythmic slit-window rim pulse as basalt canyon cliffs whip past
    const cliffPulse = 0.55 + 0.45 * Math.sin(elapsed * 6.4);
    if (this.slitRimLightL) this.slitRimLightL.intensity = 2.6 + cliffPulse * 2.4;
    if (this.slitRimLightR) this.slitRimLightR.intensity = 2.6 + (1 - cliffPulse) * 2.4;

    // 3. Sliding armored steel door animation (snaps faster on door_slam!)
    const doorSpeed = this.doorTargetSlide === 0 ? 11.0 : 4.5;
    this.doorSlideOffset += (this.doorTargetSlide - this.doorSlideOffset) * Math.min(1, d * doorSpeed);
    if (this.slidingDoorNode) {
      this.slidingDoorNode.position.x = this.doorClosedX + this.doorSlideOffset;
    }

    // 4. Subtle rail-joint car vibration + slam jolt
    if (this.doorSlamPulse > 0) {
      this.doorSlamPulse = Math.max(0, this.doorSlamPulse - d * 2.8);
    }
    const railBeat = Math.pow(Math.max(0, Math.sin(elapsed * 7.8)), 8) * 0.018;
    const slamJolt = this.doorSlamPulse * (this.rng.next() - 0.5) * 0.04;
    if (this.trainModel) {
      this.trainModel.root.position.y = this.trainBaseY + railBeat + slamJolt;
    }

    // 5. Scroll dark canyon cliffs rapidly past outside the slit windows along -X
    for (let i = 0; i < this.cliffs.length; i++) {
      const c = this.cliffs[i];
      c.position.x -= d * 34;
      if (c.position.x < -64) c.position.x += 128;
    }

    // 6. Update real Blender actors
    for (const actor of this.actors.values()) {
      actor.update(d, elapsed);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
    for (const actor of this.actors.values()) actor.dispose();
    this.actors.clear();
    this.trainModel?.dispose();
    this.trainModel = null;
    this.disposables.disposeAll();
    this.namedObjects.clear();
    this.cliffs.length = 0;
    if (this.opaqueGroup.parent) this.opaqueGroup.parent.remove(this.opaqueGroup);
    if (this.vfxGroup.parent) this.vfxGroup.parent.remove(this.vfxGroup);
    this.opaqueGroup.clear();
    this.vfxGroup.clear();
  }
}
