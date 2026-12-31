import { convertCSS } from 'colorizr';

import { DEFAULT_PALETTE_NAME, MAX_COLORS } from '~/config/globals';
import { DESIGN_SYSTEM_PRESETS } from '~/config/presets';
import { BLUE, createColorEntry, CRIMSON, GRAY, PALETTE } from '~/test-fixtures';
import { toOklch } from '~/utils/color';
import { colorFormats, formatTypes, getAvailableColorFormats } from '~/utils/export';
import { getDefaultGlobalOptions } from '~/utils/generator';
import {
  buildAddColor,
  buildCreatePalette,
  buildExport,
  buildUpdateColor,
  buildUpdateOptions,
  buildUpdatePalette,
  describePalette,
  getColorSignature,
  PaletteInputError,
  type PaletteToolState,
} from '~/utils/palette-tools';
import { parsePaletteFromUrl, serializePaletteToUrl } from '~/utils/url';

import type { ColorOverrides, GlobalScaleOptions, OklchString } from '~/types';

function setup(
  options: Partial<GlobalScaleOptions> = {},
  overrides?: ColorOverrides,
): PaletteToolState {
  return {
    colors: [
      createColorEntry('Primary', CRIMSON, overrides, 'brand'),
      createColorEntry('Secondary', BLUE),
    ],
    drafts: {},
    globalOptions: { ...getDefaultGlobalOptions(CRIMSON), ...options },
    name: 'Test',
  };
}

function setupLocked() {
  const state = setup({}, { hueShift: { high: 10, low: -5 } });

  state.colors[0].isLocked = true;

  return { id: state.colors[0].id, other: state.colors[1].id, state };
}

