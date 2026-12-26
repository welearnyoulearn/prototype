import { Building2, CalendarCheck, ClipboardList, GraduationCap, HeartHandshake, Lightbulb, Megaphone, Presentation, Rocket, Users, Wallet, type LucideIcon } from 'lucide-react'
import type { HelpAudience, HelpCategory } from '@/lib/help/guides'

export const CATEGORY_ICON: Record<HelpCategory, LucideIcon> = {
  'getting-started': Rocket, 'people-classes': Users, attendance: CalendarCheck, fees: Wallet,
  exams: ClipboardList, communication: Megaphone, learning: Lightbulb,
}
export const AUDIENCE_ICON: Record<HelpAudience, LucideIcon> = {
  'school-admin': Building2, teacher: Presentation, parent: HeartHandshake, student: GraduationCap, 'platform-admin': Building2,
}
// Public roles, in the order they are offered. Platform Admin guides are searchable but have no public section.
export const PUBLIC_ROLES = ['school-admin', 'teacher', 'parent', 'student'] as const satisfies readonly HelpAudience[]
export const ROLE_BLURB: Record<(typeof PUBLIC_ROLES)[number], string> = {
  'school-admin': 'Run the school: students, staff, fees, exams and notices.',
  teacher: 'Attendance, marks and answering students.',
  parent: 'Fees, attendance and the WLYL Parent app.',
  student: 'Quiz, Teacher Chat, games and the WLYL Student app.',
}
