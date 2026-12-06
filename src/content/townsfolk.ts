import type { SkillId } from './skills';

/**
 * RPG Phase 1 (docs/RPG-PHASE1.md): the townsfolk of Oct's Island. Each has a 5-step chain; a step is
 * claimed by talking to them in the journal (/menu › Quests & townsfolk › Townsfolk; private), which pays it and starts the next one. Dialogue is
 * as approved on 2026-12-06. Oct's chain is the prologue: steps 1–4 are getting started
 * (content/starter.ts, paid there), step 5 is opening the map.
 *
 * Rewards are XP only (skill XP and adventurer XP), plus a craft-only cosmetic recipe and a title at the
 * end of each chain: no coins (BALANCE.md).
 */
export type NpcId = 'oct' | 'marlo' | 'grit' | 'wren' | 'sable';

/**
 * What a step counts. `stats.<path>` is a stat; the others are worked out from the profile
 * (services/townsfolk.ts counterOf). Progress is the growth since the step started, or the total when
 * `absolute` (book pages).
 */
export type Counter =
  | `stats.${string}`
  | 'rareFish'
  | 'fishSpecies'
  | 'animalSpecies'
  | 'crimeWins'
  | 'epicLoot';

export interface ChainStep {
  /** What to do, shown in /adventure and the journal ("Catch 5 fish"). */
  task: string;
  counter: Counter;
  target: number;
  absolute?: boolean;
  /** Said when the step starts. */
  start: string;
  /** Said when you claim it. */
  done: string;
  /** Skill XP for claiming it (the townsperson's skill), and adventurer (account) XP. */
  skillXp?: { skill: SkillId; xp: number };
  xp: number;
  /** The activity that advances it (journal button). */
  activity?: 'fish' | 'mine' | 'hunt' | 'dig' | 'crime' | 'work' | 'daily';
}

export interface Npc {
  id: NpcId;
  name: string;
  role: string;
  emoji: string;
  /** One line about them in /adventure. */
  blurb: string;
  /** Said when you first meet them (before step 1 starts). */
  hello: string;
  steps: readonly ChainStep[];
  /** The chain's last step also gives these (cosmetic ids, content/cosmetics.ts). */
  title: string;
  recipe?: string;
  /** The journal shortcut the chain unlocks. */
  shortcut?: { label: string; activity: 'fish' | 'mine' | 'hunt' | 'dig' | 'crime' };
}

const fishXp = (xp: number) => ({ skill: 'fish' as const, xp });
const mineXp = (xp: number) => ({ skill: 'mine' as const, xp });
const digXp = (xp: number) => ({ skill: 'dig' as const, xp });
const huntXp = (xp: number) => ({ skill: 'hunt' as const, xp });

