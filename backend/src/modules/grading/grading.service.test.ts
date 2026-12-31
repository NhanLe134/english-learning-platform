import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GradingRequestError } from './grading.errors.js'
import type { GradingRepository } from './grading.repository.js'
import { GradingService, deriveStudentStatus } from './grading.service.js'
import type { StudentSubmissionDetail } from './grading.types.js'

const COURSE_ID = '11111111-1111-4111-8111-111111111111'
const EXERCISE_ID = '22222222-2222-4222-8222-222222222222'
const TEACHER_ID = '33333333-3333-4333-8333-333333333333'
const STUDENT_1 = '44444444-4444-4444-8444-444444444444'
const STUDENT_2 = '55555555-5555-4555-8555-555555555555'
const SUB_1 = '66666666-6666-4666-8666-666666666666'

function makeSubmission(overrides: Partial<StudentSubmissionDetail> = {}): StudentSubmissionDetail {
  return {
    id: SUB_1,
    attempt_id: '77777777-7777-4777-8777-777777777777',
    question_id: '88888888-8888-4888-8888-888888888888',
    question_type: 'writing',
    question_content: 'Write about your hometown',
    text_content: 'My hometown is very peaceful.',
    file_url: null,
    word_count: 5,
    status: 'pending_review',
    submitted_at: '2026-12-19T10:00:00.000Z',
    review: null,
    ...overrides,
  }
}

