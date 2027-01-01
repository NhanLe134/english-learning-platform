import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Headphones,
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
import { isGoogleDriveLink } from '../quan_ly_bai_tap/components/MultipleChoiceMediaEditor'
import { sectionPosition } from '../quan_ly_bai_tap/sectionOrder'
import { SpeakingQuestionBody } from './components/Sprint4QuestionBodies'
import { SubmittedAnswerReview } from './components/SubmittedAnswerReview'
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
  type WritingQuestion,
} from './courseExerciseData'
import type {
  ExerciseSection,
  ReadingHighlightRange,
  StudentAttemptHistory,
} from '../quan_ly_bai_tap/types'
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

const deadlineFormat = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric',
})

function ExerciseDeadline({ dueDate }: { dueDate?: string | null }) {
  if (!dueDate || !Number.isFinite(Date.parse(dueDate))) return null
  return (
    <time dateTime={dueDate} className="ex-deadline">
      Hạn nộp: {deadlineFormat.format(new Date(dueDate))}
    </time>
  )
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
   Sub-component: Writing Question Body (đề bài + ảnh + ô viết + đếm từ)
   -------------------------------------------------------------------------- */
export function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0
}

const WritingQuestionBody: React.FC<{
  question: WritingQuestion
  value: Record<string, string>
  onChange: (next: Record<string, string>) => void
}> = ({ question, value, onChange }) => {
  const text = value.textContent ?? ''
  const wordCount = countWords(text)
  const belowMin =
    question.wordLimitMin !== undefined && wordCount < question.wordLimitMin
  const overMax =
    question.wordLimitMax !== undefined && wordCount > question.wordLimitMax

  return (
    <div className="ex-writing-body">
      {question.imageUrl && (
        <div className="mb-3 overflow-hidden rounded-xl border border-[#E5E7EB] bg-white p-2">
          <img
            src={question.imageUrl}
            alt="Hình ảnh đính kèm đề bài viết"
            className="max-h-72 w-full rounded-lg object-contain"
          />
        </div>
      )}

      <textarea
        rows={10}
        value={text}
        onChange={(e) => onChange({ ...value, textContent: e.target.value })}
        placeholder="Viết bài tiếng Anh của bạn tại đây…"
        aria-label="Nội dung bài viết"
        className="ex-writing-textarea"
      />

      <div className="ex-writing-meta">
        <span
          className={`ex-writing-count ${
            belowMin ? 'is-below' : overMax ? 'is-over' : wordCount > 0 ? 'is-ok' : ''
          }`}
        >
          {wordCount} từ
          {question.wordLimitMin !== undefined && question.wordLimitMax !== undefined
            ? ` (yêu cầu ${question.wordLimitMin}–${question.wordLimitMax} từ)`
            : question.wordLimitMax !== undefined
              ? ` (tối đa ${question.wordLimitMax} từ)`
              : ''}
        </span>
        <span className="ex-writing-note">
          Bài viết sẽ được giáo viên chấm điểm và nhận xét sau khi nộp.
        </span>
      </div>

      {belowMin && (
        <p className="ex-writing-warning" role="alert">
          Bài viết cần ít nhất {question.wordLimitMin} từ. Hãy viết thêm để đạt giới hạn tối thiểu.
        </p>
      )}
      {overMax && (
        <p className="ex-writing-warning" role="alert">
          Bài viết vượt quá giới hạn {question.wordLimitMax} từ. Hãy rút gọn trước khi nộp bài.
        </p>
      )}
    </div>
  )
}

/* --------------------------------------------------------------------------
   Sub-component: Audio của một phần Listening (phát qua proxy nếu là link Drive)
   -------------------------------------------------------------------------- */
const SectionListeningAudio: React.FC<{
  exerciseId: string
  section: ExerciseSection
  accessToken: string | null
  refreshToken: () => Promise<string>
}> = ({ exerciseId, section, accessToken, refreshToken }) => {
  const [streamUrl, setStreamUrl] = useState<string | null>(null)
  const audioSource = section.audio_url ?? ''

  useEffect(() => {
    if (!audioSource) {
      setStreamUrl(null)
      return
    }
    // Link thường (Cloudinary) phát trực tiếp; link Drive cần proxy token từ backend
    if (!isGoogleDriveLink(audioSource)) {
      setStreamUrl(audioSource)
      return
    }
    if (!accessToken) return
    let active = true
    exerciseApi
      .getSectionAudioStreamUrl(exerciseId, section.id, accessToken, refreshToken)
      .then((url) => {
        if (active) setStreamUrl(url)
      })
      .catch(() => {
        if (active) setStreamUrl(null)
      })
    return () => {
      active = false
    }
  }, [exerciseId, section.id, audioSource, accessToken, refreshToken])

  if (!streamUrl) return null
  return (
    <div className="ex-exercise-audio" aria-label="Audio phần Listening">
      <span className="ex-exercise-audio-label">
        <Headphones size={15} />
        Nghe audio (không giới hạn số lần):
      </span>
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <audio controls preload="metadata" src={streamUrl} />
    </div>
  )
}

