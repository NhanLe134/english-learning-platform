/**
 * Lấy mã cấp quyền Google Drive (refresh token) + tạo thư mục gốc chứa video đã mã hoá.
 *
 * Chạy MỘT LẦN trên máy của bạn (không chạy trên Render):
 *   1. Điền GOOGLE_DRIVE_CLIENT_ID và GOOGLE_DRIVE_CLIENT_SECRET vào backend/.env
 *   2. cd backend && npm run drive:auth
 *   3. Mở link được in ra, đăng nhập ĐÚNG tài khoản Google chứa video, bấm Cho phép
 *   4. Copy 2 dòng GOOGLE_DRIVE_REFRESH_TOKEN và GOOGLE_DRIVE_VIDEO_FOLDER_ID vào backend/.env
 *      (và vào Environment trên Render)
 *
 * Quyền xin: drive.file — ứng dụng chỉ đọc/ghi được file do chính nó tạo, không đọc được
 * các file khác trong Drive của bạn.
 *
 * Đổi sang Drive khác (ví dụ của khách hàng): chạy lại script với tài khoản mới, thay 2 dòng
 * trên, khởi động lại backend rồi bấm "Mã hoá lại tất cả video" ở trang Quản lý bài giảng.
 */
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { env } from '../src/config/env.js'

const PORT = 53682
const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const ROOT_FOLDER_NAME = 'Your English Voice - Video bài giảng (đã mã hoá)'

if (!env.googleDriveClientId || !env.googleDriveClientSecret) {
  console.error('Thiếu GOOGLE_DRIVE_CLIENT_ID hoặc GOOGLE_DRIVE_CLIENT_SECRET trong backend/.env')
  process.exit(1)
}

const state = randomBytes(16).toString('hex')
const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
authUrl.search = new URLSearchParams({
  client_id: env.googleDriveClientId,
  redirect_uri: REDIRECT_URI,
  response_type: 'code',
  scope: SCOPE,
  access_type: 'offline',
  prompt: 'consent',
  state,
}).toString()

const server = createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`)
    if (url.pathname !== '/callback') {
      res.writeHead(404).end()
      return
    }
    const code = url.searchParams.get('code')
    if (url.searchParams.get('state') !== state || !code) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Yêu cầu không hợp lệ.')
      return
    }
    try {
      const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: env.googleDriveClientId,
          client_secret: env.googleDriveClientSecret,
          redirect_uri: REDIRECT_URI,
          grant_type: 'authorization_code',
        }),
      })
      const tokens = (await tokenResponse.json()) as {
        access_token?: string
        refresh_token?: string
        error?: string
      }
      if (!tokenResponse.ok || !tokens.refresh_token || !tokens.access_token) {
        throw new Error(`Google không trả về refresh token (${tokens.error ?? tokenResponse.status}).`)
      }

      const folderResponse = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokens.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: ROOT_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
      })
      const folder = (await folderResponse.json()) as { id?: string }
      if (!folderResponse.ok || !folder.id) {
        throw new Error(`Không tạo được thư mục trên Google Drive (${folderResponse.status}).`)
      }

      res
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end('<h2>Đã cấp quyền xong.</h2><p>Quay lại cửa sổ dòng lệnh để copy cấu hình.</p>')

      console.log('\nĐã cấp quyền thành công. Thêm 2 dòng sau vào backend/.env (và Environment trên Render):\n')
      console.log(`GOOGLE_DRIVE_REFRESH_TOKEN=${tokens.refresh_token}`)
      console.log(`GOOGLE_DRIVE_VIDEO_FOLDER_ID=${folder.id}`)
      console.log(`\nThư mục "${ROOT_FOLDER_NAME}" đã được tạo trong Google Drive của bạn.`)
      console.log('KHÔNG chia sẻ refresh token cho ai và không đưa lên git.\n')
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Có lỗi, xem cửa sổ dòng lệnh.')
      console.error(error instanceof Error ? error.message : error)
    } finally {
      server.close()
    }
  })()
})

server.listen(PORT, '127.0.0.1', () => {
  console.log('\nMở link sau trong trình duyệt, đăng nhập đúng tài khoản Google chứa video, rồi bấm Cho phép:\n')
  console.log(authUrl.toString())
  console.log('\nĐang chờ Google chuyển hướng về máy này...')
})
