import { env } from '../../config/env.js'
import { createResendClient, hasResendConfiguration, isResendConfigured } from '../../config/resend.js'
import { notificationsService } from '../notifications/notifications.service.js'
import { GradingRequestError } from './grading.errors.js'
import { GradingRepository, gradingRepository } from './grading.repository.js'
import type {
  ExerciseGradingOverview,
  GradingQueueItem,
  GradingTeacherUser,
  RemindStudentsResult,
  ReviewSubmissionInput,
  ReviewSubmissionResult,
  StudentExerciseStatus,
  StudentOverviewRow,
  StudentSubmissionDetail,
} from './grading.types.js'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function studentExerciseLink(course: string, exerciseId: string) {
  if (!course) return null
  return `/student/courses/${encodeURIComponent(course)}/exercises?exerciseId=${encodeURIComponent(exerciseId)}`
}

export type EmailSender = (payload: {
  to: string
  subject: string
  text: string
}) => Promise<boolean>

async function defaultEmailSender(payload: {
  to: string
  subject: string
  text: string
}): Promise<boolean> {
  if (!isResendConfigured(payload.to) || !env.emailFrom || !payload.to) {
    return false
  }
  try {
    await createResendClient(payload.to).emails.send({
      from: env.emailFrom,
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
    })
    return true
  } catch (err) {
    console.warn('[Grading] Failed to send email notification:', err)
    return false
  }
}

export type NotificationCreator = (payload: {
  user_id: string
  type: string
  title: string
  body?: string | null
  link?: string | null
}) => Promise<boolean>

const defaultNotificationCreator: NotificationCreator = async (payload) => {
  const created = await notificationsService.createNotification(payload)
  return created !== null
}

export function deriveStudentStatus(
  attempt: { status: string; submitted_at: string | null } | null,
  submissions: Array<{ status: string }>,
  dueDate?: string | null
): StudentExerciseStatus {
  if (!attempt || (!attempt.submitted_at && submissions.every((s) => s.status === 'draft'))) {
    return 'not_submitted'
  }
  if (submissions.some((s) => s.status === 'revision_requested')) {
    return 'revision_requested'
  }
  // Nộp trễ: bài nộp sau hạn nộp của bài tập (nếu có thiết lập hạn nộp).
  if (
    dueDate &&
    attempt.submitted_at &&
    new Date(attempt.submitted_at).getTime() > new Date(dueDate).getTime()
  ) {
    return 'late'
  }
  if (submissions.some((s) => s.status === 'pending_review')) {
    return 'pending_review'
  }
  if (
    attempt.status === 'graded' ||
    (submissions.length > 0 && submissions.every((s) => s.status === 'graded'))
  ) {
    return 'graded'
  }
  return 'submitted'
}

export class GradingService {
  constructor(
    private readonly repo: GradingRepository = gradingRepository,
    private readonly sendEmail: EmailSender = defaultEmailSender,
    private readonly sendNotification: NotificationCreator = defaultNotificationCreator
  ) {}

  /** Giảng viên chỉ được thao tác trên khóa mình được phân công; admin không bị giới hạn */
  private async assertAssignedToCourse(user: GradingTeacherUser, courseId: string): Promise<void> {
    if (user.role !== 'TEACHER') return
    const assigned = await this.repo.listAssignedCourseIds(user.id)
    if (!assigned.has(courseId)) {
      throw new GradingRequestError('Bạn chưa được phân công phụ trách khóa học này.', 403)
    }
  }

