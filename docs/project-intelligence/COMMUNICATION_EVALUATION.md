# How well does it work?

76 invented, labelled messages in English, Arabic and both mixed: `tests/fixtures/communication-scenarios.ts`. Each runs through the real pipeline on an in-memory database.

```
npm run communication:eval
```

## Measured on 16 Dec 2026, with the rule-based stand-in

**These numbers measure GamePlan's rules, not Claude.** No real model has been run. The stand-in was improved while looking at these same messages, so even for the rules the numbers are optimistic.

| Measure | Result |
| --- | --- |
| Finding requests: precision | 93.0% (66 of 71) |
| Finding requests: recall | 95.7% (66 of 69) |
| **Automatic tasks: precision** | **88.9% (24 of 27)** |
| Automatic tasks: recall | 100% (24 of 24) |
| Duplicates prevented | 100% (13 of 13) |
| Scope | 100% (23 of 23) |
| Right project | 100% (75 of 75) |
| Wrong automatic actions | 9.1% (3 of 33), all extra tasks |
| Answered without AI | 8 of 76 |

**Target (not reached): 95% precision for automatic tasks.**

What is wrong: A06, an Arabic-English message about an existing task made a second one. X03, "make the form shorter" and "add ten questions" in one message became two tasks. S03 and I02, one superfluous suggestion each. Labels were not changed to improve the score.

## Measure Claude (costs money)

Put `ANTHROPIC_API_KEY`, `ANTHROPIC_FAST_MODEL` and `ANTHROPIC_REASONING_MODEL` in `.env.eval.local`, then:

```
INTELLIGENCE_EVAL_LIVE=1 npm run communication:eval
```

It prints the same measures plus tokens, time and cost. Expect well under 2 USD (estimate). Do this before switching on automatic tasks, and again after changing a model or the prompt.

`npm test` runs the same messages with the stand-in and fails if a duplicate, a wrong project or a clear drop appears.
