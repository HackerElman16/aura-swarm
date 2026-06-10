import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  withTimeout,
  type AuraTransport,
  type ConnectedClient,
} from './StdioTransport.js';

/**
 * Streamable-HTTP transport for connecting to an already-running Ruflo MCP
 * server (e.g. `npx ruflo mcp start --http --port 9700`). Selected when the
 * configured command is a URL, or via `aura --url http://...`.
 */

export interface HttpTransportOptions {
  url: string;
  headers?: Record<string, string>;
  connectTimeoutMs: number;
}

export class HttpTransport implements AuraTransport {
  readonly kind = 'http' as const;

  constructor(private readonly options: HttpTransportOptions) {
    const parsed = new URL(options.url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`HttpTransport requires an http(s) URL, got: ${options.url}`);
    }
  }

  describe(): string {
    return `http: ${this.options.url}`;
  }

  async connect(): Promise<ConnectedClient> {
    const transport = new StreamableHTTPClientTransport(new URL(this.options.url), {
      requestInit:
        this.options.headers !== undefined ? { headers: this.options.headers } : undefined,
    });

    const client = new Client(
      { name: 'aura-swarm', version: '0.1.0' },
      { capabilities: {} },
    );

    await withTimeout(
      client.connect(transport),
      this.options.connectTimeoutMs,
      `http connect timed out after ${this.options.connectTimeoutMs}ms (${this.options.url})`,
    );

    return {
      client,
      close: async () => {
        try {
          await client.close();
        } catch {
          // Server may have dropped the stream already.
        }
      },
    };
  }
}

/** Returns true when the configured ruflo "command" is actually an URL. */
export function looksLikeUrl(command: string): boolean {
  return command.startsWith('http://') || command.startsWith('https://');
}
