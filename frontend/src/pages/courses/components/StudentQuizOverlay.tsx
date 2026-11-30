import { useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  RotateCcw,
  Send,
  X,
} from 'lucide-react'
import type { LessonQuizQuestion, QuizSubmitResult } from '../../them_bai_giang/services/lessonApi'
import { translateErrorMessageToVietnamese } from '../../auth/vietnamese-messages'

const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F']

export interface StudentQuizOverlayProps {
  /** Câu hỏi quiz thật từ backend (không có đáp án đúng) */
  questions: LessonQuizQuestion[]
  lessonTitle: string
  onClose: () => void
  /** Nộp bài lên server chấm điểm */
  onSubmit: (answers: Array<{ question_id: string; selected_index: number }>) => Promise<QuizSubmitResult>
  /** Đủ 80% đúng → hoàn thành bài học */
  onPassed: () => void
  /** Chưa đạt → phát lại video từ đầu */
  onFailed: (message: string) => void
}

/**
 * Popup quiz trắc nghiệm đè lên màn hình video kèm lớp mờ phía dưới:
 * - Học viên chọn đáp án, chuyển qua lại giữa các câu ("Câu trước" / "Câu tiếp theo")
 * - Hiển thị số câu dạng "2/10", đến câu cuối cùng hiển thị nút "Nộp bài"
 * - Đúng ≥ 80%: hoàn thành bài học, popup tự đóng
 * - Chưa đạt: hiển thị kết quả và phát lại video từ đầu để ôn tập
 */
