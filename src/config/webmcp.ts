import { objectKeys } from '@gilbarbara/helpers';

import { COLOR_GROUPS, MAX_COLORS } from '~/config/globals';
import { DESIGN_SYSTEM_PRESETS } from '~/config/presets';
import {
  CHROMA_CURVE_MAX,
  CHROMA_PEAK_MAX,
  CHROMA_PEAK_MIN,
  HUE_SHIFT_LIMIT,
  LIGHTNESS_CURVE_MAX,
  LIGHTNESS_CURVE_MIN,
  LIGHTNESS_RANGE_MAX,
  LIGHTNESS_RANGE_MIN,
  SATURATION_MAX,
  SATURATION_MIN,
  SCALE_MODES,
  SCALE_VARIANTS,
  STEPS_MAX,
  STEPS_MIN,
} from '~/config/scale';
import { colorFormats, formatTypes } from '~/utils/export';

type JsonSchema = Record<string, unknown>;

export interface WebMcpToolDefinition {
  description: string;
  inputSchema: JsonSchema;
  name: string;
  outputSchema: JsonSchema;
  readOnly: boolean;
}

/** What each option accepts, in words. Used in the schemas and in the errors agents get back. */
export const WEBMCP_OPTION_RULES = {
  chromaCurve: `a number from 0 to ${CHROMA_CURVE_MAX}, { low, high } in the same range, or { amount, peak } with amount 0 to ${CHROMA_CURVE_MAX} and peak ${CHROMA_PEAK_MIN} to ${CHROMA_PEAK_MAX}`,
  hueShift: `a number from -${HUE_SHIFT_LIMIT} to ${HUE_SHIFT_LIMIT} (degrees), or { low, high } in the same range`,
  lightnessCurve: `a number from ${LIGHTNESS_CURVE_MIN} to ${LIGHTNESS_CURVE_MAX}, or { low, high } in the same range`,
  lock: 'one of the step keys of the scale, such as 500',
  maxLightness: `a number from ${LIGHTNESS_RANGE_MIN} to ${LIGHTNESS_RANGE_MAX}, above minLightness`,
  minLightness: `a number from ${LIGHTNESS_RANGE_MIN} to ${LIGHTNESS_RANGE_MAX}, below maxLightness`,
  mode: `one of ${SCALE_MODES.join(', ')}`,
  saturation: `a number from ${SATURATION_MIN} to ${SATURATION_MAX}`,
  steps: `a whole number from ${STEPS_MIN} to ${STEPS_MAX}`,
  variant: `one of ${SCALE_VARIANTS.join(', ')}`,
} as const;

export type WebMcpOptionKey = keyof typeof WEBMCP_OPTION_RULES;

export const WEBMCP_COLOR_FIELDS = ['group', 'locked', 'name', 'overrides', 'value'];
export const WEBMCP_CURVE_KEYS: string[] = ['chromaCurve', 'hueShift', 'lightnessCurve'];
export const WEBMCP_OPTION_KEYS = objectKeys(WEBMCP_OPTION_RULES);
export const WEBMCP_PALETTE_FIELDS = ['colors', 'name', 'options', 'preset'];
export const WEBMCP_STALE_MESSAGE =
  'changed since you last read it. Call get_palette and try again.';

// The options the per-color panel can edit. The URL can also carry steps, mode and variant per
// color, but the user would have no control to change them back.
export const WEBMCP_OVERRIDE_KEYS = [
  'chromaCurve',
  'hueShift',
  'lightnessCurve',
  'lock',
  'maxLightness',
  'minLightness',
] as const satisfies readonly WebMcpOptionKey[];

const nullable = (schema: JsonSchema): JsonSchema => ({ anyOf: [schema, { type: 'null' }] });

