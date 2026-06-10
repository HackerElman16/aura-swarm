import React from 'react';
import { Box, Text } from 'ink';
import { formatClock, formatLatency, formatUsd, fitWidth } from '../../utils/format.js';
import { themeColors } from '../theme.js';
import type { ThemeName } from '../../config/schema.js';
import type { ToolCallRow } from '../../storage/SessionStore.js';

export interface AuditEntryProps {
  row: ToolCallRow;
  theme?: ThemeName;
  selected?: boolean;
  showHash?: boolean;
}

/** One row in the tamper-evident audit log view. */
export function AuditEntry({
  row,
  theme = 'dark',
  selected = false,
  showHash = false,
}: AuditEntryProps): React.ReactElement {
  const colors = themeColors(theme);
  const color = row.isError ? colors.danger : selected ? colors.accent : undefined;
  const sigShort = row.signature.slice(0, 8);
  const hashShort = row.prevHash.slice(0, 8);

  return (
    <Box flexDirection="column">
      <Box>
        <Text color={color} bold={selected}>
          {selected ? '▶' : ' '}
          {fitWidth(formatClock(new Date(row.timestamp)), 8)}{' '}
          {fitWidth(row.toolName, 22)} {fitWidth(row.agentName, 14)}{' '}
          {fitWidth(formatLatency(row.latencyMs), 8)} {fitWidth(formatUsd(row.costUsd), 9)}
          {row.isError ? ' ✗' : ''}
        </Text>
      </Box>
      {showHash ? (
        <Box>
          <Text color={colors.muted}>
            {'          '}sig:{sigShort}… prev:{hashShort}…
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}
