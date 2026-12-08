import { useEffect, useState } from 'react'
import { LoaderCircle, Volume2 } from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { exerciseApi } from '../services/exerciseApi'
import { isGoogleDriveLink } from './MultipleChoiceMediaEditor'

interface QuestionAudioPlayerProps {
  exerciseId: string
  questionId: string
  audioUrl: string
}

/**
 * Phát âm thanh đính kèm của câu hỏi trắc nghiệm.
 * Với link Google Drive, tự động xin signed stream token qua backend proxy để phát ổn định trên <audio>.
 */
export function QuestionAudioPlayer({
  exerciseId,
  questionId,
  audioUrl,
}: QuestionAudioPlayerProps) {
  const { accessToken, refreshSession } = useAuth()
  const isDrive = isGoogleDriveLink(audioUrl)
  const [streamUrl, setStreamUrl] = useState<string | null>(() => (isDrive ? null : audioUrl))
  const [loading, setLoading] = useState<boolean>(isDrive)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isDrive) {
      setStreamUrl(audioUrl)
      setLoading(false)
      setError(null)
      return
    }
    if (!accessToken || !exerciseId || !questionId) return

    let active = true
    setLoading(true)
    setError(null)

    exerciseApi
      .getQuestionAudioStreamUrl(
        exerciseId,
        questionId,
        accessToken,
        async () => (await refreshSession()).accessToken
      )
      .then((url) => {
        if (active) setStreamUrl(url)
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Không thể tải tệp âm thanh.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [accessToken, audioUrl, exerciseId, isDrive, questionId, refreshSession])

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-ink-700">
        <Volume2 className="size-3.5 text-blue-600" />
        <span>Âm thanh câu hỏi</span>
      </div>
      {loading ? (
        <div className="flex items-center gap-1.5 py-1 text-xs text-ink-500">
          <LoaderCircle className="size-3.5 animate-spin" />
          <span>Đang kết nối âm thanh…</span>
        </div>
      ) : error ? (
        <p className="text-[11px] font-medium text-rose-600">{error}</p>
      ) : streamUrl ? (
        <audio
          controls
          preload="metadata"
          src={streamUrl}
          onError={() =>
            setError('Không thể phát tệp âm thanh này (kiểm tra quyền chia sẻ Google Drive).')
          }
          className="h-9 w-full"
        />
      ) : null}
    </div>
  )
}
