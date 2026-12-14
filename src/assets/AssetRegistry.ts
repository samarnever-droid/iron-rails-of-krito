import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { disposeObject3D } from '../core/DisposableRegistry';
import { enhanceCharacterHierarchy } from '../shaders/CharacterMaterialEnhancer';
import { enhanceIndustrialHierarchy } from '../shaders/IndustrialMetalEnhancer';
import { MaterialLibrary } from './MaterialLibrary';

export type ModelAssetId =
  | 'kreepa'
  | 'gas_rig'
  | 'ahil'
  | 'general'
  | 'soldier'
  | 'dad'
  | 'mom'
  | 'titan_runner'
  | 'titan_colossus'
  | 'farmhouse_interior'
  | 'wooden_almirah'
  | 'dining_feast_props'
  | 'armored_train'
  | 'canyon_ruins'
  | 'garrison_training_yard';

export interface LoadedModelInstance {
  id: ModelAssetId;
  root: THREE.Group;
  animations: THREE.AnimationClip[];
  sockets: Map<string, THREE.Object3D>;
  nodes: Map<string, THREE.Object3D>;
  isFallback: boolean;
  /** Disposes cloned meshes/materials owned by this instance (safe against shared template buffers). */
  dispose: () => void;
}

interface CachedTemplate {
  id: ModelAssetId;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  isFallback: boolean;
}

export interface AssetRegistryOptions {
  materials?: MaterialLibrary;
  maxAnisotropy?: number;
  baseUrl?: string;
}

function addSocket(parent: THREE.Object3D, name: string, x: number, y: number, z: number): THREE.Object3D {
  const s = new THREE.Object3D();
  s.name = name;
  s.position.set(x, y, z);
  parent.add(s);
  return s;
}

