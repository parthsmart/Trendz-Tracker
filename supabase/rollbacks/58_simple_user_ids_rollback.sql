-- Rollback for migration 58 (simple user IDs). Gives everyone who had an ID before 58
-- their old ID back as their login ID. People added after 58 keep their new ID (their
-- sign-in email was made from it, so it is the only ID that works for them).
-- Nothing is deleted: legacy_code, user_code_counters and the functions stay, so the
-- add-person screens keep working. Sign-in emails were never changed by 58.
-- TEACH_02/03/04 stay teachers (that was a correction, not part of the ID change);
-- change them back with set_person_role() from the site if ever needed.
--
-- To apply 58 again after this rollback, first run:
--   DELETE FROM public.user_code_counters;
-- (58 renumbers only while no counter exists.)

BEGIN;

-- Move new IDs out of the way first, so swapping back can never hit the unique index.
UPDATE public.profiles
   SET student_code = '~58~' || id::text
 WHERE legacy_code IS NOT NULL;

UPDATE public.profiles
   SET student_code = legacy_code,
       legacy_code = NULL
 WHERE legacy_code IS NOT NULL;

COMMIT;
