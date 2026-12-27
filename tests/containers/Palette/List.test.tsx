import { DESIGN_SYSTEM_PRESETS } from '~/config/presets';
import { createColorEntry, CRIMSON } from '~/test-fixtures';
import { getGeneratorStore } from '~/test-mocks';
import { act, render, screen } from '~/test-utils';
import { getDefaultGlobalOptions } from '~/utils/generator';

import PaletteList from '~/containers/Palette/List';

describe('PaletteList', () => {
  const colorEntry = createColorEntry('Primary', CRIMSON);
  const overrides = { maxLightness: 0.3 };

  it.each([
    ['color', { ...colorEntry, overrides }, {}],
    ['draft', colorEntry, { [colorEntry.id]: { id: 'draft', overrides, value: CRIMSON } }],
  ])('survives a preset whose range crosses the bound of a %s', (_, color, drafts) => {
    getGeneratorStore().setState({
      activeColorId: color.id,
      colors: [color],
      drafts,
      globalOptions: getDefaultGlobalOptions(CRIMSON),
    });
    render(<PaletteList />);

    act(() => getGeneratorStore().getState().updateGlobalOptions(DESIGN_SYSTEM_PRESETS.material));

    expect(screen.getByTestId('Scale')).toBeInTheDocument();
  });
});
