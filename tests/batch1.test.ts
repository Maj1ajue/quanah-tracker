import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createGmsrqServer } from '../src/server/index.ts';
import { statsToCsv } from '../src/server/csv.ts';
import {
  DEFAULT_EXP_TABLE,
  carryExpLevel,
  expProgressFor,
} from '../src/shared/exp.ts';
import { efficiencyFromStats, progressForGoal, type StockGoal } from '../src/client/goals.ts';
import { createHunt, createTestLedger } from './helpers.ts';

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

function newLedger() {
  const h = createTestLedger(Date.UTC(2026, 0, 10, 8, 0, 0));
  cleanups.push(() => h.cleanup());
  return h;
}

function completeHunt(
  h: ReturnType<typeof newLedger>,
  finalAt: number,
  quantity = 10,
) {
  h.setNow(finalAt - 60_000);
  const session = createHunt(h.ledger, {
    durationSeconds: 60,
    roundingStepSeconds: 60,
  });
  h.ledger.replaceLoot(session.id, [
    { resourceId: 'sacred-symbol-selector-coupon', quantity },
  ]);
  h.setNow(finalAt);
  return h.ledger.finalizeSession(session.id);
}

describe('第一批：自动备份与设置入口', () => {
  it('结算、修正前自动备份，仅保留最近 20 份', () => {
    const h = newLedger();
    const s = completeHunt(h, Date.UTC(2026, 0, 10, 8, 10));
    expect(h.ledger.listAutoBackups().entries.map((e) => e.kind)).toContain('finalize');
    for (let i = 0; i < 25; i += 1) {
      h.advance(1000);
      h.ledger.correctSession(s.id, { reason: `轮转测试 ${i + 1}` });
    }
    const listed = h.ledger.listAutoBackups();
    expect(listed.entries).toHaveLength(20);
    expect(listed.retention).toBe(20);
    expect(listed.entries.every((entry) => entry.name.startsWith('auto-before-'))).toBe(true);
    expect(listed.entries.some((entry) => entry.kind === 'correction')).toBe(true);
  });

  it('恢复前生成 restore 备份，恢复后内置经验表仍为固定 GMS 1–300 级表', () => {
    const h = newLedger();
    const backup = h.ledger.createBackup();
    h.ledger.restoreBackup(JSON.parse(JSON.stringify(backup)));
    expect(h.ledger.getExpTableView()).toMatchObject({
      count: 300,
      minLevel: 1,
      maxLevel: 300,
      isDefault: true,
    });
    expect(h.ledger.listAutoBackups().entries.some((entry) => entry.kind === 'restore')).toBe(true);
  });

  it('打开目录入口：文件管理器不可用或失败时返回 opened=false 和路径', async () => {
    let openCalled = false;
    const dataDir = hDataDir();
    mkdirSync(join(dataDir, 'backups'), { recursive: true });
    const app = createGmsrqServer({
      dataDir,
      staticDir: undefined,
      openPath: () => {
        openCalled = true;
        return false;
      },
    });
    cleanups.push(async () => {
      await new Promise<void>((resolve) => app.server.close(() => resolve()));
      app.db.close();
    });
    await new Promise<void>((resolve, reject) => {
      app.server.once('error', reject);
      app.server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = app.server.address();
    if (!address || typeof address !== 'object') throw new Error('无端口');
    const base = `http://127.0.0.1:${address.port}`;
    const response = await fetch(`${base}/api/data/open`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'backups' }),
    });
    const body = (await response.json()) as { opened: boolean; path: string };
    expect(response.status).toBe(200);
    expect(openCalled).toBe(true);
    expect(body.opened).toBe(false);
    expect(body.path).toContain('backups');
    const backups = (await (await fetch(`${base}/api/backups`)).json()) as {
      directory: string;
      retention: number;
    };
    expect(backups.directory).toBe(body.path);
    expect(backups.retention).toBe(20);
  });
});

function hDataDir() {
  const h = newLedger();
  return h.dataDir;
}

