import { MessageFlags, type ButtonInteraction, type User } from 'discord.js';
import { gamblingEnabled } from '../services/gambling';
import { noteUse } from '../services/commandStats';
import { currentRaid } from '../services/raids';
import { bosses } from '../content/events';
import { defineComponent, type ComponentHandler } from '../framework/types';
import { getProfile, type Profile } from '../services/economy';
import { icon } from '../lib/icons';
import { launchCommand } from '../framework/launch';
import { activities } from './activities';
import { hubExpired } from './screens/hub';
import { moduleFor, render } from './screens';
import { MORE, type Origin, type Payload, type ScreenCtx } from './kit';

function ctxFor(user: User, origin: Origin, profile: Profile, note?: string, permissions?: string | null, town?: string): ScreenCtx {
  return { owner: user.id, origin, profile, userName: user.globalName ?? user.username, note, permissions, town };
}

/** Gambling is allowed in servers that haven't switched it off, never in DMs. Cached per server. */
async function gamblingHere(guildId: string | null): Promise<boolean> {
  return guildId ? gamblingEnabled(guildId) : false;
}

async function hubPayload(user: User, profile: Profile, guildId: string | null, note?: string): Promise<Payload> {
  noteUse('journal.open', { userId: user.id, guildId });
  return render('hub', { ...ctxFor(user, 'h', profile, note), gambling: await gamblingHere(guildId), raid: await raidHere(guildId) });
}

/** This week's raid here, for the journal (null outside servers, or when there's none or it's over). */
async function raidHere(guildId: string | null): Promise<ScreenCtx['raid']> {
  if (!guildId) return null;
  try {
    const r = await currentRaid(guildId);
    const boss = r && r.status === 'active' ? bosses.find((b) => b.id === r.bossId) : null;
    return r && boss ? { name: boss.name, emoji: boss.emoji, hp: r.hp, maxHp: r.maxHp } : null;
  } catch {
    return null;
  }
}

/** Journal goal buttons carry `j.<goal>` as their last part: count the tap (ui/journal.ts). */
function noteJournalTap(args: string[], userId: string, guildId: string | null): void {
  const tag = args.find((a) => a.startsWith('j.'));
  if (tag) noteUse(`journal.tap.${tag.slice(2)}`, { userId, guildId });
}

/** The private welcome shown after a brand-new player's first command. */
export async function welcomeHub(user: User, guildId: string | null): Promise<Payload> {
  return hubPayload(user, await getProfile(user.id), guildId, '**Welcome to OctBot!** This is your menu. It shows what you can do right now; open it any time with `/menu`.');
}

export async function openHub(user: User, guildId: string | null): Promise<Payload> {
  return hubPayload(user, await getProfile(user.id), guildId);
}

/** Navigate: `ui:<owner>:<origin>:<path>`. Select menus append the chosen value to the path. */
const navigate = defineComponent({
  prefix: 'ui',
  async execute({ interaction, id, profile }) {
    if (interaction.isModalSubmit()) return;
    const [origin = 'c', base = 'hub'] = id.args;
    noteJournalTap(id.args, interaction.user.id, interaction.guildId);
    // The hub's More… menu carries whole paths; other selects append the value to the base path
    const path = interaction.isStringSelectMenu() ? (base === MORE ? interaction.values[0]! : `${base}.${interaction.values[0]}`) : base;
    // More… entries that are commands rather than screens (e.g. the leaderboard)
    if (path.startsWith('cmd.')) {
      await launchCommand(path.slice(4), interaction as unknown as ButtonInteraction);
      return;
    }
    const payload = path === 'hub'
      ? await hubPayload(interaction.user, profile, interaction.guildId)
      : render(path, ctxFor(interaction.user, origin as Origin, profile, undefined, interaction.memberPermissions?.bitfield.toString() ?? null, interaction.guild?.name));
    await interaction.update(payload);
  },
});

/** Act: `ua:<owner>:<origin>:<path>:<action>:<args...>`, then show the resulting screen. */
const act = defineComponent({
  prefix: 'ua',
  async execute({ interaction, id, profile }) {
    const [origin = 'c', path = 'hub', action = '', ...args] = id.args;
    const mod = moduleFor(path);
    if (!mod.act) return;
    const ctx = ctxFor(interaction.user, origin as Origin, profile, undefined, interaction.memberPermissions?.bitfield.toString() ?? null, interaction.guild?.name);
    const result = await mod.act(path.split('.'), action, args, interaction, ctx);
    if ('handled' in result) return;

    const fresh = await getProfile(interaction.user.id);
    const payload = result.path === 'hub'
      ? await hubPayload(interaction.user, fresh, interaction.guildId, result.note)
      : render(result.path, { ...ctx, profile: fresh, note: result.note });
    if (interaction.deferred || interaction.replied) await interaction.editReply(payload);
    else if (interaction.isModalSubmit()) {
      if (interaction.isFromMessage()) await interaction.update(payload);
      else await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    } else await interaction.update(payload);
  },
});

/** Go: `go:<owner>:<target>[:<hub stamp>]` — start an activity (public) or open the hub (private). */
const go = defineComponent({
  prefix: 'go',
  async execute({ interaction, id }) {
    if (!interaction.isButton()) return;
    const [target = 'menu', stamp] = id.args;
    noteJournalTap(id.args, interaction.user.id, interaction.guildId);
    if (target === 'menu') {
      await interaction.reply({ ...(await openHub(interaction.user, interaction.guildId)), flags: MessageFlags.Ephemeral });
      return;
    }
    if (hubExpired(stamp)) {
      await interaction.reply({ content: `${icon('warning')} This menu has expired. Run \`/menu\` again for an up-to-date one.`, flags: MessageFlags.Ephemeral });
      return;
    }
    const activity = activities.find((a) => a.id === target);
    await launchCommand(activity?.command ?? target, interaction);
  },
});

export const uiHandlers: ComponentHandler[] = [navigate, act, go];
