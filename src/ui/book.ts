import { isHybrid } from '../content/garden';
import { AttachmentBuilder, type EmbedBuilder } from 'discord.js';
import { bookSets, livePages, type BookPage } from '../content/collection';
import { getItem } from '../content/items';
import { pageById, pageProgress, setComplete, stepReached } from '../game/collection';
import { bookPageCard } from '../lib/cards';
import { embed } from '../lib/embeds';
import { coins } from '../lib/format';
import { icon, titleIcon } from '../lib/icons';
import { makeId } from '../lib/customId';
import type { Profile } from '../services/economy';
import { btn, MAIN, NAV, row, rows, type Row } from './kit';
import { MAX_WISH, whereText, wishlistOf } from '../services/wishlist';

/** Items per image (5 × 4). Longer pages get Prev/Next. */
const PER_PART = 20;
const ACCENT = '#7f83be';

export interface BookPayload { embeds: EmbedBuilder[]; components: Row[]; files: AttachmentBuilder[]; attachments: [] }

/**
 * The collection book (/collection): a page as an image with the page buttons, or the Sets list.
 * `view` is a page id or 'sets'. Buttons are `bk:<viewer>:<owner of the book>:<view>:<part>[:prev|next]`.
 */
export async function bookView(viewer: string, p: Profile, ownerName: string, view: string, part = 0, notes: string[] = []): Promise<BookPayload> {
  const pages = livePages();
  const own = viewer === p._id;
  const whose = own ? 'Your' : `${ownerName}'s`;
  const nav = rows(
    ...pages.map((pg) => btn(makeId('bk', viewer, p._id, pg.id, 0), pg.title, pg.id === view ? MAIN : NAV, { emoji: pg.emoji })),
    btn(makeId('bk', viewer, p._id, 'sets', 0), 'Sets', view === 'sets' ? MAIN : NAV),
  );

  if (view === 'sets') {
    const lines = pages.flatMap((pg) => {
      const sets = bookSets.filter((s) => s.page === pg.id);
      if (!sets.length) return [];
      return [`**${pg.emoji} ${pg.title}**`, ...sets.map((s) => {
        const have = s.items.filter((id) => (p.book?.found ?? []).includes(id)).length;
        const done = (p.book?.sets ?? []).includes(s.id) || setComplete(p, s);
        return `${done ? icon('success') : '▫️'} **${s.name}** ${have}/${s.items.length} · ${coins(s.coins)} + title *${s.titleName}*`;
      }), ''];
    });
    const e = embed('economy').setTitle(`${titleIcon('fishdex')} ${whose} collection › Sets`)
      .setDescription([...notes, notes.length ? '' : null, ...lines, '-# Each set pays once. Titles go to /wardrobe.'].filter((l) => l !== null).join('\n'));
    return { embeds: [e], components: nav, files: [], attachments: [] };
  }

  const page: BookPage = pageById(view) && pageById(view)!.items.length ? pageById(view)! : pages[0]!;
  const prog = pageProgress(p, page);
  const parts = Math.max(1, Math.ceil(page.items.length / PER_PART));
  const at = Math.min(Math.max(0, part), parts - 1);
  const found = new Set(p.book?.found ?? []);
  const shiny = new Set(p.book?.shiny ?? []);
  const png = await bookPageCard({
    title: page.title, items: page.items.slice(at * PER_PART, (at + 1) * PER_PART), found, shiny,
    foundCount: prog.found, total: prog.total, shinyCount: prog.shiny, accent: ACCENT, part: parts > 1 ? `${at + 1}/${parts}` : undefined,
  });

  const claimed = page.id === 'fish' ? (p.fishdexRewards ?? []).map((x) => `fish:${x}`) : (p.book?.steps ?? []);
  const next = page.steps.find((st) => !claimed.includes(`${page.id}:${st.percent}`) && !stepReached(prog.found, prog.total, st.percent));
  const missing = page.items.filter((id) => !found.has(id));
  const sets = bookSets.filter((s) => s.page === page.id);
  const e = embed('economy').setTitle(`${titleIcon('fishdex')} ${whose} collection › ${page.title}`).setDescription([
    ...notes,
    notes.length ? '' : null,
    `Found **${prog.found}/${prog.total}**${prog.shiny ? ` · ✨ ${prog.shiny} shiny` : ''}${prog.complete && page.luckFor ? ` · page complete: **+1 luck**` : ''}`,
    next ? `Next: **${next.percent}%** (${Math.ceil((next.percent / 100) * prog.total)} found) pays ${coins(next.coins)}` : null,
    // Hybrids stay secret until found
    missing.length && missing.length <= 5 ? `Still missing: ${missing.map((id) => (isHybrid(id) ? '???' : getItem(id)?.name ?? id)).join(', ')}` : null,
    page.id === 'harvest' ? '-# Some crops cross into secret hybrids when they grow side by side in /garden.' : null,
    sets.length ? `Sets: ${sets.map((s) => `${s.name} ${s.items.filter((id) => found.has(id)).length}/${s.items.length}`).join(' · ')}` : null,
    // Wishlist (services/wishlist.ts): your own book only
    own && wishlistOf(p).length ? `⭐ Wishlist: ${wishlistOf(p).map((id) => `${getItem(id)?.emoji ?? ''} **${getItem(id)?.name ?? id}** (${whereText(id)})`).join(' · ')}` : null,
    own && !wishlistOf(p).length ? `-# Mark up to ${MAX_WISH} missing items with \`/collection wish:\`.` : null,
    '-# Found means caught or found yourself: gifts and trades don\'t count. 1 in 256 finds is shiny.',
  ].filter((l) => l !== null).join('\n')).setImage('attachment://book.png');

  const components = [...nav];
  if (parts > 1) {
    components.push(row(
      // A trailing tag keeps these apart from the page buttons (Discord rejects duplicate custom ids)
      btn(makeId('bk', viewer, p._id, page.id, at - 1, 'prev'), 'Prev', NAV, { disabled: at === 0 }),
      btn(makeId('bk', viewer, p._id, page.id, at + 1, 'next'), 'Next', NAV, { disabled: at >= parts - 1 }),
    ));
  }
  return { embeds: [e], components, files: [new AttachmentBuilder(png, { name: 'book.png' })], attachments: [] };
}

