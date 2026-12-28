# AI4SMEs

> One intelligent workspace. Every business operation. Connected by AI. That is what we are building; this repository holds an early demo.

---

## Overview

The demo runs entirely in the browser. It has no server, no user accounts and no connection to an AI model, WhatsApp or a payment provider. Records are stored, unencrypted, in the browser's local storage, so don't enter sensitive information.

Africa is part of the company's origin and remains an important market. The platform is being built for businesses anywhere.

### Executive Leadership Team
- **Melvis Jeremy** – Co-Founder & Chief Executive Officer (CEO)
- **Antony Arunga** – Co-Founder & Chief Technology Officer (CTO)

---

## What the demo does

| Tool | In the demo now | Planned |
|---|---|---|
| Jambo AI | Answers a few set questions from saved records, in English | AI model, voice, more languages |
| WhatsApp simulator | Shows example replies; sends nothing | WhatsApp connection |
| Customer service | FAQ list and simulated replies | AI answers, web chat, appointment booking |
| Bookkeeping | Create, print and track invoices; CSV export; M-Pesa payment simulation | Expenses, payments, automatic reminders |
| Marketing | Drafts from templates and a campaign list | AI writing, publishing, results |
| Sales | Track leads through four stages; CSV export | Lead scoring, automatic follow-ups |
| Business advisor | Summary of invoices and leads, printable report | Forecasts and AI recommendations |

All data can be downloaded as one file from Settings.

---

## Technology

- **Frontend**: React 18, Vite 6, TailwindCSS 3
- **Icons**: Lucide React
- **Charts**: Recharts
- **Tests**: Vitest, Testing Library, Playwright
- **Build**: Node.js, npm, PostCSS, Autoprefixer
- **Server (not used by the demo yet)**: NestJS 12, TypeScript 6, PostgreSQL 18, Prisma 7, Better Auth 1.7

### Folders
- `apps/web`: the demo
- `apps/api`: the start of the server, with accounts, businesses, roles and invitations. It sends no real email and is not online yet
- `apps/app`: the screens for that server. It holds no business tools yet and is separate from the demo

---

## Getting started

### Prerequisites
- Node.js 26 (the version used for automated checks)
- npm

### Run Locally

```bash
# 1. Clone the repository
git clone https://github.com/antonyarunga8-hub/AI4SMES.git
cd AI4SMES

# 2. Install dependencies
npm install

# 3. Start development server
npm run dev
```

### Run the server

```bash
npm run dev:api
```

This starts a private PostgreSQL and the server on port 3001, reachable only from your computer. Emails are shown in the window instead of being sent. The data stays in `apps/api/.local`; delete that folder to start again.

```bash
npm run dev:app
```

This starts the same server together with its screens. Open http://localhost:3002, and find the links from emails in the window where you ran the command.

### Settings for a live server

There is no live server yet. `npm run build` followed by `npm start --workspace apps/api` starts one that also delivers the screens. It refuses to start if a setting is missing or unsafe.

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

### Build for Production

```bash
npm run build --workspace apps/web   # the demo, in apps/web/dist
npm run build                        # the demo, the server and its screens
```

### Run the checks

```bash
npm run lint
npm test
npx playwright install chromium   # first time only
npm run test:e2e
```

The server's tests start their own temporary PostgreSQL and delete it afterwards.

---

## Company roadmap

- **Phase 1 (Year 1)**: Foundation, MVP, pilot customers & initial partnerships.
- **Phase 2 (Years 1–2)**: Product Launch across Customer Service, Bookkeeping, and Marketing.
- **Phase 3 (Years 2–4)**: Pan-African expansion with multi-language support (Swahili, Pidgin, French).
- **Phase 4 (Years 4–10)**: SME business credit scoring, lending partnerships, and embedded financial services.

---

## License
© 2026 AI4SMEs. All rights reserved.
