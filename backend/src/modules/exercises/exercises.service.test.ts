import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { env } from '../../config/env.js'
import { ExerciseRequestError } from './exercises.errors.js'
import type { ExercisesRepository } from './exercises.repository.js'
import { ExercisesService } from './exercises.service.js'
import type { CourseExerciseAdminDetail, SaveCourseExerciseInput } from './exercises.types.js'

const COURSE_ID = '11111111-1111-4111-8111-111111111111'
const EXERCISE_ID = '22222222-2222-4222-8222-222222222222'
const TEACHER_ID = '33333333-3333-4333-8333-333333333333'
const STUDENT_ID = '44444444-4444-4444-8444-444444444444'

function makeSampleExercise(): CourseExerciseAdminDetail {
  return {
    id: EXERCISE_ID,
    course_id: COURSE_ID,
    title: 'Bài tập tổng hợp Grammar & Vocabulary',
    description: 'Kiểm tra cuối khóa',
    time_limit_minutes: 20,
    due_date: null,
    max_score: 5,
    status: 'published',
    question_count: 3,
    multiple_choice_count: 2,
    fill_blank_count: 1,
    speaking_count: 0,
    writing_count: 0,
    created_at: '2026-11-28T00:00:00.000Z',
    updated_at: '2026-11-28T00:00:00.000Z',
    questions: [
      {
        id: 'q-mc-single',
        sort_order: 1,
        question_type: 'multiple_choice',
        content: 'Choose the synonym of eloquent (6 options).',
        points: 1,
        options: ['Silent', 'Articulate', 'Dull', 'Vague', 'Brief', 'Harsh'],
        allow_multiple: false,
        correct_indices: [1],
      },
      {
        id: 'q-mc-multi',
        sort_order: 2,
        question_type: 'multiple_choice',
        content: 'Select ALL modal verbs:',
        points: 2,
        options: ['Can', 'Walk', 'Should', 'Must', 'Table'],
        allow_multiple: true,
        correct_indices: [0, 2, 3],
      },
      {
        id: 'q-fill',
        sort_order: 3,
        question_type: 'fill_blank',
        content: 'She ___ to school by ___ every morning.',
        points: 2,
        blanks: [
          { accepted_answers: ['goes', 'walks', 'cycles'] },
          { accepted_answers: ['bus', 'bicycle'] },
        ],
        case_sensitive: false,
      },
    ],
  }
}

function createFakeRepo(overrides: Partial<ExercisesRepository> = {}): ExercisesRepository {
  const sample = makeSampleExercise()
  return {
    findCourseAccess: async () => ({
      exists: true,
      allowed: true,
      courseId: COURSE_ID,
      courseTitle: 'Ngữ pháp tiếng Anh',
      courseTeacherId: TEACHER_ID,
    }),
    resolveOwnerProfileId: async (userId: string) => userId,
    listByCourse: async () => [sample],
    findById: async () => sample,
    createForCourse: async (_courseId: string, _ownerId: string, input: SaveCourseExerciseInput) => ({
      ...sample,
      title: input.title,
      description: input.description ?? null,
    }),
    updateExercise: async () => sample,
    deleteExercise: async () => true,
    saveStudentAttempt: async () => true,
    ...overrides,
  } as unknown as ExercisesRepository
}

