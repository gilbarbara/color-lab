import * as Sentry from '@sentry/nextjs';

import { registerWebMcpTools, type WebMcpTool } from '~/utils/webmcp';

interface NestedTool {
  name: string;
  naturalLanguageProperties?: { description?: string; inputSchema?: object; outputSchema?: object };
}

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn<() => void>() }));

const tool: WebMcpTool = {
  description: 'Read it',
  execute: async () => ({ ok: true }),
  inputSchema: { type: 'object' },
  name: 'read',
  outputSchema: { type: 'object' },
  readOnly: true,
};

const registerTool = vi.fn<(tool: object, options: { signal: AbortSignal }) => Promise<void>>();

function define(target: object, key: string) {
  Object.defineProperty(target, key, { configurable: true, value: { registerTool } });
}

describe('utils/webmcp', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerTool.mockResolvedValue();
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'toolManager');
    Reflect.deleteProperty(document, 'modelContext');
  });

  it('does nothing without WebMCP', () => {
    expect(() => registerWebMcpTools([tool], new AbortController().signal)).not.toThrow();
  });

  it('registers the flat shape on document.modelContext', () => {
    const { signal } = new AbortController();

    define(document, 'modelContext');
    registerWebMcpTools([tool, { ...tool, name: 'write', readOnly: false }], signal);

    const { readOnly, ...flat } = tool;

    expect(registerTool).toHaveBeenNthCalledWith(
      1,
      { ...flat, annotations: { readOnlyHint: readOnly, untrustedContentHint: true } },
      { signal },
    );
    expect(registerTool.mock.calls[1][0]).toMatchObject({ annotations: { readOnlyHint: false } });
  });

  it('prefers window.toolManager and nests the description', async () => {
    define(document, 'modelContext');
    define(window, 'toolManager');
    // The spec rejects a tool without these.
    registerTool.mockImplementation(async definition => {
      const { naturalLanguageProperties: properties } = definition as NestedTool;

      if (!properties?.description || !properties.inputSchema || !properties.outputSchema) {
        throw new TypeError('Missing member');
      }
    });

    registerWebMcpTools([tool, { ...tool, readOnly: false }], new AbortController().signal);
    await Promise.resolve();

    expect(registerTool.mock.calls[0][0]).toEqual({
      execute: tool.execute,
      name: 'read',
      naturalLanguageProperties: {
        annotations: { effectHint: 'none', outputTrustHint: 'untrusted' },
        description: 'Read it',
        inputSchema: tool.inputSchema,
        outputSchema: tool.outputSchema,
      },
    });
    expect(registerTool.mock.calls[1][0]).toMatchObject({
      naturalLanguageProperties: { annotations: { effectHint: 'modifies' } },
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('reports a failed registration, but not an aborted one', async () => {
    const controller = new AbortController();

    define(document, 'modelContext');
    registerTool.mockRejectedValue(new Error('Duplicate'));

    registerWebMcpTools([tool], controller.signal);
    await vi.waitFor(() => expect(Sentry.captureException).toHaveBeenCalledTimes(1));

    controller.abort();
    registerWebMcpTools([tool], controller.signal);
    await new Promise(resolve => {
      setTimeout(resolve);
    });

    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
