"use client";

import { COMPLEXITIES, COMPLEXITY_INFO, type Complexity } from "@/lib/telemetry/classification";

/** "" = not decided yet, which is kept apart from "no". */
export type Answer = "" | "yes" | "no";
export type ClassificationValue = { usesAi: Answer; complexity: Complexity | "" };

/**
 * "Does this project use AI?", with the complexity when it does. Used by the New project form and the project's AI tab,
 * which read the named inputs. `allowOpen` offers "Decide later" (only while nobody has answered).
 */
export function ClassificationFields({ value, explanation = "", error, allowOpen, onChange }: {
  value: ClassificationValue; explanation?: string; error?: string; allowOpen: boolean; onChange: (next: ClassificationValue) => void;
}) {
  const answers: [Answer, string, string][] = [["yes", "Yes", "The product we deliver uses AI itself."], ["no", "No", "It doesn't. That we use AI to plan or build it makes no difference."], ...(allowOpen ? [["", "Decide later", "The project shows as not classified until someone answers."] as [Answer, string, string]] : [])];
  return <>
    <fieldset className="gi-modes">
      <legend>Does this project use AI?</legend>
      {answers.map(([id, label, hint]) => <label key={label} className="gi-check"><input type="radio" name="usesAi" value={id} checked={value.usesAi === id} onChange={() => onChange({ ...value, usesAi: id })} /><span><strong>{label}</strong><small className="ga-muted">{hint}</small></span></label>)}
    </fieldset>
    {value.usesAi === "yes" && <>
      <fieldset className="gi-modes" aria-describedby={error ? "ai-complexity-error" : undefined}>
        <legend>How complex is the AI?</legend>
        {COMPLEXITIES.map((c) => <label key={c} className="gi-check"><input type="radio" name="aiComplexity" value={c} checked={value.complexity === c} onChange={() => onChange({ ...value, complexity: c })} /><span><strong>{COMPLEXITY_INFO[c].label}</strong><small className="ga-muted">{COMPLEXITY_INFO[c].hint}</small></span></label>)}
        {error && <span id="ai-complexity-error" className="ga-error gp-field-error" role="alert">{error}</span>}
      </fieldset>
      <label>What does the AI do?<textarea name="aiExplanation" rows={2} maxLength={1000} defaultValue={explanation} placeholder="Optional, e.g. answers questions about treatments and takes appointment requests" /></label>
    </>}
  </>;
}
