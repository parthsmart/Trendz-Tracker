-- Rollback for 69_homework_auto_credit.sql: removes the function and the switch.
-- Homework already credited stays credited (rows are kept; entries carry "auto": true).
DROP FUNCTION IF EXISTS public.homework_auto_credit();
DELETE FROM public.feature_flags WHERE key = 'homework_auto';