describe('第一批：经验值完整流程', () => {
  const table = [
    { level: 260, expRequired: 1000 },
    { level: 261, expRequired: 2000 },
    { level: 262, expRequired: 3000 },
  ];

  it('手动等级 + 经验表计算进度、剩余与满经验提示', () => {
    expect(expProgressFor(260, 400, table)).toMatchObject({
      required: 1000,
      percent: 40,
      remaining: 600,
      reached: false,
      nextLevelAvailable: true,
    });
    const full = expProgressFor(260, 1500, table);
    expect(full.percent).toBe(150);
    expect(full.remaining).toBe(0);
    expect(full.reached).toBe(true);
    const max = expProgressFor(300, 12345, DEFAULT_EXP_TABLE);
    expect(max).toMatchObject({ covered: true, maxLevel: true, required: null });
    const outside = expProgressFor(301, 12345, DEFAULT_EXP_TABLE);
    expect(outside).toMatchObject({ covered: false, maxLevel: false, required: null });
  });

  it('自动进位扣经验，下一级未覆盖时停止并提示', () => {
    expect(carryExpLevel(260, 3200, table)).toEqual({
      level: 262,
      expInLevel: 200,
      moved: true,
      nextLevelMissing: false,
    });
    expect(carryExpLevel(260, 1500, table.slice(0, 1))).toEqual({
      level: 260,
      expInLevel: 1500,
      moved: false,
      nextLevelMissing: true,
    });
    expect(carryExpLevel(260, 999, table).moved).toBe(false);
  });

  it('等级持久化，重置当前经验不改历史累计经验与预计升级时间', () => {
    const h = newLedger();
    const finalAt = Date.UTC(2026, 0, 10, 8, 10);
    h.setNow(finalAt - 60_000);
    const s = createHunt(h.ledger, {
      durationSeconds: 60,
      roundingStepSeconds: 60,
    });
    h.ledger.replaceLoot(s.id, [{ resourceId: 'exp', quantity: 600 }]);
    h.setNow(finalAt);
    h.ledger.finalizeSession(s.id);
    h.ledger.updateInventory([{ resourceId: 'exp', quantity: 1500 }], 260);
    const stats = h.ledger.getStats();
    expect(stats.groups.some((g) => g.resources.some((r) => r.resourceId === 'exp' && r.quantity === 600))).toBe(true);
    const eff = efficiencyFromStats(stats).get('exp');
    expect(eff).toBeDefined();
    const goal: StockGoal = {
      id: 'g', resourceId: 'exp', targetQuantity: 3000, completed: false,
      completedAt: null, createdAt: 'x', updatedAt: 'x',
    };
    const progress = progressForGoal(goal, 1500, eff);
    expect(progress.hourlyEfficiency).toBeGreaterThan(0);
    expect(progress.estimatedSeconds).toBeGreaterThan(0);
    expect(h.ledger.getInventory().expLevel).toBe(260);
    h.ledger.updateInventory([{ resourceId: 'exp', quantity: 0 }]);
    const after = h.ledger.getStats();
    expect(after.groups.some((g) => g.resources.some((r) => r.resourceId === 'exp' && r.quantity === 600))).toBe(true);
  });

  it('内置 GMS 1–300 级表使用确认数值，旧 expTable 设置兼容忽略', () => {
    const h = newLedger();
    expect(h.ledger.getExpTableView()).toMatchObject({ count: 300, minLevel: 1, maxLevel: 300, isDefault: true });
    expect(DEFAULT_EXP_TABLE.find((e) => e.level === 260)?.expRequired).toBe(1_731_919_984_062);
    expect(DEFAULT_EXP_TABLE.find((e) => e.level === 261)?.expRequired).toBe(1_749_239_183_902);
    expect(DEFAULT_EXP_TABLE.find((e) => e.level === 270)?.expRequired).toBe(5_412_465_491_853);
    expect(DEFAULT_EXP_TABLE.find((e) => e.level === 285)?.expRequired).toBe(99_512_176_519_276);
    expect(DEFAULT_EXP_TABLE.find((e) => e.level === 299)?.expRequired).toBe(1_737_759_854_037_637);
    expect(DEFAULT_EXP_TABLE.find((e) => e.level === 300)?.expRequired).toBe(0);
    // 旧版本可写入的 expTable 设置字段保留在数据库中，但读取经验表时忽略。
    h.db.prepare("UPDATE settings SET value = ? WHERE key = 'expTable'").run(JSON.stringify(table));
    const fixed = h.ledger.getExpTableView();
    expect(fixed).toMatchObject({ count: 300, isDefault: true });
    expect(fixed.entries.find((e) => e.level === 260)?.expRequired).toBe(1_731_919_984_062);
    // 旧备份仍可恢复；恢复不会复活自定义经验表。
    const backup = h.ledger.createBackup();
    expect(h.ledger.getExpTableView().isDefault).toBe(true);
    h.ledger.restoreBackup(JSON.parse(JSON.stringify(backup)));
    expect(h.ledger.getExpTableView().entries.find((e) => e.level === 261)?.expRequired).toBe(1_749_239_183_902);
  });
});

