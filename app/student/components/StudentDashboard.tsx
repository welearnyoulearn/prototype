'use client'

import { useEffect, useState } from 'react'
import NoticeCenter from '@/components/announcements/NoticeCenter'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowUpRight } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { GOOD_ATTENDANCE_PCT, LOW_ATTENDANCE_PCT, todayIST } from '@/lib/attendanceRules'
import { StudentProgressTrack, studentReveal } from './StudentExperience'
import { Sticker, type StickerName, type Tone } from './stickers'
import InfiBuddy from './InfiBuddy'
import PlaySticker from './PlaySticker'
import HomeSky, { skyTime } from './HomeSky'
import FestivalCard, { useFestival } from './FestivalCard'
import { celebrate } from './celebrate'
import { isBirthday, useDailyHello } from './dailyHello'
import { DailyQuizHomeCard } from '@/components/dailyQuiz/DailyQuiz'
import { readJson } from '@/lib/network/readJson'
import MoodCheckIn from './MoodCheckIn'

type Student = {
  id: number; name: string; grade: string; section: string; roll_number: string; date_of_birth?: string | null
}
type Props = {
  student: Student; classId: number; schoolId: number; onNavigate?: (key: string) => void
  isNavItemVisible?: (key: string) => boolean
}

type Quest = { key: string; label: string; description: string; sticker: StickerName; tone: Tone; tilt: number }

const QUESTS: Quest[] = [
  { key: 'daily-quiz', label: 'Daily quiz', description: 'One question per subject, every school day.', sticker: 'brain', tone: 'mint', tilt: 6 },
  { key: 'weekly-test', label: 'Weekly test', description: '30 questions, Sunday to Tuesday. Class ranks on Wednesday.', sticker: 'trophy', tone: 'yellow', tilt: -8 },
  { key: 'newspaper', label: 'Today’s newspaper', description: 'Short new reads, one question, real points.', sticker: 'scroll', tone: 'yellow', tilt: -4 },
  { key: 'games', label: 'Games', description: 'Quick memory games and a new daily puzzle.', sticker: 'soccer-ball', tone: 'pink', tilt: 8 },
  { key: 'rewards', label: 'Rewards shop', description: 'Turn your points into pencils, pens and more.', sticker: 'wrapped-gift', tone: 'pink', tilt: 6 },
  { key: 'careers', label: 'My future', description: 'What you enjoy, jobs that use it, and studies after Class 10.', sticker: 'rocket', tone: 'violet', tilt: -6 },
  { key: 'syllabus', label: 'Syllabus', description: 'See what you’re learning in each subject.', sticker: 'graduation-cap', tone: 'blue', tilt: -10 },
  { key: 'my-marks', label: 'My marks', description: 'Check your released results.', sticker: 'trophy', tone: 'yellow', tilt: 8 },
  { key: 'library', label: 'Digital library', description: 'Open your textbooks and handbooks.', sticker: 'books', tone: 'violet', tilt: -6 },
  { key: 'class-circle', label: 'Class circle', description: 'Birthdays and wishes in your class.', sticker: 'party-popper', tone: 'pink', tilt: 10 },
  { key: 'calendar', label: 'School calendar', description: 'Exams, events and holidays ahead.', sticker: 'spiral-calendar', tone: 'mint', tilt: -8 },
  { key: 'ai-hub', label: 'AI Hub', description: 'Get a concept explained another way.', sticker: 'robot', tone: 'orange', tilt: 6 },
]

