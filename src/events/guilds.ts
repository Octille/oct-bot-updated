import type { Guild } from 'discord.js';
import { logNotice } from '../lib/logger';
import { noteUse } from '../services/commandStats';
import { welcomeServer } from '../services/serverWelcome';

const describe = (g: Guild) => `**${g.name}** (${g.id}, ${g.memberCount} members) · now in ${g.client.guilds.cache.size} servers`;

/** A server added the bot: counted, noted in the error-log channel, and welcomed once. */
export function onGuildCreate(guild: Guild): void {
  noteUse('server.join', { guildId: guild.id });
  logNotice('server joined', describe(guild));
  void welcomeServer(guild);
}

/** A server removed (or banned) the bot. An outage also fires GuildDelete, with `available` false: not a removal. */
export function onGuildDelete(guild: Guild): void {
  if (!guild.available) return;
  noteUse('server.leave', { guildId: guild.id });
  logNotice('server left', describe(guild));
}
