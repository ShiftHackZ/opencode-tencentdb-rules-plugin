import { Rpc } from "@opencode/plugin/rpc";
import { z } from "zod";
import {
  ruleFields,
  ruleIdentity,
  ruleList,
  ruleView,
  rulesHistory,
} from "@morozinc/opencode-tencentdb-plugin/rpc";

export const pluginID = "opencode-tencentdb-rules-plugin";

const scope = z.enum(["global", "project"]).describe("Rule scope.");
export type Scope = z.infer<typeof scope>;

export const fields = ruleFields;
const legacyFields = z
  .strictObject({
    title: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .regex(/^[^\r\n]+$/)
      .describe("Single-line rule title."),
    body: z
      .string()
      .refine((text) => text.trim().length > 0, {
        message: "Enter nonempty Markdown.",
      })
      .describe("Markdown instructions."),
  })
  .describe("Portable rule content.");
export const importedRule = legacyFields
  .extend({
    source: z
      .string()
      .min(1)
      .max(1024)
      .optional()
      .describe("Original or canonical rule source path."),
  })
  .describe("Portable rule with an optional source identity.");
export type Rule = z.infer<typeof ruleView>;
export const ruleArray = z.array(
  importedRule.extend({ id: z.uuid(), revision: z.uuid() }),
);
export const ruleBundle = z
  .strictObject({
    format: z
      .literal("opencode-rules")
      .describe("Rules export format identifier."),
    version: z.literal(1).describe("Rules export format version."),
    global: z.array(importedRule).describe("Global rules."),
    projects: z
      .array(
        z
          .strictObject({
            project: z
              .string()
              .min(1)
              .describe(
                "Canonical project directory, or an unresolved legacy scope in archives.",
              ),
            rules: z
              .array(importedRule)
              .describe("Rules belonging to this project."),
          })
          .describe("One exported project's rules."),
      )
      .describe("Exported project scopes."),
  })
  .describe(
    "Portable rules bundle. Imports accept global and current-project scopes only.",
  );
export type RuleBundle = z.infer<typeof ruleBundle>;
export const importResult = z
  .strictObject({
    added: z.number().describe("Number of created rules."),
    updated: z.number().describe("Number of updated rules."),
    unchanged: z.number().describe("Number of identical rules skipped."),
    projects: z.number().describe("Number of imported project scopes."),
  })
  .describe("Completed import counts.");
export { ruleList };
export type RuleList = z.infer<typeof ruleList>;
export const loadHistory = rulesHistory;

export const emptyInput = z
  .strictObject({})
  .describe("No additional parameters.");
export const updateInput = fields.extend(ruleIdentity.shape);
export const deleteInput = ruleIdentity;
const listInput = z
  .strictObject({ scope })
  .describe("Select global or current-project rules.");
const errors = { rules_error: emptyInput };

export const Rules = Rpc.define({
  id: pluginID,
  methods: {
    history: {
      input: z
        .strictObject({
          sessionID: z
            .string()
            .min(1)
            .max(128)
            .describe("Session whose injected rules to inspect."),
        })
        .describe("Rule history lookup."),
      output: loadHistory,
      errors,
    },
    list: { input: listInput, output: ruleList, errors },
    create: {
      input: fields
        .extend({ scope })
        .describe("Create a TencentDB standing rule."),
      output: ruleList,
      errors,
    },
    update: {
      input: updateInput
        .extend({ scope })
        .describe("Update a rule at the supplied revision."),
      output: ruleList,
      errors,
    },
    delete: {
      input: deleteInput
        .extend({ scope })
        .describe("Delete a rule at the supplied revision."),
      output: ruleList,
      errors,
    },
    exportBundle: { input: emptyInput, output: ruleBundle, errors },
    exportLegacyBundle: { input: emptyInput, output: ruleBundle, errors },
    importBundle: { input: ruleBundle, output: importResult, errors },
  },
  events: {},
});
