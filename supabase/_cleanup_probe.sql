-- 임시 정리: 로그인 확인용으로 만든 세션 삭제 후 남은 건수 확인
delete from public.bea_sessions;
select (select count(*) from public.bea_sessions) as sessions,
       (select count(*) from storage.objects where bucket_id = 'bea-posters') as posters,
       (select count(*) from public.bea_applications) as applications;
