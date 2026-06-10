import React from 'react';
import { Box, Text } from 'ink';
import { bar } from '../../utils/asciiGraph.js';
import { formatPercent } from '../../utils/format.js';
import { themeColors } from '../theme.js';
import type { ThemeName } from '../../config/schema.js';

export interface MetricBarProps {
  label: string;
  ratio: number;
  width?: number;
  theme?: ThemeName;
  rightText?: string;
  labelWidth?: number;
}

/** A labelled horizontal gauge: "label ████░░░░ 62%". */
export function MetricBar({
  label,
  ratio,
  width = 20,
  theme = 'dark',
  rightText,
  labelWidth = 12,
}: MetricBarProps): React.ReactElement {
  const colors = themeColors(theme);
  const clamped = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
  const color = clamped > 0.85 ? colors.danger : clamped > 0.6 ? colors.warning : colors.success;
  const right = rightText ?? formatPercent(clamped);

  return (
    <Box>
      <Box width={labelWidth}>
        <Text color={colors.muted}>{label.slice(0, labelWidth)}</Text>
      </Box>
      <Text color={color}>{bar(clamped, width)}</Text>
      <Text> </Text>
      <Text color={color}>{right}</Text>
    </Box>
  );
}
