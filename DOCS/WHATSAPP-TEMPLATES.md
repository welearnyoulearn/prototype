# WhatsApp templates — the complete set

> Generated from `lib/whatsappTemplateCatalog.ts` by `npx tsx scripts/whatsapp-templates-doc.ts`. Do not edit by hand — change the template in the code and run the script again.

All 22 templates WLYL sends, from one WhatsApp Business number. For each, create it in **WhatsApp Manager → Message templates** exactly as below:
- the **name** and **category** given;
- the **language** given;
- **variables** as numbers (`{{1}}`, `{{2}}`…), in this order;
- the sample values for Meta’s review;
- the buttons listed.

A template is not sent until Meta approves it. WLYL’s own messages also go by email.

| Group | Templates |
|---|---|
| WLYL ↔ school (onboarding, payment, invoice) | `plan_payment_link`, `plan_payment_received`, `school_welcome` |
| Accounts and passwords (system) | `student_credentials`, `parent_credentials`, `staff_credentials`, `staff_reactivated`, `student_removed`, `staff_removed`, `contact_info_changed`, `staff_invite`, `password_reset` |
| One-time codes (authentication) | `wlyl_parent_otp` |
| Notices schools send (composer) | `wlyl_general_notice`, `wlyl_notice_image`, `wlyl_circular_document`, `wlyl_holiday`, `wlyl_exam_schedule`, `wlyl_ptm`, `wlyl_fee_reminder`, `wlyl_timing_change`, `wlyl_event` |

## WLYL ↔ school (onboarding, payment, invoice)

Sent by WLYL to the school’s admin / accountant. Paid by WLYL — never from the school’s credit.

### `plan_payment_link`

- **Used for:** Plan payment link to the school admin and accountant (onboarding, renewals, "send link again")
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** WLYL

**Body**

```
Hello {{1}}, your WeLearnYouLearn bill for {{2}} is ready. Please pay {{3}} {{4}}. Tap Pay now — UPI, cards or net banking.
```

**Samples:**

- `{{1}}` = Sri Vidya High School
- `{{2}}` = Plan · Standard 2026–27
- `{{3}}` = ₹11,800.00
- `{{4}}` = to activate your account

**Buttons:**

- Visit website, "Pay now", dynamic URL `https://welearnyoulearn.com/{{1}}` (sample: `pay/AbCdEfGhIjKlMnOpQrStUvWxYz012345`)

### `plan_payment_received`

- **Used for:** Payment received, with the tax invoice PDF attached
- **Category:** Utility
- **Language:** `en`
- **Header:** Document (PDF), sent with each message
- **Paid by:** WLYL

**Body**

```
Thank you, {{1}}. We received {{2}} for {{3}}, active until {{4}}. Your tax invoice {{5}} is attached.
```

**Samples:**

- `{{1}}` = Sri Vidya High School
- `{{2}}` = ₹11,800.00
- `{{3}}` = Plan · Standard 2026–27
- `{{4}}` = 21 October 2027
- `{{5}}` = WLYL-P-2026-42

### `school_welcome`

- **Used for:** Welcome after the first payment: setup checklist and the admin’s sign-in link
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** WLYL

**Body**

```
Welcome to WeLearnYouLearn, {{1}}! Your school account is ready. Sign in as {{2}} with the button below (the link works for 3 days), then follow your setup checklist: logo, classes, staff, students and fees. Your WLYL contact: {{3}}. Help: {{4}}.
```

**Samples:**

- `{{1}}` = Sri Vidya High School
- `{{2}}` = admin@srividya.in
- `{{3}}` = Kowsik (WLYL)
- `{{4}}` = +91 90000 00000 · support@welearnyoulearn.com

**Buttons:**

- Visit website, "Sign in", dynamic URL `https://welearnyoulearn.com/{{1}}` (sample: `reset-password?token=abc123`)

## Accounts and passwords (system)

Sent when the school adds or changes accounts. Always sent (even with no credit); charged to the school’s credit.

### `student_credentials`

