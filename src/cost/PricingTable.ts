/**
 * Per-token pricing model for estimating tool-call cost. Ruflo tools are not
 * billed directly, but each call consumes model tokens upstream; AURA prices
 * those to give operators a budget signal. Prices are USD per 1M tokens and
 * default to mid-2026 published rates for common models, overridable via the
 * config later if needed.
 */

export interface ModelPrice {
  /** USD per 1,000,000 input tokens. */
  inputPerMillion: number;
  /** USD per 1,000,000 output tokens. */
  outputPerMillion: number;
}

export const MODEL_PRICES: Record<string, ModelPrice> = {
  'claude-opus': { inputPerMillion: 15.0, outputPerMillion: 75.0 },
  'claude-sonnet': { inputPerMillion: 3.0, outputPerMillion: 15.0 },
  'claude-haiku': { inputPerMillion: 0.8, outputPerMillion: 4.0 },
  'gpt-4o': { inputPerMillion: 2.5, outputPerMillion: 10.0 },
  'gpt-4o-mini': { inputPerMillion: 0.15, outputPerMillion: 0.6 },
  'gemma2:2b': { inputPerMillion: 0.0, outputPerMillion: 0.0 },
  local: { inputPerMillion: 0.0, outputPerMillion: 0.0 },
  default: { inputPerMillion: 3.0, outputPerMillion: 15.0 },
};

/**
 * Maps a Ruflo tool to the model tier it most likely runs on. Coordination
 * and memory tools are cheap/local; neural and agent-execution tools are
 * priced at the default (sonnet-class) tier.
 */
export const TOOL_MODEL_HINT: Record<string, string> = {
  swarm_status: 'local',
  swarm_health: 'local',
  agent_list: 'local',
  agent_status: 'local',
  coordination_metrics: 'local',
  memory_list: 'local',
  memory_search: 'claude-haiku',
  'hive-mind_memory': 'local',
  neural_metrics: 'local',
  swarm_shutdown: 'local',
};

export class PricingTable {
  private readonly prices: Record<string, ModelPrice>;
  private readonly toolHints: Record<string, string>;
  private defaultModel: string;

  constructor(options?: {
    prices?: Record<string, ModelPrice>;
    toolHints?: Record<string, string>;
    defaultModel?: string;
  }) {
    this.prices = { ...MODEL_PRICES, ...(options?.prices ?? {}) };
    this.toolHints = { ...TOOL_MODEL_HINT, ...(options?.toolHints ?? {}) };
    this.defaultModel = options?.defaultModel ?? 'default';
  }

  modelForTool(toolName: string): string {
    return this.toolHints[toolName] ?? this.defaultModel;
  }

  priceFor(model: string): ModelPrice {
    return this.prices[model] ?? this.prices['default'] ?? { inputPerMillion: 0, outputPerMillion: 0 };
  }

  /** Computes USD cost for a token split using the tool's model tier. */
  cost(toolName: string, inputTokens: number, outputTokens: number): number {
    const model = this.modelForTool(toolName);
    const price = this.priceFor(model);
    const cost =
      (inputTokens / 1_000_000) * price.inputPerMillion +
      (outputTokens / 1_000_000) * price.outputPerMillion;
    return roundCurrency(cost);
  }

  setDefaultModel(model: string): void {
    this.defaultModel = model;
  }

  listModels(): string[] {
    return Object.keys(this.prices);
  }
}

export function roundCurrency(usd: number): number {
  return Math.round(usd * 1_000_000) / 1_000_000;
}
