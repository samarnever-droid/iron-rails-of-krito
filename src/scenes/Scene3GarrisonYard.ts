import * as THREE from 'three';
import type { AABB, Vec3 } from '../game/types';
import type { ActorPoseCue, Scene3MilestoneId } from '../story/Act1Script';
import type {
  FlightRingTarget,
  GrappleAnchorPoint,
  SupplyStation,
} from './SceneContract';
import { createTexturedGround, makeCenteredAABB, type IRailScene } from './SceneUtils';
import type { AssetRegistry, LoadedModelInstance } from '../assets/AssetRegistry';
import { ProceduralWorldKit } from '../assets/ProceduralWorldKit';
import { DisposableRegistry } from '../core/DisposableRegistry';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { SeededRng } from '../core/SeededRng';
import {
  CharacterActor,
  findNodeByPattern,
  RailwayCannonEntity,
  TitanEntity,
} from '../entities';

export type GarrisonPhase = 1 | 2 | 3 | 4 | 5; // 1=Unarmed/Flight, 2=Blades/Dummies, 3=Ahil Sabotage, 4=Southern Breach, 5=Cleared

export interface SabotageValveProp {
  id: string;
  position: Vec3;
  state: 'idle' | 'armed' | 'erupting' | 'destroyed';
  hp: number;
  maxHp: number;
  mesh: THREE.Group;
  geyserMesh: THREE.Mesh;
  timer: number;
}

export interface GarrisonRelicProp {
  id: string;
  position: Vec3;
  loreTitle: string;
  codexId?: string;
  collected: boolean;
  mesh: THREE.Group;
}

/**
 * Scene 3: Southern Garrison — Gas Rig Training Yard & Southern Breach.
 * Full playable AAA 4-phase action arena:
 * - Phase 1 (Weaponless Arrival & Gas Rig Flight Tutorial): Unarmed courtyard arrival under Ahil's
 *   menacing watch on CommandCatwalk -> claim Gas Rig at Quartermaster Rack -> fire hooks & boost
 *   through 5 suspended Aerial Training Rings!
 * - Phase 2 (Twin-Blade Mastery): Claim twin steel snap-blades at Weapon Rack -> sever 4 rigged
 *   Timber Titan Target Dummies using Gold-Ring flank strikes!
 * - Phase 3 (Ahil's Ambush & Sabotage): Ahil detonates 2 pressurized gas valves creating vertical
 *   steam geysers and hunts Kreepa with his military rifle -> shatter valves & repel Ahil!
 * - Phase 4 (Southern Breach Climax): Armored Railway Train pulls onto the Southern Spur while
 *   4 Titan Runners + 15m Armored Breach Colossus storm the Southern Gate! Coordinate aerial
 *   Gold-Ring nape severs with Armored Railway Cannon barrages [G] to slay the Colossus!
 */
export class Scene3GarrisonYard implements IRailScene {
  readonly id = 'garrison_yard' as const;
  readonly opaqueGroup = new THREE.Group();
  readonly vfxGroup = new THREE.Group();
  readonly colliders: AABB[] = [];
  readonly grappleAnchors: GrappleAnchorPoint[] = [];
  readonly flightRings: FlightRingTarget[] = [];
  readonly supplyStations: SupplyStation[] = [];
  readonly arenaRadius = 82;
  readonly spawnPoint: Vec3 = { x: 0, y: 0, z: 22 };
  readonly spawnYaw = Math.PI; // Facing -Z into courtyard & Southern Gate

  readonly gasRigRackPos: Vec3 = { x: 0, y: 0, z: 12 };
  readonly weaponRackPos: Vec3 = { x: 0, y: 0, z: -2 };
  readonly sabotageValves: SabotageValveProp[] = [];
  readonly relics: GarrisonRelicProp[] = [];

  phase: GarrisonPhase = 1;
  rigClaimed = false;
  bladesClaimed = false;

  private readonly assets: AssetRegistry;
  private readonly bus: EventBus<GameEventMap>;
  private readonly rng: SeededRng;
  private readonly kit: ProceduralWorldKit;
  private readonly disposables = new DisposableRegistry();
  private readonly namedObjects = new Map<string, THREE.Object3D>();

