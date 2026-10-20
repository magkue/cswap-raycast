/**
 * Thin client over the `ccswap` CLI's JSON contract.
 *
 * Everything here goes through `ccswap ... --json`, never the files under
 * ~/.claude-swap-backup: the JSON is versioned and additive, the on-disk
 * layout is internal (leases, claim TTLs, migrations) and would break us on
 * every upgrade.
 */

import { execFile } from "child_process";
import { promisify } from "util";
import { homedir } from "os";
import { getPreferenceValues } from "@raycast/api";
import { runInTerminal, shellQuote } from "./terminal";

const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------------------
// Contract types. Only the fields we actually render are declared; the payload
// is additive by design, so unknown keys are expected and ignored.
// ---------------------------------------------------------------------------

export interface UsageWindow {
  pct: number;
  resetsAt?: string;
  countdown?: string;
  clock?: string;
  /** Weekly windows only: pace projection from ccswap. */
  expectedPct?: number;
  aheadOfPace?: boolean;
  willLastToReset?: boolean;
  projectedExhaustionAt?: string;
  /** Scoped (per-model) windows only. */
  name?: string;
}

export interface Spend {
  used: number;
  limit: number;
  pct: number;
  currency: string;
}

export interface Usage {
  fiveHour?: UsageWindow;
  sevenDay?: UsageWindow;
  scoped?: UsageWindow[];
  spend?: Spend;
}

export interface Session {
  pid: number;
  sessionId: string;
  cwd: string;
  kind: string;
  entrypoint: string;
  /** "session" = exact attribution, "default" = best-effort (see ccswap). */
  profile: "session" | "default";
  status?: string;
  startedAt?: string;
}

export interface Account {
  number: number;
  email: string;
  organizationName: string;
  organizationUuid: string;
  active: boolean;
  usageStatus: string;
  usage: Usage | null;
  usageFetchedAt?: string;
  usageAgeSeconds?: number;
  lastGoodUsage?: Usage;
  lastGoodAgeSeconds?: number;
  alias?: string;
  icon?: string;
  disabled?: boolean;
  sessions?: Session[];
  /** When the stored login's refresh token expires; a re-login is due then. */
  loginExpiresAt?: string;
}

export interface ListPayload {
  schemaVersion: number;
  activeAccountNumber: number | null;
  accounts: Account[];
}

export interface Mapping {
  path: string;
  email: string;
  organizationName: string;
  /** null when the mapped account has since been removed. */
  accountNumber: number | null;
  alias?: string;
  icon?: string;
}

export interface MappingsPayload {
  schemaVersion: number;
  mappings: Mapping[];
}

// ---------------------------------------------------------------------------
// Invocation
// ---------------------------------------------------------------------------

export function ccswapPath(): string {
  const raw = (getPreferenceValues<{ ccswapPath?: string }>().ccswapPath || "").trim();
  const path = raw || "~/.local/bin/ccswap";
  return path.startsWith("~") ? path.replace(/^~/, homedir()) : path;
}

/** Raised when the binary is missing, so callers can show a setup hint. */
export class CcswapNotFoundError extends Error {
  constructor(readonly path: string) {
    super(`ccswap not found at ${path}`);
    this.name = "CcswapNotFoundError";
  }
}

export async function run(args: string[], timeoutMs = 30_000): Promise<string> {
  try {
    const { stdout } = await execFileAsync(ccswapPath(), args, {
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stderr?: string; stdout?: string };
    if (err.code === "ENOENT") throw new CcswapNotFoundError(ccswapPath());
    // ccswap prints a structured error object on stdout for --json failures;
    // prefer its message over the raw non-zero-exit noise.
    const structured = parseErrorEnvelope(err.stdout);
    throw new Error(structured || err.stderr?.trim() || err.message);
  }
}

function parseErrorEnvelope(stdout?: string): string | null {
  if (!stdout) return null;
  try {
    const parsed = JSON.parse(stdout);
    return parsed?.error?.message ?? null;
  } catch {
    return null;
  }
}

/**
 * List accounts.
 *
 * `maxAge` is the freshness bar in seconds. It is a hint: ccswap refetches only
 * what is staler, never bypasses rate-limit backoff, and serves the last-good
 * measurement when a fetch fails — so always read `usageAgeSeconds` rather than
 * assuming the data is as fresh as you asked for.
 */
export async function listAccounts(maxAge?: number): Promise<ListPayload> {
  const args = ["list", "--json"];
  if (maxAge !== undefined) args.push("--max-age", String(maxAge));
  return JSON.parse(await run(args)) as ListPayload;
}

export async function switchTo(account: string): Promise<{ switched: boolean; reason?: string }> {
  return JSON.parse(await run(["switch", account, "--json"]));
}

export async function setDisabled(account: string, disabled: boolean): Promise<void> {
  await run([disabled ? "disable" : "enable", account]);
}

export async function setAlias(account: string, alias: string): Promise<void> {
  await run(["alias", account, alias]);
}

export async function unsetAlias(account: string): Promise<void> {
  await run(["alias", account, "--unset"]);
}

export async function setIcon(account: string, icon: string): Promise<void> {
  await run(["icon", account, icon]);
}

export async function unsetIcon(account: string): Promise<void> {
  await run(["icon", account, "--unset"]);
}

export async function addCurrentLogin(): Promise<void> {
  await run(["add"]);
}

/**
 * Renew one account's login (`ccswap login`) in a terminal window.
 *
 * The sign-in happens in the browser, so all this can do is open the window;
 * the result reaches the extension on its next refresh. For any account but
 * the active one ccswap logs in through a throwaway profile, so the default
 * login and running sessions are left alone.
 */
export async function openLogin(account: string): Promise<void> {
  await runInTerminal(`${shellQuote(ccswapPath())} login ${shellQuote(account)}`);
}

export async function moveToSlot(account: string, slot: number): Promise<void> {
  await run(["move", account, String(slot)]);
}

export async function listMappings(): Promise<Mapping[]> {
  const payload = JSON.parse(await run(["map", "--json"])) as MappingsPayload;
  return payload.mappings;
}

export async function addMapping(account: string, path: string): Promise<void> {
  await run(["map", account, path]);
}

export async function removeMapping(path: string): Promise<void> {
  await run(["unmap", path]);
}
