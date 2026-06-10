import { EventEmitter } from 'eventemitter3';
import { PricingTable } from './PricingTable.js';
import { resolveTokenUsage, type UsageLike } from '../utils/tokenCounter.js';
import type { InterceptedCallEnd, ToolCallInterceptor } from '../mcp/ToolCallInterceptor.js';

/**
 * Prices every tool call and accumulates spend across multiple dimensions
 * (total, per-tool, per-agent, per-model) plus a time-bucketed history used
 * by the CostForecast and the Cost tab gauge/sparkline.
 */

export interface PricedCall {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  model: string;
  estimated: boolean;
}

export interface CostBucket {
  startMs: number;
  costUsd: number;
  calls: number;
}

export interface CostTrackerEvents {
  cost: (call: PricedCall & { toolName: string; agentId: string }) => void;
}

const BUCKET_MS = 60_000;
const MAX_BUCKETS = 240;

export class CostTracker extends EventEmitter<CostTrackerEvents> {
  private readonly pricing: PricingTable;
  private totalUsd = 0;
  private totalCalls = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;

  private readonly byTool = new Map<string, number>();
  private readonly byAgent = new Map<string, number>();
  private readonly byModel = new Map<string, number>();
  private readonly buckets: CostBucket[] = [];

  constructor(pricing?: PricingTable) {
    super();
    this.pricing = pricing ?? new PricingTable();
  }

  /** Prices a call without mutating accumulators (used by the recorder). */
  price(toolName: string, args: unknown, result: unknown, reported?: UsageLike | null): PricedCall {
    const usage = resolveTokenUsage(args, result, reported);
    const model = this.pricing.modelForTool(toolName);
    const costUsd = this.pricing.cost(toolName, usage.inputTokens, usage.outputTokens);
    return {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd,
      model,
      estimated: usage.estimated,
    };
  }

  /** Prices and records a completed call into all accumulators. */
  record(toolName: string, agentId: string, args: unknown, result: unknown): PricedCall {
    const priced = this.price(toolName, args, result);
    this.totalUsd += priced.costUsd;
    this.totalCalls++;
    this.totalInputTokens += priced.inputTokens;
    this.totalOutputTokens += priced.outputTokens;

    this.byTool.set(toolName, (this.byTool.get(toolName) ?? 0) + priced.costUsd);
    this.byAgent.set(agentId, (this.byAgent.get(agentId) ?? 0) + priced.costUsd);
    this.byModel.set(priced.model, (this.byModel.get(priced.model) ?? 0) + priced.costUsd);
    this.addToBucket(priced.costUsd);

    this.emit('cost', { ...priced, toolName, agentId });
    return priced;
  }

  /** Subscribes to an interceptor to record costs automatically. */
  attach(interceptor: ToolCallInterceptor): () => void {
    const handler = (event: InterceptedCallEnd): void => {
      if (!event.isError) {
        this.record(event.toolName, event.agentId, event.args, event.result);
      }
    };
    interceptor.on('call_end', handler);
    return () => interceptor.off('call_end', handler);
  }

  private addToBucket(costUsd: number): void {
    const now = Date.now();
    const bucketStart = now - (now % BUCKET_MS);
    const last = this.buckets[this.buckets.length - 1];
    if (last !== undefined && last.startMs === bucketStart) {
      last.costUsd += costUsd;
      last.calls++;
    } else {
      this.buckets.push({ startMs: bucketStart, costUsd, calls: 1 });
      if (this.buckets.length > MAX_BUCKETS) this.buckets.shift();
    }
  }

  getTotal(): number {
    return this.totalUsd;
  }

  getSummary(): {
    totalUsd: number;
    totalCalls: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    avgCostPerCall: number;
  } {
    return {
      totalUsd: this.totalUsd,
      totalCalls: this.totalCalls,
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      avgCostPerCall: this.totalCalls === 0 ? 0 : this.totalUsd / this.totalCalls,
    };
  }

  topTools(limit = 5): { toolName: string; costUsd: number }[] {
    return rankMap(this.byTool, limit).map(([toolName, costUsd]) => ({ toolName, costUsd }));
  }

  topAgents(limit = 5): { agentId: string; costUsd: number }[] {
    return rankMap(this.byAgent, limit).map(([agentId, costUsd]) => ({ agentId, costUsd }));
  }

  byModelBreakdown(): { model: string; costUsd: number }[] {
    return rankMap(this.byModel, 100).map(([model, costUsd]) => ({ model, costUsd }));
  }

  getBuckets(): CostBucket[] {
    return [...this.buckets];
  }

  /** Cost series suitable for sparklines (per-minute spend). */
  costSeries(): number[] {
    return this.buckets.map((b) => b.costUsd);
  }

  reset(): void {
    this.totalUsd = 0;
    this.totalCalls = 0;
    this.totalInputTokens = 0;
    this.totalOutputTokens = 0;
    this.byTool.clear();
    this.byAgent.clear();
    this.byModel.clear();
    this.buckets.length = 0;
  }
}

function rankMap(map: Map<string, number>, limit: number): [string, number][] {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}
