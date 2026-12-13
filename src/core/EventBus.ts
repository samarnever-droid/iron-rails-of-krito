import type {
  ChapterId,
  DialogueDisplayState,
  GamePhase,
  InteractiveBeatId,
  QteDisplayState,
  SceneEnvironmentId,
  SpellCutId,
  TitanArchetype,
  Vec3,
} from '../game/types';

export type MusicMood =
  | 'title_theme'
  | 'krito_warmth'
  | 'stampede_dread'
  | 'rubble_cannons'
  | 'armored_train'
  | 'garrison_drill'
  | 'breach_combat'
  | 'victory_stinger'
  | 'defeat_stinger';

export type AmbiencePreset =
  | 'none'
  | 'farmhouse_hearth'
  | 'collapse_rumble'
  | 'canyon_dusk_ash'
  | 'moving_train_car'
  | 'garrison_wind';

export interface StoryCameraCuePayload {
  shotId: string;
  position: Vec3;
  target: Vec3;
  fov?: number;
  dutchRollDeg?: number;
  shake?: number;
  blendSec?: number;
}

export interface GameEventMap {
  // Lifecycle & Scene
  'scene:load': { chapterId: ChapterId; envId: SceneEnvironmentId };
  'scene:ready': { chapterId: ChapterId };
  'phase:change': { prev: GamePhase; next: GamePhase };
  'music:mood': { mood: MusicMood; fadeSec?: number };
  'ambience:set': { preset: AmbiencePreset; intensity?: number };

  // Story & Interactive Beats
  'story:dialogue': { state: DialogueDisplayState | null };
  'story:qte': { state: QteDisplayState | null };
  'story:beatTrigger': {
    beatId: InteractiveBeatId;
    phase: 'start' | 'success' | 'retry' | 'complete';
  };
  'story:beatPrompt': { state: QteDisplayState | null };
  'story:cameraCue': StoryCameraCuePayload;
  'story:vfxCue': { cue: string; position?: Vec3; intensity?: number };
  'story:audioCue': { cue: string; speaker?: string; volume?: number };
  'story:sceneComplete': { chapterId: ChapterId; nextChapterId: ChapterId | null };
  'story:tremor': { intensity: number; durationSec: number };
  'story:beamFall': { position: Vec3; beamIndex: number };
  'story:almirahCrash': { position: Vec3 };
  'story:doorSlam': { position: Vec3 };
  'story:codexUnlock': { entryId: string };

  // Gas Rig & Traversal
  'rig:hookFire': { side: 'left' | 'right'; origin: Vec3; anchor: Vec3; onTitan: boolean };
  'rig:hookRelease': { side: 'left' | 'right' };
  'rig:boostStart': { position: Vec3; dir: Vec3 };
  'rig:boostStop': Record<string, never>;
  'rig:wallKick': { position: Vec3; normal: Vec3 };
  'rig:landing': { position: Vec3; speed: number; skid: boolean };
  'rig:ringPass': { position: Vec3; ringIndex: number; totalRings: number };
  'rig:resupply': { position: Vec3 };

  // Combat, Blades, Titans, Ahil & Railway Artillery
  'combat:slash': { origin: Vec3; dir: Vec3; speed: number; isSpell?: SpellCutId };
  'combat:hit': {
    position: Vec3;
    normal: Vec3;
    damage: number;
    tier: 'normal' | 'crit' | 'devastating';
    isNape: boolean;
    targetId: string;
  };
  'combat:kill': { position: Vec3; archetype: TitanArchetype; isBoss: boolean };
  'combat:bladeReload': { spareRemaining: number };
  'combat:playerHurt': { damage: number; sourcePos: Vec3; cause: string };
  'combat:titanTelegraph': {
    position: Vec3;
    radius: number;
    attackType: 'lunge' | 'sweep' | 'slam' | 'grab';
    durationSec: number;
  };
  'combat:titanSlam': { position: Vec3; radius: number };
  'combat:sabotageTrap': {
    position: Vec3;
    valveId: string;
    state: 'armed' | 'erupting' | 'destroyed';
  };
  'cannon:charge': { muzzlePos: Vec3; dir: Vec3; turretIndex: number };
  'cannon:fire': { muzzlePos: Vec3; dir: Vec3; impactPos: Vec3; turretIndex: number };
  'cannon:impact': { position: Vec3; radius: number };

