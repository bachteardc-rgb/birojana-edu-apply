-- ============================================================================
--  비로자나 교육신청앱 — Supabase(PostgreSQL, 서울 리전) 스키마 + bea_api RPC
-- ----------------------------------------------------------------------------
--  · gas/Code.gs(Google Sheets + Apps Script) 백엔드와 demo-store.js(체험 모드)를
--    그대로 옮긴 것입니다. 응답 필드(camelCase) · 검증 규칙 · 초기 시드가 같습니다.
--  · 표 8개: bea_educations / bea_questions / bea_applications / bea_waitlist /
--            bea_cancels / bea_accounts / bea_settings / bea_sessions
--  · 모든 표는 RLS 켜짐 + 외부 정책 없음 + anon/authenticated 권한 회수.
--    외부에는 public.bea_api(text, jsonb) 단일 RPC(SECURITY DEFINER)만 열립니다.
--  · 40명 동시 제출 대비: submitApplication · promoteWaitlist 는 해당 교육 행을
--    SELECT ... FOR UPDATE 로 잠근 뒤 정원 검사를 트랜잭션 안에서 합니다.
--    idempotency_key UNIQUE 제약으로 같은 버튼 연타(중복 접수)를 막습니다.
--  · 비밀번호는 계정별 소금값 + SHA-256 해시(hex)로만 저장합니다(평문 금지).
--  · 이 파일에는 DB 비밀번호·API 키 같은 시크릿이 없습니다.
--    (초기 계정 admin / temple1234 는 기존 gas/Code.gs 시드와 같은 값입니다.)
--
--  실행 방법
--    Supabase Dashboard → SQL Editor → 이 파일 전체를 붙여 넣고 Run.
--    · 반복 실행해도 안전합니다(표는 if not exists, 함수는 create or replace,
--      시드는 on conflict do nothing). 이미 쌓인 신청·계정 자료를 지우지 않습니다.
--    · 처음부터 다시 만들려면 맨 아래 [참고] 초기화 블록의 주석을 풀고 실행하세요.
--
--  포스터 이미지 저장소(선택)
--    Supabase Dashboard → Storage → New bucket → 이름 bea-posters, Public: 켜짐.
--    버킷이 있으면 관리자 화면의 "이미지 파일 올리기"가 브라우저에서 바로
--    Storage 로 올리고 공개 주소를 돌려줍니다. 버킷이 없어도
--    "이미지 주소(URL) 입력"은 언제나 그대로 동작합니다.
-- ============================================================================

begin;

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. 표 8개
-- ----------------------------------------------------------------------------
create table if not exists public.bea_educations (
  id               text primary key,
  series           text not null default '',
  title            text not null default '',
  hanja            text not null default '',
  start_date       text not null default '',
  start_time       text not null default '',
  end_date         text not null default '',
  end_time         text not null default '',
  intro            text not null default '',
  target           text not null default '',
  capacity         integer not null default 0,
  fee              integer not null default 0,
  bank_info        text not null default '',
  location         text not null default '',
  contact          text not null default '',
  poster           text not null default '',
  status           text not null default 'open',      -- open(접수중) / upcoming(예정) / closed(마감) / ended(종료)
  program          jsonb not null default '[]'::jsonb, -- [{date, items:[...]}]
  teacher          jsonb not null default '{}'::jsonb, -- {name, role, bio, books}
  created_at       text not null default '',
  updated_at       text not null default ''
);

create table if not exists public.bea_questions (
  id          text primary key,
  edu_id      text not null references public.bea_educations(id) on delete cascade,
  label       text not null default '',
  type        text not null default 'text',            -- text / textarea / select / checkbox
  options     jsonb not null default '[]'::jsonb,
  required    boolean not null default false,
  sort_order  integer not null default 1,
  created_at  text not null default ''
);
create index if not exists bea_questions_edu_idx on public.bea_questions (edu_id, sort_order);

create table if not exists public.bea_applications (
  app_no            text not null,
  edu_id            text not null references public.bea_educations(id) on delete cascade,
  edu_title         text not null default '',
  phone             text not null default '',
  dharma_name       text not null default '',
  birth_year        integer not null default 0,        -- 세납
  ord_year          integer not null default 0,        -- 법납
  temple            text not null default '',
  jeon_history      text not null default '',          -- 내전 이력
  practice_history  text not null default '',          -- 선방이나 수행이력
  reason            text not null default '',          -- 교육 신청이유
  question          text not null default '',
  extra             jsonb not null default '{}'::jsonb,
  deposit_date      text not null default '',
  depositor         text not null default '',
  fee               integer not null default 0,
  status            text not null default '미확인',     -- 미확인(신규 기본) / 납부(입금확인) / 미납(실제 미입금) / 취소요청 / 환불완료
  cancel_token      text not null default '',
  memo              text not null default '',
  idempotency_key   text unique,                       -- 같은 버튼 연타 방지 (NULL 허용)
  created_at        text not null default '',
  updated_at        text not null default '',
  checked_by        text not null default '',
  checked_at        text not null default '',
  cancelled_at      text not null default '',
  refunded_at       text not null default '',
  primary key (edu_id, app_no)
);
create index if not exists bea_applications_edu_idx on public.bea_applications (edu_id, status);
create index if not exists bea_applications_name_phone_idx on public.bea_applications (dharma_name, phone);
create index if not exists bea_applications_token_idx on public.bea_applications (cancel_token);

create table if not exists public.bea_waitlist (
  wait_no           text not null,
  edu_id            text not null references public.bea_educations(id) on delete cascade,
  edu_title         text not null default '',
  phone             text not null default '',
  dharma_name       text not null default '',
  birth_year        integer not null default 0,
  ord_year          integer not null default 0,
  temple            text not null default '',
  jeon_history      text not null default '',
  practice_history  text not null default '',
  reason            text not null default '',
  question          text not null default '',
  extra             jsonb not null default '{}'::jsonb,
  status            text not null default '대기',        -- 대기 / 연락완료 / 승격 / 취소
  cancel_token      text not null default '',
  memo              text not null default '',
  contacted_at      text not null default '',
  promoted_app_no   text not null default '',
  cancel_reason     text not null default '',
  idempotency_key   text unique,
  created_at        text not null default '',
  updated_at        text not null default '',
  primary key (edu_id, wait_no)
);
create index if not exists bea_waitlist_edu_idx on public.bea_waitlist (edu_id, status);

create table if not exists public.bea_cancels (
  cancel_no       text not null,
  edu_id          text not null references public.bea_educations(id) on delete cascade,
  app_no          text not null,
  edu_title       text not null default '',
  dharma_name     text not null default '',
  phone           text not null default '',
  deposit_date    text not null default '',
  depositor       text not null default '',
  prev_status     text not null default '',             -- 원래 입금상태 (미확인 / 납부 / 미납)
  reason          text not null default '',
  refund_bank     text not null default '',
  refund_account  text not null default '',
  refund_holder   text not null default '',
  status          text not null default '환불대기',      -- 환불대기 / 환불완료
  requested_at    text not null default '',
  refunded_at     text not null default '',
  refunded_by     text not null default '',
  primary key (edu_id, cancel_no)
);
create index if not exists bea_cancels_edu_idx on public.bea_cancels (edu_id, status);

create table if not exists public.bea_accounts (
  id          text primary key,
  name        text not null default '',
  role        text not null default '직원',              -- 관리자 / 직원
  salt        text not null default '',
  hash        text not null default '',
  active      boolean not null default true,
  created_at  text not null default '',
  last_login  text not null default ''
);

create table if not exists public.bea_settings (
  key          text primary key,
  value        text not null default '',
  description  text not null default ''
);

create table if not exists public.bea_sessions (
  token       text primary key,
  account_id  text not null,
  expires_at  timestamptz not null
);
create index if not exists bea_sessions_account_idx on public.bea_sessions (account_id);

-- ----------------------------------------------------------------------------
-- 2. 도우미 함수
-- ----------------------------------------------------------------------------
create or replace function public.bea_now() returns text language sql stable as $$
  select to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI');
$$;

create or replace function public.bea_fail(p_msg text, p_code text default 'ERR') returns void language plpgsql as $$
begin
  raise exception using errcode = 'P0001', message = coalesce(p_msg, '처리하지 못했습니다.'), detail = coalesce(p_code, 'ERR');
end $$;

create or replace function public.bea_clean(p text, p_max integer default 200) returns text language sql immutable as $$
  select left(btrim(coalesce(p, '')), greatest(1, coalesce(p_max, 200)));
$$;

create or replace function public.bea_json_text(p jsonb, p_max integer default 200) returns text language plpgsql immutable as $$
declare t text;
begin
  if p is null then return ''; end if;
  if jsonb_typeof(p) in ('string', 'number') then t := p #>> '{}'; else return ''; end if;
  return left(btrim(coalesce(t, '')), greatest(1, coalesce(p_max, 200)));
end $$;

create or replace function public.bea_as_int(p jsonb) returns integer language plpgsql immutable as $$
declare v numeric;
begin
  if p is null or jsonb_typeof(p) = 'null' then return 0; end if;
  begin
    v := (p #>> '{}')::numeric;
  exception when others then
    return 0;
  end;
  if v is null then return 0; end if;
  if v > 2147483647 then return 2147483647; end if;
  if v < -2147483648 then return -2147483648; end if;
  return trunc(v)::integer;
end $$;

create or replace function public.bea_is_valid_date(p text) returns boolean language plpgsql immutable as $$
declare m text[]; y integer; mo integer; d integer;
begin
  m := regexp_match(coalesce(p, ''), '^(\d{4})-(\d{2})-(\d{2})$');
  if m is null then return false; end if;
  y := m[1]::integer; mo := m[2]::integer; d := m[3]::integer;
  if y < 1 or mo < 1 or mo > 12 or d < 1 then return false; end if;
  return d <= extract(day from (make_date(y, mo, 1) + interval '1 month - 1 day'))::integer;
end $$;

create or replace function public.bea_is_valid_time(p text) returns boolean language sql immutable as $$
  select btrim(coalesce(p, '')) ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$';
$$;

create or replace function public.bea_only_digits(p text) returns text language sql immutable as $$
  select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g');
$$;

-- 숫자만 넣어도 010-1234-5678 형식으로 맞춘다 (GAS normalizeMobile / demo-store 와 같은 규칙)
create or replace function public.bea_norm_mobile(p text) returns text language plpgsql immutable as $$
declare d text := public.bea_only_digits(p);
begin
  if length(d) = 11 then return substr(d, 1, 3) || '-' || substr(d, 4, 4) || '-' || substr(d, 8, 4); end if;
  if length(d) = 10 then return substr(d, 1, 3) || '-' || substr(d, 4, 3) || '-' || substr(d, 7, 4); end if;
  return btrim(coalesce(p, ''));
end $$;

create or replace function public.bea_is_valid_mobile(p text) returns boolean language sql immutable as $$
  select public.bea_norm_mobile(p) ~ '^01[016789]-[0-9]{3,4}-[0-9]{4}$';
$$;

create or replace function public.bea_safe_url(p text) returns boolean language sql immutable as $$
  select coalesce(p, '') ~* '^https?://' or coalesce(p, '') ~* '^data:image/(png|jpe?g|gif|webp|svg\+xml);';
$$;

-- GAS hashPassword_ 와 같은 방식: hex(SHA-256(salt + ':' + password))
create or replace function public.bea_hash_password(p_password text, p_salt text) returns text language sql immutable as $$
  select encode(sha256(convert_to(coalesce(p_salt, '') || ':' || coalesce(p_password, ''), 'UTF8')), 'hex');
$$;

create or replace function public.bea_new_salt() returns text language sql volatile as $$
  select left(replace(gen_random_uuid()::text, '-', ''), 24);
$$;

create or replace function public.bea_new_token() returns text language sql volatile as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

create or replace function public.bea_edu_prefix(p_edu_id text) returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(p_edu_id, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

create or replace function public.bea_next_app_no(p_edu_id text) returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_mx integer := 0; v_m text[];
begin
  for v_m in select regexp_match(a.app_no, '-([0-9]+)$') from public.bea_applications a where a.edu_id = p_edu_id loop
    if v_m is not null then v_mx := greatest(v_mx, v_m[1]::integer); end if;
  end loop;
  return public.bea_edu_prefix(p_edu_id) || '-' || lpad((v_mx + 1)::text, 3, '0');
end $$;

create or replace function public.bea_next_wait_no(p_edu_id text) returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_mx integer := 0; v_m text[];
begin
  for v_m in select regexp_match(w.wait_no, '-W([0-9]+)$') from public.bea_waitlist w where w.edu_id = p_edu_id loop
    if v_m is not null then v_mx := greatest(v_mx, v_m[1]::integer); end if;
  end loop;
  return public.bea_edu_prefix(p_edu_id) || '-W' || lpad((v_mx + 1)::text, 2, '0');
end $$;

create or replace function public.bea_next_cancel_no(p_edu_id text) returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_mx integer := 0; v_m text[];
begin
  for v_m in select regexp_match(c.cancel_no, '-C([0-9]+)$') from public.bea_cancels c where c.edu_id = p_edu_id loop
    if v_m is not null then v_mx := greatest(v_mx, v_m[1]::integer); end if;
  end loop;
  return public.bea_edu_prefix(p_edu_id) || '-C' || lpad((v_mx + 1)::text, 3, '0');
end $$;

-- ----------------------------------------------------------------------------
-- 3. 응답 변환 (gas/Code.gs · demo-store.js 와 같은 camelCase 필드)
-- ----------------------------------------------------------------------------
create or replace function public.bea_edu_json(e public.bea_educations) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', e.id, 'series', e.series, 'title', e.title, 'hanja', e.hanja,
    'startDate', e.start_date, 'startTime', e.start_time, 'endDate', e.end_date, 'endTime', e.end_time,
    'intro', e.intro, 'target', e.target, 'capacity', e.capacity, 'fee', e.fee,
    'bankInfo', e.bank_info, 'location', e.location, 'contact', e.contact, 'poster', e.poster,
    'status', e.status, 'program', coalesce(e.program, '[]'::jsonb), 'teacher', coalesce(e.teacher, '{}'::jsonb),
    'createdAt', e.created_at, 'updatedAt', e.updated_at
  );
$$;

create or replace function public.bea_edu_with_counts(e public.bea_educations) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_conf integer := 0; v_wait integer := 0;
begin
  select count(*) into v_conf from public.bea_applications a where a.edu_id = e.id and a.status in ('미확인', '납부', '미납', '납부확인');
  select count(*) into v_wait from public.bea_waitlist w where w.edu_id = e.id and w.status in ('대기', '연락완료');
  return public.bea_edu_json(e) || jsonb_build_object(
    'confirmedCount', coalesce(v_conf, 0),
    'waitCount', coalesce(v_wait, 0),
    'remaining', greatest(0, coalesce(e.capacity, 0) - coalesce(v_conf, 0)),
    'isFull', (coalesce(v_conf, 0) >= coalesce(e.capacity, 0))
  );
end $$;

create or replace function public.bea_question_json(q public.bea_questions) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', q.id, 'eduId', q.edu_id, 'label', q.label, 'type', q.type,
    'options', coalesce(q.options, '[]'::jsonb), 'required', q.required, 'order', q.sort_order
  );
