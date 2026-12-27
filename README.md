# 비로자나 교육신청앱

비로자나국제선원의 스님 대상 교육(조사선과 마음수행 등)을 소개하고, **신청·입금 확인·대기자·취소·환불·정산**까지 한곳에서 처리하는 정적 웹앱입니다.
화엄세계 디자인(연분홍·먹색·딥 로즈, 그라데이션 없음, 이모지 없음)을 계승했고, 연세 드신 분을 위해 **글자 크기 3단계(보통 100% · 큰 글씨 125% · 아주 큰 글씨 150%) + 선명한 색(고대비)** 편의 바와 44px 이상 터치 높이를 적용했습니다.

## 화면
- `/` — 신청 페이지
  - 교육 목록(접수중·예정·마감 필터)
  - `/?edu=<ID>` 교육 상세: 포스터가 있으면 포스터 이미지(누르면 확대), 없으면 「조사선과 마음수행」 틀의 **자동 HTML 포스터**(세로 워터마크 한자, 시리즈, 날짜·박수 자동 계산, 핵심 안내 표, 계좌 복사, 잔여석 바, 일자별 강좌표, 강사 카드)
  - 상단 고정 1줄 섹션 탭(안내·일정·강사·입금·신청·조회·취소) + 하단 고정 CTA 바(잔여 N석 · 신청하기/제출하기) + 스크롤 등장 효과
  - 신청서: 휴대전화(`010-` 기본 · 자동 하이픈) · 법명 · 소속 · 세납 · 법납(법납>세납 경고) · 내전 이력 · 선방/수행이력 · 신청이유 · 질문 + 교육별 추가 문항(숙식 여부는 선택형 버튼)
  - 입금 안내(참가비·계좌·숫자만 복사)·입금일자·입금자명. 정원 마감 시 대기자 모드로 자동 전환
  - 신청 조회·취소는 상단 [조회·취소] 탭의 전용 화면: 이 기기 저장 내역 + 다른 기기는 법명 + 휴대전화 번호 일치 시 조회·취소 → `취소요청(환불대기)`
- `/admin` — 관리자·직원 화면
  - 8개 짧은 2글자 탭: 현황 · 명단 · 입금 · 대기 · 취소(대기 배지) · 문서 · 교육 · 설정
  - 입금 상태 3단계(미확인 · 납부 · 미납), 숙식·통학 통계, 일련번호(1,2,3…) 표시, 한 번 로그인하면 같은 기기에서 자동 유지
  - PC 표(정렬) ↔ 모바일 카드 자동 전환, 모든 전화번호는 `tel:` 링크
  - 신청서 정리 내역 **A4 가로 PDF**(미리보기 → 인쇄 창 "PDF로 저장" / HTML 저장)
  - **최종 참가 정산내역 .xlsx**(SheetJS, 브라우저에서 직접 생성): `정산요약` · `최종참가명단` · `환불제외목록` — 환불완료·취소요청은 합계에서 제외

## 파일 구조
```
index.html  apply.js           신청 페이지
admin.html  admin.js           관리자 페이지
common.css  common.js  config.js
demo-store.js                  체험 모드(미연동) 내장 저장소·모의 서버
vercel.json  robots.txt
supabase/
  schema.sql                   표 8개 + bea_api RPC + RLS + 시드 (기본 백엔드)
  storage.sql                  (선택) 포스터 버킷 bea-posters + 업로드 정책
  verify.sql                   설치 확인(bea_* · teh_* 건수와 RLS)
  배포_안내.md
gas/
  Code.gs  appsscript.json  배포_안내.md   구글 시트 백업 백엔드
```

## 연동 우선순위 (`config.js`)
1. **Supabase** — `window.BEA_SUPABASE_URL` + `window.BEA_SUPABASE_ANON_KEY` 가 있으면 `/rest/v1/rpc/bea_api` 만 호출
2. **Google Sheets(Apps Script)** — `window.BEA_GAS_URL`(`/exec`) 이 있으면 그쪽으로 호출 (백업)
3. **체험 모드** — 모두 비어 있으면 `demo-store.js` 로 이 브라우저에서 전 기능 체험 (예시 자료 그대로)

지금 저장소에 올라 있는 `config.js`는 세 값이 **모두 비어 있는 체험 모드** 상태입니다. 배포할 때 Supabase 주소·공개 키를 채우세요.

## 초기 계정
- `admin / temple1234` (관리자), `staff1 / temple1234` (직원 예시) — **실제 사용 전에 반드시 비밀번호를 바꿔 주세요.**
- Supabase 시드도 같은 초기 비밀번호로 만들어집니다(SQL 실행 후 비밀번호 변경 권장).

## 동시 접속·보안 설계
- **정원 초과 원천 차단**: `submitApplication`·`promoteWaitlist` 는 교육 행을 `SELECT … FOR UPDATE` 로 잠그고 트랜잭션 안에서 `확정 인원(미납+납부확인) < 정원` 을 검사
- **중복 접수 방지**: 버튼을 누를 때 만든 `idempotencyKey` + `idempotency_key UNIQUE`
- **권한 잠금**: 모든 표 RLS + 외부 정책 없음, `anon` 권한 회수, `bea_api` 단일 RPC(화이트리스트 27개 액션)
- **비밀번호**: 계정별 salt + SHA-256 해시
- **프론트 재시도**: 429·5xx·네트워크 오류 시 지수 백오프 3회
- GAS 백업은 `CacheService` 60초 캐시(공개 상태) + `LockService` 로 같은 규칙을 구현

## 로컬에서 보기
```bash
cd birojana-edu-apply
python3 -m http.server 8765
# http://127.0.0.1:8765/        신청 페이지
# http://127.0.0.1:8765/admin.html  관리자 (체험 안내: admin / temple1234)
```
(Vercel 에서는 `cleanUrls` 로 `/admin` 이 `admin.html` 을 엽니다.)

## 문서
- `supabase/배포_안내.md` — Supabase 서울 리전 만들기 → schema.sql 실행 → config.js → Vercel → 7일 일시정지 안내
- `gas/배포_안내.md` — 구글 시트 백업 배포
- 하단 링크: `화엄세계 — 복지계 DX·AX 경험 공유` (https://bachteardc-rgb.github.io/hwaeom/)
