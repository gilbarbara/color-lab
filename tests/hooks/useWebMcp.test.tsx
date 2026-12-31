import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';

import { WEBMCP_TOOLS } from '~/config/webmcp';
import useWebMcp from '~/hooks/useWebMcp';
import { initialState, useAppStore } from '~/stores/appStore';
import { BLUE, createColorEntry, CRIMSON, GRAY } from '~/test-fixtures';
import { getGeneratorStore } from '~/test-mocks';
import { trackEvent } from '~/utils/analytics';
import { getDefaultGlobalOptions } from '~/utils/generator';

interface Result {
  code?: string;
  colors: Array<{ id: string; name: string; steps?: object }>;
  error?: string;
  name: string;
  ok: boolean;
  previousUrl?: string;
  url: string;
}

interface Tool {
  execute: (input: unknown) => Promise<Result>;
  name: string;
}

vi.mock('~/utils/analytics', () => ({ trackEvent: vi.fn<() => void>() }));

const tools = new Map<string, Tool>();

// Like the browser: a name can only be taken once, until its signal aborts.
const registerTool = async (tool: Tool, { signal }: { signal: AbortSignal }) => {
  if (tools.has(tool.name)) {
    throw new Error('Duplicate tool');
  }

  tools.set(tool.name, tool);
  signal.addEventListener('abort', () => tools.delete(tool.name));
};

async function call(name: string, input: unknown = {}): Promise<Result> {
  let result: Result | undefined;

  await act(async () => {
    result = await tools.get(name)!.execute(input);
  });

  return result!;
}

const colors = () => getGeneratorStore().getState().colors;

