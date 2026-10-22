# School onboarding — what we collect, and what happens after payment

**Status:** built 2026-10-22 (§8 maps it to the code). It extends the payment flow in `DOCS/PAYMENTS-WORKFLOW.md` §2.5. The academic year default is June 1 – May 31 (agreed).

## Why

Today Add School takes only the name, city, address, admin and plan. Managing a school, billing it correctly, and keeping the relationship easy need more:
- the correct GST on the invoice;
- proof that the school accepted our terms;
- the right person to bill;
- the right academic year and board from day one.

## 1. Add School wizard (Platform Admin)

| Step | Fields (\* = required) | Used for |
|---|---|---|
| 1. School | Name\*, type\*, **legal entity name\*** (trust / society / company that owns the school), **entity type** (trust / society / company / proprietor / government), address line\*, city\*, **State\***, **PIN\***, school phone, website | Invoice "Bill to"; GST place of supply; the record |
| 2. Tax (optional) | **GSTIN**, **PAN** | Invoice: the buyer's GSTIN, so the school can claim GST. The GSTIN's first two digits must match the State. |
| 3. Profile | **Board\*** (CBSE / ICSE / State board / IB / Cambridge / Other), **medium** (English / Telugu / Hindi / …), **classes run\*** (from–to, e.g. Nursery–10), **academic year start month\*** (default **June**), UDISE+ code, affiliation number | Syllabus and subjects, class setup, the academic year, reports and certificates |
| 4. Contacts | **School admin\*** (name, email = login, WhatsApp mobile), **Principal** (name, mobile, email), **Correspondent / owner** (name, mobile), **Accountant** (name, mobile, email) | The admin gets the login. Bills, reminders and the pay link go to the admin **and** the accountant. Renewal notices also go to the correspondent. |
| 5. Size & commercial | Approx. students\*, approx. staff\*, sales owner (Platform Admin user), referral / source, target go-live date, notes | Check the plan's staff limit; estimate WhatsApp credit; follow-up |
| 6. Needs | Parent/student portals (yes/no), WhatsApp messages (yes/no), online fee collection (interested / later / no), help importing existing data (yes/no) | Turns on features; creates follow-up tasks (fee-collection setup, data import) |
| 7. Plan & price | Plan, billing, discount (as today) | Payment request |
| 8. Review & send | Preview of the WhatsApp message and email | Creates everything and sends the pay link |

Checks:
- PIN is 6 digits.
- GSTIN has 15 characters and its state code matches the State.
- PAN is in the AAAAA9999A format.
- Mobiles are Indian.
- If the staff count is more than the plan allows, Platform Admin is warned.

## 2. Pay page (the school, before paying)

1. **Billing details to confirm:** legal name, billing address and GSTIN, pre-filled from onboarding. The school can correct them; the tax invoice is issued only after payment, so it always carries the right details.
2. **Required tick box:** "I accept the Terms & Conditions, the Refund & Cancellation Policy and the Data Processing terms, on behalf of <school>."
   - We store who accepted (name and mobile entered on the page), when, the IP address, the bill, and the **version** of each document.
   - If the terms change later, the school accepts again on its next payment.

## 3. GST on the invoice (built from the State)

- **WLYL's state** comes from `BILLING_GSTIN` (its first 2 digits).
- **School in the same state:** CGST 9% + SGST 9%.
- **School in another state:** IGST 18%.
- **No State on file** (older schools): the invoice can't be issued with a split. Platform Admin is asked to add the State; until then it keeps one "GST 18%" line, flagged.
- **What the invoice shows:** place of supply (state name and code), SAC, buyer GSTIN if any, legal name, and the billing address with State and PIN.

## 4. After payment — in this order

