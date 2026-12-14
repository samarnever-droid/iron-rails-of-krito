import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCameraLookDelta,
  calculateColossusSlamDamage,
  calculateSlashDamage,
  computeChapterRank,
  computeHunterRank,
  computePlayerStats,
  computeSmartSlingSteer,
  evaluateTimedStrikeWindow,
  evaluateTitanStrike,
  getSpellCutSpec,
  resolveCameraSpringArm,
  segmentIntersectsAABB,
  stepOdmPhysics,
  stepSpring,
} from './physics';
import {
  getDefaultSaveData,
  getUpgradeCost,
  purchaseUpgradeInSave,
  unlockSpellInSave,
} from './chapters';
import type { HookState } from './types';

function makeEmptyHook(): HookState {
  return {
    active: false,
    anchor: { x: 0, y: 0, z: 0 },
    ropeLength: 0,
    targetTitanId: null,
    targetPart: 'world',
  };
}

test('computePlayerStats scales correctly with upgrades', () => {
  const base = computePlayerStats({
    gasCapacity: 0,
    winchTorque: 0,
    bladeSteel: 0,
    thrusterOutput: 0,
  });
  const maxed = computePlayerStats({
    gasCapacity: 5,
    winchTorque: 5,
    bladeSteel: 5,
    thrusterOutput: 5,
  });

  assert.equal(base.maxGas, 100);
  assert.ok(maxed.maxGas > base.maxGas);
  assert.ok(maxed.maxHookRange > base.maxHookRange);
  assert.ok(maxed.damageMultiplier > base.damageMultiplier * 1.8);
  assert.ok(maxed.maxSpareBlades > base.maxSpareBlades);
});

test('dual Umbral Rig hooks pull hunter smoothly toward anchor and build aerial speed', () => {
  const stats = computePlayerStats({
    gasCapacity: 1,
    winchTorque: 1,
    bladeSteel: 0,
    thrusterOutput: 1,
  });

  let pos = { x: 0, y: 2, z: 20 };
  let vel = { x: 0, y: 4, z: -4 };
  let gas = stats.maxGas;
  const leftHook: HookState = {
    active: true,
    anchor: { x: -8, y: 24, z: -12 },
    ropeLength: 38,
    targetTitanId: null,
    targetPart: 'world',
  };
  const rightHook: HookState = {
    active: true,
    anchor: { x: 8, y: 24, z: -12 },
    ropeLength: 38,
    targetTitanId: null,
    targetPart: 'world',
  };

  for (let i = 0; i < 30; i++) {
    const res = stepOdmPhysics({
      pos,
      vel,
      grounded: false,
      gas,
      stats,
      moveForward: 1,
      moveRight: 0,
      cameraForward: { x: 0, y: 0.25, z: -0.96 },
      cameraRight: { x: 1, y: 0, z: 0 },
      jumpPressed: false,
      reelHeld: true,
      boostHeld: true,
      leftHook,
      rightHook,
      colliders: [],
      arenaRadius: 92,
      dt: 1 / 60,
    });
    pos = res.pos;
    vel = res.vel;
    gas = res.gas;
  }

  assert.ok(pos.y > 6, `expected hunter to climb rapidly, got y=${pos.y}`);
  assert.ok(pos.z < 12, `expected hunter to travel forward, got z=${pos.z}`);
  assert.ok(Math.hypot(vel.x, vel.y, vel.z) > 18, 'expected high aerial velocity');
  assert.ok(gas < stats.maxGas, 'boosting should consume pressurized aether');
});

test('rooftop AABB landing supports standing on elevated buildings', () => {
  const stats = computePlayerStats({
    gasCapacity: 0,
    winchTorque: 0,
    bladeSteel: 0,
    thrusterOutput: 0,
  });
  const roof = {
    minX: -5,
    maxX: 5,
    minY: 0,
    maxY: 12,
    minZ: -5,
    maxZ: 5,
  };

  const res = stepOdmPhysics({
    pos: { x: 0, y: 12.1, z: 0 },
    vel: { x: 0, y: -10, z: 0 },
    grounded: false,
    gas: 100,
    stats,
    moveForward: 0,
    moveRight: 0,
    cameraForward: { x: 0, y: 0, z: -1 },
    cameraRight: { x: 1, y: 0, z: 0 },
    jumpPressed: false,
    reelHeld: false,
    boostHeld: false,
    leftHook: makeEmptyHook(),
    rightHook: makeEmptyHook(),
    colliders: [roof],
    arenaRadius: 92,
    dt: 0.05,
  });

  assert.equal(res.grounded, true);
  assert.equal(res.pos.y, 12);
});

