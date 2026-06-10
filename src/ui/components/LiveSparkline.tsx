import React from 'react';
import { Box, Text } from 'ink';
import { sparkline } from '../../utils/asciiGraph.js';
import { themeColors } from '../theme.js';
import type { ThemeName } from '../../config/schema.js';

export interface LiveSparklineProps {
  label?: string;
  values: readonly number[];
  width?: number;
  theme?: ThemeName;
  suffix?: string;
}

/** A compact label + unicode sparkline + last-value readout. */
export function LiveSparkline({
  label,
  values,
  width = 24,
  theme = 'dark',
  suffix = '',
}: LiveSparklineProps): React.ReactElement {
  const colors = themeColors(theme);
  const spark = sparkline(values, width);
  const last = values.length > 0 ? values[values.length - 1] : 0;

  return (
    <Box>
      {label !== undefined ? (
        <Box width={12}>
          <Text color={colors.muted}>{label.slice(0, 12)}</Text>
        </Box>
      ) : null}
      <Text color={colors.accent}>{spark}</Text>
      <Text color={colors.muted}>
        {' '}
        {typeof last === 'number' ? formatValue(last) : '0'}
        {suffix}
      </Text>
    </Box>
  );
}

function formatValue(v: number): string {
  if (Math.abs(v) >= 1000) return v.toFixed(0);
  if (Math.abs(v) >= 1) return v.toFixed(1);
  return v.toFixed(3);
}
