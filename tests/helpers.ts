import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/server/db.ts';
import { Ledger } from '../src/server/service.ts';

export function createTestLedger(startMs = Date.UTC(2026, 0, 10, 8, 0, 0)) {
  let now = startMs;
  const dataDir = mkdtempSync(join(tmpdir(), 'gmsrq-test-'));
  const db = openDatabase(':memory:');
  const ledger = new Ledger(db, {
    now: () => now,
    dataDir,
    appVersion: 'test',
  });
  return {
    ledger,
    db,
    dataDir,
    advance(ms: number) {
      now += ms;
    },
    setNow(ms: number) {
      now = ms;
    },
    now() {
      return now;
    },
    cleanup() {
      db.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export const HUNT = {
  activity: 'hunt' as const,
  sceneId: 'stage-1-1',
  modeId: 'mode-solo',
};

export function createHunt(
  ledger: Ledger,
  overrides: Partial<Parameters<Ledger['createSession']>[0]> = {},
) {
  return ledger.createSession({
    ...HUNT,
    durationSeconds: 1800,
    roundingStepSeconds: 60,
    rateDecimals: 2,
    ...overrides,
  });
}

export function createTower(
  ledger: Ledger,
  overrides: Partial<Parameters<Ledger['createSession']>[0]> = {},
) {
  return ledger.createSession({
    activity: 'tower',
    roundingStepSeconds: 60,
    rateDecimals: 2,
    ...overrides,
  });
}
