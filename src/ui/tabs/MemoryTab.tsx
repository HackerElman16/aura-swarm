import React, { useState, useEffect } from 'react';
import { Box, Text } from 'ink';
import { useAura } from '../App.js';
import { MemorySearchBox } from '../components/MemorySearchBox.js';
import { themeColors } from '../theme.js';
import { formatBytes } from '../../utils/format.js';
import type { MemoryOverview } from '../../memory/MemoryInspector.js';
import type { MemorySearchResult } from '../../mcp/RufloToolRegistry.js';

export interface MemoryTabProps {
  autoFocusSearch?: boolean;
  onSearchDone?: () => void;
}

/** Memory tab: namespace overview + semantic search with a relatedness list. */
export function MemoryTab({ autoFocusSearch = false }: MemoryTabProps): React.ReactElement {
  const { theme, runtime, view } = useAura();
  const colors = themeColors(theme);
  const [query, setQuery] = useState('');
  const [overview, setOverview] = useState<MemoryOverview | null>(null);
  const [results, setResults] = useState<MemorySearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!view.connected) return;
    let cancelled = false;
    runtime.memory
      .overview()
      .then((o) => {
        if (!cancelled) setOverview(o);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [runtime, view.connected, view.tick]);

  const onSubmit = (value: string): void => {
    setError(null);
    runtime.memory
      .search(value)
      .then(setResults)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };

  const graph = results !== null ? runtime.memoryGraph.build(results) : null;
  const graphLines = graph !== null ? runtime.memoryGraph.toAscii(graph) : [];

  return (
    <Box flexDirection="column">
      <MemorySearchBox
        value={query}
        onChange={setQuery}
        onSubmit={onSubmit}
        theme={theme}
        focused={autoFocusSearch}
      />
      {error !== null ? <Text color={colors.danger}>error: {error}</Text> : null}
      <Box marginTop={1}>
        <Box flexDirection="column" width="40%">
          <Text color={colors.accent} bold>
            Namespaces
          </Text>
          {overview === null ? (
            <Text color={colors.muted}>  loading…</Text>
          ) : (
            <>
              <Text color={colors.muted}>
                {overview.totalKeys} keys · {formatBytes(overview.totalSizeBytes)}
              </Text>
              {overview.namespaces.slice(0, 10).map((ns) => (
                <Text key={ns.name} color={colors.muted}>
                  {ns.name.padEnd(18)} {ns.keyCount.toString().padStart(5)} keys
                </Text>
              ))}
            </>
          )}
        </Box>
        <Box flexDirection="column" width="60%">
          <Text color={colors.accent} bold>
            Search results
          </Text>
          {graphLines.length === 0 ? (
            <Text color={colors.muted}>  (submit a query to search)</Text>
          ) : (
            graphLines.map((line, i) => (
              <Text key={i} color={colors.muted}>
                {line}
              </Text>
            ))
          )}
        </Box>
      </Box>
    </Box>
  );
}
