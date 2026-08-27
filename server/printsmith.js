/**
 * Fixed PrintSmith MIS knowledge. The shop schema does not change, so the
 * planner uses this catalog instead of interviewing the user or dumping
 * 400+ live tables (many with 100+ unused columns) into a small model.
 */

export const CORE_TABLES = [
  "account",
  "invoicebase",
  "invoice",
  "estimate",
  "salescategory",
  "usedsalescategory",
  "contact",
  "party",
  "comlink",
  "charge",
  "job",
  "jobbase",
  "salesrep",
  "address",
  "depositentry",
  "deposittype",
  "pressdefinition",
  "stockdefinition",
  "productionlocations",
  "preferencespricingmethod",
  "chargedefinition",
  "pricingrecord",
  "apimessages",
  "journal",
];

export const OUTSIDE_SALES_CATEGORIES = ["Brokered Printing", "Outside Bindery"];
export const POSTAGE_CATEGORY = "Postage";

export const PRINTSMITH_MAPPING = {
  ready: true,
  source: "baked-in",
  glossary: {
    customer:
      "A customer is an account (print shop client), not a contact person. Display name is account.title; customer number is account.accountid.",
    invoice:
      "A purchase / invoice is a posted invoice row in invoicebase that also exists in the invoice table. Estimates live in the same invoicebase table but are linked via the estimate table and must be excluded.",
    spend: "Amount a customer spent on an invoice is invoicebase.grandtotal (includes tax).",
    invoice_date:
      "The date a sale happened is invoicebase.pickupdate (when the job was picked up / posted). Do not use invoicecreated for spend-over-time unless asked.",
    postage:
      "Postage is money customers paid us to put postage on their mailings. It is a sales category named Postage (nonsale). Use usedsalescategory.amount joined to salescategory.",
    outside_sales:
      "Outside sales is brokered / outsourced work we sold but did not produce in-house: sales categories Brokered Printing and Outside Bindery.",
    sales:
      "Sales (in-house) is usedsalescategory amounts whose sales category is not nonsale and is not Brokered Printing or Outside Bindery.",
  },
  entities: {
    customer: {
      table: "account",
      idColumn: "id",
      nameColumn: "title",
      codeColumn: "accountid",
      filters: ["COALESCE(a.isdeleted, false) = false"],
    },
    invoice: {
      table: "invoicebase",
      alias: "i",
      idColumn: "id",
      numberColumn: "invoicenumber",
      titleColumn: "name",
      amountColumn: "grandtotal",
      dateColumn: "pickupdate",
      customerFk: "account_id",
      postedJoin: "JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false",
      filters: ["COALESCE(i.voided, false) = false", "COALESCE(i.isdeleted, false) = false"],
    },
    estimate: {
      table: "estimate",
      note: "Rows in invoicebase whose id is in estimate are quotes, not purchases.",
    },
  },
  metrics: {
    sales: {
      label: "Sales",
      description: "In-house product sales excluding postage and outside/brokered work",
      sql: "SUM(CASE WHEN COALESCE(sc.nonsale, false) = false AND sc.name NOT IN ('Brokered Printing', 'Outside Bindery') THEN usc.amount ELSE 0 END)",
    },
    postage: {
      label: "Postage",
      description: "Postage customers paid through us",
      sql: "SUM(CASE WHEN sc.name = 'Postage' THEN usc.amount ELSE 0 END)",
    },
    outside_sales: {
      label: "Outside Sales",
      description: "Brokered Printing + Outside Bindery sold to customers",
      sql: "SUM(CASE WHEN sc.name IN ('Brokered Printing', 'Outside Bindery') THEN usc.amount ELSE 0 END)",
    },
  },
  joins: {
    invoice_sales_breakdown:
      "JOIN usedsalescategory usc ON usc.parentinvoice_id = i.id AND COALESCE(usc.isdeleted, false) = false JOIN salescategory sc ON sc.id = usc.salescategory_id",
  },
  answers: {
    customer_table: "account (title = name, accountid = customer number)",
    invoice_table: "invoicebase INNER JOIN invoice — not estimates, not voided, not deleted",
    invoice_date: "pickupdate",
    spend_amount: "grandtotal",
    postage: "salescategory.name = 'Postage' via usedsalescategory",
    outside_sales: "salescategory.name IN ('Brokered Printing', 'Outside Bindery')",
    sales: "usedsalescategory amounts that are not nonsale and not those outside categories",
  },
};

