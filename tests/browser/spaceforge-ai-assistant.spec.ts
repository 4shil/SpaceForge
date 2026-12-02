import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

test('assistant shows server connection state and does not claim geometry without a provider', async ({ page }) => {
  const externalRequests: string[] = [];
  page.on('request', request => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== 'http://127.0.0.1:4188') externalRequests.push(request.url());
  });
  await page.addInitScript(() => localStorage.setItem('hasSeenWelcome', 'true'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start with AI' }).click();
  await page.getByLabel('Project name').fill('Assistant Context Fixture');
  await page.getByLabel('Describe the home you have in mind').fill('A compact two-bedroom home with a bright kitchen.');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Plot width').fill('12');
  await page.getByLabel('Plot depth').fill('20');
  await page.getByLabel('Bedrooms').fill('2');
  await page.getByLabel('Bathrooms').fill('1');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Save brief & open plan' }).click();
  await expect(page).toHaveURL(/\/editor\?id=/);
  await page.getByRole('button', { name: 'SpaceForge workspace' }).click();
  await expect(page.getByText('Not configured')).toBeVisible();
  await expect(page.getByText(/Configure a provider in Settings/)).toBeVisible();
  await expect(page.locator('#assistant-prompt')).toBeDisabled();
  await expect(page.getByText(/Automatic geometry generation is planned for Phase 3/)).toBeVisible();
  await mkdir('docs/phase2', { recursive: true });
  await page.screenshot({ path: 'docs/phase2/assistant-unconfigured.png' });
  await page.getByRole('button', { name: 'Spatial context', exact: true }).click();
  await expect(page.getByText(/Plot boundary is not represented by native editor geometry/)).toBeVisible();
  expect(externalRequests).toEqual([]);
  const browserKeys = await page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter(key => /openai|gemini|spaceforge_ai/i.test(key)).map(key => [key, localStorage.getItem(key)])));
  expect(browserKeys).not.toMatch(/secret|AIza|sk-/i);
});
