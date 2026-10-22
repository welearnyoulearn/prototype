# Known Issues

Current bugs and workarounds for the WLYL School prototype.

### WhatsApp — gaps found in the 2026-10-22 audit (DOCS/WHATSAPP-CASHFREE-AUDIT.md §4)
- **Severity:** Low–Medium
- **Gaps:**
  - **Staff invites are email only.** School staff invites (principal, vice principal, extra admins) go by email only, and "Add staff account" asks for no mobile. So staff can only use the WhatsApp code reset after adding a mobile to their profile.
  - **Wrong auto-reply for our customers.** When a school admin replies to WLYL's pay-link message, they get the parents' auto-reply ("contact your school").
  - **Lost status updates aren't retried.** A Meta status webhook that fails to process is logged but not retried.
  - **Classes 11–12 can't be chosen.** "Classes run" goes only up to class 10, which is the app-wide grade list.
- **Status:** Recommended next steps are in the audit doc.

### Plan bills online — before go-live
- **Severity:** Medium before launch
- **Detail:**
  - Needs live Cashfree keys and the webhook URL (`/api/payments/cashfree/webhook`), the same as WhatsApp recharge.
  - Bank details for NEFT come from `BILLING_BANK_ACCOUNT`, `BILLING_BANK_IFSC` and `BILLING_BANK_NAME`. Without them, the pay page only shows the support email.
  - Cancelling a bill does not issue a GST credit note.
  - Monthly-billed plans are not pay-first.
  - A school with an unpaid pay-first bill can't have its plan changed until the bill is paid or cancelled. This is by design.
  - Meta must approve the WhatsApp templates `plan_payment_link` and `plan_payment_received`; until then the pay link and the invoice go by email only.
  - GST split (CGST + SGST or IGST) needs `BILLING_GSTIN` and the school's State. Older schools have no State until Platform Admin fills in School details; until then their invoices show one "GST 18%" line, flagged on the bill.
  - The "plan activation" email still sent when a plan is saved on the school page quotes old hard-coded prices (`sendPlanActivationEmail` in `lib/email.ts`). It is not used by the new wizard.
- **Status:** Rules and scenarios are in DOCS/PAYMENTS-WORKFLOW.md §2 and §7.

### WhatsApp credits — not yet live / not yet built
- **Severity:** High before launch
- **Detail:** Real WhatsApp sending needs Meta setup (business verification, number, token, WABA id, webhook, 9 system + 9 composer templates approved). Live payments need Cashfree KYC, live keys, domain whitelisting and the webhook. Until then messages show "Not sent (WhatsApp not connected)" and are not charged.
- **Also open:** GST invoices show one "GST 18%" line (no CGST/SGST vs IGST split, no buyer GSTIN, no PDF) and need `BILLING_GSTIN`, `BILLING_LEGAL_NAME`, `BILLING_ADDRESS`, `BILLING_SAC`; refunds of a recharge are manual in the Cashfree dashboard; when Meta's daily per-number limit is hit, extra messages fail and are refunded (no next-day queue); profit view does not subtract Cashfree fees or the cost of free plan credit; one shared WhatsApp number for all schools (see DOCS/WHATSAPP-HOW-IT-WORKS.md §9).
- **Status:** See the go-live checklist in DOCS/WHATSAPP-HOW-IT-WORKS.md.

<!-- 
## Active Issues

### [#153] No direct LEAP (AP govt attendance app) integration
- **Severity:** Low (manual route exists)
- **Detail:** LEAP has no public API or bulk import that we could find. Attendance still has to be keyed into LEAP by the school.
- **Workaround:** Admin → Attendance → export the **daily absentee list** (`/api/export/attendance?mode=absentees&date=`); LEAP marks everyone present by default, so only absentees need entering.
- **Status:** Ask the LEAP/CSE helpdesk whether an import or API exists for private schools; build a connector if so.

### [#153] Holidays are whole-school and whole-day
- **Severity:** Low
- **Detail:** No class/grade-specific closures (e.g. Grade 10 study leave) and no half-day holidays.
- **Workaround:** None — add the entry as a holiday only when the whole school is closed.
- **Status:** Follow-up if schools ask.

### [#153] Attendance and Academic Calendar screens follow the platform plan features
- **Severity:** Low
- **Detail:** The portals hide plan-gated tabs: no Attendance tab without the `attendance` feature, no calendar screens without the `calendar` (Academic Calendar) feature.
- **Workaround:** Platform admin → plan features → enable Attendance and Academic Calendar for the tier.
- **Status:** As designed.

