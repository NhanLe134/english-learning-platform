import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Check,
  CheckSquare,
  ChevronDown,
  CircleDot,
  ClipboardList,
  Clock,
  LoaderCircle,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { uploadAudioFile, validateAudioBeforeUpload } from '../../../services/uploadApi'
import {
  clearTeacherFormDraft,
  formatDraftSavedAt,
  readTeacherFormDraft,
  writeTeacherFormDraft,
} from '../services/teacherFormDraft'
import type {
  CourseExerciseDetail,
  CourseExerciseQuestionType,
  ExerciseQuestionInput,
  ExerciseStatus,
  ReorderSplitMode,
  SaveCourseExerciseInput,
} from '../types'
import { MatchingQuestionForm } from '../tao_bai_tap/components/MatchingQuestionForm'
import { SentenceOrderQuestionForm } from '../tao_bai_tap/components/SentenceOrderQuestionForm'
import { SpeakingQuestionForm } from '../tao_bai_tap/components/SpeakingQuestionForm'
import { WritingQuestionForm } from '../tao_bai_tap/components/WritingQuestionForm'
import { countBlanks, insertBlankAt, isInsertBlankShortcut, syncBlanksWithContent } from '../fillBlank'
import { orderSectionsAndQuestions, sectionPosition } from '../sectionOrder'
import { MultipleChoiceMediaEditor } from './MultipleChoiceMediaEditor'
import {
  createLocalId,
  shuffleTokens,
  parseKeywordInput,
  splitSentenceTokens,
  type MatchingPairItem as DraftMatchingPair,
} from '../tao_bai_tap/types'

interface ExerciseEditorDrawerProps {
  exercise: CourseExerciseDetail | null
  saving: boolean
  onClose: () => void
  onSubmit: (input: SaveCourseExerciseInput) => Promise<void>
}

function resolveCourseIdFromUrl(): string {
  return new URLSearchParams(window.location.search).get('courseId') ?? ''
}

/** Khôi phục danh sách câu hỏi đã autosave (kiểm tra shape trước khi dùng). */
function toDraftQuestionsFromStored(stored: unknown): DraftQuestion[] | null {
  if (!Array.isArray(stored) || stored.length === 0) return null
  const valid = stored.every(
    (item) =>
      item &&
      typeof item === 'object' &&
      typeof (item as { localId?: unknown }).localId === 'string' &&
      typeof (item as { question_type?: unknown }).question_type === 'string'
  )
  return valid ? (stored as DraftQuestion[]) : null
}

interface DraftMultipleChoiceQuestion {
  localId: string
  question_type: 'multiple_choice'
  content: string
  points: string
  imageUrl?: string
  audioUrl?: string
  allow_multiple: boolean
  options: string[]
  correct_indices: number[]
  sectionId?: string
}

interface DraftFillBlankItem {
  accepted_answers: string[]
  draftInput: string
}

interface DraftFillBlankQuestion {
  localId: string
  question_type: 'fill_blank'
  content: string
  points: string
  case_sensitive: boolean
  blanks: DraftFillBlankItem[]
  sectionId?: string
}

/** Card phần Listening (kèm audio) hoặc Reading (kèm bài đọc) trong danh sách câu hỏi */
interface DraftSection {
  id: string
  kind: 'listening' | 'reading'
  audioUrl?: string
  audioName?: string
  readingPassage: string
  /** Số câu hỏi tự do đứng trước phần này (xem sectionOrder.ts) */
  position?: number
}

interface DraftMatchingQuestion {
  localId: string
  question_type: 'matching'
  content: string
  points: string
  pairs: DraftMatchingPair[]
  sectionId?: string
}

interface DraftReorderQuestion {
  localId: string
  question_type: 'reorder'
  content: string
  points: string
  sentence: string
  split_mode: ReorderSplitMode
  shuffled_tokens: string[]
  image_url?: string
  audio_url?: string
  sectionId?: string
}

interface DraftSpeakingQuestion {
  localId: string
  question_type: 'speaking'
  content: string
  points: string
  image_url?: string
  sample_audio_url?: string
  speakingText: string
  keywordInput: string
  prompt_note: string
  sectionId?: string
}

interface DraftWritingQuestion {
  localId: string
  question_type: 'writing'
  content: string
  points: string
  image_url?: string
  word_limit_min: string
  word_limit_max: string
  sectionId?: string
}

type DraftQuestion =
  | DraftMultipleChoiceQuestion
  | DraftFillBlankQuestion
  | DraftMatchingQuestion
  | DraftReorderQuestion
  | DraftSpeakingQuestion
  | DraftWritingQuestion

function createEmptyMcQuestion(seed: number): DraftMultipleChoiceQuestion {
  return {
    localId: `mc-${Date.now()}-${seed}`,
    question_type: 'multiple_choice',
    content: '',
    points: '1',
    allow_multiple: false,
    options: ['', '', '', ''],
    correct_indices: [0],
  }
}

function createEmptyFillBlankQuestion(seed: number): DraftFillBlankQuestion {
  return {
    localId: `fb-${Date.now()}-${seed}`,
    question_type: 'fill_blank',
    content: '',
    points: '1',
    case_sensitive: false,
    blanks: [{ accepted_answers: [], draftInput: '' }],
  }
}

function createEmptyMatchingDraft(seed: number): DraftMatchingQuestion {
  return {
    localId: `mt-${Date.now()}-${seed}`,
    question_type: 'matching',
    content: 'Nối cặp từ tương ứng',
    points: '1',
    pairs: [
      { id: createLocalId('pair'), left: '', right: '' },
      { id: createLocalId('pair'), left: '', right: '' },
    ],
  }
}

function createEmptyReorderDraft(seed: number): DraftReorderQuestion {
  return {
    localId: `ro-${Date.now()}-${seed}`,
    question_type: 'reorder',
    content: 'Sắp xếp câu',
    points: '1',
    sentence: '',
    split_mode: 'word',
    shuffled_tokens: [],
  }
}

function createEmptyWritingDraft(seed: number): DraftWritingQuestion {
  return {
    localId: `wr-${Date.now()}-${seed}`,
    question_type: 'writing',
    content: '',
    points: '1',
    word_limit_min: '150',
    word_limit_max: '250',
  }
}

function createEmptySpeakingDraft(seed: number): DraftSpeakingQuestion {
  return {
    localId: `sp-${Date.now()}-${seed}`,
    question_type: 'speaking',
    content: '',
    points: '1',
    speakingText: '',
    keywordInput: '',
    prompt_note: '',
  }
}