test('velocity-scaled nape slash deals devastating damage at high speed', () => {
  const slowBody = calculateSlashDamage(10, 1.0, 1.0, false, false);
  const fastNape = calculateSlashDamage(48, 1.0, 1.0, true, true);
  const dullBlade = calculateSlashDamage(48, 0.0, 1.0, true, true);

  assert.ok(fastNape.damage > slowBody.damage * 6);
  assert.equal(fastNape.tier, 'devastating');
  assert.ok(dullBlade.damage < fastNape.damage * 0.4);
});

test('evaluateTitanStrike detects rear nape swoops vs body hits and misses', () => {
  const napePos = { x: 0, y: 9.2, z: -0.6 };
  const bodyPos = { x: 0, y: 6.0, z: 0 };
  const titanForward = { x: 0, y: 0, z: 1 };

  const rearHit = evaluateTitanStrike(
    { x: 0, y: 8.6, z: -1.6 },
    3.2,
    napePos,
    1.5,
    titanForward,
    bodyPos,
    2.4,
  );
  assert.equal(rearHit, 'nape');

  const frontalChest = evaluateTitanStrike(
    { x: 0, y: 5.5, z: 2.2 },
    2.6,
    napePos,
    1.5,
    titanForward,
    bodyPos,
    2.4,
  );
  assert.equal(frontalChest, 'body');

  const miss = evaluateTitanStrike(
    { x: 25, y: 2, z: 25 },
    3.2,
    napePos,
    1.5,
    titanForward,
    bodyPos,
    2.4,
  );
  assert.equal(miss, 'miss');
});

test('campaign rank, forge upgrade economy, and spell unlocks work deterministically', () => {
  assert.equal(computeChapterRank(60, 75, 0, 52), 'S');
  assert.equal(computeChapterRank(90, 75, 25, 34), 'A');
  assert.equal(computeChapterRank(140, 75, 65, 18), 'C');
  assert.equal(computeChapterRank(95, 75, 50, 18), 'B');

  const save = getDefaultSaveData();
  const cost = getUpgradeCost('gasCapacity', 0);
  const upgraded = purchaseUpgradeInSave(save, 'gasCapacity');
  assert.ok(upgraded !== null);
  assert.equal(upgraded.upgrades.gasCapacity, 1);
  assert.equal(upgraded.merit, save.merit - cost);

  const richSave = { ...save, merit: 600 };
  const withCrimson = unlockSpellInSave(richSave, 'crimson_arc');
  assert.ok(withCrimson !== null);
  assert.ok(withCrimson.unlockedSpells.includes('crimson_arc'));
  assert.equal(withCrimson.merit, 600 - 260);
});

test('evaluateTimedStrikeWindow rewards flanking gold sweet-spot and penalizes early/frontal slashes', () => {
  const early = evaluateTimedStrikeWindow(22, true, 42);
  assert.equal(early.quality, 'too_far');
  assert.equal(early.damageMultiplier, 0);

  const frontal = evaluateTimedStrikeWindow(8.5, false, 40);
  assert.equal(frontal.quality, 'front_glancing');
  assert.equal(frontal.damageMultiplier, 0.45);
  assert.equal(frontal.gasRefund, 0);

  const good = evaluateTimedStrikeWindow(13.5, true, 32);
  assert.equal(good.quality, 'good');
  assert.equal(good.damageMultiplier, 1.0);
  assert.equal(good.gasRefund, 5);

  const perfect = evaluateTimedStrikeWindow(7.2, true, 38);
  assert.equal(perfect.quality, 'perfect');
  assert.equal(perfect.damageMultiplier, 1.65);
  assert.equal(perfect.gasRefund, 16);
});

