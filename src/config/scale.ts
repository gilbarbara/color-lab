import type { ScaleMode, ScaleVariant } from 'colorizr';

import type { GlobalScaleOptions } from '~/types';

// Chroma Curve
export const CHROMA_CURVE_DEFAULT = 0;
export const CHROMA_CURVE_MAX = 1;
export const CHROMA_CURVE_STEP = 0.01;

export const CHROMA_PEAK_DEFAULT = 0.5;
export const CHROMA_PEAK_MAX = 0.99;
export const CHROMA_PEAK_MIN = 0.01;
export const CHROMA_PEAK_STEP = 0.01;

// Hue Shift
export const HUE_SHIFT_DEFAULT = 0;
export const HUE_SHIFT_LIMIT = 90;
export const HUE_SHIFT_STEP = 1;

// Lightness Curve
export const LIGHTNESS_CURVE_DEFAULT = 1.3;
export const LIGHTNESS_CURVE_MAX = 5;
export const LIGHTNESS_CURVE_MIN = 0.1;
export const LIGHTNESS_CURVE_STEP = 0.01;

// Lightness Range
export const LIGHTNESS_RANGE_MIN = 0;
export const LIGHTNESS_RANGE_MAX = 1;
export const LIGHTNESS_RANGE_MIN_DEFAULT = 0.26;
export const LIGHTNESS_RANGE_MAX_DEFAULT = 0.97;
export const LIGHTNESS_RANGE_STEP = 0.01;

export const MODE_DEFAULT = 'light';

// `satisfies` makes colorizr type drift a compile error.
export const SCALE_MODES = ['light', 'dark', 'reversed'] as const satisfies readonly ScaleMode[];
export const SCALE_VARIANTS = [
  'deep',
  'neutral',
  'pastel',
  'subtle',
  'vibrant',
] as const satisfies readonly ScaleVariant[];

// Saturation
export const SATURATION_MIN = 0;
export const SATURATION_MAX = 100;

// Steps
export const STEPS_DEFAULT = 11;
export const STEPS_MIN = 3;
export const STEPS_MAX = 20;

export const CURVE_OPTION_KEYS = [
  'minLightness',
  'maxLightness',
  'lightnessCurve',
  'chromaCurve',
  'hueShift',
] as const satisfies ReadonlyArray<keyof GlobalScaleOptions>;
export const PALETTE_OPTION_KEYS = [
  'lock',
  'mode',
  'saturation',
  'saturationOverride',
  'steps',
  'variant',
] as const satisfies ReadonlyArray<keyof GlobalScaleOptions>;
