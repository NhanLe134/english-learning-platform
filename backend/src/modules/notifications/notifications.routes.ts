import { Router } from 'express'
import { authenticate } from '../auth/auth.middleware.js'
import { notificationsController } from './notifications.controller.js'

export const notificationsRouter = Router()

notificationsRouter.use(authenticate)

// Danh sách thông báo của người dùng hiện tại (+ số chưa đọc)
notificationsRouter.get('/', (req, res, next) =>
  notificationsController.list(req, res, next)
)

// Đánh dấu tất cả là đã đọc (đặt trước route :id/read)
notificationsRouter.post('/read-all', (req, res, next) =>
  notificationsController.markAllRead(req, res, next)
)

// Đánh dấu 1 thông báo là đã đọc
notificationsRouter.post('/:notificationId/read', (req, res, next) =>
  notificationsController.markRead(req, res, next)
)
