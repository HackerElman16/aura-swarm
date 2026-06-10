import React, { useState, useEffect } from 'react';
import { Box, Text, useInput } from 'ink';
import { useAura } from '../App.js';
import { ReplayControls } from '../components/ReplayControls.js';
import { themeColors } from '../theme.js';
import { formatLatency, formatUsd, fitWidth, formatRelative } from '../../utils/format.js';
import type { ReplayProgress } from '../../recorder/SessionReplay.js';
import type { SessionRow, ToolCallRow } from '../../storage/SessionStore.js';
import type { PlaybackSpeed } from '../../recorder/SessionReplay.js';

/** Replay tab: session picker, timeline scrubber, current-call detail. */
export function ReplayTab(): React.ReactElement {
  const { theme, runtime } = useAura();
  const colors = themeColors(theme);
  const [sessions] = useState<SessionRow[]>(() => runtime.store.listSessions(50));
  const [selectedSession, setSelectedSession] = useState(0);
  const [progress, setProgress] = useState<ReplayProgress>(() => runtime.replay.getProgress());
  const [current, setCurrent] = useState<ToolCallRow | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const replay = runtime.replay;
    const onProgress = (p: ReplayProgress): void => setProgress(p);
    const onCall = (row: ToolCallRow): void => setCurrent(row);
    replay.on('progress', onProgress);
    replay.on('call', onCall);
    return () => {
      replay.off('progress', onProgress);
      replay.off('call', onCall);
    };
  }, [runtime]);

  useInput((input, key) => {
    if (key.upArrow) setSelectedSession((s) => Math.max(0, s - 1));
    if (key.downArrow) setSelectedSession((s) => Math.min(sessions.length - 1, s + 1));
    if (key.return) {
      const session = sessions[selectedSession];
      if (session !== undefined) {
        runtime.replay.load(session.id);
        setLoaded(true);
        setMessage(`loaded ${session.name}`);
      }
    }
    if (!loaded) return;
    if (input === ' ') runtime.replay.toggle();
    if (key.rightArrow) runtime.replay.step();
    if (key.leftArrow) runtime.replay.seekFraction(Math.max(0, progress.current / Math.max(1, progress.total) - 0.05));
    if (input === '1') runtime.replay.setSpeed(1);
    if (input === '2') runtime.replay.setSpeed(2 as PlaybackSpeed);
    if (input === '4') runtime.replay.setSpeed(4 as PlaybackSpeed);
    if (input === 'e') {
      const session = runtime.replay.getSession();
      if (session !== null) {
        const result = runtime.exporter.export(session.id, 'json');
        setMessage(`exported ${result.records} records → ${result.path}`);
      }
    }
  });

  return (
    <Box flexDirection="column">
      <Box>
        <Box flexDirection="column" width="30%">
          <Text color={colors.accent} bold>
            Sessions
          </Text>
          {sessions.length === 0 ? (
            <Text color={colors.muted}>  (none recorded)</Text>
          ) : (
            sessions.slice(0, 10).map((s, idx) => (
              <Text key={s.id} color={idx === selectedSession ? colors.accent : colors.muted} bold={idx === selectedSession}>
                {idx === selectedSession ? '▶ ' : '  '}
                {fitWidth(s.name.replace(/^session-/, ''), 20)} {s.totalCalls}
              </Text>
            ))
          )}
        </Box>
        <Box flexDirection="column" width="40%">
          <Text color={colors.accent} bold>
            Timeline
          </Text>
          <Timeline progress={progress} calls={runtime.replay.getCalls()} theme={theme} />
        </Box>
        <Box flexDirection="column" width="30%">
          <Text color={colors.accent} bold>
            Tool detail
          </Text>
          {current === null ? (
            <Text color={colors.muted}>  (no call)</Text>
          ) : (
            <>
              <Text color={colors.muted}>tool: {current.toolName}</Text>
              <Text color={colors.muted}>agent: {current.agentName}</Text>
              <Text color={colors.muted}>latency: {formatLatency(current.latencyMs)}</Text>
              <Text color={colors.muted}>cost: {formatUsd(current.costUsd)}</Text>
              <Text color={colors.muted}>at: {formatRelative(new Date(current.timestamp))}</Text>
              {current.isError ? <Text color={colors.danger}>error: {current.errorMessage}</Text> : null}
            </>
          )}
        </Box>
      </Box>
      <Box marginTop={1}>
        <ReplayControls progress={progress} theme={theme} width={40} />
      </Box>
      {message !== null ? <Text color={colors.success}>{message}</Text> : null}
      {!loaded ? <Text color={colors.muted}>Select a session and press [Enter] to load.</Text> : null}
    </Box>
  );
}

function Timeline({
  progress,
  calls,
  theme,
}: {
  progress: ReplayProgress;
  calls: readonly ToolCallRow[];
  theme: ReturnType<typeof useAura>['theme'];
}): React.ReactElement {
  const colors = themeColors(theme);
  const width = 36;
  const total = calls.length;
  if (total === 0) return <Text color={colors.muted}>  (empty)</Text>;
  const symbols: string[] = [];
  for (let i = 0; i < width; i++) {
    const idx = Math.floor((i / width) * total);
    const call = calls[idx];
    if (call === undefined) {
      symbols.push('─');
    } else if (call.isError) {
      symbols.push('✗');
    } else if (call.costUsd > 0.01) {
      symbols.push('$');
    } else {
      symbols.push('◆');
    }
  }
  const cursor = Math.min(width - 1, Math.floor((progress.current / Math.max(1, total)) * width));
  symbols[cursor] = '▮';
  return <Text color={colors.accent}>{symbols.join('')}</Text>;
}
