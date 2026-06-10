import React from 'react';
import { Box, Text } from 'ink';
import { themeColors } from '../theme.js';
import type { ThemeName } from '../../config/schema.js';
import type { AlertSeverity } from '../../stats/AlertManager.js';

export interface AlertBadgeProps {
  counts: Record<AlertSeverity, number>;
  theme?: ThemeName;
}

/** A compact severity-count badge cluster for the header. */
export function AlertBadge({ counts, theme = 'dark' }: AlertBadgeProps): React.ReactElement {
  const colors = themeColors(theme);
  const total = counts.info + counts.warning + counts.critical;
  if (total === 0) {
    return <Text color={colors.success}>✓ no alerts</Text>;
  }
  return (
    <Box>
      {counts.critical > 0 ? (
        <Text color={colors.danger} bold>
          ●{counts.critical}{' '}
        </Text>
      ) : null}
      {counts.warning > 0 ? (
        <Text color={colors.warning} bold>
          ▲{counts.warning}{' '}
        </Text>
      ) : null}
      {counts.info > 0 ? <Text color={colors.accent}>ℹ{counts.info}</Text> : null}
    </Box>
  );
}

export interface SeverityTagProps {
  severity: AlertSeverity;
  theme?: ThemeName;
}

export function SeverityTag({ severity, theme = 'dark' }: SeverityTagProps): React.ReactElement {
  const colors = themeColors(theme);
  const map: Record<AlertSeverity, { label: string; color: string }> = {
    critical: { label: 'CRIT', color: colors.danger },
    warning: { label: 'WARN', color: colors.warning },
    info: { label: 'INFO', color: colors.accent },
  };
  const { label, color } = map[severity];
  return (
    <Text color={color} bold>
      [{label}]
    </Text>
  );
}