function buildHumanoidFallback(
  id: ModelAssetId,
  height: number,
  torsoColor: string,
  accentColor: string,
  materials: MaterialLibrary,
): THREE.Group {
  const scale = height / 1.72;
  const root = new THREE.Group();
  root.name = 'Root';

  const bodyMat = new THREE.MeshStandardMaterial({
    color: torsoColor,
    roughness: 0.78,
    metalness: 0.08,
    envMapIntensity: 0.65,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: '#d8b094',
    roughness: 0.68,
    metalness: 0.02,
    envMapIntensity: 0.45,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.55,
    metalness: 0.25,
    envMapIntensity: 0.75,
  });

  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.set(0, 0.92 * scale, 0);
  root.add(hips);

  const torso = new THREE.Group();
  torso.name = 'Torso';
  torso.position.set(0, 0.22 * scale, 0);
  hips.add(torso);

  const chestMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18 * scale, 0.14 * scale, 0.52 * scale, 10),
    bodyMat,
  );
  chestMesh.position.y = 0.12 * scale;
  chestMesh.castShadow = true;
  chestMesh.receiveShadow = true;
  torso.add(chestMesh);

  const shoulderCape = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24 * scale, 0.2 * scale, 0.14 * scale, 10),
    accentMat,
  );
  shoulderCape.position.y = 0.34 * scale;
  shoulderCape.castShadow = true;
  torso.add(shoulderCape);

  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 0.48 * scale, 0);
  torso.add(head);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.125 * scale, 14, 12), skinMat);
  headMesh.position.y = 0.08 * scale;
  headMesh.castShadow = true;
  head.add(headMesh);

  const hairMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.135 * scale, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
    materials.getMaterial('groundContact'),
  );
  hairMesh.position.set(0, 0.10 * scale, -0.015 * scale);
  hairMesh.name = 'HairBack';
  head.add(hairMesh);

  // Arms & hands with sockets
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const arm = new THREE.Group();
    arm.name = `Arm${side}`;
    arm.position.set(sign * 0.23 * scale, 0.33 * scale, 0);
    torso.add(arm);

    const upper = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.055 * scale, 0.22 * scale, 6, 8),
      bodyMat,
    );
    upper.position.y = -0.14 * scale;
    upper.castShadow = true;
    arm.add(upper);

    const forearm = new THREE.Group();
    forearm.name = `Forearm${side}`;
    forearm.position.set(0, -0.28 * scale, 0);
    arm.add(forearm);

    const lower = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.045 * scale, 0.22 * scale, 6, 8),
      accentMat,
    );
    lower.position.y = -0.12 * scale;
    lower.castShadow = true;
    forearm.add(lower);

    const hand = new THREE.Group();
    hand.name = `Hand${side}`;
    hand.position.set(0, -0.25 * scale, 0.03 * scale);
    forearm.add(hand);

    addSocket(hand, `Socket_Hand${side}`, 0, 0, 0.05 * scale);
  }

  // Legs planted cleanly at Y = 0
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const leg = new THREE.Group();
    leg.name = `Leg${side}`;
    leg.position.set(sign * 0.1 * scale, 0, 0);
    hips.add(leg);

    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.068 * scale, 0.34 * scale, 6, 8),
      bodyMat,
    );
    thigh.position.y = -0.22 * scale;
    thigh.castShadow = true;
    leg.add(thigh);

    const shin = new THREE.Group();
    shin.name = `Shin${side}`;
    shin.position.set(0, -0.45 * scale, 0);
    leg.add(shin);

    const boot = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.056 * scale, 0.36 * scale, 6, 8),
      materials.getMaterial('leatherHarness'),
    );
    boot.position.y = -0.22 * scale;
    boot.castShadow = true;
    shin.add(boot);
  }

  // Character-specific required sockets & signature props
  if (id === 'kreepa') {
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15 * scale, 0.27 * scale, 0.44 * scale, 12),
      materials.getMaterial('frontierCloth'),
    );
    skirt.name = 'Skirt';
    skirt.position.y = -0.18 * scale;
    skirt.castShadow = true;
    hips.add(skirt);
    addSocket(hips, 'Socket_SkirtFold', -0.14 * scale, -0.14 * scale, 0.12 * scale);
    addSocket(hips, 'Socket_HipRig', 0, 0.04 * scale, -0.14 * scale);
  } else if (id === 'ahil') {
    const rifle = new THREE.Mesh(
      new THREE.BoxGeometry(0.05 * scale, 0.09 * scale, 1.05 * scale),
      materials.getMaterial('armoredSteel'),
    );
    rifle.name = 'RifleMesh';
    rifle.position.set(-0.22 * scale, 0.05 * scale, 0.36 * scale);
    torso.add(rifle);
    addSocket(rifle, 'Socket_Muzzle', 0, 0.02 * scale, 0.56 * scale);
  } else if (id === 'soldier') {
    const chains = new THREE.Mesh(
      new THREE.TorusGeometry(0.11 * scale, 0.02 * scale, 6, 12),
      materials.getMaterial('ironChains'),
    );
    chains.name = 'IronChains';
    chains.position.set(0.26 * scale, -0.1 * scale, 0.22 * scale);
    torso.add(chains);
    addSocket(torso, 'Socket_ChestHit', 0, 0.15 * scale, 0.18 * scale);
  }

  addSocket(torso, 'Socket_Back', 0, 0.2 * scale, -0.18 * scale);
  return root;
}

