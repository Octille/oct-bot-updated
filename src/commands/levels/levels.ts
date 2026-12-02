import { ChannelType, InteractionContextType, PermissionFlagsBits, SlashCommandBuilder, type Guild, type GuildMember } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { embed } from '../../lib/embeds';
import { icon, titleIcon } from '../../lib/icons';
import { UserError } from '../../lib/errors';
import { chatXp, totalServerXpForLevel } from '../../content/levels';
import { GuildSettings } from '../../models/GuildSettings';
import { invalidateLevelSettings, isDoubleXp, levelSettings, setServerLevel } from '../../services/levels';
import { applyChange, type Change } from '../../services/guildSettings';
import { blockedRewards } from '../../services/setupChecks';

/** Lines for an embed field (1,024 characters at most): whole lines only, with a note when some don't fit. */
function fitField(lines: string[]): string {
  if (!lines.length) return 'None';
  const out: string[] = [];
  let len = 0;
  for (const [i, line] of lines.entries()) {
    const more = `\n…and ${lines.length - i} more: see /settings`;
    if (len + line.length + 1 + (i < lines.length - 1 ? more.length : 0) > 1024) return [...out, more.trim()].join('\n');
    out.push(line);
    len += line.length + 1;
  }
  return out.join('\n');
}

/** A multiplier target is either a role or a channel/category. */
function mentionOf(guild: Guild, id: string): string {
  return guild.roles.cache.has(id) ? `<@&${id}>` : `<#${id}>`;
}
const MAX_LEVEL = 500;

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName('levels')
    .setDescription('Set up server levels (admins)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('settings').setDescription('Show this server\'s level settings'))
    .addSubcommand((s) => s.setName('announce').setDescription('Where level-up messages go')
      .addStringOption((o) => o.setName('where').setDescription('Where to post them').setRequired(true).addChoices(
        { name: 'Same channel as the message', value: 'same' },
        { name: 'A set channel', value: 'channel' },
        { name: 'Direct message', value: 'dm' },
        { name: 'Off', value: 'off' },
      ))
      .addChannelOption((o) => o.setName('channel').setDescription('For "A set channel"').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommandGroup((g) => g.setName('reward').setDescription('Roles given at server levels')
      .addSubcommand((s) => s.setName('add').setDescription('Give a role at a level')
        .addIntegerOption((o) => o.setName('level').setDescription('Server level').setRequired(true).setMinValue(1).setMaxValue(MAX_LEVEL))
        .addRoleOption((o) => o.setName('role').setDescription('Role to give').setRequired(true)))
      .addSubcommand((s) => s.setName('remove').setDescription('Stop giving the role at a level')
        .addIntegerOption((o) => o.setName('level').setDescription('Server level').setRequired(true).setMinValue(1).setMaxValue(MAX_LEVEL)))
      .addSubcommand((s) => s.setName('stack').setDescription('Keep earlier reward roles, or only the highest')
        .addBooleanOption((o) => o.setName('keep').setDescription('true: keep all earned roles · false: only the highest').setRequired(true))))
    .addSubcommand((s) => s.setName('noxp').setDescription('Turn XP off (or back on) in a channel or category')
      .addChannelOption((o) => o.setName('channel').setDescription('Channel or category').setRequired(true)))
    .addSubcommand((s) => s.setName('multiplier').setDescription('XP multiplier for a role or channel (1 removes it)')
      .addNumberOption((o) => o.setName('value').setDescription(`${chatXp.minMult}–${chatXp.maxMult}`).setRequired(true).setMinValue(chatXp.minMult).setMaxValue(chatXp.maxMult))
      .addRoleOption((o) => o.setName('role').setDescription('Role'))
      .addChannelOption((o) => o.setName('channel').setDescription('Channel or category')))
    .addSubcommand((s) => s.setName('voice').setDescription('Turn voice XP on or off')
      .addBooleanOption((o) => o.setName('enabled').setDescription('Voice XP on?').setRequired(true)))
    .addSubcommand((s) => s.setName('doublexp').setDescription('Double XP for a while, or every weekend')
      .addIntegerOption((o) => o.setName('hours').setDescription('Hours from now (0 ends it)').setMinValue(0).setMaxValue(168))
      .addBooleanOption((o) => o.setName('weekends').setDescription('Double XP every Saturday and Sunday (UTC)')))
    .addSubcommand((s) => s.setName('set').setDescription('Set a member\'s server level')
      .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
      .addIntegerOption((o) => o.setName('level').setDescription('Server level').setRequired(true).setMinValue(0).setMaxValue(MAX_LEVEL))),
  category: 'levels',
  guildOnly: true,
  defer: 'ephemeral',
  async execute({ interaction }) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw new UserError('You need the Manage Server permission.');
    const guildId = interaction.guildId!;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();
    const update = async (u: Record<string, unknown>) => {
      await GuildSettings.updateOne({ _id: guildId }, u, { upsert: true });
      invalidateLevelSettings(guildId);
    };
    const done = (text: string) => interaction.editReply({ embeds: [embed('success').setDescription(`${icon('success')} ${text}`)] });
    // Settings that /settings and the web dashboard also change go through services/guildSettings.ts
    const apply = async (...changes: Change[]) => {
      let last = { message: '' } as Awaited<ReturnType<typeof applyChange>>;
      const warnings: string[] = [];
      for (const c of changes) {
        last = await applyChange(interaction.guild!, interaction.member as GuildMember, c);
        if (last.warning) warnings.push(last.warning);
      }
      return done(`${last.message}${warnings.map((w) => `\n${icon('warning')} ${w}`).join('')}`);
    };

    if (group === 'reward') {
      if (sub === 'add') {
        const level = interaction.options.getInteger('level', true);
        const role = interaction.options.getRole('role', true);
        return apply({ key: 'levels.rewards.add', value: { level, roleId: role.id } });
      }
      if (sub === 'remove') return apply({ key: 'levels.rewards.remove', value: { level: interaction.options.getInteger('level', true) } });
      return apply({ key: 'levels.stackRewards', value: interaction.options.getBoolean('keep', true) });
    }

    switch (sub) {
      case 'announce': {
        const where = interaction.options.getString('where', true);
        const channel = interaction.options.getChannel('channel');
        if (where === 'channel' && !channel) throw new UserError('Pick the channel too.');
        if (where !== 'same' && where !== 'channel' && where !== 'dm' && where !== 'off') return;
        // The channel first (picking one means "post there"), then where they go
        return apply(...(channel ? [{ key: 'levels.channelId', value: channel.id } as Change] : []), { key: 'levels.announce', value: where });
      }
      case 'noxp': {
        const channel = interaction.options.getChannel('channel', true);
        const levels = await levelSettings(guildId);
        const current = levels.noXpChannelIds ?? [];
        const off = current.includes(channel.id);
        await applyChange(interaction.guild!, interaction.member as GuildMember, { key: 'levels.noXpChannelIds', value: off ? current.filter((id) => id !== channel.id) : [...current, channel.id] });
        return done(off ? `XP is back on in <#${channel.id}>.` : `No XP in <#${channel.id}> any more.`);
      }
      case 'multiplier': {
        const value = interaction.options.getNumber('value', true);
        const target = interaction.options.getRole('role') ?? interaction.options.getChannel('channel');
        if (!target) throw new UserError('Pick a role or a channel.');
        await GuildSettings.updateOne({ _id: guildId }, { $pull: { 'levels.multipliers': { targetId: target.id } } }, { upsert: true });
        if (value !== 1) await update({ $push: { 'levels.multipliers': { targetId: target.id, mult: value } } });
        else invalidateLevelSettings(guildId);
        const mention = mentionOf(interaction.guild!, target.id);
        return done(value === 1 ? `Removed the multiplier for ${mention}.` : `${mention} earns **${value}×** XP. When several apply, the highest counts.`);
      }
      case 'voice': {
        return apply({ key: 'levels.voiceXp', value: interaction.options.getBoolean('enabled', true) });
      }
      case 'doublexp': {
        const hours = interaction.options.getInteger('hours');
        const weekends = interaction.options.getBoolean('weekends');
        if (hours === null && weekends === null) throw new UserError('Give hours, weekends, or both.');
        // Timed double XP stays here (not a /settings or dashboard setting); the weekend switch is shared
        if (hours !== null) await update({ $set: { 'levels.doubleXpUntil': hours > 0 ? new Date(Date.now() + hours * 3_600_000) : null } });
        if (weekends !== null) await applyChange(interaction.guild!, interaction.member as GuildMember, { key: 'levels.weekendDoubleXp', value: weekends });
        const parts = [
          hours !== null ? (hours > 0 ? `Double XP for the next **${hours}h**.` : 'Double XP ended.') : null,
          weekends !== null ? (weekends ? 'Double XP every weekend.' : 'No weekend double XP.') : null,
        ];
        return done(parts.filter(Boolean).join(' '));
      }
      case 'set': {
        const user = interaction.options.getUser('user', true);
        const level = interaction.options.getInteger('level', true);
        if (user.bot) throw new UserError("Bots don't earn XP.");
        await setServerLevel(guildId, user.id, level, totalServerXpForLevel(level));
        return done(`${user} is now **Server Lv ${level}**. Reward roles update on their next level-up.`);
      }
      default: {
        const l = await levelSettings(guildId);
        const where = { same: 'Same channel', channel: l.channelId ? `<#${l.channelId}>` : 'A set channel (none picked)', dm: 'Direct message', off: 'Off' }[l.announce];
        const blocked = blockedRewards(interaction.guild!, l.rewards ?? []);
        const rewards = [...(l.rewards ?? [])].sort((a, b) => a.level - b.level).map((r) => `Lv ${r.level} → <@&${r.roleId}>${blocked.has(r.roleId) ? `\n-# ${icon('warning')} ${blocked.get(r.roleId)}` : ''}`);
        const mults = (l.multipliers ?? []).map((m) => `${mentionOf(interaction.guild!, m.targetId)} ${m.mult}×`);
        const e = embed('levels').setTitle(`${titleIcon('rank')} Levels › Settings`).addFields(
          { name: 'Level-up messages', value: where, inline: true },
          { name: 'Voice XP', value: l.voiceXp ? 'On' : 'Off', inline: true },
          { name: 'Double XP', value: [isDoubleXp(l) ? '**Active now**' : 'Not active', l.weekendDoubleXp ? 'every weekend' : null].filter(Boolean).join(' · '), inline: true },
          { name: `Reward roles (${l.stackRewards ? 'kept' : 'highest only'})`, value: fitField(rewards) },
          { name: 'No-XP channels', value: (l.noXpChannelIds ?? []).map((id) => `<#${id}>`).join(' ') || 'None', inline: true },
          { name: 'Multipliers', value: mults.join('\n') || 'None', inline: true },
        ).setFooter({ text: `Chat: ${chatXp.message[0]}–${chatXp.message[1]} XP per message, once a minute · Voice: ${chatXp.voicePerMinute} XP a minute` });
        return interaction.editReply({ embeds: [e], allowedMentions: { parse: [] } });
      }
    }
  },
});
