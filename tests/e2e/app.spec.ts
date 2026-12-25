import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

async function chooseGoalResource(page: Page, name: string) {
  await page.getByRole('combobox', { name: '目标物品', exact: true }).click();
  await page.getByRole('option', { name }).click();
}

test.describe.serial('Quanah Tracker 需求修订后的完整流程', () => {
  test('刷怪补录、分解、统计、截图导入、装备方案与无上限爬塔', async ({ page }) => {
    const externalRequests: string[] = [];
    const runtimeErrors: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith('http') && url.hostname !== '127.0.0.1') {
        externalRequests.push(request.url());
      }
    });
    page.on('pageerror', (error) => runtimeErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') runtimeErrors.push(message.text());
    });
    page.on('dialog', (dialog) => dialog.accept());

    await page.goto('/');
    await expect(page).toHaveTitle(/Quanah Tracker/);
    await expect(page.locator('.brand')).toContainText('Quanah Tracker');
    await expect(page.locator('.brand')).toContainText('Q区资源记录台');
    await expect(page.locator('.topbar-crumb')).toContainText('QUANAH TRACKER');
    await expect(page.locator('.sidebar-foot')).toContainText('GMS QUANAH WORLD');
    await expect(page.locator('.seal-core')).toContainText('GMS Quanah World');
    await expect(page.getByRole('timer')).toContainText('Q区结束还剩');
    await expect(page.getByText('刷怪结束后补录 · 最长 30 分钟')).toHaveCount(0);
    await expect(page.getByText('爬塔计时 · 手动结束 · 不设上限')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '把每一局，算清楚。' })).toBeVisible();
    const minutesInput = page.getByLabel('实际用时分钟数');
    await minutesInput.fill('123');
    await expect(minutesInput).toHaveValue('123');
    await expect(minutesInput).not.toHaveAttribute('max', /.*/);
    await minutesInput.fill('45');
    await expect(minutesInput).toHaveValue('45');
    await minutesInput.fill('0');
    await page.getByRole('button', { name: '1-2', exact: true }).click();
    await page.reload();
    await expect(page.getByRole('heading', { name: '把每一局，算清楚。' })).toBeVisible();
    await expect(page.getByRole('button', { name: '1-2', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.locator('.activity-option').filter({ hasText: '爬塔' }).click();
    await expect(page.getByRole('button', { name: '1-2', exact: true })).toHaveCount(0);
    await page.locator('.activity-option').filter({ hasText: '刷怪' }).click();
    await expect(page.getByRole('button', { name: '1-2', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('.loadout-card')).toHaveCount(3);
    await expect(page.getByText('单刷', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '1-2', exact: true }).click();
    await page.getByRole('button', { name: '双人组队', exact: true }).click();
    await page.getByLabel('实际用时分钟数').fill('0');
    await page.getByLabel('实际用时额外秒数').fill('5');
    await page.getByLabel('击杀数量').fill('100');
    await page.getByLabel('用时取整单位（秒）').fill('5');
    await page.getByRole('button', { name: /记下本批汇总，继续补录/ }).click();
    await page.waitForURL(/#\/session\//);
    await expect(page.locator('.timer-pending')).toBeVisible();
    await expect(page.getByText('多次刷怪汇总已记下，等待确认')).toBeVisible();

    await page.getByLabel('原初徽章交换券 数量').fill('100');
    await page.getByLabel('Q币 单颗', { exact: true }).fill('2');
    await page.getByLabel('Q币 ×10', { exact: true }).fill('1');
    await page.getByLabel('Q币 ×100', { exact: true }).fill('1');
    await page.getByLabel('经验值 数量').fill('0');
    await page.getByLabel('击杀数量').fill('250');
    await page.getByLabel('分解后单颗Q币总数').fill('42');
    await expect(page.locator('.dismantle-preview')).toContainText('40 单颗 Q币');
    await page.getByRole('button', { name: '保存本局记录' }).click();
    await expect(page.getByText('本局记录已保存。')).toBeVisible();
    await page.getByRole('button', { name: /确认结算/ }).click();
    await expect(page.locator('.status-completed').first()).toBeVisible();
    await expect(page.locator('.readonly-qcoin')).toContainText('合计 152 Q币');
    await expect(page.locator('.readonly-qcoin')).not.toContainText('单颗');

    await expect(page.locator('.rate-card')).toContainText('1824.00');
    await expect(page.locator('.rate-card')).toContainText('1200.00');
    await expect(page.locator('.brief-list')).toContainText('装备方案 A');

    await page.getByRole('link', { name: '数据统计', exact: true }).click();
    await expect(page.getByRole('heading', { name: '把运气，放回时间里看。' })).toBeVisible();
    const huntGroup = page.locator('.stats-group').filter({ hasText: '1-2 · 双人组队' });
    await expect(huntGroup).toHaveCount(1);
    const qcoinRow = huntGroup.locator('tr').filter({ hasText: /^Q币/ });
    await expect(qcoinRow).toContainText('152');
    await expect(qcoinRow).toContainText('1824.00');
    await expect(qcoinRow).not.toContainText('分解 +40');
    await expect(qcoinRow.locator('.qcoin-breakdown')).toHaveCount(0);
    const sacredRow = huntGroup
      .locator('tr')
      .filter({ hasText: '原初徽章交换券' });
    await expect(sacredRow).toContainText('100');
    await expect(sacredRow).toContainText('1200.00');
    await expect(huntGroup).toContainText('击杀合计 250');
    await expect(huntGroup).toContainText('每分钟 3000.00');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /导出当前 CSV/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^QuanahTracker-stats-.*\.csv$/);
    const csvPath = await download.path();
    expect(csvPath).not.toBeNull();
    const csvText = readFileSync(csvPath!, 'utf8');
    expect(csvText).toContain('原初徽章交换券');
    expect(csvText).not.toContain('规格');
    expect(csvText).not.toContain('其中分解所得Q币');
    expect(csvText).not.toContain('合计（含分解Q币）');
    const csvLines = csvText.split(/\r?\n/).filter(Boolean);
    const csvHeader = csvLines[0]!.split(',');
    const itemColumn = csvHeader.indexOf('物品');
    const quantityColumn = csvHeader.indexOf('数量');
    const qcoinCsvRows = csvLines
      .slice(1)
      .filter((line) => line.split(',')[itemColumn] === 'Q币');
    expect(qcoinCsvRows).toHaveLength(1);
    expect(qcoinCsvRows[0]!.split(',')[quantityColumn]).toBe('152');
    expect(csvText).toContain('击杀总数');
    expect(csvText).toContain('1824.00');

    // 现有资源：补录后的掉落和分解 Q币已自动加入。
    await page.getByRole('link', { name: '现有资源', exact: true }).click();
    await expect(page.getByRole('heading', { name: '你手上，现在有什么。' })).toBeVisible();
    await expect(page.getByLabel('现有 Q币 单颗', { exact: true })).toHaveValue('42');
    await expect(page.getByLabel('现有 Q币 ×10', { exact: true })).toHaveValue('1');
    await expect(page.getByLabel('现有 Q币 ×100', { exact: true })).toHaveValue('1');
    await expect(page.locator('.qcoin-merged-total')).toHaveText('合计 152 Q币');
    await expect(page.locator('.inventory-overview')).toContainText('Q币按面额合并为一项');
    await expect(page.getByLabel('现有 原初徽章交换券 数量')).toHaveValue('100');

    // 经验值截图导入：识别结果只填入编辑区，由玩家对照后确认。
    await page
      .locator('#exp-screenshot-file')
      .setInputFiles(resolve('tests/fixtures/exp-sample.png'));
    const ocrDialog = page.getByRole('dialog', { name: '核对经验值截图识别' });
    await expect(ocrDialog).toBeVisible({ timeout: 30_000 });
    await expect(ocrDialog).toContainText('自动识别只是辅助');
    await page.getByLabel('识别到的经验值').fill('36.506.800.060.708');
    await expect(page.getByLabel('识别到的经验值')).toHaveValue('36506800060708');
    await page.getByLabel('识别到的升级进度').fill('81.516');
    await expect(ocrDialog).toContainText('按 Lv.1 与内置经验表重算');
    await expect(ocrDialog).toContainText('与 OCR 的 81.516% 不一致');
    await page.getByRole('button', { name: '应用到编辑区' }).click();
    await expect(ocrDialog).toBeHidden();
    await expect(page.getByLabel('当前等级', { exact: true })).toHaveValue('1');
    await expect(
      page.getByLabel('当前等级内经验值', { exact: true }),
    ).toHaveValue('36506800060708');
    await expect(page.getByLabel('经验进度百分比')).toHaveCount(0);
    await expect(page.locator('.exp-progress-grid')).toContainText('升级进度');
    await expect(page.locator('.exp-ready-note')).toContainText('已满足升级条件');
    await page.getByLabel('现有 原初徽章交换券 数量').fill('77');
    await page.getByRole('button', { name: '保存现有资源' }).click();
    await expect(page.getByText('现有资源已保存。')).toBeVisible();
    await expect(page.getByLabel('现有 原初徽章交换券 数量')).toHaveValue('77');
    await expect(
      page.getByLabel('当前等级内经验值', { exact: true }),
    ).toHaveValue('36506800060708');

    // 装备方案：保存名称/面板/掉率/备注，选中后用于下一局。
    await page.getByRole('link', { name: '计时工作台', exact: true }).click();
    await page.getByRole('button', { name: '编辑 装备方案 B' }).click();
    await page.getByLabel('装备方案名称').fill('掉率方案');
    await page.getByLabel('装备方案面板数值').fill('123.456');
    await page.getByRole('button', { name: '保存方案默认值' }).click();
    await expect(page.getByText('面板数值必须是非负数，单位为 M（百万）；不填表示未记录。')).toBeVisible();
    await page.getByLabel('装备方案面板数值').fill('123456.78');
    await page.getByLabel('装备方案掉率数值').fill('180.5');
    await page.getByLabel('装备方案备注').fill('E2E 掉率配装');
    await page.getByRole('button', { name: '保存方案默认值' }).click();
    await expect(page.getByText('装备方案默认值已保存。')).toBeVisible();
    await expect(
      page.locator('.loadout-card').filter({ hasText: '掉率方案' }),
    ).toContainText('123,456.78 M');
    await page
      .locator('.loadout-card')
      .filter({ hasText: '掉率方案' })
      .locator('.loadout-select')
      .click();
    await expect(page.getByText('出战装备已切换。下一局会按这套配置记录。')).toBeVisible();

    // 爬塔：先开始计时，结束后再填写楼层和新增掉落；不设 450 分钟上限字段。
    await page.locator('.activity-option').filter({ hasText: '爬塔' }).click();
    await expect(page.getByText('先计时，后补层数')).toBeVisible();
    await expect(page.getByLabel('起始层')).toHaveCount(0);
    await expect(page.getByLabel('计划分钟数')).toHaveCount(0);
    await page.getByLabel('用时取整单位（秒）').fill('1');
    await page.getByRole('button', { name: '开始计时' }).click();
    await page.waitForURL(/#\/session\//);
    await expect(page.locator('.timer-running')).toBeVisible();
    await expect(page.getByText('爬塔计时不设上限')).toBeVisible();
    await page.waitForTimeout(1400);
    await page.getByRole('button', { name: /提前结束计时/ }).click();
    await expect(page.getByRole('button', { name: /确认结算/ })).toBeVisible();
    await expect(page.getByLabel('本次起始层')).toHaveCount(0);
    await expect(page.getByText('至', { exact: true })).toHaveCount(0);
    await expect(
      page.getByText('计时结束后填写结束层；点击“确认结算”时会一并保存。只记整局总掉落，不按单层拆分。'),
    ).toBeVisible();
    await page.getByLabel('本次结束层').fill('80');
    await expect(page.getByLabel('怪怪卡 数量')).toHaveCount(0);
    await page.getByLabel('辉耀箱子：上四 数量').fill('2');
    await page.getByLabel('辉耀箱子：下三 数量').fill('1');
    await page.getByLabel('彩宝石 数量').fill('3');
    await page.getByLabel('红宝石 数量').fill('8');
    await page.getByLabel('分配卡 数量').fill('5');
    await page.getByRole('button', { name: '保存本局记录' }).click();
    await expect(page.getByText('本局记录已保存。')).toBeVisible();
    await page.getByRole('button', { name: /确认结算/ }).click();
    await expect(page.locator('.status-completed').first()).toBeVisible();
    await expect(page.locator('.brief-list')).toContainText('掉率方案');
    await expect(page.locator('.brief-loadout')).toContainText('180.5%');
    await expect(page.locator('.brief-loadout')).toContainText('123,456.78 M');

    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '历史记录', exact: true }).click();
    const huntHistory = page
      .locator('.history-table tbody tr')
      .filter({ hasText: '双人组队' });
    await expect(huntHistory.locator('td').nth(4)).toContainText('3 项');
    const towerHistory = page
      .locator('.history-table tbody tr')
      .filter({ hasText: '1–80 层' });
    await expect(towerHistory).toContainText('掉率方案');
    await expect(towerHistory).toContainText('面板 123,456.78 M');
    await expect(towerHistory).toContainText('掉率 180.5%');
    await page.getByRole('link', { name: '数据统计', exact: true }).click();
    const towerGroup = page.locator('.stats-group').filter({ hasText: '1–80 层' });
    await expect(towerGroup).toHaveCount(1);
    await expect(towerGroup).toContainText('辉耀箱子：上四');
    await expect(towerGroup).toContainText('辉耀箱子：下三');
    await expect(towerGroup).toContainText('彩宝石');
    await expect(towerGroup).toContainText('分配卡');
    await expect(towerGroup).toContainText('面板 123,456.78 M');
    await expect(towerGroup).toContainText('掉率 180.5%');
    await expect(towerGroup).not.toContainText('怪怪卡');
    await page.getByLabel('按装备方案筛选').selectOption({ label: '掉率方案' });
    await expect(page.locator('.stats-group')).toHaveCount(1);
    await expect(page.locator('.stats-group')).toContainText('1–80 层');
    await expect(page.getByRole('timer')).toContainText('Q区结束还剩');

    expect(externalRequests).toEqual([]);
    expect(runtimeErrors).toEqual([]);
  });

  test('默认口径、完整备份 v6 与恢复', async ({ page }) => {
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto('/#/settings');
    await expect(page.getByRole('heading', { name: '数据和默认值，由你掌握。' })).toBeVisible();
    await page.getByLabel('默认用时取整单位（秒）').fill('30');
    await page.getByLabel('默认均产小数位').selectOption('3');
    await page.getByRole('button', { name: /保存默认口径/ }).click();
    await expect(page.getByText('默认口径已保存，只影响之后开始的新局。')).toBeVisible();

    await page.getByRole('link', { name: '计时工作台', exact: true }).click();
    await expect(page.getByLabel('用时取整单位（秒）')).toHaveValue('30');
    await expect(page.getByLabel('均产小数位')).toHaveValue('3');

    await page.getByRole('link', { name: '设置与备份', exact: true }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /下载完整备份/ }).click();
    const backupDownload = await downloadPromise;
    expect(backupDownload.suggestedFilename()).toMatch(/^QuanahTracker-backup-.*\.json$/);
    const backupPath = await backupDownload.path();
    expect(backupPath).not.toBeNull();
    const backup = JSON.parse(readFileSync(backupPath!, 'utf8')) as {
      format: string;
      version: number;
      data: {
        sessions: unknown[];
        inventory: unknown[];
        loadouts: unknown[];
        inventory_exchanges: unknown[];
      };
    };
    expect(backup.format).toBe('gmsrq-backup');
    expect(backup.version).toBe(7);
    expect(backup.data.inventory_exchanges).toEqual([]);
    expect(backup.data.sessions).toHaveLength(2);
    expect(backup.data.inventory.length).toBeGreaterThan(0);
    expect(backup.data.loadouts).toHaveLength(3);

    await page.getByRole('link', { name: '物品与目录', exact: true }).click();
    await page.getByRole('button', { name: /新增物品/ }).click();
    await page.getByLabel('物品名称').fill('Restore Should Remove Me');
    await page.getByRole('button', { name: /保存物品/ }).click();
    await expect(page.getByText('新物品已加入目录。')).toBeVisible();
    await expect(page.locator('.catalog-table')).toContainText('Restore Should Remove Me');

    await page.getByRole('link', { name: '设置与备份', exact: true }).click();
    await page.locator('#restore-file').setInputFiles(backupPath!);
    await expect(page.getByText('已读取备份')).toBeVisible();
    await expect(page.locator('.restore-preview')).toContainText('2 局');
    await page.getByRole('button', { name: /确认恢复并替换当前数据/ }).click();
    await expect(page.getByText('备份已恢复。请重新打开记录查看恢复后的统计。')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('link', { name: '物品与目录', exact: true }).click();
    await expect(page.locator('.catalog-table')).not.toContainText('Restore Should Remove Me');
    await expect(page.locator('.catalog-table')).toContainText('原初徽章交换券');
  });

  test('倒计时设置、道具显示管理、单活动提示与品牌', async ({ page }) => {
    await page.goto('/#/settings');
    await expect(page.locator('.countdown-settings-card')).toBeVisible();
    await expect(page.getByRole('timer')).toContainText('Q区结束还剩');
    await expect(page.getByRole('timer')).toHaveAttribute(
      'title',
      '截止时间：北京时间 2027-03-10 07:59:00',
    );
    await page.getByRole('button', { name: /像素时钟/ }).click();
    await expect(page.locator('.global-countdown.countdown-blocks')).toBeVisible();
    await page.getByLabel(/显示全局倒计时/).uncheck();
    await expect(page.getByRole('timer')).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel(/显示全局倒计时/)).not.toBeChecked();
    await page.getByLabel(/显示全局倒计时/).check();
    await expect(page.locator('.global-countdown.countdown-blocks')).toBeVisible();
    await page.getByRole('button', { name: /活动横幅/ }).click();
    await expect(page.locator('.global-countdown.countdown-pill')).toBeVisible();
    await expect(page.locator('.maple-leaf')).toHaveCount(5);
    await page.getByLabel('启用装饰动效').uncheck();
    await expect(page.locator('html')).toHaveClass(/decor-off/);
    await expect(page.locator('.ambient-decor')).toBeHidden();
    await page.reload();
    await expect(page.getByLabel('启用装饰动效')).not.toBeChecked();
    await page.getByLabel('启用装饰动效').check();
    await expect(page.locator('html')).not.toHaveClass(/decor-off/);
    await expect(page.locator('.ambient-decor')).toBeVisible();

    await expect(page.locator('.visibility-item')).toHaveCount(38);
    await page.getByLabel('显示 原初徽章交换券', { exact: true }).uncheck();
    await page.getByRole('button', { name: '保存显示设置' }).click();
    await expect(page.getByText('道具显示设置已保存。').last()).toBeVisible();
    await page.getByRole('link', { name: '数据统计', exact: true }).click();
    await expect(page.locator('.stats-page')).not.toContainText('原初徽章交换券');
    const rawSessions = await page.evaluate(async () =>
      JSON.stringify(
        await (await fetch('/api/sessions')).json(),
      ),
    );
    expect(rawSessions).toContain('sacred-symbol-selector-coupon');

    await page.getByRole('link', { name: '设置与备份', exact: true }).click();
    await page.getByRole('button', { name: '全部显示' }).click();
    await expect(page.getByText('已显示全部道具。')).toBeVisible();
    await page.getByRole('link', { name: '数据统计', exact: true }).click();
    await expect(page.locator('.stats-page')).toContainText('原初徽章交换券');

    await page.getByRole('link', { name: '设置与备份', exact: true }).click();
    await page.getByLabel('显示 原初徽章交换券', { exact: true }).uncheck();
    await page.getByRole('button', { name: '保存显示设置' }).click();
    await expect(page.getByText('道具显示设置已保存。').last()).toBeVisible();
    await page.getByRole('button', { name: '恢复默认', exact: true }).click();
    await expect(page.getByText('已恢复默认显示。')).toBeVisible();
    await page.getByRole('link', { name: '数据统计', exact: true }).click();
    await expect(page.locator('.stats-page')).toContainText('原初徽章交换券');

    await page.getByRole('link', { name: '设置与备份', exact: true }).click();
    await page.getByLabel('显示 原初徽章交换券', { exact: true }).uncheck();
    await page.getByRole('button', { name: '保存显示设置' }).click();
    await expect(page.getByText('道具显示设置已保存。').last()).toBeVisible();
    await page.getByRole('link', { name: '计时工作台', exact: true }).click();
    await page.getByLabel('实际用时分钟数').fill('0');
    await page.getByLabel('实际用时额外秒数').fill('3');
    await page.getByLabel('用时取整单位（秒）').fill('1');
    await page.getByRole('button', { name: /记下本批汇总，继续补录/ }).click();
    await page.waitForURL(/#\/session\//);
    await expect(page.getByLabel('原初徽章交换券 数量')).toHaveCount(0);

    await page.getByRole('link', { name: '计时工作台', exact: true }).click();
    await expect(
      page.getByText(
        '当前有 1 局等待补充并确认，确认前不会进入统计，也不会自动加入现有资源。',
      ),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: '请先确认上一局记录' })).toBeVisible();
    await expect(page.getByRole('button', { name: /记下本批汇总，继续补录/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '开始计时' })).toHaveCount(0);
    const blocked = await page.evaluate(async () => {
      const response = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activity: 'hunt',
          sceneId: 'stage-1-1',
          modeId: 'mode-solo',
          durationSeconds: 60,
        }),
      });
      return { status: response.status, body: await response.json() };
    });
    expect(blocked.status).toBe(409);
    expect(
      (blocked.body as { error?: { code?: string } }).error?.code,
    ).toBe('ACTIVE_SESSION_EXISTS');
  });

  test('囤货目标读取现有资源与历史效率，支持编辑、删除、完成和持久化', async ({ page }) => {
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto('/#/goals');
    await expect(page.getByRole('heading', { name: '囤货目标，先算还差多少。' })).toBeVisible();
    await chooseGoalResource(page, 'Q币');
    await page.getByLabel('目标数量', { exact: true }).fill('10000');
    await page.getByRole('button', { name: '添加目标', exact: true }).click();
    const qcoinGoal = page.locator('.goals-table tbody tr').filter({ hasText: 'Q币' });
    await expect(qcoinGoal).toHaveCount(1);
    await expect(qcoinGoal).toContainText('152');
    await expect(qcoinGoal).toContainText('10,000');
    await expect(qcoinGoal).toContainText('9,848');
    await expect(qcoinGoal).toContainText('瓶颈');
    await expect(qcoinGoal).toContainText('/小时');
    await expect(page.locator('.goal-overview')).toContainText('预计还需 6 分钟');

    await chooseGoalResource(page, '银票');
    await page.getByLabel('目标数量', { exact: true }).fill('10');
    await page.getByRole('button', { name: '添加目标', exact: true }).click();
    const silverGoal = page.locator('.goals-table tbody tr').filter({ hasText: '银票' });
    await expect(silverGoal).toContainText('现有资源未录入，已按 0 计算');
    await expect(silverGoal).toContainText('样本不足，暂无法估算');
    await expect(page.locator('.goal-overview')).toContainText('样本不足，暂时无法确定整体瓶颈');
    await page.getByRole('button', { name: '删除 银票 目标' }).click();
    await expect(silverGoal).toHaveCount(0);
    await expect(page.locator('.goal-overview')).toContainText('瓶颈');

    await page.getByRole('button', { name: '编辑 Q币 目标' }).click();
    await expect(page.getByRole('heading', { name: '编辑囤货目标' })).toBeVisible();
    await page.getByLabel('目标数量', { exact: true }).fill('20000');
    await page.getByRole('button', { name: '保存修改' }).click();
    await expect(qcoinGoal).toContainText('20,000');
    await expect(qcoinGoal).toContainText('19,848');
    await page.reload();
    await expect(page.locator('.goals-table tbody tr').filter({ hasText: 'Q币' })).toContainText(
      '19,848',
    );

    await page.getByRole('button', { name: '标记完成 Q币 目标' }).click();
    await expect(page.locator('.goal-overview')).toContainText('所有目标都已标记完成');
    await expect(qcoinGoal).toContainText('已完成');
    await page.reload();
    await expect(page.locator('.goals-table tbody tr').filter({ hasText: 'Q币' })).toContainText(
      '已完成',
    );
    await page.getByRole('button', { name: '恢复进行中 Q币 目标' }).click();
    await expect(page.locator('.goal-overview')).toContainText('瓶颈');
  });

  test('本局掉落行隐藏统计、显示管理恢复与保存过滤', async ({ page }) => {
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto('/');
    const pending = await page.evaluate(async () => {
      const data = await (await fetch('/api/sessions')).json();
      return data.sessions.find((session: { status: string }) => session.status === 'pending');
    });
    expect(pending).toBeTruthy();
    await page.goto(`/#/session/${pending.id}`);
    await expect(page.locator('.loot-toolbar')).toContainText('已隐藏 1 项 / 显示管理');
    await expect(page.getByLabel('原初徽章交换券 数量')).toHaveCount(0);

    await page.getByLabel('Q币 单颗', { exact: true }).fill('5');
    await page.getByLabel('Q币 ×10', { exact: true }).fill('2');
    await page.getByLabel('Q币 ×100', { exact: true }).fill('1');
    await page.getByLabel('分解后单颗Q币总数').fill('99');
    await page.getByLabel('金币 数量').fill('5000');
    await page.getByRole('button', { name: '隐藏 Q币 统计' }).click();
    await expect(page.getByLabel('Q币 单颗', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Q币 ×10', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Q币 ×100', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('分解后单颗Q币总数')).toHaveCount(0);
    await expect(page.locator('.loot-toolbar')).toContainText('已隐藏 2 项 / 显示管理');
    await page.getByRole('button', { name: '隐藏 金币 统计' }).click();
    await expect(page.getByLabel('金币 数量')).toHaveCount(0);
    await expect(page.locator('.loot-toolbar')).toContainText('已隐藏 3 项 / 显示管理');

    await expect(page.getByRole('button', { name: /保存本局记录/ })).toBeEnabled();
    await page.getByRole('button', { name: /保存本局记录/ }).click();
    await expect(page.getByText('本局记录已保存。').last()).toBeVisible();
    const saved = await page.evaluate(
      async (id: string) => await (await fetch(`/api/sessions/${id}`)).json(),
      pending.id,
    );
    expect(saved.loot).toHaveLength(0);
    expect(saved.dismantleTotalSingleQcoin).toBeNull();

    await page.reload();
    await expect(page.locator('.loot-toolbar')).toContainText('已隐藏 3 项 / 显示管理');
    await expect(page.getByLabel('Q币 单颗', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('金币 数量')).toHaveCount(0);
    await page.getByRole('button', { name: /已隐藏 3 项/ }).click();
    const dialog = page.getByRole('dialog', { name: '已隐藏的道具' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.hidden-manager-row')).toHaveCount(3);
    await expect(dialog).toContainText('Q币');
    await expect(dialog).toContainText('金币');
    await expect(dialog).toContainText('原初徽章交换券');
    await dialog.getByRole('button', { name: '恢复显示 金币' }).click();
    await expect(dialog.locator('.hidden-manager-row')).toHaveCount(2);
    await expect(page.locator('.loot-toolbar')).toContainText('已隐藏 2 项 / 显示管理');
    await dialog.getByRole('button', { name: '全部恢复' }).click();
    await expect(page.getByRole('dialog', { name: '已隐藏的道具' })).toHaveCount(0);
    await expect(page.locator('.loot-toolbar')).toContainText('已隐藏 0 项 / 显示管理');
    await expect(page.getByLabel('Q币 单颗', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('金币 数量')).toHaveValue('');
    await expect(page.getByLabel('原初徽章交换券 数量')).toHaveValue('');

    const historyKept = await page.evaluate(async () => {
      const data = await (await fetch('/api/sessions')).json();
      return data.sessions.some(
        (session: { status: string; loot: { resourceId: string }[] }) =>
          session.status === 'completed' &&
          session.loot.some((line) => line.resourceId === 'sacred-symbol-selector-coupon'),
      );
    });
    expect(historyKept).toBe(true);

    const inventoryBefore = await page.evaluate(async () => {
      const data = await (await fetch('/api/inventory')).json();
      return data.entries;
    });
    await page.getByRole('button', { name: /确认结算/ }).click();
    await expect(page.locator('.status-completed').first()).toBeVisible();
    const inventoryAfter = await page.evaluate(async () => {
      const data = await (await fetch('/api/inventory')).json();
      return data.entries;
    });
    expect(inventoryAfter).toEqual(inventoryBefore);
  });

  test('首页囤货目标概览：空态、目标估算和现有资源联动', async ({ page }) => {
    await page.goto('/');
    const overview = page.locator('.home-goal-overview');
    await expect(overview).toBeVisible();
    await expect(overview.getByRole('heading', { name: '囤货目标概览' })).toBeVisible();
    await expect(overview).toContainText('还没有囤货目标');
    await expect(overview).toContainText('去添加目标');
    await expect(overview.getByRole('link', { name: /管理目标/ })).toHaveAttribute('href', '#/goals');
    await overview.getByRole('link', { name: /去添加目标/ }).click();

    await expect(page.getByRole('heading', { name: '囤货目标，先算还差多少。' })).toBeVisible();
    await chooseGoalResource(page, 'Q币');
    await page.getByLabel('目标数量', { exact: true }).fill('10000');
    await page.getByRole('button', { name: '添加目标', exact: true }).click();
    await page
      .getByRole('navigation', { name: '主导航' })
      .getByRole('link', { name: '计时工作台', exact: true })
      .click();

    await expect(overview).toBeVisible();
    await expect(overview.locator('.home-goal-metric-time strong')).toHaveText('6 分钟');
    await expect(overview.locator('.home-goal-metric-bottleneck')).toContainText('Q币');
    const counts = overview.locator('.home-goal-counts > div');
    await expect(counts.nth(0)).toContainText('可见');
    await expect(counts.nth(0).locator('strong')).toHaveText('1');
    await expect(counts.nth(1)).toContainText('进行中');
    await expect(counts.nth(1).locator('strong')).toHaveText('1');
    await expect(counts.nth(2)).toContainText('未达成');
    await expect(counts.nth(2).locator('strong')).toHaveText('1');

    const overviewRow = overview
      .locator('.home-goals-table tbody tr')
      .filter({ hasText: 'Q币' });
    await expect(overviewRow).toHaveCount(1);
    await expect(overviewRow).toContainText('152');
    await expect(overviewRow).toContainText('10,000');
    await expect(overviewRow).toContainText('9,848');
    await expect(overviewRow).toContainText('109,440 / 小时');
    await expect(overviewRow).toContainText('约 6 分钟');
    await expect(overviewRow.locator('.home-goal-status')).toHaveText('瓶颈');

    await page
      .getByRole('navigation', { name: '主导航' })
      .getByRole('link', { name: '现有资源', exact: true })
      .click();
    const qcoinHundred = page.getByLabel('现有 Q币 ×100', { exact: true });
    await expect(qcoinHundred).toHaveValue('1');
    await qcoinHundred.fill('100');
    await page.getByRole('button', { name: '保存现有资源' }).click();
    await expect(page.getByText('现有资源已保存。')).toBeVisible();
    await page
      .getByRole('navigation', { name: '主导航' })
      .getByRole('link', { name: '计时工作台', exact: true })
      .click();

    await expect(overview.locator('.home-goal-metric-time strong')).toHaveText('已达成');
    await expect(counts.nth(0).locator('strong')).toHaveText('1');
    await expect(counts.nth(1).locator('strong')).toHaveText('1');
    await expect(counts.nth(2).locator('strong')).toHaveText('0');
    const achievedRow = overview
      .locator('.home-goals-table tbody tr')
      .filter({ hasText: 'Q币' });
    await expect(achievedRow).toContainText('10,052');
    await expect(achievedRow).toContainText('10,000');
    await expect(achievedRow.locator('.home-goal-status')).toHaveText('已达成');
    await expect(overview).not.toContainText('样本不足');
    await expect(overview).not.toContainText('读取失败');
  });

  test('统计按完成时间分组、时间趋势图表与 CSV', async ({ page }) => {
    const beijingDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const beijingMonth = beijingDate.slice(0, 7);

    await page.goto('/#/stats');
    await expect(page.getByRole('heading', { name: '把运气，放回时间里看。' })).toBeVisible();
    const grouping = page.getByLabel('统计时间分组');
    await expect(grouping).toHaveValue('none');
    await page.getByLabel('统计均产小数位').selectOption('2');
    await expect(page.getByLabel('统计均产小数位')).toHaveValue('2');
    const chart = page.locator('.time-chart-card');
    await expect(chart).toBeVisible();
    await expect(chart.locator('.time-chart-hint')).toContainText('按天／按周／按月');

    await grouping.selectOption('day');
    await expect(page.locator('.time-stats-group')).toHaveCount(1);
    await expect(page.locator('.time-stats-group h2')).toHaveText(beijingDate);
    await expect(page.locator('.stats-overview')).toContainText('按天汇总');
    await expect(page.getByLabel('图表物品')).toHaveValue('qcoin');
    await expect(chart.locator('.time-chart-bar')).toHaveCount(1);
    await expect(chart.locator('.time-chart-point')).toHaveCount(1);
    const readout = chart.locator('.time-chart-readout');
    await expect(readout).toContainText(beijingDate);
    await expect(readout).toContainText('局数');
    await expect(readout).toContainText('累计有效用时');
    await expect(readout).toContainText('获得数量');
    await expect(readout).toContainText('152');
    await expect(readout).toContainText('每分钟均产');
    await expect(readout).toContainText('1824.00');
    await expect(chart.locator('.time-chart-hit')).toHaveCount(1);
    await chart.locator('.time-chart-hit').first().hover();
    await chart.locator('.time-chart-hit').first().click();
    await expect(readout).toContainText(beijingDate);

    await page.getByLabel('图表物品').selectOption('mesos');
    await expect(chart.locator('.time-chart-empty')).toContainText('还没有已确认记录');
    await expect(chart.locator('.time-chart-bar')).toHaveCount(0);
    await expect(chart.locator('.time-chart-point')).toHaveCount(0);
    await page.getByLabel('图表物品').selectOption('qcoin');

    await grouping.selectOption('week');
    await expect(page.locator('.time-stats-group h2')).toHaveText(/^\d{4}-W\d{2}$/);
    await expect(chart.locator('.time-chart-bar')).toHaveCount(1);
    await grouping.selectOption('month');
    await expect(page.locator('.time-stats-group h2')).toHaveText(beijingMonth);

    const totalRuns = page
      .locator('.stats-overview .summary-tile')
      .filter({ hasText: '纳入统计' });
    await page
      .getByRole('group', { name: '活动筛选' })
      .getByRole('button', { name: '刷怪', exact: true })
      .click();
    await expect(totalRuns.locator('strong')).toHaveText('2');
    await expect(page.locator('.time-stats-group')).toHaveCount(1);

    await grouping.selectOption('day');
    await page
      .getByRole('group', { name: '活动筛选' })
      .getByRole('button', { name: '全部活动', exact: true })
      .click();
    await expect(totalRuns.locator('strong')).toHaveText('3');
    await expect(page.locator('.time-stats-group h2')).toHaveText(beijingDate);

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /导出当前 CSV/ }).click();
    const download = await downloadPromise;
    const csvText = readFileSync((await download.path())!, 'utf8');
    expect(csvText).toContain(
      '时间分组,时间段,物品,数量,已记录局数,统计局数,记录有效秒数,每分钟均产',
    );
    expect(csvText).not.toContain('活动,场景,模式');
    const qcoinRows = csvText
      .split(/\r?\n/)
      .filter((line) => line.includes(',Q币,'));
    expect(qcoinRows).toHaveLength(1);
    expect(qcoinRows[0]).toContain(`按天,${beijingDate},Q币,152,1,3,5,1824.00,2,`);

    await page.getByRole('button', { name: '清空筛选' }).click();
    await expect(grouping).toHaveValue('none');
    await expect(chart.locator('.time-chart-hint')).toBeVisible();
  });

  test('清除所有数据：安全确认、清空范围、默认恢复和重新开始', async ({ page }) => {
    await page.goto('/#/settings');
    await expect(page.getByRole('heading', { name: '数据和默认值，由你掌握。' })).toBeVisible();
    const savedAt = '2026-01-01T00:00:00.000Z';
    await page.evaluate((now) => {
      localStorage.setItem(
        'quanah-craze.stock-goals',
        JSON.stringify([
          {
            id: 'reset-goal',
            resourceId: 'qcoin',
            targetQuantity: 999999,
            completed: false,
            completedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ]),
      );
      localStorage.setItem('quanah-craze.last-scene-id', 'stage-3-3');
      localStorage.setItem(
        'quanah-craze.countdown',
        JSON.stringify({ enabled: false, style: 'blocks' }),
      );
      localStorage.setItem('quanah-craze.decor', JSON.stringify({ enabled: false }));
    }, savedAt);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveClass(/decor-off/);
    await expect(page.getByRole('timer')).toHaveCount(0);

    const setup = await page.evaluate(async () => {
      const resourceResponse = await fetch('/api/resources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: '清除测试物品',
          category: 'other',
          aliases: '',
          scopes: ['hunt'],
        }),
      });
      const resource = resourceResponse.ok ? await resourceResponse.json() : null;
      const sessionResponse = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activity: 'tower',
          roundingStepSeconds: 60,
          rateDecimals: 2,
          note: '清除前运行中的计时',
        }),
      });
      const session = sessionResponse.ok ? await sessionResponse.json() : null;
      return {
        resourceOk: resourceResponse.ok,
        resourceId: resource?.id,
        sessionOk: sessionResponse.ok,
        sessionId: session?.id,
        status: session?.status,
      };
    });
    expect(setup.resourceOk).toBe(true);
    expect(setup.sessionOk).toBe(true);
    expect(setup.status).toBe('running');

    const before = await page.evaluate(async () => {
      const sessions = (await (await fetch('/api/sessions')).json()).sessions;
      const catalog = await (await fetch('/api/catalog')).json();
      return {
        sessions: sessions.length,
        running: sessions.filter(
          (session: { status: string }) => session.status === 'running',
        ).length,
        hasCustom: catalog.resources.some(
          (resource: { name: string }) => resource.name === '清除测试物品',
        ),
      };
    });
    expect(before.sessions).toBeGreaterThan(0);
    expect(before.running).toBe(1);
    expect(before.hasCustom).toBe(true);

    await page.getByRole('button', { name: '清除所有数据（从头开始）' }).click();
    const dialog = page.getByRole('dialog', { name: '清除所有数据（从头开始）' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('不可恢复');
    await expect(dialog).toContainText('全部刷怪／爬塔历史记录');
    await expect(dialog).toContainText('进行中的计时器');
    await expect(dialog).toContainText('现有资源数量');
    await expect(dialog).toContainText('囤货目标');
    await expect(dialog).toContainText('装备方案');
    await expect(dialog).toContainText('倒计时开关与样式');
    const cancel = dialog.getByRole('button', { name: '取消', exact: true });
    const confirm = dialog.getByRole('button', { name: '确认清除所有数据' });
    await expect(cancel).toBeFocused();
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel('重置确认词').fill('删除');
    await expect(confirm).toBeDisabled();
    await cancel.click();
    await expect(dialog).toHaveCount(0);

    const afterCancel = await page.evaluate(async () => {
      const sessions = (await (await fetch('/api/sessions')).json()).sessions;
      const catalog = await (await fetch('/api/catalog')).json();
      return {
        sessions: sessions.length,
        hasCustom: catalog.resources.some(
          (resource: { name: string }) => resource.name === '清除测试物品',
        ),
        goalSaved: localStorage.getItem('quanah-craze.stock-goals') !== null,
      };
    });
    expect(afterCancel.sessions).toBe(before.sessions);
    expect(afterCancel.hasCustom).toBe(true);
    expect(afterCancel.goalSaved).toBe(true);

    await page.getByRole('button', { name: '清除所有数据（从头开始）' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('重置确认词').fill('清除');
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(page.getByText('已清除所有数据，已恢复初始状态')).toBeVisible();
    await expect(page).toHaveURL(/#\/home$/);
    await expect(page.locator('.start-card')).toBeVisible();
    await expect(page.locator('.locked-start')).toHaveCount(0);
    await expect(page.getByRole('timer')).toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/decor-off/);
    await expect(page.locator('.home-goal-overview')).toContainText('还没有囤货目标');
    await expect.poll(async () => await page.evaluate(() => localStorage.length)).toBe(0);

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.start-card')).toBeVisible();
    await expect(page.locator('.home-goal-overview')).toContainText('还没有囤货目标');
    await expect(page.getByRole('timer')).toBeVisible();
    const after = await page.evaluate(async () => {
      const [sessions, inventory, catalog, stats] = await Promise.all([
        (await fetch('/api/sessions')).json(),
        (await fetch('/api/inventory')).json(),
        (await fetch('/api/catalog')).json(),
        (await fetch('/api/stats')).json(),
      ]);
      return {
        sessions: sessions.sessions.length,
        inventory: inventory.entries.length,
        resourceCount: catalog.resources.length,
        hasCustom: catalog.resources.some(
          (resource: { name: string }) => resource.name === '清除测试物品',
        ),
        settings: catalog.settings,
        loadoutNames: catalog.loadouts.map((loadout: { name: string }) => loadout.name),
        statsGroups: stats.groups.length,
      };
    });
    expect(after.sessions).toBe(0);
    expect(after.inventory).toBe(0);
      expect(after.resourceCount).toBe(38);
    expect(after.hasCustom).toBe(false);
    expect(after.settings).toMatchObject({
      defaultRoundingStepSeconds: 60,
      defaultRateDecimals: 2,
      activeLoadoutSlot: 1,
      hiddenResourceIds: [],
    });
    expect(after.loadoutNames).toEqual(['装备方案 A', '装备方案 B', '装备方案 C']);
    expect(after.statsGroups).toBe(0);

    await page.getByLabel('实际用时分钟数').fill('1');
    await page.getByLabel('实际用时额外秒数').fill('0');
    await page.getByRole('button', { name: /记下本批汇总，继续补录/ }).click();
    await page.waitForURL(/#\/session\//);
    await expect(page.locator('.timer-pending')).toBeVisible();
  });

  test('第二批：BOSS 互斥、待确认结算、实际掉落统计、实际资源扣减与 CSV', async ({ page }) => {
    await page.goto('/');
    const cleaned = await page.evaluate(async () => {
      const sessions = (await (await fetch('/api/sessions')).json()).sessions;
      for (const session of sessions) {
        if (session.status === 'running' || session.status === 'pending') {
          await fetch(`/api/sessions/${session.id}/void`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: 'E2E BOSS 准备' }),
          });
        }
      }
      const response = await fetch('/api/inventory', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entries: [
            { resourceId: 'silver-ticket', quantity: 10 },
            { resourceId: 'gold-ticket', quantity: 10 },
            { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 2 },
            { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
            { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 4 },
            { resourceId: 'mapae-fragment', quantity: 10 },
          ],
        }),
      });
      return response.status;
    });
    expect(cleaned).toBe(200);

    await page.goto('/#/boss');
    await expect(page.getByRole('heading', { name: '每一次通关，都有据可查。' })).toBeVisible();
    // 斯乌·困难只展示自己的 2 项池；不再带 7 个通用掉落 / 宝石 / 索尔艾尔达碎片。
    await expect(page.locator('.boss-drop-row')).toHaveCount(2);
    await expect(page.locator('.boss-drop-row').filter({ hasText: '失控机械标记' })).toHaveCount(1);
    await expect(page.locator('.boss-drop-row').filter({ hasText: '彩宝石' })).toHaveCount(0);
    await expect(page.locator('.boss-drop-row').filter({ hasText: '索尔艾尔达碎片' })).toHaveCount(0);
    await expect(page.locator('.boss-drop-row').filter({ hasText: '原初徽章交换券' })).toHaveCount(0);
    await expect(page.locator('.boss-drop-row').filter({ hasText: '神秘徽章交换券' })).toHaveCount(0);
    await expect(page.locator('.boss-drop-row').filter({ hasText: 'Q币 ×10' })).toContainText('每枚折合 10 Q币');
    await page.getByLabel('BOSS', { exact: true }).selectOption('gloom');
    await expect(page.locator('.boss-drop-row')).toHaveCount(3);
    await expect(page.locator('.boss-drop-row').filter({ hasText: '巨大的恐惧' })).toContainText('仅按实际掉落计入统计');
    await expect(page.locator('.boss-drop-row').filter({ hasText: '巨大的恐惧' }).locator('img')).toBeVisible();
    await expect(page.locator('.boss-drop-row').filter({ hasText: '星耀耳环' })).toContainText('仅按实际掉落计入统计');
    await expect(page.locator('.boss-drop-row').filter({ hasText: '星耀耳环' }).locator('img')).toBeVisible();
    await expect(page.locator('select[aria-label$="归属"]')).toHaveCount(0);
    await page.getByLabel('BOSS', { exact: true }).selectOption('will');
    await page.getByLabel('BOSS难度').selectOption('hard');
    await expect(page.locator('.boss-drop-row')).toHaveCount(3);
    await expect(page.getByLabel('BOSS掉落 永恒混沌漆黑饰品箱 数量')).toHaveCount(0);
    await page.getByLabel('通过次数').fill('2');
    await page.getByLabel('实际门票消耗').fill('3');
    await page.getByLabel('BOSS实际用时秒数').fill('120');
    await page.getByLabel('BOSS备注').fill('E2E 固定开箱');
    await expect(page.getByLabel('BOSS掉落 暮光祝福标记 数量')).toBeVisible();
    await page.getByLabel('BOSS掉落 暮光祝福标记 数量').fill('2');
    await expect(page.getByLabel('BOSS掉落 暮光祝福标记 有掉落通关次数')).toHaveCount(0);
    await expect(page.getByLabel('BOSS掉落 暮光祝福标记 基础掉率覆盖')).toHaveCount(0);
    await page.getByLabel('BOSS掉落 被诅咒的魔道书选择箱 数量').fill('0');
    await page.getByLabel('手动添加掉落物').selectOption('eternal-chaos-dark-box');
    await page.locator('.boss-manual-drop').getByRole('button', { name: '增加', exact: true }).click();
    await expect(page.getByLabel('BOSS掉落 永恒混沌漆黑饰品箱 数量')).toBeVisible();
    await page.getByLabel('BOSS掉落 永恒混沌漆黑饰品箱 数量').fill('1');
    await expect(page.locator('.boss-rate-note')).toHaveCount(0);
    await expect(page.getByLabel('BOSS掉率口径')).toHaveCount(0);
    await page.getByRole('button', { name: '保存 BOSS 记录为待确认' }).click();
    await expect(page.getByText('BOSS 记录已保存为待确认；请确认结算后才写入统计和现有资源。')).toBeVisible();
    const card = page.locator('.boss-record-card').filter({ hasText: '威尔 · 困难' }).first();
    await expect(card).toContainText('待确认');
    await expect(card).toContainText('门票 3 / 默认 4（手动修正）');
    const beforeFinalize = await page.evaluate(async () => {
      const inventory = await (await fetch('/api/inventory')).json();
      const boss = await (await fetch('/api/boss')).json();
      return {
        silver: inventory.entries.find((e: { resourceId: string }) => e.resourceId === 'silver-ticket')?.quantity,
        status: boss.records.find((r: { status: string }) => r.status === 'pending')?.status,
      };
    });
    expect(beforeFinalize).toEqual({ silver: 10, status: 'pending' });

    await card.getByRole('button', { name: '确认结算' }).click();
    await expect(page.getByText('BOSS 记录已确认：掉落进入现有资源，门票按实际消耗扣减。')).toBeVisible();
    await expect(card).toContainText('已完成');
    await expect(page.locator('.boss-summary-grid')).toContainText('全局记录');
    const result = await page.evaluate(async () => {
      const inventory = await (await fetch('/api/inventory')).json();
      const stats = await (await fetch('/api/boss/stats')).json();
      return {
        silver: inventory.entries.find((e: { resourceId: string }) => e.resourceId === 'silver-ticket')?.quantity,
        twilight: inventory.entries.find((e: { resourceId: string }) => e.resourceId === 'twilight-mark')?.quantity,
        unknown: inventory.entries.find((e: { resourceId: string }) => e.resourceId === 'eternal-chaos-dark-box')?.quantity,
        clears: stats.global.clears,
        silverUsed: stats.global.silverTickets,
        twilightAvg: stats.difficultyGroups[0].drops.find((d: { resourceId: string }) => d.resourceId === 'twilight-mark')?.avgPerClear,
      };
    });
    expect(result).toMatchObject({
      silver: 7, twilight: 2, unknown: 1, clears: 2, silverUsed: 3, twilightAvg: 1,
    });
    const twilightRow = page.locator('.boss-drop-stats-table tbody tr').filter({ hasText: '暮光祝福标记' }).first();
    await expect(twilightRow.locator('td').nth(1)).toHaveText('2');
    await expect(twilightRow.locator('td').nth(2)).toHaveText('2');
    await expect(twilightRow.locator('td').nth(3)).toHaveText('1');
    await expect(page.locator('.boss-drop-stats-table thead')).not.toContainText('至少1件');
    await expect(page.locator('.boss-drop-stats-table thead')).not.toContainText('预设');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出 BOSS CSV' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/boss-stats.*\.csv$/);

    await page.getByLabel('统计筛选BOSS').selectOption('damien');
    await expect(page.getByLabel('统计筛选难度').locator('option')).toHaveText(['全部难度', '困难']);
    await page.getByLabel('统计筛选BOSS').selectOption('lotus');
    await expect(page.getByLabel('统计筛选难度').locator('option')).toHaveText(['全部难度', '困难', '极限']);
    await page.getByLabel('统计筛选难度').selectOption('extreme');
    await page.getByLabel('统计筛选BOSS').selectOption('damien');
    await expect(page.getByLabel('统计筛选难度')).toHaveValue('');
    await page.getByLabel('统计筛选BOSS').selectOption('');
    await expect(page.getByLabel('统计筛选难度').locator('option')).toHaveText(['全部难度', '普通', '困难', '混沌', '极限']);

    await page.getByRole('link', { name: '囤货目标', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'BOSS 物品获取目标' })).toBeVisible();
    await page.getByRole('combobox', { name: 'BOSS获取目标物品' }).click();
    const targetOptionIcons = page.getByRole('listbox', { name: 'BOSS获取目标物品' }).locator('.resource-icon');
    await expect(targetOptionIcons.first()).toBeVisible();
    const iconBoxes = await targetOptionIcons.evaluateAll((icons) =>
      icons.slice(0, 6).map((icon) => {
        const box = icon.getBoundingClientRect();
        return { width: box.width, height: box.height };
      }),
    );
    for (const box of iconBoxes) {
      expect(box.width).toBeGreaterThan(20);
      expect(Math.abs(box.width - box.height)).toBeLessThan(1);
    }
    await page.getByRole('option', { name: '巨大的恐惧' }).click();
    await expect(page.getByRole('combobox', { name: 'BOSS获取目标关联' }))
      .toContainText('至暗魔晶 · 混沌（预设）');
    await expect(page.locator('.boss-goal-association-note'))
      .toContainText('预设关联：至暗魔晶·混沌');
    await expect(page.locator('.boss-goal-association-note')).toContainText('默认每次通关 2 银票');
    await expect(page.locator('.boss-goal-formula-preview')).toHaveCount(0);
    const association = page.getByRole('combobox', { name: 'BOSS获取目标关联' });
    await expect(association.locator('img')).toHaveCount(0);
    await association.click();
    const associationList = page.getByRole('listbox', { name: 'BOSS获取目标关联' });
    await expect(associationList.locator('img')).toHaveCount(0);
    await expect(associationList.getByRole('option')).toHaveCount(1);
    await expect(associationList.getByRole('option', { name: /斯乌/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByLabel('手动指定其他 BOSS + 难度').check();
    const manualAssociation = page.getByLabel('手动指定其他BOSS难度');
    await expect(manualAssociation.locator('option').filter({ hasText: '斯乌 · 困难' })).toHaveCount(1);
    await expect(manualAssociation.locator('option').filter({ hasText: '至暗魔晶 · 混沌' })).toHaveCount(0);
    await page.getByLabel('手动指定其他 BOSS + 难度').uncheck();
    await page.getByRole('combobox', { name: 'BOSS获取目标物品' }).click();
    await page.getByRole('option', { name: '暮光祝福标记' }).click();
    await expect(page.getByRole('combobox', { name: 'BOSS获取目标关联' })).toContainText('露希妲 · 困难（预设）');
    await page.getByRole('combobox', { name: 'BOSS获取目标关联' }).click();
    const twilightAssociationList = page.getByRole('listbox', { name: 'BOSS获取目标关联' });
    await expect(twilightAssociationList.getByRole('option')).toHaveCount(2);
    await expect(twilightAssociationList.getByRole('option', { name: /斯乌/ })).toHaveCount(0);
    await page.getByRole('option', { name: '威尔 · 困难（预设）' }).click();
    await page.getByLabel('BOSS获取目标数量').fill('5');
    await page.getByLabel('BOSS目标每次通关门票消耗修正').fill('3');
    await page.getByRole('button', { name: '添加 BOSS 获取目标' }).click();
    await expect(page.getByText('BOSS 获取目标已添加。')).toBeVisible();
    const goalCard = page.locator('.boss-goal-card').filter({ hasText: '暮光祝福标记' }).first();
    await expect(goalCard).toContainText('进行中');
    await expect(goalCard).toContainText('金票 0 · 银票 3');
    await expect(goalCard).toContainText('已确认通过 2 次 · 消耗金票 0 / 银票 3 · 该物品实际掉落 2 件 · 单次平均实际掉落 1 件/次');
    await expect(goalCard).toContainText('历史实际估算：');
    await expect(goalCard).toContainText('剩余 3 ÷ 历史单次平均实际掉落 1 = 预计还需 3 次；预计门票 9 银票');
    await expect(goalCard).not.toContainText('理论');
    await expect(goalCard).toContainText('门票修正记录 1 条');
    await goalCard.getByRole('button', { name: '编辑目标' }).click();
    await page.getByLabel('BOSS目标每次通关门票消耗修正').fill('4');
    await page.getByRole('button', { name: '保存 BOSS 目标' }).click();
    await expect(page.getByText('BOSS 获取目标已更新。')).toBeVisible();
    await expect(goalCard).toContainText('门票修正记录 2 条');
    const achievedStatus = await page.evaluate(async () => {
      const response = await fetch('/api/inventory', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: [{ resourceId: 'twilight-mark', quantity: 5 }] }),
      });
      window.dispatchEvent(new Event('quanah-craze:inventory-change'));
      return response.status;
    });
    expect(achievedStatus).toBe(200);
    await expect(goalCard.locator('.boss-goal-status')).toContainText('已达成');
    await expect(goalCard).toContainText('已达成目标，停止估算');
    await expect.poll(async () =>
      page.evaluate(() => {
        const goals = JSON.parse(localStorage.getItem('quanah-craze.boss-goals') ?? '[]') as { completed?: boolean }[];
        return goals.some((goal) => goal.completed === true);
      }),
    ).toBe(true);
    await page.getByRole('link', { name: '计时工作台', exact: true }).click();
    await expect(page.locator('.home-boss-goals-preview')).toContainText('暮光祝福标记');
    await expect(page.locator('.home-boss-goals-preview')).toContainText('已达成');
  });

  test('第三批：装备强化消耗、差值扣减/修正/删除、全息与自定义装备', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    await page.goto('/#/forge');
    await expect(page.getByRole('heading', { name: '把每一次强化，记成一本明白账。' })).toBeVisible();
    await expect(page.getByLabel('强化备注')).toHaveCount(0);
    await expect(page.locator('.forge-function-note')).toContainText('功能说明（只读）');
    await expect(page.locator('.forge-function-note')).toContainText('上火花仅 1 个节点');
    const holoFilter = page.getByRole('checkbox', { name: '仅看全息装备' });
    await expect(holoFilter).toBeVisible();
    expect(await holoFilter.evaluate((element) => getComputedStyle(element).appearance)).toBe('none');
    const checkboxBox = await holoFilter.boundingBox();
    expect(checkboxBox).not.toBeNull();
    expect(checkboxBox!.width).toBeGreaterThanOrEqual(16);
    expect(checkboxBox!.height).toBeLessThanOrEqual(20);
    await holoFilter.check();
    await expect(holoFilter).toBeChecked();
    await holoFilter.uncheck();
    const equipmentNames = await page.evaluate(async () => {
      const data = await (await fetch('/api/forge/equipment')).json();
      return data.equipment.map((item: { name: string }) => item.name);
    });
    expect(equipmentNames).toContain('监察官马牌（Inspector Mapae）');
    expect(equipmentNames).not.toContain('Inspector');
    expect(equipmentNames).not.toContain('Mapae');
    for (const removed of ['创世双手剑', '水晶枫叶徽章', '利巴斯超载战士绝望']) {
      expect(equipmentNames).not.toContain(removed);
    }
    expect(equipmentNames).toEqual(expect.arrayContaining(['武器', '副手', '纹章']));
    await page.getByRole('combobox', { name: '强化装备' }).click();
    const firstEquipmentOption = page.locator('.forge-equipment-option').first();
    await expect(firstEquipmentOption).toBeVisible();
    expect(await firstEquipmentOption.evaluate((element) => getComputedStyle(element).display)).toBe('flex');
    expect(await firstEquipmentOption.evaluate((element) => getComputedStyle(element).gap)).toBe('10px');
    expect(await firstEquipmentOption.evaluate((element) => getComputedStyle(element).paddingLeft)).toBe('12px');
    const optionIconBox = await firstEquipmentOption.locator('.forge-equip-avatar, .resource-icon').first().boundingBox();
    const optionLabelBox = await firstEquipmentOption.locator('.resource-select-option-label').boundingBox();
    expect(optionIconBox).not.toBeNull();
    expect(optionLabelBox).not.toBeNull();
    expect(Math.abs(optionIconBox!.width - optionIconBox!.height)).toBeLessThan(1);
    expect(Math.abs(optionLabelBox!.x - (optionIconBox!.x + optionIconBox!.width) - 10)).toBeLessThanOrEqual(2);
    await page.getByRole('option', { name: '永恒法师帽子' }).click();
    await expect(page.locator('.forge-stock-preview')).toContainText('永恒法师帽子');
    await expect(page.locator('.forge-stock-preview img')).toBeVisible();
    await expect(page.locator('.forge-stock-preview')).toContainText('234');
    await expect(page.getByLabel('强化备件')).toHaveValue('');
    await page.getByRole('button', { name: '添加新备件' }).click();
    const instanceDialog = page.getByRole('dialog', { name: '添加新备件' });
    await expect(instanceDialog).toBeVisible();
    await instanceDialog.getByLabel('备件名称').fill('E2E主备件');
    await instanceDialog.getByLabel('备件当前星级').fill('16');
    await instanceDialog.getByLabel('备件当前潜能').fill('真3');
    await instanceDialog.getByRole('button', { name: '保存备件' }).click();
    await expect(page.getByText('新备件已添加。').last()).toBeVisible();
    await expect(page.getByLabel('强化备件')).toContainText('E2E主备件');
    await page.getByLabel('强化节点 1 名称').fill('第一段');
    await page.getByLabel('强化节点 1 使用后剩余数量').fill('220');
    await page.getByRole('button', { name: '添加节点' }).click();
    await page.getByLabel('强化节点 2 使用后剩余数量').fill('180');
    await page.getByRole('button', { name: '保存强化消耗' }).click();
    await expect(page.getByText('强化消耗已保存，并已从现有资源扣减。').last()).toBeVisible();
    const recordCard = page.locator('.forge-record-card').first();
    await expect(recordCard).toContainText('永恒法师帽子');
    await expect(recordCard).toContainText('消耗 54 Q币（折算合并总数）');
    await expect(recordCard).toContainText('本段 -14');
    await expect(recordCard).toContainText('本段 -40');
    const qcoinBalance = async () =>
      page.evaluate(async () => {
        const [inventory, catalog] = await Promise.all([
          (await fetch('/api/inventory')).json(),
          (await fetch('/api/catalog')).json(),
        ]);
        const faces = new Map<string, number>(
          catalog.resources.find((r: { id: string }) => r.id === 'qcoin').variants.map(
            (v: { id: string; faceValue: number }) => [v.id, v.faceValue],
          ),
        );
        return inventory.entries
          .filter((e: { resourceId: string }) => e.resourceId === 'qcoin')
          .reduce((sum: number, e: { quantity: number; variantId: string | null }) =>
            sum + e.quantity * (faces.get(e.variantId ?? '') ?? 1), 0);
      });
    expect(await qcoinBalance()).toBe(180);
    await expect(page.locator('.forge-total-grid')).toContainText('54');
    await expect(page.locator('.forge-holo-tile')).toContainText('累计 0 条记录');
    await expect(page.locator('.forge-holo-tile')).not.toContainText('独立窗口');

    await recordCard.getByRole('button', { name: '修正' }).click();
    await page.locator('.forge-node-remove').nth(1).click();
    await page.getByLabel('强化节点 1 使用后剩余数量').fill('150');
    await page.getByRole('button', { name: '保存修正' }).click();
    await expect(page.getByText('强化记录已修正，库存已按新旧消耗差值调整。')).toBeVisible();
    await expect(page.locator('.forge-record-card').first()).toContainText('消耗 84 Q币');
    expect(await qcoinBalance()).toBe(150);
    await page.locator('.forge-record-card').first().getByRole('button', { name: '删除' }).click();
    await expect(page.getByText('强化记录已删除，消耗已回滚现有资源。')).toBeVisible();
    await expect(page.locator('.forge-record-card')).toHaveCount(0);
    expect(await qcoinBalance()).toBe(234);

    await page.getByLabel('强化类型').selectOption('potential');
    await expect(page.getByLabel('强化节点 1 名称')).toHaveValue('假3');
    await expect(page.locator('.forge-node-head')).toContainText('假3、真3、超3、极3');
    await page.getByLabel('强化类型').selectOption('spark');
    await expect(page.getByLabel('强化节点 1 名称')).toHaveValue('上火花');
    await expect(page.locator('.forge-node-head')).toContainText('仅 1 个节点');
    await expect(page.getByRole('button', { name: '添加节点' })).toHaveCount(0);
    await page.getByLabel('强化类型').selectOption('star');
    await expect(page.getByLabel('强化节点 1 名称')).toHaveValue('16星');
    await expect(page.locator('.forge-node-head')).toContainText('16星、17、18、20、21、22');

    await page.getByRole('button', { name: '编辑装备 武器' }).click();
    await expect(page.getByLabel('自定义装备名称')).toHaveValue('武器');
    await page.getByLabel('自定义装备名称').fill('E2E自定义武器');
    await page.getByRole('button', { name: '保存自定义装备' }).click();
    await expect(page.getByText('自定义装备已修改；历史记录仍保留原快照。')).toBeVisible();
    await expect(page.locator('.forge-custom-list')).toContainText('E2E自定义武器');

    await page.getByLabel('自定义装备名称').fill('E2E全息护肩');
    await page.getByRole('checkbox', { name: '标记为全息装备' }).check();
    await page.locator('.forge-equipment-form input[type=file]').setInputFiles(resolve('tests/fixtures/exp-sample.png'));
    await expect(page.getByRole('button', { name: '移除图片' })).toBeVisible();
    await page.getByRole('button', { name: '新增自定义装备' }).click();
    await expect(page.getByText('自定义装备已加入装备池。')).toBeVisible();
    await expect(page.locator('.forge-custom-list')).toContainText('E2E全息护肩');
    await expect(page.locator('.forge-custom-list')).toContainText('（全息）');
    await page.getByRole('button', { name: '删除装备 E2E全息护肩' }).click();
    await expect(page.getByText('自定义装备已删除，历史记录仍保留名称与图片快照。')).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出强化 CSV' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/forge.*\.csv$/);
  });

  test('第一批：内置经验表自动进位、覆盖提示与按小时/次数统计', async ({ page }) => {
    await page.goto('/#/settings');
    await expect(page.locator('.exp-table-card')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '等级经验表' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '关于 / 开源声明 / 支持作者' })).toBeVisible();
    await expect(page.locator('.about-card')).toContainText('非官方粉丝工具');
    await expect(page.locator('.about-card')).toContainText('不登录游戏账号');
    await expect(page.locator('.about-card')).toContainText('MIT License');
    await expect(page.locator('.about-card')).toContainText('ciccicham@outlook.com');
    await expect(page.locator('.about-card')).toContainText('QQ：724504353');
    await expect(page.locator('.app-footer')).toContainText('与 Nexon、冒险岛官方及 GMS Quanah World 运营方无关');
    await expect(page.locator('.app-footer')).toContainText('724504353');
    const sponsor = page.getByRole('button', { name: '放大查看赞赏码' });
    await expect(sponsor).toBeVisible();
    await sponsor.scrollIntoViewIfNeeded();
    await expect.poll(async () =>
      await sponsor.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
    ).toBe(true);
    await sponsor.click();
    const sponsorDialog = page.getByRole('dialog', { name: '支持作者 / 赞赏码' });
    await expect(sponsorDialog).toBeVisible();
    await expect(sponsorDialog.locator('.sponsor-modal-image img')).toBeVisible();
    await sponsorDialog.getByRole('button', { name: '关闭预览' }).click();
    await expect(sponsorDialog).toHaveCount(0);
    const settingsCards = await page.locator('.settings-grid > .settings-card').evaluateAll(
      (cards) => cards.map((card) => card.getBoundingClientRect().height),
    );
    expect(settingsCards).toHaveLength(2);
    expect(Math.abs(settingsCards[0]! - settingsCards[1]!)).toBeLessThan(1);
    await page.getByRole('link', { name: '现有资源', exact: true }).click();
    await page.getByLabel('当前等级', { exact: true }).fill('260');
    await page.getByLabel('当前等级内经验值', { exact: true }).fill('1800000000000');
    await expect(page.locator('.exp-progress-grid')).toContainText('1,731,919,984,062');
    await expect(page.locator('.exp-ready-note')).toContainText('已满足升级条件');
    await page.getByRole('button', { name: '更新等级' }).click();
    await expect(page.getByLabel('当前等级', { exact: true })).toHaveValue('261');
    await expect(page.getByLabel('当前等级内经验值', { exact: true })).toHaveValue('68080015938');
    await expect(page.locator('.exp-progress-grid')).toContainText('1,749,239,183,902');
    await page.getByRole('button', { name: '重置当前经验' }).click();
    await expect(page.getByLabel('当前等级内经验值', { exact: true })).toHaveValue('0');
    await page.getByLabel('当前等级', { exact: true }).fill('300');
    await expect(page.locator('.exp-progress-note')).toContainText('已达到内置经验表最高等级 Lv.300');
    await page.getByLabel('当前等级', { exact: true }).fill('301');
    await expect(page.locator('.exp-progress-note')).toContainText('内置经验表未覆盖该等级');
    await page.getByLabel('当前等级', { exact: true }).fill('261');
    await page.getByRole('button', { name: '保存现有资源' }).click();
    await expect(page.getByText('现有资源已保存。')).toBeVisible();
    const expState = await page.evaluate(async () => {
      const data = await (await fetch('/api/inventory')).json();
      return {
        level: data.expLevel,
        quantity: data.entries.find((entry: { resourceId: string }) => entry.resourceId === 'exp')?.quantity,
      };
    });
    expect(expState).toEqual({ level: 261, quantity: 0 });

    const created = await page.evaluate(async () => {
      for (let index = 0; index < 7; index += 1) {
        const sessionResponse = await fetch('/api/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            activity: 'hunt',
            sceneId: 'stage-1-1',
            modeId: 'mode-solo',
            durationSeconds: 60,
            roundingStepSeconds: 60,
            rateDecimals: 2,
          }),
        });
        const session = await sessionResponse.json();
        await fetch(`/api/sessions/${session.id}/loot`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entries: [{ resourceId: 'sacred-symbol-selector-coupon', quantity: index + 1 }],
          }),
        });
        await fetch(`/api/sessions/${session.id}/finalize`, { method: 'POST' });
      }
      return 7;
    });
    expect(created).toBe(7);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
    const today = `${part('year')}-${part('month')}-${part('day')}`;
    await page.getByRole('link', { name: '数据统计', exact: true }).click();
    await expect(page).toHaveURL(/#\/stats/);
    await expect(page.getByRole('heading', { name: '把运气，放回时间里看。' })).toBeVisible();
    await page.getByLabel('开始日期').fill(today);
    await page.getByLabel('结束日期').fill(today);
    await page.getByLabel('统计时间分组').selectOption('day');
    await page.getByLabel('时间统计粒度').selectOption('hour');
    await expect(page.locator('.stats-page')).toContainText('按天 · 按小时');
    await expect(page.locator('.time-chart-card')).toBeVisible();
    await page.getByLabel('时间统计粒度').selectOption('count');
    await page.getByLabel('每几次分桶').selectOption('5');
    await expect(page.locator('.stats-page')).toContainText('第1–5次');
    await expect(page.locator('.stats-page')).toContainText('第6–7次');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出当前 CSV' }).click(),
    ]);
    const csv = readFileSync((await download.path())!, 'utf8');
    expect(csv).toContain('按次数·每5次');
    expect(csv).toContain('第1–5次');
  });

  test('第五批：现有资源总获取/总消耗对照、门票与Q币消耗详情筛选', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    await page.goto('/');
    const setup = await page.evaluate(async () => {
      const call = async (
        url: string,
        method = 'GET',
        body?: Record<string, unknown>,
      ) => {
        const response = await fetch(url, {
          method,
          headers: body ? { 'Content-Type': 'application/json' } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        });
        const text = await response.text();
        if (!response.ok) throw new Error(`${method} ${url} ${response.status} ${text}`);
        return text ? JSON.parse(text) : null;
      };
      await call('/api/data/reset', 'POST', { confirmation: '清除' });
      const session = await call('/api/sessions', 'POST', {
        activity: 'hunt', sceneId: 'stage-1-1', modeId: 'mode-solo',
        durationSeconds: 600, roundingStepSeconds: 10, rateDecimals: 2,
      });
      await call(`/api/sessions/${session.id}/loot`, 'PUT', {
        entries: [
          { resourceId: 'mesos', quantity: 100 },
          { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 2 },
          { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
          { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 4 },
        ],
        dismantleTotalSingleQcoin: 20,
      });
      await call(`/api/sessions/${session.id}/finalize`, 'POST');
      await call('/api/inventory', 'PATCH', {
        entries: [
          { resourceId: 'silver-ticket', quantity: 10 },
          { resourceId: 'gold-ticket', quantity: 10 },
          { resourceId: 'mapae-fragment', quantity: 10 },
        ],
      });
      const will = await call('/api/boss', 'POST', {
        bossId: 'will', difficulty: 'hard', clears: 2, ticketsUsed: 3,
        note: 'E2E 台账手动门票', entries: [
          { resourceId: 'twilight-mark', quantity: 2, dropClears: 1 },
          { resourceId: 'commander-earring', quantity: 7, dropClears: 2 },
        ],
      });
      await call(`/api/boss/${will.id}/finalize`, 'POST');
      const seren = await call('/api/boss', 'POST', {
        bossId: 'chosen-seren', difficulty: 'hard', clears: 1, entries: [],
      });
      await call(`/api/boss/${seren.id}/finalize`, 'POST');
      const equipment = (await call('/api/forge/equipment')).equipment as { id: string; name: string }[];
      const hat = equipment.find((item) => item.name === '永恒法师帽子')!;
      const holo = equipment.find((item) => item.name === '[全息] 梦幻腰带')!;
      await call('/api/forge/records', 'POST', {
        equipmentId: hat.id, type: 'star',
        nodes: [{ name: '16星', remaining: 430 }], note: 'E2E 台账强化',
      });
      await call('/api/forge/records', 'POST', {
        equipmentId: holo.id, type: 'spark',
        nodes: [{ name: '上火花', remaining: 420 }], note: 'E2E 全息强化',
      });
      await call('/api/inventory', 'PATCH', {
        entries: [{ resourceId: 'mesos', quantity: 90 }],
      });
      const ledger = await call('/api/inventory/ledger');
      return {
        qcoin: ledger.entries.find((entry: { resourceId: string }) => entry.resourceId === 'qcoin'),
        silver: ledger.entries.find((entry: { resourceId: string }) => entry.resourceId === 'silver-ticket'),
        gold: ledger.entries.find((entry: { resourceId: string }) => entry.resourceId === 'gold-ticket'),
      };
    });
    expect(setup.qcoin).toMatchObject({
      totalAcquired: 450, totalConsumed: 30, currentQuantity: 420, dismantledQcoinAcquired: 18,
    });
    expect(setup.silver).toMatchObject({ totalConsumed: 3, currentQuantity: 7 });
    expect(setup.gold).toMatchObject({ totalConsumed: 1, currentQuantity: 9 });

    await page.goto('/#/inventory');
    await expect(page.getByRole('heading', { name: '你手上，现在有什么。' })).toBeVisible();
    await expect(page.locator('.inventory-ledger-metrics').first()).toBeVisible();
    const rows = page.locator('.inventory-row');
    expect(await rows.count()).toBeGreaterThan(30);
    await expect(rows.locator('.inventory-ledger-metrics')).toHaveCount(await rows.count());
    const rowFor = (name: string) =>
      rows.filter({ has: page.locator('.inventory-identity > strong', { hasText: new RegExp(`^${name}$`) }) });
    const metricValues = async (name: string) =>
      await rowFor(name).locator('.inventory-ledger-metric strong').allTextContents();
    expect(await metricValues('Q币')).toEqual(['450', '30', '420']);
    expect(await metricValues('银票')).toEqual(['0', '3', '7']);
    expect(await metricValues('金票')).toEqual(['0', '1', '9']);
    expect(await metricValues('金币')).toEqual(['100', '0', '90']);
    expect(await metricValues('船长姿态耳环')).toEqual(['7', '0', '7']);

    const qcoinRow = rowFor('Q币');
    await expect(qcoinRow.locator('.inventory-ledger-breakdown'))
      .toContainText('历史累计分解获得：18 Q币（已并入单颗库存）');
    const qcoinDetails = qcoinRow.locator('.inventory-consumption-details');
    await expect(qcoinDetails.locator('summary')).toContainText('累计 30 Q币（装备强化）');
    await qcoinDetails.locator('summary').click();
    await expect(qcoinDetails.locator('tbody tr')).toHaveCount(2);
    await expect(qcoinDetails).toContainText('E2E 台账强化');
    await expect(qcoinDetails).toContainText('E2E 全息强化');
    await qcoinDetails.getByLabel('强化消耗详情筛选装备').selectOption('永恒法师帽子');
    await expect(qcoinDetails.locator('tbody tr')).toHaveCount(1);
    await expect(qcoinDetails.locator('tbody tr')).toContainText('上星');
    await qcoinDetails.getByLabel('强化消耗详情筛选类型').selectOption('spark');
    await expect(qcoinDetails.locator('.inventory-consumption-empty')).toBeVisible();
    await qcoinDetails.getByLabel('强化消耗详情筛选装备').selectOption('');
    await expect(qcoinDetails.locator('tbody tr')).toHaveCount(1);
    await expect(qcoinDetails.locator('tbody tr')).toContainText('[全息] 梦幻腰带');
    await qcoinDetails.getByRole('checkbox', { name: '仅看全息装备' }).check();
    await expect(qcoinDetails.locator('tbody tr')).toHaveCount(1);
    await qcoinDetails.getByLabel('强化消耗详情筛选类型').selectOption('');
    await expect(qcoinDetails.locator('tbody tr')).toHaveCount(1);
    await qcoinDetails.getByRole('checkbox', { name: '仅看全息装备' }).uncheck();
    await expect(qcoinDetails.locator('tbody tr')).toHaveCount(2);

    const silverRow = rowFor('银票');
    const silverDetails = silverRow.locator('.inventory-consumption-details');
    await expect(silverDetails.locator('summary')).toContainText('累计 3 银票');
    await silverDetails.locator('summary').click();
    await expect(silverDetails.locator('tbody tr')).toHaveCount(1);
    await expect(silverDetails).toContainText('威尔 · 困难');
    await expect(silverDetails).toContainText('通过'); // 表头含通过次数
    await expect(silverDetails).toContainText('3 银票（手动修正）');
    await expect(silverDetails).toContainText('E2E 台账手动门票');
    await silverDetails.getByLabel('门票消耗详情筛选BOSS').selectOption('will');
    await expect(silverDetails.locator('tbody tr')).toHaveCount(1);
    await silverDetails.getByLabel('门票消耗详情结束日期').fill('2000-01-01');
    await expect(silverDetails.locator('.inventory-consumption-empty')).toBeVisible();
    await silverDetails.getByLabel('门票消耗详情结束日期').fill('');
    await expect(silverDetails.locator('tbody tr')).toHaveCount(1);

    const goldRow = rowFor('金票');
    const goldDetails = goldRow.locator('.inventory-consumption-details');
    await expect(goldDetails.locator('summary')).toContainText('累计 1 金票');
    await goldDetails.locator('summary').click();
    await expect(goldDetails.locator('tbody tr')).toHaveCount(1);
    await expect(goldDetails).toContainText('神选者塞伦 · 困难');
    await expect(goldDetails).toContainText('1 金票');
    await expect(goldDetails).not.toContainText('手动修正');

    await page.goto('/#/boss');
    await expect(page.getByRole('heading', { name: '每一次通关，都有据可查。' })).toBeVisible();
    const willCard = page.locator('.boss-record-card').filter({ hasText: '威尔 · 困难' });
    await expect(willCard).toHaveCount(1);
    await willCard.getByRole('button', { name: '修正' }).click();
    await expect(page.getByRole('heading', { name: '修正 BOSS 记录' })).toBeVisible();
    await expect(page.getByLabel('通过次数')).toHaveValue('2');
    await expect(page.getByLabel('实际门票消耗')).toHaveValue('3');
    await page.getByLabel('实际门票消耗').fill('2');
    await page.getByLabel('BOSS掉落 暮光祝福标记 数量').fill('1');
    await page.getByLabel('BOSS掉落 船长姿态耳环 数量').fill('3');
    await page.getByRole('button', { name: '保存 BOSS 修正' }).click();
    await expect(page.getByText('BOSS 记录已修正；掉落、门票、统计与消耗详情已按差额更新。')).toBeVisible();
    const correctedCard = page.locator('.boss-record-card').filter({ hasText: '威尔 · 困难' });
    await expect(correctedCard).toContainText('门票 2 / 默认 4（手动修正）');
    await expect(correctedCard).toContainText('暮光祝福标记 × 1');
    await expect(correctedCard).toContainText('船长姿态耳环 × 3');
    await page.goto('/#/inventory');
    await expect(page.locator('.inventory-ledger-metrics').first()).toBeVisible();
    expect(await metricValues('银票')).toEqual(['0', '2', '8']);
    expect(await metricValues('暮光祝福标记')).toEqual(['1', '0', '1']);
    expect(await metricValues('船长姿态耳环')).toEqual(['3', '0', '3']);
    await expect(rowFor('银票').locator('.inventory-consumption-details > summary')).toContainText('累计 2 银票');

    await page.goto('/#/boss');
    await expect(page.getByRole('heading', { name: '每一次通关，都有据可查。' })).toBeVisible();
    await page.locator('.boss-record-card').filter({ hasText: '威尔 · 困难' })
      .getByRole('button', { name: '删除' }).click();
    await expect(page.getByText('BOSS 记录已删除，掉落库存与门票已回滚。')).toBeVisible();
    await expect(page.locator('.boss-record-card').filter({ hasText: '威尔 · 困难' })).toHaveCount(0);
    await page.goto('/#/inventory');
    await expect(page.locator('.inventory-ledger-metrics').first()).toBeVisible();
    expect(await metricValues('银票')).toEqual(['0', '0', '10']);
    expect(await metricValues('暮光祝福标记')).toEqual(['0', '0', '0']);
    expect(await metricValues('船长姿态耳环')).toEqual(['0', '0', '0']);
  });

  test('第六批：版本与手动更新入口、赞赏悬浮入口拖动持久化与关闭重开', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/#/settings');
    await expect(page.getByRole('heading', { name: '版本与更新' })).toBeVisible();
    await expect(page.locator('.version-number')).toHaveText('v1.5.0');
    const updateLink = page.getByRole('link', { name: '前往下载最新版' });
    await expect(updateLink).toHaveAttribute('href', 'https://wwayl.lanzouw.com/b0hehvzlg');
    await expect(updateLink).toHaveAttribute('target', '_blank');
    await expect(updateLink).toHaveAttribute('rel', /noopener/);
    await expect(updateLink).toHaveAttribute('rel', /noreferrer/);
    const versionCard = page.locator('.version-update-card');
    await expect(versionCard).toContainText('6666');
    await expect(versionCard).toContainText('请前往蓝奏云下载最新版');
    await expect(versionCard).toContainText('关闭旧的控制台窗口');
    await expect(versionCard).toContainText('%LocalAppData%\\GMSRQ');
    await expect(versionCard).toContainText('backups');
    await expect(versionCard).toContainText('不会自动下载、解压或覆盖程序');
    await page.getByRole('button', { name: '复制提取码' }).click();
    await expect(page.getByText('提取码 6666 已复制。')).toBeVisible();
    await expect(page.getByRole('button', { name: '已复制提取码' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('6666');
    await expect(page.getByRole('button', { name: '退出本地服务' })).toBeVisible();

    const float = page.locator('.appreciation-float');
    await expect(float).toBeVisible();
    await expect(float).toContainText('赞赏');
    await expect(page.getByRole('button', { name: '关闭赞赏悬浮入口' })).toBeVisible();
    const beforeDrag = await float.boundingBox();
    expect(beforeDrag).not.toBeNull();
    await page.mouse.move(beforeDrag!.x + beforeDrag!.width / 2, beforeDrag!.y + 28);
    await page.mouse.down();
    await page.mouse.move(beforeDrag!.x - 130, beforeDrag!.y + 45, { steps: 7 });
    await page.mouse.up();
    const afterDrag = await float.boundingBox();
    expect(afterDrag).not.toBeNull();
    expect(afterDrag!.x).toBeLessThan(beforeDrag!.x - 100);
    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('quanah-craze.appreciation-float') ?? 'null') as
        | { visible?: boolean; x?: number; y?: number }
        | null,
    );
    expect(stored?.visible).toBe(true);
    expect(Number.isFinite(stored?.x)).toBe(true);
    expect(Number.isFinite(stored?.y)).toBe(true);
    await expect(page.getByRole('dialog', { name: '支持作者 / 赞赏' })).toHaveCount(0);

    await page.getByRole('button', { name: '打开赞赏支持' }).click();
    const floatDialog = page.getByRole('dialog', { name: '支持作者 / 赞赏' });
    await expect(floatDialog).toBeVisible();
    await expect(floatDialog.locator('img')).toBeVisible();
    await floatDialog.getByRole('button', { name: '关闭预览' }).click();
    await expect(floatDialog).toHaveCount(0);

    await page.getByRole('navigation', { name: '主导航' })
      .getByRole('link', { name: '物品与目录', exact: true }).click();
    await expect(float).toBeVisible();
    const afterNavigate = await float.boundingBox();
    expect(Math.abs(afterNavigate!.x - afterDrag!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(afterNavigate!.y - afterDrag!.y)).toBeLessThanOrEqual(1);
    await page.reload();
    await expect(float).toBeVisible();
    const afterReload = await float.boundingBox();
    expect(Math.abs(afterReload!.x - afterDrag!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(afterReload!.y - afterDrag!.y)).toBeLessThanOrEqual(1);

    await float.getByRole('button', { name: '关闭赞赏悬浮入口' }).click();
    await expect(float).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.appreciation-float')).toHaveCount(0);
    await page.goto('/#/settings');
    const floatToggle = page.getByRole('checkbox', { name: '显示右侧悬浮赞赏入口' });
    await expect(floatToggle).not.toBeChecked();
    await floatToggle.check();
    await expect(float).toBeVisible();
    expect(await page.evaluate(() =>
      JSON.parse(localStorage.getItem('quanah-craze.appreciation-float') ?? 'null')?.visible,
    )).toBe(true);
  });

  test('第七批：爬塔分解 Q币、整数清洗、BOSS 目标概览与次数步进', async ({ page }) => {
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto('/');
    const resetStatus = await page.evaluate(async () => {
      const response = await fetch('/api/data/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: '清除' }),
      });
      localStorage.clear();
      return response.status;
    });
    expect(resetStatus).toBe(200);
    await page.reload({ waitUntil: 'networkidle' });

    // 爬塔与刷怪同口径：确认后把分解所得加入单颗 Q币库存和统计。
    await page.locator('.activity-option').filter({ hasText: '爬塔' }).click();
    await page.getByLabel('用时取整单位（秒）').fill('1');
    await page.getByRole('button', { name: '开始计时' }).click();
    await page.waitForURL(/#\/session\//);
    await page.waitForTimeout(1_200);
    await page.getByRole('button', { name: /提前结束计时/ }).click();
    await page.getByLabel('本次结束层').fill('10');
    await page.getByLabel('Q币 单颗', { exact: true }).fill('4');
    await page.getByLabel('分解后单颗Q币总数').fill('24');
    await expect(page.locator('.dismantle-preview')).toContainText('24 − 4 = 20 单颗 Q币');
    await page.getByRole('button', { name: '保存本局记录' }).click();
    await expect(page.getByText('本局记录已保存。')).toBeVisible();
    await page.getByRole('button', { name: /确认结算/ }).click();
    await expect(page.locator('.status-completed').first()).toBeVisible();

    const towerResult = await page.evaluate(async () => {
      const [inventory, stats, sessions] = await Promise.all([
        (await fetch('/api/inventory')).json(),
        (await fetch('/api/stats?precision=6')).json(),
        (await fetch('/api/sessions')).json(),
      ]);
      const qcoin = stats.groups[0].resources.find(
        (row: { resourceId: string }) => row.resourceId === 'qcoin',
      );
      return {
        single: inventory.entries.find(
          (entry: { resourceId: string; variantId: string }) =>
            entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-1',
        )?.quantity,
        direct: qcoin?.directQuantity,
        dismantled: qcoin?.dismantledQuantity,
        quantity: qcoin?.quantity,
        sessionId: sessions.sessions.find(
          (session: { status: string }) => session.status === 'completed',
        )?.id,
      };
    });
    expect(towerResult).toMatchObject({
      single: 24,
      direct: 4,
      dismantled: 20,
      quantity: 24,
    });
    const correctionStatus = await page.evaluate(async (sessionId) => {
      const response = await fetch(`/api/sessions/${sessionId}/correction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: 'E2E 修正爬塔分解总数',
          dismantleTotalSingleQcoin: 14,
        }),
      });
      return response.status;
    }, towerResult.sessionId);
    expect(correctionStatus).toBe(200);
    await expect.poll(async () =>
      page.evaluate(async () => {
        const [inventory, stats] = await Promise.all([
          (await fetch('/api/inventory')).json(),
          (await fetch('/api/stats?precision=6')).json(),
        ]);
        return {
          single: inventory.entries.find(
            (entry: { resourceId: string; variantId: string }) =>
              entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-1',
          )?.quantity,
          dismantled: stats.groups[0].resources.find(
            (row: { resourceId: string }) => row.resourceId === 'qcoin',
          )?.dismantledQuantity,
        };
      }),
    ).toEqual({ single: 14, dismantled: 10 });
    await page.getByRole('button', { name: '删除记录' }).click();
    await expect(
      page.getByText('记录已删除并退出统计，写入现有资源的产出已回滚；历史快照仍保留。'),
    ).toBeVisible();
    await expect(page.locator('.status-void').first()).toBeVisible();
    const deletedTower = await page.evaluate(async () => {
      const inventory = await (await fetch('/api/inventory')).json();
      const stats = await (await fetch('/api/stats')).json();
      return {
        single: inventory.entries.find(
          (entry: { resourceId: string; variantId: string }) =>
            entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-1',
        )?.quantity,
        groups: stats.groups.length,
      };
    });
    expect(deletedTower).toEqual({ single: 0, groups: 0 });

    // 大整数输入自动去除游戏复制值中的英文点号/逗号并保存。
    await page.goto('/#/inventory');
    await expect(page.getByRole('heading', { name: '你手上，现在有什么。' })).toBeVisible();
    const mesosInput = page.getByLabel('现有 金币 数量');
    await mesosInput.fill('18,995,422');
    await expect(mesosInput).toHaveValue('18995422');
    const expInput = page.getByLabel('当前等级内经验值', { exact: true });
    await expInput.fill('36.506.800.060.708');
    await expect(expInput).toHaveValue('36506800060708');
    await page.getByRole('button', { name: '保存现有资源' }).click();
    await expect(page.getByText('现有资源已保存。')).toBeVisible();
    const cleanedInventory = await page.evaluate(async () => {
      const inventory = await (await fetch('/api/inventory')).json();
      return {
        mesos: inventory.entries.find(
          (entry: { resourceId: string }) => entry.resourceId === 'mesos',
        )?.quantity,
        exp: inventory.entries.find(
          (entry: { resourceId: string }) => entry.resourceId === 'exp',
        )?.quantity,
      };
    });
    expect(cleanedInventory).toEqual({ mesos: 18995422, exp: 36506800060708 });

    // 首页 BOSS 目标卡片：2–3 列网格；无记录时显示通过 0 次、消耗 0 银票 / 金票；样本不足明确提示。
    await page.evaluate(() => {
      const now = new Date().toISOString();
      localStorage.setItem('quanah-craze.boss-goals', JSON.stringify([
        {
          id: 'e2e-boss-known',
          resourceId: 'twilight-mark',
          bossId: 'will',
          difficulty: 'hard',
          targetQuantity: 1,
          ticketPerClearOverride: null,
          ticketHistory: [],
          completed: false,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'e2e-boss-unknown',
          resourceId: 'eternal-chaos-dark-box',
          bossId: 'lucid',
          difficulty: 'hard',
          targetQuantity: 1,
          ticketPerClearOverride: null,
          ticketHistory: [],
          completed: false,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
        },
      ]));
    });
    await page.goto('/');
    const bossPreview = page.locator('.home-boss-goals-preview');
    await expect(bossPreview).toContainText('通过 0 次');
    await expect(bossPreview).toContainText('通过 0 次 · 消耗 0 银票/金票');
    await expect(bossPreview).toContainText('样本不足，暂无法估算');
    await expect(bossPreview).not.toContainText('暂无有效记录');
    await expect(bossPreview.locator('.home-boss-goal-card')).toHaveCount(2);
    const iconBoxes = await bossPreview.locator('.resource-icon').evaluateAll((icons) =>
      icons.map((icon) => {
        const box = icon.getBoundingClientRect();
        const image = icon.querySelector('img')?.getBoundingClientRect();
        return {
          width: box.width,
          height: box.height,
          imageWidth: image?.width ?? 0,
          imageHeight: image?.height ?? 0,
          background: getComputedStyle(icon).backgroundImage,
        };
      }),
    );
    expect(iconBoxes).toHaveLength(2);
    for (const box of iconBoxes) {
      expect(box.width).toBeGreaterThanOrEqual(24);
      expect(box.width).toBeLessThanOrEqual(34);
      expect(box.height).toBeLessThanOrEqual(34);
      expect(Math.abs(box.width - box.height)).toBeLessThan(1);
      expect(box.imageWidth).toBeLessThanOrEqual(34);
      expect(box.imageHeight).toBeLessThanOrEqual(34);
      expect(box.background).not.toContain('rgb(0, 0, 0)');
    }
    const achievedStatus = await page.evaluate(async () => {
      const response = await fetch('/api/inventory', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: [{ resourceId: 'twilight-mark', quantity: 1 }] }),
      });
      window.dispatchEvent(new Event('quanah-craze:inventory-change'));
      return response.status;
    });
    expect(achievedStatus).toBe(200);
    await expect(bossPreview).toContainText('已达成');

    // 通过次数 ±1 按钮：手动输入联动、下限 0、可按住连续调整。
    await page.goto('/#/boss');
    await expect(page.getByRole('heading', { name: '每一次通关，都有据可查。' })).toBeVisible();
    const clearsInput = page.getByLabel('通过次数');
    await clearsInput.fill('0');
    await page.getByRole('button', { name: '通行次数减1' }).click();
    await expect(clearsInput).toHaveValue('0');
    await clearsInput.fill('5');
    await page.getByRole('button', { name: '通行次数加1' }).click();
    await expect(clearsInput).toHaveValue('6');
    await page.getByRole('button', { name: '通行次数减1' }).click();
    await expect(clearsInput).toHaveValue('5');
    await clearsInput.fill('8');
    await page.getByRole('button', { name: '通行次数加1' }).click();
    await expect(clearsInput).toHaveValue('9');
    const plus = page.getByRole('button', { name: '通行次数加1' });
    const plusBox = await plus.boundingBox();
    expect(plusBox).not.toBeNull();
    await page.mouse.move(plusBox!.x + plusBox!.width / 2, plusBox!.y + plusBox!.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await expect.poll(async () => Number(await clearsInput.inputValue())).toBeGreaterThanOrEqual(11);
  });

  test('第八批：现有资源手动使用/丢失、分配卡换金币与流水提示', async ({ page }) => {
    await page.goto('/');
    const resetStatus = await page.evaluate(async () => {
      const reset = await fetch('/api/data/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: '清除' }),
      });
      localStorage.clear();
      const inventory = await fetch('/api/inventory', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entries: [
            { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 5 },
            { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 2 },
            { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 1 },
            { resourceId: 'sacred-symbol-selector-coupon', quantity: 10 },
            { resourceId: 'twilight-mark', quantity: 5 },
            { resourceId: 'gold-ticket', quantity: 5 },
            { resourceId: 'silver-ticket', quantity: 5 },
            { resourceId: 'mesos', quantity: 5 },
            { resourceId: 'mapae-fragment', quantity: 5 },
            { resourceId: 'quanah-eternal-armor-box', quantity: 4 },
            { resourceId: 'allotment-card', quantity: 5 },
          ],
        }),
      });
      return { reset: reset.status, inventory: inventory.status };
    });
    expect(resetStatus).toEqual({ reset: 200, inventory: 200 });
    await page.goto('/#/inventory');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: '你手上，现在有什么。' })).toBeVisible();
    for (const name of ['金票', '银票', '金币', '马牌', 'Q币']) {
      await expect(page.getByRole('button', { name: `使用 ${name}` })).toHaveCount(0);
      await expect(page.getByRole('button', { name: `破碎 ${name}` })).toHaveCount(0);
      await expect(page.getByRole('button', { name: `丢失 ${name}` })).toHaveCount(0);
    }
    // Q币不保留普通使用/丢失按钮，三种规格的现有数量保持不变。
    await expect(page.getByLabel('现有 Q币 单颗', { exact: true })).toHaveValue('5');
    await expect(page.getByLabel('现有 Q币 ×10', { exact: true })).toHaveValue('2');
    await expect(page.getByLabel('现有 Q币 ×100', { exact: true })).toHaveValue('1');

    await page.getByRole('button', { name: '使用 原初徽章交换券' }).click();
    const couponDialog = page.getByRole('dialog', { name: '使用 原初徽章交换券' });
    await couponDialog.getByLabel('使用数量').fill('999');
    await couponDialog.getByRole('button', { name: '确认使用' }).click();
    await expect(couponDialog.getByRole('alert')).toContainText('不能使用超过当前持有量 10');
    await couponDialog.getByRole('button', { name: '取消' }).click();
    await expect(page.getByLabel('现有 原初徽章交换券 数量')).toHaveValue('10');
    await page.getByRole('button', { name: '使用 原初徽章交换券' }).click();
    const couponDialog2 = page.getByRole('dialog', { name: '使用 原初徽章交换券' });
    await couponDialog2.getByLabel('使用数量').fill('2');
    await couponDialog2.getByRole('button', { name: '确认使用' }).click();
    await expect(couponDialog2).toHaveCount(0);
    await expect(page.getByLabel('现有 原初徽章交换券 数量')).toHaveValue('8');

    // 箱子类（名称含“箱”）使用；装备/BOSS 掉落装备改为“丢失”。
    await page.getByRole('button', { name: '使用 辉耀箱子：上四' }).click();
    const boxDialog = page.getByRole('dialog', { name: '使用 辉耀箱子：上四' });
    await boxDialog.getByLabel('使用数量').fill('1');
    await boxDialog.getByRole('button', { name: '确认使用' }).click();
    await expect(boxDialog).toHaveCount(0);
    await expect(page.getByLabel('现有 辉耀箱子：上四 数量')).toHaveValue('3');

    await expect(page.getByRole('button', { name: '使用 暮光祝福标记' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '破碎 暮光祝福标记' })).toHaveCount(0);
    await page.getByRole('button', { name: '丢失 暮光祝福标记' }).click();
    const lostDialog = page.getByRole('dialog', { name: '丢失 暮光祝福标记' });
    await lostDialog.getByLabel('丢失数量').fill('2');
    await lostDialog.getByRole('button', { name: '确认丢失' }).click();
    await expect(lostDialog).toHaveCount(0);
    await expect(page.getByLabel('现有 暮光祝福标记 数量')).toHaveValue('3');

    // 分配卡使用：每张自动增加 2,500,000 金币，多张按倍数累加。
    await page.getByRole('button', { name: '使用 分配卡' }).click();
    const cardDialog = page.getByRole('dialog', { name: '使用 分配卡' });
    await expect(cardDialog).toContainText('2,500,000 金币');
    await cardDialog.getByLabel('使用数量').fill('2');
    await expect(cardDialog).toContainText('本次预计增加金币 5,000,000');
    await cardDialog.getByRole('button', { name: '确认使用' }).click();
    await expect(cardDialog).toHaveCount(0);
    await expect(page.getByLabel('现有 分配卡 数量')).toHaveValue('3');
    await expect(page.getByLabel('现有 金币 数量')).toHaveValue('5000005');

    const afterConsume = await page.evaluate(async () => {
      const [inventory, ledger] = await Promise.all([
        (await fetch('/api/inventory')).json(),
        (await fetch('/api/inventory/ledger')).json(),
      ]);
      const qcoin = ledger.entries.find(
        (entry: { resourceId: string }) => entry.resourceId === 'qcoin',
      );
      const mesos = ledger.entries.find(
        (entry: { resourceId: string }) => entry.resourceId === 'mesos',
      );
      return {
        qcoinTotal: inventory.entries
          .filter((entry: { resourceId: string }) => entry.resourceId === 'qcoin')
          .reduce(
            (sum: number, entry: { variantId: string; quantity: number }) =>
              sum + entry.quantity * (entry.variantId === 'qcoin-100' ? 100 : entry.variantId === 'qcoin-10' ? 10 : 1),
            0,
          ),
        ledgerQcoin: { totalAcquired: qcoin.totalAcquired, manualConsumed: qcoin.manualConsumed },
        mesos: {
          totalAcquired: mesos.totalAcquired,
          exchangeAcquired: mesos.exchangeAcquired,
          currentQuantity: mesos.currentQuantity,
        },
        exchanges: ledger.inventoryExchanges.map(
          (entry: {
            sourceResourceId: string;
            sourceQuantity: number;
            targetResourceId: string;
            targetQuantity: number;
            note: string;
          }) => ({
            sourceResourceId: entry.sourceResourceId,
            sourceQuantity: entry.sourceQuantity,
            targetResourceId: entry.targetResourceId,
            targetQuantity: entry.targetQuantity,
            note: entry.note,
          }),
        ),
        details: ledger.inventoryConsumptions.map(
          (entry: { resourceId: string; action: string; note: string; quantity: number; variantLabel: string | null }) => ({
            resourceId: entry.resourceId,
            action: entry.action,
            note: entry.note,
            quantity: entry.quantity,
            variantLabel: entry.variantLabel,
          }),
        ),
      };
    });
    expect(afterConsume.qcoinTotal).toBe(125);
    expect(afterConsume.ledgerQcoin).toEqual({ totalAcquired: 0, manualConsumed: 0 });
    expect(afterConsume.mesos).toEqual({
      totalAcquired: 5_000_000,
      exchangeAcquired: 5_000_000,
      currentQuantity: 5_000_005,
    });
    expect(afterConsume.exchanges).toEqual([
      {
        sourceResourceId: 'allotment-card',
        sourceQuantity: 2,
        targetResourceId: 'mesos',
        targetQuantity: 5_000_000,
        note: '使用分配卡换取金币',
      },
    ]);
    expect(afterConsume.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          resourceId: 'quanah-eternal-armor-box',
          action: 'use',
          note: '手动使用',
          quantity: 1,
        }),
        expect.objectContaining({
          resourceId: 'sacred-symbol-selector-coupon',
          action: 'use',
          note: '手动使用',
          quantity: 2,
        }),
        expect.objectContaining({
          resourceId: 'twilight-mark',
          action: 'lost',
          note: '手动丢失',
          quantity: 2,
        }),
        expect.objectContaining({
          resourceId: 'allotment-card',
          action: 'use',
          note: '使用分配卡换取金币',
          quantity: 2,
        }),
      ]),
    );
    expect(
      afterConsume.details.some(
        (entry: { resourceId: string }) => entry.resourceId === 'qcoin',
      ),
    ).toBe(false);
    const couponRow = page.locator('.inventory-row').filter({
      has: page.locator('.inventory-identity > strong', { hasText: /^原初徽章交换券$/ }),
    });
    await expect(couponRow.locator('.inventory-consumption-details summary')).toContainText(
      '手动使用／丢失详情',
    );
    await expect(couponRow.locator('.inventory-consumption-details')).toContainText('手动使用');
    const mesosRow = page.locator('.inventory-row').filter({
      has: page.locator('.inventory-identity > strong', { hasText: /^金币$/ }),
    });
    await expect(mesosRow.locator('.inventory-consumption-details summary')).toContainText(
      '分配卡兑换获取详情',
    );
    await expect(mesosRow.locator('.inventory-consumption-details')).toContainText(
      '5,000,000 金币',
    );

    await page.getByRole('button', { name: '使用 经验值' }).click();
    const expDialog = page.getByRole('dialog', { name: '使用 经验值' });
    await expect(expDialog).toContainText('当前持有 0');
    await expDialog.getByRole('button', { name: '取消' }).click();
  });

  test('第九批：同名多备件、两件独立记录、实例管理和旧装备池清理', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    await page.goto('/');
    const resetStatus = await page.evaluate(async () => {
      const reset = await fetch('/api/data/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: '清除' }),
      });
      localStorage.clear();
      const inventory = await fetch('/api/inventory', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entries: [
            { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 2 },
            { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
            { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 4 },
          ],
        }),
      });
      return { reset: reset.status, inventory: inventory.status };
    });
    expect(resetStatus).toEqual({ reset: 200, inventory: 200 });
    await page.goto('/#/forge');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: '把每一次强化，记成一本明白账。' })).toBeVisible();

    const equipmentNames = await page.evaluate(async () => {
      const data = await (await fetch('/api/forge/equipment')).json();
      return data.equipment.map((item: { name: string }) => item.name);
    });
    for (const nonEquipment of [
      '永恒混沌漆黑饰品箱',
      '辉耀箱子：上四',
      '辉耀箱子：下三',
      '诺斯的花卉宝石',
    ]) {
      expect(equipmentNames).not.toContain(nonEquipment);
    }
    const resources = await page.evaluate(async () => {
      const data = await (await fetch('/api/catalog')).json();
      return data.resources.map((item: { id: string }) => item.id);
    });
    expect(resources).toEqual(
      expect.arrayContaining([
        'eternal-chaos-dark-box',
        'quanah-eternal-armor-box',
        'advanced-quanah-eternal-armor-box',
      ]),
    );

    await page.getByRole('combobox', { name: '强化装备' }).click();
    await page.getByRole('option', { name: '永恒法师帽子' }).click();
    await expect(page.getByLabel('强化备件')).toHaveValue('');
    await page.getByRole('button', { name: '添加新备件' }).click();
    const firstDialog = page.getByRole('dialog', { name: '添加新备件' });
    await firstDialog.getByLabel('备件名称').fill('主备件');
    await firstDialog.getByLabel('备件当前星级').fill('16');
    await firstDialog.getByLabel('备件当前潜能').fill('真3');
    await firstDialog.getByRole('button', { name: '保存备件' }).click();
    await expect(page.getByText('新备件已添加。')).toBeVisible();
    const instanceSelect = page.getByLabel('强化备件');
    await expect(instanceSelect).toContainText('主备件 · 使用中 · 16星 · 潜能 真3');
    await expect(instanceSelect).not.toHaveValue('');
    await page.getByLabel('强化节点 1 名称').fill('主备件上星');
    await page.getByLabel('强化节点 1 使用后剩余数量').fill('220');
    await page.getByRole('button', { name: '保存强化消耗' }).click();
    await expect(page.getByText('强化消耗已保存，并已从现有资源扣减。')).toBeVisible();

    await page.getByRole('combobox', { name: '强化装备' }).click();
    await page.getByRole('option', { name: '永恒法师帽子' }).click();
    await page.getByRole('button', { name: '添加新备件' }).click();
    const secondDialog = page.getByRole('dialog', { name: '添加新备件' });
    await secondDialog.getByLabel('备件名称').fill('备用备件');
    await secondDialog.getByLabel('备件状态').selectOption('backup');
    await secondDialog.getByLabel('备件当前星级').fill('17');
    await secondDialog.getByLabel('备件当前潜能').fill('超3');
    await secondDialog.getByRole('button', { name: '保存备件' }).click();
    await expect(page.getByText('新备件已添加。').last()).toBeVisible();
    await expect(instanceSelect).toContainText('备用备件 · 备用 · 17星 · 潜能 超3');
    await page.getByLabel('强化节点 1 名称').fill('备用备件上星');
    await page.getByLabel('强化节点 1 使用后剩余数量').fill('200');
    await page.getByRole('button', { name: '保存强化消耗' }).click();
    await expect(page.getByText('强化消耗已保存，并已从现有资源扣减。').last()).toBeVisible();

    const multi = await page.evaluate(async () => {
      const [stats, equipment] = await Promise.all([
        (await fetch('/api/forge/stats')).json(),
        (await fetch('/api/forge/equipment')).json(),
      ]);
      const hat = equipment.equipment.find(
        (item: { name: string }) => item.name === '永恒法师帽子',
      );
      return {
        groups: stats.equipment.filter(
          (item: { equipmentId: string }) => item.equipmentId === hat.id,
        ),
        labels: stats.records.map((item: { instanceLabel: string }) => item.instanceLabel),
      };
    });
    expect(multi.groups).toHaveLength(1);
    expect(multi.groups[0]).toMatchObject({ recordCount: 2, total: 34 });
    expect(multi.labels.sort()).toEqual(['主备件', '备用备件'].sort());
    await expect(page.getByText('按装备类型汇总（不按备件重复计数）')).toBeVisible();
    await expect(page.locator('.forge-instance-group')).toHaveCount(2);

    await page.getByRole('combobox', { name: '强化装备' }).click();
    await page.getByRole('option', { name: '永恒法师帽子' }).click();
    const mainOption = instanceSelect.locator('option').filter({ hasText: '主备件' }).first();
    await instanceSelect.selectOption((await mainOption.getAttribute('value'))!);
    await page.getByRole('button', { name: '编辑当前备件' }).click();
    const editDialog = page.getByRole('dialog', { name: '编辑备件' });
    await editDialog.getByLabel('备件名称').fill('主备件改名');
    await editDialog.getByLabel('备件状态').selectOption('retired');
    await editDialog.getByLabel('备件当前星级').fill('18');
    await editDialog.getByLabel('备件当前潜能').fill('极3');
    await editDialog.getByLabel('备件备注').fill('已停止强化');
    await editDialog.getByRole('button', { name: '保存备件' }).click();
    await expect(page.getByText('备件信息已更新。')).toBeVisible();
    await expect(instanceSelect).toContainText('主备件改名 · 已退役 · 18星 · 潜能 极3');

    const backupOption = instanceSelect.locator('option').filter({ hasText: '备用备件' }).first();
    await instanceSelect.selectOption((await backupOption.getAttribute('value'))!);
    await page.getByRole('button', { name: '归档当前备件' }).click();
    await expect(page.getByText('备件已归档；1 条强化历史仍保留。')).toBeVisible();
    await expect(instanceSelect.locator('option').filter({ hasText: '备用备件' })).toHaveCount(0);
    const archivedGroup = page.locator('.forge-instance-group').filter({ hasText: '备用备件' });
    await expect(archivedGroup).toBeVisible();
    await expect(archivedGroup).toContainText('已归档');

    await page.getByLabel('自定义装备名称').fill('第九批自定义装备');
    await page.getByRole('button', { name: '新增自定义装备' }).click();
    await expect(page.getByText('自定义装备已加入装备池。')).toBeVisible();
    const sorted = await page.evaluate(async () => {
      const data = await (await fetch('/api/forge/equipment')).json();
      return data.equipment.map((item: { name: string }) => item.name);
    });
    expect(sorted.at(-1)).toBe('第九批自定义装备');
  });

  test('第十批：BOSS 的 Q币×10、分解 Q币录入、隐藏统计与库存合计', async ({ page }) => {
    await page.goto('/');
    const resetStatus = await page.evaluate(async () => {
      const reset = await fetch('/api/data/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: '清除' }),
      });
      localStorage.clear();
      const inventory = await fetch('/api/inventory', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: [{ resourceId: 'silver-ticket', quantity: 10 }] }),
      });
      return { reset: reset.status, inventory: inventory.status };
    });
    expect(resetStatus).toEqual({ reset: 200, inventory: 200 });
    await page.goto('/#/boss');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: '每一次通关，都有据可查。' })).toBeVisible();
    await page.getByLabel('BOSS', { exact: true }).selectOption('will');
    await page.getByLabel('BOSS难度').selectOption('hard');
    await expect(page.getByRole('button', { name: '通过次数减1' })).toHaveCount(0);
    await expect(page.getByLabel('BOSS掉落 Q币 ×10 数量')).toBeVisible();
    await expect(page.getByLabel('BOSS分解后单颗Q币总数')).toBeVisible();
    await expect(page.getByLabel('BOSS掉落 原初徽章交换券 数量')).toHaveCount(0);
    await expect(page.getByLabel('BOSS掉落 神秘徽章交换券 数量')).toHaveCount(0);
    const manualOptions = await page.getByLabel('手动添加掉落物').locator('option').allTextContents();
    expect(manualOptions).not.toContain('原初徽章交换券');
    expect(manualOptions).not.toContain('神秘徽章交换券');
    await page.getByLabel('BOSS掉落 Q币 ×10 数量').fill('2');
    await page.getByLabel('BOSS分解后单颗Q币总数').fill('50');
    await page.getByLabel('BOSS备注').fill('第十批 BOSS 新口径');
    await page.getByRole('button', { name: '保存 BOSS 记录为待确认' }).click();
    await expect(page.getByText('BOSS 记录已保存为待确认；请确认结算后才写入统计和现有资源。')).toBeVisible();
    const card = page.locator('.boss-record-card').filter({ hasText: '威尔 · 困难' }).first();
    await expect(card).toContainText('分解后单颗 Q币：50 · 分解所得：50');
    await expect(card).toContainText('Q币 ×10 × 2（折合 20 Q币）');
    await card.getByRole('button', { name: '确认结算' }).click();
    await expect(page.getByText('BOSS 记录已确认：掉落进入现有资源，门票按实际消耗扣减。')).toBeVisible();

    const afterFinalize = await page.evaluate(async () => {
      const [inventory, stats, ledger] = await Promise.all([
        (await fetch('/api/inventory')).json(),
        (await fetch('/api/boss/stats')).json(),
        (await fetch('/api/inventory/ledger')).json(),
      ]);
      const single = inventory.entries.find(
        (entry: { resourceId: string; variantId: string }) =>
          entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-1',
      );
      const ten = inventory.entries.find(
        (entry: { resourceId: string; variantId: string }) =>
          entry.resourceId === 'qcoin' && entry.variantId === 'qcoin-10',
      );
      const qcoin = stats.global.drops.find(
        (drop: { resourceId: string }) => drop.resourceId === 'qcoin',
      );
      const ledgerQcoin = ledger.entries.find(
        (entry: { resourceId: string }) => entry.resourceId === 'qcoin',
      );
      return {
        single: single?.quantity,
        ten: ten?.quantity,
        statQuantity: qcoin?.quantity,
        totalQuantity: stats.global.totalQuantity,
        ledger: {
          totalAcquired: ledgerQcoin.totalAcquired,
          bossAcquired: ledgerQcoin.bossAcquired,
          dismantled: ledgerQcoin.dismantledQcoinAcquired,
        },
      };
    });
    expect(afterFinalize).toEqual({
      single: 50,
      ten: 2,
      statQuantity: 70,
      totalQuantity: 70,
      ledger: { totalAcquired: 70, bossAcquired: 20, dismantled: 50 },
    });
    const qcoinStatRow = page.locator('.boss-drop-stats-table tbody tr').filter({ hasText: 'Q币' });
    await expect(qcoinStatRow).toContainText('70');

    const hideResult = await page.evaluate(async () => {
      const response = await fetch('/api/settings/visibility', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hiddenResourceIds: ['qcoin'] }),
      });
      return response.status;
    });
    expect(hideResult).toBe(200);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByLabel('BOSS掉落 Q币 ×10 数量')).toHaveCount(0);
    await expect(page.getByLabel('BOSS分解后单颗Q币总数')).toHaveCount(0);
    await expect(page.locator('.boss-drop-stats-table tbody tr').filter({ hasText: 'Q币' })).toHaveCount(0);
    await expect(page.locator('.boss-record-card').filter({ hasText: '威尔 · 困难' }).first())
      .toContainText('分解后单颗 Q币：50');
  });

  test('第十一批：索尔艾尔达差值、F9 轻提示与全息装备统一汇总', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    await page.goto('/');
    const setup = await page.evaluate(async () => {
      const reset = await fetch('/api/data/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: '清除' }),
      });
      localStorage.clear();
      const inventory = await fetch('/api/inventory', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entries: [
            { resourceId: 'sol-erda-fragment', quantity: 100 },
            { resourceId: 'qcoin', variantId: 'qcoin-100', quantity: 2 },
            { resourceId: 'qcoin', variantId: 'qcoin-10', quantity: 3 },
            { resourceId: 'qcoin', variantId: 'qcoin-1', quantity: 4 },
            { resourceId: 'mapae-fragment', quantity: 10 },
          ],
        }),
      });
      return { reset: reset.status, inventory: inventory.status };
    });
    expect(setup).toEqual({ reset: 200, inventory: 200 });
    await page.reload({ waitUntil: 'networkidle' });

    // F9 提示条默认开启、不阻塞；可“本次不再显示”或“不再提示”，设置页可重新开启。
    const hint = page.locator('.battle-analysis-hint');
    await expect(hint).toContainText('BATTLE ANALYSIS');
    await expect(hint).toContainText('F9');
    await hint.getByRole('button', { name: '本次不再显示' }).click();
    await expect(hint).toHaveCount(0);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(hint).toBeVisible();
    await hint.getByRole('button', { name: '不再提示' }).click();
    await expect(hint).toHaveCount(0);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.battle-analysis-hint')).toHaveCount(0);
    await page.goto('/#/settings');
    const hintToggle = page.getByLabel('显示 Battle Analysis F9 提示');
    await expect(hintToggle).not.toBeChecked();
    await hintToggle.check();
    await page.goto('/');
    await expect(page.locator('.battle-analysis-hint')).toBeVisible();

    // 赛前记录起始数量 → 结束后填写新数量 → 差值推导。
    const preStart = page.getByLabel('赛前索尔艾尔达碎片数量');
    await expect(preStart).toHaveValue('100');
    await page.getByRole('button', { name: /记录为本次起始数量/ }).click();
    await expect(page.locator('.sol-erda-preflight')).toContainText('已记录 100 个');
    await page.getByLabel('实际用时分钟数').fill('1');
    await page.getByLabel('实际用时额外秒数').fill('0');
    await expect(page.getByLabel('索尔艾尔达碎片开始数量')).toHaveValue('100');
    await page.getByLabel('索尔艾尔达碎片结束数量').fill('130');
    await page.getByRole('button', { name: /记下本批汇总，继续补录/ }).click();
    await page.waitForURL(/#\/session\//);
    await expect(page.locator('.sol-erda-delta')).toContainText('本局获取 = 130 − 100 = 30');
    // 差值模式下索尔艾尔达碎片不再作为普通掉落行手工录入，避免重复计数。
    await expect(page.getByLabel('索尔艾尔达碎片 数量')).toHaveCount(0);
    const beforeFinalize = await page.evaluate(async () => {
      const inventory = await (await fetch('/api/inventory')).json();
      return inventory.entries.find(
        (entry: { resourceId: string }) => entry.resourceId === 'sol-erda-fragment',
      )?.quantity;
    });
    expect(beforeFinalize).toBe(100);
    await page.getByRole('button', { name: /确认结算/ }).click();
    await expect(page.locator('.status-completed').first()).toBeVisible();
    const afterFinalize = await page.evaluate(async () => {
      const [inventory, stats, sessions] = await Promise.all([
        (await fetch('/api/inventory')).json(),
        (await fetch('/api/stats?precision=6')).json(),
        (await fetch('/api/sessions')).json(),
      ]);
      const session = sessions.sessions.find(
        (item: { solErdaGain: number | null }) => item.solErdaGain !== null,
      );
      const row = stats.groups
        .flatMap((group: { resources: { resourceId: string; quantity: number }[] }) => group.resources)
        .find((item: { resourceId: string }) => item.resourceId === 'sol-erda-fragment');
      return {
        held: inventory.entries.find(
          (entry: { resourceId: string }) => entry.resourceId === 'sol-erda-fragment',
        )?.quantity,
        statQuantity: row?.quantity,
        gain: session?.solErdaGain,
        start: session?.solErdaStart,
        end: session?.solErdaEnd,
        monsterKills: session?.monsterKills,
        actualMs: session?.actualMs,
      };
    });
    expect(afterFinalize).toMatchObject({
      held: 130, statQuantity: 30, gain: 30, start: 100, end: 130, actualMs: 60_000,
    });

    // 修正开始数量：结束数量不变，库存保持 130，推导获取变为 20。
    await page.getByRole('button', { name: '修正记录' }).click();
    await page.getByLabel('本局索尔艾尔达碎片开始前数量').fill('110');
    await page.getByLabel('修正原因').fill('E2E 修正索尔艾尔达起始数量');
    await page.getByRole('button', { name: '保存修正' }).click();
    await expect(page.getByText('修正已保存，并保留修改前后记录。')).toBeVisible();
    const afterCorrection = await page.evaluate(async () => {
      const [inventory, stats] = await Promise.all([
        (await fetch('/api/inventory')).json(),
        (await fetch('/api/stats?precision=6')).json(),
      ]);
      return {
        held: inventory.entries.find(
          (entry: { resourceId: string }) => entry.resourceId === 'sol-erda-fragment',
        )?.quantity,
        statQuantity: stats.groups
          .flatMap((group: { resources: { resourceId: string; quantity: number }[] }) => group.resources)
          .find((item: { resourceId: string }) => item.resourceId === 'sol-erda-fragment')?.quantity,
      };
    });
    expect(afterCorrection).toEqual({ held: 130, statQuantity: 20 });

    // 删除按推导获取回滚，保留开始前基线 110。
    await page.getByRole('button', { name: '删除记录' }).click();
    await expect(page.locator('.status-void').first()).toBeVisible();
    const afterDelete = await page.evaluate(async () => {
      const [inventory, stats] = await Promise.all([
        (await fetch('/api/inventory')).json(),
        (await fetch('/api/stats')).json(),
      ]);
      return {
        held: inventory.entries.find(
          (entry: { resourceId: string }) => entry.resourceId === 'sol-erda-fragment',
        )?.quantity,
        groups: stats.groups.length,
      };
    });
    expect(afterDelete).toEqual({ held: 110, groups: 0 });

    // 全息装备不分备件：选择后不显示备件下拉，消耗统一归入「全息装备」。
    await page.goto('/#/forge');
    await expect(page.getByRole('heading', { name: '把每一次强化，记成一本明白账。' })).toBeVisible();
    await page.getByRole('combobox', { name: '强化装备' }).click();
    await page.getByRole('option', { name: '[全息] 梦幻腰带' }).click();
    await expect(page.locator('.forge-hologram-note')).toContainText('全息装备不分备件');
    await expect(page.getByLabel('强化备件')).toHaveCount(0);
    await page.getByLabel('强化节点 1 使用后剩余数量').fill('220');
    await page.getByRole('button', { name: '保存强化消耗' }).click();
    await expect(page.getByText('强化消耗已保存，并已从现有资源扣减。').last()).toBeVisible();
    const forgeResult = await page.evaluate(async () => {
      const stats = await (await fetch('/api/forge/stats')).json();
      return {
        hologram: stats.hologram,
        equipment: stats.equipment.map(
          (group: {
            equipmentId: string;
            equipmentName: string;
            isHologram: boolean;
            qcoin: number;
            mapae: number;
          }) => ({
            equipmentId: group.equipmentId,
            equipmentName: group.equipmentName,
            isHologram: group.isHologram,
            qcoin: group.qcoin,
            mapae: group.mapae,
          }),
        ),
        instanceId: stats.records[0]?.instanceId,
        equipmentName: stats.records[0]?.equipmentName,
      };
    });
    expect(forgeResult.hologram).toMatchObject({ qcoin: 14, mapae: 0, recordCount: 1, total: 14 });
    expect(forgeResult.equipment).toEqual([
      { equipmentId: 'hologram', equipmentName: '全息装备', isHologram: true, qcoin: 14, mapae: 0 },
    ]);
    expect(forgeResult.instanceId).toBeNull();
    expect(forgeResult.equipmentName).toBe('[全息] 梦幻腰带');
    await expect(page.locator('.forge-type-group-head')).toContainText('全息装备');
    await expect(page.locator('.forge-instance-group-head')).toHaveCount(0);
    await expect(page.locator('.forge-record-card').first()).toContainText('[全息] 梦幻腰带');

    // 普通装备仍保留类型 → 备件实例选择。
    await page.getByRole('combobox', { name: '强化装备' }).click();
    await page.getByRole('option', { name: '永恒法师帽子' }).click();
    await expect(page.getByLabel('强化备件')).toBeVisible();
    await expect(page.locator('.forge-instance-field')).toContainText('添加新备件');
  });

  test('第十二批：Battle Analysis 截图确认区与背包截图识别', async ({ page }) => {
    await page.goto('/');
    const sessionId = await page.evaluate(async () => {
      const reset = await fetch('/api/data/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: '清除' }),
      });
      localStorage.clear();
      const created = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activity: 'hunt',
          sceneId: 'stage-1-1',
          modeId: 'mode-solo',
          durationSeconds: 600,
          roundingStepSeconds: 60,
          rateDecimals: 2,
        }),
      });
      const session = await created.json();
      return reset.status === 200 && created.status === 201 ? (session.id as string) : '';
    });
    expect(sessionId).not.toBe('');
    const rawBattle = [
      'Battle Duration 00:05:12',
      'Enemies Defeated 1,234',
      'EXP Acquired 36.506.800.060.708',
      'Mesos Acquired 18,995,422',
      'Total Damage 999,999,999',
      'Average EXP 6,789',
    ].join('\n');
    // 真实本机 OCR：上传由本地生成的 Battle Analysis 截图，验证离线识别四项并忽略无关项。
    const realBattleOcr = await page.evaluate(
      async (imageBase64) => {
        const response = await fetch('/api/ocr/battle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageDataUrl: `data:image/png;base64,${imageBase64}` }),
        });
        return response.json();
      },
      readFileSync(resolve('tests/fixtures/battle-sample.png')).toString('base64'),
    );
    expect(realBattleOcr).toMatchObject({
      battleDurationSeconds: 312,
      enemiesDefeated: 1234,
      expAcquired: 36506800060708,
      mesosAcquired: 18995422,
    });
    expect(realBattleOcr.engine).toContain('Tesseract.js');
    let battleRequests = 0;
    await page.route('**/api/ocr/battle', async (route) => {
      battleRequests += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          rawText: rawBattle,
          battleDurationSeconds: 312,
          enemiesDefeated: 1234,
          expAcquired: 36506800060708,
          mesosAcquired: 18995422,
          engine: 'Tesseract.js · eng（离线）',
        }),
      });
    });
    await page.goto(`/#/session/${sessionId}`);
    await page.locator(`#battle-analysis-file-${sessionId}`).setInputFiles(
      resolve('tests/fixtures/exp-sample.png'),
    );
    const battleDialog = page.getByRole('dialog', { name: '核对 Battle Analysis 截图识别' });
    await expect(battleDialog).toBeVisible();
    expect(battleRequests).toBe(1);
    await expect(battleDialog.locator('.ocr-raw')).toContainText('Enemies Defeated 1,234');
    await expect(battleDialog.getByLabel('OCR建议击杀数量')).toHaveValue('1234');
    await expect(battleDialog.getByLabel('OCR建议经验值')).toHaveValue('36506800060708');
    await expect(battleDialog.getByLabel('OCR建议金币获取')).toHaveValue('18995422');
    // 可编辑建议值；确认“应用到表单”前不写入记录。
    await battleDialog.getByLabel('OCR建议击杀数量').fill('1300');
    const beforeApply = await page.evaluate(async (id) => {
      const session = await (await fetch(`/api/sessions/${id}`)).json();
      return { kills: session.monsterKills, loot: session.loot.length };
    }, sessionId);
    expect(beforeApply).toEqual({ kills: null, loot: 0 });
    await battleDialog.getByRole('button', { name: '应用到表单' }).click();
    await expect(battleDialog).toBeHidden();
    await expect(page.getByLabel('击杀数量')).toHaveValue('1300');
    await expect(page.getByLabel('经验值 数量')).toHaveValue('36506800060708');
    await expect(page.getByLabel('金币 数量')).toHaveValue('18995422');
    await expect(page.getByText('有未保存的修改')).toBeVisible();
    await page.getByRole('button', { name: '保存本局记录' }).click();
    await expect(page.getByText('本局记录已保存。')).toBeVisible();
    const afterSave = await page.evaluate(async (id) => {
      const session = await (await fetch(`/api/sessions/${id}`)).json();
      return {
        kills: session.monsterKills,
        actualMs: session.actualMs,
        exp: session.loot.find((line: { resourceId: string }) => line.resourceId === 'exp')?.quantity,
        mesos: session.loot.find((line: { resourceId: string }) => line.resourceId === 'mesos')?.quantity,
      };
    }, sessionId);
    // 刷怪忽略 OCR 用时，不覆盖手动补录的实际用时。
    expect(afterSave).toEqual({
      kills: 1300, actualMs: 600_000, exp: 36506800060708, mesos: 18995422,
    });
    await page.unroute('**/api/ocr/battle');

    // 背包截图识别：用本地 item-icons 生成 2×2 截图；数量 OCR 由本机接口响应替换为固定建议值。
    const backpackDataUrl = await page.evaluate(async () => {
      const size = 120;
      const canvas = document.createElement('canvas');
      canvas.width = size * 2;
      canvas.height = size * 2;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#27352e';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      for (let y = 0; y < 2; y += 1) {
        for (let x = 0; x < 2; x += 1) {
          ctx.fillStyle = '#31443b';
          ctx.fillRect(x * size + 3, y * size + 3, size - 6, size - 6);
          ctx.strokeStyle = '#1d2b25';
          ctx.lineWidth = 2;
          ctx.strokeRect(x * size + 2, y * size + 2, size - 4, size - 4);
        }
      }
      const draw = async (src: string, x: number, y: number) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        ctx.drawImage(image, x * size + 18, y * size + 18, 84, 84);
      };
      await draw('/item-icons/qcoin-1.png', 0, 0);
      await draw('/item-icons/qcoin-1.png', 1, 0);
      await draw('/item-icons/qcoin-10.png', 0, 1);
      await draw('/item-icons/sol-erda-fragment.png', 1, 1);
      return canvas.toDataURL('image/png');
    });
    let quantityRequests = 0;
    await page.route('**/api/ocr/quantities', async (route) => {
      quantityRequests += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          quantities: quantityRequests === 1 ? [10, 20, 30, 40] : [5, 7],
          engine: 'mock',
        }),
      });
    });
    await page.goto('/#/inventory');
    await expect(page.getByRole('heading', { name: '你手上，现在有什么。' })).toBeVisible();
    const backpackTrigger = page
      .locator('.inventory-import-tools')
      .getByRole('button', { name: '背包截图识别' });
    const backpackChooserPromise = page.waitForEvent('filechooser');
    await backpackTrigger.click();
    const backpackChooser = await backpackChooserPromise;
    await backpackChooser.setFiles({
      name: 'backpack-e2e.png',
      mimeType: 'image/png',
      buffer: Buffer.from(backpackDataUrl.split(',')[1]!, 'base64'),
    });
    const backpackDialog = page.getByRole('dialog', { name: '核对背包截图识别' });
    await expect(backpackDialog).toBeVisible();
    await backpackDialog.getByLabel('背包网格列数').fill('2');
    await backpackDialog.getByLabel('背包网格行数').fill('2');
    await expect(backpackDialog.locator('.backpack-preview')).toBeVisible();
    await backpackDialog.getByRole('button', { name: '开始识别' }).click();
    await expect(backpackDialog.locator('.backpack-result-row')).toHaveCount(4, { timeout: 20_000 });
    expect(quantityRequests).toBe(1);
    const specValues = await backpackDialog
      .locator('.backpack-result-row select[aria-label$="Q币规格"]')
      .evaluateAll((selects) =>
        (selects as HTMLSelectElement[]).map((select) => select.value),
      );
    expect(specValues).toEqual(['qcoin-1', 'qcoin-10', 'qcoin-100']);
    const backpackItems = await backpackDialog
      .locator('.backpack-result-row select[aria-label$="列 物品"]')
      .evaluateAll((selects) =>
        (selects as HTMLSelectElement[]).map((select) => select.value),
      );
    expect(backpackItems).toEqual(['qcoin', 'qcoin', 'qcoin', 'sol-erda-fragment']);
    const backpackRowTexts = await backpackDialog
      .locator('.backpack-result-row')
      .allTextContents();
    expect(backpackRowTexts.some((text) => text.includes('未匹配图标'))).toBe(false);
    await backpackDialog.getByRole('button', { name: '应用到表单' }).click();
    await expect(backpackDialog).toBeHidden();
    await expect(page.getByLabel('现有 Q币 单颗', { exact: true })).toHaveValue('10');
    await expect(page.getByLabel('现有 Q币 ×10', { exact: true })).toHaveValue('20');
    await expect(page.getByLabel('现有 Q币 ×100', { exact: true })).toHaveValue('30');
    await expect(page.getByLabel('现有 索尔艾尔达碎片 数量')).toHaveValue('40');
    await page.getByRole('button', { name: '保存现有资源' }).click();
    await expect(page.getByText('现有资源已保存。')).toBeVisible();
    const afterBackpack = await page.evaluate(async () => {
      const inventory = await (await fetch('/api/inventory')).json();
      const find = (resourceId: string, variantId: string | null = null) =>
        inventory.entries.find(
          (entry: { resourceId: string; variantId: string | null }) =>
            entry.resourceId === resourceId && entry.variantId === variantId,
        )?.quantity;
      return {
        single: find('qcoin', 'qcoin-1'),
        ten: find('qcoin', 'qcoin-10'),
        hundred: find('qcoin', 'qcoin-100'),
        sol: find('sol-erda-fragment'),
      };
    });
    expect(afterBackpack).toEqual({ single: 10, ten: 20, hundred: 30, sol: 40 });

    // 只有 1–2 个 Q币槽位时，默认不猜规格，必须在确认区手动指定。
    const twoCoins = await page.evaluate(async () => {
      const size = 120;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size * 2;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#27352e';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < 2; index += 1) {
        ctx.fillStyle = '#31443b';
        ctx.fillRect(3, index * size + 3, size - 6, size - 6);
        const image = new Image();
        image.src = '/item-icons/qcoin-1.png';
        await image.decode();
        ctx.drawImage(image, 18, index * size + 18, 84, 84);
      }
      return canvas.toDataURL('image/png');
    });
    const secondChooserPromise = page.waitForEvent('filechooser');
    await backpackTrigger.click();
    const secondChooser = await secondChooserPromise;
    await secondChooser.setFiles({
      name: 'backpack-two-coins.png',
      mimeType: 'image/png',
      buffer: Buffer.from(twoCoins.split(',')[1]!, 'base64'),
    });
    await expect(backpackDialog).toBeVisible();
    await backpackDialog.getByLabel('背包网格列数').fill('1');
    await backpackDialog.getByLabel('背包网格行数').fill('2');
    await backpackDialog.getByRole('button', { name: '开始识别' }).click();
    await expect(backpackDialog.locator('.backpack-result-row')).toHaveCount(2);
    const twoCoinSpecs = backpackDialog.locator(
      '.backpack-result-row select[aria-label$="Q币规格"]',
    );
    await expect(twoCoinSpecs).toHaveCount(2);
    expect(
      await twoCoinSpecs.evaluateAll((selects) =>
        (selects as HTMLSelectElement[]).map((select) => select.value),
      ),
    ).toEqual(['', '']);
    await expect(backpackDialog.getByLabel('应用槽位 第1行 第1列')).not.toBeChecked();
    await expect(backpackDialog.getByLabel('应用槽位 第2行 第1列')).not.toBeChecked();
    await backpackDialog.getByLabel('槽位 第1行 第1列 Q币规格').selectOption('qcoin-10');
    await backpackDialog.getByLabel('槽位 第2行 第1列 Q币规格').selectOption('qcoin-100');
    await backpackDialog.getByRole('button', { name: '应用到表单' }).click();
    await expect(backpackDialog).toBeHidden();
    await expect(page.getByLabel('现有 Q币 单颗', { exact: true })).toHaveValue('10');
    await expect(page.getByLabel('现有 Q币 ×10', { exact: true })).toHaveValue('5');
    await expect(page.getByLabel('现有 Q币 ×100', { exact: true })).toHaveValue('7');
    await expect(page.getByLabel('现有 索尔艾尔达碎片 数量')).toHaveValue('40');
  });
});