export const npcs: readonly Npc[] = [
  {
    id: 'oct', name: 'Oct', role: 'Guide', emoji: '🐙',
    blurb: 'Warm, curious, a little silly. Talks with all eight arms.',
    hello: "Welcome ashore! I'm Oct: eight arms, one job, and that job is you.",
    title: 'title_islander',
    // Steps 1–4 mirror getting started (content/starter.ts) and are paid there; only step 5 is claimed here
    steps: [
      { task: 'Do a shift with /work', counter: 'stats.worked', target: 1, xp: 0, activity: 'work',
        start: "Welcome ashore! I'm Oct: eight arms, one job, and that job is you. First, let's earn you some shells. Try `/work`.",
        done: 'Look at you, gainfully employed! The fish market will be thrilled.' },
      { task: 'Catch a fish', counter: 'stats.fishCaught', target: 1, xp: 0, activity: 'fish',
        start: 'The water here is friendly. Mostly. Cast a line with `/fish` and tell me what bites.',
        done: "A real fish! I'd hug you, but I'd get you wet." },
      { task: 'Claim /daily', counter: 'stats.dailies', target: 1, xp: 0, activity: 'daily',
        start: 'The island leaves a little something at your door every day. Open it with `/daily`, and come back tomorrow for more.',
        done: "Every day you come back, it gets a bit better. That's island life." },
      { task: 'Buy something in /shop', counter: 'stats.bought', target: 1, xp: 0,
        start: "Market day! Spend a few shells in `/shop`. A good tool, a snack, I won't judge.",
        done: "Spending like a local already. I'm so proud I could ink." },
      { task: 'Open the island map', counter: 'stats.mapOpened', target: 1, xp: 0,
        start: 'Here\'s the whole island. The fog clears as your skills grow. Marlo, Grit, Wren and Sable want to meet you.',
        done: "That's everyone! The island's yours now. I'll be around, probably under something." },
    ],
  },
  {
    id: 'marlo', name: 'Marlo', role: 'Fishmonger', emoji: '🎣',
    blurb: 'Gruff, brisk, secretly soft. Talks like he\'s haggling.',
    hello: "You're the one Oct won't stop talking about?",
    title: 'title_marlo', recipe: 'bg_tidewater', shortcut: { label: 'Go fishing', activity: 'fish' },
    steps: [
      { task: 'Catch 5 fish', counter: 'stats.fishCaught', target: 5, skillXp: fishXp(150), xp: 50, activity: 'fish',
        start: "You're the one Oct won't stop talking about? Bring me five fish. Any fish. I'm not fussy. I'm a little fussy.",
        done: "Five. Not bad, not great. The sea's got a long memory, kid." },
      { task: 'Catch a rare-or-better fish', counter: 'rareFish', target: 1, skillXp: fishXp(300), xp: 50, activity: 'fish',
        start: 'Sardines pay the rent. Rare ones pay for the boat. Get me something with a bit of shine on it.',
        done: "Now that's worth weighing. Don't tell the gulls." },
      { task: 'Catch a fish in the River (Fishing 10)', counter: 'stats.areaUses.fish_2', target: 1, skillXp: fishXp(450), xp: 50, activity: 'fish',
        start: "River's running fast this week. Eels, pike, the odd sturgeon. Get your Fishing up and go see.",
        done: 'Smell that? Fresh water and opportunity.' },
      { task: 'Fill 12 Fish entries in your book', counter: 'fishSpecies', target: 12, absolute: true, skillXp: fishXp(600), xp: 50, activity: 'fish',
        start: "A fishmonger who doesn't know his fish is just a man with a bucket. Twelve pages in that book of yours.",
        done: "Twelve. You're starting to know the difference between a carp and a catastrophe." },
      { task: 'Catch a fish at the Reef (Fishing 20)', counter: 'stats.areaUses.fish_3', target: 1, skillXp: fishXp(800), xp: 50, activity: 'fish',
        start: "Past the breakers there's a reef. Colours you won't believe. Bring me proof and I'll show you the old trick.",
        done: "Hah! You've got salt in you after all. Here, this is how my father tied his lines." },
    ],
  },
  {
    id: 'grit', name: 'Old Grit', role: 'Miner', emoji: '⛏️',
    blurb: 'Ancient, slow, speaks in rock proverbs, conveniently hard of hearing.',
    hello: 'Eh? Speak up.',
    title: 'title_rockhound', recipe: 'frame_lantern', shortcut: { label: 'Go mining', activity: 'mine' },
    steps: [
      { task: 'Mine 5 times', counter: 'stats.mined', target: 5, skillXp: mineXp(150), xp: 50, activity: 'mine',
        start: 'Eh? Speak up. Oh, you want to dig. Everyone wants to dig. Swing a pick five times and come back with your arms on.',
        done: 'Arms still attached. Good start. Most don\'t manage that.' },
      { task: 'Find a gem', counter: 'stats.gemsFound', target: 1, skillXp: mineXp(300), xp: 50, activity: 'mine',
        start: "A rock's a rock till it sparkles. Find me a gem and I'll tell you where the good ones sleep.",
        done: "There. See how it catches the light? That's the island saying hello." },
      { task: 'Dig up a treasure', counter: 'stats.treasures', target: 1, skillXp: digXp(450), xp: 50, activity: 'dig',
        start: 'The ground keeps what people drop. Coins, keys, the odd crown. Dig till it gives you something back.',
        done: "Somebody lost that. Now somebody found it. That's the whole job, really." },
      { task: 'Mine in the Copper Caves (Mining 10)', counter: 'stats.areaUses.mine_2', target: 1, skillXp: mineXp(600), xp: 50, activity: 'mine',
        start: "Green walls, warm air. The Copper Caves remember my grandfather's pick. Go and listen.",
        done: 'You heard it too? The tapping? ...No? Must be my ears.' },
      { task: 'Find a fossil in the Desert Ruins (Digging 20)', counter: 'stats.fossilsAt.3', target: 1, skillXp: digXp(800), xp: 50, activity: 'dig',
        start: "Bones in the sand older than this island's name. Bring me one and we're square.",
        done: "Old as me, nearly. Keep the lantern lit, rockhound. You've earned it." },
    ],
  },
  {
    id: 'wren', name: 'Wren', role: 'Hunter', emoji: '🏹',
    blurb: 'Quiet, sharp, few words. Respects the animals more than people.',
    hello: 'Quiet. You\'ll scare them.',
    title: 'title_trailwise', recipe: 'frame_feathered', shortcut: { label: 'Go hunting', activity: 'hunt' },
    steps: [
      { task: 'Hunt 3 times', counter: 'stats.hunted', target: 3, skillXp: huntXp(150), xp: 50, activity: 'hunt',
        start: "Quiet. You'll scare them. ...Three hunts. Then we talk.",
        done: 'Better. Still loud.' },
      { task: 'Hit a hunt in under 1 second', counter: 'stats.fastHunts', target: 1, skillXp: huntXp(300), xp: 50, activity: 'hunt',
        start: 'Fast hands are fine. Fast eyes are better. Under a second. Show me.',
        done: "There it is. Don't let it go to your head." },
      { task: 'Bag an uncommon-or-better animal', counter: 'stats.goodHunts', target: 1, skillXp: huntXp(450), xp: 50, activity: 'hunt',
        start: "The meadow isn't just rabbits. Look closer.",
        done: "See? It was always there. You just hadn't looked." },
      { task: 'Hunt in the Forest (Hunting 10)', counter: 'stats.areaUses.hunt_2', target: 1, skillXp: huntXp(600), xp: 50, activity: 'hunt',
        start: "Trees hide things. That's what trees are for. Go.",
        done: 'You came back. Most people come back slower.' },
      { task: 'Find 10 different animals for your book', counter: 'animalSpecies', target: 10, absolute: true, skillXp: huntXp(800), xp: 50, activity: 'hunt',
        start: "Ten kinds. Then you'll know this island better than most who live on it.",
        done: "Ten. ...Good. Take this. You'll know what it's for." },
    ],
  },
  {
    id: 'sable', name: 'Sable', role: 'Fixer', emoji: '🎭',
    blurb: 'Smooth, sly, talks in hints, never names anything directly.',
    hello: 'Relax. Nobody\'s watching.',
    title: 'title_contact', recipe: 'theme_velvet', shortcut: { label: 'Do a job', activity: 'crime' },
    steps: [
      { task: 'Pull off 3 crimes', counter: 'crimeWins', target: 3, xp: 100, activity: 'crime',
        start: "Relax. Nobody's watching. Well, nobody who'll talk. Three small jobs. Clean ones.",
        done: 'Tidy. I like tidy.' },
      { task: 'Swipe a piece of crime loot', counter: 'stats.crimeLoot', target: 1, xp: 150, activity: 'crime',
        start: 'Shiny little things go missing on this island all the time. Make one of them yours.',
        done: "Pretty. Don't wear it in town." },
      { task: 'Join a heist', counter: 'stats.heists', target: 1, xp: 200,
        start: 'Big jobs need a crew. Find one. Or start one; people follow confidence.',
        done: "See? Nobody asked any questions. That's the trick." },
      { task: 'Get epic-or-better crime loot', counter: 'epicLoot', target: 1, xp: 300, activity: 'crime',
        start: "The good stuff isn't in pockets. It's behind glass.",
        done: "Oh, that one's going to be missed. Delightful." },
      { task: 'Pull off a heist that pays out', counter: 'stats.heistsWon', target: 1, xp: 500,
        start: "One last job. You know how it is. There's always one last job.",
        done: "You're good. Don't let it get around. Here: something only my friends get." },
    ],
  },
];

