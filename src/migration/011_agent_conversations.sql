-- Pulse PM — persisted agent chat history.
--
-- Messages are stored as the AI SDK's UIMessage `parts` array verbatim (JSONB)
-- rather than flattened to text: a turn is not just prose, it is the tool calls
-- with their inputs and results and any charts. Flattening would make a
-- reopened conversation lie about what the agent actually did.
-- Additive and idempotent.

CREATE TABLE IF NOT EXISTS agent_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'New chat',
  -- Last model used, so reopening a thread restores the picker.
  model TEXT,
  -- Running total across the thread, for the usage figure in the header.
  total_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The only list query: my threads in this workspace, most recent first.
CREATE INDEX IF NOT EXISTS idx_agent_conv_user
  ON agent_conversations(organization_id, user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS agent_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  parts JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_msg_conv
  ON agent_messages(conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- RLS — read-only, owner-scoped, authenticated (mirrors 003/009).
-- A conversation is private to the person who had it, not to the whole org.
-- ---------------------------------------------------------------------------
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['agent_conversations','agent_messages'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', tbl);
  END LOOP;
END $$;

DROP POLICY IF EXISTS agent_conv_select_own ON public.agent_conversations;
CREATE POLICY agent_conv_select_own ON public.agent_conversations
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS agent_msg_select_own ON public.agent_messages;
CREATE POLICY agent_msg_select_own ON public.agent_messages
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.agent_conversations c
      WHERE c.id = agent_messages.conversation_id AND c.user_id = auth.uid()
    )
  );

INSERT INTO schema_migrations (id) VALUES ('011_agent_conversations') ON CONFLICT DO NOTHING;
