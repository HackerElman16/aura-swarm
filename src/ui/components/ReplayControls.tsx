import React from 'react';
import { Box, Text } from 'ink';
import { bar } from '../../utils/asciiGraph.js';
import { formatElapsed } from '../../utils/format.js';
import { themeColors } from '../theme.js';
import type { ThemeName } from '../../config/schema.js';
import type { ReplayProgress } from '../../recorder/SessionReplay.js';

export interface ReplayControlsProps {
  progress: ReplayProgress;
  theme?: ThemeName;
  width?: number;
}

/** Transport bar for the Replay tab: play state, scrubber, speed. */
export function ReplayControls({
  progress,
  theme = 'dark',
  width = 40,
}: ReplayControlsProps): React.ReactElement {
  const colors = themeColors(theme);
  const ratio = progress.total <= 1 ? 0 : progress.current / progress.total;
  const icon = progress.playing ? '▶' : '⏸';

  return (
    <Box flexDirection="column">
      <Box>
        <Text color={colors.accent} bold>
          {icon}{' '}
        </Text>
        <Text color={colors.muted}>{bar(ratio, width, '━', '─')}</Text>
        <Text color={colors.muted}>
          {' '}
          {progress.current}/{progress.total}
        </Text>
      </Box>
      <Box justifyContent="space-between" width={width + 10}>
        <Text color={colors.muted}>
          {formatElapsed(progress.elapsed)} / {formatElapsed(progress.durationMs)}
        </Text>
        <Text color={colors.accent}>{progress.speed}×</Text>
      </Box>
      <Text color={colors.muted}>
        [Space] play/pause  [←][→] step  [1][2][4] speed  [e] export
      </Text>
    </Box>
  );
}