const curve = (minimum: number, maximum: number, ...shapes: JsonSchema[]): JsonSchema => {
  const value = { maximum, minimum, type: 'number' };

  return {
    anyOf: [
      value,
      {
        additionalProperties: false,
        properties: { high: value, low: value },
        required: ['low', 'high'],
        type: 'object',
      },
      ...shapes,
      { type: 'null' },
    ],
  };
};

const lightness = nullable({
  maximum: LIGHTNESS_RANGE_MAX,
  minimum: LIGHTNESS_RANGE_MIN,
  type: 'number',
});

const OPTION_SCHEMAS: Record<WebMcpOptionKey, JsonSchema> = {
  chromaCurve: curve(0, CHROMA_CURVE_MAX, {
    additionalProperties: false,
    properties: {
      amount: { maximum: CHROMA_CURVE_MAX, minimum: 0, type: 'number' },
      peak: { maximum: CHROMA_PEAK_MAX, minimum: CHROMA_PEAK_MIN, type: 'number' },
    },
    required: ['amount'],
    type: 'object',
  }),
  hueShift: curve(-HUE_SHIFT_LIMIT, HUE_SHIFT_LIMIT),
  lightnessCurve: curve(LIGHTNESS_CURVE_MIN, LIGHTNESS_CURVE_MAX),
  lock: {
    ...nullable({ type: 'integer' }),
    description: 'Step key that keeps the exact input color, such as 500.',
  },
  maxLightness: lightness,
  minLightness: lightness,
  mode: nullable({ enum: SCALE_MODES }),
  saturation: {
    ...nullable({ maximum: SATURATION_MAX, minimum: SATURATION_MIN, type: 'number' }),
    description: 'Forces one saturation on every color. null lets each color keep its own.',
  },
  steps: nullable({ maximum: STEPS_MAX, minimum: STEPS_MIN, type: 'integer' }),
  variant: nullable({ enum: SCALE_VARIANTS }),
};

const optionProperties = (keys: readonly WebMcpOptionKey[]): JsonSchema =>
  Object.fromEntries(keys.map(key => [key, OPTION_SCHEMAS[key]]));

const COLOR_PROPERTIES = {
  group: nullable({ enum: objectKeys(COLOR_GROUPS) }),
  locked: {
    description:
      "A locked color's value and overrides can't be edited, and it can't be removed. Send false to unlock it.",
    type: 'boolean',
  },
  name: {
    description:
      'Must differ from the other colors once exported: "My Red" and "my-red" count as the same.',
    type: 'string',
  },
  overrides: {
    ...nullable({
      additionalProperties: false,
      properties: optionProperties(WEBMCP_OVERRIDE_KEYS),
      type: 'object',
    }),
    description: 'Options for this color only. Omitted keys stay, null clears one or all.',
  },
  value: {
    description: 'hex, a CSS color name, rgb(), hsl(), oklab() or oklch(), without transparency.',
    type: 'string',
  },
};

const objectSchema = (properties: JsonSchema = {}, required: string[] = []): JsonSchema => ({
  additionalProperties: false,
  properties,
  required,
  type: 'object',
});

// Only `ok` is required: the same schema has to match a success and an error.
const outputSchema = (properties: JsonSchema): JsonSchema => ({
  properties: { error: { type: 'string' }, ok: { type: 'boolean' }, ...properties },
  required: ['ok'],
  type: 'object',
});

const PALETTE_OUTPUT_PROPERTIES = {
  colors: { items: { type: 'object' }, type: 'array' },
  name: { type: 'string' },
  options: { type: 'object' },
  preset: { type: ['string', 'null'] },
  url: { type: 'string' },
};

const PALETTE_OUTPUT = outputSchema(PALETTE_OUTPUT_PROPERTIES);
const EDIT_OUTPUT = outputSchema({
  ...PALETTE_OUTPUT_PROPERTIES,
  previousUrl: {
    description: 'The palette as it was before the edit. Open it to undo.',
    type: 'string',
  },
});

const globalOptionProperties = optionProperties(WEBMCP_OPTION_KEYS);

