import type { MemorySearchResult } from '../mcp/RufloToolRegistry.js';

/**
 * Builds a lightweight relatedness graph from semantic search results.
 * Nodes are memory keys; edges connect keys whose search scores are close,
 * which approximates semantic neighbourhoods for the Memory tab visual.
 */

export interface MemoryGraphNode {
  key: string;
  namespace: string;
  score: number;
  snippet: string;
  degree: number;
}

export interface MemoryGraphEdge {
  from: string;
  to: string;
  weight: number;
}

export interface BuiltMemoryGraph {
  nodes: MemoryGraphNode[];
  edges: MemoryGraphEdge[];
}

export class MemoryGraph {
  /**
   * @param threshold Maximum score gap for two results to be linked (0..1).
   */
  build(search: MemorySearchResult, threshold = 0.15): BuiltMemoryGraph {
    const nodes: MemoryGraphNode[] = search.results.map((r) => ({
      key: r.key,
      namespace: r.namespace,
      score: r.score,
      snippet: r.snippet,
      degree: 0,
    }));

    const edges: MemoryGraphEdge[] = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        if (a === undefined || b === undefined) continue;
        const gap = Math.abs(a.score - b.score);
        if (gap <= threshold) {
          const weight = 1 - gap;
          edges.push({ from: a.key, to: b.key, weight });
          a.degree++;
          b.degree++;
        }
      }
    }

    return { nodes, edges };
  }

  /** Renders the graph as an indented adjacency list for the TUI. */
  toAscii(graph: BuiltMemoryGraph, maxNodes = 12): string[] {
    if (graph.nodes.length === 0) return ['  (no results)'];
    const top = [...graph.nodes].sort((a, b) => b.score - a.score).slice(0, maxNodes);
    const lines: string[] = [];
    for (const node of top) {
      const scorePct = `${(node.score * 100).toFixed(0)}%`.padStart(4);
      lines.push(`${scorePct}  ${node.key}  (deg ${node.degree})  ${node.namespace}`);
      const neighbors = graph.edges
        .filter((e) => e.from === node.key || e.to === node.key)
        .map((e) => (e.from === node.key ? e.to : e.from))
        .slice(0, 3);
      for (const n of neighbors) {
        lines.push(`        ├─ ${n}`);
      }
    }
    return lines;
  }
}
