import { env } from './config/env.js'
import { workshopOpenApiPaths, workshopOpenApiSchemas } from './modules/workshops/workshop.openapi.js'

const jsonResponse = (description: string, schema = { $ref: '#/components/schemas/ApiResponse' }) => ({
  description,
  content: { 'application/json': { schema } },
})

const errorResponses = {
  '400': jsonResponse('Invalid request or validation failure', {
    $ref: '#/components/schemas/ErrorResponse',
  }),
  '401': jsonResponse('Missing, invalid, expired, or revoked credentials', {
    $ref: '#/components/schemas/ErrorResponse',
  }),
  '403': jsonResponse('Request Origin is not allowed', {
    $ref: '#/components/schemas/ErrorResponse',
  }),
  '413': jsonResponse('Request body exceeds the configured size limit', {
    $ref: '#/components/schemas/ErrorResponse',
  }),
  '429': jsonResponse('Rate limit exceeded', {
    $ref: '#/components/schemas/ErrorResponse',
  }),
  '503': jsonResponse('Authentication service, configuration, or session storage is unavailable', {
    $ref: '#/components/schemas/ErrorResponse',
  }),
  '500': jsonResponse('Unexpected server error', {
    $ref: '#/components/schemas/ErrorResponse',
  }),
}

const jsonBody = (schema: string) => ({
  required: true,
  content: {
    'application/json': {
      schema: { $ref: `#/components/schemas/${schema}` },
    },
  },
})

const tags = [
  { name: 'Authentication' },
  { name: 'Courses', description: 'Public course selection and ADMIN-only course management.' },
  { name: 'User Management', description: 'ADMIN-only user administration endpoints.' },
  { name: 'Payments', description: 'Course payment orders, public status lookup, SSE updates, and SePay webhooks.' },
  { name: 'Payment Management', description: 'ADMIN-only payment order management, reconciliation, and audit.' },
  { name: 'Lessons', description: 'Curriculum topics, lessons, and learning material endpoints.' },
  { name: 'Workshops', description: 'Public workshop listing, student/guest registration (OTP for guests), payment status, and refund bank-info form.' },
  { name: 'Workshop Management', description: 'ADMIN-only workshop CRUD, registration toggle, cancellation, attendees, and manual refunds.' },
  { name: 'Exercises', description: 'Course-level exercises (multiple choice, fill-in-the-blank with audio for Listening, matching, sentence reorder, speaking, and teacher-graded writing) graded on a fixed 10-point scale. Supports time limits, optional due dates, and exercise-level audio.' },
  { name: 'Notifications', description: 'In-app notifications for the logged-in user (grading completed, revision requested, exercise reminders).' },
]

const adminSecurity = [{ bearerAuth: [] }]
const adminResponses = {
  ...errorResponses,
  '403': jsonResponse('Authenticated user does not have the ADMIN role', {
    $ref: '#/components/schemas/ErrorResponse',
  }),
}

