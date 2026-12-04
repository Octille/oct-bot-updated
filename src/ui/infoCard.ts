import { ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, SectionBuilder, SeparatorBuilder, TextDisplayBuilder, ThumbnailBuilder } from 'discord.js';
import { BRAND } from '../content/icons';

/**
 * A compact info card (/serverinfo, /userinfo): a heading next to the picture, a few lines of
 * details, an optional extra block (roles) and the banner at the bottom.
 */
export function infoCard(o: { heading: string; picture?: string | null; lines: string[]; extra?: string | null; banner?: string | null; footer?: string }) {
  const text = (s: string) => new TextDisplayBuilder().setContent(s);
  const c = new ContainerBuilder().setAccentColor(BRAND);
  if (o.picture) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(text(o.heading)).setThumbnailAccessory(new ThumbnailBuilder().setURL(o.picture)));
  else c.addTextDisplayComponents(text(o.heading));
  c.addSeparatorComponents(new SeparatorBuilder());
  c.addTextDisplayComponents(text(o.lines.join('\n')));
  if (o.extra) c.addTextDisplayComponents(text(o.extra));
  if (o.banner) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(o.banner)));
  if (o.footer) c.addTextDisplayComponents(text(`-# ${o.footer}`));
  return { components: [c], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [] } };
}
