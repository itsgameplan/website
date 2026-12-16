# Gameplan workspace

Internal project management lives at `/admin/dashboard`. Existing Messages, Demos, and Settings remain admin-only. Project and finance records use PostgreSQL. Documents use the private `assets` object-storage bucket.

## Database and Prisma

The app reads through Prisma (`lib/admin-data.ts`, `lib/demos.ts`, `lib/messages.ts`, `lib/permissions.ts`). Prisma runs on the same `pg` pool as Better Auth and the transactional project and finance writes (`lib/projects.ts`, `lib/finance.ts`, `lib/collaboration.ts`), so they share connections.

- `DATABASE_TARGET=local|production` picks the database (`lib/database-url.ts`). `npm run db:local` and `npm run db:production` flip it in `.env.local`; restart `npm run dev` afterwards. In development the top bar shows which one is in use.
- The schema stays in the additive SQL of `db:setup` and `db:migrate`. After changing it, run `npm run db:pull` to refresh `prisma/schema.prisma` and the client. Never run `prisma db push` or `prisma migrate` against production.
- `npm install` and `npm run build` run `prisma generate`; the client is written to `lib/generated/prisma` (not committed).
- To start a fresh local database: create it (`createdb gameplan`), set `LOCAL_DATABASE_URL`, run `npm run db:local`, then `npm run db:setup` and `npm run db:migrate`.

## Deploy

Apply the additive migration before deploying this code. It creates role, project, collaboration, and finance tables. It backfills existing Better Auth users as `ADMIN`; an existing user matching `ADMIN_EMAIL` becomes `OWNER`. It never resets passwords or seeds revenue. Create a database backup or Neon restore point first.

Windows PowerShell, with the target branch connection variables in `.env.local`:

```powershell
npm.cmd run db:migrate
npm.cmd run build
```

Linux or macOS, with the target branch connection variables set in the environment:

```sh
npm run db:migrate
npm run build
```

Run against a nonproduction branch first. For staging and production, set `DATABASE_URL` to the target pooled URL and `DATABASE_URL_UNPOOLED` to its direct URL. `db:migrate` uses the direct URL when present. Deploy the app after migration. Do not use `db:setup` for workspace deployment: it can reset the seeded admin password when `ADMIN_PASSWORD` is set.

Explicit PowerShell commands for each environment, using placeholders for credentials:

```powershell
# Local test branch
$env:DATABASE_URL = '<local pooled URL>'
$env:DATABASE_URL_UNPOOLED = '<local direct URL>'
npm.cmd run db:migrate

# Staging branch
$env:DATABASE_URL = '<staging pooled URL>'
$env:DATABASE_URL_UNPOOLED = '<staging direct URL>'
npm.cmd run db:migrate

# Production branch, after staging verification and backup
$env:DATABASE_URL = '<production pooled URL>'
$env:DATABASE_URL_UNPOOLED = '<production direct URL>'
npm.cmd run db:migrate
```

Existing variables: `DATABASE_URL`, `BETTER_AUTH_SECRET`, and object-storage `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`. Optional: `DATABASE_URL_UNPOOLED` for migrations and `ADMIN_EMAIL` to identify the first owner. No new secret variables were added.

## Project folders

Projects can be grouped into folders on the Projects page (`project_folder`, `project.folder_id`). Owners, admins and project managers create, rename and delete folders; a project is filed from the Folder menu on New project (which can also create the folder), from the folder menu on its card or row, or by dragging the card onto a folder. A project is in one folder at most. Deleting a folder keeps its projects, unfiled. Folders only organise the list: they do not change who can see a project.

The Demos page has the same folders for demos (`demo_folder`, `demo.folder_id`): choose one when adding a demo, use the folder menu on a demo card, or drag a card by its cover onto a folder. Moving a demo changes nothing for its own guests. A folder can have guests too (`demo_folder_guest`): an admin opens the folder and adds them under **Folder guests**, and one login opens every demo in it, including demos filed there later. A demo taken out of the folder closes to them, and deleting the folder ends their access. The pencil on a demo card edits its title, link, description, folder and cover picture (replace or remove); the pencil on the selected folder renames it. `npm run db:migrate` creates these too.

## Roles

| Role | Projects | Team and tasks | Finance | Accounts and legacy admin tools |
| --- | --- | --- | --- | --- |
| OWNER, ADMIN | All | Manage all | Read and edit all | Manage |
| PROJECT_MANAGER | Assigned; may create | Edit where `can_edit` is granted | Read only where `can_view_finance` is granted | No |
| MEMBER | Assigned | Comment, upload and assign documents, update own task status | No | No |
| SALES | Assigned | Comment, update own task status | No | Own demos and their guests; may convert them |
| FINANCE | Assigned | Comment and document access | Read and edit assigned; report covers assigned | No |

Server routes enforce project membership and finance permission. Legacy admin and message routes require an admin role. Removing a member disables access and retains historical user attribution.

## Money and progress

Money is stored as integer minor units: `10000000` represents 100,000.00 EGP. Finance forms accept whole currency units, so enter `80000` for 80,000.00 EGP. Contract value is a reference amount, never added to fee totals or collections. Active development and additional fees, triggered bonus and cancellation fees, and active monthly recurring fees are separate categories. MRR is the active monthly rate. Due and outstanding use charges due by the current date. Collected is signed payment total after reversals. Recurring charges are generated for elapsed cycles only, with a unique fee and billing-period key. Reports group totals by currency and never sum EGP with USD.