function buildTitanFallback(isColossus: boolean, materials: MaterialLibrary): THREE.Group {
  const height = isColossus ? 15.0 : 7.5;
  const s = height / 7.5;
  const root = new THREE.Group();
  root.name = 'Root';

  const hideMat = materials.getMaterial('monsterHide');
  const armorMat = materials.getMaterial('titanArmor');
  const napeMat = materials.getMaterial('napeCoreEmissive');

  const hips = new THREE.Group();
  hips.name = 'Hips';
  hips.position.set(0, 3.6 * s, 0);
  root.add(hips);

  const spine = new THREE.Group();
  spine.name = 'Spine';
  spine.position.set(0, 0.9 * s, 0);
  hips.add(spine);

  const chest = new THREE.Group();
  chest.name = 'Chest';
  chest.position.set(0, 1.15 * s, 0.2 * s);
  spine.add(chest);

  const torsoMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15 * s, 0.72 * s, 2.4 * s, 12),
    hideMat,
  );
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  chest.add(torsoMesh);

  if (isColossus) {
    const armorPlates = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1.38 * s, 0),
      armorMat,
    );
    armorPlates.name = 'NapeArmorPlates';
    armorPlates.position.set(0, 0.75 * s, -0.65 * s);
    armorPlates.scale.set(1.1, 0.85, 0.55);
    armorPlates.castShadow = true;
    chest.add(armorPlates);
    for (let i = 0; i < 4; i++) {
      addSocket(chest, `Socket_SteamVent_${i}`, (i % 2 === 0 ? -1 : 1) * 0.9 * s, 0.8 * s, -0.7 * s);
    }
  }

  const neck = new THREE.Group();
  neck.name = 'Neck';
  neck.position.set(0, 1.35 * s, 0.15 * s);
  chest.add(neck);

  const napeCore = new THREE.Mesh(new THREE.BoxGeometry(0.68 * s, 0.72 * s, 0.42 * s), napeMat);
  napeCore.name = isColossus ? 'NapeCore' : 'NapeWeakSpot';
  napeCore.position.set(0, 0.08 * s, -0.58 * s);
  neck.add(napeCore);
  addSocket(neck, 'Socket_Nape', 0, 0.12 * s, -0.74 * s);

  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 0.45 * s, 0.25 * s);
  neck.add(head);

  const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62 * s, 1), isColossus ? armorMat : hideMat);
  skull.castShadow = true;
  head.add(skull);

  const jaw = new THREE.Group();
  jaw.name = 'Jaw';
  jaw.position.set(0, -0.35 * s, 0.25 * s);
  head.add(jaw);
  addSocket(head, 'Socket_Mouth', 0, -0.2 * s, 0.58 * s);

  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const arm = new THREE.Group();
    arm.name = `Arm${side}`;
    arm.position.set(sign * 1.35 * s, 0.85 * s, 0.1 * s);
    chest.add(arm);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.32 * s, 1.45 * s, 6, 8), hideMat);
    upper.position.y = -0.85 * s;
    upper.castShadow = true;
    arm.add(upper);

    const forearm = new THREE.Group();
    forearm.name = `Forearm${side}`;
    forearm.position.set(0, -1.7 * s, 0.12 * s);
    arm.add(forearm);

    const lower = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.28 * s, 1.55 * s, 6, 8),
      isColossus ? armorMat : hideMat,
    );
    lower.position.y = -0.85 * s;
    lower.castShadow = true;
    forearm.add(lower);

    const leg = new THREE.Group();
    leg.name = `Leg${side}`;
    leg.position.set(sign * 0.62 * s, 0, 0);
    hips.add(leg);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.38 * s, 1.4 * s, 6, 8), hideMat);
    thigh.position.y = -0.9 * s;
    thigh.castShadow = true;
    leg.add(thigh);

    const shin = new THREE.Group();
    shin.name = `Shin${side}`;
    shin.position.set(0, -1.8 * s, 0);
    leg.add(shin);

    const calf = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.34 * s, 1.45 * s, 6, 8),
      isColossus ? armorMat : hideMat,
    );
    calf.position.y = -0.9 * s;
    calf.castShadow = true;
    shin.add(calf);
  }

  return root;
}

