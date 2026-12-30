import { createSupabaseClient } from '../../config/supabase.js'
import type { StudentSubmissionDetail } from './grading.types.js'

export interface ExerciseMetaRow {
  id: string
  course_id: string
  title: string
  max_score: number
  time_limit_minutes: number | null
  due_date: string | null
  course_slug: string | null
}

export interface EnrolledStudentRow {
  student_id: string
  full_name: string
  email: string
}

export interface AttemptRow {
  id: string
  student_id: string
  exercise_id?: string
  started_at: string
  submitted_at: string | null
  score: number | null
  status: string
}

export class GradingRepository {
  constructor(
    private readonly clientFactory: typeof createSupabaseClient = createSupabaseClient
  ) {}

  private getClient() {
    return this.clientFactory()
  }

  /** Mã các khóa học giảng viên phụ trách: giáo viên chính (courses.teacher_id) hoặc được phân công (course_teachers) */
  async listAssignedCourseIds(teacherId: string): Promise<Set<string>> {
    const client = this.getClient()
    const [primary, assigned] = await Promise.all([
      client.from('courses').select('id').eq('teacher_id', teacherId),
      client.from('course_teachers').select('course_id').eq('teacher_id', teacherId),
    ])
    if (primary.error) {
      throw new Error(`Không thể tải khóa học được phân công: ${primary.error.message}`, { cause: primary.error })
    }
    if (assigned.error) {
      throw new Error(`Không thể tải khóa học được phân công: ${assigned.error.message}`, { cause: assigned.error })
    }
    return new Set([
      ...(primary.data ?? []).map((row) => String(row.id)),
      ...(assigned.data ?? []).map((row) => String(row.course_id)),
    ])
  }

