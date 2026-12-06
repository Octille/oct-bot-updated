import { profileStatsHandler } from './profileStats';
import { bookHandler } from './book';
import { adventureHandler } from './adventure';
import type { ComponentHandler } from '../framework/types';
import { uiHandlers } from '../ui/handlers';
import { catchHandler } from './rob';
import { remindersHandler } from './reminders';
import { dropHandler } from './drops';
import { musicPanelHandler } from './music';
import { rolePanelHandler } from './rolePanel';
import { settingsHandler } from './settings';
import { voteHandler } from './vote';
import { feedbackHandler } from './feedback';
import { winterHandler } from './winter';
import { musicPickHandler } from './musicPick';
import { lyricsHandler } from './lyrics';
import { karaokeHandler } from './karaoke';
import { ttsPanelHandler } from './tts';
import { hintOffHandler, serverWelcomeHandler, starterHandler, welcomeChestHandler } from './welcome';

/** Persistent component handlers (menus, hub, next-step buttons; role panels, drops). */
export const components: ComponentHandler[] = [...uiHandlers, catchHandler, remindersHandler, dropHandler, musicPanelHandler, ttsPanelHandler, rolePanelHandler, settingsHandler, voteHandler, feedbackHandler, winterHandler, musicPickHandler, lyricsHandler, karaokeHandler, starterHandler, welcomeChestHandler, serverWelcomeHandler, hintOffHandler, bookHandler, profileStatsHandler, adventureHandler];