  private yardModel: LoadedModelInstance | null = null;
  private trainModel: LoadedModelInstance | null = null;
  private ruinsBackdrop: LoadedModelInstance | null = null;
  private railwayCannon: RailwayCannonEntity | null = null;
  private ahilCatwalkActor: CharacterActor | null = null;

  private rigRackVisual: THREE.Group | null = null;
  private weaponRackVisual: THREE.Group | null = null;
  private proceduralWallGroup = new THREE.Group();
  private trainRootGroup = new THREE.Group();
  private trainTargetX = 36;
  private trainCurrentX = 64; // Rolls onto spur smoothly during Phase 4!

  private beaconLightMeshes: THREE.Mesh[] = [];
  private disposed = false;

  constructor(assets: AssetRegistry, bus: EventBus<GameEventMap>, rng: SeededRng) {
    this.assets = assets;
    this.bus = bus;
    this.rng = rng;
    this.kit = new ProceduralWorldKit(assets.materials);

    this.opaqueGroup.name = 'Scene3_Opaque';
    this.vfxGroup.name = 'Scene3_Vfx';
    this.proceduralWallGroup.name = 'Scene3_ProceduralWallsFallback';
    this.trainRootGroup.name = 'GarrisonRailwaySpurTrain';
    this.opaqueGroup.add(this.proceduralWallGroup);

    this.buildArenaLayout();
  }

  async load(): Promise<void> {
    if (this.disposed) return;

    const [yard, train, ruins] = await Promise.all([
      this.assets.loadModel('garrison_training_yard', { cloneMaterials: false }),
      this.assets.loadModel('armored_train', { cloneMaterials: false }),
      this.assets.loadModel('canyon_ruins', { cloneMaterials: false }),
    ]);

    if (this.disposed) {
      yard.dispose();
      train.dispose();
      ruins.dispose();
      return;
    }

    this.yardModel = yard;
    // Rotate Math.PI so GateArchSouth & SouthernBreachWall (GLB +Z = 70) align directly with Southern Breach (-Z = -70)!
    yard.root.position.set(0, 0, 0);
    yard.root.rotation.y = Math.PI;
    this.opaqueGroup.add(yard.root);
    this.proceduralWallGroup.visible = false;
    this.namedObjects.set('garrisonYard', yard.root);

    // Mount Armored Train on the fortified eastern/southern railway spur!
    this.trainModel = train;
    this.trainRootGroup.position.set(this.trainCurrentX, 2.8, -46);
    this.trainRootGroup.rotation.y = Math.PI; // Cannon barrel overlooks Southern Breach!
    this.trainRootGroup.add(train.root);
    this.opaqueGroup.add(this.trainRootGroup);
    this.namedObjects.set('armoredTrain', this.trainRootGroup);

    this.railwayCannon = new RailwayCannonEntity(train.root, this.bus, 0, train.nodes);

    // Canyon ruins frame the southern breach horizon beyond the gate
    this.ruinsBackdrop = ruins;
    ruins.root.position.set(0, -0.4, -108);
    ruins.root.scale.set(1.25, 1.35, 1.25);
    this.opaqueGroup.add(ruins.root);

    // Load Ahil perched on CommandCatwalk overlooking the training yard in Phases 1 & 2
    this.ahilCatwalkActor = new CharacterActor('ahil', this.assets);
    await this.ahilCatwalkActor.load({ cloneMaterials: true });
    if (!this.disposed) {
      this.ahilCatwalkActor.group.position.set(-16, 11.5, 4);
      this.ahilCatwalkActor.group.rotation.y = 0.72;
      this.ahilCatwalkActor.playAnimation('smirk_lean');
      this.opaqueGroup.add(this.ahilCatwalkActor.group);
      this.namedObjects.set('ahilCatwalk', this.ahilCatwalkActor.group);
    }

    // Index any extra named nodes inside yard GLB
    const gate = findNodeByPattern(yard.root, ['GateArchSouth', 'SouthernBreachWall'], yard.nodes);
    if (gate) this.namedObjects.set('southGate', gate);
  }

