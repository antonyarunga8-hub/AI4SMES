<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-stacked-dark.svg">
    <img src="assets/brand/logo-stacked-light.svg" alt="AI4SMEs, building Business OS" width="300">
  </picture>
</p>

<p align="center"><strong>One workspace for running a small or medium-sized business.</strong></p>

<p align="center">
  <a href="https://antonyarunga8-hub.github.io/AI4SMES/">Try the demo</a> ·
  <a href="documentation-assets/guides/features.md">Features</a> ·
  <a href="documentation-assets/system-snapshots/INDEX.md">Screenshots</a> ·
  <a href="documentation-assets/guides/api.md">API</a> ·
  <a href="#getting-started">Getting started</a>
</p>

---

AI4SMEs is building a Business Operating System for small and medium-sized businesses anywhere. Customers, quotes, invoices, purchasing, content and marketing belong in one place, where they know about each other: an accepted quote becomes a draft invoice, an order becomes an expense, and a campaign shows what it brought in.

Africa is part of the company's origin and remains an important market. Businesses choose their own country and currency, and no country's rules are assumed.

## Where it stands

**This is software in development. It is not ready for real customers or real money.** This repository holds two separate things:

| | What it is | Where it runs |
|---|---|---|
| **The demo** (`apps/web`) | A website to look around in, with sample records. Its AI, WhatsApp and payments are simulated | [Online](https://antonyarunga8-hub.github.io/AI4SMES/), entirely in your browser |
| **The app** (`apps/app` and `apps/api`) | The real product, with accounts, a server and a database | On a developer's computer only. It has no host yet |

**No AI model is connected yet**, neither in the demo nor in the app.

## Screenshots

These show the running software. The app's lists are empty because no customers or amounts were invented for them. [See all screenshots](documentation-assets/system-snapshots/INDEX.md).

| Home | Deals |
|---|---|
| ![Home page of a new business](documentation-assets/system-snapshots/dashboard/home-desktop.jpg) | ![Deals by stage](documentation-assets/system-snapshots/crm/deals-desktop.jpg) |
| **Writing an invoice** | **Marketing calendar** |
| ![Form for a new invoice](documentation-assets/system-snapshots/finance/new-invoice-desktop.jpg) | ![Empty marketing calendar](documentation-assets/system-snapshots/marketing/calendar-desktop.jpg) |
| **Writing a page for the website** | **Asking for a purchase** |
| ![Form for a new page with a preview](documentation-assets/system-snapshots/cms/new-page-desktop.jpg) | ![Form for a purchase request](documentation-assets/system-snapshots/sourcing/new-request-desktop.jpg) |
| **Automatic tasks** | **The demo website** |
| ![Form for a new automation](documentation-assets/system-snapshots/ai-and-automation/new-automation-desktop.jpg) | ![The public page of the demo](documentation-assets/system-snapshots/web/landing-dark-desktop.jpg) |

<p>
  <img src="documentation-assets/system-snapshots/dashboard/home-mobile.jpg" alt="Home page on a phone" width="230">
  <img src="documentation-assets/system-snapshots/finance/new-invoice-mobile.jpg" alt="New invoice on a phone" width="230">
  <img src="documentation-assets/system-snapshots/web/landing-dark-mobile.jpg" alt="The demo website on a phone" width="230">
</p>

## Features

"Works" means built and covered by automated tests. [The details are here](documentation-assets/guides/features.md).

| Area | Status in the app | What works | Not built yet |
|---|---|---|---|
| Dashboard | Works | What waits for each person, by role | Charts and forecasts |
| Customers (CRM) | Works | Contacts, companies, deals, tasks, history, documents, CSV import, merging duplicates | Lead scoring |
| Sales | Works | Quotes, from draft to accepted to invoice | Sending quotes, online acceptance |
| Finance | Partly | Invoices, credit notes, payments written down by hand, expenses, recurring drafts | Collecting payments, double-entry accounts, tax returns |
| Marketing | Partly | Calendar, campaigns, posts with approval, 90-day plan, results typed in by hand | Posting to social networks, reading results |
| Content (CMS) | Works | Pages, articles, questions, files, versions, approval, a public website | Own domains |
| Purchasing | Works | Suppliers, comparing quotes, approval, orders, deliveries, budgets, report | Finding, checking or contacting suppliers |
| Automation | Partly | Rules that add tasks | Any other action |
| Administration | Works | Several businesses, eight roles, invitations, activity log, download of all data | Reading a download back in, paid plans |
| AI assistance | Not started | | Everything. The demo only simulates it |
| Integrations | Not started | | WhatsApp, payments, social networks, calendars |
| Android app | Not started | | |
| iOS app | Not started | | |

<details>
<summary><strong>What the demo does</strong></summary>

| Tool | In the demo now | Planned |
|---|---|---|
| Jambo AI | Answers a few set questions from saved records, in English | AI model, voice, more languages |
| WhatsApp simulator | Shows example replies; sends nothing | WhatsApp connection |
| Customer service | FAQ list and simulated replies | AI answers, web chat, appointment booking |
| Bookkeeping | Create, print and track invoices; CSV export; M-Pesa payment simulation | Expenses, payments, automatic reminders |
| Marketing | Drafts from templates and a campaign list | AI writing, publishing, results |
| Sales | Track leads through four stages; CSV export | Lead scoring, automatic follow-ups |
| Business advisor | Summary of invoices and leads, printable report | Forecasts and AI recommendations |

The demo has no server and no accounts. Records are stored, unencrypted, in the browser's local storage, so don't enter sensitive information.

</details>

## Architecture

```mermaid
flowchart LR
  subgraph Online
    demo["Demo website<br>apps/web"] --> storage[("This browser's<br>local storage")]
  end
  subgraph Not["Not online yet"]
    app["App in the browser<br>apps/app"] -->|"/api/v1"| server["Server<br>apps/api"]
    visitor["Visitor of a<br>business website"] -->|"/site/…"| server
    server -->|"login account"| db[("PostgreSQL")]
    server -->|"business account,<br>row-level security"| db
    server -->|"prepared, not in use"| mail["Resend<br>for emails"]
  end
  demo -.->|"a file the person downloads<br>and chooses to import"| app
```

The server keeps businesses apart twice: in its own code, and again in the database with row-level security.

| Part | In use |
|---|---|
| Demo and app | React 18, Vite 6, Tailwind CSS 3, Lucide icons. The demo also uses Recharts |
| Server | Node.js 26, NestJS 12, TypeScript 6, Prisma 7, Better Auth 1.7 |
| Database | PostgreSQL 18 |
| Tests | Node's test runner, Vitest, Testing Library, Playwright, GitHub Actions |
| Planned, not chosen or not started | A host, an AI provider, payment and messaging providers, Kotlin for Android, Swift for iOS |

```text
apps/web               the demo
apps/app               the app's screens
apps/api               the server and its database changes (prisma/migrations)
assets/brand           logo files and brand guidelines
documentation-assets   screenshots and guides
.github/workflows      automated checks, and publishing the demo by hand
```

## Getting started

You need [Node.js 26](https://nodejs.org) and [Git](https://git-scm.com). The commands work in Windows PowerShell and in other terminals. PostgreSQL is not needed: a private one is installed with the packages.

```powershell
git clone https://github.com/antonyarunga8-hub/AI4SMES.git
cd AI4SMES
npm install
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the demo at http://localhost:3000 |
| `npm run dev:app` | Starts the app at http://localhost:3002 with its server and a private database |
| `npm run dev:api` | Starts only the server, on port 3001 |
| `npm run build` | Builds the demo, the server and the app |
| `npm run preview` | Shows the built demo |
| `npm run lint` | Checks the code style |
| `npm test` | Runs the server's and the demo's tests. Run `npm run build` once before |
| `npx playwright install chromium` | Installs the browser for the next command, the first time only |
| `npm run test:e2e` | Tests the demo and the app in a real browser |

Development needs no settings file. Links from emails appear in the window where you ran `npm run dev:app`, because no email is sent. The data stays in `apps/api/.local`; delete that folder to start again.

### Settings for a live server

There is no live server yet. After `npm run build`, `npm start --workspace apps/api` starts one that also delivers the screens. It refuses to start if a setting is missing or unsafe.

| Setting | Meaning |
|---|---|
| `APP_URL` | The one address people use, starting with `https://` |
| `HOST`, `PORT` | Where the server listens, for example `0.0.0.0` and `10000` |
| `PROXIES` | How many proxies the host puts in front of the server |
| `AUTH_SECRET` | Random text of at least 32 characters |
| `DATABASE_LOGIN_URL`, `DATABASE_APP_URL` | The database, with the login account and the business account |
| `RESEND_API_KEY`, `MAIL_FROM` | The email service and the sender |
| `TESTERS` | The only email addresses that can register, separated by commas |

Enter the secret ones at the host. Never put them in this repository.

`npm run db:setup` prepares a PostgreSQL 18 database at a hosting company, or updates it after a change. It asks for the database address without showing it, checks the result, and writes the database settings and `AUTH_SECRET` to a private file in `apps/api/.hosted`, which Git ignores. Keep that file: an update needs it.

## Checks

GitHub runs the code style check, all tests, the builds and a search for known vulnerabilities on every pull request. On 1 January 2027, 150 server tests, 41 demo tests and 84 browser tests passed, with no known vulnerability in the packages.

The tests do not cover Safari, Firefox, real phones, screen readers, large amounts of data, or a real host. No accountant has reviewed the finance part, and no outsider has tested the security.

## Your records in the demo

- Records from the demo stay in your browser until you remove them. Updates of the demo keep them.
- **Settings** in the demo downloads everything as one file.
- The app can read that file. It shows everything first, leaves sample records out unless you choose them, asks for the currency, and never changes the demo's own copy.

## Security

- Passwords need at least 10 characters and are stored only as hashes. Emails must be confirmed, and logins are limited in number.
- Each role sees only what it may see. The server and the database both check it.
- Changes are written into an activity log that the app cannot change.
- The browser may load scripts, styles and images only from the app's own address.
- Issued invoices, credit notes, quotes and orders cannot be changed.

Known limits: uploaded files are not checked for viruses, the download of all data is not encrypted, there is no two-step login, and the demo stores records unencrypted in the browser. AI4SMEs holds no security or compliance certificate.

Found a weakness? Please tell the owners privately and do not open a public issue.

## Roadmap

Next for the software, in this order. Nothing here has a promised date.

1. Reading a download of all data into a new, empty business
2. A trial host, backups and monitoring
3. AI assistants that work only with the business's own records, say when they don't know, and ask a person before anything important
4. Connections to messaging, payment and social services
5. Paid plans
6. Android and iOS apps

The company's own plan:

- **Phase 1**: Foundation, MVP, pilot customers and initial partnerships
- **Phase 2**: Product launch across customer service, bookkeeping and marketing
- **Phase 3**: Pan-African expansion with multi-language support (Swahili, Pidgin, French)
- **Phase 4**: SME business credit scoring, lending partnerships, and embedded financial services

## Team

- **Melvis Jeremy**, Co-Founder & Chief Executive Officer (CEO)
- **Antony Arunga**, Co-Founder & Chief Technology Officer (CTO)

## Contributing and licence

© 2026 AI4SMEs. All rights reserved. There is no open-source licence: the code is public to read, but using, copying or changing it needs the owners' permission. Please ask them before you prepare a contribution.

The logo has its own [guidelines](assets/brand/brand-guidelines.md).