  // Kinesthetic Game Feel
  'feel:hitstop': { durationMs: number; timeScale?: number };
  'feel:shake': { trauma: number };
  'feel:fovPunch': { degrees: number };
  'feel:impactPost': {
    mode: 'shockwave' | 'slash_cut' | 'eclipse' | 'cannon_blast' | 'heat_haze';
    worldPos?: Vec3;
    strength?: number;
  };

  // UI Intents (dispatched by UI components -> handled by GameCoordinator)
  'ui:click': { tone?: 'confirm' | 'cancel' | 'hover' | 'steel' };
  'ui:startChapter': { chapterId: ChapterId };
  'ui:advanceDialogue': Record<string, never>;
  'ui:skipCutscene': Record<string, never>;
  'ui:qteAction': Record<string, never>;
  'ui:pauseToggle': Record<string, never>;
  'ui:restart': Record<string, never>;
  'ui:returnTitle': Record<string, never>;
}

export type GameEventKey = keyof GameEventMap;
export type EventHandler<TPayload> = (payload: TPayload) => void;

interface ListenerSlot<TPayload> {
  handler: EventHandler<TPayload>;
  once: boolean;
}

/**
 * Lightweight, allocation-conscious typed cross-system event bus.
 * Safe against listeners subscribing/unsubscribing during dispatch.
 */
export class EventBus<TMap extends object = GameEventMap> {
  private readonly channels = new Map<keyof TMap, Array<ListenerSlot<unknown>>>();

  on<K extends keyof TMap>(event: K, handler: EventHandler<TMap[K]>): () => void {
    let list = this.channels.get(event);
    if (!list) {
      list = [];
      this.channels.set(event, list);
    }
    list.push({ handler: handler as EventHandler<unknown>, once: false });
    return () => this.off(event, handler);
  }

  once<K extends keyof TMap>(event: K, handler: EventHandler<TMap[K]>): () => void {
    let list = this.channels.get(event);
    if (!list) {
      list = [];
      this.channels.set(event, list);
    }
    list.push({ handler: handler as EventHandler<unknown>, once: true });
    return () => this.off(event, handler);
  }

  off<K extends keyof TMap>(event: K, handler: EventHandler<TMap[K]>): void {
    const list = this.channels.get(event);
    if (!list) return;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].handler === (handler as EventHandler<unknown>)) {
        list.splice(i, 1);
      }
    }
    if (list.length === 0) {
      this.channels.delete(event);
    }
  }

  emit<K extends keyof TMap>(event: K, payload: TMap[K]): void {
    const list = this.channels.get(event);
    if (!list || list.length === 0) return;

    // Iterate over a shallow index bound; remove `once` slots cleanly.
    const len = list.length;
    const toInvoke = len === 1 ? list : list.slice();
    for (let i = 0; i < toInvoke.length; i++) {
      const slot = toInvoke[i];
      if (slot.once) {
        this.off(event, slot.handler as EventHandler<TMap[K]>);
      }
      slot.handler(payload);
    }
  }

  listenerCount<K extends keyof TMap>(event?: K): number {
    if (event !== undefined) {
      return this.channels.get(event)?.length ?? 0;
    }
    let total = 0;
    for (const list of this.channels.values()) {
      total += list.length;
    }
    return total;
  }

  clear<K extends keyof TMap>(event?: K): void {
    if (event !== undefined) {
      this.channels.delete(event);
      return;
    }
    this.channels.clear();
  }
}

export function createEventBus(): EventBus<GameEventMap> {
  return new EventBus<GameEventMap>();
}

/** Shared default bus instance for cross-subsystem wiring. */
export const gameEvents = createEventBus();
