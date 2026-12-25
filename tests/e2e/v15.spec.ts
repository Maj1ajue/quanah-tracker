import { expect, test } from '@playwright/test';

test('v1.5.0：多次刷怪汇总、凶星普通难度与金票三连特殊开箱', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('/');
  const resetStatus = await page.evaluate(async () => {
    const reset = await fetch('/api/data/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmation: '清除' }),
    });
    const inventory = await fetch('/api/inventory', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entries: [
          { resourceId: 'silver-ticket', quantity: 100 },
          { resourceId: 'gold-ticket', quantity: 100 },
          { resourceId: 'quanah-eternal-armor-box', quantity: 0 },
        ],
      }),
    });
    return { reset: reset.status, inventory: inventory.status };
  });
  expect(resetStatus).toEqual({ reset: 200, inventory: 200 });

  await page.reload();
  await expect(page.locator('.stage-button.active')).toHaveText('3-3');
  await expect(page.locator('.mode-chip.active')).toHaveText('独立刷怪');
  await expect(page.locator('.start-card h2')).toHaveText('记录多次刷怪汇总');
  await expect(page.locator('.activity-option').filter({ hasText: '刷怪' })).toContainText('多次刷怪模式');
  await expect(page.getByLabel('实际用时分钟数')).toHaveValue('');
  await expect(page.getByLabel('实际用时额外秒数')).toHaveValue('');
  await expect(page.getByText('可选实际用时', { exact: false }).first()).toContainText('不设上限');

  // 多次刷怪：不填可选实际用时，结束后统一记录一次总击杀与总掉落。
  await page.getByLabel('击杀数量').fill('4321');
  await page.getByRole('button', { name: /记下本批汇总，继续补录/ }).click();
  await page.waitForSelector('.loot-editor');
  await expect(page.locator('[data-testid="session-timer"]')).toHaveText('未记录');
  await expect(page.locator('.timer-head h2')).toContainText('多次刷怪汇总已记下');
  await page.getByLabel('Q币 单颗', { exact: true }).fill('123');
  await page.getByRole('button', { name: '保存本局记录' }).click();
  await expect(page.getByText('本局记录已保存。')).toBeVisible();
  await page.getByRole('button', { name: /确认结算/ }).click();
  await expect(page.locator('.status-completed').first()).toBeVisible();
  await expect(page.locator('.rate-card')).toContainText('不计算每分钟均产');
  const hunt = await page.evaluate(async () => {
    const data = await (await fetch('/api/sessions')).json();
    return data.sessions.find((item: { activity: string; status: string }) =>
      item.activity === 'hunt' && item.status === 'completed',
    );
  });
  expect(hunt).toMatchObject({ actualMs: null, effectiveSeconds: null, monsterKills: 4321 });
  expect(hunt.loot.find((line: { resourceId: string; variantId: string }) =>
    line.resourceId === 'qcoin' && line.variantId === 'qcoin-1',
  )?.quantity).toBe(123);

  // 凶星·普通：1 金票/次，48 次默认自动 48，手动实际门票 16，上四箱 1。
  await page.goto('/#/boss');
  await expect(page.getByRole('heading', { name: '每一次通关，都有据可查。' })).toBeVisible();
  await page.getByLabel('BOSS', { exact: true }).selectOption('malefic-star');
  await expect(page.getByLabel('BOSS难度')).toHaveValue('normal');
  await expect(page.getByLabel('BOSS难度').locator('option')).toHaveText([
    '普通（1 金票/次）',
    '困难（3 金票/次）',
  ]);
  await expect(page.locator('.boss-drop-name strong')).toHaveText([
    '永恒混沌漆黑饰品箱',
    '辉耀箱子：上四',
    'Q币 ×10',
    '生命研磨石 / 磨刀石',
    '马牌碎片',
  ]);
  await expect(page.locator('.boss-drop-row').filter({ hasText: '索尔艾尔达碎片' })).toHaveCount(0);
  await page.getByLabel('通过次数', { exact: true }).fill('48');
  await expect(page.getByLabel('实际门票消耗').locator('xpath=..')).toContainText('留空自动 = 48');
  await page.getByLabel('实际门票消耗').fill('16');
  await page.getByLabel('BOSS掉落 辉耀箱子：上四 数量').fill('1');
  await page.getByRole('button', { name: '保存 BOSS 记录为待确认' }).click();
  const maleficCard = page.locator('.boss-record-card').filter({ hasText: '灿烂的凶星 · 普通' }).first();
  await expect(maleficCard).toContainText('待确认');
  await maleficCard.getByRole('button', { name: '确认结算' }).click();
  await expect(maleficCard).toContainText('已完成');
  await expect.poll(async () =>
    page.evaluate(async () => {
      const stats = await (await fetch('/api/boss/stats')).json();
      return stats.difficultyGroups.find((group: { key: string }) => group.key === 'malefic-star|normal');
    }),
  ).toMatchObject({
    clears: 48,
    goldTickets: 16,
    totalQuantity: 1,
  });
  await expect(page.locator('.boss-drop-stats-table tbody tr').filter({ hasText: '辉耀箱子：上四' }).first())
    .toContainText('0.0208');

  // 三金票统一池：混沌漆黑饰品箱逐个手动自选、巨型水晶块 ×100，以及各项零掉落展示。
  await page.getByLabel('BOSS', { exact: true }).selectOption('kalos');
  await expect(page.getByLabel('BOSS难度')).toHaveValue('extreme');
  await expect(page.locator('.boss-drop-name strong')).toHaveText([
    '辉耀箱子：下三',
    'Q币 ×10',
    '混沌漆黑饰品箱',
    '巨型奎纳水晶块',
    '生命研磨石 / 磨刀石',
    '马牌碎片',
  ]);
  await page.getByLabel('BOSS掉落 Q币 ×10 数量').fill('1');
  await page.getByLabel('BOSS掉落 混沌漆黑饰品箱 数量').fill('2');
  await expect(page.locator('.boss-box-choice')).toHaveCount(7);
  await page.getByRole('button', { name: '自选 Berserked（狂暴） 增加', exact: true }).click();
  await page.getByRole('button', { name: '自选 Dreamy Belt（梦幻腰带） 增加', exact: true }).click();
  await expect(page.locator('.boss-box-chooser-head')).toContainText('已选 2 / 2');
  await page.getByLabel('BOSS掉落 巨型奎纳水晶块 数量').fill('1');
  await page.getByRole('button', { name: '保存 BOSS 记录为待确认' }).click();
  const kalosCard = page.locator('.boss-record-card').filter({ hasText: '监视者卡尔洛斯 · 极限' }).first();
  await expect(kalosCard).toContainText('狂暴 +1、梦幻腰带 +1');
  await kalosCard.getByRole('button', { name: '确认结算' }).click();
  await expect(kalosCard).toContainText('已完成');
  const outcome = await page.evaluate(async () => {
    const inventory = await (await fetch('/api/inventory')).json();
    const stats = await (await fetch('/api/boss/stats')).json();
    const quantity = (resourceId: string, variantId: string | null = null) =>
      inventory.entries.find((entry: { resourceId: string; variantId: string | null }) =>
        entry.resourceId === resourceId && (entry.variantId ?? null) === variantId,
      )?.quantity ?? 0;
    return {
      gold: quantity('gold-ticket'),
      qcoin10: quantity('qcoin', 'qcoin-10'),
      qcoin100: quantity('qcoin', 'qcoin-100'),
      berserked: quantity('berserked'),
      dreamy: quantity('dreamy-belt'),
      box: quantity('chaotic-pitched-accessory-box'),
      mass: quantity('giant-quanah-crystal-mass'),
      group: stats.difficultyGroups.find((item: { key: string }) => item.key === 'kalos|extreme'),
    };
  });
  expect(outcome).toMatchObject({
    gold: 81, qcoin10: 1, qcoin100: 1, berserked: 1, dreamy: 1, box: 0, mass: 0,
  });
  expect(outcome.group.drops.map((drop: { resourceId: string; quantity: number }) =>
    [drop.resourceId, drop.quantity],
  )).toEqual([
    ['advanced-quanah-eternal-armor-box', 0],
    ['qcoin', 10],
    ['chaotic-pitched-accessory-box', 2],
    ['giant-quanah-crystal-mass', 1],
    ['grindstone-of-life', 0],
    ['mapae-fragment', 0],
  ]);
  await expect(page.locator('.boss-stat-group').filter({ hasText: '监视者卡尔洛斯 · 极限' }))
    .toContainText('辉耀箱子：下三');

  // 现有资源中使用特殊掉落：混沌饰品箱必须自选，巨型水晶块每 1 个给 100 Q币。
  const stockStatus = await page.evaluate(async () => {
    const response = await fetch('/api/inventory', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entries: [
          { resourceId: 'chaotic-pitched-accessory-box', quantity: 2 },
          { resourceId: 'giant-quanah-crystal-mass', quantity: 2 },
        ],
      }),
    });
    return response.status;
  });
  expect(stockStatus).toBe(200);
  await page.goto('/#/inventory');
  await page.getByRole('button', { name: '使用 混沌漆黑饰品箱', exact: true }).click();
  await expect(page.getByText('混沌漆黑饰品箱不是系统随机分配。', { exact: false })).toBeVisible();
  await page.getByLabel('混沌漆黑饰品箱自选奖励').selectOption('magic-eyepatch');
  await page.getByLabel('使用数量', { exact: true }).fill('1');
  await page.getByRole('button', { name: '确认使用', exact: true }).click();
  await expect(page.getByText(/获得 蕴藏魔力的眼罩 × 1/)).toBeVisible();
  await expect(page.getByLabel('现有 蕴藏魔力的眼罩 数量')).toHaveValue('1');
  await page.getByRole('button', { name: '使用 巨型奎纳水晶块', exact: true }).click();
  await page.getByLabel('使用数量', { exact: true }).fill('2');
  await expect(page.getByText(/本次预计获得 200 Q币/)).toBeVisible();
  await page.getByRole('button', { name: '确认使用', exact: true }).click();
  await expect(page.getByText(/获得 Q币 × 200/)).toBeVisible();
  await expect(page.getByLabel('现有 Q币 ×100', { exact: true })).toHaveValue('3');
  const finalStock = await page.evaluate(async () => {
    const inventory = await (await fetch('/api/inventory')).json();
    const qty = (resourceId: string, variantId: string | null = null) =>
      inventory.entries.find((entry: { resourceId: string; variantId: string | null }) =>
        entry.resourceId === resourceId && (entry.variantId ?? null) === variantId,
      )?.quantity ?? 0;
    const ledger = await (await fetch('/api/inventory/ledger')).json();
    return {
      box: qty('chaotic-pitched-accessory-box'),
      mass: qty('giant-quanah-crystal-mass'),
      magic: qty('magic-eyepatch'),
      qcoin100: qty('qcoin', 'qcoin-100'),
      rewardQcoin: ledger.entries.find((entry: { resourceId: string }) => entry.resourceId === 'qcoin').rewardAcquired,
    };
  });
  expect(finalStock).toEqual({ box: 1, mass: 0, magic: 1, qcoin100: 3, rewardQcoin: 200 });
});
