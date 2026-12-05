import { MessageFlags, type Client, type Interaction, type ChatInputCommandInteraction } from 'discord.js';
import { env } from '../config/env';
import { UserError } from '../lib/errors';
import { ANYONE, parseId } from '../lib/customId';
import { duration, relative } from '../lib/format';
import { logError } from '../lib/logger';
import { loadProfile, loadProfileDetailed, type Profile } from '../services/economy';
import { welcomeHub } from '../ui/handlers';
import { ensureQuests } from '../services/quests';
import * as cooldowns from '../services/cooldowns';
import { noteUse } from '../services/commandStats';
import { noteHintFollowed } from '../services/hints';
import { starterAfter, starterOpen } from '../services/starter';
import { chestDue, offerChest } from '../services/welcomeBack';
import { starterPayload } from '../ui/starter';
import { commandRegistry, componentRegistry } from './registry';
import { setCommandRunner } from './commandList';
import { respondError } from './respond';
import { icon } from '../lib/icons';
import type { ComponentInteraction } from './types';
import { achievementText, checkAchievements } from '../services/achievements';
import { embed } from '../lib/embeds';
import { claimVeteranWelcome } from '../services/veteran';
import { welcomeBackPayload, welcomeChestPayload } from '../ui/welcomeBack';

/** How long to wait before telling someone a collector-managed button has expired. */
const EXPIRED_GRACE_MS = 2_500;

/** An autocomplete answer Discord no longer wanted (typed on) or couldn't take (503). */
export function isStaleAutocomplete(err: unknown): boolean {
  const e = err as { code?: unknown; status?: unknown };
  return e?.code === 10062 || e?.status === 503;
}

export async function routeInteraction(interaction: Interaction): Promise<void> {
  if (interaction.isChatInputCommand()) return runCommand(interaction);
  if (interaction.isAutocomplete()) {
    const command = commandRegistry.get(interaction.commandName);
    await command?.autocomplete?.(interaction).catch((err) => {
      // Discord drops earlier suggestions while someone types (10062), and sometimes answers 503: nothing to fix
      if (isStaleAutocomplete(err)) return;
      logError(`autocomplete /${interaction.commandName}`, err);
    });
    return;
  }
  if (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit()) {
    return runComponent(interaction);
  }
}

/**
 * "tts say": the command with its subcommand group and subcommand. Commands launched from a button
 * (framework/launch.ts) have no options, so only the name.
 */
export function commandName(interaction: ChatInputCommandInteraction, name: string): string {
  const opts = interaction.options as Partial<ChatInputCommandInteraction['options']>;
  const part = (get?: (required: false) => string | null) => {
    try {
      return typeof get === 'function' ? get.call(opts, false) : null;
    } catch {
      return null;
    }
  };
  return [name, part(opts.getSubcommandGroup), part(opts.getSubcommand)].filter(Boolean).join(' ');
}

/** Runs a slash command (or a button that launches one — see framework/launch.ts). */
export async function runCommand(interaction: ChatInputCommandInteraction, command = commandRegistry.get(interaction.commandName)): Promise<void> {
  if (!command) return respondError(interaction, 'That command no longer exists.');
  // Counted with its subcommand ("tts say"); `_all` gives the day's distinct players and servers
  const used = commandName(interaction, command.data.name);
  noteUse(used, { userId: interaction.user.id, guildId: interaction.guildId });
  noteUse('_all', { userId: interaction.user.id, guildId: interaction.guildId });

  let claimedCooldown = false;
  try {
    if (command.guildOnly && !interaction.inGuild()) throw new UserError('That command only works in a server.');
    if (command.ownerOnly && interaction.user.id !== env.OWNER_ID) throw new UserError('Only the bot owner can use that.');

    if (command.defer) {
      await interaction.deferReply(command.defer === 'ephemeral' ? { flags: MessageFlags.Ephemeral } : {});
    }

    const loaded = await loadProfileDetailed(interaction.user.id, used);
    const created = loaded.created;
    // New quests on the first interaction after a daily/weekly reset
    const profile = await ensureQuests(loaded.profile);
    if (created) newPlayers.add(interaction.user.id);

    if (command.blockedInJail && profile.jailUntil && profile.jailUntil.getTime() > Date.now()) {
      throw new UserError(`You're in jail. You'll be released ${relative(profile.jailUntil)}, or pay your way out with \`/bail\`.`);
    }

    if (command.cooldown) {
      const result = await cooldowns.claim(interaction.user.id, command.cooldown.key, command.cooldown.seconds * 1000);
      if (!result.ok) {
        throw new UserError(`\`/${command.data.name}\` is ready again in **${duration(result.remainingMs)}** (${relative(result.expiresAt)}).`);
      }
      claimedCooldown = true;
    }

    await command.execute({ interaction, client: interaction.client, profile });
    noteHintFollowed(interaction.user.id, used, interaction.guildId);
    const greeted = await greetNewPlayer(interaction);
    await welcomeBack(interaction, profile);
    await starterNote(interaction, profile, used, ECONOMY.has(command.category), greeted);
    await announceAchievements(interaction);
  } catch (err) {
    await greetNewPlayer(interaction);
    if (claimedCooldown && command.cooldown) {
      await cooldowns.release(interaction.user.id, command.cooldown.key).catch(() => undefined);
    }
    if (err instanceof UserError) return respondError(interaction, err.message);
    logError(`/${interaction.commandName}`, err);
    return respondError(interaction, 'Something went wrong running that command. It has been reported.');
  }
}

