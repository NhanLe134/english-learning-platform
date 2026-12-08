import { getCloudinary } from '../../config/cloudinary.js'
import { UploadRequestError } from './uploads.errors.js'
import type { UploadedAudioResult, UploadedImageResult } from './uploads.types.js'

export const MAX_IMAGE_FILE_BYTES = 7 * 1024 * 1024 // 7MB
export const MAX_AUDIO_FILE_BYTES = 10 * 1024 * 1024 // 10MB
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])

const SAFE_FOLDER_PATTERN = /^[a-z0-9_-]{1,40}$/i

export interface UploadableFile {
  buffer: Buffer
  mimetype: string
  size: number
  originalname?: string
}

export class UploadsService {
  normalizeFolder(rawFolder: unknown): string {
    if (typeof rawFolder !== 'string') return 'general'
    const trimmed = rawFolder.trim().toLowerCase()
    if (!trimmed || !SAFE_FOLDER_PATTERN.test(trimmed)) return 'general'
    return trimmed
  }

  validateImageFile(file: UploadableFile | undefined): asserts file is UploadableFile {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new UploadRequestError('Vui lòng chọn tệp hình ảnh để tải lên.', 400)
    }
    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype.toLowerCase())) {
      throw new UploadRequestError(
        'Định dạng ảnh không hợp lệ. Chỉ hỗ trợ JPG, PNG, WebP hoặc GIF.',
        400
      )
    }
    if (file.size > MAX_IMAGE_FILE_BYTES || file.buffer.length > MAX_IMAGE_FILE_BYTES) {
      throw new UploadRequestError('Dung lượng ảnh tối đa là 7MB.', 413)
    }
  }

  async uploadImage(
    file: UploadableFile | undefined,
    rawFolder?: unknown,
    cloudinaryFactory: typeof getCloudinary = getCloudinary
  ): Promise<UploadedImageResult> {
    this.validateImageFile(file)
    const folder = this.normalizeFolder(rawFolder)

    let cloudinaryClient: ReturnType<typeof getCloudinary>
    try {
      cloudinaryClient = cloudinaryFactory()
    } catch {
      throw new UploadRequestError('Dịch vụ lưu trữ ảnh (Cloudinary) chưa được cấu hình.', 503)
    }

    return new Promise<UploadedImageResult>((resolve, reject) => {
      const uploadStream = cloudinaryClient.uploader.upload_stream(
        {
          folder: `english-learning-platform/${folder}`,
          resource_type: 'image',
        },
        (error, result) => {
          if (error || !result?.secure_url) {
            const detail = error?.message || 'Cloudinary không trả về đường dẫn ảnh.'
            console.error('[Uploads] Cloudinary upload failed:', detail)
            reject(
              new UploadRequestError('Không thể tải ảnh lên Cloudinary. Vui lòng thử lại.', 502)
            )
            return
          }

          resolve({
            url: result.secure_url,
            public_id: result.public_id,
            width: result.width,
            height: result.height,
            format: result.format,
            bytes: result.bytes,
          })
        }
      )

      uploadStream.end(file.buffer)
    })
  }

  async uploadMultipleImages(
    files: UploadableFile[] | undefined,
    rawFolder?: unknown,
    cloudinaryFactory: typeof getCloudinary = getCloudinary
  ): Promise<UploadedImageResult[]> {
    if (!Array.isArray(files) || files.length === 0) {
      throw new UploadRequestError('Vui lòng chọn ít nhất một tệp hình ảnh.', 400)
    }
    for (const file of files) {
      this.validateImageFile(file)
    }
    return Promise.all(files.map((file) => this.uploadImage(file, rawFolder, cloudinaryFactory)))
  }

  validateAudioFile(file: UploadableFile | undefined): asserts file is UploadableFile {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new UploadRequestError('Vui lòng chọn tệp âm thanh để tải lên.', 400)
    }
    if (!file.mimetype.toLowerCase().startsWith('audio/')) {
      throw new UploadRequestError('Định dạng tệp không hợp lệ. Vui lòng chọn tệp âm thanh.', 400)
    }
    if (file.size > MAX_AUDIO_FILE_BYTES || file.buffer.length > MAX_AUDIO_FILE_BYTES) {
      throw new UploadRequestError('Dung lượng tệp âm thanh tối đa là 10MB.', 413)
    }
  }

  async uploadAudio(
    file: UploadableFile | undefined,
    rawFolder?: unknown,
    cloudinaryFactory: typeof getCloudinary = getCloudinary
  ): Promise<UploadedAudioResult> {
    this.validateAudioFile(file)
    const folder = this.normalizeFolder(rawFolder)

    let cloudinaryClient: ReturnType<typeof getCloudinary>
    try {
      cloudinaryClient = cloudinaryFactory()
    } catch {
      throw new UploadRequestError('Dịch vụ lưu trữ media (Cloudinary) chưa được cấu hình.', 503)
    }

    return new Promise<UploadedAudioResult>((resolve, reject) => {
      const uploadStream = cloudinaryClient.uploader.upload_stream(
        {
          folder: `english-learning-platform/${folder}`,
          resource_type: 'video',
        },
        (error, result) => {
          if (error || !result?.secure_url) {
            const detail = error?.message || 'Cloudinary không trả về đường dẫn âm thanh.'
            console.error('[Uploads] Cloudinary audio upload failed:', detail)
            reject(
              new UploadRequestError('Không thể tải âm thanh lên Cloudinary. Vui lòng thử lại.', 502)
            )
            return
          }

          resolve({
            url: result.secure_url,
            public_id: result.public_id,
            format: result.format,
            bytes: result.bytes,
            ...(typeof result.duration === 'number' ? { duration: result.duration } : {}),
          })
        }
      )

      uploadStream.end(file.buffer)
    })
  }
}

export const uploadsService = new UploadsService()
