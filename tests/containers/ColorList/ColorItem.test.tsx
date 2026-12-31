import * as Sentry from '@sentry/nextjs';
import userEvent from '@testing-library/user-event';

import { BLUE, createColorEntry, CRIMSON, GREEN } from '~/test-fixtures';
import { getGeneratorStore } from '~/test-mocks';
import { act, fireEvent, render, screen } from '~/test-utils';
import { trackEvent } from '~/utils/analytics';
import { getRandomColor, toOklch } from '~/utils/color';
import { createPalette, getDefaultGlobalOptions } from '~/utils/generator';

import ColorItem from '~/containers/ColorList/ColorItem';

import type { ColorEntry } from '~/types';

vi.mock('~/utils/analytics', () => ({
  trackEvent: vi.fn(),
  trackPage: vi.fn(),
}));

// Keep the real module but stub captureException so it is assertable (ESM exports
// are not directly spyable via vi.spyOn).
vi.mock('@sentry/nextjs', async importOriginal => {
  const actual = await importOriginal<typeof import('@sentry/nextjs')>();

  return { ...actual, captureException: vi.fn() };
});

// Keep real implementations but make each export a spy so individual calls can be
// overridden per test (toOklch throwing, getRandomColor returning a fixed color).
vi.mock('~/utils/color', { spy: true });

function createDefaultProps(overrides: Partial<Parameters<typeof ColorItem>[0]> = {}) {
  return {
    colorEntry: createColorEntry('Primary', CRIMSON),
    index: 0,
    isOnlyColor: false,
    saturationOverride: getDefaultGlobalOptions(CRIMSON).saturationOverride,
    ...overrides,
  };
}

function renderActive(propsOverrides: Partial<Parameters<typeof ColorItem>[0]> = {}) {
  const props = createDefaultProps(propsOverrides);

  setupStore([props.colorEntry]);

  return { ...render(<ColorItem {...props} />), props };
}

// The color mode lives behind a HeroUI Dropdown whose menu opens asynchronously.
// Its findByRole polling can't advance under vitest fake timers, so switch to real
// timers and drive the menu with userEvent (the next test's beforeEach restores fake timers).
async function selectMode(name: 'OKLCH' | 'HSL' | 'RGB') {
  vi.useRealTimers();

  const user = userEvent.setup();

  await user.click(screen.getByRole('button', { name: /color mode/i }));
  await user.click(await screen.findByRole('menuitemradio', { name }));
}

function setupStore(colors: ColorEntry[], activeIndex: number | null = 0) {
  const palette = createPalette(CRIMSON);

  palette.colors = colors;

  getGeneratorStore().setState({
    ...palette,
    activeColorId: activeIndex === null ? null : (colors[activeIndex]?.id ?? null),
  });
}

