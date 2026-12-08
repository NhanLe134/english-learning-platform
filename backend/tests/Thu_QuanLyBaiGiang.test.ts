import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { app } from '../src/app.js'
import { AuthError } from '../src/modules/auth/auth.errors.js'
import { authService } from '../src/modules/auth/auth.service.js'
import { LessonsRepository } from '../src/modules/lessons/lessons.repository.js'
import type { AuthenticatedUser, LessonItem, LessonTopic } from '../src/modules/lessons/lessons.types.js'
import type { UserProfile } from '../src/modules/users/users.types.js'

interface MockCourse {
  id: string
  slug: string
  title: string
  status: 'draft' | 'published' | 'archived'
  teacher_id: string
}

interface MockQuizQuestion {
  id: string
  content: string
  options: string[]
  correct_index: number
  sort_order: number
}

interface MockQuiz {
  id: string
  title: string
  lesson_id: string
  questions: MockQuizQuestion[]
}

const adminId = randomUUID()
const teacherId = randomUUID()
const studentId = randomUUID()
const publishedCourseId = randomUUID()
const draftCourseId = randomUUID()
const emptyCourseId = randomUUID()

const adminUser: UserProfile = {
  id: adminId,
  email: 'admin-lessons@example.test',
  full_name: 'Admin Bài Giảng',
  role: 'ADMIN',
  status: 'active',
  is_verified: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

const studentUser: UserProfile = {
  ...adminUser,
  id: studentId,
  email: 'student-lessons@example.test',
  full_name: 'Học Viên Test',
  role: 'STUDENT',
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

function readWorkspaceFile(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), 'utf8')
}

