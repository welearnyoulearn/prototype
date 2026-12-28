// Schema for customized quizzes: practice quizzes a student makes for themself from the question bank. Called from the
// bottom of runIncrementalMigrations() in lib/db.ts; every statement is idempotent.
//
// They have their own tables because daily quiz attempts feed parents' reports, points, levels and the leaderboard.
// Nothing but lib/customQuiz/service.ts reads these, and only for the student who made the quiz.
import type { Pool } from 'pg'

export async function ensureCustomQuizSchema(db: Pick<Pool, 'query'>): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS custom_quizzes (
      id SERIAL PRIMARY KEY,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      -- Names as they were when the quiz was made, for the student's list of past quizzes.
      subject_names TEXT[] NOT NULL,
      chapter_names TEXT[] NOT NULL,
      status VARCHAR(12) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      submitted_at TIMESTAMPTZ,
      correct_count INTEGER,
      total_count INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_custom_quizzes_student ON custom_quizzes(student_id, id DESC);
    -- One unfinished quiz per student.
    CREATE UNIQUE INDEX IF NOT EXISTS uq_custom_quizzes_open ON custom_quizzes(student_id) WHERE status = 'in_progress';

    CREATE TABLE IF NOT EXISTS custom_quiz_answers (
      id SERIAL PRIMARY KEY,
      quiz_id INTEGER NOT NULL REFERENCES custom_quizzes(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
      position SMALLINT NOT NULL,
      subject_name VARCHAR(100) NOT NULL,
      topic_name TEXT,
      -- Can change until the quiz is submitted; is_correct is set on submit.
      chosen_index SMALLINT CHECK (chosen_index BETWEEN 0 AND 3),
      is_correct BOOLEAN,
      UNIQUE (quiz_id, question_id)
    );
    CREATE INDEX IF NOT EXISTS idx_custom_quiz_answers_question ON custom_quiz_answers(question_id);
  `)
}
