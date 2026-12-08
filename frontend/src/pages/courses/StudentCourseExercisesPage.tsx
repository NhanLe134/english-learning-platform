import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  HelpCircle,
  Lightbulb,
  LoaderCircle,
  Menu,
  Plus,
  RotateCcw,
  User,
  Volume2,
  X,
} from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import { formatUserRoleVietnamese } from '../auth/vietnamese-messages'
import { StudentHeader } from './components/StudentHeader'
import type { StudentProfile } from './student-courses-data'
import { courseCatalogApi } from './services/courseCatalogApi'
import { lessonApi } from '../them_bai_giang/services/lessonApi'
import { exerciseApi } from '../quan_ly_bai_tap/services/exerciseApi'
import { QuestionAudioPlayer } from '../quan_ly_bai_tap/components/QuestionAudioPlayer'
import {
  buildApiSubmissionAnswers,
  clearExerciseDraft,
  COURSE_EXERCISE_TYPE_LABELS,
  isQuestionAnswered,
  mapApiExerciseDetailToSet,
  mapApiExerciseSummary,
  mapSubmitResultToSummary,
  readExerciseDraft,
  saveExerciseDraft,
  type CourseExerciseQuestion,
  type CourseExerciseQuestionType,
  type CourseExerciseSet,
  type ExerciseAnswersMap,
  type FillBlankQuestion,
  type GradedExerciseSummary,
  type MatchingQuestion,
  type MultipleChoiceQuestion,
  type WordOrderQuestion,
} from './courseExerciseData'
import './student-courses.css'
import './student-course-exercises.css'

interface StudentCourseExercisesPageProps {
  courseSlug: string
}

interface SidebarLessonSummary {
  id: string
  lessonNumber: number
  title: string
  status: 'completed' | 'in_progress' | 'not_started'
  progressPercent: number
}

function speakEnglishSample(text: string, onEnd?: () => void) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.()
    return
  }
  try {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-US'
    utterance.rate = 0.94
    utterance.onend = () => onEnd?.()
    utterance.onerror = () => onEnd?.()
    window.speechSynthesis.speak(utterance)
  } catch {
    onEnd?.()
  }
}

/* --------------------------------------------------------------------------
   Sub-component: Matching Question with Live SVG Lines (No Distractors)
   -------------------------------------------------------------------------- */
