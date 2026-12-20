import { useState, type ChangeEvent } from 'react'
import { Image as ImageIcon, LoaderCircle, Volume2, X } from 'lucide-react'
import { useAuth } from '../../../auth/auth-context'
import { uploadAudioFile, uploadImageFile } from '../../../../services/uploadApi'
import { DriveAwareAudioPlayer } from '../../components/DriveAwareAudioPlayer'
import type { SpeakingQuestionDraft } from '../types'

interface SpeakingQuestionFormProps {
  question: SpeakingQuestionDraft
  onChange: (updated: SpeakingQuestionDraft) => void
}

export function SpeakingQuestionForm({ question, onChange }: SpeakingQuestionFormProps) {
  const { accessToken, refreshSession } = useAuth()
  const [uploadingKind, setUploadingKind] = useState<'image' | 'audio' | null>(null)
  const [mediaError, setMediaError] = useState<string | null>(null)

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>, kind: 'image' | 'audio') => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setMediaError(null)
    setUploadingKind(kind)
    try {
      const refreshToken = async () => (await refreshSession()).accessToken
      if (kind === 'image') {
        const uploaded = await uploadImageFile(file, accessToken, refreshToken, 'exercises')
        onChange({ ...question, imageUrl: uploaded.url })
      } else {
        const uploaded = await uploadAudioFile(file, accessToken, refreshToken, 'exercises')
        onChange({ ...question, sampleAudioUrl: uploaded.url })
      }
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Không thể tải tệp lên Cloudinary.')
    } finally {
      setUploadingKind(null)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="mb-1 block text-xs font-semibold text-[#3D4046]">
          Gợi ý / Cue card cho học viên (tùy chọn)
        </label>
        <textarea
          rows={3}
          value={question.promptNote}
          onChange={(e) => onChange({ ...question, promptNote: e.target.value })}
          placeholder="VD: You should say: what it is, when you do it, and why you enjoy it..."
          className="w-full rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs outline-none focus:border-[#C8102E] focus:bg-white"
        />
      </div>

      <div className="space-y-2 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-semibold text-[#3D4046] hover:border-[#C8102E] hover:text-[#C8102E]">
            {uploadingKind === 'image' ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <ImageIcon className="size-3.5" />
            )}
            <span>{uploadingKind === 'image' ? 'Đang tải...' : 'Tải ảnh gợi ý'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              disabled={uploadingKind !== null}
              className="hidden"
              onChange={(e) => void handleUpload(e, 'image')}
            />
          </label>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-semibold text-[#3D4046] hover:border-[#C8102E] hover:text-[#C8102E]">
            {uploadingKind === 'audio' ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <Volume2 className="size-3.5" />
            )}
            <span>{uploadingKind === 'audio' ? 'Đang tải...' : 'Tải audio mẫu'}</span>
            <input
              type="file"
              accept="audio/*"
              disabled={uploadingKind !== null}
              className="hidden"
              onChange={(e) => void handleUpload(e, 'audio')}
            />
          </label>
        </div>

        {mediaError && <p className="text-xs font-medium text-rose-600">{mediaError}</p>}

        {question.imageUrl && (
          <div className="relative inline-block overflow-hidden rounded-lg border border-[#E5E7EB] bg-white p-1">
            <img
              src={question.imageUrl}
              alt="Ảnh đề bài nói"
              className="max-h-32 max-w-full rounded object-contain"
            />
            <button
              type="button"
              onClick={() => onChange({ ...question, imageUrl: undefined })}
              aria-label="Xóa ảnh"
              className="absolute right-1.5 top-1.5 flex size-5 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white hover:bg-[#C8102E]"
            >
              <X className="size-3" />
            </button>
          </div>
        )}

        {question.sampleAudioUrl && (
          <div className="flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5">
            <DriveAwareAudioPlayer audioUrl={question.sampleAudioUrl} className="h-8 w-full" />
            <button
              type="button"
              onClick={() => onChange({ ...question, sampleAudioUrl: undefined })}
              aria-label="Xóa audio mẫu"
              className="cursor-pointer rounded p-1 text-[#6B7076] hover:text-rose-600"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
