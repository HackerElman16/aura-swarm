import { z } from 'zod';

/**
 * Strongly-typed registry of every Ruflo MCP tool AURA calls.
 * Input schemas validate what we send; output schemas validate (and
 * normalise via defaults/catch) what the server returns, so a misbehaving
 * server version degrades into typed fallbacks instead of crashing the TUI.
 */

export const TopologyTypeSchema = z.enum([
  'hierarchical',
  'mesh',
  'ring',
  'star',
  'hierarchical-mesh',
]);
export type TopologyType = z.infer<typeof TopologyTypeSchema>;

export const ConsensusProtocolSchema = z.enum(['raft', 'bft', 'gossip', 'crdt']);
export type ConsensusProtocol = z.infer<typeof ConsensusProtocolSchema>;

export const AgentTypeSchema = z.enum([
  'coder',
  'tester',
  'reviewer',
  'architect',
  'researcher',
  'coordinator',
]);
export type AgentType = z.infer<typeof AgentTypeSchema>;

export const AgentStatusSchema = z.enum(['active', 'idle', 'error', 'terminated']);
export type AgentStatus = z.infer<typeof AgentStatusSchema>;

export const AgentSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  type: AgentTypeSchema.catch('coordinator'),
  status: AgentStatusSchema.catch('idle'),
  tasksCurrent: z.number().catch(0),
  tasksTotal: z.number().catch(0),
  memoryUsedMb: z.number().catch(0),
  uptimeSec: z.number().catch(0),
  lastActivity: z.string().catch(() => new Date().toISOString()),
});
export type AgentSummary = z.infer<typeof AgentSummarySchema>;

export const SwarmStatusOutputSchema = z.object({
  topology: TopologyTypeSchema.catch('hierarchical'),
  agentCount: z.number().catch(0),
  activeCount: z.number().catch(0),
  consensusProtocol: ConsensusProtocolSchema.catch('raft'),
  uptime: z.number().catch(0),
  tasksCompleted: z.number().catch(0),
  tasksFailed: z.number().catch(0),
});
export type SwarmStatusResult = z.infer<typeof SwarmStatusOutputSchema>;

export const AgentListOutputSchema = z.object({
  agents: z.array(AgentSummarySchema).catch([]),
});
export type AgentListResult = z.infer<typeof AgentListOutputSchema>;

export const AgentHealthSchema = z.object({
  agentId: z.string(),
  healthy: z.boolean().catch(true),
  cpuPercent: z.number().catch(0),
  memoryPercent: z.number().catch(0),
  queueDepth: z.number().catch(0),
  lastHeartbeat: z.string().catch(() => new Date().toISOString()),
});
export type AgentHealth = z.infer<typeof AgentHealthSchema>;

export const SwarmHealthOutputSchema = z.object({
  overall: z.enum(['healthy', 'degraded', 'critical']).catch('healthy'),
  agents: z.array(AgentHealthSchema).catch([]),
});
export type SwarmHealthResult = z.infer<typeof SwarmHealthOutputSchema>;

export const AgentStatusOutputSchema = z.object({
  agent: AgentSummarySchema,
  currentTask: z.string().nullable().catch(null),
  recentTools: z.array(z.string()).catch([]),
  errorCount: z.number().catch(0),
  connections: z.array(z.string()).catch([]),
  consensusRole: z.enum(['leader', 'follower', 'candidate', 'observer']).catch('follower'),
});
export type AgentStatusResult = z.infer<typeof AgentStatusOutputSchema>;

export const CoordinationMetricsOutputSchema = z.object({
  messagesPerSec: z.number().catch(0),
  consensusLatencyMs: z.number().catch(0),
  leaderElections: z.number().catch(0),
  syncConflicts: z.number().catch(0),
  partitions: z.number().catch(0),
  edges: z
    .array(
      z.object({
        from: z.string(),
        to: z.string(),
        weight: z.number().catch(1),
      }),
    )
    .catch([]),
});
export type CoordinationMetricsResult = z.infer<typeof CoordinationMetricsOutputSchema>;

export const HiveMindMemoryOutputSchema = z.object({
  namespaces: z
    .array(
      z.object({
        name: z.string(),
        keyCount: z.number().catch(0),
        sizeBytes: z.number().catch(0),
      }),
    )
    .catch([]),
  totalKeys: z.number().catch(0),
  totalSizeBytes: z.number().catch(0),
});
export type HiveMindMemoryResult = z.infer<typeof HiveMindMemoryOutputSchema>;

