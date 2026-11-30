import { Eye, RefreshCw } from 'lucide-react'
import {
  shuffleTokens,
  splitSentenceTokens,
  type SentenceOrderQuestionDraft,
  type SentenceSplitMode,
} from '../types'

interface SentenceOrderQuestionFormProps {
  question: SentenceOrderQuestionDraft
  onChange: (updated: SentenceOrderQuestionDraft) => void
}

export function SentenceOrderQuestionForm({
  question,
  onChange,
}: SentenceOrderQuestionFormProps) {
  const handleSentenceChange = (nextSentence: string) => {
    const tokens = splitSentenceTokens(nextSentence, question.splitMode)
    onChange({
      ...question,
      sentence: nextSentence,
      shuffledTokens: shuffleTokens(tokens),
    })
  }

  const handleModeChange = (nextMode: SentenceSplitMode) => {
    if (nextMode === question.splitMode) return
    const tokens = splitSentenceTokens(question.sentence, nextMode)
    onChange({
      ...question,
      splitMode: nextMode,
      shuffledTokens: shuffleTokens(tokens),
    })
  }

  const handleReshuffle = () => {
    const tokens = splitSentenceTokens(question.sentence, question.splitMode)
    onChange({
      ...question,
      shuffledTokens: shuffleTokens(tokens),
    })
  }

  const canonicalTokens = splitSentenceTokens(question.sentence, question.splitMode)
  const previewTokens =
    question.shuffledTokens.length === canonicalTokens.length
      ? question.shuffledTokens
      : canonicalTokens

  return (
    <div className="space-y-4">
      {/* Split mode segmented toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-1"
          role="radiogroup"
          aria-label="Cách tách câu"
        >
          <button
            type="button"
            role="radio"
            aria-checked={question.splitMode === 'word'}
            onClick={() => handleModeChange('word')}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all ${
              question.splitMode === 'word'
                ? 'bg-white text-[#C8102E] shadow-2xs ring-1 ring-[#E5E7EB]'
                : 'text-[#6B7076] hover:text-[#17181C]'
            }`}
          >
            <span
              className={`size-2 rounded-full ${
                question.splitMode === 'word' ? 'bg-[#C8102E]' : 'bg-[#D1D5DB]'
              }`}
            />
            Tách theo từ đơn
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={question.splitMode === 'phrase'}
            onClick={() => handleModeChange('phrase')}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all ${
              question.splitMode === 'phrase'
                ? 'bg-white text-[#C8102E] shadow-2xs ring-1 ring-[#E5E7EB]'
                : 'text-[#6B7076] hover:text-[#17181C]'
            }`}
          >
            <span
              className={`size-2 rounded-full ${
                question.splitMode === 'phrase' ? 'bg-[#C8102E]' : 'bg-[#D1D5DB]'
              }`}
            />
            Tách theo cụm từ
          </button>
        </div>

        {question.splitMode === 'phrase' && (
          <span className="text-xs text-[#6B7076]">
            Dùng dấu <strong className="text-[#17181C]">/</strong> để ngăn cách các cụm từ
          </span>
        )}
      </div>

      {/* Standard English sentence input */}
      <div>
        <label
          htmlFor={`sentence-input-${question.id}`}
          className="mb-1.5 block text-xs font-semibold text-[#3D4046]"
        >
          Câu tiếng Anh chuẩn <span className="text-[#C8102E]">*</span>
        </label>
        <input
          id={`sentence-input-${question.id}`}
          type="text"
          value={question.sentence}
          onChange={(e) => handleSentenceChange(e.target.value)}
          placeholder={
            question.splitMode === 'phrase'
              ? 'VD: Practicing / every single day / will significantly improve / your pronunciation'
              : 'VD: Practicing every day improves your pronunciation'
          }
          className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-sm font-medium text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:bg-white focus:ring-2 focus:ring-[#C8102E]/10"
        />
      </div>

      {/* Shuffled preview box */}
      <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B7076]">
            <Eye className="size-3.5 text-[#C8102E]" aria-hidden />
            Xem trước từ xáo trộn tự động:
          </span>

          <button
            type="button"
            onClick={handleReshuffle}
            disabled={canonicalTokens.length < 2}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#6B7076] transition-colors hover:bg-white hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw className="size-3" />
            Xáo trộn lại
          </button>
        </div>

        {previewTokens.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {previewTokens.map((token, idx) => (
              <span
                key={`${token}-${idx}`}
                className="inline-flex items-center rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#17181C] shadow-2xs"
              >
                {token}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[#9CA3AF]">
            Nhập câu tiếng Anh ở trên để xem trước các thẻ từ được xáo trộn tự động.
          </p>
        )}
      </div>
    </div>
  )
}
