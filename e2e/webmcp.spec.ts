import { devices, expect, test } from '@playwright/test';

import { seedPalette } from './__setup__/constants';
import { createPage } from './__setup__/page';
import {
  createScreenshotNamer,
  hasColor,
  hasColorOptions,
  hasExactParams,
  lacksColor,
} from './__setup__/utils';
import { callTool, getToolNames, setupWebMcp } from './__setup__/webmcp';

const screenshotName = createScreenshotNamer();

test.use({
  ...devices['Desktop Chrome'],
  colorScheme: 'dark',
  viewport: { width: 1440, height: 810 },
});

// Tools on a saved palette are covered in user.spec.ts, which owns the Firebase mocks.
test('webmcp', async ({ browser }) => {
  const page = await createPage(browser, { setup: setupWebMcp, url: seedPalette });
  const ColorItem = page.getByTestId('ColorItem');
  const colorNames = page.locator('input[name^="color-name-"]');
  let previousUrl = '';

  /** Reads the palette first: ids are only accepted for colors the agent has seen as they are. */
  const getColorId = async (name: string) => {
    const { colors } = await callTool(page, 'get_palette');

    return colors.find(color => color.name === name)!.id;
  };

  await test.step('registers the tools', async () => {
    await expect
      .poll(() => getToolNames(page))
      .toEqual([
        'add_color',
        'create_palette',
        'export_palette',
        'get_palette',
        'remove_color',
        'update_color',
        'update_options',
        'update_palette',
      ]);
  });

  await test.step('reads the palette', async () => {
    const { colors, ok, url } = await callTool(page, 'get_palette');

    expect(ok).toBe(true);
    expect(colors.map(color => color.name)).toEqual(['Primary', 'Secondary', 'Tertiary']);
    expect(url).toBe(page.url());
  });

  await test.step('adds a color to the UI and the URL', async () => {
    const result = await callTool(page, 'add_color', { name: 'Agent', value: '#ff0044' });

    expect(result.ok).toBe(true);

    await expect(ColorItem).toHaveCount(4);
    await expect(ColorItem.last()).toHaveAttribute('aria-current', 'true');
    await expect(page).toHaveURL(hasColor('Agent'));

    await expect(page).toHaveScreenshot(screenshotName('added-color.png'));
  });

  await test.step('updates one color', async () => {
    const { ok } = await callTool(page, 'update_color', {
      group: 'brand',
      id: await getColorId('Agent'),
      name: 'Accent',
      overrides: { hueShift: 10 },
      value: 'oklch(70% 0.15 60)',
    });

    expect(ok).toBe(true);

    await expect(page).toHaveURL(hasColor('Accent', '70_0.15_60'));
    await expect(page).toHaveURL(hasColorOptions('Accent', { g: 'b', h: 10 }));
    await expect(page).toHaveURL(lacksColor('Agent'));
    await expect(ColorItem).toHaveCount(4);

    await expect(page).toHaveScreenshot(screenshotName('updated-color.png'));
  });

  await test.step('updates the options of every color', async () => {
    const { ok } = await callTool(page, 'update_options', { mode: 'dark', steps: 9 });

    expect(ok).toBe(true);

    await expect(page).toHaveURL(hasExactParams({ i: 9, m: 'd' }));

    await expect(page).toHaveScreenshot(screenshotName('updated-options.png'));
  });

  await test.step('refuses invalid input and changes nothing', async () => {
    const url = page.url();
    const { error, ok } = await callTool(page, 'update_options', { steps: 99 });

    expect(ok).toBe(false);
    expect(error).toContain('steps');
    expect(page.url()).toBe(url);
  });

  await test.step('refuses to overwrite a color the user just edited', async () => {
    const id = await getColorId('Primary');
    const input = page.getByLabel('Color value for Primary');

    await page.getByRole('button', { name: 'Select Primary' }).first().click();
    await input.fill('#ff0044');
    await input.blur();
    await expect(page).toHaveURL(hasColor('Primary', '63.27_0.254_19.9'));

    const { error, ok } = await callTool(page, 'update_color', { id, value: 'gray' });

    expect(ok).toBe(false);
    expect(error).toContain('Call get_palette');
    await expect(page).toHaveURL(hasColor('Primary', '63.27_0.254_19.9'));

    // Reading the palette again is the way out.
    const retry = await callTool(page, 'update_color', {
      id: await getColorId('Primary'),
      value: 'oklch(60% 0.21 150)',
    });

    expect(retry.ok).toBe(true);
    await expect(page).toHaveURL(hasColor('Primary', '60_0.21_150'));
  });

  await test.step('exports the palette', async () => {
    const { code, ok } = await callTool(page, 'export_palette', { format: 'css' });

    expect(ok).toBe(true);
    expect(code).toContain('--color-accent-500');
    expect(code).toContain(page.url());
  });

  await test.step('reorders, drops and adds colors in one edit', async () => {
    const result = await callTool(page, 'update_palette', {
      colors: [
        { id: await getColorId('Tertiary') },
        { id: await getColorId('Primary') },
        { name: 'New', value: 'oklch(80% 0.15 90)' },
      ],
      name: 'Agent Palette',
      preset: 'tailwind',
    });

    expect(result.ok).toBe(true);
    previousUrl = result.previousUrl;

    await expect(colorNames).toHaveCount(3);
    await expect(colorNames.nth(0)).toHaveValue('Tertiary');
    await expect(colorNames.nth(1)).toHaveValue('Primary');
    await expect(colorNames.nth(2)).toHaveValue('New');
    await expect(page.locator('input[name="palette-name"]')).toHaveValue('Agent Palette');
    await expect(page.getByRole('button', { name: 'Tailwind' })).toBeVisible();

    await expect(page).toHaveScreenshot(screenshotName('updated-palette.png'));
  });

  await test.step('undoes the edit with previousUrl', async () => {
    await page.goto(previousUrl);

    await expect(colorNames).toHaveCount(4);
    await expect(colorNames.nth(0)).toHaveValue('Primary');
    await expect(colorNames.nth(3)).toHaveValue('Accent');
    await expect(page).toHaveURL(previousUrl);
  });

  await test.step('refuses to edit or remove a locked color', async () => {
    const lock = page.getByRole('button', { name: 'Lock Accent' });
    const locked = await callTool(page, 'update_color', {
      id: await getColorId('Accent'),
      locked: true,
    });

    expect(locked.ok).toBe(true);
    await expect(lock).toHaveAttribute('aria-pressed', 'true');

    await page.reload();
    await expect.poll(() => getToolNames(page)).toHaveLength(8);
    await expect(lock).toHaveAttribute('aria-pressed', 'true');

    const url = page.url();
    const id = await getColorId('Accent');

    for (const result of [
      await callTool(page, 'update_color', { id, value: 'gray' }),
      await callTool(page, 'remove_color', { id }),
    ]) {
      expect(result.ok).toBe(false);
      expect(result.error).toContain('is locked');
    }

    expect(page.url()).toBe(url);

    const unlocked = await callTool(page, 'update_color', { id, locked: false });

    expect(unlocked.ok).toBe(true);
    await expect(lock).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('removes a color', async () => {
    const { ok } = await callTool(page, 'remove_color', { id: await getColorId('Accent') });

    expect(ok).toBe(true);

    await expect(ColorItem).toHaveCount(3);
    await expect(page).toHaveURL(lacksColor('Accent'));

    await expect(page).toHaveScreenshot(screenshotName('removed-color.png'));
  });

  await test.step('removes the tools outside the generator', async () => {
    await expect.poll(() => getToolNames(page)).toHaveLength(8);

    await page.getByRole('link', { name: 'My Palettes' }).click();
    await page.waitForURL(/\/palettes/);

    await expect.poll(() => getToolNames(page)).toEqual([]);
  });

  await page.close();
});
