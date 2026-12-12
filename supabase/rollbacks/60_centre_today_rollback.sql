-- Rollback for 60_centre_today.sql: removes the read-only centre_today() function.
DROP FUNCTION IF EXISTS public.centre_today(uuid);
