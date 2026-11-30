const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');
const { test, expect } = require('../qa/fixtures/test');
const { DB_URL, repoRoot } = require('../qa/env');
const { priceOf } = require('../src/lib/pricing.js');

function runAnalyticsJson() {
  const output = execFileSync(
    process.execPath,
    [path.join('scripts', 'analytics.js'), '--json', '--days', '1'],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        PRISMA_DATABASE_URL: DB_URL,
        POSTGRES_URL: DB_URL,
      },
      encoding: 'utf8',
      timeout: 60_000,
    }
  );
  return JSON.parse(output);
}

test.describe('analytics', () => {
  test('CLI reports event-time shares, channel/source rows, and the legacy counter @critical', async ({
    request,
    cards,
    ip,
  }) => {
    const headers = { 'x-forwarded-for': ip };
    const card = await cards.create();
    const url = `/api/birthday/${card.id}/react`;

    await request.post(url, {
      headers,
      data: {
        type: 'share',
        channel: 'whatsapp',
        source: 'post_creation',
        sessionId: 'qa-analytics-session-a',
      },
    });
    await request.post(url, {
      headers,
      data: {
        type: 'share',
        channel: 'copy',
        source: 'post_creation',
        sessionId: 'qa-analytics-session-a',
      },
    });

    const report = runAnalyticsJson();

    expect(report.shareEvents).toBeTruthy();
    expect(Array.isArray(report.shareEvents.daily)).toBe(true);
    expect(Array.isArray(report.shareEvents.byChannel)).toBe(true);

    const whatsapp = report.shareEvents.byChannel.find(
      (row) => row.channel === 'whatsapp' && row.source === 'post_creation'
    );
    const copy = report.shareEvents.byChannel.find(
      (row) => row.channel === 'copy' && row.source === 'post_creation'
    );
    expect(whatsapp).toBeTruthy();
    expect(copy).toBeTruthy();
    expect(whatsapp.shares).toBeGreaterThanOrEqual(1);
    expect(copy.shares).toBeGreaterThanOrEqual(1);

    const today = report.shareEvents.daily[0];
    expect(today).toBeTruthy();
    expect(today.shares).toBeGreaterThanOrEqual(2);

    // Legacy counter is not used for the channel table, but must still be
    // reported for reconciliation.
    expect(report.legacyShareCounter).toBeGreaterThanOrEqual(2);
    expect(report.generatedAt).toBeTruthy();
  });

  test('CLI reports paid orders by tier and the plan-ladder funnels @critical', async ({ cards, db }) => {
    const premiere = priceOf('card_premiere', 'IN');
    const group = priceOf('group_card', 'INTL');
    await cards.createPaidPremiumOrder({ tier: 'card_premiere', amount: premiere.minor, currency: 'INR' });
    await cards.createPaidPremiumOrder({ tier: 'group_card', amount: group.minor, currency: 'USD' });

    const tag = `/qa-analytics-${Date.now().toString(36)}`;
    const events = [
      'pricing_view', 'pricing_view', 'pricing_tier_click',
      'plan_view', 'plan_select', 'upgrade_click', 'upgrade_success',
      'photo_cap_hit', 'photo_cap_upsell_click',
      'paywall_view', 'paywall_cta_click', 'checkout_start', 'premium_unlock',
      'reveal_gate_view', 'secret_gift_reveal', 'recipient_reply_click', 'recipient_remix_click',
    ];
    await db.supportEvent.createMany({ data: events.map((event) => ({ event, path: `${tag}#premiere` })) });

    try {
      const report = runAnalyticsJson();
      const m = report.monetization;
      expect(m).toBeTruthy();
      expect(m.windowDays).toBe(1);

      const premiereRow = m.paidOrders.find((r) => r.tier === 'card_premiere' && r.currency === 'INR');
      const groupRow = m.paidOrders.find((r) => r.tier === 'group_card' && r.currency === 'USD');
      expect(premiereRow?.paidOrders).toBeGreaterThanOrEqual(1);
      expect(premiereRow?.minor).toBeGreaterThanOrEqual(premiere.minor);
      expect(groupRow?.paidOrders).toBeGreaterThanOrEqual(1);
      expect(groupRow?.minor).toBeGreaterThanOrEqual(group.minor);
      expect(m.tierIntent.map((r) => r.tier)).toEqual(expect.arrayContaining(['card_premiere', 'group_card']));

      expect(m.funnels.pricing.map((r) => r.step)).toEqual(['pricing_view', 'pricing_tier_click', 'card_created']);
      expect(m.funnels.upgrade.map((r) => r.step)).toEqual(['plan_view', 'plan_select', 'upgrade_click', 'upgrade_success']);
      expect(m.funnels.photoCap.map((r) => r.step)).toEqual(['photo_cap_hit', 'photo_cap_upsell_click']);
      expect(m.funnels.paywall.map((r) => r.step)).toEqual(['paywall_view', 'paywall_cta_click', 'checkout_start', 'premium_unlock']);
      for (const rows of Object.values(m.funnels)) {
        expect(rows[0].count).toBeGreaterThanOrEqual(1);
        expect(rows[0].pctOfFirst).toBe(100);
        for (const row of rows.slice(1)) expect(typeof row.pctOfPrevious === 'number' || row.pctOfPrevious === null).toBe(true);
      }
      expect(m.upgradeByPlan.premiere.upgrade_success).toBeGreaterThanOrEqual(1);
      expect(m.premiereEngagement.map((r) => r.event)).toEqual([
        'reveal_gate_view', 'voice_note_play', 'film_open', 'secret_gift_reveal',
      ]);
      expect(m.recipientCtas.reply).toBeGreaterThanOrEqual(1);
      expect(m.recipientCtas.remix).toBeGreaterThanOrEqual(1);

      // The support window follows --days, so today's events are in it.
      expect(report.supportEvents.map((r) => r.event)).toEqual(expect.arrayContaining(['plan_select', 'premium_unlock']));
    } finally {
      await db.supportEvent.deleteMany({ where: { path: `${tag}#premiere` } });
    }
  });

  test('CLI explains a missing database instead of crashing @smoke', async () => {
    // An unreachable *local* URL: never fall back to the developer's .env.
    const result = spawnSync(process.execPath, [path.join('scripts', 'analytics.js'), '--json'], {
      cwd: repoRoot,
      env: { ...process.env, PRISMA_DATABASE_URL: '', POSTGRES_URL: 'postgresql://qa:qa@127.0.0.1:1/none' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(result.status).toBe(1);
    expect(result.stdout.trim()).toBe('');
    expect(result.stderr).toContain('analytics needs a database');
    expect(result.stderr).not.toMatch(/\n\s+at .+\(/); // no stack trace
  });
});
