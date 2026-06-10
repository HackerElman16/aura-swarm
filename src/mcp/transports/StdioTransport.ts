import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

/**
 * Stdio transport: spawns the Ruflo MCP server as a child process and
 * speaks JSON-RPC over its stdin/stdout. This is the default transport.
 */

export interface StdioTransportOptions {
  command: string;
  args: string[];
  env?: Record<string, string>;
  connectTimeoutMs: number;
}

export interface ConnectedClient {
  client: Client;
  close: () => Promise<void>;
}

export interface AuraTransport {
  readonly kind: 'stdio' | 'http';
  connect(): Promise<ConnectedClient>;
  describe(): string;
}

export class StdioTransport implements AuraTransport {
  readonly kind = 'stdio' as const;

  constructor(private readonly options: StdioTransportOptions) {}

  describe(): string {
    return `stdio: ${this.options.command} ${this.options.args.join(' ')}`;
  }

  async connect(): Promise<ConnectedClient> {
    const transport = new StdioClientTransport({
      command: this.options.command,
      args: this.options.args,
      env: { ...filteredProcessEnv(), ...(this.options.env ?? {}) },
      stderr: 'ignore',
    });

    const client = new Client(
      { name: 'aura-swarm', version: '0.1.0' },
      { capabilities: {} },
    );

    await withTimeout(
      client.connect(transport),
      this.options.connectTimeoutMs,
      `stdio connect timed out after ${this.options.connectTimeoutMs}ms`,
    );

    return {
      client,
      close: async () => {
        try {
          await client.close();
        } catch {
          // The child process may already be gone; closing is best-effort.
        }
      },
    };
  }
}

/** Passes through only safe env vars to the spawned server process. */
function filteredProcessEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  const allow = ['PATH', 'HOME', 'NODE_ENV', 'NPM_CONFIG_CACHE', 'TMPDIR', 'LANG', 'TERM'];
  for (const key of allow) {
    const value = process.env[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
