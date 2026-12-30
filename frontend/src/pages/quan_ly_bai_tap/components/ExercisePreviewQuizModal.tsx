import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  LoaderCircle,
  RotateCcw,
  Send,
  Volume2,
  X,
  XCircle,
} from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { SpeakingQuestionBody } from '../../courses/components/Sprint4QuestionBodies'
import { QuestionAudioPlayer } from './QuestionAudioPlayer'
import { DriveAwareAudioPlayer } from './DriveAwareAudioPlayer'
import { exerciseApi } from '../services/exerciseApi'
import { shuffleTokens, splitSentenceTokens } from '../tao_bai_tap/types'
import { isGoogleDriveLink } from './MultipleChoiceMediaEditor'
import { orderSectionsAndQuestions } from '../sectionOrder'
import type {
  CourseExerciseDetail,
  ExerciseQuestion,
  ExerciseSection,
  ExerciseSubmissionAnswer,
  MatchingQuestion,
  ReorderQuestion,
  SubmitExerciseResult,
} from '../types'

type Matches = Record<string, string>

type SelectedToken = { index: number; text: string }

const correctStyle = 'border-emerald-300 bg-emerald-50 text-emerald-900'
const incorrectStyle = 'border-rose-300 bg-rose-50 text-rose-800'

function ReorderPreview({ exerciseId, question, selected, disabled, isCorrect, onChange }: {
  exerciseId: string
  question: ReorderQuestion
  selected: SelectedToken[]
  isCorrect?: boolean
  disabled: boolean
  onChange: (tokens: SelectedToken[]) => void
}) {
  const original = question.correct_tokens?.length
    ? question.correct_tokens
    : splitSentenceTokens(question.sentence ?? '', question.split_mode)
  const [tokens] = useState(() => {
    if (question.tokens?.length) return question.tokens.map(token => token.text)
    const shuffled = shuffleTokens(original)
    if (original.length > 1 && shuffled.every((text, i) => text === original[i])) {
      return [...original.slice(1), original[0]!]
    }
    return shuffled
  })
  const unit = question.split_mode === 'phrase' ? 'cụm từ' : 'từ'

  return (
    <div className="space-y-3 text-xs">
      {question.image_url && (
        <img src={question.image_url} alt="Hình minh họa câu hỏi" className="max-h-48 max-w-full rounded-lg object-contain" />
      )}
      {question.audio_url && (
        <QuestionAudioPlayer exerciseId={exerciseId} questionId={question.id} audioUrl={question.audio_url} />
      )}
      {tokens.length < 2 ? (
        <p className="text-rose-600">Câu này chưa đủ {unit} để sắp xếp.</p>
      ) : isCorrect !== undefined ? (
        <div className="space-y-2">
          {!isCorrect && (
            <p className={`rounded-lg border px-3 py-2 ${incorrectStyle}`}>
              <strong>{selected.length ? 'Bạn đã sắp xếp: ' : 'Chưa trả lời'}</strong>
              {selected.map(token => token.text).join(' ')}
            </p>
          )}
          {(isCorrect || original.length > 0) && (
            <p className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 font-medium ${correctStyle}`}>
              <span>{isCorrect ? selected.map(token => token.text).join(' ') : original.join(' ')}</span>
              <strong className="text-emerald-700">Đáp án đúng</strong>
            </p>
          )}
        </div>
      ) : (
        <>
          {!disabled && <p>Chọn từng {unit} để ghép câu. Nhấn vào {unit} đã chọn để bỏ ra.</p>}
          <div className="flex min-h-12 flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white p-2">
            {!selected.length && <span className="text-ink-500">Chưa chọn {unit} nào</span>}
            {selected.map(token => (
              <button
                key={token.index}
                type="button"
                disabled={disabled}
                onClick={() => onChange(selected.filter(item => item.index !== token.index))}
                className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 font-semibold text-brand-700 enabled:cursor-pointer"
              >
                {token.text}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {tokens.map((text, index) => (
              <button
                key={index}
                type="button"
                disabled={disabled || selected.some(item => item.index === index)}
                onClick={() => onChange([...selected, { index, text }])}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold enabled:cursor-pointer enabled:hover:border-brand-500 disabled:opacity-40"
              >
                {text}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function MatchingPreview({ exerciseId, question, matches, disabled, graded, onChange }: {
  exerciseId: string
  question: MatchingQuestion
  matches: Matches
  graded: boolean
  disabled: boolean
  onChange: (next: Matches) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const left = question.left_items ?? question.pairs?.map(p => ({
    id: p.id, text: p.left, image_url: p.left_image_url, audio_url: p.left_audio_url,
  })) ?? []
  const [right] = useState(() => {
    if (question.right_items) return question.right_items
    const items = question.pairs?.map(p => ({
      id: p.right_id, text: p.right, image_url: p.right_image_url, audio_url: p.right_audio_url,
    })) ?? []
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[items[i], items[j]] = [items[j]!, items[i]!]
    }
    return items
  })

  const chooseRight = (id: string) => {
    if (!selected) return
    const next = { ...matches }
    for (const key of Object.keys(next)) {
      if (next[key] === id) delete next[key]
    }
    if (matches[selected] !== id) next[selected] = id
    onChange(next)
    setSelected(null)
  }

  if (!left.length || !right.length) {
    return <p className="text-xs text-rose-600">Câu này chưa có dữ liệu nối cặp.</p>
  }

  return (
    <div className="space-y-2 text-xs">
      {!disabled && <p>Chọn một mục ở cột A rồi chọn mục tương ứng ở cột B. Chọn lại cùng cặp để bỏ nối.</p>}
      <div className="grid grid-cols-2 gap-3">
        {[left, right].map((items, column) => (
          <div key={column} className="min-w-0 space-y-2">
            {items.map((item, index) => {
              const isLeft = column === 0
              const active = isLeft && selected === item.id
              const linked = isLeft
                ? right.findIndex(r => r.id === matches[item.id])
                : left.findIndex(l => matches[l.id] === item.id)
              const code = (isLeft ? 'A' : 'B') + (index + 1)
              const pair = graded && question.pairs?.find(p => isLeft ? p.id === item.id : p.right_id === item.id)
              const expected = pair
                ? isLeft ? right.findIndex(r => r.id === pair.right_id) : left.findIndex(l => l.id === pair.id)
                : -1
              const correct = expected >= 0 && linked === expected
              const tone = expected >= 0
                ? correct ? correctStyle : linked >= 0 ? incorrectStyle : 'border-slate-200 bg-white'
                : active ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500'
                  : linked >= 0 ? 'border-sky-300 bg-sky-50' : 'border-slate-200 bg-white'
              return (
                <div key={item.id} className="space-y-1">
                  <button
                    type="button"
                    disabled={disabled || (!isLeft && !selected)}
                    aria-pressed={isLeft ? active : undefined}
                    onClick={() => isLeft ? setSelected(active ? null : item.id) : chooseRight(item.id)}
                    className={`w-full rounded-lg border p-2 text-left break-words enabled:cursor-pointer enabled:hover:border-brand-500 ${tone}`}
                  >
                    <strong className={graded ? 'mr-2' : 'mr-2 text-brand-600'}>
                      {code}{linked >= 0 && ` ↔ ${isLeft ? 'B' : 'A'}${linked + 1}`}
                    </strong>
                    {item.text}
                    {isLeft && expected >= 0 && (
                      <span className="mt-1 block text-[11px] font-semibold">
                        {correct ? 'Đáp án đúng' : linked < 0 ? 'Chưa nối' : 'Nối sai'}
                      </span>
                    )}
                    {item.image_url && <img src={item.image_url} alt={item.text || code} className="mt-1 max-h-32 max-w-full object-contain" />}
                  </button>
                  {isLeft && expected >= 0 && !correct && (
                    <p className={`rounded-lg border px-2 py-1 text-[11px] font-bold ${correctStyle}`}>
                      Đáp án đúng: {code} ↔ B{expected + 1} {right[expected]?.text}
                    </p>
                  )}
                  {item.audio_url && (
                    <DriveAwareAudioPlayer
                      exerciseId={exerciseId}
                      questionId={question.id}
                      itemId={item.id}
                      audioUrl={item.audio_url}
                    />
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

interface ExercisePreviewQuizModalProps {
  exercise: CourseExerciseDetail
  onClose: () => void
  onSubmitAnswers: (answers: ExerciseSubmissionAnswer[]) => Promise<SubmitExerciseResult>
}

function optionLabel(index: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  if (index < letters.length) return letters[index] ?? String(index + 1)
  return `${Math.floor(index / 26)}${letters[index % 26] ?? ''}`
}

/** Âm thanh của phần Listening (link Google Drive sẽ xin signed stream token qua backend). */
function SectionAudioPlayer({
  exerciseId,
  section,
}: {
  exerciseId: string
  section: ExerciseSection
}) {
  const { accessToken, refreshSession } = useAuth()
  const audioUrl = section.audio_url ?? ''
  const isDrive = isGoogleDriveLink(audioUrl)
  const [streamUrl, setStreamUrl] = useState<string | null>(() => (isDrive ? null : audioUrl))
  const [loading, setLoading] = useState<boolean>(isDrive)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isDrive) {
      setStreamUrl(audioUrl)
      setLoading(false)
      setError(null)
      return
    }
    if (!accessToken || !exerciseId || !section.id) return

    let active = true
    setLoading(true)
    setError(null)

    exerciseApi
      .getSectionAudioStreamUrl(
        exerciseId,
        section.id,
        accessToken,
        async () => (await refreshSession()).accessToken
      )
      .then((url) => {
        if (active) setStreamUrl(url)
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Không thể tải tệp âm thanh.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [accessToken, audioUrl, exerciseId, isDrive, refreshSession, section.id])

  return (
    <div className="rounded-xl border border-sky-200 bg-white px-3.5 py-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-ink-700">
        <Volume2 className="size-3.5 text-sky-600" />
        <span>Âm thanh phần Listening</span>
      </div>
      {loading ? (
        <div className="flex items-center gap-1.5 py-1 text-xs text-ink-500">
          <LoaderCircle className="size-3.5 animate-spin" />
          <span>Đang kết nối âm thanh…</span>
        </div>
      ) : error ? (
        <p className="text-[11px] font-medium text-rose-600">{error}</p>
      ) : streamUrl ? (
        <audio
          controls
          preload="metadata"
          src={streamUrl}
          onError={() =>
            setError('Không thể phát tệp âm thanh này (kiểm tra quyền chia sẻ Google Drive).')
          }
          className="h-9 w-full"
        />
      ) : null}
    </div>
  )
}

type PreviewBlock =
  | { kind: 'section'; key: string; ordinal: number; section: ExerciseSection }
  | {
      kind: 'question'
      key: string
      ordinal: number
      position: number | null
      question: ExerciseQuestion
    }

export function ExercisePreviewQuizModal({
  exercise,
  onClose,
  onSubmitAnswers,
}: ExercisePreviewQuizModalProps) {
  const [mcSelections, setMcSelections] = useState<Record<string, number[]>>({})
  const [fillInputs, setFillInputs] = useState<Record<string, string[]>>({})
  const [matchingAnswers, setMatchingAnswers] = useState<Record<string, Matches>>({})
  const [reorderAnswers, setReorderAnswers] = useState<Record<string, SelectedToken[]>>({})
  const [speakingAnswers, setSpeakingAnswers] = useState<Record<string, Record<string, string>>>({})
  const [recordingId, setRecordingId] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [gradeResult, setGradeResult] = useState<SubmitExerciseResult | null>(null)
  const pendingSpeaking = gradeResult?.results.filter(r => r.question_type === 'speaking' && r.pending_review).length ?? 0

  // Các phần Listening/Reading; bài cũ chưa có sections thì tổng hợp từ audio_url/reading_passage
  const sections: ExerciseSection[] = exercise.sections?.length
    ? exercise.sections
    : [
        ...(exercise.audio_url
          ? [{ id: 'legacy-listening', kind: 'listening' as const, audio_url: exercise.audio_url }]
          : []),
        ...(exercise.reading_passage
          ? [{ id: 'legacy-reading', kind: 'reading' as const, reading_passage: exercise.reading_passage }]
          : []),
      ]

  // Chung một dãy "Câu n" theo thứ tự đã tạo: phần Listening/Reading nằm xen giữa các câu
  // tự do theo `position`; câu trong phần đánh n.1, n.2...
  const blocks: PreviewBlock[] = []
  {
    let ordinal = 0
    const freeQuestions = exercise.questions.filter(
      (item) => !('section_id' in item && item.section_id)
    )
    for (const item of orderSectionsAndQuestions(sections, freeQuestions)) {
      if (item.kind === 'question') {
        ordinal += 1
        blocks.push({ kind: 'question', key: item.question.id, ordinal, position: null, question: item.question })
        continue
      }
      const section = item.section
      const hasContent =
        section.kind === 'listening'
          ? Boolean(section.audio_url)
          : Boolean(section.reading_passage)
      const sectionQuestions = exercise.questions.filter(
        (q) => 'section_id' in q && q.section_id === section.id
      )
      if (sectionQuestions.length === 0 && !hasContent) continue
      ordinal += 1
      blocks.push({ kind: 'section', key: section.id, ordinal, section })
      let position = 0
      for (const q of sectionQuestions) {
        position += 1
        blocks.push({ kind: 'question', key: q.id, ordinal, position, question: q })
      }
    }
  }

  const toggleMcOption = (questionId: string, optionIdx: number, allowMultiple: boolean) => {
    if (gradeResult) return
    setMcSelections((prev) => {
      const current = prev[questionId] ?? []
      if (!allowMultiple) {
        return { ...prev, [questionId]: [optionIdx] }
      }
      const next = current.includes(optionIdx)
        ? current.filter((idx) => idx !== optionIdx)
        : [...current, optionIdx].sort((a, b) => a - b)
      return { ...prev, [questionId]: next }
    })
  }

  const updateFillInput = (questionId: string, blankIdx: number, value: string, totalBlanks: number) => {
    if (gradeResult) return
    setFillInputs((prev) => {
      const base = [...(prev[questionId] ?? Array.from({ length: totalBlanks }, () => ''))]
      while (base.length < totalBlanks) base.push('')
      base[blankIdx] = value
      return { ...prev, [questionId]: base }
    })
  }

  const handleSubmit = async () => {
    if (recordingId) return
    if (exercise.questions.some(q => q.question_type === 'speaking' && !speakingAnswers[q.id]?.audioUrl)) {
      setSubmitError('Vui lòng ghi âm từng câu Speaking trước khi nộp bài thử.')
      return
    }
    setSubmitting(true)
    setSubmitError(null)
    try {
      const payload: ExerciseSubmissionAnswer[] = exercise.questions.map((q) => {
        if (q.question_type === 'speaking') {
          const answer = speakingAnswers[q.id]
          return { question_id: q.id, audio_url: answer.audioUrl, transcript: answer.transcript }
        }
        if (q.question_type === 'reorder') {
          return { question_id: q.id, ordered_tokens: reorderAnswers[q.id]?.map(token => token.text) ?? [] }
        }
        if (q.question_type === 'matching') {
          return { question_id: q.id, matching_pairs: matchingAnswers[q.id] ?? {} }
        }
        if (q.question_type === 'multiple_choice') {
          return {
            question_id: q.id,
            selected_indices: mcSelections[q.id] ?? [],
          }
        }
        return {
          question_id: q.id,
          blank_answers: fillInputs[q.id] ?? [],
        }
      })
      const result = await onSubmitAnswers(payload)
      setGradeResult(result)
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Không thể chấm bài.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleRetry = () => {
    setMcSelections({})
    setFillInputs({})
    setMatchingAnswers({})
    setReorderAnswers({})
    setSpeakingAnswers({})
    setAttempt(previous => previous + 1)
    setGradeResult(null)
    setSubmitError(null)
  }

  const renderQuestionCard = (
    question: ExerciseQuestion,
    ordinal: number,
    position: number | null
  ) => {
    const qGrade = gradeResult?.results.find((r) => r.question_id === question.id)

    const totalBlanks =
      question.question_type === 'fill_blank'
        ? question.blanks?.length ?? question.blank_count ?? 1
        : 0

    const contentSegments =
      question.question_type === 'fill_blank'
        ? question.content.split(/(_{3,})/g)
        : []

    let renderedInlineBlanks = 0
    const normalizeBlank = (raw: string) => {
      const collapsed = raw.trim().replace(/\s+/g, ' ')
      return question.question_type === 'fill_blank' && question.case_sensitive
        ? collapsed
        : collapsed.toLowerCase()
    }

    const renderInlineBlankInput = (blankIdx: number) => {
      const value = fillInputs[question.id]?.[blankIdx] ?? ''
      const blankAccepted = qGrade?.accepted_answers_per_blank?.[blankIdx]
      const isBlankCorrect = Boolean(
        blankAccepted &&
          normalizeBlank(value) &&
          blankAccepted.some((ans) => normalizeBlank(ans) === normalizeBlank(value))
      )

      let inputTone =
        'border-slate-300 bg-white text-ink-900 focus:border-brand-600 focus:ring-1 focus:ring-brand-600'
      if (qGrade) {
        inputTone = isBlankCorrect
          ? 'border-emerald-400 bg-emerald-50 text-emerald-800'
          : 'border-rose-400 bg-rose-50 text-rose-700'
      }

      return (
        <input
          key={`blank-${blankIdx}`}
          type="text"
          aria-label={`Ô trống ${blankIdx + 1}`}
          disabled={Boolean(gradeResult)}
          value={value}
          onChange={(e) =>
            updateFillInput(question.id, blankIdx, e.target.value, totalBlanks)
          }
          placeholder="___"
          style={{ width: `${Math.max(10, value.length + 3)}ch` }}
          className={`mx-1.5 my-0.5 inline-block h-7 min-w-[84px] max-w-full rounded-md border px-2 text-center text-xs font-semibold outline-none transition-colors ${inputTone}`}
        />
      )
    }

    return (
      <div
        key={question.id}
        className={`space-y-3 rounded-xl border p-4 ${
          position !== null ? 'border-sky-200 bg-sky-50/40' : 'border-slate-200 bg-slate-50/40'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          {question.question_type === 'fill_blank' ? (
            <div className="text-xs font-bold leading-loose text-ink-900">
              <span className="mr-1.5 text-brand-600">
                {position !== null ? `${ordinal}.${position}.` : `Câu ${ordinal}.`}
              </span>
              {contentSegments.map((segment, segIdx) => {
                if (/^_{3,}$/.test(segment) && renderedInlineBlanks < totalBlanks) {
                  const currentBlankIdx = renderedInlineBlanks
                  renderedInlineBlanks += 1
                  return renderInlineBlankInput(currentBlankIdx)
                }
                return <span key={`seg-${segIdx}`}>{segment}</span>
              })}
            </div>
          ) : (
            <p className="text-xs font-bold leading-relaxed text-ink-900">
              <span className="mr-1.5 text-brand-600">
                {position !== null ? `${ordinal}.${position}.` : `Câu ${ordinal}.`}
              </span>
              {question.content}
            </p>
          )}
          <span className="shrink-0 rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10.5px] font-bold text-ink-600">
            {question.points} điểm
          </span>
        </div>

        {question.question_type === 'speaking' ? (
          <fieldset
            key={attempt}
            className="min-w-0"
            disabled={submitting || Boolean(gradeResult) || (recordingId !== null && recordingId !== question.id)}
          >
            <SpeakingQuestionBody
              preview
              exerciseId={exercise.id}
              question={{
                id: question.id,
                speakingText: question.speaking_text,
                promptNote: question.prompt_note,
                imageUrl: question.image_url,
                sampleAudioUrl: question.sample_audio_url,
                gradingKeywords: question.grading_keywords,
              }}
              value={speakingAnswers[question.id] ?? {}}
              onBusyChange={busy => setRecordingId(busy ? question.id : null)}
              onChange={answer => {
                setSpeakingAnswers(previous => ({ ...previous, [question.id]: answer }))
                setSubmitError(null)
              }}
            />
          </fieldset>
        ) : question.question_type === 'reorder' ? (
          <ReorderPreview
            key={attempt}
            exerciseId={exercise.id}
            question={question}
            selected={reorderAnswers[question.id] ?? []}
            isCorrect={qGrade?.is_correct}
            disabled={submitting || Boolean(gradeResult)}
            onChange={next => setReorderAnswers(prev => ({ ...prev, [question.id]: next }))}
          />
        ) : question.question_type === 'matching' ? (
          <MatchingPreview
            key={attempt}
            exerciseId={exercise.id}
            question={question}
            matches={matchingAnswers[question.id] ?? {}}
            graded={Boolean(qGrade)}
            disabled={submitting || Boolean(gradeResult)}
            onChange={next => setMatchingAnswers(prev => ({ ...prev, [question.id]: next }))}
          />
        ) : question.question_type === 'multiple_choice' ? (
          <div className="space-y-2">
            {question.image_url && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2">
                <img
                  src={question.image_url}
                  alt="Hình minh họa câu hỏi"
                  className="max-h-64 w-full rounded-lg object-contain"
                />
              </div>
            )}
            {question.audio_url && (
              <QuestionAudioPlayer
                exerciseId={exercise.id}
                questionId={question.id}
                audioUrl={question.audio_url}
              />
            )}
            <p className="text-[11px] font-medium text-ink-500">
              {question.allow_multiple ? 'Chọn nhiều đáp án đúng' : 'Chọn 1 đáp án đúng'}
            </p>
            {question.options.map((opt, optIdx) => {
              const selected = (mcSelections[question.id] ?? []).includes(optIdx)
              const isCorrectOption = qGrade?.correct_indices?.includes(optIdx) ?? false

              let optionClass = 'border-slate-200 bg-white text-ink-900 hover:bg-slate-50'
              if (gradeResult) {
                if (isCorrectOption) {
                  optionClass = 'border-emerald-300 bg-emerald-50 text-emerald-900'
                } else if (selected && !isCorrectOption) {
                  optionClass = 'border-rose-300 bg-rose-50 text-rose-800'
                }
              } else if (selected) {
                optionClass = 'border-brand-500 bg-brand-50 text-brand-800'
              }

              return (
                <button
                  key={optIdx}
                  type="button"
                  disabled={Boolean(gradeResult)}
                  onClick={() => toggleMcOption(question.id, optIdx, question.allow_multiple)}
                  className={`flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer disabled:cursor-default ${optionClass}`}
                >
                  <span className="font-mono text-[11px] font-bold">
                    {optionLabel(optIdx)}.
                  </span>
                  <span className="flex-1">{opt}</span>
                  {gradeResult && isCorrectOption && (
                    <span className="text-[10.5px] font-bold text-emerald-700">Đáp án đúng</span>
                  )}
                </button>
              )
            })}
          </div>
        ) : (
          <>
            {renderedInlineBlanks < totalBlanks && (
              <div className="flex flex-wrap items-center gap-2">
                {Array.from(
                  { length: totalBlanks - renderedInlineBlanks },
                  (_, offset) => {
                    const blankIdx = renderedInlineBlanks + offset
                    return (
                      <div key={blankIdx} className="flex items-center gap-1">
                        <span className="text-[11px] font-bold text-ink-600">
                          Ô #{blankIdx + 1}:
                        </span>
                        {renderInlineBlankInput(blankIdx)}
                      </div>
                    )
                  }
                )}
              </div>
            )}

            {qGrade?.accepted_answers_per_blank && qGrade.accepted_answers_per_blank.length > 0 && (
              <div className="space-y-0.5 text-[11px] text-emerald-700">
                {qGrade.accepted_answers_per_blank.map((accepted, blankIdx) => (
                  <p key={blankIdx}>
                    {qGrade.accepted_answers_per_blank && qGrade.accepted_answers_per_blank.length > 1
                      ? `Ô #${blankIdx + 1} — đáp án chấp nhận: `
                      : 'Đáp án chấp nhận: '}
                    <strong>{accepted.join(' / ')}</strong>
                  </p>
                ))}
              </div>
            )}
          </>
        )}

        {qGrade && question.question_type === 'speaking' ? (
          <p className="text-xs font-bold text-slate-700">
            {qGrade.pending_review
              ? 'Không có điểm tự động. Bản ghi thử không được gửi cho giáo viên.'
              : `Điểm theo từ khóa: ${qGrade.earned_points}/${qGrade.max_points}`}
          </p>
        ) : qGrade && (question.question_type !== 'matching' || qGrade.is_correct || qGrade.earned_points === 0) && (
          <p
            className={`text-[11px] font-bold ${
              qGrade.is_correct ? 'text-emerald-700' : 'text-rose-600'
            }`}
          >
            {qGrade.is_correct
              ? `Chính xác (+${qGrade.earned_points} điểm)`
              : `Chưa chính xác (0/${qGrade.max_points} điểm)`}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="presentation">
      <button
        type="button"
        aria-label="Đóng"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-ink-900/45"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Làm thử ${exercise.title}`}
        className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-base font-extrabold text-ink-900">{exercise.title}</h2>
            <p className="mt-0.5 text-xs text-ink-500">
              Kiểm tra luồng chấm điểm tự động ({exercise.questions.length} câu hỏi)
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-ink-700 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {gradeResult && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                gradeResult.passed
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {pendingSpeaking ? (
                <div className="text-sm font-semibold">
                  {pendingSpeaking} câu Speaking chưa thể chấm tự động.
                  {pendingSpeaking < gradeResult.total_questions && ` Điểm tạm tính: ${gradeResult.earned_points}/${gradeResult.max_points}.`}
                </div>
              ) : <div className="flex items-center gap-2.5">
                {gradeResult.passed ? (
                  <CheckCircle2 className="size-5 text-emerald-600" />
                ) : (
                  <XCircle className="size-5 text-amber-600" />
                )}
                <div>
                  <p className="text-sm font-extrabold">
                    Kết quả: {gradeResult.earned_points}/{gradeResult.max_points} điểm ({gradeResult.score_percent}%)
                  </p>
                  <p className="text-xs opacity-85">
                    Đúng {gradeResult.correct_count}/{gradeResult.total_questions} câu ·{' '}
                    {gradeResult.passed ? 'Đạt yêu cầu (≥ 60%)' : 'Chưa đạt (< 60%)'}
                  </p>
                </div>
              </div>}
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-ink-800 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="size-3.5" />
                Làm lại
              </button>
            </div>
          )}

          {submitError && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              {submitError}
            </div>
          )}

          {blocks.map((block) => {
            if (block.kind === 'section') {
              const isListening = block.section.kind === 'listening'
              return (
                <div
                  key={block.key}
                  className={`space-y-3 rounded-xl border p-4 ${
                    isListening ? 'border-sky-300 bg-sky-50/60' : 'border-emerald-300 bg-emerald-50/60'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-ink-900">
                      Câu {block.ordinal}/{isListening ? 'Listening' : 'Reading'}
                    </span>
                  </div>
                  {isListening && exercise.id && block.section.audio_url && (
                    <SectionAudioPlayer exerciseId={exercise.id} section={block.section} />
                  )}
                  {!isListening && block.section.reading_passage && (
                    <div className="rounded-xl border border-emerald-200 bg-white px-4 py-3 text-xs leading-relaxed text-ink-800 whitespace-pre-wrap">
                      {block.section.reading_passage}
                    </div>
                  )}
                </div>
              )
            }

            return renderQuestionCard(
              block.question,
              block.ordinal,
              block.position
            )
          })}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-slate-100 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Đóng
          </button>
          {!gradeResult && (
            <button
              type="button"
              disabled={submitting || recordingId !== null}
              onClick={() => void handleSubmit()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-brand-600 to-brand-700 px-4 text-xs font-bold text-white shadow-[0_2px_8px_rgba(200,16,46,0.25)] hover:from-brand-500 hover:to-brand-600 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? <LoaderCircle className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              <span>Nộp bài</span>
            </button>
          )}
        </footer>
      </section>
    </div>
  )
}
