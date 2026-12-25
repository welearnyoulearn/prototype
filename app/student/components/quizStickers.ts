import type { StickerName, Tone } from './stickers'

export type QuizSticker = { type: string; label: string; emoji: string; how: string; sticker: StickerName; tone: Tone }

/** The daily quiz badges as an album, so a student sees what is still to win. quizStickers.test.ts keeps it in step with BADGE_DEFS. */
export const QUIZ_STICKERS: QuizSticker[] = [
  { type: 'quiz_starter', label: 'Quiz Starter', emoji: '🧠', how: 'Finish your first daily quiz', sticker: 'brain', tone: 'pink' },
  { type: 'quiz_streak_5', label: '5-Day Streak', emoji: '🔥', how: 'Daily quiz 5 school days in a row', sticker: 'fire', tone: 'yellow' },
  { type: 'quiz_streak_20', label: '20-Day Streak', emoji: '🚀', how: 'Daily quiz 20 school days in a row', sticker: 'rocket', tone: 'blue' },
  { type: 'quiz_streak_60', label: '60-Day Streak', emoji: '🏆', how: 'Daily quiz 60 school days in a row', sticker: 'trophy', tone: 'violet' },
  { type: 'sharp_shooter', label: 'Sharp Shooter', emoji: '🎯', how: 'Get 10 perfect daily quizzes', sticker: 'hundred-points', tone: 'orange' },
  { type: 'doubt_comeback', label: 'Comeback', emoji: '💡', how: 'Prove you understood 5 doubts', sticker: 'light-bulb', tone: 'mint' },
]
