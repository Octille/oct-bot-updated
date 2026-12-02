import { defineComponent } from '../framework/types';
import { icon } from '../lib/icons';
import { getProfile } from '../services/economy';
import { buyWinter } from '../services/winter';
import { winterScreen } from '../ui/winter';

/** Snowflake shop buttons `wt:<owner>:buy:<id>`. */
export const winterHandler = defineComponent({
  prefix: 'wt',
  async execute({ interaction, id }) {
    if (!interaction.isButton() || id.args[0] !== 'buy') return;
    const note = await buyWinter(interaction.user.id, id.args[1] ?? '');
    const p = await getProfile(interaction.user.id);
    await interaction.update(winterScreen({ userId: interaction.user.id, snowflakes: ((p.inventory ?? {}) as Record<string, number>).snowflake ?? 0, owned: [...(p.cosmetics?.owned ?? [])], note: `${icon('success')} ${note}` }));
  },
});