function buildFallbackModel(id: ModelAssetId, materials: MaterialLibrary): THREE.Group {
  switch (id) {
    case 'kreepa':
      return buildHumanoidFallback(id, 1.58, '#4a3d34', '#2e4054', materials);
    case 'ahil':
      return buildHumanoidFallback(id, 1.80, '#2e362f', '#52493b', materials);
    case 'general':
      return buildHumanoidFallback(id, 1.92, '#222b38', '#c49652', materials);
    case 'soldier':
      return buildHumanoidFallback(id, 1.78, '#3b4248', '#525c64', materials);
    case 'dad':
      return buildHumanoidFallback(id, 1.82, '#6e3b2e', '#d6c4a8', materials);
    case 'mom':
      return buildHumanoidFallback(id, 1.66, '#5c3c28', '#d49a4c', materials);
    case 'titan_runner':
      return buildTitanFallback(false, materials);
    case 'titan_colossus':
      return buildTitanFallback(true, materials);
    case 'gas_rig': {
      const root = new THREE.Group();
      root.name = 'GasRigRoot';
      const steel = materials.getMaterial('armoredSteel');
      const brass = materials.getMaterial('rivetedBrass');
      for (const side of ['L', 'R'] as const) {
        const sign = side === 'L' ? 1 : -1;
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.42, 10), steel);
        cyl.name = `Cylinder${side}`;
        cyl.rotation.x = Math.PI * 0.42;
        cyl.position.set(sign * 0.24, 0, -0.08);
        cyl.castShadow = true;
        root.add(cyl);
        addSocket(root, `Socket_Hook${side}`, sign * 0.24, 0.02, 0.14);
      }
      const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.18, 10), brass);
      nozzle.name = 'NozzleMain';
      nozzle.rotation.x = -Math.PI * 0.5;
      nozzle.position.set(0, -0.02, -0.22);
      root.add(nozzle);
      addSocket(root, 'Socket_Jet', 0, -0.02, -0.32);
      return root;
    }
    case 'wooden_almirah': {
      const root = new THREE.Group();
      root.name = 'AlmirahBody';
      const wood = materials.getMaterial('farmhouseWood');
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.55, 1.05), wood);
      body.position.set(0, 1.275, 0.525);
      body.castShadow = true;
      body.receiveShadow = true;
      root.add(body);
      const crown = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.18, 1.16), materials.getMaterial('darkTimber'));
      crown.name = 'CarvedCrown';
      crown.position.set(0, 2.58, 0.525);
      root.add(crown);
      addSocket(root, 'ShelterCavityMarker', 0, 0.75, 0.9);
      return root;
    }
    case 'armored_train': {
      const root = new THREE.Group();
      root.name = 'TrainRoot';
      const steel = materials.getMaterial('armoredSteel');
      const brass = materials.getMaterial('rivetedBrass');
      const loco = new THREE.Mesh(new THREE.BoxGeometry(14, 4.2, 4.1), steel);
      loco.name = 'Locomotive';
      loco.position.set(-14, 2.5, 0);
      loco.castShadow = true;
      loco.receiveShadow = true;
      root.add(loco);
      addSocket(loco, 'Socket_Steam', -4.5, 2.8, 0);

      const cannonCar = new THREE.Group();
      cannonCar.name = 'CannonCar';
      cannonCar.position.set(0, 1.6, 0);
      root.add(cannonCar);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(13, 1.2, 4.2), steel);
      deck.castShadow = true;
      deck.receiveShadow = true;
      cannonCar.add(deck);

      const turretBase = new THREE.Group();
      turretBase.name = 'CannonTurretBase';
      turretBase.position.set(0, 1.0, 0);
      cannonCar.add(turretBase);

      const hood = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 3.4), steel);
      hood.name = 'CannonShieldHood';
      hood.position.set(0, 1.0, 0);
      hood.castShadow = true;
      turretBase.add(hood);

      const barrel = new THREE.Group();
      barrel.name = 'CannonBarrelAssembly';
      barrel.position.set(0, 1.25, 1.4);
      turretBase.add(barrel);

      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 6.2, 12), brass);
      tube.rotation.x = Math.PI * 0.5;
      tube.position.set(0, 0, 3.1);
      tube.castShadow = true;
      barrel.add(tube);
      addSocket(barrel, 'Socket_CannonMuzzle', 0, 0, 6.25);

      const troopCar = new THREE.Group();
      troopCar.name = 'TroopCarInterior';
      troopCar.position.set(14, 2.4, 0);
      root.add(troopCar);

      const carFloor = new THREE.Mesh(new THREE.BoxGeometry(13, 0.3, 4.0), steel);
      carFloor.position.set(0, -1.6, 0);
      carFloor.receiveShadow = true;
      troopCar.add(carFloor);

      const door = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 1.8), steel);
      door.name = 'TroopSlidingDoor';
      door.position.set(6.4, 0, 0);
      troopCar.add(door);

      const lantern = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.16, 0.36, 8),
        materials.getMaterial('lanternFlameEmissive'),
      );
      lantern.name = 'OverheadCageLantern';
      lantern.position.set(0, 1.2, 0);
      troopCar.add(lantern);
      return root;
    }
    case 'dining_feast_props': {
      const root = new THREE.Group();
      root.name = 'DiningFeastProps';
      const table = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 0.78, 1.3),
        materials.getMaterial('farmhouseWood'),
      );
      table.name = 'DiningTable';
      table.position.set(0, 0.39, 0);
      table.castShadow = true;
      table.receiveShadow = true;
      root.add(table);

      const lantern = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.15, 0.34, 8),
        materials.getMaterial('lanternFlameEmissive'),
      );
      lantern.name = 'BrassLantern';
      lantern.position.set(0, 0.96, 0);
      root.add(lantern);

      const knife = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.015, 0.28),
        materials.getMaterial('temperedBladeSteel'),
      );
      knife.name = 'SteelKnife';
      knife.position.set(0.45, 0.80, 0.36);
      root.add(knife);
      return root;
    }
    default: {
      // Environment fallback shell so Scene classes can layer ProceduralWorldKit cleanly
      const root = new THREE.Group();
      root.name = `Fallback_${id}`;
      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(id === 'farmhouse_interior' ? 12 : 90, 0.4, id === 'farmhouse_interior' ? 34 : 90),
        materials.getMaterial(
          id === 'farmhouse_interior'
            ? 'farmhouseWood'
            : id === 'canyon_ruins'
              ? 'ashRubble'
              : 'garrisonStone',
        ),
      );
      floor.position.y = -0.2;
      floor.receiveShadow = true;
      root.add(floor);
      return root;
    }
  }
}

