import { objectKeys, uuid } from '@gilbarbara/helpers';
import { getScaleStepKeys } from 'colorizr';

import {
  COLOR_GROUPS,
  DEFAULT_COLOR_NAMES,
  DEFAULT_PALETTE_NAME,
  MAX_COLORS,
} from '~/config/globals';
import { DESIGN_SYSTEM_PRESETS, type PresetKey } from '~/config/presets';
import {
  CHROMA_CURVE_DEFAULT,
  CURVE_OPTION_KEYS,
  HUE_SHIFT_DEFAULT,
  LIGHTNESS_CURVE_DEFAULT,
  LIGHTNESS_RANGE_MAX_DEFAULT,
  LIGHTNESS_RANGE_MIN_DEFAULT,
  MODE_DEFAULT,
  STEPS_DEFAULT,
} from '~/config/scale';
import { formatOklchUrl, getChromaAsPercentage, getRandomColor } from '~/utils/color';
import { normalizeColorName } from '~/utils/export';
import { isSameOptionValue, isStructurallyEqualOption } from '~/utils/scale-options';

import type {
  ColorDraft,
  ColorEntry,
  ColorGroup,
  ColorOverrides,
  DefaultScaleOptions,
  EffectiveScaleOptions,
  GeneratorState,
  GlobalScaleOptions,
  OklchString,
} from '~/types';

/**
 * Add a new color to the palette
 * Returns unchanged state if at MAX_COLORS
 */
export function addColor(state: GeneratorState, value: OklchString, name?: string): GeneratorState {
  if (state.colors.length >= MAX_COLORS) {
    return state;
  }

  const colorName =
    name ??
    getFreeColorName(
      state.colors.length,
      state.colors.map(color => color.name),
    );
  const newColor: ColorEntry = { id: uuid(), name: colorName, value };

  return {
    ...state,
    colors: [...state.colors, newColor],
  };
}

/**
 * Insert a new color right after an existing one.
 * Returns unchanged state if at MAX_COLORS or if the reference color is missing.
 */
export function addColorAfter(
  state: GeneratorState,
  id: string,
  color: ColorEntry,
): GeneratorState {
  const index = state.colors.findIndex(entry => entry.id === id);

  if (index === -1 || state.colors.length >= MAX_COLORS) {
    return state;
  }

  return {
    ...state,
    colors: [...state.colors.slice(0, index + 1), color, ...state.colors.slice(index + 1)],
  };
}

/**
 * Clear all overrides for a specific color
 */
export function clearColorOverrides(state: GeneratorState, id: string): GeneratorState {
  return updateColor(state, id, { overrides: undefined });
}

/**
 * Create a fresh palette with optional initial color
 */
export function createPalette(initialColor?: OklchString): GeneratorState {
  const color = initialColor ?? getRandomColor();

  return {
    colors: [{ id: uuid(), name: 'Primary', value: color }],
    globalOptions: getDefaultGlobalOptions(color),
    name: DEFAULT_PALETTE_NAME,
  };
}

/**
 * Filter colors to the selected groups. An empty selection means "All" — no filter,
 * every color returned. Otherwise keep only colors whose group is in the selection;
 * ungrouped colors are excluded. Preserves input order (a lens, not a reorder).
 */
export function filterColorsByGroups(colors: ColorEntry[], groups: ColorGroup[]): ColorEntry[] {
  if (groups.length === 0) {
    return colors;
  }

  const selected = new Set(groups);

  return colors.filter(color => color.group !== undefined && selected.has(color.group));
}

/**
 * The color whose exported variables `name` would override, leaving out the color being named.
 */
export function findNameConflict(
  name: string,
  colors: ColorEntry[],
  id?: string,
): ColorEntry | undefined {
  const normalized = normalizeColorName(name);

  return colors.find(color => color.id !== id && normalizeColorName(color.name) === normalized);
}

/**
 * The design-system preset whose curve config the palette currently matches, or null.
 * Derived, not stored: editing any curve key drops the match (the URL/options stay the
 * single source of truth). Presets only define CURVE_OPTION_KEYS.
 */
export function getActivePreset(globalOptions: GlobalScaleOptions): PresetKey | null {
  return (
    (objectKeys(DESIGN_SYSTEM_PRESETS) as PresetKey[]).find(name =>
      CURVE_OPTION_KEYS.every(key =>
        isSameOptionValue(key, globalOptions[key], DESIGN_SYSTEM_PRESETS[name][key]),
      ),
    ) ?? null
  );
}

/**
 * First free "<name> Copy" name. Exports derive variable names from the color name, so a
 * repeated one would make a scale override another. Compared as exported, for the same reason.
 */
