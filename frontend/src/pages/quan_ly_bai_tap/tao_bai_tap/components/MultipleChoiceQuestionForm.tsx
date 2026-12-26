import { Check, Plus, Trash2 } from 'lucide-react'
import { MultipleChoiceMediaEditor } from '../../components/MultipleChoiceMediaEditor'
import type { MultipleChoiceQuestionDraft } from '../types'

interface MultipleChoiceQuestionFormProps {
  question: MultipleChoiceQuestionDraft
  onChange: (updated: MultipleChoiceQuestionDraft) => void
}

function optionLetter(index: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  return letters[index] ?? String(index + 1)
}

export function MultipleChoiceQuestionForm({
  question,
  onChange,
}: MultipleChoiceQuestionFormProps) {
  const handleModeChange = (allowMultiple: boolean) => {
    if (allowMultiple === question.allowMultiple) return
    const nextCorrect = allowMultiple
      ? question.correctIndices
      : question.correctIndices.length > 0
        ? [question.correctIndices[0]!]
        : [0]
    onChange({
      ...question,
      allowMultiple,
      correctIndices: nextCorrect,
    })
  }

  const handleToggleCorrect = (idx: number) => {
    if (!question.allowMultiple) {
      onChange({ ...question, correctIndices: [idx] })
      return
    }
    const exists = question.correctIndices.includes(idx)
    const next = exists
      ? question.correctIndices.filter((item) => item !== idx)
      : [...question.correctIndices, idx].sort((a, b) => a - b)
    onChange({ ...question, correctIndices: next })
  }

  const handleOptionChange = (idx: number, value: string) => {
    onChange({
      ...question,
      options: question.options.map((opt, i) => (i === idx ? value : opt)),
    })
  }

  const handleAddOption = () => {
    onChange({
      ...question,
      options: [...question.options, ''],
    })
  }

  const handleRemoveOption = (idx: number) => {
    if (question.options.length <= 2) return
    const nextOptions = question.options.filter((_, i) => i !== idx)
    const nextCorrect = question.correctIndices
      .filter((c) => c !== idx)
      .map((c) => (c > idx ? c - 1 : c))
    onChange({
      ...question,
      options: nextOptions,
      correctIndices: nextCorrect.length > 0 ? nextCorrect : [0],
    })
  }

  return (
    <div className="space-y-4">
      <MultipleChoiceMediaEditor
        imageUrl={question.imageUrl}
        audioUrl={question.audioUrl}
        onChangeImageUrl={(nextUrl) => onChange({ ...question, imageUrl: nextUrl })}
        onChangeAudioUrl={(nextUrl) => onChange({ ...question, audioUrl: nextUrl })}
      />

      {/* Mode toggle: Single vs Multiple correct answers */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-1"
          role="radiogroup"
          aria-label="Chế độ chọn đáp án"
        >
          <button
            type="button"
            role="radio"
            aria-checked={!question.allowMultiple}
            onClick={() => handleModeChange(false)}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all ${
              !question.allowMultiple
                ? 'bg-white text-[#C8102E] shadow-2xs ring-1 ring-[#E5E7EB]'
                : 'text-[#6B7076] hover:text-[#17181C]'
            }`}
          >
            <span
              className={`size-2 rounded-full ${
                !question.allowMultiple ? 'bg-[#C8102E]' : 'bg-[#D1D5DB]'
              }`}
            />
            Chọn 1 đáp án đúng
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={question.allowMultiple}
            onClick={() => handleModeChange(true)}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all ${
              question.allowMultiple
                ? 'bg-white text-[#C8102E] shadow-2xs ring-1 ring-[#E5E7EB]'
                : 'text-[#6B7076] hover:text-[#17181C]'
            }`}
          >
            <span
              className={`size-2 rounded-full ${
                question.allowMultiple ? 'bg-[#C8102E]' : 'bg-[#D1D5DB]'
              }`}
            />
            Chọn nhiều đáp án đúng
          </button>
        </div>

        <span className="text-xs text-[#6B7076]">
          Nhấn vào chữ cái A, B, C... để đánh dấu đáp án đúng
        </span>
      </div>

      {/* Options list */}
      <div className="space-y-2.5">
        {question.options.map((opt, idx) => {
          const isCorrect = question.correctIndices.includes(idx)
          const letter = optionLetter(idx)
          return (
            <div
              key={`${question.id}-opt-${idx}`}
              className={`flex items-center gap-2.5 rounded-xl border p-2.5 transition-colors ${
                isCorrect
                  ? 'border-[#C8102E]/50 bg-[#FEF1F2]/60'
                  : 'border-[#E5E7EB] bg-[#F9FAFB]'
              }`}
            >
              <button
                type="button"
                onClick={() => handleToggleCorrect(idx)}
                aria-pressed={isCorrect}
                title={isCorrect ? 'Đáp án đúng' : 'Đánh dấu là đáp án đúng'}
                className={`flex size-8 shrink-0 cursor-pointer items-center justify-center text-xs font-bold transition-colors ${
                  question.allowMultiple ? 'rounded-lg' : 'rounded-full'
                } ${
                  isCorrect
                    ? 'bg-[#C8102E] text-white'
                    : 'border border-[#D1D5DB] bg-white text-[#3D4046] hover:border-[#C8102E] hover:text-[#C8102E]'
                }`}
              >
                {isCorrect ? <Check className="size-4" /> : letter}
              </button>

              <input
                type="text"
                value={opt}
                onChange={(e) => handleOptionChange(idx, e.target.value)}
                placeholder={`Nhập nội dung đáp án ${letter}...`}
                aria-label={`Đáp án ${letter}`}
                className="h-10 flex-1 rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
              />

              <button
                type="button"
                onClick={() => handleRemoveOption(idx)}
                disabled={question.options.length <= 2}
                title={
                  question.options.length <= 2
                    ? 'Cần tối thiểu 2 phương án'
                    : `Xóa đáp án ${letter}`
                }
                aria-label={`Xóa đáp án ${letter}`}
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#6B7076] transition-colors hover:bg-[#FEF1F2] hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          )
        })}
      </div>

      {/* Add option button */}
      <div>
        <button
          type="button"
          onClick={handleAddOption}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-xs font-semibold text-[#17181C] transition-colors hover:border-[#C8102E] hover:bg-[#FEF1F2] hover:text-[#C8102E]"
        >
          <Plus className="size-3.5" />
          Thêm phương án
        </button>
      </div>

      {/* Bản dịch tiếng Việt của đáp án đúng (hiển thị khi học viên xem lại bài) */}
      <label className="block">
        <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#6B7076]">
          Nghĩa tiếng Việt của đáp án đúng (tuỳ chọn — hiển thị khi xem lại bài)
        </span>
        <input
          type="text"
          value={question.correctAnswerTranslation ?? ''}
          onChange={(e) => onChange({ ...question, correctAnswerTranslation: e.target.value })}
          placeholder="VD: articulate → phát âm rõ ràng"
          className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
        />
      </label>
    </div>
  )
}
