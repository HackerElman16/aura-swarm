import { z } from 'zod';

/**
 * Zod schema for ~/.aura/config.toml. Every field has a default so a
 * missing or partial config file always yields a complete AuraConfig.
 */

export const RufloConfigSchema = z.object({
  command: z.string().min(1).default('npx'),
  args: z.array(z.string()).default(['ruflo@latest', 'mcp', 'start']),
  connect_timeout_ms: z.number().int().positive().default(10_000),
  reconnect_attempts: z.number().int().min(0).max(20).default(5),
});

export const ThemeNameSchema = z.enum(['dark', 'light', 'catppuccin', 'nord']);

export const UiConfigSchema = z.object({
  refresh_interval_ms: z.number().int().min(250).default(2000),
  theme: ThemeNameSchema.default('dark'),
  compact_mode: z.boolean().default(false),
});

export const BudgetScopeSchema = z.enum(['session', 'day', 'total']);
export const BudgetActionSchema = z.enum(['warn', 'pause', 'shutdown']);

export const BudgetConfigSchema = z.object({
  max_usd: z.number().nonnegative().default(10.0),
  warn_at: z.number().min(0).max(1).default(0.8),
  scope: BudgetScopeSchema.default('day'),
  on_exceed: BudgetActionSchema.default('warn'),
});

export const StatsConfigSchema = z.object({
  baseline_samples: z.number().int().min(5).default(50),
  z_score_warning: z.number().positive().default(2.5),
  z_score_critical: z.number().positive().default(3.5),
  window_size: z.number().int().min(10).default(100),
});

export const RecorderConfigSchema = z.object({
  auto_record: z.boolean().default(true),
  max_db_size_mb: z.number().int().positive().default(500),
  export_dir: z.string().default('~/.aura/exports'),
});

export const LogLevelSchema = z.enum(['debug', 'info', 'warn', 'error']);

export const LoggingConfigSchema = z.object({
  level: LogLevelSchema.default('info'),
  file: z.string().default('~/.aura/aura.log'),
});

export const AuraConfigSchema = z.object({
  ruflo: RufloConfigSchema.default({}),
  ui: UiConfigSchema.default({}),
  budget: BudgetConfigSchema.default({}),
  stats: StatsConfigSchema.default({}),
  recorder: RecorderConfigSchema.default({}),
  logging: LoggingConfigSchema.default({}),
});

export type RufloConfig = z.infer<typeof RufloConfigSchema>;
export type UiConfig = z.infer<typeof UiConfigSchema>;
export type BudgetScope = z.infer<typeof BudgetScopeSchema>;
export type BudgetAction = z.infer<typeof BudgetActionSchema>;
export type BudgetTomlConfig = z.infer<typeof BudgetConfigSchema>;
export type StatsConfig = z.infer<typeof StatsConfigSchema>;
export type RecorderConfig = z.infer<typeof RecorderConfigSchema>;
export type LoggingConfig = z.infer<typeof LoggingConfigSchema>;
export type ThemeName = z.infer<typeof ThemeNameSchema>;
export type AuraConfig = z.infer<typeof AuraConfigSchema>;

export interface ConfigValidationIssue {
  path: string;
  message: string;
}

export function validateConfig(raw: unknown): {
  config: AuraConfig | null;
  issues: ConfigValidationIssue[];
} {
  const parsed = AuraConfigSchema.safeParse(raw);
  if (parsed.success) {
    return { config: parsed.data, issues: [] };
  }
  const issues = parsed.error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
  return { config: null, issues };
}
