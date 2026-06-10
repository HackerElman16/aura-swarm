import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import toml from 'toml';
import { validateConfig, type AuraConfig, type ConfigValidationIssue } from './schema.js';
import { defaultConfig, DEFAULT_CONFIG_PATH, DEFAULT_CONFIG_TOML } from './defaults.js';
import { expandHome } from '../utils/logger.js';

export interface LoadResult {
  config: AuraConfig;
  path: string;
  source: 'file' | 'defaults';
  issues: ConfigValidationIssue[];
}

/**
 * Loads, validates and (optionally) initialises the user configuration.
 * Invalid files degrade gracefully: defaults are used and the validation
 * issues are surfaced to the Settings tab instead of crashing the TUI.
 */
export class ConfigLoader {
  private readonly path: string;

  constructor(configPath?: string) {
    this.path = expandHome(configPath ?? DEFAULT_CONFIG_PATH);
  }

  getPath(): string {
    return this.path;
  }

  exists(): boolean {
    return existsSync(this.path);
  }

  load(): LoadResult {
    if (!this.exists()) {
      return { config: defaultConfig(), path: this.path, source: 'defaults', issues: [] };
    }

    let raw: unknown;
    try {
      const text = readFileSync(this.path, 'utf8');
      raw = toml.parse(text);
    } catch (err) {
      return {
        config: defaultConfig(),
        path: this.path,
        source: 'defaults',
        issues: [
          {
            path: '(file)',
            message: `TOML parse error: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
      };
    }

    const { config, issues } = validateConfig(raw);
    if (config === null) {
      return { config: defaultConfig(), path: this.path, source: 'defaults', issues };
    }
    return { config, path: this.path, source: 'file', issues };
  }

  /** Writes the default config file. Refuses to overwrite unless `force`. */
  init(force = false): { written: boolean; path: string } {
    if (this.exists() && !force) {
      return { written: false, path: this.path };
    }
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, DEFAULT_CONFIG_TOML, 'utf8');
    return { written: true, path: this.path };
  }

  /** Renders the effective config as display lines for `aura config`. */
  static describe(config: AuraConfig): string[] {
    const lines: string[] = [];
    const walk = (obj: Record<string, unknown>, prefix: string): void => {
      for (const [key, value] of Object.entries(obj)) {
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
          walk(value as Record<string, unknown>, prefix === '' ? key : `${prefix}.${key}`);
        } else {
          const rendered = Array.isArray(value) ? JSON.stringify(value) : String(value);
          lines.push(`${prefix === '' ? key : `${prefix}.${key}`} = ${rendered}`);
        }
      }
    };
    walk(config as unknown as Record<string, unknown>, '');
    return lines;
  }
}