1. **Invoice:** WhatsApp `plan_payment_received` with the invoice PDF, and the same by email, to the admin and the accountant.
2. **Welcome / partnership message:** WhatsApp `school_welcome` and an email to the admin, principal and correspondent: "Welcome to WeLearnYouLearn", who their WLYL contact is (the sales owner), and the support email and number.
3. **Setup checklist:** shown in the same welcome message (what to do first) and on the dashboard after sign-in.
4. **Login details with the website link:**
   - The admin's set-password link (valid 3 days) and `https://<domain>/login`, in the welcome WhatsApp (Sign in button) and the email.
   - The login is the admin's email.

## 5. First-login setup checklist (school admin)

Each item is ticked automatically when its data exists, and Platform Admin sees the progress for every school:
1. School logo and receipt header
2. Academic year (already created from the start month) and classes & sections (pre-filled from "classes run")
3. Staff accounts
4. Students and parents (Excel import)
5. Fee structure
6. WhatsApp (if chosen): send a test notice
7. Online fee collection (if chosen): appears when that feature is built

## 6. Academic year default

- **Start month:** June by default; Platform Admin can change it per school (step 3).
- **Recommended dates:** June 1 – May 31, so May (the summer break) still belongs to a year.
- **To confirm with the user:** "June to April" was asked for, which would leave May outside every year. See §7.

## 7. Open points (resolved)

- Academic year end: **May 31** (agreed).
- Meta template `school_welcome` (utility): welcome text, checklist summary, and a "Sign in" URL button `https://<domain>/{{1}}`.
- Older schools: Platform Admin → the school's page gets the same fields, to fill in State and the other details over time.

## 8. As built

| Piece | Where |
|---|---|
| Rules (shared by the browser and the server) | `lib/schoolDetails.ts`; GST states, the GSTIN check and the CGST/SGST/IGST split in `lib/gst.ts` |
| Saving and reading, academic year from the start month, classes created (section A) | `lib/schoolProfile.ts` |
| Wizard, 8 steps | `app/platform-admin/components/AddSchoolWizard.tsx` and `components/school/SchoolDetailsFields.tsx`; `POST /api/schools` with `details`, `admin_mobile` and `plan` |
| Older schools: edit the details, see the checklist and the Terms acceptance | Platform Admin → school → School details (`SchoolDetailsPanel`), `GET/PUT /api/platform/schools/[id]/details` |
| Invoice "bill to" kept on the invoice; still editable while it is a payment request; frozen once issued | `saas_invoices.bill_to_*`, set in `lib/bills.ts` (at creation and at issue) |
| Pay page: Terms acceptance (stored with name, mobile, IP and versions) and billing details correction | `recordConsent` in `lib/billPayments.ts`, table `terms_acceptances`; the version is `LEGAL_EFFECTIVE_DATE` |
| After payment, in order: invoice → welcome + checklist → login and website link | `onRequestPaid()` in `lib/planOnboarding.ts` |
| Who gets what | Pay link and invoice: admin + accountant. Welcome: admin by WhatsApp; admin, principal and correspondent by email. Bill emails and reminders also go to the accountant. |
| Setup checklist (ticks itself from the school's data) | `lib/setupChecklist.ts`, `GET /api/school/setup-checklist`, the Overview card `SetupChecklist.tsx` |
| All WhatsApp templates in one set | `lib/whatsappTemplateCatalog.ts`, which generates `DOCS/WHATSAPP-TEMPLATES.md` (`npx tsx scripts/whatsapp-templates-doc.ts`) |
| Schema | `SCHEMA_VERSION` 69 |

**Environment:**
- WLYL's own GST state comes from `BILLING_GSTIN` (or `BILLING_STATE_CODE` before registration). Without it, invoices keep one GST line.
- The WhatsApp welcome shows `LEGAL_CONTACT_PHONE` and `LEGAL_CONTACT_EMAIL`.

**Tests:** 9 checks against the real code and a Postgres engine:
- the rules;
- the academic year;
- the GST split;
- the accountant's copies;
- Terms acceptance;
- the order after payment;
- an issued invoice staying frozen;
- the checklist;
- the template catalog.

`e2e/add-school-wizard-ui.spec.ts` and `e2e/plan-pay-ui.spec.ts` cover the screens.