describe('ExercisesService', () => {
  it('supports unlimited options for multiple choice and multiple accepted answers for fill_blank', async () => {
    let capturedOptionsCount = 0
    let capturedBlanksCount = 0
    const repo = createFakeRepo({
      createForCourse: async (_courseId: string, _ownerId: string, input: SaveCourseExerciseInput) => {
        const mc = input.questions[0]
        const fb = input.questions[1]
        if (mc?.question_type === 'multiple_choice') capturedOptionsCount = mc.options.length
        if (fb?.question_type === 'fill_blank') capturedBlanksCount = fb.blanks[0]?.accepted_answers.length ?? 0
        return makeSampleExercise()
      },
    })
    const service = new ExercisesService(repo)

    await service.createCourseExercise(
      COURSE_ID,
      { id: TEACHER_ID, role: 'ADMIN' },
      {
        title: 'Unit 1 Review',
        questions: [
          {
            question_type: 'multiple_choice',
            content: 'Pick two vowels',
            allow_multiple: true,
            options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
            correct_indices: [0, 4],
          },
          {
            question_type: 'fill_blank',
            content: 'I ___ English.',
            blanks: [{ accepted_answers: ['study', 'learn', 'practice', 'study'] }],
          },
        ],
      }
    )

    assert.equal(capturedOptionsCount, 7)
    assert.equal(capturedBlanksCount, 3)
  })

  it('rejects multiple correct answers when allow_multiple is false', async () => {
    const service = new ExercisesService(createFakeRepo())
    await assert.rejects(
      () =>
        service.createCourseExercise(
          COURSE_ID,
          { id: TEACHER_ID, role: 'ADMIN' },
          {
            title: 'Invalid single choice',
            questions: [
              {
                question_type: 'multiple_choice',
                content: 'Pick one',
                allow_multiple: false,
                options: ['A', 'B', 'C'],
                correct_indices: [0, 1],
              },
            ],
          }
        ),
      (err: unknown) => err instanceof ExerciseRequestError && err.status === 400
    )
  })

  it('auto-grades single-choice, multi-choice, and fill_blank with multiple accepted answers', async () => {
    let savedAttempt = false
    const service = new ExercisesService(
      createFakeRepo({
        saveStudentAttempt: async () => {
          savedAttempt = true
          return true
        },
      })
    )

    const result = await service.submitCourseExercise(
      EXERCISE_ID,
      { id: STUDENT_ID, role: 'STUDENT' },
      {
        answers: [
          { question_id: 'q-mc-single', selected_indices: [1] },
          { question_id: 'q-mc-multi', selected_indices: [3, 0, 2] }, // out of order should still pass
          { question_id: 'q-fill', blank_answers: ['  CYCLES  ', 'Bus'] }, // whitespace + case insensitive
        ],
      }
    )

    assert.equal(result.total_questions, 3)
    assert.equal(result.correct_count, 3)
    assert.equal(result.earned_points, 10)
    assert.equal(result.max_points, 10)
    assert.equal(result.score_percent, 100)
    assert.equal(result.passed, true)
    assert.equal(result.attempt_saved, true)
    assert.equal(savedAttempt, true)
  })

  it('marks partial or over-selected multi-choice as incorrect and does not persist admin test runs', async () => {
    let savedAttempt = false
    const service = new ExercisesService(
      createFakeRepo({
        saveStudentAttempt: async () => {
          savedAttempt = true
          return true
        },
      })
    )

    const result = await service.submitCourseExercise(
      EXERCISE_ID,
      { id: TEACHER_ID, role: 'ADMIN' },
      {
        answers: [
          { question_id: 'q-mc-single', selected_indices: [1] },
          { question_id: 'q-mc-multi', selected_indices: [0, 2] }, // missing index 3
          { question_id: 'q-fill', blank_answers: ['goes', 'car'] }, // second blank wrong
        ],
      }
    )

    assert.equal(result.correct_count, 1)
    assert.equal(result.earned_points, 3.33)
    assert.equal(result.max_points, 10)
    assert.equal(result.score_percent, 33)
    assert.equal(result.passed, false)
    assert.equal(result.attempt_saved, false)
    assert.equal(savedAttempt, false)
  })

  it('awards equal credit per matching pair and saves the weighted attempt percentage', async () => {
    const exercise = makeSampleExercise()
    exercise.questions.splice(2, 1, {
      id: 'match', sort_order: 3, question_type: 'matching', content: 'Match', points: 2.5,
      pairs: ['a', 'b', 'c', 'd'].map((id) => ({
        id, right_id: id.toUpperCase(), left: id, right: id.toUpperCase(),
      })),
    }, {
      id: 'order', sort_order: 4, question_type: 'reorder', content: 'Order', points: 2.5,
      sentence: 'I run', split_mode: 'word', correct_tokens: ['I', 'run'],
    })
    exercise.question_count = 4
    exercise.max_score = 10
    let savedPercent = -1
    const service = new ExercisesService(createFakeRepo({
      findById: async () => exercise,
      saveStudentAttempt: async (_exercise, _student, percent) => {
        savedPercent = percent
        return true
      },
    }))
    const student = { id: STUDENT_ID, role: 'STUDENT' as const }
    const detail = await service.getExerciseDetail(EXERCISE_ID, student)
    assert.ok(!('pairs' in detail.questions[2]!))
    assert.ok(!('correct_tokens' in detail.questions[3]!))
    const incorrect = await service.submitCourseExercise(EXERCISE_ID, student, {
      answers: [{ question_id: 'order', ordered_tokens: ['run', 'I'] }],
    })
    assert.equal(incorrect.results[3]?.is_correct, false)
    assert.deepEqual(incorrect.results[3]?.correct_tokens, ['I', 'run'])
    for (const [pairs, points, total, percent] of [
      [{}, 0, 7.5, 75],
      [{ a: 'B', b: 'A' }, 0, 7.5, 75],
      [{ a: 'A', extra: 'D' }, 0.63, 8.13, 81],
      [{ a: 'A', b: 'B', c: 'C' }, 1.88, 9.38, 94],
      [{ a: 'A', b: 'B', c: 'C', d: 'D' }, 2.5, 10, 100],
    ] as const) {
      const result = await service.submitCourseExercise(
        EXERCISE_ID, { id: STUDENT_ID, role: 'STUDENT' },
        { answers: [
          { question_id: 'q-mc-single', selected_indices: [1] },
          { question_id: 'q-mc-multi', selected_indices: [0, 2, 3] },
          { question_id: 'order', ordered_tokens: ['I', 'run'] },
          { question_id: 'match', matching_pairs: pairs },
        ] }
      )
      assert.equal(result.results[2]?.earned_points, points)
      assert.deepEqual(result.results[2]?.correct_pairs, { a: 'A', b: 'B', c: 'C', d: 'D' })
      assert.equal(result.results[2]?.is_correct, points === 2.5)
      assert.equal(result.correct_count, points === 2.5 ? 4 : 3)
      assert.equal(result.earned_points, total)
      assert.equal(result.score_percent, percent)
      assert.equal(savedPercent, percent)
    }
  })

  it('hides correct answers when student requests published exercise detail', async () => {
    const service = new ExercisesService(createFakeRepo())
    const detail = await service.getExerciseDetail(EXERCISE_ID, {
      id: STUDENT_ID,
      role: 'STUDENT',
    })

    for (const q of detail.questions) {
      assert.equal('correct_indices' in q, false)
      assert.equal('blanks' in q, false)
    }
    const fillQ = detail.questions[2]
    assert.equal(fillQ?.question_type, 'fill_blank')
    if (fillQ && fillQ.question_type === 'fill_blank' && 'blank_count' in fillQ) {
      assert.equal(fillQ.blank_count, 2)
    }
  })

  it('defaults max_score to 10 and automatically splits points evenly across questions', async () => {
    let savedInput: SaveCourseExerciseInput | null = null
    const service = new ExercisesService(
      createFakeRepo({
        createForCourse: async (_courseId: string, _ownerId: string, input: SaveCourseExerciseInput) => {
          savedInput = input
          return makeSampleExercise()
        },
      })
    )

    await service.createCourseExercise(
      COURSE_ID,
      { id: TEACHER_ID, role: 'ADMIN' },
      {
        title: '5-question default 10-point exercise',
        questions: Array.from({ length: 5 }, (_, i) => ({
          question_type: 'multiple_choice' as const,
          content: `Question ${i + 1}`,
          allow_multiple: false,
          options: ['A', 'B'],
          correct_indices: [0],
        })),
      }
    )

    assert.ok(savedInput)
    const captured = savedInput as SaveCourseExerciseInput
    assert.equal(captured.max_score, 10)
    assert.deepEqual(
      captured.questions.map((q) => q.points),
      [2, 2, 2, 2, 2]
    )
  })

  it('always grades on a fixed 10-point scale divided evenly across questions (e.g. 6 questions = 10/6)', async () => {
    const sixQuestionExercise: CourseExerciseAdminDetail = {
      ...makeSampleExercise(),
      max_score: 10,
      question_count: 6,
      questions: Array.from({ length: 6 }, (_, i) => ({
        id: `q-${i + 1}`,
        sort_order: i + 1,
        question_type: 'multiple_choice' as const,
        content: `Question ${i + 1}`,
        points: 1.67,
        options: ['Correct', 'Wrong'],
        allow_multiple: false,
        correct_indices: [0],
      })),
    }

    const service = new ExercisesService(
      createFakeRepo({
        findById: async () => sixQuestionExercise,
      })
    )

    const result = await service.submitCourseExercise(
      EXERCISE_ID,
      { id: STUDENT_ID, role: 'STUDENT' },
      {
        answers: [
          { question_id: 'q-1', selected_indices: [0] },
          { question_id: 'q-2', selected_indices: [0] },
          { question_id: 'q-3', selected_indices: [0] },
          { question_id: 'q-4', selected_indices: [0] },
          { question_id: 'q-5', selected_indices: [1] },
          { question_id: 'q-6', selected_indices: [1] },
        ],
      }
    )

    assert.equal(result.total_questions, 6)
    assert.equal(result.correct_count, 4)
    assert.equal(result.max_points, 10)
    assert.equal(result.earned_points, 6.67)
    assert.equal(result.score_percent, 67)
    assert.equal(result.passed, true)
  })

  it('supports image, audio, and long sentences in matching pairs', async () => {
    let savedInput: SaveCourseExerciseInput | null = null
    const service = new ExercisesService(
      createFakeRepo({
        createForCourse: async (_courseId: string, _ownerId: string, input: SaveCourseExerciseInput) => {
          savedInput = input
          return makeSampleExercise()
        },
      })
    )

    await service.createCourseExercise(
      COURSE_ID,
      { id: TEACHER_ID, role: 'ADMIN' },
      {
        title: 'Matching media exercise',
        questions: [
          {
            question_type: 'matching',
            content: 'Nối hình ảnh / âm thanh với câu mô tả',
            pairs: [
              {
                left: '',
                left_image_url: 'https://example.com/apple.jpg',
                right: 'A sweet red or green fruit that grows on trees and is commonly eaten fresh.',
              },
              {
                left: '',
                left_audio_url: 'https://example.com/greeting.mp3',
                right: '',
                right_image_url: 'https://example.com/hello.png',
              },
            ],
          },
        ],
      }
    )

    assert.ok(savedInput)
    const firstQ = (savedInput as SaveCourseExerciseInput).questions[0]
    assert.equal(firstQ?.question_type, 'matching')
    if (firstQ?.question_type === 'matching') {
      assert.equal(firstQ.pairs[0]?.left_image_url, 'https://example.com/apple.jpg')
      assert.equal(firstQ.pairs[1]?.left_audio_url, 'https://example.com/greeting.mp3')
      assert.equal(firstQ.pairs[1]?.right_image_url, 'https://example.com/hello.png')
    }
  })

  it('supports attaching both image_url and audio_url on multiple_choice questions and exposes them to students', async () => {
    let savedInput: SaveCourseExerciseInput | null = null
    const mediaExercise: CourseExerciseAdminDetail = {
      ...makeSampleExercise(),
      questions: [
        {
          id: 'q-mc-media',
          sort_order: 1,
          question_type: 'multiple_choice',
          content: 'Listen to the audio and look at the picture.',
          points: 10,
          image_url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
          audio_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
          options: ['Option A', 'Option B'],
          allow_multiple: false,
          correct_indices: [0],
        },
      ],
    }

    const service = new ExercisesService(
      createFakeRepo({
        createForCourse: async (_courseId: string, _ownerId: string, input: SaveCourseExerciseInput) => {
          savedInput = input
          return mediaExercise
        },
        findById: async () => mediaExercise,
      })
    )

    await service.createCourseExercise(
      COURSE_ID,
      { id: TEACHER_ID, role: 'ADMIN' },
      {
        title: 'Listening + Visual MCQ',
        questions: [
          {
            question_type: 'multiple_choice',
            content: 'Listen and choose',
            image_url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
            audio_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
            allow_multiple: false,
            options: ['Yes', 'No'],
            correct_indices: [0],
          },
        ],
      }
    )

    assert.ok(savedInput)
    const createdMc = (savedInput as SaveCourseExerciseInput).questions[0]
    assert.equal(createdMc?.question_type, 'multiple_choice')
    if (createdMc?.question_type === 'multiple_choice') {
      assert.equal(createdMc.image_url, 'https://res.cloudinary.com/demo/image/upload/sample.jpg')
      assert.equal(
        createdMc.audio_url,
        'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing'
      )
    }

    const studentView = await service.getExerciseDetail(EXERCISE_ID, {
      id: STUDENT_ID,
      role: 'STUDENT',
    })
    const studentMc = studentView.questions[0]
    assert.equal(studentMc?.question_type, 'multiple_choice')
    if (studentMc?.question_type === 'multiple_choice') {
      assert.equal(studentMc.image_url, 'https://res.cloudinary.com/demo/image/upload/sample.jpg')
      assert.equal(
        studentMc.audio_url,
        'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing'
      )
      assert.equal('correct_indices' in studentMc, false)
    }
  })

  it('signs and resolves Google Drive audio preview tokens and rejects non-Drive URLs', () => {
    const mutableEnv = env as { authJwtSecret: string }
    const previousSecret = mutableEnv.authJwtSecret
    mutableEnv.authJwtSecret = 'test-secret-for-exercise-audio-stream-at-least-32-bytes'
    try {
      const service = new ExercisesService(createFakeRepo())
      const { token } = service.createAudioPreviewToken(
        'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
        { id: TEACHER_ID, role: 'ADMIN' }
      )
      const resolved = service.resolveAudioPreviewStream(token)
      assert.equal(resolved.driveFileId, '1AbCdEfGhIjKlMnOpQrStUvWxYz')
      assert.ok(resolved.downloadUrl.includes('1AbCdEfGhIjKlMnOpQrStUvWxYz'))

      assert.throws(
        () => service.createAudioPreviewToken('https://example.com/audio.mp3', { id: TEACHER_ID, role: 'ADMIN' }),
        (err: unknown) => err instanceof ExerciseRequestError && err.status === 400
      )
    } finally {
      mutableEnv.authJwtSecret = previousSecret
    }
  })

  it('supports optional image_url and audio_url in reorder questions and preserves them for students', async () => {
    let savedInput: SaveCourseExerciseInput | null = null
    const reorderExercise: CourseExerciseAdminDetail = {
      ...makeSampleExercise(),
      questions: [
        {
          id: 'q-reorder-1',
          sort_order: 1,
          question_type: 'reorder',
          content: 'Sắp xếp câu theo hình và âm thanh',
          points: 10,
          sentence: 'She reads books every morning',
          split_mode: 'word',
          correct_tokens: ['She', 'reads', 'books', 'every', 'morning'],
          image_url: 'https://res.cloudinary.com/demo/image/upload/v1/reading.png',
          audio_url: 'https://res.cloudinary.com/demo/video/upload/v1/reading.mp3',
        },
        {
          id: 'q-reorder-2',
          sort_order: 2,
          question_type: 'reorder',
          content: 'Sắp xếp câu không có media',
          points: 10,
          sentence: 'Hello world today',
          split_mode: 'word',
          correct_tokens: ['Hello', 'world', 'today'],
        },
      ],
    }

    const service = new ExercisesService(
      createFakeRepo({
        createForCourse: async (_courseId: string, _ownerId: string, input: SaveCourseExerciseInput) => {
          savedInput = input
          return reorderExercise
        },
        findById: async () => reorderExercise,
      })
    )

    await service.createCourseExercise(
      COURSE_ID,
      { id: TEACHER_ID, role: 'ADMIN' },
      {
        title: 'Reorder media exercise',
        questions: [
          {
            question_type: 'reorder',
            content: 'Sắp xếp câu theo hình và âm thanh',
            sentence: 'She reads books every morning',
            split_mode: 'word',
            correct_tokens: ['She', 'reads', 'books', 'every', 'morning'],
            image_url: 'https://res.cloudinary.com/demo/image/upload/v1/reading.png',
            audio_url: 'https://res.cloudinary.com/demo/video/upload/v1/reading.mp3',
          },
          {
            question_type: 'reorder',
            content: 'Sắp xếp câu không có media',
            sentence: 'Hello world today',
            split_mode: 'word',
            correct_tokens: ['Hello', 'world', 'today'],
          },
        ],
      }
    )

    assert.ok(savedInput)
    const captured = savedInput as SaveCourseExerciseInput
    assert.equal(captured.questions[0]?.question_type, 'reorder')
    if (captured.questions[0]?.question_type === 'reorder') {
      assert.equal(
        captured.questions[0].image_url,
        'https://res.cloudinary.com/demo/image/upload/v1/reading.png'
      )
      assert.equal(
        captured.questions[0].audio_url,
        'https://res.cloudinary.com/demo/video/upload/v1/reading.mp3'
      )
    }

    const studentDetail = await service.getExerciseDetail(EXERCISE_ID, {
      id: STUDENT_ID,
      role: 'STUDENT',
    })
    const q1 = studentDetail.questions[0]
    const q2 = studentDetail.questions[1]
    assert.equal(q1?.question_type, 'reorder')
    if (q1?.question_type === 'reorder') {
      assert.equal(q1.image_url, 'https://res.cloudinary.com/demo/image/upload/v1/reading.png')
      assert.equal(q1.audio_url, 'https://res.cloudinary.com/demo/video/upload/v1/reading.mp3')
    }
    assert.equal(q2?.question_type, 'reorder')
    if (q2?.question_type === 'reorder') {
      assert.equal(q2.image_url, undefined)
      assert.equal(q2.audio_url, undefined)
    }
  })

  it('keeps the speaking prompt separate and awards equal credit per distinct keyword', async () => {
    const exercise = makeSampleExercise()
    const student = { id: STUDENT_ID, role: 'STUDENT' } as const
    const service = new ExercisesService(createFakeRepo({
      createForCourse: async (_course, _owner, input) => {
        const q = input.questions[0]!
        assert.equal(q.question_type, 'speaking')
        exercise.questions = [{ ...q, id: 'voice', sort_order: 1, points: q.points ?? 10 }]
        return exercise
      },
      findById: async () => exercise,
    }))
    await service.createCourseExercise(COURSE_ID, { id: TEACHER_ID, role: 'ADMIN' }, {
      title: 'Speaking test',
      questions: [{
        question_type: 'speaking', content: 'Hobbies', speaking_text: 'Describe your hobby.',
        prompt_note: 'Talk about weekends.',
        grading_keywords: ['art', 'free time', 'relax', 'books', ' ART '],
      }],
    })
    const detail = await service.getExerciseDetail(EXERCISE_ID, student)
    const question = detail.questions[0]!
    assert.equal(question.question_type, 'speaking')
    assert.equal(question.content, 'Hobbies')
    assert.equal(question.speaking_text, 'Describe your hobby.')
    assert.deepEqual(question.grading_keywords, ['art', 'free time', 'relax', 'books'])
    for (const [transcript, expected] of [
      ['Art, ART, my free time. I relax!', 7.5],
      ['Hobbies describe your hobby weekends party free extra time', 0],
      ['ART books free time relax', 10],
      ['', 0],
    ] as const) {
      const result = await service.submitCourseExercise(EXERCISE_ID, student, {
        answers: [{ question_id: 'voice', audio_url: 'https://example.org/audio.webm', transcript }],
      })
      assert.equal(result.results[0]?.pending_review, !transcript)
      assert.equal(result.results[0]?.earned_points, expected)
      assert.equal(result.earned_points, expected)
      assert.equal(result.score_percent, expected * 10)
    }
  })

  it('supports speaking questions with pending_review for teacher audio feedback', async () => {
    const speakingExercise: CourseExerciseAdminDetail = {
      ...makeSampleExercise(),
      max_score: 10,
      question_count: 1,
      questions: [
        {
          id: 'q-speak-1',
          sort_order: 1,
          question_type: 'speaking',
          content: 'Describe your favorite hobby.',
          points: 10,
          prompt_note: 'Speak for 1-2 minutes.',
        },
      ],
    }

    const service = new ExercisesService(
      createFakeRepo({
        findById: async () => speakingExercise,
      })
    )

    const studentView = await service.getExerciseDetail(EXERCISE_ID, {
      id: STUDENT_ID,
      role: 'STUDENT',
    })
    assert.equal(studentView.questions.length, 1)
    assert.equal(studentView.questions[0]?.question_type, 'speaking')

    const submitResult = await service.submitCourseExercise(
      EXERCISE_ID,
      { id: STUDENT_ID, role: 'STUDENT' },
      {
        answers: [
          {
            question_id: 'q-speak-1',
            audio_url: 'https://res.cloudinary.com/demo/video/upload/v1/speaking.webm',
          },
        ],
      }
    )

    assert.equal(submitResult.results[0]?.pending_review, true)
  })
})
