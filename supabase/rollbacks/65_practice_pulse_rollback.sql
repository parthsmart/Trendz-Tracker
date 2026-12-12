-- Rollback for 65_practice_pulse.sql (read-only functions, nothing else to undo).
DROP FUNCTION IF EXISTS public.practice_pulse(uuid);
DROP FUNCTION IF EXISTS public.student_practice_between(date, date);