export function StudentQuizOverlay({
  questions,
  lessonTitle,
  onClose,
  onSubmit,
  onPassed,
  onFailed,
}: StudentQuizOverlayProps) {
  const [currentIdx, setCurrentIdx] = useState(0)
  const [selected, setSelected] = useState<Record<number, number>>({})
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<QuizSubmitResult | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)

  const total = questions.length
  const current = questions[currentIdx]
  const isFirst = currentIdx === 0
  const isLast = currentIdx === total - 1
  const answeredCount = Object.keys(selected).length

  function chooseOption(optionIndex: number) {
    if (submitting || result) return
    setSelected((prev) => ({ ...prev, [currentIdx]: optionIndex }))
    setValidationError(null)
  }

  function handlePrev() {
    if (isFirst || submitting) return
    setValidationError(null)
    setCurrentIdx((idx) => Math.max(0, idx - 1))
  }

  function handleNext() {
    if (isLast || submitting) return
    setValidationError(null)
    setCurrentIdx((idx) => Math.min(total - 1, idx + 1))
  }

  async function submitAll(finalAnswers: Record<number, number>) {
    if (answeredCount < total) {
      setValidationError(`Vui lòng chọn đáp án cho tất cả câu hỏi (${answeredCount}/${total}) trước khi nộp bài.`)
      return
    }
    setValidationError(null)
    setSubmitting(true)
    try {
      const answers = questions.map((q, i) => ({
        question_id: q.id ?? '',
        selected_index: finalAnswers[i] ?? -1,
      }))
      const submitResult = await onSubmit(answers)
      setResult(submitResult)
      if (submitResult.passed) {
        // Đủ 80% → hoàn thành, gọi onPassed (giữ nguyên luồng xử lý hiện tại)
        setTimeout(() => onPassed(), 1200)
      }
    } catch (err) {
      onFailed(
        translateErrorMessageToVietnamese(
          err instanceof Error ? err.message : '',
          'Không thể nộp bài. Vui lòng thử lại.',
        ),
      )
    } finally {
      setSubmitting(false)
    }
  }

  // Đang hiển thị kết quả chấm điểm
  if (result) {
    const passed = result.passed
    return (
      <div className="absolute inset-0 z-50 flex items-center justify-center bg-ink-900/70 backdrop-blur-sm p-4">
        <div className="w-[min(92%,460px)] rounded-2xl bg-white p-6 text-center shadow-2xl animate-in fade-in zoom-in-95 duration-200">
          <div
            className={`mx-auto flex size-14 items-center justify-center rounded-full ${
              passed ? 'bg-emerald-100 text-emerald-600' : 'bg-amber-100 text-amber-600'
            }`}
          >
            {passed ? <CheckCircle2 size={28} /> : <AlertCircle size={28} />}
          </div>
          <h3 className={`mt-3 text-lg font-extrabold ${passed ? 'text-emerald-700' : 'text-amber-700'}`}>
            {passed
              ? result.correct_count === result.total
                ? 'Chính xác hoàn toàn!'
                : `Đạt ${result.score_percent}% (${result.correct_count}/${result.total} câu)`
              : `Đúng ${result.correct_count}/${result.total} câu (${result.score_percent}%)`}
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-500">
            {passed
              ? 'Bạn đã hoàn thành bài học này. Tiếp tục với bài học tiếp theo nhé!'
              : 'Cần đạt từ 80% số câu đúng trở lên — video sẽ phát lại từ đầu để bạn ôn tập và làm lại.'}
          </p>
          {!passed && (
            <button
              type="button"
              onClick={() => {
                setResult(null)
                onFailed(
                  `Bạn trả lời đúng ${result.correct_count}/${result.total} câu hỏi (${result.score_percent}%). Video phát lại từ đầu để bạn ôn tập!`
                )
              }}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-ink-900 transition-colors hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw size={14} />
              <span>Xem lại video từ đầu</span>
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-ink-900/65 backdrop-blur-sm p-3 sm:p-5">
      <div
        className="flex max-h-full w-[min(94%,620px)] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200"
        role="dialog"
        aria-modal="true"
        aria-label={`Bài kiểm tra trắc nghiệm bài ${lessonTitle}`}
      >
        {/* Header: chỉ số câu hiện tại/tổng (VD: 2/10) + nút đóng */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="rounded-md bg-brand-50 px-2.5 py-1 text-xs font-extrabold tracking-wide text-brand-600">
              {currentIdx + 1}/{total}
            </span>
            <span className="text-xs font-semibold text-ink-500">
              Đã chọn {answeredCount}/{total} câu
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-ink-900 cursor-pointer"
            aria-label="Đóng bài kiểm tra"
          >
            <X size={16} />
          </button>
        </div>

        {/* Nội dung câu hỏi + danh sách đáp án */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          <p className="text-sm font-bold leading-relaxed text-ink-900">{current?.content}</p>
          <div className="mt-3.5 flex flex-col gap-2.5">
            {(current?.options ?? []).map((optionText, optionIndex) => {
              const isSelected = selected[currentIdx] === optionIndex
              return (
                <button
                  key={optionIndex}
                  type="button"
                  onClick={() => chooseOption(optionIndex)}
                  disabled={submitting}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-xs sm:text-sm transition-all cursor-pointer ${
                    isSelected
                      ? 'border-brand-600 bg-brand-50 font-semibold text-ink-900'
                      : 'border-slate-200 bg-white text-ink-700 hover:border-brand-300 hover:bg-brand-50/40'
                  }`}
                >
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${
                      isSelected
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-slate-300 bg-white text-slate-500'
                    }`}
                  >
                    {OPTION_LABELS[optionIndex] ?? optionIndex + 1}
                  </span>
                  <span className="flex-1 leading-snug">{optionText}</span>
                </button>
              )
            })}
          </div>
          {validationError && (
            <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-rose-600" role="alert">
              <AlertCircle size={14} className="shrink-0" />
              <span>{validationError}</span>
            </p>
          )}
        </div>

        {/* Footer điều hướng Câu trước / Câu tiếp theo / Nộp bài */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-3">
          <button
            type="button"
            onClick={handlePrev}
            disabled={isFirst || submitting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-ink-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <ChevronLeft size={15} />
            <span>Câu trước</span>
          </button>

          {isLast ? (
            <button
              type="button"
              onClick={() => void submitAll(selected)}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              {submitting ? <LoaderCircle size={14} className="animate-spin" /> : <Send size={14} />}
              <span>{submitting ? 'Đang nộp bài…' : 'Nộp bài'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleNext}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              <span>Câu tiếp theo</span>
              <ChevronRight size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
