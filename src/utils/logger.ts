import { appendFileSync, mkdirSync, existsSync, statSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { homedir } from 'node:os';
import { formatDateTime } from './format.js';

/**
 * File-based logger. AURA is a fullscreen TUI, so logging to stdout would
 * corrupt the Ink render — everything goes to ~/.aura/aura.log (configurable),
 * with simple size-based rotation (keeps one .old generation).
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const MAX_LOG_BYTES = 10 * 1024 * 1024;

export interface LoggerOptions {
  level: LogLevel;
  file: string;
  /** When true (tests), buffer in memory instead of touching disk. */
  memoryOnly?: boolean;
}

export class Logger {
  private level: LogLevel;
  private readonly file: string;
  private readonly memoryOnly: boolean;
  private dirReady = false;
  readonly memoryBuffer: string[] = [];

  constructor(options: LoggerOptions) {
    this.level = options.level;
    this.file = expandHome(options.file);
    this.memoryOnly = options.memoryOnly ?? false;
  }

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  getLevel(): LogLevel {
    return this.level;
  }

  debug(message: string, context?: Record<string, unknown>): void {
    this.write('debug', message, context);
  }

  info(message: string, context?: Record<string, unknown>): void {
    this.write('info', message, context);
  }

  warn(message: string, context?: Record<string, unknown>): void {
    this.write('warn', message, context);
  }

  error(message: string, context?: Record<string, unknown>): void {
    this.write('error', message, context);
  }

  child(prefix: string): ChildLogger {
    return new ChildLogger(this, prefix);
  }

  private write(level: LogLevel, message: string, context?: Record<string, unknown>): void {
    if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[this.level]) return;
    const ts = formatDateTime(new Date());
    const ctx = context !== undefined ? ` ${safeJson(context)}` : '';
    const line = `${ts} [${level.toUpperCase().padEnd(5)}] ${message}${ctx}\n`;

    if (this.memoryOnly) {
      this.memoryBuffer.push(line);
      if (this.memoryBuffer.length > 5000) this.memoryBuffer.splice(0, 1000);
      return;
    }

    try {
      if (!this.dirReady) {
        const dir = dirname(this.file);
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
        this.dirReady = true;
      }
      this.rotateIfNeeded();
      appendFileSync(this.file, line, 'utf8');
    } catch {
      // Logging must never crash the dashboard.
    }
  }

  private rotateIfNeeded(): void {
    try {
      if (!existsSync(this.file)) return;
      const size = statSync(this.file).size;
      if (size >= MAX_LOG_BYTES) {
        renameSync(this.file, `${this.file}.old`);
      }
    } catch {
      // Rotation failure is non-fatal.
    }
  }
}

export class ChildLogger {
  constructor(
    private readonly parent: Logger,
    private readonly prefix: string,
  ) {}

  debug(message: string, context?: Record<string, unknown>): void {
    this.parent.debug(`[${this.prefix}] ${message}`, context);
  }

  info(message: string, context?: Record<string, unknown>): void {
    this.parent.info(`[${this.prefix}] ${message}`, context);
  }

  warn(message: string, context?: Record<string, unknown>): void {
    this.parent.warn(`[${this.prefix}] ${message}`, context);
  }

  error(message: string, context?: Record<string, unknown>): void {
    this.parent.error(`[${this.prefix}] ${message}`, context);
  }
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return '"[unserializable]"';
  }
}

export function expandHome(path: string): string {
  if (path.startsWith('~/') || path === '~') {
    return path.replace(/^~/u, homedir());
  }
  return path;
}

let globalLogger: Logger | null = null;

export function initLogger(options: LoggerOptions): Logger {
  globalLogger = new Logger(options);
  return globalLogger;
}

export function getLogger(): Logger {
  if (globalLogger === null) {
    globalLogger = new Logger({
      level: 'info',
      file: '~/.aura/aura.log',
    });
  }
  return globalLogger;
}
