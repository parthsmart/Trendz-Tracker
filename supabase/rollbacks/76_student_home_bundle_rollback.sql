-- Rollback for 76_student_home_bundle.sql. The home page falls back to separate requests on its own.
DROP FUNCTION IF EXISTS public.student_home_bundle();
