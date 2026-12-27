-- 비로자나 교육신청앱 — 설치 확인용 SQL (읽기 전용)
-- bea_* 8개 표와 기존 teh_* 8개 표의 건수, RLS 켜짐 여부를 한 번에 확인합니다.
select 'bea' grp, 'bea_educations' tbl, count(*) n from public.bea_educations
union all select 'bea', 'bea_questions', count(*) from public.bea_questions
union all select 'bea', 'bea_applications', count(*) from public.bea_applications
union all select 'bea', 'bea_waitlist', count(*) from public.bea_waitlist
union all select 'bea', 'bea_cancels', count(*) from public.bea_cancels
union all select 'bea', 'bea_accounts', count(*) from public.bea_accounts
union all select 'bea', 'bea_settings', count(*) from public.bea_settings
union all select 'bea', 'bea_sessions', count(*) from public.bea_sessions
union all select 'teh', 'teh_events', count(*) from public.teh_events
union all select 'teh', 'teh_apps', count(*) from public.teh_apps
union all select 'teh', 'teh_details', count(*) from public.teh_details
union all select 'teh', 'teh_waitlist', count(*) from public.teh_waitlist
union all select 'teh', 'teh_accounts', count(*) from public.teh_accounts
union all select 'teh', 'teh_settings', count(*) from public.teh_settings
union all select 'teh', 'teh_sessions', count(*) from public.teh_sessions
union all select 'teh', 'teh_archives', count(*) from public.teh_archives
order by 1, 2;

select tablename, rowsecurity
from pg_tables
where schemaname = 'public' and (tablename like 'bea\_%' or tablename like 'teh\_%')
order by tablename;
