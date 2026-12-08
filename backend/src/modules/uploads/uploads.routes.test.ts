import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import express from 'express'
import { app } from '../../app.js'
import { uploadsController } from './uploads.controller.js'
import { runUploadSingleAudio, runUploadSingleImage } from './uploads.routes.js'

async function withServer(
  targetApp: express.Express,
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = targetApp.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address() as AddressInfo
  try {
    await run(`http://127.0.0.1:${address.port}`)
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()))
    })
  }
}

function createAuthenticatedUploadTestApp() {
  const testApp = express()
  testApp.use((_req, res, next) => {
    res.locals.authUser = { id: '00000000-0000-4000-8000-000000000001', role: 'ADMIN' }
    next()
  })
  testApp.post('/api/uploads/image', runUploadSingleImage, (req, res, next) =>
    uploadsController.uploadImage(req, res, next)
  )
  testApp.post('/api/uploads/audio', runUploadSingleAudio, (req, res, next) =>
    uploadsController.uploadAudio(req, res, next)
  )
  return testApp
}

test('POST /api/uploads/image requires authentication', async () => {
  await withServer(app, async (baseUrl) => {
    const formData = new FormData()
    formData.append('file', new Blob([Buffer.from([1, 2, 3])], { type: 'image/png' }), 'test.png')
    const response = await fetch(`${baseUrl}/api/uploads/image`, {
      method: 'POST',
      body: formData,
    })
    assert.equal(response.status, 401)
  })
})

test('POST /api/uploads/image rejects invalid MIME type with 400', async () => {
  await withServer(createAuthenticatedUploadTestApp(), async (baseUrl) => {
    const formData = new FormData()
    formData.append('file', new Blob(['hello'], { type: 'application/pdf' }), 'doc.pdf')
    const response = await fetch(`${baseUrl}/api/uploads/image`, {
      method: 'POST',
      body: formData,
    })
    assert.equal(response.status, 400)
    const body = (await response.json()) as { success: boolean; message: string }
    assert.equal(body.success, false)
  })
})

test('POST /api/uploads/image rejects oversized file (> 7MB) with 413', async () => {
  await withServer(createAuthenticatedUploadTestApp(), async (baseUrl) => {
    const formData = new FormData()
    const oversized = new Uint8Array(7 * 1024 * 1024 + 10)
    formData.append('file', new Blob([oversized], { type: 'image/png' }), 'big.png')
    const response = await fetch(`${baseUrl}/api/uploads/image`, {
      method: 'POST',
      body: formData,
    })
    assert.equal(response.status, 413)
    const body = (await response.json()) as { success: boolean; message: string }
    assert.equal(body.success, false)
  })
})

test('POST /api/uploads/audio rejects non-audio MIME type with 400', async () => {
  await withServer(createAuthenticatedUploadTestApp(), async (baseUrl) => {
    const formData = new FormData()
    formData.append('file', new Blob(['hello'], { type: 'text/plain' }), 'note.txt')
    const response = await fetch(`${baseUrl}/api/uploads/audio`, {
      method: 'POST',
      body: formData,
    })
    assert.equal(response.status, 400)
    const body = (await response.json()) as { success: boolean; message: string }
    assert.equal(body.success, false)
  })
})
