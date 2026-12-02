import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('generates a validated native layout, supports discard, then applies editable geometry', async ({ page }) => {
  test.setTimeout(45_000);
  const project = JSON.parse(await readFile('tests/fixtures/connected-dimensions.openplan.json', 'utf8'));
  project.id = 'spaceforge-generation-browser';
  project.name = 'SpaceForge generation browser';
  project.floors = [structuredClone(project.floors[0])];
  project.floors[0].id = 'generation-floor';
  project.floors[0].name = 'Ground Floor';
  for (const key of ['walls', 'rooms', 'doors', 'windows', 'furniture', 'stairs', 'columns', 'measurements', 'annotations', 'textAnnotations', 'groups']) {
    if (Array.isArray(project.floors[0][key])) project.floors[0][key] = [];
  }
  project.designRequirements = {
    version: 1, prompt: 'A compact one-bedroom home', buildingType: 'single-family',
    plot: { width: 12, depth: 10, unit: 'm' }, bedrooms: 1, bathrooms: 1,
    kitchen: true, livingRoom: true, diningRoom: false, additionalRooms: [], orientation: 'south',
    preferences: { privacy: true, naturalLight: true, accessibility: false }, style: 'contemporary', referenceImageNames: [],
  };

  await page.goto('/editor');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import JSON', exact: true }).click();
  await (await chooser).setFiles({ name: 'spaceforge-generation.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
  await expect(page.getByRole('button', { name: project.name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'SpaceForge workspace', exact: true }).click();
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await page.getByRole('button', { name: 'Generate alternatives', exact: true }).click();
  await expect(page.getByRole('img', { name: '2D geometry preview' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Alternatives', exact: true }).click();
  await expect(page.getByText('Compare proposals')).toBeVisible();
  await expect(page.getByText(/coverage/).first()).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.screenshot({ path: 'docs/screenshots/phase4-alternatives-1366x768.png' });
  await page.getByRole('button', { name: 'Analysis', exact: true }).click();
  await expect(page.getByText('Layout analysis')).toBeVisible();
  await expect(page.getByText('Weighted score')).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.screenshot({ path: 'docs/screenshots/phase4-analysis-1366x768.png' });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: 'docs/screenshots/phase4-analysis-1920x1080.png' });
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Adjacency' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Adjacency' }).check();
  await expect(page.getByText(/spaces · \d+ walls · \d+ openings/).first()).toBeVisible();

  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(page.getByRole('img', { name: '2D geometry preview' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Generate alternatives', exact: true }).click();
  await expect(page.getByRole('img', { name: '2D geometry preview' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Apply design', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Design applied to the editor as one undoable change.' })).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Spatial context', exact: true }).click();
  const workspace = page.getByRole('complementary', { name: 'SpaceForge workspace' });
  await expect(workspace).toContainText('Kitchen');
  await expect(workspace).toContainText('Bedroom 1');
  await expect(page.locator('canvas[aria-label="Floor plan editor canvas"]')).toBeVisible();

  await page.getByRole('button', { name: '3D', exact: true }).click();
  const viewer3d = page.getByRole('region', { name: '3D floor plan viewer' });
  await expect(viewer3d).toBeVisible();
  await expect.poll(() => viewer3d.locator('canvas[data-rendered="true"]').count()).toBeGreaterThan(0);
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.locator('canvas[aria-label="Floor plan editor canvas"]')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: project.name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'SpaceForge workspace', exact: true }).click();
  await page.getByRole('button', { name: 'Spatial context', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'SpaceForge workspace' })).toContainText('Bedroom 1');

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON', exact: true }).click();
  const file = await (await download).path();
  expect(file).toBeTruthy();
  const saved = JSON.parse(await readFile(file!, 'utf8'));
  expect(saved.floors[0].walls.length).toBeGreaterThan(0);
  expect(saved.floors[0].doors.length).toBeGreaterThan(0);
  expect(saved.floors[0].windows.length).toBeGreaterThan(0);
});
