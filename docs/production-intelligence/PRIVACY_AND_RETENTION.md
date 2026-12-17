# Privacy and retention

## What is never stored

Prompts, answers, names, email addresses, phone numbers, IP addresses. There is no field for them and unknown fields are refused. Values that look like an address or a phone number are refused in `sessionRef`. All ids of events, answers, tasks and sessions are scrambled with the server's secret. Names of providers and models are stored as sent, at most 100 per application, so an application must never put anything else there.

## What is stored

Counts, times, models, categories, and references for tasks, requests and sessions. These references are scrambled per application before storing, so the same session can't be followed from one application to another. There is no identifier of a user, so Gameplan shows sessions and never claims to know the number of users.

Choose references that mean nothing by themselves. `pseudonymize` in the SDK helps. The client remains responsible for what it puts in category names.

## How long

| Data | Kept |
| --- | --- |
| Single events, tasks, sessions | 180 days, or 60 to 730 as set per project |
| Daily totals | Without limit: they contain no references |
| Warnings, invoices | With the project |
| Keys | The digest, with the application |

Deletion runs in the background worker once a day per application. A task that is still running is kept until it ends. Sessions can therefore only be counted as far back as the retention goes; the screen says from when.

Deleting a project with applications is refused by the database, so usage can't disappear along with it.

## Logs

The intake logs the kind and code of an error, never values. Answers to the sender never repeat what was sent, apart from event ids.
