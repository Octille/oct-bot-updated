/**
 * Renders the icon set in src/content/icons.ts to 64×64 transparent PNGs in assets/icons/:
 * `<key>.<variant>.png` for brand/white/grey, `<key>.fixed.png` for fixed-colour icons.
 *   npx tsx scripts/icons/build.ts
 * Writes assets/icons/manifest.json (`<key>.<variant>` → content hash) for the sync script.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { ICON_STROKE, iconDefs, iconImages, type IconDef } from '../../src/content/icons';

const SIZE = 64;
const root = join(__dirname, '..', '..');
const tablerDir = join(root, 'node_modules', '@tabler', 'icons', 'icons', 'outline');
const outDir = join(root, 'assets', 'icons');
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) if (f.endsWith('.png')) rmSync(join(outDir, f));

/** A Tabler icon's outline shape: its longest path (the circle of circle-check, the triangle of alert-triangle, the gem). */
const outlineOf = (svg: string) => [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]!).filter((d) => d !== 'M0 0h24v24H0z').sort((a, b) => b.length - a.length)[0];

function render(tabler: string, color: string, custom?: string, fill?: boolean): Buffer {
  let svg = custom ?? readFileSync(join(tablerDir, `${tabler}.svg`), 'utf8')
    .replace(/stroke="currentColor"/g, `stroke="${color}"`)
    .replace(/stroke-width="[\d.]+"/g, `stroke-width="${ICON_STROKE}"`);
  // Fill (rarity gems, status icons): the same colour at 50% inside the outline shape, drawn under the lines
  if (fill && !custom) {
    const d = outlineOf(svg);
    if (!d) throw new Error(`${tabler}: no outline path to fill`);
    svg = svg.replace(/(<path stroke="none" d="M0 0h24v24H0z" fill="none"\s*\/>)/, `$1<path d="${d}" fill="${color}" fill-opacity="0.5" stroke="none"/>`);
    if (!svg.includes('fill-opacity="0.5"')) throw new Error(`${tabler}: fill not applied`);
  }
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: SIZE }, background: 'rgba(0,0,0,0)' }).render().asPng());
}

const manifest: Record<string, string> = {};
for (const { key, variant, color } of iconImages()) {
  const png = render(iconDefs[key].tabler, color, (iconDefs[key] as IconDef).svg, (iconDefs[key] as IconDef).fill);
  writeFileSync(join(outDir, `${key}.${variant}.png`), png);
  manifest[`${key}.${variant}`] = createHash('sha256').update(png).digest('hex').slice(0, 6);
}
writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`✅ Rendered ${Object.keys(manifest).length} images for ${Object.keys(iconDefs).length} icons to assets/icons/ (${SIZE}×${SIZE}, stroke ${ICON_STROKE})`);
