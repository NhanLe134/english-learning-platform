import type { NextFunction, Request, Response } from 'express'
import { EbookRequestError } from './ebooks.errors.js'
import { ebooksService } from './ebooks.service.js'

function handleError(error: unknown, response: Response, next: NextFunction): void {
  if (error instanceof EbookRequestError) {
    response.status(error.status).json({ success: false, message: error.message })
    return
  }
  next(error)
}

function getAuthUserId(response: Response): string {
  const user = response.locals.authUser as { id?: string } | undefined
  if (!user?.id) {
    throw new EbookRequestError('Yêu cầu đăng nhập.', 401)
  }
  return user.id
}

export class EbooksController {
  async listPublic(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await ebooksService.listPublicEbooks()
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async getMyContact(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await ebooksService.getMyContact(getAuthUserId(res))
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async listMy(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await ebooksService.listMyEbooks(getAuthUserId(res))
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async requestVerification(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {}
      const data = await ebooksService.requestEmailVerification(String(req.params.ebookId ?? ''), {
        full_name: String(body.full_name ?? ''),
        email: String(body.email ?? ''),
        phone: String(body.phone ?? ''),
      })
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async verifyEmail(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {}
      const data = ebooksService.verifyEmailCode(String(req.params.ebookId ?? ''), {
        challenge_id: String(body.challenge_id ?? ''),
        email: String(body.email ?? ''),
        code: String(body.code ?? ''),
      })
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async claimOrOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {}
      const authUser = res.locals.authUser as { id?: string } | undefined
      const data = await ebooksService.claimOrOrderEbook(
        String(req.params.ebookId ?? ''),
        authUser?.id ?? null,
        {
          full_name: String(body.full_name ?? ''),
          email: String(body.email ?? ''),
          phone: String(body.phone ?? ''),
          verification_token:
            typeof body.verification_token === 'string' ? body.verification_token : undefined,
        }
      )
      res.status(201).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async listAdmin(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await ebooksService.listAdminEbooks()
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async createAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await ebooksService.createEbook(req.body)
      res.status(201).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async updateAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await ebooksService.updateEbook(String(req.params.ebookId ?? ''), req.body)
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async deleteAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await ebooksService.deleteEbook(String(req.params.ebookId ?? ''))
      res.status(200).json({ success: true, message: 'Đã xóa Ebook.' })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async listAdminOrders(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await ebooksService.listAdminOrders()
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async confirmOrderAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await ebooksService.confirmOrder(String(req.params.orderId ?? ''))
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async uploadPdfAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await ebooksService.uploadEbookPdf(req.file)
      res.status(201).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async getOrderStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = typeof req.query.token === 'string' ? req.query.token : ''
      const data = await ebooksService.getOrderStatus(String(req.params.orderId ?? ''), token)
      res.setHeader('Cache-Control', 'private, no-store, max-age=0')
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async getReaderMeta(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = typeof req.query.token === 'string' ? req.query.token : ''
      const data = await ebooksService.getReaderMeta(token)
      res.setHeader('Cache-Control', 'private, no-store, max-age=0')
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async verifyReaderGoogle(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {}
      const data = await ebooksService.verifyReaderGoogle(
        String(body.token ?? ''),
        String(body.credential ?? '')
      )
      res.status(200).json({ success: true, data })
    } catch (error) {
      handleError(error, res, next)
    }
  }

  async streamReaderPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = typeof req.query.token === 'string' ? req.query.token : ''
      const session = typeof req.query.session === 'string' ? req.query.session : ''
      const { buffer } = await ebooksService.getReaderPdfBuffer(token, session)
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', 'inline')
      res.setHeader('Cache-Control', 'private, no-store, max-age=0')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.status(200).send(buffer)
    } catch (error) {
      handleError(error, res, next)
    }
  }
}

export const ebooksController = new EbooksController()
