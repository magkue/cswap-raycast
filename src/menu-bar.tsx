import {
  Color,
  Icon,
  Keyboard,
  MenuBarExtra,
  environment,
  getPreferenceValues,
  launchCommand,
  LaunchType,
  open,
  openExtensionPreferences,
  showHUD,
} from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { Account, CcswapNotFoundError, ccswapPath, listAccounts, openLogin, switchTo } from "./lib/ccswap";
import {
  Limit,
  accountLabel,
  buildTitle,
  displayUsage,
  freshnessLabel,
  limitsOf,
  meter,
  needsLogin,
  pctLabel,
  severityColor,
  statusNote,
  type TitleMode,
} from "./lib/display";
import { terminalName } from "./lib/terminal";

interface Preferences {
  titleMode?: TitleMode;
  titleAccountLimit?: string;
  backgroundMaxAge?: string;
}

/**
 * Freshness bar used when the menu is opened by hand. Opening a menu-bar
 * command re-runs it, so this is the "you are looking at it, make it current"
 * path; the background tick uses the laxer preference instead.
 */
const OPEN_MAX_AGE = 60;

const LIMIT_ICONS: Record<string, Icon> = {
  "5h": Icon.Clock,
  "7d": Icon.Calendar,
  $: Icon.BankNote,
};

function limitIcon(limit: Limit): Icon {
  return LIMIT_ICONS[limit.key] ?? Icon.Stars;
}

function openUsage() {
  launchCommand({ name: "usage", type: LaunchType.UserInitiated });
}

export default function Command() {
  const prefs = getPreferenceValues<Preferences>();

  // Rendered from cache first, then revalidated. Clicking the item re-runs the
  // whole command, so without a cached first paint the title would be empty for
  // the length of a fetch — and with no icon to fall back on, an empty title
  // means the menu bar item disappears and reappears on every click.
  //
  // The dependency list is deliberately empty rather than keyed on the freshness
  // bar: useCachedPromise caches per-argument, so passing maxAge would give the
  // background tick and an interactive open two separate cache entries, and each
  // would paint the *other* one's stale data.
  const {
    data: accounts,
    isLoading,
    error,
  } = useCachedPromise(
    async () => {
      // A menu-bar command runs both on the interval and when opened. The two
      // want different freshness — an open should show current numbers, the
      // background tick should stay lazy — and `launchType` is what separates
      // them: Raycast marks interval-triggered runs as Background.
      const background = Number(prefs.backgroundMaxAge ?? "300") || 300;
      const maxAge = environment.launchType === LaunchType.Background ? background : OPEN_MAX_AGE;
      return (await listAccounts(maxAge)).accounts;
    },
    [],
    { initialData: [] as Account[], keepPreviousData: true },
  );

  if (error) {
    const missing = error instanceof CcswapNotFoundError;
    return (
      <MenuBarExtra title="ccswap ⚠">
        <MenuBarExtra.Item
          title={missing ? "ccswap not found" : "Could not read usage"}
          subtitle={missing ? ccswapPath() : error.message}
        />
        <MenuBarExtra.Separator />
        <MenuBarExtra.Item
          title={missing ? "Set the ccswap path…" : "Open Preferences…"}
          icon={Icon.Gear}
          onAction={openExtensionPreferences}
        />
      </MenuBarExtra>
    );
  }

  const list = accounts ?? [];
  const mode = (prefs.titleMode ?? "icon") as TitleMode;
  const titleLimit = Number(prefs.titleAccountLimit ?? "3") || 3;

  // With no icon, the title is the entire item: it must never be empty or the
  // menu bar item becomes unclickable and effectively invisible.
  const title = buildTitle(list, mode, titleLimit) || "ccswap";

  return (
    <MenuBarExtra title={title} isLoading={isLoading} tooltip="Claude usage (ccswap)">
      {list.map((account) => (
        <AccountSection key={account.number} account={account} />
      ))}

      <MenuBarExtra.Separator />
      <MenuBarExtra.Item
        title="Open Usage View"
        icon={Icon.AppWindowList}
        shortcut={Keyboard.Shortcut.Common.Open}
        onAction={openUsage}
      />
      <MenuBarExtra.Item
        title="Manage Mappings"
        icon={Icon.Folder}
        onAction={() => launchCommand({ name: "manage-mappings", type: LaunchType.UserInitiated })}
      />
      <MenuBarExtra.Item title="Preferences…" icon={Icon.Gear} onAction={openExtensionPreferences} />
    </MenuBarExtra>
  );
}

