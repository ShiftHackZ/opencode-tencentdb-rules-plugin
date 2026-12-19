import ui from "@opencode/ui";
import { localRpc, type Rule, type RuleList, type Snapshot } from "./rpc";
import { transfer } from "./transfer";

export function rulesEditor(
  ctx: WindowContext,
  session?: Pick<PanelProps, "sessionId" | "directory">,
) {
  const scope = session ? "project" : "global";
  const rpc = localRpc(ctx, session?.directory);
  const changed = ctx.CreateSignal<[]>();
  const title = ctx.CreateEditor(),
    body = ctx.CreateEditor();
  title.SetText("");
  body.SetText("");
  let list: RuleList | undefined,
    draft: Rule | undefined,
    history: Snapshot[] | undefined;
  let isBusy = false,
    isEditing = false,
    isShowingHistory = false;
  let notice = "",
    error = "";
  const expanded = new Set<number>();
  const files = transfer(ctx, rpc, changed, run, reload, session?.directory);

  async function run(action: () => Promise<string>) {
    if (isBusy) return;
    isBusy = true;
    error = notice = "";
    changed.Fire();
    try {
      notice = await action();
    } catch (cause) {
      error = String(cause);
    } finally {
      isBusy = false;
      changed.Fire();
    }
  }
  async function reload() {
    list = await rpc<RuleList>("list", { scope });
  }
  function refresh() {
    return run(async () => {
      await reload();
      return "";
    });
  }
  function edit(rule?: Rule) {
    draft = rule;
    title.SetText(rule?.title ?? "");
    body.SetText(rule?.body ?? "");
    isEditing = true;
    notice = error = "";
    changed.Fire();
  }
  function cancel() {
    isEditing = false;
    draft = undefined;
    title.SetText("");
    body.SetText("");
    error = "";
    changed.Fire();
  }
  function save() {
    if (!isEditing) return;
    const input = {
      scope,
      title: title.Text().trim(),
      body: body.Text().trim(),
    };
    return run(async () => {
      if (
        !input.title ||
        input.title.length > 160 ||
        /[\r\n]/.test(input.title) ||
        !input.body ||
        input.body.length > 16384
      )
        throw new Error(
          "Enter a single-line title (1–160 characters) and Markdown instructions (1–16,384 characters).",
        );
      list = draft
        ? await rpc<RuleList>("update", {
            ...input,
            id: draft.id,
            revision: draft.revision,
          })
        : await rpc<RuleList>("create", input);
      cancel();
      return "Rule saved.";
    });
  }
  async function manage(rule: Rule, key: string) {
    const choice = await ctx.GetService("Menu").OpenAsync({
      anchorKey: key,
      align: "end",
      items: [
        { id: "edit", title: "View or edit…" },
        { id: "delete", title: "Delete…", danger: true },
      ],
    });
    if (choice === "edit") edit(rule);
    if (
      choice === "delete" &&
      (await ctx.GetService("Dialog").ConfirmAsync({
        title: `Delete “${rule.title}”?`,
        body: `This rule will stop applying to ${session ? "this project" : "all projects"}.`,
        destructive: true,
        confirmLabel: "Delete",
      }))
    )
      await run(async () => {
        list = await rpc<RuleList>("delete", {
          scope,
          id: rule.id,
          revision: rule.revision,
        });
        return "Rule deleted.";
      });
  }
  function loadHistory() {
    if (!session) return;
    return run(async () => {
      history = await rpc<Snapshot[]>("history", {
        sessionID: session.sessionId,
      });
      expanded.clear();
      expanded.add(0);
      return "";
    });
  }
  function snapshots() {
    return ui.col({ gap: 8, w: "full" }, [
      ui.settingsList({ title: "Rules Load History" }, [
        ui.settingsRow(
          {
            id: "snapshots",
            title: "Snapshots",
            description:
              "Last 10 changes to the exact rules supplied by TencentDB. Consecutive identical loads share a snapshot.",
          },
          ui.button({
            text: "Refresh history",
            disabled: isBusy,
            onPress: loadHistory,
          }),
        ),
      ]),
      history?.length === 0 && ui.text("No rule loads recorded yet."),
      ...(history ?? []).map((item, index) =>
        ui.collapsible(
          {
            key: `snapshot-${index}`,
            title: `${new Date(item.time).toLocaleString()} · ${item.kind}`,
            open: expanded.has(index),
            onToggle: () => {
              if (expanded.has(index)) expanded.delete(index);
              else expanded.add(index);
              changed.Fire();
            },
          },
          expanded.has(index)
            ? [
                ui.text(item.project, { wrap: true, color: "text-weak" }),
                ui.text(item.text, { wrap: true, selectable: true }),
              ]
            : [],
        ),
      ),
    ]);
  }
  function render(view: View) {
    return view.Memo(
      scope,
      `${session?.sessionId}:${changed.Version()}:${title.Version()}:${body.Version()}:${files.version()}`,
      () =>
        ui.col(
          {
            w: "full",
            gap: 14,
            ...(session ? { h: "full" as const, scrollY: true, pad: 14 } : {}),
          },
          [
            session &&
              ui.text(
                "TencentDB standing instructions for this project. Archived local rules are inactive.",
                { wrap: true },
              ),
            !isEditing &&
              ui.row({ gap: 8 }, [
                ui.button({
                  text: "Refresh",
                  disabled: isBusy,
                  onPress: refresh,
                }),
                session &&
                  ui.button({
                    text: isShowingHistory ? "Hide history" : "Load history",
                    disabled: isBusy,
                    onPress: () => {
                      isShowingHistory = !isShowingHistory;
                      changed.Fire();
                      if (isShowingHistory) return loadHistory();
                    },
                  }),
                ui.button({
                  text: "Add rule",
                  variant: "contrast",
                  disabled: isBusy || !list || (!!session && !list.project),
                  onPress: () => edit(),
                }),
              ]),
            error &&
              ui.text(error, {
                role: "alert",
                color: "status-danger",
                wrap: true,
              }),
            notice && ui.text(notice, { role: "status", wrap: true }),
            isEditing
              ? ui.col({ w: "full", gap: 10 }, [
                  ui.text(draft ? "Edit rule" : "Add rule", {
                    role: "heading",
                  }),
                  ui.text("Title"),
                  ui.field({
                    key: "title",
                    editor: title,
                    w: "full",
                    label: "Rule title",
                    disabled: isBusy,
                  }),
                  ui.text("Instructions (Markdown)"),
                  ui.field({
                    key: "body",
                    editor: body,
                    w: "full",
                    label: "Instructions (Markdown)",
                    multiline: true,
                    mono: true,
                    minH: 200,
                    maxH: 380,
                    disabled: isBusy,
                    onSubmit: save,
                  }),
                  ui.row({ gap: 8 }, [
                    ui.button({
                      text: "Cancel",
                      disabled: isBusy,
                      onPress: cancel,
                    }),
                    ui.button({
                      text: "Save rule",
                      variant: "contrast",
                      disabled: isBusy,
                      onPress: save,
                    }),
                  ]),
                ])
              : ui.col({ w: "full", gap: 12 }, [
                  isShowingHistory && snapshots(),
                  files.render(isBusy),
                  list?.project &&
                    ui.text(list.project, { wrap: true, color: "text-weak" }),
                  list &&
                    ui.settingsList(
                      { title: `Standing rules · ${list.rules.length} saved` },
                      list.rules.length
                        ? list.rules.map((rule, index) => {
                            const key = `rule-${index}`;
                            return ui.settingsRow(
                              {
                                id: key,
                                title: rule.title,
                                description: rule.source,
                              },
                              ui.button({
                                key,
                                label: `Manage ${rule.title}`,
                                text: "Manage",
                                disabled: isBusy,
                                onPress: () => manage(rule, key),
                              }),
                            );
                          })
                        : [
                            ui.settingsRow({
                              id: "empty",
                              title: "No rules saved",
                            }),
                          ],
                    ),
                ]),
          ],
        ),
    );
  }
  return {
    render,
    refresh,
    reset: () => {
      cancel();
      files.reset();
    },
  };
}
