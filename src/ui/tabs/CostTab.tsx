import React from 'react';
import { Box, Text } from 'ink';
import { useAura } from '../App.js';
import { CostGauge } from '../components/CostGauge.js';
import { LiveSparkline } from '../components/LiveSparkline.js';
import { themeColors } from '../theme.js';
import { formatUsd, formatTokens, formatLatency } from '../../utils/format.js';

/** Cost tab: budget gauge, spend breakdown and forecast. */
export function CostTab(): React.ReactElement {
  const { theme, runtime, view } = useAura();
  const colors = themeColors(theme);
  const summary = runtime.costTracker.getSummary();
  const topTools = runtime.costTracker.topTools(5);
  const topAgents = runtime.costTracker.topAgents(5);
  const buckets = runtime.costTracker.getBuckets();
  const remaining = Math.max(0, view.budgetMax - view.budgetUsed);
  const forecast = runtime.costForecast.forecast(buckets, remaining);

  return (
    <Box flexDirection="column">
      <Box>
        <Box flexDirection="column" width="50%">
          <CostGauge
            usedUsd={view.budgetUsed}
            maxUsd={view.budgetMax}
            theme={theme}
            width={28}
            scopeLabel={`budget (${runtime.config.budget.scope})`}
            paused={view.budgetPaused}
          />
          <Box marginTop={1}>
            <LiveSparkline label="cost/min" values={view.costSeries} width={26} theme={theme} />
          </Box>
        </Box>
        <Box flexDirection="column" width="50%">
          <Text color={colors.accent} bold>
            Totals
          </Text>
          <Text color={colors.muted}>spend {formatUsd(summary.totalUsd)}</Text>
          <Text color={colors.muted}>calls {summary.totalCalls}</Text>
          <Text color={colors.muted}>
            tokens in {formatTokens(summary.totalInputTokens)} / out{' '}
            {formatTokens(summary.totalOutputTokens)}
          </Text>
          <Text color={colors.muted}>avg/call {formatUsd(summary.avgCostPerCall)}</Text>
          <Box marginTop={1} flexDirection="column">
            <Text color={colors.accent} bold>
              Forecast ({forecast.confidence})
            </Text>
            <Text color={colors.muted}>burn {formatUsd(forecast.burnRatePerMin)}/min</Text>
            <Text color={colors.muted}>next hour ~{formatUsd(forecast.projectedNextHourUsd)}</Text>
            <Text color={colors.muted}>
              budget runway:{' '}
              {forecast.minutesToBudget === null
                ? '—'
                : formatLatency(forecast.minutesToBudget * 60_000)}
            </Text>
          </Box>
        </Box>
      </Box>
      <Box marginTop={1}>
        <Box flexDirection="column" width="50%">
          <Text color={colors.accent} bold>
            Top tools
          </Text>
          {topTools.length === 0 ? (
            <Text color={colors.muted}>  (no spend yet)</Text>
          ) : (
            topTools.map((t) => (
              <Text key={t.toolName} color={colors.muted}>
                {t.toolName.padEnd(22)} {formatUsd(t.costUsd)}
              </Text>
            ))
          )}
        </Box>
        <Box flexDirection="column" width="50%">
          <Text color={colors.accent} bold>
            Top agents
          </Text>
          {topAgents.length === 0 ? (
            <Text color={colors.muted}>  (no spend yet)</Text>
          ) : (
            topAgents.map((a) => (
              <Text key={a.agentId} color={colors.muted}>
                {a.agentId.padEnd(22)} {formatUsd(a.costUsd)}
              </Text>
            ))
          )}
        </Box>
      </Box>
      {view.budgetPaused ? (
        <Box marginTop={1}>
          <Text color={colors.danger} bold>
            Budget exceeded — new calls paused. Resume via config or restart.
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}
