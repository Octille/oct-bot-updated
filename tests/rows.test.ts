import { describe, expect, it } from 'vitest';
import { StringSelectMenuBuilder } from 'discord.js';
import '../src/framework/registry';
import { livePages } from '../src/content/collection';
import { bookView } from '../src/ui/book';
import { btn, NAV, ROW_MAX, rows, type Row } from '../src/ui/kit';
import type { Profile } from '../src/services/economy';

/** Every action row Discord accepts: 1–5 buttons, or exactly one select menu; custom ids unique in the message. */
function expectValidRows(components: Row[], where: string): void {
  expect(components.length, where).toBeLessThanOrEqual(5);
  const ids = components.flatMap((r) => r.components.map((c) => (c.toJSON() as { custom_id?: string }).custom_id).filter(Boolean));
  expect(new Set(ids).size, `${where}: duplicate custom ids ${ids.join(' ')}`).toBe(ids.length);
  for (const [i, r] of components.entries()) {
    const n = r.components.length;
    expect(n, `${where} row ${i}`).toBeGreaterThanOrEqual(1);
    expect(n, `${where} row ${i}`).toBeLessThanOrEqual(ROW_MAX);
    if (r.components.some((c) => c instanceof StringSelectMenuBuilder)) expect(n, `${where} row ${i} (select)`).toBe(1);
  }
}

const buttons = (n: number) => Array.from({ length: n }, (_, i) => btn(`x:${i}`, `B${i}`, NAV));

describe('rows()', () => {
  it('splits at 5 and never makes an empty row', () => {
    expect(rows()).toEqual([]);
    for (const n of [1, 4, 5, 6, 8, 10, 11, 24]) {
      const out = rows(...buttons(n));
      expect(out.map((r) => r.components.length).reduce((a, b) => a + b, 0)).toBe(n);
      expect(out.length).toBe(Math.ceil(n / 5));
      for (const r of out) expect(r.components.length).toBeGreaterThanOrEqual(1);
      for (const r of out) expect(r.components.length).toBeLessThanOrEqual(5);
    }
  });

  it('gives a select menu a row of its own', () => {
    const sel = new StringSelectMenuBuilder().setCustomId('s').addOptions({ label: 'a', value: 'a' });
    const out = rows(...buttons(2), sel, ...buttons(1));
    expect(out.map((r) => r.components.length)).toEqual([2, 1, 1]);
  });
});

describe('collection book buttons', () => {
  const empty = { _id: 'owner', book: { found: [], shiny: [], steps: [], wish: [] } } as unknown as Profile;
  const full = { _id: 'owner', book: { found: livePages().flatMap((p) => p.items), shiny: [], steps: [], wish: [] } } as unknown as Profile;

  it('every page, part and the Sets view has valid rows (own book, someone else\'s, empty and full)', async () => {
    for (const p of [empty, full]) for (const viewer of ['owner', 'other']) {
      expectValidRows((await bookView(viewer, p, 'Owner', 'sets')).components, `sets/${viewer}`);
      for (const page of livePages()) {
        const parts = Math.max(1, Math.ceil(page.items.length / 20));
        // First, every middle part, last, and out-of-range parts on both sides
        for (const part of [-1, ...Array.from({ length: parts }, (_, i) => i), parts]) {
          expectValidRows((await bookView(viewer, p, 'Owner', page.id, part)).components, `${page.id}:${part}/${viewer}`);
        }
      }
      // An unknown page falls back to the first one
      expectValidRows((await bookView(viewer, p, 'Owner', 'nope')).components, `nope/${viewer}`);
    }
  }, 60_000);
});
