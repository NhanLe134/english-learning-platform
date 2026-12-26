-- Ebook orders: record when an order was paid, plus the columns the ebooks
-- repository already writes (guest buyer info, transaction id, updated_at).
-- Every statement is idempotent so it is safe on databases where some of these
-- columns were added by hand.

ALTER TABLE public.ebook_orders
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS buyer_email TEXT,
  ADD COLUMN IF NOT EXISTS buyer_name TEXT,
  ADD COLUMN IF NOT EXISTS provider_transaction_id TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Orders paid before paid_at was recorded: use the order creation time as the
-- best available approximation of the purchase time.
UPDATE public.ebook_orders
SET paid_at = created_at
WHERE status = 'paid'
  AND paid_at IS NULL;

-- Admin order list: paid orders, newest purchase first.
CREATE INDEX IF NOT EXISTS ebook_orders_paid_at_idx
  ON public.ebook_orders (paid_at DESC)
  WHERE status = 'paid';
