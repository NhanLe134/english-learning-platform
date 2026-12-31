import { useEffect, useMemo, useRef, useState } from 'react'
import { LoaderCircle, Mic, Square, Trash2 } from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { uploadAudioFile } from '../../../services/uploadApi'
import { DriveAwareAudioPlayer } from '../../quan_ly_bai_tap/components/DriveAwareAudioPlayer'
import type { SpeakingQuestion } from '../courseExerciseData'

interface BrowserSpeechRecognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null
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

function normalizeSpeech(text: string): string {
  return text.toLowerCase().replace(/’/g, "'").replace(/[^a-z0-9']+/g, ' ').trim()
}

function evaluateKeywords(keywords: string[], transcript: string) {
  // Keep the original spacing and punctuation while comparing whole words like the API.
  const parts = transcript.split(/([a-zA-Z0-9'’]+)/)
  const words = parts.filter((_, index) => index % 2 === 1).map(normalizeSpeech)
  const highlighted = new Set<number>()
  let matchedCount = 0
  for (const keyword of keywords) {
    const phrase = normalizeSpeech(keyword).split(' ')
    let found = false
    for (let start = 0; start <= words.length - phrase.length; start++) {
      if (!phrase.every((word, offset) => words[start + offset] === word)) continue
      found = true
      for (let offset = 0; offset < phrase.length; offset++) {
        highlighted.add(2 * (start + offset) + 1)
      }
    }
    // Repeated occurrences are highlighted but only earn credit once.
    if (found) matchedCount++
  }
  const total = keywords.length
  return { parts, highlighted, matchedCount, total, scorePercent: Math.round(100 * matchedCount / total) }
}

type SpeakingPromptData = Pick<SpeakingQuestion, 'id' | 'speakingText' | 'gradingKeywords' | 'imageUrl' | 'sampleAudioUrl' | 'promptNote'>

export function SpeakingPrompt({ question, exerciseId }: { question: SpeakingPromptData; exerciseId?: string }) {
  return (
    <>
      {question.speakingText && (
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900">{question.speakingText}</p>
      )}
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
    </>
  )
}

export function SpeechFeedback({ keywords, transcript }: { keywords: string[]; transcript: string }) {
  const evaluation = useMemo(() => evaluateKeywords(keywords, transcript), [keywords, transcript])
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-800">
          Lời nói đã nhận diện
        </span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
            evaluation.matchedCount === evaluation.total
              ? 'bg-emerald-100 text-emerald-700'
              : evaluation.matchedCount > 0 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
          }`}
        >
          {evaluation.scorePercent}% ({evaluation.matchedCount}/{evaluation.total} từ khóa khớp)
        </span>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">
        {evaluation.parts.map((part, index) => evaluation.highlighted.has(index) ? (
          <mark key={index} className="rounded bg-emerald-100 px-0.5 font-semibold text-emerald-900">
            {part}
          </mark>
        ) : part)}
      </p>
    </div>
  )
}

export function SpeakingQuestionBody({
  exerciseId,
  question,
  value,
  onChange,
  preview = false,
  onBusyChange,
}: {
  exerciseId?: string
  question: SpeakingPromptData
  value: Record<string, string>
  onChange: (next: Record<string, string>) => void
  preview?: boolean
  onBusyChange?: (busy: boolean) => void
}) {
  const { accessToken, refreshSession } = useAuth()
  const [isRecording, setIsRecording] = useState(false)
  const [starting, setStarting] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null)
  const transcriptRef = useRef(value.transcript ?? '')
  const chunksRef = useRef<BlobPart[]>([])
  const mounted = useRef(false)

  useEffect(() => {
    if (!preview || !value.audioUrl) return
    return () => URL.revokeObjectURL(value.audioUrl)
  }, [preview, value.audioUrl])

  const speechSupported = useMemo(() => getSpeechRecognitionCtor() !== null, [])
  const hasTranscript = Boolean(value.transcript && normalizeSpeech(value.transcript))

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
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
    setStarting(true)
    onBusyChange?.(true)
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mounted.current) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      const recorder = new MediaRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }
      let recognitionEnded: Promise<void> | undefined
      recorder.onstop = async () => {
        recorder.stream.getTracks().forEach((t) => t.stop())
        if (!mounted.current) return
        setIsRecording(false)
        try {
          recognitionRef.current?.stop()
        } catch {
          // Ignore stop errors
        }
        setUploading(true)
        if (recognitionEnded) {
          await Promise.race([recognitionEnded, new Promise(resolve => window.setTimeout(resolve, 1500))])
        }
        if (recognitionRef.current) recognitionRef.current.onresult = null
        if (!mounted.current) return
        const finalTranscript = transcriptRef.current.trim()
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        if (preview) {
          if (blob.size) onChange({ audioUrl: URL.createObjectURL(blob), transcript: finalTranscript })
          else setError('Bản ghi trống. Vui lòng thu âm lại.')
          setUploading(false)
          onBusyChange?.(false)
          return
        }
        const file = new File([blob], `speaking-${Date.now()}.webm`, {
          type: blob.type || 'audio/webm',
        })
        try {
          const uploaded = await uploadAudioFile(
            file,
            accessToken,
            async () => (await refreshSession()).accessToken,
            'speaking'
          )
          onChange({
            audioUrl: uploaded.url,
            transcript: finalTranscript,
          })
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Không thể tải bản ghi âm lên.')
        } finally {
          setUploading(false)
          onBusyChange?.(false)
        }
      }
      recorderRef.current = recorder
      transcriptRef.current = ''

      const SpeechCtor = getSpeechRecognitionCtor()
      recognitionRef.current = null
      if (SpeechCtor && question.gradingKeywords?.length) {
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
          }
          recognition.onerror = () => {
            // Keep audio recording running even if speech recognition fails
          }
          recognitionRef.current = recognition
          recognitionEnded = new Promise<void>(resolve => { recognition.onend = resolve })
          recognition.start()
        } catch {
          recognitionRef.current = null
        }
      }

      recorder.start()
      setIsRecording(true)
    } catch {
      stream?.getTracks().forEach(track => track.stop())
      try {
        recognitionRef.current?.stop()
      } catch {
        // Recognition may have already stopped.
      }
      onBusyChange?.(false)
      setError('Không thể truy cập micro. Vui lòng cấp quyền microphone cho trình duyệt.')
    } finally {
      setStarting(false)
    }
  }

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
      setUploading(true)
    }
    setIsRecording(false)
  }

  return (
    <div className="space-y-3">
      <SpeakingPrompt question={question} exerciseId={exerciseId} />
      {!question.gradingKeywords?.length && <p className="text-xs text-slate-600">{preview ? 'Câu này cần giáo viên chấm. Bạn có thể nghe lại bản ghi thử.' : 'Giáo viên sẽ chấm bản ghi âm của bạn.'}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {!isRecording ? (
          <button
            type="button"
            disabled={starting || uploading}
            onClick={() => void startRecording()}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#C8102E] px-4 text-xs font-bold text-white hover:bg-[#A60D26] disabled:opacity-50"
          >
            <Mic className="size-4" />
            <span>{starting ? 'Đang mở micro…' : value.audioUrl ? 'Thu âm lại' : 'Bắt đầu ghi âm'}</span>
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
            {preview ? 'Đang xử lý bản ghi…' : 'Đang tải bản ghi âm lên Cloudinary...'}
          </span>
        )}
      </div>

      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

      {Boolean(question.gradingKeywords?.length) && (!speechSupported || (value.audioUrl && !hasTranscript && !isRecording && !uploading)) && (
        <p className="text-xs text-slate-600">
          {speechSupported ? 'Không nhận diện được lời nói.' : 'Trình duyệt chưa hỗ trợ nhận diện giọng nói.'}
          {preview ? ' Bản ghi thử sẽ không được chấm tự động.' : ' Giáo viên sẽ chấm bản ghi âm của bạn.'}
        </p>
      )}

      {hasTranscript && question.gradingKeywords?.length && !starting && !isRecording && !uploading ? (
        <SpeechFeedback keywords={question.gradingKeywords} transcript={value.transcript} />
      ) : null}

      {value.audioUrl && !uploading && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
          <audio controls src={value.audioUrl} className="h-9 flex-1" />
          <button
            type="button"
            onClick={() => {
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
