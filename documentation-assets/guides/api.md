# Addresses for other programs

The server in `apps/api` answers at these addresses. It is not online yet, and there are no keys for other programs: requests need the login of a person.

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
| `GET …/everything/read` | For owners. Whether a download can be read into this business now. It must be empty |
| `POST …/everything/read/check`, `POST …/everything/read` | The zip file as it was downloaded, up to 150 MB. The first tries everything, says what is in it and saves nothing. The second saves all of it or nothing. One at a time for the whole server |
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
