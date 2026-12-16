# Deploying demos

For sales staff and admins. Setup is in [GITHUB_SETUP.md](GITHUB_SETUP.md) and [CLOUDFLARE_SETUP.md](CLOUDFLARE_SETUP.md).

## Deploy a demo

1. **Demos → New demo → GitHub repository.** Enter the name.
2. Choose the repository. Gameplan picks the main branch, or the default one if there is no main, and works out the settings.
3. Read the result, then choose **Deploy**. You can leave the page; a notification tells you when it is online.

Then add guests as usual. They sign in to Gameplan with their password, open the demo, and confirm their email once more with a code from Cloudflare. A demo added with its own link works exactly as before.

Every push to the chosen branch updates the demo by itself. Pushes to other branches do nothing. If an update fails, the last working version stays online.

## What can be deployed

| App | Result |
| --- | --- |
| Plain HTML, Vite (React, Vue, Svelte), Create React App, Vue CLI, Astro, Gatsby, Docusaurus, VitePress, Eleventy, SvelteKit with the static adapter, Nuxt with `nuxt generate`, Next.js with `output: "export"` | Deploys as a static site |
| Next.js, Astro, SvelteKit, Nuxt, React Router or Hono that need a server **and** are already set up for Cloudflare Workers | Deploys as a server app, if an admin set that up. Not yet tried on a real account |
| The same without that setup | Explained. A developer adds the adapter, or use a link |
| Apps whose wrangler file connects to existing databases, storage or web addresses | Refused: a demo must not reach real data |
| Node servers (Express, NestJS and similar), Python, PHP, Ruby, Go, .NET, Flutter | Can't be deployed this way. Use a link |
| Several apps in one repository | Choose the folder |
| Not recognised | An admin can enter the build command and output folder |

Detection reads files only and runs nothing. It can be wrong: the build is the real test. A plain HTML site publishes **every file in its folder**, so it must hold nothing private.

Settings that an app expects (the form lists their names) are added by a technical admin in Cloudflare. Gameplan doesn't ask for or store them. Never use a client's live keys in a demo.

## Private or public

**Private** is the normal choice: only admins, the demo's salesperson and guests with running access get in. **Public** can be chosen by admins only: anyone with the link can open it. If a private demo turns out to open without signing in, it is marked **Not private** and admins are told.

A project's team does not get in automatically; add people as guests. An address added by hand is as private as the site behind it.

## Stopping a demo

| Action | Address | Updates | Record | Can be undone |
| --- | --- | --- | --- | --- |
| Disconnect repository | Works | Stop | Kept | Yes, Reconnect |
| Unpublish | Closed to everyone | Stop | Kept | Yes, Publish |
| Archive | Closed to everyone | Stop | Kept, under Archived | Yes, Restore |
| Delete hosting | Gone for good | Stop | Kept | No. Make a new demo to deploy again |
| Delete demo | – | – | Removed with its guests | No. Delete the hosting first. Not possible once it became a project |

Closing can take a few seconds. Archiving a demo that is only a link hides it and closes it to its guests in Gameplan, but the website itself stays where it is.

Nothing here ever changes or deletes a GitHub repository, a project, a contract or a payment.

## Turning it into a project

**Convert to project** works once a version is online. The project keeps the version the client accepted: repository, commit, deployment, address, time and person. Later pushes change the live demo, never that record. The demo is not used as the project's staging or production site. After about 30 days Cloudflare may remove the accepted version's own address; the commit remains the proof.

After conversion only an admin can delete the demo's hosting.
