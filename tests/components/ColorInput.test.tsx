import userEvent from '@testing-library/user-event';

import { INVALID_INPUT_DELAY_MS } from '~/config/ui';
import { CRIMSON } from '~/test-fixtures';
import { mockClipboard } from '~/test-mocks';
import { act, fireEvent, render, screen } from '~/test-utils';
import { trackEvent } from '~/utils/analytics';

import ColorInput from '~/components/ColorInput';

vi.mock('~/utils/analytics', () => ({
  trackEvent: vi.fn(),
  trackPage: vi.fn(),
}));

const onChange = vi.fn();

function getInput() {
  return screen.getByLabelText('Color value for Primary');
}

function settle(ms = INVALID_INPUT_DELAY_MS) {
  act(() => vi.advanceTimersByTime(ms));
}

function setup(props: Partial<Parameters<typeof ColorInput>[0]> = {}) {
  return render(
    <ColorInput color={CRIMSON} mode="oklch" name="Primary" onChange={onChange} {...props} />,
  );
}

function type(value: string) {
  act(() => getInput().focus());
  fireEvent.change(getInput(), { target: { value } });
}

describe('ColorInput', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Render', () => {
    it('renders correctly', () => {
      const { container } = setup();

      expect(container).toMatchSnapshot();
    });

    it('shows 3-decimal chroma in OKLCH mode', () => {
      setup();

      expect(getInput()).toHaveValue(CRIMSON);
    });

    it('can be read-only', () => {
      setup({ isReadOnly: true });

      expect(getInput()).toHaveAttribute('readonly');
      expect(getInput()).toBeEnabled();
    });

    it('shows hex in HSL mode', () => {
      setup({ mode: 'hsl' });

      expect(getInput()).toHaveValue('#ff0044');
    });

    it('shows hex in RGB mode', () => {
      setup({ mode: 'rgb' });

      expect(getInput()).toHaveValue('#ff0044');
    });

    it('display follows mode prop when not editing', () => {
      const { rerender } = setup();

      expect(getInput()).toHaveValue(CRIMSON);

      rerender(<ColorInput color={CRIMSON} mode="hsl" name="Primary" onChange={vi.fn()} />);

      expect(getInput()).toHaveValue('#ff0044');
    });
  });

  describe('Behavior', () => {
    it.each([
      { format: 'OKLCH', mode: 'oklch', value: CRIMSON },
      { format: 'HEX', mode: 'hsl', value: '#ff0044' },
      { format: 'HEX', mode: 'rgb', value: '#ff0044' },
    ] as const)('copies the $format value in $mode mode', ({ format, mode, value }) => {
      setup({ mode });

      fireEvent.click(screen.getByRole('button', { name: `Copy ${format} code for Primary` }));

      expect(mockClipboard.writeText).toHaveBeenCalledWith(value);
      expect(trackEvent).toHaveBeenCalledWith('color:copy');
    });

    it('emits prefixed hex for bare hex', () => {
      setup();

      fireEvent.change(getInput(), { target: { value: 'ff0044' } });

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('#ff0044');
    });

    it('emits prefixed hex unchanged', () => {
      setup();

      fireEvent.change(getInput(), { target: { value: '#ff0044' } });

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('#ff0044');
    });

    it('emits raw OKLCH paste', () => {
      setup();

      fireEvent.change(getInput(), {
        target: { value: 'oklch(0.7 0.15 180)' },
      });

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('oklch(0.7 0.15 180)');
    });

    it('does not emit for garbage input', () => {
      setup();

      fireEvent.change(getInput(), { target: { value: 'not-a-color' } });

      expect(onChange).not.toHaveBeenCalled();
    });

    it('does not emit for 4-char hex (alpha channel)', () => {
      setup();

      fireEvent.change(getInput(), { target: { value: '#ff00' } });

      expect(onChange).not.toHaveBeenCalled();
    });

    it('does not emit for 8-char hex (alpha channel)', () => {
      setup();

      fireEvent.change(getInput(), {
        target: { value: '#ff004400' },
      });

      expect(onChange).not.toHaveBeenCalled();
    });

    it.each(['transparent', 'Transparent', 'rgb(255 0 0 / 0)', 'oklch(60% 0.1 20 / 50%)'])(
      'does not emit for "%s"',
      value => {
        setup();

        fireEvent.change(getInput(), { target: { value } });

        expect(onChange).not.toHaveBeenCalled();
      },
    );

    it('does not emit for out-of-range OKLCH (L > 100%)', () => {
      setup();

      fireEvent.change(getInput(), {
        target: { value: 'oklch(164.9% 0.24196 300.54)' },
      });

      expect(onChange).not.toHaveBeenCalled();
    });

    describe('invalid state', () => {
      beforeEach(() => {
        vi.useFakeTimers();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('flags invalid text after a pause and clears on the next change', () => {
        setup();

        type('not-a-color');
        expect(getInput()).not.toBeInvalid();

        settle();
        expect(getInput()).toBeInvalid();

        fireEvent.change(getInput(), { target: { value: 'not-a-colo' } });
        expect(getInput()).not.toBeInvalid();
      });

      it('restarts the wait on each change', () => {
        setup();

        type('rgb(255,');
        settle(INVALID_INPUT_DELAY_MS - 1);
        fireEvent.change(getInput(), { target: { value: 'rgb(255, 60,' } });
        settle(INVALID_INPUT_DELAY_MS - 1);

        expect(getInput()).not.toBeInvalid();

        settle(1);

        expect(getInput()).toBeInvalid();
      });

      it('clears on blur', () => {
        setup();

        type('not-a-color');
        settle();
        act(() => getInput().blur());

        expect(getInput()).not.toBeInvalid();
        expect(getInput()).toHaveValue(CRIMSON);
      });

      it.each(['', 'ff0044', '#f04', 'oklch(0.7 0.15 180)'])('does not flag "%s"', value => {
        setup();

        type(value);
        settle();

        expect(getInput()).not.toBeInvalid();
      });

      it.each(['#ff00', '#ff004400', 'transparent', 'rgb(255 0 0 / 0.5)'])('flags "%s"', value => {
        setup();

        type(value);
        settle();

        expect(getInput()).toBeInvalid();
      });
    });

    it('shows raw input while editing, formatted value after blur', async () => {
      // eslint-disable-next-line testing-library/render-result-naming-convention
      const user = userEvent.setup();

      setup();

      const input = getInput();

      await user.click(input);
      fireEvent.change(input, { target: { value: '#ff0044' } });

      expect(input).toHaveValue('#ff0044');

      await user.tab();

      expect(input).toHaveValue(CRIMSON);
    });
  });
});
