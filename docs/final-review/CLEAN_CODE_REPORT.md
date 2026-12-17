# Clean code, Wave 7B

| Change | Reason |
| --- | --- |
| `views.tsx` split into `components/admin/views/*` | One import pulled every panel into every page |
| `CountUp` starts at its value | Simpler, and never shows a false 0 |

Checked: the compiler finds one unused variable outside generated code (`lib/advise-icons.ts`, public site, left alone). `@neon/env` and `animejs` have no direct import in the folders searched; confirm before removing. The three `@aws-sdk` packages have none either, but `files-sdk` may need them.

Not done: a search for duplicated logic, and splitting the largest files (`demos-panel.tsx` 526 lines, `analysis.ts` 479, `email-inbox.tsx` 428). Large moves shortly before release were avoided.
