export type EbookStatus = 'draft' | 'published' | 'hidden'
export type EbookOrderStatus = 'pending' | 'paid' | 'cancelled' | 'refunded'

export interface EbookRecord {
  id: string
  title: string
  description: string | null
  cover_url: string | null
  file_url: string | null
  price: number
  status: EbookStatus
  created_at: string
  updated_at: string
}

export type PublicEbookItem = Omit<EbookRecord, 'file_url'>

export interface OwnedEbookItem extends EbookRecord {
  order_id: string
  purchased_at: string
  reader_url?: string | null
}

export interface EbookInput {
  title: string
  description?: string | null
  cover_url?: string | null
  file_url?: string | null
  price: number
  status: EbookStatus
}

export interface EbookOrderRow {
  id: string
  student_id: string | null
  ebook_id: string
  amount: number
  status: EbookOrderStatus
  buyer_email?: string | null
  buyer_name?: string | null
  created_at: string
}

export interface AdminEbookOrderDetail extends EbookOrderRow {
  /** Purchase (payment confirmation) time, ISO 8601. */
  paid_at: string | null
  student_name: string
  student_email: string
  ebook_title: string
}

export interface ClaimEbookInput {
  full_name: string
  email: string
  phone: string
  verification_token?: string
}

export interface ClaimEbookResult {
  order: EbookOrderRow | null
  order_reference: string
  requires_payment: boolean
  file_url: string | null
  reader_url?: string | null
  status_token?: string | null
  email_sent: boolean
  notification_message: string
  bank_info?: {
    bank_code: string
    bank_name: string
    account_number: string
    account_name: string
    transfer_content: string
    qr_url: string | null
  }
}
