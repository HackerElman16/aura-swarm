import React from 'react';
import { Box, Text } from 'ink';
import { themeColors } from '../theme.js';
import type { ThemeName } from '../../config/schema.js';

export interface Keybind {
  key: string;
  label: string;
}

export interface KeybindBarProps {
  binds: readonly Keybind[];
  theme?: ThemeName;
}

/** Bottom hint bar showing the active keyboard shortcuts. */
export function KeybindBar({ binds, theme = 'dark' }: KeybindBarProps): React.ReactElement {
  const colors = themeColors(theme);
  return (
    <Box>
      {binds.map((bind, idx) => (
        <Box key={bind.key + idx}>
          <Text color={colors.accent} bold>
            {' '}
            [{bind.key}]
          </Text>
          <Text color={colors.muted}>{bind.label} </Text>
        </Box>
      ))}
    </Box>
  );
}

export const GLOBAL_KEYBINDS: Keybind[] = [
  { key: 'Tab', label: 'next' },
  { key: '1-0', label: 'tab' },
  { key: 'r', label: 'refresh' },
  { key: '/', label: 'search' },
  { key: '?', label: 'help' },
  { key: 'q', label: 'quit' },
];
