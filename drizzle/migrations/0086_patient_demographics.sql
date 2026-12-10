-- Patient demographics printed on every clinical and billing document.
--
-- Records the additional demographic fields the documents carry. All three are
-- optional, so existing patients keep working; a document shows "Not recorded"
-- until the hospital captures the value.
alter table public.patients
  add column if not exists address text,
  add column if not exists ethnicity text,
  add column if not exists health_identifier text;
