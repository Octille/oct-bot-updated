import { ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type GuildMember } from 'discord.js';
import { defineCommand } from '../../framework/types';
import { musicRules } from '../../content/music';
import { ttsRules } from '../../content/tts';
import { findVoice, offeredVoices, TTS_LANGUAGES, usable, voiceFor, voiceLabel } from '../../content/ttsVoices';
import { makeId } from '../../lib/customId';
import { row } from '../../ui/kit';
import { applyChange } from '../../services/guildSettings';
import { economyHint } from '../../services/hints';
import { BUILT_IN_PRONUNCIATIONS } from '../../tts/speech';
import { embed } from '../../lib/embeds';
import { UserError } from '../../lib/errors';
import { icon } from '../../lib/icons';
import { User } from '../../models/User';
import { lavalink, leaveCheck, scheduleIdleLeave } from '../../music/manager';
import { joinForTts } from '../../tts/connect';
import { enterTts, exitTts, invalidateTtsPrefs, mayUseTts, messageContentAvailable, sayFor, ttsSettings, ttsTitle } from '../../tts/mode';
import { modeOf } from '../../tts/state';

const WAITING = "-# Reading chat automatically is waiting for Discord's approval. Until then, use `/tts say`.";

export default defineCommand({
  data: new SlashCommandBuilder().setName('tts').setDescription('Text-to-speech: read chat aloud in the voice channel, and how names are said')
    .addSubcommand((s) => s.setName('on').setDescription('Switch to TTS mode (stops the music)'))
    .addSubcommand((s) => s.setName('off').setDescription('Stop reading chat aloud'))
    .addSubcommand((s) => s.setName('say').setDescription('Say something in the voice channel')
      .addStringOption((o) => o.setName('text').setDescription('What to say').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('me').setDescription('Whether your messages are read aloud (everywhere)')
      .addStringOption((o) => o.setName('read').setDescription('Read my messages?').setRequired(true).addChoices({ name: 'On', value: 'on' }, { name: 'Off', value: 'off' })))
    .addSubcommand((s) => s.setName('voice').setDescription('Your TTS voice (many languages), with a preview')
      .addStringOption((o) => o.setName('voice').setDescription('Type a language or name').setAutocomplete(true))
      .addBooleanOption((o) => o.setName('match_language').setDescription("Read messages clearly in another language in a voice for that language")))
    .addSubcommand((s) => s.setName('pronounce').setDescription('How a word or name is said in this server (Manage Server)')
      .addStringOption((o) => o.setName('word').setDescription('The word or name, e.g. OctBot').setRequired(true).setMaxLength(40))
      .addStringOption((o) => o.setName('as').setDescription('How it sounds, e.g. ock bot. Leave empty to remove the word').setMaxLength(60)))
    .addSubcommand((s) => s.setName('pronunciations').setDescription("This server's pronunciations")),
  category: 'music',
  guildOnly: true,
  async autocomplete(interaction) {
    const q = interaction.options.getFocused().toLowerCase().trim();
    const matches = offeredVoices().filter((v) => !q || voiceLabel(v).toLowerCase().includes(q) || v.language === q || TTS_LANGUAGES[v.language].toLowerCase().startsWith(q));
    await interaction.respond(matches.slice(0, 25).map((v) => ({ name: voiceLabel(v), value: v.key })));
  },
  async execute({ interaction, client, profile }) {
    const sub = interaction.options.getSubcommand();
    // Every /tts reply is private (deferred ones were deferred privately)
    const reply = (text: string) => {
      const payload = { embeds: [embed('music').setTitle(ttsTitle()).setDescription(text)], allowedMentions: { parse: [] as [] } };
      return interaction.deferred ? interaction.editReply(payload) : interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    };
    const waiting = messageContentAvailable() ? '' : `\n${WAITING}`;

    if (sub === 'me') {
      const read = interaction.options.getString('read', true) === 'on';
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await User.updateOne({ _id: interaction.user.id }, { $set: { 'settings.ttsOptOut': !read } }, { upsert: true });
      invalidateTtsPrefs(interaction.user.id);
      return reply(read ? `${icon('success')} Your messages can be read aloud in TTS mode again.` : `${icon('success')} Your messages won't be read aloud, in any server.`);
    }
    if (sub === 'voice') {
      const picked = interaction.options.getString('voice');
      const match = interaction.options.getBoolean('match_language');
      const chosen = picked === null ? null : usable(findVoice(picked));
      if (picked !== null && !chosen) throw new UserError('Pick a voice from the list (start typing a language or a name).');
      // Three database calls before the answer: acknowledge first, so a slow moment can't run out Discord's 3 s
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const set: Record<string, unknown> = {};
      if (chosen) set['settings.ttsVoice'] = chosen.key;
      if (match !== null) set['settings.ttsMatchLanguage'] = match;
      if (Object.keys(set).length) {
        await User.updateOne({ _id: interaction.user.id }, { $set: set }, { upsert: true });
        invalidateTtsPrefs(interaction.user.id);
      }
      const u = await User.findById(interaction.user.id, { 'settings.ttsVoice': 1, 'settings.ttsMatchLanguage': 1 }).lean();
      const server = interaction.guildId ? (await ttsSettings(interaction.guildId)).defaultVoice : null;
      const mine = usable(findVoice(u?.settings?.ttsVoice));
      const voice = mine ?? voiceFor(server);
      const lines = [
        `${chosen ? `${icon('success')} ` : ''}Your voice: **${voiceLabel(voice)}**${mine ? '' : " (this server's default)"}`,
        `Match my message's language: **${u?.settings?.ttsMatchLanguage ? 'on' : 'off'}**`,
        "-# With it on, a message clearly in another language (4+ words) is read in a voice for that language. Short messages keep your voice. Language detection runs on OctBot's server and nothing is saved.",
      ];
      return interaction.editReply({
        embeds: [embed('music').setTitle(ttsTitle()).setDescription(lines.join('\n'))],
        components: [row(new ButtonBuilder().setCustomId(makeId('tts', interaction.user.id, 'preview', voice.key)).setLabel('Preview').setEmoji('🔊').setStyle(ButtonStyle.Secondary))],
        allowedMentions: { parse: [] },
      });
    }

    if (sub === 'pronounce') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw new UserError('Changing pronunciations needs **Manage Server**.');
      const word = interaction.options.getString('word', true);
      const as = interaction.options.getString('as');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const result = await applyChange(interaction.guild!, interaction.member as GuildMember,
        as ? { key: 'tts.pronunciations.set', value: { word, as } } : { key: 'tts.pronunciations.remove', value: { word } });
      return reply(`${icon('success')} ${result.message}`);
    }
    if (sub === 'pronunciations') {
      const own = (await ttsSettings(interaction.guildId!)).pronunciations;
      const lines = own.map((p) => `**${p.word}** → ${p.as}`);
      const builtIn = Object.entries(BUILT_IN_PRONUNCIATIONS).filter(([w]) => !own.some((p) => p.word === w)).map(([w, as]) => `${w} → ${as}`).join(', ');
      return reply([
        lines.length ? `${lines.join('\n')}`.slice(0, 3500) : 'No pronunciations yet.',
        `-# ${own.length}/${ttsRules.maxPronunciations} · Built in: ${builtIn || 'none'} · Members with Manage Server add them with \`/tts pronounce\`.`,
      ].join('\n'));
    }

    const settings = await ttsSettings(interaction.guildId!);
    if (!settings.enabled) throw new UserError('TTS is turned off in this server. Admins can turn it on in `/settings`.');
    const member = interaction.member as GuildMember;
    const player = lavalink()?.getPlayer(interaction.guildId!);
    // The server's roles setting: who can start TTS and use /tts say (off stays open to the /leave rule)
    if ((sub === 'on' || sub === 'say') && !mayUseTts(settings, member.roles.cache.keys())) {
      throw new UserError(`Only members with ${settings.allowedRoleIds.map((r) => `<@&${r}>`).join(', ')} can use TTS in this server.`);
    }

    if (sub === 'on') {
      if (player?.connected && modeOf(player) === 'tts') throw new UserError("I'm already in TTS mode.");
      if (player?.connected && modeOf(player) === 'karaoke') throw new UserError('Karaoke is on. End karaoke first (the **End karaoke** button on its panel).');
      // Stopping someone's music follows the /leave rule
      if (player?.connected && (player.queue.current || player.queue.tracks.length)) {
        const blocked = leaveCheck(client, member, player, 'switch me to TTS');
        if (blocked) throw new UserError(blocked);
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (player?.connected) await enterTts(client, player, interaction.user.id, interaction.channelId);
      else await joinForTts(client, interaction);
      return reply(`${icon('success')} TTS mode is on.${waiting}`);
    }

    if (sub === 'off') {
      if (!player?.connected || modeOf(player) !== 'tts') throw new UserError("I'm not in TTS mode.");
      const blocked = leaveCheck(client, member, player, 'turn TTS off');
      if (blocked) throw new UserError(blocked);
      await exitTts(client, player, 'TTS mode ended.');
      scheduleIdleLeave(client, player.guildId);
      return reply(`${icon('success')} TTS mode is off. Use \`/play\` for music.\n-# I'll leave if nothing plays within ${musicRules.idleLeaveMs / 60_000} minutes.`);
    }

    // say
    const receivedAt = Date.now();
    if (player?.connected && modeOf(player) !== 'tts') throw new UserError("I'm playing music. Use `/tts on` to switch to TTS mode first.");
    if (player?.connected && member.voice.channelId !== player.voiceChannelId) throw new UserError(`Join <#${player.voiceChannelId}> to use TTS.`);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const p = player?.connected ? player : await joinForTts(client, interaction);
    const result = await sayFor(client, p, interaction.user.id, member.displayName, interaction.options.getString('text', true), {
      user: (id) => interaction.guild!.members.cache.get(id)?.displayName ?? client.users.cache.get(id)?.displayName ?? null,
      role: (id) => interaction.guild!.roles.cache.get(id)?.name ?? null,
      channel: (id) => interaction.guild!.channels.cache.get(id)?.name ?? null,
    }, receivedAt);
    if (result === 'limited') throw new UserError('Slow down a little: at most 3 messages every 10 seconds are read.');
    if (result === 'empty') throw new UserError("There's nothing to say in that (links, code and emoji aren't read).");
    await reply(`${icon('success')} Saying it now.`);
    // Sometimes a private economy tip after it (one a day per player, shared with /play; services/hints.ts)
    await economyHint(interaction, profile);
    return;
  },
});
