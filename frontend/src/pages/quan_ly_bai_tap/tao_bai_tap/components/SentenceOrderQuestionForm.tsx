import { useState, type ChangeEvent } from 'react'
import { Eye, Image as ImageIcon, Link2, LoaderCircle, RefreshCw, Upload, Volume2, X } from 'lucide-react'
import { useAuth } from '../../../auth/auth-context'
import { uploadAudioFile, uploadImageFile } from '../../../../services/uploadApi'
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
  const { accessToken, refreshSession } = useAuth()
  const [urlEditor, setUrlEditor] = useState<{ kind: 'image' | 'audio'; value: string } | null>(null)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [mediaSuccess, setMediaSuccess] = useState<string | null>(null)
  const [uploadingKind, setUploadingKind] = useState<'image' | 'audio' | null>(null)

  const handleSetMedia = (kind: 'image' | 'audio', url: string | undefined) => {
    onChange({
      ...question,
      ...(kind === 'image' ? { imageUrl: url || undefined } : { audioUrl: url || undefined }),
    })
  }

  const handleFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
    kind: 'image' | 'audio'
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setMediaError(null)
    setMediaSuccess(null)
    setUploadingKind(kind)
    try {
      const refreshToken = () => refreshSession().then((session) => session.accessToken)
      if (kind === 'image') {
        const uploaded = await uploadImageFile(file, accessToken, refreshToken, 'exercises')
        handleSetMedia('image', uploaded.url)
      } else {
        const uploaded = await uploadAudioFile(file, accessToken, refreshToken, 'exercises')
        handleSetMedia('audio', uploaded.url)
      }
    } catch (err) {
      setMediaError(
        err instanceof Error
          ? err.message
          : `Không thể tải ${kind === 'image' ? 'hình ảnh' : 'âm thanh'} lên.`
      )
    } finally {
      setUploadingKind((current) => (current === kind ? null : current))
    }
  }

  const handleSaveUrlEditor = () => {
    if (!urlEditor) return
    const trimmed = urlEditor.value.trim()
    if (trimmed && !/^https?:\/\/\S+$/i.test(trimmed)) {
      setMediaError('Đường dẫn media phải bắt đầu bằng http:// hoặc https://')
      return
    }
    setMediaError(null)
    setMediaSuccess(null)
    handleSetMedia(urlEditor.kind, trimmed || undefined)
    setUrlEditor(null)
  }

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
            Nhập <strong className="text-[#17181C]">2 dấu cách liên tiếp</strong> để tách từng cụm từ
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
              ? "VD: Hello  My name is Hoa  I'm  from VietNam"
              : 'VD: Practicing every day improves your pronunciation'
          }
          className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-sm font-medium text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:bg-white focus:ring-2 focus:ring-[#C8102E]/10"
        />
      </div>

      {/* Optional media attachments (image & audio) */}
      <div className="space-y-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#3D4046]">
            Đính kèm hình ảnh / âm thanh (tùy chọn)
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <label
              className={`inline-flex h-7 items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 text-[11px] font-semibold text-[#4B5563] transition-colors ${
                uploadingKind === 'image'
                  ? 'cursor-wait opacity-70'
                  : 'cursor-pointer hover:border-[#C8102E] hover:text-[#C8102E]'
              }`}
            >
              {uploadingKind === 'image' ? (
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <ImageIcon className="size-3.5" aria-hidden />
              )}
              <span>
                {uploadingKind === 'image'
                  ? 'Đang tải ảnh...'
                  : question.imageUrl
                    ? 'Thay ảnh'
                    : 'Tải ảnh'}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                disabled={uploadingKind !== null}
                className="hidden"
                onChange={(e) => void handleFileChange(e, 'image')}
              />
            </label>

            <button
              type="button"
              onClick={() =>
                setUrlEditor(
                  urlEditor?.kind === 'image'
                    ? null
                    : {
                        kind: 'image',
                        value: question.imageUrl?.startsWith('http') ? question.imageUrl : '',
                      }
                )
              }
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors ${
                urlEditor?.kind === 'image'
                  ? 'border-[#C8102E] bg-[#FEF1F2] text-[#C8102E]'
                  : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:border-[#C8102E] hover:text-[#C8102E]'
              }`}
            >
              <Link2 className="size-3" aria-hidden />
              <span>Link ảnh</span>
            </button>

            <label
              className={`inline-flex h-7 items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 text-[11px] font-semibold text-[#4B5563] transition-colors ${
                uploadingKind === 'audio'
                  ? 'cursor-wait opacity-70'
                  : 'cursor-pointer hover:border-[#C8102E] hover:text-[#C8102E]'
              }`}
            >
              {uploadingKind === 'audio' ? (
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <Volume2 className="size-3.5" aria-hidden />
              )}
              <span>
                {uploadingKind === 'audio'
                  ? 'Đang tải audio...'
                  : question.audioUrl
                    ? 'Thay âm thanh'
                    : 'Tải âm thanh'}
              </span>
              <input
                type="file"
                accept="audio/*"
                disabled={uploadingKind !== null}
                className="hidden"
                onChange={(e) => void handleFileChange(e, 'audio')}
              />
            </label>

            <button
              type="button"
              onClick={() =>
                setUrlEditor(
                  urlEditor?.kind === 'audio'
                    ? null
                    : {
                        kind: 'audio',
                        value: question.audioUrl?.startsWith('http') ? question.audioUrl : '',
                      }
                )
              }
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors ${
                urlEditor?.kind === 'audio'
                  ? 'border-[#C8102E] bg-[#FEF1F2] text-[#C8102E]'
                  : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:border-[#C8102E] hover:text-[#C8102E]'
              }`}
            >
              <Upload className="size-3" aria-hidden />
              <span>Link audio</span>
            </button>
          </div>
        </div>

        {mediaError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
          >
            {mediaError}
          </div>
        )}

        {mediaSuccess && !mediaError && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">
            {mediaSuccess}
          </div>
        )}

        {urlEditor && (
          <div className="flex items-center gap-1.5 rounded-lg border border-[#F7B4B9] bg-[#FEF1F2]/60 p-1.5">
            <input
              type="url"
              value={urlEditor.value}
              onChange={(e) => setUrlEditor({ ...urlEditor, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleSaveUrlEditor()
                }
              }}
              placeholder={
                urlEditor.kind === 'image'
                  ? 'Dán link ảnh (https://...)'
                  : 'Dán link âm thanh mp3/wav (https://...)'
              }
              className="h-7 flex-1 rounded-md border border-[#E5E7EB] bg-white px-2 text-xs text-[#17181C] outline-none focus:border-[#C8102E]"
            />
            <button
              type="button"
              onClick={handleSaveUrlEditor}
              className="h-7 cursor-pointer rounded-md bg-[#C8102E] px-2.5 text-[11px] font-semibold text-white hover:bg-[#A60D26]"
            >
              Lưu
            </button>
            <button
              type="button"
              onClick={() => setUrlEditor(null)}
              aria-label="Đóng"
              className="flex size-7 cursor-pointer items-center justify-center rounded-md text-[#6B7076] hover:bg-white"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {(question.imageUrl || question.audioUrl) && (
          <div className="flex flex-wrap items-start gap-3 pt-1">
            {question.imageUrl && (
              <div className="relative inline-block overflow-hidden rounded-lg border border-[#E5E7EB] bg-white p-1">
                <img
                  src={question.imageUrl}
                  alt="Ảnh câu hỏi sắp xếp"
                  className="max-h-32 max-w-[240px] rounded object-cover"
                />
                <button
                  type="button"
                  onClick={() => handleSetMedia('image', undefined)}
                  title="Xóa ảnh"
                  aria-label="Xóa ảnh"
                  className="absolute right-1.5 top-1.5 flex size-5 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white hover:bg-[#C8102E]"
                >
                  <X className="size-3" />
                </button>
              </div>
            )}

            {question.audioUrl && (
              <div className="flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5">
                <audio controls src={question.audioUrl} className="h-8 w-56 sm:w-64" preload="metadata" />
                <button
                  type="button"
                  onClick={() => handleSetMedia('audio', undefined)}
                  title="Xóa âm thanh"
                  aria-label="Xóa âm thanh"
                  className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#6B7076] hover:bg-[#FEF1F2] hover:text-[#C8102E]"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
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
