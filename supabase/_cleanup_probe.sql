-- 임시 정리: 테스트 로그인 세션과 포스터 저장소 업로드 확인 파일 삭제
delete from public.bea_sessions;
delete from storage.objects where bucket_id = 'bea-posters' and name = '__probe_test.png';
select (select count(*) from public.bea_sessions) as sessions,
       (select count(*) from storage.objects where bucket_id = 'bea-posters') as posters;
