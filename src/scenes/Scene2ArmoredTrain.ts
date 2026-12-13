import * as THREE from 'three';
import type { AABB, Vec3 } from '../game/types';
import type { ActorPoseCue } from '../story/Act1Script';
import type { FlightRingTarget, GrappleAnchorPoint, SupplyStation } from './SceneContract';
import { makeCenteredAABB, type IRailScene } from './SceneUtils';
import type { AssetRegistry } from '../assets/AssetRegistry';
import { DisposableRegistry } from '../core/DisposableRegistry';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { SeededRng } from '../core/SeededRng';
import { CharacterActor } from '../entities';

/**
 * Scene 2: the dim riveted-steel troop car of the southbound armored train.
 * Named objects: trainDoor, lantern, cannonTurret_0..1, general, ahil, judge(soldier).
 */
export class Scene2ArmoredTrain implements IRailScene {
  readonly id = 'armored_train' as const;
  readonly opaqueGroup = new THREE.Group();
  readonly vfxGroup = new THREE.Group();
  readonly colliders: AABB[] = [];
  readonly grappleAnchors: GrappleAnchorPoint[] = [];
  readonly flightRings: FlightRingTarget[] = [];
  readonly supplyStations: SupplyStation[] = [];
  readonly arenaRadius = 7;
  readonly spawnPoint: Vec3 = { x: 0, y: 0, z: 10 };
  readonly spawnYaw = Math.PI;

  private readonly assets: AssetRegistry;
  private readonly disposables = new DisposableRegistry();
  private readonly namedObjects = new Map<string, THREE.Object3D>();
  private readonly actors: CharacterActor[] = [];
  private readonly cliffs: THREE.Mesh[] = [];
  private lantern = new THREE.Group();
  private lanternLight: THREE.PointLight | null = null;
  private door = new THREE.Group();
  private doorTarget = 0;
  private doorAngle = 0;
  private disposed = false;

  constructor(assets: AssetRegistry, _bus: EventBus<GameEventMap>, _rng: SeededRng) {
    this.assets = assets;
    this.opaqueGroup.name = 'Scene2_Opaque';
    this.vfxGroup.name = 'Scene2_Vfx';
    this.build();
  }

