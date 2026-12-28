import { act, renderHook } from '@testing-library/react';

import useGenerator from '~/hooks/useGenerator';
import useUrlSync from '~/hooks/useUrlSync';
import { useAppStore } from '~/stores/appStore';
import { CRIMSON } from '~/test-fixtures';
import { getGeneratorStore, mockAddToast, setMockRoute } from '~/test-mocks';
import { toOklch } from '~/utils/color';
import { createPalette, getDefaultGlobalOptions } from '~/utils/generator';
import { parsePaletteFromUrl, serializePaletteToUrl } from '~/utils/url';

async function flushObserver() {
  await act(async () => {
    await Promise.resolve();
  });
}

/** The commit waits two frames after release, for the gesture's last value to reach the store. */
async function flushRelease() {
  await flushObserver();
  await act(async () => {
    await nextFrame();
    await nextFrame();
  });
}

function nextFrame() {
  return new Promise(resolve => {
    requestAnimationFrame(resolve);
  });
}

vi.mock('~/hooks/useAuth', () => ({
  default: () => ({
    isAuthenticated: false,
    user: null,
  }),
}));

vi.mock('~/services/palettes', () => ({
  getPalette: vi.fn().mockResolvedValue(null),
}));

describe('hooks/useUrlSync', () => {
  let historyPush: ReturnType<typeof vi.spyOn>;
  let historyReplace: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    // commitPaletteUrl writes the URL via the History API (see useUrlSync). Stub the
    // native methods so we can assert commits without mutating jsdom's location.
    historyPush = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
    historyReplace = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
    setMockRoute('/');

    const palette = createPalette();

    getGeneratorStore().setState({ ...palette, activeColorId: palette.colors[0].id });
    useAppStore.setState({
      paletteId: null,
      paletteName: 'Palette',
      lastSavedUrl: null,
    });
  });

  afterEach(() => {
    historyPush.mockRestore();
    historyReplace.mockRestore();
  });

  describe('initialization', () => {
    it('creates fresh palette when no URL palette exists', () => {
      setMockRoute('/');

      renderHook(() => useUrlSync());

      const state = getGeneratorStore().getState();

      expect(state.colors).toHaveLength(1);
      expect(state.colors[0].name).toBe('Primary');
      expect(state.globalOptions).toEqual(getDefaultGlobalOptions(state.colors[0].value));
    });

    it('parses palette from valid URL', () => {
      setMockRoute('/p/Primary-FF0044/Secondary-00FF00');

      renderHook(() => useUrlSync());

      const state = getGeneratorStore().getState();

      expect(state.colors).toHaveLength(2);
      expect(state.colors[0].name).toBe('Primary');
      expect(state.colors[0].value).toBe(CRIMSON);
      expect(state.colors[1].name).toBe('Secondary');
      expect(state.colors[1].value).toBe('oklch(86.64% 0.295 142.5)');
    });

    it('parses global options from query params', () => {
      setMockRoute('/p/Primary-FF0044?f=1.8&i=15');

      renderHook(() => useUrlSync());

      const state = getGeneratorStore().getState();

      expect(state.globalOptions.lightnessCurve).toBe(1.8);
      expect(state.globalOptions.steps).toBe(15);
    });

    it('parses per-color overrides from URL', () => {
      setMockRoute('/p/Primary-FF0044-x:0.9,m:d');

      renderHook(() => useUrlSync());

      const state = getGeneratorStore().getState();

      expect(state.colors[0].overrides).toEqual({ maxLightness: 0.9, mode: 'dark' });
    });

    it('creates fresh palette for invalid URL', () => {
      setMockRoute('/p/InvalidColor');

      renderHook(() => useUrlSync());

      const state = getGeneratorStore().getState();

      expect(state.colors).toHaveLength(1);
      expect(state.colors[0].name).toBe('Primary');
      expect(state.activeColorId).toBe(state.colors[0].id);
    });

    it('resets activeColorId to first color when URL hydrates with new ids', () => {
      getGeneratorStore().setState({ activeColorId: 'stale-id-from-prior-session' });
      setMockRoute('/p/Primary-FF0044/Secondary-00FF00');

      renderHook(() => useUrlSync());

      const state = getGeneratorStore().getState();

      expect(state.activeColorId).toBe(state.colors[0].id);
    });

    it('preserves existing color ids when URL parse triggers state update', () => {
      getGeneratorStore().setState({
        colors: [
          { id: 'fixed-id-1', name: 'Primary', value: toOklch('#FF0044') },
          { id: 'fixed-id-2', name: 'Secondary', value: toOklch('#00FF00') },
        ],
        activeColorId: 'fixed-id-1',
      });

      setMockRoute('/p/Primary-FF0044-x:0.9/Secondary-00FF00');

      renderHook(() => useUrlSync());

      const state = getGeneratorStore().getState();

      expect(state.colors[0].id).toBe('fixed-id-1');
      expect(state.colors[1].id).toBe('fixed-id-2');
      expect(state.colors[0].overrides).toEqual({ maxLightness: 0.9 });
      expect(state.activeColorId).toBe('fixed-id-1');
    });
  });

  describe('URL navigation', () => {
    it('reflects the seeded palette in the URL on bare entry', () => {
      // `/` redirects to the stable `/p`; the hook then writes the concrete, shareable `/p/<slug>`
      // for the server-seeded palette. URL-only replaceState — no head/content flip.
      setMockRoute('/p');

      renderHook(() => useUrlSync());

      expect(historyReplace).toHaveBeenCalledWith(
        null,
        '',
        expect.stringMatching(/^\/p\/Primary-[\d._]+$/),
      );
      expect(historyPush).not.toHaveBeenCalled();
    });

    it('rewrites an unparseable /p/ URL to the seeded palette', () => {
      setMockRoute('/p/InvalidColor');

      renderHook(() => useUrlSync());

      expect(historyReplace).toHaveBeenCalledWith(
        null,
        '',
        expect.stringMatching(/^\/p\/Primary-[\d._]+$/),
      );
    });

    it('does not navigate on initial mount when palette URL is already canonical OKLCH', () => {
      setMockRoute('/p/Primary-63.27_0.254_19.9');

      renderHook(() => useUrlSync());

      expect(historyPush).not.toHaveBeenCalled();
      expect(historyReplace).not.toHaveBeenCalled();
    });

    it('rewrites legacy hex URL to canonical OKLCH form with replace', () => {
      setMockRoute('/p/Primary-FF0044');

      renderHook(() => useUrlSync());

      expect(historyReplace).toHaveBeenCalledTimes(1);
      expect(historyReplace).toHaveBeenCalledWith(null, '', '/p/Primary-63.27_0.254_19.9');
      expect(getGeneratorStore().getState().colors[0].value).toBe(CRIMSON);
    });

    it('rewrites legacy 0-1 OKLCH URL to percentage form with replace', () => {
      setMockRoute('/p/Primary-0.64_0.142_329');

      renderHook(() => useUrlSync());

      expect(historyReplace).toHaveBeenCalledTimes(1);
      expect(historyReplace).toHaveBeenCalledWith(null, '', '/p/Primary-64_0.142_329');
    });

    it('preserves id query when canonicalising legacy URL', () => {
      setMockRoute('/p/Primary-FF0044?id=abc123');
      useAppStore.setState({ paletteId: 'abc123' });

      renderHook(() => useUrlSync());

      expect(historyReplace).toHaveBeenCalledTimes(1);
      expect(historyReplace).toHaveBeenCalledWith(
        null,
        '',
        '/p/Primary-63.27_0.254_19.9?id=abc123',
      );
    });

    it('preserves id query when canonicalising before store has paletteId', () => {
      setMockRoute('/p/Primary-FF0044?id=abc123');

      renderHook(() => useUrlSync());

      expect(historyReplace).toHaveBeenCalledTimes(1);
      expect(historyReplace).toHaveBeenCalledWith(
        null,
        '',
        '/p/Primary-63.27_0.254_19.9?id=abc123',
      );
    });

    it('does not navigate when canonical URL with id matches before store sync', () => {
      setMockRoute('/p/Primary-63.27_0.254_19.9?id=abc123');

      renderHook(() => useUrlSync());

      expect(historyPush).not.toHaveBeenCalled();
      expect(historyReplace).not.toHaveBeenCalled();
    });

    it('drops invalid colors with a toast and rewrites to the cleaned URL', () => {
      // Mixed URL: one valid color, one unparseable. parsePaletteFromUrl keeps the valid
      // color and reports the bad slot via `dropped` (a full failure would return null and
      // hit the unparseable path instead).
      setMockRoute('/p/Primary-FF0044/Broken-ZZZZZZ');

      renderHook(() => useUrlSync());

      expect(getGeneratorStore().getState().colors).toHaveLength(1);
      expect(mockAddToast).toHaveBeenCalledWith({
        title: 'Dropped invalid color: Broken',
        color: 'warning',
      });
      expect(historyReplace).toHaveBeenCalledTimes(1);
      expect(historyReplace).toHaveBeenCalledWith(null, '', '/p/Primary-63.27_0.254_19.9');
    });

    it('commits to the URL when state changes', () => {
      setMockRoute('/p/Primary-0.64_0.142_329');

      renderHook(() => useUrlSync());
      const { result } = renderHook(() => useGenerator('addColor'));

      historyPush.mockClear();

      act(() => {
        result.current.addColor(toOklch('oklch(0.7 0.15 180)'));
      });

      expect(historyPush).toHaveBeenCalledWith(
        null,
        '',
        expect.stringContaining('/p/Primary-64_0.142_329/Secondary-'),
      );
    });

    it('does not re-commit when applying URL state (back/forward)', () => {
      // A back/forward fires popstate → Next updates the route → the hydrate effect writes
      // URL → store. The store → URL subscription must NOT push again: that extra entry
      // would clobber the forward-history entry and break the Forward button.
      setMockRoute('/p/Primary-FF0044/Secondary-00FF00');

      const { rerender } = renderHook(() => useUrlSync());

      historyPush.mockClear();

      // rerender() re-runs the hydrate effect with the new route (it flushes effects in act).
      setMockRoute('/p/Primary-FF0044');
      rerender();

      // Store followed the URL (2 → 1 colors)…
      expect(getGeneratorStore().getState().colors).toHaveLength(1);
      // …but no push was issued for that URL-driven change.
      expect(historyPush).not.toHaveBeenCalled();
    });
  });

  describe('drafts', () => {
    it('keeps ids unique, and the draft on its own color, when Back restores a removed one', () => {
      const url = '/p/A-60_0.1_150/B-60_0.1_227/C-60_0.1_20';
      const { state } = parsePaletteFromUrl(url)!;

      // Ids from the parser, as on any opened or reloaded palette.
      getGeneratorStore().setState({ ...state, activeColorId: state.colors[0].id });
      setMockRoute(url);

      const { rerender } = renderHook(() => useUrlSync());
      const { createDraft, removeColor } = getGeneratorStore().getState();

      act(() => {
        createDraft(state.colors[2].id);
        removeColor(state.colors[0].id);
      });
      setMockRoute(historyPush.mock.calls.at(-1)![2]);
      rerender();
      setMockRoute(url);
      rerender();

      const { colors, drafts } = getGeneratorStore().getState();

      expect(colors.map(color => color.name)).toEqual(['A', 'B', 'C']);
      expect(new Set(colors.map(color => color.id)).size).toBe(3);
      expect(Object.keys(drafts)).toEqual([colors[2].id]);
    });

    it('drops the draft when the URL loads another palette', () => {
      setMockRoute('/p/Primary-FF0044');

      const { rerender } = renderHook(() => useUrlSync());
      const { colors, createDraft } = getGeneratorStore().getState();

      act(() => {
        createDraft(colors[0].id);
      });

      // Same name and position, as New Palette produces.
      setMockRoute('/p/Primary-60_0.139_227');
      rerender();

      const state = getGeneratorStore().getState();

      expect(state.drafts).toEqual({});
      expect(state.activeColorId).toBe(state.colors[0].id);
    });

    it('keeps the other draft, still active, when Back undoes an added one', () => {
      const url = '/p/One-60_0.21_150/Two-60_0.139_227';

      setMockRoute(url);

      const { rerender } = renderHook(() => useUrlSync());
      const { addDraft, colors, createDraft } = getGeneratorStore().getState();

      act(() => {
        createDraft(colors[0].id);
        createDraft(colors[1].id);
        addDraft(colors[0].id);
      });

      const draft = getGeneratorStore().getState().drafts[colors[1].id];

      act(() => getGeneratorStore().getState().setActiveColor(draft.id));

      setMockRoute(historyPush.mock.calls.at(-1)![2]);
      rerender();
      setMockRoute(url);
      rerender();

      const state = getGeneratorStore().getState();

      expect(state.colors.map(color => color.name)).toEqual(['One', 'Two']);
      expect(state.drafts).toEqual({ [state.colors[1].id]: draft });
      expect(state.activeColorId).toBe(draft.id);
    });
  });

  describe('name', () => {
    // The stubs above keep commits out of jsdom's location; this puts a palette in it.
    const visit = (url: string) =>
      History.prototype.replaceState.call(window.history, null, '', url);

    const saved = '/p/Primary-63.27_0.254_19.9?i=5&name=Brand&id=1';

    beforeEach(() => {
      historyReplace.mockRestore();
      setMockRoute('/p/Primary-70.72_0.168_242.04');
      visit('/p/Primary-70.72_0.168_242.04');
    });

    afterEach(() => {
      visit('/');
    });

    it('commits with replace while the address bar shows the palette', () => {
      renderHook(() => useUrlSync());

      act(() => {
        getGeneratorStore().getState().setName('Next');
      });

      expect(window.location.search).toBe('?name=Next');
      expect(historyPush).not.toHaveBeenCalled();
    });

    it('leaves the URL of a saved palette alone when its name is restored on Back', () => {
      const { rerender } = renderHook(() => useUrlSync());

      // Back: the browser moves first, then usePaletteIdSync restores the identity, then the
      // hydrate effect runs.
      visit(saved);
      act(() => {
        useAppStore.setState({ paletteId: '1' });
        getGeneratorStore().getState().setName('Brand');
      });

      expect(`${window.location.pathname}${window.location.search}`).toBe(saved);

      setMockRoute(saved);
      rerender();

      expect(getGeneratorStore().getState()).toMatchObject({
        colors: [{ value: CRIMSON }],
        globalOptions: { steps: 5 },
        name: 'Brand',
      });
      expect(window.location.search).toContain('id=1');
    });
  });

  describe('session palette path (Header logo)', () => {
    it('seeds sessionPalettePath from the current palette on mount', () => {
      setMockRoute('/p/Primary-63.27_0.254_19.9');

      renderHook(() => useUrlSync());

      expect(useAppStore.getState().sessionPalettePath).toMatch(/^\/p\/Primary-/);
    });

    it('updates sessionPalettePath when the palette changes', () => {
      setMockRoute('/p/Primary-63.27_0.254_19.9');

      renderHook(() => useUrlSync());
      const { result } = renderHook(() => useGenerator('addColor'));

      act(() => {
        result.current.addColor(toOklch('oklch(0.7 0.15 180)'));
      });

      expect(useAppStore.getState().sessionPalettePath).toContain('/Secondary-');
    });
  });

  describe('interaction pause', () => {
    let interactingEl: HTMLDivElement;

    beforeEach(() => {
      interactingEl = document.createElement('div');
      document.body.appendChild(interactingEl);
    });

    afterEach(() => {
      interactingEl.remove();
    });

    it('pauses URL updates while data-interacting is true', async () => {
      setMockRoute('/p/Primary-FF0044');

      renderHook(() => useUrlSync());
      historyPush.mockClear();
      historyReplace.mockClear();

      interactingEl.setAttribute('data-interacting', 'true');
      await flushObserver();

      act(() => {
        getGeneratorStore().setState(state => ({
          globalOptions: { ...state.globalOptions, steps: 12 },
        }));
      });

      expect(historyPush).not.toHaveBeenCalled();
      expect(historyReplace).not.toHaveBeenCalled();
    });

    it('flushes once on release with latest state', async () => {
      setMockRoute('/p/Primary-FF0044');

      renderHook(() => useUrlSync());
      historyPush.mockClear();
      historyReplace.mockClear();

      interactingEl.setAttribute('data-interacting', 'true');
      await flushObserver();

      act(() => {
        getGeneratorStore().setState(state => ({
          globalOptions: { ...state.globalOptions, steps: 12 },
        }));
      });
      act(() => {
        getGeneratorStore().setState(state => ({
          globalOptions: { ...state.globalOptions, steps: 15 },
        }));
      });

      expect(historyPush).not.toHaveBeenCalled();

      interactingEl.removeAttribute('data-interacting');
      await flushRelease();

      expect(historyPush).toHaveBeenCalledTimes(1);
      expect(historyPush).toHaveBeenCalledWith(null, '', expect.stringContaining('i=15'));
    });

    it('commits once when the last value lands after release', async () => {
      setMockRoute('/p/Primary-FF0044');

      renderHook(() => useUrlSync());
      historyPush.mockClear();

      const { updateGlobalOptions } = getGeneratorStore().getState();

      interactingEl.setAttribute('data-interacting', 'true');
      await flushObserver();
      act(() => updateGlobalOptions({ steps: 12 }));

      interactingEl.removeAttribute('data-interacting');
      await flushObserver();
      // Queued after the hook's own frame, as the slider's final change is.
      requestAnimationFrame(() => updateGlobalOptions({ steps: 15 }));
      await flushRelease();

      expect(historyPush).toHaveBeenCalledTimes(1);
      expect(historyPush).toHaveBeenCalledWith(null, '', expect.stringContaining('i=15'));
    });

    it('stays paused when another interaction starts right after release', async () => {
      setMockRoute('/p/Primary-FF0044');

      renderHook(() => useUrlSync());
      historyPush.mockClear();

      interactingEl.setAttribute('data-interacting', 'true');
      await flushObserver();
      act(() => getGeneratorStore().getState().updateGlobalOptions({ steps: 12 }));

      interactingEl.removeAttribute('data-interacting');
      await flushObserver();
      interactingEl.setAttribute('data-interacting', 'true');
      await flushRelease();

      expect(historyPush).not.toHaveBeenCalled();

      interactingEl.removeAttribute('data-interacting');
      await flushRelease();

      expect(historyPush).toHaveBeenCalledTimes(1);
    });

    it('keeps the edit for the Header logo when leaving right after release', async () => {
      setMockRoute('/p/Primary-FF0044');

      const { unmount } = renderHook(() => useUrlSync());

      historyPush.mockClear();

      interactingEl.setAttribute('data-interacting', 'true');
      await flushObserver();
      act(() => getGeneratorStore().getState().updateGlobalOptions({ steps: 12 }));
      interactingEl.removeAttribute('data-interacting');
      await flushObserver();
      unmount();
      await flushRelease();

      expect(historyPush).not.toHaveBeenCalled();
      expect(useAppStore.getState().sessionPalettePath).toContain('i=12');
    });

    it('adds no history entry when Back lands on the dragged palette', async () => {
      setMockRoute('/p/Primary-FF0044');

      const { rerender } = renderHook(() => useUrlSync());

      historyPush.mockClear();

      interactingEl.setAttribute('data-interacting', 'true');
      await flushObserver();
      act(() => getGeneratorStore().getState().updateGlobalOptions({ steps: 12 }));

      setMockRoute(serializePaletteToUrl(getGeneratorStore().getState()));
      rerender();

      interactingEl.removeAttribute('data-interacting');
      await flushRelease();

      expect(historyPush).not.toHaveBeenCalled();
    });

    it('adds no history entry when the palette ends up unchanged', async () => {
      setMockRoute('/p/Primary-FF0044');

      renderHook(() => useUrlSync());
      historyPush.mockClear();

      interactingEl.setAttribute('data-interacting', 'true');
      await flushObserver();

      // Out and back: new references, same palette.
      act(() => {
        const { globalOptions, updateGlobalOptions } = getGeneratorStore().getState();

        updateGlobalOptions({ steps: 15 });
        updateGlobalOptions({ steps: globalOptions.steps });
      });

      interactingEl.removeAttribute('data-interacting');
      await flushRelease();

      expect(historyPush).not.toHaveBeenCalled();
    });

    it('adds no history entry for a draft edit', async () => {
      setMockRoute('/p/Primary-FF0044');

      renderHook(() => useUrlSync());
      historyPush.mockClear();

      const { colors, createDraft, updateColor } = getGeneratorStore().getState();
      let draftId: string | null = null;

      act(() => {
        draftId = createDraft(colors[0].id);
      });

      interactingEl.setAttribute('data-interacting', 'true');
      await flushObserver();
      act(() => updateColor(draftId!, { value: toOklch('oklch(0.7 0.15 180)') }));
      interactingEl.removeAttribute('data-interacting');
      await flushRelease();

      expect(historyPush).not.toHaveBeenCalled();
    });

    it('resumes normal sync after release', async () => {
      setMockRoute('/p/Primary-FF0044');

      renderHook(() => useUrlSync());
      historyPush.mockClear();
      historyReplace.mockClear();

      interactingEl.setAttribute('data-interacting', 'true');
      await flushObserver();
      interactingEl.removeAttribute('data-interacting');
      await flushRelease();

      historyPush.mockClear();

      act(() => {
        getGeneratorStore().setState(state => ({
          globalOptions: { ...state.globalOptions, steps: 20 },
        }));
      });

      expect(historyPush).toHaveBeenCalledTimes(1);
      expect(historyPush).toHaveBeenCalledWith(null, '', expect.stringContaining('i=20'));
    });
  });
});
