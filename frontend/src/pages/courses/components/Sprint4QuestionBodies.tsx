import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, Mic, Square, Trash2 } from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { uploadAudioFile } from '../../../services/uploadApi'
import { DriveAwareAudioPlayer } from '../../quan_ly_bai_tap/components/DriveAwareAudioPlayer'
import type { SpeakingQuestion } from '../courseExerciseData'

export function SpeakingQuestionBody({
  exerciseId,
  question,
  value,
  onChange,
}: {
  exerciseId?: string
  question: SpeakingQuestion
  value: Record<string, string>
  onChange: (next: Record<string, string>) => void
}) {
  const { accessToken, refreshSession } = useAuth()
  const [isRecording, setIsRecording] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<BlobPart[]>([])

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop()
      }
    }
  }, [])

  const startRecording = async () => {
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        const file = new File([blob], `speaking-${Date.now()}.webm`, {
          type: blob.type || 'audio/webm',
        })
        setUploading(true)
        try {
          const uploaded = await uploadAudioFile(
            file,
            accessToken,
            async () => (await refreshSession()).accessToken,
            'speaking'
          )
          onChange({ ...value, audioUrl: uploaded.url })
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Không thể tải bản ghi âm lên.')
        } finally {
          setUploading(false)
        }
      }
      recorderRef.current = recorder
      recorder.start()
      setIsRecording(true)
    } catch {
      setError('Không thể truy cập micro. Vui lòng cấp quyền microphone cho trình duyệt.')
    }
  }

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
    setIsRecording(false)
  }

  return (
    <div className="space-y-3">
      {question.imageUrl && (
        <img
          src={question.imageUrl}
          alt="Ảnh gợi ý bài nói"
          className="max-h-56 w-auto max-w-full rounded-xl border border-slate-200 object-contain"
        />
      )}

      {question.promptNote && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-900">
          {question.promptNote}
        </div>
      )}

      {question.sampleAudioUrl && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="mb-1.5 text-[11px] font-bold text-slate-600">Audio mẫu:</p>
          <DriveAwareAudioPlayer
            exerciseId={exerciseId}
            questionId={question.id}
            audioUrl={question.sampleAudioUrl}
            className="h-9 w-full"
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {!isRecording ? (
          <button
            type="button"
            disabled={uploading}
            onClick={() => void startRecording()}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#C8102E] px-4 text-xs font-bold text-white hover:bg-[#A60D26] disabled:opacity-50"
          >
            <Mic className="size-4" />
            <span>{value.audioUrl ? 'Thu âm lại' : 'Bắt đầu ghi âm'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Square className="size-3.5 fill-current" />
            <span>Dừng &amp; Lưu bản ghi</span>
          </button>
        )}

        {uploading && (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <LoaderCircle className="size-4 animate-spin" />
            Đang tải bản ghi âm lên Cloudinary...
          </span>
        )}
      </div>

      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

      {value.audioUrl && !uploading && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
          <audio controls src={value.audioUrl} className="h-9 flex-1" />
          <button
            type="button"
            onClick={() => onChange({ ...value, audioUrl: '' })}
            aria-label="Xóa bản ghi"
            className="cursor-pointer rounded p-1.5 text-slate-500 hover:text-rose-600"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      )}
    </div>
  )
}
