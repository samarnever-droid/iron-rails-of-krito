import type { ChapterId } from '../game/types';
import type { AssetRegistry } from '../assets/AssetRegistry';
import type { EventBus, GameEventMap } from '../core/EventBus';
import type { SeededRng } from '../core/SeededRng';
import type { IRailScene } from './SceneUtils';
import { TitleBackdropScene } from './TitleBackdropScene';
import { Scene1AKritoFeast } from './Scene1AKritoFeast';
import { Scene1BRailwayRubble } from './Scene1BRailwayRubble';
import { Scene2ArmoredTrain } from './Scene2ArmoredTrain';
import { Scene3GarrisonYard } from './Scene3GarrisonYard';
import { FrontierModesScene } from './FrontierModesScene';

export {
  type IGameScene,
  type GrappleAnchorPoint,
  type FlightRingTarget,
  type SupplyStation,
} from './SceneContract';
export {
  createTexturedGround,
  extractObjectAABB,
  makeCenteredAABB,
  type IRailScene,
} from './SceneUtils';
export { TitleBackdropScene } from './TitleBackdropScene';
export { Scene1AKritoFeast } from './Scene1AKritoFeast';
export { Scene1BRailwayRubble } from './Scene1BRailwayRubble';
export { Scene2ArmoredTrain } from './Scene2ArmoredTrain';
export {
  Scene3GarrisonYard,
  type GarrisonPhase,
  type GarrisonRelicProp,
  type SabotageValveProp,
} from './Scene3GarrisonYard';
export { FrontierModesScene, type FrontierModeId } from './FrontierModesScene';

export function createTitleBackdropScene(
  assets: AssetRegistry,
  bus: EventBus<GameEventMap>,
  rng: SeededRng,
): TitleBackdropScene {
  return new TitleBackdropScene(assets, bus, rng);
}

export function createSceneForChapter(
  chapterId: ChapterId,
  assets: AssetRegistry,
  bus: EventBus<GameEventMap>,
  rng: SeededRng,
): IRailScene {
  switch (chapterId) {
    case 'scene_1a_krito_feast':
      return new Scene1AKritoFeast(assets, bus, rng);
    case 'scene_1b_railway_rubble':
      return new Scene1BRailwayRubble(assets, bus, rng);
    case 'scene_2_armored_train':
      return new Scene2ArmoredTrain(assets, bus, rng);
    case 'scene_3_garrison_yard':
      return new Scene3GarrisonYard(assets, bus, rng);
    case 'mode_training_yard':
    case 'mode_canyon_breach':
    case 'mode_endless_hunt':
      return new FrontierModesScene(chapterId, assets, bus, rng);
  }
}
