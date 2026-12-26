-- Đợt 4 (bổ sung): Bài đọc Reading + lưu highlight của học viên

-- Nội dung bài đọc (Reading): người tạo ghi đoạn văn, học viên đọc và làm trắc nghiệm.
ALTER TABLE public.exercises
  ADD COLUMN IF NOT EXISTS reading_passage TEXT;

-- Highlight của học viên trên bài đọc (lưu theo từng học viên để lần sau xem lại vẫn thấy).
CREATE TABLE IF NOT EXISTS public.exercise_reading_highlights (
  student_id UUID NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  exercise_id UUID NOT NULL REFERENCES public.exercises (id) ON DELETE CASCADE,
  highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, exercise_id)
);

-- Backend truy cập bằng service-role key (bỏ qua RLS); bật RLS chặn truy cập trực tiếp từ client.
ALTER TABLE public.exercise_reading_highlights ENABLE ROW LEVEL SECURITY;