function toDraftQuestions(detail: CourseExerciseDetail | null): DraftQuestion[] {
  if (!detail || detail.questions.length === 0) {
    return [createEmptyMcQuestion(1)]
  }
  return detail.questions.map((q, idx) => {
    if (q.question_type === 'multiple_choice') {
      return {
        localId: q.id || `mc-init-${idx}`,
        question_type: 'multiple_choice',
        content: q.content,
        points: String(q.points ?? 1),
        imageUrl: q.image_url,
        audioUrl: q.audio_url,
        allow_multiple: q.allow_multiple,
        options: q.options.length >= 2 ? [...q.options] : ['', ''],
        correct_indices: q.correct_indices ? [...q.correct_indices] : [0],
        ...(q.section_id ? { sectionId: q.section_id } : {}),
      }
    }
    if (q.question_type === 'matching') {
      const pairs =
        q.pairs && q.pairs.length >= 2
          ? q.pairs.map((p) => ({
              id: p.id,
              left: p.left,
              right: p.right,
              leftImageUrl: p.left_image_url,
              leftAudioUrl: p.left_audio_url,
              rightImageUrl: p.right_image_url,
              rightAudioUrl: p.right_audio_url,
            }))
          : [
              { id: createLocalId('pair'), left: '', right: '' },
              { id: createLocalId('pair'), left: '', right: '' },
            ]
      return {
        localId: q.id || `mt-init-${idx}`,
        question_type: 'matching',
        content: q.content || 'Nối cặp từ tương ứng',
        points: String(q.points ?? 1),
        pairs,
      }
    }
    if (q.question_type === 'reorder') {
      const sentence = q.sentence ?? (q.correct_tokens ?? []).join(' ')
      const tokens =
        q.correct_tokens && q.correct_tokens.length > 0
          ? q.correct_tokens
          : splitSentenceTokens(sentence, q.split_mode)
      return {
        localId: q.id || `ro-init-${idx}`,
        question_type: 'reorder',
        content: q.content || 'Sắp xếp câu',
        points: String(q.points ?? 1),
        sentence,
        split_mode: q.split_mode,
        shuffled_tokens: shuffleTokens(tokens),
        image_url: q.image_url,
        audio_url: q.audio_url,
      }
    }
    if (q.question_type === 'speaking') {
      return {
        localId: q.id || `sp-init-${idx}`,
        question_type: 'speaking',
        content: q.content,
        points: String(q.points ?? 1),
        image_url: q.image_url,
        sample_audio_url: q.sample_audio_url,
        speakingText: q.speaking_text ?? '',
        keywordInput: q.grading_keywords?.join(', ') ?? '',
        prompt_note: q.prompt_note ?? '',
      }
    }
    if (q.question_type === 'writing') {
      return {
        localId: q.id || `wr-init-${idx}`,
        question_type: 'writing',
        content: q.content,
        points: String(q.points ?? 1),
        image_url: q.image_url,
        word_limit_min: q.word_limit_min !== undefined ? String(q.word_limit_min) : '',
        word_limit_max: q.word_limit_max !== undefined ? String(q.word_limit_max) : '',
      }
    }
    const blanks = (q.blanks && q.blanks.length > 0 ? q.blanks : [{ accepted_answers: [] }]).map(
      (b) => ({
        accepted_answers: [...b.accepted_answers],
        draftInput: '',
      })
    )
    return {
      localId: q.id || `fb-init-${idx}`,
      question_type: 'fill_blank',
      content: q.content,
      points: String(q.points ?? 1),
      case_sensitive: Boolean(q.case_sensitive),
      blanks,
      ...(q.section_id ? { sectionId: q.section_id } : {}),
    }
  })
}

function optionLabel(index: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  if (index < letters.length) return letters[index] ?? String(index + 1)
  return `${Math.floor(index / 26)}${letters[index % 26] ?? ''}`
}

function splitTotalScoreEvenly(totalScore: number, count: number): number[] {
  if (count <= 0 || !Number.isFinite(totalScore) || totalScore <= 0) return []
  const totalCents = Math.round(totalScore * 100)
  const baseCents = Math.floor(totalCents / count)
  const remainder = totalCents - baseCents * count
  return Array.from({ length: count }, (_, idx) => {
    const extra = idx >= count - remainder ? 1 : 0
    return (baseCents + extra) / 100
  })
}

const inputClass =
  'h-[38px] w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 text-xs font-medium text-ink-900 placeholder:font-normal placeholder:text-ink-400 outline-none focus:border-brand-600 focus:bg-white focus:ring-1 focus:ring-brand-600'