describe('ColorItem', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('Render', () => {
    it('renders correctly in OKLCH mode', () => {
      const { container } = renderActive();

      expect(container).toMatchSnapshot();
    });

    it('renders correctly in HSL mode', async () => {
      const { container } = renderActive();

      await selectMode('HSL');

      expect(container).toMatchSnapshot();
    });

    it('renders correctly in RGB mode', async () => {
      const { container } = renderActive();

      await selectMode('RGB');

      expect(container).toMatchSnapshot();
    });
  });

  describe('Behavior', () => {
    it('starts in OKLCH mode', () => {
      renderActive();

      expect(screen.getByRole('button', { name: /color mode/i })).toHaveTextContent('OKLCH');
    });

    it('updates color name on Enter key', () => {
      renderActive();

      const input = screen.getByDisplayValue('Primary');

      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: 'New Name' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      const storeColors = getGeneratorStore().getState().colors;

      expect(storeColors[0].name).toBe('New Name');
    });

    it('saves color name on blur', () => {
      renderActive();

      const input = screen.getByDisplayValue('Primary');

      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: 'New Name' } });
      fireEvent.blur(input);

      const storeColors = getGeneratorStore().getState().colors;

      expect(storeColors[0].name).toBe('New Name');
    });

    it('discards color name on Escape', () => {
      renderActive();

      const input = screen.getByDisplayValue('Primary');

      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: 'New Name' } });
      fireEvent.keyDown(input, { key: 'Escape' });
      fireEvent.blur(input);

      const storeColors = getGeneratorStore().getState().colors;

      expect(storeColors[0].name).toBe('Primary');
      expect(screen.getByDisplayValue('Primary')).toBeInTheDocument();
    });

    it('keeps the name when another color exports the same', () => {
      const props = createDefaultProps();

      setupStore([props.colorEntry, createColorEntry('My Red', BLUE)]);
      render(<ColorItem {...props} />);

      const input = screen.getByDisplayValue('Primary');

      act(() => input.focus());
      fireEvent.change(input, { target: { value: 'my-red' } });

      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveAccessibleDescription('"My Red" is already taken');

      fireEvent.keyDown(input, { key: 'Enter' });

      expect(input).toHaveFocus();
      expect(input).toHaveValue('my-red');

      act(() => input.blur());

      expect(input).toHaveValue('Primary');
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
      expect(getGeneratorStore().getState().colors[0].name).toBe('Primary');
      expect(trackEvent).not.toHaveBeenCalledWith('color:rename', expect.anything());
    });

    it.each(['', '   '])('keeps the name when it is cleared to "%s"', value => {
      renderActive();

      const input = screen.getByDisplayValue('Primary');

      act(() => input.focus());
      fireEvent.change(input, { target: { value } });

      expect(input).toHaveAccessibleDescription("Name can't be empty");

      fireEvent.keyDown(input, { key: 'Enter' });
      act(() => input.blur());

      expect(input).toHaveValue('Primary');
      expect(getGeneratorStore().getState().colors[0].name).toBe('Primary');
    });

    it('trims the name', () => {
      renderActive();

      const input = screen.getByDisplayValue('Primary');

      act(() => input.focus());
      fireEvent.change(input, { target: { value: ' New Name ' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(getGeneratorStore().getState().colors[0].name).toBe('New Name');
    });

    it('recases a name the palette already repeats', () => {
      const props = createDefaultProps();

      setupStore([props.colorEntry, createColorEntry('primary', BLUE)]);
      render(<ColorItem {...props} />);

      const input = screen.getByDisplayValue('Primary');

      act(() => input.focus());
      fireEvent.change(input, { target: { value: 'PRIMARY' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(getGeneratorStore().getState().colors[0].name).toBe('PRIMARY');
    });

    it('shows remove confirmation on first click', () => {
      renderActive();

      const removeButton = screen.getByRole('button', { name: /remove primary color/i });
      const initialCount = getGeneratorStore().getState().colors.length;

      fireEvent.click(removeButton);

      expect(getGeneratorStore().getState().colors).toHaveLength(initialCount);
    });

    it('removes color on second click within 2 seconds', () => {
      const colors = [createColorEntry('Primary', CRIMSON), createColorEntry('Secondary', BLUE)];

      setupStore(colors);

      render(<ColorItem {...createDefaultProps({ colorEntry: colors[0] })} />);

      const removeButton = screen.getByRole('button', { name: /remove primary color/i });

      fireEvent.click(removeButton);

      expect(getGeneratorStore().getState().colors).toHaveLength(2);

      fireEvent.click(removeButton);

      expect(getGeneratorStore().getState().colors).toHaveLength(1);
    });

    it('resets remove confirmation after 2 seconds', () => {
      const colors = [createColorEntry('Primary', CRIMSON), createColorEntry('Secondary', BLUE)];

      setupStore(colors);

      render(<ColorItem {...createDefaultProps({ colorEntry: colors[0] })} />);

      const removeButton = screen.getByRole('button', { name: /remove primary color/i });

      fireEvent.click(removeButton);

      act(() => {
        vi.advanceTimersByTime(2000);
      });

      fireEvent.click(removeButton);

      expect(getGeneratorStore().getState().colors).toHaveLength(2);

      fireEvent.click(removeButton);

      expect(getGeneratorStore().getState().colors).toHaveLength(1);
    });

    it('disables remove when isOnlyColor is true', () => {
      renderActive({ isOnlyColor: true });

      const removeButton = screen.getByRole('button', { name: /remove primary color/i });

      expect(removeButton).toBeDisabled();
    });

    it('locks and unlocks the color', () => {
      const { props, rerender } = renderActive();
      const button = screen.getByRole('button', { name: 'Lock Primary' });

      expect(button).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(button);

      const [locked] = getGeneratorStore().getState().colors;

      expect(locked.isLocked).toBe(true);
      expect(trackEvent).toHaveBeenCalledWith('color:protect', { enabled: true });

      rerender(<ColorItem {...props} colorEntry={locked} />);
      expect(button).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(button);

      expect(getGeneratorStore().getState().colors[0].isLocked).toBeUndefined();
      expect(trackEvent).toHaveBeenCalledWith('color:protect', { enabled: false });
    });

    it('disables what edits a locked color, and keeps the rest', () => {
      const colorEntry = { ...createColorEntry('Primary', CRIMSON), isLocked: true };

      renderActive({ colorEntry });

      for (const name of [/^remove primary/i, /^adjust primary/i, /^random color/i]) {
        expect(screen.getByRole('button', { name })).toBeDisabled();
      }

      expect(screen.getByLabelText(/color value/i)).toHaveAttribute('readonly');

      const sliders = screen.getAllByRole('slider');

      expect(sliders).toHaveLength(3);
      sliders.forEach(slider => expect(slider).toHaveAttribute('aria-disabled', 'true'));

      fireEvent.click(screen.getByRole('button', { name: 'Color picker for Primary' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(trackEvent).not.toHaveBeenCalledWith('color:picker');

      for (const name of [/^lock primary/i, /^color group/i, /^color mode/i, /live preview/i]) {
        expect(screen.getByRole('button', { name })).toBeEnabled();
      }

      expect(screen.getByDisplayValue('Primary')).toBeEnabled();
    });

    it('keeps the picker closed on unlock when the lock arrived while it was open', () => {
      const { props, rerender } = renderActive();
      const picker = screen.getByLabelText('Color picker for Primary');

      fireEvent.click(picker);
      expect(picker).toHaveAttribute('aria-expanded', 'true');

      rerender(<ColorItem {...props} colorEntry={{ ...props.colorEntry, isLocked: true }} />);
      expect(picker).toHaveAttribute('aria-expanded', 'false');

      rerender(<ColorItem {...props} />);
      expect(picker).toHaveAttribute('aria-expanded', 'false');
    });

    it('has no lock on a draft', () => {
      renderActive({ original: createColorEntry('Primary', CRIMSON) });

      expect(screen.queryByRole('button', { name: /^lock/i })).not.toBeInTheDocument();
    });

    it('opens adjustments on toggle click and tracks the event', () => {
      renderActive();

      const toggle = screen.getByRole('button', { name: /adjust primary/i });

      expect(toggle).toHaveAttribute('aria-expanded', 'false');

      fireEvent.click(toggle);

      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(trackEvent).toHaveBeenCalledWith('color:options');
    });

    it('shows the shared lightness range when the override crosses it', () => {
      const colorEntry = createColorEntry('Primary', CRIMSON, { maxLightness: 0.3 });

      renderActive({ colorEntry });
      act(() => getGeneratorStore().getState().updateGlobalOptions({ minLightness: 0.48 }));
      fireEvent.click(screen.getByRole('button', { name: /adjust primary/i }));

      const values = screen
        .getAllByRole('slider', { name: /lightness range/i })
        .map(slider => (slider as HTMLInputElement).value);

      expect(values).toEqual(['0.48', '0.97']);
    });

    it('copies from an inactive item without activating it', () => {
      // userEvent.setup() in other tests replaces navigator.clipboard, so spy on the current one.
      const writeText = vi.spyOn(navigator.clipboard, 'writeText');
      const props = createDefaultProps();

      setupStore([props.colorEntry], null);
      render(<ColorItem {...props} />);

      const button = screen.getByRole('button', { name: 'Copy OKLCH code for Primary' });

      fireEvent.pointerDown(button, { button: 0, pointerId: 1, pointerType: 'mouse' });
      fireEvent.pointerUp(button, { button: 0, pointerId: 1, pointerType: 'mouse' });
      fireEvent.click(button, { detail: 1 });

      expect(writeText).toHaveBeenCalledWith(CRIMSON);
      expect(getGeneratorStore().getState().activeColorId).toBeNull();
    });

    it('activates color in store on first click of inactive item', () => {
      const colors = [createColorEntry('Primary', CRIMSON), createColorEntry('Secondary', BLUE)];

      setupStore(colors, 0);

      render(<ColorItem {...createDefaultProps({ colorEntry: colors[1], index: 1 })} />);

      expect(getGeneratorStore().getState().activeColorId).toBe(colors[0].id);

      fireEvent.click(screen.getByTestId('ColorItem'));

      expect(getGeneratorStore().getState().activeColorId).toBe(colors[1].id);
    });

    it('reflects external name change when prop updates with same id (URL sync)', () => {
      const entry = createColorEntry('Primary', CRIMSON);

      setupStore([entry]);

      const { rerender } = render(<ColorItem {...createDefaultProps({ colorEntry: entry })} />);

      expect(screen.getByDisplayValue('Primary')).toBeInTheDocument();

      const renamed = { ...entry, name: 'Brand' };

      act(() => {
        setupStore([renamed]);
      });

      rerender(<ColorItem {...createDefaultProps({ colorEntry: renamed })} />);

      expect(screen.getByDisplayValue('Brand')).toBeInTheDocument();
    });

    it('preserves in-progress name edit when prop changes externally', () => {
      const entry = createColorEntry('Primary', CRIMSON);

      setupStore([entry]);

      const { rerender } = render(<ColorItem {...createDefaultProps({ colorEntry: entry })} />);

      const input = screen.getByDisplayValue('Primary') as HTMLInputElement;

      act(() => {
        input.focus();
      });
      fireEvent.change(input, { target: { value: 'Foo' } });

      expect(screen.getByDisplayValue('Foo')).toBeInTheDocument();

      const renamed = { ...entry, name: 'Brand' };

      act(() => {
        setupStore([renamed]);
      });

      rerender(<ColorItem {...createDefaultProps({ colorEntry: renamed })} />);

      // Draft is preserved while editing; external prop change does not override
      expect(screen.getByDisplayValue('Foo')).toBeInTheDocument();
    });

    it('updates the color without writing global saturation when editing the first color', () => {
      renderActive();

      const initialSaturation = getGeneratorStore().getState().globalOptions.saturation;

      fireEvent.change(screen.getByLabelText(/color value/i), { target: { value: '00ff00' } });

      act(() => {
        vi.advanceTimersByTime(16);
      });

      const state = getGeneratorStore().getState();

      expect(state.colors[0].value).toBe(toOklch('#00ff00'));
      // While the override is off, `saturation` is dead state that no reader touches — the
      // baseline is derived from the live first color, not mirrored into the store.
      expect(state.globalOptions.saturation).toBe(initialSaturation);
    });

    it('preserves an explicit saturation override when editing the first color', () => {
      const colorEntry = createColorEntry('Primary', CRIMSON);

      setupStore([colorEntry]);

      const { globalOptions } = getGeneratorStore().getState();

      getGeneratorStore().setState({
        globalOptions: { ...globalOptions, saturation: 25, saturationOverride: true },
      });

      render(<ColorItem {...createDefaultProps({ colorEntry, saturationOverride: true })} />);

      fireEvent.change(screen.getByLabelText(/color value/i), { target: { value: '00ff00' } });

      act(() => {
        vi.advanceTimersByTime(16);
      });

      const state = getGeneratorStore().getState();

      expect(state.colors[0].value).toBe(toOklch('#00ff00'));
      expect(state.globalOptions.saturation).toBe(25);
    });

    it('captures invalid color values via Sentry without mutating the store', () => {
      renderActive();

      const originalValue = getGeneratorStore().getState().colors[0].value;

      // Arm the throw only for the next toOklch call (the handler's), after all
      // setup calls (createColorEntry / getDefaultGlobalOptions) have run.
      vi.mocked(toOklch).mockImplementationOnce(() => {
        throw new Error('bad color');
      });

      fireEvent.change(screen.getByLabelText(/color value/i), { target: { value: '00ff00' } });

      act(() => {
        vi.advanceTimersByTime(16);
      });

      expect(Sentry.captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          tags: { source: 'ColorItem', call: 'handleChangeColor' },
        }),
      );
      expect(getGeneratorStore().getState().colors[0].value).toBe(originalValue);
    });

    it('sets a random color and tracks the event', () => {
      vi.mocked(getRandomColor).mockReturnValueOnce(GREEN);

      renderActive();

      fireEvent.click(screen.getByRole('button', { name: /random color/i }));

      act(() => {
        vi.advanceTimersByTime(16);
      });

      expect(trackEvent).toHaveBeenCalledWith('color:randomize');
      expect(getGeneratorStore().getState().colors[0].value).toBe(GREEN);
    });

    it('sets the preview color and tracks the event', () => {
      const spy = vi.spyOn(getGeneratorStore().getState(), 'setPreviewColor');

      const { props } = renderActive();

      fireEvent.click(screen.getByRole('button', { name: /view live preview/i }));

      expect(spy).toHaveBeenCalledExactlyOnceWith(props.colorEntry.id);
    });

    it('switches the color mode and tracks the change', async () => {
      renderActive();

      await selectMode('HSL');

      expect(trackEvent).toHaveBeenCalledWith('color:mode', { value: 'hsl' });
      // The value input reflects the new mode: hex instead of an oklch() string.
      const input = screen.getByLabelText(/color value/i) as HTMLInputElement;

      expect(input.value).not.toContain('oklch');
    });

    it('ignores a click on the already-active mode', async () => {
      renderActive();

      await selectMode('OKLCH');

      expect(trackEvent).not.toHaveBeenCalledWith('color:mode', expect.anything());
    });
  });
});
