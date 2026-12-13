import * as THREE from 'three';
import type { AABB, Vec3 } from '../game/types';
import type { ActorPoseCue } from '../story/Act1Script';
import type { FlightRingTarget, GrappleAnchorPoint, SupplyStation } from './SceneContract';
import { createTexturedGround, makeCenteredAABB, type IRailScene } from './SceneUtils';
import type { AssetRegistry, LoadedModelInstance } from '../assets/AssetRegistry';
import { ProceduralWorldKit } from '../assets/ProceduralWorldKit';
import { DisposableRegistry } from '../core/DisposableRegistry';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { SeededRng } from '../core/SeededRng';
import { CharacterActor, RailwayCannonEntity } from '../entities';

type RubbleActorId = 'kreepa' | 'soldier' | 'general';

/**
 * Scene 1B: Canyon rubble aftermath — Kreepa heaves the almirah aside, ash falls,
 * a soldier patrols, the armored railway arrives and its cannon fires on titans.
 * Named objects: almirah, kreepa, soldier, general, armoredTrain, train_door,
 * railway_cannon, canyonRuins.
 */
export class Scene1BRailwayRubble implements IRailScene {
  readonly id = 'canyon_rubble' as const;
  readonly opaqueGroup = new THREE.Group();
  readonly vfxGroup = new THREE.Group();
  readonly colliders: AABB[] = [];
  readonly grappleAnchors: GrappleAnchorPoint[] = [];
  readonly flightRings: FlightRingTarget[] = [];
  readonly supplyStations: SupplyStation[] = [];
  readonly arenaRadius = 70;
  readonly spawnPoint: Vec3 = { x: 0, y: 0, z: 6 };
  readonly spawnYaw = Math.PI;

  private readonly assets: AssetRegistry;
  private readonly bus: EventBus<GameEventMap>;
  private readonly rng: SeededRng;
  private readonly kit: ProceduralWorldKit;
  private readonly disposables = new DisposableRegistry();
  private readonly namedObjects = new Map<string, THREE.Object3D>();
  private readonly actors = new Map<RubbleActorId, CharacterActor>();

  private ruins: LoadedModelInstance | null = null;
  private train: LoadedModelInstance | null = null;
  private almirahModel: LoadedModelInstance | null = null;
  private cannon: RailwayCannonEntity | null = null;
  private readonly trainRoot = new THREE.Group();
  private readonly almirahRoot = new THREE.Group();
  private readonly trainDoor = new THREE.Group();
  private readonly ash: THREE.Points;
  private ashIntensity = 0.4;
  private trainTargetX = 0;
  private trainCurrentX = 90;
  private disposed = false;

