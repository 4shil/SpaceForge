import { expect, test, type Page } from '@playwright/test';

async function openSettings(page: Page, width: number) {
  if (width < 768) await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  await dialog.getByRole('button', { name: 'AI', exact: true }).click();
  return dialog;
}

for (const width of [1440, 390]) {
  test(`provider credentials stay server-side at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [], external: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).origin !== 'http://127.0.0.1:4188') external.push(request.url());
    });

    await page.goto('/editor');
    let dialog = await openSettings(page, width);
    await expect(dialog.getByRole('combobox', { name: 'Provider', exact: true })).toHaveValue('openai');
    await dialog.getByLabel('Provider API key', { exact: true }).fill('server-session-fixture');
    await dialog.getByLabel('Model identifier', { exact: true }).fill('manual-test-model');
    await expect(dialog.getByLabel('Provider API key', { exact: true })).toHaveValue('server-session-fixture');
    await expect(dialog.getByLabel('Model identifier', { exact: true })).toHaveValue('manual-test-model');

    // Editing settings alone must not make a provider request.
    await dialog.getByRole('button', { name: 'Save settings', exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText('Provider settings saved');
    await expect(dialog.getByLabel('Provider API key', { exact: true })).toHaveValue('');
    await expect(dialog.getByText(/Server session key:/)).toBeVisible();
    const browserData = await page.evaluate(() => JSON.stringify({ local: Object.keys(localStorage).map(key => [key, localStorage.getItem(key)]), session: Object.keys(sessionStorage) }));
    expect(browserData).not.toMatch(/server-session-fixture|secret|AIza|sk-/i);
    await testInfo.attach(`ai-settings-${width}`, { body: await page.screenshot(), contentType: 'image/png' });

    await page.reload();
    dialog = await openSettings(page, width);
    await expect(dialog.getByLabel('Provider API key', { exact: true })).toHaveValue('');
    await expect(dialog.getByLabel('Model identifier', { exact: true })).toHaveValue('manual-test-model');
    await expect(dialog.getByText(/Server session key:/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Remove settings', exact: true }).click();
    await expect(dialog.getByText(/Server session key:/)).toHaveCount(0);
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
  });
}
