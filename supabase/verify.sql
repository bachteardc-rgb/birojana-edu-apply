-- 비로자나 교육신청앱 — 설치 확인용 SQL (읽기 전용)
-- bea_* 8개 표와 기존 teh_* 8개 표의 건수와 RLS 켜짐 여부를 한 결과 표로 확인합니다.
with counts as (
  select 'bea' grp, 'bea_educations'   tbl, (select count(*) from public.bea_educations)   n
  union all select 'bea', 'bea_questions',    (select count(*) from public.bea_questions)
  union all select 'bea', 'bea_applications', (select count(*) from public.bea_applications)
  union all select 'bea', 'bea_waitlist',     (select count(*) from public.bea_waitlist)
  union all select 'bea', 'bea_cancels',      (select count(*) from public.bea_cancels)
  union all select 'bea', 'bea_accounts',     (select count(*) from public.bea_accounts)
  union all select 'bea', 'bea_settings',     (select count(*) from public.bea_settings)
  union all select 'bea', 'bea_sessions',     (select count(*) from public.bea_sessions)
  union all select 'teh', 'teh_events',       (select count(*) from public.teh_events)
  union all select 'teh', 'teh_apps',         (select count(*) from public.teh_apps)
  union all select 'teh', 'teh_details',      (select count(*) from public.teh_details)
  union all select 'teh', 'teh_waitlist',     (select count(*) from public.teh_waitlist)
  union all select 'teh', 'teh_accounts',     (select count(*) from public.teh_accounts)
  union all select 'teh', 'teh_settings',     (select count(*) from public.teh_settings)
  union all select 'teh', 'teh_sessions',     (select count(*) from public.teh_sessions)
  union all select 'teh', 'teh_archives',     (select count(*) from public.teh_archives)
)
select c.grp, c.tbl, c.n, coalesce(p.rowsecurity, false) as rls
from counts c
left join pg_tables p on p.schemaname = 'public' and p.tablename = c.tbl
order by c.grp, c.tbl;