test('hunter rank progression, spell-cut specs, and colossus slam scale cleanly', () => {
  const r0 = computeHunterRank(0);
  assert.equal(r0.title, 'Initiate I');
  assert.equal(r0.canSurpassMasters, false);

  const rMaster = computeHunterRank(2100);
  assert.equal(rMaster.title, 'Master-Slayer');
  assert.equal(rMaster.canSurpassMasters, true);

  const blink = getSpellCutSpec('ash_blink');
  assert.ok(blink.blinkDistance >= 20);

  const arc = getSpellCutSpec('crimson_arc');
  assert.equal(arc.piercesArmor, true);
  assert.ok(arc.slashRadius > blink.slashRadius);

  const lightSlam = calculateColossusSlamDamage(10, 1.0, false);
  const heavySlam = calculateColossusSlamDamage(28, 1.2, true);
  assert.ok(heavySlam > lightSlam * 1.8);
});

test('computeSmartSlingSteer vaults over reachable houses and curves around tall towers instead of sticking', () => {
  const house = { minX: -5, maxX: 5, minY: 0, maxY: 11, minZ: -14, maxZ: -4 };
  const tallTower = { minX: -4, maxX: 4, minY: 0, maxY: 36, minZ: -14, maxZ: -6 };

  assert.ok(
    segmentIntersectsAABB({ x: 0, y: 2, z: 4 }, { x: 0, y: 8, z: -26 }, house) !== null,
    'expected house to block direct line of sight',
  );

  // Reachable 11m house -> rooftop vault above roofline
  const vault = computeSmartSlingSteer({
    playerPos: { x: 0, y: 1, z: 4 },
    playerVel: { x: 0, y: 0, z: -2 },
    targetPos: { x: 0, y: 9, z: -26 },
    flankSign: 1,
    colliders: [house],
  });
  assert.equal(vault.obstructed, true);
  assert.equal(vault.mode, 'vault_roof');
  assert.ok(vault.waypoint.y > house.maxY + 2, 'vault waypoint must clear rooftop');
  assert.ok(vault.steerAccel.y > 20, 'vault must lift hunter cleanly upward');

  // Towering 36m spire -> curves wide around the unobstructed corner
  const curve = computeSmartSlingSteer({
    playerPos: { x: 0, y: 2, z: 4 },
    playerVel: { x: 0, y: 0, z: -12 },
    targetPos: { x: 0, y: 10, z: -26 },
    flankSign: 1,
    colliders: [tallTower],
  });
  assert.equal(curve.obstructed, true);
  assert.equal(curve.mode, 'curve_around');
  assert.ok(Math.abs(curve.waypoint.x) > tallTower.maxX + 2, 'curve waypoint must clear tower edge');

  // Clear sightline -> direct flanking mode
  const direct = computeSmartSlingSteer({
    playerPos: { x: 18, y: 4, z: 4 },
    playerVel: { x: 0, y: 0, z: -14 },
    targetPos: { x: 18, y: 10, z: -26 },
    flankSign: -1,
    colliders: [house],
  });
  assert.equal(direct.obstructed, false);
  assert.equal(direct.mode, 'direct');
});

test('hooked wall collision converts impact into upward parkour wall-slide instead of stalling', () => {
  const stats = computePlayerStats({
    gasCapacity: 0,
    winchTorque: 0,
    bladeSteel: 0,
    thrusterOutput: 0,
  });
  const wall = { minX: -6, maxX: 6, minY: 0, maxY: 16, minZ: -6, maxZ: 0 };
  const hook: HookState = {
    active: true,
    anchor: { x: 0, y: 12, z: -14 },
    ropeLength: 18,
    targetTitanId: 'enemy_0',
    targetPart: 'nape',
  };
  const res = stepOdmPhysics({
    pos: { x: 0, y: 3, z: 0.45 },
    vel: { x: 0, y: 0, z: -16 },
    grounded: false,
    gas: 80,
    stats,
    moveForward: 1,
    moveRight: 0,
    cameraForward: { x: 0, y: 0.2, z: -0.98 },
    cameraRight: { x: 1, y: 0, z: 0 },
    jumpPressed: false,
    reelHeld: true,
    boostHeld: false,
    leftHook: hook,
    rightHook: makeEmptyHook(),
    colliders: [wall],
    arenaRadius: 94,
    dt: 0.016,
  });

  assert.ok(res.vel.y > 7, `expected upward parkour wall-slide boost, got vy=${res.vel.y}`);
});

