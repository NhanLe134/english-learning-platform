import type { NextFunction, Request, Response } from 'express'
import { NotificationRequestError } from './notifications.errors.js'
import { notificationsService } from './notifications.service.js'
import type { AuthenticatedNotificationUser } from './notifications.types.js'

function getAuthUser(response: Response): AuthenticatedNotificationUser {
  const user = response.locals.authUser as AuthenticatedNotificationUser | undefined
  if (!user?.id) {
    throw new NotificationRequestError('Yêu cầu đăng nhập.', 401)
  }
  return { id: user.id }
}

function handleError(error: unknown, response: Response, next: NextFunction): void {
  if (error instanceof NotificationRequestError) {
    response.status(error.status).json({ success: false, message: error.message })
    return
  }
  next(error)
}

export class NotificationsController {
  async list(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const data = await notificationsService.listNotifications(user)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async markRead(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const notificationId = String(request.params.notificationId ?? '')
      await notificationsService.markAsRead(notificationId, user)
      response.status(200).json({ success: true })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async markAllRead(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const updatedCount = await notificationsService.markAllAsRead(user)
      response.status(200).json({ success: true, data: { updated_count: updatedCount } })
    } catch (error) {
      handleError(error, response, next)
    }
  }
}

export const notificationsController = new NotificationsController()
