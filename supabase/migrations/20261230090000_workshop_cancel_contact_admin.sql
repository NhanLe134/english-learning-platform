-- Hủy workshop không còn tạo yêu cầu hoàn tiền tự động.
-- Mọi người đăng ký còn hiệu lực (đã thanh toán, miễn phí, đang giữ chỗ chờ thanh toán)
-- đều chuyển sang "cancelled" và nhận email báo hủy. Email hướng dẫn người đã thanh toán
-- liên hệ ban tổ chức (hotline/email) và gửi minh chứng để được hoàn tiền thủ công.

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
  v_paid_count INTEGER := 0;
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

  -- Mọi đăng ký còn hiệu lực: hủy và gửi email báo hủy (kèm hướng dẫn liên hệ hoàn tiền).
  -- paid_at được giữ nguyên để vẫn biết ai đã thanh toán.
  FOR v_reg IN
    UPDATE public.workshop_registrations
    SET status = 'cancelled', cancelled_at = now()
    WHERE workshop_id = p_workshop_id
      AND (
        status IN ('confirmed', 'attended')
        OR (status = 'pending_payment' AND expires_at > now())
      )
    RETURNING *
  LOOP
    INSERT INTO public.workshop_email_outbox (registration_id, kind)
    VALUES (v_reg.id, 'workshop_cancelled');
    v_notified_count := v_notified_count + 1;
    IF v_reg.paid_at IS NOT NULL AND v_reg.amount > 0 THEN
      v_paid_count := v_paid_count + 1;
    END IF;
  END LOOP;

  -- Giữ chỗ đã quá hạn: hủy, không gửi email. Nếu sau đó vẫn có tiền chuyển đến,
  -- confirm_workshop_registration_payment ghi nhận và gửi email hướng dẫn liên hệ.
  UPDATE public.workshop_registrations
  SET status = 'cancelled', cancelled_at = now()
  WHERE workshop_id = p_workshop_id
    AND status IN ('pending_payment', 'expired');

  RETURN jsonb_build_object(
    'paidCount', v_paid_count,
    'notifiedCount', v_notified_count
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_workshop(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_workshop(UUID, TEXT) TO service_role;
