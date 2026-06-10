import chalk from 'chalk';
import { AsciiCanvas } from '../utils/asciiGraph.js';
import { fitWidth, formatPercent } from '../utils/format.js';
import { computeLoad } from './AgentTracker.js';
import type {
  AgentListResult,
  AgentStatus,
  AgentType,
  ConsensusProtocol,
  SwarmStatusResult,
  TopologyType,
} from '../mcp/RufloToolRegistry.js';

/**
 * Builds an in-memory graph of the swarm from swarm_status + agent_list and
 * renders it as a coloured 80-column ASCII diagram for the Topology tab.
 */

export type ConsensusRole = 'leader' | 'follower' | 'candidate' | 'observer';

export interface AgentNode {
  id: string;
  name: string;
  type: AgentType;
  status: AgentStatus;
  connections: string[];
  load: number;
  consensusRole: ConsensusRole;
  lastSeen: Date;
}

const TYPE_SYMBOL: Record<AgentType, string> = {
  architect: 'A',
  coder: 'C',
  tester: 'T',
  reviewer: 'R',
  researcher: 'S',
  coordinator: 'Q',
};

const STATUS_DOT: Record<AgentStatus, string> = {
  active: '●',
  idle: '○',
  error: '✗',
  terminated: '·',
};

export class TopologyBuilder {
  readonly nodes = new Map<string, AgentNode>();
  topology: TopologyType = 'hierarchical';
  protocol: ConsensusProtocol = 'raft';
  depth = 1;
  ringSize = 0;

  build(data: SwarmStatusResult, agents: AgentListResult): void {
    this.nodes.clear();
    this.topology = data.topology;
    this.protocol = data.consensusProtocol;

    const list = agents.agents;
    // Pick a leader: prefer a coordinator/architect, else the first active.
    const leaderId = pickLeader(list);

    for (const agent of list) {
      this.nodes.set(agent.id, {
        id: agent.id,
        name: agent.name,
        type: agent.type,
        status: agent.status,
        connections: [],
        load: computeLoad(agent),
        consensusRole: agent.id === leaderId ? 'leader' : 'follower',
        lastSeen: parseDate(agent.lastActivity),
      });
    }

    this.wireConnections(leaderId);
    this.depth = this.computeDepth(leaderId);
    this.ringSize = this.topology === 'ring' ? this.nodes.size : 0;
  }

  private wireConnections(leaderId: string | null): void {
    const ids = [...this.nodes.keys()];
    const link = (a: string, b: string): void => {
      if (a === b) return;
      const na = this.nodes.get(a);
      const nb = this.nodes.get(b);
      if (na !== undefined && !na.connections.includes(b)) na.connections.push(b);
      if (nb !== undefined && !nb.connections.includes(a)) nb.connections.push(a);
    };

    switch (this.topology) {
      case 'star':
      case 'hierarchical':
      case 'hierarchical-mesh': {
        if (leaderId !== null) {
          for (const id of ids) link(leaderId, id);
        }
        if (this.topology === 'hierarchical-mesh') {
          // Add peer links between non-leader nodes (partial mesh).
          const others = ids.filter((id) => id !== leaderId);
          for (let i = 0; i < others.length; i++) {
            const a = others[i];
            const b = others[(i + 1) % others.length];
            if (a !== undefined && b !== undefined) link(a, b);
          }
        }
        break;
      }
      case 'mesh': {
        for (let i = 0; i < ids.length; i++) {
          for (let j = i + 1; j < ids.length; j++) {
            const a = ids[i];
            const b = ids[j];
            if (a !== undefined && b !== undefined) link(a, b);
          }
        }
        break;
      }
      case 'ring': {
        for (let i = 0; i < ids.length; i++) {
          const a = ids[i];
          const b = ids[(i + 1) % ids.length];
          if (a !== undefined && b !== undefined) link(a, b);
        }
        break;
      }
    }
  }

  private computeDepth(leaderId: string | null): number {
    if (leaderId === null || this.nodes.size === 0) return 0;
    if (this.topology === 'ring') return 1;
    if (this.topology === 'mesh') return 1;
    // hierarchical: leader -> children -> grandchildren is approximated by 2.
    return this.nodes.size > 4 ? 3 : 2;
  }

  findBottleneck(): AgentNode | null {
    let worst: AgentNode | null = null;
    for (const node of this.nodes.values()) {
      if (node.status === 'terminated') continue;
      if (worst === null || node.load > worst.load) worst = node;
    }
    return worst;
  }

