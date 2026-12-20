import { Router, type NextFunction, type Request, type Response } from 'express'
import multer, { MulterError } from 'multer'
import { authorize } from '../../middlewares/authorize.js'
import { authenticate, authenticateOptional } from '../auth/auth.middleware.js'
import { ebooksController } from './ebooks.controller.js'
import { MAX_EBOOK_PDF_BYTES } from './ebooks.service.js'

const uploadPdf = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_EBOOK_PDF_BYTES,
    files: 1,
  },
})

function runUploadPdf(req: Request, res: Response, next: NextFunction) {
  uploadPdf.single('file')(req, res, (err) => {
    if (!err) return next()
    if (err instanceof MulterError && err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ success: false, message: 'Dung lượng tệp PDF tối đa là 50MB.' })
      return
    }
    res.status(400).json({ success: false, message: 'Tệp tải lên không hợp lệ.' })
  })
}

export const ebooksRouter = Router()

// Public catalog (hides file_url)
ebooksRouter.get('/', (req, res, next) => ebooksController.listPublic(req, res, next))

// Signed web reader routes (no login required, validated by HMAC token sent via email)
ebooksRouter.get('/read-meta', (req, res, next) => ebooksController.getReaderMeta(req, res, next))
ebooksRouter.get('/read-stream', (req, res, next) => ebooksController.streamReaderPdf(req, res, next))

// Public email OTP verification routes (required before claiming/ordering any ebook)
ebooksRouter.post('/:ebookId/request-verification', (req, res, next) =>
  ebooksController.requestVerification(req, res, next)
)
ebooksRouter.post('/:ebookId/verify-email', (req, res, next) =>
  ebooksController.verifyEmail(req, res, next)
)

// Public polling endpoint for paid ebook orders (validated by HMAC status_token)
ebooksRouter.get('/orders/:orderId/status', (req, res, next) =>
  ebooksController.getOrderStatus(req, res, next)
)

// Public claim/order route (supports both guests and logged-in users; NEVER creates an auth account)
ebooksRouter.post('/:ebookId/claim', authenticateOptional, (req, res, next) =>
  ebooksController.claimOrOrder(req, res, next)
)

// Authenticated student routes
ebooksRouter.get('/my', authenticate, (req, res, next) =>
  ebooksController.listMy(req, res, next)
)

// Admin management routes
const admin = Router()
admin.use(authenticate, authorize('ADMIN'))
admin.get('/', (req, res, next) => ebooksController.listAdmin(req, res, next))
admin.post('/', (req, res, next) => ebooksController.createAdmin(req, res, next))
admin.post('/upload-file', runUploadPdf, (req, res, next) =>
  ebooksController.uploadPdfAdmin(req, res, next)
)
admin.get('/orders', (req, res, next) => ebooksController.listAdminOrders(req, res, next))
admin.post('/orders/:orderId/confirm', (req, res, next) =>
  ebooksController.confirmOrderAdmin(req, res, next)
)
admin.patch('/:ebookId', (req, res, next) => ebooksController.updateAdmin(req, res, next))
admin.delete('/:ebookId', (req, res, next) => ebooksController.deleteAdmin(req, res, next))

ebooksRouter.use('/admin', admin)
