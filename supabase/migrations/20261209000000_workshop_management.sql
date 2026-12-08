-- Workshop management: admin CRUD, guest/student registration with optional
-- SePay VietQR payment, Zoom link delivery by email, and manual refund
-- tracking (SePay cannot pay money out, so refunds are bank transfers made by
-- an admin and recorded here).

-- ---------------------------------------------------------------------------
-- 1. Workshops
-- ---------------------------------------------------------------------------
ALTER TABLE public.workshops
  ALTER COLUMN teacher_id DROP NOT NULL,
  ALTER COLUMN max_participants DROP NOT NULL;

ALTER TABLE public.workshops
  ADD COLUMN IF NOT EXISTS speaker_name TEXT,
  ADD COLUMN IF NOT EXISTS speaker_title TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS thumbnail_url TEXT,
  ADD COLUMN IF NOT EXISTS zoom_passcode TEXT,
  ADD COLUMN IF NOT EXISTS registration_open BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;

UPDATE public.workshops AS w
SET speaker_name = p.full_name
FROM public.profiles AS p
WHERE w.teacher_id = p.id
  AND w.speaker_name IS NULL;

UPDATE public.workshops
SET speaker_name = 'Đang cập nhật'
WHERE speaker_name IS NULL OR btrim(speaker_name) = '';

ALTER TABLE public.workshops ALTER COLUMN speaker_name SET NOT NULL;

-- NULL max_participants means unlimited seats.
ALTER TABLE public.workshops
  DROP CONSTRAINT IF EXISTS workshops_price_non_negative,
  DROP CONSTRAINT IF EXISTS workshops_max_participants_positive,
  DROP CONSTRAINT IF EXISTS workshops_time_range;
ALTER TABLE public.workshops
  ADD CONSTRAINT workshops_price_non_negative CHECK (price >= 0) NOT VALID,
  ADD CONSTRAINT workshops_max_participants_positive
    CHECK (max_participants IS NULL OR max_participants > 0) NOT VALID,
  ADD CONSTRAINT workshops_time_range CHECK (end_time > start_time) NOT VALID;

CREATE INDEX IF NOT EXISTS workshops_status_start_time_idx
  ON public.workshops (status, start_time);

-- ---------------------------------------------------------------------------
-- 2. Registrations (students and verified guests)
-- ---------------------------------------------------------------------------
ALTER TABLE public.workshop_registrations
  DROP CONSTRAINT IF EXISTS workshop_registrations_workshop_id_student_id_key;
ALTER TABLE public.workshop_registrations
  DROP CONSTRAINT IF EXISTS workshop_registrations_status_check;
ALTER TABLE public.workshop_registrations
  ALTER COLUMN student_id DROP NOT NULL;

ALTER TABLE public.workshop_registrations
  ADD COLUMN IF NOT EXISTS full_name TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS phone_number TEXT,
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'VND',
  ADD COLUMN IF NOT EXISTS transfer_content TEXT,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS provider_transaction_id TEXT,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

UPDATE public.workshop_registrations AS r
SET full_name = COALESCE(r.full_name, p.full_name, ''),
    email = COALESCE(r.email, lower(p.email))
FROM public.profiles AS p
WHERE r.student_id = p.id;

UPDATE public.workshop_registrations
SET full_name = COALESCE(full_name, ''),
    email = COALESCE(email, 'unknown+' || id::TEXT || '@invalid.local')
WHERE full_name IS NULL OR email IS NULL;

UPDATE public.workshop_registrations SET status = 'pending_payment' WHERE status = 'pending';

ALTER TABLE public.workshop_registrations
  ALTER COLUMN full_name SET NOT NULL,
  ALTER COLUMN email SET NOT NULL;

ALTER TABLE public.workshop_registrations
  DROP CONSTRAINT IF EXISTS workshop_registrations_status_check;
ALTER TABLE public.workshop_registrations
  ADD CONSTRAINT workshop_registrations_status_check CHECK (
    status IN ('pending_payment', 'expired', 'confirmed', 'cancelled',
               'refund_pending', 'refunded', 'attended')
  );

-- One live registration per email per workshop.
CREATE UNIQUE INDEX IF NOT EXISTS workshop_registrations_active_email_idx
  ON public.workshop_registrations (workshop_id, lower(email))
  WHERE status IN ('pending_payment', 'confirmed', 'attended');
