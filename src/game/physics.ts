import type { AABB, HookState, PlayerStats, UpgradeLevels, Vec3 } from './types';

export const GRAVITY = 26.0;
export const PLAYER_RADIUS = 0.55;
export const PLAYER_HEIGHT = 1.85;
export const MAX_AIR_SPEED = 78.0;
export const GROUND_RUN_SPEED = 14.5;
export const JUMP_IMPULSE = 13.5;

export function computePlayerStats(upgrades: UpgradeLevels): PlayerStats {
  return {
    maxGas: 100 + upgrades.gasCapacity * 25,
    reelAccel: 38 + upgrades.winchTorque * 5.2,
    maxHookRange: 58 + upgrades.winchTorque * 7,
    thrusterForce: 34 + upgrades.thrusterOutput * 4.2,
    maxBladeDurability: 100 + upgrades.bladeSteel * 20,
    maxSpareBlades: 4 + Math.floor(upgrades.bladeSteel / 2),
    damageMultiplier: 1 + upgrades.bladeSteel * 0.22,
    maxHp: 100,
  };
}

export interface OdmStepInput {
  pos: Vec3;
  vel: Vec3;
  grounded: boolean;
  wallStanding?: boolean;
  wallNormal?: Vec3;
  gas: number;
  stats: PlayerStats;
  moveForward: number; // -1..1
  moveRight: number; // -1..1
  cameraForward: Vec3;
  cameraRight: Vec3;
  jumpPressed: boolean;
  reelHeld: boolean; // Space while airborne or hooked
  boostHeld: boolean; // Shift gas surge
  leftHook: HookState;
  rightHook: HookState;
  colliders: AABB[];
  arenaRadius: number;
  dt: number;
}

