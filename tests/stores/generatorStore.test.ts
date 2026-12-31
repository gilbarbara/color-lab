import { MAX_COLORS } from '~/config/globals';
import { createGeneratorStore } from '~/stores/generatorStore';

function setup() {
  const store = createGeneratorStore();
  const ids = store.getState().colors.map(color => color.id);

  return { ids, store };
}

function setupDraft() {
  const { ids, store } = setupThree();
  const draftId = store.getState().createDraft(ids[1])!;

  return { draftId, ids, original: store.getState().colors[1], store };
}

function setupLocked() {
  const { ids, store } = setupThree();

  store.getState().setColorOverride(ids[1], { minLightness: 0.1 });
  store.getState().updateColor(ids[1], { isLocked: true });

  return { id: ids[1], ids, store };
}

function setupThree() {
  const store = createGeneratorStore();

  store.getState().addColor('oklch(60% 0.2 30)' as never);
  store.getState().addColor('oklch(70% 0.15 150)' as never);

  return { ids: store.getState().colors.map(color => color.id), store };
}

describe('stores/generatorStore', () => {
  describe('applyPalette', () => {
    it('keeps selections, charts and drafts of the colors that are still there', () => {
      const { draftId, ids, store } = setupDraft();

      store.getState().toggleChart(ids[0]);
      store.getState().toggleChart(ids[1]);
      store.getState().setPreviewColor(ids[1]);

      const { colors, globalOptions } = store.getState();

      store.getState().applyPalette({ colors: colors.slice(1), globalOptions, name: 'Next' });

      expect(store.getState()).toMatchObject({
        activeColorId: draftId,
        chartColorIds: new Set([ids[1]]),
        name: 'Next',
        previewColorId: ids[1],
      });
      expect(Object.keys(store.getState().drafts)).toEqual([ids[1]]);
    });

    it('falls back to the first color for the ones that are gone', () => {
      const { ids, store } = setupDraft();

      store.getState().setPreviewColor(ids[1]);

      const { colors, globalOptions, name } = store.getState();

      store.getState().applyPalette({ colors: [colors[2]], globalOptions });

      expect(store.getState()).toMatchObject({
        activeColorId: ids[2],
        drafts: {},
        name,
        previewColorId: ids[2],
      });
    });

    it('activates the given color', () => {
      const { ids, store } = setupThree();

      store.getState().applyPalette(store.getState(), ids[1]);

      expect(store.getState().activeColorId).toBe(ids[1]);
    });

    it('commits once', () => {
      const { store } = setupThree();
      const listener = vi.fn<() => void>();

      store.subscribe(listener);
      store.getState().applyPalette(store.getState());

      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  describe('drafts', () => {
    it('copies the original and activates the draft', () => {
      const { draftId, ids, original, store } = setupDraft();

      expect(store.getState().drafts).toEqual({
        [ids[1]]: { id: draftId, overrides: undefined, value: original.value },
      });
      expect(store.getState().activeColorId).toBe(draftId);
    });

    it('returns the existing draft instead of creating a second one', () => {
      const { draftId, ids, store } = setupDraft();

      store.getState().setActiveColor(ids[0]);

      expect(store.getState().createDraft(ids[1])).toBe(draftId);
      expect(Object.keys(store.getState().drafts)).toHaveLength(1);
      expect(store.getState().activeColorId).toBe(draftId);
    });

    it('ignores ids that have no color or draft', () => {
      const { ids, store } = setupThree();
      const before = store.getState();

      expect(before.createDraft('nope')).toBeNull();
      expect(before.addDraft(ids[0])).toBeNull();
      before.replaceWithDraft(ids[0]);
      before.discardDraft(ids[0]);

      expect(store.getState()).toBe(before);
    });

    it('edits the draft without touching the palette', () => {
      const { draftId, ids, store } = setupDraft();
      const { colors } = store.getState();

      store.getState().updateColor(draftId, { value: 'oklch(50% 0.1 20)' as never });
      store.getState().setColorOverride(draftId, { minLightness: 0.1 });

      expect(store.getState().drafts[ids[1]]).toEqual({
        id: draftId,
        overrides: { minLightness: 0.1 },
        value: 'oklch(50% 0.1 20)',
      });

      store.getState().clearColorOverrides(draftId);

      expect(store.getState().drafts[ids[1]].overrides).toBeUndefined();
      // The reference is what useUrlSync compares: a new one would write the URL.
      expect(store.getState().colors).toBe(colors);
    });

    it('replaces only the value and overrides of the original', () => {
      const { draftId, ids, store } = setupDraft();

      store.getState().updateColor(ids[1], { group: 'brand' });
      store.getState().updateColor(draftId, { value: 'oklch(50% 0.1 20)' as never });
      store.getState().setColorOverride(draftId, { minLightness: 0.1 });
      store.getState().replaceWithDraft(ids[1]);

      expect(store.getState().colors[1]).toEqual({
        group: 'brand',
        id: ids[1],
        name: 'Secondary',
        overrides: { minLightness: 0.1 },
        value: 'oklch(50% 0.1 20)',
      });
      expect(store.getState().drafts).toEqual({});
      expect(store.getState().activeColorId).toBe(ids[1]);
    });

    it('adds the draft right after its original, in the same group', () => {
      const { draftId, ids, store } = setupDraft();

      store.getState().updateColor(ids[1], { group: 'brand' });

      expect(store.getState().addDraft(ids[1])).toBe(draftId);
      expect(store.getState().colors.map(color => color.id)).toEqual([
        ids[0],
        ids[1],
        draftId,
        ids[2],
      ]);
      expect(store.getState().colors[2]).toMatchObject({ group: 'brand', name: 'Secondary Copy' });
      expect(store.getState().drafts).toEqual({});
      expect(store.getState().activeColorId).toBe(draftId);
    });

    it('gives each added draft of a color its own name', () => {
      const { ids, store } = setupDraft();

      for (let count = 0; count < 3; count++) {
        store.getState().createDraft(ids[1]);
        store.getState().addDraft(ids[1]);
      }

      expect(
        store
          .getState()
          .colors.map(color => color.name)
          .filter(name => name.startsWith('Secondary')),
      ).toEqual(['Secondary', 'Secondary Copy 3', 'Secondary Copy 2', 'Secondary Copy']);
    });

    it('keeps the draft when the palette is full', () => {
      const { ids, store } = setupDraft();

      while (store.getState().colors.length < MAX_COLORS) {
        store.getState().addColor('oklch(60% 0.2 30)' as never);
      }

      expect(store.getState().addDraft(ids[1])).toBeNull();
      expect(store.getState().colors).toHaveLength(MAX_COLORS);
      expect(store.getState().drafts[ids[1]]).toBeDefined();
    });

    it('returns to the original on discard, unless another color is active', () => {
      const { ids, store } = setupDraft();

      store.getState().discardDraft(ids[1]);

      expect(store.getState().drafts).toEqual({});
      expect(store.getState().activeColorId).toBe(ids[1]);

      store.getState().createDraft(ids[1]);
      store.getState().setActiveColor(ids[2]);
      store.getState().discardDraft(ids[1]);

      expect(store.getState().activeColorId).toBe(ids[2]);
    });

    it('removes the draft with its original', () => {
      const { ids, store } = setupDraft();

      store.getState().removeColor(ids[1]);

      expect(store.getState().drafts).toEqual({});
      expect(store.getState().activeColorId).toBe(ids[2]);
    });
  });

  describe('locked color', () => {
    const value = 'oklch(50% 0.1 20)' as never;

    it('ignores edits and removal', () => {
      const { id, store } = setupLocked();
      const before = store.getState();

      before.updateColor(id, { value });
      before.updateColor(id, { overrides: undefined });
      before.setColorOverride(id, { minLightness: 0.2 });
      before.clearColorOverrides(id);

      expect(before.removeColor(id)).toBeNull();
      expect(store.getState()).toBe(before);
    });

    it('can be renamed, grouped, reordered and unlocked', () => {
      const { id, ids, store } = setupLocked();

      store.getState().updateColor(id, { name: 'Accent' });
      store.getState().updateColor(id, { group: 'brand' });
      store.getState().reorderColors([id, ids[0], ids[2]]);

      expect(store.getState().colors[0]).toMatchObject({
        group: 'brand',
        id,
        isLocked: true,
        name: 'Accent',
      });

      store.getState().updateColor(id, { isLocked: undefined });
      store.getState().updateColor(id, { value });

      expect(store.getState().colors[0].value).toBe(value);
    });

    it('leaves the other colors editable', () => {
      const { ids, store } = setupLocked();

      store.getState().updateColor(ids[0], { value });
      store.getState().removeColor(ids[2]);

      expect(store.getState().colors).toHaveLength(2);
      expect(store.getState().colors[0].value).toBe(value);
    });

    it('has a draft that can be edited and added, but not replace it', () => {
      const { id, store } = setupLocked();
      const draftId = store.getState().createDraft(id)!;

      store.getState().updateColor(draftId, { value });

      const before = store.getState();

      expect(before.drafts[id].value).toBe(value);

      before.replaceWithDraft(id);
      expect(store.getState()).toBe(before);

      before.addDraft(id);
      expect(store.getState().colors[2]).toMatchObject({ id: draftId, value });
      expect(store.getState().colors[2].isLocked).toBeUndefined();
    });
  });

  describe('chart visibility', () => {
    it('starts with no open charts', () => {
      const { store } = setup();

      expect(store.getState().chartColorIds.size).toBe(0);
    });

    describe('toggleChart', () => {
      it('opens then closes a single chart', () => {
        const { ids, store } = setup();

        store.getState().toggleChart(ids[0]);
        expect(store.getState().chartColorIds.has(ids[0])).toBe(true);

        store.getState().toggleChart(ids[0]);
        expect(store.getState().chartColorIds.has(ids[0])).toBe(false);
      });

      it('does not affect other colors', () => {
        const { store } = setup();

        store.getState().addColor('oklch(60% 0.2 30)' as never);

        const [first, second] = store.getState().colors.map(color => color.id);

        store.getState().toggleChart(first);

        expect(store.getState().chartColorIds.has(first)).toBe(true);
        expect(store.getState().chartColorIds.has(second)).toBe(false);
      });
    });

    describe('setAllCharts', () => {
      it('opens every color when true', () => {
        const { store } = setup();

        store.getState().addColor('oklch(60% 0.2 30)' as never);
        store.getState().setAllCharts(true);

        const { chartColorIds, colors } = store.getState();

        expect(chartColorIds.size).toBe(colors.length);
        colors.forEach(color => expect(chartColorIds.has(color.id)).toBe(true));
      });

      it('closes every color when false', () => {
        const { ids, store } = setup();

        store.getState().toggleChart(ids[0]);
        store.getState().setAllCharts(false);

        expect(store.getState().chartColorIds.size).toBe(0);
      });
    });

    describe('removeColor', () => {
      it('prunes the removed color from the open set', () => {
        const { store } = setup();

        store.getState().addColor('oklch(60% 0.2 30)' as never);
        store.getState().setAllCharts(true);

        const removedId = store.getState().colors[1].id;

        store.getState().removeColor(removedId);

        expect(store.getState().chartColorIds.has(removedId)).toBe(false);
      });
    });
  });

  describe('reorderColors', () => {
    it('reorders the colors array', () => {
      const { ids, store } = setupThree();

      store.getState().reorderColors([ids[2], ids[0], ids[1]]);

      expect(store.getState().colors.map(color => color.id)).toEqual([ids[2], ids[0], ids[1]]);
    });

    it('keeps color ids stable across the reorder', () => {
      const { ids, store } = setupThree();

      store.getState().reorderColors([ids[1], ids[2], ids[0]]);

      expect(new Set(store.getState().colors.map(color => color.id))).toEqual(new Set(ids));
    });

    it('leaves the colors reference untouched when order is unchanged', () => {
      const { ids, store } = setupThree();
      const before = store.getState().colors;

      store.getState().reorderColors(ids);

      expect(store.getState().colors).toBe(before);
    });

    it('preserves active, preview, and chart ids (they are id-based)', () => {
      const { ids, store } = setupThree();

      store.getState().setActiveColor(ids[1]);
      store.getState().setPreviewColor(ids[2]);
      store.getState().toggleChart(ids[1]);

      store.getState().reorderColors([ids[2], ids[1], ids[0]]);

      const state = store.getState();

      expect(state.activeColorId).toBe(ids[1]);
      expect(state.previewColorId).toBe(ids[2]);
      expect(state.chartColorIds.has(ids[1])).toBe(true);
    });
  });
});
