import { Action, ActionPanel, Form, Toast, showToast, useNavigation } from "@raycast/api";
import { Account, setAlias, setIcon, unsetAlias } from "../lib/ccswap";

/**
 * Both forms defer validation to ccswap rather than reimplementing its rules
 * (alias charset and slot-number collision, icon length and whitespace) — one
 * source of truth, and the CLI's error text is already written for humans.
 */

export function SetAliasForm({ account, onDone }: { account: Account; onDone: () => void }) {
  const { pop } = useNavigation();
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save Alias"
            onSubmit={async (values: { alias: string }) => {
              const toast = await showToast({ style: Toast.Style.Animated, title: "Saving alias…" });
              try {
                const alias = values.alias.trim();
                if (alias) {
                  await setAlias(String(account.number), alias);
                } else {
                  await unsetAlias(String(account.number));
                }
                toast.style = Toast.Style.Success;
                toast.title = alias ? `Alias set to ${alias}` : "Alias removed";
                onDone();
                pop();
              } catch (e) {
                toast.style = Toast.Style.Failure;
                toast.title = "Could not save alias";
                toast.message = (e as Error).message;
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Description title="Account" text={`${account.number}: ${account.email}`} />
      <Form.TextField
        id="alias"
        title="Alias"
        placeholder="work"
        defaultValue={account.alias ?? ""}
        info="Letters, digits, '.', '-' and '_'. Not purely numeric. Leave empty to remove. An alias works anywhere a slot number or email does."
      />
    </Form>
  );
}

export function SetIconForm({ account, onDone }: { account: Account; onDone: () => void }) {
  const { pop } = useNavigation();
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save Icon"
            onSubmit={async (values: { icon: string }) => {
              const toast = await showToast({ style: Toast.Style.Animated, title: "Saving icon…" });
              try {
                await setIcon(String(account.number), values.icon.trim());
                toast.style = Toast.Style.Success;
                toast.title = `Icon set to ${values.icon.trim()}`;
                onDone();
                pop();
              } catch (e) {
                toast.style = Toast.Style.Failure;
                toast.title = "Could not save icon";
                toast.message = (e as Error).message;
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Description title="Account" text={`${account.number}: ${account.email}`} />
      <Form.TextField
        id="icon"
        title="Icon"
        placeholder="💼"
        defaultValue={account.icon ?? ""}
        info="A single emoji, no whitespace. Shown in the menu bar title and account list. Decoration only — it is never accepted as an account identifier."
      />
    </Form>
  );
}