  async getExerciseOverview(
    courseId: string,
    exerciseId: string,
    user: GradingTeacherUser
  ): Promise<ExerciseGradingOverview> {
    if (user.role !== 'ADMIN' && user.role !== 'TEACHER') {
      throw new GradingRequestError('Bạn không có quyền truy cập trang chấm bài.', 403)
    }
    if (!UUID_PATTERN.test(courseId) || !UUID_PATTERN.test(exerciseId)) {
      throw new GradingRequestError('Mã khóa học hoặc bài tập không hợp lệ.', 400)
    }

    const exercise = await this.repo.findExerciseMeta(exerciseId)
    if (!exercise || exercise.course_id !== courseId) {
      throw new GradingRequestError('Không tìm thấy bài tập trong khóa học này.', 404)
    }
    await this.assertAssignedToCourse(user, courseId)

    const [enrolledStudents, attempts] = await Promise.all([
      this.repo.listEnrolledStudents(courseId),
      this.repo.listAttemptsForExercise(exerciseId),
    ])

    // Latest attempt per student (attempts are already sorted newest-first)
    const latestAttemptByStudent = new Map<string, (typeof attempts)[number]>()
    for (const attempt of attempts) {
      if (!latestAttemptByStudent.has(attempt.student_id)) {
        latestAttemptByStudent.set(attempt.student_id, attempt)
      }
    }

    const latestAttemptIds = [...latestAttemptByStudent.values()].map((a) => a.id)
    const submissionsByAttempt = await this.repo.listSubmissionsByAttemptIds(latestAttemptIds)

    const students: StudentOverviewRow[] = enrolledStudents.map((student) => {
      const attempt = latestAttemptByStudent.get(student.student_id) ?? null
      const submissions = attempt ? (submissionsByAttempt.get(attempt.id) ?? []) : []
      const status = deriveStudentStatus(attempt, submissions, exercise.due_date)

      // Ưu tiên điểm giáo viên đã chấm (teacher_reviews) thay vì điểm tự động,
      // vì bài Writing/Speaking chưa được chấm thì attempt.score vẫn là 0
      const reviewed = submissions.filter((s) => s.review !== null)
      const latestReview = reviewed.reduce<(typeof reviewed)[number]['review'] | null>(
        (acc, s) => {
          if (!s.review) return acc
          if (!acc || s.review.updated_at > acc.updated_at) return s.review
          return acc
        },
        null
      )
      const displayScore = latestReview?.score ?? attempt?.score ?? null

      return {
        student_id: student.student_id,
        full_name: student.full_name,
        email: student.email,
        status,
        attempt_id: attempt?.id ?? null,
        attempt_score: displayScore,
        submitted_at: attempt?.submitted_at ?? null,
        submissions,
      }
    })

    const totalStudents = students.length
    const notSubmittedCount = students.filter((s) => s.status === 'not_submitted').length
    const submittedCount = totalStudents - notSubmittedCount
    const pendingReviewCount = students.filter((s) => s.status === 'pending_review').length
    const gradedCount = students.filter((s) => s.status === 'graded').length
    const lateCount = students.filter((s) => s.status === 'late').length
    const revisionRequestedCount = students.filter((s) => s.status === 'revision_requested').length

    const scoredStudents = students.filter(
      (s) => s.attempt_score !== null && Number.isFinite(s.attempt_score)
    )
    const averageScore =
      scoredStudents.length > 0
        ? Math.round(
            (scoredStudents.reduce((acc, s) => acc + (s.attempt_score ?? 0), 0) /
              scoredStudents.length) *
              100
          ) / 100
        : null

    return {
      exercise,
      stats: {
        total_students: totalStudents,
        submitted_count: submittedCount,
        not_submitted_count: notSubmittedCount,
        submitted_rate:
          totalStudents > 0 ? Math.round((submittedCount / totalStudents) * 100) : 0,
        not_submitted_rate:
          totalStudents > 0 ? Math.round((notSubmittedCount / totalStudents) * 100) : 0,
        pending_review_count: pendingReviewCount,
        graded_count: gradedCount,
        late_count: lateCount,
        revision_requested_count: revisionRequestedCount,
        average_score: averageScore,
        completion_rate:
          totalStudents > 0 ? Math.round((gradedCount / totalStudents) * 100) : 0,
      },
      students,
    }
  }