describe('Thu - Quản lý bài giảng (CRUD Admin, mock data)', () => {
  let server: Server
  let baseUrl: string

  let originalAuthenticate: typeof authService.authenticateAccessToken
  let originalFindCourseAccess: typeof LessonsRepository.prototype.findCourseAccess
  let originalFindTopicsWithLessons: typeof LessonsRepository.prototype.findTopicsWithLessons
  let originalFindLessonWithCourse: typeof LessonsRepository.prototype.findLessonWithCourse
  let originalFindLessonById: typeof LessonsRepository.prototype.findLessonById
  let originalNextLessonSortOrder: typeof LessonsRepository.prototype.nextLessonSortOrder
  let originalInsertLesson: typeof LessonsRepository.prototype.insertLesson
  let originalUpdateLesson: typeof LessonsRepository.prototype.updateLesson
  let originalDeleteLesson: typeof LessonsRepository.prototype.deleteLesson
  let originalFindExerciseByLesson: typeof LessonsRepository.prototype.findExerciseByLesson
  let originalReplaceQuizForLesson: typeof LessonsRepository.prototype.replaceQuizForLesson

  let mockCourses: MockCourse[]
  let mockLessons: LessonItem[]
  let mockQuizzes: Map<string, MockQuiz>
  let mockEnrollments: Set<string>
  let forceNextQuizInsertFail = false

  function resetMockData() {
    forceNextQuizInsertFail = false
    mockCourses = [
      {
        id: publishedCourseId,
        slug: 'ielts-mastery-admin-test',
        title: 'IELTS Mastery Foundation',
        status: 'published',
        teacher_id: teacherId,
      },
      {
        id: draftCourseId,
        slug: 'ielts-draft-course',
        title: 'Khóa học Nháp',
        status: 'draft',
        teacher_id: teacherId,
      },
      {
        id: emptyCourseId,
        slug: 'empty-course',
        title: 'Khóa học Trống',
        status: 'published',
        teacher_id: teacherId,
      },
    ]

    const lesson1Id = '10000000-0000-4000-8000-000000000001'
    const lesson2Id = '10000000-0000-4000-8000-000000000002'

    mockLessons = [
      {
        id: lesson1Id,
        course_id: publishedCourseId,
        topic_id: null,
        title: 'Bài 1: Giới thiệu phát âm IPA',
        description: 'Tổng quan 44 âm trong tiếng Anh',
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        duration_seconds: 600,
        sort_order: 1,
        status: 'published',
        materials: [],
      },
      {
        id: lesson2Id,
        course_id: publishedCourseId,
        topic_id: null,
        title: 'Bài 2: Bản nháp luyện nói',
        description: null,
        video_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view',
        duration_seconds: null,
        sort_order: 2,
        status: 'draft',
        materials: [],
      },
    ]

    mockQuizzes = new Map([
      [
        lesson1Id,
        {
          id: randomUUID(),
          lesson_id: lesson1Id,
          title: 'Quiz: Bài 1: Giới thiệu phát âm IPA',
          questions: [
            {
              id: randomUUID(),
              content: 'Bảng phiên âm quốc tế IPA có bao nhiêu âm?',
              options: ['26 âm', '44 âm', '12 âm', '50 âm'],
              correct_index: 1,
              sort_order: 1,
            },
          ],
        },
      ],
    ])

    mockEnrollments = new Set([`${publishedCourseId}:${studentId}`])
  }

  before(async () => {
    originalAuthenticate = authService.authenticateAccessToken
    originalFindCourseAccess = LessonsRepository.prototype.findCourseAccess
    originalFindTopicsWithLessons = LessonsRepository.prototype.findTopicsWithLessons
    originalFindLessonWithCourse = LessonsRepository.prototype.findLessonWithCourse
    originalFindLessonById = LessonsRepository.prototype.findLessonById
    originalNextLessonSortOrder = LessonsRepository.prototype.nextLessonSortOrder
    originalInsertLesson = LessonsRepository.prototype.insertLesson
    originalUpdateLesson = LessonsRepository.prototype.updateLesson
    originalDeleteLesson = LessonsRepository.prototype.deleteLesson
    originalFindExerciseByLesson = LessonsRepository.prototype.findExerciseByLesson
    originalReplaceQuizForLesson = LessonsRepository.prototype.replaceQuizForLesson

    resetMockData()

    authService.authenticateAccessToken = async (token) => {
      if (token === 'token-admin') return adminUser
      if (token === 'token-student') return studentUser
      throw new AuthError('Invalid or expired authentication token', 401)
    }

    LessonsRepository.prototype.findCourseAccess = async (
      courseIdentifier: string,
      user: AuthenticatedUser
    ) => {
      const course = mockCourses.find(
        (c) => c.id === courseIdentifier || c.slug === courseIdentifier
      )
      if (!course) {
        return { exists: false, allowed: false, courseId: '', courseTitle: '' }
      }
      if (user.role === 'ADMIN') {
        return { exists: true, allowed: true, courseId: course.id, courseTitle: course.title }
      }
      if (user.role === 'STUDENT') {
        return {
          exists: true,
          allowed: mockEnrollments.has(`${course.id}:${user.id}`),
          courseId: course.id,
          courseTitle: course.title,
        }
      }
      return { exists: true, allowed: false, courseId: course.id, courseTitle: course.title }
    }

    LessonsRepository.prototype.findTopicsWithLessons = async (
      courseId: string,
      publishedOnly = false
    ): Promise<LessonTopic[]> => {
      const lessons = mockLessons
        .filter((l) => l.course_id === courseId)
        .filter((l) => !publishedOnly || l.status === 'published')
        .slice()
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((l) => ({
          ...l,
          video_url: publishedOnly ? undefined : l.video_url,
        }))

      if (lessons.length === 0) return []
      return [
        {
          id: null,
          course_id: courseId,
          title: 'Không chia chủ đề',
          description: null,
          sort_order: 9999,
          lessons,
        },
      ]
    }

    LessonsRepository.prototype.findLessonWithCourse = async (
      lessonId: string,
      studentCallerId?: string
    ) => {
      const found = mockLessons.find((l) => l.id === lessonId)
      if (!found) return null
      return {
        courseId: found.course_id,
        lesson: studentCallerId ? { ...found, video_url: undefined } : { ...found },
      }
    }

    LessonsRepository.prototype.findLessonById = async (lessonId: string) => {
      const found = mockLessons.find((l) => l.id === lessonId)
      return found ? { ...found } : null
    }

    LessonsRepository.prototype.nextLessonSortOrder = async (courseId: string) => {
      const courseLessons = mockLessons.filter((l) => l.course_id === courseId && l.topic_id === null)
      const max = courseLessons.reduce((m, l) => Math.max(m, l.sort_order), 0)
      return max + 1
    }

    LessonsRepository.prototype.insertLesson = async (payload) => {
      const created: LessonItem = {
        id: randomUUID(),
        course_id: payload.course_id,
        topic_id: payload.topic_id,
        title: payload.title,
        description: payload.description,
        video_url: payload.video_url,
        duration_seconds: null,
        sort_order: payload.sort_order,
        status: payload.status,
        materials: [],
      }
      mockLessons.push(created)
      return { ...created }
    }

    LessonsRepository.prototype.updateLesson = async (lessonId, payload) => {
      const idx = mockLessons.findIndex((l) => l.id === lessonId)
      if (idx < 0) throw new Error('Unable to update lesson: no row returned')
      const current = mockLessons[idx]!
      const updated: LessonItem = { ...current, ...payload }
      mockLessons[idx] = updated
      return { ...updated }
    }

    LessonsRepository.prototype.deleteLesson = async (lessonId: string) => {
      const idx = mockLessons.findIndex((l) => l.id === lessonId)
      if (idx < 0) return false
      mockLessons.splice(idx, 1)
      mockQuizzes.delete(lessonId)
      return true
    }

    LessonsRepository.prototype.findExerciseByLesson = async (lessonId: string) => {
      const quiz = mockQuizzes.get(lessonId)
      if (!quiz) return null
      return {
        id: quiz.id,
        title: quiz.title,
        lesson_id: quiz.lesson_id,
        questions: quiz.questions.map((q) => ({ ...q })),
      }
    }

    LessonsRepository.prototype.replaceQuizForLesson = async (
      lessonId,
      _teacherId,
      _courseId,
      title,
      questions
    ) => {
      if (forceNextQuizInsertFail) {
        forceNextQuizInsertFail = false
        throw new Error('Simulated quiz persistence failure')
      }
      const exerciseId = randomUUID()
      mockQuizzes.set(lessonId, {
        id: exerciseId,
        lesson_id: lessonId,
        title,
        questions: questions.map((q, index) => ({
          id: randomUUID(),
          content: q.content,
          options: [...q.options],
          correct_index: q.correct_index,
          sort_order: index + 1,
        })),
      })
      return { exerciseId }
    }

    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address() as AddressInfo
    baseUrl = `http://127.0.0.1:${address.port}`
  })

  beforeEach(() => {
    resetMockData()
  })

  after(async () => {
    authService.authenticateAccessToken = originalAuthenticate
    LessonsRepository.prototype.findCourseAccess = originalFindCourseAccess
    LessonsRepository.prototype.findTopicsWithLessons = originalFindTopicsWithLessons
    LessonsRepository.prototype.findLessonWithCourse = originalFindLessonWithCourse
    LessonsRepository.prototype.findLessonById = originalFindLessonById
    LessonsRepository.prototype.nextLessonSortOrder = originalNextLessonSortOrder
    LessonsRepository.prototype.insertLesson = originalInsertLesson
    LessonsRepository.prototype.updateLesson = originalUpdateLesson
    LessonsRepository.prototype.deleteLesson = originalDeleteLesson
    LessonsRepository.prototype.findExerciseByLesson = originalFindExerciseByLesson
    LessonsRepository.prototype.replaceQuizForLesson = originalReplaceQuizForLesson

    server.close()
    server.closeAllConnections?.()
    await once(server, 'close')
  })

  const api = (endpoint: string, token?: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    if (init?.body) headers.set('Content-Type', 'application/json')
    if (token) headers.set('Authorization', `Bearer ${token}`)
    return fetch(`${baseUrl}/api/lessons${endpoint}`, { ...init, headers })
  }

  // ==================== SCENARIO 1: READ LIST ====================

  it('LESSON_01: Admin views all course lessons (published + draft) ordered by sort_order', async () => {
    const res = await api(`/courses/${publishedCourseId}/topics`, 'token-admin')
    assert.equal(res.status, 200)
    const body = (await res.json()) as { success: boolean; data: LessonTopic[] }
    assert.equal(body.success, true)
    assert.equal(body.data.length, 1)
    assert.equal(body.data[0]?.id, null)
    assert.equal(body.data[0]?.lessons.length, 2)
    assert.deepEqual(
      body.data[0]?.lessons.map((l) => [l.sort_order, l.status]),
      [
        [1, 'published'],
        [2, 'draft'],
      ]
    )
  })

  it('LESSON_02: Anonymous gets 401; enrolled Student only sees published lessons (no drafts) and cannot mutate', async () => {
    const anon = await api(`/courses/${publishedCourseId}/topics`)
    assert.equal(anon.status, 401)

    const studentList = await api(`/courses/${publishedCourseId}/topics`, 'token-student')
    assert.equal(studentList.status, 200)
    const body = (await studentList.json()) as { data: LessonTopic[] }
    assert.equal(body.data[0]?.lessons.length, 1)
    assert.equal(body.data[0]?.lessons[0]?.status, 'published')

    const studentCreate = await api(`/courses/${publishedCourseId}/lessons`, 'token-student', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Unauthorized',
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      }),
    })
    assert.equal(studentCreate.status, 403)
  })

  it('LESSON_03: Course with 0 lessons returns empty array and unknown course returns 404', async () => {
    const emptyRes = await api(`/courses/${emptyCourseId}/topics`, 'token-admin')
    assert.equal(emptyRes.status, 200)
    const emptyBody = (await emptyRes.json()) as { data: LessonTopic[] }
    assert.deepEqual(emptyBody.data, [])

    const missingRes = await api(`/courses/${randomUUID()}/topics`, 'token-admin')
    assert.equal(missingRes.status, 404)
  })

  it('LESSON_04 [DEFECT-2.4]: Admin lesson management page uses public catalog API which rejects draft courses', async () => {
    const pageSource = readWorkspaceFile('frontend/src/pages/quan_ly_bai_giang/index.tsx')
    assert.match(pageSource, /courseCatalogApi\s*\.get\(courseId\)/)
    assert.match(pageSource, /Khóa Lưu trữ\/Nháp không có qua catalog/)

    // Backend lessons endpoint itself succeeds for draft courses, proving the gap is in UI metadata fetch
    const draftLessonsRes = await api(`/courses/${draftCourseId}/topics`, 'token-admin')
    assert.equal(draftLessonsRes.status, 200)
  })

  it('LESSON_05 [DEFECT-2.5]: Missing courseId on /admin/lessons still renders enabled "Thêm bài giảng" button', () => {
    const pageSource = readWorkspaceFile('frontend/src/pages/quan_ly_bai_giang/index.tsx')
    // Empty-state block guards with {courseId && ...}, but top-right header button does not
    const headerButtonMatch = pageSource.match(
      /onClick=\{\(\) => window\.location\.assign\(`\/admin\/lessons\/new\?courseId=\$\{courseId\}`\)\}/g
    )
    assert.equal(headerButtonMatch?.length, 2)
    assert.doesNotMatch(
      pageSource.slice(pageSource.indexOf('{/* Thanh tiêu đề + hành động */}'), pageSource.indexOf('{/* Tab Bài giảng */}')),
      /\{courseId\s*&&/
    )
  })

  // ==================== SCENARIO 2: CREATE LESSON & QUIZ ====================

  it('LESSON_06: Admin creates a draft lesson directly in course (topic_id null, auto sort_order)', async () => {
    const res = await api(`/courses/${publishedCourseId}/lessons`, 'token-admin', {
      method: 'POST',
      body: JSON.stringify({
        title: '  Bài 3: Ngữ âm nâng cao  ',
        description: '  Luyện nối âm và trọng âm  ',
        video_url: 'https://www.youtube.com/watch?v=9bZkp7q19f0',
        status: 'draft',
      }),
    })
    assert.equal(res.status, 201)
    const body = (await res.json()) as {
      success: boolean
      data: { lesson: LessonItem; quiz_saved: boolean }
    }
    assert.equal(body.success, true)
    assert.equal(body.data.quiz_saved, false)
    assert.equal(body.data.lesson.topic_id, null)
    assert.equal(body.data.lesson.title, 'Bài 3: Ngữ âm nâng cao')
    assert.equal(body.data.lesson.description, 'Luyện nối âm và trọng âm')
    assert.equal(body.data.lesson.status, 'draft')
    assert.equal(body.data.lesson.sort_order, 3)
  })

  it('LESSON_07: Admin creates and publishes a Google Drive lesson without description', async () => {
    const res = await api(`/courses/${publishedCourseId}/lessons`, 'token-admin', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Bài 4: Video Google Drive',
        description: '   ',
        video_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view',
        status: 'published',
      }),
    })
    assert.equal(res.status, 201)
    const body = (await res.json()) as { data: { lesson: LessonItem; quiz_saved: boolean } }
    assert.equal(body.data.lesson.status, 'published')
    assert.equal(body.data.lesson.description, null)
    assert.equal(body.data.quiz_saved, false)
  })

  it('LESSON_08: Admin creates a lesson together with a quiz in a single request', async () => {
    const res = await api(`/courses/${publishedCourseId}/lessons`, 'token-admin', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Bài 5: Có Quiz Kèm Theo',
        video_url: 'https://youtu.be/9bZkp7q19f0',
        status: 'published',
        quiz: {
          title: 'Quiz kiểm tra',
          questions: [
            {
              content: 'Từ nào là danh từ?',
              options: ['Run', 'Happiness', 'Quickly', 'Happy'],
              correct_index: 1,
            },
            {
              content: 'Chọn thì hiện tại đơn đúng:',
              options: ['He go', 'He goes'],
              correct_index: 1,
            },
          ],
        },
      }),
    })
    assert.equal(res.status, 201)
    const body = (await res.json()) as { data: { lesson: LessonItem; quiz_saved: boolean } }
    assert.equal(body.data.quiz_saved, true)

    const quizRes = await api(`/lessons/${body.data.lesson.id}/quiz`, 'token-admin')
    assert.equal(quizRes.status, 200)
    const quizBody = (await quizRes.json()) as {
      data: { title: string; questions: Array<{ content: string; correct_index?: number }> }
    }
    assert.equal(quizBody.data.questions.length, 2)
    assert.equal(quizBody.data.questions[0]?.correct_index, 1)
  })

  it('LESSON_09: Rejects invalid lesson title, description length, video_url, status, and missing course', async () => {
    const cases: Array<{ name: string; course?: string; payload: unknown; expectedStatus: number }> = [
      {
        name: 'empty title',
        payload: { title: '   ', video_url: 'https://youtube.com/watch?v=dQw4w9WgXcQ' },
        expectedStatus: 400,
      },
      {
        name: 'title > 200 chars',
        payload: { title: 'A'.repeat(201), video_url: 'https://youtube.com/watch?v=dQw4w9WgXcQ' },
        expectedStatus: 400,
      },
      {
        name: 'description > 2000 chars',
        payload: {
          title: 'Valid',
          description: 'D'.repeat(2001),
          video_url: 'https://youtube.com/watch?v=dQw4w9WgXcQ',
        },
        expectedStatus: 400,
      },
      {
        name: 'empty video_url',
        payload: { title: 'Valid', video_url: '' },
        expectedStatus: 400,
      },
      {
        name: 'non-http video_url',
        payload: { title: 'Valid', video_url: 'ftp://example.com/video.mp4' },
        expectedStatus: 400,
      },
      {
        name: 'invalid video_url syntax',
        payload: { title: 'Valid', video_url: 'not-a-valid-url' },
        expectedStatus: 400,
      },
      {
        name: 'invalid status',
        payload: { title: 'Valid', video_url: 'https://youtube.com/watch?v=dQw4w9WgXcQ', status: 'archived' },
        expectedStatus: 400,
      },
      {
        name: 'non-existent course',
        course: randomUUID(),
        payload: { title: 'Valid', video_url: 'https://youtube.com/watch?v=dQw4w9WgXcQ' },
        expectedStatus: 404,
      },
    ]

    for (const tc of cases) {
      const res = await api(`/courses/${tc.course ?? publishedCourseId}/lessons`, 'token-admin', {
        method: 'POST',
        body: JSON.stringify(tc.payload),
      })
      assert.equal(res.status, tc.expectedStatus, `Failed case: ${tc.name}`)
    }
    assert.equal(mockLessons.length, 2)
  })

  it('LESSON_10: Validates quiz before insert and rolls back lesson if quiz save fails', async () => {
    // 1. Invalid quiz payloads must not create a lesson
    const invalidQuizzes = [
      { title: 'Q', questions: [] },
      { title: 'Q', questions: [{ content: '  ', options: ['A', 'B'], correct_index: 0 }] },
      { title: 'Q', questions: [{ content: 'Cau 1', options: ['Only 1'], correct_index: 0 }] },
      { title: 'Q', questions: [{ content: 'Cau 1', options: ['A', 'B'], correct_index: 2 }] },
    ]
    for (const quiz of invalidQuizzes) {
      const res = await api(`/courses/${publishedCourseId}/lessons`, 'token-admin', {
        method: 'POST',
        body: JSON.stringify({
          title: 'Should Not Persist',
          video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          quiz,
        }),
      })
      assert.equal(res.status, 400)
    }
    assert.equal(mockLessons.length, 2)

    // 2. Rollback if quiz insert fails after lesson insert
    forceNextQuizInsertFail = true
    const failRes = await api(`/courses/${publishedCourseId}/lessons`, 'token-admin', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Rollback Lesson',
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        quiz: {
          title: 'Quiz',
          questions: [{ content: 'Q1', options: ['A', 'B'], correct_index: 0 }],
        },
      }),
    })
    assert.equal(failRes.status, 500)
    assert.equal(mockLessons.length, 2)
  })

  it('LESSON_11: Removed topic-creation endpoints return 404 and unauthenticated POST returns 401', async () => {
    const anon = await api(`/courses/${publishedCourseId}/lessons`, undefined, {
      method: 'POST',
      body: JSON.stringify({ title: 'No Auth', video_url: 'https://youtube.com/watch?v=1' }),
    })
    assert.equal(anon.status, 401)

    const createTopicRes = await api(`/courses/${publishedCourseId}/topics`, 'token-admin', {
      method: 'POST',
      body: JSON.stringify({ title: 'Topic 1' }),
    })
    assert.equal(createTopicRes.status, 404)

    const createInTopicRes = await api(`/topics/${randomUUID()}/lessons`, 'token-admin', {
      method: 'POST',
      body: JSON.stringify({ title: 'L1', video_url: 'https://youtube.com/watch?v=1' }),
    })
    assert.equal(createInTopicRes.status, 404)
  })

  it('LESSON_12 [DEFECT]: Create page silently aborts save when an empty quiz card is present', () => {
    const createPage = readWorkspaceFile('frontend/src/pages/them_bai_giang/index.tsx')
    assert.match(createPage, /if \(cleaned\.length === 0\) \{\s*\/\/ Chỉ nhập câu hỏi rỗng[\s\S]*return null\s*\}/)
    assert.match(createPage, /if \(quiz === null && quizQuestions\.length > 0\) \{\s*\/\/ buildQuizPayload[\s\S]*return\s*\}/)
  })

  it('LESSON_14: Special characters and HTML/script tags in title/description are stored safely as plain text', async () => {
    const xssTitle = '<script>alert(1)</script> & "IELTS"'
    const xssDesc = '<img src=x onerror=alert(2)>'
    const res = await api(`/courses/${publishedCourseId}/lessons`, 'token-admin', {
      method: 'POST',
      body: JSON.stringify({
        title: xssTitle,
        description: xssDesc,
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      }),
    })
    assert.equal(res.status, 201)
    const body = (await res.json()) as { data: { lesson: LessonItem } }
    assert.equal(body.data.lesson.title, xssTitle)
    assert.equal(body.data.lesson.description, xssDesc)
  })

  // ==================== SCENARIO 3: VIEW LESSON DETAIL & QUIZ ====================

  it('LESSON_15: Admin retrieves full lesson detail (with video_url) and quiz (with correct_index)', async () => {
    const lessonId = mockLessons[0]!.id
    const detailRes = await api(`/lessons/${lessonId}`, 'token-admin')
    assert.equal(detailRes.status, 200)
    const detailBody = (await detailRes.json()) as { data: LessonItem }
    assert.equal(detailBody.data.video_url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')

    const quizRes = await api(`/lessons/${lessonId}/quiz`, 'token-admin')
    assert.equal(quizRes.status, 200)
    const quizBody = (await quizRes.json()) as {
      data: { questions: Array<{ correct_index?: number }> }
    }
    assert.equal(quizBody.data.questions[0]?.correct_index, 1)
  })

  it('LESSON_16: Rejects non-UUID lessonId with 400 and missing lessonId with 404', async () => {
    const badId = await api('/lessons/not-a-uuid', 'token-admin')
    assert.equal(badId.status, 400)

    const missingId = await api(`/lessons/${randomUUID()}`, 'token-admin')
    assert.equal(missingId.status, 404)
  })

  // ==================== SCENARIO 4: UPDATE LESSON & QUIZ ====================

  it('LESSON_17: Admin updates lesson title, description, video_url, status, and sort_order', async () => {
    const lesson1Id = mockLessons[0]!.id
    const lesson2Id = mockLessons[1]!.id

    const res1 = await api(`/lessons/${lesson1Id}`, 'token-admin', {
      method: 'PATCH',
      body: JSON.stringify({ sort_order: 2 }),
    })
    assert.equal(res1.status, 200)

    const res2 = await api(`/lessons/${lesson2Id}`, 'token-admin', {
      method: 'PATCH',
      body: JSON.stringify({
        title: 'Bài 2: Đã chỉnh sửa',
        description: 'Mô tả mới',
        video_url: 'https://www.youtube.com/watch?v=3JZ_D3ELwOQ',
        status: 'published',
        sort_order: 1,
      }),
    })
    assert.equal(res2.status, 200)
    const body = (await res2.json()) as { data: { lesson: LessonItem } }
    assert.equal(body.data.lesson.title, 'Bài 2: Đã chỉnh sửa')
    assert.equal(body.data.lesson.description, 'Mô tả mới')
    assert.equal(body.data.lesson.status, 'published')
    assert.equal(body.data.lesson.sort_order, 1)

    // Verify list ordering reflects updated sort_order
    const listRes = await api(`/courses/${publishedCourseId}/topics`, 'token-admin')
    const listBody = (await listRes.json()) as { data: LessonTopic[] }
    assert.deepEqual(
      listBody.data[0]?.lessons.map((l) => l.id),
      [lesson2Id, lesson1Id]
    )
  })

  it('LESSON_18: Validates update fields and ignores legacy topic_id field cleanly', async () => {
    const lessonId = mockLessons[0]!.id

    const invalidCases = [
      { title: '' },
      { title: 'X'.repeat(201) },
      { video_url: 'invalid-url' },
      { status: 'archived' },
      { sort_order: 0 },
      { sort_order: 1.5 },
    ]
    for (const payload of invalidCases) {
      const res = await api(`/lessons/${lessonId}`, 'token-admin', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
      assert.equal(res.status, 400)
    }

    // Sending only unknown/removed topic_id results in no-op 200 without changing topic_id
    const topicIgnored = await api(`/lessons/${lessonId}`, 'token-admin', {
      method: 'PATCH',
      body: JSON.stringify({ topic_id: randomUUID() }),
    })
    assert.equal(topicIgnored.status, 200)
    const body = (await topicIgnored.json()) as { data: { lesson: LessonItem } }
    assert.equal(body.data.lesson.topic_id, null)

    const notFound = await api(`/lessons/${randomUUID()}`, 'token-admin', {
      method: 'PATCH',
      body: JSON.stringify({ title: 'Ghost' }),
    })
    assert.equal(notFound.status, 404)
  })

  it('LESSON_19: Admin replaces quiz questions on an existing lesson', async () => {
    const lessonId = mockLessons[0]!.id
    const res = await api(`/lessons/${lessonId}/quiz`, 'token-admin', {
      method: 'PUT',
      body: JSON.stringify({
        title: 'Quiz cập nhật',
        questions: [
          {
            content: 'Câu hỏi mới 1',
            options: ['Đáp án A', 'Đáp án B', 'Đáp án C'],
            correct_index: 2,
          },
          {
            content: 'Câu hỏi mới 2',
            options: ['Đúng', 'Sai'],
            correct_index: 0,
          },
        ],
      }),
    })
    assert.equal(res.status, 200)
    const body = (await res.json()) as { data: { title: string; total_questions: number } }
    assert.equal(body.data.title, 'Quiz cập nhật')
    assert.equal(body.data.total_questions, 2)

    const fetched = await api(`/lessons/${lessonId}/quiz`, 'token-admin')
    const fetchedBody = (await fetched.json()) as {
      data: { title: string; questions: Array<{ content: string; correct_index: number }> }
    }
    assert.equal(fetchedBody.data.questions.length, 2)
    assert.equal(fetchedBody.data.questions[0]?.correct_index, 2)
  })

  it('LESSON_20 [DEFECT-2.3]: Deleting all quiz questions is currently blocked (returns 400 instead of clearing quiz)', async () => {
    const lessonId = mockLessons[0]!.id
    // Current buggy behavior: PUT /quiz rejects empty questions array with 400 and there is no DELETE /quiz route
    const putEmpty = await api(`/lessons/${lessonId}/quiz`, 'token-admin', {
      method: 'PUT',
      body: JSON.stringify({ title: 'Quiz', questions: [] }),
    })
    assert.equal(putEmpty.status, 400)

    const deleteQuizRoute = await api(`/lessons/${lessonId}/quiz`, 'token-admin', {
      method: 'DELETE',
    })
    assert.equal(deleteQuizRoute.status, 404)

    const drawerSource = readWorkspaceFile(
      'frontend/src/pages/quan_ly_bai_giang/components/LessonPreviewDrawer.tsx'
    )
    assert.match(drawerSource, /Quiz phải có ít nhất một câu hỏi có nội dung\./)
  })

  it('LESSON_21 [DEFECT]: LessonPreviewDrawer handleSaveEdit does not catch rejected onSaveEdit promises', () => {
    const pageSource = readWorkspaceFile('frontend/src/pages/quan_ly_bai_giang/index.tsx')
    const drawerSource = readWorkspaceFile(
      'frontend/src/pages/quan_ly_bai_giang/components/LessonPreviewDrawer.tsx'
    )
    assert.doesNotMatch(
      pageSource.slice(pageSource.indexOf('onSaveEdit={'), pageSource.indexOf('onDelete={')),
      /try\s*\{|catch/
    )
    assert.doesNotMatch(
      drawerSource.slice(drawerSource.indexOf('void onSaveEdit('), drawerSource.indexOf('.finally(() => setSaving(false))')),
      /\.catch\(/
    )
  })

  it('LESSON_22: Student or anonymous user cannot update lesson or quiz (401/403)', async () => {
    const lessonId = mockLessons[0]!.id
    assert.equal(
      (await api(`/lessons/${lessonId}`, undefined, { method: 'PATCH', body: JSON.stringify({ title: 'X' }) }))
        .status,
      401
    )
    assert.equal(
      (await api(`/lessons/${lessonId}`, 'token-student', { method: 'PATCH', body: JSON.stringify({ title: 'X' }) }))
        .status,
      403
    )
    assert.equal(
      (
        await api(`/lessons/${lessonId}/quiz`, 'token-student', {
          method: 'PUT',
          body: JSON.stringify({
            title: 'Hacked',
            questions: [{ content: 'Q', options: ['A', 'B'], correct_index: 0 }],
          }),
        })
      ).status,
      403
    )
  })

  // ==================== SCENARIO 5: DELETE LESSON ====================

  it('LESSON_23: Admin deletes a lesson and associated quiz is removed from lesson list', async () => {
    const lessonId = mockLessons[0]!.id
    const delRes = await api(`/lessons/${lessonId}`, 'token-admin', { method: 'DELETE' })
    assert.equal(delRes.status, 200)
    const delBody = (await delRes.json()) as { success: boolean; message: string; data: { id: string } }
    assert.equal(delBody.success, true)
    assert.equal(delBody.message, 'Đã xóa bài giảng')
    assert.equal(delBody.data.id, lessonId)

    assert.equal(mockQuizzes.has(lessonId), false)

    const listRes = await api(`/courses/${publishedCourseId}/topics`, 'token-admin')
    const listBody = (await listRes.json()) as { data: LessonTopic[] }
    assert.equal(listBody.data[0]?.lessons.length, 1)
    assert.equal(listBody.data[0]?.lessons.some((l) => l.id === lessonId), false)
  })

  it('LESSON_24: Deleting invalid UUID returns 400 and deleting non-existent or already-deleted lesson returns 404', async () => {
    const badRes = await api('/lessons/invalid-uuid', 'token-admin', { method: 'DELETE' })
    assert.equal(badRes.status, 400)

    const lessonId = mockLessons[1]!.id
    assert.equal((await api(`/lessons/${lessonId}`, 'token-admin', { method: 'DELETE' })).status, 200)
    assert.equal((await api(`/lessons/${lessonId}`, 'token-admin', { method: 'DELETE' })).status, 404)
  })

  it('LESSON_25: Anonymous (401) and Student (403) cannot delete a lesson', async () => {
    const lessonId = mockLessons[0]!.id
    assert.equal((await api(`/lessons/${lessonId}`, undefined, { method: 'DELETE' })).status, 401)
    assert.equal((await api(`/lessons/${lessonId}`, 'token-student', { method: 'DELETE' })).status, 403)
    assert.equal(mockLessons.length, 2)
  })
})
