import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { exerciseApi } from '../services/exerciseApi'
import { isGoogleDriveLink } from './MultipleChoiceMediaEditor'

interface DriveAwareAudioPlayerProps {
  audioUrl: string
  exerciseId?: string
  questionId?: string
  itemId?: string
  className?: string
}

/**
 * Phát âm thanh hỗ trợ cả URL trực tiếp (Cloudinary, MP3/WAV, Data URL) lẫn link Google Drive.
 * Với link Google Drive, tự động xin signed stream token qua backend proxy để <audio> phát được.
 */
export function DriveAwareAudioPlayer({
  audioUrl,
  exerciseId,
  questionId,
  itemId,
  className = 'h-8 w-full',
}: DriveAwareAudioPlayerProps) {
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
    if (!accessToken) return

    let active = true
    setLoading(true)
    setError(null)

    const refreshToken = async () => (await refreshSession()).accessToken
    const request =
      exerciseId && questionId
        ? exerciseApi.getQuestionAudioStreamUrl(
            exerciseId,
            questionId,
            accessToken,
            refreshToken,
            itemId
          )
        : exerciseApi.getAudioPreviewUrl(audioUrl, accessToken, refreshToken)

    request
      .then((url) => {
        if (active) setStreamUrl(url)
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Không thể phát âm thanh từ Google Drive. Hãy kiểm tra quyền chia sẻ công khai của file.'
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [accessToken, audioUrl, exerciseId, isDrive, itemId, questionId, refreshSession])

  if (loading) {
    return (
      <div className="flex items-center gap-1.5 py-1 text-[11px] text-[#6B7076]">
        <LoaderCircle className="size-3.5 animate-spin" />
        <span>Đang kết nối âm thanh Drive…</span>
      </div>
    )
  }

  if (error) {
    return <p className="text-[11px] font-medium text-rose-600">{error}</p>
  }

  if (!streamUrl) return null

  return (
    <audio
      controls
      preload="metadata"
      src={streamUrl}
      onError={() =>
        setError(
          isDrive
            ? 'Không phát được âm thanh từ Google Drive. Hãy kiểm tra quyền chia sẻ công khai của file.'
            : 'Không thể phát tệp âm thanh này.'
        )
      }
      className={className}
    />
  )
}
