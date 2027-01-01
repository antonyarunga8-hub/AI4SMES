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
- `apps/api`: the server, with accounts, businesses, roles, invitations, customer records and invoices. It is not online yet
- `apps/app`: the screens for that server. It is separate from the demo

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

#### What works there now

- **Accounts**: register, confirm the email, log in, reset the password, several businesses, invitations, and eight roles: owner, admin, sales manager, finance manager, marketing manager, purchasing manager, member and viewer
- **Customers**: contacts and companies with search, a warning about duplicates, and CSV export
- **Deals**: five stages from Discovery to Won or Lost. Amounts are exact, and each keeps its own currency
- **Tasks and history**: tasks with a due date and a responsible person, and a written history of calls, meetings and messages. The app does not call or send anything itself
- **Reminders**: the home page shows each person what waits for them, such as late tasks, posts to go out today, texts to review and late orders. It is worked out from the records each time and shows only what their role may see. No emails or messages are sent
- **Automatic tasks**: owners and admins can switch on rules that add a task, for example when an invoice is a week late, when nothing happened with a deal, or every Friday. A rule adds tasks and does nothing else. It says beforehand how many it would add, adds one for each occasion and at most 50 a day, and keeps a list of them
- **Companies and contacts from a CSV file**: up to 1000 lines at a time, from any spreadsheet app. The app suggests which column is which, and shows what is new, already there or cannot be used before anything is saved. Then everything is saved or nothing. Records that are already there are skipped and never changed
- **Merging customers**: two records of the same company or contact become one. The person chooses which stays and, where they differ, which values. Deals, tasks and history move, values that are given up are written into the history, and the other record is archived. Invoices and quotes stay as they were written
- **Leads from the demo**: reads the file from "Download my data" and shows everything before saving. Sample leads stay out unless chosen, and the person chooses the currency
- **Invoices**: a draft becomes an invoice with the next number, without gaps, and cannot be changed after that. People enter their own tax rates, and tax is rounded once for each rate. An invoice can be printed, copied or made void
- **Quotes**: a price for a customer, with the same items and taxes as an invoice and a day until which it is valid. Members write drafts, and owners, admins, sales managers and finance managers issue them. Then a quote has its own number and is fixed. People write down what the customer answered, and an accepted quote can become one draft invoice
- **Credit notes**: take back all or part of an issued invoice, never more than is left of it. Each has its own number without gaps and cannot be changed. What the customer owes goes down at once. If they already paid more, the app shows what they get back, and a person writes down that the money was returned
- **Payments and expenses**: part payments that someone writes down, expenses with the tax in them, what is owed and overdue, and money in and out by month, for each currency
- **Recurring invoices**: the same invoice every few weeks or months. On its day the app writes a draft, and a person checks and issues it. A recurring invoice starts switched off, and days that pass while it is off are left out
- **Invoices from the demo**: each keeps its number, date and amount. The person chooses the currency and the day it was paid, because the demo saved neither. Missing tax and due dates stay missing
- **Content**: pages, articles, and questions with answers. A draft can wait for a review, be approved or be sent back. Every saved text stays readable and can be put back, and a changed text needs a new approval. Approved texts can be published at once or at a planned time
- **Public website**: each business can open one at `/site/<address>`, with pages, articles and questions. Visitors see only published copies, so a new draft changes nothing for them. It is plain HTML without scripts or cookies. Until the app has a host, it is reachable only from your computer, and search engines are asked to stay away
- **Purchasing budgets and report**: money set aside for purchases, and what is left of it. An approved purchase counts until it is cancelled. The app warns before the approval when the budget is too small, and stops nobody. The report adds up the orders of any time by month and supplier, each currency on its own
- **Documents**: contracts, signed quotes, invoices, delivery notes and other papers of a company, contact, supplier or purchase, as images or PDFs. Everyone in the business can open them. The home page shows what ends within 30 days to those who manage customers or approve purchases. When two customers are merged, their documents move along. Files are not checked for viruses
- **Expenses of an order**: an order can be added as an expense with the fields filled in, and the order lists its expenses for those who see finance. The app pays nobody
- **Images and files**: JPEG and PNG images and PDFs in texts, and images in posts, up to 5 MB each and 100 MB for each business. They are kept in the database, so no other storage is needed. The app makes images smaller, and the server removes what cameras hide in them, such as the place. A PDF stays as it is, and nothing is checked for viruses. Visitors can open a file only while a published text shows it
- **Questions from the demo**: arrive as drafts, so someone can check them first
- **Marketing**: a calendar by month, week and day, campaigns with an objective, and posts for each channel. A post can be reviewed, approved or sent back, and a changed text or image needs a new approval. A post can show up to 10 images in an order, and keeps them once it went out. The app is connected to no social network and posts nothing: a person posts it and writes that down
- **90-day plan**: three themes, an objective for each week, and suggested posts, all editable. The suggestions come from a fixed list in English, not from AI. Removing a plan keeps every post someone has worked on
- **Results and budgets**: people type in how many a post reached, and its reactions, clicks and enquiries. An empty field stays unknown and does not count as zero. A deal or an expense can name its campaign, so a campaign shows what it brought and cost. Amounts in different currencies are not compared, and nothing is read from a network
- **Purchasing**: suppliers, and purchases that go from the first idea to a complete delivery. People write down whom they asked and what each supplier answered. The app marks the lowest price in each currency and the earliest delivery, and asks for a reason if a cheaper quote is not taken. A purchase needs an approval before it becomes a numbered order, which can be printed and no longer changed. The app finds, checks and contacts no supplier, and pays nobody
- **Campaigns from the demo**: each becomes a draft post without a day, because the demo posted nothing
- **Request limit**: one person can send 300 requests a minute, whatever device they use
- **Your data**: an owner can download everything the business has saved as one zip file, with all records as spreadsheets and JSON, and all images and documents. It is not encrypted, and the app cannot read it back in yet
- **Activity log** of every change. Records are archived, never deleted. Only a file that no text shows can be deleted for good

