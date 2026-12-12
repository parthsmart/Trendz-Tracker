-- Rollback for migration 59 (move students). Removes move_student(). Moves already made
-- stay as they are (students keep their new centre and teacher); the audit rows stay too.
DROP FUNCTION IF EXISTS public.move_student(uuid, uuid, uuid);