const PALETTE_PROPERTIES = {
  colors: {
    description: 'The colors, in order. Defaults to one random color.',
    items: objectSchema(COLOR_PROPERTIES, ['value']),
    maxItems: MAX_COLORS,
    minItems: 1,
    type: 'array',
  },
  name: { description: 'Palette name.', type: 'string' },
  options: objectSchema(globalOptionProperties),
  preset: {
    description: 'Lightness, chroma and hue curves of a design system. Applied before options.',
    enum: objectKeys(DESIGN_SYSTEM_PRESETS),
  },
};

export const WEBMCP_TOOLS = {
  add_color: {
    description: `Add one color to the end of the palette (up to ${MAX_COLORS}).`,
    inputSchema: objectSchema(COLOR_PROPERTIES, ['value']),
    name: 'add_color',
    outputSchema: EDIT_OUTPUT,
    readOnly: false,
  },
  create_palette: {
    description:
      'Start a new palette. Anything you omit gets its default, nothing carries over from the current palette, and a saved palette is left untouched. To undo it, open the previousUrl it returns.',
    inputSchema: objectSchema(PALETTE_PROPERTIES),
    name: 'create_palette',
    outputSchema: EDIT_OUTPUT,
    readOnly: false,
  },
  export_palette: {
    description:
      'Get the generated scales of the whole palette as code, ready to paste into a project.',
    inputSchema: objectSchema(
      {
        colorFormat: {
          description:
            'Defaults to oklch, or hex for svg. svg only takes hex; rgb-channels only works with css and scss.',
          enum: colorFormats,
        },
        format: { enum: formatTypes },
      },
      ['format'],
    ),
    name: 'export_palette',
    outputSchema: outputSchema({ code: { type: 'string' } }),
    readOnly: true,
  },
  get_palette: {
    description:
      'Read the current palette: name, share URL, options, and each color with its id, value, group, overrides, locked state and generated scale. Each step has its OKLCH and hex value and its APCA contrast on white and black. Call it before editing existing colors.',
    inputSchema: objectSchema(),
    name: 'get_palette',
    outputSchema: PALETTE_OUTPUT,
    readOnly: true,
  },
  remove_color: {
    description: 'Remove one color. The last color and locked ones cannot be removed.',
    inputSchema: objectSchema({ id: { type: 'string' } }, ['id']),
    name: 'remove_color',
    outputSchema: EDIT_OUTPUT,
    readOnly: false,
  },
  update_color: {
    description:
      'Edit one color. Omitted fields stay as they are; null clears one. To change the value or overrides of a locked color, send locked: false too.',
    inputSchema: objectSchema({ id: { type: 'string' }, ...COLOR_PROPERTIES }, ['id']),
    name: 'update_color',
    outputSchema: EDIT_OUTPUT,
    readOnly: false,
  },
  update_options: {
    description:
      'Edit the options shared by every color. Omitted options stay as they are; null resets one to its default.',
    inputSchema: objectSchema(globalOptionProperties),
    name: 'update_options',
    outputSchema: EDIT_OUTPUT,
    readOnly: false,
  },
  update_palette: {
    description:
      'Change several parts of the current palette in one step. Omitted fields stay as they are. For a new palette, use create_palette. To undo it, open the previousUrl it returns.',
    inputSchema: objectSchema({
      ...PALETTE_PROPERTIES,
      colors: {
        ...PALETTE_PROPERTIES.colors,
        description:
          'The full list of colors, in order: any color left out is removed, which a locked one refuses. Include an id to keep a color and the fields you omit; without an id it is a new color and needs a value.',
        items: objectSchema({ id: { type: 'string' }, ...COLOR_PROPERTIES }),
      },
    }),
    name: 'update_palette',
    outputSchema: EDIT_OUTPUT,
    readOnly: false,
  },
} as const satisfies Record<string, WebMcpToolDefinition>;

export type WebMcpToolName = keyof typeof WEBMCP_TOOLS;