The per-project financial summary is rebuilt inside every finance mutation transaction and refreshed on finance reads after a date change. Contract, fee, charge, and payment rows remain sources of truth. Use **Generate due recurring charges** in a project's Financials tab; rerunning it is safe.

Project progress equals completed task weight divided by total task weight. An empty task list displays **No tasks yet**. The dashboard average covers every accessible, nonarchived project that has tasks and is not cancelled; projects without tasks are left out rather than counted as 0%. Project status changes only when explicitly edited.

## Use

1. Owner or admin opens Settings and adds a member with a role. First password appears once.
2. Open Projects to create work with its team, dates, staging URL, and production URL. Open either URL from the project header.
3. In Tasks & Milestones, add work, assign a teammate, and update status. Assignment creates a notification.
4. In Discussion, type `@` and select a teammate. Attach a business document if needed. Mentions create notifications.
5. In Documents, upload files, assign teammates, and open authorized downloads. Download links expire after 60 seconds.
6. In Financials, enter the contract value, the payment plan (upfront or monthly instalments), the amount collected so far and any monthly subscription, then press **Save changes**. Lowering the collected amount records a reversal in the history.
7. Dashboard shows project deadlines. Finance shows currency-scoped totals, payment trends, and CSV export.

Uploads allow up to 20 MB and only PDF, Word, Excel, PowerPoint, UTF-8 text, PNG, JPEG, and WebP. Private API responses use `Cache-Control: no-store`. CSV export covers every matching project, up to 20,000 per file.

## Display quality (performance)

The admin panel draws at one of three quality tiers so it stays smooth on weaker computers and phones. The tier is set as `data-gx-quality` on `<html>` and styled in `app/admin/quality.css`.

| Tier | Menu label | What it draws |
| --- | --- | --- |
| `high` | High | Everything: frosted glass, the moving background light, all motion. |
| `medium` | Balanced | Solid panels instead of backdrop blur, the background light drawn once and left still, no looping effects. |
| `low` | Light | As Balanced, plus no background light or ribbons, no entrance animations or transitions, lighter shadows. |

**Auto** (the default) picks a tier per device: `low` for 2 or fewer CPU cores, 2 GB of memory or less, or a browser in data-saver mode; `medium` for 4 or fewer cores, 4 GB or less, or a touch-only device; `high` otherwise. It then measures how smoothly the page really draws and steps down one tier at a time when it is under about 40 frames a second. A step-down is remembered on that device for a week; Auto never steps up by itself, so the look does not flip back and forth.

Anyone can override it under their name in the top bar (**Display quality**: Auto, High, Balanced, Light). The choice is stored in the browser (`localStorage`), so it is per device, not per account. Choosing Auto again forgets the earlier measurement.

The decision lives in `lib/admin-quality.ts` (also as a small script that runs before first paint, so the page never flashes the wrong tier); `components/admin/quality.tsx` has the monitor, the picker and `useQuality()` / `currentQuality()` for code that draws differently per tier.

## Folder cards and colours

On **All projects** and **All demos**, every folder that holds something shows as a folder card in its own colour, naming the first few things inside; the list underneath ("Not in a folder") holds only what is unfiled. Clicking a card opens that folder, and a project or demo can be dragged onto it. On Projects, searching or filtering switches back to one flat list, so nothing inside a folder is hidden from a search.

A folder's colour is a hue (0–359, column `hue` on `project_folder` / `demo_folder`). Until someone picks one, the folder uses an automatic colour derived from its id, spread around the colour wheel so folders made one after another look different (`lib/folder-color.ts`). To change it, use the pencil on the card or on the selected folder in the bar: the palette button opens a hue slider, the folder recolours live while it moves, and **Auto** goes back to the automatic colour. `PATCH /api/admin/folders/[id]` and `/api/admin/demo-folders/[id]` take `{name?, hue?}`.

## Demos linked to a project

An admin can link single demos and whole demo folders to a project: in the **Demos** section of the New project form, or later under **Linked demos** on the project's Overview tab. Once something is linked, the project has a **Demos** tab where everyone with access to the project can open those demos. Guests and their passwords are never shown there. A linked folder is live: demos filed in it later appear on the project too. Unlinking never deletes a demo.

Links are stored in `project_demo_link` (one row per demo or folder, `lib/project-demos.ts`). `GET /api/admin/projects/[id]/demos` lists them; `POST {targets: [{kind: "demo" | "folder", id}]}` and `DELETE {kind, id}` are for admins only, because choosing from the list means seeing every demo.

## Demos deployed from GitHub

The New demo form can deploy an approved GitHub repository to Cloudflare instead of taking a link. It is off until `DEMO_HOSTING_ENABLED` is `true` and both accounts are connected under Settings → Integrations. How to use it: [DEMO_DEPLOYMENT_GUIDE.md](admin-upgrade/DEMO_DEPLOYMENT_GUIDE.md); how it works: [DEPLOYMENT_ARCHITECTURE.md](admin-upgrade/DEPLOYMENT_ARCHITECTURE.md). Code: `lib/hosting/` and `components/admin/hosting/`. The background worker must run.
