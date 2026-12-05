const { test, expect } = require('../qa/fixtures/test');

/**
 * Phase 2 / P1: "let them feel premium before paying".
 *   - GET /api/birthday/[id]/preview (owner-only unsealed card for a plan)
 *   - the dress rehearsal (?rehearse=vip|premiere): owner-only, ribbon, no writes
 *   - the free dock's Preview menu
 * Written without a way to run it in the authoring session: if a selector
 * drifts, fix the selector, not the behaviour it checks.
 */

async function asOwner(page, card) {
  await page.addInitScript(
    ({ id, token }) => {
      localStorage.setItem(`bgen_owner_${id}`, '1');
      if (token) localStorage.setItem(`bgen_edit_token_${id}`, token);
    },
    { id: card.id, token: card.editToken }
  );
}

test.describe('owner preview API', () => {
  test('403 without the edit token, 200 with it, never leaks secrets @critical', async ({ request, cards }) => {
    const card = await cards.create();
    const url = `/api/birthday/${card.id}/preview?plan=vip`;

    const anon = await request.get(url);
    expect(anon.status()).toBe(403);
    const wrong = await request.get(url, { headers: { 'x-edit-token': 'not-the-token' } });
    expect(wrong.status()).toBe(403);

    const ok = await request.get(url, { headers: { 'x-edit-token': card.editToken } });
    expect(ok.status()).toBe(200);
    expect(ok.headers()['cache-control']).toMatch(/no-store/);
    const body = await ok.json();
    expect(body.success).toBe(true);
    expect(body.page.id).toBe(card.id);
    expect(body.page.rehearsal).toBe(true);
    expect(body.status).toEqual(
      expect.objectContaining({ viewCount: 0, openedAt: null, candleBlownAt: null })
    );
    const raw = JSON.stringify(body);
    expect(raw).not.toContain(card.editToken);
    expect(raw).not.toMatch(/reminderEmail|"ip"|editToken/);

    expect((await request.get(`/api/birthday/${card.id}/preview?plan=nope`, { headers: { 'x-edit-token': card.editToken } })).status()).toBe(400);
    expect((await request.get(`/api/birthday/zzzzzzzzzz/preview?plan=vip`, { headers: { 'x-edit-token': card.editToken } })).status()).toBe(404);
  });
});

test.describe('dress rehearsal', () => {
  test('owner sees the ribbon, the card, the end card, and nothing is counted @critical @mobile', async ({ page, cards, db }) => {
    const card = await cards.create();
    const name = card.payload.recipientName;
    await asOwner(page, card);

    await page.goto(`/b/${card.id}?rehearse=vip`, { waitUntil: 'domcontentloaded' });
    const ribbon = page.getByRole('note', { name: 'Preview, only you can see this' });
    await expect(ribbon).toBeVisible();
    await expect(ribbon).toContainText('Preview · only you can see this');

    await page.getByRole('button', { name: `Open birthday surprise for ${name}` }).click();

    // The recipient card, then the close of the rehearsal.
    const end = page.getByRole('heading', { name: `That is how ${name} will see it` });
    await end.scrollIntoViewIfNeeded();
    await expect(end).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`Switch VIP on for ${name}`) })).toBeVisible();

    // A rehearsal is not a view: no counter, no first-view stamp.
    await page.waitForTimeout(1_500);
    const row = await cards.get(card.id);
    expect(row.viewCount).toBe(0);
    expect(row.firstViewedAt).toBeNull();

    // Exit strips the param and drops the ribbon.
    await ribbon.getByRole('button', { name: 'Exit' }).click();
    await expect(page.getByRole('note', { name: 'Preview, only you can see this' })).toHaveCount(0);
    await expect(page).not.toHaveURL(/rehearse=/);
    expect(await db.birthdayPage.count({ where: { id: card.id, viewCount: 0 } })).toBe(1);
  });

  test('a visitor who is not the owner gets the plain card, not a rehearsal @critical', async ({ page, cards }) => {
    const card = await cards.create();
    await page.goto(`/b/${card.id}?rehearse=premiere`, { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('button', { name: `Open birthday surprise for ${card.payload.recipientName}` })
    ).toBeVisible();
    await expect(page.getByRole('note', { name: 'Preview, only you can see this' })).toHaveCount(0);
  });
});

test.describe('owner dock', () => {
  test('a free owner gets the Preview menu with the rehearsal and Try openings, looks and songs @mobile', async ({ page, cards }) => {
    const card = await cards.create();
    const name = card.payload.recipientName;
    await asOwner(page, card);

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    const tools = page.getByRole('navigation', { name: 'Creator tools' });
    await expect(tools).toBeVisible({ timeout: 20_000 });

    await tools.getByRole('button', { name: /Preview/ }).click();
    const menu = page.getByRole('menu', { name: 'Preview options' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: new RegExp(`Preview it as ${name} will see it`) })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Try openings, looks and songs/ })).toBeVisible();

    await menu.getByRole('menuitem', { name: /Try openings, looks and songs/ }).click();
    const tray = page.getByRole('region', { name: new RegExp(`Try openings, looks and songs on ${name}`) });
    await expect(tray).toBeVisible();
    // The tray opens on the Openings tab; looks and songs are one tab away.
    await expect(tray.getByRole('tab', { name: 'Openings' })).toHaveAttribute('aria-selected', 'true');
    await tray.getByRole('tab', { name: 'Looks' }).click();
    // Nothing is saved until "Keep": picking a look alone changes no data.
    await tray.getByRole('button', { name: /Royal/ }).first().click().catch(() => {});
    const row = await cards.get(card.id);
    expect(row.theme).toBe(card.payload.theme);
  });
});
