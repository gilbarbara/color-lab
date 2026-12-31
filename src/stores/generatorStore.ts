import { uuid } from '@gilbarbara/helpers';
import { createStore } from 'zustand/vanilla';

import { DEFAULT_PALETTE_NAME } from '~/config/globals';
import {
  addColorAfter,
  addColor as addColorFn,
  clearColorOverrides as clearColorOverridesFn,
  createPalette,
  getCopyName,
  getDraftEntry,
  removeColor as removeColorFn,
  reorderColors as reorderColorsFn,
  resetAdjustments as resetAdjustmentsFn,
  resetGlobalOptions as resetGlobalOptionsFn,
  resetPalette as resetPaletteFn,
  setColorOverride as setColorOverrideFn,
  updateColor as updateColorFn,
  updateGlobalOptions as updateGlobalOptionsFn,
} from '~/utils/generator';

import type { ColorDraft, GeneratorActions, GeneratorState } from '~/types';

interface GeneratorInitialState {
  activeColorId?: string | null;
  colors: GeneratorState['colors'];
  globalOptions: GeneratorState['globalOptions'];
  name?: string;
  previewColorId?: string | null;
}

export type GeneratorStoreApi = ReturnType<typeof createGeneratorStore>;

export interface GeneratorStore extends GeneratorActions, GeneratorState {
  activeColorId: string | null;
  // Transient per-session view state: ids of colors whose scale charts are open.
  // Not part of GeneratorState — not serialized to the URL, resets on reload.
  chartColorIds: Set<string>;
  // Drafts keyed by their original's id. Kept out of `colors` on purpose: that is what keeps
  // them out of the URL, saves, exports, the preview and the MAX_COLORS count.
  drafts: Record<string, ColorDraft>;
  name: string;
  previewColorId: string | null;
}

function buildInitialState(
  input?: GeneratorInitialState,
): Pick<
  GeneratorStore,
  | 'activeColorId'
  | 'chartColorIds'
  | 'colors'
  | 'drafts'
  | 'globalOptions'
  | 'name'
  | 'previewColorId'
> {
  if (input && input.colors.length > 0) {
    const firstId = input.colors[0].id;

    return {
      colors: input.colors,
      globalOptions: input.globalOptions,
      activeColorId: input.activeColorId ?? firstId,
      chartColorIds: new Set(),
      drafts: {},
      name: input.name ?? DEFAULT_PALETTE_NAME,
      previewColorId: input.previewColorId ?? firstId,
    };
  }

  const fallback = createPalette();
  const fallbackId = fallback.colors[0]?.id ?? null;

  return {
    colors: fallback.colors,
    globalOptions: fallback.globalOptions,
    activeColorId: fallbackId,
    chartColorIds: new Set(),
    drafts: {},
    name: fallback.name ?? DEFAULT_PALETTE_NAME,
    previewColorId: fallbackId,
  };
}

/**
 * Run an id-based color edit on whichever list holds the id. A draft edit must leave `colors`
 * untouched — same reference — because a new one is what makes useUrlSync write the URL.
 */
function editColor(
  state: GeneratorStore,
  id: string,
  edit: (state: GeneratorState) => GeneratorState,
): GeneratorState | Pick<GeneratorStore, 'drafts'> {
  const { colors, drafts, globalOptions } = state;
  const original = colors.find(color => drafts[color.id]?.id === id);

  if (!original) {
    return edit({ colors, globalOptions });
  }

  const entry = getDraftEntry(original, drafts[original.id]);
  const [edited] = edit({ colors: [entry], globalOptions }).colors;

  return {
    drafts: {
      ...drafts,
      [original.id]: { id, overrides: edited.overrides, value: edited.value },
    },
  };
}

/** Whether the id is a locked palette color. Drafts are never locked. */
function isColorLocked(state: GeneratorStore, id: string): boolean {
  return state.colors.some(color => color.id === id && color.isLocked);
}

