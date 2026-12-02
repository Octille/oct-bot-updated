import { PermissionFlagsBits, type ChatInputCommandInteraction, type Client, type GuildMember } from 'discord.js';
import type { Player } from 'lavalink-client';
import { UserError } from '../lib/errors';
import { lavalink, nodeReady, startPlayer, voiceCheck } from '../music/manager';
import { enterTts } from './mode';

/**
 * Joins the member's voice channel in TTS mode (/join, /tts on, /tts say when not connected).
 * Returns the player, or throws a UserError saying what's wrong.
 */
export async function joinForTts(client: Client, interaction: ChatInputCommandInteraction): Promise<Player> {
  const manager = lavalink();
  if (!manager || !nodeReady()) throw new UserError('Voice is unavailable right now. Try again in a minute.');
  const member = interaction.member as GuildMember;
  const existing = manager.getPlayer(interaction.guildId!);
  const problem = voiceCheck(member, existing, false);
  if (problem) throw new UserError(problem);
  const channel = member.voice.channel!;
  const me = interaction.guild!.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms?.has(PermissionFlagsBits.Connect) || !perms.has(PermissionFlagsBits.Speak)) throw new UserError(`I need permission to connect and speak in <#${channel.id}>.`);
  const player = existing ?? startPlayer(manager, interaction.guildId!, channel.id, interaction.channelId, interaction.user.id);
  if (!player.connected) await player.connect();
  await enterTts(client, player, interaction.user.id, interaction.channelId);
  return player;
}
