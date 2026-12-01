-- The journal is the doctor's traceable record: entries are never edited or deleted.
CREATE OR REPLACE FUNCTION core.journal_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'core.journal_entries is append-only (% refused)', TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER journal_entries_append_only
  BEFORE UPDATE OR DELETE ON core.journal_entries
  FOR EACH ROW EXECUTE FUNCTION core.journal_append_only();
