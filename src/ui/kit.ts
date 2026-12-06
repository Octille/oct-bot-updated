import type { AttachmentBuilder } from 'discord.js';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  type EmbedBuilder,
  type MessageActionRowComponentBuilder,
} from 'discord.js';
import { makeId } from '../lib/customId';
import type { Profile } from '../services/economy';

/**
 * Menu building blocks. Every menu screen is a pure function of (path, profile) → Payload, and the
 * path lives in the button's custom ID, so menus survive restarts and Back is just the parent path.
 *
 * Button order everywhere: [Back] (grey) → other navigation (grey) → main action (green) → cancel (red).
 * Buttons are text only; an icon is allowed only on main actions and hub activities (never on Back/Menu/Prev/Next).
 * Exception: the music panel's transport controls are icon-only, with grey icons on grey buttons (music/panel.ts).
 */

export type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
export interface Payload {
  embeds: EmbedBuilder[];
  components: Row[];
  /** Pictures the embeds use (item art). Screens always replace the message's attachments, so none linger. */
  files?: AttachmentBuilder[];
  attachments?: [];
}

/** Where a menu was opened from: the /menu hub (Back returns there) or a slash command. */
export type Origin = 'h' | 'c';

export interface ScreenCtx {
  owner: string;
  origin: Origin;
  profile: Profile;
  userName: string;
  /** Result of the last action, shown at the top. */
  note?: string;
  /** The viewer's server permissions (bitfield string), when known. Used to hide admin commands. */
  permissions?: string | null;
  /** Whether gambling is allowed here (false in DMs and where a server switched it off). Unknown = shown. */
  gambling?: boolean;
  /** This week's raid in this server (the journal's goal), when known. */
  raid?: { name: string; emoji: string; hp: number; maxHp: number } | null;
  /** The server's name (your town on Oct's Island, /map), when there is one. */
  town?: string;
}

/** Labels stay short so they aren't cut off on mobile; details go in the embed. */
export const MAX_LABEL = 30;
/** Select menus show at most this many options before paging or filtering. */
export const MAX_OPTIONS = 10;

export function fit(label: string, max = MAX_LABEL): string {
  return label.length <= max ? label : `${label.slice(0, max - 1)}…`;
}

/** Select-menu base whose option values are whole screen paths (the hub's "More…" menu). */
export const MORE = 'more';

export const ids = {
  /** Navigate to a screen. */
  nav: (owner: string, origin: Origin, path: string) => makeId('ui', owner, origin, path),
  /** A select menu that navigates: the chosen value is appended to `path`. (Distinct from nav so it never clashes with a Back button.) */
  pick: (owner: string, origin: Origin, path: string) => makeId('ui', owner, origin, path, 'pick'),
  /** Do something, then show a screen. */
  act: (owner: string, origin: Origin, path: string, action: string, ...args: (string | number)[]) =>
    makeId('ua', owner, origin, path, action, ...args),
  /** Start an activity or open the hub as a new message. */
  go: (owner: string, target: string, ...args: (string | number)[]) => makeId('go', owner, target, ...args),
};

export const MAIN = ButtonStyle.Success;
/** The hub's one suggested activity. */
export const SUGGESTED = ButtonStyle.Primary;
export const NAV = ButtonStyle.Secondary;
export const DANGER = ButtonStyle.Danger;

export function btn(customId: string, label: string, style: ButtonStyle, opts: { emoji?: string; disabled?: boolean } = {}): ButtonBuilder {
  const b = new ButtonBuilder().setCustomId(customId).setLabel(fit(label)).setStyle(style).setDisabled(!!opts.disabled);
  if (opts.emoji) b.setEmoji(opts.emoji);
  return b;
}

export function row(...components: MessageActionRowComponentBuilder[]): Row {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(components);
}

/** Discord's limit: an action row holds 1–5 buttons (a select menu fills a whole row). */
export const ROW_MAX = 5;
/**
 * Any number of buttons as action rows: split at 5, never an empty row (0 buttons → no rows).
 * Use this whenever a row's length depends on data; a select menu always gets a row of its own.
 */
export function rows(...components: MessageActionRowComponentBuilder[]): Row[] {
  const out: Row[] = [];
  let cur: MessageActionRowComponentBuilder[] = [];
  const flush = () => { if (cur.length) out.push(row(...cur)); cur = []; };
  for (const c of components) {
    if (c instanceof StringSelectMenuBuilder) { flush(); out.push(row(c)); continue; }
    cur.push(c);
    if (cur.length === ROW_MAX) flush();
  }
  flush();
  return out;
}

export interface Option {
  label: string;
  value: string;
  description?: string;
  emoji?: string;
  default?: boolean;
}

export function select(customId: string, placeholder: string, options: Option[]): Row {
  const menu = new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder(fit(placeholder, 100)).addOptions(
    options.map((o) => ({
      label: fit(o.label, 100),
      value: o.value,
      description: o.description ? fit(o.description, 100) : undefined,
      emoji: o.emoji ? parseEmoji(o.emoji) : undefined,
      default: o.default,
    })),
  );
  return row(menu);
}

/**
 * The Back button: to the parent screen, or for top-level screens back to the hub
 * (when opened from it) or a Menu button that opens the hub.
 */
export function back(ctx: Pick<ScreenCtx, 'owner' | 'origin'>, parent: string | null): ButtonBuilder {
  if (parent) return btn(ids.nav(ctx.owner, ctx.origin, parent), 'Back', NAV);
  if (ctx.origin === 'h') return btn(ids.nav(ctx.owner, 'h', 'hub'), 'Back', NAV);
  return btn(ids.go(ctx.owner, 'menu'), 'Menu', NAV);
}

/** `<:name:id>` → { id, name }; anything else is a unicode emoji. */
export function parseEmoji(emoji: string): { id: string; name: string } | { name: string } {
  const m = /^<a?:(\w+):(\d+)>$/.exec(emoji);
  return m ? { name: m[1]!, id: m[2]! } : { name: emoji };
}
