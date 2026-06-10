import React from 'react';
import { Box, Text } from 'ink';
import TextInput from 'ink-text-input';
import { themeColors } from '../theme.js';
import type { ThemeName } from '../../config/schema.js';

export interface MemorySearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  theme?: ThemeName;
  focused?: boolean;
  placeholder?: string;
}

/** A labelled text input for semantic memory search. */
export function MemorySearchBox({
  value,
  onChange,
  onSubmit,
  theme = 'dark',
  focused = true,
  placeholder = 'search memory…',
}: MemorySearchBoxProps): React.ReactElement {
  const colors = themeColors(theme);
  return (
    <Box borderStyle="round" borderColor={focused ? colors.accent : colors.muted} paddingX={1}>
      <Text color={colors.accent}>🔍 </Text>
      <TextInput
        value={value}
        onChange={onChange}
        onSubmit={onSubmit}
        focus={focused}
        placeholder={placeholder}
      />
    </Box>
  );
}
