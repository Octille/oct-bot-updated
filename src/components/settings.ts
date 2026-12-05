import {
  ActionRowBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  type GuildMember,
  type ModalActionRowComponentBuilder,
} from 'discord.js';
import { defineComponent, type ComponentInteraction } from '../framework/types';
import { makeId } from '../lib/customId';
import { UserError } from '../lib/errors';
import { icon } from '../lib/icons';
import { getGuildSettings } from '../models/GuildSettings';
import { applyChange, type Change } from '../services/guildSettings';
import { roleBlocker } from '../services/roles';
import { MAX_SERVER_LEVEL, QUEUE_CHOICES, decodePrefixes, isSection, settingsScreen, type Section } from '../ui/settings';
import { ttsRules } from '../content/tts';
import { canViewAuditLog, isModLogCategory } from '../services/auditLog';
import { blockedRewards } from '../services/setupChecks';

/** Values picked in a select menu (any kind), or [] for buttons. */
function picked(interaction: ComponentInteraction): string[] {
  return interaction.isAnySelectMenu() ? interaction.values : [];
}

/**
 * The /settings dashboard (`st:<owner>:…`). Only the admin who opened it can press it, and the
 * Manage Server permission is checked again on every change. The changes themselves are made by
 * services/guildSettings.ts (shared with /levels and the web dashboard).
 */
