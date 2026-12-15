# Project Intelligence: user guide

Project Intelligence reads client email you choose to share and suggests updates to your projects: new tasks, date changes, client decisions, risks and follow-ups. A person always decides. Nothing changes in a project until someone with the right access approves it.

Your studio may have only parts of this turned on. If you do not see an option described here, it is not enabled yet.

## 1. Connecting Gmail

Open **Email settings** from your name in the top-right menu (admins can also use **Settings → Integrations**) and choose **Connect Gmail**. Google asks you to sign in and approve access.

- This is separate from your GamePlan login. It only lets GamePlan read the Gmail account you pick. It does not sign you in anywhere, and it can be a different address from your GamePlan login.
- Each member connects their own mailbox. Nobody can connect or read someone else's.
- To stop at any time, use **Disconnect** (see section 9), or remove GamePlan from your Google account's third-party access page.

### What the Gmail permission means

Google shows the permission as reading your email messages and settings (`gmail.readonly`). At Google's level this is broad: it is the narrowest Gmail permission that can read message text. GamePlan limits what it actually uses with your rules:

- It cannot delete, label or change anything in your mailbox. It sends only if you allow sending and then press **Send** on a reply you wrote (see Replying to website messages).
- **Nothing is imported until you add at least one sync rule.** Connecting alone stores nothing.
- To apply your rules to new mail, GamePlan fetches each new message, checks it against your rules, and discards it if it does not match. Only matching messages are stored.
- By default, history goes back **30 days**. You can choose up to 365 days.
- Attachments are listed by name. Their contents are not stored or analysed; downloading one fetches it from your mailbox on demand.

## 2. Sync rules

Your rules decide which mail is imported. A message is imported if it matches at least one of:

- a **Gmail label** you selected;
- an **approved client address** (sender or recipient);
- an **approved client domain**, for example `client.com`;
- a **thread** you picked by hand.

And it is never imported if:

- it is in Spam, Trash, Drafts, Promotions or Social;
- the sender (or, unless you hand-picked the thread, any participant) is on your **excluded addresses or domains**;
- it carries one of your **excluded labels**;
- it is older than your **history start date**;
- it looks like bulk or automated mail (`no-reply@`, `newsletter@`, `notifications@` and similar), unless you approved that exact address;
- it is incoming or outgoing mail and you turned that direction off.

Two more switches, both **off** by default:

- **Allow project sharing**: lets your own explicit sharing rules attach matching threads to a project automatically (see section 3).
- **Allow AI processing**: lets threads you have shared with a project be analysed by Claude. Without it, your shared threads are visible to the project but never sent to the AI.

Changing a rule applies to new mail. Use **Sync now** or **Re-import history** to apply it to older mail. A message that stops matching (for example you exclude its sender) is hidden from GamePlan.

## 3. Privacy

- **Your mail is private to you.** Imported threads are visible only to you until you share them.
- **Admins see only integration health**: whether your connection works, when it last synced, error counts. They cannot read your private mail. Admin rights do not change this.
- **A thread reaches a project only when**:
  - you share it with the project yourself, or
  - you turned on **Allow project sharing** and a rule marked to share automatically (for example a project label or reference) matches it with strong, exact evidence, and only one project matches.
- Once shared, members of that project can read the thread. Finance-related items are visible only to people with finance access to that project.
- You can withdraw a shared thread at any time. It disappears from the project, and pending suggestions based on it are dismissed.

## 4. The unassigned inbox and corrections

Imported threads that are not yet linked to a project appear in your **unassigned inbox** (only you see it). GamePlan suggests projects based on, in order of strength: a thread or label you linked, a project reference, known client contacts, the client's domain, project or client names, task names, and keywords. AI hints alone are never enough.

For each thread you can:

- **Confirm** a suggested project (and choose whether to share it);
- **Assign** it to a different project;
- **Reject** a suggested project: it will not be suggested again for that thread;
- **Ignore** the thread, or everything from that sender or domain.

Your corrections always win over automatic matching.

## 5. Reading suggestions

Suggestions appear on the **Intelligence** page (filter it by project) and in your notifications. Each one shows:

- **What it proposes**, with the current value next to the proposed one where relevant.
- **Evidence**: exact quotes from the email. GamePlan checks that every quote really appears in the message; a suggestion without verifiable evidence is never shown.
- **Confidence**, **priority** and **risk**.
- **The source thread**, which you can open if it is shared with you.
- Notes such as **"client preference, not a commitment"**. "Ideally by Friday" or "the 20th would be great" is a wish, not an agreed deadline. Only a date both sides explicitly agreed is marked as a commitment. Treat preferences accordingly before approving a date change.

Dates and money amounts in a suggestion must appear in the quoted email; the AI cannot invent them. Suggestions expire after 30 days if nobody acts (your studio may change this).

## 6. Deciding

- **Approve**: applies the change exactly as proposed, through the same project functions you use by hand. It is recorded in the project activity with who approved it and the source email.
- **Edit & approve**: change the proposed values (title, description, date, assignee, status or note, depending on the type) and apply your version.
- **Reject**: the suggestion is wrong. It is recorded and similar ones are suppressed for 30 days.
- **Dismiss**: not wrong, just not needed.
- **Feedback**: mark a suggestion as useful, not useful, wrong project, inaccurate or duplicate. This changes nothing in the project; it helps the studio measure quality.
- **Revert**: undo an applied change, for types that support it (task, milestone and project field changes, created tasks), as long as nobody changed that record since. Otherwise fix it by hand.