function AccountSection({ account }: { account: Account }) {
  const usage = displayUsage(account);
  const limits = limitsOf(usage);
  const note = statusNote(account);
  const sessions = account.sessions ?? [];

  const heading = [account.icon, accountLabel(account), account.disabled ? "· disabled" : null]
    .filter(Boolean)
    .join(" ");

  return (
    // Untitled Section: a Section *title* is drawn by AppKit as a menu section
    // header, which is always greyed and offers no styling hook — so the account
    // name is a normal item instead, and the Section is kept purely for the
    // separator it draws between accounts.
    <MenuBarExtra.Section>
      <MenuBarExtra.Item
        title={heading}
        subtitle={freshnessLabel(account)}
        icon={
          account.active
            ? { source: Icon.CheckCircle, tintColor: Color.Blue }
            : { source: Icon.Circle, tintColor: Color.SecondaryText }
        }
        // Opening the full view, never switching: this row is the one the
        // pointer crosses on the way to everything else in the section, and an
        // accidental account switch is not something to risk on a hover-through.
        onAction={openUsage}
      />

      {note && (
        <MenuBarExtra.Item
          title={note}
          icon={{ source: Icon.Info, tintColor: Color.Yellow }}
          onAction={openUsage}
        />
      )}

      {needsLogin(account) && (
        <MenuBarExtra.Item
          title="Log in Again…"
          icon={{ source: Icon.Key, tintColor: Color.Orange }}
          onAction={async () => {
            try {
              await openLogin(String(account.number));
              await showHUD(`Finish the login in ${terminalName()} as ${account.email}`);
            } catch (e) {
              await showHUD(`Could not open ${terminalName()}: ${(e as Error).message}`);
            }
          }}
        />
      )}

      {limits.map((limit) => (
        <MenuBarExtra.Item
          key={limit.key}
          // The bar leads the title so it starts at a fixed offset in every
          // row; the icon carries which limit this is and how bad it is.
          title={`${meter(limit.pct)} ${pctLabel(limit.pct)}`}
          subtitle={`${limit.label}${limit.detail ? ` · ${limit.detail}` : ""}`}
          icon={{ source: limitIcon(limit), tintColor: severityColor(limit.severity) }}
          // A MenuBarExtra.Item with no onAction renders disabled — greyed out
          // and unselectable. These rows are the content of the menu, not
          // unavailable commands, so they get an action purely to read as
          // normal text; opening the full view is the natural thing a click on
          // a usage row should do.
          onAction={openUsage}
        />
      ))}

      {sessions.slice(0, 3).map((session) => (
        <MenuBarExtra.Item
          key={session.pid}
          title={`   ${session.cwd.split("/").pop() || session.cwd}`}
          subtitle={[
            session.kind,
            session.status,
            // A default-profile session is attributed to whichever account is
            // active now, which is wrong for one that outlived a switch.
            session.profile === "default" ? "shared profile" : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          icon={{ source: Icon.Terminal, tintColor: Color.SecondaryText }}
          onAction={() => open(session.cwd)}
        />
      ))}
      {sessions.length > 3 && (
        <MenuBarExtra.Item
          title={`   +${sessions.length - 3} more sessions`}
          icon={Icon.Ellipsis}
          onAction={openUsage}
        />
      )}

      {!account.active && (
        <MenuBarExtra.Item
          title="Switch to this account"
          icon={Icon.Switch}
          onAction={async () => {
            try {
              await switchTo(String(account.number));
              await showHUD(`Switched to ${accountLabel(account)} — running sessions pick it up within ~30s`);
            } catch (e) {
              await showHUD(`Switch failed: ${(e as Error).message}`);
            }
          }}
        />
      )}
    </MenuBarExtra.Section>
  );
}
