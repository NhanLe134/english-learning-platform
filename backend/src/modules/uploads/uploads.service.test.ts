import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import type { getCloudinary } from '../../config/cloudinary.js'
import { UploadRequestError } from './uploads.errors.js'
import { MAX_IMAGE_FILE_BYTES, UploadsService } from './uploads.service.js'

const service = new UploadsService()

function createMockCloudinary(result: {
  error?: { message: string }
  response?: {
    secure_url: string
    public_id: string
    width: number
    height: number
    format: string
    bytes: number
  }
}) {
  return (() =>
    ({
      uploader: {
        upload_stream(
          _options: Record<string, unknown>,
          callback: (err: unknown, res: unknown) => void
        ) {
          const stream = new EventEmitter() as EventEmitter & { end: (buf: Buffer) => void }
          stream.end = () => {
            queueMicrotask(() => {
              callback(result.error ?? null, result.response)
            })
          }
          return stream
        },
      },
    }) as unknown as ReturnType<typeof getCloudinary>)
}

test('uploadsService.uploadImage rejects missing or empty files', async () => {
  await assert.rejects(
    () => service.uploadImage(undefined, 'courses'),
    (error: unknown) =>
      error instanceof UploadRequestError && error.status === 400
  )

  await assert.rejects(
    () =>
      service.uploadImage(
        { buffer: Buffer.alloc(0), mimetype: 'image/png', size: 0 },
        'courses'
      ),
    (error: unknown) =>
      error instanceof UploadRequestError && error.status === 400
  )
})

test('uploadsService.uploadImage rejects invalid image MIME types', async () => {
  await assert.rejects(
    () =>
      service.uploadImage(
        { buffer: Buffer.from('not-an-image'), mimetype: 'application/pdf', size: 12 },
        'exercises'
      ),
    (error: unknown) =>
      error instanceof UploadRequestError && error.status === 400
  )
})

test('uploadsService.uploadImage rejects oversized files (> 7MB)', async () => {
  const oversized = MAX_IMAGE_FILE_BYTES + 1
  await assert.rejects(
    () =>
      service.uploadImage(
        { buffer: Buffer.alloc(10), mimetype: 'image/jpeg', size: oversized },
        'exercises'
      ),
    (error: unknown) =>
      error instanceof UploadRequestError && error.status === 413
  )
})

test('uploadsService.uploadImage returns Cloudinary metadata on success', async () => {
  const mockFactory = createMockCloudinary({
    response: {
      secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/english-learning-platform/courses/cover.png',
      public_id: 'english-learning-platform/courses/cover',
      width: 800,
      height: 600,
      format: 'png',
      bytes: 12345,
    },
  })

  const uploaded = await service.uploadImage(
    { buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]), mimetype: 'image/png', size: 4 },
    'courses',
    mockFactory
  )

  assert.equal(
    uploaded.url,
    'https://res.cloudinary.com/demo/image/upload/v1/english-learning-platform/courses/cover.png'
  )
  assert.equal(uploaded.public_id, 'english-learning-platform/courses/cover')
  assert.equal(uploaded.width, 800)
  assert.equal(uploaded.height, 600)
})

test('uploadsService.uploadImage handles Cloudinary upload failure cleanly', async () => {
  const mockFactory = createMockCloudinary({
    error: { message: 'Invalid signature' },
  })

  await assert.rejects(
    () =>
      service.uploadImage(
        { buffer: Buffer.from([0xff, 0xd8, 0xff]), mimetype: 'image/jpeg', size: 3 },
        'exercises',
        mockFactory
      ),
    (error: unknown) =>
      error instanceof UploadRequestError && error.status === 502
  )
})

test('uploadsService.uploadMultipleImages uploads all valid files', async () => {
  const mockFactory = createMockCloudinary({
    response: {
      secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/test.webp',
      public_id: 'test',
      width: 100,
      height: 100,
      format: 'webp',
      bytes: 500,
    },
  })

  const results = await service.uploadMultipleImages(
    [
      { buffer: Buffer.from([1, 2]), mimetype: 'image/webp', size: 2 },
      { buffer: Buffer.from([3, 4]), mimetype: 'image/png', size: 2 },
    ],
    'exercises',
    mockFactory
  )

  assert.equal(results.length, 2)
  assert.equal(results[0]?.format, 'webp')
})

test('uploadsService.uploadAudio rejects non-audio MIME types and oversized audio', async () => {
  await assert.rejects(
    () =>
      service.uploadAudio(
        { buffer: Buffer.from('not-audio'), mimetype: 'image/png', size: 9 },
        'exercises'
      ),
    (error: unknown) => error instanceof UploadRequestError && error.status === 400
  )

  await assert.rejects(
    () =>
      service.uploadAudio(
        { buffer: Buffer.alloc(10), mimetype: 'audio/mpeg', size: 10 * 1024 * 1024 + 1 },
        'exercises'
      ),
    (error: unknown) => error instanceof UploadRequestError && error.status === 413
  )
})

test('uploadsService.uploadAudio uploads audio using video resource_type and returns URL', async () => {
  let capturedResourceType: unknown
  const mockFactory = (() =>
    ({
      uploader: {
        upload_stream(
          options: Record<string, unknown>,
          callback: (err: unknown, res: unknown) => void
        ) {
          capturedResourceType = options.resource_type
          const stream = {
            end: () => {
              queueMicrotask(() => {
                callback(null, {
                  secure_url: 'https://res.cloudinary.com/demo/video/upload/v1/english-learning-platform/exercises/sample.mp3',
                  public_id: 'english-learning-platform/exercises/sample',
                  format: 'mp3',
                  bytes: 4096,
                  duration: 3.5,
                })
              })
            },
          }
          return stream
        },
      },
    }) as unknown as ReturnType<typeof getCloudinary>)

  const uploaded = await service.uploadAudio(
    { buffer: Buffer.from([0x49, 0x44, 0x33]), mimetype: 'audio/mpeg', size: 3 },
    'exercises',
    mockFactory
  )

  assert.equal(capturedResourceType, 'video')
  assert.equal(
    uploaded.url,
    'https://res.cloudinary.com/demo/video/upload/v1/english-learning-platform/exercises/sample.mp3'
  )
  assert.equal(uploaded.format, 'mp3')
  assert.equal(uploaded.duration, 3.5)
})