The app does not send invoices, collect money or know the tax rules of any country. Double-entry accounts and tax returns are not built yet. Neither are own domains, AI, reminders by email, automation beyond adding tasks, integrations and mobile apps.

`apps/api/src/access.ts` lists what each role may do. A viewer sees customer records and content but changes nothing. Only owners, admins and marketing managers approve and publish content, approve posts, set campaign budgets and make 90-day plans. Only owners, admins, finance managers and purchasing managers approve purchases, write orders and note that a supplier was checked. Everyone in the business sees purchases with their prices. Only owners and admins decide about automatic tasks. What a campaign cost is shown only to those who see finance. Only owners, admins and finance managers see invoices, credit notes, payments and expenses. Everyone in the business sees quotes. The database also refuses changes by viewers, approvals and orders by other roles, and finance to those who may not see it.

#### Addresses for other programs

Every record belongs to a business: `/api/v1/businesses/<business>/<kind>`, where the kind is `companies`, `contacts`, `deals`, `tasks`, `notes`, `expenses`, `campaigns`, `posts` or `suppliers`.

| Request | Result |
|---|---|
| `GET …/<kind>?search=&page=&archived=1` | 50 records per page, with the total |
| `GET …/<kind>/<id>` | One record with what belongs to it |
| `POST …/<kind>` | Adds a record. A likely duplicate answers 409 unless `allowDuplicate` is `true` |
| `PATCH …/<kind>/<id>` | Changes the fields sent. `updatedAt` must be the version you read, or the answer is 409 |
| `GET …/pipeline` | Deals and exact totals per stage and currency |
| `GET …/<kind>/<id>/merge?from=<id>`, `POST …/<kind>/<id>/merge` | For `companies` and `contacts`. The first says what would move. The second moves it, with `fromId`, `updatedAt` and `fromUpdatedAt` of the two records, and `take`, the fields to take over |
| `POST …/import/<kind>/check`, `POST …/import/<kind>` | 1 to 1000 `rows` of `companies` or `contacts`, for those who may export them. A contact has `company`, a name. The check answers for each row with its `problems` and the record or earlier row that is the `same`, and saves nothing |
| `GET …/export/<kind>.csv` | Companies, contacts or deals, for owners, admins and sales managers. Expenses, issued invoices or credit notes, for those who see finance. Suppliers, for those who approve purchases |
| `GET …/everything`, `GET …/everything/download` | For owners. The first says how large the files are, the second is a zip file with everything. One at a time for each business, and it is written into the activity log |
| `GET …/invoices?status=&search=&today=` | `status` is `draft`, `open`, `overdue`, `paid`, `refund`, `credited` or `void`. `today` is the person's own date |
| `POST …/invoices`, `PUT …/invoices/<id>` | Saves a draft with its `lines`. The server works out every total |
| `POST …/invoices/<id>/issue` | Gives it the next number and fixes it |
| `POST …/invoices/<id>/void` | Makes it void, with a `reason`, or discards a draft |
| `POST …/invoices/<id>/payments` | Writes down a payment. `…/payments/<id>/cancel` cancels one entered by mistake |
| `POST …/invoices/<id>/credit-notes` | Writes a credit note with `issuedOn`, `reason` and either `lines` or `whole: "yes"` |
| `POST …/invoices/<id>/refunds` | Writes down money given back, up to what the customer paid too much |
| `POST …/recurring-invoices`, `PUT …/recurring-invoices/<id>` | Saves all of it: `lines`, `every`, `unit` (`week` or `month`), `startsOn`, `endsOn` and `dueInDays`. `…/<id>/start`, `…/pause` and `…/remove` switch it on or off or take it away |
| `GET …/offers?status=&search=&deal=&today=` | Quotes for customers. The API calls them offers, because a quote there is the price of a supplier |
| `POST …/offers`, `PUT …/offers/<id>` | Saves a draft with its `lines` |
| `POST …/offers/<id>/<step>` | `issue`, `accept`, `decline`, `reopen`, `withdraw` or `discard`. `invoice` makes a draft invoice, with `issuedOn` and `dueOn` |
| `GET …/finance/summary?today=&from=&to=` | What is owed, invoiced, received and spent, for each currency |
| `GET` or `PATCH …/finance/settings` | What appears on invoices, and the next number |
| `GET …/attention?today=` | What waits for this person. `today` is the day where they are |
| `GET …/automations`, `GET …/automations/<id>` | The rules for automatic tasks, and one with its latest tasks. `ready` says how many it would add if it were switched on now |
| `POST …/automations`, `PATCH …/automations/<id>` | `trigger` is `invoice_late`, `order_late`, `deal_won`, `deal_quiet`, `weekly` or `monthly`. `days` is a number of days, for `weekly` the weekday from 0, Sunday, and for `monthly` the day from 1 to 28. A new rule is switched off |
| `POST …/automations/<id>/start`, `pause` or `remove` | The running server looks every 5 minutes. A rule works with the rights of the person who switched it on, and rests when they are no longer an owner or admin |
| `GET …/purchases?status=&search=` | `status` is `draft`, `review`, `approved`, `ordered`, `received` or `cancelled` |
| `POST …/purchases`, `PUT …/purchases/<id>` | Saves a purchase with its `items`. A change needs a new approval |
| `POST …/purchases/<id>/quotes` | Writes down that a supplier was asked. `…/quotes/<id>/answer` saves the price or that they declined, and `…/remove` takes it off the list |
| `POST …/purchases/<id>/choose`, `submit`, `approve`, `return`, `order` or `cancel` | The steps of a purchase. `order` gives it the next number and fixes it. Nothing is sent |
| `POST …/purchases/<id>/deliveries` | Writes down what arrived. With `complete`, the order is finished |
| `GET …/purchase-budgets?archived=`, `GET …/purchase-budgets/<id>` | Budgets with what is `planned` (approved), `ordered` and `left`. `others` counts purchases in another currency |
| `POST …/purchase-budgets`, `PATCH …/purchase-budgets/<id>` | For those who approve purchases. The currency stays as it is. `POST …/purchases/<id>/budget` with `budgetId` says which budget pays |
| `GET …/purchasing/report?from=&to=`, `GET …/export/orders.csv?from=&to=` | Orders between two days in UTC, at most three years. The file is for those who approve purchases |
| `GET …/documents?supplierId=`, `?purchaseId=`, `?companyId=` or `?contactId=`, `GET …/documents/<id>`, `…/<id>/data` | The papers of one record, up to 50 each. They share the 100 MB with the files, and are never on the website |
| `POST …/documents?kind=&name=&validUntil=&note=&supplierId=` | Adds a document to a supplier, or with `purchaseId`, `companyId` or `contactId` to one of those. The body is the file itself. `DELETE …/documents/<id>` removes it for good |
| `GET …/suppliers/<id>/history` | How often a supplier was asked, answered, and delivered on time or late |
| `GET …/content?kind=&status=&search=&archived=1` | `kind` is `page`, `article` or `question`. `status` is `draft`, `review` or `approved` |
| `POST …/content`, `PATCH …/content/<id>` | Saves a text. Changing it makes it a draft again |
| `POST …/content/<id>/submit`, `approve` or `return` | Asks for a review, approves, or makes it a draft again with a `note` |
| `POST …/content/<id>/publish` or `withdraw` | Puts an approved text on the website, or takes it off |
| `POST …/content/<id>/schedule` | Plans when an approved text goes online (`publishAt`), or cancels that with `null`. The running server looks for due texts every 15 seconds and publishes them with the rights of the person who planned it. After a pause, it catches up |
| `GET …/calendar?from=&to=` | Posts, campaigns, plans and website texts of up to 101 days |
| `POST …/posts`, `PATCH …/posts/<id>` | `images` is a list of up to 10 file ids, in the order people see them |
| `POST …/posts/<id>/submit`, `approve` or `return` | Works as for content |
| `POST …/posts/<id>/posted` or `unposted` | Writes down that a person posted it, with `postedOn` and perhaps `postedLink`, or takes that back. Nothing is sent |
| `POST …/posts/<id>/results` | Saves `reach`, `reactions`, `clicks` and `enquiries` as typed in, with the day they are from (`measuredOn`). Without numbers, the results are removed |
| `GET …/marketing/results?from=&to=` | What went out, by channel, with these numbers |
| `GET …/campaigns/<id>/results` | The posts, deals and expenses of a campaign. `money` is `null` for those who do not see finance |
| `GET` or `POST …/plans`, `PATCH …/plans/<id>`, `POST …/plans/<id>/remove` | 90-day plans. A new one takes `startsOn`, `weekdays` from 0, Sunday, and `channels` |
| `GET` or `PUT …/site` | The settings of the website |
| `GET …/content/<id>/versions`, `GET …/versions/<number>` | Every text that was saved |
| `GET …/files?search=&page=`, `GET …/files/<id>` | Images and PDFs, 24 per page, and the texts and posts that show one. `images=1` leaves out PDFs |
| `GET …/files/<id>/data` | The file itself |
| `POST …/files?name=&description=` | Adds a file. The body is the file itself |
| `DELETE …/files/<id>` | Deletes a file for good. While a text or post shows it, the answer is 409. Send `{}` as the body |
| `POST …/content/<id>/restore` | Puts the version with this `number` back as a new draft |

Every change to an invoice or content also needs the `updatedAt` you read, so the same payment sent twice counts once.

Amounts are text such as `"1250.50"` with a `currency`. Errors have a `code` and, for wrong input, the `field`.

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

- **Phase 1 : Foundation, MVP, pilot customers & initial partnerships.
- **Phase 2 : Product Launch across Customer Service, Bookkeeping, and Marketing.
- **Phase 3 : Pan-African expansion with multi-language support (Swahili, Pidgin, French).
- **Phase 4 : SME business credit scoring, lending partnerships, and embedded financial services.

---

## License
© 2026 AI4SMEs. All rights reserved.
