import React from 'react';
import { Box, Text } from 'ink';
import { useAura } from '../App.js';
import { themeColors } from '../theme.js';
import { ConfigLoader } from '../../config/ConfigLoader.js';
import { formatBytes } from '../../utils/format.js';

/** Settings tab: read-only view of the effective configuration + runtime info. */
export function SettingsTab(): React.ReactElement {
  const { theme, runtime, view } = useAura();
  const colors = themeColors(theme);
  const lines = ConfigLoader.describe(runtime.config);

  return (
    <Box flexDirection="column">
      <Box>
        <Box flexDirection="column" width="55%">
          <Text color={colors.accent} bold>
            Configuration
          </Text>
          {lines.map((line) => {
            const [key, val] = line.split(' = ');
            return (
              <Box key={line}>
                <Box width={28}>
                  <Text color={colors.muted}>{key}</Text>
                </Box>
                <Text color={colors.accent}>{val}</Text>
              </Box>
            );
          })}
        </Box>
        <Box flexDirection="column" width="45%">
          <Text color={colors.accent} bold>
            Runtime
          </Text>
          <Text color={colors.muted}>connected: {view.connected ? 'yes' : 'no'}</Text>
          <Text color={colors.muted}>read-only: {runtime.readOnly ? 'yes' : 'no'}</Text>
          <Text color={colors.muted}>recording: {view.recording ? 'yes' : 'no'}</Text>
          <Text color={colors.muted}>db: {runtime.db.getPath()}</Text>
          <Text color={colors.muted}>db size: {formatBytes(runtime.db.sizeBytes())}</Text>
          <Text color={colors.muted}>queue depth: {runtime.client.getQueueDepth()}</Text>
          <Box marginTop={1}>
            <Text color={colors.muted}>
              Edit ~/.aura/config.toml and restart to apply changes.
            </Text>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
