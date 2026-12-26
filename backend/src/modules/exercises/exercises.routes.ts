import { Router } from 'express'
import { authorize } from '../../middlewares/authorize.js'
import { authenticate } from '../auth/auth.middleware.js'
import { exercisesController } from './exercises.controller.js'

export const exercisesRouter = Router()

// Stream âm thanh Google Drive qua backend proxy (xác thực bằng signed stream token ngắn hạn)
exercisesRouter.get('/audio-preview', (req, res, next) =>
  exercisesController.streamAudioPreview(req, res, next)
)
exercisesRouter.get('/:exerciseId/questions/:questionId/audio-stream', (req, res, next) =>
  exercisesController.streamQuestionAudio(req, res, next)
)

exercisesRouter.use(authenticate)

// Upload hình ảnh câu hỏi lên Cloudinary
exercisesRouter.post(
  '/upload-image',
  authorize('ADMIN', 'TEACHER'),
  (req, res, next) => exercisesController.uploadImage(req, res, next)
)

// Cấp signed token ngắn hạn để nghe thử link âm thanh Google Drive khi soạn câu hỏi
exercisesRouter.post(
  '/audio-preview-token',
  authorize('ADMIN', 'TEACHER'),
  (req, res, next) => exercisesController.createAudioPreviewToken(req, res, next)
)

// Danh sách bài tập cấp khóa học (lesson_id IS NULL)
exercisesRouter.get(
  '/courses/:courseId',
  authorize('ADMIN', 'TEACHER', 'STUDENT'),
  (req, res, next) => exercisesController.listByCourse(req, res, next)
)

// Lịch sử nộp bài của học viên (lượt nộp mới nhất cho từng bài tập, kèm trạng thái chấm)
exercisesRouter.get(
  '/courses/:courseId/my-attempts',
  authorize('STUDENT'),
  (req, res, next) => exercisesController.getMyAttemptHistory(req, res, next)
)

// Tạo bài tập mới cho khóa học
exercisesRouter.post(
  '/courses/:courseId',
  authorize('ADMIN', 'TEACHER'),
  (req, res, next) => exercisesController.createForCourse(req, res, next)
)

// Highlight bài đọc (Reading) của học viên — đọc / lưu theo học viên
exercisesRouter.get(
  '/:exerciseId/reading-highlights',
  authorize('STUDENT'),
  (req, res, next) => exercisesController.getReadingHighlights(req, res, next)
)
exercisesRouter.put(
  '/:exerciseId/reading-highlights',
  authorize('STUDENT'),
  (req, res, next) => exercisesController.saveReadingHighlights(req, res, next)
)

// Cấp đường dẫn phát âm thanh của một phần Listening trong bài tập
exercisesRouter.post(
  '/:exerciseId/sections/:sectionId/audio-stream-token',
  authorize('ADMIN', 'TEACHER', 'STUDENT'),
  (req, res, next) => exercisesController.createSectionAudioStreamToken(req, res, next)
)

// Cấp đường dẫn phát âm thanh ở mức bài tập (Listening) cho học viên
exercisesRouter.post(
  '/:exerciseId/audio-stream-token',
  authorize('ADMIN', 'TEACHER', 'STUDENT'),
  (req, res, next) => exercisesController.createExerciseAudioStreamToken(req, res, next)
)

// Cấp signed token ngắn hạn để phát âm thanh Google Drive của câu hỏi đã lưu
exercisesRouter.post(
  '/:exerciseId/questions/:questionId/audio-stream-token',
  authorize('ADMIN', 'TEACHER', 'STUDENT'),
  (req, res, next) => exercisesController.createQuestionAudioStreamToken(req, res, next)
)

// Chi tiết 1 bài tập + danh sách câu hỏi
exercisesRouter.get(
  '/:exerciseId',
  authorize('ADMIN', 'TEACHER', 'STUDENT'),
  (req, res, next) => exercisesController.getDetail(req, res, next)
)

// Cập nhật bài tập và câu hỏi
exercisesRouter.patch(
  '/:exerciseId',
  authorize('ADMIN', 'TEACHER'),
  (req, res, next) => exercisesController.updateExercise(req, res, next)
)

// Xóa bài tập cấp khóa học
exercisesRouter.delete(
  '/:exerciseId',
  authorize('ADMIN', 'TEACHER'),
  (req, res, next) => exercisesController.deleteExercise(req, res, next)
)

// Nộp bài và chấm điểm tự động
exercisesRouter.post(
  '/:exerciseId/submit',
  authorize('ADMIN', 'TEACHER', 'STUDENT'),
  (req, res, next) => exercisesController.submitExercise(req, res, next)
)