const CHARACTER_MODEL_IDS = new Set<ModelAssetId>([
  'kreepa',
  'ahil',
  'general',
  'soldier',
  'dad',
  'mom',
  'titan_runner',
  'titan_colossus',
]);

function applyUnrealShadersForModel(root: THREE.Object3D, id: ModelAssetId): void {
  if (CHARACTER_MODEL_IDS.has(id)) {
    enhanceCharacterHierarchy(root);
    // Also polish metallic buckles, rifles, blades, and iron chains on character rigs
    enhanceIndustrialHierarchy(root, { detailStrength: 0.85, wetness: 0.7 });
  } else {
    enhanceIndustrialHierarchy(root, {
      detailStrength: 1.0,
      wetness: id === 'armored_train' || id === 'canyon_ruins' ? 1.05 : 0.75,
      bounceColor: id === 'farmhouse_interior' || id === 'dining_feast_props' ? '#e8964c' : '#8ea8c4',
      bounceStrength: 0.9,
    });
  }
}

/**
 * Cleans imported GLB meshes per ARCHITECTURE.md Section 5.1 & debug-playbook.md:
 * - Disables spurious black COLOR_0 vertexColors attributes
 * - Configures shadows & environment reflectance
 * - Sets texture anisotropy
 * - Injects Unreal-grade SSS/cloth/hair/eye & anisotropic brass/wet-iron/stone shaders
 */
function sanitizeImportedModel(root: THREE.Object3D, maxAnisotropy: number, id?: ModelAssetId): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;

    const hasVertexColor = Boolean(obj.geometry?.attributes?.color);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];

    for (let i = 0; i < mats.length; i++) {
      const mat = mats[i];
      if (!mat) continue;
      if (hasVertexColor && 'vertexColors' in mat) {
        (mat as THREE.MeshStandardMaterial).vertexColors = false;
        mat.needsUpdate = true;
      }
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (mat.envMapIntensity === undefined || mat.envMapIntensity < 0.4) {
          mat.envMapIntensity = 0.85;
        }
        if (mat.map) {
          mat.map.colorSpace = THREE.SRGBColorSpace;
          mat.map.anisotropy = maxAnisotropy;
        }
      }
    }
  });

  if (id) {
    applyUnrealShadersForModel(root, id);
  }
}

function indexNodesAndSockets(root: THREE.Object3D): {
  nodes: Map<string, THREE.Object3D>;
  sockets: Map<string, THREE.Object3D>;
} {
  const nodes = new Map<string, THREE.Object3D>();
  const sockets = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    if (!obj.name) return;
    nodes.set(obj.name, obj);
    if (obj.name.startsWith('Socket_') || obj.name.endsWith('Marker')) {
      sockets.set(obj.name, obj);
    }
  });
  return { nodes, sockets };
}

