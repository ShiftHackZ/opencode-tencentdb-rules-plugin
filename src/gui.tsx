import {
  Command,
  MenuItem,
  Panel,
  Plugin,
  SettingsPage,
  usePlugin,
  type Context,
  type MountedSession,
} from "@opencode/plugin/gui";
import { createResource, createSignal, For, Show } from "solid-js";
import {
  Rules,
  fields,
  ruleBundle,
  type Rule,
  type RuleList,
  type Scope,
} from "./rpc.js";

const settings = "standing-rules";
const projectTab = {
  id: "project",
  title: "Project Rules",
  closable: "compact" as const,
};

const globalRulesCache = new WeakMap<Context, RuleList>();

function errorMessage(error: unknown, fallback: string) {
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return fallback;
}

function RulesLoadHistory(props: { session: MountedSession }) {
  const { ui } = usePlugin();
  const [history, { refetch }] = createResource(() =>
    props.session.server.client
      .rpc(Rules)
      .history(
        { sessionID: props.session.id },
        { location: { directory: props.session.directory } },
      ),
  );

  return (
    <ui.SettingsSection
      title="Rules Load History"
      footer="Shows the last 10 changes to the exact rules supplied by TencentDB. Consecutive identical loads share a snapshot."
    >
      <ui.SettingsRow title="Snapshots">
        <ui.Button busy={history.loading} onClick={() => void refetch()}>
          Refresh history
        </ui.Button>
      </ui.SettingsRow>
      <Show when={history.error}>
        <p role="alert">
          {errorMessage(history.error, "Could not load rule history.")}
        </p>
      </Show>
      <Show when={!history.error && history()}>
        {(entries) => (
          <>
            <Show when={!entries().length}>
              <p>No rule loads recorded yet.</p>
            </Show>
            <For each={entries()}>
              {(entry, index) => (
                <details open={index() === 0} style={{ padding: "8px 12px" }}>
                  <summary>
                    {new Date(entry.time).toLocaleString()} · {entry.kind}
                  </summary>
                  <Show when={entry.project}>
                    <p>{entry.project}</p>
                  </Show>
                  <pre
                    style={{
                      "white-space": "pre-wrap",
                      "overflow-wrap": "anywhere",
                    }}
                  >
                    {entry.text}
                  </pre>
                </details>
              )}
            </For>
          </>
        )}
      </Show>
    </ui.SettingsSection>
  );
}