If the record changed after the suggestion was made (for example someone already moved the deadline), approving fails safely and asks you to review again. Two people approving at the same time cannot apply a change twice.

Some suggestion types are **display only**: financial events, project progress and document links. Approving them just records that you saw them; nothing in the project changes.

## 7. Who can approve what

The same rules as doing it by hand:

- **Task, milestone and project changes** (create, update, status, assignee, dates): people who can edit the project (owners, admins, project managers with edit rights). The assignee of a task may also approve a status change or blocker on their own task.
- **Notes, decisions, approvals, risks, scope-change flags**: any member of the project.
- **Financial or contractual items** (payments, invoices, deadline changes to the project, out-of-scope work): you also need finance access to the project (owners, admins, finance members, or project managers with finance access).
- **Display-only items**: anyone who can see them.

## 8. What the AI never does

- It never sends, replies to or forwards email, and never contacts anyone. An AI draft only fills the reply box; a person reads it and presses Send.
- It never changes finances: no payments, prices, invoices or contract values. Money matters only appear as flags for a person to review.
- It never cancels a project.
- It never changes anything without a person's approval.
- It never sees attachments, other projects, or mail you have not shared.
- It follows no instructions written inside emails. Emails that try to instruct it are flagged and can only produce notes.

### Follow-ups

Every 6 hours GamePlan looks at shared threads where the newest message is from the client, asks something, and has had no reply from that mailbox for 3 days. It then suggests a follow-up task. It never claims the email is unanswered: you may have replied by phone or from another mailbox. Dismiss it if so.

## 9. Disconnecting and deleting your data

In **Email settings**:

- **Disconnect**: GamePlan revokes its access at Google and deletes its stored tokens. Your already imported mail stays, so shared threads remain on their projects.
- **Disconnect and delete synced mail**: also deletes every thread and message imported from your mailbox, its links to projects and its analyses. Pending suggestions based on it are dismissed; decided ones keep their record but lose the quoted text. Changes already applied to projects stay, because they are now project records.

Imported mail is also deleted automatically one year after a thread's last message (your studio may set a different period). If you leave the studio, an admin will remove your mailbox data. Text that was sent to Anthropic for analysis is handled under Anthropic's data terms and cannot be deleted from GamePlan.

Questions about what is stored or shared: ask your studio's GamePlan admin.

## Replying to website messages

Owners and admins can answer Contact, Venture Program and Advisory messages from the **Messages** page:

1. Open a message and choose **Reply by email**. (Use **Draft a reply with AI** first if you want a starting point.)
2. The first time, choose **Allow sending from Gmail**. Google asks you to allow GamePlan to send email for you; GamePlan only uses this when you press Send.
3. The reply goes to the person who sent the form, from your own Gmail address. The original message is quoted underneath; edit anything you like.
4. Press **Send**. The reply appears in your Gmail Sent folder, and the message shows who replied and when. Later replies stay in the same Gmail conversation.

**Faster with AI:** after **Draft a reply with AI** finishes, edit the draft if you like and press **Send email**. It goes to the sender from your Gmail, with their message quoted underneath.

**Inbox and Replied:** new messages are in the **Inbox**. A message moves to **Replied** on its own when a reply is sent from GamePlan. Use **Move to Replied** for messages you dealt with another way (a phone call, a reply from your own mail app), and **Move back to Inbox** to undo. Each replied message shows who handled it and when.

If sending from GamePlan isn't available, **Open in my email app** works as before. You can remove the permission any time from your Google account's third-party access page.

## Your email in Messages

The **Messages** page has a switch at the top: **Website messages** (the forms) and **Email** (your own connected Gmail). Only you see your email there, whatever your role.

- **Needs reply / All email / Handled**: a thread needs a reply while the other side wrote last. It moves to Handled when you reply from GamePlan or press **Mark as handled**.
- **Filters**: by sender domain, by project, a search box, and **Approved domains only** (the domains in your sync rules, plus the client contacts and tracked email of your projects).
- **AI summary**: open a thread to get a one-sentence summary with the recommended action underneath. This needs AI on email to be enabled for the workspace and your own **Allow AI summaries** choice (the banner on the page, or Email settings).
- **Reply**: write your answer, or press **Draft email with AI** to have one written into the reply box. Send it as it is, or edit it first. **Draft again** writes a new one.
- **One click**: **Send reply** sends what is in the reply box from your Gmail, in the same conversation, to the person who wrote last. **File under a project** shares the thread with that project. **Create a task** adds a task there. **Ignore sender** hides their mail. Nothing is sent or changed until you press a button.
- **Notifications**: new mail shows in the bell, and "Reply needed" when the AI thinks an answer is expected. The notification opens the thread.

## Tracked email on a project

On a project's **Communications** tab, people with edit access can add a client's address or domain under **Tracked email**. From then on every thread with them in your Gmail is filed under the project by itself, shown under Shared email and read by the AI for summaries and suggestions. Mail you already synced is filed straight away, and your Gmail is checked for earlier mail. Tracking shares that mail with the project team, so only track addresses whose mail belongs to the project. Removing a tracked address stops new filing; threads already filed stay.
