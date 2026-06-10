import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import { useAura } from '../App.js';
import { AgentCard } from '../components/AgentCard.js';
import { themeColors } from '../theme.js';

/** Agents tab: grid of agent cards with a detail pane for the selection. */
export function AgentsTab(): React.ReactElement {
  const { theme, runtime } = useAura();
  const colors = themeColors(theme);
  const tracked = runtime.monitor.tracker.list();
  const [selected, setSelected] = useState(0);
  const counts = runtime.monitor.tracker.countByStatus();

  useInput((_input, key) => {
    if (key.downArrow || key.rightArrow) setSelected((s) => Math.min(tracked.length - 1, s + 1));
    if (key.upArrow || key.leftArrow) setSelected((s) => Math.max(0, s - 1));
  });

  const current = tracked[Math.min(selected, Math.max(0, tracked.length - 1))];

  return (
    <Box flexDirection="column">
      <Box>
        <Text color={colors.success}>● {counts.active} active </Text>
        <Text color={colors.warning}>○ {counts.idle} idle </Text>
        <Text color={colors.danger}>✗ {counts.error} error </Text>
        <Text color={colors.muted}>· {counts.terminated} terminated</Text>
      </Box>
      <Box flexWrap="wrap" marginTop={1}>
        {tracked.length === 0 ? (
          <Text color={colors.muted}>  (no agents reported)</Text>
        ) : (
          tracked.map((t, idx) => (
            <Box key={t.summary.id} marginRight={1} marginBottom={1}>
              <AgentCard agent={t.summary} theme={theme} selected={idx === selected} />
            </Box>
          ))
        )}
      </Box>
      {current !== undefined ? (
        <Box flexDirection="column" marginTop={1} borderStyle="round" borderColor={colors.muted} paddingX={1}>
          <Text color={colors.accent} bold>
            {current.summary.name} detail
          </Text>
          <Text color={colors.muted}>
            first seen {new Date(current.firstSeen).toLocaleTimeString()} · updates{' '}
            {current.seenCount} · task Δ {current.taskDelta}
          </Text>
          <Text color={colors.muted}>
            load history: {current.loadHistory.map((l) => Math.round(l * 9)).join('')}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}
