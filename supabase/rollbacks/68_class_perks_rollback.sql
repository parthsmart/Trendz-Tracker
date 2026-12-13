-- Rollback for 68_class_perks.sql
-- Puts back the reward functions as they were before (owner/admin-only shop in XP),
-- hides coin items, removes the switch and the helper functions.
-- Kept: the currency columns, coin requests and their ledger rows (no hard deletes).
-- The ledger reason check keeps 'reward'/'refund' if such rows exist.

UPDATE public.reward_items SET active = false, updated_at = now() WHERE currency = 'coins' AND active;
DELETE FROM public.feature_flags WHERE key = 'class_perks';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.student_coin_ledger WHERE reason IN ('reward', 'refund')) THEN
    ALTER TABLE public.student_coin_ledger DROP CONSTRAINT IF EXISTS student_coin_ledger_reason_check;
    ALTER TABLE public.student_coin_ledger ADD CONSTRAINT student_coin_ledger_reason_check
      CHECK (reason IN ('chest', 'buy', 'duplicate', 'adjust'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.reward_balance(p_student uuid)
 RETURNS TABLE(earned bigint, spent bigint, balance bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT e.v + c.v, s.v, e.v + c.v - s.v
    FROM (SELECT COALESCE(sum(xp), 0)::bigint AS v FROM public.student_xp_events
           WHERE student_id = p_student AND day >= date '2026-11-01') e,
         (SELECT COALESCE(sum(amount), 0)::bigint AS v FROM public.reward_credits
           WHERE student_id = p_student) c,
         (SELECT COALESCE(sum(cost), 0)::bigint AS v FROM public.reward_redemptions
           WHERE student_id = p_student AND status IN ('requested', 'given')) s;
$function$;

CREATE OR REPLACE FUNCTION public.reward_shop(p_student uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_target uuid := COALESCE(p_student, auth.uid());
  b record;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF NOT public.xp_can_view(v_target) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.reward_balance(v_target);
  RETURN jsonb_build_object(
    'can_request', v_target = v_me,
    'earned', b.earned, 'spent', b.spent, 'balance', b.balance,
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'icon', i.icon,
                         'description', i.description, 'cost', i.cost, 'stock', i.stock) ORDER BY i.cost, i.name)
                         FROM public.reward_items i WHERE i.active
                          AND public.content_centre_ok(i.centre_id, v_target)), '[]'::jsonb),
    'redemptions', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'name', r.item_name, 'icon', r.item_icon,
                               'cost', r.cost, 'status', r.status, 'requested_at', r.requested_at,
                               'decided_at', r.decided_at, 'note', r.note) ORDER BY r.requested_at DESC)
                               FROM (SELECT * FROM public.reward_redemptions WHERE student_id = v_target
                                      ORDER BY requested_at DESC LIMIT 20) r), '[]'::jsonb)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.reward_request(p_item bigint)
 RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  i public.reward_items%ROWTYPE;
  b record;
  v_id bigint;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  PERFORM 1 FROM public.profiles WHERE id = v_me AND role = 'student' AND active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only students can ask for rewards.'; END IF;
  SELECT * INTO i FROM public.reward_items WHERE id = p_item FOR UPDATE;
  IF NOT FOUND OR NOT i.active OR NOT public.content_centre_ok(i.centre_id, v_me) THEN
    RAISE EXCEPTION 'This reward is not available.';
  END IF;
  IF i.stock IS NOT NULL AND i.stock <= 0 THEN RAISE EXCEPTION 'This reward is out of stock.'; END IF;
  IF (SELECT count(*) FROM public.reward_redemptions WHERE student_id = v_me AND status = 'requested') >= 3 THEN
    RAISE EXCEPTION 'You already have 3 requests waiting. Collect them from your trainer first.';
  END IF;
  SELECT * INTO b FROM public.reward_balance(v_me);
  IF b.balance < i.cost THEN RAISE EXCEPTION 'You need % more XP for this reward.', i.cost - b.balance; END IF;

  INSERT INTO public.reward_redemptions (student_id, item_id, item_name, item_icon, cost)
  VALUES (v_me, i.id, i.name, i.icon, i.cost) RETURNING id INTO v_id;
  IF i.stock IS NOT NULL THEN
    UPDATE public.reward_items SET stock = stock - 1, updated_at = now() WHERE id = i.id;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'balance', b.balance - i.cost);
