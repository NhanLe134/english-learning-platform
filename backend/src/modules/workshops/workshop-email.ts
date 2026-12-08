import { escapeHtml } from './workshop.helpers.js'
import type { WorkshopEmailJob, WorkshopRefundReason } from './workshop.types.js'

const TIME_ZONE = 'Asia/Ho_Chi_Minh'

export function formatWorkshopTime(startTime: string, endTime: string): string {
  const start = new Date(startTime)
  const end = new Date(endTime)
  const date = new Intl.DateTimeFormat('vi-VN', {
    timeZone: TIME_ZONE,
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(start)
  const time = new Intl.DateTimeFormat('vi-VN', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  return `${date}, ${time.format(start)} – ${time.format(end)} (giờ Việt Nam)`
}

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(amount)}đ`
}

const REFUND_REASON_TEXT: Record<WorkshopRefundReason, string> = {
  workshop_cancelled: 'Workshop bạn đăng ký đã bị hủy.',
  late_payment_unavailable:
    'Khoản chuyển khoản của bạn đến sau thời hạn giữ chỗ 15 phút và workshop không còn chỗ (hoặc đã ngừng nhận đăng ký).',
  payment_after_cancellation: 'Khoản chuyển khoản của bạn đến sau khi workshop/đăng ký đã bị hủy.',
  duplicate_payment: 'Hệ thống ghi nhận bạn đã chuyển khoản nhiều hơn một lần cho cùng một đăng ký.',
}

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="vi">
  <body style="margin:0;background:#f7f7f7;font-family:Arial,sans-serif;color:#1a1c1d">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:12px;padding:32px">
          <tr><td>
            <p style="margin:0 0 8px;color:#bc0002;font-weight:bold">YOUR ENGLISH VOICE · WORKSHOP</p>
            <h1 style="margin:0 0 20px;font-size:22px">${title}</h1>
            ${body}
            <p style="margin:28px 0 0;color:#777;font-size:13px">Your English Voice – Đưa tiếng nói của người Việt ra thế giới</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`
}

function workshopSummary(job: WorkshopEmailJob): string {
  const { workshop } = job
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0;background:#fafafa;border-radius:8px;padding:16px">
    <tr><td style="padding:4px 0"><strong>${escapeHtml(workshop.title)}</strong></td></tr>
    <tr><td style="padding:4px 0"><strong>Thời gian:</strong> ${escapeHtml(formatWorkshopTime(workshop.startTime, workshop.endTime))}</td></tr>
    <tr><td style="padding:4px 0"><strong>Diễn giả:</strong> ${escapeHtml(workshop.speakerName)}${workshop.speakerTitle ? ` – ${escapeHtml(workshop.speakerTitle)}` : ''}</td></tr>
  </table>`
}

function zoomBlock(job: WorkshopEmailJob): string {
  const { workshop } = job
  if (!workshop.zoomUrl) {
    return `<p>Link Zoom sẽ được gửi tới bạn qua email ngay khi ban tổ chức cập nhật.</p>`
  }
  const safeUrl = escapeHtml(workshop.zoomUrl)
  return `<p style="margin:24px 0;text-align:center">
      <a href="${safeUrl}" style="display:inline-block;background:#bc0002;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:bold">Vào phòng Zoom</a>
    </p>
    <p style="word-break:break-all">Link Zoom: <a href="${safeUrl}">${safeUrl}</a></p>
    ${workshop.zoomPasscode ? `<p>Mật khẩu phòng: <strong>${escapeHtml(workshop.zoomPasscode)}</strong></p>` : ''}
    <p style="color:#777;font-size:13px">Vui lòng không chia sẻ link này cho người khác.</p>`
}

export function renderWorkshopEmail(
  job: WorkshopEmailJob,
  links: { refundFormUrl: string | null }
): { subject: string; html: string } {
  const name = escapeHtml(job.registration.fullName || 'bạn')
  const title = job.workshop.title

  switch (job.kind) {
    case 'registration_confirmed':
      return {
        subject: `Xác nhận đăng ký workshop: ${title}`,
        html: layout('Đăng ký workshop thành công', `
          <p>Xin chào ${name},</p>
          <p>Bạn đã đăng ký thành công workshop${job.registration.amount > 0 ? ` (đã thanh toán ${escapeHtml(formatVnd(job.registration.amount))})` : ''}.</p>
          ${workshopSummary(job)}
          ${zoomBlock(job)}`),
      }
    case 'workshop_updated':
      return {
        subject: `Cập nhật thông tin workshop: ${title}`,
        html: layout('Thông tin workshop đã được cập nhật', `
          <p>Xin chào ${name},</p>
          <p>Ban tổ chức vừa cập nhật link Zoom hoặc lịch của workshop bạn đã đăng ký. Vui lòng dùng thông tin mới dưới đây; link cũ (nếu có) có thể không còn hiệu lực.</p>
          ${workshopSummary(job)}
          ${zoomBlock(job)}`),
      }
    case 'workshop_cancelled':
      return {
        subject: `Workshop đã bị hủy: ${title}`,
        html: layout('Workshop đã bị hủy', `
          <p>Xin chào ${name},</p>
          <p>Rất tiếc, workshop bạn đăng ký đã bị hủy.</p>
          ${workshopSummary(job)}
          ${job.workshop.cancellationReason ? `<p>Lý do: ${escapeHtml(job.workshop.cancellationReason)}</p>` : ''}
          <p>Chúng tôi xin lỗi vì sự bất tiện này.</p>`),
      }
    case 'refund_info_request': {
      const refund = job.refund
      const reason = refund ? REFUND_REASON_TEXT[refund.reason] : ''
      return {
        subject: `Hoàn tiền workshop: ${title}`,
        html: layout('Cung cấp thông tin để nhận hoàn tiền', `
          <p>Xin chào ${name},</p>
          <p>${escapeHtml(reason)}</p>
          ${job.workshop.status === 'cancelled' && job.workshop.cancellationReason ? `<p>Lý do hủy: ${escapeHtml(job.workshop.cancellationReason)}</p>` : ''}
          ${workshopSummary(job)}
          <p>Số tiền sẽ được hoàn: <strong>${escapeHtml(formatVnd(refund?.amount ?? job.registration.amount))}</strong></p>
          <p>Vui lòng bấm nút bên dưới và nhập tài khoản ngân hàng để chúng tôi chuyển khoản hoàn tiền cho bạn.</p>
          ${links.refundFormUrl ? `<p style="margin:24px 0;text-align:center">
            <a href="${escapeHtml(links.refundFormUrl)}" style="display:inline-block;background:#bc0002;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:bold">Nhập thông tin nhận hoàn tiền</a>
          </p>` : ''}
          <p style="color:#777;font-size:13px">Link này dành riêng cho bạn, vui lòng không chia sẻ.</p>`),
      }
    }
    case 'refund_completed': {
      const refund = job.refund
      return {
        subject: `Đã hoàn tiền workshop: ${title}`,
        html: layout('Đã hoàn tiền', `
          <p>Xin chào ${name},</p>
          <p>Chúng tôi đã chuyển khoản hoàn lại <strong>${escapeHtml(formatVnd(refund?.amount ?? job.registration.amount))}</strong> cho bạn.</p>
          ${refund?.bankName && refund.accountNumber ? `<p>Tài khoản nhận: ${escapeHtml(refund.bankName)} – ****${escapeHtml(refund.accountNumber.slice(-4))}</p>` : ''}
          ${refund?.refundReference ? `<p>Mã giao dịch: ${escapeHtml(refund.refundReference)}</p>` : ''}
          ${workshopSummary(job)}
          <p>Nếu chưa nhận được tiền sau 1–2 ngày làm việc, vui lòng phản hồi email này.</p>`),
      }
    }
  }
}
