import { ArrowLeftRight, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { createLocalId, type MatchingQuestionDraft } from '../types'

interface MatchingQuestionFormProps {
  question: MatchingQuestionDraft
  onChange: (updated: MatchingQuestionDraft) => void
}

export function MatchingQuestionForm({ question, onChange }: MatchingQuestionFormProps) {
  const handlePairChange = (pairId: string, side: 'left' | 'right', value: string) => {
    onChange({
      ...question,
      pairs: question.pairs.map((pair) =>
        pair.id === pairId ? { ...pair, [side]: value } : pair
      ),
    })
  }

  const handleAddPair = () => {
    onChange({
      ...question,
      pairs: [...question.pairs, { id: createLocalId('pair'), left: '', right: '' }],
    })
  }

  const handleRemovePair = (pairId: string) => {
    if (question.pairs.length <= 2) return
    onChange({
      ...question,
      pairs: question.pairs.filter((pair) => pair.id !== pairId),
    })
  }

  const handleShufflePairs = () => {
    if (question.pairs.length <= 1) return
    const copy = [...question.pairs]
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      const temp = copy[i]!
      copy[i] = copy[j]!
      copy[j] = temp
    }
    onChange({ ...question, pairs: copy })
  }

  return (
    <div className="space-y-3">


      {/* Pair rows */}
      <div className="space-y-2.5">
        {question.pairs.map((pair, idx) => (
          <div
            key={pair.id}
            className="grid grid-cols-1 items-center gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 sm:grid-cols-[28px_1fr_24px_1fr_32px] sm:gap-3"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#C8102E] text-xs font-bold text-white">
              {idx + 1}
            </span>

            <input
              type="text"
              value={pair.left}
              onChange={(e) => handlePairChange(pair.id, 'left', e.target.value)}
              placeholder="VD: Break the ice"
              aria-label={`Cột trái cặp ${idx + 1}`}
              className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
            />

            <div className="hidden items-center justify-center text-[#C8102E] sm:flex">
              <ArrowLeftRight className="size-4" aria-hidden />
            </div>

            <input
              type="text"
              value={pair.right}
              onChange={(e) => handlePairChange(pair.id, 'right', e.target.value)}
              placeholder="VD: Bắt đầu cuộc trò chuyện một cách thoải mái"
              aria-label={`Cột phải cặp ${idx + 1}`}
              className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
            />

            <button
              type="button"
              onClick={() => handleRemovePair(pair.id)}
              disabled={question.pairs.length <= 2}
              title={
                question.pairs.length <= 2
                  ? 'Cần tối thiểu 2 cặp nối'
                  : `Xóa cặp ${idx + 1}`
              }
              aria-label={`Xóa cặp ${idx + 1}`}
              className="flex size-8 items-center justify-center rounded-lg text-[#6B7076] transition-colors hover:bg-[#FEF1F2] hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Footer actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={handleAddPair}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-xs font-semibold text-[#17181C] transition-colors hover:border-[#C8102E] hover:bg-[#FEF1F2] hover:text-[#C8102E]"
        >
          <Plus className="size-3.5" />
          Thêm cặp nối mới
        </button>

        <button
          type="button"
          onClick={handleShufflePairs}
          disabled={question.pairs.length <= 1}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 text-xs font-semibold text-[#3D4046] transition-colors hover:border-[#C8102E] hover:bg-[#FEF1F2] hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RefreshCw className="size-3.5" />
          Xáo trộn lại
        </button>
      </div>
    </div>
  )
}
