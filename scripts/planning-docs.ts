/** Writes the generated files of docs/project-planning from the code (npm run planning:docs). A test fails when they are out of date. */
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { EXTERNAL_PROMPT } from "@/lib/planning/external-prompt";
import { planSchema } from "@/lib/planning/format";

const dir = "docs/project-planning/";
writeFileSync(`${dir}PROJECT_PLAN_SCHEMA.json`, `${JSON.stringify({ title: "Gameplan project plan 1.0", ...z.toJSONSchema(planSchema, { io: "input" }) }, null, 2)}\n`);
writeFileSync(`${dir}AI_PLAN_GENERATION_PROMPT.md`, EXTERNAL_PROMPT);