$$;

create or replace function public.bea_app_json(a public.bea_applications) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'appNo', a.app_no, 'eduId', a.edu_id, 'eduTitle', a.edu_title, 'phone', a.phone, 'dharmaName', a.dharma_name,
    'birthYear', a.birth_year, 'ordYear', a.ord_year, 'temple', a.temple, 'jeonHistory', a.jeon_history,
    'practiceHistory', a.practice_history, 'reason', a.reason, 'question', a.question, 'extra', coalesce(a.extra, '{}'::jsonb),
    'depositDate', a.deposit_date, 'depositor', a.depositor, 'fee', a.fee, 'status', a.status, 'cancelToken', a.cancel_token,
    'memo', a.memo, 'createdAt', a.created_at, 'updatedAt', a.updated_at,
    'checkedBy', a.checked_by, 'checkedAt', a.checked_at, 'cancelledAt', a.cancelled_at, 'refundedAt', a.refunded_at
  );
$$;

create or replace function public.bea_wait_order(p_edu_id text, p_wait_no text) returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select t.rn::integer from (
      select w.wait_no, row_number() over (order by w.created_at, w.wait_no) as rn
      from public.bea_waitlist w
      where w.edu_id = p_edu_id and w.status in ('대기', '연락완료')
    ) t where t.wait_no = p_wait_no
  ), 0);
$$;

create or replace function public.bea_wait_json(w public.bea_waitlist) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'waitNo', w.wait_no, 'eduId', w.edu_id, 'eduTitle', w.edu_title, 'phone', w.phone, 'dharmaName', w.dharma_name,
    'birthYear', w.birth_year, 'ordYear', w.ord_year, 'temple', w.temple, 'jeonHistory', w.jeon_history,
    'practiceHistory', w.practice_history, 'reason', w.reason, 'question', w.question, 'extra', coalesce(w.extra, '{}'::jsonb),
    'status', w.status, 'cancelToken', w.cancel_token, 'memo', w.memo, 'contactedAt', w.contacted_at,
    'promotedAppNo', w.promoted_app_no, 'cancelReason', w.cancel_reason, 'createdAt', w.created_at, 'updatedAt', w.updated_at,
    'waitOrder', case when w.status in ('대기', '연락완료') then public.bea_wait_order(w.edu_id, w.wait_no) else 0 end
  );
$$;

create or replace function public.bea_cancel_json(c public.bea_cancels) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'cancelNo', c.cancel_no, 'appNo', c.app_no, 'eduId', c.edu_id, 'eduTitle', c.edu_title, 'dharmaName', c.dharma_name,
    'phone', c.phone, 'depositDate', c.deposit_date, 'depositor', c.depositor, 'prevStatus', c.prev_status,
    'reason', c.reason, 'refundBank', c.refund_bank, 'refundAccount', c.refund_account, 'refundHolder', c.refund_holder,
    'status', c.status, 'requestedAt', c.requested_at, 'refundedAt', c.refunded_at, 'refundedBy', c.refunded_by
  );
$$;

create or replace function public.bea_account_json(a public.bea_accounts) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', a.id, 'name', a.name, 'role', a.role, 'active', a.active,
    'createdAt', a.created_at, 'lastLogin', coalesce(a.last_login, '')
  );
$$;

create or replace function public.bea_settings_json() returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'orgName', coalesce((select s.value from public.bea_settings s where s.key = 'orgName'), '비로자나국제선원'),
    'defaultContact', coalesce((select s.value from public.bea_settings s where s.key = 'defaultContact'), ''),
    'appIntro', coalesce((select s.value from public.bea_settings s where s.key = 'appIntro'), '')
  );
$$;

create or replace function public.bea_educations_list() returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(public.bea_edu_with_counts(e) order by
      case e.status when 'open' then 0 when 'upcoming' then 1 when 'closed' then 2 when 'ended' then 3 else 9 end,
      e.start_date asc, e.created_at asc), '[]'::jsonb)
  from public.bea_educations e;
$$;

create or replace function public.bea_accounts_list() returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(public.bea_account_json(a) order by
      case a.role when '관리자' then 0 when '직원' then 1 else 9 end, a.id asc), '[]'::jsonb)
  from public.bea_accounts a;
$$;

-- 공개 상태: 신청 페이지가 한 번에 읽는 자료 (설정 · 교육 목록+인원 집계 · 추가 문항)
create or replace function public.bea_public_state() returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'settings', public.bea_settings_json(),
    'educations', public.bea_educations_list(),
    'questions', coalesce((select jsonb_agg(public.bea_question_json(q) order by q.edu_id, q.sort_order, q.id) from public.bea_questions q), '[]'::jsonb)
  );
$$;

-- ----------------------------------------------------------------------------
-- 4. 인증·세션·권한
-- ----------------------------------------------------------------------------
create or replace function public.bea_authorize(p_token text) returns public.bea_accounts language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_tok text;
begin
  v_tok := btrim(coalesce(p_token, ''));
  if v_tok = '' then perform public.bea_fail('로그인이 필요합니다. 다시 로그인해 주세요.', 'AUTH'); end if;
  select a.* into v_acc from public.bea_sessions s join public.bea_accounts a on a.id = s.account_id
    where s.token = v_tok and s.expires_at > now();
  if not found then perform public.bea_fail('로그인이 만료되었습니다. 다시 로그인해 주세요.', 'AUTH'); end if;
  if not v_acc.active then perform public.bea_fail('사용할 수 없는 계정입니다. 다시 로그인해 주세요.', 'AUTH'); end if;
  -- 자동 로그인 유지: 만료가 300일 아래로 남았으면 365일로 다시 늘린다
  update public.bea_sessions s set expires_at = now() + interval '365 days'
    where s.token = v_tok and s.expires_at < now() + interval '300 days';
  return v_acc;
end $$;

create or replace function public.bea_require_admin(p_token text) returns public.bea_accounts language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts;
begin
  v_acc := public.bea_authorize(p_token);
  if v_acc.role <> '관리자' then perform public.bea_fail('관리자만 할 수 있는 기능입니다.', 'FORBIDDEN'); end if;
  return v_acc;
end $$;

-- 본인 확인: cancelToken 이 맞거나, 법명 + 휴대전화 번호(숫자)가 모두 맞아야 한다
create or replace function public.bea_has_token_auth(p_record_token text, p_name text, p_phone text, p jsonb) returns boolean language plpgsql immutable as $$
declare v_tok text; v_nm text; v_dg text;
begin
  v_tok := btrim(coalesce(p->>'cancelToken', ''));
  if v_tok <> '' and v_tok = coalesce(p_record_token, '') then return true; end if;
  v_nm := public.bea_clean(p->>'dharmaName', 30);
  v_dg := public.bea_only_digits(p->>'phone');
  if v_nm <> '' and length(v_dg) >= 10 and v_nm = coalesce(p_name, '') and v_dg = public.bea_only_digits(p_phone) then return true; end if;
  return false;
end $$;

-- ----------------------------------------------------------------------------
-- 5. 추가 문항 답변 검증
-- ----------------------------------------------------------------------------
-- 수행이력서(1안) 학력·수행 줄 정리: [{school, period, major}] 또는 [{org, period}] 최대 10줄, 빈 줄은 뺀다
create or replace function public.bea_clean_hist_rows(p_arr jsonb, p_cols integer) returns jsonb
language plpgsql immutable set search_path = public, pg_temp as $$
declare v_row jsonb; v_out jsonb := '[]'::jsonb; v_a text; v_b text; v_c text; v_n integer := 0;
begin
  if p_arr is null or jsonb_typeof(p_arr) <> 'array' then return v_out; end if;
  for v_row in select e.elem from jsonb_array_elements(p_arr) as e(elem) limit 12 loop
    if jsonb_typeof(v_row) <> 'object' then continue; end if;
    if coalesce(p_cols, 2) >= 3 then
      v_a := left(btrim(coalesce(v_row->>'school', '')), 60);
      v_b := left(btrim(coalesce(v_row->>'period', '')), 40);
      v_c := left(btrim(coalesce(v_row->>'major', '')), 60);
      if v_a = '' and v_b = '' and v_c = '' then continue; end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object('school', v_a, 'period', v_b, 'major', v_c));
    else
      v_a := left(btrim(coalesce(v_row->>'org', '')), 60);
      v_b := left(btrim(coalesce(v_row->>'period', '')), 40);
      if v_a = '' and v_b = '' then continue; end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object('org', v_a, 'period', v_b));
    end if;
    v_n := v_n + 1;
    exit when v_n >= 10;
  end loop;
  return v_out;
end $$;

