import { env } from '../config/env';

/**
 * The links OctBot shows, all through the website (SITE_URL) so they match it: octbot.xyz/invite,
 * /support and /vote forward to Discord's invite page, the support server and the top.gg vote page.
 */
const site = env.SITE_URL.replace(/\/$/, '');

/** Where players get help (shown in /help, /feedback and the legal pages). */
export const SUPPORT_SERVER = `${site}/support`;
/** Adds OctBot to a server. */
export const INVITE_URL = `${site}/invite`;
/** Forwards to the developer's inbox. */
export const SUPPORT_EMAIL = 'support@octbot.xyz';
