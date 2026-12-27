import { createTestPalette } from '~/test-fixtures';
import { getGeneratorStore } from '~/test-mocks';
import { act, render, screen, within } from '~/test-utils';

import ColorList from '~/containers/ColorList';

describe('ColorList', () => {
  it('shows the draft card after its original, without palette-only controls', () => {
    const { colors } = createTestPalette(2);

    getGeneratorStore().setState({ colors });
    render(<ColorList />);

    act(() => {
      getGeneratorStore().getState().createDraft(colors[0].id);
    });

    const cards = screen.getAllByTestId('ColorItem');

    expect(cards.map(card => card.getAttribute('aria-label'))).toEqual([
      'Primary settings',
      'Primary draft settings',
      'Secondary settings',
    ]);

    const draft = within(cards[1]);

    expect(cards[1]).toHaveAttribute('aria-current', 'true');
    expect(draft.getByText('Draft')).toBeInTheDocument();
    expect(draft.getByRole('group', { name: 'Primary draft actions' })).toBeInTheDocument();
    expect(draft.queryByLabelText('Color name')).not.toBeInTheDocument();
    expect(draft.queryByRole('button', { name: /Remove|Live Preview|Color group/ })).toBeNull();
  });
});
