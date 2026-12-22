-- Auditoria dos callbacks da Meta. Sem token. Acesso só pela service role.
CREATE TABLE IF NOT EXISTS public.instagram_meta_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('deauthorize', 'data_deletion')),
  confirmation_code text UNIQUE,
  ig_user_id text NOT NULL,
  tenant_ids uuid[] NOT NULL DEFAULT '{}',
  status text NOT NULL CHECK (status IN ('received', 'completed', 'not_found')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_instagram_meta_requests_user ON public.instagram_meta_requests (ig_user_id);

ALTER TABLE public.instagram_meta_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.instagram_meta_requests FROM anon, authenticated;
GRANT ALL ON public.instagram_meta_requests TO service_role;
