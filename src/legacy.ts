import { ruleArray, type RuleBundle } from "./rpc.js";

type Storage = {
  get(key: string): Promise<unknown>;
  scan(options: { prefix: string; after?: string; limit?: number }): Promise<{
    entries: readonly { key: string; value: unknown }[];
    next?: string;
  }>;
};

/** Export the retired local store without changing or applying any archived instructions. */
export async function exportLegacyRules(
  storage: Storage,
  project: { id: string; canonical: string },
): Promise<RuleBundle> {
  const projects = new Map<string, ReturnType<typeof ruleArray.parse>>();
  for (const prefix of ["rules/v2/project/", "rules/v1/project/"]) {
    let after: string | undefined;
    do {
      const page = await storage.scan({ prefix, after, limit: 100 });
      for (const entry of page.entries) {
        const key = entry.key.slice(prefix.length);
        const name =
          prefix === "rules/v2/project/"
            ? decodeURIComponent(key)
            : key === project.id
              ? project.canonical
              : `id:${key}`;
        const current = projects.get(name) ?? [];
        const ids = new Set(current.map(({ id }) => id));
        projects.set(name, [
          ...current,
          ...ruleArray.parse(entry.value).filter(({ id }) => !ids.has(id)),
        ]);
      }
      if (page.next !== undefined && page.next === after)
        throw new Error("Legacy rules storage cursor did not advance.");
      after = page.next;
    } while (after);
  }
  const drafts = (rules: ReturnType<typeof ruleArray.parse>) =>
    rules.map(({ title, body, source }) => ({
      title,
      body,
      ...(source ? { source } : {}),
    }));
  return {
    format: "opencode-rules",
    version: 1,
    global: drafts(
      ruleArray.parse((await storage.get("rules/v1/global")) ?? []),
    ),
    projects: [...projects]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, rules]) => ({ project: name, rules: drafts(rules) })),
  };
}
