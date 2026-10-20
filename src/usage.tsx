import { useEffect, useState } from "react";
import {
  Action,
  ActionPanel,
  Color,
  Icon,
  Keyboard,
  List,
  Toast,
  openExtensionPreferences,
  showToast,
} from "@raycast/api";
import {
  Account,
  CcswapNotFoundError,
  addCurrentLogin,
  ccswapPath,
  listAccounts,
  openLogin,
  setDisabled,
  switchTo,
  unsetIcon,
} from "./lib/ccswap";
import {
  accountLabel,
  accountSeverity,
  compactLimits,
  displayUsage,
  freshnessLabel,
  limitsOf,
  meter,
  needsLogin,
  pctLabel,
  severityColor,
  statusNote,
} from "./lib/display";
import { terminalName } from "./lib/terminal";
import { SetAliasForm, SetIconForm } from "./components/forms";
import {
  FISH_FUNCTION_PATH,
  FishState,
  fishState,
  installFishFunction,
  removeFishFunction,
} from "./lib/fish";

/** Opening the view is a deliberate look, so ask for reasonably fresh data. */
const VIEW_MAX_AGE = 60;

export default function Command() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);

  async function reload(maxAge = VIEW_MAX_AGE) {
    setLoading(true);
    try {
      const payload = await listAccounts(maxAge);
      setAccounts(payload.accounts);
      setError(null);
    } catch (e) {
      setError(e as Error);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
  }, []);

  if (error) {
    const missing = error instanceof CcswapNotFoundError;
    return (
      <List>
        <List.EmptyView
          icon={{ source: Icon.Warning, tintColor: Color.Red }}
          title={missing ? "ccswap not found" : "Could not read usage"}
          description={
            missing
              ? `Looked for ${ccswapPath()}. Raycast does not inherit your shell PATH, so set the full path in preferences.`
              : error.message
          }
          actions={
            <ActionPanel>
              <Action
                title="Open Extension Preferences"
                icon={Icon.Gear}
                onAction={openExtensionPreferences}
              />
              <Action title="Retry" icon={Icon.ArrowClockwise} onAction={() => reload(0)} />
            </ActionPanel>
          }
        />
      </List>
    );
  }

  return (
    <List isLoading={loading} isShowingDetail searchBarPlaceholder="Search accounts…">
      {accounts.map((account) => (
        <AccountItem key={account.number} account={account} reload={reload} />
      ))}
      {!loading && accounts.length === 0 && (
        <List.EmptyView
          icon={Icon.PersonCircle}
          title="No managed accounts"
          description="Log in with Claude Code, then add the current login."
          actions={
            <ActionPanel>
              <AddLoginAction reload={reload} />
            </ActionPanel>
          }
        />
      )}
    </List>
  );
}

function AddLoginAction({ reload }: { reload: (maxAge?: number) => void }) {
  return (
    <Action
      title="Add Current Login"
      icon={Icon.PlusCircle}
      shortcut={Keyboard.Shortcut.Common.New}
      onAction={async () => {
        const toast = await showToast({ style: Toast.Style.Animated, title: "Adding current login…" });
        try {
          await addCurrentLogin();
          toast.style = Toast.Style.Success;
          toast.title = "Added current login";
          reload();
        } catch (e) {
          toast.style = Toast.Style.Failure;
          toast.title = "Could not add login";
          toast.message = (e as Error).message;
        }
      }}
    />
  );
}

/**
 * Opens a terminal running `ccswap login`. The sign-in itself happens in the
 * browser, out of Raycast's reach, so the toast says where to finish it and the
 * view only learns the outcome on the next refresh.
 */
function LogInAgainAction({ account }: { account: Account }) {
  return (
    <Action
      title="Log in Again…"
      icon={Icon.Key}
      shortcut={{ modifiers: ["cmd"], key: "l" }}
      onAction={async () => {
        try {
          await openLogin(String(account.number));
          await showToast({
            style: Toast.Style.Success,
            title: `Finish the login in ${terminalName()}`,
            message: `Sign in as ${account.email}, then refresh (⌘R)`,
          });
        } catch (e) {
          await showToast({
            style: Toast.Style.Failure,
            title: `Could not open ${terminalName()}`,
            message: (e as Error).message,
          });
        }
      }}
    />
  );
}

/**
 * Installs or removes the fish `claude` wrapper. Kept as one toggle rather than
 * two actions so the current state is always visible in the action title.
 */
