import { useState, type ChangeEvent } from 'react'
import { Image as ImageIcon, LoaderCircle, Trash2, Upload, Volume2 } from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { exerciseApi } from '../services/exerciseApi'

interface MultipleChoiceMediaEditorProps {
  imageUrl?: string
  audioUrl?: string
  onChangeImageUrl: (url: string | undefined) => void
  onChangeAudioUrl: (url: string | undefined) => void
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_RAW_INPUT_BYTES = 25 * 1024 * 1024
const MAX_COMPRESSED_DIMENSION = 1280
const JPEG_QUALITY = 0.84
const WEBP_QUALITY = 0.85

function compressImageForUpload(file: File): Promise<File> {
  if (file.type === 'image/gif') {
    return Promise.resolve(file)
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()

    const finishWithOriginal = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(file)
    }

    img.onerror = finishWithOriginal
    img.onload = () => {
      try {
        const naturalWidth = img.naturalWidth || img.width
        const naturalHeight = img.naturalHeight || img.height
        if (!naturalWidth || !naturalHeight) {
          finishWithOriginal()
          return
        }

        const scale = Math.min(1, MAX_COMPRESSED_DIMENSION / Math.max(naturalWidth, naturalHeight))
        const targetWidth = Math.max(1, Math.round(naturalWidth * scale))
        const targetHeight = Math.max(1, Math.round(naturalHeight * scale))

        const canvas = document.createElement('canvas')
        canvas.width = targetWidth
        canvas.height = targetHeight
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          finishWithOriginal()
          return
        }

        ctx.drawImage(img, 0, 0, targetWidth, targetHeight)

        // Giữ kênh alpha (nền trong suốt) cho PNG/WEBP bằng WebP; JPEG giữ nguyên JPEG.
        const targetMime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp'
        const quality = targetMime === 'image/jpeg' ? JPEG_QUALITY : WEBP_QUALITY

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl)
            if (!blob) {
              resolve(file)
              return
            }

            // Nếu ảnh gốc đã nhỏ hơn cạnh tối đa và bản nén không nhẹ hơn thì giữ ảnh gốc.
            const wasResized = scale < 1
            if (!wasResized && blob.size >= file.size) {
              resolve(file)
              return
            }

            const baseName = file.name.replace(/\.[^.]+$/, '') || 'question-image'
            const ext = targetMime === 'image/jpeg' ? 'jpg' : 'webp'
            resolve(new File([blob], `${baseName}.${ext}`, { type: targetMime }))
          },
          targetMime,
          quality
        )
      } catch {
        finishWithOriginal()
      }
    }

    img.src = objectUrl
  })
}

export function isGoogleDriveLink(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim())
    const host = parsed.hostname.toLowerCase()
    return (
      host === 'drive.google.com' ||
      host.endsWith('.drive.google.com') ||
      host === 'drive.usercontent.google.com'
    )
  } catch {
    return false
  }
}

/**
 * Bộ chọn & xem trước media đính kèm cho câu hỏi trắc nghiệm:
 * - Hình ảnh tải lên Cloudinary qua backend (/api/exercises/upload-image)
 * - Âm thanh bằng link Google Drive (có nút nghe thử qua backend proxy)
 */
