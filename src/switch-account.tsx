import { LaunchProps, showHUD } from "@raycast/api";
import { CcswapNotFoundError, ccswapPath, switchTo } from "./lib/ccswap";

/**
 * No-view switch, taking the account as an argument.
 *
 * The point of this command is the hotkey: make a Quicklink with the argument
 * prefilled (one per account) and bind it, so switching never requires opening
 * a UI. The argument accepts anything ccswap resolves — slot number, alias, or
 * email.
 */
export default async function Command(props: LaunchProps<{ arguments: { account: string } }>) {
  const target = props.arguments.account.trim();
  if (!target) {
    await showHUD("No account given");
    return;
  }

  try {
    const result = await switchTo(target);
    if (result.switched) {
      await showHUD(`Switched to ${target} — running sessions pick it up within ~30s`);
    } else {
      // ccswap reports a machine-readable reason for a no-op (already active,
      // unmanaged account, …); surfacing it beats a silent success.
      await showHUD(`No switch: ${result.reason ?? "nothing to do"}`);
    }
  } catch (error) {
    if (error instanceof CcswapNotFoundError) {
      await showHUD(`ccswap not found at ${ccswapPath()} — set the path in extension preferences`);
      return;
    }
    await showHUD(`Switch failed: ${(error as Error).message}`);
  }
}
