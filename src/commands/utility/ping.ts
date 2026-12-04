import { SlashCommandBuilder } from 'discord.js';
import mongoose from 'mongoose';
import { defineCommand } from '../../framework/types';

export default defineCommand({
  data: new SlashCommandBuilder().setName('ping').setDescription("Check the bot's latency"),
  category: 'utility',
  async execute({ interaction, client }) {
    const started = Date.now();
    await mongoose.connection.db?.admin().ping();
    const dbMs = Date.now() - started;
    const roundTrip = Date.now() - interaction.createdTimestamp;

    // One line: the number people care about, how it feels, and the details small
    const gateway = Math.round(client.ws.ping);
    const feel = roundTrip < 150 ? 'speedy' : roundTrip < 400 ? 'fine' : 'a bit slow';
    await interaction.reply({ content: `🏓 Pong! **${roundTrip} ms**, ${feel}\n-# Gateway ${gateway >= 0 ? `${gateway} ms` : 'warming up'} · database ${dbMs} ms` });
  },
});
