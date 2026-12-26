import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import type { NextFunction, Request, Response } from 'express'
import { env } from '../../config/env.js'
import { ExerciseRequestError } from './exercises.errors.js'
import { exercisesService } from './exercises.service.js'
import type { AuthenticatedExerciseUser } from './exercises.types.js'

const VALID_RANGE_HEADER = /^bytes=\d*-\d*$/i
const UPSTREAM_STREAM_TIMEOUT_MS = 25000

function isAllowedStreamOrigin(req: Request): boolean {
  const allowedOrigins = new Set<string>()
  for (const candidate of [env.frontendUrl, env.apiOrigin]) {
    if (!candidate) continue
    try {
      allowedOrigins.add(new URL(candidate).origin)
    } catch {
      // ignore invalid config
    }
  }
  const originHeader = req.get('origin')
  if (originHeader) {
    try {
      return allowedOrigins.has(new URL(originHeader).origin)
    } catch {
      return false
    }
  }
  const refererHeader = req.get('referer')
  if (refererHeader) {
    try {
      return allowedOrigins.has(new URL(refererHeader).origin)
    } catch {
      return false
    }
  }
  return true
}

async function proxyGoogleDriveAudioStream(
  req: Request,
  res: Response,
  next: NextFunction,
  resolveUrl: () => string
): Promise<void> {
  const abortController = new AbortController()
  const timeoutId = setTimeout(() => abortController.abort(), UPSTREAM_STREAM_TIMEOUT_MS)
  const onClientClose = () => abortController.abort()
  req.on('close', onClientClose)

  try {
    if (!isAllowedStreamOrigin(req)) {
      res.status(403).json({ success: false, message: 'Cross-site audio hotlinking is not allowed.' })
      return
    }

    const downloadUrl = resolveUrl()
    const rawRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : ''
    const rangeHeader = rawRange && VALID_RANGE_HEADER.test(rawRange) ? rawRange : undefined

    const upstream = await fetch(downloadUrl, {
      method: 'GET',
      headers: rangeHeader ? { Range: rangeHeader } : undefined,
      redirect: 'follow',
      signal: abortController.signal,
    })

    clearTimeout(timeoutId)

    const rawContentType = (upstream.headers.get('content-type') || '').toLowerCase()
    const isInvalidHtml = rawContentType.includes('text/html')
    const isAcceptableStatus = upstream.status === 200 || upstream.status === 206

    if (!isAcceptableStatus || isInvalidHtml || !upstream.body) {
      await upstream.body?.cancel().catch(() => {})
      const status = upstream.status === 416 ? 416 : 502
      res.status(status).json({
        success: false,
        message:
          status === 416
            ? 'Requested byte range is not satisfiable.'
            : 'Google Drive hiện không cho phép phát trực tiếp tệp âm thanh này (hãy bật chia sẻ "Bất kỳ ai có liên kết").',
      })
      return
    }

    const contentType =
      rawContentType && !rawContentType.startsWith('application/octet-stream')
        ? upstream.headers.get('content-type')!
        : 'audio/mpeg'

    res.status(upstream.status === 206 ? 206 : 200)
    res.setHeader('Content-Type', contentType)
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes')
    res.setHeader('Cache-Control', 'private, no-store, max-age=0')
    res.setHeader('X-Content-Type-Options', 'nosniff')

    const contentLength = upstream.headers.get('content-length')
    if (contentLength) {
      res.setHeader('Content-Length', contentLength)
    }
    const contentRange = upstream.headers.get('content-range')
    if (contentRange) {
      res.setHeader('Content-Range', contentRange)
    }

    const nodeStream = Readable.fromWeb(upstream.body as unknown as WebReadableStream)
    await pipeline(nodeStream, res)
  } catch (error) {
    clearTimeout(timeoutId)
    const errCode = (error as { code?: string; name?: string } | null)?.code
    const errName = (error as { name?: string } | null)?.name
    if (
      abortController.signal.aborted ||
      errCode === 'ERR_STREAM_PREMATURE_CLOSE' ||
      errName === 'AbortError'
    ) {
      return
    }
    if (!res.headersSent) {
      handleError(error, res, next)
    }
  } finally {
    clearTimeout(timeoutId)
    req.off('close', onClientClose)
  }
}

function getAuthUser(response: Response): AuthenticatedExerciseUser {
  const user = response.locals.authUser as AuthenticatedExerciseUser | undefined
  if (!user) {
    throw new ExerciseRequestError('Yêu cầu đăng nhập.', 401)
  }
  return user
}

function handleError(error: unknown, response: Response, next: NextFunction): void {
  if (error instanceof ExerciseRequestError) {
    response.status(error.status).json({ success: false, message: error.message })
    return
  }
  next(error)
}

