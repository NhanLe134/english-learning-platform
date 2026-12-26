import { createSupabaseClient } from '../../config/supabase.js'
import type {
  CreateNotificationInput,
  NotificationItem,
  NotificationListResult,
} from './notifications.types.js'

const LIST_LIMIT = 50

export class NotificationsRepository {
  constructor(
    private readonly clientFactory: typeof createSupabaseClient = createSupabaseClient
  ) {}

  private getClient() {
    return this.clientFactory()
  }

  async create(input: CreateNotificationInput): Promise<NotificationItem | null> {
    const { data, error } = await this.getClient()
      .from('notifications')
      .insert({
        user_id: input.user_id,
        type: input.type,
        title: input.title,
        body: input.body ?? null,
        link: input.link ?? null,
      })
      .select('id, type, title, body, link, is_read, created_at')
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể tạo thông báo: ${error.message}`, { cause: error })
    }
    return data ? this.mapRow(data as Record<string, unknown>) : null
  }

  async listByUser(userId: string): Promise<NotificationListResult> {
    const client = this.getClient()
    const { data, error } = await client
      .from('notifications')
      .select('id, type, title, body, link, is_read, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(LIST_LIMIT)

    if (error) {
      throw new Error(`Không thể tải thông báo: ${error.message}`, { cause: error })
    }

    const { count, error: countError } = await client
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false)

    if (countError) {
      throw new Error(`Không thể đếm thông báo chưa đọc: ${countError.message}`, {
        cause: countError,
      })
    }

    return {
      notifications: (data ?? []).map((row) => this.mapRow(row as Record<string, unknown>)),
      unread_count: count ?? 0,
    }
  }

  async markRead(notificationId: string, userId: string): Promise<boolean> {
    const { data, error } = await this.getClient()
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('user_id', userId)
      .select('id')

    if (error) {
      throw new Error(`Không thể cập nhật thông báo: ${error.message}`, { cause: error })
    }
    return Array.isArray(data) && data.length > 0
  }

  async markAllRead(userId: string): Promise<number> {
    const { data, error } = await this.getClient()
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false)
      .select('id')

    if (error) {
      throw new Error(`Không thể cập nhật thông báo: ${error.message}`, { cause: error })
    }
    return Array.isArray(data) ? data.length : 0
  }

  private mapRow(row: Record<string, unknown>): NotificationItem {
    return {
      id: String(row.id),
      type: String(row.type ?? 'general'),
      title: String(row.title ?? ''),
      body: typeof row.body === 'string' ? row.body : null,
      link: typeof row.link === 'string' ? row.link : null,
      is_read: Boolean(row.is_read),
      created_at: String(row.created_at),
    }
  }
}

export const notificationsRepository = new NotificationsRepository()
