import type { ChapterId, ChapterTitanSpawn, Vec3 } from '../game/types';
import { getChapterById } from '../game/chapters';
import type { AssetRegistry } from '../assets/AssetRegistry';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { SeededRng } from '../core/SeededRng';
import { TitanEntity } from '../entities/TitanEntity';
import { Scene3GarrisonYard } from './Scene3GarrisonYard';

export type FrontierModeId = 'mode_training_yard' | 'mode_canyon_breach' | 'mode_endless_hunt';

/**
 * Replayable standalone Frontier Modes built on the high-speed Southern Garrison & Canyon Railway arena:
 * - `mode_training_yard`: Aerial Flight Ring Time Trial + respawnable Timber Titan Dummies
 * - `mode_canyon_breach`: Fortified Canyon Railway Defense with escalating Runner/Stalker/Colossus waves
 * - `mode_endless_hunt`: Infinite escalating Southern Stampede waves for Merit & Hunter XP farming
 */
export class FrontierModesScene extends Scene3GarrisonYard {
  readonly modeId: FrontierModeId;
  waveNumber = 1;

  private readonly modeAssets: AssetRegistry;
  private readonly modeBus: EventBus<GameEventMap>;

  constructor(
    modeId: ChapterId,
    assets: AssetRegistry,
    bus: EventBus<GameEventMap>,
    rng: SeededRng,
  ) {
    super(assets, bus, rng);
    this.modeId =
      modeId === 'mode_training_yard' || modeId === 'mode_canyon_breach' || modeId === 'mode_endless_hunt'
        ? modeId
        : 'mode_canyon_breach';
    this.modeAssets = assets;
    this.modeBus = bus;

    // Frontier modes start immediately equipped with Gas Rig & Twin Blades and Armored Train ready!
    this.claimGasRig();
    this.claimBlades();
    this.phase = this.modeId === 'mode_training_yard' ? 1 : 4;

    if (this.modeId !== 'mode_training_yard') {
      for (const ring of this.flightRings) {
        ring.mesh.visible = false;
        ring.passed = true;
      }
    }
  }

  /** Builds the initial Titan / Dummy roster from `CHAPTERS` config for this Frontier mode. */
  createInitialWave(rng: SeededRng): TitanEntity[] {
    const cfg = getChapterById(this.modeId);
    return this.instantiateSpawns(cfg.titans, 1, rng);
  }

  /** Spawns an escalating endless-hunt wave with Runners, Stalkers, and periodic Colossi. */
  createEndlessWave(wave: number, rng: SeededRng): TitanEntity[] {
    this.waveNumber = wave;
    const spawns: ChapterTitanSpawn[] = [];
    const runnerCount = Math.min(6, 2 + Math.floor(wave * 0.8));
    const stalkerCount = Math.min(4, Math.floor((wave + 1) * 0.5));

    for (let i = 0; i < runnerCount; i++) {
      const angle = rng.range(-Math.PI * 0.42, Math.PI * 0.42);
      const dist = rng.range(42, 66);
      spawns.push({
        archetype: 'titan_runner',
        x: Math.sin(angle) * dist,
        z: -Math.cos(angle) * dist,
        height: rng.range(7.2, 8.6),
        patrolRadius: 24,
      });
    }

    for (let i = 0; i < stalkerCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      spawns.push({
        archetype: 'titan_stalker',
        x: side * rng.range(18, 38),
        z: -rng.range(48, 68),
        height: rng.range(9.8, 11.2),
        patrolRadius: 26,
      });
    }

    // Spawn an Armored Breach Colossus on every odd wave >= 1 (or every 2nd wave)
    if (wave === 1 || wave % 2 === 0) {
      spawns.push({
        archetype: 'titan_colossus',
        x: rng.range(-10, 10),
        z: -68,
        height: 15.0 + Math.min(2.0, wave * 0.25),
        patrolRadius: 22,
        name: `WAVE ${wave} BREACH COLOSSUS`,
      });
    }

    return this.instantiateSpawns(spawns, wave, rng);
  }

  private instantiateSpawns(
    spawns: ChapterTitanSpawn[],
    wave: number,
    rng: SeededRng,
  ): TitanEntity[] {
    const out: TitanEntity[] = [];
    for (let i = 0; i < spawns.length; i++) {
      const sp = spawns[i];
      out.push(
        new TitanEntity(
          {
            id: `${this.modeId}_w${wave}_t${i}`,
            archetype: sp.archetype,
            position: { x: sp.x, y: 0, z: sp.z } as Vec3,
            height: sp.height,
            patrolRadius: sp.patrolRadius,
            name: sp.name,
          },
          this.modeAssets,
          this.modeBus,
          rng.fork(`${this.modeId}_${wave}_${i}`),
        ),
      );
    }
    return out;
  }
}