test('applyCameraLookDelta handles simultaneous horizontal and vertical look without axis lock', () => {
  // Moving pointer right (+dx) turns right (-yaw), moving pointer up (-dy) pitches upward (+pitch)
  const res = applyCameraLookDelta({
    yaw: 0,
    pitch: 0.2,
    dx: 40,
    dy: -30,
    sensitivity: 1.0,
    invertX: false,
    invertY: false,
    scale: 0.004,
  });
  assert.ok(res.yaw < -0.1, `expected simultaneous yaw change, got ${res.yaw}`);
  assert.ok(res.pitch > 0.3, `expected simultaneous upward pitch change, got ${res.pitch}`);

  // Inversion & clamping test
  const inverted = applyCameraLookDelta({
    yaw: 0,
    pitch: 1.1,
    dx: 30,
    dy: 150,
    sensitivity: 2.0,
    invertX: true,
    invertY: true,
    scale: 0.005,
  });
  assert.ok(inverted.yaw > 0, `expected inverted X to flip yaw positive, got ${inverted.yaw}`);
  assert.equal(inverted.pitch, 1.18, 'expected pitch to clamp cleanly at upper bound 1.18');
});

test('resolveCameraSpringArm pulls camera cleanly in front of walls and roofs to prevent clipping', () => {
  const wall = { minX: -6, maxX: 6, minY: 0, maxY: 16, minZ: 4, maxZ: 10 };
  const target = { x: 0, y: 2.2, z: 0 };
  const desiredBehindWall = { x: 0, y: 3.0, z: 12 };

  const resolved = resolveCameraSpringArm(target, desiredBehindWall, [wall], 0.72, 0.85);
  assert.ok(
    resolved.z < wall.minZ,
    `expected camera to pull forward of wall minZ=${wall.minZ}, got z=${resolved.z}`,
  );
  assert.ok(resolved.y >= 0.85, 'camera must remain above minimum ground clearance');

  // Unobstructed desired position remains unchanged
  const clearDesired = { x: 0, y: 4.5, z: -8 };
  const clearResolved = resolveCameraSpringArm(target, clearDesired, [wall], 0.72, 0.85);
  assert.equal(clearResolved.z, clearDesired.z);
});

test('wall-standing engages on mid-air wall press and Space launches an explosive wall-kick', () => {
  const stats = computePlayerStats({
    gasCapacity: 0,
    winchTorque: 0,
    bladeSteel: 0,
    thrusterOutput: 0,
  });
  const dojoWall = { minX: -6, maxX: 6, minY: 0, maxY: 18, minZ: -6, maxZ: 0, isClimbable: true };

  // Mid-air moving forward into the wall engages wall-standing
  const cling = stepOdmPhysics({
    pos: { x: 0, y: 4.5, z: 0.62 },
    vel: { x: 0, y: -2.0, z: -6.0 },
    grounded: false,
    wallStanding: false,
    gas: 80,
    stats,
    moveForward: 1,
    moveRight: 0,
    cameraForward: { x: 0, y: 0, z: -1 },
    cameraRight: { x: 1, y: 0, z: 0 },
    jumpPressed: false,
    reelHeld: false,
    boostHeld: false,
    leftHook: makeEmptyHook(),
    rightHook: makeEmptyHook(),
    colliders: [dojoWall],
    arenaRadius: 94,
    dt: 0.016,
  });

  assert.equal(cling.wallStanding, true, 'expected hunter pressing into wall mid-air to stand/cling on wall');
  assert.equal(cling.wallNormal.z, 1, 'expected wall normal pointing +Z out from wall face');

  // Pressing Jump while wall-standing triggers a Wall-Kick away from wall + upward!
  const kick = stepOdmPhysics({
    pos: cling.pos,
    vel: cling.vel,
    grounded: false,
    wallStanding: true,
    wallNormal: cling.wallNormal,
    gas: cling.gas,
    stats,
    moveForward: 0,
    moveRight: 0,
    cameraForward: { x: 0, y: 0, z: -1 },
    cameraRight: { x: 1, y: 0, z: 0 },
    jumpPressed: true,
    reelHeld: false,
    boostHeld: false,
    leftHook: makeEmptyHook(),
    rightHook: makeEmptyHook(),
    colliders: [dojoWall],
    arenaRadius: 94,
    dt: 0.016,
  });

  assert.equal(kick.wallKicked, true, 'expected wallKicked flag on wall jump');
  assert.equal(kick.wallStanding, false, 'expected wallStanding to release after wall-kick');
  assert.ok(kick.vel.z > 10, `expected outward wall-kick velocity +Z, got vz=${kick.vel.z}`);
  assert.ok(kick.vel.y > 12, `expected strong upward wall-kick impulse, got vy=${kick.vel.y}`);
});

