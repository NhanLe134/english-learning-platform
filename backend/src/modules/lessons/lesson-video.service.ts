import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { createRequire } from 'node:module'
import { env } from '../../config/env.js'
import {
  GoogleDriveError,
  googleDriveClient,
  isGoogleDriveStorageConfigured,
  type GoogleDriveClient,
} from './google-drive.client.js'
import { lessonVideoRepository, type LessonVideoRepository } from './lesson-video.repository.js'
import type { LessonVideoAsset, LessonVideoAssetSummary, LessonVideoSegment } from './lesson-video.types.js'

// ffmpeg-static là gói CommonJS trả về đường dẫn file ffmpeg đã tải sẵn khi npm install
const ffmpegPath = createRequire(import.meta.url)('ffmpeg-static') as string | null

/** Một lần xử lý bị coi là treo nếu không cập nhật quá 20 phút (backend khởi động lại giữa chừng) */
const STALE_PROCESSING_MS = 20 * 60 * 1000
const MAX_ATTEMPTS = 3
/** Giới hạn dung lượng video gốc (ổ tạm trên Render miễn phí có hạn) */
const MAX_SOURCE_BYTES = 2 * 1024 * 1024 * 1024
const SOURCE_DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000
const FFMPEG_TIMEOUT_MS = 90 * 60 * 1000
const UPLOAD_CONCURRENCY = 3
const TOUCH_INTERVAL_MS = 60 * 1000

/** Lỗi không nên thử lại (link sai, file không công khai, định dạng hỏng...) */
class PermanentVideoError extends Error {}

export interface HlsPlaylistSegmentInfo {
  index: number
  duration: number
}

/** Đọc playlist.m3u8 do ffmpeg tạo: thời lượng từng đoạn theo thứ tự + target duration */
export function parseFfmpegPlaylist(content: string): {
  segments: Array<{ file: string; duration: number }>
  targetDuration: number
} {
  const lines = content.split(/\r?\n/).map((line) => line.trim())
  const segments: Array<{ file: string; duration: number }> = []
  let targetDuration = 0
  let pendingDuration: number | null = null
  for (const line of lines) {
    if (line.startsWith('#EXT-X-TARGETDURATION:')) {
      targetDuration = Number(line.slice('#EXT-X-TARGETDURATION:'.length)) || 0
    } else if (line.startsWith('#EXTINF:')) {
      const value = Number.parseFloat(line.slice('#EXTINF:'.length))
      pendingDuration = Number.isFinite(value) ? value : null
    } else if (line && !line.startsWith('#') && pendingDuration !== null) {
      segments.push({ file: line, duration: pendingDuration })
      pendingDuration = null
    }
  }
  if (segments.length === 0) {
    throw new PermanentVideoError('Không cắt được video thành các đoạn (playlist rỗng).')
  }
  const maxDuration = Math.max(...segments.map((segment) => segment.duration))
  return { segments, targetDuration: Math.max(targetDuration, Math.ceil(maxDuration)) }
}

/**
 * Danh sách phát gửi cho trình phát của học viên. KHÔNG chứa link Google Drive hay chìa khóa:
 * chìa khóa và từng đoạn đều lấy qua API backend (kèm vé xem ngắn hạn trong header).
 */
export function buildClientPlaylist(asset: Pick<LessonVideoAsset, 'segments' | 'target_duration' | 'encryption_iv'>): string {
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${asset.target_duration ?? 10}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    `#EXT-X-KEY:METHOD=AES-128,URI="key",IV=0x${asset.encryption_iv ?? ''}`,
  ]
  asset.segments.forEach((segment, index) => {
    lines.push(`#EXTINF:${segment.d.toFixed(3)},`, `seg/${index}`)
  })
  lines.push('#EXT-X-ENDLIST', '')
  return lines.join('\n')
}