  /** Renders a plain (uncoloured) ASCII tree. */
  toAscii(width = 80): string {
    return this.render(width, false);
  }

  /** Renders a chalk-coloured ASCII tree for the TUI. */
  toColoredAscii(width = 80, selectedId?: string): string {
    return this.render(width, true, selectedId);
  }

  private render(width: number, color: boolean, selectedId?: string): string {
    if (this.nodes.size === 0) {
      return color ? chalk.dim('  (no agents)') : '  (no agents)';
    }

    const leader = [...this.nodes.values()].find((n) => n.consensusRole === 'leader') ?? null;
    const children = [...this.nodes.values()].filter((n) => n !== leader);

    const lines: string[] = [];
    if (leader !== null) {
      lines.push(this.renderNodeLine(leader, color, selectedId, 0));
    }
    children.forEach((child, idx) => {
      const isLast = idx === children.length - 1;
      const branch = isLast ? '└─' : '├─';
      lines.push(`  ${color ? chalk.dim(branch) : branch} ${this.renderNodeLine(child, color, selectedId, 1)}`);
    });

    const header = `topology=${this.topology}  protocol=${this.protocol}  depth=${this.depth}  nodes=${this.nodes.size}`;
    lines.unshift(color ? chalk.bold.cyan(fitWidth(header, width)) : fitWidth(header, width));
    return lines.join('\n');
  }

  private renderNodeLine(
    node: AgentNode,
    color: boolean,
    selectedId: string | undefined,
    _indent: number,
  ): string {
    const sym = TYPE_SYMBOL[node.type];
    const dot = STATUS_DOT[node.status];
    const role = node.consensusRole === 'leader' ? ' [leader]' : '';
    const loadStr = formatPercent(node.load).padStart(4);
    const label = `${sym} ${fitWidth(node.name, 14)} ${dot}${node.status.padEnd(11)} ${loadStr}${role}`;

    if (!color) return label;
    const painter = colorForStatus(node.status, node.consensusRole === 'leader');
    const painted = painter(label);
    return node.id === selectedId ? chalk.bold(chalk.inverse(painted)) : painted;
  }

  /** Renders a full box diagram (used by TopologyGraph component). */
  toBoxDiagram(width = 60): string {
    const leader = [...this.nodes.values()].find((n) => n.consensusRole === 'leader') ?? null;
    const children = [...this.nodes.values()].filter((n) => n !== leader).slice(0, 6);
    const canvas = new AsciiCanvas(width, 4 + children.length * 3);

    let y = 0;
    let leaderX = 2;
    if (leader !== null) {
      const text = `${TYPE_SYMBOL[leader.type]} ${leader.name} [leader] ${STATUS_DOT[leader.status]}${leader.status}`;
      const boxW = Math.min(width - 4, text.length + 4);
      leaderX = 2;
      canvas.box(leaderX, y, boxW, 3);
      canvas.text(leaderX + 2, y + 1, text.slice(0, boxW - 4));
      y += 3;
    }

    const leaderAnchorX = leaderX + 2;
    const leaderBottom = 2;
    children.forEach((child, idx) => {
      const text = `${TYPE_SYMBOL[child.type]} ${child.name} ${STATUS_DOT[child.status]}${child.status} ${formatPercent(child.load)}`;
      const boxW = Math.min(width - 6, text.length + 4);
      const cx = 4;
      const cy = y;
      canvas.box(cx, cy, boxW, 3);
      canvas.text(cx + 2, cy + 1, text.slice(0, boxW - 4));
      canvas.connectDown(leaderAnchorX, leaderBottom + idx, cx + 2, cy);
      y += 3;
    });

    return canvas.render();
  }
}

function pickLeader(agents: AgentListResult['agents']): string | null {
  const preferred = agents.find(
    (a) => (a.type === 'coordinator' || a.type === 'architect') && a.status !== 'terminated',
  );
  if (preferred !== undefined) return preferred.id;
  const active = agents.find((a) => a.status === 'active');
  if (active !== undefined) return active.id;
  return agents[0]?.id ?? null;
}

function colorForStatus(status: AgentStatus, isLeader: boolean): (s: string) => string {
  if (isLeader) return (s) => chalk.cyan(s);
  switch (status) {
    case 'active':
      return (s) => chalk.green(s);
    case 'idle':
      return (s) => chalk.yellow(s);
    case 'error':
      return (s) => chalk.red(s);
    case 'terminated':
      return (s) => chalk.dim(s);
  }
}

function parseDate(value: string): Date {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}
