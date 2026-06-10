import { EventEmitter } from 'eventemitter3';
import { v7 as uuidv7 } from 'uuid';

/**
 * Observes every tool call flowing through RufloClient and emits structured
 * lifecycle events. The SessionRecorder, CostTracker and stats monitors all
 * subscribe here rather than to the raw client, keeping a single source of
 * truth for "a tool was called".
 */

export interface InterceptedCallStart {
  callId: string;
  toolName: string;
  agentId: string;
  agentName: string;
  args: unknown;
  startedAt: number;
}

export interface InterceptedCallEnd extends InterceptedCallStart {
  result: unknown;
  latencyMs: number;
  endedAt: number;
  isError: boolean;
  errorMessage: string | null;
}

export interface InterceptorEvents {
  call_start: (event: InterceptedCallStart) => void;
  call_end: (event: InterceptedCallEnd) => void;
}

/**
 * Heuristically attributes a tool call to an agent. Ruflo tool args often
 * carry an agentId/agentName; when they do not (monitoring polls), the call
 * is attributed to the synthetic "aura-monitor" agent.
 */
export function attributeAgent(args: unknown): { agentId: string; agentName: string } {
  if (args !== null && typeof args === 'object') {
    const obj = args as Record<string, unknown>;
    const id =
      pickString(obj['agentId']) ?? pickString(obj['agent_id']) ?? pickString(obj['id']);
    const name =
      pickString(obj['agentName']) ?? pickString(obj['agent_name']) ?? pickString(obj['name']);
    if (id !== null || name !== null) {
      const resolvedId = id ?? name ?? 'unknown';
      return { agentId: resolvedId, agentName: name ?? resolvedId };
    }
  }
  return { agentId: 'aura-monitor', agentName: 'aura-monitor' };
}

function pickString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export class ToolCallInterceptor extends EventEmitter<InterceptorEvents> {
  private active = new Map<string, InterceptedCallStart>();
  private completedCount = 0;
  private errorCount = 0;

  begin(toolName: string, args: unknown): string {
    const callId = uuidv7();
    const { agentId, agentName } = attributeAgent(args);
    const event: InterceptedCallStart = {
      callId,
      toolName,
      agentId,
      agentName,
      args,
      startedAt: Date.now(),
    };
    this.active.set(callId, event);
    this.emit('call_start', event);
    return callId;
  }

  complete(callId: string, result: unknown): InterceptedCallEnd | null {
    return this.finish(callId, result, false, null);
  }

  fail(callId: string, error: unknown): InterceptedCallEnd | null {
    const message = error instanceof Error ? error.message : String(error);
    return this.finish(callId, null, true, message);
  }

  private finish(
    callId: string,
    result: unknown,
    isError: boolean,
    errorMessage: string | null,
  ): InterceptedCallEnd | null {
    const start = this.active.get(callId);
    if (start === undefined) return null;
    this.active.delete(callId);

    const endedAt = Date.now();
    const event: InterceptedCallEnd = {
      ...start,
      result,
      latencyMs: endedAt - start.startedAt,
      endedAt,
      isError,
      errorMessage,
    };
    if (isError) this.errorCount++;
    else this.completedCount++;
    this.emit('call_end', event);
    return event;
  }

  getStats(): { active: number; completed: number; errors: number } {
    return { active: this.active.size, completed: this.completedCount, errors: this.errorCount };
  }

  reset(): void {
    this.active.clear();
    this.completedCount = 0;
    this.errorCount = 0;
  }
}
