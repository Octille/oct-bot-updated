import type { SkillId } from './skills';
import type { NpcId } from './townsfolk';

/**
 * Adventures (/adventure, docs/ADVENTURES.md): short runs in an open area of Oct's Island. Each region has a
 * guide (their portrait and voice), five scenes and a trick in two of them; any other townsperson can cameo.
 * Text as approved on 2026-12-06. Rewards come from the area's existing finds: no new items, no coin multiplier.
 */
export interface Scene {
  /** Short title (not shown to players today; used in logs and tests). */
  title: string;
  /** The guide's line. */
  line: string;
  safe: string;
  risky: string;
  /** What's said when Risky finds nothing. */
  fail: string;
  /** The guide's trick: a sure find, uncommon or better. */
  trick?: { label: string; line: string };
}

export const guideOf: Record<SkillId, NpcId> = { fish: 'marlo', mine: 'grit', hunt: 'wren', dig: 'sable' };
export const regionName: Record<SkillId, string> = { fish: 'Coast', mine: 'Caves', hunt: 'Wilds', dig: 'Ruins' };

export const scenes: Record<SkillId, readonly Scene[]> = {
  fish: [
    { title: "Tide's out", line: "Tide's out. Rock pools full of things that didn't read the timetable.",
      safe: 'Poke the pools', risky: 'Wade to the far rocks', fail: "You're soaked. The rocks were further than they looked." },
    { title: 'The gull', line: "That gull's got a fish bigger than its opinion of itself. Your move.",
      safe: 'Let it have it', risky: 'Grab the fish', fail: 'The gull keeps the fish and your dignity.',
      trick: { label: 'Toss it a sardine', line: 'Old trade. Gull gets a snack, you get the good one.' } },
    { title: 'The wreck', line: "Half a rowboat, belly up. Somebody's bad day. Could be your good one.",
      safe: 'Look under the seat', risky: 'Pry the hull open', fail: 'Just barnacles. Angry barnacles.' },
    { title: 'The shoal', line: "Shoal coming in, silver as a new coin. Cast now or forever hold your bait.",
      safe: "Cast where it's calm", risky: 'Cast into the middle', fail: "Line's a bird's nest. Happens to the best. Mostly to you.",
      trick: { label: 'Do what Marlo does', line: "Watch my wrist. No, my wrist. That's my elbow." } },
    { title: 'Fog bank', line: "Fog's rolling in. I've lost better boats than yours in that.",
      safe: 'Head back along the shore', risky: 'Row into the fog', fail: 'You row in a circle. Marlo times it.' },
  ],
  mine: [
    { title: 'The narrow seam', line: 'Narrow seam, wide pockets, my old dad said. Or wide seam. One of those.',
      safe: 'Chip at the edge', risky: 'Swing at the middle', fail: "Rockfall. Small one. Your pride's the only casualty." },
    { title: 'The echo', line: "Shout in there. If the cave shouts back rude, it's hollow.",
      safe: 'Tap the wall', risky: 'Shout', fail: 'The cave was rude. Nothing in it but attitude.',
      trick: { label: 'Let Grit listen', line: 'Eh? No, louder. There. Hollow as my teeth.' } },
    { title: 'The glow', line: "Rocks don't glow unless they've got a reason. Or a fever.",
      safe: 'Mark it for later', risky: 'Reach into the crack', fail: 'Singed fingers. The glow was a beetle.' },
    { title: 'The old cart', line: "That cart's been down here longer than me. Almost.",
      safe: 'Search the cart', risky: 'Ride it down the old rails', fail: "The rails end. You don't, luckily.",
      trick: { label: "Push, don't ride", line: "Riding's for folk who like hospitals." } },
    { title: 'The drip', line: "Water's dripping up. That's magic, or I've been down here too long. Both, likely.",
      safe: 'Leave it be', risky: 'Follow the drip', fail: 'It leads to a puddle. A very ordinary puddle.' },
  ],
  hunt: [
    { title: 'Tracks', line: 'Fresh tracks. Big. Walk quiet.',
      safe: 'Follow at a distance', risky: 'Close the gap', fail: 'It heard you. Everything heard you.' },
    { title: 'The bramble', line: "Something's caught in there. Free it, or don't.",
      safe: 'Cut it loose', risky: 'Reach in bare-handed', fail: 'Thorns. Lots of them. Nothing else.',
      trick: { label: 'Hold still, like Wren', line: "Hold still. It'll stop thrashing. Then it's yours." } },
    { title: 'The clearing', line: 'Clearing ahead. Too quiet. I like it.',
      safe: 'Go round the edge', risky: 'Cross the middle', fail: 'Every bird in the clearing leaves at once. So does everything else.' },
    { title: 'The high nest', line: 'Feathers up there worth more than your boots.',
      safe: "Gather what's fallen", risky: 'Climb', fail: 'The branch had other plans.',
      trick: { label: 'Watch the parent', line: "It'll show you where it hides the good stuff. Parents do." } },
    { title: 'Rain coming', line: "Rain's coming. Animals know first. Watch which way they run.",
      safe: 'Take shelter', risky: 'Run with them', fail: 'You run. They run faster. Rain wins.' },
  ],
  dig: [
    { title: 'The loose tile', line: "That tile's been lifted before. Someone wanted it found. Or didn't.",
      safe: 'Brush around it', risky: 'Lift it', fail: 'Empty. Someone did want it found. By someone else.' },
    { title: 'The statue', line: "She's pointing. Statues rarely point at nothing. Rarely.",
      safe: 'Dig at her feet', risky: 'Follow the finger', fail: 'She was pointing at a pigeon.',
      trick: { label: 'Ask Sable', line: "I knew the fellow who carved her. Let's just say he left. Quickly." } },
    { title: 'The locked door', line: "A door. Locked. I didn't say I'd open it. I said I know how.",
      safe: 'Check the frame', risky: 'Force it', fail: 'It opens onto a wall. Some doors are jokes.',
      trick: { label: 'Allow me', line: "Don't watch. It ruins the magic." } },
    { title: 'The groaning ceiling', line: "The ceiling's thinking about it. Let's not be here when it decides.",
      safe: "Grab what's near and go", risky: 'One more dig', fail: 'Dust everywhere. You leave with a cough and nothing else.' },
    { title: 'Fresh footprints', line: "Footprints. Fresh. We're not the first here. Just the best.",
      safe: "Dig where they didn't", risky: 'Dig where they did, deeper', fail: 'They got there first. They took the lot.' },
  ],
};

