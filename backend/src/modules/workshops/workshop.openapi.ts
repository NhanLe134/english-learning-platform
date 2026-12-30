// OpenAPI paths for /api/workshops — spread into openApiDocument.paths in src/openapi.ts.

const ok = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiResponse' } } },
})
const err = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
})
const uuidParam = (name: string) => ({ in: 'path', name, required: true, schema: { type: 'string', format: 'uuid' } })
const body = (schema: Record<string, unknown>) => ({
  required: true,
  content: { 'application/json': { schema } },
})
const admin = { tags: ['Workshop Management'], security: [{ bearerAuth: [] }] }
const adminErrors = {
  '400': err('Validation failure'),
  '401': err('Missing or invalid access token'),
  '403': err('User is not ADMIN'),
  '404': err('Workshop / registration / refund not found'),
  '500': err('Unexpected server error'),
}

const contactProperties = {
  fullName: { type: 'string', maxLength: 120 },
  email: { type: 'string', format: 'email' },
  phoneNumber: { type: 'string', maxLength: 20, nullable: true },
}

const bankInfoSchema = {
  type: 'object',
  required: ['bankCode', 'accountNumber', 'accountName'],
  properties: {
    bankCode: { type: 'string', description: 'One of the bank codes returned by GET /api/workshops/refunds/{refundId}' },
    accountNumber: { type: 'string' },
    accountName: { type: 'string' },
  },
}