export const settingsHandler = defineComponent({
  prefix: 'st',
  async execute({ interaction, id }) {
    if (!interaction.inCachedGuild()) return;
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) throw new UserError('You need the Manage Server permission.');
    const guild = interaction.guild;
    const owner = interaction.user.id;
    const [first, action, arg] = id.args;
    const show = async (section: Section | 'home', note?: string) => {
      const s = await getGuildSettings(guild.id);
      const view = { ...settingsScreen(section, s!, owner, note, { canViewAuditLog: canViewAuditLog(guild), blockedRewards: blockedRewards(guild, s?.levels?.rewards ?? []) }), allowedMentions: { parse: [] as [] } };
      if (interaction.isMessageComponent() || (interaction.isModalSubmit() && interaction.isFromMessage())) await interaction.update(view);
      else await interaction.reply(view);
    };

    // Navigation: Back (no section) or the section picker
    if (first === 'nav') {
      const target = action ?? picked(interaction)[0];
      return show(isSection(target) ? target : 'home');
    }
    if (!isSection(first)) return;
    const section = first;
    const values = picked(interaction);
    const me = guild.members.me!;
    const safeRole = (roleId: string | undefined) => {
      const r = roleId ? guild.roles.cache.get(roleId) : null;
      if (!r) throw new UserError('That role was deleted.');
      const problem = roleBlocker(r, guild, me, interaction.member as GuildMember);
      if (problem) throw new UserError(problem);
      return r;
    };

    // The modal must be the first response, so nothing slow (no settings read) before it
    if (section === 'rewards' && action === 'addrw' && interaction.isRoleSelectMenu()) {
      const r = safeRole(values[0]);
      await interaction.showModal(new ModalBuilder().setCustomId(makeId('st', owner, 'rewards', 'rwlvl', r.id)).setTitle(`Reward: ${r.name}`.slice(0, 45)).addComponents(
        new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(new TextInputBuilder().setCustomId('level')
          .setLabel(`Server level (1–${MAX_SERVER_LEVEL})`).setPlaceholder('10').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3)),
      ));
      return;
    }
    if (section === 'ttsread' && action === 'pfx' && interaction.isButton()) {
      await interaction.showModal(new ModalBuilder().setCustomId(makeId('st', owner, 'ttsread', 'pfxset')).setTitle('Ignored prefixes').addComponents(
        new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(new TextInputBuilder().setCustomId('prefixes')
          .setLabel(`Up to ${ttsRules.maxPrefixes}, separated by spaces (empty: none)`).setPlaceholder('! //').setStyle(TextInputStyle.Short)
          .setRequired(false).setMaxLength(60).setValue(decodePrefixes(arg))),
      ));
      return;
    }
    const s = (await getGuildSettings(guild.id))!;
    // Each control turns into one explicit change; services/guildSettings.ts checks and saves it
    const change = ((): Change | null => {
      switch (`${section}:${action}`) {
        case 'general:gamble': return { key: 'gamblingEnabled', value: !s.gamblingEnabled };
        case 'general:hints': return { key: 'economyHints', value: s.economyHints === false };
        case 'levels:announce': {
          const where = values[0];
          return where === 'same' || where === 'channel' || where === 'dm' || where === 'off' ? { key: 'levels.announce', value: where } : null;
        }
        case 'levels:lvchan': return { key: 'levels.channelId', value: values[0] ?? null };
        case 'levels:voice': return { key: 'levels.voiceXp', value: !s.levels?.voiceXp };
        case 'levels:weekend': return { key: 'levels.weekendDoubleXp', value: !s.levels?.weekendDoubleXp };
        case 'levels:stack': return { key: 'levels.stackRewards', value: !s.levels?.stackRewards };
        case 'rewards:rwlvl': {
          if (!interaction.isModalSubmit() || !arg) return null;
          const level = Number(interaction.fields.getTextInputValue('level').trim());
          if (!Number.isInteger(level)) throw new UserError(`The level must be a whole number from 1 to ${MAX_SERVER_LEVEL}.`);
          return { key: 'levels.rewards.add', value: { level, roleId: arg } };
        }
        case 'rewards:delrw': return { key: 'levels.rewards.remove', value: { level: Number(values[0]) } };
        case 'rewards:noxp': return { key: 'levels.noXpChannelIds', value: values };
        case 'drops:dropch': return { key: 'drops.channelIds', value: values };
        case 'drops:perhour': return { key: 'drops.perHour', value: Number(values[0]) || 1 };
        case 'drops:drops': return { key: 'drops.enabled', value: !s.drops?.enabled };
        case 'events:evch': return { key: 'events.channelId', value: values[0] ?? null };
        case 'music:vstatus': return { key: 'music.voiceStatus', value: s.music?.voiceStatus === false };
        case 'music:autoplay': return { key: 'music.autoplay', value: !s.music?.autoplay };
        case 'music:voteskip': return { key: 'music.voteSkip', value: !s.music?.voteSkip };
        case 'tts:enable': return { key: 'tts.enabled', value: s.tts?.enabled === false };
        case 'tts:filter': return { key: 'tts.badWordFilter', value: !s.tts?.badWordFilter };
        case 'tts:ttsch': return { key: 'tts.channelIds', value: values };
        case 'ttsread:roles': return { key: 'tts.allowedRoleIds', value: values };
        case 'ttsread:names': return values[0] === 'always' || values[0] === 'change' || values[0] === 'never' ? { key: 'tts.announceNames', value: values[0] } : null;
        case 'ttsread:speed': return values[0] === 'slow' || values[0] === 'normal' || values[0] === 'fast' ? { key: 'tts.speed', value: values[0] } : null;
        case 'ttsread:len': return { key: 'tts.maxChars', value: Number(values[0]) };
        case 'ttsread:queue': {
          // Cycles through the choices: the next one up, back to the first after the last
          const now = s.tts?.maxQueue ?? ttsRules.maxQueue;
          return { key: 'tts.maxQueue', value: QUEUE_CHOICES.find((n) => n > now) ?? QUEUE_CHOICES[0] };
        }
        case 'ttsread:pfxset': {
          if (!interaction.isModalSubmit()) return null;
          return { key: 'tts.ignorePrefixes', value: interaction.fields.getTextInputValue('prefixes').split(/\s+/).filter(Boolean) };
        }
        case 'tts:voice':
        case 'tts:voicel':
        case 'tts:voicen': return { key: 'tts.defaultVoice', value: values[0] && values[0] !== 'default' ? values[0] : null };
        case 'moderation:mlcats': return { key: 'modLogEvents', value: values.filter(isModLogCategory) };
        case 'moderation:modlog': return { key: 'modLogChannelId', value: values[0] ?? null };
        default: return null;
      }
    })();
    if (!change) return;
    const result = await applyChange(guild, interaction.member, change);
    return show(section, `${icon('success')} ${result.message}${result.warning ? `\n${icon('warning')} ${result.warning}` : ''}`);
  },
});