test('stepSpring smoothly converges secondary cloth/hair bones toward target without exploding', () => {
  let val = 0;
  let vel = 0;
  for (let i = 0; i < 60; i++) {
    const next = stepSpring(val, vel, 1.0, 95, 11, 1 / 60);
    val = next.value;
    vel = next.velocity;
  }
  assert.ok(val > 0.92 && val < 1.08, `expected spring to settle cleanly near 1.0, got ${val}`);
});

test('swept sub-stepping prevents tunneling through thin walls at 75 m/s', () => {
  const stats = computePlayerStats({
    gasCapacity: 0,
    winchTorque: 0,
    bladeSteel: 0,
    thrusterOutput: 0,
  });
  const thinWall = { minX: -6, maxX: 6, minY: 0, maxY: 16, minZ: -0.9, maxZ: 0 };

  const res = stepOdmPhysics({
    pos: { x: 0, y: 4, z: 1.0 },
    vel: { x: 0, y: 0, z: -75 },
    grounded: false,
    wallStanding: false,
    gas: 100,
    stats,
    moveForward: 0,
    moveRight: 0,
    cameraForward: { x: 0, y: 0, z: -1 },
    cameraRight: { x: 1, y: 0, z: 0 },
    jumpPressed: false,
    reelHeld: false,
    boostHeld: false,
    leftHook: makeEmptyHook(),
    rightHook: makeEmptyHook(),
    colliders: [thinWall],
    arenaRadius: 94,
    dt: 0.04,
  });

  assert.ok(
    res.pos.z >= thinWall.maxZ + 0.55,
    `expected swept collision to stop hunter on +Z side of thin wall, got z=${res.pos.z}`,
  );
});

test('auto step-up smoothly climbs low 0.6m steps and canal curbs without snagging', () => {
  const stats = computePlayerStats({
    gasCapacity: 0,
    winchTorque: 0,
    bladeSteel: 0,
    thrusterOutput: 0,
  });
  const curb = { minX: -6, maxX: 6, minY: 0, maxY: 0.6, minZ: -6, maxZ: 0 };

  const res = stepOdmPhysics({
    pos: { x: 0, y: 0, z: 0.72 },
    vel: { x: 0, y: 0, z: -10 },
    grounded: true,
    wallStanding: false,
    gas: 100,
    stats,
    moveForward: 1,
    moveRight: 0,
    cameraForward: { x: 0, y: 0, z: -1 },
    cameraRight: { x: 1, y: 0, z: 0 },
    jumpPressed: false,
    reelHeld: false,
    boostHeld: false,
    leftHook: makeEmptyHook(),
    rightHook: makeEmptyHook(),
    colliders: [curb],
    arenaRadius: 94,
    dt: 0.03,
  });

  assert.equal(res.grounded, true, 'expected hunter to remain grounded after stepping up curb');
  assert.ok(res.pos.y >= 0.59, `expected hunter to smoothly step onto y=0.6 curb, got y=${res.pos.y}`);
});

