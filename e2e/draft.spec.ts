import { devices, expect, test } from '@playwright/test';

import { seedPalette } from './__setup__/constants';
import { createPage } from './__setup__/page';
import { createScreenshotNamer } from './__setup__/utils';

const screenshotName = createScreenshotNamer();

test.use({
  ...devices['Desktop Chrome'],
  colorScheme: 'dark',
  viewport: { width: 1440, height: 810 },
});

test('draft', async ({ browser }) => {
  const page = await createPage(browser, { url: seedPalette });
  const scale = page.getByRole('group', { name: 'Secondary scale' });
  const draftCard = page.getByRole('group', { name: 'Secondary draft settings' });
  const historyLength = () => page.evaluate(() => window.history.length);

  await page.waitForLoadState('networkidle');

  await test.step('create a draft', async () => {
    await scale.getByRole('button', { name: 'Create draft of Secondary' }).click();

    await expect(draftCard).toHaveAttribute('aria-current', 'true');
    await expect(scale.getByTestId('DraftBar')).toBeVisible();

    await expect(page).toHaveScreenshot(screenshotName('draft-created.png'));
  });

  await test.step('tweaking it leaves the palette and history alone', async () => {
    const before = await historyLength();

    await draftCard.getByRole('slider', { name: 'Lightness' }).fill('0.7');
    await expect(draftCard.getByLabel('Color value for Secondary draft')).toHaveValue(
      /oklch\(70% /,
    );

    // The keyboard/pointer pause flushes on release; give it a chance to (wrongly) commit.
    await page.locator('[data-interacting="true"]').waitFor({ state: 'detached' });
    await expect(page).toHaveURL(new RegExp(`${seedPalette}$`));
    expect(await historyLength()).toBe(before);

    await expect(page).toHaveScreenshot(screenshotName('draft-edited.png'));
  });

  await test.step('charts show the original and the draft', async () => {
    await scale.getByRole('button', { name: 'View Charts' }).click();

    await expect(scale.getByRole('tab', { name: 'Chroma' }).first()).toBeVisible();

    await expect(page).toHaveScreenshot(screenshotName('draft-charts.png'));

    await scale.getByRole('button', { name: 'View Charts' }).click();
  });

  await test.step('it survives a reload', async () => {
    await page.reload();

    await expect(scale.getByTestId('DraftBar')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${seedPalette}$`));
  });

  await test.step('replace the original, then undo', async () => {
    await scale.getByRole('button', { name: 'Replace Secondary with its draft' }).click();

    await expect(page).toHaveURL(/\/Secondary-70_/);
    await expect(page.getByTestId('DraftBar')).toHaveCount(0);

    await expect(page).toHaveScreenshot(screenshotName('draft-replaced.png'));

    await page.goBack();

    await expect(page).toHaveURL(new RegExp(`${seedPalette}$`));
  });

  await test.step('discard leaves the palette alone', async () => {
    await scale.getByRole('button', { name: 'Create draft of Secondary' }).click();
    await scale.getByRole('button', { name: 'Discard Secondary draft' }).click();

    await expect(page.getByTestId('DraftBar')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${seedPalette}$`));
  });

  await test.step('add it to the palette, then undo', async () => {
    const colorNames = page.locator('input[name^="color-name-"]');

    await scale.getByRole('button', { name: 'Create draft of Secondary' }).click();
    await scale.getByRole('button', { name: 'Add Secondary draft to the palette' }).click();

    await expect(page.getByTestId('DraftBar')).toHaveCount(0);
    await expect(colorNames).toHaveCount(4);
    await expect(colorNames.nth(2)).toHaveValue('Secondary Copy');
    await expect(page).toHaveURL(/\/Secondary-[^/]+\/Secondary\+Copy-/);

    await expect(page).toHaveScreenshot(screenshotName('draft-added.png'));

    await page.goBack();

    await expect(colorNames).toHaveCount(3);
    await expect(page).toHaveURL(new RegExp(`${seedPalette}$`));
  });

  await page.close();
});
