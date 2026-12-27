import { renderHook } from '@testing-library/react';

import { DRAFTS_STORAGE_KEY } from '~/config/globals';
import useDraftStorage from '~/hooks/useDraftStorage';
import { createTestPalette } from '~/test-fixtures';
import { getGeneratorStore } from '~/test-mocks';
import { parsePaletteFromUrl, serializePaletteToUrl } from '~/utils/url';

const store = () => getGeneratorStore().getState();

// What a reload does: a new store seeded from the same URL, so every color gets a new id.
function reload() {
  const { state } = parsePaletteFromUrl(serializePaletteToUrl(store()))!;

  getGeneratorStore().setState({ ...state, activeColorId: state.colors[0].id, drafts: {} });
}

describe('useDraftStorage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    getGeneratorStore().setState({ colors: createTestPalette(3).colors, drafts: {} });
  });

  it('restores drafts, with their own ids, after a reload', () => {
    const { unmount } = renderHook(() => useDraftStorage());

    store().createDraft(store().colors[0].id);

    const draftId = store().createDraft(store().colors[2].id)!;

    store().updateColor(draftId, { value: 'oklch(50% 0.100 20)' as never });
    store().setColorOverride(draftId, { hueShift: { high: 12, low: -5 }, minLightness: 0.1 });
    unmount();
    reload();
    renderHook(() => useDraftStorage());

    const { colors, drafts } = store();

    expect(Object.keys(drafts)).toEqual([colors[0].id, colors[2].id]);
    expect(drafts[colors[0].id].value).toBe(colors[0].value);
    expect(drafts[colors[2].id]).toMatchObject({
      overrides: { hueShift: { high: 12, low: -5 }, minLightness: 0.1 },
      value: 'oklch(50% 0.100 20)',
    });

    const ids = [...colors, ...Object.values(drafts)].map(({ id }) => id);

    expect(new Set(ids).size).toBe(5);
  });

  it('restores drafts when the palette holds a lock its steps no longer have', () => {
    const { unmount } = renderHook(() => useDraftStorage());

    store().setColorOverride(store().colors[0].id, { lock: 950 });
    store().updateGlobalOptions({ steps: 5 });
    store().createDraft(store().colors[1].id);
    unmount();
    reload();
    renderHook(() => useDraftStorage());

    expect(Object.keys(store().drafts)).toEqual([store().colors[1].id]);
  });

  it('saves on pagehide and clears the entry once no draft is left', () => {
    renderHook(() => useDraftStorage());

    const { colors, createDraft, discardDraft } = store();

    createDraft(colors[0].id);
    window.dispatchEvent(new Event('pagehide'));

    expect(sessionStorage.getItem(DRAFTS_STORAGE_KEY)).not.toBeNull();

    discardDraft(colors[0].id);
    window.dispatchEvent(new Event('pagehide'));

    expect(sessionStorage.getItem(DRAFTS_STORAGE_KEY)).toBeNull();
  });

  it('saves when the tab is hidden, not when it is shown', () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get');

    renderHook(() => useDraftStorage());
    store().createDraft(store().colors[0].id);

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));

    expect(sessionStorage.getItem(DRAFTS_STORAGE_KEY)).toBeNull();

    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));

    expect(sessionStorage.getItem(DRAFTS_STORAGE_KEY)).not.toBeNull();
    visibility.mockRestore();
  });

  it('ignores drafts saved for another palette', () => {
    const { unmount } = renderHook(() => useDraftStorage());

    store().createDraft(store().colors[0].id);
    unmount();
    getGeneratorStore().setState({ colors: createTestPalette(2).colors, drafts: {} });
    renderHook(() => useDraftStorage());

    expect(store().drafts).toEqual({});
  });

  it('survives unreadable content and blocked storage', () => {
    sessionStorage.setItem(DRAFTS_STORAGE_KEY, '{nope');

    const { unmount } = renderHook(() => useDraftStorage());

    expect(store().drafts).toEqual({});

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    store().createDraft(store().colors[0].id);

    expect(() => unmount()).not.toThrow();
    setItem.mockRestore();
  });
});