export interface OdmStepResult {
  pos: Vec3;
  vel: Vec3;
  grounded: boolean;
  wallStanding: boolean;
  wallNormal: Vec3;
  wallKicked: boolean;
  skidLanding: boolean;
  gas: number;
  boosting: boolean;
  speed: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function length3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

/**
 * Pure, deterministic ODM Gear physics step.
 * Combines dual independent cable constraints, reel-in vector pull,
 * gas thruster bursts, gravity, and AABB rooftop/wall collisions.
 */
export function stepOdmPhysics(input: OdmStepInput): OdmStepResult {
  const dt = Math.min(Math.max(input.dt, 0.0001), 0.05);
  const pos: Vec3 = { ...input.pos };
  const vel: Vec3 = { ...input.vel };
  const wasGrounded = input.grounded;
  let grounded = input.grounded;
  let wallStanding = Boolean(input.wallStanding);
  let wallNormal: Vec3 = input.wallNormal ? { ...input.wallNormal } : { x: 0, y: 0, z: 0 };
  let wallKicked = false;
  let skidLanding = false;
  const preLandHorizSpeed = Math.hypot(vel.x, vel.z);
  let gas = input.gas;
  const { stats, leftHook, rightHook, colliders } = input;

  // Flatten camera basis onto XZ for directional input
  const fwdLen = Math.hypot(input.cameraForward.x, input.cameraForward.z) || 1;
  const flatFwdX = input.cameraForward.x / fwdLen;
  const flatFwdZ = input.cameraForward.z / fwdLen;
  const rightLen = Math.hypot(input.cameraRight.x, input.cameraRight.z) || 1;
  const flatRightX = input.cameraRight.x / rightLen;
  const flatRightZ = input.cameraRight.z / rightLen;

  let wishX = flatFwdX * input.moveForward + flatRightX * input.moveRight;
  let wishZ = flatFwdZ * input.moveForward + flatRightZ * input.moveRight;
  const wishMag = Math.hypot(wishX, wishZ);
  if (wishMag > 1e-4) {
    wishX /= wishMag;
    wishZ /= wishMag;
  }

  const anyHook = leftHook.active || rightHook.active;
  let deliberateDetach = false;

  // ---------------------------------------------------------------------------
  // 1. MOVEMENT INPUTS: WALL-STANDING / WALL-RUNNING / GROUND / AIR STEERING
  // ---------------------------------------------------------------------------
  if (wallStanding && !grounded) {
    if (input.jumpPressed) {
      // Explosive anime parkour Wall-Kick outward + high upward arc!
      vel.x = wallNormal.x * 17.0 + wishX * 6.5;
      vel.z = wallNormal.z * 17.0 + wishZ * 6.5;
      vel.y = Math.max(vel.y + 8.0, JUMP_IMPULSE * 1.18);
      wallStanding = false;
      wallKicked = true;
    } else if (anyHook) {
      // Grappling away cleanly detaches from wall into ODM flight
      wallStanding = false;
    } else {
      // Right-hand tangent along the wall face (so A/D runs cleanly left/right on any wall!)
      const tangentX = -wallNormal.z;
      const tangentZ = wallNormal.x;
      // Project camera-right & wish vector onto wall lateral tangent
      const lateralDot =
        (flatRightX * tangentX + flatRightZ * tangentZ) * input.moveRight +
        (flatFwdX * tangentX + flatFwdZ * tangentZ) * input.moveForward * 0.35;
      const pushAwayDot = wishX * wallNormal.x + wishZ * wallNormal.z;

      if (pushAwayDot > 0.78 && input.moveForward < -0.45 && pos.y > 0.6) {
        // Deliberate back-flip step off wall when holding S while looking away
        wallStanding = false;
        deliberateDetach = true;
        vel.x = wallNormal.x * 7.5;
        vel.z = wallNormal.z * 7.5;
        vel.y = Math.max(vel.y, 3.0);
      } else {
        // W runs UP the wall, S runs DOWN the wall, A/D runs sideways, releasing keys stands firmly perched!
        const climbSpeed = input.moveForward * (input.boostHeld ? 16.5 : 13.0);
        const wallRunSpeed = clamp(lateralDot, -1, 1) * (input.boostHeld ? 15.5 : 12.5);
        const factor = 1 - Math.exp(-16 * dt);
        vel.x += (tangentX * wallRunSpeed - vel.x) * factor;
        vel.z += (tangentZ * wallRunSpeed - vel.z) * factor;
        vel.y += (climbSpeed - vel.y) * factor;
        // Stop tiny drift when standing still on a wall
        if (Math.abs(input.moveForward) < 0.05 && Math.abs(input.moveRight) < 0.05) {
          vel.x *= Math.exp(-18 * dt);
          vel.y *= Math.exp(-18 * dt);
          vel.z *= Math.exp(-18 * dt);
        }
        // Passive Aether regen while perched on a wall
        gas = Math.min(stats.maxGas, gas + 3.2 * dt);
      }
    }
  } else if (grounded) {
    const runMax = input.boostHeld ? GROUND_RUN_SPEED * 1.24 : GROUND_RUN_SPEED;
    const targetVx = wishX * runMax;
    const targetVz = wishZ * runMax;
    const accel = wishMag > 0.01 ? 15 : 12;
    const factor = 1 - Math.exp(-accel * dt);
    vel.x += (targetVx - vel.x) * factor;
    vel.z += (targetVz - vel.z) * factor;

    if (input.jumpPressed) {
      vel.y = JUMP_IMPULSE;
      grounded = false;
    }
  } else {
    // Air steering — lets scouts swing laterally around Titan flanks
    const airControl = anyHook ? 22.0 : 13.0;
    vel.x += wishX * airControl * dt;
    vel.z += wishZ * airControl * dt;
  }

  // ---------------------------------------------------------------------------
  // 2. DUAL INDEPENDENT ODM GRAPPLE FORCES & PENDULUM TENSION
  // ---------------------------------------------------------------------------
  const activeHooks: HookState[] = [];
  if (leftHook.active) activeHooks.push(leftHook);
  if (rightHook.active) activeHooks.push(rightHook);

  let boosting = false;

  if (activeHooks.length > 0) {
    const hookForceShare = activeHooks.length === 2 ? 0.68 : 1.0;

    for (const hook of activeHooks) {
      const dx = hook.anchor.x - pos.x;
      const dy = hook.anchor.y - (pos.y + 1.1);
      const dz = hook.anchor.z - pos.z;
      const dist = Math.hypot(dx, dy, dz) || 0.001;
      const nx = dx / dist;
      const ny = dy / dist;
      const nz = dz / dist;

      const reelMult = input.reelHeld ? 1.55 : 0.92;
      const pull = stats.reelAccel * reelMult * hookForceShare;
      vel.x += nx * pull * dt;
      vel.y += ny * pull * dt;
      vel.z += nz * pull * dt;

      if (dy > -2) {
        vel.y += 4.2 * hookForceShare * dt;
      }

      if (input.reelHeld && gas > 0) {
        hook.ropeLength = Math.max(2.5, hook.ropeLength - 22 * dt);
      } else if (dist < hook.ropeLength) {
        hook.ropeLength = Math.max(3.0, dist);
      }

      if (dist >= hook.ropeLength) {
        const radialVel = vel.x * nx + vel.y * ny + vel.z * nz;
        if (radialVel < 0) {
          vel.x -= nx * radialVel * 1.05;
          vel.y -= ny * radialVel * 1.05;
          vel.z -= nz * radialVel * 1.05;
        }
      }
    }

    if (grounded && vel.y > 1.5) {
      grounded = false;
    }
  }

  // ---------------------------------------------------------------------------
  // 3. GAS THRUSTER BOOST (disabled during wall-standing so Shift sprints up walls cleanly!)
  // ---------------------------------------------------------------------------
  const wantsBoost = !wallStanding && (input.boostHeld || (input.reelHeld && anyHook)) && gas > 0.25;
  if (wantsBoost) {
    const thrustScale = input.boostHeld ? 1.0 : 0.45;
    const gasBurn = (input.boostHeld ? 18.0 : 7.5) * dt;
    gas = Math.max(0, gas - gasBurn);
    boosting = input.boostHeld;

    const thrustDirX = input.cameraForward.x;
    const thrustDirY = clamp(input.cameraForward.y + 0.14, -0.35, 0.72);
    const thrustDirZ = input.cameraForward.z;
    const tLen = Math.hypot(thrustDirX, thrustDirY, thrustDirZ) || 1;
    const f = stats.thrusterForce * thrustScale;
    vel.x += (thrustDirX / tLen) * f * dt;
    vel.y += (thrustDirY / tLen) * f * dt;
    vel.z += (thrustDirZ / tLen) * f * dt;
    if (grounded && input.boostHeld) {
      vel.y = Math.max(vel.y, 7.5);
      grounded = false;
    }
  } else if (grounded) {
    gas = Math.min(stats.maxGas, gas + 3.2 * dt);
  }

  // Gravity (completely suspended while standing/running on a wall!)
  if (!grounded && !wallStanding) {
    const gravFactor = anyHook ? 0.72 : 1.0;
    vel.y -= GRAVITY * gravFactor * dt;
  }

  // Aerodynamic drag & top speed clamp
  const drag = grounded || wallStanding ? 0.0 : 0.14;
  if (!grounded && !wallStanding) {
    const damp = Math.exp(-drag * dt);
    vel.x *= damp;
    vel.y *= damp;
    vel.z *= damp;
  }

  const speedNow = length3(vel);
  if (speedNow > MAX_AIR_SPEED) {
    const scale = MAX_AIR_SPEED / speedNow;
    vel.x *= scale;
    vel.y *= scale;
    vel.z *= scale;
  }

  // ---------------------------------------------------------------------------
  // 4. SWEPT SUB-STEPPED MULTI-PASS AABB COLLISION + AUTO STEP-UP + WALL-STAND
  // ---------------------------------------------------------------------------
  const totalMove = length3(vel) * dt;
  const subSteps = Math.max(1, Math.min(6, Math.ceil(totalMove / (PLAYER_RADIUS * 0.42))));
  const subDt = dt / subSteps;

  let touchedWallNormal: Vec3 | null = null;
  let touchedWallBox: AABB | null = null;
  let touchedWallPlane = 0;
  let touchedWallAxis: 'x' | 'z' | null = null;
  let stepGrounded = false;
  let autoMantled = false;

  const STEP_UP_HEIGHT = 0.72;
  const LEDGE_MANTLE_HEIGHT = 1.05;

  for (let step = 0; step < subSteps; step++) {
    pos.x += vel.x * subDt;
    pos.y += vel.y * subDt;
    pos.z += vel.z * subDt;

    stepGrounded = false;
    if (pos.y <= 0) {
      pos.y = 0;
      if (vel.y < 0) vel.y = 0;
      stepGrounded = true;
      wallStanding = false;
    }

    // 2-pass penetration resolution prevents corner snagging & multi-box jitter
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < colliders.length; i++) {
        const box = colliders[i];
        const pMinX = pos.x - PLAYER_RADIUS;
        const pMaxX = pos.x + PLAYER_RADIUS;
        const pMinY = pos.y;
        const pMaxY = pos.y + PLAYER_HEIGHT;
        const pMinZ = pos.z - PLAYER_RADIUS;
        const pMaxZ = pos.z + PLAYER_RADIUS;

        if (
          pMaxX > box.minX &&
          pMinX < box.maxX &&
          pMaxY > box.minY &&
          pMinY < box.maxY &&
          pMaxZ > box.minZ &&
          pMinZ < box.maxZ
        ) {
          const overlapLeft = pMaxX - box.minX;
          const overlapRight = box.maxX - pMinX;
          const overlapBottom = pMaxY - box.minY;
          const overlapTop = box.maxY - pMinY;
          const overlapFront = pMaxZ - box.minZ;
          const overlapBack = box.maxZ - pMinZ;

          const minHoriz = Math.min(overlapLeft, overlapRight, overlapFront, overlapBack);
          const minOverlap = Math.min(minHoriz, overlapBottom, overlapTop);

          // Smooth Auto Step-Up for low curbs, steps, bridge ramps & crates (never snag shins!)
          if (
            overlapTop <= STEP_UP_HEIGHT &&
            vel.y <= 5.5 &&
            (wasGrounded || stepGrounded || pos.y >= box.maxY - STEP_UP_HEIGHT)
          ) {
            pos.y = box.maxY;
            if (vel.y < 0) vel.y = 0;
            stepGrounded = true;
            wallStanding = false;
            continue;
          }

          // Smooth Rooftop Ledge Auto-Mantle when nearing the top edge of a wall/building!
          if (
            !stepGrounded &&
            !wallKicked &&
            overlapTop > STEP_UP_HEIGHT &&
            overlapTop <= LEDGE_MANTLE_HEIGHT &&
            vel.y >= -6.0 &&
            (wallStanding || wishMag > 0.2 || anyHook)
          ) {
            pos.y = box.maxY;
            vel.y = Math.max(vel.y, 3.2);
            stepGrounded = true;
            wallStanding = false;
            autoMantled = true;
            continue;
          }

          if (minOverlap === overlapTop && vel.y <= 5.0) {
            pos.y = box.maxY;
            if (vel.y < 0) vel.y = 0;
            stepGrounded = true;
            wallStanding = false;
          } else if (minOverlap === overlapBottom && vel.y >= -1.0) {
            pos.y = box.minY - PLAYER_HEIGHT;
            if (vel.y > 0) vel.y = 0;
          } else if (minOverlap === overlapLeft) {
            pos.x = box.minX - PLAYER_RADIUS;
            if (box.maxY - box.minY >= 2.2 && pos.y < box.maxY - 0.5) {
              touchedWallNormal = { x: -1, y: 0, z: 0 };
              touchedWallBox = box;
              touchedWallPlane = box.minX - PLAYER_RADIUS;
              touchedWallAxis = 'x';
            }
            if (vel.x > 0) {
              if (anyHook && !stepGrounded) {
                vel.y = Math.max(vel.y, Math.min(18, vel.x * 0.55 + 7.5));
              }
              vel.x = 0;
            }
          } else if (minOverlap === overlapRight) {
            pos.x = box.maxX + PLAYER_RADIUS;
            if (box.maxY - box.minY >= 2.2 && pos.y < box.maxY - 0.5) {
              touchedWallNormal = { x: 1, y: 0, z: 0 };
              touchedWallBox = box;
              touchedWallPlane = box.maxX + PLAYER_RADIUS;
              touchedWallAxis = 'x';
            }
            if (vel.x < 0) {
              if (anyHook && !stepGrounded) {
                vel.y = Math.max(vel.y, Math.min(18, -vel.x * 0.55 + 7.5));
              }
              vel.x = 0;
            }
          } else if (minOverlap === overlapFront) {
            pos.z = box.minZ - PLAYER_RADIUS;
            if (box.maxY - box.minY >= 2.2 && pos.y < box.maxY - 0.5) {
              touchedWallNormal = { x: 0, y: 0, z: -1 };
              touchedWallBox = box;
              touchedWallPlane = box.minZ - PLAYER_RADIUS;
              touchedWallAxis = 'z';
            }
            if (vel.z > 0) {
              if (anyHook && !stepGrounded) {
                vel.y = Math.max(vel.y, Math.min(18, vel.z * 0.55 + 7.5));
              }
              vel.z = 0;
            }
          } else {
            pos.z = box.maxZ + PLAYER_RADIUS;
            if (box.maxY - box.minY >= 2.2 && pos.y < box.maxY - 0.5) {
              touchedWallNormal = { x: 0, y: 0, z: 1 };
              touchedWallBox = box;
              touchedWallPlane = box.maxZ + PLAYER_RADIUS;
              touchedWallAxis = 'z';
            }
            if (vel.z < 0) {
              if (anyHook && !stepGrounded) {
                vel.y = Math.max(vel.y, Math.min(18, -vel.z * 0.55 + 7.5));
              }
              vel.z = 0;
            }
          }
        }
      }
    }
  }

  // Verify solid rooftop/bridge/curb support within 0.06m so multi-substep frames stay cleanly grounded!
  if (!stepGrounded && !wallStanding && !wallKicked && vel.y <= 0.15) {
    if (pos.y <= 0.04) {
      pos.y = 0;
      if (vel.y < 0) vel.y = 0;
      stepGrounded = true;
    } else {
      for (let i = 0; i < colliders.length; i++) {
        const box = colliders[i];
        if (
          pos.x + PLAYER_RADIUS > box.minX + 0.02 &&
          pos.x - PLAYER_RADIUS < box.maxX - 0.02 &&
          pos.z + PLAYER_RADIUS > box.minZ + 0.02 &&
          pos.z - PLAYER_RADIUS < box.maxZ - 0.02 &&
          Math.abs(pos.y - box.maxY) <= 0.06
        ) {
          pos.y = box.maxY;
          if (vel.y < 0) vel.y = 0;
          stepGrounded = true;
          break;
        }
      }
    }
  }

  grounded = stepGrounded;

  // Check thin wall-cling proximity envelope (0.58m) so wall-standing stays magnetically locked across frames!
  if (!touchedWallNormal && !wallKicked && !deliberateDetach && !autoMantled) {
    const pad = wallStanding ? 0.65 : 0.42;
    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      if (box.maxY - box.minY < 2.2) continue;
      const inY = pos.y + PLAYER_HEIGHT > box.minY + 0.35 && pos.y < box.maxY - 0.35;
      if (!inY) continue;
      const inZ = pos.z >= box.minZ - 0.2 && pos.z <= box.maxZ + 0.2;
      const inX = pos.x >= box.minX - 0.2 && pos.x <= box.maxX + 0.2;
      if (inZ && Math.abs(pos.x - (box.minX - PLAYER_RADIUS)) <= pad) {
        touchedWallNormal = { x: -1, y: 0, z: 0 };
        touchedWallBox = box;
        touchedWallPlane = box.minX - PLAYER_RADIUS;
        touchedWallAxis = 'x';
        break;
      } else if (inZ && Math.abs(pos.x - (box.maxX + PLAYER_RADIUS)) <= pad) {
        touchedWallNormal = { x: 1, y: 0, z: 0 };
        touchedWallBox = box;
        touchedWallPlane = box.maxX + PLAYER_RADIUS;
        touchedWallAxis = 'x';
        break;
      } else if (inX && Math.abs(pos.z - (box.minZ - PLAYER_RADIUS)) <= pad) {
        touchedWallNormal = { x: 0, y: 0, z: -1 };
        touchedWallBox = box;
        touchedWallPlane = box.minZ - PLAYER_RADIUS;
        touchedWallAxis = 'z';
        break;
      } else if (inX && Math.abs(pos.z - (box.maxZ + PLAYER_RADIUS)) <= pad) {
        touchedWallNormal = { x: 0, y: 0, z: 1 };
        touchedWallBox = box;
        touchedWallPlane = box.maxZ + PLAYER_RADIUS;
        touchedWallAxis = 'z';
        break;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 5. EFFORTLESS ANIME WALL-STANDING ENGAGEMENT, MAGNETIC LOCK & ROOFTOP VAULT!
  // ---------------------------------------------------------------------------
  const pressingIntoWall =
    touchedWallNormal !== null &&
    wishX * touchedWallNormal.x + wishZ * touchedWallNormal.z < -0.18;

  // Ground-to-Wall ninja run transition: walking/sprinting steadily into a tall wall (>= 2.8m) climbs right onto it!
  if (
    grounded &&
    !wallKicked &&
    !deliberateDetach &&
    !anyHook &&
    touchedWallNormal &&
    touchedWallBox &&
    touchedWallBox.maxY - touchedWallBox.minY >= 2.8 &&
    pressingIntoWall &&
    input.moveForward > 0.35 &&
    (input.boostHeld || preLandHorizSpeed >= 9.0)
  ) {
    grounded = false;
    wallStanding = true;
    wallNormal = touchedWallNormal;
    pos.y = Math.max(pos.y, 0.72);
    vel.y = Math.max(vel.y, 6.5);
  } else if (
    !grounded &&
    !wallKicked &&
    !deliberateDetach &&
    !anyHook &&
    touchedWallNormal &&
    touchedWallBox
  ) {
    // Mid-air wall contact (jump OR right after releasing grapple near wall): latch cleanly onto wall!
    const nearWallMidAir = pos.y >= 0.32 && pos.y < touchedWallBox.maxY - 0.35;
    if (wallStanding || (nearWallMidAir && (pressingIntoWall || Math.abs(vel.y) < 16))) {
      // Auto-vault cleanly onto the rooftop when climbing past the top edge of the wall!
      if (wallStanding && pos.y >= touchedWallBox.maxY - 0.62 && (input.moveForward > 0.1 || vel.y > 1.2)) {
        pos.y = touchedWallBox.maxY;
        pos.x -= touchedWallNormal.x * 0.75;
        pos.z -= touchedWallNormal.z * 0.75;
        vel.y = 3.5;
        grounded = true;
        wallStanding = false;
      } else {
        wallStanding = true;
        wallNormal = touchedWallNormal;
        // Gently magnet-lock Kael flush to the wall plane so he NEVER drifts off!
        if (touchedWallAxis === 'x') {
          pos.x += (touchedWallPlane - pos.x) * Math.min(1, dt * 22);
        } else if (touchedWallAxis === 'z') {
          pos.z += (touchedWallPlane - pos.z) * Math.min(1, dt * 22);
        }
      }
    }
  } else if (!touchedWallNormal || grounded || anyHook || wallKicked || deliberateDetach) {
    wallStanding = false;
  }

  // Detect high-speed landing skid (> 22 m/s horizontal touchdown from air)
  if (grounded && !wasGrounded && preLandHorizSpeed >= 22.0) {
    skidLanding = true;
  }

  // Soft circular outer boundary
  const radialDist = Math.hypot(pos.x, pos.z);
  const maxR = input.arenaRadius - 2.0;
  if (radialDist > maxR) {
    const scale = maxR / radialDist;
    pos.x *= scale;
    pos.z *= scale;
    const rx = pos.x / maxR;
    const rz = pos.z / maxR;
    const outVel = vel.x * rx + vel.z * rz;
    if (outVel > 0) {
      vel.x -= rx * outVel * 1.2;
      vel.z -= rz * outVel * 1.2;
    }
  }

  // Ceiling clamp
  if (pos.y > 88) {
    pos.y = 88;
    if (vel.y > 0) vel.y = 0;
  }

  return {
    pos,
    vel,
    grounded,
    wallStanding,
    wallNormal,
    wallKicked,
    skidLanding,
    gas,
    boosting,
    speed: length3(vel),
  };
}

/**
 * Slab-method ray segment vs padded AABB intersection test.
 * Returns normalized hit distance t in [0, 1] or null if unobstructed.
 */
export function segmentIntersectsAABB(
  p0: Vec3,
  p1: Vec3,
  box: AABB,
  pad = 0.75,
): number | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;

  const minX = box.minX - pad;
  const maxX = box.maxX + pad;
  const minY = box.minY - 0.1;
  const maxY = box.maxY + pad * 0.5;
  const minZ = box.minZ - pad;
  const maxZ = box.maxZ + pad;

  let tMin = 0.0;
  let tMax = 1.0;

  const checkAxis = (origin: number, delta: number, bMin: number, bMax: number): boolean => {
    if (Math.abs(delta) < 1e-6) {
      return origin >= bMin && origin <= bMax;
    }
    let t1 = (bMin - origin) / delta;
    let t2 = (bMax - origin) / delta;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    return tMin <= tMax;
  };

  if (!checkAxis(p0.x, dx, minX, maxX)) return null;
  if (!checkAxis(p0.y, dy, minY, maxY)) return null;
  if (!checkAxis(p0.z, dz, minZ, maxZ)) return null;

  return tMin;
}