export const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'English Learning Platform API',
    version: '1.0.0',
    description:
      'Interactive documentation for the English Learning Platform authentication endpoints. POST requests require an Origin matching FRONTEND_URL or API_ORIGIN. The refresh token is an HttpOnly cookie and cannot be read by JavaScript.',
  },
  servers: [{ url: new URL(env.apiOrigin).origin, description: 'Configured API origin' }],
  tags,
  paths: {
    ...workshopOpenApiPaths,
    '/api/courses': {
      get: {
        tags: ['Courses'],
        summary: 'Retrieve selected published courses',
        description:
          'Returns course details and teacher information for a comma-separated list of course UUIDs. Unpublished or unknown IDs are reported as missing. Pricing is reserved for the admin course-management API.',
        operationId: 'getSelectedCourses',
        parameters: [
          {
            in: 'query',
            name: 'ids',
            required: true,
            description: 'Comma-separated course UUIDs (maximum 50).',
            schema: { type: 'string', example: 'c0a80101-0000-4000-8000-000000000001,c0a80101-0000-4000-8000-000000000002' },
          },
        ],
        responses: {
          '200': {
            description: 'Selected course details',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Course' },
                    },
                  },
                },
              },
            },
          },
          '400': jsonResponse('Missing or invalid course IDs', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
          '404': jsonResponse('One or more courses are unavailable', {
            $ref: '#/components/schemas/MissingCoursesResponse',
          }),
          '503': jsonResponse('Course catalog is not configured', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
        },
      },
    },
    '/api/courses/catalog': {
      get: {
        tags: ['Courses'],
        summary: 'List published courses for the public course page',
        operationId: 'listPublishedCourses',
        responses: {
          '200': jsonResponse('Published course catalog'),
          '503': jsonResponse('Course catalog is not configured', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
        },
      },
    },
    '/api/grading/queue': {
      get: {
        tags: ['Grading'],
        summary: 'List latest submissions in accessible courses',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': jsonResponse('Success'),
          '401': errorResponses['401'],
          '403': { description: 'Admin or assigned teacher required' },
        },
      },
    },
    '/api/grading/courses/{courseId}/exercises/{exerciseId}/overview': {
      get: {
        tags: ['Grading'],
        summary: 'View submission statistics for a course exercise',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'courseId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'exerciseId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': jsonResponse('Success'),
          '401': errorResponses['401'],
          '403': { description: 'Admin or assigned teacher required' },
          '400': errorResponses['400'],
          '404': { description: 'Resource not found' },
        },
      },
    },
    '/api/grading/submissions/{submissionId}/review': {
      post: {
        tags: ['Grading'],
        summary: 'Grade a submission or request revision',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'submissionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: {
            type: 'object', required: ['score'],
            properties: { score: { type: 'number', minimum: 0, maximum: 100 }, feedback: { type: 'string' }, action: { type: 'string', enum: ['grade', 'request_revision'] } },
          } } },
        },
        responses: {
          '200': jsonResponse('Success'),
          '401': errorResponses['401'],
          '403': { description: 'Admin or assigned teacher required' },
          '400': errorResponses['400'],
          '404': { description: 'Resource not found' },
        },
      },
    },
    '/api/grading/exercises/{exerciseId}/remind': {
      post: {
        tags: ['Grading'],
        summary: 'Remind students of an exercise. Teachers can only contact enrolled students.',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'exerciseId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: {
            type: 'object', required: ['student_ids'],
            properties: { student_ids: { type: 'array', items: { type: 'string', format: 'uuid' } }, message: { type: 'string' } },
          } } },
        },
        responses: {
          '200': jsonResponse('Success'),
          '401': errorResponses['401'],
          '403': { description: 'Admin or assigned teacher required' },
          '400': errorResponses['400'],
          '404': { description: 'Resource not found' },
        },
      },
    },
    '/api/courses/teaching': {
      get: {
        tags: ['Courses'],
        operationId: 'listTeachingCourses',
        summary: 'Primary and co-taught courses with lesson and standalone exercise counts',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': jsonResponse('Assigned courses', { $ref: '#/components/schemas/TeachingCoursesResponse' }),
          '401': { description: 'Authentication required' },
          '403': { description: 'Teacher role required' },
        },
      },
    },
    '/api/courses/my-courses': {
      get: {
        tags: ['Courses'],
        summary: 'List enrolled courses for the authenticated student',
        operationId: 'getMyEnrolledCourses',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': jsonResponse('Enrolled courses list'),
          '401': jsonResponse('Authentication required', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
        },
      },
    },
    '/api/courses/{identifier}': {
      get: {
        tags: ['Courses'],
        summary: 'Get a published course by ID or slug',
        operationId: 'getPublishedCourse',
        parameters: [
          {
            in: 'path',
            name: 'identifier',
            required: true,
            schema: { type: 'string' },
            description: 'Course UUID or URL slug.',
          },
        ],
        responses: {
          '200': jsonResponse('Published course details and curriculum'),
          '400': jsonResponse('Invalid course ID or slug', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
          '404': jsonResponse('Published course not found', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
          '503': jsonResponse('Course catalog is not configured', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
        },
      },
    },
    '/api/courses/admin/statistics': {
      get: {
        tags: ['Courses'],
        summary: 'Monthly enrollment and revenue statistics',
        description:
          'ADMIN only. For one calendar month in Vietnam time (UTC+7): enrolledStudents counts distinct students with a non-cancelled enrollment created in the month; revenue sums paid course orders by paid_at.',
        operationId: 'getCourseMonthlyStatistics',
        security: adminSecurity,
        parameters: [
          {
            in: 'query',
            name: 'month',
            description: 'YYYY-MM. Defaults to the current month in Vietnam time.',
            schema: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', example: '2026-12' },
          },
        ],
        responses: {
          '200': jsonResponse('Monthly statistics', {
            $ref: '#/components/schemas/CourseMonthlyStatisticsResponse',
          }),
          ...adminResponses,
        },
      },
    },
    '/api/courses/teacher': {
      get: {
        tags: ['Courses'],
        summary: 'List courses assigned to the signed-in teacher',
        description: 'TEACHER only. Same filters, pagination and item shape as GET /api/courses/admin, limited to courses where the teacher is the primary teacher (courses.teacher_id) or is assigned through course_teachers.',
        operationId: 'listTeacherCourses',
        security: adminSecurity,
        parameters: [
          { in: 'query', name: 'search', schema: { type: 'string', maxLength: 100 } },
          { in: 'query', name: 'category', schema: { type: 'string', maxLength: 100 } },
          { in: 'query', name: 'level', schema: { type: 'string', enum: ['all', 'beginner', 'intermediate', 'advanced'], default: 'all' } },
          { in: 'query', name: 'status', schema: { type: 'string', enum: ['all', 'draft', 'published', 'archived'], default: 'all' } },
          { in: 'query', name: 'sort', schema: { type: 'string', enum: ['newest', 'price_asc', 'price_desc'], default: 'newest' } },
          { in: 'query', name: 'page', schema: { type: 'integer', minimum: 1, default: 1 } },
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100, default: 10 } },
        ],
        responses: {
          '200': jsonResponse('Paginated assigned courses', { $ref: '#/components/schemas/ManagedCoursePageResponse' }),
          ...adminResponses,
        },
      },
    },
    '/api/courses/admin': {
      get: {
        tags: ['Courses'],
        summary: 'List and filter courses',
        description: 'ADMIN only. Returns a paginated course catalog, including draft and archived courses.',
        operationId: 'listManagedCourses',
        security: adminSecurity,
        parameters: [
          { in: 'query', name: 'search', schema: { type: 'string', maxLength: 100 } },
          { in: 'query', name: 'category', schema: { type: 'string', maxLength: 100 } },
          { in: 'query', name: 'level', schema: { type: 'string', enum: ['all', 'beginner', 'intermediate', 'advanced'], default: 'all' } },
          { in: 'query', name: 'status', schema: { type: 'string', enum: ['all', 'draft', 'published', 'archived'], default: 'all' } },
          { in: 'query', name: 'sort', schema: { type: 'string', enum: ['newest', 'price_asc', 'price_desc'], default: 'newest' } },
          { in: 'query', name: 'page', schema: { type: 'integer', minimum: 1, default: 1 } },
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100, default: 10 } },
        ],
        responses: {
          '200': jsonResponse('Paginated course catalog', { $ref: '#/components/schemas/ManagedCoursePageResponse' }),
          ...adminResponses,
        },
      },
      post: {
        tags: ['Courses'],
        summary: 'Create a course',
        description: 'ADMIN only. The authenticated administrator is assigned as the course teacher.',
        operationId: 'createManagedCourse',
        security: adminSecurity,
        requestBody: jsonBody('CourseManagementInput'),
        responses: {
          '201': jsonResponse('Course created', { $ref: '#/components/schemas/ManagedCourseResponse' }),
          ...adminResponses,
          '409': jsonResponse('Course slug is already in use', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/courses/admin/{id}': {
      patch: {
        tags: ['Courses'],
        summary: 'Update a course',
        description: 'ADMIN only.',
        operationId: 'updateManagedCourse',
        security: adminSecurity,
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: jsonBody('CourseManagementInput'),
        responses: {
          '200': jsonResponse('Course updated', { $ref: '#/components/schemas/ManagedCourseResponse' }),
          ...adminResponses,
          '404': jsonResponse('Course not found', { $ref: '#/components/schemas/ErrorResponse' }),
          '409': jsonResponse('Course slug is already in use', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
      delete: {
        tags: ['Courses'],
        summary: 'Delete a course',
        description: 'ADMIN only. Deletion may be rejected while related course data exists.',
        operationId: 'deleteManagedCourse',
        security: adminSecurity,
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': jsonResponse('Course deleted'),
          ...adminResponses,
          '404': jsonResponse('Course not found', { $ref: '#/components/schemas/ErrorResponse' }),
          '409': jsonResponse('Course has linked enrollment or content data', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/courses/admin/{id}/status': {
      patch: {
        tags: ['Courses'],
        summary: 'Publish or draft a course',
        description: 'ADMIN only.',
        operationId: 'updateManagedCourseStatus',
        security: adminSecurity,
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: jsonBody('CourseStatusUpdateRequest'),
        responses: {
          '200': jsonResponse('Course status updated', { $ref: '#/components/schemas/ManagedCourseResponse' }),
          ...adminResponses,
          '404': jsonResponse('Course not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/check-video': {
      get: {
        tags: ['Lessons'],
        summary: 'Check whether a lesson video link can be played by students',
        description:
          'ADMIN or TEACHER. YouTube links are checked through oEmbed (private, embed-blocked, deleted or wrong links are not accessible). Google Drive links must be shared as "Anyone with the link". Other links get a basic HTTP HEAD check. Response data: { accessible, provider: youtube|drive|other, title?, message, checkFailed? } — checkFailed=true means the result is inconclusive (network error, unexpected status, or a non-YouTube/Drive source) and should only be shown as a warning.',
        operationId: 'checkLessonVideo',
        security: adminSecurity,
        parameters: [
          { in: 'query', name: 'url', required: true, schema: { type: 'string', format: 'uri' } },
        ],
        responses: {
          '200': jsonResponse('Video check result'),
          '400': jsonResponse('Missing, invalid or non-public URL', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Authentication required', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('ADMIN or TEACHER role required', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/lessons/{lessonId}/video-stream-token': {
      post: {
        tags: ['Lessons'],
        summary: 'Issue a short-lived signed stream token for a Google Drive lesson video',
        description:
          'Verifies authentication and course access (enrollment for STUDENT, assignment for TEACHER, or ADMIN), then issues a short-lived HMAC-signed token. When the lesson has a ready protected (HLS AES-128) video, `hls` is true and the token lasts 5 minutes; it must be sent in the `X-Video-Token` header to the `/hls/*` endpoints. Otherwise `hls` is false and the token (15 minutes) is used as the `token` query of `/video-stream`. Send `{ "prefer": "direct" }` when the browser cannot play HLS through MediaSource.',
        operationId: 'createLessonVideoStreamToken',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'lessonId', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { prefer: { type: 'string', enum: ['hls', 'direct'] } },
              },
            },
          },
        },
        responses: {
          '200': jsonResponse('Signed stream token issued: data.token, data.expires_in_seconds, data.hls'),
          '400': jsonResponse('Invalid lesson ID or lesson is not a Google Drive video', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Authentication required', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Not enrolled or not assigned to course', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Lesson not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/lessons/{lessonId}/video-stream': {
      get: {
        tags: ['Lessons'],
        summary: 'Stream a Google Drive lesson video with HTTP Range support',
        description:
          'Authenticates via the short-lived signed query token and proxies byte ranges (200/206 Partial Content) from Google Drive so HTML5 <video> can enforce watch tracking and anti-seek controls.',
        operationId: 'streamLessonGoogleDriveVideo',
        parameters: [
          { in: 'path', name: 'lessonId', required: true, schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'token', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'Full video stream' },
          '206': { description: 'Partial video byte range' },
          '401': jsonResponse('Invalid or expired stream token', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Lesson or Google Drive source not found', { $ref: '#/components/schemas/ErrorResponse' }),
          '502': jsonResponse('Google Drive rejected direct video streaming (private, quota exceeded, or non-video)', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/lessons/{lessonId}/hls/playlist.m3u8': {
      get: {
        tags: ['Lessons'],
        summary: 'HLS playlist of a protected (AES-128 encrypted) lesson video',
        description:
          'Authenticated by the short-lived video token in the `X-Video-Token` header. The playlist only contains relative `key` and `seg/{index}` URIs: no Google Drive links and no key material.',
        operationId: 'getProtectedLessonPlaylist',
        parameters: [
          { in: 'path', name: 'lessonId', required: true, schema: { type: 'string', format: 'uuid' } },
          { in: 'header', name: 'X-Video-Token', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'HLS playlist', content: { 'application/vnd.apple.mpegurl': { schema: { type: 'string' } } } },
          '401': jsonResponse('Invalid or expired video token', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Request from a non-allowed origin', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Lesson not found or protected video not ready', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/lessons/{lessonId}/hls/key': {
      get: {
        tags: ['Lessons'],
        summary: 'AES-128 key of a protected lesson video',
        description: 'Returns the 16-byte key (no-store). Requires a valid `X-Video-Token` for this lesson.',
        operationId: 'getProtectedLessonKey',
        parameters: [
          { in: 'path', name: 'lessonId', required: true, schema: { type: 'string', format: 'uuid' } },
          { in: 'header', name: 'X-Video-Token', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: '16-byte key', content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } },
          '401': jsonResponse('Invalid or expired video token', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Request from a non-allowed origin', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Lesson not found or protected video not ready', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/lessons/{lessonId}/hls/seg/{index}': {
      get: {
        tags: ['Lessons'],
        summary: 'Encrypted segment of a protected lesson video',
        description: 'Proxies one encrypted MPEG-TS segment from Google Drive. Requires a valid `X-Video-Token` for this lesson.',
        operationId: 'getProtectedLessonSegment',
        parameters: [
          { in: 'path', name: 'lessonId', required: true, schema: { type: 'string', format: 'uuid' } },
          { in: 'path', name: 'index', required: true, schema: { type: 'integer', minimum: 0 } },
          { in: 'header', name: 'X-Video-Token', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'Encrypted segment', content: { 'video/mp2t': { schema: { type: 'string', format: 'binary' } } } },
          '401': jsonResponse('Invalid or expired video token', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Request from a non-allowed origin', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Segment not found or protected video not ready', { $ref: '#/components/schemas/ErrorResponse' }),
          '502': jsonResponse('Storage (Google Drive) did not return the segment', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/courses/{courseId}/video-protection': {
      get: {
        tags: ['Lessons'],
        summary: 'Protected-video status of the lessons in a course',
        description:
          'ADMIN or assigned TEACHER. `enabled` is false when Google Drive storage is not configured on the server. Items contain status (pending, processing, ready, failed) and error message only.',
        operationId: 'getCourseVideoProtection',
        security: adminSecurity,
        parameters: [{ in: 'path', name: 'courseId', required: true, schema: { type: 'string' } }],
        responses: {
          '200': jsonResponse('Protection statuses'),
          '401': jsonResponse('Authentication required', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Not assigned to course', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Course not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/lessons/{lessonId}/video-protection/reprocess': {
      post: {
        tags: ['Lessons'],
        summary: 'Re-encrypt the Google Drive video of a lesson',
        description: 'ADMIN or assigned TEACHER. Queues the lesson video for download, HLS segmentation and AES-128 encryption.',
        operationId: 'reprocessLessonVideo',
        security: adminSecurity,
        parameters: [{ in: 'path', name: 'lessonId', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '202': jsonResponse('Queued'),
          '400': jsonResponse('Invalid lesson ID or lesson video is not a Google Drive link', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Authentication required', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Not assigned to course', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Lesson not found', { $ref: '#/components/schemas/ErrorResponse' }),
          '503': jsonResponse('Google Drive storage is not configured', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/video-protection/reprocess-all': {
      post: {
        tags: ['Lessons'],
        summary: 'Re-encrypt every Google Drive lesson video',
        description: 'ADMIN only. Used after switching the Google Drive account that stores encrypted segments. Returns the number of queued lessons.',
        operationId: 'reprocessAllLessonVideos',
        security: adminSecurity,
        responses: {
          '202': jsonResponse('Queued'),
          '401': jsonResponse('Authentication required', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('ADMIN role required', { $ref: '#/components/schemas/ErrorResponse' }),
          '503': jsonResponse('Google Drive storage is not configured', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/courses/{courseId}/topics': {
      get: {
        tags: ['Lessons'],
        summary: 'Get course curriculum and lessons',
        description:
          'Accessible to ADMIN, TEACHER, and enrolled STUDENTs. Students only receive published lessons. Course ID can be a UUID or course slug.',
        operationId: 'getCourseCurriculum',
        security: adminSecurity,
        parameters: [
          {
            in: 'path',
            name: 'courseId',
            required: true,
            schema: { type: 'string' },
            description: 'Course UUID or URL slug.',
          },
        ],
        responses: {
          '200': jsonResponse('Course topics with ordered lessons and materials'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Student is not enrolled or active in this course', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
          '404': jsonResponse('Course not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/lessons/lessons/{lessonId}': {
      get: {
        tags: ['Lessons'],
        summary: 'Get lesson details and materials',
        description:
          'Accessible to ADMIN, TEACHER, and enrolled STUDENTs. Students can only access published lessons for courses they are actively enrolled in.',
        operationId: 'getLessonDetails',
        security: adminSecurity,
        parameters: [
          {
            in: 'path',
            name: 'lessonId',
            required: true,
            schema: { type: 'string', format: 'uuid' },
            description: 'Lesson UUID.',
          },
        ],
        responses: {
          '200': jsonResponse('Lesson details including video URL and learning materials'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden - unenrolled student', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
          '404': jsonResponse('Lesson not found or unpublished', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
        },
      },
    },
    '/api/lessons/courses/{courseId}/lessons': {
      post: {
        tags: ['Lessons'],
        summary: 'Create a lesson in a course (no topic)',
        description:
          'ADMIN or assigned TEACHER only. Creates a lesson attached directly to the course (topic_id null). An optional quiz payload saves the lesson quiz in the same request; if quiz creation fails after the lesson insert, the lesson is removed again.',
        operationId: 'createLessonInCourse',
        security: adminSecurity,
        parameters: [
          {
            in: 'path',
            name: 'courseId',
            required: true,
            schema: { type: 'string' },
            description: 'Course UUID or URL slug.',
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title', 'video_url'],
                properties: {
                  title: { type: 'string', maxLength: 200 },
                  description: { type: 'string', nullable: true, maxLength: 2000 },
                  video_url: { type: 'string', format: 'uri' },
                  status: { type: 'string', enum: ['draft', 'published'], default: 'draft' },
                  quiz: {
                    type: 'object',
                    nullable: true,
                    description: 'Optional quiz saved together with the lesson.',
                    properties: {
                      title: { type: 'string' },
                      questions: {
                        type: 'array',
                        minItems: 1,
                        items: {
                          type: 'object',
                          required: ['content', 'options', 'correct_index'],
                          properties: {
                            content: { type: 'string' },
                            options: { type: 'array', minItems: 2, items: { type: 'string' } },
                            correct_index: { type: 'integer', minimum: 0 },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          '201': jsonResponse('Created lesson (quiz_saved indicates whether the quiz was saved)'),
          '400': jsonResponse('Validation error', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Teacher not assigned to this course', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
        },
      },
    },
    '/api/lessons/lessons/{lessonId}/progress': {
      put: {
        tags: ['Lessons'],
        summary: 'Update student lesson watch progress',
        description:
          'Updates last_position_seconds, watched progress_percent (capped at 99 until exercise completion), and is_completed (set true only upon passing all exercises; completed lessons preserve completion and 100% progress). Optionally backfills missing duration_seconds.',
        operationId: 'updateLessonProgress',
        security: adminSecurity,
        parameters: [
          {
            in: 'path',
            name: 'lessonId',
            required: true,
            schema: { type: 'string', format: 'uuid' },
            description: 'Lesson UUID.',
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['last_position_seconds'],
                properties: {
                  last_position_seconds: { type: 'number', minimum: 0 },
                  progress_percent: { type: 'number', minimum: 0, maximum: 100 },
                  is_completed: { type: 'boolean' },
                  duration_seconds: { type: 'number', minimum: 0 },
                },
              },
            },
          },
        },
        responses: {
          '200': jsonResponse('Updated lesson progress'),
          '400': jsonResponse('Validation error', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/exercises/courses/{courseId}': {
      get: {
        tags: ['Exercises'],
        summary: 'List course-level exercises (lesson_id IS NULL)',
        operationId: 'listCourseExercises',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'courseId', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': jsonResponse('Course-level exercise summaries'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Course not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
      post: {
        tags: ['Exercises'],
        summary: 'Create a course-level exercise',
        operationId: 'createCourseExercise',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'courseId', required: true, schema: { type: 'string' } },
        ],
        requestBody: jsonBody('SaveCourseExerciseRequest'),
        responses: {
          '201': jsonResponse('Created course exercise'),
          '400': jsonResponse('Validation error', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Course not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/exercises/courses/{courseId}/my-attempts': {
      get: {
        tags: ['Exercises'],
        summary: "Student's latest attempt history per exercise in a course (with grading status)",
        operationId: 'getMyAttemptHistory',
        parameters: [
          { in: 'path', name: 'courseId', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': jsonResponse('Student attempt history per exercise'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Course not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/exercises/{exerciseId}': {
      get: {
        tags: ['Exercises'],
        summary: 'Get course-level exercise detail',
        operationId: 'getCourseExerciseDetail',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'exerciseId', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': jsonResponse('Exercise detail with questions'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Exercise not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
      patch: {
        tags: ['Exercises'],
        summary: 'Update a course-level exercise and its questions',
        operationId: 'updateCourseExercise',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'exerciseId', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: jsonBody('SaveCourseExerciseRequest'),
        responses: {
          '200': jsonResponse('Updated exercise detail'),
          '400': jsonResponse('Validation error', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Exercise not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
      delete: {
        tags: ['Exercises'],
        summary: 'Delete a course-level exercise',
        operationId: 'deleteCourseExercise',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'exerciseId', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': jsonResponse('Deleted course exercise'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Exercise not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/exercises/{exerciseId}/submit': {
      post: {
        tags: ['Exercises'],
        summary: 'Submit answers for automatic grading',
        operationId: 'submitCourseExercise',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'exerciseId', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: jsonBody('SubmitCourseExerciseRequest'),
        responses: {
          '200': jsonResponse('Auto-graded exercise result', { $ref: '#/components/schemas/SubmitCourseExerciseResponse' }),
          '400': jsonResponse('Validation error', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Exercise not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/exercises/upload-image': {
      post: {
        tags: ['Exercises'],
        summary: 'Upload question image to Cloudinary',
        operationId: 'uploadExerciseImage',
        security: adminSecurity,
        requestBody: {
          required: true,
          content: {
            'image/png': { schema: { type: 'string', format: 'binary' } },
            'image/jpeg': { schema: { type: 'string', format: 'binary' } },
            'image/webp': { schema: { type: 'string', format: 'binary' } },
            'image/gif': { schema: { type: 'string', format: 'binary' } },
          },
        },
        responses: {
          '201': jsonResponse('Uploaded Cloudinary image URL'),
          '400': jsonResponse('Invalid image format or size', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/exercises/audio-preview-token': {
      post: {
        tags: ['Exercises'],
        summary: 'Issue signed stream token for previewing a Google Drive audio URL',
        operationId: 'createExerciseAudioPreviewToken',
        security: adminSecurity,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['audio_url'],
                properties: { audio_url: { type: 'string' } },
              },
            },
          },
        },
        responses: {
          '200': jsonResponse('Signed audio preview token'),
          '400': jsonResponse('Invalid Google Drive URL', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/exercises/{exerciseId}/questions/{questionId}/audio-stream-token': {
      post: {
        tags: ['Exercises'],
        summary: 'Issue signed stream token for a saved question Google Drive audio URL',
        operationId: 'createQuestionAudioStreamToken',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'exerciseId', required: true, schema: { type: 'string', format: 'uuid' } },
          { in: 'path', name: 'questionId', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': jsonResponse('Signed audio stream token'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Exercise or audio not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/exercises/{exerciseId}/audio-stream-token': {
      post: {
        tags: ['Exercises'],
        summary: 'Resolve the play URL for the exercise-level audio (Listening)',
        description: 'Returns a signed proxied URL for Google Drive audio, or the direct URL for Cloudinary/HTTP audio.',
        operationId: 'createExerciseAudioStreamToken',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'exerciseId', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': jsonResponse('Audio stream URL (proxy token or direct URL)'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Exercise or audio not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/notifications': {
      get: {
        tags: ['Notifications'],
        summary: 'List current user notifications with unread count',
        operationId: 'listNotifications',
        security: adminSecurity,
        responses: {
          '200': jsonResponse('Latest 50 notifications and unread count'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/notifications/read-all': {
      post: {
        tags: ['Notifications'],
        summary: 'Mark all current user notifications as read',
        operationId: 'markAllNotificationsRead',
        security: adminSecurity,
        responses: {
          '200': jsonResponse('All notifications marked read'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/notifications/{notificationId}/read': {
      post: {
        tags: ['Notifications'],
        summary: 'Mark one notification as read',
        operationId: 'markNotificationRead',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'notificationId', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': jsonResponse('Notification marked read'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Notification not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/exercises/{exerciseId}/reading-highlights': {
      get: {
        tags: ['Exercises'],
        summary: "Get the student's saved highlights on the reading passage",
        operationId: 'getReadingHighlights',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'exerciseId', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': jsonResponse('List of highlight ranges (character offsets in reading_passage)'),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Exercise not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
      put: {
        tags: ['Exercises'],
        summary: "Save the student's highlights on the reading passage (upsert)",
        operationId: 'saveReadingHighlights',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'exerciseId', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['highlights'],
                properties: {
                  highlights: {
                    type: 'object',
                    description: "Map of sectionId (or 'default' for legacy passage) to highlight ranges",
                    additionalProperties: {
                      type: 'array',
                      maxItems: 300,
                      items: {
                        type: 'object',
                        required: ['start', 'end'],
                        properties: {
                          start: { type: 'integer', minimum: 0 },
                          end: { type: 'integer', minimum: 1 },
                          color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': jsonResponse('Highlights saved'),
          '400': jsonResponse('Validation error', { $ref: '#/components/schemas/ErrorResponse' }),
          '401': jsonResponse('Unauthorized', { $ref: '#/components/schemas/ErrorResponse' }),
          '403': jsonResponse('Forbidden', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/users': {
      get: {
        tags: ['User Management'],
        summary: 'List and search users',
        description: 'ADMIN only. Returns a paginated profile list. Does not return password hashes.',
        operationId: 'listUsers',
        security: adminSecurity,
        parameters: [
          { in: 'query', name: 'search', schema: { type: 'string' }, description: 'Search name, email, phone number, or nickname.' },
          { in: 'query', name: 'role', schema: { type: 'string', enum: ['ALL', 'STUDENT', 'TEACHER', 'ADMIN'], default: 'ALL' } },
          { in: 'query', name: 'status', schema: { type: 'string', enum: ['ALL', 'open', 'closed', 'active', 'locked', 'pending'], default: 'ALL' }, description: 'open = active + pending, closed = locked. Deactivated (deleted) accounts are never listed.' },
          { in: 'query', name: 'page', schema: { type: 'integer', minimum: 1, default: 1 } },
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100, default: 10 } },
        ],
        responses: {
          '200': jsonResponse('Paginated user profiles', { $ref: '#/components/schemas/UserListResponse' }),
          ...adminResponses,
        },
      },
      post: {
        tags: ['User Management'],
        summary: 'Create a teacher or admin account',
        description: 'ADMIN only. Creates a user through the configured Supabase Auth provider. Password must be at least 8 characters and no more than 72 UTF-8 bytes.',
        operationId: 'createManagedUser',
        security: adminSecurity,
        requestBody: jsonBody('CreateManagedUserRequest'),
        responses: {
          '201': jsonResponse('User created', { $ref: '#/components/schemas/UserResponse' }),
          ...adminResponses,
        },
      },
    },
    '/api/users/export': {
      get: {
        tags: ['User Management'],
        summary: 'Export all users as Excel',
        description:
          'ADMIN only. Exports every user of all roles and statuses (deleted/deactivated accounts excluded) as a formatted .xlsx workbook. Query filters are not applied.',
        operationId: 'exportUsersExcel',
        security: adminSecurity,
        responses: {
          '200': {
            description: 'Excel workbook',
            content: {
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
                schema: { type: 'string', format: 'binary' },
              },
            },
          },
          ...adminResponses,
        },
      },
    },
    '/api/users/seed': {
      post: {
        tags: ['User Management'],
        summary: 'Seed sample users',
        description: 'ADMIN only. Seeds sample data only if the users table is empty.',
        operationId: 'seedUsers',
        security: adminSecurity,
        responses: {
          '200': jsonResponse('Seed result', { $ref: '#/components/schemas/SeedUsersResponse' }),
          ...adminResponses,
        },
      },
    },
    '/api/users/{id}/status': {
      patch: {
        tags: ['User Management'],
        summary: 'Update a user status',
        description: 'ADMIN only. Set status to active, locked, or pending.',
        operationId: 'updateUserStatus',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: jsonBody('UpdateUserStatusRequest'),
        responses: {
          '200': jsonResponse('User status updated', { $ref: '#/components/schemas/UserResponse' }),
          ...adminResponses,
        },
      },
    },
    '/api/users/{id}': {
      delete: {
        tags: ['User Management'],
        summary: 'Delete a user',
        description: 'ADMIN only. Permanently deletes the user profile.',
        operationId: 'deleteUser',
        security: adminSecurity,
        parameters: [
          { in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': jsonResponse('User deleted'),
          ...adminResponses,
        },
      },
    },
    '/api/teachers/admin': {
      get: {
        tags: ['User Management'], summary: 'List teacher accounts', operationId: 'listTeachers', security: adminSecurity,
        parameters: [
          { in: 'query', name: 'search', schema: { type: 'string' } },
          { in: 'query', name: 'status', schema: { type: 'string', enum: ['ALL', 'active', 'locked', 'pending'] }, description: 'Deactivated (deleted) teachers are never listed.' },
          { in: 'query', name: 'page', schema: { type: 'integer', minimum: 1 } },
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100 } },
        ],
        responses: { '200': jsonResponse('Paginated teacher profiles'), ...adminResponses },
      },
      post: {
        tags: ['User Management'], summary: 'Create a teacher account with an initial password', operationId: 'createTeacher', security: adminSecurity,
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['full_name', 'email', 'password'], properties: { full_name: { type: 'string', minLength: 1 }, email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 8, maxLength: 72, format: 'password' }, nickname: { type: 'string' }, phone_number: { type: 'string' }, avatar_url: { type: 'string', format: 'uri' } } } } } },
        responses: { '201': jsonResponse('Teacher profile with status pending: the teacher can sign in with the initial password but must change it first (POST /api/auth/change-password sets status to active)'), ...adminResponses },
      },
    },
    '/api/teachers/admin/{id}': {
      get: { tags: ['User Management'], summary: 'Get teacher details', operationId: 'getTeacher', security: adminSecurity, parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': jsonResponse('Teacher profile'), '404': jsonResponse('Teacher not found'), ...adminResponses } },
      patch: { tags: ['User Management'], summary: 'Edit teacher profile', operationId: 'updateTeacher', security: adminSecurity, parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['full_name'], properties: { full_name: { type: 'string' }, nickname: { type: 'string' }, phone_number: { type: 'string' } } } } } }, responses: { '200': jsonResponse('Updated teacher profile'), ...adminResponses } },
    },
    '/api/teachers/admin/{id}/status': {
      patch: { tags: ['User Management'], summary: 'Change teacher account status', description: 'Setting status to deactivated deletes the teacher: the profile is kept for course history, but sign-in is removed, sessions are revoked, the email and Google identity are released for re-registration, and the account is hidden from admin lists. It cannot be reactivated.', operationId: 'updateTeacherStatus', security: adminSecurity, parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['active', 'locked', 'pending', 'deactivated'] } } } } } }, responses: { '200': jsonResponse('Updated teacher status'), ...adminResponses } },
    },
    '/api/teachers/admin/{id}/activation/resend': {
      post: { tags: ['User Management'], summary: 'Resend teacher activation link', operationId: 'resendTeacherActivation', security: adminSecurity, parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '202': jsonResponse('Activation email queued or sent'), ...adminResponses } },
    },
    '/api/teachers/activation/complete': {
      post: { tags: ['Authentication'], summary: 'Activate a teacher account', operationId: 'activateTeacher', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['token', 'password'], properties: { token: { type: 'string' }, password: { type: 'string', minLength: 8, maxLength: 72 } } } } } }, responses: { '200': jsonResponse('Teacher activated'), ...errorResponses } },
    },
    '/api/teachers/password-reset/request': {
      post: { tags: ['Authentication'], summary: 'Request a teacher password reset link', operationId: 'requestTeacherPasswordReset', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } } } } }, responses: { '200': jsonResponse('Generic response independent of account existence'), ...errorResponses } },
    },
    '/api/teachers/password-reset/complete': {
      post: { tags: ['Authentication'], summary: 'Complete teacher password reset', operationId: 'resetTeacherPassword', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['token', 'password'], properties: { token: { type: 'string' }, password: { type: 'string', minLength: 8, maxLength: 72 } } } } } }, responses: { '200': jsonResponse('Password reset and sessions revoked'), ...errorResponses } },
    },
    '/api/teachers/me': {
      get: { tags: ['Authentication'], summary: 'Get authenticated teacher profile', operationId: 'getTeacherMe', security: [{ bearerAuth: [] }], responses: { '200': jsonResponse('Teacher profile'), ...adminResponses } },
    },
    '/api/auth/register': {
      post: {
        tags: ['Authentication'],
        summary: 'Register a student account',
        description:
          'Creates a pending, unverified PostgreSQL student profile (is_verified = false, status = pending) or reuses an existing pending student profile with the same email (updating profile details, selectedCourseIds, and password, resetting is_verified = false even if previously verified before payment, and returning 202 with verificationRequired = true and savedRegistration so fresh email OTP verification is required). Rejects registration with 409 when an active verified or non-reusable account already exists. Stores bcrypt password hashes in auth_credentials. The role is always assigned server-side as STUDENT; a client-supplied role is ignored.',
        operationId: 'register',
        requestBody: jsonBody('RegisterRequest'),
        responses: {
          '202': jsonResponse('Account created or pending account reused and awaiting email verification', {
            $ref: '#/components/schemas/RegistrationPendingResponse',
          }),
          '409': jsonResponse('Email is already registered', {
            $ref: '#/components/schemas/ErrorResponse',
          }),
          ...errorResponses,
        },
      },
    },
    '/api/auth/register/verification/resend': {
      post: {
        tags: ['Authentication'],
        summary: 'Send or resend a registration verification code',
        description:
          'When eligible, sends a six-digit, one-time code through the configured Resend integration. Codes expire after 10 minutes, allow five failed attempts, and can be resent once per 60 seconds. The status and body are identical for unknown, verified, cooling-down, and eligible addresses; successful provider acceptance does not confirm inbox receipt. A provider delivery failure invalidates the code and returns 503 unless the explicit development-only AUTH_EXPOSE_REGISTRATION_OTP=true fallback is enabled; then developmentOtp is returned for local testing. The value is never returned in production. Requires the registration OTP migration.',
        operationId: 'resendRegistrationOtp',
        requestBody: jsonBody('RegistrationOtpEmailRequest'),
        responses: {
          '202': jsonResponse('Same generic accepted response for all account states; inbox receipt is not confirmed', {
            $ref: '#/components/schemas/MessageResponse',
          }),
          ...errorResponses,
        },
      },
    },
    '/api/auth/register/verification/verify': {
      post: {
        tags: ['Authentication'],
        summary: 'Verify a registration email',
        description:
          'Consumes a valid, unexpired six-digit code and marks the pending account verified (is_verified = true, status = pending). Verification does not authenticate the user or issue tokens; the student proceeds to checkout and must complete SePay payment activation before logging in. All unsuccessful verification states return the same generic 400 response.',
        operationId: 'verifyRegistrationOtp',
        requestBody: jsonBody('RegistrationOtpVerifyRequest'),
        responses: {
          '200': jsonResponse('Email verified; no authentication tokens issued', {
            $ref: '#/components/schemas/RegistrationVerificationResponse',
          }),
          ...errorResponses,
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Authentication'],
        summary: 'Log in',
        description:
          'Wrong email or password returns 401 "Invalid email or password". A correct password for a locked or deactivated account returns 403 with code ACCOUNT_LOCKED.',
        operationId: 'login',
        requestBody: jsonBody('LoginRequest'),
        responses: {
          '200': jsonResponse('Authenticated; refresh token is set as an HttpOnly cookie', {
            $ref: '#/components/schemas/TokenResponse',
          }),
          ...errorResponses,
        },
      },
    },
    '/api/auth/google': {
      get: {
        tags: ['Authentication'],
        summary: 'Start Google OAuth login or signup',
        description:
          'Redirects the browser to Google OAuth. Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and the API callback URL as an authorized redirect URI.',
        operationId: 'startGoogleOAuth',
        responses: {
          '302': { description: 'Redirect to Google authorization' },
          ...errorResponses,
        },
      },
      post: {
        tags: ['Authentication'],
        summary: 'Log in or sign up with a Google token',
        description:
          'Verifies the Google identity and resolves its stable provider subject to one canonical profile. An unlinked existing profile must have independently verified its email before it can be linked; a new Google profile remains pending until payment activates it.',
        operationId: 'loginWithGoogle',
        requestBody: jsonBody('GoogleAuthRequest'),
        responses: {
          '200': jsonResponse('Authenticated; refresh token is set as an HttpOnly cookie', {
            $ref: '#/components/schemas/TokenResponse',
          }),
          ...errorResponses,
        },
      },
    },
    '/api/auth/google/callback': {
      get: {
        tags: ['Authentication'],
        summary: 'Complete Google OAuth login or signup',
        description:
          'Exchanges the authorization code, verifies the Google identity, creates a student profile if needed, issues the login session, and sets HttpOnly session cookies. A short-lived, one-time handoff lets the frontend retrieve the already-issued access token after redirect.',
        operationId: 'completeGoogleOAuth',
        responses: {
          '302': {
            description:
              'Redirect to the frontend after establishing the authenticated session, or back to /login?google_oauth_error=access_denied when Google authorization is cancelled or denied',
          },
          ...errorResponses,
        },
      },
    },
    '/api/auth/google/session': {
      post: {
        tags: ['Authentication'],
        summary: 'Complete Google login session handoff',
        description:
          'Consumes a short-lived, one-time HttpOnly handoff cookie created by the successful Google OAuth callback and returns its existing access token. This endpoint does not issue or rotate tokens.',
        operationId: 'consumeGoogleLoginHandoff',
        responses: {
          '200': jsonResponse('Existing Google login access token and user returned', {
            $ref: '#/components/schemas/TokenResponse',
          }),
          ...errorResponses,
        },
      },
    },
    '/api/auth/google/identity': {
      post: {
        tags: ['Authentication'],
        summary: 'Verify Google identity for registration form prefilling',
        description:
          'Verifies the Google token and returns the verified email, display name, and avatar URL. It does not create an account or issue an application session.',
        operationId: 'getGoogleIdentity',
        requestBody: jsonBody('GoogleAuthRequest'),
        responses: {
          '200': jsonResponse('Verified Google profile details', {
            $ref: '#/components/schemas/GoogleIdentityResponse',
          }),
          ...errorResponses,
        },
      },
    },
    '/api/auth/refresh': {
      post: {
        tags: ['Authentication'],
        summary: 'Rotate the refresh token',
        description:
          'Only an explicit refresh request may rotate an existing session. The endpoint verifies the presented HttpOnly refresh cookie, its expiration, and active server-side session before rotating the cookie and returning a new access token. Reuse of an old refresh token revokes the session. This is session renewal, not login.',
        operationId: 'refresh',
        security: [{ refreshCookie: [] }],
        responses: {
          '200': jsonResponse('Refresh token rotated; new cookie and access token issued', {
            $ref: '#/components/schemas/TokenResponse',
          }),
          ...errorResponses,
        },
      },
    },
    '/api/auth/logout': {
      post: {
        tags: ['Authentication'],
        summary: 'Log out the current session',
        description:
          'Revokes the associated session immediately and clears the refresh cookie. If the access token has expired, the current refresh cookie can be used instead.',
        operationId: 'logout',
        security: [{ bearerAuth: [] }, { refreshCookie: [] }],
        responses: {
          '204': { description: 'Session revoked and refresh cookie cleared' },
          ...errorResponses,
        },
      },
    },
    '/api/auth/forgot-password': {
      post: {
        tags: ['Authentication'],
        summary: 'Request a temporary password',
        description:
          'Validates the account email, generates a cryptographically secure temporary password, and emails it through Resend. Admin accounts are updated through Supabase Auth; PostgreSQL-authenticated accounts receive an updated bcrypt hash. Active sessions are revoked. The response is generic and never includes the password.',
        operationId: 'forgotPassword',
        requestBody: jsonBody('ForgotPasswordRequest'),
        responses: {
          '200': jsonResponse('Generic response; the temporary password is sent only by email', {
            $ref: '#/components/schemas/ForgotPasswordResponse',
          }),
          ...errorResponses,
        },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Authentication'],
        summary: 'Get the current user',
        operationId: 'currentUser',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': jsonResponse('Public user fields only', {
            $ref: '#/components/schemas/CurrentUserResponse',
          }),
          ...errorResponses,
        },
      },
    },
    '/api/payment/orders': {
      post: {
        tags: ['Payments'],
        summary: 'Create or reuse a pending course payment order for the signed-in user',
        operationId: 'createPaymentOrder',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['courseId'],
                properties: {
                  courseId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
        responses: {
          '201': jsonResponse('Pending order created or reused with SePay checkout payload'),
          '404': jsonResponse('Course or student profile not found', { $ref: '#/components/schemas/ErrorResponse' }),
          '409': jsonResponse('Student is already enrolled in this course', { $ref: '#/components/schemas/ErrorResponse' }),
          '422': jsonResponse('Course pricing is invalid', { $ref: '#/components/schemas/ErrorResponse' }),
          ...errorResponses,
        },
      },
    },
    '/api/payment/orders/guest': {
      post: {
        tags: ['Payments'],
        summary: 'Create or reuse a pending course order for a verified pre-login STUDENT email',
        description: 'Validates against PostgreSQL/Supabase that email belongs to an email-verified STUDENT account (status pending or active) without trusting client sessionStorage. Enforces trusted Origin and rate limits.',
        operationId: 'createGuestPaymentOrder',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['courseId', 'email'],
                properties: {
                  courseId: { type: 'string', format: 'uuid' },
                  email: { type: 'string', format: 'email' },
                },
              },
            },
          },
        },
        responses: {
          ...errorResponses,
          '201': jsonResponse('Pending order created or reused with SePay checkout payload'),
          '403': jsonResponse('Email is not verified or Origin is not allowed', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Course or student profile not found', { $ref: '#/components/schemas/ErrorResponse' }),
          '409': jsonResponse('Student is already enrolled in this course', { $ref: '#/components/schemas/ErrorResponse' }),
          '422': jsonResponse('Course pricing is invalid', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/payment/orders/{orderId}': {
      get: {
        tags: ['Payments'],
        summary: 'Get authenticated student order status and course details',
        operationId: 'getPaymentOrderStatus',
        security: [{ bearerAuth: [] }],
        parameters: [{ in: 'path', name: 'orderId', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          ...errorResponses,
          '200': jsonResponse('Order status payload (pending orders include paymentInformation when SePay bank details are configured)'),
          '403': jsonResponse('Order belongs to another user', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Order not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/payment/orders/{orderId}/public': {
      get: {
        tags: ['Payments'],
        summary: 'Get public order status for pre-login checkout/success polling',
        operationId: 'getPublicPaymentOrderStatus',
        parameters: [{ in: 'path', name: 'orderId', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          ...errorResponses,
          '200': jsonResponse('Public order status payload (pending orders include paymentInformation when SePay bank details are configured)'),
          '404': jsonResponse('Order not found', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/payment/orders/{orderId}/events': {
      get: {
        tags: ['Payments'],
        summary: 'Subscribe to Server-Sent Events for authenticated student order status changes',
        operationId: 'streamPaymentOrderStatus',
        security: [{ bearerAuth: [] }],
        parameters: [{ in: 'path', name: 'orderId', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          ...errorResponses,
          '200': { description: 'SSE event stream for order status updates' },
        },
      },
    },
    '/api/payment/sepay-webhook': {
      post: {
        tags: ['Payments'],
        summary: 'SePay Hosted Gateway IPN webhook',
        description: 'Authenticated via X-Secret-Key header. Atomically confirms payment, activates the student profile (status = active), and upserts course enrollment via confirm_course_order_payment RPC.',
        operationId: 'sepayWebhook',
        responses: {
          ...errorResponses,
          '200': jsonResponse('Webhook acknowledged'),
          '401': jsonResponse('Invalid X-Secret-Key', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Order not found', { $ref: '#/components/schemas/ErrorResponse' }),
          '422': jsonResponse('Invalid payment state, currency, or amount', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/payment/sepay-bank-webhook': {
      post: {
        tags: ['Payments'],
        summary: 'SePay Direct Bank Transfer VietQR webhook',
        description: 'Authenticated via X-SePay-Timestamp and X-SePay-Signature HMAC-SHA256 over raw body. Correlates orders strictly via persisted provider_order_id (e.g. PAY...) or transfer_content (DH{orderId}), atomically confirms payment, activates the student profile (status = active), and upserts course enrollment.',
        operationId: 'sepayBankWebhook',
        responses: {
          ...errorResponses,
          '200': jsonResponse('Bank transfer notification processed'),
          '401': jsonResponse('Invalid SePay HMAC signature or stale timestamp', { $ref: '#/components/schemas/ErrorResponse' }),
          '404': jsonResponse('Order not found', { $ref: '#/components/schemas/ErrorResponse' }),
          '409': jsonResponse('Ambiguous order match or bank transaction conflict', { $ref: '#/components/schemas/ErrorResponse' }),
          '422': jsonResponse('Invalid account, amount, reference, or transfer direction', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/payment/admin/orders': {
      get: {
        tags: ['Payment Management'],
        summary: 'List payment orders with filters',
        description: 'ADMIN only. Returns paginated course orders with student, course, and enrollment details.',
        operationId: 'listAdminPaymentOrders',
        security: adminSecurity,
        parameters: [
          { in: 'query', name: 'search', schema: { type: 'string' }, description: 'Search student name, email, course title, or transfer content.' },
          { in: 'query', name: 'status', schema: { type: 'string', enum: ['ALL', 'pending', 'paid', 'failed', 'expired', 'cancelled'], default: 'ALL' } },
          { in: 'query', name: 'enrollment', schema: { type: 'string', enum: ['ALL', 'has_enrollment', 'missing_enrollment'], default: 'ALL' } },
          { in: 'query', name: 'dateFrom', schema: { type: 'string', format: 'date-time' } },
          { in: 'query', name: 'dateTo', schema: { type: 'string', format: 'date-time' } },
          { in: 'query', name: 'page', schema: { type: 'integer', minimum: 1, default: 1 } },
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { in: 'query', name: 'sortBy', schema: { type: 'string', enum: ['created_at', 'paid_at', 'amount', 'student_name', 'course_title'], default: 'created_at' } },
          { in: 'query', name: 'sortOrder', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
        ],
        responses: {
          '200': jsonResponse('Paginated payment orders', { $ref: '#/components/schemas/PaginatedAdminPaymentOrdersResponse' }),
          ...adminResponses,
        },
      },
    },
    '/api/payment/admin/orders/{orderId}': {
      get: {
        tags: ['Payment Management'],
        summary: 'Get payment order detail',
        description: 'ADMIN only. Returns a single order with full student, course, and enrollment information.',
        operationId: 'getAdminPaymentOrderDetail',
        security: adminSecurity,
        parameters: [{ in: 'path', name: 'orderId', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': jsonResponse('Payment order detail', { $ref: '#/components/schemas/AdminPaymentOrderResponse' }),
          '404': jsonResponse('Order not found', { $ref: '#/components/schemas/ErrorResponse' }),
          ...adminResponses,
        },
      },
      post: {
        tags: ['Payment Management'],
        summary: 'Reconcile enrollment for a paid order',
        description: 'ADMIN only. If the order is paid but has no enrollment, creates the enrollment and activates the student profile. Does not re-verify the payment with SePay.',
        operationId: 'reconcileAdminPaymentOrder',
        security: adminSecurity,
        parameters: [{ in: 'path', name: 'orderId', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': jsonResponse('Reconciliation result', { $ref: '#/components/schemas/ReconcileOrderResponse' }),
          '404': jsonResponse('Order not found', { $ref: '#/components/schemas/ErrorResponse' }),
          ...adminResponses,
        },
      },
    },
    '/api/uploads/image': {
      post: {
        tags: ['Uploads'],
        summary: 'Upload a single image to Cloudinary',
        description: 'ADMIN or TEACHER only. Accepts multipart/form-data with field "file" (JPG, PNG, WebP, GIF, max 7MB) and optional "folder".',
        operationId: 'uploadSingleImage',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['file'],
                properties: {
                  file: { type: 'string', format: 'binary' },
                  folder: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          ...adminResponses,
          '201': jsonResponse('Uploaded image metadata', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/uploads/images': {
      post: {
        tags: ['Uploads'],
        summary: 'Upload multiple images to Cloudinary',
        description: 'ADMIN or TEACHER only. Accepts multipart/form-data with field "files" (up to 10 images, max 7MB each) and optional "folder".',
        operationId: 'uploadMultipleImages',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['files'],
                properties: {
                  files: { type: 'array', items: { type: 'string', format: 'binary' } },
                  folder: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          ...adminResponses,
          '201': jsonResponse('Uploaded images metadata', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
    '/api/uploads/audio': {
      post: {
        tags: ['Uploads'],
        summary: 'Upload a single audio file to Cloudinary',
        description: 'ADMIN or TEACHER only. Accepts multipart/form-data with field "file" (audio/*, max 10MB) and optional "folder".',
        operationId: 'uploadSingleAudio',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['file'],
                properties: {
                  file: { type: 'string', format: 'binary' },
                  folder: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          ...adminResponses,
          '201': jsonResponse('Uploaded audio metadata', { $ref: '#/components/schemas/ErrorResponse' }),
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Use the accessToken returned by successful login or explicit refresh.',
      },
      refreshCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'english_learning_platform_refresh',
        description:
          'Set automatically by the API as an HttpOnly cookie after login or successful email verification; browser requests must include credentials.',
      },
    },
    schemas: {
      Course: {
        type: 'object',
        required: ['id', 'title', 'status'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          title: { type: 'string' },
          description: { type: 'string', nullable: true },
          thumbnail_url: { type: 'string', format: 'uri', nullable: true },
          status: { type: 'string' },
          teacher: {
            type: 'object',
            nullable: true,
            properties: {
              id: { type: 'string', format: 'uuid' },
              full_name: { type: 'string' },
              avatar_url: { type: 'string', format: 'uri', nullable: true },
            },
          },
          ManagedCourse: {
            type: 'object',
            required: [
              'id', 'title', 'slug', 'category', 'level', 'target_audience', 'price',
              'total_lessons', 'status', 'teacher_id', 'created_at', 'updated_at',
            ],
            properties: {
              lesson_count: { type: 'integer' },
              exercise_count: { type: 'integer' },
              id: { type: 'string', format: 'uuid' },
              title: { type: 'string', maxLength: 200 },
              slug: { type: 'string', maxLength: 180 },
              description: { type: 'string', nullable: true },
              category: { type: 'string', maxLength: 100 },
              level: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
              target_audience: { type: 'string', maxLength: 500 },
              price: { type: 'number', minimum: 0 },
              discounted_price: { type: 'number', minimum: 0, nullable: true },
              total_lessons: { type: 'integer', minimum: 0 },
              thumbnail_url: { type: 'string', format: 'uri', nullable: true },
              status: { type: 'string', enum: ['draft', 'published', 'archived'] },
              teacher_id: { type: 'string', format: 'uuid' },
              created_at: { type: 'string', format: 'date-time' },
              updated_at: { type: 'string', format: 'date-time' },
            },
          },
          TeachingCoursesResponse: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              data: { type: 'array', items: { $ref: '#/components/schemas/ManagedCourse' } },
            },
          },
          ManagedCourseResponse: {
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: { $ref: '#/components/schemas/ManagedCourse' },
            },
          },
          CourseMonthlyStatisticsResponse: {
            type: 'object',
            required: ['success', 'data'],
            properties: {
              success: { type: 'boolean', example: true },
              data: {
                type: 'object',
                required: ['month', 'enrolledStudents', 'revenue'],
                properties: {
                  month: { type: 'string', example: '2026-12' },
                  enrolledStudents: { type: 'integer', minimum: 0 },
                  revenue: { type: 'number', minimum: 0, description: 'VND' },
                },
              },
            },
          },
          ManagedCoursePageResponse: {
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: { type: 'array', items: { $ref: '#/components/schemas/ManagedCourse' } },
              pagination: {
                type: 'object',
                properties: {
                  page: { type: 'integer' },
                  limit: { type: 'integer' },
                  total: { type: 'integer' },
                  totalPages: { type: 'integer' },
                },
              },
            },
          },
          CourseManagementInput: {
            type: 'object',
            required: [
              'title', 'slug', 'category', 'level', 'target_audience', 'price',
              'total_lessons', 'status',
            ],
            properties: {
              title: { type: 'string', minLength: 1, maxLength: 200 },
              slug: { type: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', maxLength: 180 },
              description: { type: 'string', nullable: true },
              category: { type: 'string', minLength: 1, maxLength: 100 },
              level: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
              target_audience: { type: 'string', minLength: 1, maxLength: 500 },
              price: { type: 'number', minimum: 0, maximum: 99999999 },
              discounted_price: { type: 'number', minimum: 0, nullable: true },
              total_lessons: { type: 'integer', minimum: 0, maximum: 100000 },
              thumbnail_url: { type: 'string', format: 'uri', nullable: true },
              status: { type: 'string', enum: ['published', 'archived'] },
              teacher_ids: {
                type: 'array',
                items: { type: 'string', format: 'uuid' },
                description: 'Danh sách ID profile vai trò TEACHER được phân công phụ trách khóa học (1..n). Bỏ trống trường này khi cập nhật thì giữ nguyên phân công cũ; khi tạo mới nếu bỏ trống thì gán tài khoản admin tạo khóa.',
              },
            },
          },
          CourseStatusUpdateRequest: {
            type: 'object',
            required: ['status'],
            properties: { status: { type: 'string', enum: ['published', 'archived'] } },
          },
        },
      },
      MissingCoursesResponse: {
        type: 'object',
        required: ['success', 'message', 'missingIds'],
        properties: {
          success: { type: 'boolean', example: false },
          message: { type: 'string' },
          missingIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['fullName', 'dateOfBirth', 'email', 'phoneNumber', 'password', 'confirmPassword'],
        properties: {
          fullName: { type: 'string', minLength: 1, maxLength: 120, example: 'Nguyễn Minh Anh' },
          dateOfBirth: { type: 'string', format: 'date', example: '2000-01-15' },
          email: { type: 'string', format: 'email', maxLength: 254, example: 'learner@example.com' },
          phoneNumber: {
            type: 'string',
            maxLength: 32,
            pattern: '^\\+?[0-9\\s().-]+$',
            description: 'Phone number containing 10 or 11 digits.',
            example: '+84 912 345 678',
          },
          googleAccessToken: {
            type: 'string',
            description: 'Optional short-lived Google token for registration only. The server validates it and retrieves allowed People API fields.',
          },
          password: {
            type: 'string',
            minLength: 8,
            maxLength: 72,
            description: 'At least 8 characters and no more than 72 UTF-8 bytes.',
            example: 'a-long-example-password',
          },
          confirmPassword: {
            type: 'string',
            minLength: 8,
            maxLength: 72,
            description: 'Must match password.',
            example: 'a-long-example-password',
          },
          selectedCourseIds: {
            type: 'array',
            maxItems: 50,
            uniqueItems: true,
            items: { type: 'string', format: 'uuid' },
            description: 'Optional. Every ID must refer to a published course. IDs are stored in the private pending registration details and do not enroll the user.',
          },
        },
      },
      RegistrationPendingResponse: {
        type: 'object',
        required: ['success', 'message', 'data'],
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string' },
          data: {
            type: 'object',
            required: ['verificationRequired', 'email', 'selectedCourseIds'],
            properties: {
              verificationRequired: { type: 'boolean' },
              email: { type: 'string', format: 'email' },
              selectedCourseIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
              reusedExistingAccount: { type: 'boolean' },
              savedRegistration: {
                type: 'object',
                properties: {
                  fullName: { type: 'string' },
                  dateOfBirth: { type: 'string', format: 'date', nullable: true },
                  phoneNumber: { type: 'string', nullable: true },
                  selectedCourseIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
                },
              },
            },
          },
        },
      },
      RegistrationOtpEmailRequest: {
        type: 'object',
        required: ['email'],
        properties: {
          email: {
            type: 'string',
            format: 'email',
            maxLength: 254,
            example: 'learner@example.com',
          },
        },
      },
      RegistrationOtpVerifyRequest: {
        type: 'object',
        required: ['email', 'otp'],
        properties: {
          email: {
            type: 'string',
            format: 'email',
            maxLength: 254,
            example: 'learner@example.com',
          },
          otp: { type: 'string', pattern: '^\\d{6}$', example: '042615' },
        },
      },
      MessageResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string' },
          developmentOtp: {
            type: 'string',
            pattern: '^\\d{6}$',
            description: 'Included only when NODE_ENV=development and AUTH_EXPOSE_REGISTRATION_OTP=true.',
          },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email', example: 'learner@example.com' },
          password: { type: 'string', format: 'password', example: 'your-account-password' },
          rememberMe: {
            type: 'boolean',
            description: 'When true, keeps the refresh cookie for seven days; otherwise it lasts for the browser session.',
            default: true,
          },
        },
      },
      GoogleAuthRequest: {
        type: 'object',
        description: 'Provide one valid Google or Supabase token accepted by the selected flow.',
        properties: {
          credential: { type: 'string', description: 'Google Identity Services credential.' },
          idToken: { type: 'string', description: 'Google ID token.' },
          accessToken: { type: 'string', description: 'Google OAuth access token.' },
          supabaseToken: { type: 'string', description: 'Supabase access token issued by Google OAuth.' },
        },
        anyOf: [
          { required: ['credential'] },
          { required: ['idToken'] },
          { required: ['accessToken'] },
          { required: ['supabaseToken'] },
        ],
      },
      GoogleIdentityResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: {
            type: 'object',
            required: ['email', 'fullName', 'avatarUrl', 'phoneNumber', 'dateOfBirth'],
            properties: {
              email: { type: 'string', format: 'email' },
              fullName: { type: 'string' },
              avatarUrl: { type: 'string', format: 'uri', nullable: true },
              phoneNumber: { type: 'string', nullable: true },
              dateOfBirth: { type: 'string', format: 'date', nullable: true },
            },
          },
        },
      },
      ForgotPasswordRequest: {
        type: 'object',
        required: ['email'],
        properties: {
          email: { type: 'string', format: 'email', example: 'learner@example.com' },
        },
      },
      UserProfile: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          email: { type: 'string', format: 'email' },
          full_name: { type: 'string' },
          nickname: { type: 'string', nullable: true },
          phone_number: { type: 'string', nullable: true },
          role: { type: 'string', enum: ['STUDENT', 'TEACHER', 'ADMIN'] },
          avatar_url: { type: 'string', nullable: true },
          status: { type: 'string', enum: ['active', 'locked', 'pending'] },
          is_verified: { type: 'boolean' },
          created_at: { type: 'string', format: 'date-time' },
          updated_at: { type: 'string', format: 'date-time' },
        },
      },
      UserResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean' },
          message: { type: 'string' },
          data: { $ref: '#/components/schemas/UserProfile' },
        },
      },
      UserListResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean' },
          data: { type: 'array', items: { $ref: '#/components/schemas/UserProfile' } },
          pagination: {
            type: 'object',
            properties: {
              page: { type: 'integer' },
              limit: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
            },
          },
        },
      },
      CreateManagedUserRequest: {
        type: 'object',
        required: ['full_name', 'email', 'role', 'password'],
        properties: {
          full_name: { type: 'string', minLength: 1 },
          nickname: { type: 'string' },
          email: { type: 'string', format: 'email' },
          phone_number: { type: 'string' },
          role: { type: 'string', enum: ['TEACHER', 'ADMIN'] },
          password: { type: 'string', minLength: 8, maxLength: 72, format: 'password' },
          avatar_url: { type: 'string', format: 'uri' },
        },
      },
      UpdateUserStatusRequest: {
        type: 'object',
        required: ['status'],
        properties: {
          status: { type: 'string', enum: ['active', 'locked', 'pending'] },
        },
      },
      SeedUsersResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean' },
          message: { type: 'string' },
          data: {
            type: 'object',
            properties: {
              inserted: { type: 'integer' },
              message: { type: 'string' },
            },
          },
        },
      },
      PublicUser: {
        type: 'object',
        required: [
          'id', 'email', 'full_name', 'nickname', 'phone_number', 'avatar_url',
          'role', 'status', 'is_verified',
        ],
        properties: {
          id: { type: 'string', format: 'uuid' },
          email: { type: 'string', format: 'email' },
          full_name: { type: 'string' },
          nickname: { type: 'string', nullable: true },
          phone_number: { type: 'string', nullable: true },
          avatar_url: { type: 'string', nullable: true },
          role: { type: 'string', enum: ['STUDENT', 'TEACHER', 'ADMIN'] },
          status: { type: 'string', enum: ['active', 'locked', 'pending', 'deactivated'] },
          is_verified: { type: 'boolean' },
        },
      },
      TokenResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: {
            type: 'object',
            properties: {
              accessToken: { type: 'string', description: '30-minute bearer access JWT.' },
              user: { $ref: '#/components/schemas/PublicUser' },
            },
          },
        },
      },
      RegistrationVerificationResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: {
            type: 'object',
            properties: { verified: { type: 'boolean', example: true } },
          },
        },
      },
      CurrentUserResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: { $ref: '#/components/schemas/PublicUser' },
        },
      },
      AdminPaymentOrder: {
        type: 'object',
        required: ['orderId', 'studentId', 'studentName', 'studentEmail', 'courseId', 'courseTitle', 'amount', 'currency', 'status', 'transferContent', 'createdAt', 'enrollmentStatus', 'needsAttention'],
        properties: {
          orderId: { type: 'string', format: 'uuid' },
          studentId: { type: 'string', format: 'uuid' },
          studentName: { type: 'string' },
          studentEmail: { type: 'string', format: 'email' },
          studentPhone: { type: 'string', nullable: true },
          courseId: { type: 'string', format: 'uuid' },
          courseTitle: { type: 'string' },
          courseSlug: { type: 'string', nullable: true },
          amount: { type: 'number' },
          currency: { type: 'string' },
          status: { type: 'string', enum: ['pending', 'paid', 'failed', 'expired', 'cancelled'] },
          transferContent: { type: 'string' },
          providerTransactionId: { type: 'string', nullable: true },
          providerOrderId: { type: 'string', nullable: true },
          paidAt: { type: 'string', format: 'date-time', nullable: true },
          expiredAt: { type: 'string', format: 'date-time', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          enrollmentStatus: { type: 'string', enum: ['active', 'completed', 'cancelled'], nullable: true },
          enrollmentId: { type: 'string', format: 'uuid', nullable: true },
          needsAttention: { type: 'boolean' },
        },
      },
      PaginatedAdminPaymentOrdersResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: { type: 'array', items: { $ref: '#/components/schemas/AdminPaymentOrder' } },
          pagination: {
            type: 'object',
            properties: {
              page: { type: 'integer' },
              limit: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
            },
          },
        },
      },
      AdminPaymentOrderResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: { $ref: '#/components/schemas/AdminPaymentOrder' },
        },
      },
      ReconcileOrderResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string' },
          data: {
            type: 'object',
            properties: {
              orderId: { type: 'string', format: 'uuid' },
              status: { type: 'string' },
              enrollmentCreated: { type: 'boolean' },
              enrollmentId: { type: 'string', format: 'uuid', nullable: true },
              enrollmentStatus: { type: 'string', nullable: true },
            },
          },
        },
      },
      SaveCourseExerciseRequest: {
        type: 'object',
        required: ['title', 'questions'],
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 200 },
          description: { type: 'string', nullable: true, maxLength: 2000 },
          time_limit_minutes: { type: 'integer', minimum: 1, maximum: 600, nullable: true },
          due_date: { type: 'string', format: 'date-time', nullable: true, description: 'Optional submission deadline; submissions after this count as late' },
          audio_url: { type: 'string', nullable: true, description: 'Exercise-level audio for Listening (Cloudinary direct URL or Google Drive share link)' },
          reading_passage: { type: 'string', nullable: true, maxLength: 20000, description: 'Reading passage for Reading exercises; students can highlight it while doing' },
          sections: {
            type: 'array',
            maxItems: 20,
            description: 'Listening/Reading parts. Questions belong to a part through section_id.',
            items: {
              type: 'object',
              required: ['kind'],
              properties: {
                id: { type: 'string' },
                kind: { type: 'string', enum: ['listening', 'reading'] },
                title: { type: 'string' },
                audio_url: { type: 'string', description: 'Required for listening parts' },
                reading_passage: { type: 'string', maxLength: 20000, description: 'Required for reading parts' },
                position: {
                  type: 'integer',
                  minimum: 0,
                  maximum: 1000,
                  description: 'Number of standalone questions (not in any part) placed before this part. Omitted = 0 (top of the exercise).',
                },
              },
            },
          },
          max_score: { type: 'number', minimum: 0.1, maximum: 1000, default: 10 },
          status: { type: 'string', enum: ['draft', 'published', 'archived'], default: 'published' },
          questions: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              required: ['question_type', 'content'],
              properties: {
                question_type: { type: 'string', enum: ['multiple_choice', 'fill_blank', 'matching', 'reorder', 'speaking', 'writing'] },
                content: { type: 'string' },
                points: { type: 'number', minimum: 0.01, maximum: 100, default: 1 },
                image_url: { type: 'string', description: 'Optional Cloudinary/HTTP image URL (multiple_choice / writing prompt attachment)' },
                audio_url: { type: 'string', description: 'Optional audio URL (multiple_choice / fill_blank; Google Drive share link or direct URL)' },
                speaking_text: { type: 'string', description: 'Speaking prompt below the question title (content).' },
                prompt_note: { type: 'string', description: 'Optional cue card excluded from scoring.' },
                sample_audio_url: { type: 'string' },
                grading_keywords: { type: 'array', items: { type: 'string' }, description: 'Visible Speaking words or phrases. Each distinct entry carries equal credit. Omit for teacher review.' },
                allow_multiple: { type: 'boolean', default: false },
                options: { type: 'array', items: { type: 'string' } },
                correct_indices: { type: 'array', items: { type: 'integer', minimum: 0 } },
                correct_answer_translation: { type: 'string', description: 'Optional Vietnamese translation of the correct answer shown in student review' },
                case_sensitive: { type: 'boolean', default: false },
                blanks: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      accepted_answers: { type: 'array', items: { type: 'string' } },
                      translations: { type: 'array', items: { type: 'string' }, description: 'Optional Vietnamese translations aligned with accepted_answers' },
                    },
                  },
                },
                word_limit_min: { type: 'integer', minimum: 1, maximum: 2000, description: 'writing: minimum word count' },
                word_limit_max: { type: 'integer', minimum: 1, maximum: 2000, description: 'writing: maximum word count' },
              },
            },
          },
        },
      },
      SubmitCourseExerciseResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean' },
          data: {
            type: 'object',
            properties: {
              exercise_id: { type: 'string', format: 'uuid' },
              total_questions: { type: 'integer' },
              correct_count: { type: 'integer' },
              score_percent: { type: 'number' },
              earned_points: { type: 'number' },
              max_points: { type: 'number' },
              passed: { type: 'boolean' },
              attempt_saved: { type: 'boolean' },
              results: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    question_id: { type: 'string' },
                    question_type: { type: 'string' },
                    is_correct: { type: 'boolean' },
                    pending_review: { type: 'boolean' },
                    earned_points: { type: 'number' },
                    max_points: { type: 'number' },
                    correct_pairs: { type: 'object', additionalProperties: { type: 'string' }, description: 'Matching answer key by left and right item ID, returned after submission.' },
                    correct_tokens: { type: 'array', items: { type: 'string' }, description: 'Correct sequence for a reorder question after submission.' },
                    correct_indices: { type: 'array', items: { type: 'integer' } },
                    accepted_answers_per_blank: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
                    accepted_answer_translations_per_blank: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
                    correct_answer_translation: { type: 'string' },
                    word_count: { type: 'integer' },
                  },
                },
              },
            },
          },
        },
      },
      SubmitCourseExerciseRequest: {
        type: 'object',
        required: ['answers'],
        properties: {
          answers: {
            type: 'array',
            items: {
              type: 'object',
              required: ['question_id'],
              properties: {
                question_id: { type: 'string', format: 'uuid' },
                selected_indices: { type: 'array', items: { type: 'integer', minimum: 0 } },
                blank_answers: { type: 'array', items: { type: 'string' } },
                matching_pairs: { type: 'object', additionalProperties: { type: 'string' } },
                ordered_tokens: { type: 'array', items: { type: 'string' } },
                audio_url: { type: 'string', description: 'Speaking recording URL.' },
                transcript: { type: 'string', description: 'Browser transcript. Missing transcript, recording or keywords triggers teacher review.' },
                text_content: { type: 'string', description: 'writing: essay text; creates a pending_review submission for teacher grading' },
              },
            },
          },
        },
      },
      ApiResponse: {
        type: 'object',
        properties: { success: { type: 'boolean' }, message: { type: 'string' } },
      },
      ForgotPasswordResponse: {
        type: 'object',
        required: ['success', 'message'],
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string', example: 'If the account is registered, password recovery instructions have been sent to the email.' },
        },
      },
      ...workshopOpenApiSchemas,
      ErrorResponse: {
        type: 'object',
        required: ['message'],
        properties: { message: { type: 'string' } },
      },
    },
  },
} as const
