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
import { CharacterActor, findNodeByPattern } from '../entities';

type FarmActorId = 'kreepa' | 'dad' | 'mom';

interface RattleProp {
  node: THREE.Object3D;
  restPos: THREE.Vector3;
  restRot: THREE.Euler;
  shattered: boolean;
}

/**
 * Scene 1A: Village Krito — The Last Meal.
 * Loads real Blender GLBs (`farmhouse_interior.glb`, `dining_feast_props.glb`,
 * `wooden_almirah.glb`, `kreepa.glb`, `dad.glb`, `mom.glb`, and distant charging
 * `titan_runner.glb` silhouettes outside `WindowSouth`).
 *
 * Named objects: almirah, lantern, knife, diningTable, southWindow, kreepa, dad, mom.
 */
export class Scene1AKritoFeast implements IRailScene {
  readonly id = 'farmhouse' as const;
  readonly opaqueGroup = new THREE.Group();
  readonly vfxGroup = new THREE.Group();
  readonly colliders: AABB[] = [];
  readonly grappleAnchors: GrappleAnchorPoint[] = [];
  readonly flightRings: FlightRingTarget[] = [];
  readonly supplyStations: SupplyStation[] = [];
  readonly arenaRadius = 24;
  readonly spawnPoint: Vec3 = { x: 0, y: 0, z: -2.2 };
  readonly spawnYaw = Math.PI;

  private readonly assets: AssetRegistry;
  private readonly rng: SeededRng;
  private readonly kit: ProceduralWorldKit;
  private readonly disposables = new DisposableRegistry();
  private readonly namedObjects = new Map<string, THREE.Object3D>();
  private readonly actors = new Map<FarmActorId, CharacterActor>();

  private readonly fallbackInteriorGroup = new THREE.Group();
  private readonly fallbackTableGroup = new THREE.Group();
  private readonly almirahRoot = new THREE.Group();
  private readonly stampedeGroup = new THREE.Group();
  private readonly stampedeTitans: LoadedModelInstance[] = [];

  private interior: LoadedModelInstance | null = null;
  private feastProps: LoadedModelInstance | null = null;
  private almirahModel: LoadedModelInstance | null = null;

  private lanternPivot: THREE.Object3D;
  private lanternLight: THREE.PointLight;
  private tableFillLight: THREE.PointLight;
  private windowFlareLight: THREE.PointLight;
  private knifeNode: THREE.Object3D;
  private knifeRestPos = new THREE.Vector3(0.78, 0.79, 0.4);

  private readonly beams: THREE.Object3D[] = [];
  private readonly beamRestX: number[] = [];
  private readonly beamRestY: number[] = [];
  private readonly beamBlocksSide: Array<-1 | 1> = [-1, 1, -1];
  private readonly beamFallProgress: number[] = [0, 0, 0];
  private readonly hallwayObstacles: HallwayBeamObstacle[] = [];
  private readonly rattleProps: RattleProp[] = [];
  private readonly seatAnchors = new Map<FarmActorId, { pos: Vec3; yaw: number }>([
    ['dad', { pos: { x: -1.86, y: 0, z: 0.0 }, yaw: Math.PI * 0.5 }],
    ['mom', { pos: { x: -0.52, y: 0, z: -0.9 }, yaw: 0 }],
    ['kreepa', { pos: { x: 0.52, y: 0, z: 0.88 }, yaw: Math.PI }],
  ]);

  private almirahState: 'upright' | 'falling' | 'collapsed_shelter' | 'heaved_aside' = 'upright';
  private almirahFall = 0;
  private stampedeActive = false;
  private stampedeProgress = 0;
  private shake = 0;
  private lanternSway = 0.035;
  private disposed = false;

