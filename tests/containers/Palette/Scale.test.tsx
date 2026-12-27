import { BLUE, createColorEntry, CRIMSON } from '~/test-fixtures';
import { getGeneratorStore, mockClipboard } from '~/test-mocks';
import { fireEvent, render, screen } from '~/test-utils';
import { getDefaultGlobalOptions } from '~/utils/generator';

import Scale from '~/containers/Palette/Scale';

const { mockScrollToColor } = vi.hoisted(() => ({ mockScrollToColor: vi.fn() }));

vi.mock('~/hooks/useScrollToColor', () => ({
  default: () => mockScrollToColor,
}));

// Swatch renders one button per scale step, so this counts the generated steps.
function countSwatches(): number {
  return screen.getAllByRole('button').filter(button => /^\d+$/.test(button.textContent ?? ''))
    .length;
}

describe('Scale', () => {
  const colorEntry = createColorEntry('Primary', CRIMSON);
  const options = getDefaultGlobalOptions(CRIMSON);
  const draftProps = {
    colorEntry,
    draft: { id: 'draft', value: BLUE },
    draftOptions: getDefaultGlobalOptions(BLUE),
    options,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    getGeneratorStore().setState({ chartColorIds: new Set() });
  });

  describe('Render', () => {
    it('renders correctly', () => {
      render(<Scale colorEntry={colorEntry} options={options} />);

      expect(screen.getByTestId('Scale')).toMatchSnapshot();
    });

    it('renders with group', () => {
      render(<Scale colorEntry={{ ...colorEntry, group: 'brand' }} options={options} />);

      expect(screen.getByTestId('Scale')).toMatchSnapshot();
    });

    it('renders the draft under the original', () => {
      render(<Scale {...draftProps} />);

      expect(screen.getByTestId('DraftBar')).toBeInTheDocument();
      expect(countSwatches()).toBe(options.steps * 2);
      expect(screen.getByRole('button', { name: 'Copy Primary 500' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Copy Primary draft 500' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Go to Primary draft' })).toBeInTheDocument();
    });

    it('renders both charts for a color with a draft', () => {
      getGeneratorStore().setState({ chartColorIds: new Set([colorEntry.id]) });

      render(<Scale {...draftProps} />);

      expect(screen.getAllByTestId('ColorCharts')).toHaveLength(2);
    });

    it('renders the charts when the color is toggled on', () => {
      getGeneratorStore().setState({ chartColorIds: new Set([colorEntry.id]) });

      render(<Scale colorEntry={colorEntry} options={options} />);

      expect(screen.getByTestId('ColorCharts')).toBeInTheDocument();
    });

    it('hides the charts when the color is toggled off', () => {
      render(<Scale colorEntry={colorEntry} options={options} />);

      expect(screen.queryByTestId('ColorCharts')).not.toBeInTheDocument();
    });
  });

  describe('Behavior', () => {
    it('scrolls to the color when the color box is clicked', () => {
      render(<Scale colorEntry={colorEntry} options={options} />);

      fireEvent.click(screen.getByRole('button', { name: 'Select Primary' }));

      expect(mockScrollToColor).toHaveBeenCalledWith(colorEntry.id);
    });

    it('switches the tab of both charts together', () => {
      getGeneratorStore().setState({ chartColorIds: new Set([colorEntry.id]) });

      render(<Scale {...draftProps} />);

      fireEvent.click(screen.getAllByRole('tab', { name: 'Hue' })[0]);

      for (const tab of screen.getAllByRole('tab', { name: 'Hue' })) {
        expect(tab).toHaveAttribute('aria-selected', 'true');
      }
    });

    it('creates a draft and goes to it', () => {
      getGeneratorStore().setState({ colors: [colorEntry] });
      render(<Scale colorEntry={colorEntry} options={options} />);

      fireEvent.click(screen.getByRole('button', { name: 'Create draft of Primary' }));

      const draft = getGeneratorStore().getState().drafts[colorEntry.id];

      expect(draft.value).toBe(colorEntry.value);
      expect(mockScrollToColor).toHaveBeenCalledWith(draft.id);
    });

    it('selects and copies the draft from its bar', () => {
      render(<Scale {...draftProps} />);

      fireEvent.click(screen.getByRole('button', { name: 'Select Primary draft' }));
      fireEvent.click(screen.getByRole('button', { name: 'Copy OKLCH code for Primary draft' }));

      expect(mockScrollToColor).toHaveBeenCalledWith('draft');
      expect(mockClipboard.writeText).toHaveBeenCalledWith(BLUE);
    });

    it('re-renders when the color entry changes', () => {
      const { rerender } = render(<Scale colorEntry={colorEntry} options={options} />);

      expect(screen.getByRole('heading', { name: 'Primary' })).toBeInTheDocument();

      rerender(<Scale colorEntry={createColorEntry('Secondary', CRIMSON)} options={options} />);

      expect(screen.getByRole('heading', { name: 'Secondary' })).toBeInTheDocument();
    });

    it('re-renders when an option value changes', () => {
      const { rerender } = render(<Scale colorEntry={colorEntry} options={options} />);
      const before = countSwatches();

      rerender(
        <Scale colorEntry={colorEntry} options={{ ...options, steps: options.steps + 3 }} />,
      );

      expect(countSwatches()).toBe(before + 3);
    });

    it('skips re-render when props are equal by value', () => {
      const { rerender } = render(<Scale colorEntry={colorEntry} options={options} />);
      const before = countSwatches();

      rerender(<Scale colorEntry={colorEntry} options={{ ...options }} />);

      expect(countSwatches()).toBe(before);
      expect(screen.getByRole('heading', { name: 'Primary' })).toBeInTheDocument();
    });
  });
});
