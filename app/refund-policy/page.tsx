import type { Metadata } from 'next'
import LegalPage from '@/components/legal/LegalPage'
import { legalInfo } from '@/lib/legalInfo'

export const metadata: Metadata = { title: 'Refund & Cancellation Policy · WeLearnYouLearn' }

// Worded to match exactly what the software does (lib/whatsappRecharge.ts, lib/whatsappWallet.ts,
// lib/whatsappClosure.ts). Change the wording and the code together.
export default function RefundPolicyPage() {
  const info = legalInfo()
  return (
    <LegalPage title="Refund & Cancellation Policy" current="/refund-policy">
      <p>
        This policy explains when payments made to {info.legalName} (&quot;{info.brand}&quot;, &quot;we&quot;) for the {info.brand} school platform
        are refunded. Our customers are schools; payments are made by the school or on its behalf.
      </p>

      <h2>1. Plan subscriptions</h2>
      <ul>
        <li>Plan fees are charged for the plan period agreed with the school (monthly or yearly), as shown on the school&apos;s invoice.</li>
        <li>A plan can be cancelled at any time; it stays active until the end of the period already paid for.</li>
        <li>Plan fees for a period that has started are not refunded, including when a school closes its account during the period, unless the written agreement with the school says otherwise.</li>
        <li>A school that does not want its plan renewed should tell us before the plan ends; we then cancel the renewal bill, and nothing is charged for the next period.</li>
        <li>If a bill is paid online after it was already paid (for example twice, or online after a bank transfer), the extra payment is refunded in full to the original payment method automatically.</li>
      </ul>

      <h2>2. WhatsApp credit</h2>
      <p>Schools use WhatsApp credit to send WhatsApp messages from the platform. There are two kinds:</p>
      <table>
        <thead><tr><th></th><th>Plan credit</th><th>Paid credit</th></tr></thead>
        <tbody>
          <tr><td>How it is added</td><td>Free, on the 1st of every month, as included in the school&apos;s plan</td><td>Bought by the school (online recharge or a payment we record)</td></tr>
          <tr><td>Used</td><td>First</td><td>After plan credit is used up</td></tr>
          <tr><td>Expiry</td><td>Expires at the end of the month it was added</td><td>Never expires</td></tr>
          <tr><td>Refund</td><td>Not refundable</td><td>Refundable only when the school&apos;s account is closed (section 3)</td></tr>
        </tbody>
      </table>
      <ul>
        <li><strong>Platform fee:</strong> a platform fee (currently 5%) is kept from every recharge; the rest becomes paid credit. For example, a ₹100 recharge costs ₹118 (₹100 + 18% GST) and adds ₹95 of credit. The platform fee is not refundable.</li>
        <li><strong>Messages that are not delivered</strong> are not charged; if WhatsApp reports a message as failed after it was sent, its charge is returned to the school&apos;s credit automatically.</li>
        <li>WhatsApp credit can be used only for messages sent through the {info.brand} platform. It cannot be withdrawn as cash, transferred to another school, or used for anything else.</li>
      </ul>

      <h2>3. Refund of unused paid credit on account closure</h2>
      <ol>
        <li>When a school asks to close its account, we close its WhatsApp account: no more messages are sent and unfinished messages are stopped.</li>
        <li>Unused plan credit expires.</li>
        <li>Unused <strong>paid</strong> credit is refunded together with the GST paid on it. Example: ₹95 of unused paid credit is refunded as ₹112.10 (₹95 + 18% GST). The platform fee is not refunded.</li>
        <li>The refund goes back to the <strong>original payment method</strong> (the same UPI account, card or bank account) through our payment gateway, Cashfree Payments, starting with the most recent payment. A payment is never refunded more than was paid on it.</li>
        <li>Credit that was paid to us outside the payment gateway (for example by bank transfer) is refunded by bank transfer to the school&apos;s account.</li>
        <li>Refunds through the payment gateway usually reach the payer within 5–7 working days after we start them; the exact time depends on the payer&apos;s bank.</li>
        <li>If the school owes us money (for example after login and password messages were sent when its credit had run out), that amount remains payable.</li>
      </ol>

      <h2>4. Failed, cancelled and duplicate payments</h2>
      <ul>
        <li>If a payment fails or is cancelled before it completes, no credit is added. Any amount deducted by the bank is reversed by the bank, usually within 5–7 working days.</li>
        <li>If a school is charged twice for the same recharge or bill, we refund the duplicate payment in full to the original payment method.</li>
      </ul>

      <h2>5. How to ask for a refund or closure</h2>
      <p>
        The school&apos;s administrator writes to <a href={`mailto:${info.email}`}>{info.email}</a> with the school&apos;s name and, for a payment
        problem, the payment reference or date. We reply within 3 working days.
      </p>

      <h2>6. Contact</h2>
      <p>{info.legalName}, {info.address}. Email <a href={`mailto:${info.email}`}>{info.email}</a>, phone {info.phone}.</p>
    </LegalPage>
  )
}
