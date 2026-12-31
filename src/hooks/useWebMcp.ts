import { useEffect } from 'react';
import { objectKeys } from '@gilbarbara/helpers';
import * as Sentry from '@sentry/nextjs';

import { WEBMCP_STALE_MESSAGE, WEBMCP_TOOLS, type WebMcpToolName } from '~/config/webmcp';
import { useGeneratorStoreApi } from '~/hooks/useGeneratorStore';
import { useAppStore } from '~/stores/appStore';
import type { GeneratorStoreApi } from '~/stores/generatorStore';
import { trackEvent } from '~/utils/analytics';
import {
  assertRemovable,
  buildAddColor,
  buildCreatePalette,
  buildExport,
  buildUpdateColor,
  buildUpdateOptions,
  buildUpdatePalette,
  describePalette,
  getColorSignature,
  PaletteInputError,
  parseColorId,
} from '~/utils/palette-tools';
import { decoratePaletteUrl, getPaletteIdFromUrl, serializePaletteToUrl } from '~/utils/url';
import { registerWebMcpTools } from '~/utils/webmcp';

import type { ColorEntry } from '~/types';

type Handler = (input: unknown) => object;

function createHandlers(storeApi: GeneratorStoreApi): Record<WebMcpToolName, Handler> {
  // The colors as the agent last saw them, by id. useUrlSync hands ids out by position, so after
  // Back or Forward the same id can name a different color: an id alone can't be trusted.
  let seen: Map<string, string> | null = null;

  const isFresh = (color: ColorEntry) => seen?.get(color.id) === getColorSignature(color);

  const getUrl = () => `${window.location.origin}${serializePaletteToUrl(storeApi.getState())}`;

  // Chrome's Back button skips a palette the user never interacted with, so an agent needs its own
  // way back. Keeps the saved id, unlike the share URL: undoing has to re-attach the record.
  const getPreviousUrl = () => decoratePaletteUrl(getUrl(), { id: getSavedId() });

  /** Run an edit and answer with the palette it left, plus the way back. */
  const edit =
    (apply: (input: unknown) => void): Handler =>
    input => {
      const previousUrl = getPreviousUrl();

      apply(input);

      return { ...respond(), previousUrl };
    };

  const respond = (withSteps = false) => {
    const state = storeApi.getState();

    seen = new Map(state.colors.map(color => [color.id, getColorSignature(color)]));

    return { ...describePalette(state, withSteps), url: getUrl() };
  };

  const assertFreshColor = (id: unknown) => {
    const { colors } = storeApi.getState();
    const colorId = parseColorId(storeApi.getState(), id);

    if (!colors.some(color => color.id === colorId && isFresh(color))) {
      throw new PaletteInputError(`This color ${WEBMCP_STALE_MESSAGE}`);
    }

    return colorId;
  };

  // A full list removes what it leaves out, and its order is the palette's, so what the user
  // added, edited or moved meanwhile would be lost without a word. Without ids, an agent that never read the palette means to replace it.
  const assertFreshPalette = (entries: unknown) => {
    const { colors } = storeApi.getState();
    const seenIds = [...(seen?.keys() ?? [])];
    const isUnchanged =
      seenIds.length === colors.length &&
      colors.every((color, index) => color.id === seenIds[index] && isFresh(color));

    if (seen && !isUnchanged) {
      throw new PaletteInputError(`The palette ${WEBMCP_STALE_MESSAGE}`);
    }

    if (!seen && Array.isArray(entries) && entries.some(entry => entry?.id !== undefined)) {
      throw new PaletteInputError('Call get_palette before using color ids.');
    }
  };

  return {
    add_color: edit(input => {
      const { id, state } = buildAddColor(storeApi.getState(), input);
      const { requestColorScroll, resetGroupFilter } = useAppStore.getState();

      storeApi.getState().applyPalette(state, id);
      // A new color can be outside the active filter, which would hide it from the palette view.
      resetGroupFilter();
      requestColorScroll(id);
    }),
    create_palette: edit(input => {
      const next = buildCreatePalette(input);

      const { clearPalette, setSessionPalettePath } = useAppStore.getState();

      // Detach from the saved record, like the New Palette button, so Save makes a new one instead
      // of overwriting it.
      clearPalette();
      storeApi.getState().applyPalette(next);

      // useUrlSync writes nothing for an identical palette, and keeps an id it finds in the URL.
      const url = serializePaletteToUrl(storeApi.getState());

      if (getSavedId()) {
        window.history.replaceState(null, '', url);
      }

      setSessionPalettePath(url);
    }),
    export_palette: input => ({ code: buildExport(storeApi.getState(), input, getUrl()) }),
    get_palette: () => respond(true),
    remove_color: edit(input => {
      const id = assertFreshColor((input as { id?: unknown } | null)?.id);

      const { colors } = storeApi.getState();

      if (colors.length === 1) {
        throw new PaletteInputError("The last color can't be removed.");
      }

      assertRemovable(colors.find(color => color.id === id)!);

      storeApi.getState().removeColor(id);
    }),
    update_color: edit(input => {
      const state = buildUpdateColor(storeApi.getState(), input);

      assertFreshColor((input as { id: unknown }).id);
      storeApi.getState().applyPalette(state);
    }),
    update_options: edit(input => {
      storeApi.getState().applyPalette(buildUpdateOptions(storeApi.getState(), input));
    }),
    update_palette: edit(input => {
      const current = storeApi.getState();
      const { colors, name, options, preset } = (input ?? {}) as Record<string, unknown>;

      if (colors !== undefined) {
        assertFreshPalette(colors);
      }

      // usePaletteIdSync restores the record's name on the next color edit, so a rename here
      // would report success and then revert.
      if (name !== undefined && getSavedId()) {
        throw new PaletteInputError(
          "A saved palette can't be renamed here. Leave out name, or use create_palette for a new one.",
        );
      }

      const next = buildUpdatePalette(current, input);

      if (colors === undefined && options === undefined && preset === undefined) {
        // Metadata only: setName keeps it out of the back-button history.
        current.setName(next.name ?? '');

        return;
      }

      const previousIds = new Set(current.colors.map(color => color.id));

      current.applyPalette(next);

      if (next.colors.some(color => !previousIds.has(color.id))) {
        useAppStore.getState().resetGroupFilter();
      }
    }),
  };
}

/** The saved palette's id. The store has none while usePaletteIdSync is still looking it up. */
function getSavedId(): string | null {
  return useAppStore.getState().paletteId ?? getPaletteIdFromUrl(window.location.search);
}

/**
 * Offers the palette to AI agents as WebMCP tools. Call once in Generator.
 *
 * Errors are returned, not thrown: Chrome drops the message of a tool that throws, so the agent
 * would only learn that it failed.
 */
export default function useWebMcp() {
  const storeApi = useGeneratorStoreApi();

  useEffect(() => {
    const controller = new AbortController();
    const handlers = createHandlers(storeApi);

    registerWebMcpTools(
      objectKeys(WEBMCP_TOOLS).map(name => ({
        ...WEBMCP_TOOLS[name],
        execute: async input => {
          try {
            const result = handlers[name](input);

            trackEvent('webmcp:call', { action: name });

            return { ok: true, ...result };
          } catch (error_) {
            if (error_ instanceof PaletteInputError) {
              return { error: error_.message, ok: false };
            }

            Sentry.captureException(error_, { tags: { source: 'webmcp', call: name } });

            return { error: 'Something went wrong in the app.', ok: false };
          }
        },
      })),
      controller.signal,
    );

    return () => controller.abort();
  }, [storeApi]);
}
