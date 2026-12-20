import { Router, type NextFunction, type Request, type Response } from 'express'
import multer, { MulterError } from 'multer'
import { authorize } from '../../middlewares/authorize.js'
import { authenticate } from '../auth/auth.middleware.js'
import { uploadsController } from './uploads.controller.js'
import { MAX_AUDIO_FILE_BYTES, MAX_IMAGE_FILE_BYTES } from './uploads.service.js'

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_FILE_BYTES,
    files: 10,
  },
})

const uploadAudio = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AUDIO_FILE_BYTES,
    files: 1,
  },
})

function runMulter(middleware: (req: Request, res: Response, cb: (err?: unknown) => void) => void) {
  return (req: Request, res: Response, next: NextFunction) => {
    middleware(req, res, (err) => {
      if (!err) {
        next()
        return
      }
      if (err instanceof MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            success: false,
            message: 'Dung lượng tệp vượt quá giới hạn cho phép (tối đa 7MB cho ảnh, 10MB cho âm thanh).',
          })
          return
        }
        if (err.code === 'LIMIT_FILE_COUNT') {
          res.status(400).json({
            success: false,
            message: 'Chỉ được tải lên tối đa 10 ảnh mỗi lần.',
          })
          return
        }
        res.status(400).json({
          success: false,
          message: 'Dữ liệu tệp tải lên không hợp lệ.',
        })
        return
      }
      next(err)
    })
  }
}

export const runUploadSingleImage = runMulter(upload.single('file'))
export const runUploadMultipleImages = runMulter(upload.array('files', 10))
export const runUploadSingleAudio = runMulter(uploadAudio.single('file'))

export const uploadsRouter = Router()

uploadsRouter.use(authenticate)

uploadsRouter.post(
  '/image',
  authorize('ADMIN', 'TEACHER'),
  runUploadSingleImage,
  (req, res, next) => uploadsController.uploadImage(req, res, next)
)

uploadsRouter.post(
  '/images',
  authorize('ADMIN', 'TEACHER'),
  runUploadMultipleImages,
  (req, res, next) => uploadsController.uploadImages(req, res, next)
)

uploadsRouter.post(
  '/audio',
  authorize('ADMIN', 'TEACHER', 'STUDENT'),
  runUploadSingleAudio,
  (req, res, next) => uploadsController.uploadAudio(req, res, next)
)
