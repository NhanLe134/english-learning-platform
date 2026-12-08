import { Router } from 'express'
import { env } from '../../config/env.js'
import { authenticate, requireTrustedOrigin } from '../auth/auth.middleware.js'
import { authRateLimit } from '../auth/auth.rate-limit.js'
import { authorize } from '../../middlewares/authorize.js'
import { workshopController as c } from './workshop.controller.js'

export const workshopsRouter = Router()

/* ---------------------------------- Admin ---------------------------------- */
const admin = Router()
admin.use(authenticate, authorize('ADMIN'))
admin.get('/workshops', c.adminListWorkshops)
admin.post('/workshops', c.adminCreateWorkshop)
admin.post('/upload-image', c.adminUploadImage)
admin.get('/refunds', c.adminListRefunds)
admin.put('/refunds/:refundId/bank-info', c.adminUpdateRefundBankInfo)
admin.post('/refunds/:refundId/complete', c.adminCompleteRefund)
admin.post('/refunds/:refundId/resend-request', c.adminResendRefundRequest)
admin.post('/registrations/:registrationId/resend-email', c.adminResendZoomEmail)
admin.get('/workshops/:workshopId', c.adminGetWorkshop)
admin.put('/workshops/:workshopId', c.adminUpdateWorkshop)
admin.patch('/workshops/:workshopId/registration', c.adminSetRegistrationOpen)
admin.post('/workshops/:workshopId/cancel', c.adminCancelWorkshop)
admin.delete('/workshops/:workshopId', c.adminDeleteWorkshop)
admin.get('/workshops/:workshopId/registrations', c.adminListRegistrations)
workshopsRouter.use('/admin', admin)

/* ------------------------------ Authenticated ------------------------------ */
workshopsRouter.get('/me/registrations', authenticate, c.listMyRegistrations)

/* --------------------------------- Public ---------------------------------- */
const publicLimit = authRateLimit(env.authLoginRateLimit)

workshopsRouter.get('/', c.listPublicWorkshops)
workshopsRouter.get('/refund-banks', c.listRefundBanks)
workshopsRouter.get('/registrations/:registrationId/status', c.getRegistrationStatus)
workshopsRouter.post('/registrations/:registrationId/release', requireTrustedOrigin, c.releaseRegistration)
workshopsRouter.get('/refunds/:refundId', c.getRefundForm)
workshopsRouter.post('/refunds/:refundId/bank-info', requireTrustedOrigin, publicLimit, c.submitRefundBankInfo)
workshopsRouter.post('/:workshopId/guest/otp', requireTrustedOrigin, publicLimit, c.requestGuestOtp)
workshopsRouter.post('/:workshopId/guest/register', requireTrustedOrigin, publicLimit, c.registerGuest)
workshopsRouter.post('/:workshopId/register', requireTrustedOrigin, authenticate, c.registerAuthenticated)
workshopsRouter.get('/:workshopId', c.getPublicWorkshop)