/**
 * Centralized GLB/Draco model & texture asset registry.
 * - Uses Three.js bundled local Draco decoder (`public/draco/`) — ZERO external CDN dependency!
 * - Deduplicates concurrent loads, caches master templates, clones via SkeletonUtils.clone()
 * - Never throws on missing/corrupt GLBs: automatically returns stylized articulated fallback proxies
 * - Tracks `loadedGlbs` for `__THREE_GAME_DIAGNOSTICS__` and disposes cleanly
 */
export class AssetRegistry {
  readonly materials: MaterialLibrary;
  private readonly gltfLoader: GLTFLoader;
  private readonly dracoLoader: DRACOLoader;
  private readonly textureLoader: THREE.TextureLoader;
  private readonly baseUrl: string;
  private readonly maxAnisotropy: number;

  private readonly templateCache = new Map<ModelAssetId, CachedTemplate>();
  private readonly inflightModels = new Map<ModelAssetId, Promise<CachedTemplate>>();
  private readonly textureCache = new Map<string, THREE.Texture>();
  private readonly loadedGlbIds = new Set<string>();
  private disposed = false;

  constructor(options: AssetRegistryOptions = {}) {
    this.maxAnisotropy = Math.max(1, Math.min(8, options.maxAnisotropy ?? 4));
    this.baseUrl = options.baseUrl ?? import.meta.env?.BASE_URL ?? './';
    this.materials = options.materials ?? new MaterialLibrary(this.maxAnisotropy);

    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(`${this.baseUrl}draco/`);
    if (typeof window !== 'undefined') {
      this.dracoLoader.preload();
    }

    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);

