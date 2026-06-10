import React, { useState, useEffect } from 'react';
import { Box, Text, useInput } from 'ink';
import { useAura } from '../App.js';
import { AuditEntry } from '../components/AuditEntry.js';
import { themeColors } from '../theme.js';
import { AuditLogger, type AuditVerification } from '../../recorder/AuditLogger.js';
import type { SessionRow, ToolCallRow } from '../../storage/SessionStore.js';

/** Audit tab: tamper-evident chain view with integrity verification. */
export function AuditTab(): React.ReactElement {
  const { theme, runtime, view } = useAura();
  const colors = themeColors(theme);
  const [sessions] = useState<SessionRow[]>(() => runtime.store.listSessions(50));
  const [sessionIdx, setSessionIdx] = useState(0);
  const [calls, setCalls] = useState<ToolCallRow[]>([]);
  const [selected, setSelected] = useState(0);
  const [verification, setVerification] = useState<AuditVerification | null>(null);
  const [showHash, setShowHash] = useState(false);

  const activeSession =
    view.sessionId !== null
      ? runtime.store.getSession(view.sessionId)
      : sessions[sessionIdx] ?? null;

  useEffect(() => {
    if (activeSession === null) return;
    const rows = runtime.store.getToolCalls(activeSession.id, 200);
    setCalls(rows.slice(-30));
  }, [runtime, activeSession, view.tick]);

  useInput((input, key) => {
    if (key.downArrow) setSelected((s) => Math.min(calls.length - 1, s + 1));
    if (key.upArrow) setSelected((s) => Math.max(0, s - 1));
    if (input === 'h') setShowHash((v) => !v);
    if (input === '[') setSessionIdx((i) => Math.max(0, i - 1));
    if (input === ']') setSessionIdx((i) => Math.min(sessions.length - 1, i + 1));
    if (input === 'v' && activeSession !== null) {
      const result = AuditLogger.verifyIntegrity(runtime.store, activeSession.id);
      setVerification(result);
    }
  });

  return (
    <Box flexDirection="column">
      <Box>
        <Text color={colors.muted}>session: </Text>
        <Text color={colors.accent}>{activeSession?.name ?? '—'}</Text>
        <Text color={colors.muted}> · [v] verify [h] hashes [ [ ] switch session</Text>
      </Box>
      {verification !== null ? (
        <Box>
          <Text color={verification.valid ? colors.success : colors.danger} bold>
            {verification.valid ? '✓ chain intact' : '✗ TAMPERING DETECTED'}
          </Text>
          <Text color={colors.muted}>
            {' '}
            ({verification.total} records, {verification.badSignatures} bad sigs
            {verification.brokenAtIndex !== null ? `, broken @${verification.brokenAtIndex}` : ''})
          </Text>
        </Box>
      ) : null}
      <Box flexDirection="column" marginTop={1}>
        {calls.length === 0 ? (
          <Text color={colors.muted}>  (no recorded calls)</Text>
        ) : (
          calls.map((row, idx) => (
            <AuditEntry
              key={row.id}
              row={row}
              theme={theme}
              selected={idx === selected}
              showHash={showHash}
            />
          ))
        )}
      </Box>
    </Box>
  );
}
