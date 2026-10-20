/**
 * Presentation helpers shared by the menu bar and the usage view.
 *
 * Kept free of Raycast rendering so the rules (which limit binds, what counts
 * as severe, which accounts are "in play") are stated once.
 */

import { Color } from "@raycast/api";
import type { Account, Usage, UsageWindow } from "./ccswap";

/** Severity cut points. Red additionally covers "will not last to reset". */
const ORANGE_AT = 60;
const RED_AT = 85;

/** A non-displayed limit at or above this earns the title's warning marker. */
export const HIDDEN_LIMIT_WARN_AT = 95;

export type Severity = "ok" | "warn" | "critical";

export function severityOf(pct: number, willLastToReset?: boolean): Severity {
  // ccswap projects whether the current burn rate exhausts the window before it
  // resets. That is a truer warning than a raw percentage: 40% with four days
  // to go and a steep slope is worse than a flat 80%.
  if (willLastToReset === false) return "critical";
  if (pct > RED_AT) return "critical";
  if (pct >= ORANGE_AT) return "warn";
  return "ok";
}

/**
 * Grey → yellow → orange, deliberately not a green/red traffic light.
 *
 * The ordering still reads as "fine / watch / urgent", but a healthy account
 * stays visually quiet instead of glowing green, and the worst state tops out at
 * orange rather than an alarm red — this is a usage gauge, not an incident page.
 */
export function severityColor(severity: Severity): Color {
  switch (severity) {
    case "critical":
      return Color.Orange;
    case "warn":
      return Color.Yellow;
    default:
      return Color.SecondaryText;
  }
}

/**
 * A fixed-width bar. Rendered as the first text in a menu item title so every
 * row's bar starts at the same offset behind its fixed-size icon — that is what
 * makes fill lengths comparable down the column in a proportional font.
 */
export function meter(pct: number, width = 12): string {
  const clamped = Math.max(0, Math.min(100, pct));
  const filled = Math.round((clamped / 100) * width);
  return `▕${"█".repeat(filled)}${"░".repeat(width - filled)}▏`;
}

/** Percentage padded so the numbers line up under each other. */
export function pctLabel(pct: number): string {
  return `${Math.round(pct)}%`.padStart(4, " ");
}

export interface Limit {
  /** Short key: "5h", "7d", "$", or a model name for scoped windows. */
  key: string;
  label: string;
  pct: number;
  detail: string;
  severity: Severity;
}

function windowDetail(window: UsageWindow): string {
  const parts: string[] = [];
  if (window.clock) parts.push(`resets ${window.clock}`);
  if (window.countdown) parts.push(`(${window.countdown})`);
  if (window.aheadOfPace) parts.push("· ahead of pace");
  return parts.join(" ");
}

/** Every limit on an account, in the order they should be displayed. */
export function limitsOf(usage: Usage | null | undefined): Limit[] {
  if (!usage) return [];
  const limits: Limit[] = [];
  if (usage.fiveHour) {
    limits.push({
      key: "5h",
      label: "5h session",
      pct: usage.fiveHour.pct,
      detail: windowDetail(usage.fiveHour),
      severity: severityOf(usage.fiveHour.pct),
    });
  }
  if (usage.sevenDay) {
    limits.push({
      key: "7d",
      label: "7d week",
      pct: usage.sevenDay.pct,
      detail: windowDetail(usage.sevenDay),
      severity: severityOf(usage.sevenDay.pct, usage.sevenDay.willLastToReset),
    });
  }
  for (const scoped of usage.scoped ?? []) {
    if (!scoped.name) continue;
    limits.push({
      key: scoped.name,
      label: `${scoped.name} week`,
      pct: scoped.pct,
      detail: windowDetail(scoped),
      severity: severityOf(scoped.pct, scoped.willLastToReset),
    });
  }
  if (usage.spend) {
    const { used, limit, currency, pct } = usage.spend;
    limits.push({
      key: "$",
      // Anthropic's own name for pay-as-you-go spend beyond the subscription.
      label: "extra usage",
      pct,
      detail: `${used.toFixed(2)} / ${limit.toFixed(2)} ${currency}`,
      severity: severityOf(pct),
    });
  }
  return limits;
}

/** The spend limit's key, singled out because it is money, not a rate limit. */
const SPEND_KEY = "$";

/**
 * One account's overall state, from its **rate limits only**.
 *
 * Extra usage is excluded on purpose: it is a billing ceiling, not something
 * that stops Claude Code mid-sentence, and letting it drive the indicator meant
 * an account sat permanently amber over a spend figure while its actual session
 * and weekly windows were wide open. Per-model weekly windows *are* counted —
 * they are rate limits in exactly the sense 5h and 7d are, and a maxed model
 * stops work just as hard.
 *
 * The spend figure is still shown, and still coloured, on its own row.
 */
export function accountSeverity(limits: Limit[]): Severity {
  const rateLimits = limits.filter((limit) => limit.key !== SPEND_KEY);
  if (rateLimits.some((limit) => limit.severity === "critical")) return "critical";
  if (rateLimits.some((limit) => limit.severity === "warn")) return "warn";
  return "ok";
}

