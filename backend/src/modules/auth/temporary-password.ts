import { randomInt } from 'node:crypto'
import { escapeEmailHtml, renderEmailShell } from '../../config/email-template.js'

const PASSWORD_LENGTH = 20
const CHARACTER_GROUPS = [
  'ABCDEFGHJKLMNPQRSTUVWXYZ',
  'abcdefghijkmnopqrstuvwxyz',
  '23456789',
  '!@#$%^&*()-_=+[]{}?',
]
const ALL_CHARACTERS = CHARACTER_GROUPS.join('')

export function generateTemporaryPassword(): string {
  const characters = CHARACTER_GROUPS.map((group) => group[randomInt(group.length)])
    .filter((character): character is string => character !== undefined)

  while (characters.length < PASSWORD_LENGTH) {
    const character = ALL_CHARACTERS[randomInt(ALL_CHARACTERS.length)]
    if (character) characters.push(character)
  }

  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1)
    const current = characters[index]
    const swap = characters[swapIndex]
    if (current !== undefined && swap !== undefined) {
      characters[index] = swap
      characters[swapIndex] = current
    }
  }

  return characters.join('')
}

export function renderTemporaryPasswordEmail(password: string, loginUrl: string): {
  subject: string
  html: string
  text: string
} {
  const safePassword = escapeEmailHtml(password)

  return {
    subject: '[Your English Voice] Yêu cầu cấp lại mật khẩu cho tài khoản của bạn',
    html: renderEmailShell({
      subtitle: 'Đưa tiếng nói của người Việt ra thế giới',
      badge: 'CẤP LẠI MẬT KHẨU',
      footerNote: 'Đây là email tự động, vui lòng không phản hồi lại email này.',
      content: `<h1 style="margin:0 0 14px;font-size:22px;line-height:1.35">Đặt lại mật khẩu tài khoản</h1><p style="margin:0 0 12px;color:#3d4046;font-size:15px;line-height:1.65">Chào bạn,</p><p style="margin:0;color:#3d4046;font-size:15px;line-height:1.65">Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản <strong>Your English Voice</strong> liên kết với email này.</p><div style="margin:22px 0 14px;padding:22px 16px;text-align:center;background:#fef1f2;border:1px solid #fbb5bc;border-radius:12px"><div style="margin-bottom:10px;color:#c8102e;font-size:11px;font-weight:700;letter-spacing:.8px">MẬT KHẨU TẠM THỜI</div><div style="display:inline-block;max-width:100%;padding:14px 18px;background:#fff;border:1px solid #fbb5bc;border-radius:10px;color:#c8102e;font-family:'Courier New',Courier,monospace;font-size:21px;font-weight:700;letter-spacing:1px;overflow-wrap:anywhere">${safePassword}</div></div><p style="margin:0 0 20px;color:#3d4046;font-size:15px;line-height:1.65">Vui lòng sử dụng mật khẩu này để đăng nhập. Để đảm bảo bảo mật, chúng tôi khuyến khích bạn <strong>đổi lại mật khẩu ngay sau khi đăng nhập thành công</strong>.</p><div style="padding:14px 16px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;color:#3d4046;font-size:13px;line-height:1.55"><strong>Lưu ý bảo mật:</strong> Nếu bạn không yêu cầu thay đổi mật khẩu, vui lòng bỏ qua email này hoặc liên hệ ngay với bộ phận hỗ trợ của chúng tôi để được trợ giúp.</div>`,
    }),
    text: `Chào bạn,

Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản Your English Voice liên kết với email này.

MẬT KHẨU TẠM THỜI:
${password}
Vui lòng sử dụng mật khẩu này để đăng nhập vào hệ thống tại: ${loginUrl}
Để đảm bảo bảo mật, chúng tôi khuyến khích bạn đổi lại mật khẩu ngay sau khi đăng nhập thành công.

Nếu bạn không yêu cầu thay đổi mật khẩu, vui lòng bỏ qua email này.
`,
  }
}