  constructor(assets: AssetRegistry, bus: EventBus<GameEventMap>, rng: SeededRng) {
    this.assets = assets;
    this.bus = bus;
    this.rng = rng;
    this.kit = new ProceduralWorldKit(assets.materials);
    this.opaqueGroup.name = 'Scene1B_Opaque';
    this.vfxGroup.name = 'Scene1B_Vfx';
    this.trainRoot.name = 'armoredTrain';
    this.trainDoor.name = 'train_door';
    this.almirahRoot.name = 'almirah';

    const ground = createTexturedGround(200, assets.materials.getMaterial('ashRubble') as THREE.MeshStandardMaterial, 'RubbleGround');
    this.disposables.trackObject3D(ground, { geometries: true, materials: false });
    this.opaqueGroup.add(ground);

    // Railway embankment + tracks at z = -30
    const berm = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(160, 2.4, 7)),
      assets.materials.getMaterial('canyonRock'),
    );
    berm.position.set(0, 1.2, -30);
    berm.receiveShadow = true;
    this.opaqueGroup.add(berm);
    this.colliders.push(makeCenteredAABB(0, 0, -30, 160, 2.4, 7, { isGrappleable: true, tag: 'railway_embankment' }));
    const tracks = this.kit.createRailwayTrackSegment(150, 'RubbleTracks');
    tracks.position.set(0, 2.4, -30);
    this.disposables.trackObject3D(tracks, { geometries: true, materials: false });
    this.opaqueGroup.add(tracks);

    // Rubble heaps (deterministic)
    const rubbleMat = assets.materials.getMaterial('ashRubble');
    const rockGeo = this.disposables.track(new THREE.DodecahedronGeometry(1, 0));
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(rockGeo, rubbleMat);
      const s = 0.6 + this.rng.next() * 1.6;
      m.scale.set(s, s * 0.7, s);
      m.position.set((this.rng.next() - 0.5) * 30, s * 0.3, -4 + this.rng.next() * 24 - 10);
      m.rotation.set(this.rng.next() * 3, this.rng.next() * 3, 0);
      m.castShadow = true;
      this.opaqueGroup.add(m);
      if (s > 1.5) {
        this.colliders.push(makeCenteredAABB(m.position.x, 0, m.position.z, s * 1.5, s * 1.2, s * 1.5, { tag: 'rubble', isClimbable: true }));
      }
    }

    // Almirah (shelter) — fallback box, collapsed over the crawlspace
    const fb = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(1.8, 3.2, 0.9)),
      assets.materials.getMaterial('darkTimber'),
    );
    fb.name = 'AlmirahFallback';
    fb.position.y = 1.6;
    this.almirahRoot.add(fb);
    this.almirahRoot.position.set(0, 0.5, 2);
    this.almirahRoot.rotation.x = -1.1;
    this.opaqueGroup.add(this.almirahRoot);
    this.namedObjects.set('almirah', this.almirahRoot);

    // Train door proxy
    this.trainDoor.position.set(0, 1.6, 3.2);
    this.trainRoot.add(this.trainDoor);
    this.trainRoot.position.set(this.trainCurrentX, 2.4, -30);
    this.opaqueGroup.add(this.trainRoot);
    this.namedObjects.set('armoredTrain', this.trainRoot);
    this.namedObjects.set('train_door', this.trainDoor);

    // Ash particles
    const n = 400;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (this.rng.next() - 0.5) * 60;
      pos[i * 3 + 1] = this.rng.next() * 25;
      pos[i * 3 + 2] = (this.rng.next() - 0.5) * 60;
    }
    const geo = this.disposables.track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pm = this.disposables.track(
      new THREE.PointsMaterial({ color: 0x9a948c, size: 0.12, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    this.ash = new THREE.Points(geo, pm);
    this.ash.name = 'AshFall';
    this.vfxGroup.add(this.ash);

    this.grappleAnchors.push({ position: { x: -12, y: 6, z: -30 }, kind: 'cliff' }, { position: { x: 12, y: 6, z: -30 }, kind: 'cliff' });
  }

  async load(): Promise<void> {
    if (this.disposed) return;
    const [ruins, train, almirah] = await Promise.all([
      this.assets.loadModel('canyon_ruins', { cloneMaterials: false }),
      this.assets.loadModel('armored_train', { cloneMaterials: false }),
      this.assets.loadModel('wooden_almirah', { cloneMaterials: false }),
    ]);
    if (this.disposed) {
      ruins.dispose();
      train.dispose();
      almirah.dispose();
      return;
    }
    this.ruins = ruins;
    ruins.root.position.set(0, -0.2, -60);
    this.opaqueGroup.add(ruins.root);
    this.namedObjects.set('canyonRuins', ruins.root);

    this.train = train;
    train.root.rotation.y = Math.PI;
    this.trainRoot.add(train.root);
    this.cannon = new RailwayCannonEntity(train.root, this.bus, 0, train.nodes);
    this.namedObjects.set('railway_cannon', train.root);

    this.almirahModel = almirah;
    this.almirahRoot.clear();
    this.almirahRoot.add(almirah.root);

    const spots: Array<[RubbleActorId, Vec3, number]> = [
      ['kreepa', { x: 0, y: 0, z: 4 }, Math.PI],
      ['soldier', { x: 8, y: 0, z: -8 }, -1.2],
      ['general', { x: 4, y: 2.4, z: -26 }, Math.PI],
    ];
    for (const [id, p, yaw] of spots) {
      const a = new CharacterActor(id, this.assets);
      await a.load({ cloneMaterials: true });
      if (this.disposed) {
        a.dispose();
        return;
      }
      a.group.position.set(p.x, p.y, p.z);
      a.group.rotation.y = yaw;
      a.playAnimation('idle');
      this.opaqueGroup.add(a.group);
      this.actors.set(id, a);
      this.namedObjects.set(id, a.group);
    }
  }

  getRailwayCannon(): RailwayCannonEntity | null {
    return this.cannon;
  }

  getNamedObject(name: string): THREE.Object3D | null {
    return this.namedObjects.get(name) ?? null;
  }

  applyStoryPoses(poses: readonly ActorPoseCue[]): void {
    for (const p of poses) {
      if (p.actorId === 'almirah') {
        if (p.propState?.almirahState === 'heaved_aside') {
          this.almirahRoot.position.set(2.4, 0.3, 2);
          this.almirahRoot.rotation.x = -1.45;
        }
        continue;
      }
      if (p.actorId === 'train_door') {
        this.trainDoor.rotation.y = p.propState?.trainDoorOpen ? -1.4 : 0;
        continue;
      }
      if (p.actorId === 'railway_cannon') continue;
      const a = this.actors.get(p.actorId as RubbleActorId);
      if (a) {
        a.applyStoryPoseCue(p);
        if (p.visible !== undefined) a.group.visible = p.visible;
      }
    }
  }

  handleStoryCue(cue: string, _position?: Vec3, intensity = 1): void {
    if (cue === 'ash_fall_plume' || cue === 'choking_ash_darkness' || cue === 'ash_dust_drift') {
      this.ashIntensity = cue === 'choking_ash_darkness' ? 1 : Math.min(1, 0.4 + intensity * 0.3);
    } else if (cue === 'train_brake_screech' || cue === 'train_whistle') {
      this.trainTargetX = 0;
    }
  }

  applyQaPreset(stateName: string): void {
    if (stateName === 'scene-1b-train') {
      this.trainCurrentX = 0;
      this.trainRoot.position.x = 0;
    }
  }

  update(dt: number, elapsed: number): void {
    const d = Math.min(Math.max(dt, 0.0001), 0.05);
    if (Math.abs(this.trainCurrentX - this.trainTargetX) > 0.05) {
      this.trainCurrentX += (this.trainTargetX - this.trainCurrentX) * Math.min(1, d * 0.9);
      this.trainRoot.position.x = this.trainCurrentX;
    }
    (this.ash.material as THREE.PointsMaterial).opacity = 0.25 + this.ashIntensity * 0.5;
    this.ash.position.y = -((elapsed * (0.8 + this.ashIntensity)) % 25);
    this.ash.position.x = Math.sin(elapsed * 0.2) * 1.5;
    this.cannon?.update(d);
    for (const a of this.actors.values()) a.update(d, elapsed);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cannon?.dispose();
    this.cannon = null;
    for (const a of this.actors.values()) a.dispose();
    this.actors.clear();
    this.ruins?.dispose();
    this.train?.dispose();
    this.almirahModel?.dispose();
    this.ruins = this.train = this.almirahModel = null;
    this.disposables.disposeAll();
    this.namedObjects.clear();
    if (this.opaqueGroup.parent) this.opaqueGroup.parent.remove(this.opaqueGroup);
    if (this.vfxGroup.parent) this.vfxGroup.parent.remove(this.vfxGroup);
    this.opaqueGroup.clear();
    this.vfxGroup.clear();
  }
}
