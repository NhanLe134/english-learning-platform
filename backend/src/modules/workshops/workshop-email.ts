import { renderEmailShell } from '../../config/email-template.js'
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

/** Thông tin liên hệ ban tổ chức (dùng cho hướng dẫn hoàn tiền thủ công) */
export const WORKSHOP_ADMIN_CONTACT = {
  hotline: '0397 714 129',
  email: 'trangnn.ulis@gmail.com',
} as const

/** Khối hướng dẫn liên hệ ban tổ chức + gửi minh chứng thanh toán để được hoàn tiền */
function refundContactBlock(intro: string): string {
  const { hotline, email } = WORKSHOP_ADMIN_CONTACT
  const tel = hotline.replace(/\s+/g, '')
  return `<div style="margin:20px 0;padding:16px 18px;border-radius:10px;background:#fff7ed;border:1px solid #fed7aa">
    <p style="margin:0 0 8px;font-weight:bold;color:#9a3412">Hướng dẫn hoàn tiền</p>
    <p style="margin:0 0 8px">${intro}</p>
    <p style="margin:0 0 8px">Vui lòng liên hệ ban tổ chức và <strong>gửi kèm minh chứng thanh toán</strong> (ảnh chụp/biên lai chuyển khoản). Sau khi đối chiếu, chúng tôi sẽ thực hiện hoàn tiền và báo lại cho bạn.</p>
    <p style="margin:0">Hotline: <a href="tel:${escapeHtml(tel)}" style="color:#c8102e;font-weight:bold;text-decoration:none">${escapeHtml(hotline)}</a><br>
    Email: <a href="mailto:${escapeHtml(email)}" style="color:#c8102e;font-weight:bold;text-decoration:none">${escapeHtml(email)}</a></p>
  </div>`
}

function layout(title: string, body: string): string {
  return renderEmailShell({
    subtitle: 'Đưa tiếng nói của người Việt ra thế giới',
    badge: 'WORKSHOP',
    badgeTone: 'success',
    content: `<h1 style="margin:0 0 18px;font-size:21px;line-height:1.35;color:#17181c">${title}</h1>${body}`,
    footerNote: 'Email được gửi tự động từ hệ thống Workshop.',
  })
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
    return `<p>Link tham gia workshop sẽ được gửi tới bạn qua email ngay khi ban tổ chức cập nhật.</p>`
  }
  const safeUrl = escapeHtml(workshop.zoomUrl)
  return `<p style="margin:24px 0;text-align:center">
      <a href="${safeUrl}" style="display:inline-block;background:#bc0002;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:bold">Tham gia workshop</a>
    </p>
    <p style="word-break:break-all">Link tham gia: <a href="${safeUrl}">${safeUrl}</a></p>
    ${workshop.zoomPasscode ? `<p>Mật khẩu phòng: <strong>${escapeHtml(workshop.zoomPasscode)}</strong></p>` : ''}
    <p style="color:#777;font-size:13px">Vui lòng không chia sẻ link này cho người khác.</p>`
}

export function renderWorkshopEmail(
  job: WorkshopEmailJob,
  // Giữ tham số để tương thích chữ ký cũ; email hoàn tiền không còn dẫn tới form nhập tài khoản
  _links: { refundFormUrl: string | null }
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
          <p>Ban tổ chức vừa cập nhật link tham gia hoặc lịch của workshop bạn đã đăng ký. Vui lòng dùng thông tin mới dưới đây; link cũ (nếu có) có thể không còn hiệu lực.</p>
          ${workshopSummary(job)}
          ${zoomBlock(job)}`),
      }
    case 'workshop_cancelled': {
      const paid = job.registration.paidAt !== null && job.registration.amount > 0
      return {
        subject: `Workshop đã bị hủy: ${title}`,
        html: layout('Workshop đã bị hủy', `
          <p>Xin chào ${name},</p>
          <p>Rất tiếc, workshop bạn đăng ký đã bị hủy.</p>
          ${workshopSummary(job)}
          ${job.workshop.cancellationReason ? `<p>Lý do: ${escapeHtml(job.workshop.cancellationReason)}</p>` : ''}
          ${refundContactBlock(
            paid
              ? `Bạn đã thanh toán <strong>${escapeHtml(formatVnd(job.registration.amount))}</strong> cho workshop này.`
              : 'Nếu bạn đã thanh toán cho workshop này:'
          )}
          <p>Chúng tôi xin lỗi vì sự bất tiện này.</p>`),
      }
    }
    case 'refund_info_request': {
      const refund = job.refund
      const reason = refund ? REFUND_REASON_TEXT[refund.reason] : ''
      return {
        subject: `Hoàn tiền workshop: ${title}`,
        html: layout('Hướng dẫn nhận hoàn tiền', `
          <p>Xin chào ${name},</p>
          <p>${escapeHtml(reason)}</p>
          ${job.workshop.status === 'cancelled' && job.workshop.cancellationReason ? `<p>Lý do hủy: ${escapeHtml(job.workshop.cancellationReason)}</p>` : ''}
          ${workshopSummary(job)}
          ${refundContactBlock(
            `Chúng tôi đã nhận được khoản thanh toán <strong>${escapeHtml(formatVnd(refund?.amount ?? job.registration.amount))}</strong> của bạn.`
          )}`),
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
