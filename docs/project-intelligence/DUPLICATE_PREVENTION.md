# Why the same request does not become two tasks

| Case | Protection |
| --- | --- |
| Same email in two mailboxes, or analysed again | One `communication_event` per message and project |
| Old request quoted in a reply | Quoted text is cut; a suggestion needs a quote from a new message |
| Two workers at once | One analysis per conversation; project lock; only messages still waiting count when storing |
| Worker dies | Storing is one step, applying another, each complete or absent. The paid answer is reused |
| Two tasks from one suggestion | Unique index `project_task_source_created_uidx` |
| Same request in other words, first one still waiting | Added to it as more evidence |
| Same request, task open | Waits as a possible duplicate with the task shown; **Add to this task** attaches it |
| Same request, task finished | Waits as "reported again". Finished work is never reopened by itself |
| Same request after a person rejected the suggestion | Left out for 30 days |

"Alike" is measured on meaningful words of both titles, in English and Arabic, with spelling variants made equal. Building and repairing the same thing count as different work. 60% alike to an open task is enough to wait, 75% to a finished one.

Limit: an Arabic request and an English task share no words. There only the AI can notice the duplicate. One labelled message shows this fault with the stand-in (A06).
