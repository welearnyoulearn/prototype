// Right answers per subject, as parents see them. No server code: the parent screen uses it too.
export type SubjectScore = { subject: string; correct: number; total: number }

/** The best and the weakest subject by share of right answers. Null when subjects are level, so none is picked by chance. */
export function strongestAndWeakest(subjects: SubjectScore[]): { strongest: string | null; weakest: string | null } {
  const share = (s: SubjectScore) => s.correct / s.total
  const only = (value: number) => { const at = subjects.filter(s => share(s) === value); return at.length === 1 && subjects.length > 1 ? at[0].subject : null }
  return { strongest: only(Math.max(...subjects.map(share))), weakest: only(Math.min(...subjects.map(share))) }
}
