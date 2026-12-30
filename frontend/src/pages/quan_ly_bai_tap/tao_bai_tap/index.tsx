import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Clock,
  Headphones,
  LoaderCircle,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { courseApi } from '../../courses/services/courseApi'
import { courseCatalogApi } from '../../courses/services/courseCatalogApi'
import { Sidebar } from '../../quan_ly_nguoi_dung/components/Sidebar'
import { TopHeader } from '../../quan_ly_nguoi_dung/components/TopHeader'
import { exerciseApi } from '../services/exerciseApi'
import {
  clearTeacherFormDraft,
  formatDraftSavedAt,
  readTeacherFormDraft,
  writeTeacherFormDraft,
} from '../services/teacherFormDraft'
import type { ExerciseQuestionInput, SaveCourseExerciseInput } from '../types'
import { uploadAudioFile, validateAudioBeforeUpload } from '../../../services/uploadApi'
import { FillBlankQuestionForm } from './components/FillBlankQuestionForm'
import { insertBlankAt, isInsertBlankShortcut, syncBlanksWithContent } from '../fillBlank'
import { MatchingQuestionForm } from './components/MatchingQuestionForm'
import { MultipleChoiceQuestionForm } from './components/MultipleChoiceQuestionForm'
import { SentenceOrderQuestionForm } from './components/SentenceOrderQuestionForm'
import { SpeakingQuestionForm } from './components/SpeakingQuestionForm'
import { WritingQuestionForm } from './components/WritingQuestionForm'
import {
  createEmptyFillBlankQuestion,
  createEmptyMatchingQuestion,
  createEmptyMultipleChoiceQuestion,
  createEmptySentenceOrderQuestion,
  createEmptySpeakingQuestion,
  createEmptyWritingQuestion,
  shuffleTokens,
  parseKeywordInput,
  splitSentenceTokens,
  validateExerciseBeforeSave,
  type AdminExerciseStatus,
  type AllExerciseQuestionType,
  type ExerciseQuestionDraft,
  type ImplementedQuestionType,
} from './types'
import { isTeacherManagementArea, managementPath } from '../../quan_ly_nguoi_dung/managementArea'

interface QuestionTypeCardOption {
  type: AllExerciseQuestionType
  title: string
  description: string
  implemented: boolean
}

const QUESTION_TYPE_OPTIONS: QuestionTypeCardOption[] = [
  {
    type: 'multiple_choice',
    title: 'Trắc nghiệm',
    description: 'Chọn 1 hoặc nhiều đáp án đúng',
    implemented: true,
  },
  {
    type: 'fill_blank',
    title: 'Điền từ',
    description: 'Điền từ vào chỗ trống kèm gợi ý',
    implemented: true,
  },
  {
    type: 'matching',
    title: 'Nối cặp',
    description: 'Nối từ/câu tương ứng giữa 2 cột',
    implemented: true,
  },
  {
    type: 'sentence_order',
    title: 'Sắp xếp câu',
    description: 'Sắp xếp từ thành câu chuẩn ngữ pháp',
    implemented: true,
  },
  {
    type: 'speaking',
    title: 'Speaking (Nói)',
    description: 'Thu âm trực tiếp qua micro & nhận lời phê GV',
    implemented: true,
  },
  {
    type: 'writing',
    title: 'Writing (Viết)',
    description: 'Viết bài theo đề, đính kèm ảnh & giới hạn số từ, GV chấm và nhận xét',
    implemented: true,
  },
]

function createEmptyQuestionByType(type: ImplementedQuestionType): ExerciseQuestionDraft {
  if (type === 'multiple_choice') return createEmptyMultipleChoiceQuestion()
  if (type === 'fill_blank') return createEmptyFillBlankQuestion()
  if (type === 'matching') return createEmptyMatchingQuestion()
  if (type === 'speaking') return createEmptySpeakingQuestion()
  if (type === 'writing') return createEmptyWritingQuestion()
  return createEmptySentenceOrderQuestion()
}

function readQueryParams(): { courseId: string; courseName: string; exerciseId: string } {
  const params = new URLSearchParams(window.location.search)
  return {
    courseId: params.get('courseId') ?? '',
    courseName: params.get('courseName') ?? '',
    exerciseId: params.get('exerciseId') ?? '',
  }
}

