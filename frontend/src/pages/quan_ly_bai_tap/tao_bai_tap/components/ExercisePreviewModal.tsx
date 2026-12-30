import { useEffect } from 'react'
import { ArrowLeftRight, BookOpen, Eye, X } from 'lucide-react'
import {
  shuffleTokens,
  splitSentenceTokens,
  type ExerciseQuestionDraft,
} from '../types'

interface ExercisePreviewModalProps {
  courseName: string
  title: string
  questions: ExerciseQuestionDraft[]
  onClose: () => void
}

export function ExercisePreviewModal({
  courseName,
  title,
  questions,
  onClose,
}: ExercisePreviewModalProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#17181C]/50 p-4 backdrop-blur-[2px]"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="exercise-preview-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-[#FEF1F2] text-[#C8102E]">
              <Eye className="size-4.5" />
            </span>
            <div>
              <h2 id="exercise-preview-title" className="text-base font-bold text-[#17181C]">
                Xem trước bài tập
              </h2>
              <p className="text-xs text-[#6B7076]">
                {questions.length} câu hỏi • Giao diện hiển thị cho học viên
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng xem trước"
            className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-[#6B7076] hover:bg-[#F9FAFB] hover:text-[#17181C]"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-[#F9FAFB] p-6">
          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5">
            {courseName && (
              <span className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[#FEF1F2] px-3 py-1 text-xs font-semibold text-[#C8102E]">
                <BookOpen className="size-3.5" />
                Khóa học: {courseName}
              </span>
            )}
            <h3 className="text-lg font-bold text-[#17181C]">
              {title.trim() || 'Bài tập chưa đặt tên'}
            </h3>
          </div>

          {questions.map((question, idx) => (
            <article
              key={question.id}
              className="rounded-2xl border border-[#E5E7EB] bg-white p-5"
            >
              <div className="mb-4 rounded-xl bg-[#C8102E] px-4 py-2.5 text-sm font-bold text-white">
                Câu {idx + 1}:{' '}
                {question.label.trim() ||
                  (question.type === 'multiple_choice'
                    ? 'Câu hỏi trắc nghiệm'
                    : question.type === 'fill_blank'
                      ? 'Điền từ vào chỗ trống'
                      : question.type === 'matching'
                        ? 'Nối cặp từ tương ứng'
                        : 'Sắp xếp câu')}
              </div>

              {question.type === 'speaking' ? (
                <div className="space-y-2 whitespace-pre-wrap text-sm">
                  <p>{question.speakingText}</p>
                  <p>{question.promptNote}</p>
                  {question.keywordInput && <p><strong>Từ khóa chấm điểm: </strong>{question.keywordInput}</p>}
                </div>
              ) : question.type === 'multiple_choice' ? (
                <div className="space-y-2">
                  {question.imageUrl && (
                    <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-2">
                      <img
                        src={question.imageUrl}
                        alt={`Hình minh họa câu ${idx + 1}`}
                        className="max-h-56 w-full rounded-lg object-contain"
                      />
                    </div>
                  )}
                  {question.audioUrl && (
                    <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800">
                      Âm thanh đính kèm: {question.audioUrl}
                    </p>
                  )}
                  {question.options.map((opt, optIdx) => {
                    const letter = String.fromCharCode(65 + optIdx)
                    const isCorrect = question.correctIndices.includes(optIdx)
                    return (
                      <div
                        key={`${question.id}-prev-opt-${optIdx}`}
                        className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${
                          isCorrect
                            ? 'border-[#C8102E] bg-[#FEF1F2] font-semibold text-[#17181C]'
                            : 'border-[#E5E7EB] bg-[#F9FAFB] text-[#3D4046]'
                        }`}
                      >
                        <span
                          className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                            isCorrect ? 'bg-[#C8102E] text-white' : 'bg-white text-[#6B7076] ring-1 ring-[#D1D5DB]'
                          }`}
                        >
                          {letter}
                        </span>
                        <span>{opt.trim() || `(Chưa nhập đáp án ${letter})`}</span>
                      </div>
                    )
                  })}
                </div>
              ) : question.type === 'fill_blank' ? (
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-3 text-sm font-medium text-[#17181C]">
                    {question.label.trim() || '(Chưa nhập câu điền từ)'}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {question.blanks.map((blank, bIdx) => (
                      <span
                        key={`${question.id}-prev-blank-${bIdx}`}
                        className="rounded-full border border-[#F7B4B9] bg-[#FEF1F2] px-3 py-1 text-xs font-semibold text-[#C8102E]"
                      >
                        Ô {bIdx + 1}: {blank.acceptedAnswers.join(' / ') || '(Chưa có đáp án)'}
                      </span>
                    ))}
                  </div>
                </div>
              ) : question.type === 'matching' ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    {question.pairs.map((pair, pIdx) => (
                      <div
                        key={pair.id}
                        className="flex items-start gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-sm font-medium text-[#17181C]"
                      >
                        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-[#C8102E] text-[11px] font-bold text-white">
                          A{pIdx + 1}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          {pair.leftImageUrl && (
                            <img
                              src={pair.leftImageUrl}
                              alt={pair.left || `Ảnh A${pIdx + 1}`}
                              className="max-h-24 rounded-lg object-cover"
                            />
                          )}
                          {pair.left.trim() && (
                            <p className="whitespace-pre-wrap break-words">{pair.left.trim()}</p>
                          )}
                          {pair.leftAudioUrl && (
                            <audio controls src={pair.leftAudioUrl} className="h-7 w-full" preload="none" />
                          )}
                          {!pair.left.trim() && !pair.leftImageUrl && !pair.leftAudioUrl && (
                            <span className="text-[#9CA3AF]">(Chưa nhập)</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2">
                    {question.pairs.map((pair, pIdx) => (
                      <div
                        key={pair.id}
                        className="flex items-start gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-sm text-[#3D4046]"
                      >
                        <ArrowLeftRight className="mt-1 size-3.5 shrink-0 text-[#C8102E]" aria-hidden />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          {pair.rightImageUrl && (
                            <img
                              src={pair.rightImageUrl}
                              alt={pair.right || `Ảnh B${pIdx + 1}`}
                              className="max-h-24 rounded-lg object-cover"
                            />
                          )}
                          {pair.right.trim() && (
                            <p className="whitespace-pre-wrap break-words">{pair.right.trim()}</p>
                          )}
                          {pair.rightAudioUrl && (
                            <audio controls src={pair.rightAudioUrl} className="h-7 w-full" preload="none" />
                          )}
                          {!pair.right.trim() && !pair.rightImageUrl && !pair.rightAudioUrl && (
                            <span className="text-[#9CA3AF]">{`(Chưa nhập ý nghĩa ${pIdx + 1})`}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : question.type === 'sentence_order' ? (
                <div className="space-y-3">
                  <div className="min-h-[52px] rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-4 py-3 text-xs text-[#6B7076]">
                    Khay ghép câu của học viên
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(question.shuffledTokens.length > 0
                      ? question.shuffledTokens
                      : shuffleTokens(splitSentenceTokens(question.sentence, question.splitMode))
                    ).map((token, tIdx) => (
                      <span
                        key={`${token}-${tIdx}`}
                        className="inline-flex items-center rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#17181C] shadow-2xs"
                      >
                        {token}
                      </span>
                    ))}
                    {!question.sentence.trim() && (
                      <span className="text-xs text-[#9CA3AF]">(Chưa nhập câu tiếng Anh)</span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-4 py-3 text-xs text-[#6B7076]">
                  Xem trước chi tiết dạng câu hỏi này ở giao diện học viên sau khi lưu bài tập.
                </div>
              )}
            </article>
          ))}
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-[#E5E7EB] bg-white px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="h-9 cursor-pointer rounded-xl bg-[#C8102E] px-4 text-xs font-bold text-white transition-colors hover:bg-[#A30D26]"
          >
            Đóng xem trước
          </button>
        </div>
      </div>
    </div>
  )
}
