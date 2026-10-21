# WhatsApp in WLYL — how it works (plain language)

## The big picture

WLYL owns **one WhatsApp business number**. Every school's messages go out from it. Meta (WhatsApp) charges WLYL for every message it delivers; WLYL charges each school from that school's **prepaid WhatsApp credit**, a little above what Meta charges us.

```
 School pays (online, Cashfree) ──► WLYL's bank account
                                     │
                                     ▼
                       School's WhatsApp credit (₹ balance)
                                     │  each message takes a few paise
                                     ▼
              Meta sends the message ──► parent / teacher / student
                                     │
                       Meta bills WLYL for delivered messages
```

## 1. Credit (the school's wallet)

- Every school has one balance in rupees.
- **Plan credit:** on the 1st of every month the school's plan adds credit automatically (default: Standard ₹200, Premium ₹1,000, Basic has no WhatsApp). Platform Admin can change these amounts.
- **Recharge:** the school adds more any time (see section 3).
- Every change is written in a history that can never be edited: plan credit, recharge, message sent, refund, correction.

## 2. What a message costs

Meta has three kinds of message. We charge per message, by kind (Platform Admin → WhatsApp → *Prices & plan credit*; set "Our cost" from Meta's India rate card):

| Kind | What we use it for | Placeholder price to school |
|---|---|---|
| **Authentication** | Password-reset codes (OTP) | ₹0.20 |
| **Utility** | Login details, account changes, and 8 of the 9 composer templates (notices, holiday, exams, PTM, fees, timings, circulars) | ₹0.20 |
| **Marketing** | "Event / celebration" invitations | ₹1.20 |

**Important:** Meta, not WLYL, decides the final kind when it approves a template. If Meta files a template under Marketing, it costs more; when we sync the template from Meta, the app automatically starts charging the marketing price for it.

A message is charged only when WhatsApp accepts it. If WhatsApp later reports it was not delivered, the charge is **refunded automatically**.

## 3. Recharging (online, Cashfree)

1. School Admin → **WhatsApp** → **Recharge online** → pick ₹500 / ₹1,000 / ₹2,000 / ₹5,000 or any amount (₹100 – ₹1,00,000).
2. They pay that amount **+ 18% GST** by UPI, card or net banking on Cashfree's page. The money goes to WLYL's Cashfree account.
3. **WLYL keeps 5% of every recharge as its platform fee; the rest becomes credit.** Example: recharge ₹100 → pay ₹118 (₹100 + ₹18 GST) → **₹95 of credit**, ₹5 is WLYL's. Recharge ₹2,000 → pay ₹2,360 → ₹1,900 credit, ₹100 fee. The dialog shows this before paying. Platform Admin can change the % (Prices & plan credit); past recharges keep the % they were charged.
4. Credit is added **only after Cashfree itself confirms** the payment, for exactly the right amount. The app checks in three ways (when the school comes back, when Cashfree's webhook arrives, and whenever the WhatsApp screen loads), so a payment is never missed and never counted twice.
5. If the balance was negative, the recharge pays that off first.
6. Platform Admin sees every recharge (amount, fee earned, credit given, GST, payment id) and can press **Check now** on a pending one. Platform Admin can also add credit by hand (with a payment reference) or make a correction (with a reason).

## 4. When credit runs out

| Message | What happens at zero or negative credit |
|---|---|
| Password reset, login details, account changes (system messages) | **Still sent.** The balance goes negative (e.g. −₹4.20); the next recharge clears it. A school must never be locked out of its own accounts. |
| Anything the school sends from the composer | **Blocked.** The composer says "You have no WhatsApp credit. Recharge to send messages." with a Recharge button. |

School admins get **one email** when credit is running low (₹50 or less) and **one** when it goes negative.

## 5. Sending a message (the composer)

School Admin → **WhatsApp** → **Send message**:

1. **Choose a message** — one of 9 ready-made templates: General notice, Notice with picture, Circular (PDF), Holiday, Exam schedule, Parent-teacher meeting, Fee reminder, Timing change, Event.
2. **Fill in the blanks.** School name and each person's name fill themselves.
3. **Choose who gets it** — Parents / Teachers / Students, whole school or chosen classes.
4. **Check the preview** — the exact text, how many people it reaches, who is skipped and why (no WhatsApp number, replied STOP, number shared), the cost, and the credit available.
5. **Send.** It is accepted only if the school's credit covers **every** message. If it doesn't, the screen says so and offers Recharge.

**Why no approval per message:** WhatsApp only allows pre-approved templates for messages a business starts. WLYL gets each template approved by Meta **once**; after that every school uses it instantly, forever. Schools only ever see approved templates. (Platform Admin → WhatsApp → *Message templates* shows each one's status; text templates can be submitted to Meta from there, picture/PDF ones are created once in WhatsApp Manager.)

**Sent messages** tab shows each message's progress (sent, delivered, read, failed, waiting), and who got it. A message can be stopped; messages not yet sent cost nothing.

### If credit runs out half-way

Credit for the whole message is set aside when the school presses Send, so normally it finishes. If system messages (password resets) use up the credit meanwhile, the message **pauses** and the Sent messages tab shows: *"Paused: your WhatsApp credit ran out. N messages will go out automatically after you recharge."* After the recharge it **continues by itself** to the same people that were chosen.

### Safety rules built in

- Each phone number gets **one** message (a parent of two children, or a teacher who is also a parent, gets one).
- Anyone who replies **STOP** gets no more composer messages; **START** brings them back. Every template ends with "Reply STOP to stop these messages".
- At most **5,000 people per message** and **10 messages per school per day**, to protect our shared number's quality rating with Meta (one school spamming would hurt every school).
- Sending runs in small batches and can never send the same message twice, even if two batches run at once or a run crashes.

## 6. What Platform Admin sees (Platform Admin → WhatsApp)

- Billed to schools, our Meta cost, margin, credit held for schools, amount owed by schools.
- Messages per day; cost vs billed per kind.
- Online recharges this month (money collected incl. GST, every order).
- Every school: balance, status (healthy / running low / credit used up), messages, billed, last recharge — "needs attention" first. Open a school to see exactly what the school sees, and add credit.
- Prices per kind and plan credit; message templates and their Meta status.

## 7. What is needed to go live

| Item | Who | Where it goes |
|---|---|---|
| Meta Business verification, WhatsApp number, display name "WeLearnYouLearn", payment method | WLYL (owner) | business.facebook.com — see `DOCS/WHATSAPP-SETUP.md` |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | WLYL | Vercel env vars |
| Meta webhook → `https://<domain>/api/whatsapp/webhook`, subscribe to **messages** and **message_template_status_update** | WLYL | Meta app dashboard |
| Submit the 9 templates (Platform Admin → WhatsApp → Message templates), wait for approval | WLYL | — |
| Set real "Our cost" per kind from Meta's India rate card | Platform Admin | Prices & plan credit |
| Cashfree account + KYC, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV=production` | WLYL | Vercel env vars |
| Cashfree webhook → `https://<domain>/api/payments/cashfree/webhook` | WLYL | Cashfree dashboard |
| `CRON_SECRET` (daily safety net `/api/cron/whatsapp-campaigns`) | WLYL | Vercel env vars |
| Each school's 10-digit mobile number (Cashfree needs it) | School | School Settings → School Profile |
| Hosting on a commercial plan (Vercel Hobby forbids commercial use) | WLYL | — |
