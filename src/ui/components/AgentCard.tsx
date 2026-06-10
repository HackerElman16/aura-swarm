import React from 'react';
import { Box, Text } from 'ink';
import { MetricBar } from './MetricBar.js';
import { formatUptime, formatMb, formatRelative } from '../../utils/format.js';
import { themeColors } from '../theme.js';
import { computeLoad } from '../../swarm/AgentTracker.js';
import type { ThemeName } from '../../config/schema.js';
import type { AgentStatus, AgentSummary } from '../../mcp/RufloToolRegistry.js';

export interface AgentCardProps {
  agent: AgentSummary;
  theme?: ThemeName;
  selected?: boolean;
  compact?: boolean;
}

const TYPE_SYMBOL: Record<string, string> = {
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

export function AgentCard({
  agent,
  theme = 'dark',
  selected = false,
  compact = false,
}: AgentCardProps): React.ReactElement {
  const colors = themeColors(theme);
  const statusColor = statusToColor(agent.status, colors);
  const sym = TYPE_SYMBOL[agent.type] ?? '?';
  const load = computeLoad(agent);

  if (compact) {
    return (
      <Box>
        <Text color={statusColor} bold={selected}>
          {selected ? '▶ ' : '  '}
          {STATUS_DOT[agent.status]} {sym} {agent.name.padEnd(16)}
        </Text>
        <Text color={colors.muted}>
          {agent.tasksCurrent}/{agent.tasksTotal} tasks · {formatUptime(agent.uptimeSec)}
        </Text>
      </Box>
    );
  }

  return (
    <Box
      flexDirection="column"
      borderStyle={selected ? 'bold' : 'round'}
      borderColor={selected ? colors.accent : colors.muted}
      paddingX={1}
      width={36}
    >
      <Box justifyContent="space-between">
        <Text bold color={statusColor}>
          {STATUS_DOT[agent.status]} {sym} {agent.name}
        </Text>
        <Text color={colors.muted}>{agent.type}</Text>
      </Box>
      <MetricBar label="load" ratio={load} width={16} theme={theme} labelWidth={6} />
      <Box justifyContent="space-between">
        <Text color={colors.muted}>
          tasks {agent.tasksCurrent}/{agent.tasksTotal}
        </Text>
        <Text color={colors.muted}>mem {formatMb(agent.memoryUsedMb)}</Text>
      </Box>
      <Box justifyContent="space-between">
        <Text color={colors.muted}>up {formatUptime(agent.uptimeSec)}</Text>
        <Text color={colors.muted}>{formatRelative(new Date(agent.lastActivity))}</Text>
      </Box>
    </Box>
  );
}

function statusToColor(status: AgentStatus, colors: ReturnType<typeof themeColors>): string {
  switch (status) {
    case 'active':
      return colors.success;
    case 'idle':
      return colors.warning;
    case 'error':
      return colors.danger;
    case 'terminated':
      return colors.muted;
  }
}
