import {
  Archive, BookOpen, CalendarDays, Clock, CreditCard, Eye, FileText, Folder, GraduationCap, Hand, Inbox, IndianRupee, Lightbulb, Link2, Lock, MapPin, Medal, MessageSquare,
  Mic, Paperclip, PartyPopper, Pencil, Phone, Pin, Printer, Receipt, Search, Share2, ShieldBan, Siren, Star, Sunrise, Sunset, Tag, Trash2, TrendingUp, TriangleAlert, Trophy,
  UserRound, Users, Video, School, Bell, Megaphone, Repeat, ChartColumn, Zap, ClipboardList, Sprout, ArrowUp, Gift, Banknote, Wifi, Shield, Circle, Bus, House, Shirt, Volleyball, Microscope,
  CircleCheck, CircleX, Download, type LucideIcon,
} from 'lucide-react'

/** Inline icons that sit in a line of text, sized to it. Used in place of emoji outside the student portal. */
const GLYPHS = {
  archive: Archive, book: BookOpen, calendar: CalendarDays, clock: Clock, card: CreditCard, eye: Eye, file: FileText, folder: Folder, graduate: GraduationCap, hand: Hand,
  inbox: Inbox, rupee: IndianRupee, idea: Lightbulb, link: Link2, lock: Lock, place: MapPin, medal: Medal, message: MessageSquare, mic: Mic, attachment: Paperclip,
  party: PartyPopper, pencil: Pencil, phone: Phone, pin: Pin, print: Printer, receipt: Receipt, search: Search, share: Share2, blocked: ShieldBan, alert: Siren, star: Star,
  sunrise: Sunrise, sunset: Sunset, tag: Tag, trash: Trash2, trend: TrendingUp, warning: TriangleAlert, trophy: Trophy, person: UserRound, people: Users, video: Video,
  school: School, bell: Bell, megaphone: Megaphone, repeat: Repeat, chart: ChartColumn, action: Zap, list: ClipboardList, sprout: Sprout, up: ArrowUp, gift: Gift, cash: Banknote,
  wifi: Wifi, shield: Shield, dot: Circle, bus: Bus, house: House, shirt: Shirt, sport: Volleyball, lab: Microscope, check: CircleCheck, cancel: CircleX, download: Download,
} satisfies Record<string, LucideIcon>

export type GlyphName = keyof typeof GLYPHS

export function Glyph({ name, className = '' }: { name: GlyphName; className?: string }) {
  const Icon = GLYPHS[name]
  return <Icon aria-hidden="true" className={`inline-block size-[1.1em] shrink-0 align-[-.17em] ${className}`} />
}
