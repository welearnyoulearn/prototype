import { z } from 'zod'

// The shape of every timetable change (issue #669). These check the values only; that a class, teacher, lesson or
// template belongs to the caller's school is checked against the database (lib/timetableAuth.ts).

// Ids and period numbers may arrive as numbers or as digits in a string.
const whole = z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)])
export const idSchema = whole.pipe(z.number().int().positive().max(2_147_483_647))
const optionalId = idSchema.nullish()

const day = z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'])
// A day has at most 12 lessons and 3 breaks; breaks use period numbers too.
const period = whole.pipe(z.number().int().min(1).max(20))
const time = z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, 'Use a time such as 08:30')

export const lessonEditSchema = z.object({
  // 0 is what the grid sends for an empty slot.
  id: whole.pipe(z.number().int().min(0).max(2_147_483_647)).nullish(),
  school_id: optionalId,
  class_id: optionalId,
  day_of_week: day.nullish(),
  period_number: period.nullish(),
  template_id: optionalId,
  subject_name: z.string().trim().max(100).nullish(),
  teacher_id: optionalId,
  room: z.string().trim().max(50).nullish(),
  time_from: time.nullish(),
  time_to: time.nullish(),
  apply_to_subject: z.boolean().nullish(),
})

export const periodTimeSchema = z.object({ school_id: idSchema, period_number: period, time_from: time, time_to: time })

export const scheduleSettingsSchema = z.object({
  periods_per_day: z.number().int().min(1).max(12),
  start_time: time,
  end_time: time,
  morning_break_after_period: z.number().int().min(0).max(12),
  morning_break_duration: z.number().int().min(0).max(180),
  lunch_after_period: z.number().int().min(0).max(12),
  lunch_duration: z.number().int().min(0).max(180),
  afternoon_break_after_period: z.number().int().min(0).max(12),
  afternoon_break_duration: z.number().int().min(0).max(180),
})
export const schoolScheduleSchema = scheduleSettingsSchema.extend({ school_id: idSchema })

const templateName = z.string().trim().min(1).max(100)
// Loose: settings saved by an older screen may carry extra values, which are kept.
const templateSettings = scheduleSettingsSchema.loose()
export const templateCreateSchema = z.object({ school_id: idSchema, name: templateName, settings: templateSettings })
export const templateUpdateSchema = z.object({ name: templateName.optional(), settings: templateSettings.optional() })

export const generateSchema = z.object({
  school_id: idSchema,
  class_id: optionalId,
  template_id: optionalId,
  force_replace: z.boolean().default(false),
  custom_mode: z.boolean().default(false),
  schedule_settings: templateSettings.nullish(),
})

export const publishSchema = z.object({ school_id: idSchema, class_id: optionalId, template_id: optionalId })
export const schoolOnlySchema = z.object({ school_id: idSchema })
export const conflictFixSchema = z.object({ school_id: idSchema, slot_id: idSchema, new_teacher_id: optionalId })

const slot = z.object({ day, period_number: period })
export const swapSchema = z.object({ school_id: idSchema, class_id: idSchema, template_id: optionalId, slot_a: slot, slot_b: slot })

export const classModeSchema = z.object({
  school_id: idSchema, class_id: idSchema, mode: z.enum(['master', 'slave', 'independent']), master_source_id: optionalId,
})

export const versionCreateSchema = z.object({ school_id: idSchema, name: z.string().trim().max(200).nullish() })
// "circulated" is missing on purpose: publishing has its own route, with its own permission.
export const versionUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(), status: z.enum(['draft', 'confirmed']).optional(),
})
export const versionPublishSchema = z.object({ school_id: idSchema, force: z.boolean().default(false) })

export const availabilitySchema = z.object({
  school_id: idSchema, teacher_id: idSchema, day_of_week: day, period_number: period, reason: z.string().trim().max(500).nullish(),
})
