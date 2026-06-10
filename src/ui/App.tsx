import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import type { AuraRuntime } from '../AuraRuntime.js';
import type { ThemeName } from '../config/schema.js';
import { themeColors } from './theme.js';
import { formatClock, formatUsd } from '../utils/format.js';
import { KeybindBar, GLOBAL_KEYBINDS, type Keybind } from './components/KeybindBar.js';
import { AlertBadge } from './components/AlertBadge.js';
import type { SwarmState } from '../swarm/SwarmMonitor.js';
import type { Alert, AlertSeverity } from '../stats/AlertManager.js';
import type { ToolCallItem } from './components/ToolCallList.js';
import type { InterceptedCallEnd } from '../mcp/ToolCallInterceptor.js';

import { DashboardTab } from './tabs/DashboardTab.js';
import { TopologyTab } from './tabs/TopologyTab.js';
import { AgentsTab } from './tabs/AgentsTab.js';
import { MemoryTab } from './tabs/MemoryTab.js';
import { RecorderTab } from './tabs/RecorderTab.js';
import { ReplayTab } from './tabs/ReplayTab.js';
import { CostTab } from './tabs/CostTab.js';
import { AlertsTab } from './tabs/AlertsTab.js';
import { AuditTab } from './tabs/AuditTab.js';
import { SettingsTab } from './tabs/SettingsTab.js';

export const TAB_NAMES = [
  'Dashboard',
  'Topology',
  'Agents',
  'Memory',
  'Recorder',
  'Replay',
  'Cost',
  'Alerts',
  'Audit',
  'Settings',
] as const;
export type TabName = (typeof TAB_NAMES)[number];

export interface AuraView {
  swarm: SwarmState;
  connected: boolean;
  callsPerSec: number;
  avgLatencyMs: number;
  errorRate: number;
  recentCalls: ToolCallItem[];
  costSeries: number[];
  totalCostUsd: number;
  budgetUsed: number;
  budgetMax: number;
  budgetPaused: boolean;
  alerts: Alert[];
  alertCounts: Record<AlertSeverity, number>;
  recording: boolean;
  sessionId: string | null;
  tick: number;
}

export interface AuraContextValue {
  runtime: AuraRuntime;
  view: AuraView;
  theme: ThemeName;
  refresh: () => void;
}

const AuraContext = createContext<AuraContextValue | null>(null);

export function useAura(): AuraContextValue {
  const ctx = useContext(AuraContext);
  if (ctx === null) throw new Error('useAura must be used within <App>');
  return ctx;
}

export interface AppProps {
  runtime: AuraRuntime;
  initialTab?: TabName;
}

function useAuraView(runtime: AuraRuntime): { view: AuraView; refresh: () => void } {
  const [tick, setTick] = useState(0);
  const [recentCalls, setRecentCalls] = useState<ToolCallItem[]>([]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    const onTick = (): void => setTick((t) => t + 1);
    runtime.monitor.on('tick', onTick);

    const onCall = (event: InterceptedCallEnd): void => {
      const priced = runtime.costTracker.price(event.toolName, event.args, event.result);
      setRecentCalls((prev) =>
        [
          {
            timestamp: event.endedAt,
            toolName: event.toolName,
            agentName: event.agentName,
            latencyMs: event.latencyMs,
            costUsd: priced.costUsd,
            isError: event.isError,
          },
          ...prev,
        ].slice(0, 50),
      );
    };
    runtime.client.interceptor.on('call_end', onCall);

    const interval = setInterval(() => setTick((t) => t + 1), 1000);
    return () => {
      runtime.monitor.off('tick', onTick);
      runtime.client.interceptor.off('call_end', onCall);
      clearInterval(interval);
    };
  }, [runtime]);

  const metrics = runtime.client.getMetrics();
  const budgetStatus = runtime.budget.getStatus();
  const costSummary = runtime.costTracker.getSummary();

  const view: AuraView = {
    swarm: runtime.monitor.getState(),
    connected: metrics.connected,
    callsPerSec: metrics.callsPerSec,
    avgLatencyMs: metrics.avgLatencyMs,
    errorRate: metrics.errorRate,
    recentCalls,
    costSeries: runtime.costTracker.costSeries(),
    totalCostUsd: costSummary.totalUsd,
    budgetUsed: budgetStatus.usedUsd,
    budgetMax: budgetStatus.maxUsd,
    budgetPaused: budgetStatus.paused,
    alerts: runtime.alerts.list(),
    alertCounts: runtime.alerts.counts(),
    recording: runtime.recorder.isRecording(),
    sessionId: runtime.recorder.getSessionId(),
    tick,
  };

  return { view, refresh };
}