export interface SmartSlingSteerInput {
  playerPos: Vec3;
  playerVel: Vec3;
  targetPos: Vec3;
  flankSign: number; // -1 or 1
  colliders: AABB[];
}

export interface SmartSlingSteerResult {
  obstructed: boolean;
  mode: 'direct' | 'vault_roof' | 'curve_around';
  waypoint: Vec3;
  steerAccel: Vec3;
  recommendedFlankSign: number;
}

/**
 * Smart Obstacle-Aware Tab Sling AI:
 * Detects walls/buildings blocking the player's tether path or scraping against the player,
 * then dynamically vaults over reachable rooftops OR curves cleanly around tall tower corners
 * so Tab slinging never gets stuck against a wall!
 */
export function computeSmartSlingSteer(input: SmartSlingSteerInput): SmartSlingSteerResult {
  const { playerPos, playerVel, targetPos, colliders } = input;
  const start: Vec3 = { x: playerPos.x, y: playerPos.y + 1.15, z: playerPos.z };
  const dx = targetPos.x - start.x;
  const dy = targetPos.y - start.y;
  const dz = targetPos.z - start.z;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const horiz = Math.hypot(dx, dz) || 1;
  const dirX = dx / horiz;
  const dirZ = dz / horiz;
  const rightX = -dirZ;
  const rightZ = dirX;

  // Find closest blocking collider along path OR right next to player's body
  let blockingBox: AABB | null = null;
  let bestT = Infinity;

  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    // Proximity wall-scrape check (player pressed against a wall)
    const nearPad = 1.65;
    const scraping =
      start.x >= b.minX - nearPad &&
      start.x <= b.maxX + nearPad &&
      start.z >= b.minZ - nearPad &&
      start.z <= b.maxZ + nearPad &&
      start.y < b.maxY + 0.4;

    if (scraping) {
      blockingBox = b;
      bestT = 0;
      break;
    }

    const hitT = segmentIntersectsAABB(start, targetPos, b, 0.95);
    if (hitT !== null && hitT < bestT && hitT < 0.92) {
      bestT = hitT;
      blockingBox = b;
    }
  }

  if (!blockingBox) {
    // Unobstructed: clean heroic flanking curve toward target nape
    const flankAmt = clamp(dist * 0.14, 1.5, 5.5) * input.flankSign;
    const wp: Vec3 = {
      x: targetPos.x + rightX * flankAmt * 0.4,
      y: targetPos.y + 0.6,
      z: targetPos.z + rightZ * flankAmt * 0.4,
    };
    return {
      obstructed: false,
      mode: 'direct',
      waypoint: wp,
      steerAccel: { x: rightX * input.flankSign * 8.5, y: 2.5, z: rightZ * input.flankSign * 8.5 },
      recommendedFlankSign: input.flankSign,
    };
  }

  const boxCx = (blockingBox.minX + blockingBox.maxX) * 0.5;
  const boxCz = (blockingBox.minZ + blockingBox.maxZ) * 0.5;
  const halfW = (blockingBox.maxX - blockingBox.minX) * 0.5;
  const halfD = (blockingBox.maxZ - blockingBox.minZ) * 0.5;
  const clearRadius = Math.hypot(halfW, halfD) + 3.2;
  const roofClearY = blockingBox.maxY + 3.4;
  const heightNeeded = roofClearY - start.y;

  // Evaluate left vs right lateral detour waypoints around the blocking structure
  const leftWp: Vec3 = {
    x: boxCx - rightX * clearRadius,
    y: Math.max(start.y + 3.0, Math.min(roofClearY, targetPos.y + 2.5)),
    z: boxCz - rightZ * clearRadius,
  };
  const rightWp: Vec3 = {
    x: boxCx + rightX * clearRadius,
    y: Math.max(start.y + 3.0, Math.min(roofClearY, targetPos.y + 2.5)),
    z: boxCz + rightZ * clearRadius,
  };

  const isPathFree = (wp: Vec3): boolean => {
    for (let i = 0; i < colliders.length; i++) {
      if (colliders[i] === blockingBox) continue;
      if (segmentIntersectsAABB(start, wp, colliders[i], 0.6) !== null) return false;
    }
    return true;
  };

  const leftFree = isPathFree(leftWp);
  const rightFree = isPathFree(rightWp);
  const leftDist = Math.hypot(leftWp.x - start.x, leftWp.z - start.z);
  const rightDist = Math.hypot(rightWp.x - start.x, rightWp.z - start.z);

  let chosenSign = input.flankSign >= 0 ? 1 : -1;
  if (leftFree && !rightFree) chosenSign = -1;
  else if (rightFree && !leftFree) chosenSign = 1;
  else chosenSign = rightDist <= leftDist ? 1 : -1;

  // Prefer dramatic rooftop vault if the roof is reachable (< 14.5m above player)
  if (heightNeeded <= 14.5 && blockingBox.maxY <= 24) {
    const wp: Vec3 = {
      x: boxCx + rightX * chosenSign * (clearRadius * 0.32),
      y: roofClearY,
      z: boxCz + rightZ * chosenSign * (clearRadius * 0.32),
    };
    const toWpX = wp.x - start.x;
    const toWpY = wp.y - start.y;
    const toWpZ = wp.z - start.z;
    const wpLen = Math.hypot(toWpX, toWpY, toWpZ) || 1;
    // Extra upward kick if stalled near the wall
    const stalled = Math.hypot(playerVel.x, playerVel.z) < 8 ? 1.45 : 1.0;
    return {
      obstructed: true,
      mode: 'vault_roof',
      waypoint: wp,
      steerAccel: {
        x: (toWpX / wpLen) * 28 + rightX * chosenSign * 14,
        y: Math.max(24, (toWpY / wpLen) * 44) * stalled,
        z: (toWpZ / wpLen) * 28 + rightZ * chosenSign * 14,
      },
      recommendedFlankSign: chosenSign,
    };
  }

  // Tall tower / spire: sweep wide around the unobstructed corner with upward lift!
  const chosenWp = chosenSign > 0 ? rightWp : leftWp;
  const toWpX = chosenWp.x - start.x;
  const toWpY = chosenWp.y - start.y;
  const toWpZ = chosenWp.z - start.z;
  const wpLen = Math.hypot(toWpX, toWpY, toWpZ) || 1;
  return {
    obstructed: true,
    mode: 'curve_around',
    waypoint: chosenWp,
    steerAccel: {
      x: (toWpX / wpLen) * 42 + rightX * chosenSign * 18,
      y: Math.max(12, (toWpY / wpLen) * 24),
      z: (toWpZ / wpLen) * 42 + rightZ * chosenSign * 18,
    },
    recommendedFlankSign: chosenSign,
  };
}