test('magnetic wall-standing holds stationary without falling, climbs with W, and auto-mantles onto rooftop', () => {
  const stats = computePlayerStats({
    gasCapacity: 0,
    winchTorque: 0,
    bladeSteel: 0,
    thrusterOutput: 0,
  });
  const dojoWall = { minX: -6, maxX: 6, minY: 0, maxY: 10, minZ: -6, maxZ: 0 };

  // 1) Release all keys while wall-standing -> must hold position stationary with zero downward fall!
  let state = {
    pos: { x: 0, y: 5.0, z: 0.6 },
    vel: { x: 0, y: 0, z: 0 },
    wallStanding: true,
    wallNormal: { x: 0, y: 0, z: 1 },
    grounded: false,
    gas: 100,
  };
  for (let i = 0; i < 30; i++) {
    const res = stepOdmPhysics({
      pos: state.pos,
      vel: state.vel,
      grounded: state.grounded,
      wallStanding: state.wallStanding,
      wallNormal: state.wallNormal,
      gas: state.gas,
      stats,
      moveForward: 0,
      moveRight: 0,
      cameraForward: { x: 0, y: 0, z: -1 },
      cameraRight: { x: 1, y: 0, z: 0 },
      jumpPressed: false,
      reelHeld: false,
      boostHeld: false,
      leftHook: makeEmptyHook(),
      rightHook: makeEmptyHook(),
      colliders: [dojoWall],
      arenaRadius: 94,
      dt: 1 / 60,
    });
    state = {
      pos: res.pos,
      vel: res.vel,
      wallStanding: res.wallStanding,
      wallNormal: res.wallNormal,
      grounded: res.grounded,
      gas: res.gas,
    };
  }
  assert.equal(state.wallStanding, true, 'expected hunter to remain standing on wall with keys released');
  assert.ok(Math.abs(state.pos.y - 5.0) < 0.08, `expected zero gravity drop while wall-standing, got y=${state.pos.y}`);

  // 2) Hold W to climb straight up to the top edge -> auto-mantles cleanly onto y=10 rooftop!
  for (let i = 0; i < 45; i++) {
    const res = stepOdmPhysics({
      pos: state.pos,
      vel: state.vel,
      grounded: state.grounded,
      wallStanding: state.wallStanding,
      wallNormal: state.wallNormal,
      gas: state.gas,
      stats,
      moveForward: 1,
      moveRight: 0,
      cameraForward: { x: 0, y: 0, z: -1 },
      cameraRight: { x: 1, y: 0, z: 0 },
      jumpPressed: false,
      reelHeld: false,
      boostHeld: false,
      leftHook: makeEmptyHook(),
      rightHook: makeEmptyHook(),
      colliders: [dojoWall],
      arenaRadius: 94,
      dt: 1 / 60,
    });
    state = {
      pos: res.pos,
      vel: res.vel,
      wallStanding: res.wallStanding,
      wallNormal: res.wallNormal,
      grounded: res.grounded,
      gas: res.gas,
    };
    if (state.grounded && state.pos.y >= 9.95) break;
  }
  assert.equal(state.grounded, true, 'expected climbing to top of wall to auto-mantle onto rooftop');
  assert.ok(state.pos.y >= 9.95, `expected hunter standing atop y=10 roof, got y=${state.pos.y}`);
});

test('stepCoyoteJumpBuffer preserves late ledge jumps and early pre-land jump presses', async () => {
  const { stepCoyoteJumpBuffer } = await import('./physics');

  // Walk off a ledge and press jump 0.08s later -> still jumps cleanly!
  let state = stepCoyoteJumpBuffer({ coyoteTimer: 0, jumpBufferTimer: 0 }, true, false, 0.016);
  state = stepCoyoteJumpBuffer(state, false, false, 0.08);
  assert.equal(state.shouldJump, false);
  const coyoteJump = stepCoyoteJumpBuffer(state, false, true, 0.016);
  assert.equal(coyoteJump.shouldJump, true, 'expected coyote-time jump within 0.12s of leaving ledge');

  // Press jump 0.06s before landing -> fires immediately upon touchdown!
  const buffered = stepCoyoteJumpBuffer({ coyoteTimer: 0, jumpBufferTimer: 0 }, false, true, 0.016);
  assert.equal(buffered.shouldJump, false);
  const onLand = stepCoyoteJumpBuffer(buffered, true, false, 0.06);
  assert.equal(onLand.shouldJump, true, 'expected buffered jump to fire on touchdown');
});

