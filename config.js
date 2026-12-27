// 비로자나 교육신청앱 — 연동 설정
//
// 연결 우선순위
//   1) Supabase  (BEA_SUPABASE_URL + BEA_SUPABASE_ANON_KEY 가 채워져 있을 때)
//        - 모든 요청은 RPC public.bea_api(p_action, p_payload) 한 곳으로 나갑니다.
//        - ANON KEY(publishable key)는 브라우저에 공개해도 되는 공개 키입니다.
//          모든 표는 RLS로 잠겨 있고 bea_api RPC를 통해서만 동작합니다.
//        - DB 비밀번호·service_role 키 같은 비밀 값은 절대 여기에 적지 마세요.
//   2) Google Sheets + Apps Script  (BEA_GAS_URL 이 채워져 있을 때 — 백업용)
//   3) 체험 모드  (둘 다 비어 있을 때 — demo-store.js, 이 브라우저에만 저장)
//
// 배포할 때 메인 에이전트가 아래 주소와 공개 키만 채워 넣으면 됩니다.
//   예) window.BEA_SUPABASE_URL = 'https://xxxxxxxx.supabase.co';
//       window.BEA_SUPABASE_ANON_KEY = 'sb_publishable_...';

window.BEA_SUPABASE_URL = 'https://pjdkywfchwyxtsdepglb.supabase.co';
window.BEA_SUPABASE_ANON_KEY = 'sb_publishable_6TDIhK6-3NI0ITlTb5aJUg_Fo3TxFgA';

// (백업) Google Sheets + Apps Script 웹 앱 주소 — Supabase 설정이 비어 있을 때만 사용합니다.
// window.BEA_GAS_URL = 'https://script.google.com/macros/s/AKfy.../exec';
window.BEA_GAS_URL = '';
