import { uuid } from '@gilbarbara/helpers';

import { DRAFTS_STORAGE_KEY } from '~/config/globals';
import { getDraftEntry } from '~/utils/generator';
import {
  canonicalizeUrl,
  parsePaletteFromUrl,
  serializePaletteToUrl,
  stripPaletteIdentity,
} from '~/utils/url';

import type { ColorDraft, GeneratorState } from '~/types';

type Drafts = Record<string, ColorDraft>;

interface StoredDrafts {
  /** [position of the original, draft encoded as a single-color palette URL] */
  drafts: Array<[number, string]>;
  /** The exact palette the positions refer to. */
  palette: string;
}

function getPaletteKey({ colors, globalOptions }: GeneratorState): string {
  // Canonical, because the store can hold options the parser drops (a lock that no longer matches
  // a step). Without it, the palette saved on the way out wouldn't match itself after a reload.
  return stripPaletteIdentity(canonicalizeUrl(serializePaletteToUrl({ colors, globalOptions })));
}

/**
 * Drafts saved for this exact palette, keyed by its current color ids. Anything saved for
 * another palette is ignored, which is what makes persisting palette-relative state safe.
 */
export function loadDrafts(state: GeneratorState): Drafts {
  const drafts: Drafts = {};

  // Storage can be blocked, and its content is user-editable. Losing drafts is acceptable.
  try {
    const raw = sessionStorage.getItem(DRAFTS_STORAGE_KEY);
    const stored = raw ? (JSON.parse(raw) as StoredDrafts) : null;

    if (stored?.palette !== getPaletteKey(state)) {
      return {};
    }

    for (const [index, url] of stored.drafts) {
      const original = state.colors[index];
      const parsed = parsePaletteFromUrl(url)?.state.colors[0];

      if (original && parsed) {
        // The parser derives ids from text and position, so an untouched draft of the first
        // color would come back with its original's id.
        drafts[original.id] = { id: uuid(), overrides: parsed.overrides, value: parsed.value };
      }
    }
  } catch {
    return {};
  }

  return drafts;
}

export function saveDrafts(state: GeneratorState, drafts: Drafts): void {
  const { colors, globalOptions } = state;
  const entries: StoredDrafts['drafts'] = [];

  for (const [index, color] of colors.entries()) {
    const draft = drafts[color.id];

    if (draft) {
      entries.push([
        index,
        serializePaletteToUrl({ colors: [getDraftEntry(color, draft)], globalOptions }),
      ]);
    }
  }

  try {
    if (entries.length) {
      const stored: StoredDrafts = { drafts: entries, palette: getPaletteKey(state) };

      sessionStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(stored));
    } else {
      sessionStorage.removeItem(DRAFTS_STORAGE_KEY);
    }
  } catch {
    // Blocked or full: the drafts just won't survive the reload.
  }
}
