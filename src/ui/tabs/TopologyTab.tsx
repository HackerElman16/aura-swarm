import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import { useAura } from '../App.js';
import { TopologyGraph } from '../components/TopologyGraph.js';
import { themeColors } from '../theme.js';
import { formatPercent, formatLatency } from '../../utils/format.js';
import type { AgentNode } from '../../swarm/TopologyBuilder.js';
import type { ThemeName } from '../../config/schema.js';

type ViewMode = 'graph' | 'table' | 'consensus';

/** Topology tab with three views: ASCII graph, agent table, consensus stats. */
export function TopologyTab(): React.ReactElement {
  const { view, theme, runtime } = useAura();
  const colors = themeColors(theme);
  const [mode, setMode] = useState<ViewMode>('graph');
  const [selected, setSelected] = useState(0);

  const nodes = [...runtime.monitor.topology.nodes.values()];
  const selectedNode = nodes[Math.min(selected, Math.max(0, nodes.length - 1))];

  useInput((input, key) => {
    if (input === 't') {
      setMode((m) => (m === 'graph' ? 'table' : m === 'table' ? 'consensus' : 'graph'));
    }
    if (key.downArrow) setSelected((s) => Math.min(nodes.length - 1, s + 1));
    if (key.upArrow) setSelected((s) => Math.max(0, s - 1));
  });

  return (
    <Box flexDirection="column">
      <Box>
        <Text color={colors.muted}>view: </Text>
        <Text color={mode === 'graph' ? colors.accent : colors.muted}>graph </Text>
        <Text color={mode === 'table' ? colors.accent : colors.muted}>table </Text>
        <Text color={mode === 'consensus' ? colors.accent : colors.muted}>consensus</Text>
        <Text color={colors.muted}> · [t] switch</Text>
      </Box>
      <Box marginTop={1}>
        {mode === 'graph' ? (
          <TopologyGraph
            builder={runtime.monitor.topology}
            width={78}
            selectedId={selectedNode?.id}
            theme={theme}
          />
        ) : mode === 'table' ? (
          <AgentTable nodes={nodes} selected={selected} theme={theme} />
        ) : (
          <ConsensusStats view={view} theme={theme} />
        )}
      </Box>
      {mode === 'graph' && selectedNode !== undefined ? (
        <Box marginTop={1} flexDirection="column">
          <Text color={colors.accent} bold>
            {selectedNode.name}
          </Text>
          <Text color={colors.muted}>
            type {selectedNode.type} · status {selectedNode.status} · role{' '}
            {selectedNode.consensusRole} · load {formatPercent(selectedNode.load)}
          </Text>
          <Text color={colors.muted}>connections: {selectedNode.connections.length}</Text>
        </Box>
      ) : null}
      <Box marginTop={1}>
        <Text color={colors.muted}>[↑↓] select  [s] spawn  [k] terminate (requires live server)</Text>
      </Box>
    </Box>
  );
}

function AgentTable({
  nodes,
  selected,
  theme,
}: {
  nodes: AgentNode[];
  selected: number;
  theme: ThemeName;
}): React.ReactElement {
  const colors = themeColors(theme);
  return (
    <Box flexDirection="column">
      <Text color={colors.muted} bold>
        {'  name              type         status      role       load'}
      </Text>
      {nodes.length === 0 ? (
        <Text color={colors.muted}>  (no agents)</Text>
      ) : (
        nodes.map((n, idx) => (
          <Text key={n.id} color={idx === selected ? colors.accent : undefined} bold={idx === selected}>
            {idx === selected ? '▶ ' : '  '}
            {n.name.padEnd(16)}  {n.type.padEnd(11)}  {n.status.padEnd(10)}  {n.consensusRole.padEnd(9)}{' '}
            {formatPercent(n.load).padStart(4)}
          </Text>
        ))
      )}
    </Box>
  );
}

function ConsensusStats({
  view,
  theme,
}: {
  view: ReturnType<typeof useAura>['view'];
  theme: ThemeName;
}): React.ReactElement {
  const colors = themeColors(theme);
  const coord = view.swarm.coordination;
  if (coord === null) {
    return <Text color={colors.muted}>  (awaiting coordination metrics…)</Text>;
  }
  const healthColor =
    coord.health === 'healthy' ? colors.success : coord.health === 'degraded' ? colors.warning : colors.danger;
  return (
    <Box flexDirection="column">
      <Box>
        <Text color={colors.muted}>health: </Text>
        <Text color={healthColor} bold>
          {coord.health}
        </Text>
      </Box>
      <Text color={colors.muted}>messages/s: {coord.messagesPerSec.toFixed(1)}</Text>
      <Text color={colors.muted}>consensus latency: {formatLatency(coord.consensusLatencyMs)}</Text>
      <Text color={colors.muted}>leader elections: {coord.leaderElections} (Δ{coord.electionDelta})</Text>
      <Text color={colors.muted}>sync conflicts: {coord.syncConflicts} (Δ{coord.conflictDelta})</Text>
      <Text color={colors.muted}>partitions: {coord.partitions}</Text>
      <Box flexDirection="column" marginTop={1}>
        {coord.notes.map((note, i) => (
          <Text key={i} color={colors.muted}>
            • {note}
          </Text>
        ))}
      </Box>
    </Box>
  );
}
