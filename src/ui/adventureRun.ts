import { AttachmentBuilder, type EmbedBuilder } from 'discord.js';
import { adventureRules, guideOf, LORE_INTRO, regionName } from '../content/adventures';
import { getItem } from '../content/items';
import { loreOf } from '../content/lore';
import { rarityInfo, type Rarity } from '../content/rarity';
import { areas, skillInfo, type SkillId } from '../content/skills';
import { getNpc } from '../content/townsfolk';
import { stepsFor } from '../game/adventure';
import { materialsLine } from '../game/materials';
import { embed } from '../lib/embeds';
import { coins, relative } from '../lib/format';
import { icon, titleIcon } from '../lib/icons';
import { withItemArt } from '../lib/itemArt';
import { makeId } from '../lib/customId';
import { ADVENTURE_MIN_LEVEL, blocker, choicesAt, openAreas, sceneAt, type Run } from '../services/adventures';
import type { Profile } from '../services/economy';
import { MAX_WISH, wishlistOf } from '../services/wishlist';
import { btn, fit, MAIN, NAV, rows, select, SUGGESTED, type Payload, type Row } from './kit';

/**
 * Adventure screens (docs/ADVENTURES.md): the picker (from /map or /adventure), each scene, the loot summary,
 * a run that timed out, and the public Share post. Buttons: `av:<owner>:<action>:<args>` (components/adventure.ts).
 */
const id = (owner: string, ...args: (string | number)[]) => makeId('av', owner, ...args);
const npc = (skill: SkillId) => getNpc(guideOf[skill])!;
const areaName = (skill: SkillId, tier: number) => areas[skill][tier - 1]!.name;
const verb: Record<SkillId, string> = { fish: 'Fish', mine: 'Mine', hunt: 'Hunt', dig: 'Dig' };

/** Closing lines, in each guide's voice. */
const closing: Record<SkillId, string> = {
  fish: "Decent haul. I'd have got more. You did all right, mind. Don't tell anyone I said that.",
  mine: 'Eh? Done already? In my day an outing took a week.',
  hunt: 'Good. You walked quieter at the end.',
  dig: 'Pleasure doing business. We should do this again. Quietly.',
};

function findLine(itemId: string): string {
  const it = getItem(itemId);
  if (!it) return itemId;
  const r = it.rarity as Rarity;
  return `${it.emoji} **${it.name}** ${icon(r)} ${rarityInfo[r].label} · sells for ${coins(it.sellPrice)}`;
}

/** The picker: one menu of open areas, what that run looks like, and Set off. */
export function pickerView(owner: string, p: Profile, chosen: { skill: SkillId; tier: number } | null, cooldownUntil: Date | null, note?: string): Payload {
  const open = openAreas(p);
  const e = embed('economy').setTitle(`${titleIcon('map')} Adventure`);
  const sel = chosen && open.some((a) => a.skill === chosen.skill && a.tier === chosen.tier) ? chosen : open[0] ?? null;
  const lines: (string | null)[] = [note ?? null, 'A short run in one of your open areas: a few scenes, about two minutes.', ''];
  const why = sel ? blocker(p, sel.skill, sel.tier) : `Adventures open at adventurer level ${ADVENTURE_MIN_LEVEL}.`;
  if (sel) {
    const g = npc(sel.skill);
    lines.push(`${icon(`region_${sel.skill}`)} **${areaName(sel.skill, sel.tier)}** · ${regionName[sel.skill]} · ${stepsFor(sel.tier)} scenes · guide: ${g.emoji} **${g.name}**`);
  }
  const waiting = cooldownUntil && cooldownUntil.getTime() > Date.now();
  if (waiting) lines.push(`${icon('cooldown')} Next adventure ${relative(cooldownUntil)}`);
  else if (why) lines.push(`${icon('locked')} ${why}`);
  lines.push('-# Safe always pays a little. Risky: a find, or nothing. Next run 30 minutes after you set off.');
  e.setDescription(lines.filter((l) => l !== null).join('\n'));
  const components: Row[] = [];
  if (open.length) {
    components.push(select(id(owner, 'sel'), 'Pick an area…', open.slice(0, 25).map((a) => ({
      label: `${areaName(a.skill, a.tier)} · ${regionName[a.skill]}`,
      value: `${a.skill}.${a.tier}`,
      emoji: icon(`region_${a.skill}`),
      description: `${stepsFor(a.tier)} scenes with ${npc(a.skill).name}`,
      default: !!sel && a.skill === sel.skill && a.tier === sel.tier,
    }))));
  }
  const ready = !!sel && !why && !waiting;
  components.push(...rows(
    ready ? btn(id(owner, 'go', sel.skill, sel.tier), 'Set off', SUGGESTED) : btn(id(owner, 'wait'), waiting ? 'Not ready yet' : 'Set off', NAV, { disabled: true }),
    btn(id(owner, 'map'), 'Map', NAV),
  ));
  return { embeds: [e], components, files: [], attachments: [] };
}