CREATE UNIQUE INDEX IF NOT EXISTS workshop_registrations_transfer_content_idx
  ON public.workshop_registrations (transfer_content)
  WHERE transfer_content IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS workshop_registrations_provider_transaction_id_idx
  ON public.workshop_registrations (provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS workshop_registrations_workshop_status_idx
  ON public.workshop_registrations (workshop_id, status);
CREATE INDEX IF NOT EXISTS workshop_registrations_email_idx
  ON public.workshop_registrations (lower(email));

DROP TRIGGER IF EXISTS workshop_registrations_set_updated_at ON public.workshop_registrations;
CREATE TRIGGER workshop_registrations_set_updated_at
  BEFORE UPDATE ON public.workshop_registrations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Refunds (manual bank transfers made by an admin)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workshop_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID NOT NULL REFERENCES public.workshop_registrations (id),
  workshop_id UUID NOT NULL REFERENCES public.workshops (id),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'VND',
  reason TEXT NOT NULL CHECK (reason IN (
    'workshop_cancelled', 'late_payment_unavailable',
    'payment_after_cancellation', 'duplicate_payment'
  )),
  provider_transaction_id TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_info'
    CHECK (status IN ('awaiting_info', 'ready', 'refunded')),
  bank_code TEXT,
  bank_name TEXT,
  account_number TEXT,
  account_name TEXT,
  info_submitted_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ,
  refunded_by UUID,
  refund_reference TEXT,
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS workshop_refunds_provider_transaction_id_idx
  ON public.workshop_refunds (provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS workshop_refunds_status_idx ON public.workshop_refunds (status, created_at);
CREATE INDEX IF NOT EXISTS workshop_refunds_workshop_id_idx ON public.workshop_refunds (workshop_id);

ALTER TABLE public.workshop_refunds ENABLE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS workshop_refunds_set_updated_at ON public.workshop_refunds;
CREATE TRIGGER workshop_refunds_set_updated_at
  BEFORE UPDATE ON public.workshop_refunds
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Email outbox (Zoom link, updates, cancellation, refund notices)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workshop_email_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID NOT NULL REFERENCES public.workshop_registrations (id) ON DELETE CASCADE,
  refund_id UUID REFERENCES public.workshop_refunds (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN (
    'registration_confirmed', 'workshop_updated', 'workshop_cancelled',
    'refund_info_request', 'refund_completed'
  )),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'needs_review')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  first_attempt_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS workshop_email_outbox_due_idx
  ON public.workshop_email_outbox (next_attempt_at)
  WHERE status IN ('pending', 'failed');
CREATE INDEX IF NOT EXISTS workshop_email_outbox_registration_idx
  ON public.workshop_email_outbox (registration_id);

ALTER TABLE public.workshop_email_outbox ENABLE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS workshop_email_outbox_set_updated_at ON public.workshop_email_outbox;
CREATE TRIGGER workshop_email_outbox_set_updated_at
  BEFORE UPDATE ON public.workshop_email_outbox
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 5. Guest email OTPs (verify a guest owns the email; no account is created)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workshop_guest_otps (
  email TEXT PRIMARY KEY,
  otp_hash CHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempt_count SMALLINT NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_sent_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.workshop_guest_otps ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.workshop_refunds FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.workshop_email_outbox FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.workshop_guest_otps FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. RPC: create a registration (free → confirmed, paid → pending_payment)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_workshop_registration(
  p_registration_id UUID,
  p_workshop_id UUID,
  p_student_id UUID,
  p_full_name TEXT,
  p_email TEXT,
  p_phone_number TEXT,
  p_transfer_content TEXT,
  p_expires_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_workshop public.workshops%ROWTYPE;
  v_reg public.workshop_registrations%ROWTYPE;
  v_email TEXT := lower(btrim(COALESCE(p_email, '')));
  v_taken INTEGER;
BEGIN
  IF v_email = '' THEN
    RAISE EXCEPTION 'WORKSHOP_EMAIL_REQUIRED';
  END IF;
  IF p_full_name IS NULL OR btrim(p_full_name) = '' THEN
    RAISE EXCEPTION 'WORKSHOP_NAME_REQUIRED';
  END IF;

  -- Lock the workshop row: serializes seat counting for this workshop.
  SELECT * INTO v_workshop FROM public.workshops WHERE id = p_workshop_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WORKSHOP_NOT_FOUND';
  END IF;
  IF v_workshop.status <> 'scheduled'
     OR NOT v_workshop.registration_open
     OR v_workshop.start_time <= now() THEN
    RAISE EXCEPTION 'WORKSHOP_REGISTRATION_CLOSED';
  END IF;

  UPDATE public.workshop_registrations
  SET status = 'expired'
  WHERE workshop_id = p_workshop_id
    AND status = 'pending_payment'
    AND expires_at IS NOT NULL
    AND expires_at <= now();

  SELECT * INTO v_reg
  FROM public.workshop_registrations
  WHERE workshop_id = p_workshop_id
    AND lower(email) = v_email
    AND status IN ('pending_payment', 'confirmed', 'attended')
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_reg.status = 'pending_payment' AND v_reg.amount = v_workshop.price THEN
      RETURN jsonb_build_object('registration', to_jsonb(v_reg), 'reused', true);
    ELSIF v_reg.status = 'pending_payment' THEN
      -- The price changed since this hold was created: release it.
      UPDATE public.workshop_registrations SET status = 'expired' WHERE id = v_reg.id;
    ELSE
      RAISE EXCEPTION 'WORKSHOP_ALREADY_REGISTERED';
    END IF;
  END IF;

  IF v_workshop.max_participants IS NOT NULL THEN
    SELECT count(*) INTO v_taken
    FROM public.workshop_registrations
    WHERE workshop_id = p_workshop_id
      AND (
        status IN ('confirmed', 'attended')
        OR (status = 'pending_payment' AND expires_at > now())
      );
    IF v_taken >= v_workshop.max_participants THEN
      RAISE EXCEPTION 'WORKSHOP_FULL';
    END IF;
  END IF;

  IF v_workshop.price = 0 THEN
    INSERT INTO public.workshop_registrations (
      id, workshop_id, student_id, full_name, email, phone_number,
      amount, currency, status, confirmed_at
    ) VALUES (
      p_registration_id, p_workshop_id, p_student_id, btrim(p_full_name), v_email,
      NULLIF(btrim(COALESCE(p_phone_number, '')), ''),
      0, 'VND', 'confirmed', now()
    )
    RETURNING * INTO v_reg;

    INSERT INTO public.workshop_email_outbox (registration_id, kind)
    VALUES (v_reg.id, 'registration_confirmed');
  ELSE
    IF p_transfer_content IS NULL OR btrim(p_transfer_content) = '' THEN
      RAISE EXCEPTION 'WORKSHOP_TRANSFER_CONTENT_REQUIRED';
    END IF;
    IF p_expires_at IS NULL OR p_expires_at <= now() THEN
      RAISE EXCEPTION 'WORKSHOP_EXPIRY_INVALID';
    END IF;

    INSERT INTO public.workshop_registrations (
      id, workshop_id, student_id, full_name, email, phone_number,
      amount, currency, status, transfer_content, expires_at
    ) VALUES (
      p_registration_id, p_workshop_id, p_student_id, btrim(p_full_name), v_email,
      NULLIF(btrim(COALESCE(p_phone_number, '')), ''),
      v_workshop.price, 'VND', 'pending_payment', p_transfer_content, p_expires_at
    )
    RETURNING * INTO v_reg;
  END IF;

  RETURN jsonb_build_object('registration', to_jsonb(v_reg), 'reused', false);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 7. RPC: apply a verified bank transfer to a registration
--    outcome = confirmed | refund | duplicate_event
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_workshop_registration_payment(
  p_registration_id UUID,
  p_provider_transaction_id TEXT,
  p_amount NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_workshop public.workshops%ROWTYPE;
  v_reg public.workshop_registrations%ROWTYPE;
  v_workshop_id UUID;
  v_reason TEXT;
  v_refund_id UUID;
  v_taken INTEGER;
  v_expired BOOLEAN;
  v_other public.workshop_registrations%ROWTYPE;
BEGIN
  IF p_provider_transaction_id IS NULL OR btrim(p_provider_transaction_id) = '' THEN
    RAISE EXCEPTION 'Verified provider transaction ID is required';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Verified payment amount must be greater than zero';
  END IF;

  SELECT workshop_id INTO v_workshop_id
  FROM public.workshop_registrations WHERE id = p_registration_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WORKSHOP_REGISTRATION_NOT_FOUND';
  END IF;

  -- Same lock order as create_workshop_registration: workshop, then registration.
  SELECT * INTO v_workshop FROM public.workshops WHERE id = v_workshop_id FOR UPDATE;
  SELECT * INTO v_reg FROM public.workshop_registrations WHERE id = p_registration_id FOR UPDATE;

  -- Idempotent replay of an already-applied bank transaction.
  IF v_reg.provider_transaction_id = p_provider_transaction_id
     OR EXISTS (
       SELECT 1 FROM public.workshop_refunds
       WHERE provider_transaction_id = p_provider_transaction_id
         AND registration_id = p_registration_id
     ) THEN
    RETURN jsonb_build_object('outcome', 'duplicate_event', 'registration', to_jsonb(v_reg));
  END IF;
  IF EXISTS (
       SELECT 1 FROM public.workshop_registrations
       WHERE provider_transaction_id = p_provider_transaction_id
     ) OR EXISTS (
       SELECT 1 FROM public.workshop_refunds
       WHERE provider_transaction_id = p_provider_transaction_id
     ) THEN
    RAISE EXCEPTION 'WORKSHOP_TRANSACTION_ALREADY_USED';
  END IF;

  IF v_reg.currency <> 'VND' OR v_reg.amount <= 0 OR v_reg.amount <> p_amount THEN
    RAISE EXCEPTION 'WORKSHOP_PAYMENT_AMOUNT_MISMATCH';
  END IF;

  -- Money arrived for a registration that is already settled or cancelled.
  IF v_reg.status IN ('confirmed', 'attended', 'refund_pending', 'refunded', 'cancelled') THEN
    IF v_reg.status = 'cancelled' AND v_reg.paid_at IS NULL THEN
      UPDATE public.workshop_registrations
      SET status = 'refund_pending',
          paid_at = now(),
          provider_transaction_id = p_provider_transaction_id
      WHERE id = v_reg.id
      RETURNING * INTO v_reg;
      v_reason := 'payment_after_cancellation';
    ELSE
      v_reason := 'duplicate_payment';
    END IF;

    INSERT INTO public.workshop_refunds (
      registration_id, workshop_id, full_name, email, amount, reason, provider_transaction_id
    ) VALUES (
      v_reg.id, v_reg.workshop_id, v_reg.full_name, v_reg.email, p_amount, v_reason,
      p_provider_transaction_id
    )
    RETURNING id INTO v_refund_id;

    INSERT INTO public.workshop_email_outbox (registration_id, refund_id, kind)
    VALUES (v_reg.id, v_refund_id, 'refund_info_request');

    RETURN jsonb_build_object(
      'outcome', 'refund', 'reason', v_reason,
      'refundId', v_refund_id, 'registration', to_jsonb(v_reg)
    );
  END IF;

  -- status is pending_payment or expired.
  v_expired := v_reg.status = 'expired'
    OR (v_reg.expires_at IS NOT NULL AND v_reg.expires_at <= now());

  -- Did the same person register again (another live registration)?
  SELECT * INTO v_other
  FROM public.workshop_registrations
  WHERE workshop_id = v_reg.workshop_id
    AND lower(email) = lower(v_reg.email)
    AND id <> v_reg.id
    AND status IN ('pending_payment', 'confirmed', 'attended')
  LIMIT 1
  FOR UPDATE;

  IF v_workshop.status = 'cancelled' THEN
    v_reason := 'payment_after_cancellation';
  ELSIF FOUND AND v_other.status IN ('confirmed', 'attended') THEN
    v_reason := 'duplicate_payment';
  ELSIF v_expired THEN
    IF v_workshop.status <> 'scheduled'
       OR NOT v_workshop.registration_open
       OR v_workshop.start_time <= now() THEN
      v_reason := 'late_payment_unavailable';
    ELSIF v_workshop.max_participants IS NOT NULL THEN
      SELECT count(*) INTO v_taken
      FROM public.workshop_registrations
      WHERE workshop_id = v_reg.workshop_id
        AND id <> v_reg.id
        AND id <> COALESCE(v_other.id, '00000000-0000-0000-0000-000000000000'::UUID)
        AND (
          status IN ('confirmed', 'attended')
          OR (status = 'pending_payment' AND expires_at > now())
        );
      IF v_taken >= v_workshop.max_participants THEN
        v_reason := 'late_payment_unavailable';
      END IF;
    END IF;
  END IF;

  IF v_reason IS NOT NULL THEN
    UPDATE public.workshop_registrations
    SET status = 'refund_pending',
        paid_at = now(),
        provider_transaction_id = p_provider_transaction_id
    WHERE id = v_reg.id
    RETURNING * INTO v_reg;

    INSERT INTO public.workshop_refunds (
      registration_id, workshop_id, full_name, email, amount, reason, provider_transaction_id
    ) VALUES (
      v_reg.id, v_reg.workshop_id, v_reg.full_name, v_reg.email, p_amount, v_reason,
      p_provider_transaction_id
    )
    RETURNING id INTO v_refund_id;

    INSERT INTO public.workshop_email_outbox (registration_id, refund_id, kind)
    VALUES (v_reg.id, v_refund_id, 'refund_info_request');

    RETURN jsonb_build_object(
      'outcome', 'refund', 'reason', v_reason,
      'refundId', v_refund_id, 'registration', to_jsonb(v_reg)
    );
  END IF;

  -- A newer unpaid hold for the same email is superseded by this payment.
  IF v_other.id IS NOT NULL AND v_other.status = 'pending_payment' THEN
    UPDATE public.workshop_registrations SET status = 'expired' WHERE id = v_other.id;
  END IF;

  UPDATE public.workshop_registrations
  SET status = 'confirmed',
      paid_at = now(),
      confirmed_at = now(),
      provider_transaction_id = p_provider_transaction_id
  WHERE id = v_reg.id
  RETURNING * INTO v_reg;

  INSERT INTO public.workshop_email_outbox (registration_id, kind)
  VALUES (v_reg.id, 'registration_confirmed');

  RETURN jsonb_build_object('outcome', 'confirmed', 'registration', to_jsonb(v_reg));
END;
$function$;

-- ---------------------------------------------------------------------------
-- 8. RPC: cancel a workshop and fan out notices / refund cases
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_workshop(
  p_workshop_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_workshop public.workshops%ROWTYPE;
  v_reg public.workshop_registrations%ROWTYPE;
  v_refund_id UUID;
  v_refund_count INTEGER := 0;
  v_notified_count INTEGER := 0;
BEGIN
  SELECT * INTO v_workshop FROM public.workshops WHERE id = p_workshop_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WORKSHOP_NOT_FOUND';
  END IF;
  IF v_workshop.status = 'cancelled' THEN
    RAISE EXCEPTION 'WORKSHOP_ALREADY_CANCELLED';
  END IF;

  UPDATE public.workshops
  SET status = 'cancelled',
      registration_open = false,
      cancelled_at = now(),
      cancellation_reason = NULLIF(btrim(COALESCE(p_reason, '')), '')
  WHERE id = p_workshop_id;

  -- Paid seats: refund case + email asking for bank details.
  FOR v_reg IN
    UPDATE public.workshop_registrations
    SET status = 'refund_pending', cancelled_at = now()
    WHERE workshop_id = p_workshop_id
      AND status IN ('confirmed', 'attended')
      AND paid_at IS NOT NULL
      AND amount > 0
    RETURNING *
  LOOP
    INSERT INTO public.workshop_refunds (
      registration_id, workshop_id, full_name, email, amount, reason
    ) VALUES (
      v_reg.id, v_reg.workshop_id, v_reg.full_name, v_reg.email, v_reg.amount, 'workshop_cancelled'
    )
    RETURNING id INTO v_refund_id;
    INSERT INTO public.workshop_email_outbox (registration_id, refund_id, kind)
    VALUES (v_reg.id, v_refund_id, 'refund_info_request');
    v_refund_count := v_refund_count + 1;
  END LOOP;

  -- Free seats: cancellation notice.
  FOR v_reg IN
    UPDATE public.workshop_registrations
    SET status = 'cancelled', cancelled_at = now()
    WHERE workshop_id = p_workshop_id
      AND status IN ('confirmed', 'attended')
    RETURNING *
  LOOP
    INSERT INTO public.workshop_email_outbox (registration_id, kind)
    VALUES (v_reg.id, 'workshop_cancelled');
    v_notified_count := v_notified_count + 1;
  END LOOP;

  -- Unpaid holds are released; a payment arriving later becomes a refund case.
  UPDATE public.workshop_registrations
  SET status = 'cancelled', cancelled_at = now()
  WHERE workshop_id = p_workshop_id
    AND status IN ('pending_payment', 'expired');

  RETURN jsonb_build_object(
    'refundCount', v_refund_count,
    'notifiedCount', v_notified_count
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 9. RPC: hard-delete a workshop nobody has a stake in
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_workshop_if_unused(p_workshop_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  PERFORM 1 FROM public.workshops WHERE id = p_workshop_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.workshop_registrations
    WHERE workshop_id = p_workshop_id
      AND (
        status IN ('confirmed', 'attended', 'refund_pending', 'refunded')
        OR paid_at IS NOT NULL
        OR (status = 'pending_payment' AND expires_at > now())
      )
  ) OR EXISTS (
    SELECT 1 FROM public.workshop_refunds WHERE workshop_id = p_workshop_id
  ) OR EXISTS (
    SELECT 1 FROM public.payments AS pay
    JOIN public.workshop_registrations AS r ON r.id = pay.workshop_registration_id
    WHERE r.workshop_id = p_workshop_id
  ) THEN
    RAISE EXCEPTION 'WORKSHOP_HAS_REGISTRATIONS';
  END IF;

  DELETE FROM public.workshop_registrations WHERE workshop_id = p_workshop_id;
  DELETE FROM public.workshops WHERE id = p_workshop_id;
  RETURN true;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 10. RPC: queue "workshop updated" emails (Zoom link / schedule changed)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.queue_workshop_update_emails(p_workshop_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_count INTEGER;
BEGIN
  INSERT INTO public.workshop_email_outbox (registration_id, kind)
  SELECT id, 'workshop_updated'
  FROM public.workshop_registrations
  WHERE workshop_id = p_workshop_id
    AND status IN ('confirmed', 'attended');
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 11. RPC: admin marks a refund as transferred
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_workshop_refund(
  p_refund_id UUID,
  p_admin_id UUID,
  p_reference TEXT,
  p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_refund public.workshop_refunds%ROWTYPE;
BEGIN
  SELECT * INTO v_refund FROM public.workshop_refunds WHERE id = p_refund_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WORKSHOP_REFUND_NOT_FOUND';
  END IF;
  IF v_refund.status = 'refunded' THEN
    RAISE EXCEPTION 'WORKSHOP_REFUND_ALREADY_COMPLETED';
  END IF;

  UPDATE public.workshop_refunds
  SET status = 'refunded',
      refunded_at = now(),
      refunded_by = p_admin_id,
      refund_reference = NULLIF(btrim(COALESCE(p_reference, '')), ''),
      admin_note = NULLIF(btrim(COALESCE(p_note, '')), '')
  WHERE id = p_refund_id
  RETURNING * INTO v_refund;

  IF v_refund.reason <> 'duplicate_payment' THEN
    UPDATE public.workshop_registrations
    SET status = 'refunded'
    WHERE id = v_refund.registration_id
      AND status = 'refund_pending';
  END IF;

  INSERT INTO public.workshop_email_outbox (registration_id, refund_id, kind)
  VALUES (v_refund.registration_id, v_refund.id, 'refund_completed');

  RETURN jsonb_build_object('refund', to_jsonb(v_refund));
END;
$function$;

-- ---------------------------------------------------------------------------
-- 12. Grants: backend (service_role) only
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.create_workshop_registration(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_workshop_registration(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO service_role;

REVOKE ALL ON FUNCTION public.confirm_workshop_registration_payment(UUID, TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_workshop_registration_payment(UUID, TEXT, NUMERIC) TO service_role;

REVOKE ALL ON FUNCTION public.cancel_workshop(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_workshop(UUID, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.delete_workshop_if_unused(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_workshop_if_unused(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.queue_workshop_update_emails(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_workshop_update_emails(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.complete_workshop_refund(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_workshop_refund(UUID, UUID, TEXT, TEXT) TO service_role;

-- Make PostgREST (Supabase API) pick up the new columns/tables immediately.
NOTIFY pgrst, 'reload schema';