function runFfmpeg(args: string[], timeoutMs: number): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) {
      reject(new Error('Không tìm thấy ffmpeg trên máy chủ.'))
      return
    }
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
      // Chỉ giữ phần cuối để không tốn RAM với video dài
      if (stderr.length > 20_000) stderr = stderr.slice(-20_000)
    })
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
    }, timeoutMs)
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stderr })
    })
  })
}

/** Nhận biết codec: H.264 + AAC (hoặc không có tiếng) thì chỉ cần cắt, không cần nén lại */
export function canCopyStreams(probeOutput: string): boolean {
  const videoLines = probeOutput.split('\n').filter((line) => /Stream #\d+:\d+.*: Video:/.test(line))
  const audioLines = probeOutput.split('\n').filter((line) => /Stream #\d+:\d+.*: Audio:/.test(line))
  if (videoLines.length === 0) {
    throw new PermanentVideoError('File không có hình ảnh video.')
  }
  const videoOk = /Video: h264/.test(videoLines[0] ?? '')
  const audioOk = audioLines.length === 0 || /Audio: aac/.test(audioLines[0] ?? '')
  return videoOk && audioOk
}

export class LessonVideoService {
  private running = false

  constructor(
    private readonly repo: LessonVideoRepository = lessonVideoRepository,
    private readonly drive: GoogleDriveClient = googleDriveClient
  ) {}

  isEnabled(): boolean {
    return isGoogleDriveStorageConfigured()
  }

  /**
   * Gọi khi tạo / sửa bài giảng. driveFileId = null nghĩa là bài không còn dùng video Drive
   * (ví dụ đổi sang YouTube) → dọn video đã khóa cũ.
   */
  async syncLessonVideo(lessonId: string, driveFileId: string | null): Promise<void> {
    if (!this.isEnabled()) return
    const existing = await this.repo.findByLessonId(lessonId)

    if (!driveFileId) {
      if (existing) {
        await this.deleteDriveFolderQuietly(existing.drive_folder_id)
        await this.repo.deleteByLessonId(lessonId)
      }
      return
    }

    if (existing && existing.source_drive_file_id === driveFileId && existing.status !== 'failed') {
      return
    }
    await this.requeue(lessonId, driveFileId, existing)
  }

  /** Xử lý lại một bài (admin/giảng viên bấm "Xử lý lại") */
  async reprocessLesson(lessonId: string, driveFileId: string): Promise<void> {
    if (!this.isEnabled()) {
      throw new Error('Chưa cấu hình Google Drive để bảo vệ video.')
    }
    const existing = await this.repo.findByLessonId(lessonId)
    await this.requeue(lessonId, driveFileId, existing)
  }

  /** Xử lý lại mọi bài dùng video Drive (dùng khi đổi tài khoản Drive) — trả về số bài đưa vào hàng chờ */
  async reprocessAll(extractDriveId: (url: string | null) => string | null): Promise<number> {
    if (!this.isEnabled()) {
      throw new Error('Chưa cấu hình Google Drive để bảo vệ video.')
    }
    const lessons = await this.repo.listLessonsWithVideoUrl()
    let queued = 0
    for (const lesson of lessons) {
      const driveId = extractDriveId(lesson.video_url)
      if (!driveId) continue
      // Thư mục cũ có thể thuộc tài khoản Drive trước — cứ thử xóa, lỗi thì bỏ qua
      const existing = await this.repo.findByLessonId(lesson.id)
      await this.requeue(lesson.id, driveId, existing)
      queued += 1
    }
    return queued
  }

  private async requeue(lessonId: string, driveFileId: string, existing: LessonVideoAsset | null): Promise<void> {
    if (existing?.drive_folder_id) {
      await this.deleteDriveFolderQuietly(existing.drive_folder_id)
    }
    await this.repo.upsertPending(lessonId, driveFileId)
    void this.processDueJobs()
  }

  /** Xóa video đã khóa khi xóa bài giảng (gọi TRƯỚC khi xóa bài) */
  async removeForLesson(lessonId: string): Promise<void> {
    if (!this.isEnabled()) return
    const existing = await this.repo.findByLessonId(lessonId).catch(() => null)
    if (existing?.drive_folder_id) {
      await this.deleteDriveFolderQuietly(existing.drive_folder_id)
    }
  }

  async listStatusesForCourse(courseId: string): Promise<LessonVideoAssetSummary[]> {
    return this.repo.listSummariesForCourse(courseId)
  }

  /** Video đã khóa sẵn sàng để phát chưa */
  async findReadyAsset(lessonId: string): Promise<LessonVideoAsset | null> {
    if (!this.isEnabled()) return null
    const asset = await this.repo.findByLessonId(lessonId)
    if (!asset || asset.status !== 'ready' || !asset.encryption_key || asset.segments.length === 0) {
      return null
    }
    return asset
  }

  /** Chạy lần lượt các việc đang chờ (mỗi lần một video để không quá tải máy chủ nhỏ) */
  async processDueJobs(): Promise<void> {
    if (this.running || !this.isEnabled()) return
    this.running = true
    try {
      const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS).toISOString()
      await this.repo.failExhaustedJobs(staleBefore, MAX_ATTEMPTS)
      for (;;) {
        const job = await this.repo.claimNextJob(
          new Date(Date.now() - STALE_PROCESSING_MS).toISOString(),
          MAX_ATTEMPTS
        )
        if (!job) break
        await this.processJob(job)
      }
    } catch (error) {
      console.error('[LessonVideoService] processDueJobs failed', {
        message: error instanceof Error ? error.message : String(error),
      })
    } finally {
      this.running = false
    }
  }

  private async processJob(job: LessonVideoAsset): Promise<void> {
    const workDir = await mkdtemp(join(tmpdir(), 'yev-video-'))
    const touchTimer = setInterval(() => {
      void this.repo.touch(job.lesson_id).catch(() => {})
    }, TOUCH_INTERVAL_MS)
    let createdFolderId: string | null = null
    console.log('[LessonVideoService] processing lesson video', { lessonId: job.lesson_id, attempt: job.attempts })

    try {
      // 1. Tải video gốc từ Google Drive (file đang để "Bất kỳ ai có liên kết")
      const sourcePath = join(workDir, 'source')
      await this.downloadSource(job.source_drive_file_id, sourcePath)

      // 2. Kiểm tra định dạng
      const probe = await runFfmpeg(['-hide_banner', '-i', sourcePath], 60_000)
      const copyStreams = canCopyStreams(probe.stderr)

      // 3. Chìa khóa + IV ngẫu nhiên, cắt và khóa từng đoạn (HLS AES-128)
      const key = randomBytes(16)
      const iv = randomBytes(16).toString('hex')
      const keyPath = join(workDir, 'enc.key')
      await writeFile(keyPath, key)
      await writeFile(join(workDir, 'enc.keyinfo'), `key\n${keyPath}\n${iv}\n`)

      const codecArgs = copyStreams
        ? ['-c', 'copy']
        : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k']
      const result = await runFfmpeg(
        [
          '-hide_banner',
          '-y',
          '-i',
          sourcePath,
          '-map',
          '0:v:0',
          '-map',
          '0:a:0?',
          ...codecArgs,
          '-f',
          'hls',
          '-hls_time',
          String(env.videoHlsSegmentSeconds),
          '-hls_playlist_type',
          'vod',
          '-hls_key_info_file',
          join(workDir, 'enc.keyinfo'),
          '-hls_segment_filename',
          join(workDir, 'seg_%05d.ts'),
          join(workDir, 'playlist.m3u8'),
        ],
        FFMPEG_TIMEOUT_MS
      )
      if (result.code !== 0) {
        const tail = result.stderr.split('\n').filter(Boolean).slice(-3).join(' | ')
        throw new PermanentVideoError(`Không xử lý được video (ffmpeg): ${tail}`)
      }
      await rm(sourcePath, { force: true })

      const playlist = parseFfmpegPlaylist(await readFile(join(workDir, 'playlist.m3u8'), 'utf8'))

      // 4. Tải các đoạn đã khóa lên thư mục riêng của bài trên Drive
      createdFolderId = await this.drive.createFolder(
        `lesson-${job.lesson_id}-${Date.now()}`,
        env.googleDriveVideoFolderId
      )
      const uploaded: LessonVideoSegment[] = new Array(playlist.segments.length)
      let nextIndex = 0
      const folderId = createdFolderId
      const worker = async () => {
        for (;;) {
          const index = nextIndex
          nextIndex += 1
          const segment = playlist.segments[index]
          if (!segment) return
          const content = await readFile(join(workDir, segment.file))
          const fileId = await this.drive.uploadFile(
            `seg_${String(index).padStart(5, '0')}.bin`,
            folderId,
            content,
            'application/octet-stream'
          )
          uploaded[index] = { id: fileId, d: Number(segment.duration.toFixed(3)) }
        }
      }
      await Promise.all(Array.from({ length: UPLOAD_CONCURRENCY }, () => worker()))

      const durationSeconds = uploaded.reduce((sum, segment) => sum + segment.d, 0)
      const saved = await this.repo.markReady(job.lesson_id, job.source_drive_file_id, {
        encryption_key: key.toString('hex'),
        encryption_iv: iv,
        drive_folder_id: createdFolderId,
        segments: uploaded,
        target_duration: playlist.targetDuration,
        duration_seconds: Number(durationSeconds.toFixed(3)),
      })
      if (!saved) {
        // Video nguồn đã bị đổi trong lúc xử lý → bỏ kết quả này
        await this.deleteDriveFolderQuietly(createdFolderId)
      }
      console.log('[LessonVideoService] lesson video ready', {
        lessonId: job.lesson_id,
        segments: uploaded.length,
        saved,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Lỗi không xác định khi xử lý video.'
      const permanent =
        error instanceof PermanentVideoError ||
        (error instanceof GoogleDriveError && (error.status === 401 || error.status === 403 || error.status === 404))
      const retry = !permanent && job.attempts < MAX_ATTEMPTS
      console.error('[LessonVideoService] lesson video processing failed', {
        lessonId: job.lesson_id,
        retry,
        message,
      })
      await this.deleteDriveFolderQuietly(createdFolderId)
      await this.repo
        .markFailedOrRetry(job.lesson_id, job.source_drive_file_id, message, retry)
        .catch(() => {})
    } finally {
      clearInterval(touchTimer)
      await rm(workDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  private async downloadSource(driveFileId: string, targetPath: string): Promise<void> {
    const url = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveFileId)}&export=download&confirm=t`
    const response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(SOURCE_DOWNLOAD_TIMEOUT_MS),
    })
    const contentType = (response.headers.get('content-type') || '').toLowerCase()
    if (!response.ok || !response.body || contentType.includes('text/html')) {
      await response.body?.cancel().catch(() => {})
      throw new PermanentVideoError(
        'Không tải được video gốc từ Google Drive. Hãy bật chia sẻ "Bất kỳ ai có liên kết" cho file rồi bấm "Xử lý lại".'
      )
    }
    const declaredSize = Number(response.headers.get('content-length') || 0)
    if (declaredSize > MAX_SOURCE_BYTES) {
      await response.body.cancel().catch(() => {})
      throw new PermanentVideoError('Video gốc quá lớn (tối đa 2 GB).')
    }

    let received = 0
    const source = Readable.fromWeb(response.body as unknown as WebReadableStream)
    source.on('data', (chunk: Buffer) => {
      received += chunk.length
      if (received > MAX_SOURCE_BYTES) {
        source.destroy(new PermanentVideoError('Video gốc quá lớn (tối đa 2 GB).'))
      }
    })
    await pipeline(source, createWriteStream(targetPath))
  }

  private async deleteDriveFolderQuietly(folderId: string | null): Promise<void> {
    if (!folderId) return
    try {
      await this.drive.deleteFile(folderId)
    } catch (error) {
      console.warn('[LessonVideoService] could not delete old Drive folder', {
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }
}

export const lessonVideoService = new LessonVideoService()
