import { NotificationRequestError } from './notifications.errors.js'
import { NotificationsRepository, notificationsRepository } from './notifications.repository.js'
import type {
  AuthenticatedNotificationUser,
  CreateNotificationInput,
  NotificationItem,
  NotificationListResult,
} from './notifications.types.js'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class NotificationsService {
  constructor(
    private readonly repo: NotificationsRepository = notificationsRepository
  ) {}

  /**
   * Tạo thông báo trong ứng dụng cho một người dùng.
   * Dùng nội bộ (grading, nhắc nhở...); lỗi không làm hỏng luồng chính của caller.
   */
  async createNotification(input: CreateNotificationInput): Promise<NotificationItem | null> {
    if (!UUID_PATTERN.test(input.user_id)) {
      return null
    }
    const title = input.title.trim()
    if (!title) {
      return null
    }
    try {
      return await this.repo.create({
        user_id: input.user_id,
        type: input.type || 'general',
        title,
        body: input.body?.trim() || null,
        link: input.link?.trim() || null,
      })
    } catch (error) {
      console.warn('[Notifications] Failed to create notification:', error)
      return null
    }
  }

  async listNotifications(user: AuthenticatedNotificationUser): Promise<NotificationListResult> {
    return this.repo.listByUser(user.id)
  }

  async markAsRead(
    notificationId: string,
    user: AuthenticatedNotificationUser
  ): Promise<void> {
    if (!UUID_PATTERN.test(notificationId)) {
      throw new NotificationRequestError('Mã thông báo không hợp lệ.', 400)
    }
    const updated = await this.repo.markRead(notificationId, user.id)
    if (!updated) {
      throw new NotificationRequestError('Không tìm thấy thông báo.', 404)
    }
  }

  async markAllAsRead(user: AuthenticatedNotificationUser): Promise<number> {
    return this.repo.markAllRead(user.id)
  }
}

export const notificationsService = new NotificationsService()