  private box(w: number, h: number, d: number, x: number, y: number, z: number, mat: string): THREE.Mesh {
    const m = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(w, h, d)),
      this.assets.materials.getMaterial(mat as never),
    );
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    this.opaqueGroup.add(m);
    return m;
  }

  private build(): void {
    // Car shell: 8 wide, 30 long (z -15..15), 4.6 tall
    this.box(8, 0.4, 30, 0, -0.2, 0, 'darkTimber');
    this.box(8, 0.3, 30, 0, 4.75, 0, 'armoredSteel');
    this.box(0.3, 4.6, 30, -4, 2.3, 0, 'armoredSteel');
    this.box(0.3, 4.6, 30, 4, 2.3, 0, 'armoredSteel');
    this.box(8, 4.6, 0.3, 0, 2.3, 15, 'armoredSteel');
    this.colliders.push(
      makeCenteredAABB(-4, 0, 0, 0.3, 4.6, 30, { tag: 'train_wall' }),
      makeCenteredAABB(4, 0, 0, 0.3, 4.6, 30, { tag: 'train_wall' }),
      makeCenteredAABB(0, 0, 15, 8, 4.6, 0.3, { tag: 'train_wall' }),
      makeCenteredAABB(0, 0, -15, 8, 4.6, 0.3, { tag: 'train_wall' }),
    );
    // Ribs
    for (let z = -12; z <= 12; z += 6) this.box(8, 0.25, 0.25, 0, 4.4, z, 'armoredSteel');

    // Benches
    for (const sx of [-3, 3]) {
      this.box(1.1, 0.5, 20, sx, 0.5, 0, 'darkTimber');
    }
    this.colliders.push(makeCenteredAABB(0, 0, -6, 1.6, 1.0, 1.6, { tag: 'table' }));

    // Windows with scrolling basalt cliffs outside
    const cliffMat = this.assets.materials.getMaterial('garrisonStone');
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const cliff = new THREE.Mesh(this.disposables.track(new THREE.BoxGeometry(3, 8, 6)), cliffMat);
      cliff.position.set(side * 12, 3, -40 + Math.floor(i / 2) * 20);
      this.opaqueGroup.add(cliff);
      this.cliffs.push(cliff);
    }

    // Swaying cage lantern
    this.lantern.name = 'lantern';
    const cage = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(0.35, 0.5, 0.35)),
      this.disposables.track(new THREE.MeshBasicMaterial({ color: 0xffb347 })),
    );
    cage.position.y = -1.1;
    const chain = new THREE.Mesh(
      this.disposables.track(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 4)),
      this.assets.materials.getMaterial('armoredSteel'),
    );
    chain.position.y = -0.5;
    this.lantern.add(chain, cage);
    this.lantern.position.set(0, 4.6, -4);
    this.lanternLight = new THREE.PointLight(0xffa550, 14, 14, 1.6);
    this.lanternLight.position.set(0, -1.1, 0);
    this.lantern.add(this.lanternLight);
    this.opaqueGroup.add(this.lantern);
    this.namedObjects.set('lantern', this.lantern);

    // Sliding rear door (hinged on its z=15 wall opening side)
    this.door.name = 'trainDoor';
    const leaf = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(2.4, 3.8, 0.2)),
      this.assets.materials.getMaterial('armoredSteel'),
    );
    leaf.position.set(1.2, 1.9, 0);
    leaf.castShadow = true;
    this.door.add(leaf);
    this.door.position.set(-1.2, 0, 14.8);
    this.opaqueGroup.add(this.door);
    this.namedObjects.set('trainDoor', this.door);

    // Cannon turrets on the roof/gun ports
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group();
      g.name = `cannonTurret_${i}`;
      const base = new THREE.Mesh(
        this.disposables.track(new THREE.CylinderGeometry(0.5, 0.6, 0.4, 10)),
        this.assets.materials.getMaterial('armoredSteel'),
      );
      const barrel = new THREE.Mesh(
        this.disposables.track(new THREE.CylinderGeometry(0.12, 0.16, 1.8, 8)),
        this.assets.materials.getMaterial('armoredSteel'),
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.3, -0.9);
      g.add(base, barrel);
      g.position.set(i === 0 ? -3.5 : 3.5, 3.2, -10);
      g.rotation.y = i === 0 ? Math.PI / 2 : -Math.PI / 2;
      this.opaqueGroup.add(g);
      this.namedObjects.set(g.name, g);
    }
  }

  async load(): Promise<void> {
    if (this.disposed) return;
    const specs: Array<{ id: 'general' | 'ahil' | 'soldier'; key: string; pos: [number, number, number]; yaw: number }> = [
      { id: 'general', key: 'general', pos: [0, 0, -9], yaw: 0 },
      { id: 'ahil', key: 'ahil', pos: [3, 0.9, -3], yaw: -Math.PI / 2 },
      { id: 'soldier', key: 'judge', pos: [-1.5, 0, -9.5], yaw: 0.2 },
    ];
    for (const s of specs) {
      try {
        const a = new CharacterActor(s.id, this.assets);
        await a.load({ cloneMaterials: true });
        if (this.disposed) {
          a.dispose();
          return;
        }
        a.group.position.set(...s.pos);
        a.group.rotation.y = s.yaw;
        this.opaqueGroup.add(a.group);
        this.actors.push(a);
        this.namedObjects.set(s.key, a.group);
      } catch {
        // Fallback: scene remains playable without actor models.
      }
    }
  }

  getNamedObject(name: string): THREE.Object3D | null {
    return this.namedObjects.get(name) ?? null;
  }

  applyStoryPoses(poses: readonly ActorPoseCue[]): void {
    for (const p of poses) {
      if (p.propState?.trainDoorOpen !== undefined) {
        this.doorTarget = p.propState.trainDoorOpen ? -Math.PI * 0.45 : 0;
      }
      if (p.actorId === 'general' || p.actorId === 'ahil' || p.actorId === 'soldier') {
        const a = this.actors.find((x) => x.id === p.actorId);
        a?.applyStoryPoseCue(p);
      }
    }
  }

  handleStoryCue(cue: string): void {
    if (cue === 'door_slam') this.doorTarget = 0;
  }

  update(dt: number, elapsed: number): void {
    this.lantern.rotation.z = Math.sin(elapsed * 1.7) * 0.12;
    this.lantern.rotation.x = Math.sin(elapsed * 1.1 + 1) * 0.05;
    if (this.lanternLight) this.lanternLight.intensity = 14 + Math.sin(elapsed * 9) * 0.8;
    this.doorAngle += (this.doorTarget - this.doorAngle) * Math.min(1, dt * 6);
    this.door.rotation.y = this.doorAngle;
    for (const c of this.cliffs) {
      c.position.z += dt * 28;
      if (c.position.z > 40) c.position.z -= 80;
    }
    for (const a of this.actors) a.update?.(dt, elapsed);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const a of this.actors) a.dispose();
    this.actors.length = 0;
    this.disposables.disposeAll();
    this.namedObjects.clear();
    this.cliffs.length = 0;
    if (this.opaqueGroup.parent) this.opaqueGroup.parent.remove(this.opaqueGroup);
    if (this.vfxGroup.parent) this.vfxGroup.parent.remove(this.vfxGroup);
    this.opaqueGroup.clear();
    this.vfxGroup.clear();
  }
}