export interface SlashDamageResult {
  damage: number;
  tier: 'normal' | 'crit' | 'devastating';
  bladeWear: number;
}

/**
 * Velocity-scaled AoT combat formula:
 * Momentum is everything. Striking a nape at 50+ m/s deals devastating spin damage.
 */
export function calculateSlashDamage(
  speedMs: number,
  bladeDurabilityRatio: number,
  damageMultiplier: number,
  isNapeHit: boolean,
  isSpinAttack: boolean,
): SlashDamageResult {
  const effectiveSpeed = Math.max(8, speedMs);
  const velocityFactor = Math.pow(effectiveSpeed / 22, 1.35);
  const sharpnessFactor = bladeDurabilityRatio <= 0.01 ? 0.25 : 0.55 + 0.45 * bladeDurabilityRatio;
  const spinBonus = isSpinAttack ? 1.35 : 1.0;
  const weakPointBonus = isNapeHit ? 2.4 : 0.55;

  const rawDamage = 48 * velocityFactor * sharpnessFactor * damageMultiplier * spinBonus * weakPointBonus;
  const damage = Math.round(clamp(rawDamage, 12, 999));

  let tier: 'normal' | 'crit' | 'devastating' = 'normal';
  if (isNapeHit && (speedMs >= 42 || (isSpinAttack && speedMs >= 32))) {
    tier = 'devastating';
  } else if (isNapeHit && speedMs >= 24) {
    tier = 'crit';
  }

  const bladeWear = isNapeHit ? 14 : 24;
  return { damage, tier, bladeWear };
}

