import type { AgentSummary, AgentStatus, AgentType } from '../mcp/RufloToolRegistry.js';

/**
 * Tracks per-agent state over time: current snapshot plus rolling history of
 * load and task counts, used by the Agents tab and topology load colouring.
 */

export interface TrackedAgent {
  summary: AgentSummary;
  firstSeen: number;
  lastUpdated: number;
  loadHistory: number[];
  taskDelta: number;
  seenCount: number;
}

const HISTORY_LIMIT = 60;

export class AgentTracker {
  private readonly agents = new Map<string, TrackedAgent>();

  update(summaries: readonly AgentSummary[], now: number = Date.now()): void {
    const seen = new Set<string>();
    for (const summary of summaries) {
      seen.add(summary.id);
      const existing = this.agents.get(summary.id);
      const load = computeLoad(summary);
      if (existing === undefined) {
        this.agents.set(summary.id, {
          summary,
          firstSeen: now,
          lastUpdated: now,
          loadHistory: [load],
          taskDelta: 0,
          seenCount: 1,
        });
      } else {
        const delta = summary.tasksTotal - existing.summary.tasksTotal;
        existing.summary = summary;
        existing.lastUpdated = now;
        existing.taskDelta = delta;
        existing.seenCount++;
        existing.loadHistory.push(load);
        if (existing.loadHistory.length > HISTORY_LIMIT) existing.loadHistory.shift();
      }
    }

    // Mark agents not present in this update as terminated.
    for (const [id, tracked] of this.agents) {
      if (!seen.has(id) && tracked.summary.status !== 'terminated') {
        tracked.summary = { ...tracked.summary, status: 'terminated' };
        tracked.lastUpdated = now;
      }
    }
  }

  get(agentId: string): TrackedAgent | undefined {
    return this.agents.get(agentId);
  }

  list(): TrackedAgent[] {
    return [...this.agents.values()].sort((a, b) =>
      a.summary.name < b.summary.name ? -1 : a.summary.name > b.summary.name ? 1 : 0,
    );
  }

  listByStatus(status: AgentStatus): TrackedAgent[] {
    return this.list().filter((a) => a.summary.status === status);
  }

  countByStatus(): Record<AgentStatus, number> {
    const counts: Record<AgentStatus, number> = {
      active: 0,
      idle: 0,
      error: 0,
      terminated: 0,
    };
    for (const tracked of this.agents.values()) {
      counts[tracked.summary.status]++;
    }
    return counts;
  }

  countByType(): Record<AgentType, number> {
    const counts: Record<AgentType, number> = {
      coder: 0,
      tester: 0,
      reviewer: 0,
      architect: 0,
      researcher: 0,
      coordinator: 0,
    };
    for (const tracked of this.agents.values()) {
      counts[tracked.summary.type]++;
    }
    return counts;
  }

  /** Average load across non-terminated agents (0..1). */
  averageLoad(): number {
    const live = [...this.agents.values()].filter((a) => a.summary.status !== 'terminated');
    if (live.length === 0) return 0;
    const sum = live.reduce((acc, a) => acc + computeLoad(a.summary), 0);
    return sum / live.length;
  }

  size(): number {
    return this.agents.size;
  }

  clear(): void {
    this.agents.clear();
  }
}

/**
 * Derives a 0..1 load metric for an agent. Active agents with in-flight
 * tasks are loaded proportionally; idle agents tend toward 0.
 */
export function computeLoad(summary: AgentSummary): number {
  if (summary.status === 'terminated') return 0;
  if (summary.status === 'idle') return Math.min(0.15, summary.tasksCurrent * 0.05);
  if (summary.status === 'error') return 1;
  const taskFactor = Math.min(1, summary.tasksCurrent / 4);
  const memFactor = Math.min(1, summary.memoryUsedMb / 512);
  return Math.min(1, 0.3 + taskFactor * 0.5 + memFactor * 0.2);
}