export const DOMAIN_FACTS = [
  {
    term: "Customer",
    meaning: "account.title (company name), account.accountid (customer number). A contact person is not a customer.",
  },
  {
    term: "Invoice / purchase",
    meaning: "invoicebase INNER JOIN invoice. Exclude estimates, voided, and deleted rows.",
  },
  {
    term: "Estimate / quote",
    meaning: "invoicebase INNER JOIN estimate. Same header table as invoices — never count these as sales.",
  },
  {
    term: "Sale date",
    meaning: "invoicebase.pickupdate (pickup / posted). invoicecreated is when the ticket was opened.",
  },
  {
    term: "Spend",
    meaning: "invoicebase.grandtotal (includes tax). Subtotal is pre-tax.",
  },
  {
    term: "Sales (in-house)",
    meaning: "usedsalescategory amounts that are not nonsale and not Brokered Printing / Outside Bindery.",
  },
  {
    term: "Postage",
    meaning: "salescategory.name = 'Postage' (marked nonsale) via usedsalescategory.",
  },
  {
    term: "Outside sales",
    meaning: "Brokered Printing + Outside Bindery.",
  },
  {
    term: "Taken by",
    meaning: "invoicebase.takenby — free text (Austin, Jan, Counter, Counter2, Counter3, …).",
  },
  {
    term: "Phone / email",
    meaning: "account.phonemain is often blank. Use address.phone/email on billtoaddress_id, or comlink on the contact.",
  },
  {
    term: "Pending list",
    meaning: "invoicebase.onpendinglist. The canned report shows posted invoices only (join invoice). Estimates are excluded.",
  },
  {
    term: "Pending list account",
    meaning: "Bill-to address.name (not account.title). Fall back to account.title when the address name is blank.",
  },
  {
    term: "Wanted / ordered",
    meaning: "wanteddate is the due date the shop works to. ordereddate is when the ticket was entered.",
  },
  {
    term: "Work order / job",
    meaning:
      "An invoice has parent jobs (jobbase.parentinvoice_id) and optional child jobs (jobbase.parentjob_id). Shop tickets join both: jb.id = parent.id OR jb.parentjob_id = parent.id.",
  },
  {
    term: "Charges",
    meaning:
      "Hang on the job (charge.parentjob_id) or the invoice (charge.parentinvoice_id). Real charges have fromaccount, frompress, and fromstock all <> -1.",
  },
  {
    term: "Walk-in",
    meaning: "account.walkin or accountid = '1' / blank title. Treat as <<< Walk-In >>>.",
  },
];