export function App({ runtime, initialTab = 'Dashboard' }: AppProps): React.ReactElement {
  const { exit } = useApp();
  const [tabIndex, setTabIndex] = useState(Math.max(0, TAB_NAMES.indexOf(initialTab)));
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [searchMode, setSearchMode] = useState(false);
  const theme = runtime.config.ui.theme;
  const colors = themeColors(theme);
  const { view, refresh } = useAuraView(runtime);

  const activeTab = TAB_NAMES[tabIndex] ?? 'Dashboard';

  useInput((input, key) => {
    if (searchMode) {
      if (key.escape) setSearchMode(false);
      return;
    }
    if (confirmQuit) {
      if (input === 'y' || input === 'Y') {
        void runtime.shutdown().finally(() => exit());
      } else {
        setConfirmQuit(false);
      }
      return;
    }
    if (showHelp) {
      setShowHelp(false);
      return;
    }

    if (input === 'q') {
      setConfirmQuit(true);
      return;
    }
    if (input === '?') {
      setShowHelp(true);
      return;
    }
    if (input === 'r') {
      refresh();
      return;
    }
    if (input === '/') {
      setTabIndex(TAB_NAMES.indexOf('Memory'));
      setSearchMode(true);
      return;
    }
    if (key.tab && key.shift) {
      setTabIndex((i) => (i - 1 + TAB_NAMES.length) % TAB_NAMES.length);
      return;
    }
    if (key.tab) {
      setTabIndex((i) => (i + 1) % TAB_NAMES.length);
      return;
    }
    const digit = parseInt(input, 10);
    if (!Number.isNaN(digit)) {
      const idx = digit === 0 ? 9 : digit - 1;
      if (idx >= 0 && idx < TAB_NAMES.length) setTabIndex(idx);
    }
  });

  const ctx: AuraContextValue = { runtime, view, theme, refresh };

  return (
    <AuraContext.Provider value={ctx}>
      <Box flexDirection="column" width="100%">
        <Header activeTab={activeTab} view={view} theme={theme} />
        <TabStrip tabIndex={tabIndex} theme={theme} />
        <Box flexDirection="column" paddingX={1} minHeight={16}>
          {confirmQuit ? (
            <Text color={colors.warning}>Quit AURA? Press [y] to confirm, any key to cancel.</Text>
          ) : showHelp ? (
            <HelpOverlay theme={theme} />
          ) : (
            <TabBody tab={activeTab} searchMode={searchMode} onSearchDone={() => setSearchMode(false)} />
          )}
        </Box>
        <Box borderStyle="single" borderColor={colors.muted} paddingX={1}>
          <KeybindBar binds={keybindsForTab(activeTab)} theme={theme} />
        </Box>
      </Box>
    </AuraContext.Provider>
  );
}

