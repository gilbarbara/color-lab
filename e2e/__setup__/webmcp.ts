import type { Page } from '@playwright/test';

type ToolWindow = Window & { __tools: Record<string, Tool> };

interface Tool {
  execute: (input: unknown) => Promise<ToolResult>;
  name: string;
}

export interface ToolResult {
  /** Only from export_palette. */
  code: string;
  colors: Array<{ id: string; name: string }>;
  /** Only when `ok` is false. */
  error?: string;
  ok: boolean;
  previousUrl: string;
  url: string;
}

/** Call a tool the way the browser's agent does. */
export async function callTool(page: Page, name: string, input: object = {}): Promise<ToolResult> {
  await page.waitForFunction(key => key in (window as unknown as ToolWindow).__tools, name);

  return page.evaluate(
    ([key, value]) => (window as unknown as ToolWindow).__tools[key].execute(value),
    [name, input] as const,
  );
}

export function getToolNames(page: Page): Promise<string[]> {
  return page.evaluate(() => Object.keys((window as unknown as ToolWindow).__tools).sort());
}

/**
 * Stand in for the browser side of WebMCP, which Playwright's Chromium doesn't have.
 * Pass it to createPage's `setup`: the app registers its tools on mount.
 */
export async function setupWebMcp(page: Page) {
  await page.addInitScript(() => {
    const tools: Record<string, Tool> = {};

    Object.assign(window, {
      __tools: tools,
      toolManager: {
        registerTool: async (tool: Tool, { signal }: { signal: AbortSignal }) => {
          tools[tool.name] = tool;
          signal.addEventListener('abort', () => {
            delete tools[tool.name];
          });
        },
      },
    });
  });
}
