import { objectEntries, objectKeys, round, uuid } from '@gilbarbara/helpers';
import {
  apcaContrast,
  convertCSS,
  getScaleStepKeys,
  isValidColor,
  parseCSS,
  scale,
  type ScaleChromaPeak,
  type ScaleRange,
} from 'colorizr';

import { COLOR_GROUPS, MAX_COLORS } from '~/config/globals';
import { DESIGN_SYSTEM_PRESETS, type PresetKey } from '~/config/presets';
import { CHROMA_PEAK_DEFAULT, SCALE_MODES, SCALE_VARIANTS } from '~/config/scale';
import {
  WEBMCP_COLOR_FIELDS,
  WEBMCP_CURVE_KEYS,
  WEBMCP_OPTION_KEYS,
  WEBMCP_OPTION_RULES,
  WEBMCP_OVERRIDE_KEYS,
  WEBMCP_PALETTE_FIELDS,
  type WebMcpOptionKey,
} from '~/config/webmcp';
import { formatOklch, toOklch } from '~/utils/color';
import {
  formatTypes,
  generatePaletteExport,
  getAvailableColorFormats,
  normalizeColorName,
} from '~/utils/export';
import {
  addColor,
  createPalette,
  findNameConflict,
  getActivePreset,
  getDefaultGlobalOptions,
  getDraftEntry,
  getEffectiveOptions,
  getFreeColorName,
  updateColor,
  updateGlobalOptions,
} from '~/utils/generator';
import { isCurvePeak, isCurveRange, isSameOptionValue } from '~/utils/scale-options';
import { parsePaletteFromUrl, serializePaletteToUrl } from '~/utils/url';

import type {
  ColorDraft,
  ColorEntry,
  ColorGroup,
  ColorOverrides,
  ExportColorFormat,
  ExportFormatType,
  GeneratorState,
  GlobalScaleOptions,
  OklchString,
} from '~/types';

type Input = Record<string, unknown>;
type OptionUpdates = Partial<Record<WebMcpOptionKey, unknown>>;

interface ColorFields {
  group?: ColorGroup | null;
  locked?: boolean;
  name?: string;
  overrides?: OptionUpdates | null;
  value?: OklchString;
}

/** Options the caller asked for, to check against what survives validation. */
interface Requested {
  colors: Map<string, OptionUpdates>;
  global: OptionUpdates;
}

export interface PaletteToolState extends GeneratorState {
  drafts: Record<string, ColorDraft>;
}

/** Bad input from an agent. The message is written for the agent, and is safe to return. */
export class PaletteInputError extends Error {
  override name = 'PaletteInputError';
}

function assertChoice<T extends string>(value: unknown, choices: readonly T[], label: string): T {
  if (!(choices as readonly unknown[]).includes(value)) {
    throw new PaletteInputError(`${label} must be one of ${choices.join(', ')}.`);
  }

  return value as T;
}

/**
 * A color whose bounds cross silently renders with the shared range, so tell the agent instead.
 * Merged here because getEffectiveOptions and the URL round trip both hide the conflict. Drafts
 * aren't in the palette, but they render with the same globals.
 */
function assertLightnessBounds(state: GeneratorState, drafts: Record<string, ColorDraft>): void {
  const entries = state.colors.flatMap(color => {
    const draft = drafts[color.id];

    return draft ? [color, getDraftEntry(color, draft)] : [color];
  });

  for (const entry of entries) {
    const { maxLightness, minLightness } = { ...state.globalOptions, ...entry.overrides };

    if (minLightness >= maxLightness) {
      throw new PaletteInputError(
        `minLightness must be below maxLightness, but "${entry.name}" would get ${minLightness} and ${maxLightness}. A color's overrides win over the shared options.`,
      );
    }
  }
}

/** Resending what a locked color already has is fine, so agents can send back what they read. */
function assertLockAllows(previous: ColorEntry, next: ColorEntry): void {
  if (!previous.isLocked || !next.isLocked) {
    return;
  }

  // Parsing a stored value again can move its last digit, so a resent one may not match exactly.
  const isSameValue = next.value === previous.value || next.value === toOklch(previous.value);

  if (!isSameValue || !isSameOverrides(previous.overrides, next.overrides)) {
    throw new PaletteInputError(getLockedMessage(previous));
  }
}

