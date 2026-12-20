import { Router } from 'express'
import { authorize } from '../../middlewares/authorize.js'
import { authenticate } from '../auth/auth.middleware.js'
import { gradingController } from './grading.controller.js'

export const gradingRouter = Router()

gradingRouter.use(authenticate, authorize('ADMIN', 'TEACHER'))

gradingRouter.get(
  '/courses/:courseId/exercises/:exerciseId/overview',
  (req, res, next) => gradingController.getExerciseOverview(req, res, next)
)

gradingRouter.post('/submissions/:submissionId/review', (req, res, next) =>
  gradingController.reviewSubmission(req, res, next)
)

gradingRouter.post('/exercises/:exerciseId/remind', (req, res, next) =>
  gradingController.remindStudents(req, res, next)
)