const MatchingQuestionBody: React.FC<{
  question: MatchingQuestion
  pairs: Record<string, string>
  onChangePairs: (next: Record<string, string>) => void
  playingAudioId: string | null
  onPlayAudio: (id: string, text: string) => void
}> = ({ question, pairs, onChangePairs, playingAudioId, onPlayAudio }) => {
  const [selectedLeftId, setSelectedLeftId] = useState<string | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const leftRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const rightRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [lines, setLines] = useState<
    Array<{ key: string; x1: number; y1: number; x2: number; y2: number }>
  >([])

  const recomputeLines = useCallback(() => {
    const container = gridRef.current
    if (!container) return
    const containerRect = container.getBoundingClientRect()
    const nextLines: Array<{ key: string; x1: number; y1: number; x2: number; y2: number }> = []

    for (const leftItem of question.leftItems) {
      const rightId = pairs[leftItem.id]
      if (!rightId) continue
      const leftEl = leftRefs.current[leftItem.id]
      const rightEl = rightRefs.current[rightId]
      if (!leftEl || !rightEl) continue

      const leftRect = leftEl.getBoundingClientRect()
      const rightRect = rightEl.getBoundingClientRect()
      // Only draw connecting lines when columns are side-by-side (desktop/tablet)
      if (rightRect.left <= leftRect.right - 4) continue

      nextLines.push({
        key: `${leftItem.id}-${rightId}`,
        x1: leftRect.right - containerRect.left,
        y1: leftRect.top + leftRect.height / 2 - containerRect.top,
        x2: rightRect.left - containerRect.left,
        y2: rightRect.top + rightRect.height / 2 - containerRect.top,
      })
    }
    setLines(nextLines)
  }, [pairs, question.leftItems])

  useLayoutEffect(() => {
    recomputeLines()
    const handleResize = () => recomputeLines()
    window.addEventListener('resize', handleResize)
    const container = gridRef.current
    const observer =
      typeof ResizeObserver !== 'undefined' && container
        ? new ResizeObserver(() => recomputeLines())
        : null
    if (observer && container) {
      observer.observe(container)
    }
    return () => {
      window.removeEventListener('resize', handleResize)
      observer?.disconnect()
    }
  }, [recomputeLines])

  const rightToLeftCode = useMemo(() => {
    const map: Record<string, string> = {}
    for (const left of question.leftItems) {
      const rId = pairs[left.id]
      if (rId) map[rId] = left.code
    }
    return map
  }, [pairs, question.leftItems])

  const handleSelectLeft = (leftId: string) => {
    setSelectedLeftId((prev) => (prev === leftId ? null : leftId))
  }

  const handleSelectRight = (rightId: string) => {
    if (!selectedLeftId) {
      // Clicking an already-linked right item unlinks it for convenience
      const existingLeft = Object.entries(pairs).find(([, r]) => r === rightId)?.[0]
      if (existingLeft) {
        const next = { ...pairs }
        delete next[existingLeft]
        onChangePairs(next)
      }
      return
    }

    // Replace any old link on selectedLeftId OR on target rightId (strict 1-to-1 bijection)
    const next: Record<string, string> = {}
    for (const [lId, rId] of Object.entries(pairs)) {
      if (lId === selectedLeftId || rId === rightId) continue
      next[lId] = rId
    }
    next[selectedLeftId] = rightId
    onChangePairs(next)
    setSelectedLeftId(null)
  }

  return (
    <div className="ex-matching-wrapper">

      <div className="ex-matching-grid" ref={gridRef}>
        {/* SVG connecting lines layer (visible on side-by-side layout) */}
        {lines.length > 0 && (
          <svg className="ex-matching-svg" aria-hidden="true">
            {lines.map((line) => (
              <line
                key={line.key}
                x1={line.x1}
                y1={line.y1}
                x2={line.x2}
                y2={line.y2}
                stroke="#C8102E"
                strokeWidth="2"
                strokeLinecap="round"
              />
            ))}
          </svg>
        )}

        {/* Column A */}
        <div className="ex-matching-col">
          {question.leftItems.map((item) => {
            const isSelected = selectedLeftId === item.id
            const linkedRightId = pairs[item.id]

            return (
              <button
                key={item.id}
                type="button"
                ref={(el) => {
                  leftRefs.current[item.id] = el
                }}
                onClick={() => handleSelectLeft(item.id)}
                className={`ex-match-card ${isSelected ? 'is-selected' : ''} ${
                  linkedRightId ? 'is-linked' : ''
                }`}
              >
                <span className="ex-match-code">{item.code}</span>
                <div className="ex-match-body">
                  {item.imageUrl && (
                    <img
                      src={item.imageUrl}
                      alt={item.text || `Hình ảnh ${item.code}`}
                      className="ex-match-image"
                      onLoad={recomputeLines}
                    />
                  )}
                  {item.text && <span className="ex-match-text">{item.text}</span>}
                  {item.subtext && <span className="ex-match-subtext">{item.subtext}</span>}
                  {(item.audioUrl || item.audioText) && (
                    <div className="ex-match-meta-row">
                      <span
                        role="button"
                        tabIndex={0}
                        className={`ex-inline-audio-chip ${
                          playingAudioId === item.id ? 'is-playing' : ''
                        }`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onPlayAudio(item.id, (item.audioUrl || item.audioText)!)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            e.stopPropagation()
                            onPlayAudio(item.id, (item.audioUrl || item.audioText)!)
                          }
                        }}
                      >
                        <Volume2 size={13} />
                        <span>
                          {playingAudioId === item.id
                            ? 'Đang phát…'
                            : item.audioUrl
                              ? 'Nghe âm thanh'
                              : 'Nghe mẫu'}
                        </span>
                      </span>
                    </div>
                  )}
                </div>
              </button>
            )
          })}
        </div>

        {/* Column B */}
        <div className="ex-matching-col">
          {question.rightItems.map((item) => {
            const pairedLeftCode = rightToLeftCode[item.id]
            return (
              <button
                key={item.id}
                type="button"
                ref={(el) => {
                  rightRefs.current[item.id] = el
                }}
                onClick={() => handleSelectRight(item.id)}
                className={`ex-match-card ex-match-card-right ${
                  pairedLeftCode ? 'is-linked' : ''
                } ${selectedLeftId ? 'is-targetable' : ''}`}
              >
                <div className="ex-match-body">
                  {item.imageUrl && (
                    <img
                      src={item.imageUrl}
                      alt={item.text || `Hình ảnh ${item.code}`}
                      className="ex-match-image"
                      onLoad={recomputeLines}
                    />
                  )}
                  {item.text && <span className="ex-match-text">{item.text}</span>}
                  {item.subtext && <span className="ex-match-subtext">{item.subtext}</span>}
                  {(item.audioUrl || item.audioText) && (
                    <div className="ex-match-meta-row">
                      <span
                        role="button"
                        tabIndex={0}
                        className={`ex-inline-audio-chip ${
                          playingAudioId === item.id ? 'is-playing' : ''
                        }`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onPlayAudio(item.id, (item.audioUrl || item.audioText)!)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            e.stopPropagation()
                            onPlayAudio(item.id, (item.audioUrl || item.audioText)!)
                          }
                        }}
                      >
                        <Volume2 size={13} />
                        <span>
                          {playingAudioId === item.id
                            ? 'Đang phát…'
                            : item.audioUrl
                              ? 'Nghe âm thanh'
                              : 'Nghe mẫu'}
                        </span>
                      </span>
                    </div>
                  )}
                </div>
                <span className="ex-match-code ex-match-code-secondary">{item.code}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* --------------------------------------------------------------------------
   Sub-component: Word Order Question (Drag-and-Drop + Click to Add/Remove/Reorder)
   -------------------------------------------------------------------------- */
const WordOrderQuestionBody: React.FC<{
  question: WordOrderQuestion
  selectedTokenIds: string[]
  onChangeSelected: (nextIds: string[]) => void
}> = ({ question, selectedTokenIds, onChangeSelected }) => {
  const [draggedTokenId, setDraggedTokenId] = useState<string | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)

  const tokenMap = useMemo(
    () => new Map(question.tokens.map((t) => [t.id, t])),
    [question.tokens]
  )
  const selectedSet = useMemo(() => new Set(selectedTokenIds), [selectedTokenIds])
  const remainingTokens = question.tokens.filter((t) => !selectedSet.has(t.id))

  const handleAddToken = (tokenId: string) => {
    if (selectedSet.has(tokenId)) return
    onChangeSelected([...selectedTokenIds, tokenId])
  }

  const handleRemoveToken = (tokenId: string) => {
    onChangeSelected(selectedTokenIds.filter((id) => id !== tokenId))
  }

  const handleMoveToken = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= selectedTokenIds.length) return
    const next = [...selectedTokenIds]
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    onChangeSelected(next)
  }

  const handleDropOnTray = (e: React.DragEvent, targetIndex?: number) => {
    e.preventDefault()
    const tokenId = e.dataTransfer.getData('text/plain') || draggedTokenId
    setDraggedTokenId(null)
    setDragOverIndex(null)
    if (!tokenId || !tokenMap.has(tokenId)) return

    const without = selectedTokenIds.filter((id) => id !== tokenId)
    if (typeof targetIndex === 'number' && targetIndex >= 0 && targetIndex <= without.length) {
      without.splice(targetIndex, 0, tokenId)
      onChangeSelected(without)
    } else {
      onChangeSelected([...without, tokenId])
    }
  }

  return (
    <div className="ex-word-order-wrapper">
      {(question.imageUrl || question.audioUrl) && (
        <div className="mb-3 flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          {question.imageUrl && (
            <img
              src={question.imageUrl}
              alt="Hình minh họa câu hỏi"
              className="max-h-56 w-auto max-w-full rounded-lg border border-slate-200 object-contain"
              loading="lazy"
            />
          )}
          {question.audioUrl && (
            <audio
              controls
              preload="metadata"
              src={question.audioUrl}
              className="h-9 w-full max-w-md"
            />
          )}
        </div>
      )}
      {/* Answer tray */}
      <div
        className={`ex-sentence-tray ${draggedTokenId ? 'is-drop-ready' : ''}`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => handleDropOnTray(e)}
      >
        <div className="ex-sentence-tray-label">KHAY CÂU HOÀN CHỈNH CỦA BẠN:</div>
        {selectedTokenIds.length === 0 ? (
          <p className="ex-sentence-tray-placeholder">
            Nhấp vào các từ bên dưới hoặc kéo thả vào đây để ghép thành câu hoàn chỉnh…
          </p>
        ) : (
          <div className="ex-sentence-chips">
            {selectedTokenIds.map((tokenId, index) => {
              const token = tokenMap.get(tokenId)
              if (!token) return null
              return (
                <div
                  key={token.id}
                  draggable
                  onDragStart={(e) => {
                    setDraggedTokenId(token.id)
                    e.dataTransfer.setData('text/plain', token.id)
                    e.dataTransfer.effectAllowed = 'move'
                  }}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDragOverIndex(index)
                  }}
                  onDragLeave={() => setDragOverIndex(null)}
                  onDrop={(e) => {
                    e.stopPropagation()
                    handleDropOnTray(e, index)
                  }}
                  onDragEnd={() => {
                    setDraggedTokenId(null)
                    setDragOverIndex(null)
                  }}
                  className={`ex-word-chip is-placed ${
                    dragOverIndex === index ? 'is-drag-over' : ''
                  }`}
                >
                  {index > 0 && (
                    <button
                      type="button"
                      className="ex-chip-move-btn"
                      onClick={() => handleMoveToken(index, -1)}
                      aria-label={`Chuyển "${token.text}" sang trái`}
                      title="Chuyển sang trái"
                    >
                      <ChevronLeft size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="ex-chip-text-btn"
                    onClick={() => handleRemoveToken(token.id)}
                    title="Nhấp để gỡ khỏi câu"
                  >
                    {token.text}
                  </button>
                  {index < selectedTokenIds.length - 1 && (
                    <button
                      type="button"
                      className="ex-chip-move-btn"
                      onClick={() => handleMoveToken(index, 1)}
                      aria-label={`Chuyển "${token.text}" sang phải`}
                      title="Chuyển sang phải"
                    >
                      <ChevronRight size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="ex-chip-remove-btn"
                    onClick={() => handleRemoveToken(token.id)}
                    aria-label={`Gỡ từ "${token.text}"`}
                    title="Gỡ từ"
                  >
                    <X size={12} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Word bank */}
      <div className="ex-word-bank-header">
        <span>NGÂN HÀNG TỪ (NHẤP HOẶC KÉO ĐỂ THÊM):</span>
        {selectedTokenIds.length > 0 && (
          <button
            type="button"
            className="ex-word-reset-btn"
            onClick={() => onChangeSelected([])}
          >
            <RotateCcw size={13} />
            <span>Xếp lại từ đầu</span>
          </button>
        )}
      </div>
      <div className="ex-word-bank">
        {remainingTokens.length === 0 ? (
          <span className="ex-word-bank-empty">
            Bạn đã sử dụng hết tất cả các từ. Bạn có thể kéo thả hoặc bấm vào từng từ ở khay trên để điều chỉnh lại vị trí.
          </span>
        ) : (
          remainingTokens.map((token) => (
            <button
              key={token.id}
              type="button"
              draggable
              onDragStart={(e) => {
                setDraggedTokenId(token.id)
                e.dataTransfer.setData('text/plain', token.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => {
                setDraggedTokenId(null)
                setDragOverIndex(null)
              }}
              onClick={() => handleAddToken(token.id)}
              className="ex-word-chip is-bank"
            >
              <Plus size={13} className="text-brand-600 shrink-0" />
              <span>{token.text}</span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}

/* --------------------------------------------------------------------------
   Main Page: StudentCourseExercisesPage
   -------------------------------------------------------------------------- */
export const StudentCourseExercisesPage: React.FC<StudentCourseExercisesPageProps> = ({
  courseSlug,
}) => {
  const { user, accessToken, refreshSession } = useAuth()

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [courseTitle, setCourseTitle] = useState('Khóa học tiếng Anh')
  const [courseInstructor, setCourseInstructor] = useState('')
  const [resolvedSlug, setResolvedSlug] = useState(courseSlug)
  const [lessons, setLessons] = useState<SidebarLessonSummary[]>([])

  const [exerciseSets, setExerciseSets] = useState<CourseExerciseSet[]>([])
  const [exerciseDetailsById, setExerciseDetailsById] = useState<
    Record<string, CourseExerciseSet>
  >({})
  const [detailLoading, setDetailLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [activeExerciseId, setActiveExerciseId] = useState<string>('')
  const [isSidebarOpen, setIsSidebarOpen] = useState(true)
  const [answers, setAnswers] = useState<ExerciseAnswersMap>({})
  const [showVocabHints, setShowVocabHints] = useState<Record<string, boolean>>({})
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [submissionsByExercise, setSubmissionsByExercise] = useState<
    Record<string, GradedExerciseSummary | null>
  >({})
  const hasHydratedDraft = useRef(false)

  const studentProfile: StudentProfile = useMemo(
    () => ({
      name: user?.fullName || 'Học viên',
      email: user?.email || '',
      role: formatUserRoleVietnamese(user?.role),
      avatarUrl: user?.avatarUrl ?? null,
      streakDays: 0,
      weeklyGoalPercent: 0,
      weeklyLessonsCompleted: 0,
      weeklyLessonsTarget: 0,
    }),
    [user]
  )

  const activeExerciseSummary: CourseExerciseSet | null = useMemo(
    () => exerciseSets.find((item) => item.id === activeExerciseId) ?? exerciseSets[0] ?? null,
    [activeExerciseId, exerciseSets]
  )
  const activeExercise: CourseExerciseSet | null = activeExerciseSummary
    ? (exerciseDetailsById[activeExerciseSummary.id] ?? activeExerciseSummary)
    : null
  const questions: CourseExerciseQuestion[] = useMemo(
    () => activeExercise?.questions ?? [],
    [activeExercise]
  )
  const submission = activeExercise ? (submissionsByExercise[activeExercise.id] ?? null) : null

  // Fetch real course info & lessons (keeps student session, never redirects to admin/login)
  useEffect(() => {
    let active = true
    async function loadCourseContext() {
      setLoading(true)
      setLoadError(null)
      try {
        const refreshToken = async () => (await refreshSession()).accessToken

        const enrolledList = accessToken
          ? await courseCatalogApi.getMyCourses(accessToken).catch(() => [])
          : []

        if (!active) return

        const matchedEnrolled = enrolledList.find(
          (item) =>
            item.slug === courseSlug ||
            item.course_id === courseSlug ||
            item.id === courseSlug
        )

        let targetCourseId = matchedEnrolled?.course_id || courseSlug

        if (matchedEnrolled) {
          setCourseTitle(matchedEnrolled.title)
          setCourseInstructor(matchedEnrolled.teacher?.full_name || '')
          setResolvedSlug(matchedEnrolled.slug || matchedEnrolled.course_id)
        } else {
          // Fallback to public catalog lookup for title/instructor if needed
          try {
            const catalogCourse = await courseCatalogApi.get(courseSlug, accessToken || undefined)
            if (active && catalogCourse) {
              setCourseTitle(catalogCourse.title)
              setCourseInstructor(catalogCourse.instructor || '')
              setResolvedSlug(catalogCourse.slug || courseSlug)
              targetCourseId = catalogCourse.id || courseSlug
            }
          } catch {
            // Keep default title
          }
        }

        const [topics, apiExerciseList] = await Promise.all([
          accessToken
            ? lessonApi.getTopics(targetCourseId, accessToken, refreshToken).catch(() => [])
            : Promise.resolve([]),
          accessToken
            ? exerciseApi.listByCourse(targetCourseId, accessToken, refreshToken).catch(() => [])
            : Promise.resolve([]),
        ])

        if (!active) return

        const mappedSets = apiExerciseList.map((summary, idx) =>
          mapApiExerciseSummary(summary, idx)
        )
        setExerciseSets(mappedSets)
        setExerciseDetailsById({})
        setActiveExerciseId(mappedSets[0]?.id ?? '')

        if (Array.isArray(topics) && topics.length > 0) {
          const flattened: SidebarLessonSummary[] = []
          let num = 1
          for (const topic of topics) {
            for (const lesson of topic.lessons ?? []) {
              const isDone = Boolean(lesson.progress?.is_completed)
              const pct = isDone ? 100 : Math.round(Number(lesson.progress?.progress_percent ?? 0))
              flattened.push({
                id: lesson.id,
                lessonNumber: num++,
                title: lesson.title,
                status: isDone ? 'completed' : pct > 0 ? 'in_progress' : 'not_started',
                progressPercent: pct,
              })
            }
          }
          setLessons(flattened)
        }
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'Không thể tải thông tin khóa học lúc này.'
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadCourseContext()
    return () => {
      active = false
    }
  }, [accessToken, courseSlug, refreshSession])

  // Tải chi tiết câu hỏi thật từ API khi chọn một bài tập
  useEffect(() => {
    if (!activeExerciseSummary || !accessToken) return
    if (exerciseDetailsById[activeExerciseSummary.id]) return

    let active = true
    async function loadDetail() {
      setDetailLoading(true)
      try {
        const refreshToken = async () => (await refreshSession()).accessToken
        const detail = await exerciseApi.getDetail(
          activeExerciseSummary!.id,
          accessToken,
          refreshToken
        )
        if (!active) return
        const mapped = mapApiExerciseDetailToSet(detail, activeExerciseSummary!.number)
        setExerciseDetailsById((prev) => ({
          ...prev,
          [mapped.id]: mapped,
        }))
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'Không thể tải câu hỏi của bài tập này.'
          )
        }
      } finally {
        if (active) setDetailLoading(false)
      }
    }

    void loadDetail()
    return () => {
      active = false
    }
  }, [accessToken, activeExerciseSummary, exerciseDetailsById, refreshSession])

  // Restore saved draft when switching exercise or mounting
  useEffect(() => {
    if (!activeExercise?.id) {
      setAnswers({})
      return
    }
    hasHydratedDraft.current = false
    const draft = readExerciseDraft(user?.id, courseSlug, activeExercise.id)
    if (draft) {
      setAnswers(draft.answers)
    } else {
      setAnswers({})
    }
    hasHydratedDraft.current = true
  }, [activeExercise?.id, courseSlug, user?.id])

  // Auto-save draft whenever answers change (while not submitted)
  useEffect(() => {
    if (!hasHydratedDraft.current || !activeExercise?.id || submission) return
    const nowIso = new Date().toISOString()
    saveExerciseDraft(user?.id, courseSlug, activeExercise.id, {
      answers,
      updatedAt: nowIso,
    })
  }, [activeExercise?.id, answers, courseSlug, submission, user?.id])

  // Close confirm modal on Escape
  useEffect(() => {
    if (!showConfirmModal) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowConfirmModal(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showConfirmModal])

  // Stop speech synthesis on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
    }
  }, [])

  const courseDetailHref = `/student/courses/${encodeURIComponent(resolvedSlug || courseSlug)}`
  const totalQuestions = questions.length

  // Gom các câu hỏi cùng loại vào cùng một Câu (1 card duy nhất)
  const groupedQuestionSections = useMemo(() => {
    const order: CourseExerciseQuestionType[] = []
    const byType = new Map<CourseExerciseQuestionType, CourseExerciseQuestion[]>()
    for (const q of questions) {
      if (!byType.has(q.type)) {
        order.push(q.type)
        byType.set(q.type, [])
      }
      byType.get(q.type)!.push(q)
    }
    return order.map((type, idx) => {
      const items = byType.get(type)!
      const title =
        items.length === 1
          ? items[0]!.prompt
          : type === 'word_order'
            ? 'Sắp xếp câu'
            : COURSE_EXERCISE_TYPE_LABELS[type]
      return {
        type,
        sectionNumber: idx + 1,
        title,
        items,
      }
    })
  }, [questions])

  const answeredFlags = useMemo(
    () => questions.map((q) => isQuestionAnswered(q, answers[q.id])),
    [answers, questions]
  )
  const answeredCount = answeredFlags.filter(Boolean).length
  const unansweredCount = totalQuestions - answeredCount
  const completedExercisesCount = exerciseSets.filter((set) =>
    Boolean(set.completed || submissionsByExercise[set.id])
  ).length
  const exerciseProgressPercent =
    exerciseSets.length > 0
      ? Math.round((completedExercisesCount / exerciseSets.length) * 100)
      : 0

  const activeAudioRef = useRef<HTMLAudioElement | null>(null)

  const stopAllAudio = useCallback(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause()
      activeAudioRef.current.currentTime = 0
      activeAudioRef.current = null
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  }, [])

  useEffect(() => {
    return () => stopAllAudio()
  }, [stopAllAudio])

  const handlePlayAudio = (id: string, source: string) => {
    if (playingAudioId === id) {
      stopAllAudio()
      setPlayingAudioId(null)
      return
    }
    stopAllAudio()
    setPlayingAudioId(id)
    const isMediaUrl = /^https?:\/\/|^data:audio\//i.test(source.trim())
    if (isMediaUrl) {
      const audio = new Audio(source)
      activeAudioRef.current = audio
      audio.onended = () => {
        if (activeAudioRef.current === audio) activeAudioRef.current = null
        setPlayingAudioId((prev) => (prev === id ? null : prev))
      }
      audio.onerror = () => {
        if (activeAudioRef.current === audio) activeAudioRef.current = null
        setPlayingAudioId((prev) => (prev === id ? null : prev))
      }
      void audio.play().catch(() => {
        if (activeAudioRef.current === audio) activeAudioRef.current = null
        setPlayingAudioId((prev) => (prev === id ? null : prev))
      })
      return
    }
    speakEnglishSample(source, () => {
      setPlayingAudioId((prev) => (prev === id ? null : prev))
    })
  }

  const handleToggleMultipleChoice = (question: MultipleChoiceQuestion, optionId: string) => {
    setAnswers((prev) => {
      const existing = Array.isArray(prev[question.id]) ? (prev[question.id] as string[]) : []
      if (!question.multiSelect) {
        return { ...prev, [question.id]: [optionId] }
      }
      const has = existing.includes(optionId)
      const next = has ? existing.filter((id) => id !== optionId) : [...existing, optionId]
      return { ...prev, [question.id]: next }
    })
  }

  const handleChangeFillBlank = (question: FillBlankQuestion, blankId: string, value: string) => {
    setAnswers((prev) => {
      const existing =
        prev[question.id] && !Array.isArray(prev[question.id])
          ? (prev[question.id] as Record<string, string>)
          : {}
      return {
        ...prev,
        [question.id]: {
          ...existing,
          [blankId]: value,
        },
      }
    })
  }

  const handleChangeMatching = (question: MatchingQuestion, nextPairs: Record<string, string>) => {
    setAnswers((prev) => ({
      ...prev,
      [question.id]: nextPairs,
    }))
  }

  const handleChangeWordOrder = (question: WordOrderQuestion, nextIds: string[]) => {
    setAnswers((prev) => ({
      ...prev,
      [question.id]: nextIds,
    }))
  }

  const handleSelectExercise = (exerciseId: string) => {
    if (exerciseId === activeExercise?.id) return
    stopAllAudio()
    setPlayingAudioId(null)
    setShowVocabHints({})
    setActiveExerciseId(exerciseId)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleConfirmSubmit = async () => {
    if (!activeExercise || submitting) return
    setSubmitting(true)
    try {
      const refreshToken = async () => (await refreshSession()).accessToken
      const submissionAnswers = buildApiSubmissionAnswers(questions, answers)
      const apiResult = await exerciseApi.submit(
        activeExercise.id,
        submissionAnswers,
        accessToken,
        refreshToken
      )
      const graded = mapSubmitResultToSummary(questions, apiResult)
      setSubmissionsByExercise((prev) => ({
        ...prev,
        [activeExercise.id]: graded,
      }))
      setExerciseSets((prev) =>
        prev.map((item) =>
          item.id === activeExercise.id ? { ...item, completed: true } : item
        )
      )
      clearExerciseDraft(user?.id, courseSlug, activeExercise.id)
      setShowConfirmModal(false)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setShowConfirmModal(false)
      setLoadError(err instanceof Error ? err.message : 'Không thể nộp bài tập lúc này.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleRetryExercise = () => {
    if (!activeExercise) return
    setSubmissionsByExercise((prev) => ({
      ...prev,
      [activeExercise.id]: null,
    }))
    setAnswers({})
    setShowVocabHints({})
    clearExerciseDraft(user?.id, courseSlug, activeExercise.id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="ex-page-shell">
      <StudentHeader student={studentProfile} activePage="my-courses" />

      <main className="ex-page-main">
        {/* Breadcrumb + Back to Course */}
        <div className="ex-breadcrumb-row">
          <nav aria-label="Điều hướng đường dẫn" className="ex-breadcrumbs">
            <a href="/my-courses" className="ex-breadcrumb-link">
              Khóa học của tôi
            </a>
            <span className="ex-breadcrumb-sep">›</span>
            <a href={courseDetailHref} className="ex-breadcrumb-link">
              {courseTitle}
            </a>
            <span className="ex-breadcrumb-sep">›</span>
            <span className="ex-breadcrumb-current">Bài tập</span>
          </nav>

          <a href={courseDetailHref} className="ex-back-course-btn">
            <ArrowLeft size={14} />
            <span>Quay lại khóa học</span>
          </a>
        </div>

        {/* Course Header Banner (Matches Figma top card) */}
        <section className="ex-course-banner" aria-label="Thông tin khóa học">
          <div className="ex-course-banner-left">
            <h1 className="ex-course-title">{courseTitle}</h1>
            <div className="ex-course-meta-row">
              {courseInstructor && (
                <span className="ex-course-meta-item">
                  <User size={14} className="text-brand-600" />
                  <span>
                    Giảng viên: <strong>{courseInstructor}</strong>
                  </span>
                </span>
              )}
              <span className="ex-course-meta-item">
                <BookOpen size={14} className="text-brand-600" />
                <span>{lessons.length > 0 ? `${lessons.length} bài học` : 'Khóa học trực tuyến'}</span>
              </span>
              <span className="ex-course-meta-item">
                <ClipboardList size={14} className="text-brand-600" />
                <span>
                  Bài tập tổng hợp ({exerciseSets.length} bài)
                </span>
              </span>
            </div>
          </div>

          <div className="ex-course-progress-box">
            <div className="ex-course-progress-top">
              <span>Tiến độ bài tập</span>
              <strong>
                {exerciseSets.length > 0
                  ? `${completedExercisesCount}/${exerciseSets.length} bài (${exerciseProgressPercent}%)`
                  : '0%'}
              </strong>
            </div>
            <div className="ex-progress-track">
              <div
                className="ex-progress-fill"
                style={{ width: `${Math.min(100, Math.max(0, exerciseProgressPercent))}%` }}
              />
            </div>
            <span className="ex-course-progress-sub">
              {exerciseSets.length > 0
                ? `Đã hoàn thành ${completedExercisesCount}/${exerciseSets.length} bài tập`
                : 'Chưa có bài tập nào'}
            </span>
          </div>
        </section>

        {loading ? (
          <div className="ex-loading-card" role="status">
            <LoaderCircle size={26} className="animate-spin text-brand-600" />
            <p>Đang tải bài tập tổng hợp của khóa học…</p>
          </div>
        ) : loadError ? (
          <div className="ex-error-card" role="alert">
            <AlertCircle size={26} className="text-brand-600" />
            <p>{loadError}</p>
            <a href={courseDetailHref} className="ex-btn-primary">
              Quay lại khóa học
            </a>
          </div>
        ) : exerciseSets.length === 0 || !activeExercise ? (
          <div className="ex-error-card" role="status">
            <ClipboardList size={28} className="text-brand-600" />
            <p>Khóa học này hiện chưa có bài tập nào được xuất bản.</p>
            <a href={courseDetailHref} className="ex-btn-primary">
              Quay lại khóa học
            </a>
          </div>
        ) : (
          <div className={`ex-main-grid ${isSidebarOpen ? '' : 'is-sidebar-collapsed'}`}>
            {/* LEFT COLUMN: Single Unified Exercise Section */}
            <div className="ex-left-column">
              <section className="ex-unified-sheet" aria-labelledby="ex-heading-title">
                <header className="ex-sheet-header">
                  <h2 id="ex-heading-title" className="ex-intro-title">
                    {activeExercise.title}
                  </h2>
                  <p className="ex-intro-desc">{activeExercise.description}</p>
                </header>

                {detailLoading ? (
                  <div className="ex-sheet-state" role="status">
                    <LoaderCircle size={24} className="animate-spin text-brand-600" />
                    <p>Đang tải câu hỏi của bài tập…</p>
                  </div>
                ) : submission ? (
                  <div className="ex-result-section" aria-label="Kết quả bài tập tổng hợp">
                  <div className="ex-result-summary-card">
                    <div className="ex-result-icon-badge">
                      <Award size={30} />
                    </div>
                    <div className="ex-result-summary-text">
                      <span className="ex-result-kicker">Kết quả bài tập tổng hợp</span>
                      <h3>
                        Bạn đạt {submission.earnedPoints}/{submission.maxPoints} điểm (
                        {submission.scorePercent}%)
                      </h3>
                      <p>
                        Trả lời chính xác <strong>{submission.correctCount}/{submission.totalQuestions}</strong> câu hỏi.{' '}
                        {submission.correctCount === submission.totalQuestions
                          ? 'Xuất sắc! Bạn đã nắm rất vững kiến thức của toàn khóa học.'
                          : 'Hãy xem các gợi ý bên dưới cho những câu cần ôn lại và thử làm lại để nâng điểm nhé.'}
                      </p>
                    </div>
                    <div className="ex-result-actions">
                      <button
                        type="button"
                        className="ex-btn-primary"
                        onClick={handleRetryExercise}
                      >
                        <RotateCcw size={15} />
                        <span>Làm lại bài tập</span>
                      </button>
                      <a href={courseDetailHref} className="ex-btn-secondary">
                        <ArrowLeft size={15} />
                        <span>Quay lại khóa học</span>
                      </a>
                    </div>
                  </div>

                  {/* Per-question feedback list (Hints ONLY for incorrect questions, no correct answers) */}
                  <div className="ex-result-list">
                    {submission.results.map((item) => (
                      <article
                        key={item.questionId}
                        className={`ex-result-item ${item.isCorrect ? 'is-correct' : 'is-wrong'}`}
                      >
                        <div className="ex-result-item-top">
                          <div className="ex-result-item-badges">
                            <span className="ex-result-q-num">Câu {item.questionNumber}</span>
                            <span className="ex-result-q-type">
                              {COURSE_EXERCISE_TYPE_LABELS[item.type]}
                            </span>
                          </div>
                          <span
                            className={`ex-result-status-pill ${
                              item.isCorrect ? 'is-correct' : 'is-wrong'
                            }`}
                          >
                            {item.isCorrect ? (
                              <>
                                <CheckCircle2 size={14} /> Đúng (+{item.earnedPoints}đ)
                              </>
                            ) : (
                              <>
                                <AlertCircle size={14} /> Cần ôn lại (0/{item.maxPoints}đ)
                              </>
                            )}
                          </span>
                        </div>
                        <p className="ex-result-prompt">{item.prompt}</p>
                        {!item.isCorrect && (
                          <div className="ex-result-hint-box">
                            <Lightbulb size={15} className="shrink-0 text-amber-600 mt-0.5" />
                            <span>{item.hint}</span>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              ) : (
                /* ALL QUESTION GROUPS INSIDE ONE UNIFIED SECTION */
                <>
                  <div className="ex-sheet-questions">
                    {groupedQuestionSections.map((section, sIdx) => (
                      <article
                        key={section.type}
                        id={`ex-section-${section.type}`}
                        className={`ex-sheet-question-block ${sIdx > 0 ? 'has-divider' : ''}`}
                      >
                        {/* Card Header: Red pill prompt for this question type */}
                        <div className="ex-question-card-header">
                          <div className="ex-question-pill-title">
                            <span>
                              Câu {section.sectionNumber}: {section.title}
                            </span>
                          </div>
                        </div>

                        <div className="ex-question-group-items">
                          {section.items.map((question, itemIdx) => (
                            <div
                              key={question.id}
                              id={`ex-question-${question.id}`}
                              className={`ex-question-subitem ${itemIdx > 0 ? 'has-divider' : ''}`}
                            >
                              {/* Show sub-prompt when multiple MC questions share one card */}
                              {section.items.length > 1 && question.type === 'multiple_choice' && (
                                <p className="ex-subitem-prompt">
                                  <strong>{itemIdx + 1}.</strong> {question.prompt}
                                </p>
                              )}

                              {/* Optional Audio Strip */}
                              {question.audioText && (
                                <button
                                  type="button"
                                  className={`ex-audio-bar ${
                                    playingAudioId === question.id ? 'is-playing' : ''
                                  }`}
                                  onClick={() => handlePlayAudio(question.id, question.audioText!)}
                                >
                                  <span className="ex-audio-circle">
                                    <Volume2 size={16} />
                                  </span>
                                  <div className="ex-audio-text">
                                    <strong>
                                      {playingAudioId === question.id
                                        ? 'Đang phát đoạn mẫu tiếng Anh…'
                                        : question.audioLabel || 'Nghe đoạn hội thoại mẫu'}
                                    </strong>
                                    <span>Nhấn để nghe lại phát âm chuẩn</span>
                                  </div>
                                </button>
                              )}

                              {/* BODY BY QUESTION TYPE */}
                              {question.type === 'multiple_choice' && (
                                <div className="ex-mc-body">
                                  {question.imageUrl && (
                                    <div className="mb-3 overflow-hidden rounded-xl border border-[#E5E7EB] bg-white p-2">
                                      <img
                                        src={question.imageUrl}
                                        alt={`Hình minh họa câu hỏi`}
                                        className="max-h-72 w-full rounded-lg object-contain"
                                      />
                                    </div>
                                  )}
                                  {question.audioUrl && activeExercise && (
                                    <div className="mb-3">
                                      <QuestionAudioPlayer
                                        exerciseId={activeExercise.id}
                                        questionId={question.id}
                                        audioUrl={question.audioUrl}
                                      />
                                    </div>
                                  )}
                                  <p className="ex-mc-mode-hint">
                                    {question.multiSelect
                                      ? 'Có thể chọn nhiều đáp án đúng.'
                                      : 'Chọn một đáp án đúng nhất.'}
                                  </p>
                                  <div className="ex-mc-options">
                                    {question.options.map((opt) => {
                                      const selectedIds = Array.isArray(answers[question.id])
                                        ? (answers[question.id] as string[])
                                        : []
                                      const isSelected = selectedIds.includes(opt.id)
                                      return (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() => handleToggleMultipleChoice(question, opt.id)}
                                          className={`ex-mc-option ${isSelected ? 'is-selected' : ''}`}
                                          aria-pressed={isSelected}
                                        >
                                          <span
                                            className={`ex-mc-indicator ${
                                              question.multiSelect ? 'is-checkbox' : 'is-radio'
                                            } ${isSelected ? 'is-selected' : ''}`}
                                          >
                                            {isSelected && <Check size={12} />}
                                          </span>
                                          <span className="ex-mc-option-text">
                                            <strong>{opt.label}.</strong> {opt.text}
                                          </span>
                                        </button>
                                      )
                                    })}
                                  </div>
                                </div>
                              )}

                              {question.type === 'fill_blank' && (
                                <div className="ex-fill-body">
                                  <div className="ex-fill-sentence-box">
                                    {question.parts.map((part, pIdx) => {
                                      if (part.kind === 'text') {
                                        return <span key={pIdx}>{part.text}</span>
                                      }
                                      const blankId = part.blankId || `b${pIdx}`
                                      const currentMap =
                                        answers[question.id] && !Array.isArray(answers[question.id])
                                          ? (answers[question.id] as Record<string, string>)
                                          : {}
                                      const val = currentMap[blankId] ?? ''
                                      return (
                                        <input
                                          key={blankId}
                                          type="text"
                                          value={val}
                                          onChange={(e) =>
                                            handleChangeFillBlank(question, blankId, e.target.value)
                                          }
                                          placeholder={part.placeholder || 'Nhập từ...'}
                                          aria-label={`Ô điền từ ${blankId}`}
                                          className={`ex-fill-input ${val.trim() ? 'has-value' : ''}`}
                                        />
                                      )
                                    })}
                                  </div>

                                  {question.vocabularyHints.length > 0 && (
                                    <div className="ex-vocab-hint-area">
                                      <button
                                        type="button"
                                        className="ex-vocab-hint-toggle"
                                        onClick={() =>
                                          setShowVocabHints((prev) => ({
                                            ...prev,
                                            [question.id]: !prev[question.id],
                                          }))
                                        }
                                      >
                                        <HelpCircle size={14} />
                                        <span>
                                          {showVocabHints[question.id]
                                            ? 'Ẩn gợi ý từ vựng tiếng Anh'
                                            : 'Xem gợi ý từ vựng tiếng Anh'}
                                        </span>
                                      </button>
                                      {showVocabHints[question.id] && (
                                        <div className="ex-vocab-hint-chips">
                                          {question.vocabularyHints.map((hintItem) => (
                                            <span key={hintItem} className="ex-vocab-chip">
                                              {hintItem}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}

                              {question.type === 'matching' && (
                                <MatchingQuestionBody
                                  question={question}
                                  pairs={
                                    answers[question.id] && !Array.isArray(answers[question.id])
                                      ? (answers[question.id] as Record<string, string>)
                                      : {}
                                  }
                                  onChangePairs={(next) => handleChangeMatching(question, next)}
                                  playingAudioId={playingAudioId}
                                  onPlayAudio={handlePlayAudio}
                                />
                              )}

                              {question.type === 'word_order' && (
                                <WordOrderQuestionBody
                                  question={question}
                                  selectedTokenIds={
                                    Array.isArray(answers[question.id])
                                      ? (answers[question.id] as string[])
                                      : []
                                  }
                                  onChangeSelected={(nextIds) =>
                                    handleChangeWordOrder(question, nextIds)
                                  }
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      </article>
                    ))}
                  </div>

                  {/* Bottom Submit Action Bar (inside same section) */}
                  <footer className="ex-sheet-footer">
                    <span className="ex-bottom-summary-text">
                      Đã hoàn thành <strong>{answeredCount}/{totalQuestions}</strong> câu
                    </span>

                    <div className="ex-bottom-action-right">
                      <button
                        type="button"
                        className="ex-btn-primary"
                        disabled={submitting || questions.length === 0}
                        onClick={() => setShowConfirmModal(true)}
                      >
                        {submitting && <LoaderCircle size={15} className="animate-spin" />}
                        <span>{submitting ? 'Đang nộp bài…' : 'Nộp bài'}</span>
                      </button>
                    </div>
                  </footer>
                </>
              )}
              </section>
            </div>

            {/* RIGHT COLUMN: Collapsible Exercise List Sidebar */}
            <aside
              className={`ex-sidebar-column ${isSidebarOpen ? 'is-open' : 'is-collapsed'}`}
              aria-label="Danh sách bài tập"
            >
              <div className="ex-sidebar-card">
                <div className="ex-sidebar-header">
                  <button
                    type="button"
                    className="ex-sidebar-menu-btn"
                    onClick={() => setIsSidebarOpen((open) => !open)}
                    aria-expanded={isSidebarOpen}
                    aria-label={isSidebarOpen ? 'Thu gọn danh sách bài tập' : 'Mở danh sách bài tập'}
                    title={isSidebarOpen ? 'Thu gọn danh sách bài tập' : 'Mở danh sách bài tập'}
                  >
                    <Menu size={18} />
                  </button>
                  {isSidebarOpen && (
                    <>
                      <h3>Danh sách bài tập</h3>
                      <span className="ex-sidebar-count-pill">{exerciseSets.length} bài</span>
                    </>
                  )}
                </div>

                {isSidebarOpen && (
                  <div className="ex-sidebar-list" role="list">
                    {exerciseSets.map((exSet) => {
                      const isActive = exSet.id === activeExercise.id
                      const exSubmission = submissionsByExercise[exSet.id]
                      return (
                        <button
                          key={exSet.id}
                          type="button"
                          onClick={() => handleSelectExercise(exSet.id)}
                          className={`ex-sidebar-exercise-item ${isActive ? 'is-active' : ''} ${
                            exSubmission ? 'is-submitted' : ''
                          }`}
                          aria-current={isActive ? 'page' : undefined}
                        >
                          <span
                            className={`ex-sidebar-lesson-badge ${
                              isActive
                                ? 'is-active'
                                : exSubmission
                                ? 'is-completed'
                                : ''
                            }`}
                          >
                            {exSubmission && !isActive ? (
                              <Check size={13} />
                            ) : (
                              String(exSet.number).padStart(2, '0')
                            )}
                          </span>
                          <div className="ex-sidebar-lesson-info">
                            <span className="ex-sidebar-lesson-title">{exSet.title}</span>
                            <span className="ex-sidebar-lesson-status">
                              {exSubmission
                                ? `Đã nộp • ${exSubmission.earnedPoints}/${exSubmission.maxPoints}đ (${exSubmission.scorePercent}%)`
                                : isActive
                                ? `Đang làm • ${answeredCount}/${totalQuestions} câu`
                                : exSet.subtitle}
                            </span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* Confirm Submission Modal */}
      {showConfirmModal && (
        <div
          className="ex-modal-backdrop"
          onClick={() => {
            if (!submitting) setShowConfirmModal(false)
          }}
          role="presentation"
        >
          <div
            className="ex-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ex-confirm-submit-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ex-modal-header">
              <h3 id="ex-confirm-submit-title" className="ex-modal-title" style={{ margin: 0 }}>
                Xác nhận nộp bài tập tổng hợp?
              </h3>
              <button
                type="button"
                className="ex-modal-close"
                disabled={submitting}
                onClick={() => setShowConfirmModal(false)}
                aria-label="Đóng hộp thoại"
              >
                <X size={18} />
              </button>
            </div>
            <p className="ex-modal-desc">
              Bạn đã trả lời <strong>{answeredCount}/{totalQuestions}</strong> câu hỏi.
              {unansweredCount > 0 ? (
                <>
                  {' '}
                  Hiện vẫn còn <strong>{unansweredCount} câu chưa làm</strong>. Bạn vẫn có thể nộp bài ngay hoặc quay lại hoàn thiện tiếp.
                </>
              ) : (
                ' Tất cả các câu hỏi đã được hoàn thành. Sau khi nộp, hệ thống sẽ chấm điểm và hiển thị gợi ý cho các câu cần ôn lại.'
              )}
            </p>

            <div className="ex-modal-actions">
              <button
                type="button"
                className="ex-btn-secondary"
                disabled={submitting}
                onClick={() => setShowConfirmModal(false)}
              >
                Quay lại làm tiếp
              </button>
              <button
                type="button"
                className="ex-btn-primary"
                disabled={submitting}
                onClick={() => void handleConfirmSubmit()}
              >
                {submitting && <LoaderCircle size={15} className="animate-spin" />}
                <span>{submitting ? 'Đang nộp bài…' : 'Xác nhận nộp bài'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