### [#153] `workflow-school-admin.spec.ts` step 7 fails in a brand-new database
- **Severity:** Low (test only)
- **Detail:** It fails at the school-admin profile-setup step (`Step 1 of 2`), before reaching attendance.
- **Status:** Existing; needs its own look.


### [#issue-number] Short description
- **Severity:** Critical / High / Medium / Low
- **Workaround:** Description of workaround
- **Status:** Fix in progress — branch `fix/issue-number-description`
- **ETA:** YYYY-MM-DD

## Resolved (remove entries when the fix is deployed)
-->

## Active Issues

### [#152] Parent WhatsApp reset does nothing in production until WhatsApp is configured
- **Severity:** High (blocks release of the feature, not the app)
- **Detail:** Without `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_ACCESS_TOKEN`, production sends no code (development prints it to the console). The parent still sees "we sent a code".
- **Workaround:** Use "Use email instead" on the forgot-password page, or have the school admin reset credentials.
- **Status:** Complete the Meta setup in `docs/WHATSAPP-SETUP.md`, then merge to production.

### [#152] Resetting a parent's password does not sign out their other sessions
- **Severity:** Low
- **Detail:** Parent sessions are stateless 7-day cookies, so a device that was already signed in stays signed in after a reset.
- **Workaround:** None. School-staff sessions are revocable; parent sessions would need the same treatment.
- **Status:** Follow-up.

### [#152] Parents stored with a non-Indian or malformed phone can't use the code flow
- **Severity:** Low
- **Detail:** Only 10-digit Indian mobiles are accepted. Older rows in other formats still sign in and are matched by last 10 digits, but a number that isn't a valid Indian mobile won't receive a code.
- **Workaround:** The school corrects the parent phone on the student record; or the parent uses email reset.
- **Status:** Accepted.

### [#131] 75 API operations have no session check
- **Severity:** High
- **Detail:** The OpenAPI spec marks 75 of 362 operations as public. Some are intentional (sign-in, password reset, public feedback form, health, the spec itself). Others expose student data or allow writes without a login, for example attendance analytics, per-student homework submissions and rewards, the weekly test, notification writes and school calendar writes. `/api-docs` is public by product decision, so this list is visible to anyone.
- **Workaround:** None. Search `/api-docs` for routes with the red Public badge.
- **Status:** Needs a separate issue to triage each route. Out of scope for #131, which only documents current behaviour.

### [#358] Two upload screens aren't counted as storage usage
- **Severity:** Low (track-only service, nothing is billed)
- **Detail:** School logos (School Profile) and platform curriculum images upload to Cloudinary, but their save calls don't send the file size, so `storage.upload` misses them.
- **Workaround:** None needed.
- **Status:** Send Cloudinary's `bytes` with those saves when storage starts being charged.

### [#358] Billing must not go live on Vercel Hobby
- **Severity:** High before the first school is charged
- **Detail:** Vercel's Hobby plan forbids commercial use. The monthly bill run, the WhatsApp sends and the plan bills are all commercial.
- **Workaround:** Keep `usage_meters.is_billable` false, or don't assign billed plans, until production is on Vercel Pro or Cloudflare.
- **Status:** Hosting decision Q21 in the platform handoff.

### Local dev DB has an incomplete `plan_features` table
- **Severity:** Low (local only)
- **Detail:** `wlyl_dev` has only 10 rows per tier, so school admins are locked out of most tabs, including School Profile, and land on the Library.
- **Workaround:** Insert the missing keys from `lib/features.ts` (enabled) for each tier in the local DB.
- **Status:** Refresh the local DB from a production-shaped seed.

### [#116] Syllabus Translate relies on Google's undocumented Input Tools endpoint
- **Severity:** Medium
- **Detail:** `GET /api/transliterate` proxies `inputtools.google.com`, which has no published quota, SLA, pricing or API terms. Google can throttle or block it at any time, and on Vercel all schools share the same outbound IPs.
- **Workaround:** If it fails, teachers see "Translate is unavailable right now" and can still type the name directly (or use a phone keyboard with Telugu/Hindi).
- **Status:** Acceptable for prototype. Before production, swap in Azure Translator's Transliterate API (supports Latin → Telugu and Latin → Devanagari; free tier 2M chars/month, then ~$10 per million) behind the same route. No client change needed.
