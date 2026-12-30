import { useState, type KeyboardEvent } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import type { FillBlankQuestionDraft } from '../types'
import { countBlanks } from '../../fillBlank'

interface FillBlankQuestionFormProps {
  question: FillBlankQuestionDraft
  onChange: (updated: FillBlankQuestionDraft) => void
}

export function FillBlankQuestionForm({ question, onChange }: FillBlankQuestionFormProps) {
  // Câu đã có ký hiệu ô trống thì số ô do nội dung câu quyết định (tự thêm/bớt khi gõ)
  const blanksFollowText = countBlanks(question.label) > 0
  const [draftInputs, setDraftInputs] = useState<Record<number, string>>({})

  const handleAddAnswer = (blankIdx: number) => {
    const raw = (draftInputs[blankIdx] ?? '').trim()
    if (!raw) return
    const candidates = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (candidates.length === 0) return

    const nextBlanks = question.blanks.map((blank, idx) => {
      if (idx !== blankIdx) return blank
      const existingLower = new Set(blank.acceptedAnswers.map((a) => a.toLowerCase()))
      const merged = [...blank.acceptedAnswers]
      for (const item of candidates) {
        if (!existingLower.has(item.toLowerCase())) {
          existingLower.add(item.toLowerCase())
          merged.push(item)
        }
      }
      const translations = blank.translations
      return {
        acceptedAnswers: merged,
        ...(translations ? { translations } : {}),
      }
    })

    onChange({ ...question, blanks: nextBlanks })
    setDraftInputs((prev) => ({ ...prev, [blankIdx]: '' }))
  }

  const handleKeyDown = (blankIdx: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      handleAddAnswer(blankIdx)
    }
  }

  const handleRemoveAnswer = (blankIdx: number, answerText: string) => {
    const nextBlanks = question.blanks.map((blank, idx) => {
      if (idx !== blankIdx) return blank
      const answerIdx = blank.acceptedAnswers.indexOf(answerText)
      const translations = (blank.translations ?? []).filter((_, i) => i !== answerIdx)
      return {
        acceptedAnswers: blank.acceptedAnswers.filter((a) => a !== answerText),
        ...(translations.length > 0 ? { translations } : {}),
      }
    })
    onChange({ ...question, blanks: nextBlanks })
  }

  const handleTranslationChange = (blankIdx: number, value: string) => {
    const nextBlanks = question.blanks.map((blank, idx) => {
      if (idx !== blankIdx) return blank
      const translations = [...(blank.translations ?? [])]
      while (translations.length < blank.acceptedAnswers.length) translations.push('')
      translations[0] = value
      return { ...blank, translations }
    })
    onChange({ ...question, blanks: nextBlanks })
  }

  const handleAddBlank = () => {
    onChange({
      ...question,
      blanks: [...question.blanks, { acceptedAnswers: [] }],
    })
  }

  const handleRemoveBlank = (blankIdx: number) => {
    if (question.blanks.length <= 1) return
    onChange({
      ...question,
      blanks: question.blanks.filter((_, idx) => idx !== blankIdx),
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#6B7076]">
          Gõ <strong className="text-[#17181C]">__</strong> hoặc bấm{' '}
          <strong className="text-[#17181C]">Ctrl + Space</strong> trong nội dung câu hỏi để tạo chỗ trống;
          ô đáp án bên dưới tự thêm theo. Mỗi chỗ trống có thể nhận nhiều đáp án đúng.
        </p>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#3D4046]">
          <input
            type="checkbox"
            checked={question.caseSensitive}
            onChange={(e) => onChange({ ...question, caseSensitive: e.target.checked })}
            className="size-4 rounded border-[#D1D5DB] accent-[#C8102E]"
          />
          <span>Phân biệt chữ hoa / thường</span>
        </label>
      </div>

      {/* Blanks list */}
      <div className="space-y-3">
        {question.blanks.map((blank, blankIdx) => (
          <div
            key={`${question.id}-blank-${blankIdx}`}
            className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5"
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-[#17181C]">
                <span className="flex size-6 items-center justify-center rounded-full bg-[#C8102E] text-[11px] font-bold text-white">
                  {blankIdx + 1}
                </span>
                Đáp án chấp nhận cho chỗ trống {blankIdx + 1}
              </span>

              {question.blanks.length > 1 && !blanksFollowText && (
                <button
                  type="button"
                  onClick={() => handleRemoveBlank(blankIdx)}
                  title={`Xóa chỗ trống ${blankIdx + 1}`}
                  aria-label={`Xóa chỗ trống ${blankIdx + 1}`}
                  className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-[#6B7076] hover:bg-[#FEF1F2] hover:text-[#C8102E]"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={draftInputs[blankIdx] ?? ''}
                onChange={(e) =>
                  setDraftInputs((prev) => ({ ...prev, [blankIdx]: e.target.value }))
                }
                onKeyDown={(e) => handleKeyDown(blankIdx, e)}
                placeholder="Nhập đáp án đúng (VD: clear, concise) rồi nhấn Enter..."
                className="h-9 flex-1 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
              />
              <button
                type="button"
                onClick={() => handleAddAnswer(blankIdx)}
                className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[#C8102E] px-3 text-xs font-bold text-white transition-colors hover:bg-[#A30D26]"
              >
                <Plus className="size-3.5" />
                Thêm
              </button>
            </div>

            {/* Bản dịch tiếng Việt hiển thị khi học viên xem lại bài sau khi nộp */}
            <label className="mt-2.5 flex items-center gap-2 text-[11px] font-medium text-[#6B7076]">
              <span className="shrink-0 font-semibold">Nghĩa tiếng Việt (hiển thị khi xem lại bài):</span>
              <input
                type="text"
                value={blank.translations?.[0] ?? ''}
                onChange={(e) => handleTranslationChange(blankIdx, e.target.value)}
                placeholder="VD: đi, bước..."
                className="h-8 flex-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-medium text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
              />
            </label>

            {blank.acceptedAnswers.length > 0 ? (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {blank.acceptedAnswers.map((ans) => (
                  <span
                    key={ans}
                    className="inline-flex items-center gap-1 rounded-full border border-[#F7B4B9] bg-[#FEF1F2] px-2.5 py-1 text-xs font-semibold text-[#C8102E]"
                  >
                    <span>{ans}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveAnswer(blankIdx, ans)}
                      aria-label={`Xóa đáp án ${ans}`}
                      className="cursor-pointer rounded-full p-0.5 hover:bg-[#C8102E]/10"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[11px] text-[#9CA3AF]">
                Chưa có đáp án nào. Nhập từ và bấm “Thêm” hoặc nhấn Enter.
              </p>
            )}
          </div>
        ))}
      </div>

      {!blanksFollowText && (
        <div>
          <button
            type="button"
            onClick={handleAddBlank}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-xs font-semibold text-[#17181C] transition-colors hover:border-[#C8102E] hover:bg-[#FEF1F2] hover:text-[#C8102E]"
          >
            <Plus className="size-3.5" />
            Thêm chỗ trống
          </button>
        </div>
      )}

      {/* Âm thanh đọc cả câu (Listening) — link Google Drive */}
      <label className="block">
        <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#6B7076]">
          Âm thanh đọc câu (tuỳ chọn — link Google Drive)
        </span>
        <input
          type="url"
          value={question.audioUrl ?? ''}
          onChange={(e) => onChange({ ...question, audioUrl: e.target.value })}
          placeholder="Dán link chia sẻ file audio Google Drive..."
          className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
        />
      </label>
    </div>
  )
}