/** Only names being set are checked: a palette from an older URL can already have repeated ones. */
function assertNameIsFree(
  color: ColorEntry,
  colors: ColorEntry[],
  previousName: string | undefined,
  label: string,
): void {
  if (
    previousName !== undefined &&
    normalizeColorName(previousName) === normalizeColorName(color.name)
  ) {
    return;
  }

  const conflict = findNameConflict(color.name, colors, color.id);

  if (conflict) {
    throw new PaletteInputError(
      `${label}name "${color.name}" would export the same variables as "${conflict.name}". Use a different name.`,
    );
  }
}

function assertObject(value: unknown, keys: readonly string[], label: string): Input {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new PaletteInputError(`${label} must be an object.`);
  }

  const unknownKey = Object.keys(value).find(key => !keys.includes(key));

  if (unknownKey !== undefined) {
    throw new PaletteInputError(
      `${label} has an unknown field "${unknownKey}". Allowed: ${keys.join(', ') || 'none'}.`,
    );
  }

  return value as Input;
}

/** The check the URL parser can't report: it drops what it rejects without saying so. */
function assertSurvived(
  requested: OptionUpdates,
  result: Partial<GlobalScaleOptions>,
  label: string,
  steps: number,
): void {
  for (const [key, value] of objectEntries(requested)) {
    if (value === null || isSameOptionValue(key, value, result[key])) {
      continue;
    }

    const rule =
      key === 'lock' ? `one of ${getScaleStepKeys(steps).join(', ')}` : WEBMCP_OPTION_RULES[key];

    throw new PaletteInputError(`${label}${key} must be ${rule}.`);
  }
}

function describeColor(color: ColorEntry) {
  return {
    group: color.group ?? null,
    hex: convertCSS(color.value, 'hex'),
    id: color.id,
    locked: !!color.isLocked,
    name: color.name,
    overrides: color.overrides ?? {},
    value: color.value,
  };
}

function describeSteps(color: ColorEntry, globalOptions: GlobalScaleOptions) {
  const steps = scale(color.value, getEffectiveOptions(color, globalOptions));

  return Object.fromEntries(
    objectEntries(steps).map(([step, value]) => {
      const oklch = formatOklch(value);

      return [
        step,
        {
          contrastOnBlack: Math.round(Math.abs(apcaContrast('#000000', oklch))),
          contrastOnWhite: Math.round(Math.abs(apcaContrast('#ffffff', oklch))),
          hex: convertCSS(value, 'hex'),
          oklch,
        },
      ];
    }),
  );
}

