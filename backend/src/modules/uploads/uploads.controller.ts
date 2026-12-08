import type { NextFunction, Request, Response } from 'express'
import { UploadRequestError } from './uploads.errors.js'
import { uploadsService } from './uploads.service.js'

function handleError(error: unknown, response: Response, next: NextFunction): void {
  if (error instanceof UploadRequestError) {
    response.status(error.status).json({ success: false, message: error.message })
    return
  }
  next(error)
}

export class UploadsController {
  async uploadImage(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const folder = (request.body as Record<string, unknown> | undefined)?.folder
      const result = await uploadsService.uploadImage(request.file, folder)
      response.status(201).json({ success: true, data: result })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async uploadImages(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const folder = (request.body as Record<string, unknown> | undefined)?.folder
      const files = Array.isArray(request.files) ? request.files : []
      const results = await uploadsService.uploadMultipleImages(files, folder)
      response.status(201).json({ success: true, data: results })
    } catch (error) {
      handleError(error, response, next)
    }
  }

  async uploadAudio(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const folder = (request.body as Record<string, unknown> | undefined)?.folder
      const result = await uploadsService.uploadAudio(request.file, folder)
      response.status(201).json({ success: true, data: result })
    } catch (error) {
      handleError(error, response, next)
    }
  }
}

export const uploadsController = new UploadsController()
