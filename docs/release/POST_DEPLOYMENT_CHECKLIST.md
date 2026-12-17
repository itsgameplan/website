# After deployment

In this order. Use a test client and delete or archive it afterwards.

1. `/api/health` and `/api/health?database=1` both answer `ok: true`. No `[config]` errors in the log.
2. The public pages open in English and Arabic.
3. Sign in as admin. Dashboard and Finance show the same figures as before.
4. Open an existing project: tasks, documents, Financials.
5. Create a test project with a task. Move the task to Done; progress changes.
6. Upload, open and delete a small document.
7. Add a test contract and a collected amount; check Finance and the CSV.
8. Sign in as a member: other projects and finance are not visible.
9. Give a test client portal access, sign in at `/en/client`, revoke it, reload: access is gone.
10. Send a message through the website form; it appears under Messages.
11. Worker log shows no repeated `tick failed`. Intelligence, Integration health has no new dead jobs.
12. Only for what is switched on: one demo, one plan, one mailbox, one monitored application.

If 1, 3, 4 or 8 fails: [roll back](ROLLBACK_GUIDE.md).
