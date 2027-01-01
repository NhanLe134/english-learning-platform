import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { env } from '../src/config/env.js'
import { LessonRequestError } from '../src/modules/lessons/lessons.errors.js'
import { LessonsRepository } from '../src/modules/lessons/lessons.repository.js'
import { LessonsService } from '../src/modules/lessons/lessons.service.js'
import {
  buildClientPlaylist,
  canCopyStreams,
  LessonVideoService,
  parseFfmpegPlaylist,
} from '../src/modules/lessons/lesson-video.service.js'
import type { LessonVideoAsset } from '../src/modules/lessons/lesson-video.types.js'
import type { AuthenticatedUser } from '../src/modules/lessons/lessons.types.js'

const LESSON_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_LESSON_ID = '22222222-2222-4222-8222-222222222222'
const COURSE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const STUDENT: AuthenticatedUser = { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', role: 'STUDENT' }
const KEY_HEX = '00112233445566778899aabbccddeeff'
const IV_HEX = 'ffeeddccbbaa99887766554433221100'

const READY_ASSET: LessonVideoAsset = {
  lesson_id: LESSON_ID,
  source_drive_file_id: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
  status: 'ready',
  error_message: null,
  attempts: 1,
  encryption_key: KEY_HEX,
  encryption_iv: IV_HEX,
  drive_folder_id: 'folder-secret-id',
  segments: [
    { id: 'drive-seg-0-secret', d: 10 },
    { id: 'drive-seg-1-secret', d: 4.5 },
  ],
  target_duration: 10,
  duration_seconds: 14.5,
  started_at: null,
  completed_at: null,
  updated_at: new Date().toISOString(),
}

class FakeVideoService extends LessonVideoService {
  ready = true
  override isEnabled(): boolean {
    return true
  }
  override async findReadyAsset(lessonId: string): Promise<LessonVideoAsset | null> {
    return this.ready && lessonId === LESSON_ID ? READY_ASSET : null
  }
}

describe('Protected (HLS AES-128) lesson video', () => {
  const originalSecret = env.authJwtSecret
  let service: LessonsService
  let videoService: FakeVideoService

  before(() => {
    env.authJwtSecret = 'test-secret-for-protected-video-at-least-32-bytes'
    const lesson = {
      id: LESSON_ID,
      topic_id: null,
      course_id: COURSE_ID,
      title: 'Bài Drive',
      description: null,
      video_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view',
      duration_seconds: 15,
      sort_order: 1,
      status: 'published' as const,
    }
    const fakeRepo = {
      async findLessonWithCourse(lessonId: string) {
        if (lessonId === LESSON_ID) return { courseId: COURSE_ID, lesson }
        if (lessonId === OTHER_LESSON_ID) return { courseId: COURSE_ID, lesson: { ...lesson, id: OTHER_LESSON_ID } }
        return null
      },
      async findLessonById(lessonId: string) {
        return lessonId === LESSON_ID || lessonId === OTHER_LESSON_ID ? { ...lesson, id: lessonId } : null
      },
      async findCourseAccess(_courseId: string, user: AuthenticatedUser) {
        return { exists: true, allowed: user.id === STUDENT.id, courseId: COURSE_ID, courseTitle: 'Khoá học' }
      },
    } as unknown as LessonsRepository
    videoService = new FakeVideoService()
    service = new LessonsService(fakeRepo, videoService)
  })

  after(() => {
    env.authJwtSecret = originalSecret
  })

  it('issues a short-lived HLS token when the protected video is ready', async () => {
    const issued = await service.createGoogleDriveStreamToken(LESSON_ID, STUDENT)
    assert.equal(issued.hls, true)
    assert.equal(issued.expiresInSeconds, 300)

    const direct = await service.createGoogleDriveStreamToken(LESSON_ID, STUDENT, { preferDirect: true })
    assert.equal(direct.hls, false)
    assert.equal(direct.expiresInSeconds, 900)
  })

  it('serves a playlist that never exposes Drive file IDs or the key', async () => {
    const { token } = await service.createGoogleDriveStreamToken(LESSON_ID, STUDENT)
    const playlist = await service.getProtectedPlaylist(LESSON_ID, token)
    assert.match(playlist, /#EXT-X-KEY:METHOD=AES-128,URI="key",IV=0xffeeddccbbaa99887766554433221100/)
    assert.match(playlist, /\nseg\/0\n/)
    assert.match(playlist, /\nseg\/1\n/)
    assert.match(playlist, /#EXT-X-ENDLIST/)
    assert.equal(playlist.includes('drive'), false)
    assert.equal(playlist.includes('secret'), false)
    assert.equal(playlist.includes(KEY_HEX), false)
  })

  it('returns the 16-byte key and segment file IDs only with a valid token for that lesson', async () => {
    const { token } = await service.createGoogleDriveStreamToken(LESSON_ID, STUDENT)
    const key = await service.getProtectedKey(LESSON_ID, token)
    assert.equal(key.toString('hex'), KEY_HEX)
    assert.equal(await service.getProtectedSegmentFileId(LESSON_ID, token, '1'), 'drive-seg-1-secret')

    const reject401 = (err: unknown) => err instanceof LessonRequestError && err.status === 401
    await assert.rejects(() => service.getProtectedKey(LESSON_ID, ''), reject401)
    await assert.rejects(() => service.getProtectedKey(LESSON_ID, `${token}x`), reject401)
    // Vé của bài khác không dùng được cho bài này
    const other = await service.createGoogleDriveStreamToken(OTHER_LESSON_ID, STUDENT)
    await assert.rejects(() => service.getProtectedKey(LESSON_ID, other.token), reject401)
    await assert.rejects(
      () => service.getProtectedSegmentFileId(LESSON_ID, token, '99'),
      (err: unknown) => err instanceof LessonRequestError && err.status === 404
    )
  })

  it('rejects expired tokens', async () => {
    const { token } = await service.createGoogleDriveStreamToken(LESSON_ID, STUDENT)
    const realNow = Date.now
    Date.now = () => realNow() + 6 * 60 * 1000
    try {
      await assert.rejects(
        () => service.getProtectedKey(LESSON_ID, token),
        (err: unknown) => err instanceof LessonRequestError && err.status === 401
      )
    } finally {
      Date.now = realNow
    }
  })

  it('returns 404 when the protected video is not ready yet', async () => {
    videoService.ready = false
    try {
      const { token, hls } = await service.createGoogleDriveStreamToken(LESSON_ID, STUDENT)
      assert.equal(hls, false)
      await assert.rejects(
        () => service.getProtectedPlaylist(LESSON_ID, token),
        (err: unknown) => err instanceof LessonRequestError && err.status === 404
      )
    } finally {
      videoService.ready = true
    }
  })
})

describe('HLS helpers', () => {
  it('parses an ffmpeg VOD playlist', () => {
    const parsed = parseFfmpegPlaylist(
      '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:10\n#EXT-X-KEY:METHOD=AES-128,URI="key",IV=0x00\n' +
        '#EXTINF:10.010000,\nseg_00000.ts\n#EXTINF:3.200000,\nseg_00001.ts\n#EXT-X-ENDLIST\n'
    )
    assert.deepEqual(parsed.segments, [
      { file: 'seg_00000.ts', duration: 10.01 },
      { file: 'seg_00001.ts', duration: 3.2 },
    ])
    assert.equal(parsed.targetDuration, 11)
  })

  it('builds a client playlist with relative key and segment URIs', () => {
    const playlist = buildClientPlaylist({
      segments: [{ id: 'x', d: 10 }],
      target_duration: 10,
      encryption_iv: IV_HEX,
    })
    assert.equal(
      playlist,
      '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:10\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n' +
        `#EXT-X-KEY:METHOD=AES-128,URI="key",IV=0x${IV_HEX}\n#EXTINF:10.000,\nseg/0\n#EXT-X-ENDLIST\n`
    )
  })

  it('detects when streams can be copied without re-encoding', () => {
    const h264 =
      '  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p, 1280x720\n' +
      '  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo'
    const hevc =
      '  Stream #0:0[0x1](und): Video: hevc (Main) (hvc1 / 0x31637668), yuv420p, 1920x1080\n' +
      '  Stream #0:1[0x2](und): Audio: aac (LC)'
    assert.equal(canCopyStreams(h264), true)
    assert.equal(canCopyStreams(hevc), false)
    assert.throws(() => canCopyStreams('  Stream #0:0: Audio: aac'))
  })
})
