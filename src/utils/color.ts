import { clamp, round } from '@gilbarbara/helpers';
import { getP3MaxChroma, isValidColor, parseCSS, random } from 'colorizr';

import type { OklchString } from '~/types';

interface OklchValues {
  c: number;
  h: number;
  l: number;
}

const L_PRECISION = 2;
const C_PRECISION = 3;
const H_PRECISION = 2;

function toOklchValues(value: string | OklchValues): OklchValues {
  return typeof value === 'string' ? parseCSS(value, 'oklch') : value;
}

/**
 * Clamp an OKLCH value's chroma to the P3 display gamut for its lightness/hue.
 * Chroma beyond getP3MaxChroma is not displayable on a P3 monitor, so we never
 * store it.
 */
export function clampOklchToP3(oklch: OklchValues): OklchValues {
  const maxChroma = getP3MaxChroma({ l: oklch.l, c: 0, h: oklch.h });

  return { ...oklch, c: clamp(oklch.c, 0, maxChroma) };
}

export function formatOklch(value: string | OklchValues): string {
  const { c, h, l } = toOklchValues(value);
  const lightness = `${round(l * 100, L_PRECISION)}%`;

  if (c === 0) {
    return `oklch(${lightness} 0 none)`;
  }

  return `oklch(${lightness} ${c.toFixed(C_PRECISION)} ${round(h, H_PRECISION)})`;
}

/**
 * URL-form OKLCH: `L_C_H` (no wrapper, underscore-joined).
 * Shares precision with {@link formatOklch} so canonical and URL forms round-trip cleanly.
 */
export function formatOklchUrl(value: string | OklchValues): string {
  const { c, h, l } = toOklchValues(value);
  const percentage = round(l * 100, L_PRECISION);
  // The parser reads anything up to 1 as the legacy 0-1 form, so 0.8% has to be written as 0.008.
  const lightness = percentage <= 1 ? round(percentage / 100, L_PRECISION + 2) : percentage;

  return `${lightness}_${round(c, C_PRECISION)}_${round(h, H_PRECISION)}`;
}

/**
 * Rotate an OKLCH color's hue by `deltaDeg`, rescaling chroma to preserve the
 * input's fraction of the P3 max chroma at the new hue.
 */
export function generateOklchColor(value: OklchString, deltaDeg: number): OklchString {
  const { c, h, l } = parseCSS(value, 'oklch');

  const maxInput = getP3MaxChroma({ l, c: 0, h });
  const chromaFraction = maxInput === 0 ? 0 : c / maxInput;
  const nextHue = (((h + deltaDeg) % 360) + 360) % 360;
  const nextChroma = getP3MaxChroma({ l, c: 0, h: nextHue }) * chromaFraction;

  return formatOklch({ c: nextChroma, h: nextHue, l }) as OklchString;
}

/**
 * Convert OKLCH chroma to a 0-100 percentage based on max chroma.
 * This provides a consistent "saturation" value that reaches 100
 * when chroma is at its maximum for the given lightness/hue.
 */
export function getChromaAsPercentage(color: OklchString): number {
  const { c, h, l } = parseCSS(color, 'oklch');

  const maxChroma = getP3MaxChroma({ l, c: 0, h });

  if (c === 0 || maxChroma === 0) {
    return 0;
  }

  return clamp(round((c / maxChroma) * 100, 1), 0, 100);
}

export function getRandomColor(saturation?: number): OklchString {
  return random({
    format: 'oklch',
    minLightness: 50,
    maxLightness: 70,
    minSaturation: saturation ?? 50,
    maxSaturation: saturation,
  }) as OklchString;
}

/**
 * Range guard for raw OKLCH values (L expressed as 0..1).
 * Hue is intentionally unconstrained — CSS spec normalizes mod-360.
 */
export function isInRangeOklch({ c, l }: OklchValues): boolean {
  return Number.isFinite(l) && l >= 0 && l <= 1 && Number.isFinite(c) && c >= 0;
}

/**
 * Rotate an OKLCH color's hue by `deltaDeg`, staying in OKLCH space.
 */
export function rotateOklchHue(value: OklchString, deltaDeg: number): OklchString {
  const { c, h, l } = parseCSS(value, 'oklch');
  const nextHue = (((h + deltaDeg) % 360) + 360) % 360;

  return formatOklch({ c, h: nextHue, l }) as OklchString;
}

/**
 * The only mint site for `OklchString`. Rejects invalid syntax and out-of-range
 * values with isValidColor (parseCSS would silently clamp them), then clamps
 * chroma into the P3 display gamut so no branded value is out of gamut.
 * Normalises via formatOklch so every branded value is in canonical oklch form.
 */
export function toOklch(value: string): OklchString {
  if (!isValidColor(value)) {
    throw new Error(`toOklch: invalid or out-of-range color: ${value}`);
  }

  return formatOklch(clampOklchToP3(parseCSS(value, 'oklch'))) as OklchString;
}