  /**
   * Hàng chờ chấm tổng hợp: bài nộp mới nhất của từng học viên cho từng bài tập
   * trong MỌI khóa học (kèm trạng thái chấm), sắp xếp ai nộp lâu nhất lên đầu.
   */
  async getGradingQueue(user: GradingTeacherUser): Promise<GradingQueueItem[]> {
    if (user.role !== 'ADMIN' && user.role !== 'TEACHER') {
      throw new GradingRequestError('Bạn không có quyền truy cập trang chấm bài.', 403)
    }

    // Giảng viên chỉ thấy bài của các khóa mình được phân công; admin thấy tất cả
    const assignedCourseIds =
      user.role === 'TEACHER' ? await this.repo.listAssignedCourseIds(user.id) : null
    const allExercises = await this.repo.listExercisesWithCourse(assignedCourseIds ? [...assignedCourseIds] : undefined)
    const exercises = assignedCourseIds
      ? allExercises.filter((e) => assignedCourseIds.has(e.course_id))
      : allExercises
    if (exercises.length === 0) return []

    const metaByExercise = new Map(exercises.map((e) => [e.id, e]))
    const attempts = await this.repo.listAttemptsForExercises(exercises.map((e) => e.id))

    // Lượt nộp mới nhất cho mỗi (bài tập, học viên) — danh sách đã sắp mới nhất trước
    const latestByKey = new Map<string, (typeof attempts)[number]>()
    for (const attempt of attempts) {
      const key = `${attempt.exercise_id ?? ''}:${attempt.student_id}`
      if (!latestByKey.has(key)) {
        latestByKey.set(key, attempt)
      }
    }
    if (latestByKey.size === 0) return []

    const attemptIds = [...latestByKey.values()].map((a) => a.id)
    const submissionsByAttempt = await this.repo.listSubmissionsByAttemptIds(attemptIds)

    const studentIds = [...new Set([...latestByKey.values()].map((a) => a.student_id))]
    const profiles = await this.repo.findProfilesByIds(studentIds)
    const profileById = new Map(profiles.map((p) => [p.student_id, p]))

    const items: GradingQueueItem[] = []
    for (const [key, attempt] of latestByKey.entries()) {
      const meta = metaByExercise.get(attempt.exercise_id ?? '')
      if (!meta) continue
      const submissions = submissionsByAttempt.get(attempt.id) ?? []
      const status = deriveStudentStatus(attempt, submissions, meta.due_date)
      if (status === 'not_submitted') continue

      const profile = profileById.get(attempt.student_id)
      const reviewed = submissions.filter((s) => s.review !== null)
      const latestReview = reviewed.reduce<(typeof reviewed)[number]['review'] | null>(
        (acc, s) => {
          if (!s.review) return acc
          if (!acc || s.review.updated_at > acc.updated_at) return s.review
          return acc
        },
        null
      )

      items.push({
        course_id: meta.course_id,
        course_title: meta.course_title,
        exercise_id: meta.id,
        exercise_title: meta.title,
        due_date: meta.due_date,
        student_id: attempt.student_id,
        full_name: profile?.full_name ?? '',
        email: profile?.email ?? '',
        status,
        attempt_id: attempt.id,
        attempt_score: latestReview?.score ?? attempt.score ?? null,
        submitted_at: attempt.submitted_at,
        submissions,
      })
    }

    // Ai nộp lâu nhất (chưa được chấm) đứng đầu hàng chờ
    items.sort((a, b) => {
      const ta = a.submitted_at ? new Date(a.submitted_at).getTime() : 0
      const tb = b.submitted_at ? new Date(b.submitted_at).getTime() : 0
      return ta - tb
    })
    return items
  }

  async reviewSubmission(
    submissionId: string,
    user: GradingTeacherUser,
    input: ReviewSubmissionInput
  ): Promise<ReviewSubmissionResult> {
    if (user.role !== 'ADMIN' && user.role !== 'TEACHER') {
      throw new GradingRequestError('Bạn không có quyền chấm bài.', 403)
    }
    if (!UUID_PATTERN.test(submissionId)) {
      throw new GradingRequestError('Mã bài nộp không hợp lệ.', 400)
    }
    const score = Number(input.score)
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      throw new GradingRequestError('Điểm số phải nằm trong khoảng từ 0 đến 100.', 400)
    }
    const feedback = typeof input.feedback === 'string' ? input.feedback.trim() : ''
    const action = input.action === 'request_revision' ? 'request_revision' : 'grade'
    const nextStatus = action === 'request_revision' ? 'revision_requested' : 'graded'

    const target = await this.repo.findSubmissionWithStudent(submissionId)
    if (!target) {
      throw new GradingRequestError('Không tìm thấy bài nộp.', 404)
    }
    if (user.role === 'TEACHER') {
      const exercise = await this.repo.findExerciseMeta(target.exercise_id)
      if (!exercise) {
        throw new GradingRequestError('Không tìm thấy bài tập của bài nộp này.', 404)
      }
      await this.assertAssignedToCourse(user, exercise.course_id)
    }

    const { attemptStatus } = await this.repo.saveReview(
      target.id,
      target.attempt_id,
      user.id,
      score,
      feedback,
      nextStatus
    )

