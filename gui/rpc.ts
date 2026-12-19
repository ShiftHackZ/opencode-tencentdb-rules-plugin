export interface Rule {
  id: string;
  revision: string;
  title: string;
  body: string;
  source: string;
}
export interface RuleList {
  project: string | null;
  rules: Rule[];
}
export interface Snapshot {
  time: number;
  kind: string;
  text: string;
  project: string;
}

export function localRpc(ctx: WindowContext, directory?: string) {
  return async function rpc<T>(method: string, input: object = {}): Promise<T> {
    if (!ctx.GetService("Servers").Endpoint("local")?.sameMachine)
      throw new Error("Rules requires the local OpenCode server.");
    const result = await ctx
      .GetService("Server")
      .RpcAsync<{ output?: T; message?: string; type?: string }>(
        ctx.id,
        method,
        input,
        { server: "local", directory },
      );
    if (!result.ok || result.json?.output === undefined)
      throw new Error(
        result.json?.type === "rules_error" && result.json.message
          ? result.json.message
          : `Could not run ${method}. Check that TencentDB is enabled and the input is valid.`,
      );
    return result.json.output;
  };
}
