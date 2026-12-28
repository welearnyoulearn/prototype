// Splitting one online fee payment across the bills it was for, oldest bill first (#652). Pure, so it can be tested.
// Amounts are in paise. Whatever no bill can take (a bill was paid some other way after the parent started paying)
// comes back as `left`, for the school to refund.

export type BillBalance = { id: number; balance: number }

export function allocateOldestFirst(amount: number, bills: BillBalance[]): { parts: { id: number; amount: number }[]; left: number } {
  let left = Math.max(0, Math.round(amount))
  const parts: { id: number; amount: number }[] = []
  for (const b of bills) {
    if (left <= 0) break
    const take = Math.min(left, Math.max(0, Math.round(b.balance)))
    if (take <= 0) continue
    parts.push({ id: b.id, amount: take })
    left -= take
  }
  return { parts, left }
}
