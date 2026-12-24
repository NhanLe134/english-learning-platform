import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, LoaderCircle, Mic, Square, Trash2, XCircle } from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { uploadAudioFile } from '../../../services/uploadApi'
import { DriveAwareAudioPlayer } from '../../quan_ly_bai_tap/components/DriveAwareAudioPlayer'
import type { SpeakingQuestion } from '../courseExerciseData'

interface BrowserSpeechRecognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/gi, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean)
}

function evaluatePronunciationByWord(targetText: string, spokenText: string) {
  const expectedWords = targetText
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const spokenSet = new Set(normalizeWords(spokenText))
  const wordResults = expectedWords.map((raw) => {
    const clean = raw.toLowerCase().replace(/[^a-z0-9']/gi, '')
    const matched = clean ? spokenSet.has(clean) : true
    return { word: raw, matched }
  })
  const total = wordResults.length
  const matchedCount = wordResults.filter((w) => w.matched).length
  const scorePercent = total > 0 ? Math.round((matchedCount / total) * 100) : 0
  return { wordResults, matchedCount, total, scorePercent }
}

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
  const [liveTranscript, setLiveTranscript] = useState(value.transcript ?? '')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null)
  const transcriptRef = useRef(value.transcript ?? '')
  const chunksRef = useRef<BlobPart[]>([])

  const speechSupported = useMemo(() => getSpeechRecognitionCtor() !== null, [])
  const evaluation = useMemo(() => {
    const spoken = liveTranscript || value.transcript || ''
    if (!spoken.trim()) return null
    return evaluatePronunciationByWord(question.prompt, spoken)
  }, [liveTranscript, value.transcript, question.prompt])

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop()
      }
      try {
        recognitionRef.current?.stop()
      } catch {
        // Ignore stop errors on unmount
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
        try {
          recognitionRef.current?.stop()
        } catch {
          // Ignore stop errors
        }
        const finalTranscript = transcriptRef.current.trim()
        const evalResult = finalTranscript
          ? evaluatePronunciationByWord(question.prompt, finalTranscript)
          : null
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
          onChange({
            ...value,
            audioUrl: uploaded.url,
            ...(finalTranscript ? { transcript: finalTranscript } : {}),
            ...(evalResult ? { autoScore: String(evalResult.scorePercent) } : {}),
          })
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Không thể tải bản ghi âm lên.')
        } finally {
          setUploading(false)
        }
      }
      recorderRef.current = recorder
      transcriptRef.current = ''
      setLiveTranscript('')

      const SpeechCtor = getSpeechRecognitionCtor()
      if (SpeechCtor) {
        try {
          const recognition = new SpeechCtor()
          recognition.lang = 'en-US'
          recognition.continuous = true
          recognition.interimResults = true
          recognition.onresult = (event) => {
            const parts: string[] = []
            for (let i = 0; i < event.results.length; i += 1) {
              const item = event.results[i]?.[0]?.transcript
              if (item) parts.push(item)
            }
            const text = parts.join(' ').trim()
            transcriptRef.current = text
            setLiveTranscript(text)
          }
          recognition.onerror = () => {
            // Keep audio recording running even if speech recognition fails
          }
          recognitionRef.current = recognition
          recognition.start()
        } catch {
          recognitionRef.current = null
        }
      }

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

      {!speechSupported && (
        <p className="text-[11px] text-slate-500">
          Trình duyệt hiện tại chưa hỗ trợ nhận diện giọng nói tự động; bản ghi âm vẫn được lưu để
          giáo viên chấm.
        </p>
      )}

      {evaluation && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800">
              Chấm phát âm tự động theo từ:
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                evaluation.scorePercent >= 70
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {evaluation.scorePercent}% ({evaluation.matchedCount}/{evaluation.total} từ)
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {evaluation.wordResults.map((item, idx) => (
              <span
                key={`${item.word}-${idx}`}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${
                  item.matched
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-rose-100 text-rose-700'
                }`}
              >
                {item.matched ? (
                  <CheckCircle2 className="size-3" />
                ) : (
                  <XCircle className="size-3" />
                )}
                {item.word}
              </span>
            ))}
          </div>
          <p className="text-[11px] text-slate-600">
            <strong>Bạn đã nói:</strong> {liveTranscript || value.transcript}
          </p>
        </div>
      )}

      {value.audioUrl && !uploading && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
          <audio controls src={value.audioUrl} className="h-9 flex-1" />
          <button
            type="button"
            onClick={() => {
              setLiveTranscript('')
              transcriptRef.current = ''
              onChange({ ...value, audioUrl: '', transcript: '', autoScore: '' })
            }}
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
