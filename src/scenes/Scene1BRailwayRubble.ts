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
import { CharacterActor, findNodeByPattern, RailwayCannonEntity } from '../entities';

type RubbleActorId = 'kreepa' | 'soldier' | 'ahil' | 'general';

/**
 * Scene 1B: The Railway Cannons & The Rubble.
 * Loads real Blender GLBs: `canyon_ruins.glb` (aligned at origin with `RailwayEmbankment` at z=-16),
 * `armored_train.glb` firing live cannon barrages from `Socket_CannonMuzzle`, `wooden_almirah.glb`
 * (collapsed shelter -> heaved aside), distant `titan_runner.glb` silhouettes, and ALL 4 actors:
 * `kreepa.glb`, `soldier.glb`, `ahil.glb`, and `general.glb`.
 *
 * Named objects: almirah, kreepa, soldier, ahil, general, armoredTrain, train_door,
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
  readonly spawnPoint: Vec3 = { x: 0, y: 0, z: 4 };
  readonly spawnYaw = Math.PI;

  private readonly assets: AssetRegistry;
  private readonly bus: EventBus<GameEventMap>;
  private readonly rng: SeededRng;
  private readonly kit: ProceduralWorldKit;
  private readonly disposables = new DisposableRegistry();
  private readonly namedObjects = new Map<string, THREE.Object3D>();
  private readonly actors = new Map<RubbleActorId, CharacterActor>();

  private readonly fallbackRuinsGroup = new THREE.Group();
  private readonly trainRoot = new THREE.Group();
  private readonly almirahRoot = new THREE.Group();
  private readonly distantTitansGroup = new THREE.Group();
  private readonly distantTitans: LoadedModelInstance[] = [];

  private ruins: LoadedModelInstance | null = null;
  private train: LoadedModelInstance | null = null;
  private almirahModel: LoadedModelInstance | null = null;
  private cannon: RailwayCannonEntity | null = null;
  private trainDoorNode: THREE.Object3D;
  private trainDoorClosedX = 0;

  private readonly ash: THREE.Points;
  private readonly emberLight: THREE.PointLight;
  private ashIntensity = 0.45;
  private trainTargetX = 0;
  private trainCurrentX = 28; // Rolls smoothly into station at x = 0 on embankment (z = -16, y = 3.08)
  private disposed = false;

  constructor(assets: AssetRegistry, bus: EventBus<GameEventMap>, rng: SeededRng) {
    this.assets = assets;
    this.bus = bus;
    this.rng = rng;
    this.kit = new ProceduralWorldKit(assets.materials);
    this.opaqueGroup.name = 'Scene1B_Opaque';
    this.vfxGroup.name = 'Scene1B_Vfx';
    this.fallbackRuinsGroup.name = 'Scene1B_FallbackRuins';
    this.trainRoot.name = 'armoredTrain';
    this.almirahRoot.name = 'almirah';
    this.distantTitansGroup.name = 'Scene1B_DistantTitans';

    this.opaqueGroup.add(this.fallbackRuinsGroup, this.distantTitansGroup);

    // Wide canyon ground plane extending beyond canyon_ruins.glb edges
    const ground = createTexturedGround(
      220,
      assets.materials.getMaterial('ashRubble') as THREE.MeshStandardMaterial,
      'RubbleGround',
    );
    ground.position.y = -0.06;
    this.disposables.trackObject3D(ground, { geometries: true, materials: false });
    this.opaqueGroup.add(ground);

    // Procedural fallback embankment & rubble (hidden once `canyon_ruins.glb` loads)
    const berm = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(120, 3.08, 9)),
      assets.materials.getMaterial('canyonRock'),
    );
    berm.position.set(0, 1.54, -16);
    berm.receiveShadow = true;
    this.fallbackRuinsGroup.add(berm);
    this.colliders.push(
      makeCenteredAABB(0, 0, -16, 120, 3.08, 9, { isGrappleable: true, tag: 'railway_embankment' }),
    );
    const tracks = this.kit.createRailwayTrackSegment(116, 'RubbleTracks');
    tracks.position.set(0, 3.08, -16);
    this.disposables.trackObject3D(tracks, { geometries: true, materials: false });
    this.fallbackRuinsGroup.add(tracks);

    const rubbleMat = assets.materials.getMaterial('ashRubble');
    const rockGeo = this.disposables.track(new THREE.DodecahedronGeometry(1, 0));
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(rockGeo, rubbleMat);
      const s = 0.55 + this.rng.next() * 1.3;
      const angle = (i / 14) * Math.PI * 2;
      const dist = 6 + this.rng.next() * 14;
      m.scale.set(s, s * 0.65, s);
      m.position.set(Math.cos(angle) * dist, s * 0.28, Math.sin(angle) * dist);
      m.rotation.set(this.rng.next() * 3, this.rng.next() * 3, 0);
      m.castShadow = true;
      this.fallbackRuinsGroup.add(m);
    }

    // Almirah shelter — collapsed over Kreepa at (0, 0, 0) until heaved aside!
    const fb = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(1.9, 2.35, 0.85)),
      assets.materials.getMaterial('darkTimber'),
    );
    fb.name = 'AlmirahFallback';
    fb.position.set(0, 1.18, 0.42);
    this.almirahRoot.add(fb);
    this.almirahRoot.position.set(0, 0.08, 0);
    this.almirahRoot.rotation.set(-0.92, 0.25, 0);
    this.opaqueGroup.add(this.almirahRoot);
    this.namedObjects.set('almirah', this.almirahRoot);

    // Armored train container resting cleanly on `RailwayEmbankment` (y = 3.08, z = -16)
    const fallbackDoor = new THREE.Group();
    fallbackDoor.name = 'train_door';
    fallbackDoor.position.set(-5.2, 1.32, 2.1);
    this.trainRoot.add(fallbackDoor);
    this.trainDoorNode = fallbackDoor;
    this.trainRoot.position.set(this.trainCurrentX, 3.08, -16);
    this.opaqueGroup.add(this.trainRoot);
    this.namedObjects.set('armoredTrain', this.trainRoot);
    this.namedObjects.set('train_door', fallbackDoor);

    // Smoldering ember bounce light near the charred almirah ruins
    this.emberLight = new THREE.PointLight('#e06428', 6.5, 18, 1.5);
    this.emberLight.position.set(-1.5, 1.8, 2.2);
    this.opaqueGroup.add(this.emberLight);

    // Drifting volcanic ash cloud
    const n = 420;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (this.rng.next() - 0.5) * 60;
      pos[i * 3 + 1] = this.rng.next() * 24;
      pos[i * 3 + 2] = (this.rng.next() - 0.5) * 60;
    }
    const geo = this.disposables.track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pm = this.disposables.track(
      new THREE.PointsMaterial({ color: '#aba298', size: 0.13, transparent: true, opacity: 0.58, depthWrite: false }),
    );
    this.ash = new THREE.Points(geo, pm);
    this.ash.name = 'AshFall';
    this.vfxGroup.add(this.ash);

    this.grappleAnchors.push(
      { position: { x: -12, y: 6, z: -16 }, kind: 'cliff' },
      { position: { x: 12, y: 6, z: -16 }, kind: 'cliff' },
    );
  }

  async load(): Promise<void> {
    if (this.disposed) return;

    const settled = await Promise.allSettled([
      this.assets.loadModel('canyon_ruins', { cloneMaterials: false }),
      this.assets.loadModel('armored_train', { cloneMaterials: false }),
      this.assets.loadModel('wooden_almirah', { cloneMaterials: false }),
    ]);

    if (this.disposed) {
      for (const r of settled) {
        if (r.status === 'fulfilled') r.value.dispose();
      }
      return;
    }

    const [ruinsR, trainR, almirahR] = settled;

    // 1. Real `canyon_ruins.glb` aligned directly at origin (AshMoundAlmirahSite ~ (0,0,1.5), RailwayEmbankment z=-16)
    if (ruinsR.status === 'fulfilled') {
      this.ruins = ruinsR.value;
      this.ruins.root.position.set(0, 0, 0);
      // Flatten the central ash mound cleanly so Kreepa, Soldier 1, Ahil & General stand on level ground with zero clipping,
      // and soften any overly bright flat ember plane beneath Soldier 1's chains.
      const ashMound = findNodeByPattern(this.ruins.root, ['AshMoundAlmirahSite', /ash.*mound/i], this.ruins.nodes);
      if (ashMound) {
        ashMound.scale.y = 0.16;
        ashMound.position.y = -0.05;
        ashMound.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            const std = mat as THREE.MeshStandardMaterial;
            if (std && std.emissiveIntensity !== undefined && std.emissiveIntensity > 0.4) {
              std.emissiveIntensity = 0.25;
            }
          }
        });
      }
      this.opaqueGroup.add(this.ruins.root);
      this.fallbackRuinsGroup.visible = false;
      this.namedObjects.set('canyonRuins', this.ruins.root);
    }

    // 2. Real `armored_train.glb` perched on RailwayEmbankment with live RailwayCannonEntity
    if (trainR.status === 'fulfilled') {
      this.train = trainR.value;
      this.trainRoot.add(this.train.root);
      this.cannon = new RailwayCannonEntity(this.train.root, this.bus, 0, this.train.nodes);
      this.namedObjects.set('railway_cannon', this.train.root);

      const realDoor = findNodeByPattern(
        this.train.root,
        ['TroopSlidingDoor', 'SteelDoor', /door/i],
        this.train.nodes,
      );
      if (realDoor) {
        this.trainDoorNode = realDoor;
        this.trainDoorClosedX = realDoor.position.x;
        this.namedObjects.set('train_door', realDoor);
      }
    }

    // 3. Real `wooden_almirah.glb`
    if (almirahR.status === 'fulfilled') {
      this.almirahModel = almirahR.value;
      this.almirahRoot.clear();
      this.almirahRoot.add(almirahR.value.root);
    }

    // 4. ALL 4 real Blender actors matching `SCENE_1B_SCRIPT`: Kreepa, Soldier 1, Ahil, and General!
    const spots: Array<[RubbleActorId, Vec3, number, boolean]> = [
      ['kreepa', { x: 0.0, y: 0, z: 0.0 }, 0.65, true],
      ['soldier', { x: 1.4, y: 0, z: 1.2 }, -2.3, true],
      ['ahil', { x: 2.8, y: 0, z: 0.4 }, -1.8, true],
      ['general', { x: 2.25, y: 0, z: -1.05 }, -2.5, false],
    ];
    for (const [id, p, yaw, visible] of spots) {
      if (this.disposed) return;
      try {
        const a = new CharacterActor(id, this.assets);
        await a.load({ cloneMaterials: true });
        if (this.disposed) {
          a.dispose();
          return;
        }
        a.group.position.set(p.x, p.y, p.z);
        a.group.rotation.y = yaw;
        a.group.visible = visible;
        a.playAnimation('idle');
        this.opaqueGroup.add(a.group);
        this.actors.set(id, a);
        this.namedObjects.set(id, a.group);
      } catch {
        // Scene remains playable without actor model.
      }
    }

    // 5. Distant Titan silhouettes in the southern canyon pass targeted by the railway cannon barrage
    const titanSpots: Array<{ pos: Vec3; scale: number; yaw: number }> = [
      { pos: { x: -8, y: 0, z: -38 }, scale: 1.05, yaw: 0.25 },
      { pos: { x: 11, y: 0, z: -42 }, scale: 1.2, yaw: -0.35 },
    ];
    for (const sp of titanSpots) {
      if (this.disposed) return;
      try {
        const t = await this.assets.loadModel('titan_runner', { cloneMaterials: false });
        if (this.disposed) {
          t.dispose();
          return;
        }
        if (t.animations.length > 0) {
          const mixer = new THREE.AnimationMixer(t.root);
          const clip = t.animations.find((c) => /run|march|idle/i.test(c.name)) ?? t.animations[0];
          mixer.clipAction(clip).reset().play();
          mixer.update(0.2);
        }
        t.root.position.set(sp.pos.x, sp.pos.y, sp.pos.z);
        t.root.scale.setScalar(sp.scale);
        t.root.rotation.y = sp.yaw;
        this.distantTitansGroup.add(t.root);
        this.distantTitans.push(t);
      } catch {
        // Optional distant target
      }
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
        if (p.position) {
          this.almirahRoot.position.set(p.position.x, p.position.y + 0.08, p.position.z);
        }
        if (p.propState?.almirahState === 'heaved_aside') {
          this.almirahRoot.position.set(p.position?.x ?? -1.8, 0.18, p.position?.z ?? -1.6);
          this.almirahRoot.rotation.set(-1.42, 0.55, 0.15);
        } else if (p.propState?.almirahState === 'collapsed_shelter') {
          this.almirahRoot.position.set(p.position?.x ?? 0, 0.08, p.position?.z ?? 0);
          this.almirahRoot.rotation.set(-0.92, 0.25, 0);
        }
        continue;
      }
      if (p.actorId === 'train_door') {
        this.trainDoorNode.position.x =
          this.trainDoorClosedX + (p.propState?.trainDoorOpen ? -1.75 : 0);
        continue;
      }
      if (p.actorId === 'railway_cannon') continue;
      const a = this.actors.get(p.actorId as RubbleActorId);
      if (a) {
        const groundedCue = p.position
          ? { ...p, position: { x: p.position.x, y: Math.max(0, p.position.y), z: p.position.z } }
          : p;
        a.applyStoryPoseCue(groundedCue);
        if (p.visible !== undefined) a.group.visible = p.visible;
      }
    }
  }

  handleStoryCue(cue: string, position?: Vec3, intensity = 1): void {
    if (cue === 'ash_fall_plume' || cue === 'choking_ash_darkness' || cue === 'ash_dust_drift') {
      this.ashIntensity = cue === 'choking_ash_darkness' ? 1 : Math.min(1, 0.45 + intensity * 0.3);
    } else if (cue === 'train_brake_screech' || cue === 'train_whistle') {
      this.trainTargetX = 0;
    } else if (
      cue === 'railway_cannon_volley_1' ||
      cue === 'railway_cannon_volley_2' ||
      cue === 'railway_cannon_fire' ||
      cue === 'cannon_charge' ||
      cue === 'railway_cannon_charge'
    ) {
      this.trainTargetX = 0;
      const target: Vec3 =
        position ?? (cue === 'railway_cannon_volley_2' ? { x: 11, y: 4.5, z: -42 } : { x: -8, y: 4.5, z: -38 });
      if (this.cannon) {
        this.cannon.aimImmediate(target);
        this.cannon.fireBarrage({
          impactPos: target,
          radius: 14,
          onImpact: () => {
            this.distantTitansGroup.visible = false;
          },
        });
      }
    } else if (cue === 'titan_dissolve_steam') {
      this.distantTitansGroup.visible = false;
    }
  }

  applyQaPreset(stateName: string): void {
    // Snap Armored Train directly onto the canyon embankment in frame
    this.trainCurrentX = 0;
    this.trainTargetX = 0;
    this.trainRoot.position.x = 0;

    if (stateName === 'scene-1b-rubble' || stateName === 'scene-1b-train') {
      const target: Vec3 = { x: -8, y: 4.5, z: -38 };
      if (this.cannon) {
        this.cannon.aimImmediate(target);
        const muzzle = this.cannon.getMuzzleWorldPos({ x: 4, y: 6.5, z: -16 });
        const dx = target.x - muzzle.x;
        const dy = target.y - muzzle.y;
        const dz = target.z - muzzle.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        this.bus.emit('cannon:fire', {
          muzzlePos: muzzle,
          dir: { x: dx / len, y: dy / len, z: dz / len },
          impactPos: target,
          turretIndex: 0,
        });
      }
      this.distantTitansGroup.visible = true;
    } else if (stateName === 'scene-1b-qte') {
      this.distantTitansGroup.visible = false;
      this.almirahRoot.position.set(-1.8, 0.18, -1.6);
      this.almirahRoot.rotation.set(-1.42, 0.55, 0.15);
    }
  }

  update(dt: number, elapsed: number): void {
    const d = Math.min(Math.max(dt, 0.0001), 0.05);
    if (Math.abs(this.trainCurrentX - this.trainTargetX) > 0.05) {
      this.trainCurrentX += (this.trainTargetX - this.trainCurrentX) * Math.min(1, d * 1.4);
      this.trainRoot.position.x = this.trainCurrentX;
    }
    this.emberLight.intensity = 6.2 + Math.sin(elapsed * 7.4) * 1.1;
    (this.ash.material as THREE.PointsMaterial).opacity = 0.25 + this.ashIntensity * 0.5;
    this.ash.position.y = -((elapsed * (0.8 + this.ashIntensity)) % 24);
    this.ash.position.x = Math.sin(elapsed * 0.22) * 1.8;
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
    for (const t of this.distantTitans) t.dispose();
    this.distantTitans.length = 0;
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
