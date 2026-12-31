import { useRef, useState } from 'react'
import { Check, X, ZoomIn } from 'lucide-react'
import type { MatchingItem, SubmittedReview } from '../courseExerciseData'
import { DriveAwareAudioPlayer } from '../../quan_ly_bai_tap/components/DriveAwareAudioPlayer'
import { SpeakingPrompt, SpeechFeedback } from './Sprint4QuestionBodies'

function normalizeToken(text: string) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

export function SubmittedAnswerReview({ review, exerciseId }: { review: SubmittedReview; exerciseId: string }) {
  if (review.type === 'speaking') {
    const { question, audioUrl, transcript } = review
    const keywords = question.gradingKeywords
    return (
      <div className="mt-3 space-y-3 text-sm">
        <SpeakingPrompt question={question} exerciseId={exerciseId} />
        {audioUrl ? (
          <div className="space-y-2">
            <strong>Bản ghi của bạn</strong>
            <audio className="h-10 w-full" controls preload="none" src={audioUrl} aria-label="Bản ghi của bạn" />
          </div>
        ) : <p>Chưa có bản ghi âm.</p>}
        {transcript && keywords?.length ? (
          <SpeechFeedback keywords={keywords} transcript={transcript} />
        ) : audioUrl && keywords?.length ? (
          <p className="text-slate-600">Không nhận diện được lời nói từ bản ghi này.</p>
        ) : null}
      </div>
    )
  }

  if (review.type === 'word_order') {
    const { question, ordered, correct } = review
    return (
      <div className="mt-3 space-y-3 break-words text-sm">
        {question.imageUrl && <img className="max-h-48 max-w-full rounded-lg" src={question.imageUrl} alt="Ảnh gợi ý" />}
        <p className="text-slate-600"><strong>Từ cho sẵn:</strong> {question.tokens.map(t => t.text).join(' / ')}</p>
        <div>
          <strong>Câu bạn đã sắp xếp</strong>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {!ordered.length && <span className="text-rose-700">Chưa trả lời</span>}
            {ordered.map((token, index) => {
              const matched = correct && normalizeToken(token) === normalizeToken(correct[index] ?? '')
              return (
                <span key={index} className={`max-w-full rounded-md px-2 py-1 font-medium ${!correct
                  ? 'bg-slate-100' : matched ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
                  {token}
                  {correct && <span className="sr-only">{matched ? ' đúng vị trí' : ' sai vị trí'}</span>}
                </span>
              )
            })}
          </div>
        </div>
        {correct && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-900"><strong>Câu đúng:</strong> {correct.join(' ')}</p>}
      </div>
    )
  }

  return <MatchingReview review={review} exerciseId={exerciseId} />
}

function MatchingReview({ review, exerciseId }: {
  review: Extract<SubmittedReview, { type: 'matching' }>
  exerciseId: string
}) {
  const { question, pairs, correct } = review
  const dialog = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState<MatchingItem | null>(null)
  const rightItems = new Map(question.rightItems.map(item => [item.id, item]))

  function renderItem(item: MatchingItem) {
    return (
      <div className="ex-match-content">
        {item.imageUrl && (
          <button
            type="button"
            className="ex-match-thumbnail"
            aria-label={`Phóng to ảnh ${item.code} ${item.text || ''}`}
            aria-haspopup="dialog"
            onClick={() => {
              setPreview(item)
              dialog.current?.showModal()
            }}
          >
            <img loading="lazy" src={item.imageUrl} alt={item.text || item.code} />
            <ZoomIn size={16} aria-hidden="true" />
          </button>
        )}
        {item.text && <span>{item.text}</span>}
        {!item.text && !item.imageUrl && !item.audioUrl && <span>{item.code}</span>}
        {item.audioUrl && (
          <div className="w-full min-w-0">
            <DriveAwareAudioPlayer exerciseId={exerciseId} questionId={question.id} itemId={item.id} audioUrl={item.audioUrl} />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="ex-match-review">
      <div className="ex-match-scroll">
        <table aria-label="Kết quả nối từ và câu">
          <thead>
            <tr>
              <th scope="col">Từ / câu</th>
              <th scope="col">Bạn chọn</th>
              <th scope="col">Đáp án đúng</th>
              <th scope="col">Kết quả</th>
            </tr>
          </thead>
          <tbody>
            {question.leftItems.map(left => {
              const chosen = rightItems.get(pairs[left.id])
              const expected = correct && rightItems.get(correct[left.id])
              const matched = expected && chosen?.id === expected.id
              return (
                <tr key={left.id}>
                  <th scope="row">{renderItem(left)}</th>
                  <td className={expected ? (matched ? 'is-correct' : 'is-wrong') : undefined}>
                    {chosen ? renderItem(chosen) : <span className="text-slate-500">Chưa nối</span>}
                  </td>
                  <td className="is-correct">
                    {expected && !matched ? renderItem(expected) : <span className="text-slate-400">—</span>}
                  </td>
                  <td>
                    {expected ? (
                      <span className={`ex-match-icon ${matched ? 'is-correct' : 'is-wrong'}`}>
                        {matched ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
                        <span className="sr-only">{matched ? 'Đúng' : 'Sai'}</span>
                      </span>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <dialog
        ref={dialog}
        className="ex-match-preview"
        aria-label="Ảnh phóng to"
        onClose={() => setPreview(null)}
        onClick={event => {
          if (event.target === event.currentTarget) dialog.current?.close()
        }}
      >
        <button type="button" aria-label="Đóng ảnh" onClick={() => dialog.current?.close()}>
          <X size={20} />
        </button>
        {preview && <img src={preview.imageUrl} alt={preview.text || preview.code} />}
      </dialog>
    </div>
  )
}
