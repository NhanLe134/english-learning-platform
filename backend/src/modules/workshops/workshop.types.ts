export type WorkshopStatus = 'scheduled' | 'ongoing' | 'completed' | 'cancelled'

export type WorkshopRegistrationStatus =
  | 'pending_payment'
  | 'expired'
  | 'confirmed'
  | 'cancelled'
  | 'refund_pending'
  | 'refunded'
  | 'attended'

export type WorkshopRefundReason =
  | 'workshop_cancelled'
  | 'late_payment_unavailable'
  | 'payment_after_cancellation'
  | 'duplicate_payment'

export type WorkshopRefundStatus = 'awaiting_info' | 'ready' | 'refunded'

export type WorkshopEmailKind =
  | 'registration_confirmed'
  | 'workshop_updated'
  | 'workshop_cancelled'
  | 'refund_info_request'
  | 'refund_completed'

/** Raw workshops row (zoom fields included — never send to public clients). */
export interface WorkshopRecord {
  id: string
  title: string
  description: string | null
  category: string | null
  thumbnailUrl: string | null
  speakerName: string
  speakerTitle: string | null
  startTime: string
  endTime: string
  price: number
  maxParticipants: number | null
  zoomUrl: string | null
  zoomPasscode: string | null
  status: WorkshopStatus
  registrationOpen: boolean
  cancelledAt: string | null
  cancellationReason: string | null
  createdAt: string
  updatedAt: string
}

/** Public projection — no Zoom link. */
export interface WorkshopListItem {
  id: string
  title: string
  description: string | null
  category: string | null
  thumbnailUrl: string | null
  speakerName: string
  speakerTitle: string | null
  startTime: string
  endTime: string
  price: number
  maxParticipants: number | null
  seatsTaken: number
  seatsLeft: number | null
  status: WorkshopStatus
  registrationOpen: boolean
  /** Combined result: open flag, status, start time and capacity. */
  canRegister: boolean
  createdAt: string
}

export interface AdminWorkshopItem extends WorkshopRecord {
  seatsTaken: number
  confirmedCount: number
  pendingPaymentCount: number
  refundPendingCount: number
}

export interface WorkshopInput {
  title: string
  description: string | null
  category: string | null
  thumbnailUrl: string | null
  speakerName: string
  speakerTitle: string | null
  startTime: string
  endTime: string
  price: number
  maxParticipants: number | null
  zoomUrl: string | null
  zoomPasscode: string | null
  registrationOpen: boolean
}

export interface WorkshopRegistrationRecord {
  id: string
  workshopId: string
  studentId: string | null
  fullName: string
  email: string
  phoneNumber: string | null
  amount: number
  currency: string
  status: WorkshopRegistrationStatus
  transferContent: string | null
  expiresAt: string | null
  paidAt: string | null
  providerTransactionId: string | null
  confirmedAt: string | null
  cancelledAt: string | null
  registeredAt: string
}

export interface WorkshopRefundRecord {
  id: string
  registrationId: string
  workshopId: string
  workshopTitle: string | null
  fullName: string
  email: string
  amount: number
  currency: string
  reason: WorkshopRefundReason
  providerTransactionId: string | null
  status: WorkshopRefundStatus
  bankCode: string | null
  bankName: string | null
  accountNumber: string | null
  accountName: string | null
  infoSubmittedAt: string | null
  refundedAt: string | null
  refundReference: string | null
  adminNote: string | null
  createdAt: string
}

export interface BankTransferInformation {
  bankName: string
  accountNumber: string
  accountName: string
  qrCodeUrl: string
  amount: number
  transferContent: string
  expiresAt: string
}

export interface WorkshopRegistrationResult {
  registrationId: string
  status: WorkshopRegistrationStatus
  amount: number
  /** HMAC token that lets the browser poll this registration's status. */
  statusToken: string
  payment: BankTransferInformation | null
  workshop: Pick<WorkshopListItem, 'id' | 'title' | 'startTime' | 'endTime' | 'price'>
}

export interface WorkshopRegistrationStatusView {
  registrationId: string
  status: WorkshopRegistrationStatus
  amount: number
  expiresAt: string | null
  paidAt: string | null
  workshopTitle: string
  payment: BankTransferInformation | null
}

export interface MyWorkshopRegistration {
  registrationId: string
  status: WorkshopRegistrationStatus
  amount: number
  registeredAt: string
  expiresAt: string | null
  statusToken: string
  workshop: WorkshopListItem
}

export interface WorkshopEmailJob {
  id: string
  kind: WorkshopEmailKind
  attemptCount: number
  registration: WorkshopRegistrationRecord
  workshop: WorkshopRecord
  refund: WorkshopRefundRecord | null
}

export interface ConfirmWorkshopPaymentResult {
  outcome: 'confirmed' | 'refund' | 'duplicate_event'
  reason: WorkshopRefundReason | null
  refundId: string | null
  registration: WorkshopRegistrationRecord
}

export interface RefundBank {
  code: string
  bin: string
  name: string
}