function isPristineQuestion(question: ExerciseQuestionDraft): boolean {
  if (question.type === 'multiple_choice') {
    return (
      !question.label.trim() &&
      question.options.every((opt) => !opt.trim()) &&
      !question.correctAnswerTranslation?.trim()
    )
  }
  if (question.type === 'fill_blank') {
    return (
      !question.label.trim() &&
      question.blanks.every((b) => b.acceptedAnswers.length === 0) &&
      !question.audioUrl?.trim()
    )
  }
  if (question.type === 'matching') {
    return question.pairs.every(
      (p) =>
        !p.left.trim() &&
        !p.right.trim() &&
        !p.leftImageUrl?.trim() &&
        !p.leftAudioUrl?.trim() &&
        !p.rightImageUrl?.trim() &&
        !p.rightAudioUrl?.trim()
    )
  }
  if (question.type === 'sentence_order') {
    return (
      !question.sentence.trim() &&
      !question.imageUrl?.trim() &&
      !question.audioUrl?.trim()
    )
  }
  if (question.type === 'writing') {
    return !question.label.trim() && !question.imageUrl?.trim()
  }
  return !question.label.trim() && !question.speakingText.trim() && !question.keywordInput.trim()
    && !question.promptNote.trim() && !question.imageUrl?.trim() && !question.sampleAudioUrl?.trim()
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function TaoBaiTapPage() {
  const { accessToken, refreshSession, user } = useAuth()
  const isTeacher = user?.role === 'TEACHER'
  const initialQuery = readQueryParams()
  const courseId = initialQuery.courseId
  const initialValidExerciseId = UUID_REGEX.test(initialQuery.exerciseId)
    ? initialQuery.exerciseId
    : null

  // Chỉ khôi phục autosave khi tạo mới (không có exerciseId trên URL)
  const savedDraft = initialValidExerciseId
    ? null
    : readTeacherFormDraft<{
        exerciseTitle: string
        selectedType: string
        questions: unknown
        timeLimitEnabled: boolean
        timeLimitMinutes: string
        dueDateEnabled: boolean
        dueDate: string
        exerciseAudioUrl: string
        readingPassage: string
        savedAt: string
      }>(user?.id, courseId, 'new')

  const [savedExerciseId, setSavedExerciseId] = useState<string | null>(initialValidExerciseId)
  const [courseName, setCourseName] = useState(initialQuery.courseName)
  const [exerciseTitle, setExerciseTitle] = useState(savedDraft?.exerciseTitle ?? '')
  const [selectedType, setSelectedType] = useState<ImplementedQuestionType>(
    savedDraft?.selectedType && savedDraft.selectedType !== 'writing'
      ? (savedDraft.selectedType as ImplementedQuestionType)
      : 'matching'
  )
  const [questions, setQuestions] = useState<ExerciseQuestionDraft[]>(() => {
    const stored = savedDraft?.questions
    if (
      Array.isArray(stored) &&
      stored.length > 0 &&
      stored.every(
        (item) =>
          item &&
          typeof item === 'object' &&
          typeof (item as { id?: unknown }).id === 'string' &&
          typeof (item as { type?: unknown }).type === 'string'
      )
    ) {
      return stored as ExerciseQuestionDraft[]
    }
    return [createEmptyMatchingQuestion()]
  })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [formSuccess, setFormSuccess] = useState<string | null>(null)
  const [draftSavedAt, setDraftSavedAt] = useState(savedDraft?.savedAt)

  // Thiết lập chung của bài tập: thời gian làm bài, hạn nộp, audio Listening
  const [timeLimitEnabled, setTimeLimitEnabled] = useState(savedDraft?.timeLimitEnabled ?? false)
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(savedDraft?.timeLimitMinutes ?? '')
  const [dueDateEnabled, setDueDateEnabled] = useState(savedDraft?.dueDateEnabled ?? false)
  const [dueDate, setDueDate] = useState(savedDraft?.dueDate ?? '')
  const [exerciseAudioUrl, setExerciseAudioUrl] = useState(savedDraft?.exerciseAudioUrl ?? '')
  const [exerciseAudioName, setExerciseAudioName] = useState('')
  const [uploadingAudio, setUploadingAudio] = useState(false)
  const audioInputRef = useRef<HTMLInputElement>(null)
  const [readingPassage, setReadingPassage] = useState(savedDraft?.readingPassage ?? '')

  // Tải chi tiết bài tập nếu đang chỉnh sửa (?exerciseId=<uuid>)
  useEffect(() => {
    if (!initialValidExerciseId || !accessToken) return
    let cancelled = false
    async function loadExisting() {
      try {
        const detail = await exerciseApi.getDetail(
          initialValidExerciseId!,
          accessToken,
          async () => (await refreshSession()).accessToken
        )
        if (cancelled) return
        setExerciseTitle(detail.title)
        setTimeLimitEnabled(detail.time_limit_minutes !== null)
        setTimeLimitMinutes(detail.time_limit_minutes !== null ? String(detail.time_limit_minutes) : '')
        setDueDateEnabled(Boolean(detail.due_date))
        setDueDate(detail.due_date ? detail.due_date.slice(0, 16) : '')
        setExerciseAudioUrl(detail.audio_url ?? '')
        if (detail.audio_url) setExerciseAudioName('')
        setReadingPassage(detail.reading_passage ?? '')
        const mapped: ExerciseQuestionDraft[] = []
        for (const q of detail.questions) {
          if (q.question_type === 'multiple_choice') {
            mapped.push({
              id: q.id,
              type: 'multiple_choice',
              label: q.content,
              imageUrl: q.image_url,
              audioUrl: q.audio_url,
              allowMultiple: Boolean(q.allow_multiple),
              options: q.options.length >= 2 ? [...q.options] : ['', ''],
              correctIndices: q.correct_indices ? [...q.correct_indices] : [0],
              ...(q.correct_answer_translation
                ? { correctAnswerTranslation: q.correct_answer_translation }
                : {}),
            })
          } else if (q.question_type === 'fill_blank') {
            mapped.push({
              id: q.id,
              type: 'fill_blank',
              label: q.content,
              caseSensitive: Boolean(q.case_sensitive),
              blanks:
                q.blanks && q.blanks.length > 0
                  ? q.blanks.map((b) => ({
                      acceptedAnswers: [...b.accepted_answers],
                      ...(b.translations && b.translations.some((t) => t)
                        ? { translations: [...b.translations] }
                        : {}),
                    }))
                  : [{ acceptedAnswers: [] }],
              ...(q.audio_url ? { audioUrl: q.audio_url } : {}),
            })
          } else if (q.question_type === 'writing') {
            mapped.push({
              id: q.id,
              type: 'writing',
              label: q.content,
              imageUrl: q.image_url,
              wordLimitMin: q.word_limit_min !== undefined ? String(q.word_limit_min) : '',
              wordLimitMax: q.word_limit_max !== undefined ? String(q.word_limit_max) : '',
            })
          } else if (q.question_type === 'matching' && Array.isArray(q.pairs)) {
            mapped.push({
              id: q.id,
              type: 'matching',
              label: q.content,
              pairs: q.pairs.map((p) => ({
                id: p.id,
                left: p.left,
                right: p.right,
                leftImageUrl: p.left_image_url,
                leftAudioUrl: p.left_audio_url,
                rightImageUrl: p.right_image_url,
                rightAudioUrl: p.right_audio_url,
              })),
            })
          } else if (q.question_type === 'speaking') {
            mapped.push({
              id: q.id,
              type: 'speaking',
              label: q.content,
              imageUrl: q.image_url,
              sampleAudioUrl: q.sample_audio_url,
              speakingText: q.speaking_text ?? '',
              keywordInput: q.grading_keywords?.join(', ') ?? '',
              promptNote: q.prompt_note ?? '',
            })
          } else if (q.question_type === 'reorder') {
            const sentence = q.sentence ?? (q.correct_tokens ?? []).join(' ')
            const tokens =
              q.correct_tokens && q.correct_tokens.length > 0
                ? q.correct_tokens
                : splitSentenceTokens(sentence, q.split_mode)
            mapped.push({
              id: q.id,
              type: 'sentence_order',
              label: q.content,
              sentence,
              splitMode: q.split_mode,
              shuffledTokens: shuffleTokens(tokens),
              imageUrl: q.image_url,
              audioUrl: q.audio_url,
            })
          }
        }
        if (mapped.length > 0) {
          setQuestions(mapped)
          setSelectedType(mapped[0]!.type)
        }
      } catch (err) {
        if (!cancelled) {
          setFormError(
            err instanceof Error ? err.message : 'Không thể tải chi tiết bài tập.'
          )
        }
      }
    }
    void loadExisting()
    return () => {
      cancelled = true
    }
  }, [accessToken, initialValidExerciseId, refreshSession])

  // Tự động lấy tên khóa học theo courseId (hỗ trợ cả khóa Công khai lẫn Nháp/Lưu trữ)
  useEffect(() => {
    if (!courseId) return
    let cancelled = false

    async function loadCourseName() {
      try {
        const publicCourse = await courseCatalogApi.get(courseId, accessToken || undefined)
        if (!cancelled && publicCourse?.title) {
          setCourseName(publicCourse.title)
          return
        }
      } catch {
        // Thử danh sách quản trị nếu khóa chưa công khai
      }

      if (!accessToken) return
      try {
        const result = isTeacher ? await courseApi.teaching(accessToken, async () => (await refreshSession()).accessToken) : await courseApi.list(
          {
            search: '',
            category: '',
            level: 'all',
            status: 'all',
            sort: 'newest',
            page: 1,
            limit: 100,
          },
          accessToken,
          async () => (await refreshSession()).accessToken,
          isTeacherManagementArea() ? 'teacher' : 'admin'
        )
        const matched = result.courses.find((c) => c.id === courseId || c.slug === courseId)
        if (!cancelled && matched?.title) {
          setCourseName(matched.title)
        }
      } catch {
        // Giữ courseName từ query param nếu có
      }
    }

    void loadCourseName()
    return () => {
      cancelled = true
    }
  }, [accessToken, courseId, refreshSession, isTeacher])

  const navigateAdmin = (tab: string) => {
    if (tab === 'quan_ly_nguoi_dung') window.location.assign('/admin/users')
    if (tab === 'khoa_hoc_bai_tap') window.location.assign(managementPath('/admin/courses'))
    if (tab === 'thanh_toan') window.location.assign('/admin/payments')
    if (tab === 'daily_word') window.location.assign('/admin/daily-word')
  }

  const visibleQuestions = questions.filter((q) => q.type === selectedType)

  // #3 Card theo ngữ cảnh: Audio/Bài đọc chỉ hiện khi dạng câu hỏi phù hợp
  const hasAudioRelevantQuestion = questions.some(
    (q) =>
      q.type === 'multiple_choice' || q.type === 'fill_blank' || q.type === 'sentence_order'
  )
  const hasReadingRelevantQuestion = questions.some(
    (q) => q.type === 'multiple_choice' || q.type === 'fill_blank'
  )
  const showAudioCard = hasAudioRelevantQuestion || Boolean(exerciseAudioUrl.trim())
  const showReadingCard = hasReadingRelevantQuestion || Boolean(readingPassage.trim())

  // #4 Autosave nháp giáo viên (chỉ khi tạo mới): refresh/đóng trang không mất bài đang soạn
  useEffect(() => {
    if (initialValidExerciseId) return
    const timer = window.setTimeout(() => {
      writeTeacherFormDraft(user?.id, courseId, 'new', {
        exerciseTitle,
        selectedType,
        questions,
        timeLimitEnabled,
        timeLimitMinutes,
        dueDateEnabled,
        dueDate,
        exerciseAudioUrl,
        readingPassage,
      })
      setDraftSavedAt(new Date().toISOString())
    }, 800)
    return () => window.clearTimeout(timer)
  }, [
    initialValidExerciseId,
    user?.id,
    courseId,
    exerciseTitle,
    selectedType,
    questions,
    timeLimitEnabled,
    timeLimitMinutes,
    dueDateEnabled,
    dueDate,
    exerciseAudioUrl,
    readingPassage,
  ])

  const getEffectiveQuestions = () => {
    const nonEmpty = questions.filter((q) => !isPristineQuestion(q))
    return nonEmpty.length > 0 ? nonEmpty : visibleQuestions
  }

  const handleSelectQuestionType = (type: ImplementedQuestionType) => {
    setSelectedType(type)
    setFormError(null)
    setQuestions((prev) => {
      const hasAnyOfType = prev.some((item) => item.type === type)
      if (hasAnyOfType) return prev
      return [...prev, createEmptyQuestionByType(type)]
    })
  }

  const handleAddQuestion = (type: ImplementedQuestionType = selectedType) => {
    setQuestions((prev) => [...prev, createEmptyQuestionByType(type)])
    setFormError(null)
  }

  const handleUpdateQuestion = (updated: ExerciseQuestionDraft) => {
    setQuestions((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
    if (formError) setFormError(null)
  }

  const handleLabelChange = (questionId: string, nextLabel: string) => {
    setQuestions((prev) =>
      prev.map((item) => {
        if (item.id !== questionId) return item
        // Dạng Điền từ: ô đáp án tự khớp theo các `__` trong câu
        if (item.type === 'fill_blank') {
          return {
            ...item,
            label: nextLabel,
            blanks: syncBlanksWithContent(item.label, nextLabel, item.blanks, () => ({
              acceptedAnswers: [],
            })),
          }
        }
        return { ...item, label: nextLabel }
      })
    )
  }

  const handleMoveQuestion = (questionId: string, direction: -1 | 1) => {
    setQuestions((prev) => {
      const sameTypeIndices = prev
        .map((item, idx) => (item.type === selectedType ? idx : -1))
        .filter((idx) => idx >= 0)
      const currentPos = sameTypeIndices.findIndex((idx) => prev[idx]?.id === questionId)
      const targetPos = currentPos + direction
      if (currentPos < 0 || targetPos < 0 || targetPos >= sameTypeIndices.length) return prev

      const next = [...prev]
      const fromIdx = sameTypeIndices[currentPos]!
      const toIdx = sameTypeIndices[targetPos]!
      const temp = next[fromIdx]!
      next[fromIdx] = next[toIdx]!
      next[toIdx] = temp
      return next
    })
  }

  const handleDeleteQuestion = (questionId: string) => {
    setQuestions((prev) => prev.filter((item) => item.id !== questionId))
  }

  const handleUploadExerciseAudio = async (file: File | null) => {
    setFormError(null)
    if (!file) return
    try {
      validateAudioBeforeUpload(file)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Tệp âm thanh không hợp lệ.')
      return
    }
    setUploadingAudio(true)
    try {
      const refreshToken = async () => (await refreshSession()).accessToken
      const uploaded = await uploadAudioFile(
        file,
        accessToken,
        refreshToken,
        'exercises/listening'
      )
      setExerciseAudioUrl(uploaded.url)
      setExerciseAudioName(file.name)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể tải âm thanh lên.')
    } finally {
      setUploadingAudio(false)
      if (audioInputRef.current) audioInputRef.current.value = ''
    }
  }

  const handleSave = async (status: AdminExerciseStatus) => {
    if (saving) return
    if (!courseId) {
      const msg = 'Không xác định được khóa học để lưu bài tập.'
      setFormError(msg)
      setFormSuccess(null)
      return
    }
    const targetQuestions = getEffectiveQuestions()
    const error = validateExerciseBeforeSave(exerciseTitle, targetQuestions)
    if (error) {
      setFormError(error)
      setFormSuccess(null)
      return
    }

    const questionInputs: ExerciseQuestionInput[] = targetQuestions.map((q) => {
      if (q.type === 'multiple_choice') {
        return {
          question_type: 'multiple_choice',
          content: q.label.trim(),
          points: 10,
          ...(q.imageUrl?.trim() ? { image_url: q.imageUrl.trim() } : {}),
          ...(q.audioUrl?.trim() ? { audio_url: q.audioUrl.trim() } : {}),
          allow_multiple: q.allowMultiple,
          options: q.options.map((opt) => opt.trim()),
          correct_indices: q.correctIndices,
          ...(q.correctAnswerTranslation?.trim()
            ? { correct_answer_translation: q.correctAnswerTranslation.trim() }
            : {}),
        }
      }
      if (q.type === 'fill_blank') {
        return {
          question_type: 'fill_blank',
          content: q.label.trim(),
          points: 10,
          blanks: q.blanks.map((b) => ({
            accepted_answers: b.acceptedAnswers.map((a) => a.trim()).filter(Boolean),
            ...(b.translations?.some((t) => t.trim())
              ? { translations: b.translations.map((t) => t.trim()) }
              : {}),
          })),
          case_sensitive: q.caseSensitive,
          ...(q.audioUrl?.trim() ? { audio_url: q.audioUrl.trim() } : {}),
        }
      }
      if (q.type === 'writing') {
        return {
          question_type: 'writing',
          content: q.label.trim(),
          points: 10,
          ...(q.imageUrl?.trim() ? { image_url: q.imageUrl.trim() } : {}),
          ...(q.wordLimitMin.trim() ? { word_limit_min: Number(q.wordLimitMin.trim()) } : {}),
          ...(q.wordLimitMax.trim() ? { word_limit_max: Number(q.wordLimitMax.trim()) } : {}),
        }
      }
      if (q.type === 'matching') {
        return {
          question_type: 'matching',
          content: q.label.trim() || 'Nối cặp từ tương ứng',
          points: 10,
          pairs: q.pairs.map((p) => ({
            left: p.left.trim(),
            right: p.right.trim(),
            ...(p.leftImageUrl?.trim() ? { left_image_url: p.leftImageUrl.trim() } : {}),
            ...(p.leftAudioUrl?.trim() ? { left_audio_url: p.leftAudioUrl.trim() } : {}),
            ...(p.rightImageUrl?.trim() ? { right_image_url: p.rightImageUrl.trim() } : {}),
            ...(p.rightAudioUrl?.trim() ? { right_audio_url: p.rightAudioUrl.trim() } : {}),
          })),
        }
      }
      if (q.type === 'speaking') {
        return {
          question_type: 'speaking',
          content: q.label.trim(),
          points: 10,
          ...(q.imageUrl?.trim() ? { image_url: q.imageUrl.trim() } : {}),
          ...(q.sampleAudioUrl?.trim() ? { sample_audio_url: q.sampleAudioUrl.trim() } : {}),
          speaking_text: q.speakingText.trim(),
          grading_keywords: parseKeywordInput(q.keywordInput),
          ...(q.promptNote.trim() ? { prompt_note: q.promptNote.trim() } : {}),
        }
      }
      const tokens = splitSentenceTokens(q.sentence, q.splitMode)
      return {
        question_type: 'reorder',
        content: q.label.trim() || 'Sắp xếp câu',
        points: 10,
        sentence: q.sentence.trim(),
        split_mode: q.splitMode,
        correct_tokens: tokens,
        ...(q.imageUrl?.trim() ? { image_url: q.imageUrl.trim() } : {}),
        ...(q.audioUrl?.trim() ? { audio_url: q.audioUrl.trim() } : {}),
      }
    })

    // Kiểm tra thiết lập thời gian làm bài và hạn nộp trước khi lưu
    let parsedTimeLimit: number | null = null
    if (timeLimitEnabled) {
      const parsed = Number(timeLimitMinutes.trim())
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 600) {
        setFormError('Thời gian làm bài phải là số nguyên từ 1 đến 600 phút.')
        setFormSuccess(null)
        return
      }
      parsedTimeLimit = parsed
    }
    let parsedDueDate: string | null = null
    if (dueDateEnabled) {
      if (!dueDate.trim()) {
        setFormError('Vui lòng chọn ngày giờ hạn nộp bài.')
        setFormSuccess(null)
        return
      }
      const parsed = new Date(dueDate)
      if (Number.isNaN(parsed.getTime())) {
        setFormError('Hạn nộp bài không hợp lệ.')
        setFormSuccess(null)
        return
      }
      parsedDueDate = parsed.toISOString()
    }
    const trimmedAudioUrl = exerciseAudioUrl.trim()
    const trimmedReadingPassage = readingPassage.trim()

    const payload: SaveCourseExerciseInput = {
      title: exerciseTitle.trim(),
      description: null,
      time_limit_minutes: parsedTimeLimit,
      due_date: parsedDueDate,
      ...(trimmedAudioUrl ? { audio_url: trimmedAudioUrl } : {}),
      ...(trimmedReadingPassage ? { reading_passage: trimmedReadingPassage } : {}),
      max_score: 10,
      status,
      questions: questionInputs,
    }

    setSaving(true)
    setFormError(null)
    try {
      const refreshToken = async () => (await refreshSession()).accessToken
      const saved = savedExerciseId
        ? await exerciseApi.update(savedExerciseId, payload, accessToken, refreshToken)
        : await exerciseApi.createForCourse(courseId, payload, accessToken, refreshToken)

      setSavedExerciseId(saved.id)
      // Lưu thành công → xóa bản nháp autosave
      clearTeacherFormDraft(user?.id, courseId, 'new')
      setFormSuccess(
        status === 'published'
          ? 'Đã tạo bài tập cho khóa học thành công!'
          : 'Đã lưu bản nháp bài tập lên hệ thống.'
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể lưu bài tập lúc này.'
      setFormError(msg)
      setFormSuccess(null)
    } finally {
      setSaving(false)
    }
  }

  const courseDetailHref = courseId
    ? managementPath(`/admin/lessons?courseId=${encodeURIComponent(courseId)}`)
    : managementPath('/admin/courses')

  return (
    <div className="user-management-page-container">
      <Sidebar activeTab="khoa_hoc_bai_tap" onTabChange={navigateAdmin} />

      <div className="user-management-main-wrapper">
        <TopHeader
          breadcrumb={[
            { label: 'Hệ thống', href: managementPath('/admin/dashboard') },
            { label: 'Quản lý khóa học', href: managementPath('/admin/courses') },
            ...(courseName ? [{ label: courseName, href: courseDetailHref }] : []),
            { label: 'Tạo bài tập mới' },
          ]}
        />

        <main className="min-h-screen bg-[#F9FAFB] px-6 py-6 sm:px-8">
          <div className="mx-auto flex max-w-5xl flex-col gap-6 pb-16">
            {/* Top Card: Header + Exercise Title */}
            <section className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-2xs">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#17181C]">
                  Tạo bài tập mới
                </h1>
                {draftSavedAt && (
                  <p className="mt-1 text-[11px] font-medium text-emerald-700">
                    ✓ Đã tự lưu nháp lúc {formatDraftSavedAt(draftSavedAt)} — thoát trang không mất
                    bài
                  </p>
                )}
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-1 text-xs font-medium text-[#3D4046]">
                  <BookOpen className="size-3.5 text-[#C8102E]" aria-hidden />
                  <span>
                    Khóa học:{' '}
                    <strong className="font-bold text-[#17181C]">
                      {courseName || 'Chưa chọn khóa học'}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="mt-5 max-w-xl">
                <label
                  htmlFor="admin-exercise-title"
                  className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#6B7076]"
                >
                  Tên bài tập <span className="text-[#C8102E]">*</span>
                </label>
                <input
                  id="admin-exercise-title"
                  type="text"
                  value={exerciseTitle}
                  onChange={(e) => {
                    setExerciseTitle(e.target.value)
                    if (formError) setFormError(null)
                  }}
                  placeholder="VD: Bài tập thực hành 04: Connected Speech & Idiomatic Expressions"
                  className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-sm font-semibold text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:bg-white focus:ring-2 focus:ring-[#C8102E]/10"
                />
              </div>

              {/* Thiết lập chung: thời gian làm bài + hạn nộp */}
              <div className="mt-5 grid grid-cols-1 gap-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 sm:grid-cols-2">
                <div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-[#17181C]">
                    <input
                      type="checkbox"
                      checked={timeLimitEnabled}
                      onChange={(e) => setTimeLimitEnabled(e.target.checked)}
                      className="size-4 rounded border-[#D1D5DB] accent-[#C8102E]"
                    />
                    <Clock className="size-3.5 text-[#C8102E]" aria-hidden />
                    Giới hạn thời gian làm bài
                  </label>
                  {timeLimitEnabled && (
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={600}
                        value={timeLimitMinutes}
                        onChange={(e) => setTimeLimitMinutes(e.target.value)}
                        placeholder="VD: 20"
                        className="h-9 w-28 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#17181C] outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
                      />
                      <span className="text-xs text-[#6B7076]">phút — hết giờ hệ thống tự động nộp bài</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-[#17181C]">
                    <input
                      type="checkbox"
                      checked={dueDateEnabled}
                      onChange={(e) => setDueDateEnabled(e.target.checked)}
                      className="size-4 rounded border-[#D1D5DB] accent-[#C8102E]"
                    />
                    Hạn nộp bài
                  </label>
                  {dueDateEnabled && (
                    <div className="mt-2">
                      <input
                        type="datetime-local"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="h-9 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#17181C] outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
                      />
                      <span className="ml-2 text-xs text-[#6B7076]">nộp trễ hạn sẽ bị đánh dấu</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Audio Listening cấp bài tập — chỉ hiện khi có câu hỏi dạng nghe được */}
              {showAudioCard && (
              <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#17181C]">
                  <Headphones className="size-3.5 text-[#C8102E]" aria-hidden />
                  Audio của bài tập (Listening) — tuỳ chọn
                </label>
                <p className="mt-1 text-[11px] text-[#6B7076]">
                  Tải file audio lên (tối đa 10MB) hoặc dán link Google Drive. Học viên được nghe
                  không giới hạn lần khi làm bài.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => void handleUploadExerciseAudio(e.target.files?.[0] ?? null)}
                  />
                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    disabled={uploadingAudio}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 text-xs font-semibold text-[#17181C] transition-colors hover:border-[#C8102E] hover:bg-[#FEF1F2] hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {uploadingAudio ? (
                      <LoaderCircle className="size-3.5 animate-spin" />
                    ) : (
                      <Upload className="size-3.5" />
                    )}
                    {uploadingAudio ? 'Đang tải lên…' : 'Tải file audio lên'}
                  </button>
                  <span className="text-[11px] text-[#9CA3AF]">hoặc</span>
                  <input
                    type="url"
                    value={exerciseAudioUrl}
                    onChange={(e) => {
                      setExerciseAudioUrl(e.target.value)
                      if (e.target.value.trim()) setExerciseAudioName('')
                    }}
                    placeholder="Dán link chia sẻ Google Drive..."
                    className="h-9 min-w-0 flex-1 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
                  />
                </div>
                {exerciseAudioName && (
                  <p className="mt-1.5 text-[11px] font-semibold text-emerald-700">
                    Đã tải lên: {exerciseAudioName}
                  </p>
                )}
              </div>
              )}

              {/* Nội dung bài đọc Reading — chỉ hiện khi có trắc nghiệm/điền từ */}
              {showReadingCard && (
              <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                <label
                  htmlFor="tao-ex-reading-passage"
                  className="block text-xs font-bold text-[#17181C]"
                >
                  Nội dung bài đọc (Reading) — tuỳ chọn
                </label>
                <p className="mt-1 text-[11px] text-[#6B7076]">
                  Nhập/dán đoạn văn tiếng Anh. Học viên đọc bài và trả lời trắc nghiệm/điền từ bên
                  dưới; có thể bôi đen (highlight) khi làm bài và lần sau xem lại vẫn thấy.
                </p>
                <textarea
                  id="tao-ex-reading-passage"
                  rows={6}
                  maxLength={20000}
                  value={readingPassage}
                  onChange={(e) => setReadingPassage(e.target.value)}
                  placeholder="VD: The Rise of Remote Work — Over the past three years, remote work has transformed..."
                  className="mt-2 w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-xs font-medium leading-relaxed text-[#17181C] outline-none placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
                />
                <span className="mt-1 block text-right text-[10.5px] text-[#9CA3AF]">
                  {readingPassage.length}/20000 ký tự
                </span>
              </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-[#FEF1F2] px-3.5 py-2.5 text-xs font-semibold text-[#C8102E]"
                >
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {formSuccess && (
                <div
                  role="status"
                  className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700"
                >
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>{formSuccess}</span>
                </div>
              )}
            </section>

            {/* Question Type Selector */}
            <section aria-labelledby="question-type-heading">
              <h2
                id="question-type-heading"
                className="mb-3 text-[11px] font-bold uppercase tracking-wider text-[#6B7076]"
              >
                Chọn dạng câu hỏi cần tạo
              </h2>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {QUESTION_TYPE_OPTIONS.map((opt) => {
                  const isSelected = opt.implemented && selectedType === opt.type

                  if (!opt.implemented) {
                    return (
                      <div
                        key={opt.type}
                        aria-disabled="true"
                        className="flex cursor-not-allowed flex-col justify-between rounded-2xl border border-[#E5E7EB] bg-white/75 p-4 opacity-65"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-[#3D4046]">{opt.title}</span>
                            <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[10px] font-semibold text-[#6B7076]">
                              Chưa triển khai
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[#6B7076]">
                            {opt.description}
                          </p>
                        </div>
                      </div>
                    )
                  }

                  const countForTab = questions.filter((q) => q.type === opt.type).length

                  return (
                    <button
                      key={opt.type}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => handleSelectQuestionType(opt.type as ImplementedQuestionType)}
                      className={`flex cursor-pointer flex-col justify-between rounded-2xl border p-4 text-left transition-all ${
                        isSelected
                          ? 'border-[#C8102E] bg-[#FEF1F2] shadow-2xs ring-1 ring-[#C8102E]/20'
                          : 'border-[#E5E7EB] bg-white hover:border-[#C8102E]/50 hover:bg-[#FEF1F2]/30'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-sm font-bold ${
                              isSelected ? 'text-[#C8102E]' : 'text-[#17181C]'
                            }`}
                          >
                            {opt.title}
                          </span>
                          {countForTab > 0 && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                isSelected
                                  ? 'bg-[#C8102E] text-white'
                                  : 'bg-[#F3F4F6] text-[#6B7076]'
                              }`}
                            >
                              {countForTab} câu
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#6B7076]">
                          {opt.description}
                        </p>
                      </div>
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Questions Area for Active Tab ONLY */}
            {selectedType === 'sentence_order' ? (
              <section
                className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-2xs"
                role="tabpanel"
                aria-label="Danh sách câu sắp xếp"
              >
                <div className="mb-5 flex items-center justify-between gap-3 border-b border-[#F3F4F6] pb-4">
                  <h3 className="text-base font-extrabold text-[#17181C]">Sắp xếp câu</h3>
                  <span className="rounded-full bg-[#FEF1F2] px-2.5 py-1 text-xs font-bold text-[#C8102E]">
                    {visibleQuestions.length} câu
                  </span>
                </div>

                <div className="space-y-5">
                  {visibleQuestions.map((question, index) => {
                    if (question.type !== 'sentence_order') return null
                    return (
                      <div
                        key={question.id}
                        className="rounded-2xl border border-[#E5E7EB] bg-white p-4"
                      >
                        <div className="mb-3 flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveQuestion(question.id, -1)}
                            disabled={index === 0}
                            title="Di chuyển lên"
                            aria-label={`Di chuyển câu ${index + 1} lên`}
                            className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#3D4046] transition-colors hover:border-[#C8102E] hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleMoveQuestion(question.id, 1)}
                            disabled={index === visibleQuestions.length - 1}
                            title="Di chuyển xuống"
                            aria-label={`Di chuyển câu ${index + 1} xuống`}
                            className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#3D4046] transition-colors hover:border-[#C8102E] hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(question.id)}
                            title={`Xóa câu ${index + 1}`}
                            aria-label={`Xóa câu ${index + 1}`}
                            className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7076] transition-colors hover:border-[#C8102E] hover:bg-[#FEF1F2] hover:text-[#C8102E]"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>

                        <SentenceOrderQuestionForm
                          question={question}
                          onChange={handleUpdateQuestion}
                        />
                      </div>
                    )
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => handleAddQuestion('sentence_order')}
                  className="mt-5 flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] text-xs font-bold text-[#3D4046] transition-colors hover:border-[#C8102E] hover:bg-[#FEF1F2]/50 hover:text-[#C8102E]"
                >
                  <Plus className="size-4" />
                  <span>Thêm câu hỏi sắp xếp câu</span>
                </button>
              </section>
            ) : (
              <section className="space-y-4" role="tabpanel" aria-label="Danh sách câu hỏi">
                {visibleQuestions.map((question, index) => {
                  if (question.type === 'sentence_order') return null
                  const placeholder =
                    question.type === 'multiple_choice'
                      ? 'Nhập nội dung câu hỏi trắc nghiệm...'
                      : question.type === 'fill_blank'
                        ? 'VD: She gave a very __ explanation. (gõ __ hoặc Ctrl + Space để tạo ô trống)'
                        : question.type === 'speaking'
                          ? 'Tên câu hỏi Speaking, ví dụ: My hobby'
                          : question.type === 'writing'
                            ? 'Nhập đề bài viết (Writing)... VD: Describe your hometown in 150–250 words.'
                            : 'VD: Nối thành ngữ'
                  return (
                    <article
                      key={question.id}
                      className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-2xs"
                    >
                      {/* Question Card Header */}
                      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#F3F4F6] pb-4">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="shrink-0 text-sm font-extrabold text-[#C8102E]">
                            Câu {index + 1}:
                          </span>
                          <input
                            type="text"
                            value={question.label}
                            onChange={(e) => handleLabelChange(question.id, e.target.value)}
                            onKeyDown={(e) => {
                              if (question.type !== 'fill_blank' || !isInsertBlankShortcut(e)) return
                              e.preventDefault()
                              const input = e.currentTarget
                              const { value, cursor } = insertBlankAt(
                                input.value,
                                input.selectionStart ?? input.value.length,
                                input.selectionEnd ?? input.value.length
                              )
                              handleLabelChange(question.id, value)
                              requestAnimationFrame(() => input.setSelectionRange(cursor, cursor))
                            }}
                            aria-label={question.type === 'speaking' ? 'Tên câu hỏi Speaking' : `Nội dung câu ${index + 1}`}
                            placeholder={placeholder}
                            className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-bold text-[#17181C] outline-none transition-colors hover:border-[#E5E7EB] hover:bg-[#F9FAFB] focus:border-[#C8102E] focus:bg-white"
                          />
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveQuestion(question.id, -1)}
                            disabled={index === 0}
                            title="Di chuyển lên"
                            aria-label={`Di chuyển câu ${index + 1} lên`}
                            className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#3D4046] transition-colors hover:border-[#C8102E] hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleMoveQuestion(question.id, 1)}
                            disabled={index === visibleQuestions.length - 1}
                            title="Di chuyển xuống"
                            aria-label={`Di chuyển câu ${index + 1} xuống`}
                            className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#3D4046] transition-colors hover:border-[#C8102E] hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(question.id)}
                            title={`Xóa câu ${index + 1}`}
                            aria-label={`Xóa câu ${index + 1}`}
                            className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#6B7076] transition-colors hover:border-[#C8102E] hover:bg-[#FEF1F2] hover:text-[#C8102E]"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>

                      {question.type === 'multiple_choice' && (
                        <MultipleChoiceQuestionForm
                          question={question}
                          onChange={handleUpdateQuestion}
                        />
                      )}

                      {question.type === 'fill_blank' && (
                        <FillBlankQuestionForm
                          question={question}
                          onChange={handleUpdateQuestion}
                        />
                      )}

                      {question.type === 'matching' && (
                        <MatchingQuestionForm
                          question={question}
                          onChange={handleUpdateQuestion}
                        />
                      )}

                      {question.type === 'speaking' && (
                        <SpeakingQuestionForm
                          question={question}
                          onChange={handleUpdateQuestion}
                        />
                      )}

                      {question.type === 'writing' && (
                        <WritingQuestionForm
                          question={question}
                          onChange={handleUpdateQuestion}
                        />
                      )}
                    </article>
                  )
                })}

                <button
                  type="button"
                  onClick={() => handleAddQuestion(selectedType)}
                  className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-[#D1D5DB] bg-white text-xs font-bold text-[#3D4046] transition-colors hover:border-[#C8102E] hover:bg-[#FEF1F2]/50 hover:text-[#C8102E]"
                >
                  <Plus className="size-4" />
                  <span>
                    {selectedType === 'multiple_choice'
                      ? 'Thêm câu hỏi trắc nghiệm'
                      : selectedType === 'fill_blank'
                        ? 'Thêm câu hỏi điền từ'
                        : selectedType === 'speaking'
                          ? 'Thêm câu hỏi Speaking'
                          : selectedType === 'writing'
                            ? 'Thêm đề bài viết'
                            : 'Thêm câu hỏi nối cặp'}
                  </span>
                </button>
              </section>
            )}

            {/* Bottom Submit Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-white px-6 py-4 shadow-2xs">
              <div className="min-w-0 flex-1">
                {formError && (
                  <p role="alert" className="flex items-center gap-1.5 text-xs font-semibold text-rose-600">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{formError}</span>
                  </p>
                )}
                {!formError && formSuccess && (
                  <p role="status" className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="size-4 shrink-0" />
                    <span>{formSuccess}</span>
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave('published')}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#C8102E] px-5 text-xs font-bold text-white shadow-[0_2px_8px_rgba(200,16,46,0.25)] transition-colors hover:bg-[#A30D26] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving && <LoaderCircle className="size-4 animate-spin" />}
                <span>{saving ? 'Đang tạo bài tập…' : 'Tạo bài tập'}</span>
              </button>
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}