/** One scene: what the last choice gave, the guide's line (and a cameo), and the choices. */
export function stepView(run: Run, p: Profile): Payload {
  const g = npc(run.skill);
  const scene = sceneAt(run);
  const e = embed('economy').setTitle(`${g.emoji} ${areaName(run.skill, run.tier)} · scene ${run.step + 1} of ${run.total}`);
  const lines: string[] = [...resultLines(run), ...loreLines(run)];
  if (lines.length) lines.push('');
  lines.push(`> *“${scene.line}”*`);
  const choices = choicesAt(run);
  const cameo = choices.includes('cameo') ? run.plan.cameo : null;
  if (cameo) {
    const c = getNpc(cameo.npc)!;
    lines.push(`${c.emoji} **${c.name} drops by.**`, `> ${c.emoji} *“${cameo.line}”*`);
  }
  // The full hint once (scene 1); after that just the countdown, plus what's new on this scene
  const hints: string[] = [];
  if (run.step === 0) hints.push('Safe: materials and a few coins', 'Risky: a find, or nothing');
  if (cameo) hints.push(`${getNpc(cameo.npc)!.name}: a gift`);
  if (choices.includes('trick')) hints.push(`${g.name}'s trick: a sure find`);
  hints.push(`Choose ${relative(run.deadline)}`);
  lines.push('', `-# ${hints.join(' · ')}`);
  e.setDescription(lines.join('\n'));
  const buttons = [
    btn(id(run.userId, 'c', run.id, run.step, 'safe'), fit(scene.safe), NAV),
    cameo
      ? btn(id(run.userId, 'c', run.id, run.step, 'cameo'), fit(cameo.label), SUGGESTED, { emoji: getNpc(cameo.npc)!.emoji })
      : btn(id(run.userId, 'c', run.id, run.step, 'risky'), fit(scene.risky), SUGGESTED),
  ];
  if (choices.includes('trick') && scene.trick) buttons.push(btn(id(run.userId, 'c', run.id, run.step, 'trick'), fit(scene.trick.label), SUGGESTED, { emoji: g.emoji }));
  if (run.lore && !run.lore.added && wishlistOf(p).length < MAX_WISH && !wishlistOf(p).includes(run.lore.itemId)) {
    buttons.push(btn(id(run.userId, 'wish', run.id), 'Add to wishlist', MAIN, { emoji: '⭐' }));
  }
  return { embeds: [e], components: rows(...buttons), files: withItemArt(e, `npc_${g.id}`), attachments: [] };
}

/** "Waded out: Seahorse (Rare) · +22 Fishing XP" for the last choice. */
function resultLines(run: Run): string[] {
  if (!run.last) return [];
  const { outcome, line } = run.last;
  const out: string[] = [];
  if (run.last.choice === 'trick' && line) out.push(`> *“${line}”*`);
  if (run.last.choice === 'cameo' && line) out.push(`-# ${line}`);
  const xp = outcome.skillXp ? ` · +${outcome.skillXp} ${skillInfo[run.skill].name} XP` : '';
  if (outcome.failed) out.push(`${icon('error')} ${line ?? 'Nothing this time.'}${xp}`);
  else if (outcome.find) out.push(`${icon('success')} ${findLine(outcome.find)}${xp}`);
  else {
    const mats = Object.entries(outcome.items).filter(([, q]) => q > 0).map(([m, q]) => `${q}× ${getItem(m)?.name ?? m}`).join(', ');
    out.push(`${icon('success')} ${[mats, outcome.coins ? `**${coins(outcome.coins)}**` : null].filter(Boolean).join(' · ')}${xp}`);
  }
  return out;
}