  constructor(assets: AssetRegistry, _bus: EventBus<GameEventMap>, rng: SeededRng) {
    this.assets = assets;
    this.rng = rng;
    this.kit = new ProceduralWorldKit(assets.materials);
    this.opaqueGroup.name = 'Scene1A_Opaque';
    this.vfxGroup.name = 'Scene1A_Vfx';
    this.fallbackInteriorGroup.name = 'Scene1A_FallbackInterior';
    this.fallbackTableGroup.name = 'Scene1A_FallbackTable';
    this.stampedeGroup.name = 'Scene1A_SouthStampede';
    this.opaqueGroup.add(this.fallbackInteriorGroup, this.fallbackTableGroup, this.stampedeGroup);

    const wood = assets.materials.getMaterial('farmhouseWood');
    const dark = assets.materials.getMaterial('darkTimber');
    const mkFallback = (
      parent: THREE.Group,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      name: string,
    ) => {
      const m = new THREE.Mesh(this.disposables.track(new THREE.BoxGeometry(w, h, d)), mat);
      m.position.set(x, y, z);
      m.name = name;
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // Procedural fallback matching `farmhouse_interior.glb` exact dimensions
    // Dining room: X -5.2..5.2, Z -4.2..4.2; Hallway: X -2.0..2.0, Z -32..-4.2
    mkFallback(this.fallbackInteriorGroup, 10.6, 0.2, 8.6, wood, 0, -0.1, 0, 'FarmhouseFloor');
    mkFallback(this.fallbackInteriorGroup, 4.2, 0.2, 28, wood, 0, -0.1, -18, 'HallwayFloor');
    mkFallback(this.fallbackInteriorGroup, 10.6, 0.2, 8.6, dark, 0, 4.5, 0, 'FarmhouseCeiling');
    mkFallback(this.fallbackInteriorGroup, 4.2, 0.2, 28, dark, 0, 3.9, -18, 'HallwayCeiling');
    mkFallback(this.fallbackInteriorGroup, 0.3, 4.6, 8.6, dark, -5.2, 2.3, 0, 'WestWall');
    mkFallback(this.fallbackInteriorGroup, 0.3, 4.6, 8.6, dark, 5.2, 2.3, 0, 'EastWall');
    mkFallback(this.fallbackInteriorGroup, 3.6, 4.6, 0.3, dark, -3.5, 2.3, -4.2, 'NorthWallW');
    mkFallback(this.fallbackInteriorGroup, 3.6, 4.6, 0.3, dark, 3.5, 2.3, -4.2, 'NorthWallE');
    mkFallback(this.fallbackInteriorGroup, 0.3, 4.0, 28, dark, -2.0, 2.0, -18, 'HallWallW');
    mkFallback(this.fallbackInteriorGroup, 0.3, 4.0, 28, dark, 2.0, 2.0, -18, 'HallWallE');
    mkFallback(this.fallbackInteriorGroup, 4.2, 4.0, 0.3, dark, 0, 2.0, -32, 'HallEnd');

    // South window marker at exact `WindowSouth` coordinates (0, 2.16, 4.1)
    const sw = new THREE.Group();
    sw.name = 'southWindow';
    sw.position.set(0, 2.16, 4.1);
    this.opaqueGroup.add(sw);
    this.namedObjects.set('southWindow', sw);

    // Colliders matching real `farmhouse_interior.glb` walls & table
    this.colliders.push(
      makeCenteredAABB(-5.2, 0, 0, 0.4, 4.6, 8.6, { tag: 'wall' }),
      makeCenteredAABB(5.2, 0, 0, 0.4, 4.6, 8.6, { tag: 'wall' }),
      makeCenteredAABB(0, 0, 4.25, 10.6, 4.6, 0.4, { tag: 'wall' }),
      makeCenteredAABB(-3.5, 0, -4.2, 3.6, 4.6, 0.4, { tag: 'wall' }),
      makeCenteredAABB(3.5, 0, -4.2, 3.6, 4.6, 0.4, { tag: 'wall' }),
      makeCenteredAABB(-2.0, 0, -18, 0.35, 4.0, 28, { tag: 'wall' }),
      makeCenteredAABB(2.0, 0, -18, 0.35, 4.0, 28, { tag: 'wall' }),
      makeCenteredAABB(0, 0, -32, 4.2, 4.0, 0.4, { tag: 'wall' }),
      makeCenteredAABB(0, 0, 0, 3.0, 0.85, 1.3, { tag: 'dining_table' }),
    );

    // Procedural fallback dining table, plates & knife (hidden once `dining_feast_props.glb` loads)
    const table = new THREE.Group();
    table.name = 'diningTable';
    const top = new THREE.Mesh(this.disposables.track(new THREE.BoxGeometry(3.0, 0.14, 1.3)), wood);
    top.position.y = 0.74;
    top.castShadow = true;
    top.receiveShadow = true;
    table.add(top);
    this.fallbackTableGroup.add(table);
    this.namedObjects.set('diningTable', table);

    const plateGeo = this.disposables.track(new THREE.CylinderGeometry(0.16, 0.14, 0.03, 14));
    const plateMat = assets.materials.getMaterial('rivetedBrass');
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Mesh(plateGeo, plateMat);
      p.name = `plate_${i}`;
      p.position.set(-1.1 + i * 0.44, 0.82, i % 2 === 0 ? -0.35 : 0.35);
      table.add(p);
      this.rattleProps.push({
        node: p,
        restPos: p.position.clone(),
        restRot: p.rotation.clone(),
        shattered: false,
      });
    }

    const fallbackKnife = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(0.028, 0.012, 0.22)),
      assets.materials.getMaterial('temperedBladeSteel'),
    );
    fallbackKnife.name = 'knife';
    fallbackKnife.position.copy(this.knifeRestPos);
    table.add(fallbackKnife);
    this.knifeNode = fallbackKnife;
    this.namedObjects.set('knife', fallbackKnife);

    // Warm overhead brass lantern anchored at `LanternHook` (0, 3.3, 0)
    this.lanternPivot = this.kit.createHangingLantern('BrassLanternHanging');
    this.lanternPivot.position.set(0, 3.3, 0);
    this.opaqueGroup.add(this.lanternPivot);
    this.namedObjects.set('lantern', this.lanternPivot);

    this.lanternLight = new THREE.PointLight('#ffb454', 15, 16, 1.5);
    this.lanternLight.position.set(0, -0.75, 0);
    this.lanternPivot.add(this.lanternLight);

    // Soft warm bounce light over the feast table & faces
    this.tableFillLight = new THREE.PointLight('#ff9e42', 5.5, 9, 1.6);
    this.tableFillLight.position.set(0, 1.35, 0);
    this.opaqueGroup.add(this.tableFillLight);

    // Exterior south dusk/stampede backlight shining through WindowSouth
    this.windowFlareLight = new THREE.PointLight('#c9582a', 8, 28, 1.4);
    this.windowFlareLight.position.set(0, 4.2, 11.5);
    this.opaqueGroup.add(this.windowFlareLight);

    // Heirloom Wooden Almirah positioned at (-1.4, 0, -24.0) facing +X toward HearthPillar (1.38, 0, -24)
    this.almirahRoot.name = 'almirah';
    this.almirahRoot.position.set(-1.4, 0, -24.0);
    this.almirahRoot.rotation.y = Math.PI * 0.5;
    const fb = new THREE.Mesh(this.disposables.track(new THREE.BoxGeometry(1.9, 2.35, 0.85)), dark);
    fb.name = 'AlmirahFallback';
    fb.position.set(0, 1.18, 0.42);
    fb.castShadow = true;
    this.almirahRoot.add(fb);
    this.opaqueGroup.add(this.almirahRoot);
    this.namedObjects.set('almirah', this.almirahRoot);

    // Fallback hallway beams aligned with `farmhouse_interior.glb` FallingBeam_0..2 Z coords.
    // Every fallen beam leaves a generous alternating left/right side-dodge lane (never full-width).
    const beamZ = [-10.5, -16.5, -20.2];
    beamZ.forEach((z, i) => {
      const blocksSide: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const b = mkFallback(this.fallbackInteriorGroup, 3.6, 0.36, 0.24, dark, 0, 3.56, z, `hallBeam_${i}`);
      this.beams.push(b);
      this.beamRestX.push(0);
      this.beamRestY.push(3.56);
      this.beamBlocksSide[i] = blocksSide;
      this.hallwayObstacles.push({
        id: `beam_${i}`,
        z,
        minX: blocksSide < 0 ? -1.85 : 0.05,
        maxX: blocksSide < 0 ? -0.05 : 1.85,
        fallen: false,
      });
    });

    this.grappleAnchors.push({ position: { x: 0, y: 3.6, z: 0 }, kind: 'beam' });
  }

  async load(): Promise<void> {
    if (this.disposed) return;

    const settled = await Promise.allSettled([
      this.assets.loadModel('farmhouse_interior', { cloneMaterials: false }),
      this.assets.loadModel('dining_feast_props', { cloneMaterials: false }),
      this.assets.loadModel('wooden_almirah', { cloneMaterials: false }),
    ]);

    if (this.disposed) {
      for (const r of settled) {
        if (r.status === 'fulfilled') r.value.dispose();
      }
      return;
    }

    const [interiorR, propsR, almirahR] = settled;

    // 1. Real `farmhouse_interior.glb` (15.5k tris)
    if (interiorR.status === 'fulfilled') {
      this.interior = interiorR.value;
      this.interior.root.position.set(0, 0, 0);
      this.opaqueGroup.add(this.interior.root);
      this.fallbackInteriorGroup.visible = false;
      this.namedObjects.set('farmhouseInterior', this.interior.root);

      const realSouthWin = findNodeByPattern(this.interior.root, ['WindowSouth', 'WindowFrame'], this.interior.nodes);
      if (realSouthWin) this.namedObjects.set('southWindow', realSouthWin);

      // Bind real FallingBeam_0..2 nodes so they physically crash into alternating side lanes!
      for (let i = 0; i < 3; i++) {
        const realBeam = findNodeByPattern(this.interior.root, [`FallingBeam_${i}`], this.interior.nodes);
        if (realBeam) {
          this.beams[i] = realBeam;
          this.beamRestX[i] = realBeam.position.x;
          this.beamRestY[i] = realBeam.position.y;
          if (this.hallwayObstacles[i]) {
            // Keep final beam slightly ahead of diveTriggerZ (-21.5) so it's dodgeable/vaultable cleanly
            const safeZ = i === 2 ? Math.max(realBeam.position.z, -20.2) : realBeam.position.z;
            this.hallwayObstacles[i].z = safeZ;
            realBeam.position.z = safeZ;
          }
        }
      }
    }

    // 2. Real `dining_feast_props.glb` (17.7k tris) placed cleanly at (0, 0, 0)
    if (propsR.status === 'fulfilled') {
      this.feastProps = propsR.value;
      this.feastProps.root.position.set(0, 0, 0);
      this.opaqueGroup.add(this.feastProps.root);
      this.fallbackTableGroup.visible = false;

      const realTable = findNodeByPattern(this.feastProps.root, ['DiningTable'], this.feastProps.nodes);
      if (realTable) this.namedObjects.set('diningTable', realTable);

      // Align Dad, Mom, and Kreepa seat anchors directly to the real dining chairs
      this.feastProps.root.updateMatrixWorld(true);
      const chairDefs: Array<[FarmActorId, string, Vec3, number]> = [
        ['dad', 'ChairDad', { x: 0.08, y: 0, z: 0 }, Math.PI * 0.5],
        ['mom', 'ChairMom', { x: 0, y: 0, z: 0.06 }, 0],
        ['kreepa', 'ChairKreepa', { x: 0, y: 0, z: -0.06 }, Math.PI],
      ];
      for (const [actorId, chairName, inwardOffset, yaw] of chairDefs) {
        const chairNode = findNodeByPattern(this.feastProps.root, [chairName], this.feastProps.nodes);
        if (chairNode) {
          const wp = new THREE.Vector3();
          chairNode.getWorldPosition(wp);
          this.seatAnchors.set(actorId, {
            pos: { x: wp.x + inwardOffset.x, y: 0, z: wp.z + inwardOffset.z },
            yaw,
          });
        }
      }

      const realKnife = findNodeByPattern(this.feastProps.root, ['SteelKnife', /knife/i], this.feastProps.nodes);
      if (realKnife) {
        this.knifeNode = realKnife;
        this.knifeRestPos.copy(realKnife.position);
        this.namedObjects.set('knife', realKnife);
      }

      // Collect real detachable plates & goblets for tremor rattle & shatter
      this.rattleProps.length = 0;
      for (let i = 0; i < 6; i++) {
        const plate = findNodeByPattern(this.feastProps.root, [`Plate_${i}`], this.feastProps.nodes);
        if (plate) {
          this.rattleProps.push({
            node: plate,
            restPos: plate.position.clone(),
            restRot: plate.rotation.clone(),
            shattered: false,
          });
        }
      }
      for (let i = 0; i < 4; i++) {
        const goblet = findNodeByPattern(this.feastProps.root, [`Goblet_${i}`], this.feastProps.nodes);
        if (goblet) {
          this.rattleProps.push({
            node: goblet,
            restPos: goblet.position.clone(),
            restRot: goblet.rotation.clone(),
            shattered: false,
          });
        }
      }
    }

    // 3. Real `wooden_almirah.glb` (11k tris)
    if (almirahR.status === 'fulfilled') {
      this.almirahModel = almirahR.value;
      this.almirahRoot.clear();
      this.almirahRoot.add(almirahR.value.root);
    }

    // 4. Real Blender family cast aligned directly onto ChairDad / ChairMom / ChairKreepa
    const seatIds: FarmActorId[] = ['dad', 'mom', 'kreepa'];
    for (const id of seatIds) {
      if (this.disposed) return;
      const seat = this.seatAnchors.get(id)!;
      try {
        const a = new CharacterActor(id, this.assets);
        await a.load({ cloneMaterials: true });
        if (this.disposed) {
          a.dispose();
          return;
        }
        a.group.position.set(seat.pos.x, seat.pos.y, seat.pos.z);
        a.group.rotation.y = seat.yaw;
        a.playAnimation('idle_seated');
        this.opaqueGroup.add(a.group);
        this.actors.set(id, a);
        this.namedObjects.set(id, a.group);
      } catch {
        // Scene remains playable without actor model.
      }
    }

    // 5. Distant charging `titan_runner.glb` silhouettes outside WindowSouth (z > 14)
    const silhouettePositions: Array<{ pos: Vec3; scale: number; yaw: number }> = [
      { pos: { x: -4.2, y: 0, z: 22 }, scale: 1.15, yaw: Math.PI + 0.14 },
      { pos: { x: 4.8, y: 0, z: 28 }, scale: 1.28, yaw: Math.PI - 0.16 },
    ];
    for (const sp of silhouettePositions) {
      if (this.disposed) return;
      try {
        const titan = await this.assets.loadModel('titan_runner', { cloneMaterials: false });
        if (this.disposed) {
          titan.dispose();
          return;
        }
        if (titan.animations.length > 0) {
          const mixer = new THREE.AnimationMixer(titan.root);
          const clip =
            titan.animations.find((c) => /run|march|idle/i.test(c.name)) ?? titan.animations[0];
          mixer.clipAction(clip).reset().play();
          mixer.update(0.25);
        }
        titan.root.position.set(sp.pos.x, sp.pos.y, sp.pos.z);
        titan.root.scale.setScalar(sp.scale);
        titan.root.rotation.y = sp.yaw;
        this.stampedeGroup.add(titan.root);
        this.stampedeTitans.push(titan);
      } catch {
        // Optional exterior silhouette
      }
    }
    this.stampedeGroup.visible = false;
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
        if (p.position) {
          this.almirahRoot.position.set(p.position.x, p.position.y, p.position.z);
        }
        if (p.propState?.almirahState) {
          this.setAlmirahState(p.propState.almirahState);
        }
        continue;
      }
      if (p.propState?.knifeLocation) {
        this.setKnife(p.propState.knifeLocation);
      }
      const a = this.actors.get(p.actorId as FarmActorId);
      if (a) {
        const isSeatedPose =
          p.pose === 'seated_feast' || p.pose === 'twirl_knife' || p.pose === 'tuck_knife_skirt';
        const seat = this.seatAnchors.get(p.actorId as FarmActorId);
        if (isSeatedPose && seat) {
          a.applyStoryPoseCue({ ...p, position: seat.pos });
        } else {
          a.applyStoryPoseCue(p);
          if (p.position) {
            a.group.position.y = Math.max(0, p.position.y);
          }
        }
        if (p.visible !== undefined) a.group.visible = p.visible;
      }
    }
  }

  private setKnife(loc: 'hand' | 'table' | 'skirt' | 'confiscated'): void {
    const kreepa = this.actors.get('kreepa');
    if (loc === 'skirt') {
      // Concealed beneath Kreepa's skirt fold (`knife_hide` beat!)
      this.knifeNode.visible = false;
      kreepa?.setKnifeState('skirt');
    } else if (loc === 'hand') {
      this.knifeNode.visible = false;
      kreepa?.setKnifeState('hand');
    } else if (loc === 'table') {
      this.knifeNode.visible = true;
      this.knifeNode.position.copy(this.knifeRestPos);
      kreepa?.setKnifeState('none');
    } else {
      this.knifeNode.visible = false;
      kreepa?.setKnifeState('none');
    }
  }

  private setAlmirahState(s: 'upright' | 'falling' | 'collapsed_shelter' | 'heaved_aside'): void {
    this.almirahState = s;
    if (s === 'upright') {
      this.almirahFall = 0;
      this.almirahRoot.rotation.set(0, Math.PI * 0.5, 0);
      this.almirahRoot.position.set(-1.4, 0, -24.0);
    } else if (s === 'collapsed_shelter') {
      this.almirahFall = 1;
      // 52° protective diagonal lean against HearthPillar forming a hollow timber shelter!
      this.almirahRoot.rotation.set(0, Math.PI * 0.5, -0.92);
      this.almirahRoot.position.set(-0.95, 0.05, -24.0);
    } else if (s === 'heaved_aside') {
      this.almirahRoot.rotation.set(0, Math.PI * 0.5, -1.45);
      this.almirahRoot.position.set(-1.9, 0.15, -24.0);
    }
  }

  handleStoryCue(cue: string, _position?: Vec3, intensity = 1): void {
    if (cue === 'almirah_crash' || cue === 'almirah_dive') {
      this.setAlmirahState('falling');
      this.shake = 1.0;
    } else if (cue.startsWith('beam_fall_')) {
      const i = Number(cue.slice('beam_fall_'.length));
      if (i >= 0 && i < this.beams.length && this.hallwayObstacles[i]) {
        this.hallwayObstacles[i].fallen = true;
        this.beamFallProgress[i] = Math.max(this.beamFallProgress[i], 0.01);
      }
      this.shake = Math.max(this.shake, 0.7 * intensity);
    } else if (
      cue === 'farmhouse_tremor_plates' ||
      cue === 'tremor_boom' ||
      cue === 'plate_shatter'
    ) {
      this.shake = Math.max(this.shake, Math.max(0.65, intensity));
      this.lanternSway = 0.24;
      if (cue === 'plate_shatter') {
        for (let i = 0; i < this.rattleProps.length; i++) {
          const rp = this.rattleProps[i];
          rp.shattered = true;
          // Scatter and drop half the plates off the table edge, tip the rest dramatically
          if (i % 2 === 0) {
            rp.node.visible = false;
          } else {
            rp.node.position.x = rp.restPos.x + (this.rng.next() - 0.5) * 0.22;
            rp.node.position.z = rp.restPos.z + (this.rng.next() - 0.5) * 0.18;
            rp.node.rotation.z = (this.rng.next() - 0.5) * 0.9;
          }
        }
      }
    } else if (
      cue === 'south_window_stampede_silhouettes' ||
      cue === 'stampede_silhouettes' ||
      cue === 'window_stampede'
    ) {
      this.stampedeActive = true;
      this.stampedeGroup.visible = true;
      this.windowFlareLight.intensity = 22;
      this.shake = Math.max(this.shake, 0.85);
    }
  }

  private applyBeamFallTransform(i: number, ease: number): void {
    const beam = this.beams[i];
    if (!beam) return;
    const restX = this.beamRestX[i] ?? 0;
    const restY = this.beamRestY[i] ?? 3.56;
    const blocksSide = this.beamBlocksSide[i] ?? (i % 2 === 0 ? -1 : 1);
    // Snap/shift the falling timber onto its blocked side, leaving a wide open dodge lane opposite
    beam.scale.x = 1 + (0.52 - 1) * ease;
    beam.position.x = restX + blocksSide * 0.92 * ease;
    beam.position.y = restY + (0.34 - restY) * ease;
    beam.rotation.z = blocksSide * -0.1 * ease;
  }

  applyQaPreset(stateName: string): void {
    if (stateName === 'scene-1a-feast' || stateName === 'scene-1a-knife') {
      this.lanternSway = 0.04;
      this.stampedeGroup.visible = false;
      this.setAlmirahState('upright');
    } else if (stateName === 'scene-1a-hallway') {
      this.lanternSway = 0.22;
      this.stampedeActive = true;
      this.stampedeGroup.visible = true;
      // Drop first beam into left lane (leaving wide right lane) for dramatic hallway collapse framing
      if (this.hallwayObstacles[0]) {
        this.hallwayObstacles[0].fallen = true;
        this.beamFallProgress[0] = 1;
        this.applyBeamFallTransform(0, 1);
      }
      this.setAlmirahState('upright');
    } else if (stateName === 'scene-1a-almirah' || stateName === 'scene-1a-collapse') {
      this.lanternSway = 0.24;
      this.stampedeActive = true;
      this.stampedeGroup.visible = true;
      for (let i = 0; i < this.beams.length; i++) {
        this.hallwayObstacles[i].fallen = true;
        this.beamFallProgress[i] = 1;
        this.applyBeamFallTransform(i, 1);
      }
      this.setAlmirahState('collapsed_shelter');
    }
  }

  update(dt: number, elapsed: number): void {
    const d = Math.min(Math.max(dt, 0.0001), 0.05);

    // 1. Warm hanging brass lantern pendulum + ember flicker
    this.lanternPivot.rotation.z = Math.sin(elapsed * 1.45) * this.lanternSway;
    this.lanternPivot.rotation.x = Math.cos(elapsed * 1.05) * (this.lanternSway * 0.45);
    this.lanternSway += (0.035 - this.lanternSway) * Math.min(1, d * 0.35);
    this.lanternLight.intensity = 14.5 + Math.sin(elapsed * 9.5) * 0.9 + Math.cos(elapsed * 19.2) * 0.4;

    // 2. Tremor shake on walls & rattling feast plates
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - d * 1.15);
      const k = this.shake * 0.028;
      this.opaqueGroup.position.set(
        (this.rng.next() - 0.5) * k,
        (this.rng.next() - 0.5) * k * 0.5,
        (this.rng.next() - 0.5) * k,
      );
      for (let i = 0; i < this.rattleProps.length; i++) {
        const rp = this.rattleProps[i];
        if (!rp.shattered && rp.node.visible) {
          rp.node.position.x = rp.restPos.x + Math.sin(elapsed * 42 + i * 2.1) * 0.014 * this.shake;
          rp.node.position.y = rp.restPos.y + Math.abs(Math.sin(elapsed * 55 + i)) * 0.02 * this.shake;
        }
      }
    } else {
      this.opaqueGroup.position.set(0, 0, 0);
    }

    // 3. Falling hallway ceiling beams (`FallingBeam_0..2`)
    for (let i = 0; i < this.beams.length; i++) {
      const p = this.beamFallProgress[i];
      if (p > 0 && p < 1) {
        const next = Math.min(1, p + d * 3.4);
        this.beamFallProgress[i] = next;
        this.applyBeamFallTransform(i, next * next);
      }
    }

    // 4. Heirloom Wooden Almirah crashing into a 52° protective shelter
    if (this.almirahState === 'falling') {
      this.almirahFall = Math.min(1, this.almirahFall + d * 1.85);
      const ease = this.almirahFall * this.almirahFall;
      this.almirahRoot.rotation.set(0, Math.PI * 0.5, -0.92 * ease);
      this.almirahRoot.position.x = -1.4 + 0.45 * ease;
      this.almirahRoot.position.y = 0.05 * ease;
      if (this.almirahFall >= 1) {
        this.almirahState = 'collapsed_shelter';
      }
    }

    // 5. Charging Titan silhouettes outside WindowSouth
    if (this.stampedeActive) {
      this.stampedeProgress = Math.min(1, this.stampedeProgress + d * 0.22);
      for (let i = 0; i < this.stampedeTitans.length; i++) {
        const t = this.stampedeTitans[i].root;
        const baseZ = i === 0 ? 22 : 28;
        t.position.z = baseZ - this.stampedeProgress * 10.5;
        t.position.y = Math.abs(Math.sin(elapsed * 7.2 + i * 1.7)) * 0.65;
      }
    }

    for (const a of this.actors.values()) {
      a.update(d, elapsed);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const a of this.actors.values()) a.dispose();
    this.actors.clear();
    for (const t of this.stampedeTitans) t.dispose();
    this.stampedeTitans.length = 0;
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