- **Used for:** A student’s login details
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Hi {{1}}, your WLYL student account at {{2}} is ready.
Login: {{3}}
Password: {{4}}
{{5}}
Please change your password after first login.
```

**Samples:**

- `{{1}}` = Asha
- `{{2}}` = Sri Vidya High School
- `{{3}}` = asha.r@srividya
- `{{4}}` = Xy7#kP2q
- `{{5}}` = https://welearnyoulearn.com/student/login

### `parent_credentials`

- **Used for:** A parent’s login details for their child
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Hi {{1}}, {{2}}'s WLYL student login at {{3}} is ready.
Login: {{4}}
Password: {{5}}
{{6}}
```

**Samples:**

- `{{1}}` = Ramesh
- `{{2}}` = Asha
- `{{3}}` = Sri Vidya High School
- `{{4}}` = asha.r@srividya
- `{{5}}` = Xy7#kP2q
- `{{6}}` = https://welearnyoulearn.com/student/login

### `staff_credentials`

- **Used for:** A staff member’s login details
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Hi {{1}}, your WLYL staff account at {{2}} is ready.
Login: {{3}}
Password: {{4}}
{{5}}
```

**Samples:**

- `{{1}}` = Priya
- `{{2}}` = Sri Vidya High School
- `{{3}}` = asha.r@srividya
- `{{4}}` = Xy7#kP2q
- `{{5}}` = https://welearnyoulearn.com/student/login

### `staff_reactivated`

- **Used for:** A staff account reactivated with a new password
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Hi {{1}}, your WLYL staff account at {{2}} has been reactivated with a new password.
Login: {{3}}
Password: {{4}}
{{5}}
```

**Samples:**

- `{{1}}` = Priya
- `{{2}}` = Sri Vidya High School
- `{{3}}` = asha.r@srividya
- `{{4}}` = Xy7#kP2q
- `{{5}}` = https://welearnyoulearn.com/student/login

### `student_removed`

- **Used for:** A student account deactivated
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
{{1}}'s WLYL student account at {{2}} has been deactivated.
```

**Samples:**

- `{{1}}` = Asha
- `{{2}}` = Sri Vidya High School

### `staff_removed`

- **Used for:** A staff account deactivated
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
{{1}}'s WLYL staff account at {{2}} has been deactivated.
```

**Samples:**

- `{{1}}` = Priya
- `{{2}}` = Sri Vidya High School

### `contact_info_changed`

- **Used for:** Login email / mobile changed by the school
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Hi {{1}}, your login {{3}} at {{2}} was changed to {{4}} by your school. Your password is unchanged.
```

**Samples:**

- `{{1}}` = Asha
- `{{2}}` = Sri Vidya High School
- `{{3}}` = mobile number
- `{{4}}` = 98765 43210

### `staff_invite`

- **Used for:** A new school staff account (principal, vice principal, admin): set-password link
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Hi {{1}}, you have been added as {{2}} at {{3}} on WeLearnYouLearn. Set your password here: {{4}}
This link works for {{5}} hours. Your login is your email address.
```

**Samples:**

- `{{1}}` = Priya
- `{{2}}` = Principal
- `{{3}}` = Sri Vidya High School
- `{{4}}` = https://welearnyoulearn.com/reset-password?token=abc123
- `{{5}}` = 72

### `password_reset`

- **Used for:** Password reset link
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Hi {{1}}, here's your WLYL password reset link: {{2}}
This link expires in 1 hour. If you didn't request this, ignore this message.
```

**Samples:**

- `{{1}}` = Asha
- `{{2}}` = https://welearnyoulearn.com/reset-password?token=abc123

## One-time codes (authentication)

Password reset for parents, students, teachers and school staff. Charged to the school’s credit at the authentication rate; not sent when the school’s WhatsApp is off.

### `wlyl_parent_otp`

- **Used for:** Password reset by WhatsApp code for parents, students, teachers and school staff (Meta fixes this body text; choose the "Copy code" button)
- **Category:** Authentication
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
{{1}} is your verification code.
```

**Samples:**

- `{{1}}` = 482913

**Buttons:**

- Copy code, "Copy code" (sample: `482913`)

## Notices schools send (composer)

Picked by the school in WhatsApp → Send. Charged to the school’s credit. Can also be submitted from Platform Admin → WhatsApp → Message templates.

### `wlyl_general_notice`

- **Used for:** General notice — Any short notice to parents, students or staff.
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Notice from {{1}}:

{{2}}

