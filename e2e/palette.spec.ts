import { devices, expect, type Page, test } from '@playwright/test';

import { collapseDuration, seedPalette } from './__setup__/constants';
import { createPage } from './__setup__/page';
import {
  closeToast,
  createScreenshotNamer,
  expectToast,
  hasColor,
  hasParams,
  readClipboard,
  scrollPanelToTop,
  scrollToTop,
} from './__setup__/utils';

const screenshotName = createScreenshotNamer();

let page: Page;

test.use({
  ...devices['Desktop Chrome'],
  colorScheme: 'dark',
  permissions: ['clipboard-read', 'clipboard-write'],
  viewport: {
    width: 1440,
    height: 810,
  },
});

test.beforeAll(async ({ browser }) => {
  page = await createPage(browser, { url: seedPalette });
});

test.afterAll(async () => {
  await page.close();
});

test('palette', async () => {
  let exportedCode = '';

  await test.step('resolves dark mode from the system preference', async () => {
    await expect(page.locator('html')).toHaveClass(/dark/);
  });

  await test.step('close sidebar and rename palette', async () => {
    await page.getByRole('button', { name: 'Toggle Sidebar' }).click();

    await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'closed');

    await scrollToTop(page);

    const nameInput = page.locator('input[name="palette-name"]');

    await nameInput.clear();
    await nameInput.fill('Design System');
    await nameInput.press('Enter');

    await expect(nameInput).toHaveValue('Design System');
    await expect(page).toHaveURL(hasParams({ name: 'Design System' }));

    await expect(page).toHaveScreenshot(screenshotName('rename-palette.png'));
  });

  await test.step('switch views', async () => {
    await page.getByRole('button', { name: 'Display Options' }).click();

    await expect(page).toHaveScreenshot(screenshotName('display-menu.png'));

    await page.getByRole('radio', { name: 'Grid' }).click();

    await expect(page).toHaveScreenshot(screenshotName('grid-view.png'));

    // Switch to Preview
    await page.getByRole('button', { name: 'Display Options' }).click();
    await page.getByRole('radio', { name: 'Preview' }).click();

    await expect(page).toHaveScreenshot(screenshotName('preview-view.png'));

    // Switch to list
    await page.getByRole('button', { name: 'Display Options' }).click();
    await page.getByRole('radio', { name: 'List' }).click();

    await expect(page).toHaveScreenshot(screenshotName('list-view.png'));
  });

  await test.step('switches to SRGB and keeps it across a reload', async () => {
    const displayButton = page.getByRole('button', { name: 'Display Options' });
    const badge = displayButton.locator('[data-invisible]');

    await expect(badge).toHaveAttribute('data-invisible', 'true');

    await displayButton.click();
    await page.getByRole('radio', { name: 'SRGB' }).click();

    await expect(page.locator('html')).toHaveAttribute('data-gamut', 'srgb');

    await page.reload();
    await page.waitForLoadState('networkidle');

    await expect(page.locator('html')).toHaveAttribute('data-gamut', 'srgb');
    await expect(badge).toHaveAttribute('data-invisible', 'false');

    await expect(page).toHaveScreenshot(screenshotName('srgb.png'));

    await displayButton.click();
    await page.getByRole('radio', { name: 'P3' }).click();

    await expect(page.locator('html')).toHaveAttribute('data-gamut', 'p3');
    await expect(badge).toHaveAttribute('data-invisible', 'true');
  });

  await test.step('opens color charts', async () => {
    await page.getByRole('button', { name: 'View Charts' }).first().click();
    await page.waitForTimeout(collapseDuration);

    await expect(page.getByRole('tab', { name: 'Chroma' })).toBeVisible();

    await expect(page).toHaveScreenshot(screenshotName('chroma-chart.png'));

    await page.getByRole('tab', { name: 'Lightness' }).click();

    await expect(page).toHaveScreenshot(screenshotName('lightness-chart.png'));

    await page.getByRole('tab', { name: 'Hue' }).click();

    await expect(page).toHaveScreenshot(screenshotName('hue-chart.png'));

    await page.getByRole('button', { name: 'View Charts' }).first().click();
  });

  await test.step('opens color info', async () => {
    await page.getByRole('button', { name: 'View color info' }).first().click();

    await expect(page.getByRole('columnheader', { name: 'APCA LC' })).toBeVisible();

    await expect(page).toHaveScreenshot(screenshotName('color-info.png'));

    await page.getByRole('button', { name: 'Close' }).click();

    await expect(page.getByRole('columnheader', { name: 'APCA LC' })).not.toBeVisible();
  });

  await test.step('opens contrast grid', async () => {
    await page.getByRole('button', { name: 'View Contrast Grid' }).first().click();

    await expect(page.getByRole('radio', { name: 'APCA' })).toBeChecked();

    await expect(page).toHaveScreenshot(screenshotName('contrast-grid.png'));

    await page.getByRole('button', { name: 'Close' }).click();

    await expect(page.getByRole('radio', { name: 'APCA' })).not.toBeVisible();
  });

  await test.step('select first color', async () => {
    await page.getByRole('button', { name: 'Select Primary' }).click();

    await page.waitForTimeout(collapseDuration);
    await scrollPanelToTop(page);

    await expect(page).toHaveScreenshot(screenshotName('select-primary.png'));
  });

  await test.step('copies a color without activating its card', async () => {
    await page
      .getByRole('group', { name: 'Secondary settings' })
      .getByRole('button', { name: 'Copy OKLCH code for Secondary' })
      .click();

    await expectToast(page);
    expect(await readClipboard(page)).toBe('oklch(60% 0.139 227)');
    await expect(page.getByRole('group', { name: 'Primary settings' })).toHaveAttribute(
      'aria-current',
      'true',
    );

    await expect(page).toHaveScreenshot(screenshotName('copy-color.png'));

    await closeToast(page);
  });

  await test.step('flags invalid text and accepts a color in the input', async () => {
    const input = page.getByLabel('Color value for Primary');

    await input.fill('nope');

    // Flagged after a pause in typing.
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(hasColor('Primary', '60_0.21_150'));
    // The whole page would absorb a border color within its diff allowance.
    await expect(page).toHaveScreenshot(screenshotName('invalid-color.png'));

    await input.fill('ff0044');

    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(hasColor('Primary', '63.27_0.254_19.9'));

    await input.blur();

    await expect(page).toHaveScreenshot(screenshotName('typed-color.png'));

    await page.goBack();

    await expect(page).toHaveURL(hasColor('Primary', '60_0.21_150'));
    await expect(input).toHaveValue('oklch(60% 0.210 150)');
  });

  await test.step('shows toast when clicking swatch to copy', async () => {
    await page
      .getByRole('button', { name: /^copy .* 500(,|$)/i })
      .first()
      .click();

    await expectToast(page);

    await expect(page).toHaveScreenshot(screenshotName('copy-swatch.png'));

    await closeToast(page);
  });

  await test.step('click Share button', async () => {
    await page.getByRole('button', { name: 'Share' }).click();

    await expectToast(page);

    await expect(page).toHaveScreenshot(screenshotName('share-palette-url.png'));

    await closeToast(page);
  });

  await test.step('opens export drawer with format tabs', async () => {
    await page.getByRole('button', { name: 'Export All' }).click();

    await expect(page.getByRole('tab', { name: 'Tailwind 4' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Tailwind 3' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'CSS', exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'SCSS', exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: /svg/i })).toBeVisible();

    await expect(page.getByRole('tab', { name: 'OKLCH' })).toBeVisible();
    await expect(page.getByRole('tab', { name: /hex/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'HSL' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'RGB' })).toBeVisible();

    await expect(page).toHaveScreenshot(screenshotName('export-palette.png'));
  });

  await test.step('switches between format tabs', async () => {
    await page.getByRole('tab', { name: 'CSS', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'CSS', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await page.getByRole('tab', { name: /hex/i }).click();
    await expect(page.getByRole('tab', { name: /hex/i })).toHaveAttribute('aria-selected', 'true');
  });

  await test.step('copies the export with a link to the palette', async () => {
    await page.getByRole('button', { name: 'Copy All (3)' }).click();
    await expectToast(page);

    exportedCode = await readClipboard(page);

    expect(exportedCode).toContain(page.url());

    await closeToast(page);

    // The link is the last line of the code.
    await page.locator('pre').evaluate(el => el.scrollIntoView({ block: 'end' }));
    await expect(page).toHaveScreenshot(screenshotName('export-link.png'));
  });

  await test.step('closes export drawer', async () => {
    await page.getByRole('button', { name: 'Close' }).click();

    await expect(page.getByRole('tab', { name: 'Tailwind 4' })).not.toBeVisible();
  });

  await test.step('reopens the palette from the exported link', async () => {
    const [link] = exportedCode.match(/https?:\/\/\S+/) ?? [];

    await page.goto('/about');
    await page.goto(link!);

    await expect(page.getByTestId('ColorItem')).toHaveCount(3);
    await expect(page.locator('input[name="palette-name"]')).toHaveValue('Design System');
  });
});