    const subject =
      action === 'request_revision'
        ? `[Your English Voice] Yêu cầu chỉnh sửa bài tập: ${target.exercise_title}`
        : `[Your English Voice] Bài tập đã được chấm điểm: ${target.exercise_title}`
    const text = [
      `Xin chào ${target.student_name},`,
      '',
      action === 'request_revision'
        ? `Giảng viên đã xem bài làm "${target.exercise_title}" và yêu cầu bạn chỉnh sửa, nộp lại.`
        : `Giảng viên đã chấm xong bài làm "${target.exercise_title}". Điểm của bạn: ${score}.`,
      feedback ? `\nNhận xét từ giảng viên:\n${feedback}` : '',
      '',
      'Trân trọng,\nYour English Voice',
    ]
      .filter(Boolean)
      .join('\n')

    const emailSent = await this.sendEmail({
      to: target.student_email,
      subject,
      text,
    })

    // Thông báo trong ứng dụng (chuông thông báo sau màn hình đăng nhập của học viên).
    const notificationLink = studentExerciseLink(target.course_slug || target.course_id, target.exercise_id)
    const notificationCreated = await this.sendNotification({
      user_id: target.student_id,
      type: action === 'request_revision' ? 'revision_requested' : 'grading_completed',
      title:
        action === 'request_revision'
          ? `Yêu cầu chỉnh sửa bài tập: ${target.exercise_title}`
          : `Bài tập đã được chấm điểm: ${target.exercise_title}`,
      body:
        action === 'request_revision'
          ? feedback.trim() ||
            'Giảng viên yêu cầu bạn chỉnh sửa và nộp lại bài làm.'
          : `Điểm của bạn: ${score}${feedback.trim() ? `. Nhận xét: ${feedback.trim()}` : ''}`,
      link: notificationLink,
    })

    return {
      submission_id: target.id,
      status: nextStatus,
      score,
      feedback,
      attempt_status: attemptStatus,
      email_sent: emailSent,
      notification_created: notificationCreated,
    }
  }

  async remindStudents(
    exerciseId: string,
    user: GradingTeacherUser,
    studentIds: string[],
    customMessage?: string
  ): Promise<RemindStudentsResult> {
    if (user.role !== 'ADMIN' && user.role !== 'TEACHER') {
      throw new GradingRequestError('Bạn không có quyền gửi nhắc nhở.', 403)
    }
    if (!UUID_PATTERN.test(exerciseId)) {
      throw new GradingRequestError('Mã bài tập không hợp lệ.', 400)
    }
    const exercise = await this.repo.findExerciseMeta(exerciseId)
    if (!exercise) {
      throw new GradingRequestError('Không tìm thấy bài tập.', 404)
    }
    await this.assertAssignedToCourse(user, exercise.course_id)
    const enrolled = user.role === 'TEACHER'
      ? new Set((await this.repo.listEnrolledStudents(exercise.course_id)).map(row => row.student_id))
      : null
    const validIds = studentIds.filter(id => UUID_PATTERN.test(id) && (!enrolled || enrolled.has(id)))
    if (validIds.length === 0) {
      throw new GradingRequestError('Vui lòng chọn ít nhất 1 học viên để gửi nhắc nhở.', 400)
    }

    const profiles = await this.repo.findProfilesByIds(validIds)
    const emailConfigured = Boolean(env.emailFrom && hasResendConfiguration())
    let sentCount = 0
    let skippedCount = 0

    const notificationLink = studentExerciseLink(exercise.course_slug || exercise.course_id, exerciseId)
    for (const p of profiles) {
      // Luôn tạo thông báo trong ứng dụng, kể cả khi chưa cấu hình email.
      await this.sendNotification({
        user_id: p.student_id,
        type: 'exercise_reminder',
        title: `Nhắc nhở hoàn thành bài tập: ${exercise.title}`,
        body:
          customMessage?.trim() ||
          'Bạn chưa hoàn thành bài tập này. Vui lòng đăng nhập và nộp bài sớm nhé!',
        link: notificationLink,
      })

      if (!p.email) {
        skippedCount += 1
        continue
      }
      const sent = await this.sendEmail({
        to: p.email,
        subject: `[Your English Voice] Nhắc nhở hoàn thành bài tập: ${exercise.title}`,
        text: [
          `Xin chào ${p.full_name},`,
          '',
          customMessage?.trim() ||
            `Bạn chưa hoàn thành bài tập "${exercise.title}". Vui lòng đăng nhập và nộp bài sớm nhé!`,
          '',
          'Trân trọng,\nYour English Voice',
        ].join('\n'),
      })
      if (sent) sentCount += 1
      else skippedCount += 1
    }

    return {
      sent_count: sentCount,
      skipped_count: skippedCount,
      email_configured: emailConfigured,
    }
  }
}

export const gradingService = new GradingService()