test('stepHallwaySprint advances Kreepa down 28m hallway, dodges beams, and reaches almirah dive zone', async () => {
  const { stepHallwaySprint } = await import('./physics');
  const obstacles = [
    { id: 'beam_0', z: -8, minX: -1.8, maxX: 0.2, fallen: true },
    { id: 'beam_1', z: -15, minX: -0.2, maxX: 1.8, fallen: true },
  ];

  // Sprinting straight into beam_0 triggers stumble and nudges toward open right side
  const hitRes = stepHallwaySprint({
    pos: { x: -0.5, y: 0, z: -7.5 },
    vel: { x: 0, y: 0, z: -9 },
    moveForward: 1,
    moveRight: 0,
    sprintHeld: true,
    stumbleTimer: 0,
    obstacles,
    halfWidth: 1.8,
    startZ: 0,
    diveTriggerZ: -21.5,
    endZ: -24,
    dt: 0.03,
  });
  assert.equal(hitRes.hitBeamId, 'beam_0');
  assert.ok(hitRes.stumbleTimer > 0.3, 'expected stumble timer after clipping fallen beam');

  // Weaving around beams cleanly reaches the almirah dive trigger zone
  let pos = { x: 0.9, y: 0, z: 0 };
  let vel = { x: 0, y: 0, z: 0 };
  let stumble = 0;
  let reached = false;
  for (let i = 0; i < 180; i++) {
    const moveRight = pos.z > -11 ? 0.8 : -0.9;
    const res = stepHallwaySprint({
      pos,
      vel,
      moveForward: 1,
      moveRight,
      sprintHeld: true,
      stumbleTimer: stumble,
      obstacles,
      halfWidth: 1.8,
      startZ: 0,
      diveTriggerZ: -21.5,
      endZ: -24,
      dt: 1 / 60,
    });
    pos = res.pos;
    vel = res.vel;
    stumble = res.stumbleTimer;
    if (res.reachedDiveZone) {
      reached = true;
      break;
    }
  }
  assert.equal(reached, true, `expected Kreepa to reach dive zone z<=-21.5, ended at z=${pos.z}`);
});

test('stepHallwaySprint never wedges behind fallen beams on pure W+Shift and allows Space jumping over beams', async () => {
  const { stepHallwaySprint } = await import('./physics');

  // 1. Holding ONLY W+Shift (no A/D dodge) against alternating AND full-width fallen beams still reaches 100%!
  const obstacles = [
    { id: 'beam_0', z: -10.5, minX: -1.85, maxX: -0.05, fallen: true },
    { id: 'beam_1', z: -16.5, minX: 0.05, maxX: 1.85, fallen: true },
    { id: 'beam_full', z: -19.5, minX: -1.85, maxX: 1.85, fallen: true },
  ];
  let pos = { x: 0, y: 0, z: -2.2 };
  let vel = { x: 0, y: 0, z: 0 };
  let stumble = 0;
  let reached = false;
  for (let i = 0; i < 360; i++) {
    const res = stepHallwaySprint({
      pos,
      vel,
      moveForward: 1,
      moveRight: 0,
      sprintHeld: true,
      stumbleTimer: stumble,
      obstacles,
      halfWidth: 1.85,
      startZ: -1.6,
      diveTriggerZ: -21.5,
      endZ: -23.6,
      dt: 1 / 60,
    });
    pos = res.pos;
    vel = res.vel;
    stumble = res.stumbleTimer;
    if (res.reachedDiveZone) {
      reached = true;
      break;
    }
  }
  assert.equal(reached, true, `expected pure W+Shift to never wedge behind beams, ended at z=${pos.z}`);

  // 2. Pressing Space cleanly vaults over a fallen beam directly in Kreepa's lane with zero stumble
  const vaultObs = [{ id: 'beam_vault', z: -10.5, minX: -1.85, maxX: 1.85, fallen: true }];
  let vPos = { x: 0, y: 0, z: -8.6 };
  let vVel = { x: 0, y: 0, z: -10.0 };
  let vHit: string | null = null;
  let peakY = 0;
  for (let i = 0; i < 45; i++) {
    const res = stepHallwaySprint({
      pos: vPos,
      vel: vVel,
      moveForward: 1,
      moveRight: 0,
      sprintHeld: true,
      jumpPressed: i === 0,
      stumbleTimer: 0,
      obstacles: vaultObs,
      halfWidth: 1.85,
      startZ: -1.6,
      diveTriggerZ: -21.5,
      endZ: -23.6,
      dt: 1 / 60,
    });
    vPos = res.pos;
    vVel = res.vel;
    peakY = Math.max(peakY, vPos.y);
    if (res.hitBeamId) vHit = res.hitBeamId;
  }
  assert.ok(peakY > 0.8, `expected Space jump peak > 0.8m, got ${peakY}`);
  assert.equal(vHit, null, 'expected Space jump to vault cleanly over fallen beam without stumbling');
  assert.ok(vPos.z < -11.5, `expected Kreepa past z=-11.5 after vault, got z=${vPos.z}`);
});