describe('hooks/useWebMcp', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tools.clear();
    Object.defineProperty(document, 'modelContext', {
      configurable: true,
      value: { registerTool },
    });
    window.history.replaceState(null, '', '/');
    useAppStore.setState(initialState);
    getGeneratorStore().setState({
      colors: [createColorEntry('Primary', CRIMSON), createColorEntry('Secondary', BLUE)],
      drafts: {},
      globalOptions: getDefaultGlobalOptions(CRIMSON),
      name: 'Test',
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'modelContext');
  });

  it('registers every tool once and removes them on unmount', () => {
    const { unmount } = renderHook(() => useWebMcp(), { wrapper: StrictMode });

    expect([...tools.keys()].sort()).toEqual(Object.keys(WEBMCP_TOOLS).sort());

    unmount();

    expect(tools.size).toBe(0);
  });

  it('reads the palette and tracks the call', async () => {
    renderHook(() => useWebMcp());

    const result = await call('get_palette');

    expect(result).toMatchObject({ name: 'Test', ok: true });
    expect(result.colors[0].steps).toBeDefined();
    expect(result.url).toMatch(/^http.+\/p\/Primary-.+\?name=Test$/);
    expect(trackEvent).toHaveBeenCalledWith('webmcp:call', { action: 'get_palette' });
  });

  it('exports with the share URL', async () => {
    renderHook(() => useWebMcp());

    const { code } = await call('export_palette', { format: 'css' });

    expect(code).toContain(`Edit this palette: ${window.location.origin}/p/Primary-`);
  });

  it('returns an error and changes nothing', async () => {
    renderHook(() => useWebMcp());

    const before = getGeneratorStore().getState();

    await expect(call('update_options', { steps: 99 })).resolves.toEqual({
      error: 'options.steps must be a whole number from 3 to 20.',
      ok: false,
    });
    expect(getGeneratorStore().getState()).toBe(before);
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it('adds a color, activates it and clears the filter', async () => {
    renderHook(() => useWebMcp());
    useAppStore.setState({ groupFilter: ['brand'] });

    const result = await call('add_color', { value: 'gray' });

    expect(result.colors).toHaveLength(3);
    expect(result.colors[2]).not.toHaveProperty('steps');
    expect(getGeneratorStore().getState().activeColorId).toBe(colors()[2].id);
    expect(useAppStore.getState().groupFilter).toEqual([]);
  });

  it('chains edits without another read', async () => {
    renderHook(() => useWebMcp());

    const added = await call('add_color', { value: 'gray' });
    const { id } = added.colors[2];

    await expect(call('update_color', { id, name: 'Gray' })).resolves.toMatchObject({ ok: true });
    expect(colors()[2]).toMatchObject({ name: 'Gray', value: GRAY });
    await expect(call('remove_color', { id })).resolves.toMatchObject({ colors: [{}, {}] });
  });

  it('returns the way back from an edit, with the saved id', async () => {
    renderHook(() => useWebMcp());

    const { url } = await call('get_palette');
    const edited = await call('update_options', { steps: 5 });

    expect(edited.previousUrl).toBe(url);
    expect(edited.url).not.toBe(url);

    useAppStore.setState({ paletteId: 'saved' });

    const created = await call('create_palette');

    expect(created.previousUrl).toBe(`${edited.url}&id=saved`);
    expect(created.url).not.toContain('id=');
  });

  it('edits the shared options', async () => {
    renderHook(() => useWebMcp());

    await expect(call('update_options', { steps: 5 })).resolves.toMatchObject({ ok: true });
    expect(getGeneratorStore().getState().globalOptions.steps).toBe(5);
  });

  it("won't remove the last color", async () => {
    renderHook(() => useWebMcp());
    getGeneratorStore().setState({ colors: colors().slice(0, 1) });
    await call('get_palette');

    await expect(call('remove_color', { id: colors()[0].id })).resolves.toMatchObject({
      error: expect.stringContaining('last color'),
    });
  });

  describe('create_palette', () => {
    it('detaches from the saved palette and drops its settings', async () => {
      renderHook(() => useWebMcp());
      useAppStore.setState({ groupFilter: ['brand'], paletteId: 'saved' });
      getGeneratorStore().getState().createDraft(colors()[0].id);
      getGeneratorStore().getState().updateGlobalOptions({ mode: 'dark', steps: 5 });

      const result = await call('create_palette', { colors: [{ value: 'gray' }], name: 'Next' });

      expect(result).toMatchObject({ name: 'Next', ok: true });
      expect(useAppStore.getState()).toMatchObject({ groupFilter: [], paletteId: null });
      expect(getGeneratorStore().getState()).toMatchObject({
        activeColorId: result.colors[0].id,
        drafts: {},
        globalOptions: getDefaultGlobalOptions(GRAY),
      });
    });

    it('keeps the way back for the Header logo when the palette is identical', async () => {
      renderHook(() => useWebMcp());

      const input = { colors: [{ value: 'gray' }], name: 'Next' };

      await call('create_palette', input);
      const { sessionPalettePath } = useAppStore.getState();

      await call('create_palette', input);

      expect(sessionPalettePath).toMatch(/^\/p\/.*name=Next$/);
      expect(useAppStore.getState().sessionPalettePath).toBe(sessionPalettePath);
    });

    it('stays attached when the input is rejected', async () => {
      renderHook(() => useWebMcp());
      useAppStore.setState({ paletteId: 'saved' });

      await expect(call('create_palette', { preset: 'ant' })).resolves.toMatchObject({ ok: false });
      expect(useAppStore.getState().paletteId).toBe('saved');
    });
  });

  describe('locked colors', () => {
    it('refuses to edit or remove one until it is unlocked', async () => {
      renderHook(() => useWebMcp());

      const palette = await call('get_palette');
      const { id } = palette.colors[0];
      const error = expect.stringContaining('"Primary" is locked');

      await expect(call('update_color', { id, locked: true })).resolves.toMatchObject({ ok: true });
      await expect(call('update_color', { id, value: 'gray' })).resolves.toEqual({
        error,
        ok: false,
      });
      await expect(call('remove_color', { id })).resolves.toEqual({ error, ok: false });
      expect(colors()[0]).toMatchObject({ isLocked: true, value: CRIMSON });

      await call('update_color', { id, locked: false });
      await expect(call('remove_color', { id })).resolves.toMatchObject({ ok: true });
      expect(colors()).toHaveLength(1);
    });

    it('refuses to lift a lock set after the last read', async () => {
      renderHook(() => useWebMcp());

      const palette = await call('get_palette');
      const { id } = palette.colors[0];

      act(() => getGeneratorStore().getState().updateColor(id, { isLocked: true }));

      await expect(call('update_color', { id, locked: false })).resolves.toMatchObject({
        error: expect.stringContaining('changed since you last read it'),
        ok: false,
      });
      expect(colors()[0].isLocked).toBe(true);
    });
  });

  describe('stale palettes', () => {
    it('refuses an id that was never returned', async () => {
      renderHook(() => useWebMcp());

      const [{ id }] = colors();

      await expect(call('update_color', { id, name: 'A' })).resolves.toMatchObject({
        error: expect.stringContaining('changed since'),
      });
      await expect(call('update_palette', { colors: [{ id }] })).resolves.toMatchObject({
        error: expect.stringContaining('Call get_palette'),
      });
      await expect(call('remove_color', null)).resolves.toMatchObject({
        error: expect.stringContaining("doesn't match"),
      });
    });

    it('refuses an id that names another color after Back', async () => {
      renderHook(() => useWebMcp());
      await call('get_palette');

      const [first, second] = colors();

      // What useUrlSync does when it loads the reordered URL: same ids, other colors.
      act(() => {
        getGeneratorStore().setState({
          colors: [
            { ...second, id: first.id },
            { ...first, id: second.id },
          ],
        });
      });

      await expect(call('remove_color', { id: first.id })).resolves.toMatchObject({
        error: expect.stringContaining('changed since'),
      });
      await expect(call('update_color', { id: first.id, name: 'A' })).resolves.toMatchObject({
        error: expect.stringContaining('changed since'),
      });
      expect(colors()).toHaveLength(2);
    });

    it('refuses a full list after the user added a color', async () => {
      renderHook(() => useWebMcp());

      const { colors: read } = await call('get_palette');

      act(() => {
        getGeneratorStore().getState().addColor(GRAY);
      });

      await expect(
        call('update_palette', { colors: read.map(({ id }) => ({ id })) }),
      ).resolves.toMatchObject({ error: expect.stringContaining('The palette changed') });
      expect(colors()).toHaveLength(3);
    });

    it('refuses a full list after the user reordered the colors', async () => {
      renderHook(() => useWebMcp());

      const { colors: read } = await call('get_palette');
      const ids = read.map(({ id }) => id);

      act(() => {
        getGeneratorStore()
          .getState()
          .reorderColors([...ids].reverse());
      });

      await expect(
        call('update_palette', { colors: ids.map(id => ({ id })) }),
      ).resolves.toMatchObject({ error: expect.stringContaining('The palette changed') });
      expect(colors().map(({ id }) => id)).toEqual([...ids].reverse());
    });

    it('builds a new palette without a read', async () => {
      renderHook(() => useWebMcp());
      useAppStore.setState({ groupFilter: ['brand'] });

      const result = await call('update_palette', {
        colors: [{ value: 'red' }, { value: 'gray' }],
        preset: 'tailwind',
      });

      expect(result.ok).toBe(true);
      expect(colors()).toHaveLength(2);
      expect(useAppStore.getState().groupFilter).toEqual([]);
    });
  });

  describe('name', () => {
    it('leaves colors and options alone, so it is not a history entry', async () => {
      renderHook(() => useWebMcp());

      const before = getGeneratorStore().getState();

      await expect(call('update_palette', { name: 'Next' })).resolves.toMatchObject({
        name: 'Next',
      });
      expect(getGeneratorStore().getState().colors).toBe(before.colors);
      expect(getGeneratorStore().getState().globalOptions).toBe(before.globalOptions);
    });

    it('is refused on a saved palette', async () => {
      renderHook(() => useWebMcp());
      useAppStore.setState({ paletteId: 'saved' });

      await expect(call('update_palette', { name: 'Next' })).resolves.toMatchObject({
        error: expect.stringContaining('saved palette'),
      });
      await expect(call('update_palette', { preset: 'tailwind' })).resolves.toMatchObject({
        ok: true,
      });
    });
  });
});