/**
 * Evaluates whether a player's slash sphere intersects a Titan's vulnerable nape strip
 * or its body, checking both distance and back-of-neck alignment.
 */
export function evaluateTitanStrike(
  playerPos: Vec3,
  slashRadius: number,
  napeWorldPos: Vec3,
  napeRadius: number,
  titanForwardXZ: Vec3,
  titanBodyCenter: Vec3,
  titanBodyRadius: number,
): 'nape' | 'body' | 'miss' {
  const ndx = playerPos.x - napeWorldPos.x;
  const ndy = playerPos.y + 1.0 - napeWorldPos.y;
  const ndz = playerPos.z - napeWorldPos.z;
  const napeDist = Math.hypot(ndx, ndy, ndz);

  if (napeDist <= slashRadius + napeRadius) {
    // Allow generous back/side/top-down swoop cuts (avoiding only direct low frontal chest hits)
    const horizDist = Math.hypot(ndx, ndz) || 1;
    const dotFront = (ndx / horizDist) * titanForwardXZ.x + (ndz / horizDist) * titanForwardXZ.z;
    const aboveNeck = playerPos.y + 1.0 >= napeWorldPos.y - 0.6;
    if (dotFront < 0.55 || aboveNeck) {
      return 'nape';
    }
  }

  const bdx = playerPos.x - titanBodyCenter.x;
  const bdy = playerPos.y + 1.0 - titanBodyCenter.y;
  const bdz = playerPos.z - titanBodyCenter.z;
  const bodyDist = Math.hypot(bdx, bdy, bdz);
  if (bodyDist <= slashRadius + titanBodyRadius) {
    return 'body';
  }

  return 'miss';
}