describe('utils/palette-tools', () => {
  describe('describePalette', () => {
    it('describes colors, options and steps', () => {
      const state = setup({}, { hueShift: 5 });
      const result = describePalette(state, true);

      expect(result).toMatchObject({
        name: 'Test',
        options: { lock: null, saturation: null, steps: 11, variant: null },
        preset: null,
      });
      expect(result.colors[0]).toMatchObject({
        group: 'brand',
        hex: convertCSS(CRIMSON, 'hex'),
        id: state.colors[0].id,
        overrides: { hueShift: 5 },
        value: CRIMSON,
      });
      expect(result.colors[0].steps?.['500']).toMatchSnapshot();
    });

    it('leaves the steps out', () => {
      expect(describePalette(setup(), false).colors[0]).not.toHaveProperty('steps');
    });

    it('reports saturation only while it is live, and the active preset', () => {
      const state = setup({
        ...DESIGN_SYSTEM_PRESETS.tailwind,
        saturation: 40,
        saturationOverride: true,
      });

      expect(describePalette(state, false)).toMatchObject({
        options: { saturation: 40 },
        preset: 'tailwind',
      });
    });
  });

  describe('buildAddColor', () => {
    it('adds a color with all its fields', () => {
      const state = setup();
      const result = buildAddColor(state, {
        group: 'neutral',
        name: ' Gray ',
        overrides: { maxLightness: 0.9 },
        value: 'gray',
      });

      expect(result.state.colors).toHaveLength(3);
      expect(result.state.colors[2]).toEqual({
        group: 'neutral',
        id: result.id,
        name: 'Gray',
        overrides: { maxLightness: 0.9 },
        value: GRAY,
      });
      expect(state.colors).toHaveLength(2);
    });

    it.each(['oklch(1% 0 none)', 'oklch(0.8% 0 none)', 'oklch(0.01% 0 none)', 'oklch(0% 0 none)'])(
      'keeps the near-black %s',
      value => {
        const { state } = buildAddColor(setup(), { value });

        expect(state.colors[2].value).toBe(value);
        expect(buildUpdateOptions({ ...state, drafts: {} }, { steps: 5 }).colors[2].value).toBe(
          value,
        );
      },
    );

    it('skips a default name that is taken', () => {
      const state = setup();

      state.colors[0].name = 'tertiary';

      expect(buildAddColor(state, { value: 'red' }).state.colors[2].name).toBe('Primary');
    });

    it('names the color like the app does', () => {
      expect(buildAddColor(setup(), { value: '#ff0044' }).state.colors[2].name).toBe('Tertiary');
    });

    it.each([
      [{}, 'value is required'],
      [{ value: 'nope' }, 'must be a valid color'],
      [{ value: 12 }, 'must be a valid color'],
      [{ value: '#ff004480' }, "can't be transparent"],
      [{ value: 'transparent' }, "can't be transparent"],
      [{ name: '  ', value: 'red' }, 'name must be a non-empty string'],
      [{ name: '\uD800', value: 'red' }, 'invalid characters'],
      [{ group: 'other', value: 'red' }, 'group must be one of brand'],
      [{ color: 'red' }, 'unknown field "color"'],
      ['red', 'must be an object'],
      [null, 'must be an object'],
    ])('rejects %j', (input, message) => {
      expect(() => buildAddColor(setup(), input)).toThrow(message);
      expect(() => buildAddColor(setup(), input)).toThrow(PaletteInputError);
    });

    it('rejects a name that exports like another', () => {
      expect(() => buildAddColor(setup(), { name: 'primary', value: 'red' })).toThrow(
        'name "primary" would export the same variables as "Primary"',
      );
    });

    it('rejects a color above the maximum', () => {
      const state = {
        ...setup(),
        colors: PALETTE.map((value, index) => createColorEntry(`C${index}`, value)),
      };

      expect(() => buildAddColor(state, { value: 'red' })).toThrow(`already has ${MAX_COLORS}`);
    });
  });

  describe('buildUpdateColor', () => {
    it('keeps the fields that are left out', () => {
      const state = setup({}, { maxLightness: 0.9 });
      const { colors } = buildUpdateColor(state, {
        id: state.colors[0].id,
        overrides: { hueShift: 10 },
      });

      expect(colors[0]).toEqual({
        ...state.colors[0],
        overrides: { hueShift: 10, maxLightness: 0.9 },
      });
      expect(colors[1]).toEqual(state.colors[1]);
    });

    it('clears a group, one override, or all of them with null', () => {
      const state = setup({}, { hueShift: 10, maxLightness: 0.9 });
      const { id } = state.colors[0];

      expect(buildUpdateColor(state, { group: null, id }).colors[0]).not.toHaveProperty('group');
      expect(
        buildUpdateColor(state, { id, overrides: { hueShift: null } }).colors[0].overrides,
      ).toEqual({ maxLightness: 0.9 });
      expect(buildUpdateColor(state, { id, overrides: null }).colors[0].overrides).toBeUndefined();
    });

    it.each([
      ['a scalar', { hueShift: 5 }],
      ['the equivalent range', { hueShift: { high: 5, low: -5 } }],
    ])('accepts an override equal to the shared option: %s', (_, overrides) => {
      const state = setup({ hueShift: 5 });

      expect(
        buildUpdateColor(state, { id: state.colors[0].id, overrides }).colors[0].overrides,
      ).toBeUndefined();
    });

    it.each([
      [{ hueShift: 91 }, 'hueShift must be a number from -90 to 90'],
      [{ lightnessCurve: 0 }, 'lightnessCurve must be a number from 0.1 to 5'],
      [{ lightnessCurve: { high: 9, low: 1 } }, 'lightnessCurve must be'],
      [{ chromaCurve: { amount: 0.5, peak: 1 } }, 'chromaCurve must be'],
      [{ chromaCurve: { low: 0.5 } }, 'chromaCurve must be'],
      [{ chromaCurve: { amount: 0.5, high: 0.2, low: 0.1 } }, 'chromaCurve must be'],
      [{ chromaCurve: { amount: 0.5, foo: 1 } }, 'chromaCurve must be'],
      [{ hueShift: { foo: 1, high: 2, low: 1 } }, 'hueShift must be'],
      [{ hueShift: { amount: 0.5 } }, 'hueShift must be'],
      [{ hueShift: '5' }, 'hueShift must be'],
      [{ maxLightness: 2 }, 'maxLightness must be'],
      [{ lock: 123 }, 'lock must be one of 50, 100'],
      [{ steps: 5 }, 'unknown field "steps"'],
      [[], 'must be an object'],
    ])('rejects the overrides %j', (overrides, message) => {
      const state = setup();

      expect(() => buildUpdateColor(state, { id: state.colors[0].id, overrides })).toThrow(message);
    });

    it('rejects an unknown id and an empty update', () => {
      const state = setup();

      expect(() => buildUpdateColor(state, { id: 'x', name: 'A' })).toThrow(
        "doesn't match a color",
      );
      expect(() => buildUpdateColor(state, { id: state.colors[0].id })).toThrow(
        'Nothing to update',
      );
    });

    it('rejects a name that is taken, but accepts its own', () => {
      const state = setup();
      const { id } = state.colors[1];

      expect(() => buildUpdateColor(state, { id, name: 'PRIMARY' })).toThrow('same variables');
      expect(buildUpdateColor(state, { id, name: 'SECONDARY' }).colors[1].name).toBe('SECONDARY');
    });

    it('targets the right color when names repeat', () => {
      const state = setup();

      state.colors[1].name = 'Primary';

      const { colors } = buildUpdateColor(state, { id: state.colors[1].id, value: 'gray' });

      expect(colors.map(color => color.value)).toEqual([CRIMSON, GRAY]);
    });
  });

  describe('buildUpdateOptions', () => {
    it('updates options and resets the ones set to null', () => {
      const state = setup({ hueShift: 20, variant: 'deep' });
      const { globalOptions } = buildUpdateOptions(state, {
        chromaCurve: { amount: 0.123456 },
        hueShift: null,
        mode: 'dark',
        steps: 5,
        variant: null,
      });

      expect(globalOptions).toMatchObject({
        chromaCurve: { amount: 0.1235, peak: 0.5 },
        hueShift: 0,
        mode: 'dark',
        steps: 5,
        variant: undefined,
      });
    });

    it('drives the saturation override from one input', () => {
      const on = buildUpdateOptions(setup(), { saturation: 40 });

      expect(on.globalOptions).toMatchObject({ saturation: 40, saturationOverride: true });
      expect(
        buildUpdateOptions({ ...on, drafts: {} }, { saturation: null }).globalOptions
          .saturationOverride,
      ).toBe(false);
    });

    it.each([
      [{ steps: 2 }, 'steps must be a whole number from 3 to 20'],
      [{ steps: 5.5 }, 'steps must be'],
      [{ steps: Number.NaN }, 'steps must be'],
      [{ saturation: 101 }, 'saturation must be a number from 0 to 100'],
      [{ mode: 'dim' }, 'mode must be one of light, dark, reversed'],
      [{ variant: 'loud' }, 'variant must be one of deep'],
      [{ lock: 975 }, 'lock must be one of'],
      [{ minLightness: -1 }, 'minLightness must be'],
      [{ maxLightness: 0.2, minLightness: 0.8 }, 'minLightness must be below maxLightness'],
      [{ curve: 1 }, 'unknown field "curve"'],
      [{}, 'Nothing to update'],
    ])('rejects %j', (input, message) => {
      expect(() => buildUpdateOptions(setup(), input)).toThrow(message);
    });

    it("rejects bounds that conflict with a color's override", () => {
      expect(() =>
        buildUpdateOptions(setup({}, { maxLightness: 0.8 }), { minLightness: 0.9 }),
      ).toThrow('"Primary" would get 0.9 and 0.8');
    });

    it('rejects bounds that conflict with a draft', () => {
      const state = setup();

      state.drafts = {
        [state.colors[1].id]: { id: 'draft', overrides: { maxLightness: 0.8 }, value: BLUE },
      };

      expect(() => buildUpdateOptions(state, { minLightness: 0.9 })).toThrow('"Secondary draft"');
    });
  });

  describe('buildUpdatePalette', () => {
    it('builds a palette from scratch', () => {
      const result = buildUpdatePalette(setup(), {
        colors: [{ value: '#ff0044' }, { group: 'neutral', name: 'Gray', value: 'gray' }],
        name: 'Brand',
        options: { steps: 9 },
        preset: 'tailwind',
      });

      expect(result.name).toBe('Brand');
      expect(result.colors.map(({ group, name }) => [name, group])).toEqual([
        ['Primary', undefined],
        ['Gray', 'neutral'],
      ]);
      expect(result.globalOptions).toMatchObject({ ...DESIGN_SYSTEM_PRESETS.tailwind, steps: 9 });
    });

    it('returns a state the URL reproduces', () => {
      const result = buildUpdatePalette(setup(), {
        colors: [{ name: 'A/b-c:d', overrides: { hueShift: -5.12345 }, value: 'hsl(10 50% 50%)' }],
        options: { lightnessCurve: { high: 1.23456, low: 2 } },
      });
      const parsed = parsePaletteFromUrl(serializePaletteToUrl(result));

      expect(parsed?.state.globalOptions).toEqual(result.globalOptions);
      expect(parsed?.state.colors[0]).toEqual({ ...result.colors[0], id: expect.any(String) });
    });

    it('reorders and removes, keeping the fields of the colors it names', () => {
      const state = setup({}, { hueShift: 10 });
      const [first, second] = state.colors;

      expect(
        buildUpdatePalette(state, { colors: [{ id: second.id }, { id: first.id }] }).colors,
      ).toEqual([second, first]);
      expect(buildUpdatePalette(state, { colors: [{ id: first.id }] }).colors).toEqual([first]);
    });

    it('gives unnamed colors names that are free', () => {
      const state = setup();
      const [first] = state.colors;

      expect(
        buildUpdatePalette(state, {
          colors: [{ value: 'red' }, { id: first.id }, { value: 'blue' }],
        }).colors.map(({ name }) => name),
      ).toEqual(['Secondary', 'Primary', 'Tertiary']);
    });

    it('rejects names that repeat, but lets colors swap them', () => {
      const state = setup();
      const [first, second] = state.colors;

      expect(() =>
        buildUpdatePalette(state, {
          colors: [{ id: first.id }, { name: 'primary', value: 'red' }],
        }),
      ).toThrow('colors[1].name "primary" would export the same variables');
      expect(
        buildUpdatePalette(state, {
          colors: [
            { id: first.id, name: second.name },
            { id: second.id, name: first.name },
          ],
        }).colors.map(({ name }) => name),
      ).toEqual(['Secondary', 'Primary']);
    });

    it('keeps repeated names the palette already has', () => {
      const state = setup();

      state.colors[1].name = 'Primary';

      expect(
        buildUpdatePalette(state, {
          colors: state.colors.map(({ id, name }) => ({ id, name })),
        }).colors.map(({ name }) => name),
      ).toEqual(['Primary', 'Primary']);
    });

    it('lets options win over the preset', () => {
      expect(
        buildUpdatePalette(setup(), { options: { hueShift: 3 }, preset: 'material' }).globalOptions,
      ).toMatchObject({ hueShift: 3, maxLightness: 0.95 });
    });

    it('rejects a preset that conflicts with an override', () => {
      expect(() =>
        buildUpdatePalette(setup({}, { maxLightness: 0.4 }), { preset: 'material' }),
      ).toThrow('minLightness must be below');
    });

    it.each([
      [{}, 'Nothing to update'],
      [{ colors: [] }, 'list of 1 to 10'],
      [{ colors: Array.from({ length: 11 }, () => ({ value: 'red' })) }, 'list of 1 to 10'],
      [{ colors: [{ name: 'A' }] }, 'colors[0].value is required'],
      [{ colors: [{ id: 'x' }] }, "colors[0].id doesn't match"],
      [{ colors: ['red'] }, 'colors[0] must be an object'],
      [{ preset: 'ant' }, 'preset must be one of tailwind'],
      [{ name: '' }, 'name must be'],
    ])('rejects %j', (input, message) => {
      expect(() => buildUpdatePalette(setup(), input)).toThrow(message);
    });

    it('rejects a repeated id', () => {
      const state = setup();
      const { id } = state.colors[0];

      expect(() => buildUpdatePalette(state, { colors: [{ id }, { id }] })).toThrow('repeated');
    });
  });

  describe('locked colors', () => {
    it('locks, unlocks, and reports it', () => {
      const state = setup();
      const { id } = state.colors[0];
      const locked = buildUpdateColor(state, { id, locked: true });

      expect(locked.colors[0].isLocked).toBe(true);
      expect(describePalette(locked, false).colors.map(color => color.locked)).toEqual([
        true,
        false,
      ]);
      expect(
        buildUpdateColor({ ...locked, drafts: {} }, { id, locked: false }).colors[0],
      ).not.toHaveProperty('isLocked');
      expect(buildAddColor(state, { locked: true, value: 'gray' }).state.colors[2].isLocked).toBe(
        true,
      );
    });

    it.each([
      { value: 'gray' },
      { locked: true, value: 'gray' },
      { overrides: { hueShift: 5 } },
      { overrides: { lightnessCurve: 2 } },
      { overrides: { hueShift: null } },
      { overrides: null },
    ])('refuses %j', fields => {
      const { id, other, state } = setupLocked();

      expect(() => buildUpdateColor(state, { id, ...fields })).toThrow('"Primary" is locked');
      expect(() =>
        buildUpdatePalette(state, { colors: [{ id, ...fields }, { id: other }] }),
      ).toThrow('"Primary" is locked');
    });

    it('unlocks and edits in one call', () => {
      const { id, state } = setupLocked();
      const [color] = buildUpdateColor(state, { id, locked: false, value: 'gray' }).colors;

      expect(color.value).toBe(GRAY);
      expect(color.isLocked).toBeUndefined();
    });

    it('accepts what it already has, and keeps the lock through other edits', () => {
      const { id, state } = setupLocked();
      const { overrides, value } = describePalette(state, false).colors[0];
      const [color] = buildUpdateColor(state, {
        group: 'neutral',
        id,
        name: 'Accent',
        overrides,
        value,
      }).colors;

      expect(color).toMatchObject({ group: 'neutral', isLocked: true, name: 'Accent' });
      expect(buildUpdateOptions(state, { steps: 5 }).colors[0].isLocked).toBe(true);
    });

    it('accepts other edits when an override is undefined', () => {
      const { id, state } = setupLocked();

      state.colors[0].overrides = { lock: undefined };

      expect(buildUpdateColor(state, { group: 'neutral', id }).colors[0].group).toBe('neutral');
    });

    it('accepts its own value when parsing it again moves the last digit', () => {
      const { id, state } = setupLocked();
      const value = 'oklch(37.76% 0.152 34.28)' as OklchString;

      state.colors[0].value = value;

      expect(toOklch(value)).not.toBe(value);
      expect(buildUpdateColor(state, { id, value }).colors[0].isLocked).toBe(true);
    });

    it('refuses a full list that leaves it out', () => {
      const { id, other, state } = setupLocked();

      expect(() => buildUpdatePalette(state, { colors: [{ id: other }] })).toThrow(
        '"Primary" is locked',
      );
      expect(
        buildUpdatePalette(state, { colors: [{ id: other }, { id }] }).colors[1].isLocked,
      ).toBe(true);
    });

    it('rejects a value that is not a boolean', () => {
      const { id, state } = setupLocked();

      expect(() => buildUpdateColor(state, { id, locked: null })).toThrow(
        'locked must be true or false.',
      );
    });
  });

  describe('buildCreatePalette', () => {
    it('rejects names that repeat', () => {
      expect(() =>
        buildCreatePalette({
          colors: [
            { name: 'A B', value: 'red' },
            { name: 'a-b', value: 'blue' },
          ],
        }),
      ).toThrow('same variables');
    });

    it('starts from the defaults', () => {
      const result = buildCreatePalette({
        colors: [{ value: BLUE }, { name: 'Gray', value: 'gray' }],
        options: { steps: 5 },
      });

      expect(result.colors.map(({ name, value }) => [name, value])).toEqual([
        ['Primary', BLUE],
        ['Gray', GRAY],
      ]);
      expect(result.globalOptions).toEqual({ ...getDefaultGlobalOptions(BLUE), steps: 5 });
      expect(result.name).toBe(DEFAULT_PALETTE_NAME);
    });

    it('picks a random color when none is given', () => {
      expect(buildCreatePalette({}).colors).toHaveLength(1);
      expect(buildCreatePalette({ name: 'Next', preset: 'tailwind' })).toMatchObject({
        colors: [{ name: 'Primary' }],
        globalOptions: DESIGN_SYSTEM_PRESETS.tailwind,
        name: 'Next',
      });
    });

    it.each([
      [{ colors: [{ id: 'x', value: 'red' }] }, 'Leave out id'],
      [{ colors: [{ name: 'A' }] }, 'colors[0].value is required'],
      [{ options: { steps: 99 } }, 'steps must be'],
      [{ color: 'red' }, 'unknown field "color"'],
    ])('rejects %j', (input, message) => {
      expect(() => buildCreatePalette(input)).toThrow(message);
    });
  });

  describe('buildExport', () => {
    const url = 'https://example.com/p/x';

    const pairs = formatTypes.flatMap(format =>
      colorFormats.map(colorFormat => ({
        colorFormat,
        format,
        isOffered: getAvailableColorFormats(format).includes(colorFormat),
      })),
    );

    it.each(pairs.filter(({ isOffered }) => isOffered))(
      'exports $format with $colorFormat',
      ({ colorFormat, format }) => {
        expect(buildExport(setup(), { colorFormat, format }, url)).toContain(url);
      },
    );

    it.each(pairs.filter(({ isOffered }) => !isOffered))(
      'rejects $format with $colorFormat',
      ({ colorFormat, format }) => {
        expect(() => buildExport(setup(), { colorFormat, format }, url)).toThrow(
          `colorFormat for ${format} must be one of`,
        );
      },
    );

    it('picks a default color format', () => {
      expect(buildExport(setup(), { format: 'css' }, url)).toContain('--color-primary-500: oklch(');
      expect(buildExport(setup(), { format: 'svg' }, url)).toContain('fill="#');
    });

    it('rejects a missing format', () => {
      expect(() => buildExport(setup(), {}, url)).toThrow('format must be one of tailwind4');
    });
  });

  it('getColorSignature ignores the id and the order of the overrides', () => {
    const a = createColorEntry('A', CRIMSON, { hueShift: 1, lock: 500 });
    const b = createColorEntry('A', CRIMSON, { lock: 500, hueShift: 1 });

    expect(getColorSignature(a)).toBe(getColorSignature(b));
    expect(getColorSignature(a)).not.toBe(getColorSignature({ ...a, group: 'brand' }));
  });
});
