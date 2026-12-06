import { build } from "esbuild";
import { writeFile } from "node:fs/promises";

// Bundle the shared RPC contract so OpenCode need not resolve workspace symlinks at runtime.
await build({
  entryPoints: { index: "src/server.ts", rpc: "src/rpc.ts" },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  external: ["@opencode/*"],
});
await writeFile(
  "dist/index.d.mts",
  'export { default } from "../src/server.js";\n',
);