describe('GradingService', () => {
  it('restricts the queue, overview, reviews and reminders to teacher assignments', async () => {
    const user = { role: 'TEACHER' as const, id: TEACHER_ID }
    const service = new GradingService({
      listAssignedCourseIds: async () => new Set<string>(),
      listExercisesWithCourse: async (ids: string[]) => {
        assert.deepEqual(ids, [])
        return []
      },
      findExerciseMeta: async () => ({ course_id: COURSE_ID }),
      findSubmissionWithStudent: async () => ({ course_id: COURSE_ID }),
    } as unknown as GradingRepository)
    assert.deepEqual(await service.getGradingQueue(user), [])
    await assert.rejects(service.getExerciseOverview(COURSE_ID, EXERCISE_ID, user), { status: 403 })
    await assert.rejects(service.reviewSubmission(SUB_1, user, { score: 8, feedback: 'OK', action: 'grade' }), { status: 403 })
    await assert.rejects(service.remindStudents(EXERCISE_ID, user, [STUDENT_1]), { status: 403 })
  })

  it('derives all 6 required student statuses accurately', () => {
    assert.equal(deriveStudentStatus(null, []), 'not_submitted')
    assert.equal(
      deriveStudentStatus({ status: 'in_progress', submitted_at: null }, [
        makeSubmission({ status: 'draft' }),
      ]),
      'not_submitted'
    )
    assert.equal(
      deriveStudentStatus({ status: 'submitted', submitted_at: '2026-12-19T10:00:00Z' }, [
        makeSubmission({ status: 'revision_requested' }),
      ]),
      'revision_requested'
    )
    // Nộp trễ: nộp sau hạn nộp (due date) của bài tập
    assert.equal(
      deriveStudentStatus(
        { status: 'submitted', submitted_at: '2026-12-19T10:00:00Z' },
        [makeSubmission({ status: 'pending_review' })],
        '2026-12-19T09:00:00Z'
      ),
      'late'
    )
    // Nộp đúng hạn thì không tính trễ
    assert.equal(
      deriveStudentStatus(
        { status: 'submitted', submitted_at: '2026-12-19T10:00:00Z' },
        [makeSubmission({ status: 'pending_review' })],
        '2026-12-19T12:00:00Z'
      ),
      'pending_review'
    )
    assert.equal(
      deriveStudentStatus({ status: 'submitted', submitted_at: '2026-12-19T10:00:00Z' }, [
        makeSubmission({ status: 'pending_review' }),
      ]),
      'pending_review'
    )
    assert.equal(
      deriveStudentStatus({ status: 'graded', submitted_at: '2026-12-19T10:00:00Z' }, [
        makeSubmission({ status: 'graded' }),
      ]),
      'graded'
    )
  })

  it('computes overview stats and keeps only the latest attempt per student', async () => {
    const fakeRepo = {
      findExerciseMeta: async () => ({
        id: EXERCISE_ID,
        course_id: COURSE_ID,
        title: 'Writing Task 1',
        max_score: 10,
        time_limit_minutes: 30,
        due_date: null,
        course_slug: 'ngu-phap-tieng-anh',
      }),
      listEnrolledStudents: async () => [
        { student_id: STUDENT_1, full_name: 'Student One', email: 's1@test.com' },
        { student_id: STUDENT_2, full_name: 'Student Two', email: 's2@test.com' },
      ],
      listAttemptsForExercise: async () => [
        {
          id: 'att-new',
          student_id: STUDENT_1,
          started_at: '2026-12-19T10:00:00Z',
          submitted_at: '2026-12-19T10:20:00Z',
          score: 8,
          status: 'graded',
        },
        {
          id: 'att-old',
          student_id: STUDENT_1,
          started_at: '2026-12-18T10:00:00Z',
          submitted_at: '2026-12-18T10:20:00Z',
          score: 4,
          status: 'submitted',
        },
      ],
      listSubmissionsByAttemptIds: async (ids: string[]) => {
        assert.deepEqual(ids, ['att-new'])
        return new Map([['att-new', [makeSubmission({ status: 'graded' })]]])
      },
      listAssignedCourseIds: async () => new Set([COURSE_ID]),
    } as unknown as GradingRepository

    const service = new GradingService(fakeRepo, async () => false)
    const overview = await service.getExerciseOverview(COURSE_ID, EXERCISE_ID, {
      id: TEACHER_ID,
      role: 'TEACHER',
    })

    assert.equal(overview.stats.total_students, 2)
    assert.equal(overview.stats.submitted_count, 1)
    assert.equal(overview.stats.not_submitted_count, 1)
    assert.equal(overview.stats.submitted_rate, 50)
    assert.equal(overview.stats.graded_count, 1)
    assert.equal(overview.stats.average_score, 8)
    assert.equal(overview.stats.completion_rate, 50)
  })

  it('saves review, requests revision, sends email, and rejects STUDENT access', async () => {
    let savedStatus = ''
    let emailedTo = ''
    const notifications: Array<[string, string | null | undefined]> = []
    const fakeRepo = {
      findSubmissionWithStudent: async () => ({
        id: SUB_1,
        attempt_id: 'att-1',
        student_id: STUDENT_1,
        student_email: 's1@test.com',
        student_name: 'Student One',
        course_id: COURSE_ID,
        exercise_id: EXERCISE_ID,
        exercise_title: 'Writing Task 1',
        course_slug: 'ngu-phap-tieng-anh',
      }),
      listEnrolledStudents: async () => [{ student_id: STUDENT_1 }],
      findProfilesByIds: async () => [{ student_id: STUDENT_1, email: null }],
      saveReview: async (
        _subId: string,
        _attId: string,
        _teacherId: string,
        _score: number,
        _feedback: string,
        status: string
      ) => {
        savedStatus = status
        return { attemptStatus: status === 'graded' ? 'graded' : 'submitted' }
      },
      findExerciseMeta: async () => ({
        id: EXERCISE_ID,
        course_id: COURSE_ID,
        title: 'Writing Task 1',
        max_score: 10,
        time_limit_minutes: 30,
        due_date: null,
        course_slug: 'ngu-phap-tieng-anh',
      }),
      listAssignedCourseIds: async () => new Set([COURSE_ID]),
    } as unknown as GradingRepository

    const service = new GradingService(
      fakeRepo,
      async (payload) => {
        emailedTo = payload.to
        return true
      },
      async payload => {
        notifications.push([payload.type, payload.link])
        return true
      }
    )

    await assert.rejects(
      () =>
        service.reviewSubmission(
          SUB_1,
          { id: STUDENT_1, role: 'STUDENT' },
          { score: 8, feedback: 'Good', action: 'grade' }
        ),
      (err: unknown) => err instanceof GradingRequestError && err.status === 403
    )

    const result = await service.reviewSubmission(
      SUB_1,
      { id: TEACHER_ID, role: 'TEACHER' },
      { score: 6, feedback: 'Please expand paragraph 2.', action: 'request_revision' }
    )

    assert.equal(savedStatus, 'revision_requested')
    assert.equal(result.status, 'revision_requested')
    assert.equal(result.email_sent, true)
    assert.equal(emailedTo, 's1@test.com')
    const teacher = { id: TEACHER_ID, role: 'TEACHER' as const }
    await service.reviewSubmission(SUB_1, teacher, { score: 8, feedback: 'Good', action: 'grade' })
    await service.remindStudents(EXERCISE_ID, teacher, [STUDENT_1])
    const link = `/student/courses/ngu-phap-tieng-anh/exercises?exerciseId=${EXERCISE_ID}`
    assert.deepEqual(notifications, [
      ['revision_requested', link],
      ['grading_completed', link],
      ['exercise_reminder', link],
    ])
  })

  it('blocks a teacher from courses they are not assigned to', async () => {
    let saved = false
    const fakeRepo = {
      findExerciseMeta: async () => ({
        id: EXERCISE_ID,
        course_id: COURSE_ID,
        title: 'Writing Task 1',
        max_score: 10,
        time_limit_minutes: 30,
        due_date: null,
        course_slug: 'ngu-phap-tieng-anh',
      }),
      findSubmissionWithStudent: async () => ({
        id: SUB_1,
        attempt_id: 'att-1',
        student_id: STUDENT_1,
        student_email: 's1@test.com',
        student_name: 'Student One',
        exercise_id: EXERCISE_ID,
        exercise_title: 'Writing Task 1',
        course_slug: 'ngu-phap-tieng-anh',
      }),
      saveReview: async () => {
        saved = true
        return { attemptStatus: 'graded' }
      },
      listExercisesWithCourse: async () => [
        { id: EXERCISE_ID, title: 'Writing Task 1', course_id: COURSE_ID, due_date: null, course_title: 'Ngữ pháp' },
      ],
      listAssignedCourseIds: async () => new Set<string>(),
    } as unknown as GradingRepository

    const service = new GradingService(fakeRepo, async () => false, async () => true)
    const teacher = { id: TEACHER_ID, role: 'TEACHER' as const }
    const isForbidden = (err: unknown) => err instanceof GradingRequestError && err.status === 403

    await assert.rejects(() => service.getExerciseOverview(COURSE_ID, EXERCISE_ID, teacher), isForbidden)
    await assert.rejects(
      () => service.reviewSubmission(SUB_1, teacher, { score: 8, feedback: '', action: 'grade' }),
      isForbidden
    )
    await assert.rejects(() => service.remindStudents(EXERCISE_ID, teacher, [STUDENT_1]), isForbidden)
    assert.deepEqual(await service.getGradingQueue(teacher), [])
    assert.equal(saved, false)
  })
})
