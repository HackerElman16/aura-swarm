import React from 'react';
import { Box, Text } from 'ink';
import type { TopologyBuilder } from '../../swarm/TopologyBuilder.js';
import type { ThemeName } from '../../config/schema.js';

export interface TopologyGraphProps {
  builder: TopologyBuilder;
  width?: number;
  selectedId?: string;
  theme?: ThemeName;
}

/**
 * Renders the coloured ASCII topology tree. TopologyBuilder already paints
 * with chalk, so we emit the pre-coloured lines verbatim inside Ink <Text>.
 */
export function TopologyGraph({
  builder,
  width = 80,
  selectedId,
}: TopologyGraphProps): React.ReactElement {
  const rendered = builder.toColoredAscii(width, selectedId);
  const lines = rendered.split('\n');
  return (
    <Box flexDirection="column">
      {lines.map((line, idx) => (
        <Text key={idx}>{line}</Text>
      ))}
    </Box>
  );
}