function RulesEditor(props: { scope: Scope; session?: MountedSession }) {
  const ctx = usePlugin();
  const ui = ctx.ui;
  const input = { scope: props.scope };
  const rpc = () => (props.session?.server.client ?? ctx.client).rpc(Rules);
  const options = props.session
    ? { location: { directory: props.session.directory } }
    : undefined;
  const [view, { refetch, mutate }] = createResource(
    async () => {
      const result = await rpc().list(input, options);
      if (props.scope === "global") globalRulesCache.set(ctx, result);
      return result;
    },
    {
      initialValue:
        props.scope === "global" ? globalRulesCache.get(ctx) : undefined,
    },
  );
  const [editing, setEditing] = createSignal<{ rule?: Rule }>();
  const [title, setTitle] = createSignal("");
  const [body, setBody] = createSignal("");
  const [isBusy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [shouldShowHistory, setShowHistory] = createSignal(false);

  function edit(rule?: Rule) {
    setError("");
    setNotice("");
    setTitle(rule?.title ?? "");
    setBody(rule?.body ?? "");
    setEditing({ rule });
  }

  async function run(action: () => Promise<RuleList>) {
    setBusy(true);
    setError("");
    try {
      const result = await action();
      if (props.scope === "global") globalRulesCache.set(ctx, result);
      mutate(result);
      setEditing(undefined);
      setNotice("TencentDB rules updated.");
    } catch (cause) {
      setError(errorMessage(cause, "Could not save the change."));
    } finally {
      setBusy(false);
    }
  }

  async function exportRules(isLegacy = false) {
    setBusy(true);
    setError("");
    try {
      const bundle = await (isLegacy
        ? rpc().exportLegacyBundle({}, options)
        : rpc().exportBundle({}, options));
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(bundle, null, 2)], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `opencode-rules-${isLegacy ? "legacy-" : ""}${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (cause) {
      setError(errorMessage(cause, "Could not export rules."));
    } finally {
      setBusy(false);
    }
  }

  async function importRules(file: File) {
    setError("");
    setNotice("");
    try {
      const bundle = ruleBundle.parse(JSON.parse(await file.text()));
      const count =
        bundle.global.length +
        bundle.projects.reduce((sum, project) => sum + project.rules.length, 0);
      if (
        !(await ctx.dialogs.confirm({
          title: `Import ${count} rules?`,
          description: `Merge ${bundle.global.length} global rules and this project's rules into TencentDB. Matching sources will be updated. Other project scopes must be imported from their own sessions.`,
          confirm: "Import rules",
        }))
      )
        return;
      setBusy(true);
      const result = await rpc().importBundle(bundle, options);
      setNotice(
        `Imported ${result.added} rules, updated ${result.updated}, unchanged ${result.unchanged}.`,
      );
      await refetch();
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          "Could not import rules. Choose a valid OpenCode rules JSON file.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const draft = editing();
    if (!draft || isBusy()) return;
    const parsed = fields.safeParse({ title: title(), body: body() });
    if (!parsed.success) {
      setError(
        "Enter a single-line title of up to 160 characters and Markdown of up to 16,384 characters.",
      );
      return;
    }
    const { rule } = draft;
    void run(() =>
      rule
        ? rpc().update(
            { ...input, ...parsed.data, id: rule.id, revision: rule.revision },
            options,
          )
        : rpc().create({ ...input, ...parsed.data }, options),
    );
  }

  async function remove(rule: Rule) {
    if (
      !(await ctx.dialogs.confirm({
        title: `Delete “${rule.title}”?`,
        description: `This rule will stop applying to ${props.scope === "global" ? "all projects" : "this project"}.`,
        confirm: "Delete rule",
        danger: true,
      })) ||
      isBusy()
    )
      return;
    await run(() =>
      rpc().delete({ ...input, id: rule.id, revision: rule.revision }, options),
    );
  }

  const heading = props.scope === "global" ? "Global Rules" : "Project Rules";
  return (
    <ui.SettingsLayout
      title={heading}
      description={
        props.scope === "global"
          ? "TencentDB standing instructions for all projects. TencentDB is the only rule store and injector."
          : "TencentDB standing instructions for this project. Archived local rules are not applied."
      }
      actions={
        <div style={{ display: "flex", gap: "8px" }}>
          <Show when={props.session}>
            <ui.Button onClick={() => setShowHistory(!shouldShowHistory())}>
              {shouldShowHistory() ? "Hide history" : "Load history"}
            </ui.Button>
          </Show>
          <ui.Button
            onClick={() => void refetch()}
            disabled={isBusy()}
            busy={view.loading}
          >
            Refresh
          </ui.Button>
        </div>
      }
    >
      <Show when={shouldShowHistory() && props.session}>
        {(session) => <RulesLoadHistory session={session()} />}
      </Show>
      <Show when={error() || view.error}>
        <p role="alert">
          {error() ||
            errorMessage(view.error, "Could not load rules. Refresh to retry.")}
        </p>
      </Show>
      <Show when={notice()}>
        <p role="status">{notice()}</p>
      </Show>
      <ui.SettingsSection
        title="Import and export"
        footer="Current exports include TencentDB global rules and this project. The legacy archive contains all original local scopes, retained for migration and conflict review."
      >
        <ui.SettingsRow title="Export rules">
          <ui.Button
            onClick={() => void exportRules()}
            disabled={isBusy() || !!view.error}
          >
            Download JSON
          </ui.Button>
        </ui.SettingsRow>
        <ui.SettingsRow title="Read-only legacy archive">
          <ui.Button onClick={() => void exportRules(true)} disabled={isBusy()}>
            Download legacy rules
          </ui.Button>
        </ui.SettingsRow>
        <ui.SettingsRow title="Import rules">
          <input
            type="file"
            accept=".json,application/json"
            aria-label="Import rules JSON"
            disabled={isBusy() || !!view.error}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void importRules(file);
            }}
          />
        </ui.SettingsRow>
      </ui.SettingsSection>
      <Show when={!view.error && view()}>
        {(data) => (
          <ui.SettingsSection
            title="Standing rules"
            footer={data().project ?? undefined}
          >
            <ui.SettingsRow
              title={
                data().rules.length
                  ? `${data().rules.length} saved`
                  : "No rules saved"
              }
            >
              <ui.Button
                onClick={() => edit()}
                disabled={
                  isBusy() ||
                  !!editing() ||
                  view.loading ||
                  (props.scope === "project" && !data().project)
                }
              >
                Add rule
              </ui.Button>
            </ui.SettingsRow>
            <For each={data().rules}>
              {(rule) => (
                <ui.SettingsRow title={rule.title} description={rule.source}>
                  <ui.Menu
                    label={`Manage ${rule.title}`}
                    disabled={isBusy() || !!editing() || view.loading}
                    items={[
                      { label: "View or edit…", onSelect: () => edit(rule) },
                      { label: "Delete…", onSelect: () => void remove(rule) },
                    ]}
                  />
                </ui.SettingsRow>
              )}
            </For>
          </ui.SettingsSection>
        )}
      </Show>
      <Show when={editing()}>
        {(draft) => (
          <ui.SettingsSection title={draft().rule ? "Edit rule" : "Add rule"}>
            <ui.SettingsRow title="Title">
              <ui.TextInput
                label="Rule title"
                value={title()}
                onInput={setTitle}
                disabled={isBusy()}
              />
            </ui.SettingsRow>
            <label style={{ display: "grid", gap: "8px", padding: "12px" }}>
              Instructions (Markdown)
              <textarea
                rows={8}
                value={body()}
                onInput={(event) => setBody(event.currentTarget.value)}
                disabled={isBusy()}
                style={{
                  width: "100%",
                  padding: "8px",
                  border: "1px solid currentColor",
                  "border-radius": "4px",
                  resize: "vertical",
                }}
              />
            </label>
            <ui.SettingsRow title="Save changes">
              <div style={{ display: "flex", gap: "8px" }}>
                <ui.Button
                  disabled={isBusy()}
                  onClick={() => {
                    setEditing(undefined);
                    setError("");
                  }}
                >
                  Cancel
                </ui.Button>
                <ui.Button
                  variant="contrast"
                  busy={isBusy()}
                  disabled={view.loading}
                  onClick={save}
                >
                  Save rule
                </ui.Button>
              </div>
            </ui.SettingsRow>
          </ui.SettingsSection>
        )}
      </Show>
    </ui.SettingsLayout>
  );
}