export function getCopyName(name: string, colors: ColorEntry[]): string {
  const names = new Set(colors.map(color => normalizeColorName(color.name)));
  const base = `${name} Copy`;
  let candidate = base;
  let count = 1;

  while (names.has(normalizeColorName(candidate))) {
    count += 1;
    candidate = `${base} ${count}`;
  }

  return candidate;
}

/**
 * Get default color name for a given index
 */
export function getDefaultColorName(index: number): string {
  return DEFAULT_COLOR_NAMES[index] ?? `Color ${index + 1}`;
}

/**
 * Get default global options with saturation computed from the given color.
 */
export function getDefaultGlobalOptions(color: OklchString): DefaultScaleOptions {
  return {
    chromaCurve: CHROMA_CURVE_DEFAULT,
    hueShift: HUE_SHIFT_DEFAULT,
    lightnessCurve: LIGHTNESS_CURVE_DEFAULT,
    lock: undefined,
    maxLightness: LIGHTNESS_RANGE_MAX_DEFAULT,
    minLightness: LIGHTNESS_RANGE_MIN_DEFAULT,
    mode: MODE_DEFAULT,
    saturation: getChromaAsPercentage(color),
    saturationOverride: false,
    steps: STEPS_DEFAULT,
    variant: undefined,
  };
}

/**
 * A draft as a full color entry, for the components that take one. The name is suffixed so
 * accessible names and modal titles don't collide with the original's.
 */
export function getDraftEntry(original: ColorEntry, draft: ColorDraft): ColorEntry {
  return {
    ...draft,
    name: `${original.name} draft`,
    ...(original.group && { group: original.group }),
  };
}

/**
 * Merge global options with per-color overrides.
 * If saturationOverride is false, omit saturation to use color's natural saturation.
 */
export function getEffectiveOptions(
  color: Pick<ColorEntry, 'overrides'>,
  globalOptions: GlobalScaleOptions,
): EffectiveScaleOptions {
  const { saturation, saturationOverride, ...rest } = globalOptions;

  const options: EffectiveScaleOptions = {
    ...rest,
    ...(saturationOverride ? { saturation } : {}),
    ...color.overrides,
  };

  // A preset, or Back, can move the shared range past a color's own bound, and scale() throws when
  // they cross. Fall back to the shared range, as the URL parser does.
  if (options.minLightness >= options.maxLightness) {
    options.minLightness = globalOptions.minLightness;
    options.maxLightness = globalOptions.maxLightness;
  }

  // Changing `steps` can leave a stored lock without a matching step, and scale() throws on it.
  // Fall back to the global lock, as the URL parser does, so a reload renders the same scale.
  const stepKeys = getScaleStepKeys(options.steps);

  options.lock = [color.overrides?.lock, globalOptions.lock].find(
    lock => lock !== undefined && stepKeys.includes(lock),
  );

  return options;
}

/**
 * The default name for a position, or the first default that is free. Exports build variable names
 * from color names, so a repeated one would make a scale override another.
 */
export function getFreeColorName(index: number, names: string[]): string {
  const used = new Set(names.map(normalizeColorName));
  const candidates = [index, ...Array.from({ length: used.size + 1 }, (_, index_) => index_)];

  return getDefaultColorName(
    candidates.find(candidate => !used.has(normalizeColorName(getDefaultColorName(candidate)))) ??
      index,
  );
}

/**
 * Distinct color groups present in the palette, in canonical order (COLOR_GROUPS
 * key order). Empty array = no groups assigned. Ungrouped colors are not listed.
 * The `.length` answers "any groups?", the array "which".
 */
export function getUsedGroups(colors: ColorEntry[]): ColorGroup[] {
  const present = new Set(colors.map(color => color.group));

  return objectKeys(COLOR_GROUPS).filter(group => present.has(group));
}

/**
 * Whether Replace would change anything the palette shows. Options are compared by value, not
 * shape: switching a curve to Split without moving it leaves the scale and the URL as they were.
 */
export function hasDraftChanges(
  original: ColorEntry,
  draft: ColorDraft,
  globalOptions: GlobalScaleOptions,
): boolean {
  if (formatOklchUrl(original.value) !== formatOklchUrl(draft.value)) {
    return true;
  }

  const before = getEffectiveOptions(original, globalOptions);
  const after = getEffectiveOptions(draft, globalOptions);

  return [original.overrides, draft.overrides].some(overrides =>
    objectKeys(overrides ?? {}).some(key => !isSameOptionValue(key, before[key], after[key])),
  );
}

/**
 * Re-attach drafts after the palette was replaced from the URL. Hydration hands ids out by
 * position, so an id can't say which color a draft belongs to: match the original by name and
 * value instead, same position first. A draft whose original is gone or changed is dropped.
 */