    this.textureLoader = new THREE.TextureLoader();
  }

  getModelUrl(id: ModelAssetId): string {
    return `${this.baseUrl}models/${id}.glb`;
  }

  getArtUrl(filename: string): string {
    return `${this.baseUrl}art/${filename}`;
  }

  getLoadedGlbNames(): string[] {
    return Array.from(this.loadedGlbIds).sort();
  }

  /**
   * Loads and caches a GLB template by ModelAssetId (never rejects; falls back cleanly).
   */
  private async loadTemplate(id: ModelAssetId): Promise<CachedTemplate> {
    const cached = this.templateCache.get(id);
    if (cached) return cached;

    const inflight = this.inflightModels.get(id);
    if (inflight) return inflight;

    const url = this.getModelUrl(id);
    const promise = new Promise<CachedTemplate>((resolve) => {
      this.gltfLoader.load(
        url,
        (gltf: GLTF) => {
          if (this.disposed) {
            disposeObject3D(gltf.scene, { textures: true });
            resolve({ id, scene: new THREE.Group(), animations: [], isFallback: true });
            return;
          }
          const group = new THREE.Group();
          group.name = `Model_${id}`;
          sanitizeImportedModel(gltf.scene, this.maxAnisotropy, id);
          group.add(gltf.scene);

          const template: CachedTemplate = {
            id,
            scene: group,
            animations: gltf.animations ?? [],
            isFallback: false,
          };
          this.templateCache.set(id, template);
          this.loadedGlbIds.add(`${id}.glb`);
          this.inflightModels.delete(id);
          resolve(template);
        },
        undefined,
        () => {
          const fallbackGroup = buildFallbackModel(id, this.materials);
          applyUnrealShadersForModel(fallbackGroup, id);
          const template: CachedTemplate = {
            id,
            scene: fallbackGroup,
            animations: [],
            isFallback: true,
          };
          this.templateCache.set(id, template);
          this.inflightModels.delete(id);
          resolve(template);
        },
      );
    });

    this.inflightModels.set(id, promise);
    return promise;
  }

  /**
   * Instantiates an independent clone of the requested GLB (or stylized proxy fallback).
   * Clones materials per instance when `cloneMaterials` is true so per-entity dissolve/flash never bleeds.
   */
  async loadModel(
    id: ModelAssetId,
    options: { cloneMaterials?: boolean } = {},
  ): Promise<LoadedModelInstance> {
    const template = await this.loadTemplate(id);
    return this.instantiateFromTemplate(template, options.cloneMaterials ?? false);
  }

  /**
   * Synchronous fallback/cache accessor — returns cached GLB immediately if already preloaded,
   * otherwise returns a clean fallback instance without blocking startup.
   */
  instantiateSync(
    id: ModelAssetId,
    options: { cloneMaterials?: boolean } = {},
  ): LoadedModelInstance {
    const cached = this.templateCache.get(id);
    if (cached) {
      return this.instantiateFromTemplate(cached, options.cloneMaterials ?? false);
    }
    const fallbackGroup = buildFallbackModel(id, this.materials);
    applyUnrealShadersForModel(fallbackGroup, id);
    const { nodes, sockets } = indexNodesAndSockets(fallbackGroup);
    return {
      id,
      root: fallbackGroup,
      animations: [],
      sockets,
      nodes,
      isFallback: true,
      dispose: () => {
        disposeObject3D(fallbackGroup, {
          geometries: true,
          materials: true,
          textures: false,
          isShared: (res) => this.materials.ownsResource(res),
        });
      },
    };
  }

  private instantiateFromTemplate(
    template: CachedTemplate,
    cloneMaterials: boolean,
  ): LoadedModelInstance {
    const cloned = SkeletonUtils.clone(template.scene) as THREE.Group;
    const ownedMaterials = new Set<THREE.Material>();

    if (cloneMaterials) {
      cloned.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || !obj.material) return;
        const cloneOne = (m: THREE.Material): THREE.Material => {
          const c = m.clone();
          // Material.clone() copies userData flags but NOT onBeforeCompile hooks — clear flags so we re-attach cleanly
          delete c.userData.__unrealCharacterEnhanced;
          delete c.userData.__unrealIndustrialEnhanced;
          ownedMaterials.add(c);
          return c;
        };
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map(cloneOne);
        } else {
          obj.material = cloneOne(obj.material);
        }
      });
      applyUnrealShadersForModel(cloned, template.id);
    }

    const { nodes, sockets } = indexNodesAndSockets(cloned);
    const animations = template.animations.map((clip) => clip.clone());

    return {
      id: template.id,
      root: cloned,
      animations,
      sockets,
      nodes,
      isFallback: template.isFallback,
      dispose: () => {
        if (cloned.parent) cloned.parent.remove(cloned);
        for (const mat of ownedMaterials) {
          mat.dispose();
        }
        ownedMaterials.clear();
        cloned.clear();
      },
    };
  }

  async preloadModels(ids: readonly ModelAssetId[]): Promise<void> {
    await Promise.all(ids.map((id) => this.loadTemplate(id)));
  }

  /**
   * Loads and caches a standalone image texture (albedo SRGBColorSpace + RepeatWrapping + anisotropy).
   */
  loadTexture(
    relativePath: string,
    options: { repeat?: [number, number]; srgb?: boolean } = {},
  ): Promise<THREE.Texture | null> {
    if (typeof document === 'undefined') return Promise.resolve(null);
    const key = `${relativePath}|${options.repeat?.join(',') ?? '1,1'}|${options.srgb ?? true}`;
    const cached = this.textureCache.get(key);
    if (cached) return Promise.resolve(cached);

    const url = relativePath.startsWith('http') || relativePath.startsWith('./') || relativePath.startsWith('/')
      ? relativePath
      : `${this.baseUrl}${relativePath}`;

    return new Promise((resolve) => {
      this.textureLoader.load(
        url,
        (tex) => {
          if (this.disposed) {
            tex.dispose();
            resolve(null);
            return;
          }
          tex.colorSpace = options.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.anisotropy = this.maxAnisotropy;
          if (options.repeat) {
            tex.repeat.set(options.repeat[0], options.repeat[1]);
          }
          tex.needsUpdate = true;
          this.textureCache.set(key, tex);
          resolve(tex);
        },
        undefined,
        () => resolve(null),
      );
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const template of this.templateCache.values()) {
      disposeObject3D(template.scene, {
        geometries: true,
        materials: true,
        textures: !template.isFallback,
        isShared: (res) => this.materials.ownsResource(res),
      });
    }
    this.templateCache.clear();
    this.inflightModels.clear();
    this.loadedGlbIds.clear();

    for (const tex of this.textureCache.values()) {
      tex.dispose();
    }
    this.textureCache.clear();

    this.dracoLoader.dispose();
    this.materials.dispose();
  }
}

export { AssetRegistry as AssetLoader };
