import { Schema, model, type InferSchemaType } from 'mongoose';

/** Per-server settings, stored in `guild_settings` (v2's `guilds` collection is left untouched). */
const guildSettingsSchema = new Schema(
  {
    _id: { type: String, required: true }, // Discord guild id

    levels: {
      /** Where level-up messages go. */
      announce: { type: String, enum: ['same', 'channel', 'dm', 'off'], default: 'same' },
      channelId: { type: String, default: null },
      rewards: [{ level: { type: Number, required: true }, roleId: { type: String, required: true }, _id: false }],
      /** Keep earlier reward roles when a new one is earned. */
      stackRewards: { type: Boolean, default: true },
      noXpChannelIds: { type: [String], default: [] },
      multipliers: [{ targetId: { type: String, required: true }, mult: { type: Number, required: true }, _id: false }],
      voiceXp: { type: Boolean, default: true },
      doubleXpUntil: { type: Date, default: null },
      /** Double XP every Saturday and Sunday (UTC). */
      weekendDoubleXp: { type: Boolean, default: false },
    },

    drops: {
      enabled: { type: Boolean, default: false },
      channelIds: { type: [String], default: [] },
      perHour: { type: Number, default: 2 },
    },

    /** Weekly boss raids and community goals are announced here (off when unset). */
    events: {
      channelId: { type: String, default: null },
    },

    modLogChannelId: { type: String, default: null },
    /** Which kinds of audit log actions (made without OctBot) the mod log shows; unset = on (services/auditLog.ts). */
    modLogEvents: {
      members: { type: Boolean, default: null },
      voice: { type: Boolean, default: null },
      messages: { type: Boolean, default: null },
      roles: { type: Boolean, default: null },
      channels: { type: Boolean, default: null },
      server: { type: Boolean, default: null },
      invites: { type: Boolean, default: null },
      webhooks: { type: Boolean, default: null },
      emojis: { type: Boolean, default: null },
      threads: { type: Boolean, default: null },
      automod: { type: Boolean, default: null },
      other: { type: Boolean, default: null },
    },
    /** Moderation case numbers (warnings, bans, kicks, timeouts) count up per server. */
    modCaseCounter: { type: Number, default: 0 },
    gamblingEnabled: { type: Boolean, default: true },
    /** A private economy hint after /play and /tts say, at most once a day per player (services/hints.ts). */
    economyHints: { type: Boolean, default: true },

    music: {
      /** The now-playing song as the bot's voice channel status. */
      voiceStatus: { type: Boolean, default: true },
      /** When the queue ends, keep playing similar songs (music/autoplay.ts). */
      autoplay: { type: Boolean, default: false },
      /** With 3+ listening, skipping someone else's song needs votes from half of them (music/voteSkip.ts). */
      voteSkip: { type: Boolean, default: false },
    },

    /** TTS mode (docs/TTS.md). */
    tts: {
      enabled: { type: Boolean, default: true },
      /** Where messages are read from; empty = the bot's voice channel's own text chat. */
      channelIds: { type: [String], default: [] },
      /** Read the worst words as "beep". */
      badWordFilter: { type: Boolean, default: false },
      /** The voice for members who haven't picked one (content/ttsVoices.ts key; null = the built-in default). */
      defaultVoice: { type: String, default: null },
      /** Only members with one of these roles are read and can use /tts say (empty: everyone; up to ttsRules.maxRoles). */
      allowedRoleIds: { type: [String], default: [] },
      /** When the speaker's name is said: always, when the speaker changes (default), never. */
      announceNames: { type: String, enum: ['always', 'change', 'never'], default: 'change' },
      /** Messages starting with any of these are never read (on top of the built-in skips). */
      ignorePrefixes: { type: [String], default: [] },
      /** Messages are cut after about this many characters ("and more"); ttsRules.minMaxChars–maxMaxChars. */
      maxChars: { type: Number, default: 300 },
      /** Reading speed: slow, normal, fast. */
      speed: { type: String, enum: ['slow', 'normal', 'fast'], default: 'normal' },
      /** Messages waiting at most; beyond it the oldest is dropped, silently. */
      maxQueue: { type: Number, default: 5 },
      /** How names and words are said (/tts pronounce): `word` lowercase, at most ttsRules.maxPronunciations. */
      pronunciations: { type: [{ _id: false, word: String, as: String }], default: [] },
    },

    /**
     * Bumped by every settings change (services/guildSettings.ts) and nothing else, so the web
     * dashboard can tell when someone changed the settings since it loaded them (moderation's case
     * counter and other bookkeeping in this document don't count).
     */
    settingsRev: { type: Number, default: 0 },

    /** When OctBot posted its one welcome message here (services/serverWelcome.ts); never again after. */
    welcomedAt: { type: Date, default: null },

    /** One-time notice to admins about moving old reaction roles to /rolepanel. */
    legacyReactionRoleNoticeSent: { type: Boolean, default: false },
  },
  { collection: 'guild_settings', timestamps: true, versionKey: false },
);

export type GuildSettingsData = InferSchemaType<typeof guildSettingsSchema>;
export const GuildSettings = model('GuildSettings', guildSettingsSchema);

/** Settings for a guild, created with defaults on first use. */
export async function getGuildSettings(guildId: string) {
  return GuildSettings.findOneAndUpdate(
    { _id: guildId },
    { $setOnInsert: { _id: guildId } },
    { upsert: true, new: true, lean: true },
  );
}