function getGreeting() {
  const h = new Date().getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

const HELLO_STICKERS: StickerName[] = ['glowing-star', 'balloon', 'sparkles', 'light-bulb']

/** The first hello of the day drops the name in letter by letter. Joined scripts (Telugu, Hindi) drop in whole. */
function HelloName({ name, play }: { name: string; play: boolean }) {
  if (!play) return <>{name}</>
  const parts = /^\p{Script=Latin}+$/u.test(name) ? [...name] : [name]
  return (
    <span className="whitespace-nowrap" data-testid="student-daily-hello">
      <span className="sr-only">{name}</span>
      {parts.map((ch, i) => <span key={i} aria-hidden="true" className="sb-hello-letter" style={{ animationDelay: `${.35 + i * .08}s` }}>{ch}</span>)}
    </span>
  )
}

function attendanceTone(pct: number): Tone {
  if (pct >= GOOD_ATTENDANCE_PCT) return 'mint'
  if (pct >= LOW_ATTENDANCE_PCT) return 'yellow'
  return 'coral'
}

export default function StudentDashboard({ student, classId, schoolId, onNavigate, isNavItemVisible }: Props) {
  const [loading,    setLoading]    = useState(true)
  // undefined = attendance switched off for the school; null = on, but nothing recorded yet this month.
  const [attendance, setAttendance] = useState<number | null | undefined>(undefined)
  const reduceMotion = useReducedMotion()
  const hello = useDailyHello(student.id)
  const birthday = isBirthday(student.date_of_birth)
  useEffect(() => { if (!loading && hello && birthday) celebrate() }, [loading, hello, birthday])

  const festival = useFestival(isNavItemVisible?.('calendar') ?? false)

  const hasAttendance = isNavItemVisible?.('attendance') ?? true

  useEffect(() => {
    if (!hasAttendance) { Promise.resolve().then(() => setLoading(false)); return }
    // The student's OWN attendance, from the same builder the My Attendance tab and the parent app use.
    fetch('/api/student/attendance')
      .then(readJson)
      .then(view => {
        const pct = view?.month?.summary?.pct
        setAttendance(typeof pct === 'number' ? pct : null)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [student.id, classId, schoolId, hasAttendance])

  const firstName = student.name.split(' ')[0]
  const today = new Date(`${todayIST()}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
  const quests = QUESTS.filter(q => isNavItemVisible?.(q.key) ?? !['ai-hub', 'daily-quiz', 'weekly-test', 'games'].includes(q.key))

  if (loading) {
    return (
      <div className="space-y-8" role="status" aria-live="polite" aria-busy="true" aria-label="Preparing your student overview">
        <span className="sr-only">Preparing your learning overview…</span>
        <Skeleton className="h-72 rounded-[28px]" />
        <div className="grid gap-5 sm:grid-cols-3">{[1, 2, 3].map(i => <Skeleton key={i} className="h-36 rounded-[22px]" />)}</div>
      </div>
    )
  }

  return (
    <div className="space-y-12 pt-2">
      <motion.section
        initial={reduceMotion ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .45, ease: [0.16, 1, 0.3, 1] }}
        className="sb-hero" data-hello={hello || undefined} aria-labelledby="student-overview-title" data-testid="student-dashboard-hero"
      >
        <HomeSky time={skyTime()} festival={festival?.look} />
        <PlaySticker name="rocket" move="fly" size="hero" tilt={14} className="sb-peek -top-6 right-4 sm:right-10" />
        {hello && HELLO_STICKERS.map((s, i) => <span key={s} className="sb-hello-sticker" data-n={i}><Sticker name={s} size="lg" /></span>)}
        <div className="grid items-center gap-8 md:grid-cols-[1fr_220px]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="sb-kicker" data-tone="yellow">Your school day</span>
              <span className="sb-hand">{today}</span>
            </div>
            <h1 id="student-overview-title" className="mt-5 max-w-2xl">
              {getGreeting()}, <HelloName name={firstName} play={hello} />
              <PlaySticker name="waving-hand" move="wave" tilt={-10} inline />
            </h1>
            <div className="mt-5 flex flex-wrap gap-2">
              <span className="sb-hero-chip">Grade {student.grade}</span>
              <span className="sb-hero-chip">Section {student.section}</span>
              {student.roll_number && <span className="sb-hero-chip max-w-full truncate">Roll {student.roll_number}</span>}
            </div>
            <InfiBuddy birthdayName={birthday ? firstName : undefined} festivalTitle={festival?.title} />
          </div>

          {hasAttendance && attendance !== undefined && (
            <button type="button" data-testid="student-dashboard-attendance-tile" onClick={() => onNavigate?.('attendance')} className="sb-stamp-note relative"
              aria-label={attendance === null ? 'Attendance this month: nothing recorded yet. Open my attendance.' : `Attendance this month: ${attendance}%. Open my attendance.`}>
              <Sticker name="calendar" size="lg" tilt={-12} className="sb-peek -top-7 -right-4" />
              <span className="block text-xs font-extrabold uppercase tracking-[.1em]">Attendance</span>
              <span className="sb-display mt-1 block text-5xl tabular-nums">{attendance === null ? '—' : <>{attendance}<span className="text-2xl">%</span></>}</span>
              <span className="mt-3 block"><StudentProgressTrack value={attendance ?? 0} tone={attendance === null ? 'paper' : attendanceTone(attendance)} size="sm" /></span>
              <span className="mt-2 flex items-center justify-between text-xs font-bold">
                <span>{attendance === null ? 'Nothing recorded yet' : 'This month'}</span>
                <span className="inline-flex items-center gap-0.5">View <ArrowUpRight size={13} aria-hidden="true" /></span>
              </span>
            </button>
          )}
        </div>
      </motion.section>

      <MoodCheckIn />

      {festival && <FestivalCard festival={festival} />}

      {isNavItemVisible?.('daily-quiz') && (
        <DailyQuizHomeCard experience="student" query="" onOpen={() => onNavigate?.('daily-quiz')} />
      )}

      {quests.length > 0 && (
        <section aria-labelledby="student-learning-title">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="sb-kicker" data-tone="pink">Choose your next quest</span>
              <h2 id="student-learning-title" className="sb-display mt-3 text-3xl">Where to next?</h2>
            </div>
            <p className="sb-hand">tap a card to jump in ↓</p>
          </div>
          <div className="sb-quests">
            {quests.map((q, index) => (
              <motion.button
                key={q.key}
                data-testid={`student-quest-${q.key}`}
                custom={index}
                variants={studentReveal}
                initial={reduceMotion ? false : 'hidden'}
                animate="visible"
                onClick={() => onNavigate?.(q.key)}
                className="sb-quest sb-press"
                data-tone={q.tone}
              >
                <Sticker name={q.sticker} size="xl" tilt={q.tilt} />
                <span className="sb-quest-arrow" aria-hidden="true"><ArrowUpRight size={17} /></span>
                <span className="sb-quest-label">{q.label}</span>
                <span className="sb-quest-desc">{q.description}</span>
              </motion.button>
            ))}
          </div>
        </section>
      )}

      <NoticeCenter schoolId={schoolId} experience="student" />
    </div>
  )
}
