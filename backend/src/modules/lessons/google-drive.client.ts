import { env } from '../../config/env.js'

/**
 * Client Google Drive tối giản (REST API qua fetch) dùng để lưu các đoạn video đã khóa.
 *
 * Xác thực bằng OAuth refresh token của MỘT tài khoản Google (tài khoản chứa video).
 * Scope `drive.file`: ứng dụng chỉ đọc/ghi được file và thư mục do chính nó tạo,
 * không đọc được phần còn lại trong Drive của tài khoản đó.
 *
 * Đổi sang Drive khác: thay GOOGLE_DRIVE_* trong .env rồi chạy "Xử lý lại tất cả".
 */

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const FILES_URL = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
const REQUEST_TIMEOUT_MS = 60_000

export class GoogleDriveError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message)
    this.name = 'GoogleDriveError'
  }
}

export function isGoogleDriveStorageConfigured(): boolean {
  return Boolean(
    env.googleDriveClientId &&
      env.googleDriveClientSecret &&
      env.googleDriveRefreshToken &&
      env.googleDriveVideoFolderId
  )
}

export class GoogleDriveClient {
  private accessToken: string | null = null
  private accessTokenExpiresAt = 0

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt - 60_000) {
      return this.accessToken
    }
    if (!isGoogleDriveStorageConfigured()) {
      throw new GoogleDriveError('Google Drive storage is not configured.')
    }
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.googleDriveClientId,
        client_secret: env.googleDriveClientSecret,
        refresh_token: env.googleDriveRefreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const data = (await response.json().catch(() => null)) as {
      access_token?: string
      expires_in?: number
      error?: string
    } | null
    if (!response.ok || !data?.access_token) {
      // Không log refresh token / client secret — chỉ log mã lỗi Google trả về
      throw new GoogleDriveError(
        `Không lấy được quyền truy cập Google Drive (${data?.error ?? response.status}).`,
        response.status
      )
    }
    this.accessToken = data.access_token
    this.accessTokenExpiresAt = Date.now() + (data.expires_in ?? 3600) * 1000
    return this.accessToken
  }

  private async authorizedFetch(url: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.getAccessToken()
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    return fetch(url, { ...init, headers })
  }

  /** Tạo thư mục con trong thư mục cha (do ứng dụng tạo) — trả về ID thư mục */
  async createFolder(name: string, parentId: string): Promise<string> {
    const response = await this.authorizedFetch(`${FILES_URL}?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const data = (await response.json().catch(() => null)) as { id?: string } | null
    if (!response.ok || !data?.id) {
      throw new GoogleDriveError(`Không tạo được thư mục trên Google Drive (${response.status}).`, response.status)
    }
    return data.id
  }

  /** Tải một file nhỏ (một đoạn video đã khóa) lên thư mục — trả về ID file */
  async uploadFile(name: string, parentId: string, content: Buffer, mimeType: string): Promise<string> {
    const boundary = `yev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    const metadata = JSON.stringify({ name, parents: [parentId], mimeType })
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
          `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
        'utf8'
      ),
      content,
      Buffer.from(`\r\n--${boundary}--`, 'utf8'),
    ])

    let lastError: GoogleDriveError | null = null
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const response = await this.authorizedFetch(UPLOAD_URL, {
          method: 'POST',
          headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
          body,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        })
        const data = (await response.json().catch(() => null)) as { id?: string } | null
        if (response.ok && data?.id) return data.id
        lastError = new GoogleDriveError(
          `Không tải được đoạn video lên Google Drive (${response.status}).`,
          response.status
        )
        // Lỗi quyền / cấu hình: thử lại cũng vô ích
        if (response.status === 401 || response.status === 403 || response.status === 404) break
      } catch (error) {
        lastError = new GoogleDriveError(
          error instanceof Error ? error.message : 'Lỗi mạng khi tải đoạn video lên Google Drive.'
        )
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
    }
    throw lastError ?? new GoogleDriveError('Không tải được đoạn video lên Google Drive.')
  }

  /** Mở luồng tải nội dung một file (dùng để chuyển tiếp đoạn video cho học viên) */
  async download(fileId: string, signal?: AbortSignal): Promise<Response> {
    return this.authorizedFetch(`${FILES_URL}/${encodeURIComponent(fileId)}?alt=media`, {
      method: 'GET',
      signal,
    })
  }

  /** Xóa file/thư mục (xóa thư mục sẽ xóa luôn các file bên trong). Bỏ qua nếu đã không còn. */
  async deleteFile(fileId: string): Promise<void> {
    const response = await this.authorizedFetch(`${FILES_URL}/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!response.ok && response.status !== 404) {
      throw new GoogleDriveError(`Không xóa được file trên Google Drive (${response.status}).`, response.status)
    }
  }
}

export const googleDriveClient = new GoogleDriveClient()
