import { useEffect, useState } from "react";
import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Form,
  Icon,
  List,
  Toast,
  confirmAlert,
  open,
  showToast,
  useNavigation,
} from "@raycast/api";
import { Account, Mapping, addMapping, listAccounts, listMappings, removeMapping } from "./lib/ccswap";
import { accountLabel } from "./lib/display";

export default function Command() {
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  async function reload() {
    setLoading(true);
    try {
      // Accounts are fetched with a lax freshness bar: this view needs their
      // names, not their usage, and there is no reason to spend API calls on
      // percentages nobody is looking at here.
      const [maps, payload] = await Promise.all([listMappings(), listAccounts(3600)]);
      setMappings(maps);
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
    return (
      <List>
        <List.EmptyView
          icon={{ source: Icon.Warning, tintColor: Color.Red }}
          title="Could not read mappings"
          description={error.message}
        />
      </List>
    );
  }

  return (
    <List isLoading={loading} searchBarPlaceholder="Search mapped directories…">
      <List.Section title="Directory mappings" subtitle={`${mappings.length}`}>
        {mappings.map((mapping) => (
          <List.Item
            key={mapping.path}
            icon={
              mapping.accountNumber === null ? { source: Icon.Warning, tintColor: Color.Orange } : Icon.Folder
            }
            title={mapping.path.replace(process.env.HOME ?? "", "~")}
            subtitle={
              mapping.accountNumber === null
                ? `${mapping.email} (account removed)`
                : `${mapping.icon ? `${mapping.icon} ` : ""}${mapping.alias || mapping.email}`
            }
            accessories={mapping.accountNumber !== null ? [{ text: `slot ${mapping.accountNumber}` }] : []}
            actions={
              <ActionPanel>
                <Action.Push
                  title="Map a Folder…"
                  icon={Icon.PlusCircle}
                  target={<AddMappingForm accounts={accounts} onDone={reload} />}
                />
                <Action title="Open Folder" icon={Icon.Finder} onAction={() => open(mapping.path)} />
                <Action
                  title="Remove Mapping"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  shortcut={{ modifiers: ["ctrl"], key: "x" }}
                  onAction={async () => {
                    const confirmed = await confirmAlert({
                      title: "Remove mapping?",
                      message: `${mapping.path} will fall back to the globally active account.`,
                      primaryAction: { title: "Remove", style: Alert.ActionStyle.Destructive },
                    });
                    if (!confirmed) return;
                    await removeMapping(mapping.path);
                    reload();
                  }}
                />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>

      {!loading && mappings.length === 0 && (
        <List.EmptyView
          icon={Icon.Folder}
          title="No directory mappings"
          description="Map a directory to an account so ccswap run picks it automatically."
          actions={
            <ActionPanel>
              <Action.Push
                title="Map a Folder…"
                icon={Icon.PlusCircle}
                target={<AddMappingForm accounts={accounts} onDone={reload} />}
              />
            </ActionPanel>
          }
        />
      )}
    </List>
  );
}

function AddMappingForm({ accounts, onDone }: { accounts: Account[]; onDone: () => void }) {
  const { pop } = useNavigation();
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save Mapping"
            onSubmit={async (values: { account: string; paths: string[] }) => {
              const path = values.paths?.[0];
              if (!path) {
                await showToast({ style: Toast.Style.Failure, title: "Pick a folder first" });
                return;
              }
              const toast = await showToast({ style: Toast.Style.Animated, title: "Saving mapping…" });
              try {
                await addMapping(values.account, path);
                toast.style = Toast.Style.Success;
                toast.title = "Mapping saved";
                onDone();
                pop();
              } catch (e) {
                toast.style = Toast.Style.Failure;
                toast.title = "Could not save mapping";
                toast.message = (e as Error).message;
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Dropdown id="account" title="Account">
        {accounts.map((account) => (
          <Form.Dropdown.Item
            key={account.number}
            value={String(account.number)}
            title={`${account.number}: ${accountLabel(account)}`}
            icon={account.icon || undefined}
          />
        ))}
      </Form.Dropdown>
      <Form.FilePicker
        id="paths"
        title="Directory"
        allowMultipleSelection={false}
        canChooseDirectories
        canChooseFiles={false}
      />
    </Form>
  );
}