function FishToggleAction() {
  const [state, setState] = useState<FishState | null>(null);

  useEffect(() => {
    fishState().then(setState);
  }, []);

  if (state === null) return null;

  if (state === "foreign") {
    return (
      <Action.ShowInFinder
        title="Review Existing Claude.fish"
        icon={{ source: Icon.Warning, tintColor: Color.Orange }}
        path={FISH_FUNCTION_PATH}
      />
    );
  }

  const installed = state === "installed";
  return (
    <Action
      title={installed ? "Disable Fish Integration (Claude/Cc)" : "Enable Fish Integration (Claude/Cc)"}
      icon={Icon.Terminal}
      onAction={async () => {
        try {
          if (installed) {
            await removeFishFunction();
            setState("absent");
            await showToast({
              style: Toast.Style.Success,
              title: "Wrapper removed",
              message: "Open shells keep them until: functions -e claude cc",
            });
          } else {
            await installFishFunction(ccswapPath());
            setState("installed");
            await showToast({
              style: Toast.Style.Success,
              title: "Wrapper installed",
              message: "`claude` follows mappings, `cc` bypasses them (new shells)",
            });
          }
        } catch (e) {
          await showToast({
            style: Toast.Style.Failure,
            title: "Could not update the wrapper",
            message: (e as Error).message,
          });
        }
      }}
    />
  );
}

function AccountItem({ account, reload }: { account: Account; reload: (maxAge?: number) => void }) {
  const usage = displayUsage(account);
  const limits = limitsOf(usage);
  const note = statusNote(account);

  // The worst *rate* limit drives the row's colour, so scanning the list
  // surfaces the account that is actually about to stop working. Extra usage is
  // excluded — see accountSeverity.
  const worstSeverity = accountSeverity(limits);

  // The list is narrow while the detail pane is open, so accessories are icons
  // with tooltips rather than text tags — a "active" tag costs roughly a third
  // of the row, and every character it takes is taken from the limits. The
  // session count is deliberately absent; it has its own section in the detail.
  const accessories: List.Item.Accessory[] = [];
  if (account.active) {
    // Blue, deliberately outside the grey/yellow/orange severity ramp: "which
    // account is active" is state, not severity, and reusing a ramp colour here
    // would make the two readings ambiguous.
    accessories.push({
      icon: { source: Icon.CheckCircle, tintColor: Color.Blue },
      tooltip: "Active account",
    });
  }
  if (account.disabled) {
    accessories.push({
      icon: { source: Icon.MinusCircle, tintColor: Color.SecondaryText },
      tooltip: "Held out of auto-rotation",
    });
  }

  return (
    <List.Item
      icon={
        account.icon
          ? { source: Icon.Circle, tintColor: severityColor(worstSeverity) }
          : { source: Icon.PersonCircle, tintColor: severityColor(worstSeverity) }
      }
      // The name is dropped from the row — the list is narrow while the detail
      // pane is open, and the detail heading names the selected account anyway.
      // An account with no icon still falls back to its label, so a row is never
      // unidentifiable.
      title={account.icon || accountLabel(account)}
      // Search has to keep working when the title is a bare emoji.
      keywords={[accountLabel(account), account.email, String(account.number)]}
      subtitle={limits.length > 0 ? compactLimits(limits) : (note ?? "no usage")}
      accessories={accessories}
      detail={<AccountDetail account={account} />}
      actions={
        <ActionPanel>
          <ActionPanel.Section>
            {/* First, so ↵ does the one thing that brings this account back. */}
            {needsLogin(account) && <LogInAgainAction account={account} />}
            {!account.active && (
              <Action
                title="Switch to This Account"
                icon={Icon.Switch}
                onAction={async () => {
                  const toast = await showToast({
                    style: Toast.Style.Animated,
                    title: `Switching to ${accountLabel(account)}…`,
                  });
                  try {
                    await switchTo(String(account.number));
                    toast.style = Toast.Style.Success;
                    toast.title = `Switched to ${accountLabel(account)}`;
                    toast.message = "Running sessions pick it up within ~30s";
                    reload();
                  } catch (e) {
                    toast.style = Toast.Style.Failure;
                    toast.title = "Switch failed";
                    toast.message = (e as Error).message;
                  }
                }}
              />
            )}
            <Action
              title="Refresh Now"
              icon={Icon.ArrowClockwise}
              shortcut={Keyboard.Shortcut.Common.Refresh}
              onAction={() => reload(0)}
            />
          </ActionPanel.Section>

          <ActionPanel.Section title="Account">
            <Action.Push
              title="Set Alias…"
              icon={Icon.Tag}
              shortcut={Keyboard.Shortcut.Common.Edit}
              target={<SetAliasForm account={account} onDone={reload} />}
            />
            <Action.Push
              title="Set Icon…"
              icon={Icon.Emoji}
              // Not Common.Edit: "Set Alias…" already owns it, and two actions
              // on one shortcut means only the first is ever reachable.
              shortcut={{ modifiers: ["cmd"], key: "i" }}
              target={<SetIconForm account={account} onDone={reload} />}
            />
            {account.icon && (
              <Action
                title="Remove Icon"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                onAction={async () => {
                  await unsetIcon(String(account.number));
                  reload();
                }}
              />
            )}
            <Action
              title={account.disabled ? "Enable (Allow Auto-Rotation)" : "Disable (Hold out of Rotation)"}
              icon={account.disabled ? Icon.Play : Icon.Pause}
              onAction={async () => {
                await setDisabled(String(account.number), !account.disabled);
                reload();
              }}
            />
            {!needsLogin(account) && <LogInAgainAction account={account} />}
            <AddLoginAction reload={reload} />
          </ActionPanel.Section>

          <ActionPanel.Section title="Shell">
            <FishToggleAction />
          </ActionPanel.Section>

          <ActionPanel.Section title="Copy">
            <Action.CopyToClipboard title="Copy Email" content={account.email} />
            <Action.CopyToClipboard title="Copy Slot Number" content={String(account.number)} />
          </ActionPanel.Section>
        </ActionPanel>
      }
    />
  );
}

