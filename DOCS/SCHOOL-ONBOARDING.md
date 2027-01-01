# School onboarding — what we collect about a school

**Status:** built (branch `feature/school-onboarding-details`). It does not depend on WhatsApp or online payments; those come later on top of it.

**Onboarding a new school?** Follow the [day-one onboarding checklist](#7-day-one-onboarding-checklist-for-the-onboarding-person) in section 7. It sets up every feature with the school admin, in order, including parents' online fee payments through the school's own Cashfree account.

## Why

Before this branch, Add School took only the name, city, address, phone and email. To manage a school, bill it correctly and keep the relationship easy, we also need:
- the legal entity and its State, for GST on bills;
- the right people to contact, including who pays the bills;
- the board, classes and academic year from day one.

## 1. Add School wizard (Platform Admin)

| Step | Fields (\* = required) | Used for |
|---|---|---|
| 1. School | Name\*, type, **legal entity name\***, **entity type** (trust / society / company / proprietor / government / other), address\*, city\*, **State\***, **PIN\***, office phone, website | "Bill to" on every bill; GST place of supply |
| 2. Tax (optional) | **GSTIN** (must belong to the chosen State), **PAN** | The school's GSTIN on its bills |
| 3. Profile | **Board\***, **medium\***, **classes run\*** (from–to), **academic year start month\*** (default **June** → 1 June – 31 May), UDISE+ code, affiliation no. | Classes and the academic year are created from it |
| 4. Contacts | **School admin\*** (name, email = login, mobile); principal, correspondent / owner, accountant (name, mobile, email) | **The accountant also gets every bill email and reminder** |
| 5. Size & needs | Approx. students\*, approx. staff\*, WLYL contact (sales owner), referral, target go-live, notes; needs (portals, WhatsApp, online fees, data import) | A warning if staff exceed the plan's limit; follow-ups |
| 6. Plan | Plan, or "No plan yet" | As before: the price, period and dates are set on the school's page |
| 7. Review | Everything at a glance | — |

The browser checks each step with the same rules as the server (`lib/schoolDetails.ts`):
- PIN is 6 digits.
- The GSTIN's state code matches the State.
- PAN is in the AAAAA9999A format.
- Classes are in order ("Classes to" is not before "Classes from").
- Mobiles are Indian.

**After "Create school":**
- The admin gets the usual set-password email.
- The **classes run** are created, one section **A** each.
- The **academic year** is created from the start month (June start → 1 June – 31 May).

**Scripts and older callers** of `POST /api/schools` that send only name, city, phone, email and address keep working exactly as before, with the April–March academic year and no details.

## 2. Platform Admin → school page → School details

- **Edit everything above** for any school. Older schools need this: without a State their bills show one "GST 18%" line, and a banner says so.
- **Setup checklist progress** is shown here too.
- **Every save is recorded** in the platform audit log.

## 3. GST on bills

- **WLYL's own state** comes from `BILLING_GSTIN` (first 2 digits), or `BILLING_STATE_CODE` before GST registration.
- **School in the same state:** **CGST 9% + SGST 9%**. **Another state:** **IGST 18%**. **State not known:** one "GST 18%" line.
- **Every new bill keeps its own "bill to"** (legal name, address with PIN, State, GSTIN), taken from the school when the bill is made. Later edits to the school never change a bill already made.
- **Where it shows:**
  - the bill email: the GST lines, plus "Bill to … · GSTIN … · Place of supply …";
  - Platform Admin → Billing → bill;
  - School → Settings → Plan & billing → Bills.

## 4. Setup checklist (school admin → Overview)

1. School logo and receipt header
2. Classes and sections (already created from "classes run")
3. Staff accounts
4. Students and parents
5. Fee structure

- **Each item ticks itself** when its data exists, and the card disappears once all five are done.
- **"Open"** takes the admin to the right screen.
- **It never breaks the page:** if the checklist can't be loaded, the card just doesn't show.

## 5. Public policy pages

- **Pages:** `/terms`, `/privacy`, `/refund-policy`, `/contact` and `/pricing` (plans read live), linked from the home page footer.
- **Company details come from settings:** `BILLING_LEGAL_NAME`, `BILLING_ADDRESS`, `BILLING_GSTIN`, `LEGAL_CONTACT_EMAIL`, `LEGAL_CONTACT_PHONE`, `LEGAL_GRIEVANCE_OFFICER`, `LEGAL_GRIEVANCE_EMAIL`, `LEGAL_JURISDICTION_CITY`, `LEGAL_EFFECTIVE_DATE`.
- **Defaults are built in** (`lib/legalInfo.ts`): the legal name, email and phone registered with Cashfree, so every deployment shows them with no setup. The env vars override them. The address, GSTIN and jurisdiction city are left out until set.
- **Draft text:** it needs legal review before going live.

## 6. As built

| Piece | Where |
|---|---|
| Rules (browser + server) | `lib/schoolDetails.ts`; states, GSTIN check and GST split in `lib/gst.ts` |
| Save / load, academic year, classes | `lib/schoolProfile.ts` |
| Wizard | `app/platform-admin/components/AddSchoolWizard.tsx`, `components/school/SchoolDetailsFields.tsx`, `POST /api/schools` |
| School details panel | `app/platform-admin/components/SchoolDetailsPanel.tsx`, `GET/PUT /api/platform/schools/[id]/details` |
| Bills: bill-to, GST lines, accountant | `lib/bills.ts`, `lib/billingTypes.ts`, both bill screens |
| Checklist | `lib/setupChecklist.ts`, `GET /api/school/setup-checklist`, `app/school-admin/components/SetupChecklist.tsx` |
| Policy pages | `app/{terms,privacy,refund-policy,contact,pricing}`, `components/legal/LegalPage.tsx`, `lib/legalInfo.ts` |
| Schema | `SCHEMA_VERSION` 56: school detail columns, `school_contacts`, `saas_invoices.bill_to_*` |

**Tests:**
- `e2e/school-onboarding-details-ui.spec.ts`: the wizard with each step's checks, the School details panel, the checklist and the policy pages.
- `e2e/workflow-full-platform.spec.ts`: updated to the wizard.
- 7 database-level checks against the real code: the rules, the academic year, save/load, classes, the GST split, bill-to frozen, the accountant email, the checklist.

## 7. Day-one onboarding checklist (for the onboarding person)

The onboarding person sets up every part of WLYL with the school on day one, in the order below, so the school can run from the first morning. Each step says what to collect, where to click and how to check it worked.

### How to run onboarding

Sit with the school admin, in person or on a screen share, and do the steps on their login together. Several steps ask for the school admin’s own WLYL password, so they have to be there.

- **Plan two sessions.** Session 1 covers steps 1 to 8 (the school, people and classes). Session 2 covers steps 9 to 13 (fees, Cashfree, apps and extras), once the school has its fee structure and Cashfree account ready.
- **Keep the order.** Each step needs the one before it: subjects before teachers, teachers before classes, classes before students, students before fees.
- **Send the collection list early.** Send the list in the next section to the school as soon as the deal is won, so the sheets are ready on the day.
- **Use the Setup checklist.** The card on School Admin → Overview ticks itself as the logo, classes, staff, students and fee structure are added. Platform Admin sees the same progress on the school’s page.
- **Practise on the Demo School.** Never type a real school’s password into Demo School; it is for practice only.

### What to collect from the school before the visit

Ask the school for everything in this table before session 1. The staff and student sheets must use WLYL’s own Excel templates, which the school admin can download from the Staff and Students screens.

| What | Who gives it | Used for |
|---|---|---|
| Legal name, entity type (trust, society, company and so on), full address with PIN, State | Correspondent or owner | Bill to on every WLYL bill, GST |
| GSTIN and PAN (if the school has them) | Accountant | GST lines on WLYL bills |
| Board, medium, classes run (from and to), month the school year starts, UDISE+ code, affiliation number | Principal | Classes and the academic year are made from these |
| School admin’s name, email and mobile | Correspondent | The email becomes the main school login |
| Principal, correspondent and accountant: name, mobile, email | Correspondent | Contacts; the accountant also gets every WLYL bill email |
| Logo (JPG or PNG, up to 2 MB), office phone, official email, authorised signatory name | School office | Fee receipts, report cards and the portals |
| Staff sheet: name, email, subject, phone for every teacher; department, qualification, joining date, staff type and grades taught if known | School office | Teacher logins |
| Office people who need a login, with their role: principal, vice principal, accountant, receptionist, academic coordinator | Principal | Office logins |
| For each class and section: subjects taught, the teacher of each subject, the class teacher | Principal or academic coordinator | Teacher apps show the right classes |
| Student sheet: roll no, first and last name, grade, section, parent name, parent mobile (10 digits); student email, parent email, student phone if known | School office | Student and parent logins |
| Holiday list and weekly off days for the year, exam dates if known | Principal | Attendance percentages skip holidays |
| Fee structure: each fee head, how often it is charged (monthly, quarterly, half-yearly, yearly, one time), amount per class, and per-student amounts such as transport | Accountant | Fee bills |
| School UPI ID | Accountant | Parents pay fees by UPI |
| Cashfree account for the school (see step 10) | Correspondent or accountant | Parents pay online straight into the school’s bank |
| Bus routes, vehicle numbers, driver names and phones, stops in order, which students use which stop (only if bus tracking is in the plan) | Transport in-charge | Bus tracking |

Ask hard for **parent email addresses**. WLYL sends forgot-password links only by email, so a parent with only a phone number has to come to the school office to get back in.

### Step 1: Create the school in Platform Admin

The onboarding person adds the school; someone from finance sets its plan, because the onboarding role can’t change plans or bills.

- If the school came from a won quote, open it in Sales and press **Add school**, so the wizard is filled from the quote. Otherwise use Platform Admin → Schools → **Add School**.
- Fill the 7 steps: School, Tax, Profile, Contacts, Size and needs, Plan, Review. Required: legal name, address, city, State, PIN, board, medium, classes run, school year start month and the school admin.
- Check the **academic year start month** (June means 1 June to 31 May). The first academic year and one section A for every class are made from it.
- Press **Create school**. The school admin gets a set-password email.
- Ask finance to open the won quote and press **Set plan from this quote**, or set the plan, price and end date on the school’s page.
- For a yearly plan, finance makes the plan bill and sends the Cashfree pay link or QR to the school. The bill shows as paid by itself once the school pays.

### Step 2: Check what the school’s plan includes

Only set up what the school’s plan includes; a screen that isn’t in the plan stays hidden. This is the live website’s list as of 1 Jan 2027.

| Feature | Basic | Standard | Premium |
|---|---|---|---|
| Overview, settings, students, staff, classes | Yes | Yes | Yes |
| Attendance, academic calendar, exams and marks | Yes | Yes | Yes |
| Announcements, fees, expenses, export, year rollover | Yes | Yes | Yes |
| Parent portal and Parent app | No | Yes | Yes |
| Student portal and Student app | No | Yes | Yes |
| Syllabus, digital library, feedback QR | No | Yes | Yes |
| Online fee payments (UPI and Cashfree) | No | Yes | Yes |
| Daily quiz, student doubts, daily newspaper | No | No | Yes |
| Student games, student search, teacher chat | No | No | Yes |

- **Switches for one school.** Platform Admin can turn on only three things for a single school, whatever its plan: Parent portal, Student portal and Online fee payments. A Basic school that wants parents on the app needs the Parent portal switch turned on.
- **Off on every plan today:** class timetable, bus tracking, weekly test, mood check-in, stress helper, careers, psychologist sessions, online tuitions, screen time and rewards. These can only be turned on for a whole plan, which turns them on for every school on it.

### Step 3: First sign-in, school profile and academic year

The school admin signs in first, then the profile and receipt look are set, so every receipt and report card carries the school’s name and logo.

- The school admin opens the set-password email and picks a password: at least 8 characters, upper and lower case, a number and a symbol.
- They sign in with their own email and finish the profile screen that opens on first sign-in.
- **Settings → School Profile:** check the name, type, address, city, contact phone and official email.
- Upload the logo and set **Receipt Branding** (logo position and size, authorised signatory). Check the receipt preview on the same screen.
- Note the **School Login Code** shown there; teachers and staff may be asked for it.
- **Settings → Academic Years:** check the current year’s label and start and end dates. Fees, attendance, exams and reports all follow this year, and after setup it changes only through Year Rollover.
- Tell the school admin that a staff login signs out after 20 minutes without use, and that the same email can’t be used for two people.

### Step 4: Choose the syllabus subjects for each class

Do this before adding teachers, because the subject lists for teachers and classes come from the subjects the school picks here. Standard and Premium only; a Basic school skips to step 5 and sees WLYL’s full subject list.

- Open **Syllabus Customizer** and, for each grade, subscribe to the board subjects the school teaches. WLYL copies each subject’s chapters and topics into the school’s own copy.
- Add the school’s own subjects with **Add Custom Subject** (for example a second language or computers).
- Tell the class teachers that each class can hide chapters it doesn’t teach in **Class Syllabus Setup**, and that teachers mark topics as covered. The daily quiz only asks about covered topics.

### Step 5: Teachers, office staff and their logins

Teachers are added from the Staff screen, office people from Settings. Each person gets their own login; nobody shares one.

- **Staff → upload the Excel template** filled by the school. Name, email, subject and phone are required; staff type is Teaching, Non-teaching or Bus driver. Fix any rows WLYL flags, such as a subject that isn’t in the list.
- WLYL makes an employee ID and a temporary password for each teacher. Teachers sign in with their email and must change the password the first time.
- **Settings → Staff Accounts:** invite each office person by name, email and role (principal, vice principal, accountant, receptionist or academic coordinator). They get a one-time link to set their password, valid for 48 hours; **Resend Invite Link** sends a fresh one.
- Check the seat limit for office logins: no plan 1, Basic 2, Standard 5, Premium no limit. Teachers don’t count towards it.
- If the school collects fees with more than one person, set **Fee year-end responsibilities** (on Settings → Staff Accounts): who closes the fee year, who approves write-offs, and the write-off limit. This can wait until the first year end.

### Step 6: Classes, sections, class teachers and subject teachers

Every class was made with one section A in step 1. This step decides which classes each teacher sees in their app.

- **Class Management:** add the other sections (B, C and so on) for each grade.
- Set the **class teacher** of every section. The class teacher gets the My class dashboard and reviews exam marks.
- Add each subject to each section and pick its teacher. A class only shows in a teacher’s portal and app once they are assigned here.
- Open two or three teachers’ records and check their classes and subjects look right.

### Step 7: Students and parents

One upload adds the students and makes their parents’ accounts too, linked to each child.

- **Students → Onboard Students:** upload the school’s filled template. Required: roll no, first and last name, grade, section, parent name and a 10-digit parent mobile.
- Clear the duplicate warnings WLYL shows before saving. Brothers and sisters with the same parent phone share one parent account, which is correct.
- Right after the upload, press **copy all** on the sign-in details screen and save them for the sign-in slips in step 12. Students and parents with an email also get a welcome email. If details are lost later, use **Reset credentials** on the student.
- Students sign in with their WLYL student ID (it starts with wlyl-stu-); parents sign in with their phone or email.
- Open the Student List and check the count per class against the school’s register.

### Step 8: Academic calendar and attendance

Enter the holidays before teachers start marking, because a holiday closes attendance for that day and is left out of every attendance percentage.

- **Academic Calendar:** set the weekly off days (Sunday by default; add Saturday if the school is closed then).
- Add every holiday and vacation from the school’s list, a single date or a range.
- Add known events and meetings; pick **staff only** for ones parents shouldn’t see.
- Attendance needs no settings. Show one teacher how to mark a class: Morning or Afternoon, the first person to submit locks it, and teachers can mark today and up to 2 days back.
- Show the school admin **Attendance → Day register → Absentees**, the one-page list of absent children with parents’ phone numbers.

### Step 9: Fees, receipts and the school UPI ID

Set up the fee plan with the accountant, then make the bills and lock the plan. After locking, every change needs an amendment that WLYL records.

- **Fee Management → Fee Plan:** add each fee head (Tuition, Transport, Exam fee and so on). For each, pick how often it is charged (monthly, quarterly, half-yearly, yearly or one time) and whether it is **fixed** (same for the whole class) or **variable** (different per student). Don’t change either later in the year.
- Enter the fixed amounts for every class.
- For variable heads such as transport, pick a class and enter each student’s amount in the grid. A blank means the student isn’t charged.
- Press **Generate All Bills**, then open two students’ passbooks and check the amounts with the accountant.
- **Lock** the fee plan once the accountant agrees.
- Enter the **School UPI ID** on the same screen (it asks for the school admin’s password) and verify it. Parents use it to pay by UPI, and the Parent app pays only this way today.
- Show the office the **Collect** tab (cash, cheque, DD, UPI), printing a receipt, and **Day Close** at the end of each day.
- Show where UPI payments that parents report wait for the office to check against the bank statement and approve.
- Dues from before WLYL have no import screen. My suggestion: a variable, one-time fee head called Old dues with each student’s amount, agreed with Kowsik first.

### Step 10: Online fee payments with the school’s own Cashfree account

Parents pay online straight into the school’s own bank account through the school’s own Cashfree account; WLYL never holds the money. Cashfree takes its charge from each payment before paying the school, so the school pays that charge, and each payment gets a WLYL receipt by itself.

**Before the visit (the school does these, because Cashfree checks the school’s own papers)**

- The school opens a Cashfree account at cashfree.com with its own PAN, bank account and registration papers, and waits for Cashfree to approve it.
- Once the account is live, the school asks Cashfree support, one time, to **turn on the Payment Links API** for the live account. Without it every parent payment fails with an error. Use WLYL’s standard request message for this.

**During session 2 (with the school admin)**

- Check the school’s plan includes Online fee payments (Standard or Premium, or the one-school switch from step 2). The Cashfree card doesn’t show otherwise.
- The school admin opens the Cashfree dashboard, **Developers → API Keys**, live mode, and copies the **App ID** and **Secret key**. The keys are the school’s: don’t copy them into WhatsApp, email or your own notes.
- **Fee Management → Fee Plan → Online fee payments with Cashfree:** pick **Live**, paste both keys, type the school admin’s own WLYL password and save. WLYL checks the keys with Cashfree before saving and never shows the secret again.
- Turn on **Parents can pay online**. It asks again for the password of the person signed in, not the Platform Admin password.
- Test with one real parent from the staff: they open the parent website, pick a small fee bill and pay by UPI. Check the bill shows paid with a receipt in WLYL, and the payment shows in the school’s Cashfree dashboard.
- Tell the school: online payment works on the parent website today; the Parent app still pays by the school UPI ID. If a parent pays more than is due, it shows under **Latest online payments** as a refund due, and the school refunds it from its Cashfree dashboard.

### Step 11: Exams, announcements and the feedback QR poster

These need little setup, but the school should see each one working before you leave.

- **Exam Schedule:** check the exam reminder settings (reminders 7 days and 1 day before, and on the day). If the first exam’s date is known, schedule it with the school admin: classes, date, time, room, pass mark.
- Explain the marks flow once: subject teachers enter marks, the class teacher reviews, the school admin releases, and only then do parents and students see results.
- **Announcements:** publish a welcome notice to parents and teachers from a template, with how to download the apps and sign in. Notices show inside WLYL only, not by SMS or WhatsApp.
- **Feedback Management → Settings & QR** (Standard and Premium): print the A4 QR poster and put it up at the office, so parents and visitors can send feedback without a login.

### Step 12: Apps and sign-in slips

Each person needs their sign-in details and the right app on day one; the same login works on the website welearnyoulearn.com.

| Who | App | Signs in with |
|---|---|---|
| Teacher | WLYL Teacher App | Their email and password |
| Parent | WLYL Parent App (English or Telugu) | Their phone or email and password |
| Student | WLYL Student App | Their WLYL student ID and password |
| Office staff | Website only | Their own email and password |

- Make one sign-in slip per student and parent from the details saved in step 7, and hand them out through the class teachers.
- Give teachers their temporary passwords from step 5 and have each teacher sign in to the Teacher App in front of you.
- Tell everyone that the first sign-in asks for a new password, and that forgot-password links go by email only.
- Show the **WLYL Help** tab in each app, where they can search guides or raise a question.

### Step 13: Extra features, only when the plan includes them

Skip any row that isn’t in the school’s plan (step 2).

| Feature | What to set up with the school |
|---|---|
| Expenses | Add the school’s expense categories; bills can be attached to each expense |
| Class timetable | Set the school day (periods, breaks, lunch), block periods a teacher can’t take, generate, fix clashes, then Publish |
| Bus tracking | Add drivers in Staff as Bus driver, add each route (name, vehicle number, driver), list stops in order, place each stop on the map, assign students to stops |
| Daily quiz and student doubts | Nothing at the school; WLYL sets the season, quiz hours and grades (3 to 10 by default). Teachers must mark topics as covered, because the quiz only asks covered topics |
| Teacher chat | Open chat class by class and set chat hours (8 am to 6 pm, Monday to Saturday by default); each student needs a linked parent account |
| Mood check-in, stress helper, psychologist sessions | Tell parents that mood alerts come to them, not to the school, and that Tele-MANAS (14416) is free at any time |
| Screen time | Nothing at the school; parents set each child’s limit |
| Digital library, games, newspaper, careers, tuitions, rewards | Nothing at the school; WLYL runs the content |

Teacher chat and the Google AI button in Student search are not yet cleared for real students, so leave them out of onboarding until Kowsik says otherwise.

### Before you hand over

The school is ready when every box below is ticked with the school admin watching.

- The **Setup checklist** on Overview shows 5 of 5 done (logo, classes, staff, students, fee structure).
- One teacher marks today’s attendance for their class in the Teacher App.
- One parent signs in to the Parent App and sees their child’s attendance and fee bills.
- One student signs in to the Student App (Standard and Premium).
- The office collects one fee at the counter and prints the receipt with the school’s logo.
- One online fee payment has gone through Cashfree and shows as paid (if the school uses Cashfree).
- The welcome announcement is published.
- The school admin knows how to reach WLYL support through the Help tab.
- Write in the school’s notes on Platform Admin what was set up and anything still pending.

### Gaps found in WLYL while writing this

These came up while checking every feature on the live website on 1 Jan 2027; each needs a decision from Kowsik before onboarding relies on it.

- **Cashfree guide on the fee page** doesn’t mention asking Cashfree to turn on the Payment Links API, so a school following it alone gets failed payments.
- **Parent App has no Cashfree payment**; it pays only to the school UPI ID, which the office checks by hand.
- **Premium has Teacher chat and the Student search Google AI button switched on**, while their own notes say they aren’t cleared for real students yet.
- **Only three features can be switched on for one school** (Parent portal, Student portal, Online fee payments). Bus tracking, timetable and the wellbeing features can only be switched on for a whole plan.
- **No import for old dues or fees already paid this year**, so a school that joins mid-year needs an agreed way to enter them.
- **App links:** this checklist assumes the three apps are on the Play Store for schools to download; check each is live before handing out slips.
