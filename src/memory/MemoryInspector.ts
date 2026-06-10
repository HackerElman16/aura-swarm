import type { RufloClient } from '../mcp/RufloClient.js';
import type {
  HiveMindMemoryResult,
  MemoryListResult,
  MemorySearchResult,
} from '../mcp/RufloToolRegistry.js';

/**
 * On-demand inspector for the swarm's shared memory. Wraps the hive-mind and
 * memory_* tools with a small cache so the Memory tab does not re-query the
 * server on every keystroke.
 */

export interface MemoryOverview {
  totalKeys: number;
  totalSizeBytes: number;
  namespaces: { name: string; keyCount: number; sizeBytes: number }[];
  fetchedAt: number;
}

interface CacheEntry<T> {
  value: T;
  at: number;
}

const CACHE_TTL_MS = 3000;

export class MemoryInspector {
  private overviewCache: CacheEntry<MemoryOverview> | null = null;
  private readonly listCache = new Map<string, CacheEntry<MemoryListResult>>();

  constructor(private readonly client: RufloClient) {}

  async overview(force = false): Promise<MemoryOverview> {
    if (!force && this.overviewCache !== null && this.fresh(this.overviewCache.at)) {
      return this.overviewCache.value;
    }
    const result: HiveMindMemoryResult = await this.client.callTool('hive-mind_memory', {
      detail: 'summary',
    });
    const overview: MemoryOverview = {
      totalKeys: result.totalKeys,
      totalSizeBytes: result.totalSizeBytes,
      namespaces: [...result.namespaces].sort((a, b) => b.keyCount - a.keyCount),
      fetchedAt: Date.now(),
    };
    this.overviewCache = { value: overview, at: Date.now() };
    return overview;
  }

  async listKeys(namespace: string, force = false): Promise<MemoryListResult> {
    const cached = this.listCache.get(namespace);
    if (!force && cached !== undefined && this.fresh(cached.at)) {
      return cached.value;
    }
    const result = await this.client.callTool('memory_list', { namespace });
    this.listCache.set(namespace, { value: result, at: Date.now() });
    return result;
  }

  async search(query: string, namespace = 'default', limit = 20): Promise<MemorySearchResult> {
    const trimmed = query.trim();
    if (trimmed.length === 0) return { results: [] };
    return this.client.callTool(
      'memory_search',
      { query: trimmed, namespace, limit },
      { priority: 'high' },
    );
  }

  invalidate(): void {
    this.overviewCache = null;
    this.listCache.clear();
  }

  private fresh(at: number): boolean {
    return Date.now() - at < CACHE_TTL_MS;
  }
}
