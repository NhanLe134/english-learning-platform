-- Đợt 4: Ngân hàng bài tập Listening/Writing + hạn nộp bài + thông báo trong ứng dụng

-- Bài tập dạng Listening: audio ở mức bài tập (link Cloudinary hoặc Google Drive).
-- Câu hỏi bên dưới vẫn có thể ghi đè bằng audio_url riêng trong questions.correct_answer.
ALTER TABLE public.exercises
  ADD COLUMN IF NOT EXISTS audio_url TEXT;

-- Hạn nộp bài (tùy chọn). NULL = không giới hạn; bài nộp sau thời điểm này được tính "Nộp trễ".
ALTER TABLE public.exercises
  ADD COLUMN IF NOT EXISTS due_date TIMESTAMPTZ;

-- Thông báo trong ứng dụng (đẩy vào chuông thông báo của học viên sau khi chấm bài/nhắc nhở).
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'general',
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON public.notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
  ON public.notifications (user_id)
  WHERE is_read = FALSE;

-- Backend chỉ truy cập bảng này bằng service-role key (bỏ qua RLS);
-- bật RLS để chặn truy cập trực tiếp từ client bằng anon/authenticated key.
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
