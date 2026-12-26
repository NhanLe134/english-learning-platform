const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:5000/api'
).replace(/\/+$/, '')

export interface NotificationItem {
  id: string
  type: string
  title: string
  body: string | null
  link: string | null
  is_read: boolean
  created_at: string
}

export interface NotificationListResult {
  notifications: NotificationItem[]
  unread_count: number
}

interface ApiResponse<T> {
  success: boolean
  message?: string
  data?: T
}

async function request<T>(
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
    return fetch(`${API_BASE_URL}/notifications${path}`, {
      ...init,
      headers,
      credentials: 'include',
    })
  }

  let response = await send(accessToken)
  if (response.status === 401) {
    response = await send(await refreshAccessToken())
  }

  let result: ApiResponse<T>
  try {
    result = (await response.json()) as ApiResponse<T>
  } catch {
    throw new Error('Máy chủ trả về dữ liệu thông báo không hợp lệ.')
  }

  if (!response.ok || !result.success) {
    throw new Error(result.message || `Yêu cầu thất bại (HTTP ${response.status}).`)
  }
  return result
}

export const notificationApi = {
  async list(
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<NotificationListResult> {
    const res = await request<NotificationListResult>('/', { method: 'GET' }, accessToken, refreshAccessToken)
    return res.data ?? { notifications: [], unread_count: 0 }
  },

  async markRead(
    notificationId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<void> {
    await request(
      `/${encodeURIComponent(notificationId)}/read`,
      { method: 'POST' },
      accessToken,
      refreshAccessToken
    )
  },

  async markAllRead(
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<void> {
    await request('/read-all', { method: 'POST' }, accessToken, refreshAccessToken)
  },
}
