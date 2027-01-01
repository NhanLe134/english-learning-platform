const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:5000/api'
).replace(/\/+$/, '')

export type EbookStatus = 'draft' | 'published' | 'hidden'

export interface PublicEbookItem {
  id: string
  title: string
  description: string | null
  cover_url: string | null
  price: number
  status: EbookStatus
  created_at: string
  updated_at: string
}

export interface EbookRecord extends PublicEbookItem {
  file_url: string | null
}

export interface OwnedEbookItem extends EbookRecord {
  order_id: string
  purchased_at: string
  reader_url?: string | null
}

export interface AdminEbookOrderDetail {
  id: string
  student_id: string | null
  ebook_id: string
  amount: number
  status: 'pending' | 'paid' | 'cancelled' | 'refunded'
  created_at: string
  /** Purchase (payment confirmation) time, ISO 8601. */
  paid_at: string | null
  student_name: string
  student_email: string
  ebook_title: string
}

export interface ClaimEbookResult {
  order: {
    id: string
    status: string
    amount: number
  } | null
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

interface ApiResponse<T> {
  success: boolean
  message?: string
  data?: T
}

async function authFetch<T>(
  path: string,
  init: RequestInit,
  accessToken: string | null,
  refreshAccessToken: () => Promise<string>
): Promise<ApiResponse<T>> {
  if (!accessToken) {
    throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
  }
  const send = (token: string) => {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    return fetch(`${API_BASE_URL}/ebooks${path}`, {
      ...init,
      headers,
      credentials: 'include',
    })
  }
  let res = await send(accessToken)
  if (res.status === 401) {
    res = await send(await refreshAccessToken())
  }
  const json = (await res.json()) as ApiResponse<T>
  if (!res.ok || !json.success) {
    throw new Error(json.message || `Yêu cầu thất bại (HTTP ${res.status}).`)
  }
  return json
}

export class ReaderSessionExpiredError extends Error {}

// The signed token identifies the book. Open it on this frontend, even on a different dev port.
export function ebookReaderPath(readerUrl: string): string {
  const token = new URL(readerUrl, window.location.origin).searchParams.get('token')
  return token ? `/ebooks/read?token=${encodeURIComponent(token)}` : '/ebooks/read'
}

export const ebookApi = {
  async listPublic(): Promise<PublicEbookItem[]> {
    const res = await fetch(`${API_BASE_URL}/ebooks`)
    const json = (await res.json()) as ApiResponse<PublicEbookItem[]>
    if (!res.ok || !json.success) {
      throw new Error(json.message || 'Không thể tải danh sách Ebook.')
    }
    return Array.isArray(json.data) ? json.data : []
  },

  async getMyContact(
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<{ full_name: string; email: string; phone: string }> {
    const json = await authFetch<{ full_name: string; email: string; phone: string }>(
      '/my-contact',
      { method: 'GET', cache: 'no-store' },
      accessToken,
      refreshAccessToken
    )
    return json.data ?? { full_name: '', email: '', phone: '' }
  },

  async listMy(
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<OwnedEbookItem[]> {
    const json = await authFetch<OwnedEbookItem[]>(
      '/my',
      { method: 'GET' },
      accessToken,
      refreshAccessToken
    )
    return Array.isArray(json.data) ? json.data : []
  },

  async requestVerification(
    ebookId: string,
    payload: { full_name: string; email: string; phone: string }
  ): Promise<{ challenge_id: string; masked_email: string; expires_in_seconds: number }> {
    const res = await fetch(
      `${API_BASE_URL}/ebooks/${encodeURIComponent(ebookId)}/request-verification`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    )
    const json = (await res.json()) as ApiResponse<{
      challenge_id: string
      masked_email: string
      expires_in_seconds: number
    }>
    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.message || `Không thể gửi mã xác thực (HTTP ${res.status}).`)
    }
    return json.data
  },

  async verifyEmail(
    ebookId: string,
    payload: { challenge_id: string; email: string; code: string }
  ): Promise<{ verification_token: string }> {
    const res = await fetch(`${API_BASE_URL}/ebooks/${encodeURIComponent(ebookId)}/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const json = (await res.json()) as ApiResponse<{ verification_token: string }>
    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.message || `Mã xác thực không hợp lệ (HTTP ${res.status}).`)
    }
    return json.data
  },

  async claimOrOrder(
    ebookId: string,
    payload: { full_name: string; email: string; phone: string; verification_token?: string },
    accessToken?: string | null,
    refreshAccessToken?: () => Promise<string>
  ): Promise<ClaimEbookResult> {
    if (accessToken && refreshAccessToken) {
      const json = await authFetch<ClaimEbookResult>(
        `/${encodeURIComponent(ebookId)}/claim`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        accessToken,
        refreshAccessToken
      )
      if (!json.data) throw new Error('Không thể xử lý yêu cầu nhận Ebook.')
      return json.data
    }

    const res = await fetch(`${API_BASE_URL}/ebooks/${encodeURIComponent(ebookId)}/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const json = (await res.json()) as ApiResponse<ClaimEbookResult>
    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.message || `Yêu cầu thất bại (HTTP ${res.status}).`)
    }
    return json.data
  },

