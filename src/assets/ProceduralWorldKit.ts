import * as THREE from 'three';
import type { AABB, Vec3 } from '../game/types';
import type { MaterialLibrary } from './MaterialLibrary';

export interface WorldPropResult {
  group: THREE.Group;
  collider?: AABB;
  anchors?: Vec3[];
}

/**
 * Reusable dark-industrial architectural & gameplay prop builders backed by MaterialLibrary.
 * Provides crisp silhouettes, consistent metrics, grapple anchors, and clean AABB proxies
 * for scenes, training drills, and fallback world dressing.
 */
export class ProceduralWorldKit {
  private readonly materials: MaterialLibrary;

  constructor(materials: MaterialLibrary) {
    this.materials = materials;
  }

  /** Hanging riveted brass & glass cage lantern (Scene 1A farmhouse & Scene 2 troop car). */
  createHangingLantern(name = 'BrassLantern'): THREE.Group {
    const group = new THREE.Group();
    group.name = name;

    const brass = this.materials.getMaterial('rivetedBrass');
    const steel = this.materials.getMaterial('armoredSteel');
    const flame = this.materials.getMaterial('lanternFlameEmissive');
    const glass = this.materials.getMaterial('lanternGlass');

    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.55, 6), steel);
    chain.position.y = 0.275;
    group.add(chain);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.14, 8), brass);
    cap.position.y = -0.02;
    cap.castShadow = true;
    group.add(cap);

    const globe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 8), glass);
    globe.position.y = -0.20;
    group.add(globe);

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), flame);
    core.position.y = -0.21;
    group.add(core);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.06, 8), brass);
    base.position.y = -0.35;
    base.castShadow = true;
    group.add(base);

    // 4 protective cage ribs around the glass globe
    const ribGeo = new THREE.BoxGeometry(0.016, 0.28, 0.016);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const rib = new THREE.Mesh(ribGeo, steel);
      rib.position.set(Math.cos(a) * 0.135, -0.20, Math.sin(a) * 0.135);
      group.add(rib);
    }

    return group;
  }

  /** Elevated aerial flight course gate ring (Scene 3 Gas Rig Flight Tutorial & Training Yard). */
  createFlightRing(radius = 3.6, name = 'FlightRing'): THREE.Group {
    const group = new THREE.Group();
    group.name = name;

    const outer = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.18, 10, 28),
      this.materials.getMaterial('rivetedBrass'),
    );
    outer.castShadow = true;
    group.add(outer);

    const innerGlow = new THREE.Mesh(
      new THREE.TorusGeometry(radius - 0.22, 0.08, 8, 28),
      this.materials.getMaterial('flightRingEmissive'),
    );
    innerGlow.name = 'RingGlow';
    group.add(innerGlow);

    // 4 riveted directional brackets
    const bracketGeo = new THREE.BoxGeometry(0.32, 0.65, 0.34);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const b = new THREE.Mesh(bracketGeo, this.materials.getMaterial('armoredSteel'));
      b.position.set(Math.cos(a) * (radius + 0.12), Math.sin(a) * (radius + 0.12), 0);
      b.rotation.z = a;
      group.add(b);
    }

    return group;
  }

  /** Pressurized gas & blade refill depot with twin brass tanks and valve wheel. */
  createSupplyStation(position: Vec3, name = 'GasRefillStation'): WorldPropResult {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(position.x, position.y, position.z);

    const stone = this.materials.getMaterial('garrisonStone');
    const steel = this.materials.getMaterial('armoredSteel');
    const brass = this.materials.getMaterial('supplyBrass');
    const wood = this.materials.getMaterial('darkTimber');

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.35, 2.2), stone);
    plinth.position.y = 0.175;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    group.add(plinth);

    for (const side of [-0.65, 0.65]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 2.2, 14), brass);
      tank.position.set(side, 1.45, -0.2);
      tank.castShadow = true;
      tank.receiveShadow = true;
      group.add(tank);

      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), steel);
      dome.position.set(side, 2.55, -0.2);
      group.add(dome);
    }

    const bladeRack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.15, 0.55), wood);
    bladeRack.position.set(0, 0.92, 0.55);
    bladeRack.castShadow = true;
    group.add(bladeRack);

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.28, 8),
      this.materials.getMaterial('lanternFlameEmissive'),
    );
    beacon.position.set(0, 2.95, -0.2);
    group.add(beacon);

    const collider: AABB = {
      minX: position.x - 1.7,
      maxX: position.x + 1.7,
      minY: position.y,
      maxY: position.y + 2.8,
      minZ: position.z - 1.1,
      maxZ: position.z + 1.1,
      isGrappleable: true,
      tag: 'supply_station',
    };

    return { group, collider };
  }

  /** Fortified stone-and-timber grapple tower with brass crossbeams & wall-kickable faces. */
  createGrappleTower(
    position: Vec3,
    height = 22,
    footprint = 5.4,
    name = 'GrappleTower',
  ): WorldPropResult {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(position.x, position.y, position.z);

    const stone = this.materials.getMaterial('garrisonStone');
    const timber = this.materials.getMaterial('darkTimber');
    const steel = this.materials.getMaterial('armoredSteel');
    const brass = this.materials.getMaterial('rivetedBrass');

    const baseH = height * 0.45;
    const base = new THREE.Mesh(new THREE.BoxGeometry(footprint, baseH, footprint), stone);
    base.position.y = baseH * 0.5;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const upperW = footprint * 0.82;
    const upperH = height - baseH;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(upperW, upperH, upperW), timber);
    upper.position.y = baseH + upperH * 0.5;
    upper.castShadow = true;
    upper.receiveShadow = true;
    group.add(upper);

    // Roof battlement & overhanging grapple beam crossbars
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(footprint * 1.06, 0.45, footprint * 1.06),
      steel,
    );
    deck.position.y = height;
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    const crossBarX = new THREE.Mesh(new THREE.BoxGeometry(footprint * 1.55, 0.36, 0.36), brass);
    crossBarX.position.y = height - 1.2;
    crossBarX.castShadow = true;
    group.add(crossBarX);

    const crossBarZ = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, footprint * 1.55), brass);
    crossBarZ.position.y = height - 1.2;
    crossBarZ.castShadow = true;
    group.add(crossBarZ);

    const half = footprint * 0.5;
    const collider: AABB = {
      minX: position.x - half,
      maxX: position.x + half,
      minY: position.y,
      maxY: position.y + height + 0.25,
      minZ: position.z - half,
      maxZ: position.z + half,
      isClimbable: true,
      isGrappleable: true,
      tag: 'grapple_tower',
    };

    const anchorY = position.y + height - 1.2;
    const arm = footprint * 0.72;
    const anchors: Vec3[] = [
      { x: position.x - arm, y: anchorY, z: position.z },
      { x: position.x + arm, y: anchorY, z: position.z },
      { x: position.x, y: anchorY, z: position.z - arm },
      { x: position.x, y: anchorY, z: position.z + arm },
    ];

    return { group, collider, anchors };
  }

  /** Stratified volcanic basalt rock spire for canyon perimeter framing & grapple ledges. */
  createBasaltSpire(
    position: Vec3,
    radius = 6,
    height = 26,
    name = 'BasaltSpire',
  ): WorldPropResult {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(position.x, position.y, position.z);

    const rock = this.materials.getMaterial('canyonRock');
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.55, radius, height, 7), rock);
    shaft.position.y = height * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);

    const crag = new THREE.Mesh(
      new THREE.DodecahedronGeometry(radius * 0.65, 0),
      rock,
    );
    crag.position.set(radius * 0.28, height * 0.72, -radius * 0.15);
    crag.scale.set(0.9, 1.35, 0.85);
    crag.castShadow = true;
    group.add(crag);

    const collider: AABB = {
      minX: position.x - radius * 0.82,
      maxX: position.x + radius * 0.82,
      minY: position.y,
      maxY: position.y + height,
      minZ: position.z - radius * 0.82,
      maxZ: position.z + radius * 0.82,
      isClimbable: true,
      isGrappleable: true,
      tag: 'basalt_spire',
    };

    const anchors: Vec3[] = [
      { x: position.x, y: position.y + height * 0.78, z: position.z },
    ];

    return { group, collider, anchors };
  }

  /** Rigged wooden Titan target dummy with painted nape target board (Scene 3.2 & Training Yard). */
  createTimberTargetDummy(position: Vec3, height = 7.6, name = 'TimberDummy'): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(position.x, position.y, position.z);

    const s = height / 7.6;
    const wood = this.materials.getMaterial('farmhouseWood');
    const dark = this.materials.getMaterial('darkTimber');
    const steel = this.materials.getMaterial('armoredSteel');
    const nape = this.materials.getMaterial('napeCoreEmissive');

    const base = new THREE.Mesh(new THREE.BoxGeometry(2.6 * s, 0.4 * s, 2.6 * s), dark);
    base.position.y = 0.2 * s;
    base.receiveShadow = true;
    group.add(base);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.32 * s, 0.42 * s, 6.4 * s, 8), dark);
    post.position.y = 3.4 * s;
    post.castShadow = true;
    group.add(post);

    const torsoBoard = new THREE.Mesh(new THREE.BoxGeometry(2.2 * s, 2.5 * s, 0.65 * s), wood);
    torsoBoard.position.y = 5.0 * s;
    torsoBoard.castShadow = true;
    torsoBoard.receiveShadow = true;
    group.add(torsoBoard);

    const armBeam = new THREE.Mesh(new THREE.BoxGeometry(4.4 * s, 0.36 * s, 0.36 * s), steel);
    armBeam.position.y = 5.6 * s;
    armBeam.castShadow = true;
    group.add(armBeam);

    const headBlock = new THREE.Mesh(new THREE.BoxGeometry(1.1 * s, 1.25 * s, 0.95 * s), wood);
    headBlock.position.y = 6.95 * s;
    headBlock.castShadow = true;
    group.add(headBlock);

    const napePlate = new THREE.Mesh(new THREE.BoxGeometry(0.75 * s, 0.65 * s, 0.24 * s), nape);
    napePlate.name = 'NapeWeakSpot';
    napePlate.position.set(0, 6.25 * s, -0.48 * s);
    group.add(napePlate);

    const socketNape = new THREE.Object3D();
    socketNape.name = 'Socket_Nape';
    socketNape.position.set(0, 6.25 * s, -0.62 * s);
    group.add(socketNape);

    return group;
  }

  /** Steel rail tracks & wooden ties section along the X axis. */
  createRailwayTrackSegment(length = 48, name = 'RailwayTrack'): THREE.Group {
    const group = new THREE.Group();
    group.name = name;

    const steel = this.materials.getMaterial('armoredSteel');
    const wood = this.materials.getMaterial('darkTimber');

    const railGeo = new THREE.BoxGeometry(length, 0.18, 0.14);
    for (const zOff of [-1.15, 1.15]) {
      const rail = new THREE.Mesh(railGeo, steel);
      rail.position.set(0, 0.22, zOff);
      rail.castShadow = true;
      rail.receiveShadow = true;
      group.add(rail);
    }

    const tieCount = Math.max(4, Math.floor(length / 1.1));
    const tieGeo = new THREE.BoxGeometry(0.28, 0.14, 3.2);
    const ties = new THREE.InstancedMesh(tieGeo, wood, tieCount);
    ties.castShadow = false;
    ties.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tieCount; i++) {
      const x = -length * 0.5 + (i + 0.5) * (length / tieCount);
      dummy.position.set(x, 0.07, 0);
      dummy.updateMatrix();
      ties.setMatrixAt(i, dummy.matrix);
    }
    ties.instanceMatrix.needsUpdate = true;
    group.add(ties);

    return group;
  }
}