function AccountDetail({ account }: { account: Account }) {
  const usage = displayUsage(account);
  const limits = limitsOf(usage);
  const note = statusNote(account);
  const sessions = account.sessions ?? [];

  // A fenced code block is the one place Raycast guarantees a monospaced font,
  // which is what makes the bars line up into a readable column.
  const meterBlock = limits.length
    ? [
        "```",
        ...limits.map((l) => `${l.key.padEnd(4)} ${meter(l.pct, 16)} ${pctLabel(l.pct)}  ${l.detail}`),
        "```",
      ].join("\n")
    : "_No usage data available._";

  const sessionBlock = sessions.length
    ? sessions
        .map((s) => {
          const marks = [s.kind, s.status].filter(Boolean).join(", ");
          const attribution = s.profile === "default" ? " _(shared profile)_" : "";
          return `- \`${s.cwd}\` — ${marks}${attribution}`;
        })
        .join("\n")
    : "_No live sessions._";

  const markdown = [
    `# ${account.icon ? `${account.icon} ` : ""}${accountLabel(account)}`,
    note ? `> ⚠️ ${note}` : "",
    "",
    "## Limits",
    meterBlock,
    "",
    "## Live sessions",
    sessionBlock,
  ]
    .filter((part) => part !== "")
    .join("\n");

  return (
    <List.Item.Detail
      markdown={markdown}
      metadata={
        <List.Item.Detail.Metadata>
          <List.Item.Detail.Metadata.Label title="Email" text={account.email} />
          <List.Item.Detail.Metadata.Label title="Slot" text={String(account.number)} />
          {account.organizationName && (
            <List.Item.Detail.Metadata.Label title="Organization" text={account.organizationName} />
          )}
          {account.loginExpiresAt && (
            <List.Item.Detail.Metadata.Label
              title="Login expires"
              text={loginExpiryLabel(account.loginExpiresAt)}
            />
          )}
          <List.Item.Detail.Metadata.Separator />
          {limits.map((limit) => (
            <List.Item.Detail.Metadata.TagList key={limit.key} title={limit.label}>
              <List.Item.Detail.Metadata.TagList.Item
                text={`${Math.round(limit.pct)}%`}
                color={severityColor(limit.severity)}
              />
            </List.Item.Detail.Metadata.TagList>
          ))}
          <List.Item.Detail.Metadata.Separator />
          <List.Item.Detail.Metadata.Label title="Data age" text={freshnessLabel(account)} />
        </List.Item.Detail.Metadata>
      }
    />
  );
}

/** "Oct 26 (in 6 days)" / "Sep 12 (expired)" — the date alone hides how close it is. */
function loginExpiryLabel(iso: string): string {
  const at = new Date(iso);
  const date = at.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const days = Math.ceil((at.getTime() - Date.now()) / 86_400_000);
  if (days <= 0) return `${date} (expired)`;
  return `${date} (in ${days} day${days === 1 ? "" : "s"})`;
}