export const MemorySearchOutputSchema = z.object({
  results: z
    .array(
      z.object({
        key: z.string(),
        namespace: z.string().catch('default'),
        score: z.number().catch(0),
        snippet: z.string().catch(''),
        updatedAt: z.string().catch(() => new Date().toISOString()),
      }),
    )
    .catch([]),
});
export type MemorySearchResult = z.infer<typeof MemorySearchOutputSchema>;

export const MemoryListOutputSchema = z.object({
  namespace: z.string().catch('default'),
  keys: z
    .array(
      z.object({
        key: z.string(),
        sizeBytes: z.number().catch(0),
        updatedAt: z.string().catch(() => new Date().toISOString()),
      }),
    )
    .catch([]),
});
export type MemoryListResult = z.infer<typeof MemoryListOutputSchema>;

export const NeuralMetricsOutputSchema = z.object({
  routerAccuracy: z.number().catch(0),
  patternsLearned: z.number().catch(0),
  inferenceLatencyMs: z.number().catch(0),
  trainingEpochs: z.number().catch(0),
  modelVersion: z.string().catch('unknown'),
});
export type NeuralMetricsResult = z.infer<typeof NeuralMetricsOutputSchema>;

export const SwarmShutdownOutputSchema = z.object({
  stopped: z.boolean().catch(true),
  message: z.string().catch(''),
});
export type SwarmShutdownResult = z.infer<typeof SwarmShutdownOutputSchema>;

export const RufloToolSchemas = {
  swarm_status: {
    input: z.object({ includeAgents: z.boolean().default(true) }),
    output: SwarmStatusOutputSchema,
  },
  swarm_health: {
    input: z.object({}),
    output: SwarmHealthOutputSchema,
  },
  agent_list: {
    input: z.object({ status: z.enum(['all', 'active', 'idle', 'error']).default('all') }),
    output: AgentListOutputSchema,
  },
  agent_status: {
    input: z.object({ agentId: z.string() }),
    output: AgentStatusOutputSchema,
  },
  coordination_metrics: {
    input: z.object({}),
    output: CoordinationMetricsOutputSchema,
  },
  'hive-mind_memory': {
    input: z.object({ detail: z.enum(['summary', 'full']).default('summary') }),
    output: HiveMindMemoryOutputSchema,
  },
  memory_search: {
    input: z.object({
      query: z.string(),
      namespace: z.string().default('default'),
      limit: z.number().int().min(1).max(100).default(20),
    }),
    output: MemorySearchOutputSchema,
  },
  memory_list: {
    input: z.object({ namespace: z.string().default('default') }),
    output: MemoryListOutputSchema,
  },
  neural_metrics: {
    input: z.object({}),
    output: NeuralMetricsOutputSchema,
  },
  swarm_shutdown: {
    input: z.object({}),
    output: SwarmShutdownOutputSchema,
  },
} satisfies Record<string, { input: z.ZodType; output: z.ZodType }>;

export type RufloToolName = keyof typeof RufloToolSchemas;

export type RufloToolMap = {
  [K in RufloToolName]: {
    input: z.input<(typeof RufloToolSchemas)[K]['input']>;
    output: z.output<(typeof RufloToolSchemas)[K]['output']>;
  };
};

export const RUFLO_TOOL_NAMES = Object.keys(RufloToolSchemas) as RufloToolName[];

export function isRufloTool(name: string): name is RufloToolName {
  return Object.prototype.hasOwnProperty.call(RufloToolSchemas, name);
}

/** Validates + normalises args before sending to the server. */
export function parseToolInput<T extends RufloToolName>(
  name: T,
  args: unknown,
): RufloToolMap[T]['input'] {
  return RufloToolSchemas[name].input.parse(args) as RufloToolMap[T]['input'];
}

/** Validates + normalises a server result; throws ZodError on hard mismatch. */
export function parseToolOutput<T extends RufloToolName>(
  name: T,
  result: unknown,
): RufloToolMap[T]['output'] {
  return RufloToolSchemas[name].output.parse(result) as RufloToolMap[T]['output'];
}
