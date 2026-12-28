import { act, renderHook, waitFor } from '@testing-library/react';

import usePaletteIdSync from '~/hooks/usePaletteIdSync';
import useUrlSync from '~/hooks/useUrlSync';
import useWebMcp from '~/hooks/useWebMcp';
import { initialState, useAppStore } from '~/stores/appStore';
import { usePalettesStore } from '~/stores/palettesStore';
import { getGeneratorStore, setMockRoute } from '~/test-mocks';
import { parsePaletteFromUrl } from '~/utils/url';

import type { SavedPalette } from '~/types';

// The agent tools, the URL sync and the saved-palette sync, mounted together as Generator does.
// Each is right on its own; what can break is the order they react in.

interface Result {
  error?: string;
  ok: boolean;
  previousUrl: string;
  url: string;
}

interface Tool {
  execute: (input: unknown) => Promise<Result>;
  name: string;
}

const mockGetPalette = vi.fn<(id: string) => Promise<unknown>>();

vi.mock('~/hooks/useAuth', () => {
  const auth = { isAuthenticated: true, isLoading: false, user: { uid: 'user' } };

  return { default: () => auth };
});

vi.mock('~/services/palettes', () => ({
  getPalette: (id: string) => mockGetPalette(id),
  migratePaletteUrl: async () => undefined,
}));

const PATH = '/p/Primary-63.27_0.254_19.9/Secondary-70.2_0.183_240';
const SAVED_URL = `${PATH}?i=5&name=Brand&id=saved`;
const RECORD: SavedPalette = {
  createdAt: '2026-01-01T00:00:00.000Z',
  id: 'saved',
  isFavorite: false,
  name: 'Brand',
  updatedAt: '2026-01-01T00:00:00.000Z',
  url: SAVED_URL,
  userId: 'user',
};

const tools = new Map<string, Tool>();
const location = () => `${window.location.pathname}${window.location.search}`;

function setup() {
  let resolveLookup = () => {};

  mockGetPalette.mockReturnValue(
    new Promise(resolve => {
      resolveLookup = () => resolve({ kind: 'success', palette: RECORD });
    }),
  );
  window.history.replaceState(null, '', SAVED_URL);
  setMockRoute(SAVED_URL);

  const { state } = parsePaletteFromUrl(SAVED_URL)!;

  getGeneratorStore().setState({ ...state, activeColorId: state.colors[0].id, drafts: {} });

  const { rerender } = renderHook(() => {
    usePaletteIdSync();
    useUrlSync();
    useWebMcp();
  });

  // What Next does after the URL changes: the hooks see the new route.
  const syncRoute = async () => {
    setMockRoute(location());
    rerender();
    // Lets effects that ended in a promise settle.
    await waitFor(() => expect(tools.size).toBeGreaterThan(0));
  };

  return {
    back: async () => {
      await act(async () => {
        const moved = new Promise(resolve => {
          window.addEventListener('popstate', resolve, { once: true });
        });

        window.history.back();
        await moved;
      });
      await syncRoute();
      await syncRoute();
    },
    call: async (name: string, input: unknown = {}) => {
      let result: Result | undefined;

      await act(async () => {
        result = await tools.get(name)!.execute(input);
      });
      await syncRoute();

      return result!;
    },
    finishLookup: async () => {
      await waitFor(() => expect(mockGetPalette).toHaveBeenCalled());
      await act(async () => resolveLookup());
      await syncRoute();
    },
  };
}

describe('agent tools on a saved palette', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tools.clear();
    useAppStore.setState(initialState);
    usePalettesStore.setState({ error: null, palettes: [], status: 'idle' });
    Object.defineProperty(document, 'modelContext', {
      configurable: true,
      value: {
        registerTool: async (tool: Tool) => {
          tools.set(tool.name, tool);
        },
      },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'modelContext');
    window.history.replaceState(null, '', '/');
  });

  it('a lookup that ends after create_palette does not re-attach the record', async () => {
    const { call, finishLookup } = setup();

    await waitFor(() => expect(mockGetPalette).toHaveBeenCalled());

    const { previousUrl } = await call('create_palette', {
      colors: [{ value: 'gray' }],
      name: 'New',
    });

    expect(previousUrl).toContain('id=saved');

    await finishLookup();

    expect(location()).toBe('/p/Primary-59.99_0_0?name=New');
    expect(useAppStore.getState()).toMatchObject({
      paletteId: null,
      sessionPalettePath: '/p/Primary-59.99_0_0?name=New',
    });
    expect(getGeneratorStore().getState().name).toBe('New');
  });

  it('an edit during the lookup stays attached', async () => {
    const { call, finishLookup } = setup();
    const { previousUrl } = await call('update_options', { steps: 9 });

    expect(previousUrl).toBe(`${window.location.origin}${SAVED_URL}`);
    expect(location()).toBe(`${PATH}?i=9&name=Brand&id=saved`);

    await finishLookup();

    expect(useAppStore.getState().paletteId).toBe('saved');
    expect(getGeneratorStore().getState().globalOptions.steps).toBe(9);
  });

  it('an exact copy is detached too', async () => {
    const { call, finishLookup } = setup();

    await finishLookup();
    expect(useAppStore.getState().paletteId).toBe('saved');

    await call('create_palette', {
      colors: [{ value: 'oklch(63.27% 0.254 19.9)' }, { value: 'oklch(70.2% 0.183 240)' }],
      name: 'Brand',
      options: { steps: 5 },
    });

    expect(location()).toBe(`${PATH}?i=5&name=Brand`);
    expect(useAppStore.getState().paletteId).toBeNull();
    await expect(call('update_palette', { name: 'Copy' })).resolves.toMatchObject({ ok: true });
  });

  it('Back after create_palette restores the saved palette in one step', async () => {
    const { back, call, finishLookup } = setup();

    await finishLookup();

    // Saved palettes the user has already loaded are cached, so Back restores the name at once,
    // before the hydrate effect has run.
    act(() => usePalettesStore.setState({ palettes: [RECORD] }));

    const entries = window.history.length;

    await call('create_palette', { colors: [{ value: 'gray' }] });

    expect(window.history).toHaveLength(entries + 1);
    expect(location()).toBe('/p/Primary-59.99_0_0');

    await back();

    expect(location()).toBe(SAVED_URL);
    expect(getGeneratorStore().getState()).toMatchObject({
      colors: [{ name: 'Primary' }, { name: 'Secondary' }],
      globalOptions: { steps: 5 },
      name: 'Brand',
    });
  });
});
