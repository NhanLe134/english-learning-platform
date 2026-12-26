import type { NextFunction, Request, Response } from 'express'
import { GradingRequestError } from './grading.errors.js'
import { gradingService } from './grading.service.js'
import type { GradingTeacherUser } from './grading.types.js'

function getAuthUser(response: Response): GradingTeacherUser {
  const user = response.locals.authUser as GradingTeacherUser | undefined
  if (!user) {
    throw new GradingRequestError('Yêu cầu đăng nhập.', 401)
  }
  return user
}

function handleError(error: unknown, response: Response, next: NextFunction): void {
  if (error instanceof GradingRequestError) {
    response.status(error.status).json({ success: false, message: error.message })
    return
  }
  next(error)
}

export class GradingController {
  async getExerciseOverview(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = getAuthUser(response)
      const courseId = String(request.params.courseId ?? '')
      const exerciseId = String(request.params.exerciseId ?? '')
      const data = await gradingService.getExerciseOverview(courseId, exerciseId, user)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async getGradingQueue(
    _request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = getAuthUser(response)
      const data = await gradingService.getGradingQueue(user)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async reviewSubmission(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = getAuthUser(response)
      const submissionId = String(request.params.submissionId ?? '')
      const body =
        request.body && typeof request.body === 'object'
          ? (request.body as Record<string, unknown>)
          : {}
      const data = await gradingService.reviewSubmission(submissionId, user, {
        score: Number(body.score),
        feedback: String(body.feedback ?? ''),
        action: body.action === 'request_revision' ? 'request_revision' : 'grade',
      })
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async remindStudents(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = getAuthUser(response)
      const exerciseId = String(request.params.exerciseId ?? '')
      const body =
        request.body && typeof request.body === 'object'
          ? (request.body as Record<string, unknown>)
          : {}
      const studentIds = Array.isArray(body.student_ids)
        ? body.student_ids.map((id) => String(id))
        : []
      const message = typeof body.message === 'string' ? body.message : undefined
      const data = await gradingService.remindStudents(exerciseId, user, studentIds, message)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }
}

export const gradingController = new GradingController()