function getLockedMessage(color: ColorEntry): string {
  return `"${color.name}" is locked. Send locked: false with update_color to unlock it first.`;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** An undefined override counts as absent: the store can hold one, but a merged entry never does. */
function isSameOverrides(a: ColorOverrides = {}, b: ColorOverrides = {}): boolean {
  return [...new Set([...objectKeys(a), ...objectKeys(b)])].every(key =>
    a[key] === undefined || b[key] === undefined
      ? a[key] === b[key]
      : isSameOptionValue(key, a[key], b[key]),
  );
}

/** Apply color fields the way every tool reads them: omitted stays, null clears. */
function mergeColorFields(color: ColorEntry, fields: ColorFields): ColorEntry {
  const { group, locked, name, overrides, value } = fields;
  const next: ColorEntry = {
    id: color.id,
    name: name ?? color.name,
    value: value ?? color.value,
  };
  const nextGroup = group === undefined ? color.group : group;

  if (nextGroup) {
    next.group = nextGroup;
  }

  if (locked ?? color.isLocked) {
    next.isLocked = true;
  }

  if (overrides !== null) {
    // A cleared key has to go: one left as undefined would mask the shared option.
    const merged = Object.fromEntries(
      Object.entries({ ...color.overrides, ...overrides }).filter(
        ([, option]) => option !== null && option !== undefined,
      ),
    ) as ColorOverrides;

    if (Object.keys(merged).length) {
      next.overrides = merged;
    }
  }

  return next;
}

function parseColorFields(input: Input, label: string): ColorFields {
  const fields: ColorFields = {};

  if (input.value !== undefined) {
    fields.value = parseColorValue(input.value, label);
  }

  if (input.name !== undefined) {
    fields.name = parseName(input.name, `${label}name`);
  }

  if (input.group !== undefined) {
    fields.group =
      input.group === null
        ? null
        : assertChoice(input.group, objectKeys(COLOR_GROUPS), `${label}group`);
  }

  if (input.locked !== undefined) {
    if (typeof input.locked !== 'boolean') {
      throw new PaletteInputError(`${label}locked must be true or false.`);
    }

    fields.locked = input.locked;
  }

  if (input.overrides !== undefined) {
    fields.overrides =
      input.overrides === null
        ? null
        : parseOptions(input.overrides, WEBMCP_OVERRIDE_KEYS, `${label}overrides`);
  }

  return fields;
}

function parseColorValue(value: unknown, label: string): OklchString {
  if (typeof value !== 'string' || !isValidColor(value)) {
    throw new PaletteInputError(
      `${label}value must be a valid color: hex, a CSS color name, rgb(), hsl(), oklab() or oklch().`,
    );
  }

  if ((parseCSS(value, 'oklch').alpha ?? 1) < 1) {
    throw new PaletteInputError(`${label}value can't be transparent.`);
  }

  return toOklch(value);
}

function parseCurve(key: string, value: unknown): number | ScaleChromaPeak | ScaleRange | null {
  if (isFiniteNumber(value)) {
    return round(value, 4);
  }

  const hasOnly = (...keys: string[]) =>
    Object.keys(value as object).every(valueKey => keys.includes(valueKey));

  // Rounded like the URL does, so the comparison after the round trip is exact.
  if (
    isCurveRange(value) &&
    hasOnly('low', 'high') &&
    isFiniteNumber(value.low) &&
    isFiniteNumber(value.high)
  ) {
    return { high: round(value.high, 4), low: round(value.low, 4) };
  }

  if (
    key === 'chromaCurve' &&
    isCurvePeak(value) &&
    hasOnly('amount', 'peak') &&
    isFiniteNumber(value.amount)
  ) {
    const { amount, peak = CHROMA_PEAK_DEFAULT } = value;

    return isFiniteNumber(peak) ? { amount: round(amount, 4), peak: round(peak, 4) } : null;
  }

  return null;
}

function parseName(value: unknown, label: string): string {
  const name = typeof value === 'string' ? value.trim() : '';

  if (!name) {
    throw new PaletteInputError(`${label} must be a non-empty string.`);
  }

  try {
    encodeURIComponent(name);
  } catch {
    throw new PaletteInputError(`${label} has invalid characters.`);
  }

  return name;
}

/** Checks types only. Ranges are left to the URL parser, see `validatePalette`. */
function parseOptions(
  value: unknown,
  keys: readonly WebMcpOptionKey[],
  label: string,
): OptionUpdates {
  const input = assertObject(value, keys, label);
  const updates: OptionUpdates = {};

  for (const [key, option] of Object.entries(input) as Array<[WebMcpOptionKey, unknown]>) {
    if (option === undefined) {
      continue;
    }

    if (option === null) {
      updates[key] = null;
    } else if (key === 'mode') {
      updates[key] = assertChoice(option, SCALE_MODES, `${label}.mode`);
    } else if (key === 'variant') {
      updates[key] = assertChoice(option, SCALE_VARIANTS, `${label}.variant`);
    } else {
      const parsed = WEBMCP_CURVE_KEYS.includes(key) ? parseCurve(key, option) : option;

      if (parsed === null || (!WEBMCP_CURVE_KEYS.includes(key) && !isFiniteNumber(parsed))) {
        throw new PaletteInputError(`${label}.${key} must be ${WEBMCP_OPTION_RULES[key]}.`);
      }

      updates[key] = parsed;
    }
  }

  return updates;
}

/**
 * Validate by sending the palette through the URL codec, which owns the range and cross-field
 * rules. The parsed state is the one to apply: the store must not hold what the URL can't express.
 */
function validatePalette(
  next: GeneratorState,
  drafts: Record<string, ColorDraft>,
  requested: Requested,
): GeneratorState {
  assertLightnessBounds(next, drafts);

  const parsed = parsePaletteFromUrl(serializePaletteToUrl(next));

  if (!parsed || parsed.dropped.length || parsed.state.colors.length !== next.colors.length) {
    throw new PaletteInputError('The palette has a color that is not valid.');
  }

  const { globalOptions } = parsed.state;
  const colors = parsed.state.colors.map((color, index) => ({
    ...color,
    id: next.colors[index].id,
  }));

  assertSurvived(requested.global, globalOptions, 'options.', globalOptions.steps);

  for (const color of colors) {
    // Compared with the effective value: an override equal to the shared option is stripped.
    assertSurvived(
      requested.colors.get(color.id) ?? {},
      { ...globalOptions, ...color.overrides },
      `"${color.name}" overrides.`,
      color.overrides?.steps ?? globalOptions.steps,
    );
  }

  return { ...parsed.state, colors };
}

function withGlobalOptions(state: GeneratorState, updates: OptionUpdates): GeneratorState {
  const defaults = getDefaultGlobalOptions(state.colors[0].value);
  const next: Record<string, unknown> = {};

  for (const [key, value] of objectEntries(updates)) {
    next[key] = value ?? defaults[key];

    // `saturation` is dead state unless the override is on, so one input drives both.
    if (key === 'saturation') {
      next.saturationOverride = value !== null;
    }
  }

  return updateGlobalOptions(state, next as Partial<GlobalScaleOptions>);
}

export function assertRemovable(color: ColorEntry): void {
  if (color.isLocked) {
    throw new PaletteInputError(getLockedMessage(color));
  }
}

export function buildAddColor(
  state: PaletteToolState,
  rawInput: unknown,
): { id: string; state: GeneratorState } {
  const { overrides, value, ...fields } = parseColorFields(
    assertObject(rawInput, WEBMCP_COLOR_FIELDS, 'input'),
    '',
  );

  if (!value) {
    throw new PaletteInputError('value is required.');
  }

  if (state.colors.length >= MAX_COLORS) {
    throw new PaletteInputError(`The palette already has ${MAX_COLORS} colors, the maximum.`);
  }

  const { colors, globalOptions, name } = state;
  const added = addColor({ colors, globalOptions, name }, value, fields.name);
  const color = added.colors[added.colors.length - 1];
  const next = updateColor(added, color.id, mergeColorFields(color, { ...fields, overrides }));

  assertNameIsFree(color, added.colors, undefined, '');

  return {
    id: color.id,
    state: validatePalette(next, state.drafts, {
      colors: new Map([[color.id, overrides ?? {}]]),
      global: {},
    }),
  };
}

/** A palette built on the defaults, so nothing of the current one carries over. */
export function buildCreatePalette(rawInput: unknown): GeneratorState {
  const input = assertObject(rawInput, WEBMCP_PALETTE_FIELDS, 'input');

  if (Array.isArray(input.colors) && input.colors.some(color => color?.id !== undefined)) {
    throw new PaletteInputError('Leave out id: every color of a new palette is new.');
  }

  const palette = createPalette();

  return Object.values(input).every(value => value === undefined)
    ? palette
    : buildUpdatePalette({ ...palette, drafts: {} }, input);
}

export function buildExport(state: GeneratorState, rawInput: unknown, sourceUrl: string): string {
  const input = assertObject(rawInput, ['colorFormat', 'format'], 'input');
  const formatType: ExportFormatType = assertChoice(input.format, formatTypes, 'format');
  const available = getAvailableColorFormats(formatType);
  const colorFormat: ExportColorFormat =
    input.colorFormat === undefined
      ? available[0]
      : assertChoice(input.colorFormat, available, `colorFormat for ${formatType}`);

  return generatePaletteExport(
    state.colors.map(color => ({
      name: color.name,
      steps: scale(color.value, getEffectiveOptions(color, state.globalOptions)),
    })),
    { colorFormat, formatType, sourceUrl },
  );
}

export function buildUpdateColor(state: PaletteToolState, rawInput: unknown): GeneratorState {
  const { id: rawId, ...input } = assertObject(rawInput, ['id', ...WEBMCP_COLOR_FIELDS], 'input');
  const id = parseColorId(state, rawId);

  if (!Object.keys(input).length) {
    throw new PaletteInputError(
      `Nothing to update. Send any of ${WEBMCP_COLOR_FIELDS.join(', ')}.`,
    );
  }

  const fields = parseColorFields(input, '');
  const { colors, globalOptions, name } = state;
  const next = {
    colors: colors.map(color => {
      if (color.id !== id) {
        return color;
      }

      const merged = mergeColorFields(color, fields);

      assertLockAllows(color, merged);

      return merged;
    }),
    globalOptions,
    name,
  };

  if (fields.name !== undefined) {
    const previous = colors.find(color => color.id === id);

    assertNameIsFree({ ...previous!, name: fields.name }, colors, previous?.name, '');
  }

  return validatePalette(next, state.drafts, {
    colors: new Map([[id, fields.overrides ?? {}]]),
    global: {},
  });
}

export function buildUpdateOptions(state: PaletteToolState, rawInput: unknown): GeneratorState {
  const updates = parseOptions(rawInput, WEBMCP_OPTION_KEYS, 'options');

  if (!Object.keys(updates).length) {
    throw new PaletteInputError(`Nothing to update. Send any of ${WEBMCP_OPTION_KEYS.join(', ')}.`);
  }

  const { colors, globalOptions, name } = state;

  return validatePalette(
    withGlobalOptions({ colors, globalOptions, name }, updates),
    state.drafts,
    {
      colors: new Map(),
      global: updates,
    },
  );
}

export function buildUpdatePalette(state: PaletteToolState, rawInput: unknown): GeneratorState {
  const input = assertObject(rawInput, WEBMCP_PALETTE_FIELDS, 'input');

  if (Object.values(input).every(value => value === undefined)) {
    throw new PaletteInputError('Nothing to update. Send any of colors, name, options, preset.');
  }

  const requested: Requested = { colors: new Map(), global: {} };
  let next: GeneratorState = {
    colors: state.colors,
    globalOptions: state.globalOptions,
    name: input.name === undefined ? state.name : parseName(input.name, 'name'),
  };

  if (input.colors !== undefined) {
    if (!Array.isArray(input.colors) || !input.colors.length || input.colors.length > MAX_COLORS) {
      throw new PaletteInputError(`colors must be a list of 1 to ${MAX_COLORS} colors.`);
    }

    const colors = input.colors.map((rawColor: unknown, index) => {
      const label = `colors[${index}].`;
      const { id: rawId, ...color } = assertObject(
        rawColor,
        ['id', ...WEBMCP_COLOR_FIELDS],
        `colors[${index}]`,
      );
      const fields = parseColorFields(color, label);
      const existing =
        rawId === undefined
          ? undefined
          : state.colors.find(({ id }) => id === parseColorId(state, rawId, label));

      if (!existing && !fields.value) {
        throw new PaletteInputError(`${label}value is required for a new color.`);
      }

      const entry = mergeColorFields(
        existing ?? {
          id: uuid(),
          name: '',
          value: fields.value as OklchString,
        },
        fields,
      );

      if (existing) {
        assertLockAllows(existing, entry);
      }

      if (requested.colors.has(entry.id)) {
        throw new PaletteInputError(`${label}id is repeated.`);
      }

      requested.colors.set(entry.id, fields.overrides ?? {});

      return entry;
    });

    for (const color of state.colors) {
      if (!requested.colors.has(color.id)) {
        assertRemovable(color);
      }
    }

    // Named last, once every name in the list is known.
    for (const [index, color] of colors.entries()) {
      color.name ||= getFreeColorName(index, colors.map(entry => entry.name).filter(Boolean));
    }

    for (const [index, color] of colors.entries()) {
      const previous = state.colors.find(({ id }) => id === color.id);

      assertNameIsFree(color, colors, previous?.name, `colors[${index}].`);
    }

    next = { ...next, colors };
  }

  if (input.preset !== undefined) {
    const preset: PresetKey = assertChoice(
      input.preset,
      objectKeys(DESIGN_SYSTEM_PRESETS),
      'preset',
    );

    next = updateGlobalOptions(next, DESIGN_SYSTEM_PRESETS[preset]);
  }

  if (input.options !== undefined) {
    requested.global = parseOptions(input.options, WEBMCP_OPTION_KEYS, 'options');
    next = withGlobalOptions(next, requested.global);
  }

  return validatePalette(next, state.drafts, requested);
}

/** The palette as agents see it. Steps are the bulk of it, so edits answer without them. */
export function describePalette(state: GeneratorState, withSteps: boolean) {
  const { colors, globalOptions, name } = state;
  const { saturation, saturationOverride, ...options } = globalOptions;

  return {
    colors: colors.map(color => ({
      ...describeColor(color),
      ...(withSteps && { steps: describeSteps(color, globalOptions) }),
    })),
    name,
    options: {
      ...options,
      lock: options.lock ?? null,
      saturation: saturationOverride ? saturation : null,
      variant: options.variant ?? null,
    },
    preset: getActivePreset(globalOptions),
  };
}

/** Identity of a color's content, to tell whether it changed since an agent last read it. */
export function getColorSignature({ group, isLocked, name, overrides, value }: ColorEntry): string {
  return JSON.stringify([
    name,
    value,
    group,
    !!isLocked,
    Object.entries(overrides ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  ]);
}

export function parseColorId(state: GeneratorState, id: unknown, label = ''): string {
  const color = state.colors.find(entry => entry.id === id);

  if (!color) {
    throw new PaletteInputError(
      `${label}id doesn't match a color in the palette. Call get_palette for the current ids.`,
    );
  }

  return color.id;
}