function omitDraft(
  drafts: Record<string, ColorDraft>,
  originalId: string,
): Record<string, ColorDraft> {
  if (!drafts[originalId]) {
    return drafts;
  }

  const { [originalId]: _, ...rest } = drafts;

  return rest;
}

export function createGeneratorStore(initialState?: GeneratorInitialState) {
  return createStore<GeneratorStore>()(set => ({
    ...buildInitialState(initialState),

    addColor: (value, name) => {
      let newId: string | null = null;

      set(state => {
        const next = addColorFn(
          { colors: state.colors, globalOptions: state.globalOptions },
          value,
          name,
        );

        if (next.colors === state.colors) {
          return state;
        }

        const newColor = next.colors[next.colors.length - 1];

        newId = newColor?.id ?? null;

        return { ...next, activeColorId: newColor?.id ?? state.activeColorId };
      });

      return newId;
    },

    addDraft: originalId => {
      let newId: string | null = null;

      set(state => {
        const { colors, drafts, globalOptions } = state;
        const original = colors.find(color => color.id === originalId);
        const draft = drafts[originalId];

        if (!original || !draft) {
          return state;
        }

        // The draft keeps its id, so its open sidebar card carries over.
        const next = addColorAfter({ colors, globalOptions }, originalId, {
          ...getDraftEntry(original, draft),
          name: getCopyName(original.name, colors),
        });

        if (next.colors === colors) {
          return state;
        }

        newId = draft.id;

        return { ...next, activeColorId: draft.id, drafts: omitDraft(drafts, originalId) };
      });

      return newId;
    },

    applyPalette: (next, activeColorId) =>
      set(state => {
        const ids = new Set(next.colors.map(color => color.id));
        const firstId = next.colors[0]?.id ?? null;
        const drafts = Object.fromEntries(
          Object.entries(state.drafts).filter(([originalId]) => ids.has(originalId)),
        );
        const isActiveKept =
          state.activeColorId !== null &&
          (ids.has(state.activeColorId) ||
            Object.values(drafts).some(draft => draft.id === state.activeColorId));
        const isPreviewKept = state.previewColorId !== null && ids.has(state.previewColorId);

        return {
          activeColorId: activeColorId ?? (isActiveKept ? state.activeColorId : firstId),
          chartColorIds: new Set([...state.chartColorIds].filter(id => ids.has(id))),
          colors: next.colors,
          drafts,
          globalOptions: next.globalOptions,
          name: next.name ?? state.name,
          previewColorId: isPreviewKept ? state.previewColorId : firstId,
        };
      }),

    clearColorOverrides: id =>
      set(state =>
        isColorLocked(state, id)
          ? state
          : editColor(state, id, current => clearColorOverridesFn(current, id)),
      ),

    createDraft: originalId => {
      let draftId: string | null = null;

      set(state => {
        const original = state.colors.find(color => color.id === originalId);

        if (!original) {
          return state;
        }

        const draft = state.drafts[originalId] ?? {
          id: uuid(),
          overrides: original.overrides,
          value: original.value,
        };

        draftId = draft.id;

        return { activeColorId: draft.id, drafts: { ...state.drafts, [originalId]: draft } };
      });

      return draftId;
    },

    discardDraft: originalId =>
      set(state => {
        const draft = state.drafts[originalId];

        if (!draft) {
          return state;
        }

        return {
          activeColorId: state.activeColorId === draft.id ? originalId : state.activeColorId,
          drafts: omitDraft(state.drafts, originalId),
        };
      }),

    removeColor: id => {
      let nextActiveId: string | null = null;

      set(state => {
        if (isColorLocked(state, id)) {
          return state;
        }

        // The neighbor that inherits the active/preview selection is positional,
        // so resolve the slot before the color is gone.
        const index = state.colors.findIndex(color => color.id === id);
        const removed = state.colors[index];
        const next = removeColorFn(
          { colors: state.colors, globalOptions: state.globalOptions },
          id,
        );

        if (next.colors === state.colors) {
          return state;
        }

        let { activeColorId, previewColorId } = state;

        const isActive = activeColorId === removed?.id || activeColorId === state.drafts[id]?.id;

        if (removed && isActive) {
          const neighbor = state.colors[index + 1] ?? state.colors[index - 1];

          activeColorId = neighbor?.id ?? null;
        }

        if (removed && removed.id === previewColorId) {
          const neighbor = state.colors[index + 1] ?? state.colors[index - 1];

          previewColorId = neighbor?.id ?? null;
        }

        nextActiveId = activeColorId;

        let { chartColorIds } = state;

        if (removed && chartColorIds.has(removed.id)) {
          chartColorIds = new Set(chartColorIds);
          chartColorIds.delete(removed.id);
        }

        return {
          ...next,
          activeColorId,
          chartColorIds,
          drafts: omitDraft(state.drafts, id),
          previewColorId,
        };
      });

      return nextActiveId;
    },

    reorderColors: orderedIds =>
      set(state => {
        const next = reorderColorsFn(
          { colors: state.colors, globalOptions: state.globalOptions },
          orderedIds,
        );

        // No-op guard: reorderColorsFn is called with a fresh literal, so on a
        // no-op it returns a new object with the same colors ref. Return the
        // original state to keep the top-level reference stable and spare
        // whole-state subscribers a re-render.
        return next.colors === state.colors ? state : next;
      }),

    replaceWithDraft: originalId =>
      set(state => {
        const draft = state.drafts[originalId];

        if (!draft || isColorLocked(state, originalId)) {
          return state;
        }

        return {
          ...updateColorFn(
            { colors: state.colors, globalOptions: state.globalOptions },
            originalId,
            { overrides: draft.overrides, value: draft.value },
          ),
          activeColorId: originalId,
          drafts: omitDraft(state.drafts, originalId),
        };
      }),

    resetAdjustments: () =>
      set(state =>
        resetAdjustmentsFn({ colors: state.colors, globalOptions: state.globalOptions }),
      ),

    resetGlobalOptions: () =>
      set(state =>
        resetGlobalOptionsFn({ colors: state.colors, globalOptions: state.globalOptions }),
      ),

    resetPalette: () =>
      set(() => {
        const fresh = resetPaletteFn();

        const nextId = fresh.colors[0]?.id ?? null;

        return {
          ...fresh,
          activeColorId: nextId,
          drafts: {},
          previewColorId: nextId,
        };
      }),

    setActiveColor: id =>
      set(state => {
        if (
          id === state.activeColorId ||
          !state.colors.some(c => c.id === id || state.drafts[c.id]?.id === id)
        ) {
          return state;
        }

        return { activeColorId: id };
      }),

    setAllCharts: open =>
      set(state => ({
        chartColorIds: open ? new Set(state.colors.map(c => c.id)) : new Set(),
      })),

    toggleChart: id =>
      set(state => {
        const chartColorIds = new Set(state.chartColorIds);

        if (chartColorIds.has(id)) {
          chartColorIds.delete(id);
        } else {
          chartColorIds.add(id);
        }

        return { chartColorIds };
      }),

    setName: name =>
      set(state => {
        const next = name || DEFAULT_PALETTE_NAME;

        return next === state.name ? state : { name: next };
      }),

    setPreviewColor: id =>
      set(state => {
        if (id === state.previewColorId || !state.colors.some(c => c.id === id)) {
          return state;
        }

        return { previewColorId: id };
      }),

    updateColor: (id, updates) =>
      set(state => {
        const editsColor = 'value' in updates || 'overrides' in updates;

        if (editsColor && isColorLocked(state, id)) {
          return state;
        }

        return editColor(state, id, current => updateColorFn(current, id, updates));
      }),

    setColorOverride: (id, updates) =>
      set(state =>
        isColorLocked(state, id)
          ? state
          : editColor(state, id, current => setColorOverrideFn(current, id, updates)),
      ),

    updateGlobalOptions: updates =>
      set(state =>
        updateGlobalOptionsFn(
          { colors: state.colors, globalOptions: state.globalOptions },
          updates,
        ),
      ),
  }));
}
