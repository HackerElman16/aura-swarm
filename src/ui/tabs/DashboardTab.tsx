import React from 'react';
import { Box, Text } from 'ink';
import { useAura } from '../App.js';
import { MetricBar } from '../components/MetricBar.js';
import { LiveSparkline } from '../components/LiveSparkline.js';
import { ToolCallList } from '../components/ToolCallList.js';
import { themeColors } from '../theme.js';
import { formatInt, formatLatency, formatPercent, formatUsd, formatUptime } from '../../utils/format.js';

/** Overview tab: swarm vitals, throughput sparkline and the live call feed. */
export function DashboardTab(): React.ReactElement {
  const { view, theme } = useAura();
  const colors = themeColors(theme);
  const status = view.swarm.status;
  const activeRatio =
    status !== null && status.agentCount > 0 ? status.activeCount / status.agentCount : 0;
  const latencyValues = view.recentCalls.map((c) => c.latencyMs).slice(0, 30).reverse();

  return (
    <Box flexDirection="column">
      <Box>
        <Box flexDirection="column" width="50%">
          <Text color={colors.accent} bold>
            Swarm
          </Text>
          <Text color={colors.muted}>
            topology {status?.topology ?? '—'} · consensus {status?.consensusProtocol ?? '—'}
          </Text>
          <Text color={colors.muted}>
            agents {status?.agentCount ?? 0} ({status?.activeCount ?? 0} active) · uptime{' '}
            {formatUptime(status?.uptime ?? 0)}
          </Text>
          <Text color={colors.muted}>
            tasks ✓{formatInt(status?.tasksCompleted ?? 0)} ✗{formatInt(status?.tasksFailed ?? 0)}
          </Text>
          <Box marginTop={1}>
            <MetricBar label="active" ratio={activeRatio} width={20} theme={theme} labelWidth={8} />
          </Box>
          <MetricBar
            label="err rate"
            ratio={view.errorRate}
            width={20}
            theme={theme}
            labelWidth={8}
            rightText={formatPercent(view.errorRate, 1)}
          />
        </Box>
        <Box flexDirection="column" width="50%">
          <Text color={colors.accent} bold>
            Throughput
          </Text>
          <Text color={colors.muted}>
            {view.callsPerSec} calls/s · avg {formatLatency(view.avgLatencyMs)}
          </Text>
          <LiveSparkline label="latency" values={latencyValues} width={26} theme={theme} suffix="ms" />
          <LiveSparkline label="cost/min" values={view.costSeries} width={26} theme={theme} />
          <Box marginTop={1}>
            <Text color={colors.muted}>session spend {formatUsd(view.totalCostUsd)}</Text>
          </Box>
        </Box>
      </Box>
      <Box flexDirection="column" marginTop={1}>
        <Text color={colors.accent} bold>
          Live tool calls
        </Text>
        <ToolCallList calls={view.recentCalls} theme={theme} maxRows={8} />
      </Box>
    </Box>
  );
}
