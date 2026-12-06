import { ButtonBuilder, ButtonStyle, type GuildMember } from 'discord.js';
import { defineComponent } from '../framework/types';
import { makeId } from '../lib/customId';
import { embed } from '../lib/embeds';
import { UserError } from '../lib/errors';
import { icon, titleIcon } from '../lib/icons';
import { enqueue, NotOriginalError } from '../music/play';
import { escapeTitle } from '../music/panel';
import { leaveTtsFor, musicPreflight, placePanel, playerFor, rememberChoices, takeChoice } from '../music/preflight';
import type { MatchSource } from '../music/resolve';
import { rows } from '../ui/kit';

const SOURCE: Record<MatchSource, string> = { isrc: 'YouTube Music', ytmusic: 'YouTube Music', youtube: 'YouTube', soundcloud: 'SoundCloud' };

/** Button text: the version's title and where it's from, within Discord's 80 characters. */
export function choiceLabel(title: string, source: MatchSource): string {
  const tail = ` · ${SOURCE[source]}`;
  return `${title.length + tail.length > 80 ? `${title.slice(0, 79 - tail.length)}…` : title}${tail}`;
}

/** /play's reply when the original isn't found: the closest versions as buttons (`mo:<owner>:<key>:<i>`). */
export function pickView(err: NotOriginalError, owner: string, guildId: string, next = false) {
  const choices = err.choices.map((c) => ({ track: c.track, label: choiceLabel(c.track.info.title, c.source) }));
  const key = rememberChoices({ owner, guildId, songLabel: err.songLabel, choices, next });
  return {
    embeds: [embed('music').setTitle(`${titleIcon('music')} Play`).setDescription(`${icon('warning')} ${err.message}\n-# Nothing plays until you pick. These choices last 10 minutes.`)],
    components: rows(...choices.map((c, i) => new ButtonBuilder().setCustomId(makeId('mo', owner, key, i)).setLabel(c.label).setStyle(ButtonStyle.Secondary))),
  };
}

/** A picked closest version: the same checks as /play, then it's queued. */
export const musicPickHandler = defineComponent({
  prefix: 'mo',
  async execute({ interaction, id, client }) {
    if (!interaction.isButton() || !interaction.inCachedGuild()) return;
    const [key, index] = id.args;
    const pending = takeChoice(key ?? '');
    const choice = pending?.choices[Number(index)];
    if (!pending || !choice || pending.guildId !== interaction.guildId) throw new UserError('Those choices expired. Run `/play` again.');
    const member = interaction.member as GuildMember;
    const { fromTts } = musicPreflight(client, member, interaction.guild);
    await interaction.deferUpdate();
    const { player } = playerFor(member, interaction.guild, interaction.channelId);
    const panelNote = placePanel(player, interaction.guild, member, interaction.channelId, interaction.appPermissions);
    await leaveTtsFor(client, player, interaction.user.id, fromTts);
    const result = await enqueue(player, { tracks: [choice.track] }, { next: pending.next });
    const reply = result ?? embed('music').setTitle(`${titleIcon('music')} Play`).setDescription(`${icon('success')} Playing **${escapeTitle(choice.track.info.title)}** (you picked this version of ${pending.songLabel}).`);
    if (panelNote) reply.setDescription(`${reply.data.description ?? ''}\n${icon('warning')} ${panelNote}`);
    await interaction.editReply({ embeds: [reply], components: [] });
  },
});