Please contact the school office for any questions.
```

**Samples:**

- `{{1}}` = Sri Vidya High School
- `{{2}}` = School will close at 1 PM on Friday for staff training.

### `wlyl_notice_image`

- **Used for:** Notice with picture — A notice with a poster or photo (JPG/PNG).
- **Category:** Utility
- **Language:** `en`
- **Header:** Image, sent with each message
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Notice from {{1}}:

{{2}}
```

**Samples:**

- `{{1}}` = Sri Vidya High School
- `{{2}}` = Please see the attached sports day schedule.

### `wlyl_circular_document`

- **Used for:** Circular (PDF) — Share a circular or form as a PDF.
- **Category:** Utility
- **Language:** `en`
- **Header:** Document (PDF), sent with each message
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
{{1}} has shared a circular: {{2}}. Please read the attached document.
```

**Samples:**

- `{{1}}` = Sri Vidya High School
- `{{2}}` = Revised bus routes from November

### `wlyl_holiday`

- **Used for:** Holiday — School closed on a date, and when classes resume.
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Dear {{1}}, {{2}} will remain closed on {{3}} on account of {{4}}. Classes will resume on {{5}}.
```

**Samples:**

- `{{1}}` = Ramesh
- `{{2}}` = Sri Vidya High School
- `{{3}}` = Friday, 31 October
- `{{4}}` = Diwali
- `{{5}}` = Monday, 3 November

### `wlyl_exam_schedule`

- **Used for:** Exam schedule — When an exam starts, for which classes.
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Dear {{1}}, {{2}}: {{3}} for {{4}} begins on {{5}}. {{6}}
```

**Samples:**

- `{{1}}` = Ramesh
- `{{2}}` = Sri Vidya High School
- `{{3}}` = Half-yearly exams
- `{{4}}` = Classes 6 to 10
- `{{5}}` = 10 November
- `{{6}}` = The timetable is on the notice board.

### `wlyl_ptm`

- **Used for:** Parent-teacher meeting — Invite parents to a PTM.
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Dear {{1}}, {{2}} invites you to the parent-teacher meeting for {{3}} on {{4}} at {{5}}. {{6}}
```

**Samples:**

- `{{1}}` = Ramesh
- `{{2}}` = Sri Vidya High School
- `{{3}}` = Class 5
- `{{4}}` = Saturday, 8 November
- `{{5}}` = 10 AM
- `{{6}}` = Please bring the report card.

### `wlyl_fee_reminder`

- **Used for:** Fee reminder — A general reminder that a fee term is due.
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Dear {{1}}, this is a reminder from {{2}} that the {{3}} fee is due on {{4}}. {{5}}
```

**Samples:**

- `{{1}}` = Ramesh
- `{{2}}` = Sri Vidya High School
- `{{3}}` = Term 2
- `{{4}}` = 15 November
- `{{5}}` = Pay at the office or online.

### `wlyl_timing_change`

- **Used for:** Timing change — New school or bus timings from a date.
- **Category:** Utility
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Dear {{1}}, from {{2}}, {{3}} timings will be {{4}}. {{5}}
```

**Samples:**

- `{{1}}` = Ramesh
- `{{2}}` = 1 December
- `{{3}}` = Sri Vidya High School
- `{{4}}` = 8:30 AM to 3:00 PM
- `{{5}}` = Bus pickup is 15 minutes earlier.

### `wlyl_event`

- **Used for:** Event / celebration — Annual day, sports day, festival celebrations.
- **Category:** Marketing
- **Language:** `en`
- **Header:** None
- **Paid by:** the school (its WhatsApp credit)

**Body**

```
Dear {{1}}, {{2}} warmly invites you to {{3}} on {{4}}. {{5}}
```

**Samples:**

- `{{1}}` = Ramesh
- `{{2}}` = Sri Vidya High School
- `{{3}}` = Annual Day
- `{{4}}` = 20 December, 5 PM
- `{{5}}` = Venue: school auditorium.

## How to submit

1. Open WhatsApp Manager and go to Message templates. Click **Create template**.
2. Choose the **category** and the **language** given above, and enter the **name** exactly.
3. Add the header, if any. Paste the **body**, and enter the sample values in the same order.
4. Add the buttons. For a dynamic URL, enter `https://<your domain>/{{1}}` (the code sends the rest of the path).
5. Submit it. Approval usually takes minutes to a day. The composer templates also show their status in Platform Admin → WhatsApp → Message templates.