export type CameoKind = 'extraStep' | 'trade' | 'gem' | 'animal' | 'crimeLoot';
export interface Cameo { npc: NpcId; line: string; label: string; kind: CameoKind; /** Said when you take it. */ after: string }

/** Townsfolk passing by (never the run's guide). Each replaces that step's Risky button. */
export const cameos: readonly Cameo[] = [
  { npc: 'oct', line: "Oh! You're adventuring! Can I come? I'll be quiet. I'm never quiet.", label: 'Bring Oct along', kind: 'extraStep',
    after: 'Oct tags along. One more scene, and a sure find on it.' },
  { npc: 'marlo', line: "Fancy a trade? Your smallest find for one of my fish. Don't make it weird.", label: 'Trade with Marlo', kind: 'trade',
    after: "Marlo swaps it for one of his. He doesn't say which was better." },
  { npc: 'grit', line: "Eh? Is this the Caves? Doesn't matter. Found this in my boot.", label: "Take Grit's find", kind: 'gem',
    after: 'Old Grit hands it over and wanders off the wrong way.' },
  { npc: 'wren', line: 'Saw you from the treeline. You walk loud. Here.', label: 'Take it', kind: 'animal',
    after: "Wren's gone before you can say thanks." },
  { npc: 'sable', line: "A small favour, between friends. Hold this. Don't open it.", label: 'Hold it', kind: 'crimeLoot',
    after: "You never see Sable again. Today. You keep the package." },
];

/** The lore page (a rare event): the intro before the item's lore line, by region. */
export const LORE_INTRO: Record<SkillId, string> = {
  fish: 'A torn page, wedged in the rocks:',
  mine: 'A torn page, tucked in a crack:',
  hunt: 'A torn page, caught in a bramble:',
  dig: 'A torn page, under a loose stone:',
};

export const adventureRules = {
  /** Adventures open at this adventurer level (like the garden): new players learn the activities first. */
  minLevel: 3,
  /** Own cooldown (seconds), separate from the activities'. */
  cooldown: 30 * 60,
  /** How long a step waits for a choice before the run ends (you keep what you found). */
  stepMs: 90_000,
  /** Scenes by area tier (1–5). */
  steps: [3, 3, 4, 4, 5] as const,
  /** Safe: coins by area tier, plus 1–2 materials. */
  safeCoins: [20, 40, 60, 90, 130] as const,
  /**
   * Risky: chance of a find, and the extra rarity luck it rolls with. Tuned with the guide's trick (once a run,
   * a plain find) and the Caves' gem share so a run stays near half to one action of the activity and the
   * late-game income guard holds (BALANCE.md "Adventures"; the first draft's 55% and uncommon+ trick were ~2×).
   */
  riskyChance: 0.3,
  riskyLuck: 0.25,
  /** The guide's trick is offered at most once a run (the first trick scene); it's a sure find. */
  tricksPerRun: 1,
  /** In the Caves a find is a gem this often, like /mine (gems are a bonus there); otherwise an ore pocket: 2 materials. */
  cavesGemShare: 0.25,
  cameoChance: 0.1,
  loreChance: 0.05,
  /** Adventurer XP for finishing a run. */
  finishXp: 10,
  /** Skill XP per step: half the activity's per-action XP (content/skills.ts), with the rare/epic bonuses. */
  stepXpShare: 0.5,
  /** Runs a day in the income model (BALANCE.md "Adventures"). */
  runsPerDay: 3,
} as const;