function TabBody({
  tab,
  searchMode,
  onSearchDone,
}: {
  tab: TabName;
  searchMode: boolean;
  onSearchDone: () => void;
}): React.ReactElement {
  switch (tab) {
    case 'Dashboard':
      return <DashboardTab />;
    case 'Topology':
      return <TopologyTab />;
    case 'Agents':
      return <AgentsTab />;
    case 'Memory':
      return <MemoryTab autoFocusSearch={searchMode} onSearchDone={onSearchDone} />;
    case 'Recorder':
      return <RecorderTab />;
    case 'Replay':
      return <ReplayTab />;
    case 'Cost':
      return <CostTab />;
    case 'Alerts':
      return <AlertsTab />;
    case 'Audit':
      return <AuditTab />;
    case 'Settings':
      return <SettingsTab />;
  }
}

function Header({
  activeTab,
  view,
  theme,
}: {
  activeTab: TabName;
  view: AuraView;
  theme: ThemeName;
}): React.ReactElement {
  const colors = themeColors(theme);
  const conn = view.connected ? (
    <Text color={colors.success}>● connected</Text>
  ) : (
    <Text color={colors.danger}>○ disconnected</Text>
  );
  return (
    <Box justifyContent="space-between" paddingX={1}>
      <Box>
        <Text color={colors.accent} bold>
          AURA
        </Text>
        <Text color={colors.muted}> · {activeTab}</Text>
        {view.recording ? <Text color={colors.danger}> ● REC</Text> : null}
      </Box>
      <Box>
        {conn}
        <Text color={colors.muted}> · </Text>
        <AlertBadge counts={view.alertCounts} theme={theme} />
        <Text color={colors.muted}> · {formatUsd(view.budgetUsed)}</Text>
        <Text color={colors.muted}> · {formatClock(new Date())}</Text>
      </Box>
    </Box>
  );
}

function TabStrip({ tabIndex, theme }: { tabIndex: number; theme: ThemeName }): React.ReactElement {
  const colors = themeColors(theme);
  return (
    <Box paddingX={1} flexWrap="wrap">
      {TAB_NAMES.map((name, idx) => {
        const num = idx === 9 ? '0' : `${idx + 1}`;
        const active = idx === tabIndex;
        return (
          <Box key={name} marginRight={1}>
            <Text color={active ? colors.accent : colors.muted} bold={active} inverse={active}>
              {' '}
              {num}:{name}{' '}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}

function HelpOverlay({ theme }: { theme: ThemeName }): React.ReactElement {
  const colors = themeColors(theme);
  const rows: Array<[string, string]> = [
    ['1-9, 0', 'jump directly to a tab'],
    ['Tab / Shift+Tab', 'next / previous tab'],
    ['r', 'force refresh'],
    ['/', 'global memory search'],
    ['Space', 'play/pause (Replay)'],
    ['s / k', 'spawn / kill agent (Topology)'],
    ['e', 'export session (Replay/Audit)'],
    ['?', 'toggle this help'],
    ['q', 'quit'],
  ];
  return (
    <Box flexDirection="column">
      <Text color={colors.accent} bold>
        Keyboard shortcuts
      </Text>
      {rows.map(([k, label]) => (
        <Box key={k}>
          <Box width={20}>
            <Text color={colors.warning}>{k}</Text>
          </Box>
          <Text color={colors.muted}>{label}</Text>
        </Box>
      ))}
      <Text color={colors.muted}>Press any key to close.</Text>
    </Box>
  );
}

function keybindsForTab(tab: TabName): Keybind[] {
  switch (tab) {
    case 'Topology':
      return [{ key: 't', label: 'view' }, { key: '↑↓', label: 'select' }, ...GLOBAL_KEYBINDS];
    case 'Replay':
      return [{ key: 'Space', label: 'play' }, { key: '←→', label: 'step' }, ...GLOBAL_KEYBINDS];
    case 'Memory':
      return [{ key: 'Enter', label: 'search' }, ...GLOBAL_KEYBINDS];
    case 'Alerts':
      return [{ key: '↑↓', label: 'select' }, { key: 'x', label: 'resolve' }, ...GLOBAL_KEYBINDS];
    default:
      return GLOBAL_KEYBINDS;
  }
}
