import { objectEntries, removeAccents } from '@gilbarbara/helpers';
import { convertCSS, parseCSS } from 'colorizr';

import { formatOklch } from '~/utils/color';

import type {
  ExportColorFormat,
  ExportFormatType,
  ExportOptions,
  ScaleExportData,
  ScaleSteps,
} from '~/types';

/** Escape a string for safe inclusion in SVG/XML text content (&lt;title&gt;, &lt;text&gt;). */
function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Generate CSS format for palette (multiple scales).
 */
function generatePaletteCSS(palette: ScaleExportData[], colorFormat: ExportColorFormat): string {
  return palette
    .map(
      ({ name, steps }) =>
        `/* ${sanitizeComment(name)} */\n${generateCSS(name, steps, colorFormat)}`,
    )
    .join('\n\n');
}

/**
 * Generate SCSS format for palette (multiple scales).
 */
function generatePaletteSCSS(palette: ScaleExportData[], colorFormat: ExportColorFormat): string {
  return palette
    .map(
      ({ name, steps }) =>
        `/* ${sanitizeComment(name)} */\n${generateSCSS(name, steps, colorFormat)}`,
    )
    .join('\n\n');
}

/**
 * Generate SVG format for palette (multiple scales).
 * Creates stacked rows with visible text labels, one per color.
 */
function generatePaletteSVG(palette: ScaleExportData[]): string {
  const rectWidth = 100;
  const rectHeight = 100;
  const textHeight = 20;
  const rowSpacing = 10;
  const rowHeight = textHeight + rectHeight + rowSpacing;
  const maxSteps = Math.max(...palette.map(({ steps }) => Object.keys(steps).length));
  const totalWidth = maxSteps * rectWidth;
  const totalHeight = palette.length * rowHeight - rowSpacing;

  const rows = palette
    .map(({ name, steps }, rowIndex) => {
      const rowY = rowIndex * rowHeight;
      const textY = rowY + 14; // baseline offset for text
      const rectsY = rowY + textHeight;

      const stepEntries = objectEntries(steps);
      const rects = stepEntries
        .map(([, color], colIndex) => {
          const hexColor = convertCSS(color, 'hex');

          return `  <rect width="${rectWidth}" height="${rectHeight}" fill="${hexColor}" x="${colIndex * rectWidth}" y="${rectsY}"/>`;
        })
        .join('\n');

      return `  <text x="0" y="${textY}" font-family="system-ui, sans-serif" font-size="14" fill="#333">${escapeXml(name)}</text>\n${rects}`;
    })
    .join('\n');

  return `<svg width="${totalWidth}" height="${totalHeight}" viewBox="0 0 ${totalWidth} ${totalHeight}">\n${rows}\n</svg>`;
}

/**
 * Generate Tailwind 3 format for palette (multiple scales).
 */
function generatePaletteTailwind3(
  palette: ScaleExportData[],
  colorFormat: ExportColorFormat,
): string {
  return palette
    .map(
      ({ name, steps }) =>
        `// ${sanitizeComment(name)}\n${generateTailwind3(name, steps, colorFormat)}`,
    )
    .join('\n\n');
}

/**
 * Generate Tailwind 4 format for palette (multiple scales).
 */
function generatePaletteTailwind4(
  palette: ScaleExportData[],
  colorFormat: ExportColorFormat,
): string {
  return palette
    .map(
      ({ name, steps }) =>
        `/* ${sanitizeComment(name)} */\n${generateTailwind4(name, steps, colorFormat)}`,
    )
    .join('\n\n');
}

/**
 * Sanitize a name for use inside a CSS/SCSS/JS comment header. CSS block
 * comments cannot nest or be escaped, so split the close-comment token (star
 * then slash) with a space, and collapse newlines to keep the header on one
 * line (which also prevents a name from escaping a `//` line comment).
 */
