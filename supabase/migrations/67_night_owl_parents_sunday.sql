-- 67_night_owl_parents_sunday.sql
-- Two student-facing switches, both "Only me" (owner preview) at first:
--   night_owl       10 pm to 5 am (India time) the student home turns calm: one short
--                   wind-down round, no duels or leaderboard tiles; the streak still counts.
--   parents_sunday  Sunday from 4 pm the student home shows "This week, for parents" with
--                   WhatsApp share; the shared text also has a Hindi version.
-- Switch rows only; no tables or functions. Safe to run twice (state set on first insert).

INSERT INTO public.feature_flags (key, label, group_name, description, state, sort_order) VALUES
  ('night_owl', 'Night-owl mode (10 pm to 5 am)', 'Comfort',
   'Late at night the student home offers one short wind-down round and hides duels and leaderboard tiles. Nothing is blocked and the streak still counts.', 'owner_only', 44),
  ('parents_sunday', 'Sunday parents card (English + Hindi)', 'Social',
   'On Sunday evening students see this week''s summary for parents with a WhatsApp button. The shared text also has a Hindi version.', 'owner_only', 34)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label, group_name = EXCLUDED.group_name,
      description = EXCLUDED.description, sort_order = EXCLUDED.sort_order;
