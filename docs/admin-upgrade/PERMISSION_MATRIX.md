# Permission matrix

Checked on the server by `lib/permissions.ts` (staff), `lib/intelligence/access.ts` (email and AI) and `lib/client-portal.ts` (clients). Roles are read from the database on every request, so a role change or removal applies to the next request.

| Capability | Owner / Admin | Project manager | Finance | Sales | Member | Portal client | Demo guest |
| --- | --- | --- | --- | --- | --- | --- | --- |
| See projects | All | Assigned | Assigned | Assigned | Assigned | Linked | – |
| Create projects | Yes | Yes | – | – | – | – | – |
| Edit project, team, tasks, milestones; archive | Yes | Assigned with `can_edit` | – | – | – | – | – |
| Change delivery status, manager, ongoing service | Yes | With `can_edit` | – | – | – | – | – |
| Reopen a cancelled project | Yes | – | – | – | – | – | – |
| Change a task's status | Yes | With `can_edit`, or own tasks | Own tasks | Own tasks | Own tasks | – | – |
| List and restore archived projects | Yes | – | – | – | – | – | – |
| Edit a discussion message | Own | Own | Own | Own | Own | – | – |
| Delete a discussion message | Any | Own, or any with `can_edit` | Own | Own | Own | – | – |
| Give or revoke portal access | Yes | With `can_edit` | – | – | – | – | – |
| Reset a portal password | Yes | With `can_edit` on every project of that client | – | – | – | – | – |
| Project folders | Manage | Manage | See used | See used | See used | – | – |
| Discussion | Yes | Assigned | Assigned | Assigned | Assigned | Linked projects | – |
| Documents | Yes | Assigned | Assigned | Assigned | Assigned | – | – |
| Finance-only documents (signed contracts) | Yes | Read with `can_view_finance` | Assigned | – | – | – | – |
| Project finance | Read, edit | Read with `can_view_finance` | Read, edit (assigned) | – | – | – | – |
| Finance page and CSV | All | – | Assigned | – | – | – | – |
| Demos page and guests | Yes | – | – | Own demos only | – | – | – |
| Deploy a demo from an approved repository, redeploy, retry, disconnect, unpublish, archive | Yes | – | – | Own demos only | – | – | – |
| Delete a demo's hosting (title typed) | Yes | – | – | Own demos, until it is a project | – | – | – |
| Make a demo public; change branch or build settings | Yes | – | – | – | – | – | – |
| Connect GitHub, approve repositories, check Cloudflare | Yes | – | – | – | – | – | – |
| Open a private hosted demo's address | Yes | Only as a guest | Only as a guest | Own demos only | Only as a guest | Only as a guest | In their window |
| Set a demo's owner, manage demo folders and their guests, link demos to a project | Yes | – | – | – | – | – | – |
| Convert a demo into a project | Yes | – | – | Own demos only | – | – | – |
| See a project's linked demos | Yes | Assigned | Assigned | Assigned | Assigned | Only demos opened for their email | Own demos, in their window |
| Website messages | Yes | – | – | – | – | – | – |
| Private mailbox content | Own only | Own only | Own only | Own only | Own only | – | – |
| Email shared with a project | Yes | Assigned | Assigned | Assigned | Assigned | – | – |
| AI suggestions marked financial or contractual | Yes | With `can_view_finance` | Assigned | – | – | – | – |
| Change own name | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Members and settings, also a member's name and email | Below own rank | – | – | – | – | – | – |

## Project plans (Wave 4)

Importing, reading, editing, approving, cancelling, retrying and history need edit rights on that project: owners, admins, and project managers with "can edit". Nobody else sees a proposal, and the client portal reads none of it. Tasks can only be assigned to members of the project, and an import never adds a member.

## Client messages and automatic tasks (Wave 5)

| Action | Who |
| --- | --- |
| See the project's AI settings | Everyone on the project |
| Change them, or retry waiting messages | Project edit access |
| Add a website message to a project | Owners and admins |
| Attach a suggestion to a task, approve with a new task, undo an automatic task | Project edit access |
| See a task's source type | Everyone on the project; the text only through the suggestion or the shared thread |
| See anything of this in the client portal | Nobody |

An automatic action has no person as its author. It needs both switches, and the mailbox owner's permission or the undeleted comment at that moment.

## Production AI (Wave 6)

| Action | Who |
| --- | --- |
| See use and performance | Anyone who may open the project |
| See spend, money budget, forecast, their warnings, invoices | Finance access to the project |
| Classification, applications, keys, categories, token budget, percentages, time zone | Edit access |
| Change the money budget | Edit and finance access |
| Add an invoice | Finance staff and admins |
| See and add prices | Admins |
| Send events | The application's key, and nothing else with it. Not while the project is archived |
| Budget and forecast notifications | Only while the person still has finance access to the project |

The page with all projects contains only projects the person may open. Filters, lists and totals follow the same rule, and money totals cover only projects with finance access.

## Boundaries

- **Sales staff** get 404 for a demo, guest or folder that is not theirs, so its existence isn't given away (`lib/demo-access.ts`).
- **Finance-only documents** are missing from the list, downloads, comments and assignments for anyone without finance access, the uploader included.
- **Contract figures** never appear in project activity; only the client's name is sent from an entry's details.
- **Clients never see** notes taken from emails, documents, finance, team-only comments or staff email addresses.
- **Archived projects** answer 404 on every project route, for admins too (`requireProjectAccess`, `requireProjectEdit`, `requireFinanceAccess`); only the archived list and restore reach them.
- **Client sessions** use their own accounts, cookie and table. A client can never open `/admin`, and a staff session is not a client session.
- **Demo guests** are not portal clients, and linking a demo to a project gives no guest access.
- **Private mail** stays with the mailbox owner, admins included, until that person shares the thread.
- **Removed members** lose their role, sessions, credentials and Gmail grant. Adding the same email again restores the account with no project access.
- Writes reject cross-site requests by comparing Origin with the host.
