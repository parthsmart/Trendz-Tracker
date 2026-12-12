-- Centre head home: who practised today.
--
--   * centre_today(centre): for each student of the centre (not deleted), the number of
--     practice entries today (India time), the date of their last entry and how many of
--     their entries from the last 7 days are still waiting to be verified.
--     Same gate as centre_panel(): heads and vice heads see only their own centre,
--     owners and directors any centre. Read only; returns counts and dates, no scores.
--
-- Nothing is changed or deleted. Rollback: supabase/rollbacks/60_centre_today_rollback.sql

CREATE OR REPLACE FUNCTION public.centre_today(p_centre uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_centre uuid := public.centre_panel_centre(p_centre);
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  RETURN jsonb_build_object(
    'today', v_today,
    'students', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', p.id,
               'today_entries', s.today_entries,
               'last_entry', s.last_entry,
               'pending_review', s.pending_review))
        FROM public.profiles p
        CROSS JOIN LATERAL (
          SELECT count(*) FILTER (WHERE r.entry_date = v_today AND COALESCE(r.total, 0) > 0) AS today_entries,
                 max(r.entry_date) FILTER (WHERE COALESCE(r.total, 0) > 0) AS last_entry,
                 count(*) FILTER (WHERE r.verified IS NOT TRUE AND r.entry_date >= v_today - 7) AS pending_review
            FROM public.results r
           WHERE r.student_id = p.id) s
       WHERE p.centre_id = v_centre AND p.role = 'student' AND p.deleted_at IS NULL), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.centre_today(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.centre_today(uuid) TO authenticated, service_role;
