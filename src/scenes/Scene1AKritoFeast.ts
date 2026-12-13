import * as THREE from 'three';
import type { AABB, Vec3 } from '../game/types';
import type { HallwayBeamObstacle } from '../game/physics';
import type { ActorPoseCue } from '../story/Act1Script';
import type { FlightRingTarget, GrappleAnchorPoint, SupplyStation } from './SceneContract';
import { makeCenteredAABB, type IRailScene } from './SceneUtils';
import type { AssetRegistry, LoadedModelInstance } from '../assets/AssetRegistry';
import { ProceduralWorldKit } from '../assets/ProceduralWorldKit';
import { DisposableRegistry } from '../core/DisposableRegistry';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { SeededRng } from '../core/SeededRng';
import { CharacterActor } from '../entities';

type FarmActorId = 'kreepa' | 'dad' | 'mom';

/**
 * Scene 1A: Village Krito farmhouse — warm feast, tremors, collapsing hallway escape
 * toward the wooden almirah shelter. Named objects: almirah, lantern, knife,
 * diningTable, kreepa, dad, mom, southWindow.
 */
export class Scene1AKritoFeast implements IRailScene {
  readonly id = 'farmhouse' as const;
  readonly opaqueGroup = new THREE.Group();
  readonly vfxGroup = new THREE.Group();
  readonly colliders: AABB[] = [];
  readonly grappleAnchors: GrappleAnchorPoint[] = [];
  readonly flightRings: FlightRingTarget[] = [];
  readonly supplyStations: SupplyStation[] = [];
  readonly arenaRadius = 18;
  readonly spawnPoint: Vec3 = { x: 0, y: 0, z: 1.6 };
  readonly spawnYaw = Math.PI;

  private readonly assets: AssetRegistry;
  private readonly rng: SeededRng;
  private readonly kit: ProceduralWorldKit;
  private readonly disposables = new DisposableRegistry();
  private readonly namedObjects = new Map<string, THREE.Object3D>();
  private readonly actors = new Map<FarmActorId, CharacterActor>();
  private readonly beams: THREE.Mesh[] = [];
  private readonly hallwayObstacles: HallwayBeamObstacle[] = [];
  private readonly plates: THREE.Mesh[] = [];

  private interior: LoadedModelInstance | null = null;
  private feastProps: LoadedModelInstance | null = null;
  private almirahModel: LoadedModelInstance | null = null;
  private lantern: THREE.Group;
  private knife: THREE.Mesh;
  private almirahRoot = new THREE.Group();
  private almirahState: 'upright' | 'falling' | 'collapsed_shelter' | 'heaved_aside' = 'upright';
  private almirahFall = 0;
  private shake = 0;
  private lanternSway = 0.04;
  private disposed = false;

  constructor(assets: AssetRegistry, _bus: EventBus<GameEventMap>, rng: SeededRng) {
    this.assets = assets;
    this.rng = rng;
    this.kit = new ProceduralWorldKit(assets.materials);
    this.opaqueGroup.name = 'Scene1A_Opaque';
    this.vfxGroup.name = 'Scene1A_Vfx';

    const wood = assets.materials.getMaterial('farmhouseWood');
    const dark = assets.materials.getMaterial('darkTimber');
    const mk = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, name: string) => {
      const m = new THREE.Mesh(this.disposables.track(new THREE.BoxGeometry(w, h, d)), mat);
      m.position.set(x, y, z);
      m.name = name;
      m.castShadow = true;
      m.receiveShadow = true;
      this.opaqueGroup.add(m);
      return m;
    };

    // Dining room (z -4..6) + hallway (z -24..-4, x -1.5..1.5)
    mk(14, 0.3, 30, wood, 0, -0.15, -9, 'FarmhouseFloor');
    mk(14, 0.3, 30, dark, 0, 4.4, -9, 'FarmhouseCeiling');
    mk(0.4, 4.4, 10, dark, -7, 2.2, 1, 'WestWall');
    mk(0.4, 4.4, 10, dark, 7, 2.2, 1, 'EastWall');
    mk(14, 4.4, 0.4, dark, 0, 2.2, 6, 'NorthWall');
    mk(5.5, 4.4, 0.4, dark, -4.25, 2.2, -4, 'SouthWallW');
    mk(5.5, 4.4, 0.4, dark, 4.25, 2.2, -4, 'SouthWallE');
    mk(0.4, 4.4, 20, dark, -1.5, 2.2, -14, 'HallWallW');
    mk(0.4, 4.4, 20, dark, 1.5, 2.2, -14, 'HallWallE');
    mk(3.4, 4.4, 0.4, dark, 0, 2.2, -24, 'HallEnd');
    const sw = new THREE.Group();
    sw.name = 'southWindow';
    sw.position.set(0, 1.6, -4);
    this.opaqueGroup.add(sw);
    this.namedObjects.set('southWindow', sw);