export const CHAIN_LENGTH = 5;
/** town.<npc>.step value once the chain is finished. */
export const CHAIN_DONE = CHAIN_LENGTH + 1;

export function getNpc(id: string): Npc | undefined {
  return npcs.find((n) => n.id === id);
}

/** Whose voice each activity has (the story voice on results). Sable has the Ruins (digging) since adventures (2026-12-06). */
export const voiceOf: Partial<Record<string, NpcId>> = { fish: 'marlo', mine: 'grit', dig: 'sable', hunt: 'wren', crime: 'sable' };

/**
 * Story voice: one line on each activity result from that area's townsperson, rotating through three per
 * area (key `<skill>_<tier>`; crime has its own three).
 */
export const voiceLines: Record<string, readonly string[]> = {
  fish_1: ['Pond fish are lazy. Like my cousin.', "Still water, slow fish. Good for practice, bad for bragging.", 'Frogs are watching. They judge.'],
  fish_2: ['Fast water, fast fish. Keep your thumb on the line.', 'Eels go where they like. Let them think it was their idea.', "River's never the same twice. Neither are the prices."],
  fish_3: ['Mind the coral. It bites back.', 'Bright fish, sharp spines. Gloves, kid.', "Turtles here are older than my boat. And slower. Barely."],
  fish_4: ['Down there the fish have teeth on their teeth.', "Deep water pays deep. Don't spend it all at once.", 'If the line goes cold, let go. Some things you don\'t want aboard.'],
  fish_5: ["Don't look down too long. Something might look up.", "Nobody's seen the bottom. Nobody's come back saying so, anyway.", 'Lights down there. Not ours.'],
  mine_1: ["Honest rock. Doesn't lie, doesn't give much.", 'Every boulder was a mountain once. Be respectful.', 'Swing from the hips. Or the knees. Whatever you\'ve got left.'],
  mine_2: ['Green walls mean copper. Or moss. Lick it to check. Don\'t.', 'My grandfather dug this tunnel. Then he dug a bigger one. Show-off.', 'Warm in here. The rock remembers summer.'],
  mine_3: ['Sing in here and the walls sing back.', "Crystals grow slower than I walk. That's saying something.", "Don't touch the big one. Nobody touches the big one."],
  mine_4: ['Hot enough to cook breakfast. I have.', 'If your boots start smoking, walk faster.', 'The mountain breathes down here. Mind its breath.'],
  mine_5: ["Rocks shouldn't float. These do. I don't ask.", 'Gravity takes a day off down here. Hold on to something.', "Whatever's on the other side of the rift, it's quiet. Too quiet."],
  hunt_1: ["Easy ground. Don't get used to it.", 'Wind in your face. Always.', 'Rabbits. Fine. Start somewhere.'],
  hunt_2: ["Listen for the quiet. That's where they are.", 'Owls see you before you see them. Accept it.', 'Step on a twig and the whole forest knows.'],
  hunt_3: ['Tracks last forever in snow. So do mistakes.', 'Cold makes you slow. Animals know.', 'White on white. Look for the shadows.'],
  hunt_4: ['Everything here is watching you. Watch back.', 'If it\'s bright, it\'s poisonous. If it\'s dull, it\'s hungry.', 'Vines move. Not always because of the wind.'],
  hunt_5: ["Thunder, no rain. Something's coming.", 'Dust on the horizon. Either a herd or trouble.', 'Out here the sun hunts too.'],
  dig_1: ["Every tide brings something in. Some of it was even lost on purpose.", "Pirates buried things here. Badly. Their loss, darling.", "Dig like nobody's watching. Someone always is, of course."],
  dig_2: ["Under every cobble, someone's little secret. I collect those.", "This street remembers who owed whom. So do I.", "Old Town keeps its doors shut. Not its floors."],
  dig_3: ["Kings built this. Sand won. Sand always wins, eventually.", "Brush gently. Bones are shy, and so are their owners' heirs.", "The scorpions were here first. Let's not tell them we're here at all."],
  dig_4: ["Ice keeps secrets better than people. Nearly as well as me.", "Frozen things wake up grumpy. Be a dear and dig quietly.", "Something's under there with its eyes open. Figuratively. I hope."],
  dig_5: ["Drained for one tide. Dig fast, ask questions later. Or never.", "A whole city, and not a soul to strike a deal with. Pity.", "The statues saw everything. Lucky for us, they don't talk."],
  crime: ["Hands where people can see them. Mostly.", 'A good job is one nobody remembers.', "Smile. It's the best disguise there is."],
};

/** A rotating voice line (changes every few minutes, so repeats are spread out). */
export function voiceLine(key: string, now = Date.now()): string | null {
  const list = voiceLines[key];
  if (!list?.length) return null;
  return list[Math.floor(now / 180_000) % list.length]!;
}
