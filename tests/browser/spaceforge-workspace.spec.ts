import { expect, test, type TestInfo } from '@playwright/test';
import { savedProjects } from './storage';

test('captures a local design brief and exposes truthful editor context', async ({ page }, testInfo: TestInfo) => {
  for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => localStorage.setItem('hasSeenWelcome', 'true'));
    if (viewport.width === 1366) await page.goto('/');
    else await page.reload();
    await expect(page.getByRole('heading', { name: 'SpaceForge', exact: true })).toBeVisible();
    await testInfo.attach(`dashboard-${viewport.width}x${viewport.height}`, {
      body: await page.screenshot(), contentType: 'image/png',
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await expect(page.getByRole('heading', { name: 'SpaceForge', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start with AI' }).click();
  await page.getByLabel('Project name').fill('Cedar Grove');
  await page.getByLabel('Describe the home you have in mind').fill('A calm two-bedroom home with a bright kitchen and private bedrooms.');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Plot width').fill('12');
  await page.getByLabel('Plot depth').fill('20');
  await page.getByLabel('Bedrooms').fill('2');
  await page.getByLabel('Bathrooms').fill('1');
  await page.getByLabel('Dining room').check();
  await page.getByLabel('Additional rooms').fill('home office');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Prioritize privacy between quiet and social spaces').check();
  await page.getByRole('button', { name: 'Save brief & open plan' }).click();

  await expect(page).toHaveURL(/\/editor\?id=/);
  await expect.poll(async () => Object.keys(await savedProjects(page)).length).toBe(1);
  const projects = await savedProjects(page);
  const saved = Object.values(projects)[0];
  expect(saved.name).toBe('Cedar Grove');
  expect(saved.designRequirements).toMatchObject({
    prompt: 'A calm two-bedroom home with a bright kitchen and private bedrooms.',
    bedrooms: 2,
    bathrooms: 1,
    plot: { width: 12, depth: 20, unit: 'm' },
    additionalRooms: ['home office'],
  });

  await page.getByRole('button', { name: 'SpaceForge workspace' }).click();
  await expect(page.getByLabel('Server access token (session only)')).toBeVisible();
  await expect(page.getByText(/compact snapshot of the active floor/)).toBeVisible();
  await page.getByLabel('Describe a change…').fill('Suggest a better living room position.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter the server access token to use AI assistance.');
  await page.getByRole('button', { name: 'Spatial context' }).click();
  const workspace = page.getByRole('complementary', { name: 'SpaceForge workspace' });
  await expect(workspace.getByText('Walls', { exact: true })).toBeVisible();
  await expect(workspace.getByText('Doors', { exact: true })).toBeVisible();
  await workspace.getByRole('button', { name: 'Layout', exact: true }).click();
  await workspace.getByRole('button', { name: 'Generate conceptual layout' }).click();
  await expect(workspace.getByRole('img', { name: 'Candidate preview' })).toBeVisible();
  await expect(workspace.locator('li').filter({ hasText: /not an architectural solver/i })).toBeVisible();
  await workspace.getByRole('button', { name: 'Accept candidate' }).click();
  await workspace.getByRole('button', { name: 'Spatial context' }).click();
  await expect(workspace.getByText('Walls', { exact: true }).locator('..')).toContainText(/[1-9]\d*/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(workspace.getByText('Walls', { exact: true }).locator('..')).toContainText('0');

  await page.getByRole('link', { name: 'Projects', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search projects' });
  await search.fill('Cedar');
  await expect(page.getByRole('link', { name: 'Cedar Grove', exact: true })).toBeVisible();
  await search.fill('no matching project');
  await expect(page.getByText('No projects match this search.')).toBeVisible();
});
