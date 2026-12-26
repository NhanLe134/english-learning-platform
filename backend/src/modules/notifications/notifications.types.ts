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

export interface CreateNotificationInput {
  user_id: string
  type: string
  title: string
  body?: string | null
  link?: string | null
}

export interface AuthenticatedNotificationUser {
  id: string
}
