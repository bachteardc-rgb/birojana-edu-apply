-- 임시 정리: 라이브 점검용 더미 신청 삭제 + 로그인 세션 정리 후 건수 확인
delete from public.bea_applications
 where edu_id = 'josaseon2027' and phone = '010-0000-9999' and dharma_name = '점검테스트';
delete from public.bea_sessions;
select (select count(*) from public.bea_applications) as applications,
       (select count(*) from public.bea_sessions) as sessions,
       (select count(*) from public.bea_applications where edu_id = 'josaseon2027' and status in ('미납', '납부확인')) as confirmed;
