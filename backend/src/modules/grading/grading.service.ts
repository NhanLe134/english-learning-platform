import { Resend } from 'resend'
import { env } from '../../config/env.js'
import { GradingRequestError } from './grading.errors.js'
import { GradingRepository, gradingRepository } from './grading.repository.js'
import type {
  ExerciseGradingOverview,
  GradingTeacherUser,
  RemindStudentsResult,
  ReviewSubmissionInput,
  ReviewSubmissionResult,
  StudentExerciseStatus,
  StudentOverviewRow,
  StudentSubmissionDetail,
} from './grading.types.js'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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
  if (!env.resendApiKey || !env.emailFrom || !payload.to) {
    return false
  }
  try {
    const resend = new Resend(env.resendApiKey)
    await resend.emails.send({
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

export function deriveStudentStatus(
  attempt: { status: string; submitted_at: string | null } | null,
  submissions: StudentSubmissionDetail[]
): StudentExerciseStatus {
  if (!attempt || (!attempt.submitted_at && submissions.every((s) => s.status === 'draft'))) {
    return 'not_submitted'
  }
  if (submissions.some((s) => s.status === 'revision_requested')) {
    return 'revision_requested'
  }
  if (submissions.some((s) => s.status === 'late')) {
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
    private readonly sendEmail: EmailSender = defaultEmailSender
  ) {}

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
      const status = deriveStudentStatus(attempt, submissions)

      return {
        student_id: student.student_id,
        full_name: student.full_name,
        email: student.email,
        status,
        attempt_id: attempt?.id ?? null,
        attempt_score: attempt?.score ?? null,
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

    return {
      submission_id: target.id,
      status: nextStatus,
      score,
      feedback,
      attempt_status: attemptStatus,
      email_sent: emailSent,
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
    const validIds = studentIds.filter((id) => UUID_PATTERN.test(id))
    if (validIds.length === 0) {
      throw new GradingRequestError('Vui lòng chọn ít nhất 1 học viên để gửi nhắc nhở.', 400)
    }

    const profiles = await this.repo.findProfilesByIds(validIds)
    const emailConfigured = Boolean(env.resendApiKey && env.emailFrom)
    let sentCount = 0
    let skippedCount = 0

    for (const p of profiles) {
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