END;
$function$;

CREATE OR REPLACE FUNCTION public.reward_cancel(p_id bigint)
 RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_item bigint;
BEGIN
  UPDATE public.reward_redemptions SET status = 'cancelled', decided_at = now(), decided_by = auth.uid()
   WHERE id = p_id AND student_id = auth.uid() AND status = 'requested'
  RETURNING item_id INTO v_item;
  IF NOT FOUND THEN RAISE EXCEPTION 'This request cannot be cancelled.'; END IF;
  UPDATE public.reward_items SET stock = stock + 1, updated_at = now() WHERE id = v_item AND stock IS NOT NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reward_admin()
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'icon', i.icon,
                         'description', i.description, 'cost', i.cost, 'stock', i.stock, 'active', i.active,
                         'given', (SELECT count(*) FROM public.reward_redemptions r WHERE r.item_id = i.id AND r.status = 'given'))
                         ORDER BY i.active DESC, i.cost, i.name) FROM public.reward_items i), '[]'::jsonb),
    'requests', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'student_id', r.student_id,
                            'student_name', p.full_name, 'student_code', p.student_code, 'level', p.level,
                            'name', r.item_name, 'icon', r.item_icon, 'cost', r.cost, 'status', r.status,
                            'requested_at', r.requested_at, 'decided_at', r.decided_at, 'note', r.note)
                            ORDER BY (r.status = 'requested') DESC, r.requested_at DESC)
                            FROM (SELECT * FROM public.reward_redemptions
                                   WHERE status = 'requested' OR requested_at > now() - interval '60 days'
                                   ORDER BY requested_at DESC LIMIT 200) r
                            JOIN public.profiles p ON p.id = r.student_id), '[]'::jsonb)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.reward_item_save(
  p_id bigint, p_name text, p_icon text, p_description text, p_cost integer, p_stock integer, p_active boolean)
 RETURNS bigint
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_id bigint;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.reward_items (name, icon, description, cost, stock, active, currency)
    VALUES (btrim(p_name), COALESCE(NULLIF(btrim(p_icon), ''), '🎁'), NULLIF(btrim(p_description), ''),
            p_cost, p_stock, COALESCE(p_active, true), 'xp')
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.reward_items
       SET name = btrim(p_name), icon = COALESCE(NULLIF(btrim(p_icon), ''), '🎁'),
           description = NULLIF(btrim(p_description), ''), cost = p_cost, stock = p_stock,
           active = COALESCE(p_active, true), updated_at = now()
     WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Reward not found.'; END IF;
  END IF;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reward_decide(p_id bigint, p_status text, p_note text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_item bigint;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501'; END IF;
  IF p_status NOT IN ('given', 'rejected') THEN RAISE EXCEPTION 'Unknown status'; END IF;
  UPDATE public.reward_redemptions
     SET status = p_status, decided_at = now(), decided_by = auth.uid(), note = NULLIF(btrim(p_note), '')
   WHERE id = p_id AND status = 'requested'
  RETURNING item_id INTO v_item;
  IF NOT FOUND THEN RAISE EXCEPTION 'This request was already handled.'; END IF;
  IF p_status = 'rejected' THEN
    UPDATE public.reward_items SET stock = stock + 1, updated_at = now() WHERE id = v_item AND stock IS NOT NULL;
  END IF;
END;
$function$;

ALTER TABLE public.reward_items ALTER COLUMN currency SET DEFAULT 'xp';
DROP FUNCTION IF EXISTS public.reward_refund(bigint);
DROP FUNCTION IF EXISTS public.reward_can_decide(uuid);
DROP FUNCTION IF EXISTS public.reward_staff_centre();
