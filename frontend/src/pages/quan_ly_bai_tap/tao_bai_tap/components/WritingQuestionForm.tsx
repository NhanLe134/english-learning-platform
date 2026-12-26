import { useRef, useState } from 'react'
import { ImagePlus, LoaderCircle, Trash2 } from 'lucide-react'
import { useAuth } from '../../../auth/auth-context'
import { uploadImageFile, validateImageBeforeUpload } from '../../../../services/uploadApi'
import type { WritingQuestionDraft } from '../types'

interface WritingQuestionFormProps {
  question: WritingQuestionDraft
  onChange: (updated: WritingQuestionDraft) => void
}

export function WritingQuestionForm({ question, onChange }: WritingQuestionFormProps) {
  const { accessToken, refreshSession } = useAuth()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)

  const handleSelectFile = async (file: File | null) => {
    setUploadError(null)
    if (!file) return
    try {
      validateImageBeforeUpload(file)
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Ảnh không hợp lệ.')
      return
    }
    setUploading(true)
    try {
      const refreshToken = async () => (await refreshSession()).accessToken
      const uploaded = await uploadImageFile(
        file,
        accessToken,
        refreshToken,
        'exercises/writing'
      )
      onChange({ ...question, imageUrl: uploaded.url })
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Không thể tải ảnh lên.')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const minRaw = question.wordLimitMin.trim()
  const maxRaw = question.wordLimitMax.trim()

  return (
    <div className="space-y-4">
      <p className="text-xs text-[#6B7076]">
        Đề bài viết được nhập ở ô nội dung phía trên. Học viên sẽ viết bài tiếng Anh theo đề và
        giáo viên chấm thủ công kèm nhận xét.
      </p>

      {/* Ảnh đính kèm đề bài */}
      <div>
        <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#6B7076]">
          Hình ảnh đính kèm (tuỳ chọn)
        </span>
        {question.imageUrl ? (
          <div className="flex items-start gap-3">
            <img
              src={question.imageUrl}
              alt="Ảnh đính kèm đề bài viết"
              className="max-h-40 rounded-xl border border-[#E5E7EB]"
            />
            <button
              type="button"
              onClick={() => onChange({ ...question, imageUrl: undefined })}
              title="Gỡ ảnh đính kèm"
              className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-[#6B7076] transition-colors hover:bg-[#FEF1F2] hover:text-[#C8102E]"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        ) : (
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(e) => void handleSelectFile(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-xs font-semibold text-[#17181C] transition-colors hover:border-[#C8102E] hover:bg-[#FEF1F2] hover:text-[#C8102E] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {uploading ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <ImagePlus className="size-3.5" />
              )}
              {uploading ? 'Đang tải ảnh…' : 'Tải ảnh lên (tối đa 7MB)'}
            </button>
          </div>
        )}
        {uploadError && (
          <p role="alert" className="mt-1.5 text-[11px] font-semibold text-[#C8102E]">
            {uploadError}
          </p>
        )}
      </div>

      {/* Giới hạn số từ */}
      <div>
        <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#6B7076]">
          Giới hạn số từ (tuỳ chọn, VD: 150 – 250)
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3D4046]">
            Tối thiểu
            <input
              type="number"
              min={1}
              value={minRaw}
              onChange={(e) => onChange({ ...question, wordLimitMin: e.target.value })}
              placeholder="150"
              className="h-9 w-24 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#17181C] outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
            />
          </label>
          <span className="text-xs text-[#9CA3AF]">–</span>
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3D4046]">
            Tối đa
            <input
              type="number"
              min={1}
              value={maxRaw}
              onChange={(e) => onChange({ ...question, wordLimitMax: e.target.value })}
              placeholder="250"
              className="h-9 w-24 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#17181C] outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/10"
            />
          </label>
          <span className="text-[11px] text-[#9CA3AF]">từ</span>
        </div>
      </div>
    </div>
  )
}