test('selectGrappleCandidate separates left and right anchors cleanly within range', async () => {
  const { selectGrappleCandidate } = await import('./physics');
  const candidates = [
    { position: { x: -12, y: 16, z: -20 }, targetPart: 'world' as const },
    { position: { x: 12, y: 16, z: -20 }, targetPart: 'world' as const },
    { position: { x: 0, y: 10, z: 25 }, targetPart: 'world' as const }, // behind player
  ];

  const left = selectGrappleCandidate(
    { x: 0, y: 2, z: 0 },
    { x: 0, y: 0.2, z: -0.98 },
    { x: 1, y: 0, z: 0 },
    candidates,
    58,
    'left',
  );
  const right = selectGrappleCandidate(
    { x: 0, y: 2, z: 0 },
    { x: 0, y: 0.2, z: -0.98 },
    { x: 1, y: 0, z: 0 },
    candidates,
    58,
    'right',
  );

  assert.ok(left && left.position.x < 0, 'expected left hook candidate on negative X side');
  assert.ok(right && right.position.x > 0, 'expected right hook candidate on positive X side');
});

test('stepHallwaySprint never wedges even when steering directly into a blocked beam lane and always reaches 100%', async () => {
  const { stepHallwaySprint } = await import('./physics');
  const obstacles = [
    { id: 'beam_0', z: -10.5, minX: -1.85, maxX: -0.05, fallen: true },
    { id: 'beam_1', z: -16.5, minX: 0.05, maxX: 1.85, fallen: true },
    { id: 'beam_2', z: -20.2, minX: -1.85, maxX: -0.05, fallen: true },
  ];

  // Worst-case player input: holding W + steering INTO the blocked left wall against beam_0 and beam_2
  let pos = { x: -0.9, y: 0, z: -2.2 };
  let vel = { x: 0, y: 0, z: 0 };
  let stumble = 0;
  let reached = false;
  for (let i = 0; i < 400; i++) {
    const res = stepHallwaySprint({
      pos,
      vel,
      moveForward: 1,
      moveRight: -0.6,
      sprintHeld: false,
      stumbleTimer: stumble,
      obstacles,
      halfWidth: 1.85,
      startZ: -1.6,
      diveTriggerZ: -21.5,
      endZ: -23.6,
      dt: 1 / 60,
    });
    pos = res.pos;
    vel = res.vel;
    stumble = res.stumbleTimer;
    if (res.reachedDiveZone) {
      reached = true;
      break;
    }
  }
  assert.equal(reached, true, `expected Kreepa to never wedge even while holding W+A, ended at z=${pos.z}`);
});

test('StoryDirector.skipScene skips Scene 3 intro dialogue into live gameplay_wait with Gas Rig (never victory), while skipping Act I scenes advances to next chapter', async () => {
  const { EventBus } = await import('../core/EventBus');
  const { StoryDirector } = await import('../story/StoryDirector');

  const bus = new EventBus();
  const story = new StoryDirector(bus);
  const completed: Array<{ chapterId: string; nextChapterId: string | null }> = [];
  story.onSceneComplete((ev) => {
    completed.push({ chapterId: ev.chapterId, nextChapterId: ev.nextChapterId });
  });

  // 1. Scene 3: skipping intro dialogue enters playable Phase 3.1 (gameplay_wait, not complete!)
  story.loadChapter('scene_3_garrison_yard', { autoStart: true });
  assert.equal(story.getMode(), 'dialogue');
  assert.equal(story.isBlockingGameplay(), true);

  story.skipScene();
  const s3Snap = story.getSnapshot();
  assert.equal(s3Snap.mode, 'gameplay_wait', 'expected Scene 3 skipScene to enter playable gameplay_wait');
  assert.equal(s3Snap.isBlockingGameplay, false, 'expected Scene 3 skipScene to unblock player controls');
  assert.equal(s3Snap.flags.hasGasRig, true, 'expected Scene 3 skipScene to equip Gas Rig for Phase 3.1');
  assert.equal(completed.length, 0, 'expected Scene 3 skipScene NOT to complete chapter / trigger victory');

  // 2. Scene 1A: skipping purely narrative scene advances cleanly to Scene 1B
  story.loadChapter('scene_1a_krito_feast', { autoStart: true });
  story.skipScene();
  assert.equal(completed.length, 1);
  assert.equal(completed[0].chapterId, 'scene_1a_krito_feast');
  assert.equal(completed[0].nextChapterId, 'scene_1b_railway_rubble');

  story.dispose();
});
