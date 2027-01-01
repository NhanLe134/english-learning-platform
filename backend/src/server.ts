import dns from 'node:dns'
import { app } from './app.js'
import { env } from './config/env.js'
import { paymentConfirmationEmailService } from './modules/payments/payment-confirmation-email.service.js'
import { workshopEmailService } from './modules/workshops/workshop-email.service.js'
import { khoiDongTienTrinhDonDepTuDong } from './modules/daily-word/daily-word.service.js'
import { lessonVideoService } from './modules/lessons/lesson-video.service.js'

dns.setDefaultResultOrder('ipv4first')

app.listen(env.port, () => {
  console.log(`API server listening on port ${env.port}`)
  void paymentConfirmationEmailService.processDueJobs()
  void workshopEmailService.processDueJobs()
  // Xử lý video bài giảng đang chờ mã hóa (kể cả việc dở dang trước khi khởi động lại)
  void lessonVideoService.processDueJobs()
  const paymentEmailRetryTimer = setInterval(() => {
    void paymentConfirmationEmailService.processDueJobs()
    void workshopEmailService.processDueJobs()
    void lessonVideoService.processDueJobs()
  }, 60_000)
  paymentEmailRetryTimer.unref()

  // Tự động kích hoạt dọn dẹp dữ liệu Daily Word cũ hơn 2 tháng định kỳ
  khoiDongTienTrinhDonDepTuDong()
})