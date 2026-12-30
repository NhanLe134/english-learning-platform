export class WorkshopRequestError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code?: string
  ) {
    super(message)
    this.name = 'WorkshopRequestError'
  }
}

/** Business-rule exceptions raised by the workshop RPCs (RAISE EXCEPTION '<CODE>'). */
const RPC_ERRORS: Record<string, { message: string; status: number }> = {
  WORKSHOP_NOT_FOUND: { message: 'Không tìm thấy workshop.', status: 404 },
  WORKSHOP_REGISTRATION_CLOSED: { message: 'Workshop này hiện không nhận đăng ký.', status: 409 },
  WORKSHOP_ALREADY_REGISTERED: { message: 'Email này đã đăng ký workshop. Vui lòng kiểm tra hộp thư để lấy link tham gia workshop.', status: 409 },
  WORKSHOP_FULL: { message: 'Workshop đã hết chỗ.', status: 409 },
  WORKSHOP_EMAIL_REQUIRED: { message: 'Vui lòng nhập email.', status: 400 },
  WORKSHOP_NAME_REQUIRED: { message: 'Vui lòng nhập họ tên.', status: 400 },
  WORKSHOP_ALREADY_CANCELLED: { message: 'Workshop đã bị hủy trước đó.', status: 409 },
  WORKSHOP_HAS_REGISTRATIONS: {
    message: 'Workshop đã có người đăng ký nên không thể xóa. Hãy dùng chức năng Hủy workshop.',
    status: 409,
  },
  WORKSHOP_REFUND_NOT_FOUND: { message: 'Không tìm thấy yêu cầu hoàn tiền.', status: 404 },
  WORKSHOP_REFUND_ALREADY_COMPLETED: { message: 'Yêu cầu này đã được hoàn tiền.', status: 409 },
  WORKSHOP_REGISTRATION_NOT_FOUND: { message: 'Không tìm thấy đăng ký workshop.', status: 404 },
  WORKSHOP_TRANSACTION_ALREADY_USED: { message: 'Giao dịch này đã được ghi nhận cho đăng ký khác.', status: 409 },
  WORKSHOP_PAYMENT_AMOUNT_MISMATCH: { message: 'Số tiền chuyển khoản không khớp với đăng ký.', status: 422 },
}

export function mapWorkshopRpcError(message: string | undefined): WorkshopRequestError | null {
  if (!message) return null
  for (const [code, value] of Object.entries(RPC_ERRORS)) {
    if (message.includes(code)) return new WorkshopRequestError(value.message, value.status, code)
  }
  return null
}