export function MultipleChoiceMediaEditor({
  imageUrl,
  audioUrl,
  onChangeImageUrl,
  onChangeAudioUrl,
}: MultipleChoiceMediaEditorProps) {
  const { accessToken, refreshSession } = useAuth()
  const [uploadingImage, setUploadingImage] = useState(false)
  const [loadingAudioPreview, setLoadingAudioPreview] = useState(false)
  const [audioPreviewStreamUrl, setAudioPreviewStreamUrl] = useState<string | null>(null)
  const [mediaError, setMediaError] = useState<string | null>(null)

  const handleImageFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setMediaError('Chỉ hỗ trợ hình ảnh JPG, PNG, WEBP hoặc GIF.')
      return
    }
    if (file.size > MAX_RAW_INPUT_BYTES) {
      setMediaError('Dung lượng ảnh gốc quá lớn (tối đa 25MB).')
      return
    }

    setMediaError(null)
    setUploadingImage(true)
    try {
      const fileToUpload = await compressImageForUpload(file)
      if (fileToUpload.size > MAX_IMAGE_BYTES) {
        setMediaError('Dung lượng hình ảnh sau khi nén vẫn vượt quá 8MB.')
        return
      }

      const uploaded = await exerciseApi.uploadImage(
        fileToUpload,
        accessToken,
        async () => (await refreshSession()).accessToken
      )
      onChangeImageUrl(uploaded.url)
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Không thể tải hình ảnh lên Cloudinary.')
    } finally {
      setUploadingImage(false)
    }
  }

  const handlePreviewDriveAudio = async () => {
    const trimmed = audioUrl?.trim() ?? ''
    if (!trimmed) {
      setMediaError('Vui lòng dán đường dẫn âm thanh Google Drive trước khi nghe thử.')
      return
    }
    if (!isGoogleDriveLink(trimmed)) {
      setMediaError('Âm thanh chỉ hỗ trợ liên kết Google Drive (drive.google.com).')
      return
    }

    setMediaError(null)
    setLoadingAudioPreview(true)
    try {
      const streamUrl = await exerciseApi.getAudioPreviewUrl(
        trimmed,
        accessToken,
        async () => (await refreshSession()).accessToken
      )
      setAudioPreviewStreamUrl(streamUrl)
    } catch (err) {
      setAudioPreviewStreamUrl(null)
      setMediaError(err instanceof Error ? err.message : 'Không thể phát thử tệp âm thanh Drive.')
    } finally {
      setLoadingAudioPreview(false)
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11.5px] font-bold text-ink-800">
          Media đính kèm (tùy chọn)
        </span>
      </div>

      {mediaError && (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-medium text-rose-700">
          {mediaError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Cột 1: Hình ảnh (Cloudinary) */}
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-ink-800">
              <ImageIcon className="size-3.5 text-brand-600" />
              Hình ảnh
            </span>
            {imageUrl && (
              <button
                type="button"
                onClick={() => onChangeImageUrl(undefined)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
              >
                <Trash2 className="size-3" />
                Xóa ảnh
              </button>
            )}
          </div>

          <label className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-3 text-[11.5px] font-semibold text-ink-700 transition-colors hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700">
            {uploadingImage ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <Upload className="size-3.5" />
            )}
            <span>{uploadingImage ? 'Đang tải lên...' : imageUrl ? 'Đổi hình ảnh khác' : 'Tải ảnh lên'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={uploadingImage}
              className="hidden"
              onChange={(e) => void handleImageFileChange(e)}
            />
          </label>

          {imageUrl && (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-1.5">
              <img
                src={imageUrl}
                alt="Hình minh họa câu trắc nghiệm"
                className="max-h-40 w-full rounded object-contain bg-white"
              />
            </div>
          )}
        </div>

        {/* Cột 2: Âm thanh (Google Drive) */}
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-ink-800">
              <Volume2 className="size-3.5 text-blue-600" />
              Âm thanh 
            </span>
            <p className="text-[10.5px] text-ink-400">
            File Drive ở chế độ &ldquo;Bất kỳ ai có liên kết&rdquo;.
          </p>
            {audioUrl && (
              <button
                type="button"
                onClick={() => {
                  onChangeAudioUrl(undefined)
                  setAudioPreviewStreamUrl(null)
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
              >
                <Trash2 className="size-3" />
                Xóa âm thanh
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="url"
              value={audioUrl ?? ''}
              onChange={(e) => {
                setAudioPreviewStreamUrl(null)
                const val = e.target.value
                onChangeAudioUrl(val ? val : undefined)
              }}
              placeholder="https://drive.google.com/file/d/.../view"
              aria-label="Link âm thanh Google Drive"
              className="h-8 flex-1 rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 text-[11.5px] font-medium text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-600 focus:bg-white"
            />
            <button
              type="button"
              disabled={loadingAudioPreview || !audioUrl?.trim()}
              onClick={() => void handlePreviewDriveAudio()}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-ink-800 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-45 cursor-pointer"
            >
              {loadingAudioPreview ? (
                <LoaderCircle className="size-3 animate-spin" />
              ) : (
                <Volume2 className="size-3" />
              )}
              <span>Nghe thử</span>
            </button>
          </div>

          

          {audioPreviewStreamUrl && (
            <audio
              controls
              preload="metadata"
              src={audioPreviewStreamUrl}
              onError={() =>
                setMediaError(
                  'Không phát được tệp âm thanh từ Google Drive. Hãy kiểm tra quyền chia sẻ công khai của file.'
                )
              }
              className="h-9 w-full"
            />
          )}
        </div>
      </div>
    </div>
  )
}