export type TimedStrikeQuality = 'too_far' | 'front_glancing' | 'good' | 'perfect';

export interface TimedStrikeEvaluation {
  quality: TimedStrikeQuality;
  damageMultiplier: number;
  gasRefund: number;
}

/**
 * Evaluates a player's timed ODM slash relative to a Titan's nape:
 * - Rewards swooping into the 3.0m..10.5m GOLD sweet spot from behind/above with bonus crit & gas refund.
 * - Penalizes sloppy frontal chest rushes (encouraging A/D curved flanking orbits!).
 */
export function evaluateTimedStrikeWindow(
  distToNape: number,
  isRearOrHighFlank: boolean,
  speedMs: number,
): TimedStrikeEvaluation {
  if (distToNape > 16.5) {
    return { quality: 'too_far', damageMultiplier: 0, gasRefund: 0 };
  }
  if (!isRearOrHighFlank) {
    return { quality: 'front_glancing', damageMultiplier: 0.45, gasRefund: 0 };
  }
  if (distToNape <= 10.5 && speedMs >= 20) {
    return { quality: 'perfect', damageMultiplier: 1.65, gasRefund: 16 };
  }
  return { quality: 'good', damageMultiplier: 1.0, gasRefund: 5 };
}

export function computeChapterRank(
  clearTimeSeconds: number,
  parTimeSeconds: number,
  damageTaken: number,
  peakSpeedMs: number,
): 'S' | 'A' | 'B' | 'C' {
  let pts = 0;
  if (clearTimeSeconds <= parTimeSeconds) pts += 3;
  else if (clearTimeSeconds <= parTimeSeconds * 1.35) pts += 2;
  else pts += 1;

  if (damageTaken === 0) pts += 3;
  else if (damageTaken <= 35) pts += 2;
  else pts += 1;

  if (peakSpeedMs >= 46) pts += 2;
  else if (peakSpeedMs >= 32) pts += 1;

  if (pts >= 7) return 'S';
  if (pts >= 5) return 'A';
  if (pts >= 3) return 'B';
  return 'C';
}

export interface HunterRankInfo {
  rankIndex: number;
  title: string;
  nextRankXp: number;
  canSurpassMasters: boolean;
}

const HUNTER_RANKS: Array<{ xp: number; title: string }> = [
  { xp: 0, title: 'Initiate I' },
  { xp: 250, title: 'Veil Acolyte' },
  { xp: 650, title: 'Rift Vanguard' },
  { xp: 1200, title: 'Spell-Cutter' },
  { xp: 2000, title: 'Master-Slayer' },
  { xp: 3200, title: 'Ashen Sovereign' },
];

export function computeHunterRank(totalXp: number): HunterRankInfo {
  const xp = Math.max(0, totalXp);
  let idx = 0;
  for (let i = 0; i < HUNTER_RANKS.length; i++) {
    if (xp >= HUNTER_RANKS[i].xp) idx = i;
  }
  const nextRankXp =
    idx + 1 < HUNTER_RANKS.length ? HUNTER_RANKS[idx + 1].xp : HUNTER_RANKS[idx].xp;
  return {
    rankIndex: idx,
    title: HUNTER_RANKS[idx].title,
    nextRankXp,
    canSurpassMasters: idx >= 2,
  };
}

export interface SpellCutSpec {
  damageMult: number;
  slashRadius: number;
  gasCost: number;
  cooldown: number;
  blinkDistance: number;
  piercesArmor: boolean;
}

export function getSpellCutSpec(spell: 'rift_spiral' | 'ash_blink' | 'crimson_arc'): SpellCutSpec {
  if (spell === 'ash_blink') {
    return {
      damageMult: 1.25,
      slashRadius: 3.8,
      gasCost: 10,
      cooldown: 2.2,
      blinkDistance: 22,
      piercesArmor: false,
    };
  }
  if (spell === 'crimson_arc') {
    return {
      damageMult: 1.55,
      slashRadius: 7.4,
      gasCost: 14,
      cooldown: 3.0,
      blinkDistance: 0,
      piercesArmor: true,
    };
  }
  // rift_spiral (base high-speed spiral mastery)
  return {
    damageMult: 1.15,
    slashRadius: 3.6,
    gasCost: 0,
    cooldown: 0.4,
    blinkDistance: 0,
    piercesArmor: false,
  };
}

export function calculateColossusSlamDamage(
  speedMs: number,
  damageMultiplier: number,
  isHeavyJumpSlam: boolean,
): number {
  const momentumBonus = 1 + clamp(speedMs / 32, 0, 0.9);
  const base = isHeavyJumpSlam ? 240 : 145;
  return Math.round(clamp(base * momentumBonus * damageMultiplier, 90, 999));
}

export interface CameraLookDeltaInput {
  yaw: number;
  pitch: number;
  dx: number;
  dy: number;
  scale?: number;
  baseSensX?: number;
  baseSensY?: number;
  sensitivity: number;
  invertX: boolean;
  invertY: boolean;
  maxDelta?: number;
}

/**
 * Pure simultaneous 2-axis camera look solver for mouse, touchpad glide, and wheel.
 * Decouples horizontal (yaw) and vertical (pitch) axes so moving diagonally never locks
 * or suppresses either axis, while clamping single-event OS pointer spikes independently.
 */
export function applyCameraLookDelta(input: CameraLookDeltaInput): { yaw: number; pitch: number } {
  const cap = input.maxDelta ?? 120;
  const cdx = clamp(Number.isFinite(input.dx) ? input.dx : 0, -cap, cap);
  const cdy = clamp(Number.isFinite(input.dy) ? input.dy : 0, -cap, cap);
  const invX = input.invertX ? -1 : 1;
  const invY = input.invertY ? -1 : 1;
  const sx = input.baseSensX ?? input.scale ?? 0.0036;
  const sy = input.baseSensY ?? input.scale ?? 0.0036;
  const yaw = input.yaw - cdx * sx * input.sensitivity * invX;
  const pitch = clamp(
    input.pitch - cdy * sy * input.sensitivity * invY,
    -0.88,
    1.18,
  );
  return { yaw, pitch };
}