create or replace function public.bea_clean_extra(p_edu_id text, p_raw jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare q public.bea_questions; v jsonb; s text; t text; v_res jsonb := '{}'::jsonb;
begin
  for q in select * from public.bea_questions x where x.edu_id = p_edu_id order by x.sort_order, x.id loop
    v := coalesce(p_raw, '{}'::jsonb) -> q.id;
    if q.type = 'checkbox' then
      t := lower(public.bea_json_text(v, 20));
      if t in ('true', '예', 'on', '1', 'yes') then s := '예'; else s := ''; end if;
      if q.required and s = '' then perform public.bea_fail('"' || q.label || '" 항목을 확인해 주세요.', 'VALID'); end if;
      v_res := v_res || jsonb_build_object(q.id, s);
    elsif q.type = 'select' then
      s := public.bea_json_text(v, 60);
      if s = '' then
        if q.required then perform public.bea_fail('"' || q.label || '" 항목을 골라 주세요.', 'VALID'); end if;
        v_res := v_res || jsonb_build_object(q.id, '');
      else
        if not exists (select 1 from jsonb_array_elements_text(coalesce(q.options, '[]'::jsonb)) as o(val) where o.val = s) then
          perform public.bea_fail('"' || q.label || '" 항목의 선택지를 다시 골라 주세요.', 'VALID');
        end if;
        v_res := v_res || jsonb_build_object(q.id, s);
      end if;
    else
      s := public.bea_json_text(v, case when q.type = 'textarea' then 1000 else 200 end);
      if q.required and s = '' then perform public.bea_fail('"' || q.label || '" 항목을 입력해 주세요.', 'VALID'); end if;
      v_res := v_res || jsonb_build_object(q.id, s);
    end if;
  end loop;
  -- 수행이력서(1안) 확장 항목: 질문(q1…) 외에 신청서가 보내는 칸만 정해진 길이·숫자 규칙으로 정리해 extra 에 함께 보관
  -- (표·컬럼 DDL 변경 없음 — 기존 extra 키·기존 신청 건은 그대로 읽힌다)
  v_res := v_res || jsonb_build_object(
    'secularName', public.bea_clean(p_raw->>'secularName', 30),
    'dharmaRank', public.bea_clean(p_raw->>'dharmaRank', 30),
    'angoCount', case when public.bea_clean(p_raw->>'angoCount', 10) ~ '^[0-9]{1,3}$' then public.bea_clean(p_raw->>'angoCount', 10) else '' end,
    'address', public.bea_clean(p_raw->>'address', 200),
    'ordinationSaminiYear', case when public.bea_clean(p_raw->>'ordinationSaminiYear', 10) ~ '^[0-9]{4}$' then public.bea_clean(p_raw->>'ordinationSaminiYear', 10) else '' end,
    'ordinationBhikkhuniYear', case when public.bea_clean(p_raw->>'ordinationBhikkhuniYear', 10) ~ '^[0-9]{4}$' then public.bea_clean(p_raw->>'ordinationBhikkhuniYear', 10) else '' end,
    'eduOutside', public.bea_clean_hist_rows(p_raw->'eduOutside', 3),
    'eduInside', public.bea_clean_hist_rows(p_raw->'eduInside', 3),
    'meditationList', public.bea_clean_hist_rows(p_raw->'meditationList', 2)
  );
  return v_res;
end $$;

-- ----------------------------------------------------------------------------
-- 6. 공개 API (신청 페이지)
-- ----------------------------------------------------------------------------
create or replace function public.bea_get_public_state(p jsonb) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('state', public.bea_public_state());
$$;

create or replace function public.bea_submit_application(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev public.bea_educations;
  v_a public.bea_applications;
  v_w public.bea_waitlist;
  v_key text := public.bea_clean(p->>'idempotencyKey', 80);
  v_phone text; v_dharma text; v_birth_raw text; v_ord_raw text;
  v_birth integer; v_ord integer; v_temple text; v_jeon text; v_practice text; v_reason text; v_question text;
  v_extra jsonb; v_deposit_date text; v_depositor text;
  v_confirmed integer := 0; v_wait_count integer := 0; v_stamp text; v_token text;
  v_app_no text; v_wait_no text;
begin
  -- 같은 버튼 연타(중복 접수): 같은 idempotencyKey 로 이미 처리했으면 그 결과를 그대로 돌려준다
  if v_key <> '' then
    select * into v_a from public.bea_applications a where a.idempotency_key = v_key;
    if found then
      return jsonb_build_object('mode', 'application', 'appNo', v_a.app_no, 'cancelToken', v_a.cancel_token, 'eduId', v_a.edu_id,
        'eduTitle', v_a.edu_title, 'dharmaName', v_a.dharma_name, 'fee', v_a.fee, 'depositDate', v_a.deposit_date,
        'depositor', v_a.depositor, 'status', v_a.status, 'createdAt', v_a.created_at);
    end if;
    select * into v_w from public.bea_waitlist w where w.idempotency_key = v_key;
    if found then
      return jsonb_build_object('mode', 'waitlist', 'waitNo', v_w.wait_no, 'waitOrder', public.bea_wait_order(v_w.edu_id, v_w.wait_no),
        'cancelToken', v_w.cancel_token, 'eduId', v_w.edu_id, 'eduTitle', v_w.edu_title, 'dharmaName', v_w.dharma_name, 'createdAt', v_w.created_at);
    end if;
  end if;

  -- 40명 동시 제출 대비: 이 교육 행을 잠가 정원 검사를 한 줄로 세운다 (SELECT ... FOR UPDATE)
  select * into ev from public.bea_educations e where e.id = coalesce(p->>'eduId', '') for update;
  if not found then perform public.bea_fail('교육을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  if ev.status = 'closed' then perform public.bea_fail('지금은 신청을 받지 않습니다. (마감)', 'CLOSED'); end if;
  if ev.status = 'upcoming' then perform public.bea_fail('아직 접수 기간이 아닙니다. (예정)', 'CLOSED'); end if;
  if ev.status = 'ended' then perform public.bea_fail('종료된 교육입니다.', 'CLOSED'); end if;

  -- 신청자 정보 서버 측 이중 검증
  v_phone := public.bea_norm_mobile(p->>'phone');
  if not public.bea_is_valid_mobile(v_phone) then perform public.bea_fail('휴대전화 번호를 010-1234-5678 형식으로 입력해 주세요.', 'VALID'); end if;
  v_dharma := public.bea_clean(p->>'dharmaName', 30);
  if v_dharma = '' then perform public.bea_fail('법명을 입력해 주세요.', 'VALID'); end if;
  v_birth_raw := public.bea_clean(p->>'birthYear', 10);
  if v_birth_raw !~ '^[0-9]{1,3}$' then perform public.bea_fail('세납은 숫자로 입력해 주세요.', 'VALID'); end if;
  v_birth := v_birth_raw::integer;
  if v_birth < 1 or v_birth > 120 then perform public.bea_fail('세납은 1~120 사이의 숫자로 입력해 주세요.', 'VALID'); end if;
  v_ord_raw := public.bea_clean(p->>'ordYear', 10);
  if v_ord_raw !~ '^[0-9]{1,3}$' then perform public.bea_fail('법납은 숫자로 입력해 주세요.', 'VALID'); end if;
  v_ord := v_ord_raw::integer;
  if v_ord > 120 then perform public.bea_fail('법납은 0~120 사이의 숫자로 입력해 주세요.', 'VALID'); end if;
  v_temple := public.bea_clean(p->>'temple', 60);
  if v_temple = '' then perform public.bea_fail('소속을 입력해 주세요.', 'VALID'); end if;
  v_jeon := public.bea_clean(p->>'jeonHistory', 1000);
  v_practice := public.bea_clean(p->>'practiceHistory', 1000);
  v_reason := public.bea_clean(p->>'reason', 2000);
  if v_reason = '' then perform public.bea_fail('교육 신청이유를 입력해 주세요.', 'VALID'); end if;
  v_question := public.bea_clean(p->>'question', 2000);
  v_extra := public.bea_clean_extra(ev.id, p->'extra');

  select count(*) into v_confirmed from public.bea_applications a where a.edu_id = ev.id and a.status in ('미확인', '납부', '미납', '납부확인');
  select count(*) into v_wait_count from public.bea_waitlist w where w.edu_id = ev.id and w.status in ('대기', '연락완료');
  v_stamp := public.bea_now();
  v_token := public.bea_new_token();

  if v_confirmed >= coalesce(ev.capacity, 0) then
    -- 정원 마감 → 대기자 자동 등록 (입금 정보는 받지 않는다)
    v_wait_no := public.bea_next_wait_no(ev.id);
    insert into public.bea_waitlist (wait_no, edu_id, edu_title, phone, dharma_name, birth_year, ord_year, temple,
        jeon_history, practice_history, reason, question, extra, status, cancel_token, memo, contacted_at,
        promoted_app_no, cancel_reason, idempotency_key, created_at, updated_at)
    values (v_wait_no, ev.id, ev.title, v_phone, v_dharma, v_birth, v_ord, v_temple,
        v_jeon, v_practice, v_reason, v_question, v_extra, '대기', v_token, '', '', '', '', nullif(v_key, ''), v_stamp, v_stamp);
    return jsonb_build_object('mode', 'waitlist', 'waitNo', v_wait_no, 'waitOrder', v_wait_count + 1, 'cancelToken', v_token,
      'eduId', ev.id, 'eduTitle', ev.title, 'dharmaName', v_dharma, 'createdAt', v_stamp);
  end if;

  -- 정상 접수: 입금 정보(일자·입금자명) 필수
  v_deposit_date := public.bea_clean(p->>'depositDate', 10);
  if not public.bea_is_valid_date(v_deposit_date) then perform public.bea_fail('참가비 입금일자를 입력해 주세요. (예: 2026-12-27)', 'VALID'); end if;
  v_depositor := public.bea_clean(p->>'depositor', 30);
  if v_depositor = '' then perform public.bea_fail('입금자명을 입력해 주세요.', 'VALID'); end if;

  v_app_no := public.bea_next_app_no(ev.id);
  insert into public.bea_applications (app_no, edu_id, edu_title, phone, dharma_name, birth_year, ord_year, temple,
      jeon_history, practice_history, reason, question, extra, deposit_date, depositor, fee, status, cancel_token, memo,
      idempotency_key, created_at, updated_at, checked_by, checked_at, cancelled_at, refunded_at)
  values (v_app_no, ev.id, ev.title, v_phone, v_dharma, v_birth, v_ord, v_temple,
      v_jeon, v_practice, v_reason, v_question, v_extra, v_deposit_date, v_depositor, coalesce(ev.fee, 0), '미확인', v_token, '',
      nullif(v_key, ''), v_stamp, v_stamp, '', '', '', '');

  return jsonb_build_object('mode', 'application', 'appNo', v_app_no, 'cancelToken', v_token, 'eduId', ev.id, 'eduTitle', ev.title,
    'dharmaName', v_dharma, 'fee', coalesce(ev.fee, 0), 'depositDate', v_deposit_date, 'depositor', v_depositor,
    'status', '미확인', 'createdAt', v_stamp);
end $$;

create or replace function public.bea_lookup_application(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text; v_digits text; v_edu text; apps jsonb; waits jsonb;
begin
  v_name := public.bea_clean(p->>'dharmaName', 30);
  v_digits := public.bea_only_digits(p->>'phone');
  v_edu := public.bea_clean(p->>'eduId', 40);
  if v_name = '' then perform public.bea_fail('법명을 입력해 주세요.', 'VALID'); end if;
  if length(v_digits) < 10 then perform public.bea_fail('휴대전화 번호를 입력해 주세요.', 'VALID'); end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'appNo', a.app_no, 'status', a.status, 'fee', a.fee, 'depositDate', a.deposit_date, 'depositor', a.depositor,
    'createdAt', a.created_at, 'cancelledAt', a.cancelled_at, 'refundedAt', a.refunded_at
  ) order by a.created_at desc), '[]'::jsonb) into apps
  from public.bea_applications a
  where a.edu_id = v_edu and a.dharma_name = v_name and public.bea_only_digits(a.phone) = v_digits;

  select coalesce(jsonb_agg(jsonb_build_object(
    'waitNo', w.wait_no, 'status', w.status,
    'waitOrder', case when w.status in ('대기', '연락완료') then public.bea_wait_order(w.edu_id, w.wait_no) else 0 end,
    'promotedAppNo', w.promoted_app_no, 'createdAt', w.created_at
  ) order by w.created_at desc), '[]'::jsonb) into waits
  from public.bea_waitlist w
  where w.edu_id = v_edu and w.dharma_name = v_name and public.bea_only_digits(w.phone) = v_digits;

  return jsonb_build_object('applications', apps, 'waitlists', waits);
end $$;

-- 이 기기에 저장된 접수번호(대기번호) + cancelToken 으로 현재 상태를 새로 읽는다
create or replace function public.bea_get_my_records(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_r jsonb; v_out jsonb := '[]'::jsonb;
  v_a public.bea_applications; v_w public.bea_waitlist;
  v_tok text; v_kind text; v_no text; v_eid text; v_i integer;
begin
  for v_r in select t.value from jsonb_array_elements(case when jsonb_typeof(p->'records') = 'array' then p->'records' else '[]'::jsonb end) with ordinality as t(value, idx) where t.idx <= 30 loop
    v_kind := coalesce(v_r->>'kind', 'application');
    v_no := coalesce(v_r->>'no', '');
    v_eid := coalesce(v_r->>'eduId', '');
    v_tok := coalesce(v_r->>'cancelToken', '');
    if v_tok = '' then continue; end if;
    if v_kind = 'waitlist' then
      select * into v_w from public.bea_waitlist w where w.edu_id = v_eid and w.wait_no = v_no and w.cancel_token = v_tok;
      if found then
        v_out := v_out || jsonb_build_array(jsonb_build_object('eduId', v_w.edu_id, 'kind', 'waitlist', 'no', v_w.wait_no,
          'status', v_w.status, 'waitOrder', case when v_w.status in ('대기', '연락완료') then public.bea_wait_order(v_w.edu_id, v_w.wait_no) else 0 end,
          'promotedAppNo', v_w.promoted_app_no, 'createdAt', v_w.created_at));
      end if;
    else
      select * into v_a from public.bea_applications a where a.edu_id = v_eid and a.app_no = v_no and a.cancel_token = v_tok;
      if found then
        v_out := v_out || jsonb_build_array(jsonb_build_object('eduId', v_a.edu_id, 'kind', 'application', 'no', v_a.app_no,
          'status', v_a.status, 'fee', v_a.fee, 'depositDate', v_a.deposit_date, 'depositor', v_a.depositor,
          'createdAt', v_a.created_at, 'cancelledAt', v_a.cancelled_at, 'refundedAt', v_a.refunded_at));
      end if;
    end if;
  end loop;
  return jsonb_build_object('records', v_out);
end $$;

create or replace function public.bea_request_cancel(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_a public.bea_applications; v_c public.bea_cancels; v_stamp text;
begin
  select * into v_a from public.bea_applications a
    where a.edu_id = coalesce(p->>'eduId', '') and a.app_no = coalesce(p->>'appNo', '') for update;
  if not found then perform public.bea_fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  if not public.bea_has_token_auth(v_a.cancel_token, v_a.dharma_name, v_a.phone, p) then
    perform public.bea_fail('본인 확인에 실패했습니다. 법명과 휴대전화 번호를 확인해 주세요.', 'AUTH');
  end if;
  select * into v_c from public.bea_cancels c where c.edu_id = v_a.edu_id and c.app_no = v_a.app_no;
  if v_a.status = '환불완료' then perform public.bea_fail('이미 환불이 완료된 신청입니다.', 'VALID'); end if;
  if v_a.status = '취소요청' then
    if found then return jsonb_build_object('application', public.bea_app_json(v_a), 'cancel', public.bea_cancel_json(v_c), 'already', true); end if;
    perform public.bea_fail('이미 취소 요청된 신청입니다.', 'VALID');
  end if;
  if v_a.status not in ('미확인', '납부', '미납', '납부확인') then perform public.bea_fail('취소할 수 없는 상태입니다.', 'VALID'); end if;

  v_stamp := public.bea_now();
  insert into public.bea_cancels (cancel_no, edu_id, app_no, edu_title, dharma_name, phone, deposit_date, depositor,
      prev_status, reason, refund_bank, refund_account, refund_holder, status, requested_at, refunded_at, refunded_by)
  values (public.bea_next_cancel_no(v_a.edu_id), v_a.edu_id, v_a.app_no, v_a.edu_title, v_a.dharma_name, v_a.phone,
      v_a.deposit_date, v_a.depositor, v_a.status, public.bea_clean(p->>'reason', 500),
      public.bea_clean(p->>'refundBank', 40), public.bea_clean(p->>'refundAccount', 60), public.bea_clean(p->>'refundHolder', 40),
      '환불대기', v_stamp, '', '')
  returning * into v_c;
  update public.bea_applications a set status = '취소요청', cancelled_at = v_stamp, updated_at = v_stamp
    where a.edu_id = v_a.edu_id and a.app_no = v_a.app_no returning * into v_a;
  return jsonb_build_object('application', public.bea_app_json(v_a), 'cancel', public.bea_cancel_json(v_c));
end $$;

create or replace function public.bea_cancel_waitlist(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_w public.bea_waitlist;
begin
  select * into v_w from public.bea_waitlist w
    where w.edu_id = coalesce(p->>'eduId', '') and w.wait_no = coalesce(p->>'waitNo', '') for update;
  if not found then perform public.bea_fail('대기 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  if not public.bea_has_token_auth(v_w.cancel_token, v_w.dharma_name, v_w.phone, p) then
    perform public.bea_fail('본인 확인에 실패했습니다. 법명과 휴대전화 번호를 확인해 주세요.', 'AUTH');
  end if;
  if v_w.status = '승격' then perform public.bea_fail('이미 참가자로 확정되었습니다. 신청 취소로 진행해 주세요.', 'VALID'); end if;
  if v_w.status = '취소' then return jsonb_build_object('waitlist', public.bea_wait_json(v_w), 'already', true); end if;
  update public.bea_waitlist w set status = '취소', cancel_reason = public.bea_clean(p->>'reason', 500), updated_at = public.bea_now()
    where w.edu_id = v_w.edu_id and w.wait_no = v_w.wait_no returning * into v_w;
  return jsonb_build_object('waitlist', public.bea_wait_json(v_w));
end $$;

-- ----------------------------------------------------------------------------
-- 7. 로그인 · 관리자·직원 API
-- ----------------------------------------------------------------------------
create or replace function public.bea_login(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id text; v_pw text; v_acc public.bea_accounts; v_tok text;
begin
  v_id := public.bea_clean(p->>'id', 30);
  v_pw := coalesce(p->>'password', '');
  select * into v_acc from public.bea_accounts a where a.id = v_id;
  if not found or not v_acc.active or v_acc.hash <> public.bea_hash_password(v_pw, v_acc.salt) then
    perform public.bea_fail('아이디 또는 비밀번호가 맞지 않습니다.', 'LOGIN');
  end if;
  delete from public.bea_sessions s where s.expires_at <= now();
  v_tok := public.bea_new_token();
  insert into public.bea_sessions (token, account_id, expires_at) values (v_tok, v_acc.id, now() + interval '365 days');
  update public.bea_accounts a set last_login = public.bea_now() where a.id = v_acc.id;
  return jsonb_build_object('token', v_tok, 'user', jsonb_build_object('id', v_acc.id, 'name', v_acc.name, 'role', v_acc.role));
end $$;

create or replace function public.bea_logout(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.bea_sessions s where s.token = btrim(coalesce(p->>'token', ''));
  return '{}'::jsonb;
end $$;

create or replace function public.bea_change_password(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_pw text; v_salt text;
begin
  v_acc := public.bea_authorize(p->>'token');
  if v_acc.hash <> public.bea_hash_password(coalesce(p->>'currentPassword', ''), v_acc.salt) then
    perform public.bea_fail('현재 비밀번호가 맞지 않습니다.', 'VALID');
  end if;
  v_pw := coalesce(p->>'newPassword', '');
  if length(v_pw) < 6 then perform public.bea_fail('새 비밀번호는 6자 이상으로 정해 주세요.', 'VALID'); end if;
  v_salt := public.bea_new_salt();
  update public.bea_accounts a set salt = v_salt, hash = public.bea_hash_password(v_pw, v_salt) where a.id = v_acc.id;
  return '{}'::jsonb;
end $$;

create or replace function public.bea_get_admin_data(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts;
begin
  v_acc := public.bea_authorize(p->>'token');
  return jsonb_build_object(
    'user', jsonb_build_object('id', v_acc.id, 'name', v_acc.name, 'role', v_acc.role),
    'settings', public.bea_settings_json(),
    'educations', public.bea_educations_list(),
    'sheetUrl', '',
    'mode', 'live',
    'accounts', case when v_acc.role = '관리자' then public.bea_accounts_list() else '[]'::jsonb end
  );
end $$;

create or replace function public.bea_get_edu_data(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_ev public.bea_educations;
begin
  v_acc := public.bea_authorize(p->>'token');
  select * into v_ev from public.bea_educations e where e.id = coalesce(p->>'eduId', '');
  if not found then perform public.bea_fail('교육을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  return jsonb_build_object(
    'education', public.bea_edu_with_counts(v_ev),
    'applications', coalesce((select jsonb_agg(public.bea_app_json(a) order by a.app_no) from public.bea_applications a where a.edu_id = v_ev.id), '[]'::jsonb),
    'waitlist', coalesce((select jsonb_agg(public.bea_wait_json(w) order by w.created_at, w.wait_no) from public.bea_waitlist w where w.edu_id = v_ev.id), '[]'::jsonb),
    'cancels', coalesce((select jsonb_agg(public.bea_cancel_json(c) order by c.requested_at desc, c.cancel_no desc) from public.bea_cancels c where c.edu_id = v_ev.id), '[]'::jsonb),
    'questions', coalesce((select jsonb_agg(public.bea_question_json(q) order by q.sort_order, q.id) from public.bea_questions q where q.edu_id = v_ev.id), '[]'::jsonb)
  );
end $$;

create or replace function public.bea_toggle_payment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_a public.bea_applications; v_status text; v_stamp text;
begin
  v_acc := public.bea_authorize(p->>'token');
  select * into v_a from public.bea_applications a
    where a.edu_id = coalesce(p->>'eduId', '') and a.app_no = coalesce(p->>'appNo', '') for update;
  if not found then perform public.bea_fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  if v_a.status not in ('미확인', '납부', '미납', '납부확인') then perform public.bea_fail('취소·환불된 신청은 입금 상태를 바꿀 수 없습니다.', 'VALID'); end if;
  -- 상태 3단계: 미확인 / 납부 / 미납  (예전 paid 불리언도 호환: true→납부, false→미확인)
  v_status := coalesce(p->>'status', '');
  if v_status = '납부확인' then v_status := '납부'; end if;
  if v_status not in ('미확인', '납부', '미납') then
    if p ? 'paid' then
      v_status := case when coalesce(p->>'paid', 'false') in ('true', 't', '1', 'yes') then '납부' else '미확인' end;
    else
      perform public.bea_fail('입금 상태를 골라 주세요.', 'VALID');
    end if;
  end if;
  v_stamp := public.bea_now();
  update public.bea_applications a set
    status = v_status,
    checked_by = case when v_status = '납부' then v_acc.name else '' end,
    checked_at = case when v_status = '납부' then v_stamp else '' end,
    updated_at = v_stamp
    where a.edu_id = v_a.edu_id and a.app_no = v_a.app_no returning * into v_a;
  return jsonb_build_object('application', public.bea_app_json(v_a));
end $$;

create or replace function public.bea_save_memo(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_a public.bea_applications;
begin
  v_acc := public.bea_authorize(p->>'token');
  update public.bea_applications a set memo = public.bea_clean(p->>'memo', 1000), updated_at = public.bea_now()
    where a.edu_id = coalesce(p->>'eduId', '') and a.app_no = coalesce(p->>'appNo', '') returning * into v_a;
  if not found then perform public.bea_fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  return jsonb_build_object('application', public.bea_app_json(v_a));
end $$;

create or replace function public.bea_admin_cancel(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_a public.bea_applications; v_c public.bea_cancels; v_stamp text;
begin
  v_acc := public.bea_authorize(p->>'token');
  select * into v_a from public.bea_applications a
    where a.edu_id = coalesce(p->>'eduId', '') and a.app_no = coalesce(p->>'appNo', '') for update;
  if not found then perform public.bea_fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  select * into v_c from public.bea_cancels c where c.edu_id = v_a.edu_id and c.app_no = v_a.app_no;
  if v_a.status = '환불완료' then perform public.bea_fail('이미 환불이 완료된 신청입니다.', 'VALID'); end if;
  if v_a.status = '취소요청' then
    if found then return jsonb_build_object('application', public.bea_app_json(v_a), 'cancel', public.bea_cancel_json(v_c), 'already', true); end if;
    perform public.bea_fail('이미 취소 요청된 신청입니다.', 'VALID');
  end if;
  if v_a.status not in ('미확인', '납부', '미납', '납부확인') then perform public.bea_fail('취소할 수 없는 상태입니다.', 'VALID'); end if;

  v_stamp := public.bea_now();
  insert into public.bea_cancels (cancel_no, edu_id, app_no, edu_title, dharma_name, phone, deposit_date, depositor,
      prev_status, reason, refund_bank, refund_account, refund_holder, status, requested_at, refunded_at, refunded_by)
  values (public.bea_next_cancel_no(v_a.edu_id), v_a.edu_id, v_a.app_no, v_a.edu_title, v_a.dharma_name, v_a.phone,
      v_a.deposit_date, v_a.depositor, v_a.status, public.bea_clean(coalesce(nullif(p->>'reason', ''), '관리자 수동 취소'), 500),
      public.bea_clean(p->>'refundBank', 40), public.bea_clean(p->>'refundAccount', 60), public.bea_clean(p->>'refundHolder', 40),
      '환불대기', v_stamp, '', '')
  returning * into v_c;
  update public.bea_applications a set status = '취소요청', cancelled_at = v_stamp, updated_at = v_stamp
    where a.edu_id = v_a.edu_id and a.app_no = v_a.app_no returning * into v_a;
  return jsonb_build_object('application', public.bea_app_json(v_a), 'cancel', public.bea_cancel_json(v_c));
end $$;

create or replace function public.bea_confirm_refund(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_c public.bea_cancels; v_a public.bea_applications; v_stamp text;
begin
  v_acc := public.bea_authorize(p->>'token');
  select * into v_c from public.bea_cancels c
    where c.edu_id = coalesce(p->>'eduId', '') and c.cancel_no = coalesce(p->>'cancelNo', '') for update;
  if not found then perform public.bea_fail('취소·환불 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  if v_c.status <> '환불대기' then perform public.bea_fail('이미 환불 완료 처리된 건입니다.', 'VALID'); end if;
  v_stamp := public.bea_now();
  update public.bea_cancels c set status = '환불완료', refunded_at = v_stamp, refunded_by = v_acc.name
    where c.edu_id = v_c.edu_id and c.cancel_no = v_c.cancel_no returning * into v_c;
  update public.bea_applications a set status = '환불완료', refunded_at = v_stamp, updated_at = v_stamp
    where a.edu_id = v_c.edu_id and a.app_no = v_c.app_no returning * into v_a;
  return jsonb_build_object('cancel', public.bea_cancel_json(v_c),
    'application', case when v_a.app_no is null then 'null'::jsonb else public.bea_app_json(v_a) end);
end $$;

create or replace function public.bea_promote_waitlist(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_acc public.bea_accounts; v_w public.bea_waitlist; v_ev public.bea_educations; v_a public.bea_applications;
  v_confirmed integer := 0; v_stamp text; v_app_no text;
begin
  v_acc := public.bea_authorize(p->>'token');
  select * into v_w from public.bea_waitlist w
    where w.edu_id = coalesce(p->>'eduId', '') and w.wait_no = coalesce(p->>'waitNo', '') for update;
  if not found then perform public.bea_fail('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  if v_w.status not in ('대기', '연락완료') then perform public.bea_fail('대기 중인 신청만 참가자로 올릴 수 있습니다.', 'VALID'); end if;

  -- 정원 검사 잠금 (동시 승격·동시 신청으로 정원을 넘지 않게)
  select * into v_ev from public.bea_educations e where e.id = v_w.edu_id for update;
  if not found then perform public.bea_fail('교육을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  select count(*) into v_confirmed from public.bea_applications a where a.edu_id = v_ev.id and a.status in ('미확인', '납부', '미납', '납부확인');
  if v_confirmed >= coalesce(v_ev.capacity, 0) then
    perform public.bea_fail('정원이 가득 차 있어 참가자로 올릴 수 없습니다. 기존 신청을 취소 처리하거나 정원을 늘린 뒤 다시 시도해 주세요.', 'FULL');
  end if;

  v_stamp := public.bea_now();
  v_app_no := public.bea_next_app_no(v_ev.id);
  insert into public.bea_applications (app_no, edu_id, edu_title, phone, dharma_name, birth_year, ord_year, temple,
      jeon_history, practice_history, reason, question, extra, deposit_date, depositor, fee, status, cancel_token, memo,
      idempotency_key, created_at, updated_at, checked_by, checked_at, cancelled_at, refunded_at)
  values (v_app_no, v_ev.id, v_ev.title, v_w.phone, v_w.dharma_name, v_w.birth_year, v_w.ord_year, v_w.temple,
      v_w.jeon_history, v_w.practice_history, v_w.reason, v_w.question, coalesce(v_w.extra, '{}'::jsonb), '', '',
      coalesce(v_ev.fee, 0), '미확인', v_w.cancel_token, '대기자 승격 (' || v_w.wait_no || ')',
      null, v_stamp, v_stamp, '', '', '', '')
  returning * into v_a;
  update public.bea_waitlist w set status = '승격', promoted_app_no = v_app_no, updated_at = v_stamp
    where w.edu_id = v_w.edu_id and w.wait_no = v_w.wait_no returning * into v_w;
  return jsonb_build_object('application', public.bea_app_json(v_a), 'waitlist', public.bea_wait_json(v_w));
end $$;

create or replace function public.bea_set_wait_status(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_w public.bea_waitlist; v_contacted boolean; v_stamp text;
begin
  v_acc := public.bea_authorize(p->>'token');
  v_contacted := coalesce(p->>'contacted', 'false') in ('true', 't', '1', 'yes');
  select * into v_w from public.bea_waitlist w
    where w.edu_id = coalesce(p->>'eduId', '') and w.wait_no = coalesce(p->>'waitNo', '') for update;
  if not found then perform public.bea_fail('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  if v_w.status not in ('대기', '연락완료') then perform public.bea_fail('대기 중인 신청만 바꿀 수 있습니다.', 'VALID'); end if;
  v_stamp := public.bea_now();
  update public.bea_waitlist w set
    status = case when v_contacted then '연락완료' else '대기' end,
    contacted_at = case when v_contacted then v_stamp else '' end,
    memo = case when (p->>'memo') is not null then public.bea_clean(p->>'memo', 500) else w.memo end,
    updated_at = v_stamp
    where w.edu_id = v_w.edu_id and w.wait_no = v_w.wait_no returning * into v_w;
  return jsonb_build_object('waitlist', public.bea_wait_json(v_w));
end $$;

create or replace function public.bea_remove_wait(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_w public.bea_waitlist;
begin
  v_acc := public.bea_authorize(p->>'token');
  update public.bea_waitlist w set status = '취소',
      cancel_reason = public.bea_clean(coalesce(nullif(p->>'reason', ''), '관리자 취소'), 500), updated_at = public.bea_now()
    where w.edu_id = coalesce(p->>'eduId', '') and w.wait_no = coalesce(p->>'waitNo', '') returning * into v_w;
  if not found then perform public.bea_fail('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  return jsonb_build_object('waitlist', public.bea_wait_json(v_w));
end $$;

-- 교육 저장: 입력값 검증 + 새 행 또는 수정
create or replace function public.bea_save_education(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_acc public.bea_accounts;
  v_existing public.bea_educations;
  v_ev public.bea_educations;
  v_raw jsonb := coalesce(p->'education', '{}'::jsonb);
  v_id text; v_stamp text; v_cap integer; v_fee integer;
  v_program jsonb := '[]'::jsonb; v_items jsonb; v_day jsonb; v_date text; v_item jsonb; v_s text;
  v_teacher jsonb; v_poster text;
begin
  v_acc := public.bea_require_admin(p->>'token');
  v_stamp := public.bea_now();

  if public.bea_clean(p->>'eduId', 30) <> '' then
    select * into v_existing from public.bea_educations e where e.id = public.bea_clean(p->>'eduId', 30);
    if not found then perform public.bea_fail('교육을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
    v_ev.id := v_existing.id;
  else
    v_id := lower(public.bea_clean(v_raw->>'id', 30));
    if v_id !~ '^[a-z][a-z0-9-]{1,29}$' then
      perform public.bea_fail('교육 ID는 영문 소문자로 시작하는 2~30자의 영문·숫자·붙임표(-)로 지어 주세요.', 'VALID');
    end if;
    if exists (select 1 from public.bea_educations e where e.id = v_id) then
      perform public.bea_fail('이미 쓰고 있는 교육 ID입니다. 다른 ID를 입력해 주세요.', 'VALID');
    end if;
    v_ev.id := v_id;
  end if;

  v_ev.title := public.bea_json_text(v_raw->'title', 80);
  if v_ev.title = '' then perform public.bea_fail('강의명을 입력해 주세요.', 'VALID'); end if;
  v_ev.series := public.bea_json_text(v_raw->'series', 80);
  v_ev.hanja := public.bea_json_text(v_raw->'hanja', 20);
  v_ev.start_date := public.bea_json_text(v_raw->'startDate', 10);
  v_ev.end_date := public.bea_json_text(v_raw->'endDate', 10);
  if not public.bea_is_valid_date(v_ev.start_date) then perform public.bea_fail('시작일을 입력해 주세요.', 'VALID'); end if;
  if not public.bea_is_valid_date(v_ev.end_date) then perform public.bea_fail('종료일을 입력해 주세요.', 'VALID'); end if;
  if v_ev.end_date < v_ev.start_date then perform public.bea_fail('종료일은 시작일과 같거나 그 뒤여야 합니다.', 'VALID'); end if;
  v_ev.start_time := public.bea_json_text(v_raw->'startTime', 5);
  v_ev.end_time := public.bea_json_text(v_raw->'endTime', 5);
  if not public.bea_is_valid_time(v_ev.start_time) then perform public.bea_fail('시작 시각을 입력해 주세요. (예: 08:30)', 'VALID'); end if;
  if not public.bea_is_valid_time(v_ev.end_time) then perform public.bea_fail('종료 시각을 입력해 주세요. (예: 16:00)', 'VALID'); end if;
  if (v_ev.start_date || ' ' || v_ev.start_time) > (v_ev.end_date || ' ' || v_ev.end_time) then
    perform public.bea_fail('종료 일시는 시작 일시보다 뒤여야 합니다.', 'VALID');
  end if;
  v_ev.intro := public.bea_json_text(v_raw->'intro', 3000);
  v_ev.target := public.bea_json_text(v_raw->'target', 200);
  v_cap := public.bea_as_int(v_raw->'capacity');
  if v_cap < 1 or v_cap > 10000 then perform public.bea_fail('정원은 1명에서 10,000명 사이의 숫자로 입력해 주세요.', 'VALID'); end if;
  v_ev.capacity := v_cap;
  v_fee := public.bea_as_int(v_raw->'fee');
  if v_fee < 0 or v_fee > 100000000 then perform public.bea_fail('참가비는 0원에서 100,000,000원 사이의 숫자로 입력해 주세요.', 'VALID'); end if;
  v_ev.fee := v_fee;
  v_ev.bank_info := public.bea_json_text(v_raw->'bankInfo', 120);
  v_ev.location := public.bea_json_text(v_raw->'location', 200);
  v_ev.contact := public.bea_json_text(v_raw->'contact', 200);
  v_poster := btrim(public.bea_json_text(v_raw->'poster', 4000));
  if v_poster <> '' and not public.bea_safe_url(v_poster) then perform public.bea_fail('포스터 주소는 http(s) 주소나 이미지 파일이어야 합니다.', 'VALID'); end if;
  v_ev.poster := v_poster;
  if coalesce(v_raw->>'status', '') not in ('open', 'upcoming', 'closed', 'ended') then
    perform public.bea_fail('교육 상태를 골라 주세요.', 'VALID');
  end if;
  v_ev.status := v_raw->>'status';

  -- 일자별 일정 (최대 14일 × 24강좌, 빈 줄은 버린다)
  if jsonb_typeof(v_raw->'program') = 'array' then
    for v_day in select t.value from jsonb_array_elements(v_raw->'program') with ordinality as t(value, idx) where t.idx <= 14 loop
      v_items := '[]'::jsonb;
      if jsonb_typeof(v_day->'items') = 'array' then
        for v_item in select t2.value from jsonb_array_elements(v_day->'items') with ordinality as t2(value, idx2) where t2.idx2 <= 24 loop
          v_s := public.bea_json_text(v_item, 120);
          if v_s <> '' then v_items := v_items || jsonb_build_array(v_s); end if;
        end loop;
      end if;
      v_date := public.bea_json_text(v_day->'date', 40);
      if v_date <> '' or jsonb_array_length(v_items) > 0 then
        v_program := v_program || jsonb_build_array(jsonb_build_object('date', v_date, 'items', v_items));
      end if;
    end loop;
  end if;
  v_ev.program := v_program;

  v_teacher := jsonb_build_object(
    'name', public.bea_json_text(v_raw->'teacher'->'name', 40),
    'role', public.bea_json_text(v_raw->'teacher'->'role', 60),
    'bio', public.bea_json_text(v_raw->'teacher'->'bio', 1500),
    'books', public.bea_json_text(v_raw->'teacher'->'books', 200)
  );
  v_ev.teacher := v_teacher;

  if v_existing.id is not null then
    v_ev.created_at := coalesce(nullif(v_existing.created_at, ''), v_stamp);
    v_ev.updated_at := v_stamp;
    update public.bea_educations e set
      series = v_ev.series, title = v_ev.title, hanja = v_ev.hanja,
      start_date = v_ev.start_date, start_time = v_ev.start_time, end_date = v_ev.end_date, end_time = v_ev.end_time,
      intro = v_ev.intro, target = v_ev.target, capacity = v_ev.capacity, fee = v_ev.fee,
      bank_info = v_ev.bank_info, location = v_ev.location, contact = v_ev.contact, poster = v_ev.poster,
      status = v_ev.status, program = v_ev.program, teacher = v_ev.teacher, updated_at = v_stamp
      where e.id = v_ev.id;
  else
    v_ev.created_at := v_stamp;
    v_ev.updated_at := v_stamp;
    insert into public.bea_educations (id, series, title, hanja, start_date, start_time, end_date, end_time, intro, target,
        capacity, fee, bank_info, location, contact, poster, status, program, teacher, created_at, updated_at)
    values (v_ev.id, v_ev.series, v_ev.title, v_ev.hanja, v_ev.start_date, v_ev.start_time, v_ev.end_date, v_ev.end_time,
        v_ev.intro, v_ev.target, v_ev.capacity, v_ev.fee, v_ev.bank_info, v_ev.location, v_ev.contact, v_ev.poster,
        v_ev.status, v_ev.program, v_ev.teacher, v_stamp, v_stamp);
  end if;
  return jsonb_build_object('education', public.bea_edu_with_counts(v_ev));
end $$;

-- 추가 문항 저장 (이 교육의 문항 전체를 순서대로 다시 쓴다)
create or replace function public.bea_save_questions(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_acc public.bea_accounts; v_edu text; v_arr jsonb; v_n integer; v_i integer; v_q jsonb;
  v_new jsonb := '[]'::jsonb; v_label text; v_type text; v_opts jsonb; v_opt_raw jsonb; v_opt text;
  v_id text; v_used text[] := array[]::text[]; v_stamp text; v_req boolean; v_sort integer;
begin
  v_acc := public.bea_require_admin(p->>'token');
  v_edu := public.bea_clean(p->>'eduId', 40);
  if not exists (select 1 from public.bea_educations e where e.id = v_edu) then
    perform public.bea_fail('교육을 찾을 수 없습니다.', 'NOT_FOUND');
  end if;
  v_arr := coalesce(p->'questions', '[]'::jsonb);
  if jsonb_typeof(v_arr) <> 'array' then v_arr := '[]'::jsonb; end if;
  v_n := jsonb_array_length(v_arr);
  if v_n > 30 then perform public.bea_fail('추가 문항은 30개까지 만들 수 있습니다.', 'VALID'); end if;
  v_stamp := public.bea_now();

  for v_i in 0 .. v_n - 1 loop
    v_q := v_arr -> v_i;
    v_label := public.bea_json_text(v_q->'label', 120);
    if v_label = '' then perform public.bea_fail('추가 문항 ' || (v_i + 1) || '의 질문 내용을 입력해 주세요.', 'VALID'); end if;
    v_type := coalesce(v_q->>'type', 'text');
    if v_type not in ('text', 'textarea', 'select', 'checkbox') then v_type := 'text'; end if;
    v_opts := '[]'::jsonb;
    if v_type = 'select' then
      v_opt_raw := v_q->'options';
      if jsonb_typeof(v_opt_raw) = 'string' then
        for v_opt in select btrim(x) from regexp_split_to_table(v_opt_raw #>> '{}', ',') as x loop
          if v_opt <> '' and not (v_opts @> jsonb_build_array(left(v_opt, 50))) then v_opts := v_opts || jsonb_build_array(left(v_opt, 50)); end if;
        end loop;
      elsif jsonb_typeof(v_opt_raw) = 'array' then
        for v_opt in select public.bea_json_text(t.value, 50) from jsonb_array_elements(v_opt_raw) as t(value) loop
          if v_opt <> '' and not (v_opts @> jsonb_build_array(v_opt)) then v_opts := v_opts || jsonb_build_array(v_opt); end if;
        end loop;
      end if;
      if jsonb_array_length(v_opts) = 0 then
        perform public.bea_fail('"' || v_label || '" 선택형 문항에는 선택지를 1개 이상 넣어 주세요.', 'VALID');
      end if;
    end if;
    v_id := public.bea_json_text(v_q->'id', 40);
    if v_id = '' or v_id = any(v_used) or not exists (select 1 from public.bea_questions q where q.edu_id = v_edu and q.id = v_id) then
      v_id := 'q' || left(replace(gen_random_uuid()::text, '-', ''), 10);
    end if;
    v_used := array_append(v_used, v_id);
    v_req := coalesce(v_q->'required', 'false'::jsonb) = 'true'::jsonb;
    v_sort := v_i + 1;
    v_new := v_new || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'label', v_label, 'type', v_type, 'options', v_opts, 'required', v_req, 'sort_order', v_sort));
  end loop;

  delete from public.bea_questions q where q.edu_id = v_edu;
  insert into public.bea_questions (id, edu_id, label, type, options, required, sort_order, created_at)
  select x->>'id', v_edu, x->>'label', x->>'type', coalesce(x->'options', '[]'::jsonb),
         coalesce((x->>'required')::boolean, false), (x->>'sort_order')::integer, v_stamp
  from jsonb_array_elements(v_new) as t(x)
  order by (x->>'sort_order')::integer;

  return jsonb_build_object('questions', coalesce((
    select jsonb_agg(public.bea_question_json(q) order by q.sort_order, q.id) from public.bea_questions q where q.edu_id = v_edu
  ), '[]'::jsonb));
end $$;

-- 포스터 업로드: Supabase 모드에서는 브라우저가 Storage(bea-posters)로 직접 올린다.
create or replace function public.bea_upload_poster(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.bea_require_admin(p->>'token');
  perform public.bea_fail('Supabase 연동에서는 포스터 이미지를 저장소 버킷(bea-posters)에 올리거나 이미지 주소(URL)를 입력해 주세요.', 'UPLOAD');
  return '{}'::jsonb;
end $$;

create or replace function public.bea_save_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_org text; v_contact text; v_intro text;
begin
  v_acc := public.bea_require_admin(p->>'token');
  v_org := public.bea_clean(p->'settings'->>'orgName', 40);
  if v_org = '' then perform public.bea_fail('사찰·기관명을 입력해 주세요.', 'VALID'); end if;
  v_contact := public.bea_clean(p->'settings'->>'defaultContact', 60);
  v_intro := public.bea_clean(p->'settings'->>'appIntro', 400);
  insert into public.bea_settings (key, value, description) values ('orgName', v_org, '사찰·기관명')
    on conflict (key) do update set value = excluded.value;
  insert into public.bea_settings (key, value, description) values ('defaultContact', v_contact, '기본 문의처')
    on conflict (key) do update set value = excluded.value;
  insert into public.bea_settings (key, value, description) values ('appIntro', v_intro, '앱 소개문')
    on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('settings', public.bea_settings_json());
end $$;

-- ===== 계정 관리 (관리자) =====
create or replace function public.bea_list_accounts(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.bea_require_admin(p->>'token');
  return jsonb_build_object('accounts', public.bea_accounts_list());
end $$;

create or replace function public.bea_create_account(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_id text; v_name text; v_role text; v_pw text; v_salt text; v_new public.bea_accounts;
begin
  v_acc := public.bea_require_admin(p->>'token');
  v_id := public.bea_clean(p->>'id', 20);
  if v_id !~ '^[A-Za-z0-9가-힣_-]{2,20}$' then
    perform public.bea_fail('아이디는 2~20자의 영문·숫자·한글·밑줄·붙임표로 지어 주세요.', 'VALID');
  end if;
  if exists (select 1 from public.bea_accounts a where a.id = v_id) then perform public.bea_fail('이미 있는 아이디입니다.', 'VALID'); end if;
  v_name := public.bea_clean(p->>'name', 30);
  if v_name = '' then perform public.bea_fail('이름을 입력해 주세요.', 'VALID'); end if;
  v_role := case when p->>'role' = '관리자' then '관리자' else '직원' end;
  v_pw := coalesce(p->>'password', '');
  if length(v_pw) < 6 then perform public.bea_fail('비밀번호는 6자 이상으로 정해 주세요.', 'VALID'); end if;
  v_salt := public.bea_new_salt();
  insert into public.bea_accounts (id, name, role, salt, hash, active, created_at, last_login)
  values (v_id, v_name, v_role, v_salt, public.bea_hash_password(v_pw, v_salt), true, public.bea_now(), '')
  returning * into v_new;
  return jsonb_build_object('account', public.bea_account_json(v_new));
end $$;

create or replace function public.bea_update_account(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_t public.bea_accounts; v_name text; v_role text; v_admins integer;
begin
  v_acc := public.bea_require_admin(p->>'token');
  select * into v_t from public.bea_accounts a where a.id = public.bea_clean(p->>'id', 20) for update;
  if not found then perform public.bea_fail('계정을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  v_name := public.bea_clean(p->>'name', 30);
  if v_name = '' then perform public.bea_fail('이름을 입력해 주세요.', 'VALID'); end if;
  v_role := case when p->>'role' = '관리자' then '관리자' else '직원' end;
  if v_t.role = '관리자' and v_t.active and v_role <> '관리자' then
    select count(*) into v_admins from public.bea_accounts a where a.role = '관리자' and a.active;
    if v_admins <= 1 then perform public.bea_fail('마지막 관리자 계정은 역할을 바꿀 수 없습니다.', 'VALID'); end if;
  end if;
  update public.bea_accounts a set name = v_name, role = v_role where a.id = v_t.id returning * into v_t;
  return jsonb_build_object('account', public.bea_account_json(v_t));
end $$;

create or replace function public.bea_reset_password(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acc public.bea_accounts; v_t public.bea_accounts; v_pw text; v_salt text;
begin
  v_acc := public.bea_require_admin(p->>'token');
  select * into v_t from public.bea_accounts a where a.id = public.bea_clean(p->>'id', 20) for update;
  if not found then perform public.bea_fail('계정을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  v_pw := coalesce(p->>'newPassword', '');
  if length(v_pw) < 6 then perform public.bea_fail('비밀번호는 6자 이상으로 정해 주세요.', 'VALID'); end if;
  v_salt := public.bea_new_salt();
  update public.bea_accounts a set salt = v_salt, hash = public.bea_hash_password(v_pw, v_salt)
    where a.id = v_t.id returning * into v_t;
  return jsonb_build_object('account', public.bea_account_json(v_t));
end $$;

create or replace function public.bea_toggle_account(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me public.bea_accounts; v_t public.bea_accounts; v_active boolean; v_admins integer;
begin
  v_me := public.bea_require_admin(p->>'token');
  select * into v_t from public.bea_accounts a where a.id = public.bea_clean(p->>'id', 20) for update;
  if not found then perform public.bea_fail('계정을 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  v_active := coalesce(p->>'active', 'false') in ('true', 't', '1', 'yes');
  if v_t.id = v_me.id and not v_active then perform public.bea_fail('본인 계정은 사용 중지할 수 없습니다.', 'VALID'); end if;
  if v_t.role = '관리자' and v_t.active and not v_active then
    select count(*) into v_admins from public.bea_accounts a where a.role = '관리자' and a.active;
    if v_admins <= 1 then perform public.bea_fail('마지막 관리자 계정은 사용 중지할 수 없습니다.', 'VALID'); end if;
  end if;
  update public.bea_accounts a set active = v_active where a.id = v_t.id returning * into v_t;
  return jsonb_build_object('account', public.bea_account_json(v_t));
end $$;

-- ----------------------------------------------------------------------------
-- 8. 단일 진입점 RPC (화이트리스트 27개 액션)
-- ----------------------------------------------------------------------------
create or replace function public.bea_api(p_action text, p_payload jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_action text := coalesce(p_action, '');
  p jsonb := coalesce(p_payload, '{}'::jsonb);
  res jsonb;
  v_msg text;
  v_detail text;
begin
  if v_action not in (
    'getPublicState', 'submitApplication', 'lookupApplication', 'getMyRecords', 'requestCancel', 'cancelWaitlist',
    'login', 'logout', 'changePassword', 'getAdminData', 'getEduData',
    'togglePayment', 'saveMemo', 'adminCancel', 'confirmRefund', 'promoteWaitlist', 'setWaitStatus', 'removeWait',
    'saveEducation', 'saveQuestions', 'uploadPoster', 'saveSettings',
    'listAccounts', 'createAccount', 'updateAccount', 'resetPassword', 'toggleAccount'
  ) then
    return jsonb_build_object('ok', false, 'code', 'ACTION', 'message', '알 수 없는 요청입니다. (' || v_action || ')');
  end if;

  -- 쓰기 요청은 트랜잭션 잠금을 한 줄로 세워 번호(접수번호·대기번호·취소번호)가 겹치지 않게 한다.
  if v_action in (
    'submitApplication', 'requestCancel', 'cancelWaitlist', 'login', 'logout', 'changePassword',
    'togglePayment', 'saveMemo', 'adminCancel', 'confirmRefund', 'promoteWaitlist', 'setWaitStatus', 'removeWait',
    'saveEducation', 'saveQuestions', 'saveSettings', 'createAccount', 'updateAccount', 'resetPassword', 'toggleAccount'
  ) then
    perform pg_advisory_xact_lock(732001927);
  end if;

  begin
    res := case v_action
      when 'getPublicState' then public.bea_get_public_state(p)
      when 'submitApplication' then public.bea_submit_application(p)
      when 'lookupApplication' then public.bea_lookup_application(p)
      when 'getMyRecords' then public.bea_get_my_records(p)
      when 'requestCancel' then public.bea_request_cancel(p)
      when 'cancelWaitlist' then public.bea_cancel_waitlist(p)
      when 'login' then public.bea_login(p)
      when 'logout' then public.bea_logout(p)
      when 'changePassword' then public.bea_change_password(p)
      when 'getAdminData' then public.bea_get_admin_data(p)
      when 'getEduData' then public.bea_get_edu_data(p)
      when 'togglePayment' then public.bea_toggle_payment(p)
      when 'saveMemo' then public.bea_save_memo(p)
      when 'adminCancel' then public.bea_admin_cancel(p)
      when 'confirmRefund' then public.bea_confirm_refund(p)
      when 'promoteWaitlist' then public.bea_promote_waitlist(p)
      when 'setWaitStatus' then public.bea_set_wait_status(p)
      when 'removeWait' then public.bea_remove_wait(p)
      when 'saveEducation' then public.bea_save_education(p)
      when 'saveQuestions' then public.bea_save_questions(p)
      when 'uploadPoster' then public.bea_upload_poster(p)
      when 'saveSettings' then public.bea_save_settings(p)
      when 'listAccounts' then public.bea_list_accounts(p)
      when 'createAccount' then public.bea_create_account(p)
      when 'updateAccount' then public.bea_update_account(p)
      when 'resetPassword' then public.bea_reset_password(p)
      when 'toggleAccount' then public.bea_toggle_account(p)
    end;
    return jsonb_build_object('ok', true) || coalesce(res, '{}'::jsonb);
  exception when others then
    get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
    return jsonb_build_object(
      'ok', false,
      'code', coalesce(nullif(v_detail, ''), 'ERR'),
      'message', coalesce(v_msg, '처리하지 못했습니다.'));
  end;
end $$;

-- ----------------------------------------------------------------------------
-- 9. 잠금: RLS 켜기 + 외부 직접 접근 차단 + bea_api 만 열기
-- ----------------------------------------------------------------------------
alter table public.bea_educations   enable row level security;
alter table public.bea_questions    enable row level security;
alter table public.bea_applications enable row level security;
alter table public.bea_waitlist     enable row level security;
alter table public.bea_cancels      enable row level security;
alter table public.bea_accounts     enable row level security;
alter table public.bea_settings     enable row level security;
alter table public.bea_sessions     enable row level security;

revoke all on table public.bea_educations, public.bea_questions, public.bea_applications, public.bea_waitlist,
  public.bea_cancels, public.bea_accounts, public.bea_settings, public.bea_sessions from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

revoke all on function public.bea_api(text, jsonb) from public;
grant execute on function public.bea_api(text, jsonb) to anon, authenticated;

-- 내부 함수는 bea_api 안에서만 쓰이고 외부에서는 직접 부를 수 없게 한다.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'bea\_%' and p.proname <> 'bea_api'
  loop
    execute 'revoke all on function ' || r.sig || ' from public, anon, authenticated';
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 10. 초기 시드 (반복 실행해도 안전: on conflict do nothing)
-- ----------------------------------------------------------------------------
-- 시드: 설정 3건
insert into public.bea_settings (key, value, description) values
  ('orgName', '비로자나국제선원', '사찰·기관명'),
  ('defaultContact', '02-6012-1731', '기본 문의처'),
  ('appIntro', '비로자나국제선원에서 마련한 스님 대상 교육 일정을 확인하고 신청하실 수 있습니다. 교육을 누르면 자세한 안내와 신청서가 열립니다.', '앱 소개문')
on conflict (key) do nothing;

-- 시드: 예시 교육 1종 (조사선과 마음수행 · 2027-02-26 ~ 28 · 2박 3일 · 정원 25 · 참가비 200,000원)
insert into public.bea_educations (id, series, title, hanja, start_date, start_time, end_date, end_time, intro, target,
    capacity, fee, bank_info, location, contact, poster, status, program, teacher, created_at, updated_at) values
  ('josaseon2027', '초기불교에서 선까지 · 제2차 강좌', '조사선과 마음수행', '祖師禪', '2027-02-26', '08:30', '2027-02-28', '16:00',
   '비로자나국제선원에서는 고운사 화엄승가대학원 원장이신 등현스님을 모시고 <초기불교에서 선까지> 제2차 조사선과 마음수행 강좌를 진행합니다. 초기불교에서 마조·달마·승찬·아비달마·유식·중관·신수·혜능에 이르기까지 마음의 정의와 올바른 수행지표를 짚어 봄으로써 화두선을 꽃 피울 수 있는 안목을 여는 특강입니다. 조사선에 대한 깊은 이해와 수행에 관심 있는 분들의 많은 참여 바랍니다.',
   '대한불교조계종 비구니 스님 누구나 (숙식 가능)', 25, 200000, '우리은행 1006-401-277347 비로자나국제선원',
   '서울시 서대문구 홍제내길 42 (비로자나국제선원)', '비로자나국제선원 02-6012-1731 · 휴대전화 010-9674-5063', '', 'open',
   '[{"date": "2월 26일(금)", "items": ["마조의 마음과 수행실참", "달마의 마음과 수행실참", "승찬대사의 마음과 수행실참"]}, {"date": "2월 27일(토)", "items": ["초기불교와 조사선의 마음과 수행", "아비담마의 마음과 수행실참", "견심과 견성: 유식과 중관의 수행실참"]}, {"date": "2월 28일(일)", "items": ["신수와 혜능의 마음과 수행실참", "화두란 무엇인가? 돈수와 점수"]}]'::jsonb,
   '{"name": "등현스님", "role": "강사 소개 · 초청 강사", "bio": "근일 대종사를 은사로 득도, 백양사 강원 이후 고운사 선원 등 제방에서 정진\n20여 년간 스리랑카·인도·미얀마에서 수행\n인도 푸나대학 <불교의 열반과 힌두교의 해탈론 비교연구> 박사학위 취득\n현) 중앙승가대 명상학과 교수\n현) 고운사 화엄승가대학원 원장", "books": "<불교를 꿰뚫다>, <붓다의 언어>"}'::jsonb,
   '2026-12-20 09:00', '2026-12-20 09:00')
on conflict (id) do nothing;

-- 시드: 추가 문항 1개 (숙식 여부 — 선택형 버튼 2개)
insert into public.bea_questions (id, edu_id, label, type, options, required, sort_order, created_at) values
  ('q1', 'josaseon2027', '숙식 여부', 'select', '["숙식 신청", "당일 통학"]'::jsonb, true, 1, '2026-12-20 09:00')
on conflict (id) do nothing;

-- 시드: 예시 신청 9건 (가상 스님 법명 + 010-0000-XXXX 더미 번호 · [v2.5] 수행이력서 1안 양식 더미)
--   납부 5건 · 미확인 1건 · 미납 1건 · 취소요청(환불대기) 1건 · 환불완료 1건
insert into public.bea_applications (app_no, edu_id, edu_title, phone, dharma_name, birth_year, ord_year, temple,
    jeon_history, practice_history, reason, question, extra, deposit_date, depositor, fee, status, cancel_token, memo,
    created_at, updated_at, checked_by, checked_at, cancelled_at, refunded_at) values
  ('JOSASEON2027-001', 'josaseon2027', '조사선과 마음수행', '010-0000-001', '묘안', 62, 35, '청련사',
   E'청련사 강원 · 2009~2012 · 사교과\n백련율원 · 2013 · 비구니계', E'청련사 선원 · 2014~2020 · 6안거\n고운선원 · 2021~2022 · 2안거', '조사선의 흐름을 차분히 정리하고 싶어 신청했습니다.', '아비담마 강의는 교재가 따로 있습니까?',
   '{"q1": "숙식 신청", "secularName": "서은하", "dharmaRank": "비구니", "angoCount": "12", "address": "서울 종로구 청련길 18", "eduOutside": [{"school": "가온대학교", "period": "1995~1999", "major": "국어국문학"}, {"school": "선화대학교", "period": "2010~2012", "major": "불교학 석사"}], "eduInside": [{"school": "청련사 강원", "period": "2009~2012", "major": "사교과"}, {"school": "백련율원", "period": "2013", "major": "비구니계"}], "meditationList": [{"org": "청련사 선원", "period": "2014~2020 · 6안거"}, {"org": "고운선원", "period": "2021~2022 · 2안거"}]}'::jsonb, '2026-12-20', '묘안', 200000, '납부', 'seedtok001x7f2', '', '2026-12-20 10:12', '2026-12-20 10:12', '관리자', '2026-12-20 11:30', '', ''),
  ('JOSASEON2027-002', 'josaseon2027', '조사선과 마음수행', '010-0000-002', '정혜', 58, 28, '연화사',
   '연화사 강원 · 2011~2014 · 교리', '연화사 선원 · 2015~2022 · 8안거', '수행 중 마음의 정의가 늘 궁금해서 등현스님 강좌를 기다렸습니다.', '',
   '{"q1": "숙식 신청", "secularName": "오세린", "dharmaRank": "비구니", "angoCount": "8", "address": "부산 금정구 연화로 24", "eduOutside": [{"school": "한결대학교", "period": "1998~2002", "major": "심리학"}], "eduInside": [{"school": "연화사 강원", "period": "2011~2014", "major": "교리"}], "meditationList": [{"org": "연화사 선원", "period": "2015~2022 · 8안거"}]}'::jsonb, '2026-12-20', '정혜', 200000, '납부', 'seedtok002x7f2', '', '2026-12-20 14:40', '2026-12-20 14:40', '관리자', '2026-12-21 09:10', '', ''),
  ('JOSASEON2027-003', 'josaseon2027', '조사선과 마음수행', '010-0000-003', '보현', 49, 21, '묘덕사',
   '묘덕사 강원 · 2003~2006 · 사교과', '묘덕사 선원 · 2007~2021 · 12안거', '초기불교와 조사선을 함께 공부할 기회라 참여하고 싶습니다.', '일자별 강좌 시간표를 알 수 있을까요?',
   '{"q1": "숙식 신청", "secularName": "문채운", "dharmaRank": "비구", "angoCount": "15", "address": "대구 달성군 묘덕길 7", "eduOutside": [{"school": "새벽대학교", "period": "1990~1994", "major": "철학"}, {"school": "가온불교대학원", "period": "2005~2007", "major": "선학"}], "eduInside": [{"school": "묘덕사 강원", "period": "2003~2006", "major": "사교과"}], "meditationList": [{"org": "묘덕사 선원", "period": "2007~2021 · 12안거"}]}'::jsonb, '2026-12-21', '보현', 200000, '납부', 'seedtok003x7f2', '', '2026-12-21 08:55', '2026-12-21 08:55', '관리자', '2026-12-21 10:00', '', ''),
  ('JOSASEON2027-004', 'josaseon2027', '조사선과 마음수행', '010-0000-004', '혜광', 66, 40, '정수사',
   E'정수사 강원 · 1994~1997 · 율학\n정수사 율원 · 1998~2001 · 비구율', '정수사 선원 · 2002~2016 · 15안거', '대중 일정을 비우고 오랜만에 강좌를 듣기 위해 신청합니다.', '',
   '{"q1": "숙식 신청", "secularName": "장세아", "dharmaRank": "비구", "angoCount": "22", "address": "전남 순천시 정수사길 33", "eduOutside": [{"school": "하람대학교", "period": "1982~1986", "major": "농학"}], "eduInside": [{"school": "정수사 강원", "period": "1994~1997", "major": "율학"}, {"school": "정수사 율원", "period": "1998~2001", "major": "비구율"}], "meditationList": [{"org": "정수사 선원", "period": "2002~2016 · 15안거"}]}'::jsonb, '2026-12-21', '혜광(정수사)', 200000, '납부', 'seedtok004x7f2', '', '2026-12-21 13:22', '2026-12-21 13:22', '관리자', '2026-12-21 14:05', '', ''),
  ('JOSASEON2027-005', 'josaseon2027', '조사선과 마음수행', '010-0000-005', '자비', 55, 30, '보리사',
   '보리사 강원 · 2006~2009 · 교리', '보리사 선원 · 2010~2020 · 10안거', '견심과 견성, 유식·중관 강의가 기대되어 신청합니다.', '현장 등록도 가능한가요?',
   '{"q1": "숙식 신청", "secularName": "배소헌", "dharmaRank": "비구", "angoCount": "10", "address": "서울 은평구 보리길 11", "eduOutside": [{"school": "한빛대학교", "period": "1993~1997", "major": "행정학"}], "eduInside": [{"school": "보리사 강원", "period": "2006~2009", "major": "교리"}], "meditationList": [{"org": "보리사 선원", "period": "2010~2020 · 10안거"}]}'::jsonb, '2026-12-22', '자비', 200000, '납부', 'seedtok005x7f2', '', '2026-12-22 09:30', '2026-12-22 09:30', '관리자', '2026-12-22 10:20', '', ''),
  ('JOSASEON2027-006', 'josaseon2027', '조사선과 마음수행', '010-0000-006', '일화', 44, 18, '청련사',
   '청련사 예비승가학교 · 2022~2023 · 기초교리', '청련사 선원 · 2023~2025 · 3안거', '포교 현장에서 신도들에게 조사선을 쉽게 전하고 싶습니다.', '',
   '{"q1": "숙식 신청", "secularName": "윤다인", "dharmaRank": "사미니", "angoCount": "3", "address": "충북 청주시 청련사길 5", "eduOutside": [{"school": "상생대학교", "period": "2008~2012", "major": "사회복지학"}], "eduInside": [{"school": "청련사 예비승가학교", "period": "2022~2023", "major": "기초교리"}], "meditationList": [{"org": "청련사 선원", "period": "2023~2025 · 3안거"}]}'::jsonb, '2026-12-22', '일화', 200000, '미확인', 'seedtok006x7f2', '', '2026-12-22 16:05', '2026-12-22 16:05', '', '', '', ''),
  ('JOSASEON2027-007', 'josaseon2027', '조사선과 마음수행', '010-0000-007', '향적', 71, 45, '연화사',
   E'연화사 강원 · 2000~2003 · 사교과\n연화율원 · 2004 · 율학', '연화사 선원 · 2005~2020 · 14안거', '화두란 무엇인가, 돈수와 점수의 강의를 꼭 듣고 싶습니다.', '저녁 일정은 몇 시에 마칩니다까?',
   '{"q1": "당일 통학", "secularName": "조하람", "dharmaRank": "비구", "angoCount": "18", "address": "경남 양산시 연화로 62", "eduOutside": [{"school": "새벽대학교", "period": "1988~1992", "major": "역사학"}], "eduInside": [{"school": "연화사 강원", "period": "2000~2003", "major": "사교과"}, {"school": "연화율원", "period": "2004", "major": "율학"}], "meditationList": [{"org": "연화사 선원", "period": "2005~2020 · 14안거"}]}'::jsonb, '2026-12-23', '향적', 200000, '미납', 'seedtok007x7f2', '', '2026-12-23 09:15', '2026-12-23 09:15', '', '', '', ''),
  ('JOSASEON2027-008', 'josaseon2027', '조사선과 마음수행', '010-0000-008', '무애', 52, 25, '묘덕사',
   '묘덕사 강원 · 2014~2017 · 교리', '묘덕사 선원 · 2018~2023 · 6안거', '초기불교에서 조사선까지의 흐름을 배우고 싶습니다.', '',
   '{"q1": "숙식 신청", "secularName": "임소담", "dharmaRank": "비구", "angoCount": "6", "address": "경북 구미시 묘덕길 9", "eduOutside": [{"school": "한결대학교", "period": "2000~2004", "major": "컴퓨터공학"}], "eduInside": [{"school": "묘덕사 강원", "period": "2014~2017", "major": "교리"}], "meditationList": [{"org": "묘덕사 선원", "period": "2018~2023 · 6안거"}]}'::jsonb, '2026-12-19', '무애', 200000, '취소요청', 'seedtok008x7f2', '', '2026-12-19 11:00', '2026-12-19 11:00', '관리자', '2026-12-19 12:10', '2026-12-23 10:48', ''),
  ('JOSASEON2027-009', 'josaseon2027', '조사선과 마음수행', '010-0000-009', '연화', 60, 33, '정수사',
   '정수사 강원 · 2008~2011 · 사교과', '정수사 선원 · 2012~2020 · 9안거', '조사선 강좌에 관심이 있어 신청했습니다.', '',
   '{"q1": "숙식 신청", "secularName": "고은결", "dharmaRank": "비구니", "angoCount": "9", "address": "전북 익산시 정수사길 21", "eduOutside": [{"school": "서은대학교", "period": "1994~1998", "major": "간호학"}], "eduInside": [{"school": "정수사 강원", "period": "2008~2011", "major": "사교과"}], "meditationList": [{"org": "정수사 선원", "period": "2012~2020 · 9안거"}]}'::jsonb, '2026-12-18', '연화', 200000, '환불완료', 'seedtok009x7f2', '', '2026-12-18 09:40', '2026-12-18 09:40', '관리자', '2026-12-18 10:30', '2026-12-21 11:05', '2026-12-21 14:20')
on conflict (edu_id, app_no) do nothing;

-- 시드: 대기자 2건 ([v2.5] 수행이력서 1안 양식 더미)
insert into public.bea_waitlist (wait_no, edu_id, edu_title, phone, dharma_name, birth_year, ord_year, temple,
    jeon_history, practice_history, reason, question, extra, status, cancel_token, memo, contacted_at, promoted_app_no,
    cancel_reason, created_at, updated_at) values
  ('JOSASEON2027-W01', 'josaseon2027', '조사선과 마음수행', '010-0000-0010', '성도', 48, 20, '보리사',
   '보리사 강원 · 2004~2007 · 교리', '보리사 선원 · 2008~2021 · 11안거', '정원이 차면 자리가 날 때 꼭 참석하고 싶습니다.', '',
   '{"q1": "숙식 신청", "secularName": "류한별", "dharmaRank": "비구", "angoCount": "14", "address": "강원 춘천시 보리길 3", "eduOutside": [{"school": "하람대학교", "period": "1991~1995", "major": "교육학"}], "eduInside": [{"school": "보리사 강원", "period": "2004~2007", "major": "교리"}], "meditationList": [{"org": "보리사 선원", "period": "2008~2021 · 11안거"}]}'::jsonb, '대기', 'seedtokW01x7f2', '', '', '', '', '2026-12-23 15:10', '2026-12-23 15:10'),
  ('JOSASEON2027-W02', 'josaseon2027', '조사선과 마음수행', '010-0000-0011', '진여', 57, 31, '청련사',
   '청련사 강원 · 2013~2016 · 사교과', '청련사 선원 · 2017~2023 · 7안거', '조사선 강좌 소식을 늦게 들어 대기 신청합니다.', '대기 순번이 되면 문자로 알려 주시나요?',
   '{"q1": "숙식 신청", "secularName": "서아린", "dharmaRank": "비구니", "angoCount": "7", "address": "서울 서대문구 청련길 30", "eduOutside": [{"school": "가온대학교", "period": "1999~2003", "major": "불문학"}], "eduInside": [{"school": "청련사 강원", "period": "2013~2016", "major": "사교과"}], "meditationList": [{"org": "청련사 선원", "period": "2017~2023 · 7안거"}]}'::jsonb, '대기', 'seedtokW02x7f2', '', '', '', '', '2026-12-24 09:05', '2026-12-24 09:05')
on conflict (edu_id, wait_no) do nothing;

-- 시드: 취소·환불 2건 (환불대기 1건 · 환불완료 1건)
insert into public.bea_cancels (cancel_no, edu_id, app_no, edu_title, dharma_name, phone, deposit_date, depositor,
    prev_status, reason, refund_bank, refund_account, refund_holder, status, requested_at, refunded_at, refunded_by) values
  ('JOSASEON2027-C001', 'josaseon2027', 'JOSASEON2027-008', '조사선과 마음수행', '무애', '010-0000-0008', '2026-12-19', '무애', '납부',
   '선원 일정이 겹쳐 참석이 어렵습니다.', '국민은행', '000-00-000000', '무애', '환불대기', '2026-12-23 10:48', '', ''),
  ('JOSASEON2027-C002', 'josaseon2027', 'JOSASEON2027-009', '조사선과 마음수행', '연화', '010-0000-0009', '2026-12-18', '연화', '납부',
   '사정이 생겨 부득이 취소합니다.', '신한은행', '000-000-000000', '연화', '환불완료', '2026-12-21 11:05', '2026-12-21 14:20', '관리자')
on conflict (edu_id, cancel_no) do nothing;

-- 시드: 계정 2개 (admin · staff1 / 초기 비밀번호 temple1234 — 실제 사용 전에 꼭 바꿔 주세요)
insert into public.bea_accounts (id, name, role, salt, hash, active, created_at, last_login)
select v.id, v.name, v.role, s.salt, public.bea_hash_password('temple1234', s.salt), true, '2026-12-20 08:30', ''
from (values ('admin', '관리자', '관리자'), ('staff1', '사무국', '직원')) as v(id, name, role)
cross join lateral (select public.bea_new_salt() as salt) s
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- [참고] 처음부터 다시 만들기 (필요할 때만 주석을 풀어 실행)
--   truncate table public.bea_cancels, public.bea_waitlist, public.bea_applications,
--                  public.bea_questions, public.bea_educations, public.bea_sessions restart identity cascade;
--   delete from public.bea_accounts where id in ('admin', 'staff1');
--   delete from public.bea_settings where key in ('orgName', 'defaultContact', 'appIntro');
--   그 뒤 위 시드 부분을 다시 실행하거나 이 파일 전체를 다시 Run 하세요.
-- ----------------------------------------------------------------------------

commit;
