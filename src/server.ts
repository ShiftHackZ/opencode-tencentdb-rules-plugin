import { TencentMemory } from "@morozinc/opencode-tencentdb-plugin/rpc";
import { Plugin } from "@opencode/plugin";
import { Rules, fields, pluginID, type RuleBundle, type Scope } from "./rpc.js";
import { exportLegacyRules } from "./legacy.js";

const message = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

/** Desktop RPC facade. TencentDB alone owns agent tools and instruction injection. */
export default Plugin.define({
  id: pluginID,
  async setup(ctx) {
    const tencent = ctx.rpc(TencentMemory);
    async function backend() {
      const plugins = await ctx.plugin.list();
      if (
        !plugins.data.some(
          (plugin) =>
            plugin.id === TencentMemory.id && plugin.state.status === "active",
        )
      )
        throw new Error(
          "TencentDB is unavailable. Enable the TencentDB plugin and refresh Rules. Local rules are retained only as a read-only migration archive.",
        );
      return tencent;
    }
    const list = async (scope: Scope) => (await backend()).rulesList({ scope });

    async function exportBundle(): Promise<RuleBundle> {
      const global = await list("global");
      const project = await list("project");
      const drafts = (rules: typeof global.rules) =>
        rules.map(({ title, body, source }) => ({ title, body, source }));
      return {
        format: "opencode-rules",
        version: 1,
        global: drafts(global.rules),
        projects: project.project
          ? [{ project: project.project, rules: drafts(project.rules) }]
          : [],
      };
    }

    async function importBundle(bundle: RuleBundle) {
      if (
        bundle.projects.some(
          ({ project }) => project !== ctx.location.project.canonical,
        )
      )
        throw new Error(
          "Import contains another project. Open that project and import its rules there.",
        );
      const groups = [
        { scope: "global" as const, rules: bundle.global },
        ...bundle.projects.map(({ rules }) => ({
          scope: "project" as const,
          rules,
        })),
      ];
      if (bundle.projects.length > 1)
        throw new Error("The bundle contains duplicate projects.");
      for (const group of groups) {
        const sources = group.rules.flatMap((rule) =>
          rule.source ? [rule.source] : [],
        );
        if (new Set(sources).size !== sources.length)
          throw new Error("The bundle contains duplicate rule sources.");
        for (const rule of group.rules)
          fields.parse({ title: rule.title, body: rule.body });
      }
      let added = 0,
        updated = 0,
        unchanged = 0;
      const client = await backend();
      // All scopes and inputs are checked before writing; each write still checks its source revision.
      const inventories = await Promise.all(
        groups.map(({ scope }) => list(scope)),
      );
      if (
        groups.some(
          (group, index) =>
            group.scope === "project" &&
            group.rules.length &&
            !inventories[index].project,
        )
      )
        throw new Error("This location has no TencentDB project rule scope.");
      for (const [index, group] of groups.entries()) {
        let current = inventories[index];
        for (const incoming of group.rules) {
          const existing = current.rules.find(
            (rule) =>
              (incoming.source && rule.source === incoming.source) ||
              (rule.title === incoming.title && rule.body === incoming.body),
          );
          if (
            existing?.title === incoming.title &&
            existing.body === incoming.body
          ) {
            unchanged++;
            continue;
          }
          const input = fields.parse({
            title: incoming.title,
            body: incoming.body,
          });
          current = await client.rulesChange(
            existing
              ? {
                  action: "edit",
                  scope: group.scope,
                  ...input,
                  id: existing.id,
                  revision: existing.revision,
                }
              : { action: "add", scope: group.scope, ...input },
          );
          if (existing) updated++;
          else added++;
        }
      }
      return { added, updated, unchanged, projects: bundle.projects.length };
    }

    await ctx.rpc.register(Rules, {
      list: (input, rpc) =>
        list(input.scope).catch((cause) =>
          rpc.error("rules_error", message(cause), {}),
        ),
      create: async ({ scope, ...input }, rpc) => {
        try {
          return await (
            await backend()
          ).rulesChange({ action: "add", scope, ...input });
        } catch (cause) {
          return rpc.error("rules_error", message(cause), {});
        }
      },
      update: async ({ scope, ...input }, rpc) => {
        try {
          return await (
            await backend()
          ).rulesChange({ action: "edit", scope, ...input });
        } catch (cause) {
          return rpc.error("rules_error", message(cause), {});
        }
      },
      delete: async ({ scope, ...input }, rpc) => {
        try {
          return await (
            await backend()
          ).rulesChange({ action: "delete", scope, ...input });
        } catch (cause) {
          return rpc.error("rules_error", message(cause), {});
        }
      },
      history: async (input, rpc) => {
        try {
          return await (await backend()).rulesHistory(input);
        } catch (cause) {
          return rpc.error("rules_error", message(cause), {});
        }
      },
      exportBundle: (_, rpc) =>
        exportBundle().catch((cause) =>
          rpc.error("rules_error", message(cause), {}),
        ),
      importBundle: (input, rpc) =>
        importBundle(input).catch((cause) =>
          rpc.error("rules_error", message(cause), {}),
        ),
      exportLegacyBundle: (_, rpc) =>
        exportLegacyRules(ctx.storage, ctx.location.project).catch((cause) =>
          rpc.error("rules_error", message(cause), {}),
        ),
    });
  },
});