/**
 * Pure Sphere-Cast Camera Spring Arm Solver:
 * Sweeps a padded frustum bundle from targetPivot -> desiredCamPos against every world AABB
 * (buildings, roofs, towers, walls) and ground floor so the 3rd-person camera NEVER clips
 * inside walls, eaves, or dark interior geometry.
 */
export function resolveCameraSpringArm(
  target: Vec3,
  desired: Vec3,
  colliders: AABB[],
  padding = 0.72,
  minGroundY = 0.85,
): Vec3 {
  const dx = desired.x - target.x;
  const dy = desired.y - target.y;
  const dz = desired.z - target.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) {
    return { x: desired.x, y: Math.max(minGroundY, desired.y), z: desired.z };
  }

  let bestT = 1.0;

  // Test padded AABB slab hit (equivalent to sphere-sweep along ray!)
  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    // Skip if target itself is inside the padded box slightly, still push camera clear
    const hitT = segmentIntersectsAABB(target, desired, box, padding);
    if (hitT !== null && hitT > 0.02 && hitT < bestT) {
      bestT = hitT;
    }
  }

  // Pull slightly forward of the exact collision plane so near-clip plane never pokes through
  const safeT = bestT < 1.0 ? Math.max(0.16, bestT - Math.min(0.12, 0.45 / dist)) : 1.0;

  return {
    x: target.x + dx * safeT,
    y: Math.max(minGroundY, target.y + dy * safeT),
    z: target.z + dz * safeT,
  };
}

/**
 * Pure 1D Damped Harmonic Spring Integrator for Secondary Bone Motion (Cloak, Ponytail, Scarf, Ribbons).
 * Stable across variable frame deltas by sub-clamping dt.
 */
export function stepSpring(
  value: number,
  velocity: number,
  target: number,
  stiffness: number,
  damping: number,
  dt: number,
): { value: number; velocity: number } {
  const safeDt = clamp(dt, 0.0001, 0.033);
  const force = (target - value) * stiffness;
  const nextVel = (velocity + force * safeDt) * Math.exp(-damping * safeDt);
  const nextVal = value + nextVel * safeDt;
  return { value: nextVal, velocity: nextVel };
}

export interface CoyoteJumpBufferState {
  coyoteTimer: number;
  jumpBufferTimer: number;
}

export interface CoyoteJumpBufferResult extends CoyoteJumpBufferState {
  shouldJump: boolean;
}

/**
 * Pure coyote-time (0.12s) and jump-input-buffer (0.12s) helper so jumps
 * right after leaving a ledge or just before touchdown never drop inputs.
 */
export function stepCoyoteJumpBuffer(
  state: CoyoteJumpBufferState,
  groundedOrWall: boolean,
  jumpJustPressed: boolean,
  dt: number,
  coyoteWindow = 0.12,
  bufferWindow = 0.12,
): CoyoteJumpBufferResult {
  const safeDt = clamp(dt, 0.0001, 0.05);
  let coyoteTimer = groundedOrWall ? coyoteWindow : Math.max(0, state.coyoteTimer - safeDt);
  let jumpBufferTimer = jumpJustPressed
    ? bufferWindow
    : Math.max(0, state.jumpBufferTimer - safeDt);

  let shouldJump = false;
  if (coyoteTimer > 0 && jumpBufferTimer > 0) {
    shouldJump = true;
    coyoteTimer = 0;
    jumpBufferTimer = 0;
  }

  return { coyoteTimer, jumpBufferTimer, shouldJump };
}

export interface HallwayBeamObstacle {
  id: string;
  z: number;
  minX: number;
  maxX: number;
  fallen: boolean;
  cleared?: boolean;
}

export interface HallwaySprintInput {
  pos: Vec3;
  vel: Vec3;
  moveForward: number; // -1..1 (forward runs down -Z toward shelter)
  moveRight: number; // -1..1 (dodge left/right)
  sprintHeld: boolean;
  jumpPressed?: boolean; // Space leap/vault over low fallen beams
  stumbleTimer: number;
  obstacles: HallwayBeamObstacle[];
  halfWidth: number;
  startZ: number;
  diveTriggerZ: number;
  endZ: number;
  dt: number;
}

export interface HallwaySprintResult {
  pos: Vec3;
  vel: Vec3;
  speed: number;
  stumbleTimer: number;
  hitBeamId: string | null;
  reachedDiveZone: boolean;
  progress: number; // 0..1 down the hallway
}

/**
 * Pure, deterministic grounded sprint, lateral dodge, and beam-vault physics for Scene 1A's
 * 28m collapsing farmhouse hallway escape toward the falling wooden almirah.
 */