  private buildArenaLayout(): void {
    // Seamless dark stone courtyard + surrounding canyon rock rim
    const ground = createTexturedGround(
      240,
      this.assets.materials.getMaterial('garrisonStone'),
      'GarrisonYardGround',
    );
    this.disposables.trackObject3D(ground, { geometries: true, materials: false });
    this.opaqueGroup.add(ground);

    const southApproach = createTexturedGround(
      180,
      this.assets.materials.getMaterial('canyonRock'),
      'SouthCanyonFloor',
    );
    southApproach.position.set(0, -0.08, -110);
    this.disposables.trackObject3D(southApproach, { geometries: true, materials: false });
    this.opaqueGroup.add(southApproach);

    // Fortified Railway Spur Embankment & Steel Tracks along z = -46
    const bermMat = this.assets.materials.getMaterial('garrisonStone');
    const bermGeo = this.disposables.track(new THREE.BoxGeometry(118, 2.8, 7.6));
    const berm = new THREE.Mesh(bermGeo, bermMat);
    berm.position.set(34, 1.4, -46);
    berm.receiveShadow = true;
    berm.castShadow = true;
    this.opaqueGroup.add(berm);
    this.colliders.push(makeCenteredAABB(34, 0, -46, 118, 2.8, 7.6, { isGrappleable: true, tag: 'railway_spur' }));

    const tracks = this.kit.createRailwayTrackSegment(116, 'GarrisonSpurTracks');
    tracks.position.set(34, 2.8, -46);
    this.disposables.trackObject3D(tracks, { geometries: true, materials: false });
    this.opaqueGroup.add(tracks);

    // 6 Tall Stone-and-Timber Grapple Towers engineered for 78 m/s vertical ODM swinging!
    const towerSpecs: Array<{ x: number; z: number; h: number; w: number }> = [
      { x: -24, z: 10, h: 20, w: 5.2 },
      { x: 24, z: 10, h: 20, w: 5.2 },
      { x: -30, z: -18, h: 24, w: 5.8 },
      { x: 30, z: -18, h: 24, w: 5.8 },
      { x: -26, z: -48, h: 26, w: 6.0 },
      { x: 26, z: -64, h: 25, w: 5.8 },
    ];
    for (let i = 0; i < towerSpecs.length; i++) {
      const spec = towerSpecs[i];
      const built = this.kit.createGrappleTower(
        { x: spec.x, y: 0, z: spec.z },
        spec.h,
        spec.w,
        `GrappleTower_${i}`,
      );
      this.disposables.trackObject3D(built.group, { geometries: true, materials: false });
      this.opaqueGroup.add(built.group);
      if (built.collider) this.colliders.push(built.collider);
      if (built.anchors) {
        for (const a of built.anchors) {
          this.grappleAnchors.push({ position: a, kind: 'tower' });
        }
      }
      // Mid-height wall grapple points for crisp slingshot curves
      this.grappleAnchors.push(
        { position: { x: spec.x, y: spec.h * 0.58, z: spec.z + spec.w * 0.55 }, kind: 'wall' },
        { position: { x: spec.x, y: spec.h * 0.58, z: spec.z - spec.w * 0.55 }, kind: 'wall' },
      );
    }

    // Command Catwalk (Ahil's perch at (-16, 11.5, 4))
    const catwalkGroup = new THREE.Group();
    catwalkGroup.name = 'CommandCatwalk';
    const deck = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(12, 0.65, 5.2)),
      this.assets.materials.getMaterial('armoredSteel'),
    );
    deck.position.set(-16, 11.2, 4);
    deck.castShadow = true;
    deck.receiveShadow = true;
    catwalkGroup.add(deck);
    for (const px of [-21, -11]) {
      const pillar = new THREE.Mesh(
        this.disposables.track(new THREE.BoxGeometry(1.1, 11.2, 1.1)),
        this.assets.materials.getMaterial('darkTimber'),
      );
      pillar.position.set(px, 5.6, 4);
      pillar.castShadow = true;
      catwalkGroup.add(pillar);
    }
    this.opaqueGroup.add(catwalkGroup);
    this.colliders.push(makeCenteredAABB(-16, 10.6, 4, 12, 0.9, 5.2, { isClimbable: true, isGrappleable: true, tag: 'catwalk' }));
    this.grappleAnchors.push({ position: { x: -12, y: 11.8, z: 4 }, kind: 'beam' });

    // Fortified Perimeter Bastion Walls & Southern Breach Gate Arch (at z = -74)
    const wallMat = this.assets.materials.getMaterial('garrisonStone');
    const wallSegments: Array<{ x: number; z: number; w: number; h: number; d: number }> = [
      { x: -58, z: -18, w: 6, h: 16, d: 118 }, // West Bastion
      { x: 58, z: -18, w: 6, h: 16, d: 118 },  // East Bastion
      { x: 0, z: 42, w: 122, h: 14, d: 6 },    // North Garrison Wall
      { x: -34, z: -74, w: 50, h: 18, d: 6 },  // South Wall West of Breach
      { x: 34, z: -74, w: 50, h: 18, d: 6 },   // South Wall East of Breach
    ];
    for (let i = 0; i < wallSegments.length; i++) {
      const ws = wallSegments[i];
      const mesh = new THREE.Mesh(
        this.disposables.track(new THREE.BoxGeometry(ws.w, ws.h, ws.d)),
        wallMat,
      );
      mesh.position.set(ws.x, ws.h * 0.5, ws.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.proceduralWallGroup.add(mesh);
      this.colliders.push(
        makeCenteredAABB(ws.x, 0, ws.z, ws.w, ws.h, ws.d, {
          isClimbable: true,
          isGrappleable: true,
          tag: 'fortress_wall',
        }),
      );
    }

    // Overhead Iron Grapple Crossbeams across the central courtyard for smooth high-speed loops
    const beamMat = this.assets.materials.getMaterial('armoredSteel');
    const beamCoords: Array<{ x: number; y: number; z: number }> = [
      { x: 0, y: 18.5, z: -6 },
      { x: 0, y: 21.5, z: -32 },
      { x: -16, y: 19.0, z: -34 },
      { x: 16, y: 19.0, z: -34 },
      { x: 0, y: 23.0, z: -58 },
    ];
    for (let i = 0; i < beamCoords.length; i++) {
      const bc = beamCoords[i];
      const gantry = new THREE.Mesh(
        this.disposables.track(new THREE.BoxGeometry(10, 0.55, 0.65)),
        beamMat,
      );
      gantry.position.set(bc.x, bc.y, bc.z);
      gantry.castShadow = true;
      this.opaqueGroup.add(gantry);
      this.grappleAnchors.push({ position: { ...bc }, kind: 'beam' });
    }

    // Surrounding Volcanic Basalt Canyon Spires framing the vista
    const spireSpecs: Array<{ x: number; z: number; r: number; h: number }> = [
      { x: -78, z: -64, r: 10, h: 36 },
      { x: 78, z: -64, r: 11, h: 38 },
      { x: -46, z: -102, r: 13, h: 42 },
      { x: 48, z: -104, r: 12, h: 40 },
      { x: -74, z: 24, r: 9, h: 30 },
      { x: 74, z: 22, r: 9, h: 32 },
    ];
    for (let i = 0; i < spireSpecs.length; i++) {
      const sp = spireSpecs[i];
      const built = this.kit.createBasaltSpire(
        { x: sp.x, y: 0, z: sp.z },
        sp.r,
        sp.h,
        `CanyonSpire_${i}`,
      );
      this.disposables.trackObject3D(built.group, { geometries: true, materials: false });
      this.opaqueGroup.add(built.group);
      if (built.anchors) {
        for (const a of built.anchors) {
          this.grappleAnchors.push({ position: a, kind: 'cliff' });
        }
      }
    }

    // 5 Suspended Aerial Training Gate Rings (Phase 3.1 Flight Course!)
    const ringSpecs: Array<{ pos: Vec3; yaw: number }> = [
      { pos: { x: 0, y: 9.5, z: -6 }, yaw: 0 },
      { pos: { x: -16, y: 14.0, z: -20 }, yaw: 0.48 },
      { pos: { x: 0, y: 17.5, z: -36 }, yaw: 0 },
      { pos: { x: 18, y: 14.5, z: -22 }, yaw: -0.52 },
      { pos: { x: 0, y: 11.5, z: 4 }, yaw: 0 },
    ];
    for (let i = 0; i < ringSpecs.length; i++) {
      const rs = ringSpecs[i];
      const mesh = this.kit.createFlightRing(4.2, `FlightRing_${i}`);
      mesh.position.set(rs.pos.x, rs.pos.y, rs.pos.z);
      mesh.rotation.y = rs.yaw;
      this.disposables.trackObject3D(mesh, { geometries: true, materials: false });
      this.opaqueGroup.add(mesh);
      this.flightRings.push({
        id: `ring_${i}`,
        position: { ...rs.pos },
        normal: { x: Math.sin(rs.yaw), y: 0, z: Math.cos(rs.yaw) },
        radius: 4.5,
        mesh,
        passed: false,
      });
    }

    // 3 Pressurized Brass Gas & Blade Refill Stations
    const supplyCoords: Vec3[] = [
      { x: -20, y: 0, z: 24 },
      { x: 20, y: 0, z: -6 },
      { x: -22, y: 0, z: -38 },
    ];
    for (let i = 0; i < supplyCoords.length; i++) {
      const built = this.kit.createSupplyStation(supplyCoords[i], `SupplyStation_${i}`);
      this.disposables.trackObject3D(built.group, { geometries: true, materials: false });
      this.opaqueGroup.add(built.group);
      if (built.collider) this.colliders.push(built.collider);
      this.supplyStations.push({
        id: `supply_${i}`,
        position: { ...supplyCoords[i] },
        radius: 3.4,
        mesh: built.group,
      });
    }

    // Quartermaster Gas Rig Rack (Phase 3.1 pickup) & Twin-Blade Weapon Rack (Phase 3.2 pickup)
    this.rigRackVisual = this.buildInteractableRack(
      this.gasRigRackPos,
      'QuartermasterGasRigRack',
      '#e8a048',
    );
    this.weaponRackVisual = this.buildInteractableRack(
      this.weaponRackPos,
      'QuartermasterWeaponRack',
      '#8ca8c4',
    );
    this.weaponRackVisual.visible = false;

    // 2 Pressurized Sabotage Gas Valves (Phase 3.3 Ahil's Sabotage Ambush!)
    const valveCoords: Vec3[] = [
      { x: -14, y: 0, z: -26 },
      { x: 14, y: 0, z: -26 },
    ];
    for (let i = 0; i < valveCoords.length; i++) {
      const vc = valveCoords[i];
      const vg = new THREE.Group();
      vg.name = `SabotageValve_${i}`;
      vg.position.set(vc.x, vc.y, vc.z);

      const tank = new THREE.Mesh(
        this.disposables.track(new THREE.CylinderGeometry(0.65, 0.72, 2.4, 12)),
        this.assets.materials.getMaterial('rivetedBrass'),
      );
      tank.position.y = 1.2;
      tank.castShadow = true;
      vg.add(tank);

      const cap = new THREE.Mesh(
        this.disposables.track(new THREE.TorusGeometry(0.45, 0.08, 8, 16)),
        this.assets.materials.getMaterial('hazardEmber'),
      );
      cap.position.y = 2.55;
      cap.rotation.x = Math.PI * 0.5;
      vg.add(cap);
      this.opaqueGroup.add(vg);

      const geyserMat = this.disposables.track(
        new THREE.MeshBasicMaterial({
          color: '#a8d6f0',
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const geyser = new THREE.Mesh(
        this.disposables.track(new THREE.CylinderGeometry(1.4, 0.45, 16, 12, 1, true)),
        geyserMat,
      );
      geyser.position.set(vc.x, 8.2, vc.z);
      geyser.visible = false;
      this.vfxGroup.add(geyser);

      this.sabotageValves.push({
        id: `valve_${i}`,
        position: { ...vc },
        state: 'idle',
        hp: 100,
        maxHp: 100,
        mesh: vg,
        geyserMesh: geyser,
        timer: 0,
      });
    }

    // 3 Collectible Canyon Relics floating above high grapple towers
    const relicDefs: Array<{ x: number; y: number; z: number; title: string; codexId?: string }> = [
      { x: -24, y: 21.6, z: 10, title: 'Krito Canyon Ledger', codexId: 'village_krito' },
      { x: 30, y: 25.6, z: -18, title: 'Gas Rig Pressure Blueprint', codexId: 'gas_rig' },
      { x: 0, y: 24.8, z: -58, title: 'General’s Sealed Dispatch', codexId: 'shadow_file_general_truth' },
    ];
    for (let i = 0; i < relicDefs.length; i++) {
      const rd = relicDefs[i];
      const rg = new THREE.Group();
      rg.name = `Relic_${i}`;
      rg.position.set(rd.x, rd.y, rd.z);
      const crystal = new THREE.Mesh(
        this.disposables.track(new THREE.OctahedronGeometry(0.65, 0)),
        this.assets.materials.getMaterial('flightRingEmissive'),
      );
      rg.add(crystal);
      this.opaqueGroup.add(rg);
      this.relics.push({
        id: `relic_${i}`,
        position: { x: rd.x, y: rd.y, z: rd.z },
        loreTitle: rd.title,
        codexId: rd.codexId,
        collected: false,
        mesh: rg,
      });
    }
  }

  private buildInteractableRack(pos: Vec3, name: string, glowHex: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(pos.x, pos.y, pos.z);

    const frame = new THREE.Mesh(
      this.disposables.track(new THREE.BoxGeometry(2.6, 1.8, 1.1)),
      this.assets.materials.getMaterial('darkTimber'),
    );
    frame.position.y = 0.9;
    frame.castShadow = true;
    frame.receiveShadow = true;
    group.add(frame);

    const beaconMat = this.disposables.track(
      new THREE.MeshBasicMaterial({
        color: glowHex,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const beacon = new THREE.Mesh(
      this.disposables.track(new THREE.TorusGeometry(1.55, 0.08, 8, 28)),
      beaconMat,
    );
    beacon.rotation.x = Math.PI * 0.5;
    beacon.position.y = 0.25;
    group.add(beacon);
    this.beaconLightMeshes.push(beacon);

    this.opaqueGroup.add(group);
    this.namedObjects.set(name, group);
    return group;
  }

  setPhase(nextPhase: GarrisonPhase): void {
    this.phase = nextPhase;
    if (nextPhase >= 2) {
      this.rigClaimed = true;
      if (this.rigRackVisual) this.rigRackVisual.visible = false;
      if (this.weaponRackVisual) this.weaponRackVisual.visible = !this.bladesClaimed;
    }
    if (nextPhase >= 3) {
      this.bladesClaimed = true;
      if (this.weaponRackVisual) this.weaponRackVisual.visible = false;
      // Ahil drops down from CommandCatwalk into live rival skirmish!
      if (this.ahilCatwalkActor) this.ahilCatwalkActor.group.visible = false;
      for (const v of this.sabotageValves) {
        if (v.state === 'idle') {
          v.state = 'armed';
          v.timer = 1.4;
          this.bus.emit('combat:sabotageTrap', {
            position: { ...v.position },
            valveId: v.id,
            state: 'armed',
          });
        }
      }
    }
    if (nextPhase >= 4) {
      // Roll Armored Railway Train onto the Garrison Spur for live artillery support!
      this.trainTargetX = 24;
    }
  }

  claimGasRig(): void {
    this.rigClaimed = true;
    if (this.rigRackVisual) this.rigRackVisual.visible = false;
  }

  claimBlades(): void {
    this.bladesClaimed = true;
    if (this.weaponRackVisual) this.weaponRackVisual.visible = false;
  }

  damageSabotageValve(valveId: string, damage: number): boolean {
    const v = this.sabotageValves.find((s) => s.id === valveId);
    if (!v || v.state === 'destroyed') return false;
    v.hp = Math.max(0, v.hp - damage);
    if (v.hp <= 0) {
      v.state = 'destroyed';
      v.geyserMesh.visible = false;
      v.mesh.scale.set(1.15, 0.35, 1.15);
      this.bus.emit('combat:sabotageTrap', {
        position: { ...v.position },
        valveId: v.id,
        state: 'destroyed',
      });
      return true;
    }
    return false;
  }

  areAllValvesNeutralized(): boolean {
    return this.sabotageValves.every((v) => v.state === 'destroyed');
  }

  getNamedObject(name: string): THREE.Object3D | null {
    return this.namedObjects.get(name) ?? null;
  }

  getRailwayCannon(): RailwayCannonEntity | null {
    return this.railwayCannon;
  }

  applyStoryPoses(poses: readonly ActorPoseCue[]): void {
    for (let i = 0; i < poses.length; i++) {
      const p = poses[i];
      if (p.actorId === 'ahil' && this.ahilCatwalkActor) {
        this.ahilCatwalkActor.applyStoryPoseCue(p);
      }
    }
  }

  applyQaPreset(stateName: string): void {
    if (stateName === 'scene-3-training') {
      this.claimGasRig();
      this.setPhase(1);
      for (const ring of this.flightRings) {
        ring.passed = false;
        ring.mesh.visible = true;
      }
    } else if (stateName === 'scene-3-combat') {
      this.claimGasRig();
      this.claimBlades();
      this.setPhase(4);
      this.trainCurrentX = 24;
      this.trainTargetX = 24;
      this.trainRootGroup.position.x = 24;
      this.railwayCannon?.aimImmediate({ x: 0, y: 8, z: -64 });
      for (const ring of this.flightRings) {
        ring.passed = true;
        ring.mesh.visible = false;
      }
    }
  }

  /**
   * Advances ambient garrison animation, sabotage steam geysers, relic spins, and armored train spur roll-in.
   */
  update(dt: number, elapsed: number, trackBossTarget?: Vec3 | null): void {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);

    // Smoothly pull armored railway train onto the Garrison Spur when Phase 4 begins
    if (Math.abs(this.trainCurrentX - this.trainTargetX) > 0.05) {
      this.trainCurrentX += (this.trainTargetX - this.trainCurrentX) * Math.min(1, safeDt * 1.4);
      this.trainRootGroup.position.x = this.trainCurrentX;
    }

    this.railwayCannon?.update(safeDt, trackBossTarget);
    this.ahilCatwalkActor?.update(safeDt, elapsed);

    // Subtle pulse on interactable racks & remaining aerial flight rings
    for (let i = 0; i < this.beaconLightMeshes.length; i++) {
      const b = this.beaconLightMeshes[i];
      const s = 1 + Math.sin(elapsed * 4.2 + i) * 0.09;
      b.scale.set(s, s, 1);
    }

    for (let i = 0; i < this.flightRings.length; i++) {
      const ring = this.flightRings[i];
      if (!ring.passed) {
        ring.mesh.position.y = ring.position.y + Math.sin(elapsed * 2.1 + i * 0.9) * 0.25;
      }
    }

    // Spin uncollected relics
    for (let i = 0; i < this.relics.length; i++) {
      const relic = this.relics[i];
      if (!relic.collected) {
        relic.mesh.rotation.y = elapsed * 1.8 + i;
        relic.mesh.position.y = relic.position.y + Math.sin(elapsed * 2.8 + i) * 0.28;
      }
    }

    // Update Ahil's sabotaged pressure valves (armed -> erupting vertical steam geysers)
    for (let i = 0; i < this.sabotageValves.length; i++) {
      const v = this.sabotageValves[i];
      if (v.state === 'armed') {
        v.timer -= safeDt;
        if (v.timer <= 0) {
          v.state = 'erupting';
          v.geyserMesh.visible = true;
          this.bus.emit('combat:sabotageTrap', {
            position: { ...v.position },
            valveId: v.id,
            state: 'erupting',
          });
          this.bus.emit('feel:shake', { trauma: 0.32 });
        }
      } else if (v.state === 'erupting') {
        const pulse = 0.85 + Math.sin(elapsed * 16 + i * 2) * 0.18;
        v.geyserMesh.scale.set(pulse, 1, pulse);
        v.geyserMesh.rotation.y = elapsed * 3.5;
      }
    }

    // Suppress unused rng lint while keeping deterministic jitter available
    void this.rng;
  }

  /** Helper to create Phase-appropriate Titan waves using deterministic seeded RNG. */
  spawnTitansForPhase(
    phase: 2 | 3 | 4,
    rng: SeededRng,
  ): TitanEntity[] {
    const spawned: TitanEntity[] = [];
    if (phase === 2) {
      const spots = [
        { x: -16, z: -20, h: 7.4, name: 'TIMBER TARGET I' },
        { x: 16, z: -20, h: 7.4, name: 'TIMBER TARGET II' },
        { x: -24, z: -42, h: 8.2, name: 'TIMBER TARGET III' },
        { x: 24, z: -42, h: 8.2, name: 'TIMBER TARGET IV' },
      ];
      for (let i = 0; i < spots.length; i++) {
        spawned.push(
          new TitanEntity(
            {
              id: `dummy_${i}`,
              archetype: 'timber_dummy',
              position: { x: spots[i].x, y: 0, z: spots[i].z },
              height: spots[i].h,
              patrolRadius: 0,
              name: spots[i].name,
            },
            this.assets,
            this.bus,
            rng.fork(`dummy_${i}`),
          ),
        );
      }
    } else if (phase === 3) {
      spawned.push(
        new TitanEntity(
          {
            id: 'ahil_rival',
            archetype: 'ahil_rival',
            position: { x: 0, y: 0, z: -34 },
            height: 1.85,
            patrolRadius: 18,
            name: 'CORPORAL AHIL',
          },
          this.assets,
          this.bus,
          rng.fork('ahil_rival'),
        ),
      );
    } else if (phase === 4) {
      const runners = [
        { x: -24, z: -56, h: 7.5 },
        { x: 24, z: -56, h: 7.8 },
        { x: -12, z: -64, h: 8.1 },
        { x: 12, z: -64, h: 8.0 },
      ];
      for (let i = 0; i < runners.length; i++) {
        spawned.push(
          new TitanEntity(
            {
              id: `breach_runner_${i}`,
              archetype: 'titan_runner',
              position: { x: runners[i].x, y: 0, z: runners[i].z },
              height: runners[i].h,
              patrolRadius: 22,
            },
            this.assets,
            this.bus,
            rng.fork(`breach_runner_${i}`),
          ),
        );
      }
      spawned.push(
        new TitanEntity(
          {
            id: 'breach_colossus',
            archetype: 'titan_colossus',
            position: { x: 0, y: 0, z: -70 },
            height: 15.0,
            patrolRadius: 20,
            name: 'ASHEN BREACH COLOSSUS',
          },
          this.assets,
          this.bus,
          rng.fork('breach_colossus'),
        ),
      );
    }
    return spawned;
  }

  getMilestoneForPhase(phase: GarrisonPhase): Scene3MilestoneId | null {
    switch (phase) {
      case 2:
        return 'garrison_rings_cleared';
      case 3:
        return 'garrison_dummies_cleared';
      case 4:
        return 'garrison_ahil_repelled';
      case 5:
        return 'garrison_breach_victory';
      default:
        return null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.railwayCannon?.dispose();
    this.railwayCannon = null;
    this.ahilCatwalkActor?.dispose();
    this.ahilCatwalkActor = null;
    this.yardModel?.dispose();
    this.yardModel = null;
    this.trainModel?.dispose();
    this.trainModel = null;
    this.ruinsBackdrop?.dispose();
    this.ruinsBackdrop = null;
    this.disposables.disposeAll();
    this.namedObjects.clear();
    if (this.opaqueGroup.parent) this.opaqueGroup.parent.remove(this.opaqueGroup);
    if (this.vfxGroup.parent) this.vfxGroup.parent.remove(this.vfxGroup);
    this.opaqueGroup.clear();
    this.vfxGroup.clear();
  }
}
