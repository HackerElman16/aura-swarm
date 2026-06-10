import {
  createHash,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
  createPrivateKey,
  createPublicKey,
} from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Ed25519 signing + SHA-256 hash chaining for tamper-evident audit logs.
 *
 * Every ToolCallRecord is signed with the local AURA identity key and
 * chained to the previous record via prevHash, so any retroactive edit
 * of the SQLite session log is detectable.
 */

export interface KeyPair {
  privateKey: KeyObject;
  publicKey: KeyObject;
}

export interface SignedPayload {
  signature: string;
  publicKeyPem: string;
}

const KEY_DIR_NAME = '.aura';
const PRIVATE_KEY_FILE = 'identity.key';
const PUBLIC_KEY_FILE = 'identity.pub';

let cachedKeyPair: KeyPair | null = null;

export function getKeyDir(baseDir?: string): string {
  return join(baseDir ?? homedir(), KEY_DIR_NAME);
}

/** Generates a fresh Ed25519 keypair (does not persist). */
export function generateKeyPair(): KeyPair {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { privateKey, publicKey };
}

/**
 * Loads the persistent AURA identity keypair from ~/.aura, creating it on
 * first run. Private key file is chmod 0600.
 */
export function loadOrCreateKeyPair(baseDir?: string): KeyPair {
  if (cachedKeyPair !== null && baseDir === undefined) {
    return cachedKeyPair;
  }
  const dir = getKeyDir(baseDir);
  const privPath = join(dir, PRIVATE_KEY_FILE);
  const pubPath = join(dir, PUBLIC_KEY_FILE);

  if (existsSync(privPath) && existsSync(pubPath)) {
    const privateKey = createPrivateKey(readFileSync(privPath, 'utf8'));
    const publicKey = createPublicKey(readFileSync(pubPath, 'utf8'));
    const pair = { privateKey, publicKey };
    if (baseDir === undefined) cachedKeyPair = pair;
    return pair;
  }

  mkdirSync(dir, { recursive: true });
  const pair = generateKeyPair();
  const privPem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const pubPem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  writeFileSync(privPath, privPem, 'utf8');
  chmodSync(privPath, 0o600);
  writeFileSync(pubPath, pubPem, 'utf8');
  if (baseDir === undefined) cachedKeyPair = pair;
  return pair;
}

/** SHA-256 hex digest of arbitrary string data. */
export function sha256(data: string): string {
  return createHash('sha256').update(data, 'utf8').digest('hex');
}

/** Canonical JSON stringification with sorted keys, for stable hashing. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      out[k] = sortValue(v);
    }
    return out;
  }
  return value;
}

/** Signs a payload (canonicalised) with Ed25519, returns base64 signature. */
export function signPayload(payload: unknown, keyPair?: KeyPair): string {
  const pair = keyPair ?? loadOrCreateKeyPair();
  const data = Buffer.from(canonicalJson(payload), 'utf8');
  return cryptoSign(null, data, pair.privateKey).toString('base64');
}

/** Verifies a base64 Ed25519 signature over the canonicalised payload. */
export function verifyPayload(payload: unknown, signature: string, publicKey?: KeyObject): boolean {
  const key = publicKey ?? loadOrCreateKeyPair().publicKey;
  const data = Buffer.from(canonicalJson(payload), 'utf8');
  try {
    return cryptoVerify(null, data, key, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

/**
 * Computes the chain hash for a record: SHA-256 over prevHash + canonical
 * record body. Genesis records use the literal string 'GENESIS'.
 */
export const GENESIS_HASH = sha256('GENESIS');

export function chainHash(prevHash: string, recordBody: unknown): string {
  return sha256(prevHash + canonicalJson(recordBody));
}

export interface ChainVerificationResult {
  valid: boolean;
  brokenAtIndex: number | null;
  checked: number;
}

/**
 * Verifies an ordered list of records whose `prevHash` fields must form a
 * contiguous SHA-256 chain. `extractBody` returns the signable body and
 * `extractPrevHash` the stored prev hash for each record.
 */
export function verifyChain<T>(
  records: readonly T[],
  extractBody: (record: T) => unknown,
  extractPrevHash: (record: T) => string,
): ChainVerificationResult {
  let expectedPrev = GENESIS_HASH;
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (record === undefined) {
      return { valid: false, brokenAtIndex: i, checked: i };
    }
    const storedPrev = extractPrevHash(record);
    if (storedPrev !== expectedPrev) {
      return { valid: false, brokenAtIndex: i, checked: i };
    }
    expectedPrev = chainHash(storedPrev, extractBody(record));
  }
  return { valid: true, brokenAtIndex: null, checked: records.length };
}

/** Resets the in-process keypair cache (used by tests). */
export function resetKeyCache(): void {
  cachedKeyPair = null;
}