export class ExercisesController {
  async listByCourse(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const courseId = String(request.params.courseId ?? '')
      const data = await exercisesService.listExercisesForCourse(courseId, user)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async getMyAttemptHistory(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = getAuthUser(response)
      const courseId = String(request.params.courseId ?? '')
      const data = await exercisesService.getStudentAttemptHistory(courseId, user)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async getDetail(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const exerciseId = String(request.params.exerciseId ?? '')
      const data = await exercisesService.getExerciseDetail(exerciseId, user)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async createForCourse(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const courseId = String(request.params.courseId ?? '')
      const data = await exercisesService.createCourseExercise(courseId, user, request.body)
      response.status(201).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async updateExercise(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const exerciseId = String(request.params.exerciseId ?? '')
      const data = await exercisesService.updateCourseExercise(exerciseId, user, request.body)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async deleteExercise(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const exerciseId = String(request.params.exerciseId ?? '')
      await exercisesService.deleteCourseExercise(exerciseId, user)
      response.status(200).json({ success: true, message: 'Đã xóa bài tập.' })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async submitExercise(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const exerciseId = String(request.params.exerciseId ?? '')
      const data = await exercisesService.submitCourseExercise(exerciseId, user, request.body)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async uploadImage(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      if (user.role === 'STUDENT') {
        throw new ExerciseRequestError('Bạn không có quyền tải hình ảnh lên.', 403)
      }
      const mimeType = String(request.headers['content-type'] ?? '')
      const buffer = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0)
      const data = await exercisesService.uploadExerciseImage(buffer, mimeType)
      response.status(201).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async createAudioPreviewToken(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = getAuthUser(response)
      const audioUrl = String((request.body as { audio_url?: unknown } | undefined)?.audio_url ?? '')
      const result = exercisesService.createAudioPreviewToken(audioUrl, user)
      response.setHeader('Cache-Control', 'private, no-store, max-age=0')
      response.status(200).json({
        success: true,
        data: {
          token: result.token,
          expires_in_seconds: result.expiresInSeconds,
        },
      })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async streamAudioPreview(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    const token = typeof request.query.token === 'string' ? request.query.token : ''
    await proxyGoogleDriveAudioStream(request, response, next, () => {
      return exercisesService.resolveAudioPreviewStream(token).downloadUrl
    })
  }

  async createExerciseAudioStreamToken(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = getAuthUser(response)
      const exerciseId = String(request.params.exerciseId ?? '')
      const result = await exercisesService.createExerciseAudioStreamToken(exerciseId, user)
      response.setHeader('Cache-Control', 'private, no-store, max-age=0')
      response.status(200).json({ success: true, data: result })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async getReadingHighlights(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const exerciseId = String(request.params.exerciseId ?? '')
      const data = await exercisesService.getStudentReadingHighlights(exerciseId, user)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async saveReadingHighlights(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const user = getAuthUser(response)
      const exerciseId = String(request.params.exerciseId ?? '')
      const data = await exercisesService.saveStudentReadingHighlights(exerciseId, user, request.body)
      response.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async createSectionAudioStreamToken(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = getAuthUser(response)
      const exerciseId = String(request.params.exerciseId ?? '')
      const sectionId = String(request.params.sectionId ?? '')
      const result = await exercisesService.createSectionAudioStreamToken(
        exerciseId,
        sectionId,
        user
      )
      response.setHeader('Cache-Control', 'private, no-store, max-age=0')
      response.status(200).json({ success: true, data: result })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async createQuestionAudioStreamToken(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = getAuthUser(response)
      const exerciseId = String(request.params.exerciseId ?? '')
      const questionId = String(request.params.questionId ?? '')
      const rawItemId =
        (request.body && typeof request.body === 'object'
          ? (request.body as Record<string, unknown>).item_id
          : undefined) ?? request.query.itemId
      const itemId = typeof rawItemId === 'string' && rawItemId.trim() ? rawItemId.trim() : undefined
      const result = await exercisesService.createQuestionAudioStreamToken(
        exerciseId,
        questionId,
        user,
        itemId
      )
      response.setHeader('Cache-Control', 'private, no-store, max-age=0')
      response.status(200).json({
        success: true,
        data: {
          token: result.token,
          expires_in_seconds: result.expiresInSeconds,
        },
      })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async streamQuestionAudio(
    request: Request,
    response: Response,
    next: NextFunction
  ): Promise<void> {
    const exerciseId = String(request.params.exerciseId ?? '')
    const questionId = String(request.params.questionId ?? '')
    const token = typeof request.query.token === 'string' ? request.query.token : ''
    await proxyGoogleDriveAudioStream(request, response, next, () => {
      return exercisesService.resolveQuestionAudioStream(exerciseId, questionId, token).downloadUrl
    })
  }
}

export const exercisesController = new ExercisesController()