export function rekeyDrafts(
  drafts: Record<string, ColorDraft>,
  previousColors: ColorEntry[],
  nextColors: ColorEntry[],
): Record<string, ColorDraft> {
  if (!objectKeys(drafts).length) {
    return drafts;
  }

  const signature = (color: ColorEntry) => `${color.name}/${formatOklchUrl(color.value)}`;
  const next: Record<string, ColorDraft> = {};

  for (const [index, original] of previousColors.entries()) {
    const draft = drafts[original.id];

    if (!draft) {
      continue;
    }

    const target = signature(original);
    const samePosition = nextColors[index];
    const match =
      samePosition && !next[samePosition.id] && signature(samePosition) === target
        ? samePosition
        : nextColors.find(color => !next[color.id] && signature(color) === target);

    if (match) {
      next[match.id] = draft;
    }
  }

  return next;
}

/**
 * Remove a color from the palette by id
 * Returns unchanged state if trying to remove the last color (min 1 required)
 */
export function removeColor(state: GeneratorState, id: string): GeneratorState {
  if (state.colors.length <= 1) {
    return state;
  }

  const colors = state.colors.filter(color => color.id !== id);

  if (colors.length === state.colors.length) {
    return state;
  }

  return {
    ...state,
    colors,
  };
}

/**
 * Reorder the palette to match `orderedIds`. Ids are matched to existing
 * colors; unknown ids are skipped, and any color whose id is absent from
 * `orderedIds` is appended in its original relative order (safety net so a
 * stale caller can never drop a color). Returns the same state reference when
 * the resulting order is identical, so callers — and the URL subscription —
 * treat it as a no-op.
 */
export function reorderColors(state: GeneratorState, orderedIds: string[]): GeneratorState {
  const byId = new Map(state.colors.map(color => [color.id, color]));
  const seen = new Set<string>();
  const ordered: ColorEntry[] = [];

  for (const id of orderedIds) {
    const color = byId.get(id);

    if (color && !seen.has(id)) {
      seen.add(id);
      ordered.push(color);
    }
  }

  for (const color of state.colors) {
    if (!seen.has(color.id)) {
      ordered.push(color);
    }
  }

  const unchanged =
    ordered.length === state.colors.length &&
    ordered.every((color, index) => color === state.colors[index]);

  if (unchanged) {
    return state;
  }

  return {
    ...state,
    colors: ordered,
  };
}

/**
 * Reset only the advanced (curve) options to their seed-derived defaults,
 * leaving palette options (saturation, steps, mode, …) untouched.
 */
export function resetAdvancedOptions(state: GeneratorState): GeneratorState {
  const defaults = getDefaultGlobalOptions(state.colors[0].value);

  return updateGlobalOptions(
    state,
    Object.fromEntries(CURVE_OPTION_KEYS.map(key => [key, defaults[key]])),
  );
}

/**
 * Reset global options only (keeps colors)
 */
export function resetGlobalOptions(state: GeneratorState): GeneratorState {
  return {
    ...state,
    globalOptions: getDefaultGlobalOptions(state.colors[0].value),
  };
}

/**
 * Reset entire palette (new random color, defaults)
 */
export function resetPalette(): GeneratorState {
  return createPalette();
}

/**
 * Set per-color overrides. Strips any key whose value matches the current
 * globalOptions value, so `ColorEntry.overrides` only ever contains genuine
 * differences. Clears overrides entirely when no key remains.
 */
export function setColorOverride(
  state: GeneratorState,
  id: string,
  updates: ColorOverrides,
): GeneratorState {
  const currentColor = state.colors.find(color => color.id === id);

  if (!currentColor) {
    return state;
  }

  const merged: ColorOverrides = { ...currentColor.overrides, ...updates };

  for (const key of objectKeys(merged)) {
    if (isStructurallyEqualOption(merged[key], state.globalOptions[key])) {
      delete merged[key];
    }
  }

  return updateColor(state, id, {
    overrides: objectKeys(merged).length ? merged : undefined,
  });
}

/**
 * Update a color entry by id
 */
export function updateColor(
  state: GeneratorState,
  id: string,
  updates: Partial<Omit<ColorEntry, 'id'>>,
): GeneratorState {
  if (!state.colors.some(color => color.id === id)) {
    return state;
  }

  return {
    ...state,
    colors: state.colors.map(color => (color.id === id ? { ...color, ...updates } : color)),
  };
}

/**
 * Update global options
 */
export function updateGlobalOptions(
  state: GeneratorState,
  updates: Partial<GlobalScaleOptions>,
): GeneratorState {
  return {
    ...state,
    globalOptions: { ...state.globalOptions, ...updates },
  };
}
