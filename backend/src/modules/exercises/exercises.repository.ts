import { createSupabaseClient } from '../../config/supabase.js'
import type {
  AuthenticatedExerciseUser,
  CourseExerciseAdminDetail,
  CourseExerciseSummary,
  ExerciseQuestionAdminView,
  ExerciseQuestionInput,
  ExerciseSection,
  ExerciseStatus,
  SaveCourseExerciseInput,
  StudentAttemptHistoryRow,
  StudentManualSubmissionView,
  SubmitCourseExerciseQuestionResult,
} from './exercises.types.js'

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface ExerciseRow {
  id: string
  course_id: string
  lesson_id: string | null
  teacher_id: string
  title: string
  description: string | null
  time_limit_minutes: number | null
  due_date: string | null
  audio_url: string | null
  reading_passage: string | null
  sections: unknown
  max_score: number | string
  status: ExerciseStatus
  created_at: string
  updated_at: string
}

interface RawQuestionRow {
  id: string
  question_type: string
  content: string
  correct_answer: unknown
  points: number | string
}

export class ExercisesRepository {
  constructor(
    private readonly clientFactory: typeof createSupabaseClient = createSupabaseClient
  ) {}

  private getClient() {
    return this.clientFactory()
  }

  /** Đọc danh sách phần Listening/Reading từ cột JSONB sections. */
  private mapSections(raw: unknown): ExerciseSection[] {
    if (!Array.isArray(raw)) return []
    const sections: ExerciseSection[] = []
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue
      const obj = item as Record<string, unknown>
      const id = typeof obj.id === 'string' ? obj.id.trim() : ''
      const kind = obj.kind
      if (!id || (kind !== 'listening' && kind !== 'reading')) continue
      const title =
        typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : undefined
      const audioUrl =
        typeof obj.audio_url === 'string' && obj.audio_url.trim()
          ? obj.audio_url.trim()
          : undefined
      const readingPassage =
        typeof obj.reading_passage === 'string' && obj.reading_passage.trim()
          ? obj.reading_passage.trim()
          : undefined
      const position =
        typeof obj.position === 'number' && Number.isInteger(obj.position) && obj.position >= 0
          ? obj.position
          : undefined
      sections.push({
        id,
        kind,
        ...(title ? { title } : {}),
        ...(audioUrl ? { audio_url: audioUrl } : {}),
        ...(readingPassage ? { reading_passage: readingPassage } : {}),
        ...(position !== undefined ? { position } : {}),
      })
    }
    return sections
  }

  async findCourseAccess(
    courseIdentifier: string,
    user: AuthenticatedExerciseUser
  ): Promise<{
    exists: boolean
    allowed: boolean
    courseId: string
    courseTitle: string
    courseTeacherId: string
  }> {
    const client = this.getClient()
    const column = UUID_PATTERN.test(courseIdentifier) ? 'id' : 'slug'
    const { data: course, error } = await client
      .from('courses')
      .select('id, title, teacher_id')
      .eq(column, courseIdentifier)
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể kiểm tra khóa học: ${error.message}`, { cause: error })
    }
    if (!course) {
      return { exists: false, allowed: false, courseId: '', courseTitle: '', courseTeacherId: '' }
    }

    const base = {
      exists: true,
      courseId: course.id as string,
      courseTitle: course.title as string,
      courseTeacherId: course.teacher_id as string,
    }

    if (user.role === 'ADMIN') {
      return { ...base, allowed: true }
    }

    if (user.role === 'TEACHER') {
      if (course.teacher_id === user.id) {
        return { ...base, allowed: true }
      }
      const { data: assigned } = await client
        .from('course_teachers')
        .select('teacher_id')
        .eq('course_id', course.id)
        .eq('teacher_id', user.id)
        .maybeSingle()
      return { ...base, allowed: assigned !== null }
    }

    const { data: enrollment } = await client
      .from('course_enrollments')
      .select('id')
      .eq('student_id', user.id)
      .eq('course_id', course.id)
      .in('status', ['active', 'completed'])
      .limit(1)
      .maybeSingle()
    if (enrollment) {
      return { ...base, allowed: true }
    }

    const { data: paidOrder } = await client
      .from('course_orders')
      .select('id')
      .eq('student_id', user.id)
      .eq('course_id', course.id)
      .eq('status', 'paid')
      .eq('currency', 'VND')
      .gt('amount', 0)
      .limit(1)
      .maybeSingle()

    return { ...base, allowed: paidOrder !== null }
  }

  /**
   * Đảm bảo teacher_id gắn vào bảng exercises luôn trỏ tới profile hợp lệ.
   * Admin đăng nhập Supabase Auth vẫn có thể không có bản ghi tương ứng trong profiles
   * ở một số môi trường thử nghiệm, khi đó fallback về teacher_id của khóa học.
   */
  async resolveOwnerProfileId(userId: string, fallbackTeacherId: string): Promise<string> {
    const client = this.getClient()
    const { data } = await client
      .from('profiles')
      .select('id')
      .eq('id', userId)
      .maybeSingle()
    return data?.id ? (data.id as string) : fallbackTeacherId
  }

  private mapQuestionRow(row: RawQuestionRow, sortOrder: number): ExerciseQuestionAdminView | null {
    const points = Number(row.points) || 1
    const payload = (row.correct_answer && typeof row.correct_answer === 'object'
      ? row.correct_answer
      : {}) as Record<string, unknown>

    if (row.question_type === 'multiple_choice') {
      const options = Array.isArray(payload.options)
        ? payload.options.map((item) => String(item))
        : []
      const rawIndices = Array.isArray(payload.correct_indices)
        ? payload.correct_indices
        : typeof payload.correct_index === 'number'
          ? [payload.correct_index]
          : []
      const correctIndices = [...new Set(
        rawIndices
          .map((idx) => Number(idx))
          .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < options.length)
      )].sort((a, b) => a - b)

      const allowMultiple =
        typeof payload.allow_multiple === 'boolean'
          ? payload.allow_multiple
          : correctIndices.length > 1
      const imageUrl =
        typeof payload.image_url === 'string' && payload.image_url.trim()
          ? payload.image_url.trim()
          : undefined
      const audioUrl =
        typeof payload.audio_url === 'string' && payload.audio_url.trim()
          ? payload.audio_url.trim()
          : undefined
      const correctAnswerTranslation =
        typeof payload.correct_answer_translation === 'string' &&
        payload.correct_answer_translation.trim()
          ? payload.correct_answer_translation.trim()
          : undefined
      const sectionId =
        typeof payload.section_id === 'string' && payload.section_id.trim()
          ? payload.section_id.trim()
          : undefined

      return {
        id: row.id,
        sort_order: sortOrder,
        question_type: 'multiple_choice',
        content: row.content,
        points,
        ...(imageUrl ? { image_url: imageUrl } : {}),
        ...(audioUrl ? { audio_url: audioUrl } : {}),
        options,
        allow_multiple: allowMultiple,
        correct_indices: correctIndices,
        ...(correctAnswerTranslation
          ? { correct_answer_translation: correctAnswerTranslation }
          : {}),
        ...(sectionId ? { section_id: sectionId } : {}),
      }
    }

    if (row.question_type === 'fill_blank') {
      const rawBlanks = Array.isArray(payload.blanks) ? payload.blanks : []
      const blanks = rawBlanks.map((blank) => {
        const blankObj = blank && typeof blank === 'object' ? (blank as Record<string, unknown>) : {}
        const accepted = Array.isArray(blankObj.accepted_answers)
          ? blankObj.accepted_answers.map((ans) => String(ans).trim()).filter(Boolean)
          : []
        const translations = Array.isArray(blankObj.translations)
          ? blankObj.translations.map((t) => String(t).trim()).filter(Boolean)
          : []
        return {
          accepted_answers: accepted,
          ...(translations.length > 0 ? { translations } : {}),
        }
      })
      const audioUrl =
        typeof payload.audio_url === 'string' && payload.audio_url.trim()
          ? payload.audio_url.trim()
          : undefined
      const sectionId =
        typeof payload.section_id === 'string' && payload.section_id.trim()
          ? payload.section_id.trim()
          : undefined

      return {
        id: row.id,
        sort_order: sortOrder,
        question_type: 'fill_blank',
        content: row.content,
        points,
        blanks,
        case_sensitive: Boolean(payload.case_sensitive),
        ...(audioUrl ? { audio_url: audioUrl } : {}),
        ...(sectionId ? { section_id: sectionId } : {}),
      }
    }

    if (row.question_type === 'matching') {
      const rawPairs = Array.isArray(payload.pairs) ? payload.pairs : []
      const pairs = rawPairs
        .map((pair, idx) => {
          const obj = pair && typeof pair === 'object' ? (pair as Record<string, unknown>) : {}
          const left = typeof obj.left === 'string' ? obj.left.trim() : ''
          const right = typeof obj.right === 'string' ? obj.right.trim() : ''
          const leftImageUrl =
            typeof obj.left_image_url === 'string' && obj.left_image_url.trim()
              ? obj.left_image_url.trim()
              : undefined
          const leftAudioUrl =
            typeof obj.left_audio_url === 'string' && obj.left_audio_url.trim()
              ? obj.left_audio_url.trim()
              : undefined
          const rightImageUrl =
            typeof obj.right_image_url === 'string' && obj.right_image_url.trim()
              ? obj.right_image_url.trim()
              : undefined
          const rightAudioUrl =
            typeof obj.right_audio_url === 'string' && obj.right_audio_url.trim()
              ? obj.right_audio_url.trim()
              : undefined
          const hasLeft = Boolean(left || leftImageUrl || leftAudioUrl)
          const hasRight = Boolean(right || rightImageUrl || rightAudioUrl)
          if (!hasLeft || !hasRight) return null
          return {
            id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `l-${idx + 1}`,
            right_id:
              typeof obj.right_id === 'string' && obj.right_id.trim()
                ? obj.right_id.trim()
                : `r-${idx + 1}`,
            left,
            right,
            ...(leftImageUrl ? { left_image_url: leftImageUrl } : {}),
            ...(leftAudioUrl ? { left_audio_url: leftAudioUrl } : {}),
            ...(rightImageUrl ? { right_image_url: rightImageUrl } : {}),
            ...(rightAudioUrl ? { right_audio_url: rightAudioUrl } : {}),
          }
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)

      return {
        id: row.id,
        sort_order: sortOrder,
        question_type: 'matching',
        content: row.content,
        points,
        pairs,
      }
    }

    if (row.question_type === 'speaking') {
      const imageUrl =
        typeof payload.image_url === 'string' && payload.image_url.trim()
          ? payload.image_url.trim()
          : undefined
      const sampleAudioUrl =
        typeof payload.sample_audio_url === 'string' && payload.sample_audio_url.trim()
          ? payload.sample_audio_url.trim()
          : undefined
      const promptNote =
        typeof payload.prompt_note === 'string' && payload.prompt_note.trim()
          ? payload.prompt_note.trim()
          : undefined
      return {
        id: row.id,
        sort_order: sortOrder,
        question_type: 'speaking',
        content: row.content,
        points,
        ...(imageUrl ? { image_url: imageUrl } : {}),
        ...(sampleAudioUrl ? { sample_audio_url: sampleAudioUrl } : {}),
        ...(typeof payload.speaking_text === 'string' ? { speaking_text: payload.speaking_text } : {}),
        ...(Array.isArray(payload.grading_keywords)
          ? { grading_keywords: payload.grading_keywords.filter((word): word is string => typeof word === 'string') }
          : {}),
        ...(promptNote ? { prompt_note: promptNote } : {}),
      }
    }

    if (row.question_type === 'writing') {
      const imageUrl =
        typeof payload.image_url === 'string' && payload.image_url.trim()
          ? payload.image_url.trim()
          : undefined
      const wordLimitMin =
        typeof payload.word_limit_min === 'number' && payload.word_limit_min > 0
          ? Math.round(payload.word_limit_min)
          : undefined
      const wordLimitMax =
        typeof payload.word_limit_max === 'number' && payload.word_limit_max > 0
          ? Math.round(payload.word_limit_max)
          : undefined

      return {
        id: row.id,
        sort_order: sortOrder,
        question_type: 'writing',
        content: row.content,
        points,
        ...(imageUrl ? { image_url: imageUrl } : {}),
        ...(wordLimitMin !== undefined ? { word_limit_min: wordLimitMin } : {}),
        ...(wordLimitMax !== undefined ? { word_limit_max: wordLimitMax } : {}),
      }
    }

    if (row.question_type === 'reorder') {
      const sentence = typeof payload.sentence === 'string' ? payload.sentence : ''
      const splitMode = payload.split_mode === 'phrase' ? 'phrase' : 'word'
      const correctTokens = Array.isArray(payload.correct_tokens)
        ? payload.correct_tokens.map((t) => String(t).trim()).filter(Boolean)
        : sentence.trim().split(/\s+/).filter(Boolean)

      const imageUrl =
        typeof payload.image_url === 'string' && payload.image_url.trim()
          ? payload.image_url.trim()
          : undefined
      const audioUrl =
        typeof payload.audio_url === 'string' && payload.audio_url.trim()
          ? payload.audio_url.trim()
          : undefined

      return {
        id: row.id,
        sort_order: sortOrder,
        question_type: 'reorder',
        content: row.content,
        points,
        sentence,
        split_mode: splitMode,
        correct_tokens: correctTokens,
        ...(imageUrl ? { image_url: imageUrl } : {}),
        ...(audioUrl ? { audio_url: audioUrl } : {}),
      }
    }

    return null
  }

  private buildCorrectAnswerPayload(question: ExerciseQuestionInput): Record<string, unknown> {
    if (question.question_type === 'multiple_choice') {
      return {
        options: question.options,
        correct_indices: question.correct_indices,
        allow_multiple: Boolean(question.allow_multiple),
        ...(question.image_url ? { image_url: question.image_url } : {}),
        ...(question.audio_url ? { audio_url: question.audio_url } : {}),
        ...(question.correct_answer_translation
          ? { correct_answer_translation: question.correct_answer_translation }
          : {}),
        ...(question.section_id ? { section_id: question.section_id } : {}),
      }
    }

    if (question.question_type === 'fill_blank') {
      return {
        blanks: question.blanks.map((b) => ({
          accepted_answers: b.accepted_answers,
          ...(b.translations && b.translations.length > 0 ? { translations: b.translations } : {}),
        })),
        case_sensitive: Boolean(question.case_sensitive),
        ...(question.audio_url ? { audio_url: question.audio_url } : {}),
        ...(question.section_id ? { section_id: question.section_id } : {}),
      }
    }

    if (question.question_type === 'matching') {
      return {
        pairs: question.pairs.map((p, idx) => ({
          id: p.id?.trim() || `l-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
          right_id: p.right_id?.trim() || `r-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
          left: p.left,
          right: p.right,
          ...(p.left_image_url ? { left_image_url: p.left_image_url } : {}),
          ...(p.left_audio_url ? { left_audio_url: p.left_audio_url } : {}),
          ...(p.right_image_url ? { right_image_url: p.right_image_url } : {}),
          ...(p.right_audio_url ? { right_audio_url: p.right_audio_url } : {}),
        })),
      }
    }

    if (question.question_type === 'speaking') {
      return {
        ...(question.image_url ? { image_url: question.image_url } : {}),
        ...(question.sample_audio_url ? { sample_audio_url: question.sample_audio_url } : {}),
        ...(question.speaking_text ? { speaking_text: question.speaking_text } : {}),
        ...(question.grading_keywords?.length ? { grading_keywords: question.grading_keywords } : {}),
        ...(question.prompt_note ? { prompt_note: question.prompt_note } : {}),
      }
    }

    if (question.question_type === 'writing') {
      return {
        ...(question.image_url ? { image_url: question.image_url } : {}),
        ...(question.word_limit_min !== undefined ? { word_limit_min: question.word_limit_min } : {}),
        ...(question.word_limit_max !== undefined ? { word_limit_max: question.word_limit_max } : {}),
      }
    }

    return {
      sentence: question.sentence,
      split_mode: question.split_mode,
      correct_tokens: question.correct_tokens,
      ...(question.image_url ? { image_url: question.image_url } : {}),
      ...(question.audio_url ? { audio_url: question.audio_url } : {}),
    }
  }

  private async insertExerciseQuestions(
    exerciseId: string,
    questions: ExerciseQuestionInput[]
  ): Promise<void> {
    const client = this.getClient()

    for (const [index, question] of questions.entries()) {
      const points = question.points ?? 1
      const { data: qRow, error: qError } = await client
        .from('questions')
        .insert({
          question_type: question.question_type,
          content: question.content,
          correct_answer: this.buildCorrectAnswerPayload(question),
          points,
        })
        .select('id')
        .single()

      if (qError || !qRow) {
        throw new Error(`Không thể tạo câu hỏi ${index + 1}: ${qError?.message || 'no row'}`)
      }

      const { error: linkError } = await client.from('exercise_questions').insert({
        exercise_id: exerciseId,
        question_id: qRow.id,
        sort_order: index + 1,
        points,
      })

      if (linkError) {
        throw new Error(`Không thể gắn câu hỏi vào bài tập: ${linkError.message}`)
      }
    }
  }

  private async removeLinkedQuestions(exerciseId: string): Promise<void> {
    const client = this.getClient()
    const { data: links } = await client
      .from('exercise_questions')
      .select('question_id')
      .eq('exercise_id', exerciseId)

    await client.from('exercise_questions').delete().eq('exercise_id', exerciseId)

    const questionIds = (links ?? [])
      .map((item) => (item as { question_id?: string }).question_id)
      .filter((id): id is string => Boolean(id))

    if (questionIds.length > 0) {
      await client.from('questions').delete().in('id', questionIds)
    }
  }

  async listByCourse(
    courseId: string,
    includeUnpublished: boolean,
    studentId?: string
  ): Promise<CourseExerciseSummary[]> {
    const client = this.getClient()
    let query = client
      .from('exercises')
      .select('id, course_id, lesson_id, teacher_id, title, description, time_limit_minutes, due_date, audio_url, reading_passage, sections, max_score, status, created_at, updated_at')
      .eq('course_id', courseId)
      .is('lesson_id', null)
      .order('created_at', { ascending: false })

    if (!includeUnpublished) {
      query = query.eq('status', 'published')
    }

    const { data: exercises, error } = await query
    if (error) {
      throw new Error(`Không thể tải danh sách bài tập: ${error.message}`, { cause: error })
    }

    const rows = (exercises ?? []) as ExerciseRow[]
    if (rows.length === 0) return []

    const exerciseIds = rows.map((row) => row.id)
    const { data: links, error: linksError } = await client
      .from('exercise_questions')
      .select('exercise_id, questions (question_type)')
      .in('exercise_id', exerciseIds)

    if (linksError) {
      throw new Error(`Không thể đếm câu hỏi bài tập: ${linksError.message}`, { cause: linksError })
    }

    const counts = new Map<
      string,
      { total: number; multipleChoice: number; fillBlank: number; speaking: number; writing: number }
    >()

    for (const link of links ?? []) {
      const typed = link as {
        exercise_id: string
        questions?: { question_type?: string } | Array<{ question_type?: string }> | null
      }
      const q = Array.isArray(typed.questions) ? typed.questions[0] : typed.questions
      const current = counts.get(typed.exercise_id) ?? {
        total: 0,
        multipleChoice: 0,
        fillBlank: 0,
        speaking: 0,
        writing: 0,
      }
      current.total += 1
      if (q?.question_type === 'multiple_choice') current.multipleChoice += 1
      if (q?.question_type === 'fill_blank') current.fillBlank += 1
      if (q?.question_type === 'speaking') current.speaking += 1
      if (q?.question_type === 'writing') current.writing += 1
      counts.set(typed.exercise_id, current)
    }

    const completedExerciseIds = new Set<string>()
    if (studentId) {
      const { data: attemptRows } = await client
        .from('exercise_attempts')
        .select('exercise_id')
        .eq('student_id', studentId)
        .in('exercise_id', exerciseIds)
      for (const row of attemptRows ?? []) {
        const exId = (row as { exercise_id?: string }).exercise_id
        if (exId) completedExerciseIds.add(exId)
      }
    }

    return rows.map((row) => {
      const stat =
        counts.get(row.id) ??
        { total: 0, multipleChoice: 0, fillBlank: 0, speaking: 0, writing: 0 }
      return {
        id: row.id,
        course_id: row.course_id,
        title: row.title,
        description: row.description,
        time_limit_minutes: row.time_limit_minutes,
        due_date: row.due_date,
        audio_url: row.audio_url,
        reading_passage: row.reading_passage,
        sections: this.mapSections(row.sections),
        max_score: 10,
        status: row.status,
        question_count: stat.total,
        multiple_choice_count: stat.multipleChoice,
        fill_blank_count: stat.fillBlank,
        speaking_count: stat.speaking,
        writing_count: stat.writing,
        ...(studentId ? { completed: completedExerciseIds.has(row.id) } : {}),
        created_at: row.created_at,
        updated_at: row.updated_at,
      }
    })
  }

  async findById(exerciseId: string): Promise<CourseExerciseAdminDetail | null> {
    const client = this.getClient()
    const { data: exercise, error } = await client
      .from('exercises')
      .select('id, course_id, lesson_id, teacher_id, title, description, time_limit_minutes, due_date, audio_url, reading_passage, sections, max_score, status, created_at, updated_at')
      .eq('id', exerciseId)
      .is('lesson_id', null)
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể tải chi tiết bài tập: ${error.message}`, { cause: error })
    }
    if (!exercise) return null

    const typedExercise = exercise as ExerciseRow
    const { data: links, error: linksError } = await client
      .from('exercise_questions')
      .select('sort_order, points, questions (id, question_type, content, correct_answer, points)')
      .eq('exercise_id', typedExercise.id)
      .order('sort_order', { ascending: true })

    if (linksError) {
      throw new Error(`Không thể tải câu hỏi bài tập: ${linksError.message}`, { cause: linksError })
    }

    const questions: ExerciseQuestionAdminView[] = []
    for (const link of links ?? []) {
      const typedLink = link as {
        sort_order: number
        points: number | string
        questions?: RawQuestionRow | RawQuestionRow[] | null
      }
      const rawQ = Array.isArray(typedLink.questions)
        ? typedLink.questions[0]
        : typedLink.questions
      if (!rawQ) continue
      const mapped = this.mapQuestionRow(
        { ...rawQ, points: typedLink.points ?? rawQ.points },
        typedLink.sort_order
      )
      if (mapped) questions.push(mapped)
    }

    const multipleChoiceCount = questions.filter((q) => q.question_type === 'multiple_choice').length
    const fillBlankCount = questions.filter((q) => q.question_type === 'fill_blank').length
    const speakingCount = questions.filter((q) => q.question_type === 'speaking').length
    const writingCount = questions.filter((q) => q.question_type === 'writing').length

    return {
      id: typedExercise.id,
      course_id: typedExercise.course_id,
      title: typedExercise.title,
      description: typedExercise.description,
      time_limit_minutes: typedExercise.time_limit_minutes,
      due_date: typedExercise.due_date,
      audio_url: typedExercise.audio_url,
      reading_passage: typedExercise.reading_passage,
      sections: this.mapSections(typedExercise.sections),
      max_score: 10,
      status: typedExercise.status,
      question_count: questions.length,
      multiple_choice_count: multipleChoiceCount,
      fill_blank_count: fillBlankCount,
      speaking_count: speakingCount,
      writing_count: writingCount,
      created_at: typedExercise.created_at,
      updated_at: typedExercise.updated_at,
      questions,
    }
  }

  async createForCourse(
    courseId: string,
    ownerId: string,
    input: SaveCourseExerciseInput
  ): Promise<CourseExerciseAdminDetail> {
    const client = this.getClient()
    const totalPoints =
      input.max_score ?? input.questions.reduce((sum, q) => sum + (q.points ?? 1), 0)

    const { data: exercise, error } = await client
      .from('exercises')
      .insert({
        teacher_id: ownerId,
        course_id: courseId,
        lesson_id: null,
        title: input.title,
        description: input.description ?? null,
        time_limit_minutes: input.time_limit_minutes ?? null,
        due_date: input.due_date ?? null,
        audio_url: input.audio_url ?? null,
        reading_passage: input.reading_passage ?? null,
        ...(input.sections && input.sections.length > 0
          ? { sections: input.sections }
          : { sections: null }),
        max_score: totalPoints,
        status: input.status ?? 'published',
      })
      .select('id')
      .single()

    if (error || !exercise) {
      throw new Error(`Không thể tạo bài tập: ${error?.message || 'no row'}`)
    }

    try {
      await this.insertExerciseQuestions(exercise.id as string, input.questions)
    } catch (insertError) {
      await this.deleteExercise(exercise.id as string).catch(() => {})
      throw insertError
    }

    const created = await this.findById(exercise.id as string)
    if (!created) {
      throw new Error('Không thể đọc lại bài tập vừa tạo.')
    }
    return created
  }

  async updateExercise(
    exerciseId: string,
    input: SaveCourseExerciseInput
  ): Promise<CourseExerciseAdminDetail | null> {
    const client = this.getClient()
    const totalPoints =
      input.max_score ?? input.questions.reduce((sum, q) => sum + (q.points ?? 1), 0)

    const { data: updatedRow, error } = await client
      .from('exercises')
      .update({
        title: input.title,
        description: input.description ?? null,
        time_limit_minutes: input.time_limit_minutes ?? null,
        due_date: input.due_date ?? null,
        audio_url: input.audio_url ?? null,
        reading_passage: input.reading_passage ?? null,
        ...(input.sections && input.sections.length > 0
          ? { sections: input.sections }
          : { sections: null }),
        max_score: totalPoints,
        status: input.status ?? 'published',
        updated_at: new Date().toISOString(),
      })
      .eq('id', exerciseId)
      .is('lesson_id', null)
      .select('id')
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể cập nhật bài tập: ${error.message}`, { cause: error })
    }
    if (!updatedRow) return null

    await this.removeLinkedQuestions(exerciseId)
    await this.insertExerciseQuestions(exerciseId, input.questions)

    return this.findById(exerciseId)
  }

  async deleteExercise(exerciseId: string): Promise<boolean> {
    const client = this.getClient()
    const { data: existing } = await client
      .from('exercises')
      .select('id')
      .eq('id', exerciseId)
      .is('lesson_id', null)
      .maybeSingle()

    if (!existing) return false

    const { data: attempts } = await client
      .from('exercise_attempts')
      .select('id')
      .eq('exercise_id', exerciseId)
    const attemptIds = (attempts ?? [])
      .map((item) => (item as { id?: string }).id)
      .filter((id): id is string => Boolean(id))

    if (attemptIds.length > 0) {
      await client.from('student_answers').delete().in('attempt_id', attemptIds)
      await client.from('exercise_attempts').delete().in('id', attemptIds)
    }

    await this.removeLinkedQuestions(exerciseId)

    const { data: deleted, error } = await client
      .from('exercises')
      .delete()
      .eq('id', exerciseId)
      .is('lesson_id', null)
      .select('id')

    if (error) {
      throw new Error(`Không thể xóa bài tập: ${error.message}`, { cause: error })
    }

    return Array.isArray(deleted) && deleted.length > 0
  }

  async saveStudentAttempt(
    exerciseId: string,
    studentId: string,
    scorePercent: number,
    results: SubmitCourseExerciseQuestionResult[],
    submittedAnswers: Map<string, Record<string, unknown>>
  ): Promise<boolean> {
    const client = this.getClient()
    const { data: profile } = await client
      .from('profiles')
      .select('id')
      .eq('id', studentId)
      .maybeSingle()

    if (!profile) return false

    const hasPendingReview = results.some((r) => r.pending_review)
    const nowIso = new Date().toISOString()

    const { data: attempt, error: attemptError } = await client
      .from('exercise_attempts')
      .insert({
        exercise_id: exerciseId,
        student_id: studentId,
        submitted_at: nowIso,
        score: scorePercent,
        status: hasPendingReview ? 'submitted' : 'graded',
      })
      .select('id')
      .single()

    if (attemptError || !attempt) {
      throw new Error(`Không thể lưu kết quả bài tập: ${attemptError?.message || 'no row'}`)
    }

    for (const res of results) {
      const rawAnswer = submittedAnswers.get(res.question_id) ?? {}
      await client.from('student_answers').upsert(
        {
          attempt_id: attempt.id,
          question_id: res.question_id,
          answer: rawAnswer,
          is_correct: res.pending_review ? null : res.is_correct,
          score: res.pending_review ? null : res.earned_points,
        },
        { onConflict: 'attempt_id,question_id' }
      )

      if (res.question_type === 'speaking' && res.pending_review) {
        const fileUrl = typeof rawAnswer.audio_url === 'string' ? rawAnswer.audio_url : null
        await client.from('submissions').insert({
          attempt_id: attempt.id,
          question_id: res.question_id,
          text_content: null,
          file_url: fileUrl,
          word_count: null,
          status: 'pending_review',
          submitted_at: nowIso,
        })
      }

      if (res.question_type === 'writing') {
        const textContent = typeof rawAnswer.text_content === 'string' ? rawAnswer.text_content : null
        const wordCount = textContent ? textContent.trim().split(/\s+/).filter(Boolean).length : 0
        await client.from('submissions').insert({
          attempt_id: attempt.id,
          question_id: res.question_id,
          text_content: textContent,
          file_url: null,
          word_count: wordCount,
          status: 'pending_review',
          submitted_at: nowIso,
        })
      }
    }

    return true
  }

  /**
   * Lịch sử nộp bài của học viên trong 1 khóa học: lượt nộp MỚI NHẤT cho từng bài tập
   * (kèm bài nộp Writing/Speaking và nhận xét của giáo viên nếu đã chấm).
   */
  async listStudentAttemptHistory(
    courseId: string,
    studentId: string
  ): Promise<StudentAttemptHistoryRow[]> {
    const client = this.getClient()

    const { data: exercises, error: exerciseError } = await client
      .from('exercises')
      .select('id, due_date')
      .eq('course_id', courseId)
      .is('lesson_id', null)
    if (exerciseError) {
      throw new Error(`Không thể tải bài tập của khóa học: ${exerciseError.message}`, {
        cause: exerciseError,
      })
    }
    const exerciseRows = (exercises ?? []) as Array<Record<string, unknown>>
    if (exerciseRows.length === 0) return []

    const dueDateByExercise = new Map<string, string | null>()
    const exerciseIds: string[] = []
    for (const row of exerciseRows) {
      const id = String(row.id)
      exerciseIds.push(id)
      dueDateByExercise.set(id, typeof row.due_date === 'string' ? row.due_date : null)
    }

    const { data: attempts, error: attemptError } = await client
      .from('exercise_attempts')
      .select('id, exercise_id, started_at, submitted_at, score, status')
      .eq('student_id', studentId)
      .in('exercise_id', exerciseIds)
      .order('submitted_at', { ascending: false, nullsFirst: false })
      .order('started_at', { ascending: false })
    if (attemptError) {
      throw new Error(`Không thể tải lịch sử nộp bài: ${attemptError.message}`, {
        cause: attemptError,
      })
    }

    // Mỗi bài tập chỉ giữ lượt nộp mới nhất (danh sách đã sắp xếp mới nhất trước)
    const latestByExercise = new Map<string, Record<string, unknown>>()
    for (const row of attempts ?? []) {
      const attempt = row as Record<string, unknown>
      const exerciseId = String(attempt.exercise_id)
      if (!latestByExercise.has(exerciseId)) {
        latestByExercise.set(exerciseId, attempt)
      }
    }
    if (latestByExercise.size === 0) return []

    const attemptIds = [...latestByExercise.values()].map((a) => String(a.id))

    const { data: subs, error: subError } = await client
      .from('submissions')
      .select('id, attempt_id, question_id, text_content, file_url, word_count, status, submitted_at')
      .in('attempt_id', attemptIds)
      .order('updated_at', { ascending: false })
    if (subError) {
      throw new Error(`Không thể tải bài nộp Writing/Speaking: ${subError.message}`, {
        cause: subError,
      })
    }
    const subRows = (subs ?? []) as Array<Record<string, unknown>>

    const questionIds = [...new Set(subRows.map((s) => String(s.question_id)).filter(Boolean))]
    const questionTypeById = new Map<string, string>()
    if (questionIds.length > 0) {
      const { data: questions } = await client
        .from('questions')
        .select('id, question_type')
        .in('id', questionIds)
      for (const q of questions ?? []) {
        const row = q as Record<string, unknown>
        questionTypeById.set(String(row.id), String(row.question_type ?? ''))
      }
    }

    const submissionIds = subRows.map((s) => String(s.id))
    const reviewBySubmission = new Map<string, { score: number; feedback: string }>()
    if (submissionIds.length > 0) {
      const { data: reviews } = await client
        .from('teacher_reviews')
        .select('submission_id, score, feedback, updated_at')
        .in('submission_id', submissionIds)
        .order('updated_at', { ascending: false })
      for (const r of reviews ?? []) {
        const row = r as Record<string, unknown>
        const submissionId = String(row.submission_id)
        if (reviewBySubmission.has(submissionId)) continue
        reviewBySubmission.set(submissionId, {
          score: Number(row.score ?? 0),
          feedback: typeof row.feedback === 'string' ? row.feedback : '',
        })
      }
    }

    const submissionsByAttempt = new Map<string, StudentManualSubmissionView[]>()
    for (const s of subRows) {
      const attemptId = String(s.attempt_id)
      const questionType = questionTypeById.get(String(s.question_id)) ?? ''
      if (questionType !== 'writing' && questionType !== 'speaking') continue
      const submissionId = String(s.id)
      const list = submissionsByAttempt.get(attemptId) ?? []
      list.push({
        submission_id: submissionId,
        question_id: String(s.question_id),
        question_type: questionType,
        text_content: typeof s.text_content === 'string' ? s.text_content : null,
        file_url: typeof s.file_url === 'string' ? s.file_url : null,
        word_count: s.word_count === null || s.word_count === undefined ? null : Number(s.word_count),
        status: String(s.status ?? 'pending_review'),
        review: reviewBySubmission.get(submissionId) ?? null,
      })
      submissionsByAttempt.set(attemptId, list)
    }

    return [...latestByExercise.entries()].map(([exerciseId, attempt]) => ({
      exercise_id: exerciseId,
      attempt_id: String(attempt.id),
      submitted_at: typeof attempt.submitted_at === 'string' ? attempt.submitted_at : '',
      attempt_status: String(attempt.status ?? 'submitted'),
      auto_score: attempt.score === null || attempt.score === undefined ? null : Number(attempt.score),
      due_date: dueDateByExercise.get(exerciseId) ?? null,
      manual_submissions: submissionsByAttempt.get(String(attempt.id)) ?? [],
    }))
  }

  async getReadingHighlights(
    exerciseId: string,
    studentId: string
  ): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.getClient()
      .from('exercise_reading_highlights')
      .select('highlights')
      .eq('exercise_id', exerciseId)
      .eq('student_id', studentId)
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể tải highlight: ${error.message}`, { cause: error })
    }
    const highlights = data?.highlights
    return Array.isArray(highlights) ? (highlights as Record<string, unknown>[]) : []
  }

  async saveReadingHighlights(
    exerciseId: string,
    studentId: string,
    highlights: Record<string, unknown>[]
  ): Promise<void> {
    const { error } = await this.getClient()
      .from('exercise_reading_highlights')
      .upsert(
        {
          exercise_id: exerciseId,
          student_id: studentId,
          highlights,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'student_id,exercise_id' }
      )

    if (error) {
      throw new Error(`Không thể lưu highlight: ${error.message}`, { cause: error })
    }
  }
}

export const exercisesRepository = new ExercisesRepository()
