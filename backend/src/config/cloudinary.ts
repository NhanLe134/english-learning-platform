import { v2 as cloudinary } from 'cloudinary'
import { env } from './env.js'

const CLOUD_NAME_PATTERN = /^[a-zA-Z0-9_-]+$/

export function getCloudinary() {
  const cloudName = env.cloudinaryCloudName.trim()
  const apiKey = env.cloudinaryApiKey.trim()
  const apiSecret = env.cloudinaryApiSecret.trim()

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error(
      'Thiếu cấu hình Cloudinary (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) trong backend/.env.'
    )
  }

  if (cloudName.startsWith('cloudinary://')) {
    throw new Error(
      'CLOUDINARY_CLOUD_NAME đang chứa nguyên chuỗi CLOUDINARY_URL. Chỉ giữ phần Cloud name đứng sau dấu "@" (ví dụ dxxxxxxxx) rồi khởi động lại backend.'
    )
  }

  if (!CLOUD_NAME_PATTERN.test(cloudName)) {
    throw new Error(
      'CLOUDINARY_CLOUD_NAME trong backend/.env chứa ký tự không hợp lệ (khoảng trắng, dấu ngoặc, ký tự đặc biệt...). Vui lòng kiểm tra lại đúng giá trị Cloud name trong Cloudinary Console → Settings → API Keys rồi khởi động lại backend.'
    )
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  })

  return cloudinary
}

export async function uploadImageBufferToCloudinary(
  buffer: Buffer,
  folder = 'english-learning/exercises'
): Promise<{ url: string; public_id: string }> {
  getCloudinary()

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
      },
      (error, result) => {
        if (error || !result?.secure_url) {
          const rawMessage = error?.message ?? ''
          if (/invalid cloud_name/i.test(rawMessage)) {
            reject(
              new Error(
                'CLOUDINARY_CLOUD_NAME trong backend/.env không khớp với tài khoản Cloudinary. Vui lòng kiểm tra đúng giá trị "Cloud name" (viết thường) trong Cloudinary Dashboard, cập nhật backend/.env và khởi động lại backend.',
                { cause: error }
              )
            )
            return
          }

          reject(
            new Error(rawMessage || 'Không thể tải hình ảnh lên Cloudinary.', {
              cause: error,
            })
          )
          return
        }
        resolve({
          url: result.secure_url,
          public_id: result.public_id,
        })
      }
    )

    stream.end(buffer)
  })
}