export const workshopOpenApiPaths = {
  '/api/workshops': {
    get: {
      tags: ['Workshops'],
      summary: 'Upcoming scheduled workshops (no join link)',
      description: 'Sorted by start time. maxParticipants/seatsLeft are null for unlimited workshops; canRegister combines the open flag, status, start time and capacity.',
      parameters: [{ in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 50, default: 2 } }],
      responses: { '200': ok('Workshop list'), '400': err('Invalid limit') },
    },
  },
  '/api/workshops/refund-banks': {
    get: { tags: ['Workshops'], summary: 'Banks selectable for refunds', responses: { '200': ok('Bank list') } },
  },
  '/api/workshops/{workshopId}': {
    get: {
      tags: ['Workshops'],
      summary: 'Public workshop detail (no join link)',
      parameters: [uuidParam('workshopId')],
      responses: { '200': ok('Workshop'), '404': err('Workshop not found') },
    },
  },
  '/api/workshops/{workshopId}/register': {
    post: {
      tags: ['Workshops'],
      summary: 'Register the signed-in user',
      description: 'Uses the account email. Free workshop → status confirmed and the join link is emailed. Paid workshop → status pending_payment with VietQR details; the seat is held for 15 minutes.',
      security: [{ bearerAuth: [] }],
      parameters: [uuidParam('workshopId')],
      requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { fullName: contactProperties.fullName, phoneNumber: contactProperties.phoneNumber } } } } },
      responses: {
        '201': ok('Registration created (data.statusToken lets the browser poll status)'),
        '401': err('Not signed in'),
        '403': err('Origin not allowed'),
        '409': err('Already registered, full, or registration closed'),
        '503': err('Bank transfer payments are not configured'),
      },
    },
  },
  '/api/workshops/{workshopId}/guest/otp': {
    post: {
      tags: ['Workshops'],
      summary: 'Email a 6-digit OTP to a guest (no account is created)',
      parameters: [uuidParam('workshopId')],
      requestBody: body({ type: 'object', required: ['fullName', 'email'], properties: contactProperties }),
      responses: {
        '200': ok('OTP sent (developmentOtp only when AUTH_EXPOSE_REGISTRATION_OTP=true in development)'),
        '400': err('Invalid contact details'),
        '403': err('Origin not allowed'),
        '409': err('Registration closed or workshop full'),
        '429': err('Resend cooldown (60 seconds) or rate limit'),
        '502': err('OTP email could not be sent'),
      },
    },
  },
  '/api/workshops/{workshopId}/guest/register': {
    post: {
      tags: ['Workshops'],
      summary: 'Verify the guest OTP and register',
      parameters: [uuidParam('workshopId')],
      requestBody: body({
        type: 'object',
        required: ['fullName', 'email', 'otp'],
        properties: { ...contactProperties, otp: { type: 'string', pattern: '^\\d{6}$' } },
      }),
      responses: {
        '201': ok('Registration created'),
        '400': err('Wrong or expired OTP'),
        '403': err('Origin not allowed'),
        '409': err('Already registered, full, or registration closed'),
        '429': err('Too many wrong OTP attempts'),
      },
    },
  },
  '/api/workshops/registrations/{registrationId}/status': {
    get: {
      tags: ['Workshops'],
      summary: 'Poll a registration (payment) status',
      parameters: [uuidParam('registrationId'), { in: 'query', name: 'token', required: true, schema: { type: 'string' } }],
      responses: { '200': ok('Status and, while pending, VietQR details'), '404': err('Unknown registration or bad token') },
    },
  },
  '/api/workshops/registrations/{registrationId}/release': {
    post: {
      tags: ['Workshops'],
      summary: 'Release an unpaid seat hold (customer left the payment screen)',
      parameters: [uuidParam('registrationId')],
      requestBody: body({ type: 'object', required: ['token'], properties: { token: { type: 'string' } } }),
      responses: {
        '200': ok('{ released: boolean } — false when the registration was no longer pending (already paid or expired)'),
        '403': err('Origin not allowed'),
        '404': err('Unknown registration or bad token'),
      },
    },
  },
  '/api/workshops/me/registrations': {
    get: {
      tags: ['Workshops'],
      summary: "Signed-in user's workshop registrations (incl. guest registrations made with the same email)",
      security: [{ bearerAuth: [] }],
      responses: { '200': ok('Registrations'), '401': err('Not signed in') },
    },
  },
  '/api/workshops/refunds/{refundId}': {
    get: {
      tags: ['Workshops'],
      summary: 'Refund form data for the emailed link',
      parameters: [uuidParam('refundId'), { in: 'query', name: 'token', required: true, schema: { type: 'string' } }],
      responses: { '200': ok('Refund summary and selectable banks'), '404': err('Invalid link') },
    },
  },
  '/api/workshops/refunds/{refundId}/bank-info': {
    post: {
      tags: ['Workshops'],
      summary: 'Customer submits the bank account to receive a refund',
      parameters: [uuidParam('refundId')],
      requestBody: body({ ...bankInfoSchema, required: [...bankInfoSchema.required, 'token'], properties: { ...bankInfoSchema.properties, token: { type: 'string' } } }),
      responses: { '200': ok('Saved; refund status becomes ready'), '400': err('Invalid bank info'), '403': err('Origin not allowed'), '404': err('Invalid link'), '409': err('Already refunded') },
    },
  },
  '/api/workshops/admin/workshops': {
    get: { ...admin, summary: 'List all workshops with join link (Zoom, Google Meet, ...) and registration counters', responses: { '200': ok('Workshops'), ...adminErrors } },
    post: {
      ...admin,
      summary: 'Create a workshop',
      requestBody: body({ $ref: '#/components/schemas/WorkshopInput' }),
      responses: { '201': ok('Created'), ...adminErrors },
    },
  },
  '/api/workshops/admin/workshops/{workshopId}': {
    get: { ...admin, summary: 'Workshop detail for admins', parameters: [uuidParam('workshopId')], responses: { '200': ok('Workshop'), ...adminErrors } },
    put: {
      ...admin,
      summary: 'Update a workshop',
      description: 'If the join link/passcode or the start/end time changes, every confirmed attendee is emailed the new details (data.notifiedCount).',
      parameters: [uuidParam('workshopId')],
      requestBody: body({ $ref: '#/components/schemas/WorkshopInput' }),
      responses: { '200': ok('Updated'), '409': err('Workshop is cancelled'), ...adminErrors },
    },
    delete: {
      ...admin,
      summary: 'Hard-delete a workshop nobody registered for',
      parameters: [uuidParam('workshopId')],
      responses: { '204': { description: 'Deleted' }, '409': err('Workshop has registrations — cancel it instead'), ...adminErrors },
    },
  },
  '/api/workshops/admin/workshops/{workshopId}/registration': {
    patch: {
      ...admin,
      summary: 'Open or stop accepting registrations',
      parameters: [uuidParam('workshopId')],
      requestBody: body({ type: 'object', required: ['open'], properties: { open: { type: 'boolean' } } }),
      responses: { '200': ok('Updated'), '409': err('Workshop is cancelled'), ...adminErrors },
    },
  },
  '/api/workshops/admin/workshops/{workshopId}/cancel': {
    post: {
      ...admin,
      summary: 'Cancel a workshop',
      description: 'Every active registration (paid, free, or an unexpired payment hold) is cancelled and emailed a cancellation notice. The notice tells paid attendees to contact the organizer hotline/email with proof of payment for a manual refund; no refund case is created. Expired holds are cancelled without email.',
      parameters: [uuidParam('workshopId')],
      requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { reason: { type: 'string', maxLength: 1000 } } } } } },
      responses: { '200': ok('data.notifiedCount (emails queued), data.paidCount (notified attendees who had paid)'), '409': err('Already cancelled'), ...adminErrors },
    },
  },
  '/api/workshops/admin/workshops/{workshopId}/registrations': {
    get: { ...admin, summary: 'Registrations of a workshop', parameters: [uuidParam('workshopId')], responses: { '200': ok('Registrations'), ...adminErrors } },
  },
  '/api/workshops/admin/registrations/{registrationId}/resend-email': {
    post: { ...admin, summary: 'Re-send the join-link email to a confirmed attendee', parameters: [uuidParam('registrationId')], responses: { '200': ok('Queued'), '409': err('Registration is not confirmed'), ...adminErrors } },
  },
  '/api/workshops/admin/refunds': {
    get: {
      ...admin,
      summary: 'Refund cases',
      parameters: [{ in: 'query', name: 'status', schema: { type: 'string', enum: ['open', 'all', 'awaiting_info', 'ready', 'refunded'], default: 'open' } }],
      responses: { '200': ok('Refunds with a VietQR image URL to pay the customer back'), ...adminErrors },
    },
  },
  '/api/workshops/admin/refunds/{refundId}/bank-info': {
    put: { ...admin, summary: 'Enter the bank account on behalf of the customer', parameters: [uuidParam('refundId')], requestBody: body(bankInfoSchema), responses: { '200': ok('Saved'), '409': err('Already refunded'), ...adminErrors } },
  },
  '/api/workshops/admin/refunds/{refundId}/complete': {
    post: {
      ...admin,
      summary: 'Mark a refund as transferred (emails the customer)',
      parameters: [uuidParam('refundId')],
      requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { reference: { type: 'string', maxLength: 100 }, note: { type: 'string', maxLength: 1000 } } } } } },
      responses: { '200': ok('Refunded'), '409': err('Already refunded'), ...adminErrors },
    },
  },
  '/api/workshops/admin/refunds/{refundId}/resend-request': {
    post: { ...admin, summary: 'Re-send the "submit your bank account" email', parameters: [uuidParam('refundId')], responses: { '200': ok('Queued'), '409': err('Already refunded'), ...adminErrors } },
  },
  '/api/workshops/admin/upload-image': {
    post: {
      ...admin,
      summary: 'Upload a workshop cover image to Cloudinary',
      requestBody: { required: true, content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } }, 'image/png': { schema: { type: 'string', format: 'binary' } }, 'image/webp': { schema: { type: 'string', format: 'binary' } }, 'image/gif': { schema: { type: 'string', format: 'binary' } } } },
      responses: { '201': ok('data.url'), ...adminErrors },
    },
  },
}

export const workshopOpenApiSchemas = {
  WorkshopInput: {
    type: 'object',
    required: ['title', 'speakerName', 'startTime', 'endTime', 'price'],
    properties: {
      title: { type: 'string', minLength: 3, maxLength: 200 },
      description: { type: 'string', nullable: true },
      category: { type: 'string', nullable: true },
      thumbnailUrl: { type: 'string', format: 'uri', nullable: true },
      speakerName: { type: 'string', description: 'Free-text speaker name' },
      speakerTitle: { type: 'string', nullable: true },
      startTime: { type: 'string', format: 'date-time' },
      endTime: { type: 'string', format: 'date-time' },
      price: { type: 'integer', minimum: 0, description: '0 = free; paid workshops need at least 1000 VND' },
      maxParticipants: { type: 'integer', minimum: 1, nullable: true, description: 'null = unlimited seats' },
      zoomUrl: { type: 'string', format: 'uri', nullable: true, description: 'Pasted manually; https only' },
      zoomPasscode: { type: 'string', nullable: true },
      registrationOpen: { type: 'boolean', default: true },
    },
  },
}
