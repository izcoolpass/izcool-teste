-- D183 (owner, 2026-12-19): the one courtesy per card also covers a missing approved photo.
-- With no photo there is nothing to compare the face with, so that use is recorded with photo_confirmed = false.
-- Both checks only get wider: code from before this migration keeps working.

alter table app.redemptions drop constraint if exists redemptions_courtesy;
alter table app.redemptions add constraint redemptions_courtesy check (
  (courtesy = (courtesy_reason is not null)) and
  (not courtesy or status in ('approved', 'cancelled')) and
  (courtesy_reason is null or courtesy_reason in ('foto_pendente', 'aluno_suspenso', 'carteirinha_vencida'))
);

alter table app.redemptions drop constraint if exists redemptions_photo_confirmed;
alter table app.redemptions add constraint redemptions_photo_confirmed check (
  status not in ('approved', 'cancelled') or photo_confirmed or offline_validated or coalesce(courtesy_reason = 'foto_pendente', false)
);