  async listAdmin(
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<EbookRecord[]> {
    const json = await authFetch<EbookRecord[]>(
      '/admin',
      { method: 'GET' },
      accessToken,
      refreshAccessToken
    )
    return Array.isArray(json.data) ? json.data : []
  },

  async createAdmin(
    payload: {
      title: string
      description: string | null
      cover_url: string | null
      file_url: string | null
      price: number
      status: EbookStatus
    },
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<EbookRecord> {
    const json = await authFetch<EbookRecord>(
      '/admin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      accessToken,
      refreshAccessToken
    )
    if (!json.data) throw new Error('Không thể tạo Ebook.')
    return json.data
  },

  async updateAdmin(
    id: string,
    payload: {
      title: string
      description: string | null
      cover_url: string | null
      file_url: string | null
      price: number
      status: EbookStatus
    },
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<EbookRecord> {
    const json = await authFetch<EbookRecord>(
      `/admin/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      accessToken,
      refreshAccessToken
    )
    if (!json.data) throw new Error('Không thể cập nhật Ebook.')
    return json.data
  },

  async deleteAdmin(
    id: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<void> {
    await authFetch(
      `/admin/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      accessToken,
      refreshAccessToken
    )
  },

  async listAdminOrders(
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<AdminEbookOrderDetail[]> {
    const json = await authFetch<AdminEbookOrderDetail[]>(
      '/admin/orders',
      { method: 'GET' },
      accessToken,
      refreshAccessToken
    )
    return Array.isArray(json.data) ? json.data : []
  },

  async confirmOrderAdmin(
    orderId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<{ email_sent: boolean }> {
    const json = await authFetch<{ email_sent: boolean }>(
      `/admin/orders/${encodeURIComponent(orderId)}/confirm`,
      { method: 'POST' },
      accessToken,
      refreshAccessToken
    )
    return json.data ?? { email_sent: false }
  },

  async uploadEbookPdf(
    file: File,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<{ file_url: string; storage_path: string; bytes: number }> {
    const formData = new FormData()
    formData.append('file', file)
    const json = await authFetch<{ file_url: string; storage_path: string; bytes: number }>(
      '/admin/upload-file',
      { method: 'POST', body: formData },
      accessToken,
      refreshAccessToken
    )
    if (!json.data?.file_url) {
      throw new Error('Không tải được tệp PDF lên Supabase Storage.')
    }
    return json.data
  },

  async getOrderStatus(
    orderId: string,
    token: string
  ): Promise<{
    order_id: string
    status: string
    is_processing?: boolean
    amount: number
    reader_url: string | null
  }> {
    const res = await fetch(
      `${API_BASE_URL}/ebooks/orders/${encodeURIComponent(orderId)}/status?token=${encodeURIComponent(token)}`,
      { cache: 'no-store' }
    )
    const json = (await res.json()) as ApiResponse<{
      order_id: string
      status: string
      is_processing?: boolean
      amount: number
      reader_url: string | null
    }>
    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.message || 'Không thể kiểm tra trạng thái đơn ebook.')
    }
    return json.data
  },

  async getReaderMeta(
    token: string
  ): Promise<{ title: string; viewer_email: string; google_client_id: string }> {
    const res = await fetch(`${API_BASE_URL}/ebooks/read-meta?token=${encodeURIComponent(token)}`, {
      cache: 'no-store',
    })
    const json = (await res.json()) as ApiResponse<{
      title: string
      viewer_email: string
      google_client_id: string
    }>
    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.message || 'Liên kết đọc ebook không hợp lệ.')
    }
    return json.data
  },

  async verifyReaderGoogle(
    token: string,
    credential: string
  ): Promise<{ reader_session_token: string }> {
    const res = await fetch(`${API_BASE_URL}/ebooks/read-verify-google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, credential }),
    })
    const json = (await res.json()) as ApiResponse<{ reader_session_token: string }>
    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.message || 'Tài khoản Google không khớp với email mua Ebook.')
    }
    return json.data
  },

  async fetchReaderPdfBuffer(token: string, sessionToken: string): Promise<ArrayBuffer> {
    const res = await fetch(
      `${API_BASE_URL}/ebooks/read-stream?token=${encodeURIComponent(token)}&session=${encodeURIComponent(sessionToken)}`,
      { cache: 'no-store' }
    )
    if (!res.ok) {
      let msg = 'Không thể tải nội dung ebook.'
      try {
        const errJson = (await res.json()) as { message?: string }
        if (errJson.message) msg = errJson.message
      } catch {
        // Ignore non-JSON error body
      }
      if (res.status === 401) throw new ReaderSessionExpiredError(msg)
      throw new Error(msg)
    }
    return res.arrayBuffer()
  },

  getReaderStreamUrl(token: string): string {
    return `${API_BASE_URL}/ebooks/read-stream?token=${encodeURIComponent(token)}#toolbar=0&navpanes=0`
  },
}
