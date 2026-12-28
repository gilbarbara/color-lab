import * as Sentry from '@sentry/nextjs';

import type { WebMcpToolDefinition } from '~/config/webmcp';

interface RegisterOptions {
  signal: AbortSignal;
}

interface ToolRegistry {
  registerTool: (tool: object, options: RegisterOptions) => Promise<void>;
}

export interface WebMcpTool extends WebMcpToolDefinition {
  execute: (input: unknown) => Promise<object>;
}

function getRegistry(source: object, key: string): ToolRegistry | null {
  const registry = (source as Record<string, ToolRegistry | undefined>)[key];

  return typeof registry?.registerTool === 'function' ? registry : null;
}

// Every output is marked untrusted: color and palette names can come from a link someone else made.
function toModelContextTool(tool: WebMcpTool): object {
  const { readOnly, ...rest } = tool;

  return { ...rest, annotations: { readOnlyHint: readOnly, untrustedContentHint: true } };
}

function toToolManagerTool(tool: WebMcpTool): object {
  const { execute, name, readOnly, ...rest } = tool;

  return {
    execute,
    name,
    naturalLanguageProperties: {
      ...rest,
      annotations: {
        effectHint: readOnly ? 'none' : 'modifies',
        outputTrustHint: 'untrusted',
      },
    },
  };
}

/**
 * Offer tools to the browser's agent until `signal` aborts. Does nothing without WebMCP.
 *
 * The API is still a draft, and this is the only place that knows its shape: the spec registers on
 * `window.toolManager`, while Chrome's origin trial uses `document.modelContext`.
 */
export function registerWebMcpTools(tools: WebMcpTool[], signal: AbortSignal): void {
  const toolManager = getRegistry(window, 'toolManager');
  const registry = toolManager ?? getRegistry(document, 'modelContext');

  if (!registry) {
    return;
  }

  const toBrowserTool = toolManager ? toToolManagerTool : toModelContextTool;

  const register = async (tool: WebMcpTool) => {
    try {
      await registry.registerTool(toBrowserTool(tool), { signal });
    } catch (error_) {
      // Aborting a registration that is still pending rejects it.
      if (!signal.aborted) {
        Sentry.captureException(error_, { tags: { source: 'webmcp', call: tool.name } });
      }
    }
  };

  tools.forEach(tool => {
    register(tool);
  });
}
