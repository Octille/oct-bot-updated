import { gardenScreen } from './screens/garden';
import { adventureScreen } from './screens/adventure';
import { mapScreen } from './screens/map';
import { craftScreen } from './screens/craft';
import type { Payload, ScreenCtx } from './kit';
import type { ScreenModule } from './screens/types';
import { hub } from './screens/hub';
import { shop } from './screens/shop';
import { inventory } from './screens/inventory';
import { wardrobe } from './screens/wardrobe';
import { balance } from './screens/balance';
import { job } from './screens/job';
import { fishdex } from './screens/fishdex';
import { help } from './screens/help';
import { jail } from './screens/jail';
import { achievementsScreen } from './screens/achievements';
import { prestigeScreen } from './screens/prestige';
import { casino } from './screens/casino';
import { questsScreen } from './screens/quests';
import { petScreen } from './screens/pet';
import { businessScreen } from './screens/business';
import { progressScreen } from './screens/progress';

/** Screen modules by the first segment of their path. */
export const screens: Record<string, ScreenModule> = {
  hub, shop, inv: inventory, wardrobe, bal: balance, job, dex: fishdex, help, jail, ach: achievementsScreen, prestige: prestigeScreen, casino, quests: questsScreen, pet: petScreen, biz: businessScreen, progress: progressScreen, craft: craftScreen, garden: gardenScreen, adv: adventureScreen, map: mapScreen,
};

export function moduleFor(path: string): ScreenModule {
  return screens[path.split('.')[0] ?? ''] ?? hub;
}

export function render(path: string, ctx: ScreenCtx): Payload {
  const p = moduleFor(path).render(path.split('.'), ctx);
  // Replace the message's attachments every time, so a picture from the last screen doesn't stay behind
  return { ...p, files: p.files ?? [], attachments: [] };
}
