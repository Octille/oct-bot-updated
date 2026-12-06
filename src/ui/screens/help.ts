import { icon, titleIcon } from '../../lib/icons';
import { embed, type Category } from '../../lib/embeds';
import { testNotice } from '../../lib/testMode';
import { getCommandList } from '../../framework/commandList';
import { ButtonBuilder, ButtonStyle } from 'discord.js';
import { back, ids, row, select } from '../kit';
import { SUPPORT_EMAIL, SUPPORT_SERVER } from '../../content/support';
import { env } from '../../config/env';
import type { ScreenModule } from './types';
import { TTS_CREDITS } from '../../content/ttsVoices';
import { ART_CREDITS } from '../../content/itemArt';

const SECTIONS: { category: Category; title: string; blurb: string }[] = [
  { category: 'economy', title: 'Economy', blurb: 'Earn, collect, upgrade and trade coins' },
  { category: 'gambling', title: 'Gambling', blurb: 'Games of chance with in-game coins' },
  { category: 'social', title: 'Social', blurb: 'Rob, duel and trade with others' },
  { category: 'levels', title: 'Levels', blurb: 'Ranks, prestige and achievements' },
  { category: 'events', title: 'Events', blurb: 'Raids, drops and community goals' },
  { category: 'music', title: 'Music', blurb: 'Play music in voice channels' },
  { category: 'moderation', title: 'Moderation', blurb: 'Keep your server tidy' },
  { category: 'utility', title: 'Utility', blurb: 'Handy everyday commands' },
];

/** Example usages for commands with options. */
const EXAMPLES: Record<string, string> = {
  bank: '/bank deposit amount:half',
  sell: '/sell bulk what:All fish',
  buy: '/buy item:Luck Potion amount:2',
  use: '/use item:Common Crate',
  iteminfo: '/iteminfo item:Octite',
  balance: '/balance user:@friend',
  inventory: '/inventory user:@friend',
  fishdex: '/fishdex user:@friend',
  afk: '/afk reason:dinner',
  avatar: '/avatar user:@friend',
  userinfo: '/userinfo user:@friend',
  rolepanel: '/rolepanel create channel:#roles title:Pick your colours role:@Red',
  tts: '/tts pronounce word:OctBot as:ock bot',
};

/** The website, its legal pages (github.com/Octille/octbot-website), the support server and the contact line, on every help page. */
const LEGAL_LINKS = [
  { label: 'Website', url: env.SITE_URL },
  { label: 'Terms', url: `${env.SITE_URL}/terms` },
  { label: 'Privacy', url: `${env.SITE_URL}/privacy` },
  { label: 'Support', url: SUPPORT_SERVER },
];
const CONTACT = `Questions or data requests: ${SUPPORT_EMAIL}`;

function legalButtons(): ButtonBuilder[] {
  return LEGAL_LINKS.map((l) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(l.label).setURL(l.url));
}

/** Commands with default_member_permissions (admin commands) only show to members who have them. */
export function canSee(json: { default_member_permissions?: string | null }, permissions: string | null | undefined): boolean {
  if (!json.default_member_permissions) return true;
  if (!permissions) return false;
  const need = BigInt(json.default_member_permissions);
  return (BigInt(permissions) & need) === need;
}

function commandsIn(category: Category, permissions?: string | null) {
  return getCommandList().filter((c) => c.category === category && !c.ownerOnly && !c.hidden).map((c) => c.data.toJSON()).filter((c) => canSee(c, permissions));
}

export const help: ScreenModule = {
  render(path, ctx) {
    const sections = SECTIONS.filter((s) => commandsIn(s.category, ctx.permissions).length);
    const picker = select(ids.pick(ctx.owner, ctx.origin, 'help'), 'Pick a category', [
      ...sections.map((s) => ({ label: s.title, value: s.category, description: s.blurb, default: s.category === path[1] })),
      { label: 'About', value: 'about', description: 'Credits and licences', default: path[1] === 'about' },
    ]);
    const section = sections.find((s) => s.category === path[1]);

    if (path[1] === 'about') {
      return {
        embeds: [embed('utility').setTitle(`${titleIcon('help')} Help › About`).setDescription(['**Voices and credits**', ...TTS_CREDITS, '**Art**', ...ART_CREDITS].join('\n\n')).setFooter({ text: CONTACT })],
        components: [picker, row(back(ctx, 'help'), ...legalButtons())],
      };
    }

    if (!section) {
      return {
        embeds: [embed('utility').setTitle(`${titleIcon('help')} Help`).setDescription([
          testNotice(),
          'New here? Run **/menu**: it shows what you can do right now.',
          '',
          ...sections.map((s) => `**${s.title}** — ${s.blurb} (${commandsIn(s.category, ctx.permissions).length} commands)`),
        ].filter((l) => l !== null).join('\n')).setFooter({ text: `Tip: pick a category to see its commands.\n${CONTACT}` })],
        components: [picker, row(back(ctx, null), ...legalButtons())],
      };
    }

    const lines = commandsIn(section.category, ctx.permissions).map((c) => `\`/${c.name}\` — ${c.description}${EXAMPLES[c.name] ? `\n-# e.g. \`${EXAMPLES[c.name]}\`` : ''}`);
    return {
      embeds: [embed('utility').setTitle(`${titleIcon('help')} Help › ${section.title}`).setDescription(lines.join('\n').slice(0, 4000)).setFooter({ text: CONTACT })],
      components: [picker, row(back(ctx, 'help'), ...legalButtons())],
    };
  },
};
