/**
 * Opening a terminal window for the one ccswap command that needs a human:
 * `ccswap login`, whose browser sign-in Raycast cannot drive itself.
 *
 * The command is typed into the user's normal shell rather than run as the
 * window's process, so the window stays open afterwards and the outcome can be
 * read — a login that failed and closed its window would look like success.
 */

import { execFile } from "child_process";
import { promisify } from "util";
import { getPreferenceValues } from "@raycast/api";

const execFileAsync = promisify(execFile);

export type TerminalApp = "terminal" | "iterm" | "ghostty";

const APP_NAMES: Record<TerminalApp, string> = {
  terminal: "Terminal",
  iterm: "iTerm",
  ghostty: "Ghostty",
};

export function terminalApp(): TerminalApp {
  return getPreferenceValues<{ terminalApp?: TerminalApp }>().terminalApp ?? "terminal";
}

export function terminalName(app: TerminalApp = terminalApp()): string {
  return APP_NAMES[app];
}

/** POSIX single-quoting; also valid in fish, which the fish integration targets. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function appleScriptString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function script(app: TerminalApp, command: string): string {
  const text = appleScriptString(command);
  switch (app) {
    case "iterm":
      return [
        'tell application "iTerm"',
        "  activate",
        "  set newWindow to (create window with default profile)",
        `  tell current session of newWindow to write text ${text}`,
        "end tell",
      ].join("\n");
    case "ghostty":
      // `initial input` is typed into the shell, like the other two; a
      // `command` would replace the shell and close the window on exit.
      return [
        'tell application "Ghostty"',
        "  activate",
        "  set config to new surface configuration",
        `  set initial input of config to ${appleScriptString(`${command}\n`)}`,
        "  new window with configuration config",
        "end tell",
      ].join("\n");
    default:
      return ['tell application "Terminal"', "  activate", `  do script ${text}`, "end tell"].join("\n");
  }
}

/** Run `command` in a new window of the configured terminal. */
export async function runInTerminal(command: string, app: TerminalApp = terminalApp()): Promise<void> {
  await execFileAsync("osascript", ["-e", script(app, command)]);
}