/**
 * Every limit on one line, e.g. `5h14% 7d21% $46%`.
 *
 * Used as the list row subtitle so all limits are visible without selecting the
 * row. Each number keeps its key prefix because a bare percentage is ambiguous —
 * the account that matters is often the one whose *extra usage* is high while
 * its session window looks idle.
 *
 * Deliberately terse: the list pane is narrow while the detail pane is open, and
 * a subtitle that overflows is worse than one that is dense, since the limits at
 * the end (extra usage, per-model) are the ones that get truncated away. Hence
 * no spaces inside a pair and no separator glyphs between them.
 */
export function compactLimits(limits: Limit[]): string {
  return limits.map((limit) => `${limit.key}${Math.round(limit.pct)}%`).join(" ");
}

/** Usage to render: the live measurement, or the last-good one if that is all there is. */
export function displayUsage(account: Account): Usage | null {
  return account.usage ?? account.lastGoodUsage ?? null;
}

export function ageSeconds(account: Account): number | undefined {
  return account.usageAgeSeconds ?? account.lastGoodAgeSeconds;
}

/** "now" / "2m ago" — always shown, so an old number can never read as current. */
export function freshnessLabel(account: Account): string {
  const age = ageSeconds(account);
  if (age === undefined) return "never fetched";
  if (age < 30) return "now";
  if (age < 90) return "1m ago";
  if (age < 3600) return `${Math.round(age / 60)}m ago`;
  if (age < 48 * 3600) return `${Math.round(age / 3600)}h ago`;
  return `${Math.round(age / 86400)}d ago`;
}

export function accountLabel(account: Account): string {
  return account.alias || account.email.split("@")[0];
}

/** The account's 5h percentage, or undefined when no usage is available. */
export function fiveHourPct(account: Account): number | undefined {
  return displayUsage(account)?.fiveHour?.pct;
}

/**
 * Usage states only a fresh login fixes — what "Log In Again" is offered for.
 *
 * Deliberately not every non-ok state: an expired *access* token refreshes on
 * its own, and a foreign credential is repaired by a switch, not a login.
 */
const LOGIN_STATES = new Set(["relogin_required", "no_credentials"]);

export function needsLogin(account: Account): boolean {
  return LOGIN_STATES.has(account.usageStatus);
}

/**
 * Accounts worth showing in the menu bar title: those with a live session
 * (what you are actually burning right now) plus the globally active account,
 * which is what a *new* `claude` invocation will use even when idle.
 *
 * An account that needs a login is left out even then: the number it would
 * show is its last reading from before the login died, which can be months
 * old, and a session still open against it is usually just a forgotten
 * terminal. The dropdown still lists it, with the way to log it in again.
 *
 * Ordered by 5h percentage descending, so the account nearest its limit is
 * leftmost and survives truncation.
 */
export function titleAccounts(accounts: Account[], limit: number): { shown: Account[]; overflow: number } {
  const inPlay = accounts.filter((a) => !needsLogin(a) && (a.active || (a.sessions?.length ?? 0) > 0));
  const sorted = [...inPlay].sort((a, b) => (fiveHourPct(b) ?? -1) - (fiveHourPct(a) ?? -1));
  return { shown: sorted.slice(0, limit), overflow: Math.max(0, sorted.length - limit) };
}

/**
 * True when a limit the title does *not* show is at/above the warn threshold —
 * the case where a low 5h number would otherwise read as "all clear" while
 * spend or the weekly window is about to stop you.
 */
export function hasHiddenLimitWarning(accounts: Account[]): boolean {
  // Same exclusion as the title itself: a dead login's last reading is history.
  return accounts.some(
    (account) =>
      !needsLogin(account) &&
      limitsOf(displayUsage(account)).some(
        (limit) => limit.key !== "5h" && limit.pct >= HIDDEN_LIMIT_WARN_AT,
      ),
  );
}

export type TitleMode = "icon" | "alias" | "bare";

export function buildTitle(accounts: Account[], mode: TitleMode, limit: number): string {
  const { shown, overflow } = titleAccounts(accounts, limit);
  if (shown.length === 0) return "";

  const segments = shown.map((account) => {
    const pct = fiveHourPct(account);
    const value = pct === undefined ? "—" : `${Math.round(pct)}%`;
    if (mode === "bare") return value;
    if (mode === "alias") return `${accountLabel(account)} ${value}`;
    // Icon mode falls back to the alias when no icon is set, rather than
    // rendering an anonymous number the user cannot attribute.
    return account.icon ? `${account.icon} ${value}` : `${accountLabel(account)} ${value}`;
  });

  let title = segments.join(" · ");
  if (overflow > 0) title += ` +${overflow}`;
  if (hasHiddenLimitWarning(accounts)) title += " ⚠";
  return title;
}

/** Sentinel states (api key, expired token, …) worth surfacing verbatim. */
export function statusNote(account: Account): string | null {
  switch (account.usageStatus) {
    case "ok":
      return null;
    case "api_key":
      return "API key account — no subscription quota";
    case "token_expired":
      return "Token expired — refreshing";
    case "keychain_unavailable":
      return "Keychain unreadable";
    case "relogin_required":
      return "Re-login required";
    case "foreign_credential":
      return "Credential belongs to another account";
    case "no_credentials":
      return "No stored credentials";
    default:
      return "Usage unavailable";
  }
}
