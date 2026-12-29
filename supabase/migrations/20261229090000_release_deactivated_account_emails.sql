-- Deactivated ("deleted") accounts stay in public.profiles so that courses,
-- classes and grading history that reference them keep working. Their email,
-- however, must be released so the same address can register again.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS original_email TEXT;

-- Release emails of accounts that were deactivated before this migration.
UPDATE public.profiles
SET original_email = COALESCE(original_email, email),
    email = 'deleted+' || id::text || '@deleted.invalid',
    deleted_at = COALESCE(deleted_at, updated_at, now()),
    updated_at = now()
WHERE status = 'deactivated'
  AND email NOT LIKE 'deleted+%@deleted.invalid';

-- Deleted accounts can no longer sign in.
DELETE FROM public.auth_credentials
WHERE user_id IN (SELECT id FROM public.profiles WHERE status = 'deactivated');

-- Release linked Google identities so the same Google account can sign up again.
DELETE FROM public.auth_identities
WHERE profile_id IN (SELECT id FROM public.profiles WHERE status = 'deactivated');

UPDATE public.auth_registration_details
SET google_id = NULL
WHERE google_id IS NOT NULL
  AND user_id IN (SELECT id FROM public.profiles WHERE status = 'deactivated');

UPDATE public.auth_sessions
SET revoked_at = COALESCE(revoked_at, now())
WHERE revoked_at IS NULL
  AND user_id IN (SELECT id FROM public.profiles WHERE status = 'deactivated');
