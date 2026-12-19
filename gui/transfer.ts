import ui from "@opencode/ui";
import type { localRpc } from "./rpc";

interface Bundle {
  format: string;
  version: number;
  global: object[];
  projects: { project: string; rules: object[] }[];
}

export function transfer(
  ctx: WindowContext,
  rpc: ReturnType<typeof localRpc>,
  changed: ScriptSignal,
  run: (action: () => Promise<string>) => void,
  reload: () => Promise<void>,
  directory?: string,
) {
  const workspace = ctx.GetService("Workspace");
  const editor = ctx.CreateEditor();
  editor.SetText("");
  let isImporting = false;
  function reset() {
    isImporting = false;
    editor.SetText("");
    changed.Fire();
  }
  async function download(isLegacy: boolean) {
    const bundle = await rpc<Bundle>(
      isLegacy ? "exportLegacyBundle" : "exportBundle",
    );
    if (!isLegacy && !directory) bundle.projects = [];
    const name = `opencode-rules-${isLegacy ? "legacy-" : ""}${new Date().toISOString().slice(0, 10)}.json`;
    const result = await workspace.SaveDownloadAsync(
      name,
      JSON.stringify(bundle, null, 2),
    );
    if (!result.path)
      throw new Error(result.error || "Could not export rules.");
    return `Saved ${result.path}`;
  }
  async function importRules(text: string) {
    let bundle: Bundle;
    try {
      bundle = JSON.parse(text);
      if (
        bundle.format !== "opencode-rules" ||
        bundle.version !== 1 ||
        !Array.isArray(bundle.global) ||
        !Array.isArray(bundle.projects) ||
        bundle.projects.some((group) => !Array.isArray(group.rules))
      )
        throw new Error();
    } catch {
      throw new Error(
        "Choose a valid OpenCode rules JSON file or paste the exported JSON.",
      );
    }
    if (!directory && bundle.projects.length)
      throw new Error(
        "Open Project Rules in the target session to import a bundle containing project rules.",
      );
    const count =
      bundle.global.length +
      bundle.projects.reduce((total, item) => total + item.rules.length, 0);
    if (
      !(await ctx.GetService("Dialog").ConfirmAsync({
        title: `Import ${count} rules?`,
        body: `Merge ${bundle.global.length} global rules and ${count - bundle.global.length} project rules into TencentDB. Matching sources will be updated. Other projects must be imported from their own sessions.`,
        confirmLabel: "Import rules",
      }))
    )
      return "";
    // The existing server contract validates every rule and project before writing.
    const result = await rpc<{
      added: number;
      updated: number;
      unchanged: number;
    }>("importBundle", bundle);
    reset();
    await reload();
    return `Imported ${result.added} rules, updated ${result.updated}, unchanged ${result.unchanged}.`;
  }
  async function pick() {
    const paths = await workspace.PickFileAsync({
      title: "Import OpenCode rules",
      extensions: ["json"],
    });
    if (!paths?.length) return "";
    const file = await workspace.ReadFileAsync(paths[0]);
    if (file.text === undefined) {
      isImporting = true;
      throw new Error(
        "Desktop can only read a file inside the active workspace. Paste the exported JSON below or choose a file in your project.",
      );
    }
    return importRules(file.text);
  }
  function render(disabled: boolean) {
    return ui.col({ w: "full", gap: 10 }, [
      ui.settingsList({ title: "Import and export" }, [
        ui.settingsRow(
          {
            id: "export",
            title: "Export rules",
            description: directory
              ? "Global rules and rules for this project."
              : "Global rules only. Use Project Rules in a session for a combined export.",
          },
          ui.button({
            text: "Download JSON",
            disabled,
            onPress: () => run(() => download(false)),
          }),
        ),
        ui.settingsRow(
          {
            id: "legacy",
            title: "Read-only legacy archive",
            description:
              "All original local scopes, retained for migration and conflict review.",
          },
          ui.button({
            text: "Download legacy rules",
            disabled,
            onPress: () => run(() => download(true)),
          }),
        ),
        ui.settingsRow(
          {
            id: "import",
            title: "Import rules",
            description:
              "Choose a workspace file or paste JSON from an export.",
          },
          ui.row({ gap: 6 }, [
            ui.button({
              text: "Choose file",
              disabled,
              onPress: () => run(pick),
            }),
            ui.button({
              text: isImporting ? "Cancel" : "Paste JSON",
              disabled,
              onPress: () => {
                if (isImporting) reset();
                else {
                  isImporting = true;
                  changed.Fire();
                }
              },
            }),
          ]),
        ),
      ]),
      isImporting &&
        ui.field({
          key: "bundle",
          label: "Rules JSON",
          editor,
          multiline: true,
          mono: true,
          w: "full",
          minH: 140,
          maxH: 270,
          disabled,
        }),
      isImporting &&
        ui.button({
          text: "Import rules",
          disabled: disabled || !editor.Text().trim(),
          onPress: () => run(() => importRules(editor.Text())),
        }),
    ]);
  }
  return { render, reset, version: () => editor.Version() };
}
