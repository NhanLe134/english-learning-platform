import { useState, type ChangeEvent } from 'react'
import {
  ArrowLeftRight,
  Image as ImageIcon,
  Link2,
  LoaderCircle,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react'
import { useAuth } from '../../../auth/auth-context'
import { uploadImageFile } from '../../../../services/uploadApi'
import { DriveAwareAudioPlayer } from '../../components/DriveAwareAudioPlayer'
import { createLocalId, type MatchingPairItem, type MatchingQuestionDraft } from '../types'

interface MatchingQuestionFormProps {
  question: MatchingQuestionDraft
  onChange: (updated: MatchingQuestionDraft) => void
}

type SideKey = 'left' | 'right'
type MediaKind = 'image' | 'audio'

const MAX_AUDIO_FILE_BYTES = 1.5 * 1024 * 1024 // 1.5MB

function readAudioFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_AUDIO_FILE_BYTES) {
      reject(new Error('Tệp âm thanh tối đa 1.5MB. Với tệp lớn hơn, hãy dán đường dẫn URL âm thanh.'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Không thể đọc tệp âm thanh.'))
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      if (!result) reject(new Error('Không thể đọc tệp âm thanh.'))
      else resolve(result)
    }
    reader.readAsDataURL(file)
  })
}

export function MatchingQuestionForm({ question, onChange }: MatchingQuestionFormProps) {
  const { accessToken, refreshSession } = useAuth()
  const [urlEditor, setUrlEditor] = useState<{
    pairId: string
    side: SideKey
    kind: MediaKind
    value: string
  } | null>(null)
  const [mediaError, setMediaError] = useState<{ key: string; message: string } | null>(null)
  const [uploadingImageKey, setUploadingImageKey] = useState<string | null>(null)

  const updatePair = (pairId: string, updater: (pair: MatchingPairItem) => MatchingPairItem) => {
    onChange({
      ...question,
      pairs: question.pairs.map((pair) => (pair.id === pairId ? updater(pair) : pair)),
    })
  }

  const handlePairTextChange = (pairId: string, side: SideKey, value: string) => {
    updatePair(pairId, (pair) => ({ ...pair, [side]: value }))
  }

  const handleSetMedia = (pairId: string, side: SideKey, kind: MediaKind, url: string | undefined) => {
    const field =
      side === 'left'
        ? kind === 'image'
          ? 'leftImageUrl'
          : 'leftAudioUrl'
        : kind === 'image'
          ? 'rightImageUrl'
          : 'rightAudioUrl'
    updatePair(pairId, (pair) => ({ ...pair, [field]: url || undefined }))
  }

  const handleFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
    pairId: string,
    side: SideKey,
    kind: MediaKind
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setMediaError(null)
    const uploadKey = `${pairId}-${side}`
    try {
      if (kind === 'image') {
        setUploadingImageKey(uploadKey)
        const uploaded = await uploadImageFile(
          file,
          accessToken,
          () => refreshSession().then((session) => session.accessToken),
          'exercises'
        )
        handleSetMedia(pairId, side, 'image', uploaded.url)
      } else {
        const dataUrl = await readAudioFileToDataUrl(file)
        handleSetMedia(pairId, side, 'audio', dataUrl)
      }
    } catch (err) {
      setMediaError({
        key: uploadKey,
        message: err instanceof Error ? err.message : 'Không thể tải tệp media lên.',
      })
    } finally {
      if (kind === 'image') {
        setUploadingImageKey((current) => (current === uploadKey ? null : current))
      }
    }
  }

  const handleSaveUrlEditor = () => {
    if (!urlEditor) return
    const trimmed = urlEditor.value.trim()
    if (trimmed && !/^https?:\/\/\S+$/i.test(trimmed)) {
      setMediaError({
        key: `${urlEditor.pairId}-${urlEditor.side}`,
        message: 'Đường dẫn media phải bắt đầu bằng http:// hoặc https://',
      })
      return
    }
    setMediaError(null)
    handleSetMedia(urlEditor.pairId, urlEditor.side, urlEditor.kind, trimmed || undefined)
    setUrlEditor(null)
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

  const renderSideEditor = (pair: MatchingPairItem, idx: number, side: SideKey) => {
    const textValue = side === 'left' ? pair.left : pair.right
    const imageUrl = side === 'left' ? pair.leftImageUrl : pair.rightImageUrl
    const audioUrl = side === 'left' ? pair.leftAudioUrl : pair.rightAudioUrl
    const isEditingImageUrl =
      urlEditor?.pairId === pair.id && urlEditor.side === side && urlEditor.kind === 'image'
    const isEditingAudioUrl =
      urlEditor?.pairId === pair.id && urlEditor.side === side && urlEditor.kind === 'audio'

    return (
      <div className="space-y-2">
        <textarea
          rows={2}
          value={textValue}
          onChange={(e) => handlePairTextChange(pair.id, side, e.target.value)}
          placeholder={
            side === 'left'
              ? 'Nhập từ, câu dài hoặc để trống nếu chỉ dùng ảnh/âm thanh...'
              : 'Nhập nghĩa, câu đối ứng dài hoặc đính kèm ảnh/âm thanh...'
          }
          aria-label={`${side === 'left' ? 'Cột trái' : 'Cột phải'} cặp ${idx + 1}`}
          className="min-h-[54px] w-full resize-y rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm font-medium leading-relaxed text-[#17181C] outline-none placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
        />

        {/* Media attachment toolbar */}
        <div className="flex flex-wrap items-center gap-1.5">
          <label
            className={`inline-flex h-7 items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 text-[11px] font-semibold text-[#4B5563] transition-colors ${
              uploadingImageKey === `${pair.id}-${side}`
                ? 'cursor-wait opacity-70'
                : 'cursor-pointer hover:border-[#C8102E] hover:text-[#C8102E]'
            }`}
          >
            {uploadingImageKey === `${pair.id}-${side}` ? (
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <ImageIcon className="size-3.5" aria-hidden />
            )}
            <span>{uploadingImageKey === `${pair.id}-${side}` ? 'Đang tải...' : 'Tải ảnh'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              disabled={uploadingImageKey === `${pair.id}-${side}`}
              className="hidden"
              onChange={(e) => void handleFileChange(e, pair.id, side, 'image')}
            />
          </label>

          <button
            type="button"
            onClick={() =>
              setUrlEditor(
                isEditingImageUrl
                  ? null
                  : { pairId: pair.id, side, kind: 'image', value: imageUrl?.startsWith('http') ? imageUrl : '' }
              )
            }
            className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors ${
              isEditingImageUrl
                ? 'border-[#C8102E] bg-[#FEF1F2] text-[#C8102E]'
                : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:border-[#C8102E] hover:text-[#C8102E]'
            }`}
          >
            <Link2 className="size-3" aria-hidden />
            <span>Link ảnh</span>
          </button>

          <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 text-[11px] font-semibold text-[#4B5563] transition-colors hover:border-[#C8102E] hover:text-[#C8102E]">
            <Volume2 className="size-3.5" aria-hidden />
            <span>Tải âm thanh</span>
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => void handleFileChange(e, pair.id, side, 'audio')}
            />
          </label>

          <button
            type="button"
            onClick={() =>
              setUrlEditor(
                isEditingAudioUrl
                  ? null
                  : { pairId: pair.id, side, kind: 'audio', value: audioUrl?.startsWith('http') ? audioUrl : '' }
              )
            }
            className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors ${
              isEditingAudioUrl
                ? 'border-[#C8102E] bg-[#FEF1F2] text-[#C8102E]'
                : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:border-[#C8102E] hover:text-[#C8102E]'
            }`}
          >
            <Upload className="size-3" aria-hidden />
            <span>Link audio</span>
          </button>
        </div>

        {mediaError?.key === `${pair.id}-${side}` && (
          <p role="alert" className="text-[11px] font-medium text-rose-600">
            {mediaError.message}
          </p>
        )}

        {/* Inline URL input */}
        {(isEditingImageUrl || isEditingAudioUrl) && urlEditor && (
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

        {/* Attached image preview */}
        {imageUrl && (
          <div className="relative inline-block overflow-hidden rounded-lg border border-[#E5E7EB] bg-white p-1">
            <img
              src={imageUrl}
              alt="Ảnh đính kèm"
              className="max-h-24 max-w-[180px] rounded object-cover"
            />
            <button
              type="button"
              onClick={() => handleSetMedia(pair.id, side, 'image', undefined)}
              title="Xóa ảnh"
              aria-label="Xóa ảnh"
              className="absolute right-1.5 top-1.5 flex size-5 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white hover:bg-[#C8102E]"
            >
              <X className="size-3" />
            </button>
          </div>
        )}

        {/* Attached audio preview */}
        {audioUrl && (
          <div className="flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-2 py-1.5">
            <DriveAwareAudioPlayer audioUrl={audioUrl} className="h-7 w-full max-w-[240px]" />
            <button
              type="button"
              onClick={() => handleSetMedia(pair.id, side, 'audio', undefined)}
              title="Xóa âm thanh"
              aria-label="Xóa âm thanh"
              className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#6B7076] hover:bg-[#FEF1F2] hover:text-[#C8102E]"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* Pair rows */}
      <div className="space-y-2.5">
        {question.pairs.map((pair, idx) => (
          <div
            key={pair.id}
            className="grid grid-cols-1 items-start gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 sm:grid-cols-[28px_1fr_24px_1fr_32px] sm:gap-3"
          >
            <span className="mt-1.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#C8102E] text-xs font-bold text-white">
              {idx + 1}
            </span>

            {renderSideEditor(pair, idx, 'left')}

            <div className="mt-3 hidden items-center justify-center text-[#C8102E] sm:flex">
              <ArrowLeftRight className="size-4" aria-hidden />
            </div>

            {renderSideEditor(pair, idx, 'right')}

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
              className="mt-1 flex size-8 items-center justify-center rounded-lg text-[#6B7076] transition-colors hover:bg-[#FEF1F2] hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-35"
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
