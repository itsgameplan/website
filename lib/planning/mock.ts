import type { AiPlan } from "@/lib/planning/ai-schema";
import { sameTitle } from "@/lib/planning/check";
import type { PreviousPlan } from "@/lib/planning/prompts";

/**
 * Rules-based stand-in for the planning model (INTELLIGENCE_AI_PROVIDER=mock): sections become milestones, list items become
 * tasks, "out of scope" sections become exclusions. For tests and local work only; it says nothing about Claude's quality.
 */
const DATE = /\b(20\d\d-\d\d-\d\d)\b/;
export function mockPlan(source: string, previous: PreviousPlan | null): AiPlan {
  const plan: AiPlan = { enoughInformation: true, objective: "", approvedScope: [], excludedScope: [], deliverables: [], milestones: [], tasks: [], openQuestions: [], conflicts: [], productAi: { enabled: /\b(ai|chatbot|assistant|llm)\b/i.test(source), complexity: null, reason: null, intents: [] } };
  const used = new Set([...(previous?.tasks ?? []), ...(previous?.milestones ?? [])].map((i) => i.key));
  const key = (letter: string, title: string, old: { key: string; title: string }[] = []) => {
    const same = old.find((o) => sameTitle(o.title) === sameTitle(title));
    if (same) return same.key;
    let n = 1;
    while (used.has(`${letter}${n}`)) n++;
    used.add(`${letter}${n}`);
    return `${letter}${n}`;
  };
  let section = "", title = "", mode = "", milestone: AiPlan["milestones"][number] | null = null, last: string | null = null;
  const dates = new Set<string>();
  for (const line of source.split("\n")) {
    const head = /^\[(S\d+)\] (.*)$/.exec(line), item = /^\s*[-*] +(.+)$/.exec(line)?.[1].slice(0, 150);
    if (head) { [, section, title] = head; mode = /out of scope|excluded|exclusion|not included/i.test(title) ? "no" : /question|unknown|to be confirmed/i.test(title) ? "ask" : ""; milestone = null; last = null; }
    else if (item && mode === "no") plan.excludedScope.push(item);
    else if (item && mode === "ask") plan.openQuestions.push({ question: item, relatesTo: [] });
    else if (item) {
      if (!milestone) { milestone = { key: key("M", title, previous?.milestones), title, description: "", objective: `Deliver ${title}`, dueDate: null, acceptanceCriteria: [`Everything in ${title} is accepted`], sourceRefs: [section] }; plan.milestones.push(milestone); plan.deliverables.push({ key: `D${plan.deliverables.length + 1}`, title, taskKeys: [], sourceRefs: [section] }); }
      const t = key("T", item, previous?.tasks);
      plan.tasks.push({ key: t, milestoneKey: milestone.key, title: item, description: item, priority: "NORMAL", weight: 3, ownerRole: null, dueAt: DATE.exec(item)?.[1] ?? null, dependsOn: last ? [last] : [], acceptanceCriteria: [`${item}: checked and accepted`.slice(0, 200)], sourceRefs: [section], basis: "EXPLICIT" });
      plan.deliverables.at(-1)!.taskKeys.push(t); plan.approvedScope.push(item); last = t;
    } else if (!plan.objective && line.trim()) plan.objective = line.trim().slice(0, 500);
    const launch = /(launch|deadline|go live)/i.test(line) && DATE.exec(line)?.[1];
    if (launch) dates.add(launch);
  }
  if (dates.size > 1) plan.conflicts.push({ description: `The document gives different deadlines: ${[...dates].join(" and ")}.`, relatesTo: [] });
  plan.enoughInformation = plan.tasks.length > 0;
  return plan;
}
