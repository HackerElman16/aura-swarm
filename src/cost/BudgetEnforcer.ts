import { EventEmitter } from 'eventemitter3';
import type { SessionStore } from '../storage/SessionStore.js';
import type { BudgetAction, BudgetScope } from '../config/schema.js';
import { getLogger } from '../utils/logger.js';

/**
 * Enforces spend budgets with persisted counters that survive restarts.
 * Supports session/day/total scopes and per-agent sub-budgets, emitting
 * 'warning'/'exceeded'/'paused' events and optionally pausing new calls or
 * shutting the swarm down.
 */

export interface BudgetConfig {
  maxUsd: number;
  warnAt: number; // 0..1 fraction of maxUsd
  scope: BudgetScope;
  onExceed: BudgetAction;
}

export interface BudgetStatus {
  usedUsd: number;
  maxUsd: number;
  ratio: number;
  scope: BudgetScope;
  periodKey: string;
  warned: boolean;
  exceeded: boolean;
  paused: boolean;
}

export interface BudgetEnforcerEvents {
  warning: (status: BudgetStatus) => void;
  exceeded: (status: BudgetStatus) => void;
  paused: (status: BudgetStatus) => void;
  resumed: () => void;
  shutdown: (status: BudgetStatus) => void;
}

export interface BudgetEnforcerOptions {
  store: SessionStore;
  config: BudgetConfig;
  /** Invoked when onExceed === 'shutdown'. Should stop the swarm + process. */
  onShutdown?: (status: BudgetStatus) => void | Promise<void>;
  /** Clock injection for tests. */
  now?: () => number;
}

export class BudgetEnforcer extends EventEmitter<BudgetEnforcerEvents> {
  private readonly store: SessionStore;
  private config: BudgetConfig;
  private readonly onShutdown?: (status: BudgetStatus) => void | Promise<void>;
  private readonly now: () => number;
  private readonly log = getLogger().child('BudgetEnforcer');

  private warned = false;
  private exceeded = false;
  private paused = false;
  private currentSessionId: string | null = null;

  constructor(options: BudgetEnforcerOptions) {
    super();
    this.store = options.store;
    this.config = options.config;
    this.onShutdown = options.onShutdown;
    this.now = options.now ?? (() => Date.now());
  }

  setSessionId(sessionId: string | null): void {
    this.currentSessionId = sessionId;
  }

  setConfig(config: BudgetConfig): void {
    this.config = config;
    this.warned = false;
    this.exceeded = false;
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Gate checked before issuing a new call when onExceed === 'pause'. */
  canSpend(): boolean {
    return !this.paused;
  }

  periodKey(scope: BudgetScope = this.config.scope): string {
    switch (scope) {
      case 'session':
        return this.currentSessionId ?? 'no-session';
      case 'day': {
        const d = new Date(this.now());
        const y = d.getUTCFullYear();
        const m = (d.getUTCMonth() + 1).toString().padStart(2, '0');
        const day = d.getUTCDate().toString().padStart(2, '0');
        return `${y}-${m}-${day}`;
      }
      case 'total':
        return 'all-time';
    }
  }

  getStatus(agentId: string | null = null): BudgetStatus {
    const periodKey = this.periodKey();
    const usedUsd = this.store.getBudgetUsage(this.config.scope, periodKey, agentId);
    const ratio = this.config.maxUsd <= 0 ? 0 : usedUsd / this.config.maxUsd;
    return {
      usedUsd,
      maxUsd: this.config.maxUsd,
      ratio,
      scope: this.config.scope,
      periodKey,
      warned: this.warned,
      exceeded: this.exceeded,
      paused: this.paused,
    };
  }

  /**
   * Records spend and evaluates thresholds. Returns the post-spend status.
   * `agentId` enables a parallel per-agent budget counter.
   */
  addSpend(costUsd: number, agentId: string | null = null): BudgetStatus {
    const periodKey = this.periodKey();
    this.store.addBudgetUsage(this.config.scope, periodKey, null, costUsd);
    if (agentId !== null) {
      this.store.addBudgetUsage(this.config.scope, periodKey, agentId, costUsd);
    }
    const status = this.getStatus();
    this.evaluate(status);
    return status;
  }

  private evaluate(status: BudgetStatus): void {
    if (this.config.maxUsd <= 0) return;

    if (!this.warned && status.ratio >= this.config.warnAt && status.ratio < 1) {
      this.warned = true;
      this.log.warn('budget warning threshold reached', { ratio: status.ratio });
      this.emit('warning', status);
    }

    if (!this.exceeded && status.ratio >= 1) {
      this.exceeded = true;
      this.log.warn('budget exceeded', { used: status.usedUsd, max: status.maxUsd });
      this.emit('exceeded', { ...status, exceeded: true });
      this.applyAction({ ...status, exceeded: true });
    }
  }

  private applyAction(status: BudgetStatus): void {
    switch (this.config.onExceed) {
      case 'warn':
        return;
      case 'pause':
        this.paused = true;
        this.emit('paused', { ...status, paused: true });
        return;
      case 'shutdown':
        this.emit('shutdown', status);
        void Promise.resolve(this.onShutdown?.(status)).catch((err) => {
          this.log.error('shutdown handler failed', {
            error: err instanceof Error ? err.message : String(err),
          });
        });
        return;
    }
  }

  /** Manually resumes after a pause (operator confirmation in the Cost tab). */
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.exceeded = false;
    this.warned = false;
    this.emit('resumed');
  }

  reset(scope?: BudgetScope): void {
    this.store.resetBudgetUsage(scope);
    this.warned = false;
    this.exceeded = false;
    this.paused = false;
  }
}
