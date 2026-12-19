# TencentDB Rules for OpenCode V2

Edit global and project rules in OpenCode Desktop. This plugin is the editor.
[TencentDB Memory](https://github.com/ShiftHackZ/opencode-tencentdb-plugin) stores the rules and
supplies them to the agent.

## Quick install

On OpenCode Desktop 2.6.4, [set up TencentDB Memory 0.2.0](https://github.com/ShiftHackZ/opencode-tencentdb-plugin#quick-install)
first. Then install Rules from [npm](https://www.npmjs.com/package/@morozinc/opencode-tencentdb-rules-plugin):

```sh
opencode plugin add @morozinc/opencode-tencentdb-rules-plugin@0.2.0
```

Enable both plugins when prompted. The Rune editor uses `server-rpc` for
rules and history and `workspace-write` for exporting JSON.

## Usage

- Open **Settings > Rules** or run **Open Global Rules** for instructions that
  apply across projects.
- Open **Project Rules** in a session’s side panel or run **Open Project Rules**
  for instructions specific to that project.
- Choose **Add rule** and enter a title and Markdown instructions. Use the
  rule’s menu to view, edit, or delete it.

![Project Rules panel with a saved rule for the demo weather widget](docs/screenshots/project-rules.png)

**Load history** shows the exact rules TencentDB supplied to the session. It
keeps the last ten changes and groups consecutive identical loads.

Edits and deletions use the revision you opened. Imported source metadata
stays outside the editable body. Editing requires TencentDB, and a
projectless session can only add global rules.

### Import and export

**Download JSON** in Project Rules exports global rules and the current project's rules.
Global Settings exports and imports global rules only. Use Project Rules to import
a combined bundle.
**Import rules** merges those scopes and updates matching source paths. Open
the target project before importing its rules. Imports apply one rule at a
time, so a failure can leave an earlier rule saved. Desktop confines file
reads to the active workspace. Use **Choose file** there, or **Paste JSON**
for an export stored elsewhere, including Downloads. Review the counts before
confirming the import.

**Download legacy rules** exports the read-only archive, including all original
project scopes, even if TencentDB is unavailable. Archived rules are inactive.
Compare them with the current rules before importing. For a `source:` or `id:`
scope, identify the original project directory first. Resolve conflicting
copies before importing them.

## Build from source

Clone both repositories into the same parent directory. Complete the
[Memory source setup](https://github.com/ShiftHackZ/opencode-tencentdb-plugin#build-from-source)
including runtime preparation. Then run these commands in the Rules checkout:

```sh
npm ci
npm run build
npm run check
```

Register both plugin directories in the global `~/.config/opencode/opencode.json(c)`, preserving other entries:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "/absolute/path/to/opencode-tencentdb-plugin",
    "/absolute/path/to/opencode-tencentdb-rules-plugin",
  ],
}
```

If you change the RPC contract, rebuild both plugins. Rules bundles it into
its server.

Agents use TencentDB’s `tdai_rules_read`, `tdai_global_rule_write/delete`, and
`tdai_project_rule_write/delete`. TencentDB also handles revision checks,
rule loading, and write permissions. OpenCode still manages repository
`AGENTS.md` and `CLAUDE.md`. The old `rules_*` tools and their history are
only relevant when reading pre-upgrade sessions.

## License and credits

[MIT License](LICENSE). Developed by [Moroz Inc.](https://moroz.cc).

This project is not affiliated with OpenCode or Anomaly.
