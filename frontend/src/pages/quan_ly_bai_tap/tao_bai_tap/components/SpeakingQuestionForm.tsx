import { useState, type ChangeEvent } from 'react'
import { LoaderCircle, Volume2, X } from 'lucide-react'
import { useAuth } from '../../../auth/auth-context'
import { uploadAudioFile } from '../../../../services/uploadApi'
import { DriveAwareAudioPlayer } from '../../components/DriveAwareAudioPlayer'
import type { SpeakingQuestionDraft } from '../types'

interface SpeakingQuestionFormProps {
  question: SpeakingQuestionDraft
  onChange: (updated: SpeakingQuestionDraft) => void
}

export function SpeakingQuestionForm({ question, onChange }: SpeakingQuestionFormProps) {
  const { accessToken, refreshSession } = useAuth()
  const [uploadingAudio, setUploadingAudio] = useState(false)
  const [mediaError, setMediaError] = useState<string | null>(null)

  const handleUploadAudio = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setMediaError(null)
    setUploadingAudio(true)
    try {
      const refreshToken = async () => (await refreshSession()).accessToken
      const uploaded = await uploadAudioFile(file, accessToken, refreshToken, 'exercises')
      onChange({ ...question, sampleAudioUrl: uploaded.url })
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Không thể tải tệp lên Cloudinary.')
    } finally {
      setUploadingAudio(false)
    }
  }

  return (
    <div className="space-y-4">
      <label className="block text-xs font-semibold text-[#3D4046]">
        Nội dung câu hỏi
        <textarea
          rows={3}
          value={question.speakingText}
          onChange={e => onChange({ ...question, speakingText: e.target.value })}
          placeholder="Describe your favorite hobby. How often do you do it and why do you enjoy it?"
          className="mt-1 block w-full rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 font-normal outline-none focus:border-[#C8102E]"
        />
      </label>
      <label className="block text-xs font-semibold text-[#3D4046]">
        Từ khóa chấm điểm (tùy chọn)
        <textarea
          rows={2}
          value={question.keywordInput}
          onChange={e => onChange({ ...question, keywordInput: e.target.value })}
          placeholder="reading, free time, relax, every day"
          className="mt-1 block w-full rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 font-normal outline-none focus:border-[#C8102E]"
        />
        <span className="mt-1 block font-normal leading-relaxed text-slate-600">
          Ngăn cách các từ hoặc cụm từ bằng dấu phẩy hoặc xuống dòng. Học viên thấy các từ khóa này.
          Mỗi mục được tính điểm một lần và có số điểm bằng nhau. Để trống nếu giáo viên tự chấm.
        </span>
      </label>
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
            {uploadingAudio ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <Volume2 className="size-3.5" />
            )}
            <span>{uploadingAudio ? 'Đang tải...' : 'Tải audio mẫu'}</span>
            <input
              type="file"
              accept="audio/*"
              disabled={uploadingAudio}
              className="hidden"
              onChange={(e) => void handleUploadAudio(e)}
            />
          </label>
        </div>

        {mediaError && <p className="text-xs font-medium text-rose-600">{mediaError}</p>}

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