/* --------------------------------------------------------------------------
   Sub-component: Reading Passage với highlight lưu theo học viên (theo từng phần)
   -------------------------------------------------------------------------- */
const ReadingPassagePanel: React.FC<{
  exerciseId: string
  sectionKey: string
  passage: string
  accessToken: string | null
  refreshToken: () => Promise<string>
}> = ({ exerciseId, sectionKey, passage, accessToken, refreshToken }) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [allHighlights, setAllHighlights] = useState<
    Record<string, ReadingHighlightRange[]>
  >({})
  const [loaded, setLoaded] = useState(false)
  const saveTimer = useRef<number | null>(null)

  const highlights = allHighlights[sectionKey] ?? []

  useEffect(() => {
    if (!accessToken) return
    let active = true
    exerciseApi
      .getReadingHighlights(exerciseId, accessToken, refreshToken)
      .then((dict) => {
        if (!active) return
        setAllHighlights(dict)
        setLoaded(true)
      })
      .catch(() => {
        if (active) setLoaded(true)
      })
    return () => {
      active = false
    }
  }, [exerciseId, accessToken, refreshToken])

  const persist = (next: ReadingHighlightRange[]) => {
    setAllHighlights((prev) => {
      const nextDict = { ...prev, [sectionKey]: next }
      if (accessToken) {
        if (saveTimer.current) window.clearTimeout(saveTimer.current)
        saveTimer.current = window.setTimeout(() => {
          void exerciseApi
            .saveReadingHighlights(exerciseId, nextDict, accessToken, refreshToken)
            .catch(() => {})
        }, 700)
      }
      return nextDict
    })
  }

  useEffect(
    () => () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    },
    []
  )

  // Bôi đen đoạn văn → tính offset ký tự trong passage → thêm highlight
  const handleMouseUp = () => {
    const container = containerRef.current
    const selection = window.getSelection()
    if (!container || !selection || selection.isCollapsed || selection.rangeCount === 0) return
    const range = selection.getRangeAt(0)
    if (!container.contains(range.commonAncestorContainer)) return
    const pre = range.cloneRange()
    pre.selectNodeContents(container)
    pre.setEnd(range.startContainer, range.startOffset)
    const start = pre.toString().length
    const selectedText = range.toString()
    selection.removeAllRanges()
    if (!selectedText.trim()) return
    const next = {
      start,
      end: start + selectedText.length,
      color: '#FDE68A',
    }
    // Bỏ các highlight cũ giao với vùng vừa chọn để tránh chồng lấn
    const merged = [
      ...highlights.filter((h) => h.end <= next.start || h.start >= next.end),
      next,
    ].sort((a, b) => a.start - b.start)
    persist(merged)
  }

  const handleRemoveHighlight = (target: ReadingHighlightRange) => {
    persist(
      highlights.filter((h) => !(h.start === target.start && h.end === target.end))
    )
  }

  const handleClearAll = () => {
    persist([])
  }

  // Chia passage thành các đoạn text/mark theo offset highlight
  const segments = useMemo(() => {
    const sorted = [...highlights].sort((a, b) => a.start - b.start)
    const out: Array<{ text: string; highlighted: boolean; start: number; end: number; key: string }> = []
    let cursor = 0
    for (const h of sorted) {
      const s = Math.max(cursor, Math.min(h.start, passage.length))
      const e = Math.min(h.end, passage.length)
      if (s > cursor) {
        out.push({ text: passage.slice(cursor, s), highlighted: false, start: cursor, end: s, key: `t-${cursor}` })
      }
      if (e > s) {
        out.push({ text: passage.slice(s, e), highlighted: true, start: s, end: e, key: `h-${s}-${e}` })
      }
      cursor = Math.max(cursor, e)
    }
    if (cursor < passage.length) {
      out.push({
        text: passage.slice(cursor),
        highlighted: false,
        start: cursor,
        end: passage.length,
        key: `t-${cursor}-end`,
      })
    }
    return out
  }, [highlights, passage])

  return (
    <div className="ex-reading-panel" aria-label="Bài đọc (Reading)">
      <div className="ex-reading-panel-top">
        <BookOpen size={15} className="shrink-0 text-brand-600" />
        <strong className="ex-reading-panel-title">Bài đọc</strong>
        <span className="ex-reading-panel-hint">
          Bôi đen để đánh dấu từ khoá — highlight được lưu lại để lần sau xem bài vẫn thấy
        </span>
        {highlights.length > 0 && (
          <button
            type="button"
            onClick={handleClearAll}
            className="ex-reading-clear-btn"
          >
            Xóa {highlights.length} highlight
          </button>
        )}
      </div>
      <div
        ref={containerRef}
        className="ex-reading-passage"
        onMouseUp={handleMouseUp}
      >
        {loaded
          ? segments.map((seg) =>
              seg.highlighted ? (
                <mark
                  key={seg.key}
                  className="ex-reading-mark"
                  title="Bấm để xóa highlight"
                  onClick={() =>
                    handleRemoveHighlight({ start: seg.start, end: seg.end })
                  }
                >
                  {seg.text}
                </mark>
              ) : (
                <span key={seg.key}>{seg.text}</span>
              )
            )
          : passage}
      </div>
    </div>
  )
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
                  <button
                    type="button"
                    className="ex-chip-text-btn"
                    onClick={() => handleRemoveToken(token.id)}
                    title="Nhấp để gỡ khỏi câu"
                  >
                    {token.text}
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
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null)
  const [attempt, setAttempt] = useState<{ key: string; startedAt: number } | null>(null)
  const autoSubmitRef = useRef<() => void>(() => {})

  const refreshToken = useCallback(
    async () => (await refreshSession()).accessToken,
    [refreshSession]
  )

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
    () => exerciseSets.find((item) => item.id === activeExerciseId) ?? null,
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
  // Câu Writing/Speaking do giáo viên chấm — không hiển thị điểm ngay sau khi nộp
  const pendingReviewCount = submission
    ? submission.results.filter((item) => item.pendingReview).length
    : 0
  const allPendingReview = submission
    ? pendingReviewCount === submission.results.length
    : false
  // Lịch sử nộp bài tải từ server (lượt nộp mới nhất từng bài) — hiển thị khi chưa nộp trong phiên
  const [attemptHistory, setAttemptHistory] = useState<Record<string, StudentAttemptHistory>>({})
  const [historyDismissed, setHistoryDismissed] = useState<Record<string, boolean>>({})
  const historyRecord = activeExercise ? (attemptHistory[activeExercise.id] ?? null) : null
  const attemptKey = activeExercise
    ? `yev_course_exercise_started:${user?.id || 'student'}:${courseSlug}:${activeExercise.id}${historyRecord ? ':' + historyRecord.submitted_at : ''}`
    : ''
  const ready = Boolean(activeExercise && exerciseDetailsById[activeExercise.id] && attempt?.key === attemptKey)
  const limitMinutes = activeExercise?.timeLimitMinutes ?? 0
  const startedAt = ready && limitMinutes > 0 ? attempt?.startedAt ?? 0 : 0
  const isHistoryVisible = Boolean(historyRecord && !submission && !startedAt && !historyDismissed[activeExercise?.id ?? ''])
  const needsStart = limitMinutes > 0 && !startedAt && !submission && !isHistoryVisible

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

        const [topics, apiExerciseList, myAttempts] = await Promise.all([
          accessToken
            ? lessonApi.getTopics(targetCourseId, accessToken, refreshToken).catch(() => [])
            : Promise.resolve([]),
          accessToken
            ? exerciseApi.listByCourse(targetCourseId, accessToken, refreshToken).catch(() => [])
            : Promise.resolve([]),
          accessToken
            ? exerciseApi.getMyAttempts(targetCourseId, accessToken, refreshToken).catch(() => [])
            : Promise.resolve([]),
        ])

        if (!active) return

        const mappedSets = apiExerciseList.map((summary, idx) =>
          mapApiExerciseSummary(summary, idx)
        )
        setExerciseSets(mappedSets)
        setExerciseDetailsById({})
        const params = new URLSearchParams(window.location.search)
        const exerciseId = params.get('exerciseId')
        const legacyTitle = params.get('exerciseTitle')
        let selected: CourseExerciseSet | undefined = mappedSets[0]
        if (exerciseId) {
          selected = mappedSets.find(item => item.id === exerciseId)
        } else if (legacyTitle) {
          const matches = mappedSets.filter(item => item.title.trim() === legacyTitle)
          selected = matches.length === 1 ? matches[0] : undefined
        }
        setActiveExerciseId(selected?.id ?? '')

        const historyMap: Record<string, StudentAttemptHistory> = {}
        for (const item of myAttempts) {
          historyMap[item.exercise_id] = item
        }
        setAttemptHistory(historyMap)
        setHistoryDismissed({})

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
      }
    }

    void loadDetail()
    return () => {
      active = false
    }
  }, [accessToken, activeExerciseSummary, exerciseDetailsById, refreshSession])

  // Restore saved draft when switching exercise or mounting
  useEffect(() => {
    if (!activeExercise?.id) return
    const draft = readExerciseDraft(user?.id, courseSlug, activeExercise.id)
    setAnswers(draft?.answers ?? {})
    setRemainingSeconds(null)
    setAttempt({ key: attemptKey, startedAt: Number(window.localStorage.getItem(attemptKey)) || 0 })
  }, [activeExercise?.id, attemptKey, courseSlug, user?.id])

  // Auto-save draft whenever answers change (while not submitted)
  useEffect(() => {
    if (!ready || !activeExercise?.id || submission || needsStart || isHistoryVisible) return
    const nowIso = new Date().toISOString()
    saveExerciseDraft(user?.id, courseSlug, activeExercise.id, {
      answers,
      updatedAt: nowIso,
    })
  }, [activeExercise?.id, answers, courseSlug, submission, user?.id, ready, needsStart, isHistoryVisible])

  // Close confirm modal on Escape
  useEffect(() => {
    if (!showConfirmModal) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowConfirmModal(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showConfirmModal])

  // Âm thanh Listening hiện hiển thị theo từng phần (SectionListeningAudio trong nhóm câu hỏi)

  const handleStartExercise = () => {
    if (!ready || !needsStart || !questions.length) return
    const start = Number(window.localStorage.getItem(attemptKey)) || Date.now()
    window.localStorage.setItem(attemptKey, String(start))
    setAttempt({ key: attemptKey, startedAt: start })
  }

  // Bộ đếm thời gian làm bài: hết giờ tự động nộp bài
  useEffect(() => {
    if (!startedAt || submission) return
    const deadlineMs = startedAt + limitMinutes * 60_000
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000))
      setRemainingSeconds(remaining)
      if (remaining <= 0) autoSubmitRef.current()
    }
    tick()
    const interval = window.setInterval(tick, 1000)
    return () => window.clearInterval(interval)
  }, [startedAt, limitMinutes, submission])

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

  // Gom các câu hỏi cùng loại vào cùng một Câu (1 card duy nhất) — chỉ với câu hỏi tự do
  const groupedQuestionSections = useMemo(() => {
    const generalQuestions = questions.filter(
      (q) => !('sectionId' in q && q.sectionId)
    )
    const order: CourseExerciseQuestionType[] = []
    const byType = new Map<CourseExerciseQuestionType, CourseExerciseQuestion[]>()
    for (const q of generalQuestions) {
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

  // Các phần Listening/Reading + nhóm câu hỏi tự do, render thống nhất theo thứ tự.
  // Chung một dãy "Câu n": phần là "Câu 1/Reading", câu trong phần là "1.1", "1.2"...
  const unifiedSectionGroups = useMemo(() => {
    const groups: Array<{
      key: string
      headerLabel: string
      itemNumberPrefix: string | null
      items: CourseExerciseQuestion[]
      section?: ExerciseSection
    }> = []
    let ordinal = 0
    const pushSection = (sec: ExerciseSection) => {
      const items = questions.filter((q) => 'sectionId' in q && q.sectionId === sec.id)
      const hasContent =
        sec.kind === 'listening' ? Boolean(sec.audio_url) : Boolean(sec.reading_passage)
      if (items.length === 0 && !hasContent) return
      ordinal += 1
      groups.push({
        key: sec.id,
        headerLabel: `Câu ${ordinal}/${sec.kind === 'listening' ? 'Listening' : 'Reading'}`,
        itemNumberPrefix: String(ordinal),
        items,
        section: sec,
      })
    }

    // Câu tự do được gom theo dạng, nên mỗi phần Listening/Reading đứng ngay sau nhóm
    // chứa câu tự do nằm trước nó (position = số câu tự do đứng trước phần).
    const freeQuestions = questions.filter((q) => !('sectionId' in q && q.sectionId))
    const sectionsAfterGroup = new Map<string, ExerciseSection[]>()
    const leadingSections: ExerciseSection[] = []
    for (const sec of activeExercise?.sections ?? []) {
      const slot = Math.min(sectionPosition(sec), freeQuestions.length)
      const anchorType = slot > 0 ? freeQuestions[slot - 1]?.type : undefined
      if (!anchorType) {
        leadingSections.push(sec)
        continue
      }
      const list = sectionsAfterGroup.get(anchorType) ?? []
      list.push(sec)
      sectionsAfterGroup.set(anchorType, list)
    }

    for (const sec of leadingSections) pushSection(sec)
    for (const g of groupedQuestionSections) {
      ordinal += 1
      groups.push({
        key: g.type,
        headerLabel: `Câu ${ordinal}: ${g.title}`,
        itemNumberPrefix: null,
        items: g.items,
      })
      for (const sec of sectionsAfterGroup.get(g.type) ?? []) pushSection(sec)
    }
    return groups
  }, [activeExercise?.sections, questions, groupedQuestionSections])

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

  const handlePlayAudio = async (id: string, source: string, questionId?: string) => {
    if (playingAudioId === id) {
      stopAllAudio()
      setPlayingAudioId(null)
      return
    }
    stopAllAudio()
    setPlayingAudioId(id)
    const isMediaUrl = /^https?:\/\/|^data:audio\//i.test(source.trim())
    if (isMediaUrl) {
      let resolvedSource = source
      if (isGoogleDriveLink(source) && activeExercise?.id && questionId && accessToken) {
        try {
          resolvedSource = await exerciseApi.getQuestionAudioStreamUrl(
            activeExercise.id,
            questionId,
            accessToken,
            async () => (await refreshSession()).accessToken,
            id
          )
        } catch {
          setPlayingAudioId((prev) => (prev === id ? null : prev))
          return
        }
      }
      const audio = new Audio(resolvedSource)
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
    if (submitting || exerciseId === activeExercise?.id) return
    stopAllAudio()
    setPlayingAudioId(null)
    setShowVocabHints({})
    const url = new URL(window.location.href)
    url.searchParams.delete('exerciseTitle')
    url.searchParams.set('exerciseId', exerciseId)
    window.history.replaceState(window.history.state, '', url)
    setActiveExerciseId(exerciseId)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleConfirmSubmit = async (isAutoSubmit = false) => {
    if (!activeExercise || !ready || needsStart || isHistoryVisible || submitting || submission) return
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
      const graded = mapSubmitResultToSummary(questions, apiResult, submissionAnswers)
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
      window.localStorage.removeItem(attemptKey)
      setAttempt({ key: attemptKey, startedAt: 0 })
      setShowConfirmModal(false)
      setRemainingSeconds(null)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      if (isAutoSubmit) {
        setLoadError(null)
      }
    } catch (err) {
      setShowConfirmModal(false)
      setLoadError(
        err instanceof Error
          ? err.message
          : isAutoSubmit
            ? 'Hết giờ làm bài nhưng không thể tự động nộp bài. Vui lòng nộp bài thủ công.'
            : 'Không thể nộp bài tập lúc này.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  // Gán lại mỗi render để effect bộ đếm giờ luôn gọi bản handler mới nhất
  autoSubmitRef.current = () => {
    if (!submitting) void handleConfirmSubmit(true)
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
    setHistoryDismissed(prev => ({ ...prev, [activeExercise.id]: true }))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Bấm "Làm lại" trên card lịch sử: ẩn card và mở lại màn hình làm bài
  const handleRedoFromHistory = () => {
    if (!activeExercise) return
    setHistoryDismissed((prev) => ({ ...prev, [activeExercise.id]: true }))
    setAnswers({})
    setShowVocabHints({})
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Kiểm tra giới hạn số từ của các câu Writing trước khi cho nộp bài
  const writingViolation: string | null = useMemo(() => {
    for (const q of questions) {
      if (q.type !== 'writing') continue
      const raw = answers[q.id]
      const text = raw && !Array.isArray(raw) ? (raw.textContent ?? '') : ''
      const wc = countWords(text)
      if (q.wordLimitMin !== undefined && wc < q.wordLimitMin) {
        return `Bài viết "${q.prompt.slice(0, 60)}${q.prompt.length > 60 ? '…' : ''}" cần tối thiểu ${q.wordLimitMin} từ (hiện có ${wc} từ).`
      }
      if (q.wordLimitMax !== undefined && wc > q.wordLimitMax) {
        return `Bài viết "${q.prompt.slice(0, 60)}${q.prompt.length > 60 ? '…' : ''}" không được vượt quá ${q.wordLimitMax} từ (hiện có ${wc} từ).`
      }
    }
    return null
  }, [answers, questions])

  const formatRemaining = (totalSeconds: number): string => {
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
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
            <p>{exerciseSets.length
              ? 'Không xác định được bài tập trong thông báo. Vui lòng chọn bài trong danh sách.'
              : 'Khóa học này hiện chưa có bài tập nào được xuất bản.'}</p>
            <a href={exerciseSets.length ? window.location.pathname : courseDetailHref} className="ex-btn-primary">
              {exerciseSets.length ? 'Xem danh sách bài tập' : 'Quay lại khóa học'}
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
                  <ExerciseDeadline dueDate={activeExercise.dueDate} />

                  {startedAt > 0 && remainingSeconds !== null && (
                    <div
                      className={`ex-timer-banner ${remainingSeconds <= 60 ? 'is-danger' : ''}`}
                      role="timer"
                    >
                      <Clock size={16} className="shrink-0" />
                      <span>
                        Thời gian còn lại:{' '}
                        <strong>{formatRemaining(remainingSeconds)}</strong>
                      </span>
                      <span className="ex-timer-note">hết giờ hệ thống sẽ tự động nộp bài</span>
                    </div>
                  )}
                </header>

                {!ready ? (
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
                      {allPendingReview ? (
                        <>
                          <h3>Bài đã nộp — đang chờ giáo viên chấm điểm</h3>
                          <p>
                            Phần trả lời của bạn đã được gửi đến giáo viên. Khi được chấm xong, bạn
                            sẽ nhận được thông báo kèm điểm và nhận xét tại bài này.
                          </p>
                        </>
                      ) : (
                        <>
                          <h3>
                            Bạn đạt {submission.earnedPoints}/{submission.maxPoints} điểm (
                            {submission.scorePercent}%)
                          </h3>
                          <p>
                            Trả lời đúng hoàn toàn <strong>{submission.correctCount}/{submission.totalQuestions}</strong> câu hỏi.{' '}
                            {pendingReviewCount > 0
                              ? `Riêng ${pendingReviewCount} câu Writing/Speaking đang chờ giáo viên chấm, điểm phần đó sẽ được cộng sau.`
                              : submission.correctCount === submission.totalQuestions
                                ? 'Xuất sắc! Bạn đã nắm rất vững kiến thức của toàn khóa học.'
                                : 'Xem lại từng câu bên dưới để biết phần nào cần ôn thêm.'}
                          </p>
                        </>
                      )}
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

                  <div className="ex-result-list">
                    {submission.results.map((item) => {
                      const status = item.pendingReview ? 'is-pending' : item.isCorrect ? 'is-correct'
                        : item.earnedPoints > 0 ? 'is-partial' : 'is-wrong'
                      return (
                        <article
                          key={item.questionId}
                          className={`ex-result-item ${status}`}
                        >
                          <div className="ex-result-item-top">
                            <div className="ex-result-item-badges">
                              <span className="ex-result-q-num">Câu {item.questionNumber}</span>
                              <span className="ex-result-q-type">
                                {COURSE_EXERCISE_TYPE_LABELS[item.type]}
                              </span>
                            </div>
                            <span
                              className={`ex-result-status-pill ${status}`}
                            >
                              {item.pendingReview ? (
                                <>
                                  <Clock size={14} /> Chờ giáo viên chấm
                                </>
                              ) : item.isCorrect ? (
                                <>
                                  <CheckCircle2 size={14} /> Đúng (+{item.earnedPoints}đ)
                                </>
                              ) : status === 'is-partial' ? (
                                <>
                                  <AlertCircle size={14} /> Đúng một phần ({item.earnedPoints}/{item.maxPoints}đ)
                                </>
                              ) : (
                                <>
                                  <AlertCircle size={14} /> Sai (0/{item.maxPoints}đ)
                                </>
                              )}
                            </span>
                          </div>
                          <p className="ex-result-prompt">{item.prompt}</p>
                          {item.review && <SubmittedAnswerReview review={item.review} exerciseId={activeExercise.id} />}
                          {item.pendingReview && (
                            <div className="ex-result-pending-box">
                              <LoaderCircle size={14} className="shrink-0 text-amber-600" />
                              <span>
                                {item.type === 'writing'
                                  ? `Bài viết của bạn (${item.wordCount ?? 0} từ) đang chờ giáo viên chấm điểm và nhận xét.`
                                  : 'Câu trả lời của bạn đang chờ giáo viên chấm điểm.'}
                              </span>
                            </div>
                          )}
                          {!item.review && !item.isCorrect && !item.pendingReview && (
                            <div className="ex-result-hint-box">
                              <Lightbulb size={15} className="shrink-0 text-amber-600 mt-0.5" />
                              <span>{item.hint}</span>
                            </div>
                          )}
                          {item.correctAnswerEn && (
                            <div className="ex-result-answer-box">
                              <p>
                                <strong>Đáp án đúng (Anh):</strong> {item.correctAnswerEn}
                              </p>
                              {item.correctAnswerVn && (
                                <p>
                                  <strong>Nghĩa tiếng Việt:</strong> {item.correctAnswerVn}
                                </p>
                              )}
                            </div>
                          )}
                          {item.audioUrl && activeExercise && (
                            <div className="ex-result-audio-replay">
                              <Volume2 size={14} />
                              <QuestionAudioPlayer
                                exerciseId={activeExercise.id}
                                questionId={item.questionId}
                                audioUrl={item.audioUrl}
                              />
                            </div>
                          )}
                        </article>
                      )
                    })}
                  </div>
                </div>
              ) : isHistoryVisible && historyRecord ? (
                /* Lịch sử nộp bài tải từ server (chờ chấm / đã chấm / yêu cầu làm lại) */
                <div className="ex-result-section" aria-label="Trạng thái bài nộp">
                  <div className="ex-result-summary-card">
                    <div className="ex-result-icon-badge">
                      {historyRecord.student_status === 'graded' ? (
                        <CheckCircle2 size={30} />
                      ) : historyRecord.student_status === 'revision_requested' ? (
                        <AlertCircle size={30} />
                      ) : (
                        <Clock size={30} />
                      )}
                    </div>
                    <div className="ex-result-summary-text">
                      <span className="ex-result-kicker">Bài làm của bạn</span>
                      {historyRecord.student_status === 'graded' ? (
                        <>
                          <h3>
                            Đã được chấm điểm
                            {historyRecord.teacher_score !== null
                              ? ` — ${historyRecord.teacher_score} điểm`
                              : ''}
                          </h3>
                          <p>
                            Nộp lúc:{' '}
                            <strong>
                              {historyRecord.submitted_at
                                ? new Date(historyRecord.submitted_at).toLocaleString('vi-VN')
                                : '—'}
                            </strong>
                            .{' '}
                            {historyRecord.teacher_feedback
                              ? 'Nhận xét của giáo viên hiển thị bên dưới.'
                              : 'Bạn có thể làm lại bài tập để nâng cao điểm.'}
                          </p>
                          {historyRecord.teacher_feedback && (
                            <div className="ex-result-hint-box">
                              <Lightbulb size={15} className="shrink-0 text-amber-600 mt-0.5" />
                              <span className="whitespace-pre-wrap">
                                {historyRecord.teacher_feedback}
                              </span>
                            </div>
                          )}
                        </>
                      ) : historyRecord.student_status === 'revision_requested' ? (
                        <>
                          <h3>Giáo viên yêu cầu chỉnh sửa và nộp lại bài</h3>
                          <p>
                            Nộp lúc:{' '}
                            <strong>
                              {historyRecord.submitted_at
                                ? new Date(historyRecord.submitted_at).toLocaleString('vi-VN')
                                : '—'}
                            </strong>
                          </p>
                          {historyRecord.teacher_feedback && (
                            <div className="ex-result-hint-box">
                              <Lightbulb size={15} className="shrink-0 text-amber-600 mt-0.5" />
                              <span className="whitespace-pre-wrap">
                                {historyRecord.teacher_feedback}
                              </span>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <h3>Bài đã nộp — đang chờ giáo viên chấm điểm</h3>
                          <p>
                            Nộp lúc:{' '}
                            <strong>
                              {historyRecord.submitted_at
                                ? new Date(historyRecord.submitted_at).toLocaleString('vi-VN')
                                : '—'}
                            </strong>
                            .{' '}
                            {historyRecord.student_status === 'late'
                              ? 'Bài của bạn nộp sau hạn nộp. '
                              : ''}
                            Khi được chấm xong, bạn sẽ nhận được thông báo kèm điểm và nhận xét.
                          </p>
                        </>
                      )}
                    </div>
                    <div className="ex-result-actions">
                      <button
                        type="button"
                        className="ex-btn-primary"
                        onClick={handleRedoFromHistory}
                      >
                        <RotateCcw size={15} />
                        <span>
                          {historyRecord.student_status === 'revision_requested'
                            ? 'Chỉnh sửa & nộp lại bài'
                            : 'Làm lại bài tập'}
                        </span>
                      </button>
                      <a href={courseDetailHref} className="ex-btn-secondary">
                        <ArrowLeft size={15} />
                        <span>Quay lại khóa học</span>
                      </a>
                    </div>
                  </div>
                </div>
              ) : needsStart ? (
                <div className="ex-sheet-state text-center">
                  <Clock size={28} className="text-brand-600" />
                  <strong className="text-base text-ink-900">Thời gian làm bài: {limitMinutes} phút</strong>
                  <p>Đồng hồ bắt đầu khi bạn nhấn “Bắt đầu” và vẫn chạy khi bạn rời trang.</p>
                  <p>Hệ thống sẽ tự động nộp bài khi hết giờ.</p>
                  <button type="button" className="ex-btn-primary mt-2" onClick={handleStartExercise} disabled={!questions.length}>
                    Bắt đầu
                  </button>
                </div>
              ) : (
                /* ALL QUESTION GROUPS INSIDE ONE UNIFIED SECTION */
                <>
                  <div className="ex-sheet-questions">
                    {unifiedSectionGroups.map((section, sIdx) => (
                      <article
                        key={section.key}
                        id={`ex-section-${section.key}`}
                        className={`ex-sheet-question-block ${sIdx > 0 ? 'has-divider' : ''}`}
                      >
                        {/* Card Header: Red pill prompt for this question type */}
                        <div className="ex-question-card-header">
                          <div className="ex-question-pill-title">
                            <span>{section.headerLabel}</span>
                          </div>
                        </div>

                        {/* Nội dung riêng của phần Listening (audio) / Reading (bài đọc + highlight) */}
                        {section.section?.kind === 'listening' && activeExercise && (
                          <SectionListeningAudio
                            exerciseId={activeExercise.id}
                            section={section.section}
                            accessToken={accessToken}
                            refreshToken={refreshToken}
                          />
                        )}
                        {section.section?.kind === 'reading' && activeExercise && (
                          <ReadingPassagePanel
                            exerciseId={activeExercise.id}
                            sectionKey={section.section.id}
                            passage={section.section.reading_passage ?? ''}
                            accessToken={accessToken}
                            refreshToken={refreshToken}
                          />
                        )}

                        <div className="ex-question-group-items">
                          {section.items.map((question, itemIdx) => (
                            <div
                              key={question.id}
                              id={`ex-question-${question.id}`}
                              className={`ex-question-subitem ${itemIdx > 0 ? 'has-divider' : ''}`}
                            >
                              {/* Số thứ tự câu trong phần (1.1, 1.2...) hiện cho mọi loại câu hỏi;
                                  nhóm tự do nhiều câu MC giữ prompt đánh số như cũ */}
                              {question.type === 'multiple_choice' &&
                                (section.itemNumberPrefix || section.items.length > 1) && (
                                  <p className="ex-subitem-prompt">
                                    <strong>
                                      {section.itemNumberPrefix
                                        ? `${section.itemNumberPrefix}.${itemIdx + 1}`
                                        : itemIdx + 1}
                                      .
                                    </strong>{' '}
                                    {question.prompt}
                                  </p>
                                )}
                              {question.type !== 'multiple_choice' && section.itemNumberPrefix && (
                                <p className="ex-subitem-prompt">
                                  <strong>
                                    {section.itemNumberPrefix}.{itemIdx + 1}.
                                  </strong>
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
                                  {question.audioUrl && activeExercise && (
                                    <div className="mb-3">
                                      <QuestionAudioPlayer
                                        exerciseId={activeExercise.id}
                                        questionId={question.id}
                                        audioUrl={question.audioUrl}
                                      />
                                    </div>
                                  )}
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
                                          placeholder={part.placeholder ?? ''}
                                          aria-label={`Ô điền từ ${blankId}`}
                                          // Dãn theo độ dài đáp án (giới hạn bởi min/max-width trong CSS)
                                          style={{ width: `${Math.max(val.length, (part.placeholder ?? '').length, 4) + 1}ch` }}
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
                                  onPlayAudio={(itemId, source) =>
                                    void handlePlayAudio(itemId, source, question.id)
                                  }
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

                              {question.type === 'speaking' && section.items.length > 1 && (
                                <p className="ex-subitem-prompt"><strong>{question.prompt}</strong></p>
                              )}
                              {question.type === 'speaking' && (
                                <SpeakingQuestionBody
                                  exerciseId={activeExercise?.id}
                                  question={question}
                                  value={
                                    answers[question.id] && !Array.isArray(answers[question.id])
                                      ? (answers[question.id] as Record<string, string>)
                                      : {}
                                  }
                                  onChange={(next) =>
                                    setAnswers((prev) => ({ ...prev, [question.id]: next }))
                                  }
                                />
                              )}

                              {question.type === 'writing' && (
                                <WritingQuestionBody
                                  question={question}
                                  value={
                                    answers[question.id] && !Array.isArray(answers[question.id])
                                      ? (answers[question.id] as Record<string, string>)
                                      : {}
                                  }
                                  onChange={(next) =>
                                    setAnswers((prev) => ({ ...prev, [question.id]: next }))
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
                      {remainingSeconds !== null && (
                        <span
                          className={`ex-timer-chip ${remainingSeconds <= 60 ? 'is-danger' : ''}`}
                          role="timer"
                        >
                          <Clock size={13} />
                          {formatRemaining(remainingSeconds)}
                        </span>
                      )}
                      <button
                        type="button"
                        className="ex-btn-primary"
                        disabled={
                          submitting ||
                          questions.length === 0 ||
                          Boolean(writingViolation)
                        }
                        onClick={() => setShowConfirmModal(true)}
                        title={writingViolation ?? undefined}
                      >
                        {submitting && <LoaderCircle size={15} className="animate-spin" />}
                        <span>{submitting ? 'Đang nộp bài…' : 'Nộp bài'}</span>
                      </button>
                    </div>
                    {writingViolation && (
                      <p className="ex-writing-submit-warning" role="alert">
                        {writingViolation}
                      </p>
                    )}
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
                      const exHistory = attemptHistory[exSet.id] ?? null
                      const historyHiddenByRedo = isActive && (historyDismissed[exSet.id] || startedAt > 0)
                      const isRevisionNeeded =
                        !exSubmission &&
                        !historyHiddenByRedo &&
                        exHistory?.student_status === 'revision_requested'
                      let sidebarStatus: string
                      if (exSubmission) {
                        sidebarStatus = exSubmission.results.some((item) => item.pendingReview)
                          ? 'Đã nộp • Chờ giáo viên chấm'
                          : `Đã nộp • ${exSubmission.earnedPoints}/${exSubmission.maxPoints}đ (${exSubmission.scorePercent}%)`
                      } else if (exHistory && !historyHiddenByRedo) {
                        if (exHistory.student_status === 'revision_requested') {
                          sidebarStatus = 'Cần chỉnh sửa & nộp lại'
                        } else if (exHistory.student_status === 'graded') {
                          sidebarStatus =
                            exHistory.teacher_score !== null
                              ? `Đã chấm • ${exHistory.teacher_score} điểm`
                              : 'Đã hoàn thành'
                        } else if (exHistory.student_status === 'late') {
                          sidebarStatus = 'Đã nộp trễ • Chờ giáo viên chấm'
                        } else {
                          sidebarStatus = 'Đã nộp • Chờ giáo viên chấm'
                        }
                      } else if (isActive && needsStart) {
                        sidebarStatus = `Chưa bắt đầu • ${limitMinutes} phút`
                      } else if (isActive) {
                        sidebarStatus = `Đang làm • ${answeredCount}/${totalQuestions} câu`
                      } else {
                        sidebarStatus = exSet.subtitle
                      }
                      const showDoneBadge = Boolean(exSubmission || exHistory) && !isActive
                      return (
                        <button
                          key={exSet.id}
                          type="button"
                          onClick={() => handleSelectExercise(exSet.id)}
                          className={`ex-sidebar-exercise-item ${isActive ? 'is-active' : ''} ${
                            exSubmission || (exHistory && !historyHiddenByRedo) ? 'is-submitted' : ''
                          }`}
                          aria-current={isActive ? 'page' : undefined}
                        >
                          <span
                            className={`ex-sidebar-lesson-badge ${
                              isActive
                                ? 'is-active'
                                : isRevisionNeeded
                                  ? 'is-revision'
                                  : showDoneBadge
                                    ? 'is-completed'
                                    : ''
                            }`}
                          >
                            {isRevisionNeeded ? (
                              <AlertCircle size={14} />
                            ) : showDoneBadge ? (
                              <Check size={13} />
                            ) : (
                              String(exSet.number).padStart(2, '0')
                            )}
                          </span>
                          <div className="ex-sidebar-lesson-info">
                            <span className="ex-sidebar-lesson-title">{exSet.title}</span>
                            <span
                              className={`ex-sidebar-lesson-status ${isRevisionNeeded ? 'is-revision' : ''}`}
                            >
                              {sidebarStatus}
                            </span>
                            <ExerciseDeadline dueDate={exSet.dueDate} />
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