export default Plugin.define({
  setup(ctx) {
    const openProject = () => {
      const session = ctx.sessions.current();
      if (session?.server.local)
        ctx.layout.open(`${ctx.id}:${projectTab.id}`, session);
    };

    ctx.add(SettingsPage, {
      id: settings,
      title: "Rules",
      icon: "file-tree",
      render: () => <RulesEditor scope="global" />,
    });
    ctx.add(Command, {
      id: "global",
      title: "Open Global Rules",
      run: () => ctx.layout.settings(settings),
    });
    ctx.add(Command, (): Command => ({
      id: "project",
      title: "Open Project Rules",
      enabled: !!ctx.sessions.current()?.server.local,
      run: openProject,
    }));
    ctx.add(MenuItem, (): MenuItem | undefined => {
      const session = ctx.sessions.current();
      if (!session?.server.local) return undefined;
      return {
        menu: "session.panel",
        id: "project",
        title: "Project Rules",
        icon: "checklist",
        run: openProject,
        opened:
          ctx.layout.state(`${ctx.id}:${projectTab.id}`, session) !== "closed",
      };
    });
    ctx.add(Panel, {
      id: "project",
      region: "side",
      width: 500,
      list: ({ open, session }) =>
        session.server.local && open.includes(projectTab.id)
          ? [projectTab]
          : [],
      render: (props) => (
        <div
          style={{
            height: "100%",
            "min-height": "0",
            "overflow-y": "auto",
            "overscroll-behavior": "contain",
          }}
        >
          <RulesEditor scope="project" session={props.session} />
        </div>
      ),
    });
  },
});
