// Cashfree's hosted checkout (JS SDK v3), shared by every "Pay" button: WhatsApp recharge and bill pay links.
// The payment session comes from our server; the browser only opens it. Whether anything was paid is always
// checked on the server afterwards — never taken from the browser.
type CashfreeCheckout = { checkout: (o: { paymentSessionId: string; redirectTarget: '_self' | '_blank' | '_modal' }) => Promise<unknown> }
declare global { interface Window { Cashfree?: (o: { mode: 'sandbox' | 'production' }) => CashfreeCheckout } }

const SDK = 'https://sdk.cashfree.com/js/v3/cashfree.js'

function loadSdk(): Promise<void> {
  if (window.Cashfree) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SDK
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('Could not load the payment page. Check your connection and try again.'))
    document.head.appendChild(s)
  })
}

// Leaves the page; Cashfree sends the payer back to the order's return URL.
export async function openCashfreeCheckout(paymentSessionId: string, mode: 'sandbox' | 'production'): Promise<void> {
  await loadSdk()
  if (!window.Cashfree) throw new Error('Could not load the payment page.')
  await window.Cashfree({ mode }).checkout({ paymentSessionId, redirectTarget: '_self' })
}
