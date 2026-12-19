import plugin from "@opencode/plugin";
import { rulesEditor } from "./editor";

export default plugin.defineWindow((ctx) => {
  const app = ctx.GetService("App"),
    sessions = ctx.GetService("Sessions"),
    layout = ctx.GetService("Layout");
  const page = "standing-rules";
  const globalPage = rulesEditor(ctx);
  let isSettingsOpen = false;
  const projects = new Map<string, ReturnType<typeof rulesEditor>>();
  type Scope = Pick<PanelProps, "sessionId" | "directory">;
  const changed = ctx.CreateSignal();
  const key = (props: Scope) =>
    JSON.stringify([props.sessionId, props.directory]);
  const isLocal = (sessionId?: string) =>
    ctx.GetService("Servers").Endpoint("local")?.sameMachine === true &&
    (sessionId ? sessions.Get(sessionId) : sessions.Routed())?.serverId ===
      "local";
  function open() {
    if (isLocal()) layout.OpenPanel("project");
  }
  function focus(props: Scope) {
    if (!props.directory || !isLocal(props.sessionId)) return;
    const tab = key(props);
    if (!projects.has(tab)) projects.set(tab, rulesEditor(ctx, props));
    task.spawn(projects.get(tab)!.refresh);
    changed.Fire();
  }
  function restore() {
    const session = sessions.Routed();
    if (!session || !isLocal()) return;
    const props = { sessionId: session.id, directory: session.directory };
    for (const [tab, editor] of projects) {
      if (JSON.parse(tab)[0] === session.id && key(props) !== tab) {
        editor.reset();
        projects.delete(tab);
      }
    }
    if (
      ["visible", "selected"].includes(layout.PanelState("project", session.id))
    )
      focus(props);
  }
  app.RouteChanged.Connect(({ settingsPage }) => {
    if (!isSettingsOpen || settingsPage === `${ctx.id}.${page}`) return;
    isSettingsOpen = false;
    globalPage.reset();
  });
  ctx.AddSettingsPage({
    id: page,
    title: "Rules",
    icon: "file-tree",
    description: "Global TencentDB standing instructions for all projects.",
    render: (view) => {
      // A page can first render after the route notification has already fired.
      if (!isSettingsOpen) {
        isSettingsOpen = true;
        task.defer(() => {
          if (isSettingsOpen) return globalPage.refresh();
        });
      }
      return globalPage.render(view);
    },
  });
  ctx.AddCommand({
    id: "global",
    title: "Open Global Rules",
    run: () => layout.OpenSettings(page),
  });
  ctx.AddCommand({
    id: "project",
    title: "Open Project Rules",
    requiresSession: true,
    enabled: () => isLocal(),
    run: open,
  });
  ctx.AddMenuItem({
    menu: "session.panel",
    id: "project",
    title: "Project Rules",
    icon: "checklist",
    when: isLocal,
    run: open,
    opened: (sessionId) => layout.PanelState("project", sessionId) !== "closed",
  });
  ctx.AddPanel({
    id: "project",
    title: "Project Rules",
    icon: "checklist",
    launcher: false,
    width: 500,
    enabled: isLocal,
    onFocus: focus,
    onClose: (props) => {
      projects.get(key(props))?.reset();
      projects.delete(key(props));
    },
    render: (view, props) => {
      changed.Version();
      return projects.get(key(props))?.render(view);
    },
  });
  sessions.RoutedChanged.Connect(restore);
  task.spawn(restore);
});
