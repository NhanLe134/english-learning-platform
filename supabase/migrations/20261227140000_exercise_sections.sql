-- Đợt 4 (bổ sung 2): Cho phép nhiều phần Listening/Reading trong một bài tập.
-- exercises.sections lưu danh sách phần theo thứ tự, ví dụ:
-- [
--   {"id":"sec-abc","kind":"listening","title":"Phần Listening","audio_url":"https://..."},
--   {"id":"sec-def","kind":"reading","title":"Phần Reading","reading_passage":"..."}
-- ]
-- Câu hỏi trắc nghiệm/điền từ thuộc phần nào thì mang section_id trong questions.correct_answer.
-- Hai cột cũ exercises.audio_url / exercises.reading_passage vẫn giữ cho dữ liệu cũ (1 phần duy nhất).
ALTER TABLE public.exercises
  ADD COLUMN IF NOT EXISTS sections JSONB;
