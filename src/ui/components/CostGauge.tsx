import React from 'react';
import { Box, Text } from 'ink';
import { bar } from '../../utils/asciiGraph.js';
import { formatUsd, formatPercent } from '../../utils/format.js';
import { themeColors } from '../theme.js';
import type { ThemeName } from '../../config/schema.js';

export interface CostGaugeProps {
  usedUsd: number;
  maxUsd: number;
  theme?: ThemeName;
  width?: number;
  scopeLabel?: string;
  paused?: boolean;
}

/** A budget gauge: used / max with a coloured fill and a state label. */
export function CostGauge({
  usedUsd,
  maxUsd,
  theme = 'dark',
  width = 30,
  scopeLabel = 'budget',
  paused = false,
}: CostGaugeProps): React.ReactElement {
  const colors = themeColors(theme);
  const ratio = maxUsd <= 0 ? 0 : Math.min(1, usedUsd / maxUsd);
  const color = ratio >= 1 ? colors.danger : ratio >= 0.8 ? colors.warning : colors.success;
  const state = paused ? 'PAUSED' : ratio >= 1 ? 'EXCEEDED' : ratio >= 0.8 ? 'WARNING' : 'OK';

  return (
    <Box flexDirection="column">
      <Box justifyContent="space-between">
        <Text color={colors.muted}>{scopeLabel}</Text>
        <Text color={color} bold>
          {state}
        </Text>
      </Box>
      <Box>
        <Text color={color}>{bar(ratio, width)}</Text>
        <Text> </Text>
        <Text color={color}>{formatPercent(ratio)}</Text>
      </Box>
      <Box justifyContent="space-between">
        <Text color={colors.muted}>{formatUsd(usedUsd)} used</Text>
        <Text color={colors.muted}>of {formatUsd(maxUsd)}</Text>
      </Box>
    </Box>
  );
}