function loreLines(run: Run): string[] {
  if (!run.lore) return [];
  const it = getItem(run.lore.itemId);
  const lore = loreOf(run.lore.itemId);
  if (!it || !lore) return [];
  if (run.lore.added) return [`-# ⭐ ${it.name} is on your wishlist.`];
  return [`📜 ${LORE_INTRO[run.skill]} *“${lore}”*`, `-# That's the ${it.name}. You haven't found one yet.`];
}

/** The best find (highest sell price), for the thumbnail and the share post. */
const best = (run: Run) => run.finds.slice().sort((a, b) => (getItem(b)?.sellPrice ?? 0) - (getItem(a)?.sellPrice ?? 0))[0] ?? null;

function lootLines(run: Run): string[] {
  const lines = run.finds.map(findLine);
  const mats = materialsLine(run.materials)?.replace(/^-# Materials: /, '');
  const extra = [mats, run.coins ? `**${coins(run.coins)}**` : null].filter(Boolean).join(' · ');
  if (extra) lines.push(extra);
  if (!lines.length) lines.push('Nothing this time. The island keeps some secrets.');
  return lines;
}

/** The loot summary after the last scene. */
export function summaryView(run: Run, p: Profile, cooldownUntil: Date | null): Payload {
  const g = npc(run.skill);
  const e = embed('economy').setTitle(`${titleIcon('map')} Adventure done · ${areaName(run.skill, run.tier)}`);
  const lines = [
    ...resultLines(run), '',
    `> *“${closing[run.skill]}”*`, '',
    ...lootLines(run), '',
    `**+${run.skillXp} ${skillInfo[run.skill].name} XP** · +${adventureRules.finishXp} adventurer XP`,
    ...loreLines(run),
    cooldownUntil ? `-# Next adventure ${relative(cooldownUntil)}` : '',
  ];
  e.setDescription(lines.join('\n').replace(/\n{3,}/g, '\n\n').trim());
  const top = best(run);
  const files = withItemArt(e, top ?? `npc_${g.id}`);
  const buttons = [
    btn(id(run.userId, 'share', run.id), run.shared ? 'Shared' : 'Share', SUGGESTED, { disabled: run.shared || !run.finds.length }),
    btn(makeId('go', run.userId, run.skill), `${verb[run.skill]} here`, NAV),
    btn(id(run.userId, 'map'), 'Map', NAV),
  ];
  if (run.lore && !run.lore.added && wishlistOf(p).length < MAX_WISH && !wishlistOf(p).includes(run.lore.itemId)) {
    buttons.push(btn(id(run.userId, 'wish', run.id), 'Add to wishlist', MAIN, { emoji: '⭐' }));
  }
  return { embeds: [e], components: rows(...buttons), files, attachments: [] };
}

/** A run whose step wasn't answered in time: it ended, and everything found is kept. */
export function timedOutView(run: Run, cooldownUntil: Date | null = null): Payload {
  const g = npc(run.skill);
  const e = embed('economy').setTitle(`${g.emoji} The trail went cold · ${areaName(run.skill, run.tier)}`);
  e.setDescription([
    `${icon('cooldown')} No choice in ${Math.round(adventureRules.stepMs / 1000)} seconds, so the run ended after scene ${run.step} of ${run.total}.`,
    '**You keep everything you found:**',
    ...lootLines(run),
    run.skillXp ? `-# +${run.skillXp} ${skillInfo[run.skill].name} XP` : '',
    cooldownUntil ? `-# Next adventure ${relative(cooldownUntil)}` : '',
  ].filter(Boolean).join('\n'));
  const files = withItemArt(e, best(run) ?? `npc_${g.id}`);
  return { embeds: [e], components: rows(btn(id(run.userId, 'map'), 'Map', NAV)), files, attachments: [] };
}

/** The public post when a player presses Share: one line and the best find (never a ping). */
export function shareView(run: Run, name: string): { embeds: EmbedBuilder[]; files: AttachmentBuilder[] } {
  const g = npc(run.skill);
  const top = best(run);
  const it = top ? getItem(top) : null;
  const more = run.finds.length - 1;
  const e = embed('economy').setDescription(`${g.emoji} **${name}** went on an adventure at the ${areaName(run.skill, run.tier)} with ${g.name}${it ? ` and found ${it.emoji} **${it.name}** ${icon(it.rarity as Rarity)}${more > 0 ? ` and ${more} more` : ''}` : ''}.`);
  return { embeds: [e], files: top ? withItemArt(e, top) : [] };
}
