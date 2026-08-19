/**
 * Fish shell integration: two functions that together decide which Claude Code
 * account a command runs against.
 *
 *   claude  →  `ccswap run` — the account follows this directory's mapping.
 *   cc      →  `command claude` — the real binary, deliberately unmapped.
 *
 * They are installed and removed as one unit, because `cc` only needs to change
 * *because* `claude` is wrapped: fish resolves a bare `claude` inside a function
 * to the wrapper, so a `cc` that called `claude` would silently start routing
 * through ccswap the moment the wrapper appeared. `command` is fish's builtin
 * for "skip functions and run the binary", which keeps `cc` an escape hatch.
 *
 * Naming the wrapper `claude` (rather than a new alias) is deliberate — it is
 * what the VS Code extension types into the terminal, so mappings apply there
 * too. Two properties make shadowing it safe:
 *
 * 1. No recursion. `ccswap run` resolves the real binary with `shutil.which`
 *    and `execvpe`s it directly, never through a shell, and fish functions are
 *    not inherited by child processes.
 * 2. No behavior change outside mapped directories. `ccswap run` with no
 *    mapping for the cwd is documented as equivalent to typing `claude`.
 */

import { copyFile, mkdir, readFile, rename, unlink, writeFile } from "fs/promises";
import { homedir } from "os";
import { join } from "path";

const FUNCTIONS_DIR = join(homedir(), ".config", "fish", "functions");

export const FISH_FUNCTION_PATH = join(FUNCTIONS_DIR, "claude.fish");
export const CC_FUNCTION_PATH = join(FUNCTIONS_DIR, "cc.fish");

/** Where a pre-existing `cc` is parked so removal can put it back verbatim. */
const CC_BACKUP_PATH = join(FUNCTIONS_DIR, "cc.fish.pre-ccswap");

/** Marker so we only ever overwrite or remove a function we wrote. */
const MARKER = "# managed by the ccswap Raycast extension";

export function fishFunctionBody(ccswapPath: string): string {
  return `${MARKER}
# Routes \`claude\` through ccswap so the account follows this directory's
# mapping (see: ccswap map). Outside a mapped directory this behaves exactly
# like running claude directly.
#
# --share-history keeps one unified conversation history across accounts:
# without it each account accumulates its own projects/ and history.jsonl, so
# switching accounts would hide past conversations. It is a ccswap flag, so it
# sits before the \`--\` that hands the remaining arguments to claude.
function claude --wraps=claude --description 'claude via ccswap run'
    ${ccswapPath} run --share-history -- $argv
end
`;
}

export function ccFunctionBody(): string {
  return `${MARKER}
# The unmapped escape hatch: \`command\` skips the \`claude\` function above and
# runs the real binary, so \`cc\` always uses whichever account is globally
# active regardless of the current directory's mapping.
function cc --wraps=claude --description 'claude, bypassing ccswap mapping'
    command claude $argv
end
`;
}

export type FishState = "installed" | "absent" | "foreign";

async function readOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

/**
 * Whether our integration is in place. "foreign" means a `claude.fish` exists
 * that we did not write — we neither claim nor delete it.
 */
export async function fishState(): Promise<FishState> {
  const content = await readOrNull(FISH_FUNCTION_PATH);
  if (content === null) return "absent";
  return content.includes(MARKER) ? "installed" : "foreign";
}

export async function installFishFunction(ccswapPath: string): Promise<void> {
  await mkdir(FUNCTIONS_DIR, { recursive: true });
  await writeFile(FISH_FUNCTION_PATH, fishFunctionBody(ccswapPath), "utf8");

  // Preserve a hand-written `cc` exactly once: on a re-install the backup is
  // already the user's original, and overwriting it would save our own version
  // over theirs.
  const existingCc = await readOrNull(CC_FUNCTION_PATH);
  if (existingCc !== null && !existingCc.includes(MARKER)) {
    const backup = await readOrNull(CC_BACKUP_PATH);
    if (backup === null) await copyFile(CC_FUNCTION_PATH, CC_BACKUP_PATH);
  }
  await writeFile(CC_FUNCTION_PATH, ccFunctionBody(), "utf8");
}

export async function removeFishFunction(): Promise<void> {
  if ((await fishState()) === "installed") await unlink(FISH_FUNCTION_PATH);

  // Only touch `cc` if it is ours; put the user's original back when we have it.
  const cc = await readOrNull(CC_FUNCTION_PATH);
  if (cc === null || !cc.includes(MARKER)) return;
  if ((await readOrNull(CC_BACKUP_PATH)) !== null) {
    await rename(CC_BACKUP_PATH, CC_FUNCTION_PATH);
  } else {
    await unlink(CC_FUNCTION_PATH);
  }
}
