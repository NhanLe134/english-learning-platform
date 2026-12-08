import type { NextFunction, Request, Response } from 'express'
import { WorkshopRequestError } from './workshop.errors.js'
import { workshopService, type WorkshopActor } from './workshop.service.js'

type Handler = (request: Request, response: Response) => Promise<void>

function getActor(response: Response): WorkshopActor {
  const user = response.locals.authUser as WorkshopActor | undefined
  if (!user?.id) throw new WorkshopRequestError('Yêu cầu đăng nhập.', 401)
  return user
}

function param(request: Request, name: string): string {
  const value = request.params[name]
  return typeof value === 'string' ? value : ''
}

/** Wraps a handler: domain errors → { success: false, message }, others → errorHandler. */
function handle(handler: Handler) {
  return async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    try {
      await handler(request, response)
    } catch (error) {
      if (error instanceof WorkshopRequestError) {
        response.status(error.statusCode).json({
          success: false,
          message: error.message,
          ...(error.code ? { code: error.code } : {}),
        })
        return
      }
      next(error)
    }
  }
}

export class WorkshopController {
  /* ------------------------------- Public ------------------------------- */

  listPublicWorkshops = handle(async (request, response) => {
    const data = await workshopService.listPublicWorkshops(request.query as Record<string, unknown>)
    response.status(200).json({ success: true, data })
  })

  getPublicWorkshop = handle(async (request, response) => {
    const data = await workshopService.getPublicWorkshop(param(request, 'workshopId'))
    response.status(200).json({ success: true, data })
  })

  requestGuestOtp = handle(async (request, response) => {
    const data = await workshopService.requestGuestOtp(param(request, 'workshopId'), request.body)
    response.status(200).json({ success: true, data })
  })

  registerGuest = handle(async (request, response) => {
    const data = await workshopService.registerGuest(param(request, 'workshopId'), request.body)
    response.status(201).json({ success: true, data })
  })

  getRegistrationStatus = handle(async (request, response) => {
    const data = await workshopService.getRegistrationStatus(param(request, 'registrationId'), request.query.token)
    response.setHeader('Cache-Control', 'no-store')
    response.status(200).json({ success: true, data })
  })

  releaseRegistration = handle(async (request, response) => {
    const body = request.body as { token?: unknown } | undefined
    const data = await workshopService.releaseRegistration(param(request, 'registrationId'), body?.token)
    response.status(200).json({ success: true, data })
  })

  listRefundBanks = handle(async (_request, response) => {
    response.status(200).json({ success: true, data: workshopService.listRefundBanks() })
  })

  getRefundForm = handle(async (request, response) => {
    const data = await workshopService.getRefundForm(param(request, 'refundId'), request.query.token)
    response.setHeader('Cache-Control', 'no-store')
    response.status(200).json({ success: true, data })
  })

  submitRefundBankInfo = handle(async (request, response) => {
    const data = await workshopService.submitRefundBankInfo(param(request, 'refundId'), request.body)
    response.status(200).json({ success: true, data })
  })

  /* ---------------------------- Authenticated ---------------------------- */

  registerAuthenticated = handle(async (request, response) => {
    const data = await workshopService.registerAuthenticated(getActor(response), param(request, 'workshopId'), request.body)
    response.status(201).json({ success: true, data })
  })

  listMyRegistrations = handle(async (_request, response) => {
    const data = await workshopService.listMyRegistrations(getActor(response))
    response.status(200).json({ success: true, data })
  })

  /* -------------------------------- Admin -------------------------------- */

  adminListWorkshops = handle(async (_request, response) => {
    const data = await workshopService.adminListWorkshops()
    response.status(200).json({ success: true, data })
  })

  adminGetWorkshop = handle(async (request, response) => {
    const data = await workshopService.adminGetWorkshop(param(request, 'workshopId'))
    response.status(200).json({ success: true, data })
  })

  adminCreateWorkshop = handle(async (request, response) => {
    const data = await workshopService.adminCreateWorkshop(request.body)
    response.status(201).json({ success: true, data })
  })

  adminUpdateWorkshop = handle(async (request, response) => {
    const data = await workshopService.adminUpdateWorkshop(param(request, 'workshopId'), request.body)
    response.status(200).json({ success: true, data })
  })

  adminSetRegistrationOpen = handle(async (request, response) => {
    const data = await workshopService.adminSetRegistrationOpen(param(request, 'workshopId'), request.body)
    response.status(200).json({ success: true, data })
  })

  adminCancelWorkshop = handle(async (request, response) => {
    const data = await workshopService.adminCancelWorkshop(param(request, 'workshopId'), request.body)
    response.status(200).json({ success: true, data })
  })

  adminDeleteWorkshop = handle(async (request, response) => {
    await workshopService.adminDeleteWorkshop(param(request, 'workshopId'))
    response.status(204).end()
  })

  adminListRegistrations = handle(async (request, response) => {
    const data = await workshopService.adminListRegistrations(param(request, 'workshopId'))
    response.status(200).json({ success: true, data })
  })

  adminResendZoomEmail = handle(async (request, response) => {
    await workshopService.adminResendZoomEmail(param(request, 'registrationId'))
    response.status(200).json({ success: true, data: { queued: true } })
  })

  adminListRefunds = handle(async (request, response) => {
    const data = await workshopService.adminListRefunds(request.query as Record<string, unknown>)
    response.status(200).json({ success: true, data })
  })

  adminUpdateRefundBankInfo = handle(async (request, response) => {
    const data = await workshopService.adminUpdateRefundBankInfo(param(request, 'refundId'), request.body)
    response.status(200).json({ success: true, data })
  })

  adminCompleteRefund = handle(async (request, response) => {
    await workshopService.adminCompleteRefund(param(request, 'refundId'), getActor(response).id, request.body)
    response.status(200).json({ success: true, data: { refunded: true } })
  })

  adminResendRefundRequest = handle(async (request, response) => {
    await workshopService.adminResendRefundRequest(param(request, 'refundId'))
    response.status(200).json({ success: true, data: { queued: true } })
  })

  adminUploadImage = handle(async (request, response) => {
    const data = await workshopService.uploadImage(request.body, String(request.headers['content-type'] ?? ''))
    response.status(201).json({ success: true, data })
  })
}

export const workshopController = new WorkshopController()
