-- Allow a team chat message to reference the message it is replying to.
ALTER TABLE public.team_messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id uuid
  REFERENCES public.team_messages(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS team_messages_reply_to_message_id_idx
  ON public.team_messages(reply_to_message_id);
