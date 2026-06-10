import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import { useAura } from '../App.js';
import { SeverityTag } from '../components/AlertBadge.js';
import { themeColors } from '../theme.js';
import { formatRelative } from '../../utils/format.js';

/** Alerts tab: scrollable anomaly list with resolve action. */
export function AlertsTab(): React.ReactElement {
  const { theme, runtime, view } = useAura();
  const colors = themeColors(theme);
  const [selected, setSelected] = useState(0);
  const alerts = view.alerts;

  useInput((input, key) => {
    if (key.downArrow) setSelected((s) => Math.min(alerts.length - 1, s + 1));
    if (key.upArrow) setSelected((s) => Math.max(0, s - 1));
    if (input === 'x') {
      const alert = alerts[selected];
      if (alert !== undefined) runtime.alerts.resolve(alert.id);
    }
  });

  return (
    <Box flexDirection="column">
      <Box>
        <Text color={colors.danger}>● {view.alertCounts.critical} critical </Text>
        <Text color={colors.warning}>▲ {view.alertCounts.warning} warning </Text>
        <Text color={colors.accent}>ℹ {view.alertCounts.info} info</Text>
        <Text color={colors.muted}> · [x] resolve selected</Text>
      </Box>
      <Box flexDirection="column" marginTop={1}>
        {alerts.length === 0 ? (
          <Text color={colors.success}>  ✓ no alerts — swarm nominal</Text>
        ) : (
          alerts.slice(0, 14).map((alert, idx) => (
            <Box key={alert.id} flexDirection="column">
              <Box>
                <Text color={idx === selected ? colors.accent : undefined} bold={idx === selected}>
                  {idx === selected ? '▶ ' : '  '}
                </Text>
                <SeverityTag severity={alert.severity} theme={theme} />
                <Text color={alert.resolved ? colors.muted : undefined}>
                  {' '}
                  {alert.resolved ? '(resolved) ' : ''}
                  {alert.title}
                </Text>
                <Text color={colors.muted}> · {formatRelative(new Date(alert.timestamp))}</Text>
              </Box>
              {idx === selected ? (
                <Text color={colors.muted}>      {alert.detail}</Text>
              ) : null}
            </Box>
          ))
        )}
      </Box>
    </Box>
  );
}
