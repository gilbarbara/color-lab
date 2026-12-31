import { MAX_COLORS } from '~/config/globals';
import { BLUE, createTestPalette } from '~/test-fixtures';
import { getGeneratorStore } from '~/test-mocks';
import { act, fireEvent, render, screen } from '~/test-utils';
import { trackEvent } from '~/utils/analytics';

import DraftActions from '~/containers/ColorDraft/Actions';

vi.mock('~/utils/analytics', () => ({
  trackEvent: vi.fn(),
  trackPage: vi.fn(),
}));

function setup({ changed = true, count = 2 } = {}) {
  const { colors } = createTestPalette(count);

  getGeneratorStore().setState({ colors });
  const draftId = getGeneratorStore().getState().createDraft(colors[0].id)!;

  if (changed) getGeneratorStore().getState().updateColor(draftId, { value: BLUE });

  render(<DraftActions original={colors[0]} source="scale" />);

  return colors[0];
}

describe('DraftActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Render', () => {
    it('renders correctly', () => {
      setup();

      expect(screen.getByRole('group', { name: 'Primary draft actions' })).toMatchSnapshot();
    });
  });

  describe('Behavior', () => {
    it.each([
      { button: 'Replace Primary with its draft', count: 2, event: 'scale:draft_replace' },
      { button: 'Add Primary draft to the palette', count: 3, event: 'scale:draft_add' },
      { button: 'Discard Primary draft', count: 2, event: 'scale:draft_discard' },
    ])('resolves the draft with "$button"', ({ button, count, event }) => {
      setup();

      fireEvent.click(screen.getByRole('button', { name: button }));

      expect(getGeneratorStore().getState().drafts).toEqual({});
      expect(getGeneratorStore().getState().colors).toHaveLength(count);
      expect(trackEvent).toHaveBeenCalledWith(event);
    });

    it('disables Replace while the draft matches its original', () => {
      const original = setup({ changed: false });
      const { drafts, setColorOverride, updateColor } = getGeneratorStore().getState();
      const { id } = drafts[original.id];
      const replace = screen.getByRole('button', { name: /^Replace/ });

      expect(replace).toBeDisabled();
      expect(screen.getByRole('button', { name: /^Add/ })).toBeEnabled();

      act(() => updateColor(id, { value: BLUE }));
      expect(replace).toBeEnabled();

      act(() => updateColor(id, { value: original.value }));
      expect(replace).toBeDisabled();

      // Split turned on, nothing moved: same scale, same URL.
      act(() => setColorOverride(id, { hueShift: { high: 0, low: 0 } }));
      expect(replace).toBeDisabled();

      // 325 isn't a step of the scale, so the lock does nothing.
      act(() => setColorOverride(id, { lock: 325 }));
      expect(replace).toBeDisabled();

      act(() => setColorOverride(id, { hueShift: { high: 10, low: -5 } }));
      expect(replace).toBeEnabled();
    });

    it('disables only Replace when the original is locked', () => {
      const original = createTestPalette(1).colors[0];

      getGeneratorStore().setState({ colors: [{ ...original, isLocked: true }] });

      const { createDraft, updateColor } = getGeneratorStore().getState();

      updateColor(createDraft(original.id)!, { value: BLUE });
      render(<DraftActions original={{ ...original, isLocked: true }} source="scale" />);

      expect(screen.getByRole('button', { name: /^Replace/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /^Add/ })).toBeEnabled();
      expect(screen.getByRole('button', { name: /^Discard/ })).toBeEnabled();
    });

    it('disables only Add at MAX_COLORS', () => {
      setup({ count: MAX_COLORS });

      expect(screen.getByRole('button', { name: /^Add/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /^Replace/ })).toBeEnabled();
      expect(screen.getByRole('button', { name: /^Discard/ })).toBeEnabled();
    });
  });
});
