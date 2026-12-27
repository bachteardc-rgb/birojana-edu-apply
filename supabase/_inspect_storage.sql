-- 포스터 버킷의 남은 행 확인 (임시)
select name, bucket_id, created_at, updated_at, last_accessed_at, metadata
from storage.objects
where bucket_id = 'bea-posters';