describe('第一批：按小时与按次数统计', () => {
  const dayStart = '2026-01-09T16:00:00.000Z';
  const dayEnd = '2026-01-10T16:00:00.000Z';

  it('单日按小时补齐 00时–23时，空小时无记录，多日按日期+小时区分', () => {
    const h = newLedger();
    completeHunt(h, Date.UTC(2026, 0, 10, 0, 10), 10); // 北京时间 08:10
    completeHunt(h, Date.UTC(2026, 0, 10, 3, 30), 20); // 11:30
    const daily = h.ledger.getStats({
      timeGrouping: 'day', timeGranularity: 'hour', from: dayStart, to: dayEnd, precision: 2,
    });
    expect(daily.timeGranularity).toBe('hour');
    expect(daily.timeGroups).toHaveLength(24);
    expect(daily.timeGroups[0]).toMatchObject({ label: '00时', runCount: 0, resources: [] });
    expect(daily.timeGroups[8]).toMatchObject({ label: '08时', runCount: 1 });
    expect(daily.timeGroups[8].resources.find((r) => r.resourceId === 'sacred-symbol-selector-coupon')?.quantity).toBe(10);
    expect(daily.timeGroups[11].resources.find((r) => r.resourceId === 'sacred-symbol-selector-coupon')?.quantity).toBe(20);
    expect(daily.timeGroups[2].runCount).toBe(0);
    const csv = statsToCsv(daily);
    expect(csv).toContain('按天·按小时');
    expect(csv).toContain('08时');
    expect(csv).toContain('11时');

    // 再加一个昨天上午的独立小时，验证多日小时标签区分。
    completeHunt(h, Date.UTC(2026, 0, 9, 2, 0), 5);
    const multi = h.ledger.getStats({ timeGrouping: 'day', timeGranularity: 'hour', precision: 2 });
    const labels = multi.timeGroups.map((g) => g.label);
    expect(labels).toContain('2026-01-09 10:00');
    expect(labels).toContain('2026-01-10 08:00');
    expect(labels).not.toContain('00时');
  });

  it('按次数按结算顺序分桶，支持每 1/5/10 次并汇总图表/CSV', () => {
    const h = newLedger();
    for (let i = 0; i < 7; i += 1) {
      completeHunt(h, Date.UTC(2026, 0, 10, 8, 10 + i), i + 1);
    }
    const one = h.ledger.getStats({ timeGrouping: 'day', timeGranularity: 'count', countBucketSize: 1, precision: 2 });
    expect(one.timeGroups.map((g) => g.label)).toEqual(['第1次', '第2次', '第3次', '第4次', '第5次', '第6次', '第7次']);
    const five = h.ledger.getStats({ timeGrouping: 'day', timeGranularity: 'count', countBucketSize: 5, precision: 2 });
    expect(five.timeGroups.map((g) => g.label)).toEqual(['第1–5次', '第6–7次']);
    expect(five.timeGroups.map((g) => g.runCount)).toEqual([5, 2]);
    const firstQty = five.timeGroups[0].resources.find((r) => r.resourceId === 'sacred-symbol-selector-coupon')?.quantity;
    const secondQty = five.timeGroups[1].resources.find((r) => r.resourceId === 'sacred-symbol-selector-coupon')?.quantity;
    expect(firstQty).toBe(15);
    expect(secondQty).toBe(13);
    const ten = h.ledger.getStats({ timeGrouping: 'day', timeGranularity: 'count', countBucketSize: 10, precision: 2 });
    expect(ten.timeGroups).toHaveLength(1);
    expect(ten.timeGroups[0].label).toBe('第1–7次');
    const csv = statsToCsv(five);
    expect(csv).toContain('按次数·每5次');
    expect(csv).toContain('第1–5次');
  });

  it('时间二级粒度仅在按天生效，周/月仍为整段汇总', () => {
    const h = newLedger();
    completeHunt(h, Date.UTC(2026, 0, 10, 8, 10), 3);
    const weekly = h.ledger.getStats({ timeGrouping: 'week', timeGranularity: 'hour' });
    expect(weekly.timeGranularity).toBe('whole');
    expect(weekly.countBucketSize).toBe(1);
    expect(weekly.timeGroups).toHaveLength(1);
  });
});