const CATALOG = `PRINTSMITH MIS — schema is FIXED. Use only these tables and columns. Do not invent names.

WORDS
- customer / account / client → account a. Display name = a.title. Customer # = a.accountid.
- invoice / purchase / sale → invoicebase i INNER JOIN invoice inv ON inv.id = i.id
- estimate / quote → invoicebase i INNER JOIN estimate e ON e.id = i.id  (NOT a sale)
- spend / total charged → i.grandtotal (includes tax)
- subtotal → i.subtotal (pre-tax). "subtotal minus postage" = SUM(i.subtotal - postage per invoice)
  postage per invoice from usedsalescategory + salescategory.name = 'Postage' (aggregate first)
- sale date → i.pickupdate   (NOT invoicecreated unless they ask when the ticket was opened)
- postage → usedsalescategory where salescategory.name = 'Postage' (nonsale)
- outside sales → salescategory.name IN ('Brokered Printing','Outside Bindery')
- sales (in-house) → usedsalescategory amounts that are NOT nonsale and NOT those two names
- taken by / CSR → i.takenby (free text: Austin, Jan, CeCe, Counter, Counter2, Counter3, …)
- contact person → contact c (c.id = party.id); first/last name live on party, not contact
- phone / email → address.phone / address.email on a.billtoaddress_id. a.phonemain is often blank.
  Also comlink.value where comlink.type IN ('Phone','Cell','E-Mail') and comlink.party_id = contact.id
- pending list (canned) → posted invoices with i.onpendinglist (estimates excluded)
- pending list Account column → bill-to address.name, fallback account.title
- wanted → i.wanteddate (due). ordered → i.ordereddate (entered)
- overdue (shop floor) → pending invoices whose wanteddate is before today
- jobs → parent jobbase.parentinvoice_id; children jobbase.parentjob_id
  Always include both: JOIN jobbase jb ON jb.id = parent.id OR jb.parentjob_id = parent.id
- press schedule → pending, not completed, parentjob.pricingpressdefinition_id IS NOT NULL
- stock schedule → pending, not completed, jb.stock_id → stockdefinition
- deposits → depositentry.parentinvoice_id, depositentry.depositnumber 1/2/3
- new customers → account.accountcreateddate this month, walkin=false, prospect=false
- sales by sales rep → posted invoices, pickupdate, group by salesrep.name
- closeout sales → invoicebase.accounthistorydata_id → salesbasepickups → salesbase.closeoutdate
- real charges → charge.fromaccount <> -1 AND frompress <> -1 AND fromstock <> -1
- charge types → chargedefinition → chargecategory → chargecommand.commandtype (PREPRESS, BINDERY)
- estimator → preferencespricingmethod.estimator (SheetPressDefinitions, ColorCopierDefinitions, Signage, BlankStock, OutsideServices, …)
- walk-in → a.walkin OR a.accountid = '1'
- contact phone via party_comlinks (party_id, comlinks_id) not comlink.party_id alone
- api message / apimessages / API log → apimessages (PrintSmith REST log). Newest first by created. Never treat this as customer spend.
- "last N <things>" with no days/months word → LIMIT N newest rows of that thing, NOT "past N days of sales"
- journal / journal entry → journal (not invoices). Newest id first.

POSTED INVOICES (use this unless they ask for estimates)
FROM invoicebase i
JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false
WHERE COALESCE(i.voided, false) = false
  AND COALESCE(i.isdeleted, false) = false

TABLES
account a
  id, title, accountid, balance, balance30day, balance60day, balance90day, balancecurrent,
  phonemain, lastinvoicedate, lastpaymentdate, termsnet, timetopay, taxexempt, walkin, prospect,
  isdeleted, contact_id, salesrep_id, billtoaddress_id, shiptoaddress_id

invoicebase i
  id, invoicenumber, name, grandtotal, subtotal, pricesubtotal,
  pickupdate, invoicecreated, ordereddate, wanteddate, completeddate,
  takenby, createdby, username, status, voided, isdeleted, completed,
  onpendinglist, amountdue, customerpo, account_id, contact_id, salesrep_id
  -- i.status is estimate outcome: Won / Lost / Neutral / '' (blank on posted invoices)
  -- i.name is the job title on the ticket

invoice inv     — id, isdeleted   (row exists ⇒ posted invoice)
estimate e      — id, isdeleted   (row exists ⇒ quote, not a sale)

usedsalescategory usc
  id, amount, isdeleted, parentinvoice_id, salescategory_id, parentjournal_id

salescategory sc
  id, name, nonsale, shipping, interest, isdeleted
  In-house names include Printing, Bindery, Prepress, B&W Copy, Color Copy,
  Large Format Printing, Mailing, Graphics, Delivery, Promo, Misc…, Specialties.
  Nonsale: Postage, Shipping, Interest, Disc-Markups.

jobbase jb — id, description, notes, qtyordered, jobindex, parentinvoice_id, parentjob_id,
  salescategory_id, stock_id, pricingpress_id, pricingcopier_id, pricingmethod_id, pricingrecord_id,
  pricingpressdefinition_id, parentsize_id, runsize_id, finishsize_id, foldedsize_id,
  qtyordered, pressqty, doublesided, isdeleted, jobstatusid, estimator lives on preferencespricingmethod
job j      — id, isdeleted  (same “real row” pattern as invoice)
charge ch  — id, description, notes, price, quantity, starthours, endhours, startminutes, endminutes,
  parentinvoice_id, parentjob_id, chargedefinition_id, fromaccount, frompress, fromstock, isdeleted
chargedefinition cdef — id, quantitytype ('Time' or qty), parent_id → chargecategory
depositentry d — amount, date, depositnumber, referencenumber, parentinvoice_id, type_id, isdeleted
pressdefinition press — id, name, machinename
stockdefinition stock — id, name, stocknumber, binlocation, vendor_id, onhand
productionlocations loc — id, name   (i.documentlocation_id)
preferencespricingmethod ppm — id, estimator, method, title
pricingrecord pr — bindprice, prepprice, totalprice, unitprice
salesbase sb — closeoutdate, totalsales, taxablesales  (via accounthistorydata → salesbasepickups)

contact c  — id (= party.id), parentaccount_id, isdeleted
party p    — id, firstname, lastname
comlink cl — type, value, isdeleted   (join party_comlinks: party_id, comlinks_id)
address addr — name (Account on tickets), street1, street2, city, state, zip, email, phone
salesrep sr  — id, name, isdeleted
apimessages — id, created, reqmethod, url, messageid, isretry, retrycount, retrystatus, reqpayload, resppayload
  REST request log. Last N API messages → ORDER BY created DESC, id DESC LIMIT N. Do not use invoicebase.
journal j — id, name, description, referencenumber, total, username, account_id, invoice_id, isdeleted

JOINS
category: JOIN usedsalescategory usc ON usc.parentinvoice_id = i.id AND COALESCE(usc.isdeleted,false)=false
          JOIN salescategory sc ON sc.id = usc.salescategory_id
jobs:     JOIN jobbase parent ON parent.parentinvoice_id = i.id AND COALESCE(parent.isdeleted,false)=false
          JOIN jobbase jb ON (jb.id = parent.id OR jb.parentjob_id = parent.id) AND COALESCE(jb.isdeleted,false)=false
contact:  JOIN contact c ON c.id = i.contact_id JOIN party p ON p.id = c.id
bill-to:  JOIN address addr ON addr.id = i.billtoaddress_id   -- tickets use invoice bill-to, not only account
          customer = COALESCE(NULLIF(addr.name,''), a.title)
deposits: JOIN depositentry d ON d.parentinvoice_id = i.id AND COALESCE(d.isdeleted,false)=false
closeout: JOIN accounthistorydata h ON h.id = i.accounthistorydata_id
          JOIN salesbasepickups sbp ON sbp.accounthistoryitem_id = h.id
          JOIN salesbase sb ON sb.id = sbp.salesbase_id

METRIC SQL (copy exactly — PostgreSQL 9.3, no FILTER)
sales         = SUM(CASE WHEN COALESCE(sc.nonsale,false)=false AND sc.name NOT IN ('Brokered Printing','Outside Bindery') THEN usc.amount ELSE 0 END)
postage       = SUM(CASE WHEN sc.name = 'Postage' THEN usc.amount ELSE 0 END)
outside_sales = SUM(CASE WHEN sc.name IN ('Brokered Printing','Outside Bindery') THEN usc.amount ELSE 0 END)

SQL RULES
- This database is PostgreSQL 9.3. Do NOT use FILTER (WHERE ...). Use SUM(CASE WHEN ... THEN x ELSE 0 END).
- No jsonb, no ON CONFLICT, no generated columns.
- Single WITH/SELECT. Money: ROUND(x::numeric, 2). Dates: CURRENT_DATE / date_trunc.
- Alias result columns snake_case. Never SELECT * from invoicebase or account.
- Exclude deleted/voided. Do not invent tables (there is no customers or invoices table).`;

