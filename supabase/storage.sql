-- 비로자나 교육신청앱 — 포스터 저장소 버킷(bea-posters) 생성 (선택, 반복 실행해도 안전)
-- 관리자 화면의 "이미지 파일 올리기"를 쓰려면 필요합니다.
-- 버킷이 없어도 "이미지 주소(URL) 입력"은 그대로 동작합니다.
--
-- 주의: 관리자 화면은 Supabase Auth 로그인이 아니라 bea_api 세션으로 로그인하므로
--       Storage 업로드는 공개 키(anon)로 bea-posters 버킷에만 올리도록 INSERT 정책을 엽니다.
--       (5MB 이하 image/* 파일만 허용, 수정·삭제·목록 조회는 허용하지 않음)
--       Public 버킷이라 공개 주소(/storage/v1/object/public/bea-posters/...) 읽기는 SELECT 정책
--       없이도 되고, SELECT 정책을 넣으면 파일 목록이 노출되므로 넣지 않습니다.

insert into storage.buckets (id, name, public)
values ('bea-posters', 'bea-posters', true)
on conflict (id) do update set public = true;

drop policy if exists "bea_posters_public_read" on storage.objects;
drop policy if exists "bea_posters_anon_insert" on storage.objects;
create policy "bea_posters_anon_insert" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'bea-posters'
    and coalesce(metadata->>'mimetype', '') like 'image/%'
    and coalesce((metadata->>'size')::bigint, 0) <= 5242880
  );