    this.colliders.push(
      makeCenteredAABB(-7, 0, 1, 0.4, 4.4, 10, { tag: 'wall' }),
      makeCenteredAABB(7, 0, 1, 0.4, 4.4, 10, { tag: 'wall' }),
      makeCenteredAABB(0, 0, 6, 14, 4.4, 0.4, { tag: 'wall' }),
      makeCenteredAABB(-4.25, 0, -4, 5.5, 4.4, 0.4, { tag: 'wall' }),
      makeCenteredAABB(4.25, 0, -4, 5.5, 4.4, 0.4, { tag: 'wall' }),
      makeCenteredAABB(-1.5, 0, -14, 0.4, 4.4, 20, { tag: 'wall' }),
      makeCenteredAABB(1.5, 0, -14, 0.4, 4.4, 20, { tag: 'wall' }),
      makeCenteredAABB(0, 0, 1, 7, 0.9, 1.8, { tag: 'dining_table' }),
    );

    // Dining table, plates, knife
    const table = new THREE.Group();
    table.name = 'diningTable';
    const top = new THREE.Mesh(this.disposables.track(new THREE.BoxGeometry(7, 0.18, 1.8)), wood);
    top.position.y = 0.88;
    top.castShadow = true;
    table.add(top);
    table.position.set(0, 0, 1);
    this.opaqueGroup.add(table);
    this.namedObjects.set('diningTable', table);
    const plateGeo = this.disposables.track(new THREE.CylinderGeometry(0.22, 0.2, 0.03, 14));
    const plateMat = assets.materials.getMaterial('rivetedBrass');
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Mesh(plateGeo, plateMat);
      p.name = `plate_${i}`;
      p.position.set(-2.5 + i, 0.99, i % 2 === 0 ? 0.5 : 1.5);
      table.add(p);
      this.plates.push(p);
    }
    this.knife = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(0.03, 0.01, 0.22)),
      assets.materials.getMaterial('temperedBladeSteel'),
    );
    this.knife.name = 'knife';
    this.knife.position.set(0.4, 1.0, 1.2);
    table.add(this.knife);
    this.namedObjects.set('knife', this.knife);

    // Lantern
    this.lantern = this.kit.createHangingLantern('BrassLantern');
    this.lantern.position.set(0, 3.9, 1);
    this.opaqueGroup.add(this.lantern);
    this.namedObjects.set('lantern', this.lantern);
    const light = new THREE.PointLight(0xffb866, 14, 16, 1.6);
    light.position.set(0, 3.2, 1);
    this.lantern.add(light);
    light.position.set(0, -0.7, 0);

    // Almirah (procedural fallback until GLB loads) at end of hallway
    this.almirahRoot.name = 'almirah';
    this.almirahRoot.position.set(0, 0, -22.4);
    const fb = new THREE.Mesh(this.disposables.track(new THREE.BoxGeometry(1.8, 3.2, 0.9)), dark);
    fb.name = 'AlmirahFallback';
    fb.position.y = 1.6;
    fb.castShadow = true;
    this.almirahRoot.add(fb);
    this.opaqueGroup.add(this.almirahRoot);
    this.namedObjects.set('almirah', this.almirahRoot);

    // Hallway beams (fall on cue beam_fall_N)
    const beamZ = [-9, -13.5, -18];
    beamZ.forEach((z, i) => {
      const b = mk(3.2, 0.35, 0.45, dark, 0, 4.0, z, `hallBeam_${i}`);
      this.beams.push(b);
      this.hallwayObstacles.push({ id: `beam_${i}`, z, minX: -1.5, maxX: 1.5, fallen: false });
    });

    this.grappleAnchors.push({ position: { x: 0, y: 4.2, z: 1 }, kind: 'beam' });
  }

  async load(): Promise<void> {
    if (this.disposed) return;
    const [interior, props, almirah] = await Promise.all([
      this.assets.loadModel('farmhouse_interior', { cloneMaterials: false }),
      this.assets.loadModel('dining_feast_props', { cloneMaterials: false }),
      this.assets.loadModel('wooden_almirah', { cloneMaterials: false }),
    ]);
    if (this.disposed) {
      interior.dispose();
      props.dispose();
      almirah.dispose();
      return;
    }
    this.interior = interior;
    this.opaqueGroup.add(interior.root);
    this.namedObjects.set('farmhouseInterior', interior.root);
    this.feastProps = props;
    props.root.position.set(0, 0, 1);
    this.opaqueGroup.add(props.root);
    this.almirahModel = almirah;
    this.almirahRoot.clear();
    this.almirahRoot.add(almirah.root);

    const seats: Array<[FarmActorId, Vec3, number]> = [
      ['kreepa', { x: 0, y: 0, z: 2.3 }, Math.PI],
      ['dad', { x: -2.8, y: 0, z: -0.3 }, 0],
      ['mom', { x: 2.8, y: 0, z: -0.3 }, 0],
    ];
    for (const [id, p, yaw] of seats) {
      const a = new CharacterActor(id, this.assets);
      await a.load({ cloneMaterials: true });
      if (this.disposed) {
        a.dispose();
        return;
      }
      a.group.position.set(p.x, p.y, p.z);
      a.group.rotation.y = yaw;
      a.playAnimation('idle_seated');
      this.opaqueGroup.add(a.group);
      this.actors.set(id, a);
      this.namedObjects.set(id, a.group);
    }
  }

  getHallwayObstacles(): HallwayBeamObstacle[] {
    return this.hallwayObstacles;
  }

  getNamedObject(name: string): THREE.Object3D | null {
    return this.namedObjects.get(name) ?? null;
  }

  applyStoryPoses(poses: readonly ActorPoseCue[]): void {
    for (const p of poses) {
      if (p.actorId === 'almirah') {
        const s = p.propState?.almirahState;
        if (s) this.setAlmirahState(s);
        continue;
      }
      if (p.propState?.knifeLocation) this.setKnife(p.propState.knifeLocation);
      const a = this.actors.get(p.actorId as FarmActorId);
      if (a) a.applyStoryPoseCue(p);
    }
  }

  private setKnife(loc: 'hand' | 'table' | 'skirt' | 'confiscated'): void {
    this.knife.visible = loc === 'table' || loc === 'hand';
    if (loc === 'table') {
      this.knife.position.set(0.4, 1.0, 1.2);
    }
  }

  private setAlmirahState(s: 'upright' | 'falling' | 'collapsed_shelter' | 'heaved_aside'): void {
    this.almirahState = s;
    if (s === 'upright') {
      this.almirahFall = 0;
      this.almirahRoot.rotation.x = 0;
    } else if (s === 'collapsed_shelter') {
      this.almirahFall = 1;
      this.almirahRoot.rotation.x = -1.1;
      this.almirahRoot.position.y = 0.5;
    } else if (s === 'heaved_aside') {
      this.almirahRoot.rotation.x = -1.4;
      this.almirahRoot.position.set(2.2, 0.3, -22.4);
    }
  }

  handleStoryCue(cue: string, _position?: Vec3, intensity = 1): void {
    if (cue === 'almirah_crash') {
      this.setAlmirahState('falling');
      this.shake = 1;
    } else if (cue.startsWith('beam_fall_')) {
      const i = Number(cue.slice('beam_fall_'.length));
      const b = this.beams[i];
      if (b && this.hallwayObstacles[i]) {
        this.hallwayObstacles[i].fallen = true;
        b.position.y = 0.2;
        b.rotation.z = 0.12;
      }
      this.shake = Math.max(this.shake, 0.6 * intensity);
    } else if (cue === 'farmhouse_tremor_plates' || cue === 'tremor_boom' || cue === 'plate_shatter') {
      this.shake = Math.max(this.shake, intensity);
      if (cue === 'plate_shatter') {
        for (const p of this.plates) p.visible = false;
      }
      this.lanternSway = 0.18;
    }
  }

  applyQaPreset(stateName: string): void {
    if (stateName === 'scene-1a-collapse') {
      this.lanternSway = 0.2;
      this.beams.forEach((_, i) => this.handleStoryCue(`beam_fall_${i}`));
      this.setAlmirahState('collapsed_shelter');
    }
  }

  update(dt: number, elapsed: number): void {
    const d = Math.min(Math.max(dt, 0.0001), 0.05);
    this.lantern.rotation.z = Math.sin(elapsed * 1.3) * this.lanternSway;
    this.lanternSway += (0.04 - this.lanternSway) * Math.min(1, d * 0.3);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - d * 1.5);
      const k = this.shake * 0.02;
      this.opaqueGroup.position.set((this.rng.next() - 0.5) * k, 0, (this.rng.next() - 0.5) * k);
    } else {
      this.opaqueGroup.position.set(0, 0, 0);
    }
    if (this.almirahState === 'falling') {
      this.almirahFall = Math.min(1, this.almirahFall + d * 1.6);
      this.almirahRoot.rotation.x = -this.almirahFall * 1.1;
      this.almirahRoot.position.y = this.almirahFall * 0.5;
      if (this.almirahFall >= 1) this.almirahState = 'collapsed_shelter';
    }
    for (const a of this.actors.values()) a.update(d, elapsed);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const a of this.actors.values()) a.dispose();
    this.actors.clear();
    this.interior?.dispose();
    this.feastProps?.dispose();
    this.almirahModel?.dispose();
    this.interior = this.feastProps = this.almirahModel = null;
    this.disposables.disposeAll();
    this.namedObjects.clear();
    if (this.opaqueGroup.parent) this.opaqueGroup.parent.remove(this.opaqueGroup);
    if (this.vfxGroup.parent) this.vfxGroup.parent.remove(this.vfxGroup);
    this.opaqueGroup.clear();
    this.vfxGroup.clear();
  }
}