const EXAMPLES = `FEW-SHOT (follow this JSON shape)

Q: top 5 customers last 90 days
{"sql":"SELECT a.title AS customer, a.accountid AS customer_number, ROUND(SUM(i.grandtotal)::numeric, 2) AS spent, COUNT(*)::int AS invoices FROM invoicebase i JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false JOIN account a ON a.id = i.account_id AND COALESCE(a.isdeleted, false) = false WHERE COALESCE(i.voided, false) = false AND COALESCE(i.isdeleted, false) = false AND i.pickupdate >= CURRENT_DATE - INTERVAL '90 days' GROUP BY a.id, a.title, a.accountid ORDER BY spent DESC LIMIT 5","title":"Top 5 customers last 90 days","insightHint":"Rank by spend.","chart":{"type":"bar","x":"customer","y":["spent"],"title":"Top customers"}}

Q: invoices for accounts named volvo this month
{"sql":"SELECT a.title AS customer, a.accountid AS customer_number, i.invoicenumber AS invoice_number, i.name AS invoice_title, ROUND(i.grandtotal::numeric, 2) AS amount, i.pickupdate AS invoice_date, i.takenby FROM invoicebase i JOIN invoice inv ON inv.id = i.id AND COALESCE(inv.isdeleted, false) = false JOIN account a ON a.id = i.account_id AND COALESCE(a.isdeleted, false) = false WHERE COALESCE(i.voided, false) = false AND COALESCE(i.isdeleted, false) = false AND a.title ILIKE '%volvo%' AND i.pickupdate >= date_trunc('month', CURRENT_DATE) ORDER BY i.pickupdate DESC","title":"Volvo invoices this month","insightHint":"List tickets.","chart":null}

Q: open estimates
{"sql":"SELECT a.title AS customer, i.invoicenumber AS estimate_number, i.name AS title, ROUND(i.grandtotal::numeric, 2) AS amount, i.invoicecreated AS created, i.status, i.wanteddate FROM invoicebase i JOIN estimate e ON e.id = i.id AND COALESCE(e.isdeleted, false) = false JOIN account a ON a.id = i.account_id AND COALESCE(a.isdeleted, false) = false WHERE COALESCE(i.isdeleted, false) = false AND COALESCE(i.voided, false) = false AND COALESCE(i.status, '') NOT IN ('Won','Lost') ORDER BY i.invoicecreated DESC","title":"Open estimates","insightHint":"Quotes not marked Won or Lost.","chart":null}

Q: last 10 api messages
{"sql":"SELECT id, created, reqmethod AS method, url, messageid AS message_id, isretry AS is_retry, retrycount AS retry_count, retrystatus AS retry_status, LEFT(COALESCE(reqpayload, ''), 240) AS request, LEFT(COALESCE(resppayload, ''), 240) AS response FROM apimessages ORDER BY created DESC NULLS LAST, id DESC LIMIT 10","title":"Last 10 API messages","insightHint":"PrintSmith REST log, not sales.","chart":null}`;

export function printsmithPromptBlock() {
  return `${CATALOG}\n\n${EXAMPLES}`;
}

export function printsmithMapping() {
  return structuredClone(PRINTSMITH_MAPPING);
}
