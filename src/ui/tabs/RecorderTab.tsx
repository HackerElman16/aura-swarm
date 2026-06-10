import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import { useAura } from '../App.js';
import { ToolCallList } from '../components/ToolCallList.js';
import { themeColors } from '../theme.js';
import { formatInt, formatUsd, formatRelative } from '../../utils/format.js';

/** Recorder tab: start/stop recording and watch records accumulate. */
export function RecorderTab(): React.ReactElement {
  const { theme, runtime, view } = useAura();
  const colors = themeColors(theme);
  const [message, setMessage] = useState<string | null>(null);

  useInput((input) => {
    if (input === 's') {
      if (runtime.recorder.isRecording()) {
        runtime.recorder.stop();
        setMessage('recording stopped');
      } else {
        const id = runtime.startRecording(`session-${new Date().toISOString()}`);
        setMessage(`recording started (${id.slice(0, 8)}…)`);
      }
    }
  });

  const session =
    view.sessionId !== null ? runtime.store.getSession(view.sessionId) : null;

  return (
    <Box flexDirection="column">
      <Box>
        <Text color={colors.muted}>status: </Text>
        {view.recording ? (
          <Text color={colors.danger} bold>
            ● RECORDING
          </Text>
        ) : (
          <Text color={colors.muted}>idle</Text>
        )}
        <Text color={colors.muted}> · [s] {view.recording ? 'stop' : 'start'}</Text>
      </Box>
      {session !== null ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={colors.accent} bold>
            {session.name}
          </Text>
          <Text color={colors.muted}>
            calls {formatInt(session.totalCalls)} · spend {formatUsd(session.totalCostUsd)} · started{' '}
            {formatRelative(new Date(session.startedAt))}
          </Text>
          <Text color={colors.muted}>
            topology {session.topology ?? '—'} · agents {session.agentCount}
          </Text>
        </Box>
      ) : (
        <Text color={colors.muted}>  (no active recording session)</Text>
      )}
      {message !== null ? (
        <Text color={colors.success}>{message}</Text>
      ) : null}
      <Box flexDirection="column" marginTop={1}>
        <Text color={colors.accent} bold>
          Recent records
        </Text>
        <ToolCallList calls={view.recentCalls} theme={theme} maxRows={10} />
      </Box>
    </Box>
  );
}
