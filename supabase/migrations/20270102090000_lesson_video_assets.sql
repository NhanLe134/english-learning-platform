-- Bảo vệ video bài giảng: mỗi bài giảng dùng video Google Drive được backend tải về,
-- cắt thành các đoạn HLS và khóa bằng AES-128. Các đoạn đã khóa lưu trên Google Drive
-- (thư mục do ứng dụng tạo); chìa khóa chỉ nằm trong bảng này và chỉ backend đọc được.

CREATE TABLE IF NOT EXISTS public.lesson_video_assets (
  lesson_id uuid PRIMARY KEY REFERENCES public.lessons(id) ON DELETE CASCADE,
  -- ID file video gốc trên Google Drive (lấy từ lessons.video_url lúc xử lý)
  source_drive_file_id text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  error_message text,
  attempts integer NOT NULL DEFAULT 0,
  -- Chìa khóa AES-128 (hex 32 ký tự) và IV (hex 32 ký tự) — KHÔNG BAO GIỜ trả thẳng ra API
  encryption_key text,
  encryption_iv text,
  -- Thư mục Drive chứa các đoạn đã khóa của bài này
  drive_folder_id text,
  -- Danh sách đoạn theo thứ tự: [{ "id": "<drive file id>", "d": <giây> }, ...]
  segments jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_duration integer,
  duration_seconds numeric,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lesson_video_assets_status_idx
  ON public.lesson_video_assets (status, updated_at);

-- Chỉ backend (service role) được truy cập: bật RLS và không tạo policy nào
ALTER TABLE public.lesson_video_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lesson_video_assets FROM anon, authenticated;
