import React from 'react';
import { Box, Text } from 'ink';
import { formatLatency, formatUsd, formatClock, fitWidth } from '../../utils/format.js';
import { themeColors } from '../theme.js';
import type { ThemeName } from '../../config/schema.js';

export interface ToolCallItem {
  timestamp: number;
  toolName: string;
  agentName: string;
  latencyMs: number;
  costUsd: number;
  isError: boolean;
}

export interface ToolCallListProps {
  calls: readonly ToolCallItem[];
  theme?: ThemeName;
  maxRows?: number;
  selectedIndex?: number;
}

/** A scrolling table of recent tool calls. */
export function ToolCallList({
  calls,
  theme = 'dark',
  maxRows = 12,
  selectedIndex,
}: ToolCallListProps): React.ReactElement {
  const colors = themeColors(theme);
  const rows = calls.slice(0, maxRows);

  return (
    <Box flexDirection="column">
      <Box>
        <Text color={colors.muted} bold>
          {fitWidth('time', 9)} {fitWidth('tool', 22)} {fitWidth('agent', 16)}{' '}
          {fitWidth('lat', 8)} {fitWidth('cost', 9)}
        </Text>
      </Box>
      {rows.length === 0 ? (
        <Text color={colors.muted}>  (no calls yet)</Text>
      ) : (
        rows.map((call, idx) => {
          const isSel = idx === selectedIndex;
          const color = call.isError ? colors.danger : isSel ? colors.accent : undefined;
          return (
            <Box key={`${call.timestamp}-${idx}`}>
              <Text color={color} bold={isSel}>
                {isSel ? '▶' : ' '}
                {fitWidth(formatClock(new Date(call.timestamp)), 8)}{' '}
                {fitWidth(call.toolName, 22)} {fitWidth(call.agentName, 16)}{' '}
                {fitWidth(formatLatency(call.latencyMs), 8)}{' '}
                {fitWidth(formatUsd(call.costUsd), 9)}
                {call.isError ? ' ✗' : ''}
              </Text>
            </Box>
          );
        })
      )}
    </Box>
  );
}