export function ExerciseEditorDrawer({
  exercise,
  saving,
  onClose,
  onSubmit,
}: ExerciseEditorDrawerProps) {
  const isEdit = exercise !== null
  const { accessToken, refreshSession, user } = useAuth()
  const courseId = resolveCourseIdFromUrl()
  const draftFormId = isEdit ? exercise?.id ?? '' : 'new'

  // Chỉ khôi phục autosave khi tạo mới — khi sửa bài có sẵn thì lấy dữ liệu từ server
  const savedDraft = isEdit
    ? null
    : readTeacherFormDraft<{
        title: string
        description: string
        status: ExerciseStatus
        questions: unknown
        timeLimitEnabled: boolean
        timeLimitMinutes: string
        dueDateEnabled: boolean
        dueDate: string
        exerciseAudioUrl: string
        readingPassage: string
        sections: unknown
        savedAt: string
      }>(user?.id, courseId, draftFormId)
  const restoredQuestions = savedDraft ? toDraftQuestionsFromStored(savedDraft.questions) : null

  const [title, setTitle] = useState(savedDraft?.title ?? exercise?.title ?? '')
  const [description, setDescription] = useState(
    savedDraft?.description ?? exercise?.description ?? ''
  )
  const [status, setStatus] = useState<ExerciseStatus>(
    savedDraft?.status ?? exercise?.status ?? 'published'
  )
  const [questions, setQuestions] = useState<DraftQuestion[]>(() =>
    restoredQuestions ?? toDraftQuestions(exercise)
  )
  const [draftSavedAt, setDraftSavedAt] = useState(savedDraft?.savedAt)

  // Thiết lập chung: thời gian làm bài, hạn nộp, audio Listening, bài đọc Reading
  const [timeLimitEnabled, setTimeLimitEnabled] = useState(
    savedDraft?.timeLimitEnabled ?? exercise?.time_limit_minutes != null
  )
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(
    savedDraft?.timeLimitMinutes ??
      (exercise?.time_limit_minutes != null ? String(exercise.time_limit_minutes) : '')
  )
  const [dueDateEnabled, setDueDateEnabled] = useState(
    savedDraft?.dueDateEnabled ?? Boolean(exercise?.due_date)
  )
  const [dueDate, setDueDate] = useState(
    savedDraft?.dueDate ?? (exercise?.due_date ? exercise.due_date.slice(0, 16) : '')
  )
  // Card Audio/Reading độc lập đã chuyển vào các card Listening/Reading trong danh sách câu hỏi
  // (biến legacyExerciseAudioUrl/legacyReadingPassage được suy ra từ sections khi lưu)

  // Các phần Listening/Reading (cho phép nhiều card mỗi loại).
  // Bài cũ (chỉ có audio_url / reading_passage ở mức bài tập) được chuyển thành 1 card tương ứng.
  const [sections, setSections] = useState<DraftSection[]>(() => {
    if (savedDraft?.sections && Array.isArray(savedDraft.sections) && savedDraft.sections.length > 0) {
      return savedDraft.sections as DraftSection[]
    }
    const fromDetail = (exercise?.sections ?? []).map((s) => ({
      id: s.id,
      kind: s.kind,
      ...(s.audio_url ? { audioUrl: s.audio_url } : {}),
      readingPassage: s.reading_passage ?? '',
      ...(s.position !== undefined ? { position: s.position } : {}),
    }))
    if (fromDetail.length > 0) return fromDetail
    // Bài cũ: 1 audio / 1 bài đọc ở mức bài tập
    const legacy: DraftSection[] = []
    if (exercise?.audio_url) {
      legacy.push({
        id: createLocalId('sec-listening'),
        kind: 'listening',
        audioUrl: exercise.audio_url,
        readingPassage: '',
      })
    }
    if (exercise?.reading_passage) {
      legacy.push({
        id: createLocalId('sec-reading'),
        kind: 'reading',
        readingPassage: exercise.reading_passage,
      })
    }
    return legacy
  })
  const [uploadingSectionId, setUploadingSectionId] = useState<string | null>(null)
  // Ref ô chọn file audio theo từng phần Listening (Map sectionId -> input element)
  const sectionAudioInputRefs = useRef<Map<string, HTMLInputElement>>(new Map())
  const [validationError, setValidationError] = useState<string | null>(null)
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const addMenuRef = useRef<HTMLDivElement>(null)
  const questionCardRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const pendingScrollIdRef = useRef<string | null>(null)

  useEffect(() => {
    const targetId = pendingScrollIdRef.current
    if (!targetId) return
    pendingScrollIdRef.current = null
    const node = questionCardRefs.current.get(targetId)
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' })
      const textarea = node.querySelector('textarea')
      textarea?.focus({ preventScroll: true })
    }
  }, [questions, sections])

  useEffect(() => {
    if (!addMenuOpen) return
    const handleOutsideClick = (event: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(event.target as Node)) {
        setAddMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [addMenuOpen])

  const addQuestion = (type: CourseExerciseQuestionType) => {
    setQuestions((prev) => {
      const seed = prev.length + 1
      const nextQuestion =
        type === 'multiple_choice'
          ? createEmptyMcQuestion(seed)
          : type === 'fill_blank'
            ? createEmptyFillBlankQuestion(seed)
            : type === 'matching'
              ? createEmptyMatchingDraft(seed)
              : type === 'speaking'
                ? createEmptySpeakingDraft(seed)
                : type === 'writing'
                  ? createEmptyWritingDraft(seed)
                  : createEmptyReorderDraft(seed)
      pendingScrollIdRef.current = nextQuestion.localId
      return [...prev, nextQuestion]
    })
    setAddMenuOpen(false)
  }

  const addSection = (kind: 'listening' | 'reading') => {
    // Phần mới nằm cuối bài: sau mọi câu hỏi tự do hiện có (và sau các phần đã thêm trước).
    const next: DraftSection = {
      id: createLocalId(`sec-${kind}`),
      kind,
      readingPassage: '',
      position: questions.filter((q) => !q.sectionId).length,
    }
    setSections((prev) => [...prev, next])
    pendingScrollIdRef.current = next.id
    setAddMenuOpen(false)
  }

  const updateSection = (sectionId: string, patch: Partial<DraftSection>) => {
    setSections((prev) =>
      prev.map((s) => (s.id === sectionId ? { ...s, ...patch } : s))
    )
  }

  const removeSection = (sectionId: string) => {
    const removedIndex = sections.findIndex((s) => s.id === sectionId)
    const removed = sections[removedIndex]
    if (!removed) return
    // Câu hỏi thuộc phần bị xóa trở thành câu hỏi tự do (không mất nội dung),
    // đặt đúng vào chỗ của phần đó; các phần phía sau lùi vị trí tương ứng.
    const freed = questions
      .filter((q) => q.sectionId === sectionId)
      .map((q) => ({ ...q, sectionId: undefined }))
    const freeQuestions = questions.filter((q) => !q.sectionId)
    const slot = Math.min(sectionPosition(removed), freeQuestions.length)
    const nextFree = [...freeQuestions.slice(0, slot), ...freed, ...freeQuestions.slice(slot)]
    const inSections = questions.filter((q) => q.sectionId && q.sectionId !== sectionId)

    setQuestions([...inSections, ...nextFree])
    setSections((prev) =>
      prev
        .filter((s) => s.id !== sectionId)
        .map((s) => {
          const pos = Math.min(sectionPosition(s), freeQuestions.length)
          const comesAfter =
            pos > slot || (pos === slot && prev.indexOf(s) > removedIndex)
          return comesAfter ? { ...s, position: pos + freed.length } : s
        })
    )
  }

  const addQuestionInSection = (sectionId: string, type: 'multiple_choice' | 'fill_blank') => {
    setQuestions((prev) => {
      const seed = prev.length + 1
      const nextQuestion =
        type === 'multiple_choice' ? createEmptyMcQuestion(seed) : createEmptyFillBlankQuestion(seed)
      const withSection: DraftQuestion = { ...nextQuestion, sectionId }
      pendingScrollIdRef.current = nextQuestion.localId
      // Chèn ngay sau câu cuối cùng cùng phần (nếu có) để giữ thứ tự
      const lastIdx = prev.map((q) => q.sectionId === sectionId).lastIndexOf(true)
      if (lastIdx === -1) return [...prev, withSection]
      const next = [...prev]
      next.splice(lastIdx + 1, 0, withSection)
      return next
    })
  }

  const handleUploadSectionAudio = async (sectionId: string, file: File | null) => {
    if (!file) return
    setValidationError(null)
    try {
      validateAudioBeforeUpload(file)
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Tệp âm thanh không hợp lệ.')
      return
    }
    setUploadingSectionId(sectionId)
    try {
      const refreshToken = async () => (await refreshSession()).accessToken
      const uploaded = await uploadAudioFile(file, accessToken, refreshToken, 'exercises/listening')
      updateSection(sectionId, { audioUrl: uploaded.url, audioName: file.name })
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Không thể tải âm thanh lên.')
    } finally {
      setUploadingSectionId(null)
      const input = sectionAudioInputRefs.current.get(sectionId)
      if (input) input.value = ''
    }
  }

  const addSameTypeAsLatest = () => {
    const latestType = questions[questions.length - 1]?.question_type ?? 'multiple_choice'
    addQuestion(latestType)
  }

  const changeQuestionType = (localId: string, nextType: CourseExerciseQuestionType) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.localId !== localId || q.question_type === nextType) return q
        if (nextType === 'multiple_choice') {
          return {
            localId: q.localId,
            question_type: 'multiple_choice',
            content: q.content,
            points: q.points,
            allow_multiple: false,
            options: ['', '', '', ''],
            correct_indices: [0],
            ...(q.sectionId ? { sectionId: q.sectionId } : {}),
          }
        }
        if (nextType === 'matching') {
          return {
            localId: q.localId,
            question_type: 'matching',
            content: q.content.trim() || 'Nối cặp từ tương ứng',
            points: q.points,
            pairs: [
              { id: createLocalId('pair'), left: '', right: '' },
              { id: createLocalId('pair'), left: '', right: '' },
            ],
          }
        }
        if (nextType === 'reorder') {
          return {
            localId: q.localId,
            question_type: 'reorder',
            content: q.content.trim() || 'Sắp xếp câu',
            points: q.points,
            sentence: '',
            split_mode: 'word',
            shuffled_tokens: [],
          }
        }
        if (nextType === 'speaking') {
          return {
            localId: q.localId,
            question_type: 'speaking',
            content: q.content,
            points: q.points,
            speakingText: '',
            keywordInput: '',
            prompt_note: '',
          }
        }
        if (nextType === 'writing') {
          return {
            localId: q.localId,
            question_type: 'writing',
            content: q.content,
            points: q.points,
            word_limit_min: '150',
            word_limit_max: '250',
          }
        }
        const blankMatches = countBlanks(q.content)
        const blankCount = Math.max(1, blankMatches)
        return {
          localId: q.localId,
          question_type: 'fill_blank',
          content: q.content,
          points: q.points,
          case_sensitive: false,
          blanks: Array.from({ length: blankCount }, () => ({
            accepted_answers: [],
            draftInput: '',
          })),
          ...(q.sectionId ? { sectionId: q.sectionId } : {}),
        }
      })
    )
  }

  const removeQuestion = (localId: string) => {
    if (questions.length <= 1) return
    // Xoá một câu tự do thì các phần đứng sau nó lùi lên một vị trí
    const freeIndex = questions.filter((q) => !q.sectionId).findIndex((q) => q.localId === localId)
    if (freeIndex !== -1) {
      setSections((prev) =>
        prev.map((s) =>
          sectionPosition(s) > freeIndex ? { ...s, position: sectionPosition(s) - 1 } : s
        )
      )
    }
    setQuestions((prev) => (prev.length <= 1 ? prev : prev.filter((q) => q.localId !== localId)))
  }

  const updateQuestion = (localId: string, updater: (q: DraftQuestion) => DraftQuestion) => {
    setQuestions((prev) => prev.map((q) => (q.localId === localId ? updater(q) : q)))
  }

  /** Đổi nội dung câu hỏi; với dạng Điền từ thì ô đáp án tự khớp theo các `__` trong câu. */
  const setQuestionContent = (localId: string, content: string) => {
    updateQuestion(localId, (q) =>
      q.question_type === 'fill_blank'
        ? {
            ...q,
            content,
            blanks: syncBlanksWithContent(q.content, content, q.blanks, () => ({
              accepted_answers: [],
              draftInput: '',
            })),
          }
        : { ...q, content }
    )
  }

  const addBlankAnswer = (questionId: string, blankIdx: number) => {
    updateQuestion(questionId, (q) => {
      if (q.question_type !== 'fill_blank') return q
      const nextBlanks = q.blanks.map((blank, idx) => {
        if (idx !== blankIdx) return blank
        const candidate = blank.draftInput.trim()
        if (!candidate) return blank
        const exists = blank.accepted_answers.some(
          (item) => item.toLowerCase() === candidate.toLowerCase()
        )
        if (exists) {
          return { ...blank, draftInput: '' }
        }
        return {
          accepted_answers: [...blank.accepted_answers, candidate],
          draftInput: '',
        }
      })
      return { ...q, blanks: nextBlanks }
    })
  }

  // #4 Autosave nháp giáo viên (chỉ khi tạo mới): refresh/đóng drawer không mất bài đang soạn
  useEffect(() => {
    if (isEdit) return
    const timer = window.setTimeout(() => {
      writeTeacherFormDraft(user?.id, courseId, draftFormId, {
        title,
        description,
        status,
        questions,
        sections,
        timeLimitEnabled,
        timeLimitMinutes,
        dueDateEnabled,
        dueDate,
      })
      setDraftSavedAt(new Date().toISOString())
    }, 800)
    return () => window.clearTimeout(timer)
  }, [
    isEdit,
    user?.id,
    courseId,
    draftFormId,
    title,
    description,
    status,
    questions,
    sections,
    timeLimitEnabled,
    timeLimitMinutes,
    dueDateEnabled,
    dueDate,
  ])

  const handleFormSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return

    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setValidationError('Vui lòng nhập tên bài tập.')
      return
    }

    const cleanMaxScore = 10
    const submitPoints = splitTotalScoreEvenly(cleanMaxScore, questions.length)

    const normalizedQuestions: ExerciseQuestionInput[] = []

    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i]
      if (!q) continue
      const points = submitPoints[i] ?? 1

      if (q.question_type === 'multiple_choice') {
        const content = q.content.trim()
        if (!content) {
          setValidationError(`Câu hỏi ${i + 1}: vui lòng nhập nội dung câu hỏi.`)
          return
        }
        const cleanOptions = q.options.map((opt) => opt.trim())
        if (cleanOptions.some((opt) => !opt)) {
          setValidationError(`Câu hỏi ${i + 1}: các lựa chọn không được để trống.`)
          return
        }
        if (q.correct_indices.length === 0) {
          setValidationError(`Câu hỏi ${i + 1}: vui lòng chọn ít nhất 1 đáp án đúng.`)
          return
        }
        normalizedQuestions.push({
          question_type: 'multiple_choice',
          content,
          points,
          ...(q.imageUrl?.trim() ? { image_url: q.imageUrl.trim() } : {}),
          ...(q.audioUrl?.trim() ? { audio_url: q.audioUrl.trim() } : {}),
          allow_multiple: q.allow_multiple,
          options: cleanOptions,
          correct_indices: [...new Set(q.correct_indices)].sort((a, b) => a - b),
          ...(q.sectionId ? { section_id: q.sectionId } : {}),
        })
      } else if (q.question_type === 'fill_blank') {
        const content = q.content.trim()
        if (!content) {
          setValidationError(`Câu hỏi ${i + 1}: vui lòng nhập nội dung câu hỏi.`)
          return
        }
        const cleanBlanks = q.blanks.map((blank) => {
          const pending = blank.draftInput.trim()
          const combined = pending
            ? [...blank.accepted_answers, pending]
            : [...blank.accepted_answers]
          return {
            accepted_answers: combined.map((ans) => ans.trim()).filter(Boolean),
          }
        })
        const emptyBlankIdx = cleanBlanks.findIndex((b) => b.accepted_answers.length === 0)
        if (emptyBlankIdx !== -1) {
          setValidationError(
            `Câu hỏi ${i + 1} (ô trống ${emptyBlankIdx + 1}): vui lòng thêm ít nhất 1 đáp án đúng.`
          )
          return
        }
        normalizedQuestions.push({
          question_type: 'fill_blank',
          content,
          points,
          blanks: cleanBlanks,
          case_sensitive: q.case_sensitive,
          ...(q.sectionId ? { section_id: q.sectionId } : {}),
        })
      } else if (q.question_type === 'matching') {
        if (q.pairs.length < 2) {
          setValidationError(`Câu hỏi ${i + 1}: dạng nối cặp cần ít nhất 2 cặp từ/câu.`)
          return
        }
        const hasIncomplete = q.pairs.some((p) => {
          const hasLeft = Boolean(p.left.trim() || p.leftImageUrl?.trim() || p.leftAudioUrl?.trim())
          const hasRight = Boolean(
            p.right.trim() || p.rightImageUrl?.trim() || p.rightAudioUrl?.trim()
          )
          return !hasLeft || !hasRight
        })
        if (hasIncomplete) {
          setValidationError(
            `Câu hỏi ${i + 1}: mỗi vế của cặp nối cần có ít nhất văn bản, hình ảnh hoặc âm thanh.`
          )
          return
        }
        normalizedQuestions.push({
          question_type: 'matching',
          content: q.content.trim() || 'Nối cặp từ tương ứng',
          points,
          pairs: q.pairs.map((p) => ({
            left: p.left.trim(),
            right: p.right.trim(),
            ...(p.leftImageUrl?.trim() ? { left_image_url: p.leftImageUrl.trim() } : {}),
            ...(p.leftAudioUrl?.trim() ? { left_audio_url: p.leftAudioUrl.trim() } : {}),
            ...(p.rightImageUrl?.trim() ? { right_image_url: p.rightImageUrl.trim() } : {}),
            ...(p.rightAudioUrl?.trim() ? { right_audio_url: p.rightAudioUrl.trim() } : {}),
          })),
        })
      } else if (q.question_type === 'speaking') {
        if (!q.content.trim()) {
          setValidationError(`Câu hỏi ${i + 1}: vui lòng nhập tên câu hỏi Speaking.`)
          return
        }
        normalizedQuestions.push({
          question_type: 'speaking',
          content: q.content.trim(),
          points,
          ...(q.image_url?.trim() ? { image_url: q.image_url.trim() } : {}),
          ...(q.sample_audio_url?.trim() ? { sample_audio_url: q.sample_audio_url.trim() } : {}),
          speaking_text: q.speakingText.trim(),
          grading_keywords: parseKeywordInput(q.keywordInput),
          ...(q.prompt_note.trim() ? { prompt_note: q.prompt_note.trim() } : {}),
        })
      } else if (q.question_type === 'writing') {
        if (!q.content.trim()) {
          setValidationError(`Câu hỏi ${i + 1}: vui lòng nhập đề bài viết.`)
          return
        }
        const minRaw = q.word_limit_min.trim()
        const maxRaw = q.word_limit_max.trim()
        const min = minRaw ? Number(minRaw) : undefined
        const max = maxRaw ? Number(maxRaw) : undefined
        if (min !== undefined && (!Number.isInteger(min) || min < 1)) {
          setValidationError(`Câu hỏi ${i + 1}: số từ tối thiểu phải là số nguyên dương.`)
          return
        }
        if (max !== undefined && (!Number.isInteger(max) || max < 1)) {
          setValidationError(`Câu hỏi ${i + 1}: số từ tối đa phải là số nguyên dương.`)
          return
        }
        if (min !== undefined && max !== undefined && max < min) {
          setValidationError(`Câu hỏi ${i + 1}: số từ tối đa phải lớn hơn hoặc bằng số từ tối thiểu.`)
          return
        }
        normalizedQuestions.push({
          question_type: 'writing',
          content: q.content.trim(),
          points,
          ...(q.image_url?.trim() ? { image_url: q.image_url.trim() } : {}),
          ...(min !== undefined ? { word_limit_min: min } : {}),
          ...(max !== undefined ? { word_limit_max: max } : {}),
        })
      } else {
        const tokens = splitSentenceTokens(q.sentence, q.split_mode)
        if (tokens.length < 2) {
          setValidationError(
            `Câu hỏi ${i + 1}: vui lòng nhập câu tiếng Anh có ít nhất 2 ${
              q.split_mode === 'phrase' ? 'cụm từ' : 'từ'
            }.`
          )
          return
        }
        normalizedQuestions.push({
          question_type: 'reorder',
          content: q.content.trim() || 'Sắp xếp câu',
          points,
          sentence: q.sentence.trim(),
          split_mode: q.split_mode,
          correct_tokens: tokens,
          ...(q.image_url?.trim() ? { image_url: q.image_url.trim() } : {}),
          ...(q.audio_url?.trim() ? { audio_url: q.audio_url.trim() } : {}),
        })
      }
    }

    // Kiểm tra thiết lập thời gian làm bài và hạn nộp
    let parsedTimeLimit: number | null = null
    if (timeLimitEnabled) {
      const parsed = Number(timeLimitMinutes.trim())
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 600) {
        setValidationError('Thời gian làm bài phải là số nguyên từ 1 đến 600 phút.')
        return
      }
      parsedTimeLimit = parsed
    }
    let parsedDueDate: string | null = null
    if (dueDateEnabled) {
      if (!dueDate.trim()) {
        setValidationError('Vui lòng chọn ngày giờ hạn nộp bài.')
        return
      }
      const parsed = new Date(dueDate)
      if (Number.isNaN(parsed.getTime())) {
        setValidationError('Hạn nộp bài không hợp lệ.')
        return
      }
      parsedDueDate = parsed.toISOString()
    }

    // Các phần Listening/Reading: lưu kèm bài tập; đồng thời suy ra trường cũ
    // (audio_url / reading_passage) từ phần đầu tiên để tương thích dữ liệu cũ.
    const freeQuestionCount = questions.filter((q) => !q.sectionId).length
    const sectionInputs = sections.map((s) => ({
      id: s.id,
      kind: s.kind,
      title: s.kind === 'listening' ? 'Phần Listening' : 'Phần Reading',
      position: Math.min(sectionPosition(s), freeQuestionCount),
      ...(s.kind === 'listening' && s.audioUrl?.trim() ? { audio_url: s.audioUrl.trim() } : {}),
      ...(s.kind === 'reading' && s.readingPassage.trim()
        ? { reading_passage: s.readingPassage.trim() }
        : {}),
    }))
    const firstListening = sections.find((s) => s.kind === 'listening')
    const firstReading = sections.find((s) => s.kind === 'reading')
    const legacyAudioUrl = firstListening?.audioUrl?.trim() ?? ''
    const legacyReadingPassage = firstReading?.readingPassage.trim() ?? ''

    setValidationError(null)
    try {
      await onSubmit({
        title: trimmedTitle,
        description: description.trim() || null,
        time_limit_minutes: parsedTimeLimit,
        due_date: parsedDueDate,
        ...(legacyAudioUrl ? { audio_url: legacyAudioUrl } : {}),
        ...(legacyReadingPassage ? { reading_passage: legacyReadingPassage } : {}),
        ...(sectionInputs.length > 0 ? { sections: sectionInputs } : {}),
        max_score: cleanMaxScore,
        status,
        questions: normalizedQuestions,
      })
      // Lưu thành công → xóa bản nháp autosave
      clearTeacherFormDraft(user?.id, courseId, draftFormId)
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Không thể lưu bài tập.')
    }
  }

  const distributedPoints = splitTotalScoreEvenly(10, questions.length)
  const totalPoints = 10
  const perQuestionScoreLabel =
    questions.length > 0
      ? Number((10 / questions.length).toFixed(2)).toString()
      : '0'

  // Card render thống nhất theo thứ tự đã tạo: phần Listening/Reading nằm xen giữa các câu
  // hỏi tự do theo `position` (câu hỏi của phần render lồng trong card phần).
  type RenderCard =
    | { kind: 'section'; section: DraftSection; ordinal: number }
    | { kind: 'question'; question: DraftQuestion; qIndex: number }
  const orderedItems = orderSectionsAndQuestions(
    sections,
    questions.filter((item) => !item.sectionId)
  )
  // Câu hỏi theo từng phần (render lồng trong card phần)
  const sectionQuestionEntries = new Map<
    string,
    Array<{ question: DraftQuestion; qIndex: number }>
  >()
  const renderCards: RenderCard[] = []
  // Chung một dãy "Câu n": phần chiếm một số (câu trong phần đánh n.1, n.2...),
  // câu tự do chiếm số tiếp theo — tất cả theo thứ tự hiển thị.
  const questionNumberLabels = new Map<string, string>()
  // Thứ tự câu hỏi theo hiển thị (để chia điểm và tìm "câu cuối")
  const questionsInDisplayOrder: DraftQuestion[] = []
  {
    let ordinal = 0
    let questionCounter = 0
    for (const item of orderedItems) {
      ordinal += 1
      if (item.kind === 'section') {
        const list: Array<{ question: DraftQuestion; qIndex: number }> = []
        let position = 0
        for (const q of questions.filter((entry) => entry.sectionId === item.section.id)) {
          position += 1
          questionNumberLabels.set(q.localId, `${ordinal}.${position}`)
          list.push({ question: q, qIndex: questionCounter++ })
          questionsInDisplayOrder.push(q)
        }
        sectionQuestionEntries.set(item.section.id, list)
        renderCards.push({ kind: 'section', section: item.section, ordinal })
      } else {
        questionNumberLabels.set(item.question.localId, String(ordinal))
        renderCards.push({ kind: 'question', question: item.question, qIndex: questionCounter++ })
        questionsInDisplayOrder.push(item.question)
      }
    }
  }

  // "Câu cuối" tính theo thứ tự card hiển thị (gồm cả câu lồng trong phần Listening/Reading)
  const latestQuestionType: CourseExerciseQuestionType =
    questionsInDisplayOrder.slice(-1)[0]?.question_type ?? 'multiple_choice'

  const renderSectionCard = (section: DraftSection, ordinal: number) => {
    const isListening = section.kind === 'listening'
    const sectionQuestions = questions.filter((item) => item.sectionId === section.id)

    return (
      <div
        key={section.id}
        ref={(el) => {
          if (el) questionCardRefs.current.set(section.id, el)
          else questionCardRefs.current.delete(section.id)
        }}
        className={`space-y-3 rounded-xl border p-5 shadow-[0_1px_4px_rgba(0,0,0,0.03)] ${
          isListening ? 'border-sky-300 bg-sky-50/50' : 'border-emerald-300 bg-emerald-50/50'
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-extrabold text-ink-900">
              {isListening ? `Câu ${ordinal}/Listening` : `Câu ${ordinal}/Reading`}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                isListening ? 'bg-sky-100 text-sky-700' : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {sectionQuestions.length} câu hỏi
            </span>
          </div>
          <button
            type="button"
            onClick={() => removeSection(section.id)}
            title="Xóa phần này (câu hỏi bên trong trở thành câu hỏi tự do)"
            className="flex size-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>

        {/* Nội dung riêng của phần */}
        {isListening ? (
          <div>
            <p className="mb-1.5 text-[11px] font-bold text-ink-800">Audio của phần Listening</p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={(el) => {
                  if (el) {
                    sectionAudioInputRefs.current.set(section.id, el)
                  } else {
                    sectionAudioInputRefs.current.delete(section.id)
                  }
                }}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => void handleUploadSectionAudio(section.id, e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => sectionAudioInputRefs.current.get(section.id)?.click()}
                disabled={uploadingSectionId === section.id}
                className="inline-flex h-[32px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-ink-800 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {uploadingSectionId === section.id ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <Upload className="size-3.5" />
                )}
                {uploadingSectionId === section.id ? 'Đang tải lên…' : 'Tải file audio lên'}
              </button>
              <span className="text-[11px] text-ink-400">hoặc</span>
              <input
                type="url"
                value={section.audioUrl ?? ''}
                onChange={(e) => updateSection(section.id, { audioUrl: e.target.value })}
                placeholder="Dán link chia sẻ Google Drive..."
                className="h-[32px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-ink-900 outline-none placeholder:text-ink-400 focus:border-sky-500"
              />
            </div>
            {section.audioName && (
              <p className="mt-1.5 text-[11px] font-semibold text-emerald-700">
                Đã tải lên: {section.audioName}
              </p>
            )}
          </div>
        ) : (
          <div>
            <p className="mb-1.5 text-[11px] font-bold text-ink-800">Nội dung bài đọc</p>
            <textarea
              rows={5}
              maxLength={20000}
              value={section.readingPassage}
              onChange={(e) => updateSection(section.id, { readingPassage: e.target.value })}
              placeholder="Nhập/dán đoạn văn tiếng Anh. Học viên đọc bài và trả lời câu hỏi bên dưới; có thể bôi đen (highlight) khi làm bài."
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium leading-relaxed text-ink-900 outline-none placeholder:text-ink-400 focus:border-emerald-600"
            />
            <span className="mt-1 block text-right text-[10.5px] text-ink-400">
              {section.readingPassage.length}/20000 ký tự
            </span>
          </div>
        )}

        {/* Nút thêm câu hỏi cho phần này */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold text-ink-700">Thêm câu hỏi cho phần này:</span>
          <button
            type="button"
            onClick={() => addQuestionInSection(section.id, 'multiple_choice')}
            className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold ${
              isListening
                ? 'border-sky-200 bg-white text-sky-700 hover:bg-sky-50'
                : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
            }`}
          >
            <Plus className="size-3" />
            Trắc nghiệm
          </button>
          <button
            type="button"
            onClick={() => addQuestionInSection(section.id, 'fill_blank')}
            className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold ${
              isListening
                ? 'border-sky-200 bg-white text-sky-700 hover:bg-sky-50'
                : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
            }`}
          >
            <Plus className="size-3" />
            Điền từ
          </button>
          {sectionQuestions.length === 0 && (
            <span className="text-[11px] italic text-ink-400">— phần này chưa có câu hỏi nào</span>
          )}
        </div>

        {/* Câu hỏi của phần này render lồng bên trong vùng màu của card */}
        {(sectionQuestionEntries.get(section.id) ?? []).length > 0 && (
          <div className="space-y-3">
            {(sectionQuestionEntries.get(section.id) ?? []).map(({ question, qIndex }) =>
              renderQuestionCard(question, qIndex)
            )}
          </div>
        )}
      </div>
    )
  }

  const renderQuestionCard = (question: DraftQuestion, qIndex: number) => (
                <div
                  key={question.localId}
                  ref={(el) => {
                    if (el) {
                      questionCardRefs.current.set(question.localId, el)
                    } else {
                      questionCardRefs.current.delete(question.localId)
                    }
                  }}
                  className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_4px_rgba(0,0,0,0.03)]"
                >
                  {/* Header câu hỏi */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span
                        className={`flex min-w-6 items-center justify-center rounded-md px-1.5 text-xs font-bold text-ink-900 ${
                          question.sectionId ? 'bg-sky-100 text-sky-800' : 'bg-slate-100'
                        }`}
                        title={
                          question.sectionId
                            ? `Câu ${questionNumberLabels.get(question.localId) ?? ''} thuộc phần này`
                            : undefined
                        }
                      >
                        {questionNumberLabels.get(question.localId) ?? qIndex + 1}
                      </span>
                      <div className="relative">
                        <select
                          aria-label={`Loại bài tập câu ${questionNumberLabels.get(question.localId) ?? qIndex + 1}`}
                          value={question.question_type}
                          onChange={(e) =>
                            changeQuestionType(
                              question.localId,
                              e.target.value as CourseExerciseQuestionType
                            )
                          }
                          className="h-7 cursor-pointer appearance-none rounded-lg border border-slate-200 bg-slate-50 pl-2.5 pr-7 text-[11.5px] font-bold text-ink-900 outline-none focus:border-brand-600 focus:bg-white"
                        >
                          <option value="multiple_choice">Trắc nghiệm</option>
                          <option value="fill_blank">Điền từ vào chỗ trống</option>
                          <option value="matching">Nối cặp</option>
                          <option value="reorder">Sắp xếp câu</option>
                          <option value="speaking">Speaking</option>
                          <option value="writing">Writing</option>
                        </select>
                        <ChevronDown
                          className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-400"
                          aria-hidden
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-bold text-ink-700">
                        {distributedPoints[qIndex] ?? 0} điểm
                      </span>

                      <button
                        type="button"
                        disabled={questions.length <= 1}
                        onClick={() => removeQuestion(question.localId)}
                        title="Xóa câu hỏi"
                        className="flex size-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Nội dung câu hỏi (chỉ hiển thị ô nhập nội dung cho Trắc nghiệm / Điền từ / Nối cặp) */}
                  {question.question_type !== 'reorder' && (
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-ink-900">
                          {question.question_type === 'matching'
                            ? 'Tiêu đề / hướng dẫn câu nối'
                            : question.question_type === 'speaking' ? 'Tên câu hỏi' : 'Nội dung câu hỏi'}{' '}
                          {question.question_type !== 'matching' && (
                            <span className="text-brand-600">*</span>
                          )}
                        </label>
                        {question.question_type === 'fill_blank' && (
                          <span className="text-[10.5px] text-ink-400">
                            Gõ <kbd className="rounded border border-slate-200 bg-white px-1 font-mono text-[10px] text-ink-600">__</kbd>{' '}
                            hoặc <kbd className="rounded border border-slate-200 bg-white px-1 font-mono text-[10px] text-ink-600">Ctrl + Space</kbd>{' '}
                            để tạo ô trống
                          </span>
                        )}
                      </div>
                      <textarea
                        rows={question.question_type === 'matching' ? 1 : 2}
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-ink-900 outline-none placeholder:font-normal placeholder:text-ink-400 focus:border-brand-600 focus:bg-white focus:ring-1 focus:ring-brand-600"
                        placeholder={
                          question.question_type === 'multiple_choice'
                            ? 'Nhập câu hỏi trắc nghiệm...'
                            : question.question_type === 'matching'
                              ? 'VD: Nối cặp từ tương ứng'
                              : question.question_type === 'speaking' || question.question_type === 'writing'
                                ? ''
                                : 'VD: She __ to school every morning.'
                        }
                        value={question.content}
                        onChange={(e) => setQuestionContent(question.localId, e.target.value)}
                        onKeyDown={(e) => {
                          if (question.question_type !== 'fill_blank' || !isInsertBlankShortcut(e)) return
                          e.preventDefault()
                          const textarea = e.currentTarget
                          const { value, cursor } = insertBlankAt(
                            textarea.value,
                            textarea.selectionStart,
                            textarea.selectionEnd
                          )
                          setQuestionContent(question.localId, value)
                          requestAnimationFrame(() => textarea.setSelectionRange(cursor, cursor))
                        }}
                      />
                    </div>
                  )}

                  {/* Chi tiết theo loại câu hỏi */}
                  {question.question_type === 'matching' ? (
                    <MatchingQuestionForm
                      question={{
                        id: question.localId,
                        type: 'matching',
                        label: question.content,
                        pairs: question.pairs,
                      }}
                      onChange={(updated) =>
                        updateQuestion(question.localId, (q) =>
                          q.question_type === 'matching'
                            ? { ...q, pairs: updated.pairs }
                            : q
                        )
                      }
                    />
                  ) : question.question_type === 'reorder' ? (
                    <SentenceOrderQuestionForm
                      question={{
                        id: question.localId,
                        type: 'sentence_order',
                        label: question.content,
                        sentence: question.sentence,
                        splitMode: question.split_mode,
                        shuffledTokens: question.shuffled_tokens,
                        imageUrl: question.image_url,
                        audioUrl: question.audio_url,
                      }}
                      onChange={(updated) =>
                        updateQuestion(question.localId, (q) =>
                          q.question_type === 'reorder'
                            ? {
                                ...q,
                                sentence: updated.sentence,
                                split_mode: updated.splitMode,
                                shuffled_tokens: updated.shuffledTokens,
                                image_url: updated.imageUrl,
                                audio_url: updated.audioUrl,
                              }
                            : q
                        )
                      }
                    />
                  ) : question.question_type === 'speaking' ? (
                    <SpeakingQuestionForm
                      question={{
                        id: question.localId,
                        type: 'speaking',
                        label: question.content,
                        imageUrl: question.image_url,
                        sampleAudioUrl: question.sample_audio_url,
                        speakingText: question.speakingText,
                        keywordInput: question.keywordInput,
                        promptNote: question.prompt_note,
                      }}
                      onChange={(updated) =>
                        updateQuestion(question.localId, (q) =>
                          q.question_type === 'speaking'
                            ? {
                                ...q,
                                image_url: updated.imageUrl,
                                sample_audio_url: updated.sampleAudioUrl,
                                speakingText: updated.speakingText,
                                keywordInput: updated.keywordInput,
                                prompt_note: updated.promptNote,
                              }
                            : q
                        )
                      }
                    />
                  ) : question.question_type === 'writing' ? (
                    <WritingQuestionForm
                      question={{
                        id: question.localId,
                        type: 'writing',
                        label: question.content,
                        imageUrl: question.image_url,
                        wordLimitMin: question.word_limit_min,
                        wordLimitMax: question.word_limit_max,
                      }}
                      onChange={(updated) =>
                        updateQuestion(question.localId, (q) =>
                          q.question_type === 'writing'
                            ? {
                                ...q,
                                content: updated.label,
                                image_url: updated.imageUrl,
                                word_limit_min: updated.wordLimitMin,
                                word_limit_max: updated.wordLimitMax,
                              }
                            : q
                        )
                      }
                    />
                  ) : question.question_type === 'multiple_choice' ? (
                    <div className="space-y-3">
                      <MultipleChoiceMediaEditor
                        imageUrl={question.imageUrl}
                        audioUrl={question.audioUrl}
                        onChangeImageUrl={(nextUrl) =>
                          updateQuestion(question.localId, (q) =>
                            q.question_type === 'multiple_choice' ? { ...q, imageUrl: nextUrl } : q
                          )
                        }
                        onChangeAudioUrl={(nextUrl) =>
                          updateQuestion(question.localId, (q) =>
                            q.question_type === 'multiple_choice' ? { ...q, audioUrl: nextUrl } : q
                          )
                        }
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-ink-900">
                          Các lựa chọn ({question.options.length}) &amp; Đáp án đúng
                        </span>
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-700 select-none">
                          <input
                            type="checkbox"
                            checked={question.allow_multiple}
                            onChange={(e) => {
                              const checked = e.target.checked
                              updateQuestion(question.localId, (q) => {
                                if (q.question_type !== 'multiple_choice') return q
                                const trimmedCorrect = checked
                                  ? q.correct_indices
                                  : q.correct_indices.length > 0
                                    ? [q.correct_indices[0] ?? 0]
                                    : [0]
                                return {
                                  ...q,
                                  allow_multiple: checked,
                                  correct_indices: trimmedCorrect,
                                }
                              })
                            }}
                            className="size-3.5 accent-brand-600 rounded"
                          />
                          <span>Cho phép chọn nhiều đáp án đúng</span>
                        </label>
                      </div>

                      <div className="space-y-2">
                        {question.options.map((optText, optIdx) => {
                          const isCorrect = question.correct_indices.includes(optIdx)
                          return (
                            <div key={optIdx} className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  updateQuestion(question.localId, (q) => {
                                    if (q.question_type !== 'multiple_choice') return q
                                    if (!q.allow_multiple) {
                                      return { ...q, correct_indices: [optIdx] }
                                    }
                                    const exists = q.correct_indices.includes(optIdx)
                                    const next = exists
                                      ? q.correct_indices.filter((idx) => idx !== optIdx)
                                      : [...q.correct_indices, optIdx].sort((a, b) => a - b)
                                    return { ...q, correct_indices: next }
                                  })
                                }
                                title={
                                  question.allow_multiple
                                    ? 'Bật/tắt đáp án đúng'
                                    : 'Chọn làm đáp án đúng duy nhất'
                                }
                                className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold transition-colors cursor-pointer ${
                                  isCorrect
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                    : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                                }`}
                              >
                                {question.allow_multiple ? (
                                  <CheckSquare className="size-3.5" />
                                ) : (
                                  <CircleDot className="size-3.5" />
                                )}
                                <span>{optionLabel(optIdx)}</span>
                              </button>

                              <input
                                type="text"
                                className="h-8 flex-1 rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-xs font-medium text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-600 focus:bg-white"
                                placeholder={`Nội dung lựa chọn ${optionLabel(optIdx)}`}
                                value={optText}
                                onChange={(e) =>
                                  updateQuestion(question.localId, (q) => {
                                    if (q.question_type !== 'multiple_choice') return q
                                    const nextOpts = q.options.map((item, idx) =>
                                      idx === optIdx ? e.target.value : item
                                    )
                                    return { ...q, options: nextOpts }
                                  })
                                }
                              />

                              <button
                                type="button"
                                disabled={question.options.length <= 2}
                                onClick={() =>
                                  updateQuestion(question.localId, (q) => {
                                    if (q.question_type !== 'multiple_choice' || q.options.length <= 2) {
                                      return q
                                    }
                                    const nextOpts = q.options.filter((_, idx) => idx !== optIdx)
                                    const nextCorrect = q.correct_indices
                                      .filter((idx) => idx !== optIdx)
                                      .map((idx) => (idx > optIdx ? idx - 1 : idx))
                                    return {
                                      ...q,
                                      options: nextOpts,
                                      correct_indices:
                                        nextCorrect.length > 0 ? nextCorrect : [0],
                                    }
                                  })
                                }
                                title="Xóa lựa chọn"
                                className="flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          )
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          updateQuestion(question.localId, (q) => {
                            if (q.question_type !== 'multiple_choice') return q
                            return { ...q, options: [...q.options, ''] }
                          })
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-3 text-[11px] font-semibold text-ink-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                      >
                        <Plus className="size-3" />
                        Thêm lựa chọn 
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-ink-900">
                          Đáp án đúng theo từng ô trống (1 ô trống có thể chấp nhận nhiều đáp án)
                        </span>
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-700 select-none">
                          <input
                            type="checkbox"
                            checked={question.case_sensitive}
                            onChange={(e) =>
                              updateQuestion(question.localId, (q) =>
                                q.question_type === 'fill_blank'
                                  ? { ...q, case_sensitive: e.target.checked }
                                  : q
                              )
                            }
                            className="size-3.5 accent-brand-600 rounded"
                          />
                          <span>Phân biệt hoa / thường</span>
                        </label>
                      </div>

                      <div className="space-y-2.5">
                        {question.blanks.map((blank, blankIdx) => (
                          <div
                            key={blankIdx}
                            className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[11.5px] font-bold text-ink-800">
                                Ô trống #{blankIdx + 1}
                              </span>
                              {question.blanks.length > 1 && countBlanks(question.content) === 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateQuestion(question.localId, (q) => {
                                      if (q.question_type !== 'fill_blank' || q.blanks.length <= 1) {
                                        return q
                                      }
                                      return {
                                        ...q,
                                        blanks: q.blanks.filter((_, idx) => idx !== blankIdx),
                                      }
                                    })
                                  }
                                  className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                                >
                                  Xóa ô trống
                                </button>
                              )}
                            </div>

                            {blank.accepted_answers.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {blank.accepted_answers.map((ans, ansIdx) => (
                                  <span
                                    key={`${ans}-${ansIdx}`}
                                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-emerald-800"
                                  >
                                    {ans}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateQuestion(question.localId, (q) => {
                                          if (q.question_type !== 'fill_blank') return q
                                          return {
                                            ...q,
                                            blanks: q.blanks.map((b, idx) =>
                                              idx === blankIdx
                                                ? {
                                                    ...b,
                                                    accepted_answers: b.accepted_answers.filter(
                                                      (_, i) => i !== ansIdx
                                                    ),
                                                  }
                                                : b
                                            ),
                                          }
                                        })
                                      }
                                      className="rounded-full p-0.5 text-emerald-700 hover:bg-emerald-200/70 cursor-pointer"
                                      aria-label={`Xóa đáp án ${ans}`}
                                    >
                                      <X className="size-3" />
                                    </button>
                                  </span>
                                ))}
                              </div>
                            )}

                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-600"
                                placeholder="Nhập đáp án đúng rồi bấm Enter hoặc Thêm..."
                                value={blank.draftInput}
                                onChange={(e) =>
                                  updateQuestion(question.localId, (q) => {
                                    if (q.question_type !== 'fill_blank') return q
                                    return {
                                      ...q,
                                      blanks: q.blanks.map((b, idx) =>
                                        idx === blankIdx ? { ...b, draftInput: e.target.value } : b
                                      ),
                                    }
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    addBlankAnswer(question.localId, blankIdx)
                                  }
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => addBlankAnswer(question.localId, blankIdx)}
                                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-ink-800 hover:bg-slate-50 cursor-pointer"
                              >
                                <Plus className="size-3" />
                                Thêm đáp án
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      {countBlanks(question.content) === 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(question.localId, (q) => {
                              if (q.question_type !== 'fill_blank') return q
                              return {
                                ...q,
                                blanks: [...q.blanks, { accepted_answers: [], draftInput: '' }],
                              }
                            })
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-3 text-[11px] font-semibold text-ink-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                        >
                          <Plus className="size-3" />
                          Thêm ô trống cho câu này
                        </button>
                      )}
                    </div>
                  )}
                </div>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6" role="presentation">
      <button
        type="button"
        aria-label="Đóng"
        onClick={() => {
          if (!saving) onClose()
        }}
        className="absolute inset-0 cursor-default bg-ink-900/45 backdrop-blur-[1px]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? 'Chỉnh sửa bài tập' : 'Thêm bài tập mới'}
        className="relative z-10 flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <header className="flex items-center justify-between border-b border-slate-100 px-7 py-5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <ClipboardList className="size-4.5" />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-ink-900">
                {isEdit ? 'Chỉnh sửa bài tập khóa học' : 'Tạo bài tập mới cho khóa học'}
              </h2>
              {!isEdit && draftSavedAt && (
                <p className="mt-0.5 text-[11px] font-medium text-emerald-700">
                  ✓ Đã tự lưu nháp lúc {formatDraftSavedAt(draftSavedAt)}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            disabled={saving}
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-ink-700 disabled:opacity-40 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </header>

        <form onSubmit={handleFormSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-6 overflow-y-auto px-7 py-6">
            {validationError && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                {validationError}
              </div>
            )}

            {/* Thông tin chung */}
            <section className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/40 p-4.5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div className="sm:col-span-3">
                  <label htmlFor="ex-title" className="text-xs font-bold text-ink-900">
                    Tên bài tập <span className="text-brand-600">*</span>
                  </label>
                  <input
                    id="ex-title"
                    type="text"
                    className={`${inputClass} mt-1.5`}
                    placeholder="VD: Bài tập tổng hợp thì hiện tại & từ vựng Unit 1-3"
                    value={title}
                    maxLength={200}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>

                <div>
                  <span className="text-xs font-bold text-ink-900">Thang điểm</span>
                  <div className="mt-1.5 flex h-[38px] items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-ink-900">
                    <span>10 điểm</span>
                    <span className="text-[11px] font-medium text-ink-500">
                      {questions.length > 0 ? `10/${questions.length} ≈ ${perQuestionScoreLabel}đ/câu` : 'Chia đều'}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="ex-desc" className="text-xs font-bold text-ink-900">
                  Hướng dẫn / Mô tả
                </label>
                <input
                  id="ex-desc"
                  type="text"
                  className={`${inputClass} mt-1.5`}
                  placeholder="Ghi chú ngắn cho học viên (không bắt buộc)"
                  value={description}
                  maxLength={2000}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              {/* Thời gian làm bài + Hạn nộp */}
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 sm:grid-cols-2">
                <div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-ink-900">
                    <input
                      type="checkbox"
                      checked={timeLimitEnabled}
                      onChange={(e) => setTimeLimitEnabled(e.target.checked)}
                      className="size-4 rounded border-slate-300 accent-brand-600"
                    />
                    <Clock className="size-3.5 text-brand-600" aria-hidden />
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
                        className="h-[34px] w-24 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-ink-900 outline-none focus:border-brand-600"
                      />
                      <span className="text-[11px] text-ink-500">phút — hết giờ tự động nộp bài</span>
                    </div>
                  )}
                </div>
                <div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-ink-900">
                    <input
                      type="checkbox"
                      checked={dueDateEnabled}
                      onChange={(e) => setDueDateEnabled(e.target.checked)}
                      className="size-4 rounded border-slate-300 accent-brand-600"
                    />
                    Hạn nộp bài
                  </label>
                  {dueDateEnabled && (
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="datetime-local"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="h-[34px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-ink-900 outline-none focus:border-brand-600"
                      />
                      <span className="text-[11px] text-ink-500">nộp trễ sẽ bị đánh dấu</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-ink-900">Trạng thái:</span>
                  {(['published', 'draft'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatus(st)}
                      className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                        status === st
                          ? st === 'published'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                            : 'border-amber-300 bg-amber-50 text-amber-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {status === st && <Check className="size-3" />}
                      {st === 'published' ? 'Công khai' : 'Bản nháp'}
                    </button>
                  ))}
                </div>

                <span className="text-xs text-ink-500">
                  Tổng: <strong className="font-bold text-ink-900">{questions.length} câu</strong> ·{' '}
                  <strong className="font-bold text-brand-600">{totalPoints} điểm</strong>
                </span>
              </div>
            </section>

            {/* Danh sách câu hỏi */}
            <section className="space-y-4">
              <div className="sticky -top-6 z-20 -mx-7 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-white/95 px-7 py-3 backdrop-blur-xs">
                <h3 className="text-sm font-extrabold text-ink-900">Danh sách câu hỏi</h3>
                <div className="relative" ref={addMenuRef}>
                  <button
                    type="button"
                    aria-expanded={addMenuOpen}
                    aria-haspopup="menu"
                    onClick={() => setAddMenuOpen((open) => !open)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[11.5px] font-semibold text-ink-800 shadow-2xs transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                    <span>Thêm câu hỏi</span>
                    <ChevronDown
                      className={`size-3.5 text-ink-400 transition-transform ${addMenuOpen ? 'rotate-180' : ''}`}
                      aria-hidden
                    />
                  </button>

                  {addMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 z-20 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => addQuestion('multiple_choice')}
                        className="block w-full whitespace-nowrap px-3.5 py-2 text-left text-xs font-semibold text-ink-800 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                      >
                        Trắc nghiệm
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => addQuestion('fill_blank')}
                        className="block w-full whitespace-nowrap px-3.5 py-2 text-left text-xs font-semibold text-ink-800 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                      >
                        Điền từ vào chỗ trống
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => addQuestion('matching')}
                        className="block w-full whitespace-nowrap px-3.5 py-2 text-left text-xs font-semibold text-ink-800 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                      >
                        Nối cặp
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => addQuestion('reorder')}
                        className="block w-full whitespace-nowrap px-3.5 py-2 text-left text-xs font-semibold text-ink-800 hover:bg-brand-50 hover:text-brand-700 cursor-pointer"
                      >
                        Sắp xếp câu
                      </button>
                      <div className="my-1 border-t border-slate-100" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => addQuestion('speaking')}
                        className="block w-full whitespace-nowrap px-3.5 py-2 text-left text-xs font-semibold text-orange-600 hover:bg-orange-50 hover:text-orange-700 cursor-pointer"
                      >
                        Speaking
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => addQuestion('writing')}
                        className="block w-full whitespace-nowrap px-3.5 py-2 text-left text-xs font-semibold text-yellow-700 hover:bg-yellow-50 hover:text-yellow-800 cursor-pointer"
                      >
                        Writing
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => addSection('listening')}
                        className="block w-full whitespace-nowrap px-3.5 py-2 text-left text-xs font-semibold text-sky-700 hover:bg-sky-50 cursor-pointer"
                      >
                        Listening
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => addSection('reading')}
                        className="block w-full whitespace-nowrap px-3.5 py-2 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                      >
                        Reading
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {renderCards.map((card) =>
                card.kind === 'section'
                  ? renderSectionCard(card.section, card.ordinal)
                  : renderQuestionCard(card.question, card.qIndex)
              )}

              <button
                type="button"
                onClick={addSameTypeAsLatest}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 py-3 text-xs font-semibold text-ink-700 transition-colors hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-700 cursor-pointer"
              >
                <Plus className="size-4" />
                <span>
                  Thêm nhanh (cùng loại:{' '}
                  {latestQuestionType === 'multiple_choice'
                    ? 'Trắc nghiệm'
                    : latestQuestionType === 'fill_blank'
                      ? 'Điền từ vào chỗ trống'
                      : latestQuestionType === 'matching'
                        ? 'Nối cặp'
                        : latestQuestionType === 'speaking'
                          ? 'Speaking'
                          : latestQuestionType === 'writing'
                            ? 'Writing'
                            : 'Sắp xếp câu'}
                  )
                </span>
              </button>
            </section>
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-7 py-4">
            <div className="min-w-0 flex-1">
              {validationError ? (
                <p role="alert" className="text-xs font-semibold text-rose-600">
                  {validationError}
                </p>
              ) : (
                <span className="text-xs text-ink-500">
                  {questions.length} câu hỏi · Tổng {totalPoints} điểm
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-brand-600 to-brand-700 px-4 text-xs font-bold text-white shadow-[0_2px_8px_rgba(200,16,46,0.25)] hover:from-brand-500 hover:to-brand-600 disabled:opacity-60 cursor-pointer"
              >
                {saving ? <LoaderCircle className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                <span>{isEdit ? 'Lưu thay đổi' : 'Tạo bài tập'}</span>
              </button>
            </div>
          </footer>
        </form>
      </aside>
    </div>
  )
}