setCommandRunner((interaction, command) => runCommand(interaction, command));

/** Players whose profile was created by this command; they get a private welcome hub. */
const newPlayers = new Set<string>();

/** A brand-new player's first command: the private welcome menu. True when it was shown. */
async function greetNewPlayer(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (!newPlayers.delete(interaction.user.id)) return false;
  await interaction.followUp({ ...(await welcomeHub(interaction.user, interaction.guildId)), flags: MessageFlags.Ephemeral }).catch(() => undefined);
  return true;
}

/** Commands that start getting started (a new player's first economy or gambling command). */
const ECONOMY = new Set<string>(['economy', 'gambling']);

/**
 * Getting started (services/starter.ts): the step just done (and its reward) or, on a new player's first
 * economy command, the step to do. Never the "start" note right after the welcome menu (it shows the steps).
 */
async function starterNote(interaction: ChatInputCommandInteraction | ComponentInteraction, profile: Profile, used: string, economy: boolean, greeted: boolean): Promise<void> {
  try {
    if (!starterOpen(profile) || !(interaction.replied || interaction.deferred)) return;
    const note = await starterAfter(interaction.user.id, used, economy);
    if (!note || (note.kind === 'start' && greeted)) return;
    await interaction.followUp({ ...starterPayload(interaction.user.id, note), flags: MessageFlags.Ephemeral });
  } catch (err) {
    logError('getting started', err);
  }
}

async function runComponent(interaction: ComponentInteraction): Promise<void> {
  const id = parseId(interaction.customId);

  if (id.ownerId !== ANYONE && id.ownerId !== interaction.user.id) {
    await interaction.reply({ content: `${icon('error')} This isn't yours — run the command yourself.`, flags: MessageFlags.Ephemeral }).catch(() => undefined);
    return;
  }

  // Collector-managed components (`~prefix`) are handled by the collector that created them.
  // If nothing answers within the grace period, the collector is gone (ended or bot restarted).
  if (id.prefix.startsWith('~')) {
    setTimeout(() => {
      if (interaction.replied || interaction.deferred) return;
      interaction
        .reply({ content: `${icon('warning')} This has expired. Run the command again.`, flags: MessageFlags.Ephemeral })
        .catch(() => undefined);
    }, EXPIRED_GRACE_MS);
    return;
  }

  const handler = componentRegistry.get(id.prefix);
  if (!handler) {
    await interaction.reply({ content: `${icon('warning')} This has expired.`, flags: MessageFlags.Ephemeral }).catch(() => undefined);
    return;
  }

  try {
    noteUse(`button:${id.prefix}`, { userId: interaction.user.id, guildId: interaction.guildId });
    noteUse('_all', { userId: interaction.user.id, guildId: interaction.guildId });
    const profile = await ensureQuests(await loadProfile(interaction.user.id, `button:${id.prefix}`));
    await handler.execute({ interaction, client: interaction.client, id, profile });
    // A shop purchase from a screen finishes getting started's last step
    await starterNote(interaction, profile, `button:${id.prefix}`, false, false);
    await announceAchievements(interaction);
  } catch (err) {
    if (err instanceof UserError) return respondError(interaction, err.message);
    logError(`component ${id.prefix}`, err);
    return respondError(interaction, 'Something went wrong. It has been reported.');
  }
}

/**
 * After any command or button: unlock achievements earned by it and tell the player privately.
 * Activities whose games finish later report theirs on the result screen instead (ui/next.ts).
 */
async function announceAchievements(interaction: ChatInputCommandInteraction | ComponentInteraction): Promise<void> {
  try {
    const text = achievementText(await checkAchievements(interaction.user.id));
    if (!text || !(interaction.replied || interaction.deferred)) return;
    await interaction.followUp({ embeds: [embed('success').setDescription(text)], flags: MessageFlags.Ephemeral });
  } catch (err) {
    logError('achievements', err);
  }
}

/**
 * Welcome back (services/welcomeBack.ts), privately after a command: a veteran's one-time cosmetics message
 * (claimed atomically, so shown once) and the chest after 3+ days away or a veteran's first visit since the
 * relaunch (offered once a day). Never a DM.
 */
async function welcomeBack(interaction: ChatInputCommandInteraction, profile: Profile): Promise<void> {
  try {
    if (!(interaction.replied || interaction.deferred)) return;
    const owner = interaction.user.id;
    const tier = await claimVeteranWelcome(owner);
    const due = chestDue(profile);
    const offer = due && (await offerChest(owner, due)) ? due : null;
    if (!tier && !offer) return;
    const parts = [tier ? welcomeBackPayload(owner, tier) : null, offer ? welcomeChestPayload(owner, profile, offer) : null].filter((p) => p !== null);
    await interaction.followUp({
      embeds: parts.flatMap((p) => p.embeds ?? []),
      components: parts.flatMap((p) => p.components ?? []),
      flags: MessageFlags.Ephemeral,
    });
  } catch (err) {
    logError('welcome back', err);
  }
}
