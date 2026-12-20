-- Allow guest (unauthenticated) ebook orders to be stored in ebook_orders
-- without requiring a login account / profiles row.
ALTER TABLE public.ebook_orders
  ALTER COLUMN student_id DROP NOT NULL;
