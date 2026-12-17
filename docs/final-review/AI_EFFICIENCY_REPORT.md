# AI efficiency, Wave 7B

Read from the code; no paid call was made.

| Question | Finding |
| --- | --- |
| Unchanged content analysed twice | No: analyses and summaries are keyed by a hash of the content and the prompt version |
| Repeated instructions | Sent with prompt caching |
| Model by task | Fast model at low effort for simple work, the stronger one for reasoning; both configurable |
| Retries | At most two by the SDK, then limited job attempts |
| Budget and accounting | Every call goes through `meteredCall`: reserve, call, record. A double click doesn't pay twice |
| Cost record | **Fixed, GP-QA-012.** Claude Haiku 5.5 costs five times more above 100,000 prompt tokens. Those calls were recorded, and reserved, at the low rate |

Cached reads of Claude Opus 5.5 and Sonnet 5.5 are recorded at twice their real price, so the budget is careful there, not loose.

No prompt, model or context changed, and the evaluation file is identical to Wave 7A (84.1% with the rule-based stand-in). Real token use, speed and quality need the live evaluation, so no further reduction was attempted.
