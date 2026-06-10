import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Database } from '../../src/storage/Database.js';
import { SessionStore } from '../../src/storage/SessionStore.js';
import { BudgetEnforcer, type BudgetConfig } from '../../src/cost/BudgetEnforcer.js';

function config(overrides: Partial<BudgetConfig> = {}): BudgetConfig {
  return { maxUsd: 1.0, warnAt: 0.8, scope: 'total', onExceed: 'warn', ...overrides };
}

describe('BudgetEnforcer', () => {
  let db: Database;
  let store: SessionStore;

  beforeEach(() => {
    db = new Database(':memory:');
    store = new SessionStore(db);
  });

  afterEach(() => {
    db.close();
  });

  it('accumulates spend and reports status', () => {
    const enforcer = new BudgetEnforcer({ store, config: config() });
    enforcer.addSpend(0.3);
    const status = enforcer.addSpend(0.2);
    expect(status.usedUsd).toBeCloseTo(0.5, 5);
    expect(status.ratio).toBeCloseTo(0.5, 5);
  });

  it('emits a warning at the warn threshold', () => {
    const enforcer = new BudgetEnforcer({ store, config: config() });
    const warned = vi.fn();
    enforcer.on('warning', warned);
    enforcer.addSpend(0.85);
    expect(warned).toHaveBeenCalledTimes(1);
  });

  it('emits exceeded once when crossing the max', () => {
    const enforcer = new BudgetEnforcer({ store, config: config() });
    const exceeded = vi.fn();
    enforcer.on('exceeded', exceeded);
    enforcer.addSpend(0.6);
    enforcer.addSpend(0.6);
    enforcer.addSpend(0.6);
    expect(exceeded).toHaveBeenCalledTimes(1);
  });

  it('pauses new spend when onExceed is pause', () => {
    const enforcer = new BudgetEnforcer({ store, config: config({ onExceed: 'pause' }) });
    expect(enforcer.canSpend()).toBe(true);
    enforcer.addSpend(1.5);
    expect(enforcer.isPaused()).toBe(true);
    expect(enforcer.canSpend()).toBe(false);
    enforcer.resume();
    expect(enforcer.canSpend()).toBe(true);
  });

  it('invokes the shutdown handler when onExceed is shutdown', () => {
    const onShutdown = vi.fn();
    const enforcer = new BudgetEnforcer({
      store,
      config: config({ onExceed: 'shutdown' }),
      onShutdown,
    });
    enforcer.addSpend(2);
    expect(onShutdown).toHaveBeenCalledTimes(1);
  });

  it('persists usage across instances (same scope/period)', () => {
    const first = new BudgetEnforcer({ store, config: config() });
    first.addSpend(0.4);
    const second = new BudgetEnforcer({ store, config: config() });
    expect(second.getStatus().usedUsd).toBeCloseTo(0.4, 5);
  });

  it('resets counters', () => {
    const enforcer = new BudgetEnforcer({ store, config: config() });
    enforcer.addSpend(0.5);
    enforcer.reset();
    expect(enforcer.getStatus().usedUsd).toBe(0);
  });

  it('produces a day period key from injected clock', () => {
    const enforcer = new BudgetEnforcer({
      store,
      config: config({ scope: 'day' }),
      now: () => Date.UTC(2026, 5, 10, 12, 0, 0),
    });
    expect(enforcer.periodKey()).toBe('2026-06-10');
  });
});