export function stepHallwaySprint(input: HallwaySprintInput): HallwaySprintResult {
  const dt = clamp(input.dt, 0.0001, 0.05);
  const pos: Vec3 = { ...input.pos };
  const vel: Vec3 = { ...input.vel };
  let stumbleTimer = Math.max(0, input.stumbleTimer - dt);
  let hitBeamId: string | null = null;

  const stumbleMult = stumbleTimer > 0 ? 0.58 : 1.0;
  const forwardIntent = clamp(input.moveForward, -0.35, 1.0);
  const lateralIntent = clamp(input.moveRight, -1.0, 1.0);
  const maxRunSpeed = (input.sprintHeld ? 10.8 : 8.0) * stumbleMult;
  const maxStrafeSpeed = 6.8 * stumbleMult;

  // Always allow brisk forward escape along -Z
  const targetVz = -forwardIntent * maxRunSpeed;
  const targetVx = lateralIntent * maxStrafeSpeed;

  const accel = 14.0;
  const factor = 1 - Math.exp(-accel * dt);
  vel.x += (targetVx - vel.x) * factor;
  vel.z += (targetVz - vel.z) * factor;

  // Crisp Spacebar vault/leap arc over low fallen beams (~1.45m peak height)
  if (input.jumpPressed && pos.y <= 0.04) {
    vel.y = 8.2;
  }
  if (pos.y > 0 || vel.y > 0) {
    vel.y -= 23.0 * dt;
    pos.y += vel.y * dt;
    if (pos.y <= 0) {
      pos.y = 0;
      vel.y = 0;
    }
  } else {
    pos.y = 0;
    vel.y = 0;
  }

  pos.x += vel.x * dt;
  pos.z += vel.z * dt;

  // Keep Kreepa cleanly inside the splintering timber hallway walls
  const usableHalfW = Math.max(0.4, input.halfWidth - PLAYER_RADIUS * 0.85);
  if (pos.x < -usableHalfW) {
    pos.x = -usableHalfW;
    if (vel.x < 0) vel.x = 0;
  } else if (pos.x > usableHalfW) {
    pos.x = usableHalfW;
    if (vel.x > 0) vel.x = 0;
  }

  // Clamp along hallway corridor length
  if (pos.z > input.startZ) {
    pos.z = input.startZ;
    if (vel.z > 0) vel.z = 0;
  } else if (pos.z < input.endZ) {
    pos.z = input.endZ;
    if (vel.z < 0) vel.z = 0;
  }

  // Check fallen ceiling beam collisions:
  // - Vaultable cleanly via Space jump (pos.y >= 0.36 clears the low beam!)
  // - Side-lane beams trigger a dramatic wood-splinter stumble + smooth lateral slide into the open dodge lane
  // - Full-width beams or repeated stumbles shatter/scramble forward so soft-locking is 100% impossible!
  const hitMargin = PLAYER_RADIUS * 0.65;
  for (let i = 0; i < input.obstacles.length; i++) {
    const beam = input.obstacles[i];
    if (!beam.fallen || beam.cleared) continue;
    const zGap = Math.abs(pos.z - beam.z);
    if (zGap < 0.68 && pos.x + hitMargin > beam.minX && pos.x - hitMargin < beam.maxX) {
      if (pos.y >= 0.36) {
        // Clean aerial vault right over the fallen timber!
        beam.cleared = true;
        continue;
      }

      const wasAlreadyStumbling = input.stumbleTimer > 0.02;
      hitBeamId = beam.id;
      stumbleTimer = 0.44;

      const rightGap = usableHalfW - beam.maxX;
      const leftGap = beam.minX - -usableHalfW;
      const hasRightLane = rightGap >= hitMargin * 0.85;
      const hasLeftLane = leftGap >= hitMargin * 0.85;

      if ((hasRightLane || hasLeftLane) && !wasAlreadyStumbling) {
        // Smooth lateral deflection/slide around the beam's edge into the open side dodge lane!
        const pushDir =
          hasRightLane && (!hasLeftLane || rightGap >= leftGap) ? 1 : -1;
        const safeEdgeX =
          pushDir > 0
            ? Math.min(usableHalfW, beam.maxX + hitMargin + 0.14)
            : Math.max(-usableHalfW, beam.minX - hitMargin - 0.14);
        const targetX =
          pushDir > 0
            ? Math.min(safeEdgeX, pos.x + 0.48)
            : Math.max(safeEdgeX, pos.x - 0.48);
        pos.x = clamp(targetX, -usableHalfW, usableHalfW);
        vel.x = pushDir * 7.2;
        // Keep Kreepa sliding cleanly forward/around without pinning or wedging behind the timber
        pos.z = Math.min(input.startZ, beam.z + 0.68);
        vel.z = Math.min(vel.z, -2.2);
      } else {
        // Already stumbling or wall-to-wall beam: scramble/shatter over it so Kreepa NEVER wedges!
        beam.cleared = true;
        vel.y = Math.max(vel.y, 4.6);
        pos.y = Math.max(pos.y, 0.32);
        vel.z = Math.min(vel.z, -4.0);
      }
      break;
    }
  }

  const totalDist = Math.max(1.0, input.startZ - input.diveTriggerZ);
  const progress = clamp((input.startZ - pos.z) / totalDist, 0, 1);

  return {
    pos,
    vel,
    speed: Math.hypot(vel.x, vel.z),
    stumbleTimer,
    hitBeamId,
    reachedDiveZone: pos.z <= input.diveTriggerZ,
    progress,
  };
}

export interface GrappleAnchorCandidate {
  position: Vec3;
  targetTitanId?: string | null;
  targetPart?: 'world' | 'body' | 'nape';
  priorityBonus?: number;
}

export interface SelectedGrappleCandidate {
  position: Vec3;
  distance: number;
  score: number;
  targetTitanId: string | null;
  targetPart: 'world' | 'body' | 'nape';
}

/**
 * Pure deterministic Gas Rig grapple target selector for independent Left ('left'),
 * Right ('right'), or Center ('center') anchor locks.
 * Balances forward camera alignment, requested side bias, height advantage, and range.
 */
export function selectGrappleCandidate(
  origin: Vec3,
  cameraForward: Vec3,
  cameraRight: Vec3,
  candidates: readonly GrappleAnchorCandidate[],
  maxRange: number,
  side: 'left' | 'right' | 'center',
  colliders: readonly AABB[] = [],
): SelectedGrappleCandidate | null {
  const fwdLen = Math.hypot(cameraForward.x, cameraForward.y, cameraForward.z) || 1;
  const fx = cameraForward.x / fwdLen;
  const fy = cameraForward.y / fwdLen;
  const fz = cameraForward.z / fwdLen;

  const rLen = Math.hypot(cameraRight.x, cameraRight.y, cameraRight.z) || 1;
  const rx = cameraRight.x / rLen;
  const ry = cameraRight.y / rLen;
  const rz = cameraRight.z / rLen;

  let best: SelectedGrappleCandidate | null = null;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const dx = c.position.x - origin.x;
    const dy = c.position.y - origin.y;
    const dz = c.position.z - origin.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 3.2 || dist > maxRange) continue;

    const invD = 1 / dist;
    const nx = dx * invD;
    const ny = dy * invD;
    const nz = dz * invD;

    const dotFwd = nx * fx + ny * fy + nz * fz;
    if (dotFwd < 0.22) continue;

    const dotRight = nx * rx + ny * ry + nz * rz;
    if (side === 'left' && dotRight > 0.32) continue;
    if (side === 'right' && dotRight < -0.32) continue;

    // Slight line-of-sight penalty if an intermediate solid collider blocks the cable
    let obstructedPenalty = 0;
    for (let k = 0; k < colliders.length; k++) {
      const hitT = segmentIntersectsAABB(origin, c.position, colliders[k], 0.15);
      if (hitT !== null && hitT > 0.05 && hitT < 0.88) {
        obstructedPenalty = 0.55;
        break;
      }
    }

    const sideFit =
      side === 'left'
        ? clamp(-dotRight * 0.45 + 0.2, -0.35, 0.55)
        : side === 'right'
          ? clamp(dotRight * 0.45 + 0.2, -0.35, 0.55)
          : 0.35 - Math.abs(dotRight) * 0.4;

    const sweetRange = 1 - Math.abs(dist - maxRange * 0.52) / maxRange;
    const elevationBonus = dy > 1.5 ? Math.min(0.32, dy * 0.015) : -0.15;
    const titanBonus = c.targetTitanId ? 0.36 : 0;
    const priority = c.priorityBonus ?? 0;

    const score =
      dotFwd * 2.1 + sideFit + sweetRange * 0.65 + elevationBonus + titanBonus + priority - obstructedPenalty;

    if (!best || score > best.score) {
      best = {
        position: { ...c.position },
        distance: dist,
        score,
        targetTitanId: c.targetTitanId ?? null,
        targetPart: c.targetPart ?? 'world',
      };
    }
  }

  return best;
}