  async findExerciseMeta(exerciseId: string): Promise<ExerciseMetaRow | null> {
    const { data, error } = await this.getClient()
      .from('exercises')
      .select('id, course_id, title, max_score, time_limit_minutes, due_date')
      .eq('id', exerciseId)
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể tải thông tin bài tập: ${error.message}`, { cause: error })
    }
    if (!data) return null

    const courseId = data.course_id as string
    const { data: course } = await this.getClient()
      .from('courses')
      .select('slug')
      .eq('id', courseId)
      .maybeSingle()

    return {
      id: data.id as string,
      course_id: courseId,
      title: data.title as string,
      max_score: Number(data.max_score ?? 10),
      time_limit_minutes:
        typeof data.time_limit_minutes === 'number' ? data.time_limit_minutes : null,
      due_date: typeof data.due_date === 'string' ? data.due_date : null,
      course_slug: typeof course?.slug === 'string' ? course.slug : null,
    }
  }

  async listEnrolledStudents(courseId: string): Promise<EnrolledStudentRow[]> {
    const client = this.getClient()
    const { data: enrollments, error } = await client
      .from('course_enrollments')
      .select('student_id')
      .eq('course_id', courseId)
      .in('status', ['active', 'completed'])

    if (error) {
      throw new Error(`Không thể tải danh sách học viên: ${error.message}`, { cause: error })
    }

    const ids = [
      ...new Set(
        (enrollments ?? [])
          .map((e) => (e as { student_id?: string }).student_id)
          .filter((id): id is string => Boolean(id))
      ),
    ]
    if (ids.length === 0) return []

    const { data: profiles, error: profError } = await client
      .from('profiles')
      .select('id, full_name, email')
      .in('id', ids)

    if (profError) {
      throw new Error(`Không thể tải hồ sơ học viên: ${profError.message}`, { cause: profError })
    }

    return (profiles ?? []).map((p) => {
      const row = p as { id: string; full_name?: string | null; email?: string | null }
      return {
        student_id: row.id,
        full_name: row.full_name?.trim() || row.email?.trim() || 'Học viên',
        email: row.email?.trim() || '',
      }
    })
  }

  async listAttemptsForExercise(exerciseId: string): Promise<AttemptRow[]> {
    return this.listAttemptsForExercises([exerciseId])
  }

  /** Tất cả bài tập cấp khóa học kèm tên khóa học (cho hàng chờ chấm tổng hợp) */
  async listExercisesWithCourse(courseIds?: string[]): Promise<
    Array<{ id: string; title: string; course_id: string; due_date: string | null; course_title: string }>
  > {
    if (courseIds?.length === 0) return []
    const query = this.getClient()
      .from('exercises')
      .select('id, title, course_id, due_date, courses (title)')
      .is('lesson_id', null)
      .order('created_at', { ascending: false })
    const { data, error } = await (courseIds ? query.in('course_id', courseIds) : query)

    if (error) {
      throw new Error(`Không thể tải danh sách bài tập: ${error.message}`, { cause: error })
    }

    return (data ?? []).map((row) => {
      const typed = row as {
        id: string
        title: string
        course_id: string
        due_date?: string | null
        courses?: { title?: string } | Array<{ title?: string }> | null
      }
      const course = Array.isArray(typed.courses) ? typed.courses[0] : typed.courses
      return {
        id: typed.id,
        title: typed.title,
        course_id: typed.course_id,
        due_date: typeof typed.due_date === 'string' ? typed.due_date : null,
        course_title: course?.title ?? '',
      }
    })
  }

  async listAttemptsForExercises(exerciseIds: string[]): Promise<AttemptRow[]> {
    if (exerciseIds.length === 0) return []
    const { data, error } = await this.getClient()
      .from('exercise_attempts')
      .select('id, student_id, exercise_id, started_at, submitted_at, score, status')
      .in('exercise_id', exerciseIds)
      .order('submitted_at', { ascending: false, nullsFirst: false })
      .order('started_at', { ascending: false })

    if (error) {
      throw new Error(`Không thể tải lượt nộp bài: ${error.message}`, { cause: error })
    }

    return (data ?? []).map((a) => {
      const row = a as Record<string, unknown>
      return {
        id: String(row.id),
        student_id: String(row.student_id),
        exercise_id: row.exercise_id ? String(row.exercise_id) : undefined,
        started_at: String(row.started_at),
        submitted_at: typeof row.submitted_at === 'string' ? row.submitted_at : null,
        score: row.score !== null && row.score !== undefined ? Number(row.score) : null,
        status: String(row.status ?? 'in_progress'),
      }
    })
  }

  async listSubmissionsByAttemptIds(
    attemptIds: string[]
  ): Promise<Map<string, StudentSubmissionDetail[]>> {
    const result = new Map<string, StudentSubmissionDetail[]>()
    if (attemptIds.length === 0) return result

    const client = this.getClient()
    const { data: subs, error } = await client
      .from('submissions')
      .select('id, attempt_id, question_id, text_content, file_url, word_count, status, submitted_at')
      .in('attempt_id', attemptIds)
      .order('updated_at', { ascending: false })

    if (error) {
      throw new Error(`Không thể tải bài nộp: ${error.message}`, { cause: error })
    }

    const subRows = (subs ?? []) as Array<Record<string, unknown>>
    const questionIds = [
      ...new Set(subRows.map((s) => String(s.question_id)).filter(Boolean)),
    ]
    const subIds = subRows.map((s) => String(s.id))

    const questionMap = new Map<string, Record<string, unknown>>()
    if (questionIds.length > 0) {
      const { data: questions } = await client
        .from('questions')
        .select('id, question_type, content, correct_answer')
        .in('id', questionIds)
      for (const q of questions ?? []) {
        const row = q as Record<string, unknown>
        questionMap.set(String(row.id), row)
      }
    }

    const reviewMap = new Map<string, Record<string, unknown>>()
    if (subIds.length > 0) {
      const { data: reviews } = await client
        .from('teacher_reviews')
        .select('id, submission_id, teacher_id, score, feedback, updated_at')
        .in('submission_id', subIds)
        .order('updated_at', { ascending: false })
      for (const r of reviews ?? []) {
        const row = r as Record<string, unknown>
        const key = String(row.submission_id)
        if (!reviewMap.has(key)) {
          reviewMap.set(key, row)
        }
      }
    }

    for (const s of subRows) {
      const attemptId = String(s.attempt_id)
      const qId = String(s.question_id)
      const q = questionMap.get(qId)
      const meta =
        q?.correct_answer && typeof q.correct_answer === 'object'
          ? (q.correct_answer as Record<string, unknown>)
          : {}
      const reviewRow = reviewMap.get(String(s.id))

      const item: StudentSubmissionDetail = {
        id: String(s.id),
        attempt_id: attemptId,
        question_id: qId,
        question_type: q ? String(q.question_type) : 'writing',
        question_content: q ? String(q.content) : '',
        ...(typeof meta.image_url === 'string' && meta.image_url.trim()
          ? { question_image_url: meta.image_url.trim() }
          : {}),
        ...(typeof meta.word_limit_min === 'number'
          ? { word_limit_min: meta.word_limit_min }
          : {}),
        ...(typeof meta.word_limit_max === 'number'
          ? { word_limit_max: meta.word_limit_max }
          : {}),
        text_content: typeof s.text_content === 'string' ? s.text_content : null,
        file_url: typeof s.file_url === 'string' ? s.file_url : null,
        word_count: typeof s.word_count === 'number' ? s.word_count : null,
        status: String(s.status ?? 'draft'),
        submitted_at: typeof s.submitted_at === 'string' ? s.submitted_at : null,
        review: reviewRow
          ? {
              id: String(reviewRow.id),
              teacher_id: String(reviewRow.teacher_id),
              score: Number(reviewRow.score ?? 0),
              feedback:
                typeof reviewRow.feedback === 'string' ? reviewRow.feedback : null,
              updated_at: String(reviewRow.updated_at),
            }
          : null,
      }

      const list = result.get(attemptId) ?? []
      list.push(item)
      result.set(attemptId, list)
    }

    return result
  }

  async findSubmissionWithStudent(submissionId: string): Promise<{
    id: string
    attempt_id: string
    student_id: string
    student_email: string
    student_name: string
    exercise_id: string
    course_id: string
    exercise_title: string
    course_slug: string | null
  } | null> {
    const client = this.getClient()
    const { data: sub, error } = await client
      .from('submissions')
      .select('id, attempt_id')
      .eq('id', submissionId)
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể tìm bài nộp: ${error.message}`, { cause: error })
    }
    if (!sub) return null

    const { data: attempt } = await client
      .from('exercise_attempts')
      .select('id, student_id, exercise_id')
      .eq('id', sub.attempt_id)
      .maybeSingle()
    if (!attempt) return null

    const [{ data: profile }, { data: exercise }] = await Promise.all([
      client
        .from('profiles')
        .select('id, full_name, email')
        .eq('id', attempt.student_id)
        .maybeSingle(),
      client
        .from('exercises')
        .select('id, title, course_id')
        .eq('id', attempt.exercise_id)
        .maybeSingle(),
    ])

    let courseSlug: string | null = null
    const courseId = (exercise as { course_id?: string } | null)?.course_id
    if (courseId) {
      const { data: course } = await client
        .from('courses')
        .select('slug')
        .eq('id', courseId)
        .maybeSingle()
      courseSlug = typeof course?.slug === 'string' ? course.slug : null
    }

    return {
      id: String(sub.id),
      attempt_id: String(attempt.id),
      student_id: String(attempt.student_id),
      student_email: String((profile as { email?: string } | null)?.email ?? ''),
      student_name: String(
        (profile as { full_name?: string } | null)?.full_name ?? 'Học viên'
      ),
      exercise_id: String(attempt.exercise_id),
      course_id: courseId ?? '',
      exercise_title: String((exercise as { title?: string } | null)?.title ?? 'Bài tập'),
      course_slug: courseSlug,
    }
  }

  async saveReview(
    submissionId: string,
    attemptId: string,
    teacherId: string,
    score: number,
    feedback: string,
    status: 'graded' | 'revision_requested'
  ): Promise<{ attemptStatus: string }> {
    const client = this.getClient()
    const nowIso = new Date().toISOString()

    const { data: existingReview } = await client
      .from('teacher_reviews')
      .select('id')
      .eq('submission_id', submissionId)
      .maybeSingle()

    if (existingReview?.id) {
      const { error } = await client
        .from('teacher_reviews')
        .update({
          teacher_id: teacherId,
          score,
          feedback,
          updated_at: nowIso,
        })
        .eq('id', existingReview.id)
      if (error) {
        throw new Error(`Không thể cập nhật nhận xét: ${error.message}`, { cause: error })
      }
    } else {
      const { error } = await client.from('teacher_reviews').insert({
        submission_id: submissionId,
        teacher_id: teacherId,
        score,
        feedback,
      })
      if (error) {
        throw new Error(`Không thể lưu nhận xét: ${error.message}`, { cause: error })
      }
    }

    const { error: subErr } = await client
      .from('submissions')
      .update({ status, updated_at: nowIso })
      .eq('id', submissionId)
    if (subErr) {
      throw new Error(`Không thể cập nhật trạng thái bài nộp: ${subErr.message}`, {
        cause: subErr,
      })
    }

    const { data: siblingSubs } = await client
      .from('submissions')
      .select('id, status')
      .eq('attempt_id', attemptId)

    const allGraded =
      Array.isArray(siblingSubs) &&
      siblingSubs.length > 0 &&
      siblingSubs.every((s) => (s as { status?: string }).status === 'graded')

    const attemptStatus = allGraded ? 'graded' : 'submitted'
    await client
      .from('exercise_attempts')
      .update({ status: attemptStatus })
      .eq('id', attemptId)

    return { attemptStatus }
  }

  async findProfilesByIds(studentIds: string[]): Promise<EnrolledStudentRow[]> {
    if (studentIds.length === 0) return []
    const { data, error } = await this.getClient()
      .from('profiles')
      .select('id, full_name, email')
      .in('id', studentIds)

    if (error) {
      throw new Error(`Không thể tải hồ sơ học viên: ${error.message}`, { cause: error })
    }
    return (data ?? []).map((p) => {
      const row = p as { id: string; full_name?: string | null; email?: string | null }
      return {
        student_id: row.id,
        full_name: row.full_name?.trim() || 'Học viên',
        email: row.email?.trim() || '',
      }
    })
  }
}

export const gradingRepository = new GradingRepository()
