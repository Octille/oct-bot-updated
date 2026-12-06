import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { economyConfig } from '../content/economy';

/** One global profile per Discord user. Stored in `players` so it never collides with v2's `profilemodels`. */
const userSchema = new Schema(
  {
    _id: { type: String, required: true }, // Discord user id
    wallet: { type: Number, default: economyConfig.startingWallet, min: 0 },
    bank: { type: Number, default: 0, min: 0 },
    bankNotes: { type: Number, default: 0, min: 0 },

    account: {
      xp: { type: Number, default: 0, min: 0 },
      level: { type: Number, default: 0, min: 0 },
      prestige: { type: Number, default: 0, min: 0 },
      /** Highest level ever reached. Unlocks use this, so prestiging never re-locks anything. */
      best: { type: Number, default: 0, min: 0 },
    },

    /** Prestige tokens and the perks bought with them (content/prestige.ts). */
    prestige: {
      tokens: { type: Number, default: 0, min: 0 },
      perks: { type: [String], default: [] },
    },

    /** achievement id → when it was unlocked */
    achievements: { type: Map, of: Date, default: () => new Map() },

    /** itemId → quantity */
    inventory: { type: Map, of: Number, default: () => new Map() },
    /** cooldown key → time it expires */
    cooldowns: { type: Map, of: Date, default: () => new Map() },

    /** Equipped tools. A tool at 0 durability is broken until repaired. */
    tools: {
      pickaxe: { id: { type: String, default: null }, durability: { type: Number, default: 0 } },
      rod: { id: { type: String, default: null }, durability: { type: Number, default: 0 } },
      weapon: { id: { type: String, default: null }, durability: { type: Number, default: 0 } },
      shovel: { id: { type: String, default: null }, durability: { type: Number, default: 0 } },
    },

    /** When each active boost runs out. */
    boosts: {
      xp: { type: Date, default: null },
      coin: { type: Date, default: null },
      luck: { type: Date, default: null },
      /** Guard dog protection (see content/social.ts). */
      guard: { type: Date, default: null },
    },

    cosmetics: {
      owned: { type: [String], default: [] },
      title: { type: String, default: null },
      theme: { type: String, default: null },
      /** Equipped badge, shown next to your name. null hides it. */
      badge: { type: String, default: null },
      /** Rank/profile card background and avatar frame. */
      background: { type: String, default: null },
      frame: { type: String, default: null },
    },

    /** Players from the original bot (set by the v2 migration). */
    veteran: {
      tier: { type: String, enum: ['veteran', 'elite', 'founder', null], default: null },
      /** The one-time welcome-back message has been shown. */
      welcomed: { type: Boolean, default: false },
    },

    /** Daily and weekly quests (content/quests.ts). `base` is the stat value when handed out. */
    quests: {
      daily: {
        day: { type: Number, default: -1 },
        list: [{ id: String, target: Number, base: Number, claimed: { type: Boolean, default: false }, _id: false }],
        rerolls: { type: Number, default: 0 },
        bonusClaimed: { type: Boolean, default: false },
      },
      weekly: {
        week: { type: Number, default: -1 },
        list: [{ id: String, target: Number, base: Number, claimed: { type: Boolean, default: false }, _id: false }],
        rerolls: { type: Number, default: 0 },
        bonusClaimed: { type: Boolean, default: false },
      },
    },

    /** When DM reminders were last sent (UTC day / week numbers). */
    reminders: {
      dailyDay: { type: Number, default: -1 },
      weeklyWeek: { type: Number, default: -1 },
      /** All reminder DMs share a cap (services/reminders.ts): the UTC day, how many went out that day, and the last one. */
      sentDay: { type: Number, default: -1 },
      sentCount: { type: Number, default: 0 },
      lastAt: { type: Date, default: null },
    },

    /** The garden (content/garden.ts). `slots[i]` is plot i: empty when `crop` is null. */
    garden: {
      plots: { type: Number, default: 2 },
      /** Bumped on every change, so two changes can't overwrite each other (services/garden.ts). */
      v: { type: Number, default: 0 },
      slots: { type: [new Schema({
          crop: { type: String, default: null },
          plantedAt: { type: Date, default: null },
          readyAt: { type: Date, default: null },
          watered: { type: Boolean, default: false },
          /** "Ping me when ready" (services/reminders.ts), and whether that ping went out. */
          ping: { type: Boolean, default: false },
          reminded: { type: Boolean, default: false },
          /** Rolled when planted: a giant's weight in kg (content/garden.ts giantRules), else null. */
          giantKg: { type: Number, default: null },
        }, { _id: false })], default: [] },
      /** The tide pool's beds (Fishing 10; content/garden.ts tideRules). */
      tide: { type: [new Schema({
          crop: { type: String, default: null },
          plantedAt: { type: Date, default: null },
          readyAt: { type: Date, default: null },
          watered: { type: Boolean, default: false },
          /** "Ping me when ready" (services/reminders.ts), and whether that ping went out. */
          ping: { type: Boolean, default: false },
          reminded: { type: Boolean, default: false },
          /** Rolled when planted: a giant's weight in kg (content/garden.ts giantRules), else null. */
          giantKg: { type: Number, default: null },
        }, { _id: false })], default: [] },
      /** Your biggest giant: crop, weight, and its size as a multiple of a normal one ×100 (the board value). */
      giant: {
        crop: { type: String, default: null },
        kg: { type: Number, default: 0 },
        score: { type: Number, default: 0 },
      },
    },

    /** A pet expedition (content/pets.ts expeditionRules); `endsAt` null when the pet is home. */
    expedition: {
      risk: { type: String, default: null },
      hours: { type: Number, default: null },
      endsAt: { type: Date, default: null },
      /** "Ping me when back", and whether that ping went out. */
      ping: { type: Boolean, default: false },
      reminded: { type: Boolean, default: false },
    },

    /** One pet (content/pets.ts). Happiness decays from `happiness` at `caredAt`. */
    pet: {
      species: { type: String, default: null },
      name: { type: String, default: null },
      level: { type: Number, default: 1 },
      xp: { type: Number, default: 0 },
      happiness: { type: Number, default: 100 },
      caredAt: { type: Date, default: null },
      fedAt: { type: Date, default: null },
      playedAt: { type: Date, default: null },
    },

    /** One business (content/business.ts). Income builds from `lastTick`, up to the offline cap. */
    business: {
      tier: { type: String, default: null },
      workers: { type: Number, default: 0 },
      manager: { type: Boolean, default: false },
      lastTick: { type: Date, default: null },
      collected: { type: Number, default: 0 },
    },

    /** The week (Monday UTC) a raid / community-goal reward was last paid: one of each per week, across all servers. */
    eventRewards: {
      raidWeek: { type: Number, default: -1 },
      goalWeek: { type: Number, default: -1 },
    },

    /** Chat drops grabbed today (daily cap). */
    drops: {
      day: { type: Number, default: -1 },
      count: { type: Number, default: 0 },
      /** Winter event snowflake drops: their own daily cap (content/winter.ts). */
      snowDay: { type: Number, default: -1 },
      snowCount: { type: Number, default: 0 },
    },

    /** Season results (season number and place), for badges and the profile. */
    seasonAwards: [{ season: Number, place: Number, _id: false }],

    /** Leaderboard values, recomputed after every change (services/boardStats.ts). */
    board: {
      v: { type: Number, default: 0 },
      netWorth: { type: Number, default: 0 },
      level: { type: Number, default: 0 },
      fish: { type: Number, default: 0 },
      gambling: { type: Number, default: 0 },
      streak: { type: Number, default: 0 },
      fishdex: { type: Number, default: 0 },
      achievements: { type: Number, default: 0 },
      giant: { type: Number, default: 0 },
    },

    /** Coins and items sent to other players today (daily giving limit). */
    giving: {
      day: { type: Number, default: -1 },
      coins: { type: Number, default: 0 },
      items: { type: Number, default: 0 },
    },

    /** Daily-rotation purchases for the per-player limits; reset when the day changes. */
    rotation: {
      day: { type: Number, default: -1 },
      bought: { type: Map, of: Number, default: () => new Map() },
    },

    job: {
      current: { type: String, default: 'barista' },
      /** jobId → shifts worked in that job (keeps your rank if you switch back) */
      shifts: { type: Map, of: Number, default: () => new Map() },
    },

    streak: {
      count: { type: Number, default: 0 },
      best: { type: Number, default: 0 },
      lastDaily: { type: Date, default: null },
      /** Day numbers (days since epoch, UTC) of recent daily claims, newest last. */
      days: { type: [Number], default: [] },
      weeklyCount: { type: Number, default: 0 },
      lastWeekly: { type: Date, default: null },
    },

    /** speciesId → { caught, biggest kg } */
    fishdex: {
      type: Map,
      of: new Schema({ caught: { type: Number, default: 0 }, biggest: { type: Number, default: 0 } }, { _id: false }),
      default: () => new Map(),
    },

    /** Item ids the player locked; bulk sales never include them. */
    lockedItems: { type: [String], default: [] },

    /** The "First steps" checklist on the hub. */
    onboarding: {
      crateClaimed: { type: Boolean, default: false },
      /**
       * Getting started (services/onboarding.ts): 0 = not started, 1–4 = the step waiting, 5 = done,
       * -1 = skipped or not for this player (veterans).
       */
      step: { type: Number, default: 0 },
      /** Step 4 ("buy anything in the shop"): set by the shop, paid out by the next interaction. */
      bought: { type: Boolean, default: false },
    },

    /**
     * Starter and welcome-back rewards that can't be sent with /give, /gift, /trade or bet in /duel yet:
     * until `until`, or once the player has 3 active days (services/antiAlt.ts rewardLock).
     */
    rewardLock: {
      coins: { type: Number, default: 0 },
      items: { type: Schema.Types.Mixed, default: {} },
      until: { type: Date, default: null },
    },

    /** Skill XP per gathering activity (content/skills.ts). */
    skills: {
      fish: { type: Number, default: 0 },
      mine: { type: Number, default: 0 },
      hunt: { type: Number, default: 0 },
      dig: { type: Number, default: 0 },
    },
    /** The area each activity uses (remembered from the last `area:` pick; 1 = the first area). */
    areas: {
      fish: { type: Number, default: 1 },
      mine: { type: Number, default: 1 },
      hunt: { type: Number, default: 1 },
      dig: { type: Number, default: 1 },
    },

    /** Collection book (content/collection.ts, services/collection.ts). */
    book: {
      /** Book item ids found at least once (base ids; a shiny counts as finding the item). */
      found: { type: [String], default: [] },
      /** Book item ids found shiny at least once. */
      shiny: { type: [String], default: [] },
      /** Set ids whose reward was paid. */
      sets: { type: [String], default: [] },
      /** Page steps paid, as `<page>:<percent>` (the fish page uses fishdexRewards). */
      steps: { type: [String], default: [] },
      /** Wishlist: up to 5 book items you haven't found yet (services/wishlist.ts). */
      wish: { type: [String], default: [] },
    },

    /**
     * The townsfolk (content/townsfolk.ts, services/townsfolk.ts): each chain's current step (0 not met,
     * 1–5 working on it, 6 finished) and the counter's value when that step started. Oct's steps 1–4 are
     * getting started (onboarding.step), so only its last step is stored.
     */
    town: {
      oct: { step: { type: Number, default: 0 } },
      marlo: { step: { type: Number, default: 0 }, base: { type: Number, default: 0 } },
      grit: { step: { type: Number, default: 0 }, base: { type: Number, default: 0 } },
      wren: { step: { type: Number, default: 0 }, base: { type: Number, default: 0 } },
      sable: { step: { type: Number, default: 0 }, base: { type: Number, default: 0 } },
    },

    /** The UTC day an economy hint was last shown (one a day, across all servers). */
    hintDay: { type: Number, default: null },

    /** Welcome back (services/welcomeBack.ts). */
    welcomeBack: {
      /** A veteran's first-visit chest is claimed (once ever). */
      veteranChest: { type: Boolean, default: false },
      /** The last chest claimed (at most one every 14 days). */
      lastChestAt: { type: Date, default: null },
      /** The chest offered today and not claimed yet: common, rare, epic or veteran. */
      pending: { type: String, default: null },
      offeredDay: { type: Number, default: null },
      /** +25% adventurer XP until then (the veteran chest). */
      xpUntil: { type: Date, default: null },
    },

    /** Fishdex completion rewards already claimed (percentages). */
    fishdexRewards: { type: [Number], default: [] },

    /**
     * When the player uses OctBot (services/economy.ts touch; the Reach report): first and last day seen,
     * how many different days, and the last command or button used. No message content.
     */
    activity: {
      firstSeenAt: { type: Date, default: null },
      lastSeenDay: { type: Number, default: null },
      /** The day seen before `lastSeenDay` (how long they were away). */
      prevSeenDay: { type: Number, default: null },
      daysActive: { type: Number, default: 0 },
      lastCommand: { type: String, default: null },
    },

    stats: {
      worked: { type: Number, default: 0 },
      perfectShifts: { type: Number, default: 0 },
      mined: { type: Number, default: 0 },
      caveIns: { type: Number, default: 0 },
      gemsFound: { type: Number, default: 0 },
      fishCaught: { type: Number, default: 0 },
      fishLost: { type: Number, default: 0 },
      begged: { type: Number, default: 0 },
      searched: { type: Number, default: 0 },
      hunted: { type: Number, default: 0 },
      missedHunts: { type: Number, default: 0 },
      digs: { type: Number, default: 0 },
      crafted: { type: Number, default: 0 },
      treasures: { type: Number, default: 0 },
      crimes: { type: Number, default: 0 },
      crimesFailed: { type: Number, default: 0 },
      /** crimeId → successful attempts (for Phase 3 crime achievements and titles) */
      crimeWins: { type: Map, of: Number, default: () => new Map() },
      crimeLoot: { type: Number, default: 0 },
      /** crime loot itemId → times found */
      crimeLootItems: { type: Map, of: Number, default: () => new Map() },
      /** Messages and voice minutes that earned server XP, across all servers. */
      messages: { type: Number, default: 0 },
      voiceMinutes: { type: Number, default: 0 },
      /** Coins earned from activities (for quests). */
      earned: { type: Number, default: 0 },
      fishSold: { type: Number, default: 0 },
      /** Last message that counted for stats.messages (one per minute across all servers). */
      lastMessageAt: { type: Date, default: null },
      questsDone: { type: Number, default: 0 },
      robsWon: { type: Number, default: 0 },
      robsFailed: { type: Number, default: 0 },
      robbedTimes: { type: Number, default: 0 },
      robbersCaught: { type: Number, default: 0 },
      heists: { type: Number, default: 0 },
      heistsWon: { type: Number, default: 0 },
      duelsWon: { type: Number, default: 0 },
      duelsLost: { type: Number, default: 0 },
      trades: { type: Number, default: 0 },
      gambling: {
        played: { type: Number, default: 0 },
        wagered: { type: Number, default: 0 },
        paidOut: { type: Number, default: 0 },
        /** Biggest net win in one round. */
        biggestWin: { type: Number, default: 0 },
        /** game → totals */
        byGame: {
          type: Map,
          of: new Schema({ played: { type: Number, default: 0 }, wagered: { type: Number, default: 0 }, paidOut: { type: Number, default: 0 } }, { _id: false }),
          default: () => new Map(),
        },
      },
      cratesOpened: { type: Number, default: 0 },
      itemsSold: { type: Number, default: 0 },
      streakFreezesUsed: { type: Number, default: 0 },
      /** Townsfolk steps (content/townsfolk.ts): hunts hit in under a second, uncommon-or-better animals, /map opens. */
      fastHunts: { type: Number, default: 0 },
      goodHunts: { type: Number, default: 0 },
      mapOpened: { type: Number, default: 0 },
      /** `<skill>_<tier>` → successful actions in that area (fish caught, mined, animals bagged, digs). */
      areaUses: { type: Map, of: Number, default: () => new Map() },
      /** Digging area tier → fossils dug up there. */
      fossilsAt: { type: Map, of: Number, default: () => new Map() },
      /** Adventures finished, and scenes played (docs/ADVENTURES.md). */
      adventures: { type: Number, default: 0 },
      adventureSteps: { type: Number, default: 0 },
    },

    /** top.gg votes (content/votes.ts, services/votes.ts). */
    vote: {
      /** When the last counted vote was (one per 12h). */
      lastAt: { type: Date, default: null },
      /** Vote streak: days in a row (UTC) with a vote; lastDay is the day number of the last vote. */
      streak: { type: Number, default: 0 },
      best: { type: Number, default: 0 },
      lastDay: { type: Number, default: -1 },
      total: { type: Number, default: 0 },
      /** This month's voting days (for the monthly badge). */
      month: { type: String, default: null },
      monthDays: { type: [Number], default: [] },
      /** Week number of the last server vote party crate (one a week across servers). */
      partyWeek: { type: Number, default: -1 },
      /** The vote a "you can vote again" DM was sent for (so it's sent once). */
      remindedFor: { type: Date, default: null },
    },

    jailUntil: { type: Date, default: null },
    lastActiveAt: { type: Date, default: () => new Date() },

    settings: {
      dmReminders: { type: Boolean, default: false },
      /** No economy hints after /play and /tts say (services/hints.ts). */
      noHints: { type: Boolean, default: false },
      /** "Don't offer pings": hides the Ping buttons on /garden and /pet. */
      noPings: { type: Boolean, default: false },
      /** Minutes from UTC, worked out from "What time is it for you right now?" (daily reminder); null = not set. */
      tzOffset: { type: Number, default: null },
      /** UTC hour (0–23) to send reminders; null = the hour they usually claim their daily. */
      remindHour: { type: Number, default: null, min: 0, max: 23 },
      /** DM when they can vote on top.gg again. */
      voteReminders: { type: Boolean, default: false },
      /** TTS: never read this player's messages aloud. */
      ttsOptOut: { type: Boolean, default: false },
      /** TTS voice (content/ttsVoices.ts key); null = the server's default. */
      ttsVoice: { type: String, default: null },
      /** TTS: read a message clearly in another language in a voice for that language (tts/voices.ts). */
      ttsMatchLanguage: { type: Boolean, default: false },
    },

    migratedFromV2: { type: Boolean, default: false },
  },
  { collection: 'players', timestamps: true, versionKey: false },
);

// Leaderboards: top-N by each stored value, ties by id
for (const f of ['netWorth', 'level', 'fish', 'gambling', 'streak', 'fishdex', 'achievements', 'giant']) userSchema.index({ [`board.${f}`]: -1, _id: 1 });

// Managers auto-collecting (hourly job)
userSchema.index({ 'business.lastTick': 1 }, { partialFilterExpression: { 'business.manager': true } });

// Only players who opted in to DM reminders (the hourly job reads these)
userSchema.index({ 'settings.dmReminders': 1 }, { partialFilterExpression: { 'settings.dmReminders': true } });

export type UserData = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<UserData>;
export const User = model('User', userSchema);
