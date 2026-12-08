const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:5000/api'
).replace(/\/+$/, '')

export const MAX_IMAGE_UPLOAD_BYTES = 7 * 1024 * 1024 // 7MB
export const MAX_AUDIO_UPLOAD_BYTES = 10 * 1024 * 1024 // 10MB
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])

export interface UploadedImageResult {
  url: string
  public_id: string
  width: number
  height: number
  format: string
  bytes: number
}

export interface UploadedAudioResult {
  url: string
  public_id: string
  format: string
  bytes: number
  duration?: number
}

interface UploadApiResponse<T> {
  success: boolean
  message?: string
  data?: T
}

export function validateImageBeforeUpload(file: File): void {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Định dạng ảnh không hợp lệ. Chỉ hỗ trợ JPG, PNG, WebP hoặc GIF.')
  }
  if (file.size === 0) {
    throw new Error('Tệp hình ảnh trống.')
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error('Dung lượng ảnh tối đa là 7MB.')
  }
}

export async function uploadImageFile(
  file: File,
  accessToken: string | null,
  refreshAccessToken: () => Promise<string>,
  folder = 'general'
): Promise<UploadedImageResult> {
  validateImageBeforeUpload(file)

  if (!accessToken) {
    throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
  }

  const send = (token: string) => {
    const formData = new FormData()
    formData.append('folder', folder)
    formData.append('file', file)

    return fetch(`${API_BASE_URL}/uploads/image`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
      credentials: 'include',
    })
  }

  let response = await send(accessToken)
  if (response.status === 401) {
    response = await send(await refreshAccessToken())
  }

  let result: UploadApiResponse<UploadedImageResult>
  try {
    result = (await response.json()) as UploadApiResponse<UploadedImageResult>
  } catch {
    throw new Error('Máy chủ trả về phản hồi tải ảnh không hợp lệ.')
  }

  if (!response.ok || !result.success || !result.data?.url) {
    throw new Error(result.message || `Tải ảnh lên thất bại (HTTP ${response.status}).`)
  }

  return result.data
}

export function validateAudioBeforeUpload(file: File): void {
  if (!file.type.toLowerCase().startsWith('audio/')) {
    throw new Error('Định dạng tệp không hợp lệ. Vui lòng chọn tệp âm thanh.')
  }
  if (file.size === 0) {
    throw new Error('Tệp âm thanh trống.')
  }
  if (file.size > MAX_AUDIO_UPLOAD_BYTES) {
    throw new Error('Dung lượng tệp âm thanh tối đa là 10MB.')
  }
}

export async function uploadAudioFile(
  file: File,
  accessToken: string | null,
  refreshAccessToken: () => Promise<string>,
  folder = 'general'
): Promise<UploadedAudioResult> {
  validateAudioBeforeUpload(file)

  if (!accessToken) {
    throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
  }

  const send = (token: string) => {
    const formData = new FormData()
    formData.append('folder', folder)
    formData.append('file', file)

    return fetch(`${API_BASE_URL}/uploads/audio`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
      credentials: 'include',
    })
  }

  let response = await send(accessToken)
  if (response.status === 401) {
    response = await send(await refreshAccessToken())
  }

  let result: UploadApiResponse<UploadedAudioResult>
  try {
    result = (await response.json()) as UploadApiResponse<UploadedAudioResult>
  } catch {
    throw new Error('Máy chủ trả về phản hồi tải âm thanh không hợp lệ.')
  }

  if (!response.ok || !result.success || !result.data?.url) {
    throw new Error(result.message || `Tải âm thanh lên thất bại (HTTP ${response.status}).`)
  }

  return result.data
}
