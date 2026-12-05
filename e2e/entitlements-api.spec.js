const { test, expect } = require('../qa/fixtures/test');
const { PHOTO_URL, testGrant, uploadVoice, TINY_WEBM } = require('../qa/helpers/api');
const { BASE_URL } = require('../qa/env');

/**
 * Entitlements and the server contracts behind the plan ladder
 * (.revamp/contracts.md §4 and §13). Pure API: no browser.
 */

const DAY = 24 * 60 * 60 * 1000;

function futureIso(days = 3) {
  return new Date(Date.now() + days * DAY).toISOString();
}

test.describe('entitlements API', () => {
  test('test-mode grants only ever move a card up the ladder @critical', async ({
    request,
    cards,
    db,
    ip,
  }) => {
    const card = await cards.create();

    const premiere = await testGrant(request, ip, card.id, 'card_premiere');
    expect(premiere.testMode).toBe(true);
    expect(premiere.tier).toBe('card_premiere');
    expect(premiere.plan).toBe('premiere');
    let row = await db.birthdayPage.findUnique({ where: { id: card.id } });
    expect(row.plan).toBe('premiere');
    expect(row.isVip).toBe(true);
    expect(row.isVipPro).toBe(true);
    expect(row.isGroup).toBe(false);

    // A later (cheaper) VIP grant never downgrades the card.
    const vip = await testGrant(request, ip, card.id, 'card_vip');
    expect(vip.plan).toBe('premiere');
    row = await db.birthdayPage.findUnique({ where: { id: card.id } });
    expect(row.plan).toBe('premiere');

    // Group sits above Premiere and turns the wall on.
    const group = await testGrant(request, ip, card.id, 'group_card');
    expect(group.plan).toBe('group');
    row = await db.birthdayPage.findUnique({ where: { id: card.id } });
    expect(row.plan).toBe('group');
    expect(row.isGroup).toBe(true);
    expect(row.isVip).toBe(true);
  });

  test('GET /api/birthday/[id] gates a free card and returns the owner block only with the edit token @critical', async ({
    request,
    cards,
    ip,
  }) => {
    const headers = { 'x-forwarded-for': ip };
    const voice = await uploadVoice(request, ip);
    const card = await cards.create({
      theme: 'royal',
      music: 'musicbox',
      photos: [PHOTO_URL, PHOTO_URL, PHOTO_URL, PHOTO_URL, PHOTO_URL],
      voiceUrl: voice.url,
      revealAt: futureIso(3),
      secretGift: 'QA: dinner is on me',
    });

    const res = await request.get(`/api/birthday/${card.id}`, { headers });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    const page = body.page;
    // Paid looks resolve to the free fallback; saved inputs stay saved.
    expect(page.theme).toBe('fun');
    expect(page.music).toBe('classic');
    expect(page.plan).toBe('free');
    expect(page.isVip).toBe(false);
    expect(body.photos).toHaveLength(3);
    expect(body.lockedCount).toBe(2);
    expect(page.photosCount).toBe(5);
    expect(page.voiceUrl).toBeNull();
    expect(page.revealAt).toBeNull();
    expect(page.secretGift).toBeNull();
    expect(page.sealed).toBe(false);
    expect(page.saved).toMatchObject({ voice: true, reveal: true, secretGift: true });

    // The allowlist never leaks private fields, and there is no owner block.
    for (const key of ['editToken', 'reminderEmail', 'reminderPhone', 'ipAddress', 'source', 'firstViewedAt', 'candleBlownAt']) {
      expect(page, `clientPage must not expose ${key}`).not.toHaveProperty(key);
    }
    expect(body.owner).toBeUndefined();

    const wrong = await request.get(`/api/birthday/${card.id}`, {
      headers: { ...headers, 'x-edit-token': 'f'.repeat(48) },
    });
    expect((await wrong.json()).owner).toBeUndefined();

    const owned = await request.get(`/api/birthday/${card.id}`, {
      headers: { ...headers, 'x-edit-token': card.editToken },
    });
    const ownerBody = await owned.json();
    expect(ownerBody.owner).toBeTruthy();
    expect(ownerBody.owner).toMatchObject({
      firstViewedAt: null,
      candleBlownAt: null,
      viewCount: 0,
      loves: 0,
      voiceUrl: voice.url,
      secretGift: 'QA: dinner is on me',
    });
    expect(ownerBody.owner.revealAt).toBeTruthy();
    // The owner still sees the free-card gating on the page itself.
    expect(ownerBody.page.voiceUrl).toBeNull();
  });

  test('candle reactions stamp candleBlownAt exactly once @critical', async ({
    playwright,
    request,
    cards,
    db,
    ip,
  }) => {
    const card = await cards.create();
    const url = `/api/birthday/${card.id}/react`;
    const headers = { 'x-forwarded-for': ip };

    const first = await request.post(url, { headers, data: { type: 'candle' } });
    expect(first.status()).toBe(200);
    expect((await first.json()).duplicate).toBe(false);

    const stamped = (await db.birthdayPage.findUnique({ where: { id: card.id } })).candleBlownAt;
    expect(stamped).toBeTruthy();

    // Same browser: the cookie short-circuits.
    const again = await request.post(url, { headers, data: { type: 'candle' } });
    expect((await again.json()).duplicate).toBe(true);

    // Another browser later: the first blow wins.
    const other = await playwright.request.newContext({ baseURL: BASE_URL });
    try {
      const later = await other.post(url, { headers, data: { type: 'candle' } });
      expect((await later.json()).duplicate).toBe(true);
    } finally {
      await other.dispose();
    }

    const after = await db.birthdayPage.findUnique({ where: { id: card.id } });
    expect(after.candleBlownAt.getTime()).toBe(stamped.getTime());
    // A candle is not a view or a love.
    expect(after.viewCount).toBe(0);
    expect(after.loves).toBe(0);
  });

  test('scheduled delivery is Premiere-only, except legacy VIP cards @critical', async ({
    request,
    cards,
    db,
    ip,
  }) => {
    const headers = { 'x-forwarded-for': ip };
    const schedule = (card) =>
      request.post('/api/delivery', {
        headers,
        data: {
          pageId: card.id,
          editToken: card.editToken,
          scheduledAt: futureIso(2),
          timezone: 'Asia/Kolkata',
          creatorEmail: 'qa-delivery@example.com',
        },
      });

    const vipCard = await cards.create();
    await testGrant(request, ip, vipCard.id, 'card_vip');
    const vipRes = await schedule(vipCard);
    expect(vipRes.status()).toBe(402);
    expect(await vipRes.json()).toMatchObject({ success: false, code: 'needs_premiere' });
    expect(await db.cardDelivery.count({ where: { pageId: vipCard.id } })).toBe(0);

    // A card that was paid before plans existed (plan null, VIP flags) keeps it.
    const legacy = await cards.create();
    await db.birthdayPage.update({
      where: { id: legacy.id },
      data: { plan: null, isVip: true, isVipPro: true },
    });
    const legacyRes = await schedule(legacy);
    expect(legacyRes.status()).toBe(200);
    expect((await legacyRes.json()).success).toBe(true);
    expect(await db.cardDelivery.count({ where: { pageId: legacy.id } })).toBe(1);

    const premiere = await cards.create();
    await testGrant(request, ip, premiere.id, 'card_premiere');
    expect((await schedule(premiere)).status()).toBe(200);

    // The free card is gated too, and ownership is still checked first.
    const free = await cards.create();
    expect((await schedule(free)).status()).toBe(402);
    const forged = await request.post('/api/delivery', {
      headers,
      data: { pageId: premiere.id, editToken: 'f'.repeat(48), scheduledAt: futureIso(2), creatorEmail: 'qa@example.com' },
    });
    expect(forged.status()).toBe(403);
  });

  test('upload rejects SVG and stores voice notes under voice/ @critical', async ({
    request,
    ip,
  }) => {
    const headers = { 'x-forwarded-for': ip };

    for (const file of [
      { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') },
      // Renamed markup is still markup.
      { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('<svg onload="alert(1)"/>') },
    ]) {
      const res = await request.post('/api/upload', { headers, multipart: { file } });
      expect(res.status(), file.name).toBe(400);
      expect((await res.json()).error).toMatch(/Unsupported file format/i);
    }

    const voice = await request.post('/api/upload', {
      headers,
      multipart: {
        kind: 'voice',
        file: { name: 'qa-voice.webm', mimeType: 'audio/webm;codecs=opus', buffer: TINY_WEBM },
      },
    });
    expect(voice.status()).toBe(200);
    const body = await voice.json();
    expect(body.success).toBe(true);
    expect(body.kind).toBe('voice');
    expect(decodeURIComponent(body.url)).toMatch(/voice\/[A-Za-z0-9._-]+/);

    // A photo is not a voice note.
    const wrongKind = await request.post('/api/upload', {
      headers,
      multipart: {
        kind: 'voice',
        file: { name: 'qa.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') },
      },
    });
    expect(wrongKind.status()).toBe(400);
    expect((await wrongKind.json()).error).toMatch(/Unsupported file format/i);

    // The stored note is served back (dev/QA store) with an audio type.
    const served = await request.get(body.url.replace(/^https?:\/\/[^/]+/, ''));
    expect(served.status()).toBe(200);
    expect(served.headers()['content-type']).toContain('audio/');
  });

  test('group wish moderation hides a wish from the public wall @critical', async ({
    request,
    cards,
    ip,
  }) => {
    const headers = { 'x-forwarded-for': ip };
    const card = await cards.create();

    // Wishes need a group card.
    const notGroup = await request.post('/api/group-wishes', {
      headers,
      data: { pageId: card.id, name: 'QA Friend', message: 'Too early' },
    });
    expect(notGroup.status()).toBe(404);

    await testGrant(request, ip, card.id, 'group_card');

    const add = async (name, message) => {
      const res = await request.post('/api/group-wishes', { headers, data: { pageId: card.id, name, message } });
      expect(res.status()).toBe(200);
      return (await res.json()).wish;
    };
    const kept = await add('QA Neha', 'Best boss ever!');
    const hidden = await add('QA Spam', 'Buy followers now');

    const publicList = async () => (await (await request.get(`/api/group-wishes?pageId=${card.id}`)).json());
    let list = await publicList();
    expect(list.count).toBe(2);

    const forged = await request.patch('/api/group-wishes', {
      headers: { ...headers, 'x-edit-token': 'f'.repeat(48) },
      data: { pageId: card.id, wishId: hidden.id, hidden: true },
    });
    expect(forged.status()).toBe(403);

    const hide = await request.patch('/api/group-wishes', {
      headers: { ...headers, 'x-edit-token': card.editToken },
      data: { pageId: card.id, wishId: hidden.id, hidden: true },
    });
    expect(hide.status()).toBe(200);
    expect(await hide.json()).toMatchObject({ success: true, wish: { id: hidden.id, hidden: true } });

    list = await publicList();
    expect(list.count).toBe(1);
    expect(list.wishes.map((w) => w.id)).toEqual([kept.id]);
    expect(JSON.stringify(list)).not.toContain('Buy followers');

    // The owner still sees it, flagged.
    const owner = await (await request.get(`/api/group-wishes?pageId=${card.id}`, {
      headers: { 'x-edit-token': card.editToken },
    })).json();
    expect(owner.isOwner).toBe(true);
    expect(owner.hiddenCount).toBe(1);
    expect(owner.wishes.find((w) => w.id === hidden.id)?.hidden).toBe(true);
  });

  test('track route stores plan_select amounts and rejects unknown events @critical', async ({
    request,
    db,
    ip,
  }) => {
    const headers = { 'x-forwarded-for': ip };
    const path = `/qa-entitlements-${Date.now().toString(36)}`;

    try {
      const ok = await request.post('/api/support/track', {
        headers,
        data: { event: 'plan_select', amount: 99, path },
      });
      expect(ok.status()).toBe(200);

      // View-type events never store an amount.
      const view = await request.post('/api/support/track', {
        headers,
        data: { event: 'plan_view', amount: 99, path },
      });
      expect(view.status()).toBe(200);

      const unknown = await request.post('/api/support/track', {
        headers,
        data: { event: 'plan_selected_typo', amount: 99, path },
      });
      expect(unknown.status()).toBe(400);

      await expect
        .poll(() => db.supportEvent.count({ where: { path } }), { timeout: 12_000 })
        .toBe(2);
      const select = await db.supportEvent.findFirst({ where: { path, event: 'plan_select' } });
      expect(select.amount).toBe(99);
      const viewRow = await db.supportEvent.findFirst({ where: { path, event: 'plan_view' } });
      expect(viewRow.amount).toBeNull();
      expect(await db.supportEvent.count({ where: { path, event: 'plan_selected_typo' } })).toBe(0);
    } finally {
      await db.supportEvent.deleteMany({ where: { path } });
    }
  });
});