function sanitizeComment(value: string): string {
  return value.replace(/[\r\n\u2028\u2029]+/g, ' ').replace(/\*\//g, '* /');
}

/**
 * Sanitize text for an XML comment, which may not contain `--` or end in `-`.
 * Percent-encoding keeps an embedded URL resolving to the same target. The last hyphen of a run
 * stays: in a palette URL it separates the color name from its value.
 */
function sanitizeXmlComment(value: string): string {
  return value.replace(/[\r\n\u2028\u2029]+/g, ' ').replace(/-(?=-|$)/g, '%2D');
}

/**
 * Append a one-line footer comment in the target syntax. The SVG comment goes
 * inside the root element so importers that parse only the root still keep it.
 */
function withFooter(code: string, footer: string, syntax: 'css' | 'js' | 'svg'): string {
  if (!footer) {
    return code;
  }

  switch (syntax) {
    case 'css': {
      return `${code}\n\n/* ${sanitizeComment(footer)} */`;
    }
    case 'js': {
      return `${code}\n\n// ${sanitizeComment(footer)}`;
    }
    default: {
      return code.replace(/<\/svg>$/, `  <!-- ${sanitizeXmlComment(footer)} -->\n</svg>`);
    }
  }
}

/**
 * Convert a color string to the target format.
 * Uses colorizr's convertCSS() directly to preserve wide gamut colors in OKLCH.
 * Colors are only clamped to sRGB when converting to hex/hsl/rgb formats.
 */
export function formatColorValue(color: string, format: ExportColorFormat): string {
  switch (format) {
    case 'oklch': {
      return formatOklch(color);
    }
    case 'hsl': {
      return convertCSS(color, 'hsl');
    }
    case 'rgb': {
      return convertCSS(color, 'rgb');
    }
    case 'rgb-channels': {
      const rgb = parseCSS(convertCSS(color, 'rgb'));

      if (typeof rgb === 'object' && 'r' in rgb) {
        return `${rgb.r} ${rgb.g} ${rgb.b}`;
      }

      return color;
    }
    case 'hex': {
      return convertCSS(color, 'hex');
    }
    default: {
      return color;
    }
  }
}

/**
 * Generate CSS format (CSS custom properties).
 */
export function generateCSS(
  name: string,
  steps: ScaleSteps,
  colorFormat: ExportColorFormat,
): string {
  const normalizedName = normalizeColorName(name);
  const lines = objectEntries(steps).map(
    ([step, color]) =>
      `--color-${normalizedName}-${step}: ${formatColorValue(color, colorFormat)};`,
  );

  return lines.join('\n');
}

/**
 * Main entry point for generating export code.
 */
export function generateExport(name: string, steps: ScaleSteps, options: ExportOptions): string {
  const { colorFormat, formatType } = options;

  switch (formatType) {
    case 'tailwind3': {
      return generateTailwind3(name, steps, colorFormat);
    }
    case 'tailwind4': {
      return generateTailwind4(name, steps, colorFormat);
    }
    case 'css': {
      return generateCSS(name, steps, colorFormat);
    }
    case 'scss': {
      return generateSCSS(name, steps, colorFormat);
    }
    case 'svg': {
      return generateSVG(name, steps);
    }
    default: {
      return '';
    }
  }
}

/**
 * Main entry point for generating palette export code (multiple scales).
 */
export function generatePaletteExport(palette: ScaleExportData[], options: ExportOptions): string {
  const { colorFormat, formatType, sourceUrl } = options;
  const footer = sourceUrl ? `Edit this palette: ${sourceUrl}` : '';

  switch (formatType) {
    case 'tailwind3': {
      return withFooter(generatePaletteTailwind3(palette, colorFormat), footer, 'js');
    }
    case 'tailwind4': {
      return withFooter(generatePaletteTailwind4(palette, colorFormat), footer, 'css');
    }
    case 'css': {
      return withFooter(generatePaletteCSS(palette, colorFormat), footer, 'css');
    }
    case 'scss': {
      return withFooter(generatePaletteSCSS(palette, colorFormat), footer, 'css');
    }
    case 'svg': {
      return withFooter(generatePaletteSVG(palette), footer, 'svg');
    }
    default: {
      return '';
    }
  }
}

/**
 * Generate SCSS format (SCSS variables).
 */
export function generateSCSS(
  name: string,
  steps: ScaleSteps,
  colorFormat: ExportColorFormat,
): string {
  const normalizedName = normalizeColorName(name);
  const lines = objectEntries(steps).map(
    ([step, color]) => `$color-${normalizedName}-${step}: ${formatColorValue(color, colorFormat)};`,
  );

  return lines.join('\n');
}

/**
 * Generate SVG format for Figma import.
 * Creates colored rectangles for each step.
 */
export function generateSVG(name: string, steps: ScaleSteps): string {
  const stepEntries = objectEntries(steps);
  const rectWidth = 100;
  const rectHeight = 100;
  const totalWidth = stepEntries.length * rectWidth;

  const rects = stepEntries
    .map(([, color], index) => {
      // SVG needs hex colors, so convert if needed
      const hexColor = convertCSS(color, 'hex');

      return `  <rect width="${rectWidth}" height="${rectHeight}" fill="${hexColor}" x="${index * rectWidth}" y="0"/>`;
    })
    .join('\n');

  return `<svg width="${totalWidth}" height="${rectHeight}" viewBox="0 0 ${totalWidth} ${rectHeight}">\n  <title>${escapeXml(name)}</title>\n${rects}\n</svg>`;
}

/**
 * Generate Tailwind 3 format (JS object).
 */
export function generateTailwind3(
  name: string,
  steps: ScaleSteps,
  colorFormat: ExportColorFormat,
): string {
  const normalizedName = normalizeColorName(name);
  const lines = objectEntries(steps).map(
    ([step, color]) => `  '${step}': '${formatColorValue(color, colorFormat)}',`,
  );

  return `'${normalizedName}': {\n${lines.join('\n')}\n},`;
}

/**
 * Generate Tailwind 4 format. Tailwind 4 theme tokens are `--color-*` CSS
 * custom properties, so the output is identical to the CSS format — the only
 * difference is the user pastes it inside `@theme { … }`.
 */
export function generateTailwind4(
  name: string,
  steps: ScaleSteps,
  colorFormat: ExportColorFormat,
): string {
  return generateCSS(name, steps, colorFormat);
}

/**
 * Get the available color formats for a given format type.
 */
export function getAvailableColorFormats(formatType: ExportFormatType): ExportColorFormat[] {
  if (formatType === 'svg') {
    return ['hex'];
  }

  const formats: ExportColorFormat[] = ['oklch', 'hex', 'hsl', 'rgb'];

  if (formatType === 'css' || formatType === 'scss') {
    formats.push('rgb-channels');
  }

  return formats;
}

/**
 * Normalize a color name for use in CSS variables/SCSS.
 * Lowercases, removes accents (Tailwind ignores utilities with non-ASCII names),
 * collapses whitespace to hyphens, preserves letters and digits of other scripts,
 * strips characters that would break CSS parsing, and collapses runs of hyphens
 * (left by stripped chars) into one. Falls back to 'color' when no usable
 * characters remain.
 */
export function normalizeColorName(name: string): string {
  const cleaned = removeAccents(name)
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]+/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');

  return cleaned || 'color';
}

/**
 * Format type display labels.
 */
export const formatTypeLabels: Record<ExportFormatType, string> = {
  css: 'CSS',
  scss: 'SCSS',
  svg: 'SVG / Figma',
  tailwind3: 'Tailwind 3',
  tailwind4: 'Tailwind 4',
};

/**
 * Color format display labels.
 */
export const colorFormatLabels: Record<ExportColorFormat, string> = {
  hex: 'Hex',
  hsl: 'HSL',
  oklch: 'OKLCH',
  rgb: 'RGB',
  'rgb-channels': 'RGB channels',
};

/**
 * Format types in display order.
 */
export const formatTypes: ExportFormatType[] = ['tailwind4', 'tailwind3', 'css', 'scss', 'svg'];

/**
 * Color formats in display order.
 */
export const colorFormats: ExportColorFormat[] = ['oklch', 'hex', 'hsl', 'rgb', 'rgb-channels'];
