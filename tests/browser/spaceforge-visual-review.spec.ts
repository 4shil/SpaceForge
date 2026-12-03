import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('visual review falls back to labelled deterministic inspection without a provider', async ({ page }) => {
  test.setTimeout(45_000);
  const project = JSON.parse(await readFile('tests/fixtures/connected-dimensions.openplan.json', 'utf8'));
  project.id = 'spaceforge-visual-review-browser';
  project.name = 'SpaceForge visual review browser';
  project.floors = [structuredClone(project.floors[0])];
  project.floors[0].id = 'visual-floor';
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
  await (await chooser).setFiles({ name: 'spaceforge-visual.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
  await expect(page.getByRole('button', { name: project.name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'SpaceForge workspace', exact: true }).click();
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await page.getByRole('button', { name: 'Generate alternatives', exact: true }).click();
  await expect(page.getByRole('img', { name: '2D geometry preview' })).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Visual review', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Inspect design', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Optimize with AI', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Inspect design', exact: true }).click();
  await expect(page.getByText(/Multimodal AI inspection is unavailable/)).toBeVisible({ timeout: 10_000 });
  const preview = page.getByRole('img', { name: 'Rendered candidate preview' });
  await expect(preview).toBeVisible();
  await preview.scrollIntoViewIfNeeded();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.screenshot({ path: 'docs/screenshots/phase5-visual-review-1366x768.png' });

  await page.getByRole('button', { name: 'Run deterministic inspection', exact: true }).click();
  await expect(page.getByText('Deterministic inspection (no AI)')).toBeVisible();
  await expect(page.getByText('Multimodal AI critique')).toHaveCount(0);
  await expect(page.getByText('No image was sent. This result uses measured geometry only.')).toBeVisible();
  await page.getByRole('button', { name: 'Discard review', exact: true }).click();
  await expect(page.getByText('Deterministic inspection (no AI)')).toHaveCount(0);
});
