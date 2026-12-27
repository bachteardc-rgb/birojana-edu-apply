/**
 * ============================================================================
 *  비로자나 교육신청앱 — Google Sheets + Apps Script 백엔드 (백업용)
 * ----------------------------------------------------------------------------
 *  · 기본 배포는 Supabase(supabase/schema.sql)입니다. 이 파일은 Supabase를 쓸 수
 *    없을 때 config.js의 window.BEA_GAS_URL만 채워 바로 쓰는 백업 백엔드입니다.
 *    (액션 이름 · 응답 필드 · 검증 규칙 · 시드 자료가 Supabase·체험 모드와 같습니다.)
 *  · 시트 7종 자동 생성: 교육목록 / 추가문항 / 신청접수 / 대기자명단 / 취소환불 / 계정관리 / 설정
 *  · 40명 동시 접속 대비: 공개 상태(getPublicState)는 CacheService 60초 캐시,
 *    쓰기 요청은 LockService 로 한 줄로 세우고 idempotencyKey 로 중복 접수를 막습니다.
 *  · 비밀번호: 계정별 salt + SHA-256 해시(평문 저장 금지)
 *  · doPost 는 PUBLIC_API_ 화이트리스트 액션만 허용합니다 (setupAll 미노출).
 *
 *  [시트 연결]
 *   - 시트에 붙은(컨테이너 바인딩) 스크립트면 그대로 동작합니다.
 *   - 독립 스크립트로 배포할 때는 아래 SHEET_ID 에 스프레드시트 ID를 넣으세요.
 * ============================================================================
 */

var TZ_ = 'Asia/Seoul';
var SHEET_ID_ = ''; // (선택) 독립 스크립트일 때 연결할 스프레드시트 ID
var SESSION_TTL_ = 21600;      // Apps Script CacheService 최대 6시간(플랫폼 한도) — 쓸 때마다 만료를 6시간 뒤로 늘려 자동 유지
var SESSION_PREFIX_ = 'bea_sess_';
var PUBLIC_CACHE_KEY_ = 'bea_public_v1';
var IDEM_PREFIX_ = 'bea_idem_';
var IDEM_TTL_ = 600;           // 10분

// ---------------------------------------------------------------------------
// 시트 정의 (fields 순서 = 시트 열 순서)
// ---------------------------------------------------------------------------

var SHEET_DEFS_ = {
  educations: {
    name: '교육목록',
    fields: ['id', 'series', 'title', 'hanja', 'startDate', 'startTime', 'endDate', 'endTime', 'intro', 'target', 'capacity', 'fee', 'bankInfo', 'location', 'contact', 'poster', 'status', 'program', 'teacher', 'createdAt', 'updatedAt'],
    headers: ['교육ID', '시리즈명', '강의명', '한자병기', '시작일', '시작시간', '종료일', '종료시간', '소개문', '대상', '정원', '참가비', '입금계좌', '장소', '문의처', '포스터', '상태', '일자별일정(JSON)', '강사정보(JSON)', '생성일시', '수정일시']
  },
  questions: {
    name: '추가문항',
    fields: ['id', 'eduId', 'label', 'type', 'options', 'required', 'order', 'createdAt'],
    headers: ['문항ID', '교육ID', '질문', '유형', '선택지(JSON)', '필수', '순서', '생성일시']
  },
  applications: {
    name: '신청접수',
    fields: ['appNo', 'eduId', 'eduTitle', 'phone', 'dharmaName', 'birthYear', 'ordYear', 'temple', 'jeonHistory', 'practiceHistory', 'reason', 'question', 'extra', 'depositDate', 'depositor', 'fee', 'status', 'cancelToken', 'memo', 'idempotencyKey', 'createdAt', 'updatedAt', 'checkedBy', 'checkedAt', 'cancelledAt', 'refundedAt'],
    headers: ['접수번호', '교육ID', '교육명', '휴대전화', '법명', '세납', '법납', '소속', '내전이력', '선방수행이력', '신청이유', '질문', '추가문항답변(JSON)', '입금일자', '입금자명', '참가비', '상태', '취소토큰', '관리자메모', '중복방지키', '접수일시', '수정일시', '확인자', '확인일시', '취소요청일시', '환불완료일시']
  },
  waitlist: {
    name: '대기자명단',
    fields: ['waitNo', 'eduId', 'eduTitle', 'phone', 'dharmaName', 'birthYear', 'ordYear', 'temple', 'jeonHistory', 'practiceHistory', 'reason', 'question', 'extra', 'status', 'cancelToken', 'memo', 'contactedAt', 'promotedAppNo', 'cancelReason', 'idempotencyKey', 'createdAt', 'updatedAt'],
    headers: ['대기번호', '교육ID', '교육명', '휴대전화', '법명', '세납', '법납', '소속', '내전이력', '선방수행이력', '신청이유', '질문', '추가문항답변(JSON)', '상태', '취소토큰', '관리자메모', '연락일시', '승격된접수번호', '취소사유', '중복방지키', '등록일시', '수정일시']
  },
  cancels: {
    name: '취소환불',
    fields: ['cancelNo', 'eduId', 'appNo', 'eduTitle', 'dharmaName', 'phone', 'depositDate', 'depositor', 'prevStatus', 'reason', 'refundBank', 'refundAccount', 'refundHolder', 'status', 'requestedAt', 'refundedAt', 'refundedBy'],
    headers: ['취소번호', '접수번호', '교육ID', '교육명', '법명', '휴대전화', '입금일자', '입금자명', '원래입금상태', '취소사유', '환불은행', '환불계좌', '예금주', '상태', '요청일시', '환불완료일시', '환불처리자']
  },
  accounts: {
    name: '계정관리',
    fields: ['id', 'name', 'role', 'salt', 'hash', 'active', 'createdAt', 'lastLogin'],
    headers: ['아이디', '이름', '역할', '소금', '비밀번호해시', '사용', '생성일시', '최근로그인']
  },
  settings: {
    name: '설정',
    fields: ['key', 'value', 'desc'],
    headers: ['항목', '값', '설명']
  }
};

var LOCKED_ACTIONS_ = ['submitApplication', 'requestCancel', 'cancelWaitlist', 'login', 'logout', 'changePassword', 'togglePayment', 'saveMemo', 'adminCancel', 'confirmRefund', 'promoteWaitlist', 'setWaitStatus', 'removeWait', 'saveEducation', 'saveQuestions', 'uploadPoster', 'saveSettings', 'createAccount', 'updateAccount', 'resetPassword', 'toggleAccount'];

var PUBLIC_API_ = ['getPublicState', 'submitApplication', 'lookupApplication', 'getMyRecords', 'requestCancel', 'cancelWaitlist', 'login', 'logout', 'changePassword', 'getAdminData', 'getEduData', 'togglePayment', 'saveMemo', 'adminCancel', 'confirmRefund', 'promoteWaitlist', 'setWaitStatus', 'removeWait', 'saveEducation', 'saveQuestions', 'uploadPoster', 'saveSettings', 'listAccounts', 'createAccount', 'updateAccount', 'resetPassword', 'toggleAccount'];

// ---------------------------------------------------------------------------
// 시트 접근
// ---------------------------------------------------------------------------

var SS_CACHE_ = null;
function getSS_() {
  if (SS_CACHE_) return SS_CACHE_;
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; }
  if (!ss && SHEET_ID_) ss = SpreadsheetApp.openById(SHEET_ID_);
  if (!ss) fail_('스프레드시트를 찾을 수 없습니다. 시트에 연결된 스크립트에서 실행하거나 Code.gs 상단 SHEET_ID_에 시트 ID를 넣어 주세요.', 'NO_SS');
  SS_CACHE_ = ss;
  return ss;
}

function fail_(message, code) { var e = new Error(message); e.code = code || 'ERR'; throw e; }
function pad2_(n) { return (n < 10 ? '0' : '') + n; }
function pad3_(n) { var s = String(n); return s.length >= 3 ? s : ('000' + s).slice(-3); }
function nowStamp_() { return Utilities.formatDate(new Date(), TZ_, 'yyyy-MM-dd HH:mm'); }
function isValidDate_(str) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
  if (!m) return false;
  var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(y, mo, 0).getDate();
}
function isValidTime_(str) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(str || '')); }
function onlyDigits_(v) { return String(v === null || v === undefined ? '' : v).replace(/\D/g, ''); }
function cleanStr_(v, max) { return String(v === null || v === undefined ? '' : v).trim().slice(0, max || 200); }
function asInt_(v) { var n = parseInt(String(v), 10); return isNaN(n) ? 0 : n; }
function isTrue_(v) { return v === true || String(v).toUpperCase() === 'TRUE' || v === 1 || v === '1' || v === '예'; }
function safeUrl_(u) {
  var s = String(u || '').trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(s)) return s;
  return '';
}
function parseJson_(txt, fallback) {
  if (txt && typeof txt === 'object') return txt;
  try { var v = JSON.parse(String(txt || '')); return v === null || v === undefined ? fallback : v; } catch (e) { return fallback; }
}
function normalizeMobile_(v) {
  var d = onlyDigits_(v);
  if (d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
  if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
  return cleanStr_(v, 20);
}
function isValidMobile_(v) { return /^01[016789]-\d{3,4}-\d{4}$/.test(normalizeMobile_(v)); }
function eduPrefix_(eduId) { return String(eduId || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function newToken_() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8); }
function uid_(prefix) { return (prefix || '') + Utilities.getUuid().replace(/-/g, '').slice(0, 10); }

function rowValues_(key, o) {
  var def = SHEET_DEFS_[key];
  return def.fields.map(function (f) {
    var v = o[f];
    if (['program', 'teacher', 'options', 'extra'].indexOf(f) !== -1) return typeof v === 'string' ? v : JSON.stringify(v === undefined || v === null ? (f === 'options' || f === 'program' ? [] : {}) : v);
    if (key === 'accounts' && f === 'active') return v === true;
    if (key === 'questions' && f === 'required') return v === true;
    return (v === undefined || v === null) ? '' : v;
  });
}

function readRows_(key) {
  var def = SHEET_DEFS_[key];
  var sh = getSS_().getSheetByName(def.name);
  if (!sh) return [];
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  var values = sh.getRange(2, 1, lastRow - 1, def.headers.length).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var empty = true;
    for (var j = 0; j < row.length; j++) { if (row[j] !== '' && row[j] !== null && row[j] !== undefined) { empty = false; break; } }
    if (empty) continue;
    var obj = {};
    for (var k = 0; k < def.fields.length; k++) obj[def.fields[k]] = row[k];
    obj.__row = i + 2;
    if (key === 'educations') { obj.capacity = Number(obj.capacity) || 0; obj.fee = Number(obj.fee) || 0; obj.program = parseJson_(obj.program, []); obj.teacher = parseJson_(obj.teacher, {}); }
    else if (key === 'questions') { obj.options = parseJson_(obj.options, []); obj.required = isTrue_(obj.required); obj.order = Number(obj.order) || 0; obj.id = String(obj.id); obj.eduId = String(obj.eduId); }
    else if (key === 'applications') { obj.birthYear = Number(obj.birthYear) || 0; obj.ordYear = Number(obj.ordYear) || 0; obj.fee = Number(obj.fee) || 0; obj.extra = parseJson_(obj.extra, {}); obj.appNo = String(obj.appNo); obj.eduId = String(obj.eduId); }
    else if (key === 'waitlist') { obj.birthYear = Number(obj.birthYear) || 0; obj.ordYear = Number(obj.ordYear) || 0; obj.extra = parseJson_(obj.extra, {}); obj.waitNo = String(obj.waitNo); obj.eduId = String(obj.eduId); }
    else if (key === 'cancels') { obj.cancelNo = String(obj.cancelNo); obj.eduId = String(obj.eduId); }
    else if (key === 'accounts') { obj.active = isTrue_(obj.active); }
    out.push(obj);
  }
  return out;
}

function appendRow_(key, obj) {
  var def = SHEET_DEFS_[key];
  getSS_().getSheetByName(def.name).appendRow(rowValues_(key, obj));
}
function updateRowByNumber_(key, rowNum, obj) {
  var def = SHEET_DEFS_[key];
  getSS_().getSheetByName(def.name).getRange(rowNum, 1, 1, def.headers.length).setValues([rowValues_(key, obj)]);
}
function writeAllRows_(key, objs) {
  var def = SHEET_DEFS_[key];
  var sh = getSS_().getSheetByName(def.name);
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, def.headers.length).clearContent();
  if (!objs || !objs.length) return;
  var rows = objs.map(function (o) { return rowValues_(key, o); });
  sh.getRange(2, 1, rows.length, def.headers.length).setValues(rows);
}
function ensureSheet_(name, headers) {
  var ss = getSS_();
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#FAF0F2');
    sh.setFrozenRows(1);
  }
  return sh;
}
function stripRow_(o) { var c = {}; Object.keys(o || {}).forEach(function (k) { if (k !== '__row') c[k] = o[k]; }); return c; }

// ---------------------------------------------------------------------------
// 계정·세션
// ---------------------------------------------------------------------------

function hashPassword_(password, salt) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password), Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < raw.length; i++) { var b = raw[i] < 0 ? raw[i] + 256 : raw[i]; hex += ('0' + b.toString(16)).slice(-2); }
  return hex;
}
function newSalt_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 24); }
function findAccount_(id) {
  var rows = readRows_('accounts');
  for (var i = 0; i < rows.length; i++) if (String(rows[i].id) === String(id)) return rows[i];
  return null;
}
function publicAccount_(a) { return { id: a.id, name: a.name, role: a.role, active: !!a.active, createdAt: a.createdAt, lastLogin: a.lastLogin || '' }; }
function createSession_(accountId) {
  var token = newToken_();
  CacheService.getScriptCache().put(SESSION_PREFIX_ + token, String(accountId), SESSION_TTL_);
  return token;
}
function authorize_(payload) {
  var token = String((payload && payload.token) || '').trim();
  if (!token) fail_('로그인이 필요합니다. 다시 로그인해 주세요.', 'AUTH');
  var cache = CacheService.getScriptCache();
  var accId = cache.get(SESSION_PREFIX_ + token);
  if (!accId) fail_('로그인이 만료되었습니다. 다시 로그인해 주세요.', 'AUTH');
  // 자동 로그인 유지: 요청이 올 때마다 세션 만료를 6시간 뒤로 다시 늘린다(슬라이딩)
  cache.put(SESSION_PREFIX_ + token, String(accId), SESSION_TTL_);
  var acc = findAccount_(accId);
  if (!acc || !acc.active) fail_('사용할 수 없는 계정입니다. 다시 로그인해 주세요.', 'AUTH');
  return acc;
}
function requireAdmin_(payload) {
  var acc = authorize_(payload);
  if (acc.role !== '관리자') fail_('관리자만 할 수 있는 기능입니다.', 'FORBIDDEN');
  return acc;
}
function hasTokenAuth_(record, p) {
  var token = String((p && p.cancelToken) || '').trim();
  if (token && token === record.cancelToken) return true;
  var name = cleanStr_(p && p.dharmaName, 30);
  var digits = onlyDigits_(p && p.phone);
  if (name && digits.length >= 10 && record.dharmaName === name && onlyDigits_(record.phone) === digits) return true;
  return false;
}

// ---------------------------------------------------------------------------
// 집계·번호 (체험 모드·Supabase 와 같은 규칙)
// ---------------------------------------------------------------------------

function sortEducations_(list) {
  var order = { open: 0, upcoming: 1, closed: 2, ended: 3 };
  return list.slice().sort(function (a, b) {
    var d = (order[a.status] === undefined ? 9 : order[a.status]) - (order[b.status] === undefined ? 9 : order[b.status]);
    if (d !== 0) return d;
    return String(a.startDate).localeCompare(String(b.startDate)) || String(a.createdAt).localeCompare(String(b.createdAt));
  });
}
function isActiveWait_(w) { return w.status === '대기' || w.status === '연락완료'; }
function activeWaits_(waits, eduId) {
  return waits.filter(function (w) { return w.eduId === eduId && isActiveWait_(w); })
    .sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.waitNo).localeCompare(String(b.waitNo)); });
}
function waitOrderOf_(waits, w) {
  var list = activeWaits_(waits, w.eduId);
  for (var i = 0; i < list.length; i++) if (list[i].waitNo === w.waitNo) return i + 1;
  return 0;
}
function confirmedCount_(apps, eduId) {
  var n = 0;
  apps.forEach(function (a) { if (a.eduId === eduId && (a.status === '미확인' || a.status === '납부' || a.status === '미납' || a.status === '납부확인')) n += 1; });
  return n;
}
function eduWithCounts_(edu, apps, waits) {
  var e = stripRow_(edu);
  e.capacity = Number(edu.capacity) || 0; e.fee = Number(edu.fee) || 0;
  e.program = edu.program || []; e.teacher = edu.teacher || {};
  var confirmed = confirmedCount_(apps, edu.id);
  e.confirmedCount = confirmed;
  e.waitCount = activeWaits_(waits, edu.id).length;
  e.remaining = Math.max(0, e.capacity - confirmed);
  e.isFull = confirmed >= e.capacity;
  return e;
}
function nextAppNo_(apps, eduId) {
  var max = 0;
  apps.forEach(function (a) { if (a.eduId !== eduId) return; var m = /-(\d+)$/.exec(String(a.appNo)); if (m) max = Math.max(max, parseInt(m[1], 10)); });
  return eduPrefix_(eduId) + '-' + pad3_(max + 1);
}
function nextWaitNo_(waits, eduId) {
  var max = 0;
  waits.forEach(function (w) { if (w.eduId !== eduId) return; var m = /-W(\d+)$/.exec(String(w.waitNo)); if (m) max = Math.max(max, parseInt(m[1], 10)); });
  return eduPrefix_(eduId) + '-W' + pad2_(max + 1);
}
function nextCancelNo_(cancels, eduId) {
  var max = 0;
  cancels.forEach(function (c) { if (c.eduId !== eduId) return; var m = /-C(\d+)$/.exec(String(c.cancelNo)); if (m) max = Math.max(max, parseInt(m[1], 10)); });
  return eduPrefix_(eduId) + '-C' + pad3_(max + 1);
}
function questionsOf_(all, eduId) {
  return all.filter(function (q) { return q.eduId === eduId; }).sort(function (a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.id).localeCompare(String(b.id)); });
}
function pubQuestion_(q) { return { id: q.id, eduId: q.eduId, label: q.label, type: q.type, options: q.options || [], required: !!q.required, order: Number(q.order) || 0 }; }
function settingsObj_() {
  var rows = readRows_('settings');
  var s = { orgName: '비로자나국제선원', defaultContact: '', appIntro: '' };
  rows.forEach(function (r) { if (r.key) s[String(r.key)] = String(r.value === null || r.value === undefined ? '' : r.value); });
  return s;
}
function publicState_() {
  var edus = readRows_('educations'), apps = readRows_('applications'), waits = readRows_('waitlist'), qs = readRows_('questions');
  return {
    settings: settingsObj_(),
    educations: sortEducations_(edus).map(function (e) { return eduWithCounts_(e, apps, waits); }),
    questions: qs.slice().sort(function (a, b) { return String(a.eduId).localeCompare(String(b.eduId)) || (Number(a.order) || 0) - (Number(b.order) || 0); }).map(pubQuestion_)
  };
}
function publicStateCached_() {
  var cache = CacheService.getScriptCache();
  var raw = cache.get(PUBLIC_CACHE_KEY_);
  if (raw) { var v = parseJson_(raw, null); if (v) return v; }
  var st = publicState_();
  try { cache.put(PUBLIC_CACHE_KEY_, JSON.stringify(st), 60); } catch (e) { /* 무시 */ }
  return st;
}
function invalidatePublicCache_() { try { CacheService.getScriptCache().remove(PUBLIC_CACHE_KEY_); } catch (e) { /* 무시 */ } }

// ---------------------------------------------------------------------------
// 신청서 값 검증
// ---------------------------------------------------------------------------

function cleanExtra_(questions, rawExtra) {
  var raw = (rawExtra && typeof rawExtra === 'object') ? rawExtra : {};
  var out = {};
  questions.forEach(function (q) {
    var v = raw[q.id];
    if (q.type === 'checkbox') {
      var on = isTrue_(v);
      if (q.required && !on) fail_('"' + q.label + '" 항목을 확인해 주세요.', 'VALID');
      out[q.id] = on ? '예' : '';
    } else if (q.type === 'select') {
      var s = cleanStr_(v, 60);
      if (!s) { if (q.required) fail_('"' + q.label + '" 항목을 골라 주세요.', 'VALID'); out[q.id] = ''; return; }
      if ((q.options || []).indexOf(s) === -1) fail_('"' + q.label + '" 항목의 선택지를 다시 골라 주세요.', 'VALID');
      out[q.id] = s;
    } else {
      var t = cleanStr_(v, q.type === 'textarea' ? 1000 : 200);
      if (q.required && !t) fail_('"' + q.label + '" 항목을 입력해 주세요.', 'VALID');
      out[q.id] = t;
    }
  });
  return out;
}

function validateApplicant_(p) {
  var phone = normalizeMobile_(p.phone);
  if (!isValidMobile_(phone)) fail_('휴대전화 번호를 010-1234-5678 형식으로 입력해 주세요.', 'VALID');
  var dharmaName = cleanStr_(p.dharmaName, 30);
  if (!dharmaName) fail_('법명을 입력해 주세요.', 'VALID');
  var byRaw = String(p.birthYear === null || p.birthYear === undefined ? '' : p.birthYear).trim();
  if (!/^\d{1,3}$/.test(byRaw)) fail_('세납은 숫자로 입력해 주세요.', 'VALID');
  var birthYear = parseInt(byRaw, 10);
  if (birthYear < 1 || birthYear > 120) fail_('세납은 1~120 사이의 숫자로 입력해 주세요.', 'VALID');
  var oyRaw = String(p.ordYear === null || p.ordYear === undefined ? '' : p.ordYear).trim();
  if (!/^\d{1,3}$/.test(oyRaw)) fail_('법납은 숫자로 입력해 주세요.', 'VALID');
  var ordYear = parseInt(oyRaw, 10);
  if (ordYear > 120) fail_('법납은 0~120 사이의 숫자로 입력해 주세요.', 'VALID');
  var temple = cleanStr_(p.temple, 60);
  if (!temple) fail_('소속을 입력해 주세요.', 'VALID');
  var reason = cleanStr_(p.reason, 2000);
  if (!reason) fail_('교육 신청이유를 입력해 주세요.', 'VALID');
  return { phone: phone, dharmaName: dharmaName, birthYear: birthYear, ordYear: ordYear, temple: temple,
    jeonHistory: cleanStr_(p.jeonHistory, 1000), practiceHistory: cleanStr_(p.practiceHistory, 1000), reason: reason, question: cleanStr_(p.question, 2000) };
}

function sanitizeEducation_(raw, existing, allEdus) {
  raw = raw || {};
  var ev = {};
  if (existing) ev.id = existing.id;
  else {
    ev.id = cleanStr_(raw.id, 30).toLowerCase();
    if (!/^[a-z][a-z0-9-]{1,29}$/.test(ev.id)) fail_('교육 ID는 영문 소문자로 시작하는 2~30자의 영문·숫자·붙임표(-)로 지어 주세요.', 'VALID');
    if (allEdus.some(function (e) { return e.id === ev.id; })) fail_('이미 쓰고 있는 교육 ID입니다. 다른 ID를 입력해 주세요.', 'VALID');
  }
  ev.title = cleanStr_(raw.title, 80);
  if (!ev.title) fail_('강의명을 입력해 주세요.', 'VALID');
  ev.series = cleanStr_(raw.series, 80); ev.hanja = cleanStr_(raw.hanja, 20);
  if (!isValidDate_(raw.startDate)) fail_('시작일을 입력해 주세요.', 'VALID');
  if (!isValidDate_(raw.endDate)) fail_('종료일을 입력해 주세요.', 'VALID');
  if (raw.endDate < raw.startDate) fail_('종료일은 시작일과 같거나 그 뒤여야 합니다.', 'VALID');
  ev.startDate = raw.startDate; ev.endDate = raw.endDate;
  if (!isValidTime_(raw.startTime)) fail_('시작 시각을 입력해 주세요. (예: 08:30)', 'VALID');
  if (!isValidTime_(raw.endTime)) fail_('종료 시각을 입력해 주세요. (예: 16:00)', 'VALID');
  ev.startTime = raw.startTime; ev.endTime = raw.endTime;
  if ((ev.startDate + ' ' + ev.startTime) > (ev.endDate + ' ' + ev.endTime)) fail_('종료 일시는 시작 일시보다 뒤여야 합니다.', 'VALID');
  ev.intro = cleanStr_(raw.intro, 3000); ev.target = cleanStr_(raw.target, 200);
  var cap = parseInt(raw.capacity, 10);
  if (!(cap >= 1 && cap <= 10000)) fail_('정원은 1명에서 10,000명 사이의 숫자로 입력해 주세요.', 'VALID');
  ev.capacity = cap;
  var fee = parseInt(String(raw.fee === '' || raw.fee === null || raw.fee === undefined ? '0' : raw.fee).replace(/,/g, ''), 10);
  if (isNaN(fee) || fee < 0 || fee > 100000000) fail_('참가비는 0원에서 100,000,000원 사이의 숫자로 입력해 주세요.', 'VALID');
  ev.fee = fee;
  ev.bankInfo = cleanStr_(raw.bankInfo, 120); ev.location = cleanStr_(raw.location, 200); ev.contact = cleanStr_(raw.contact, 200);
  var poster = String(raw.poster || '').trim();
  if (poster && !safeUrl_(poster)) fail_('포스터 주소는 http(s) 주소나 이미지 파일이어야 합니다.', 'VALID');
  ev.poster = poster;
  if (['open', 'upcoming', 'closed', 'ended'].indexOf(raw.status) === -1) fail_('교육 상태를 골라 주세요.', 'VALID');
  ev.status = raw.status;
  var prog = [];
  (Array.isArray(raw.program) ? raw.program : []).slice(0, 14).forEach(function (d) {
    if (!d) return;
    var items = [];
    (Array.isArray(d.items) ? d.items : []).slice(0, 24).forEach(function (it) { var s = cleanStr_(it, 120); if (s) items.push(s); });
    var date = cleanStr_(d.date, 40);
    if (!date && !items.length) return;
    prog.push({ date: date, items: items });
  });
  ev.program = prog;
  var t = raw.teacher || {};
  ev.teacher = { name: cleanStr_(t.name, 40), role: cleanStr_(t.role, 60), bio: cleanStr_(t.bio, 1500), books: cleanStr_(t.books, 200) };
  return ev;
}

// ---------------------------------------------------------------------------
// API 처리
// ---------------------------------------------------------------------------

var API_HANDLERS_ = {

  // ===== 공개 =====
  getPublicState: function () { return { state: publicStateCached_() }; },

  submitApplication: function (p) {
    var apps = readRows_('applications'), waits = readRows_('waitlist'), edus = readRows_('educations'), qs = readRows_('questions');
    var idemKey = cleanStr_(p.idempotencyKey, 80);
    if (idemKey) {
      for (var i = 0; i < apps.length; i++) if (apps[i].idempotencyKey === idemKey) {
        var a0 = apps[i];
        return { mode: 'application', appNo: a0.appNo, cancelToken: a0.cancelToken, eduId: a0.eduId, eduTitle: a0.eduTitle, dharmaName: a0.dharmaName, fee: a0.fee, depositDate: a0.depositDate, depositor: a0.depositor, status: a0.status, createdAt: a0.createdAt };
      }
      for (var j = 0; j < waits.length; j++) if (waits[j].idempotencyKey === idemKey) {
        var w0 = waits[j];
        return { mode: 'waitlist', waitNo: w0.waitNo, waitOrder: waitOrderOf_(waits, w0), cancelToken: w0.cancelToken, eduId: w0.eduId, eduTitle: w0.eduTitle, dharmaName: w0.dharmaName, createdAt: w0.createdAt };
      }
    }
    var edu = null;
    edus.forEach(function (e) { if (e.id === cleanStr_(p.eduId, 40)) edu = e; });
    if (!edu) fail_('교육을 찾을 수 없습니다.', 'NOT_FOUND');
    if (edu.status === 'closed') fail_('지금은 신청을 받지 않습니다. (마감)', 'CLOSED');
    if (edu.status === 'upcoming') fail_('아직 접수 기간이 아닙니다. (예정)', 'CLOSED');
    if (edu.status === 'ended') fail_('종료된 교육입니다.', 'CLOSED');

    var who = validateApplicant_(p);
    var extra = cleanExtra_(questionsOf_(qs, edu.id), p.extra);
    var now = nowStamp_();
    var token = newToken_();
    var confirmed = confirmedCount_(apps, edu.id);

    if (confirmed >= (Number(edu.capacity) || 0)) {
      var waitNo = nextWaitNo_(waits, edu.id);
      var order = activeWaits_(waits, edu.id).length + 1;
      appendRow_('waitlist', {
        waitNo: waitNo, eduId: edu.id, eduTitle: edu.title, phone: who.phone, dharmaName: who.dharmaName, birthYear: who.birthYear, ordYear: who.ordYear, temple: who.temple,
        jeonHistory: who.jeonHistory, practiceHistory: who.practiceHistory, reason: who.reason, question: who.question, extra: extra, status: '대기', cancelToken: token,
        memo: '', contactedAt: '', promotedAppNo: '', cancelReason: '', idempotencyKey: idemKey, createdAt: now, updatedAt: now
      });
      invalidatePublicCache_();
      return { mode: 'waitlist', waitNo: waitNo, waitOrder: order, cancelToken: token, eduId: edu.id, eduTitle: edu.title, dharmaName: who.dharmaName, createdAt: now };
    }

    var depositDate = cleanStr_(p.depositDate, 10);
    if (!isValidDate_(depositDate)) fail_('참가비 입금일자를 입력해 주세요. (예: 2026-12-27)', 'VALID');
    var depositor = cleanStr_(p.depositor, 30);
    if (!depositor) fail_('입금자명을 입력해 주세요.', 'VALID');
    var appNo = nextAppNo_(apps, edu.id);
    appendRow_('applications', {
      appNo: appNo, eduId: edu.id, eduTitle: edu.title, phone: who.phone, dharmaName: who.dharmaName, birthYear: who.birthYear, ordYear: who.ordYear, temple: who.temple,
      jeonHistory: who.jeonHistory, practiceHistory: who.practiceHistory, reason: who.reason, question: who.question, extra: extra,
      depositDate: depositDate, depositor: depositor, fee: Number(edu.fee) || 0, status: '미확인', cancelToken: token, memo: '', idempotencyKey: idemKey,
      createdAt: now, updatedAt: now, checkedBy: '', checkedAt: '', cancelledAt: '', refundedAt: ''
    });
    invalidatePublicCache_();
    return { mode: 'application', appNo: appNo, cancelToken: token, eduId: edu.id, eduTitle: edu.title, dharmaName: who.dharmaName, fee: Number(edu.fee) || 0, depositDate: depositDate, depositor: depositor, status: '미확인', createdAt: now };
  },

  lookupApplication: function (p) {
    var name = cleanStr_(p.dharmaName, 30);
    var digits = onlyDigits_(p.phone);
    if (!name) fail_('법명을 입력해 주세요.', 'VALID');
    if (digits.length < 10) fail_('휴대전화 번호를 입력해 주세요.', 'VALID');
    var eduId = cleanStr_(p.eduId, 40);
    var apps = readRows_('applications'), waits = readRows_('waitlist');
    return {
      applications: apps.filter(function (a) { return a.eduId === eduId && a.dharmaName === name && onlyDigits_(a.phone) === digits; }).map(function (a) {
        return { appNo: a.appNo, status: a.status, fee: a.fee, depositDate: a.depositDate, depositor: a.depositor, createdAt: a.createdAt, cancelledAt: a.cancelledAt || '', refundedAt: a.refundedAt || '' };
      }),
      waitlists: waits.filter(function (w) { return w.eduId === eduId && w.dharmaName === name && onlyDigits_(w.phone) === digits; }).map(function (w) {
        return { waitNo: w.waitNo, status: w.status, waitOrder: waitOrderOf_(waits, w), promotedAppNo: w.promotedAppNo || '', createdAt: w.createdAt };
      })
    };
  },

  getMyRecords: function (p) {
    var list = Array.isArray(p.records) ? p.records.slice(0, 30) : [];
    var apps = readRows_('applications'), waits = readRows_('waitlist');
    var out = [];
    list.forEach(function (r) {
      if (!r) return;
      var token = String(r.cancelToken || '');
      if (!token) return;
      if (r.kind === 'waitlist') {
        waits.forEach(function (w) {
          if (w.eduId === r.eduId && w.waitNo === r.no && w.cancelToken === token) {
            out.push({ eduId: w.eduId, kind: 'waitlist', no: w.waitNo, status: w.status, waitOrder: waitOrderOf_(waits, w), promotedAppNo: w.promotedAppNo || '', createdAt: w.createdAt });
          }
        });
      } else {
        apps.forEach(function (a) {
          if (a.eduId === r.eduId && a.appNo === r.no && a.cancelToken === token) {
            out.push({ eduId: a.eduId, kind: 'application', no: a.appNo, status: a.status, fee: a.fee, depositDate: a.depositDate, depositor: a.depositor, createdAt: a.createdAt, cancelledAt: a.cancelledAt || '', refundedAt: a.refundedAt || '' });
          }
        });
      }
    });
    return { records: out };
  },

  requestCancel: function (p) {
    var apps = readRows_('applications'), cancels = readRows_('cancels');
    var app = null;
    apps.forEach(function (a) { if (a.eduId === cleanStr_(p.eduId, 40) && a.appNo === cleanStr_(p.appNo, 60)) app = a; });
    if (!app) fail_('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
    if (!hasTokenAuth_(app, p)) fail_('본인 확인에 실패했습니다. 법명과 휴대전화 번호를 확인해 주세요.', 'AUTH');
    var existing = null;
    cancels.forEach(function (c) { if (c.eduId === app.eduId && c.appNo === app.appNo) existing = c; });
    if (app.status === '환불완료') fail_('이미 환불이 완료된 신청입니다.', 'VALID');
    if (app.status === '취소요청' && existing) return { application: stripRow_(app), cancel: stripRow_(existing), already: true };
    if (app.status !== '미확인' && app.status !== '납부' && app.status !== '미납' && app.status !== '납부확인') fail_('취소할 수 없는 상태입니다.', 'VALID');
    var now = nowStamp_();
    appendRow_('cancels', {
      cancelNo: nextCancelNo_(cancels, app.eduId), eduId: app.eduId, appNo: app.appNo, eduTitle: app.eduTitle, dharmaName: app.dharmaName, phone: app.phone,
      depositDate: app.depositDate, depositor: app.depositor, prevStatus: app.status, reason: cleanStr_(p.reason, 500),
      refundBank: cleanStr_(p.refundBank, 40), refundAccount: cleanStr_(p.refundAccount, 60), refundHolder: cleanStr_(p.refundHolder, 40),
      status: '환불대기', requestedAt: now, refundedAt: '', refundedBy: ''
    });
    app.status = '취소요청'; app.cancelledAt = now; app.updatedAt = now;
    updateRowByNumber_('applications', app.__row, app);
    invalidatePublicCache_();
    var c = readRows_('cancels').filter(function (x) { return x.eduId === app.eduId && x.appNo === app.appNo; })[0];
    return { application: stripRow_(app), cancel: stripRow_(c) };
  },

  cancelWaitlist: function (p) {
    var waits = readRows_('waitlist');
    var w = null;
    waits.forEach(function (x) { if (x.eduId === cleanStr_(p.eduId, 40) && x.waitNo === cleanStr_(p.waitNo, 60)) w = x; });
    if (!w) fail_('대기 내역을 찾을 수 없습니다.', 'NOT_FOUND');
    if (!hasTokenAuth_(w, p)) fail_('본인 확인에 실패했습니다. 법명과 휴대전화 번호를 확인해 주세요.', 'AUTH');
    if (w.status === '승격') fail_('이미 참가자로 확정되었습니다. 신청 취소로 진행해 주세요.', 'VALID');
    if (w.status === '취소') return { waitlist: stripRow_(w), already: true };
    w.status = '취소'; w.cancelReason = cleanStr_(p.reason, 500); w.updatedAt = nowStamp_();
    updateRowByNumber_('waitlist', w.__row, w);
    invalidatePublicCache_();
    return { waitlist: stripRow_(w) };
  },

  // ===== 로그인 =====
  login: function (p) {
    var id = cleanStr_(p.id, 30), pw = String(p.password || '');
    var acc = findAccount_(id);
    if (!acc || !acc.active || String(acc.hash) !== hashPassword_(pw, acc.salt)) fail_('아이디 또는 비밀번호가 맞지 않습니다.', 'LOGIN');
    var token = createSession_(acc.id);
    acc.lastLogin = nowStamp_();
    updateRowByNumber_('accounts', acc.__row, acc);
    return { token: token, user: { id: acc.id, name: acc.name, role: acc.role } };
  },

  logout: function (p) {
    var token = String(p.token || '').trim();
    if (token) CacheService.getScriptCache().remove(SESSION_PREFIX_ + token);
    return {};
  },

  changePassword: function (p) {
    var acc = authorize_(p);
    if (String(acc.hash) !== hashPassword_(String(p.currentPassword || ''), acc.salt)) fail_('현재 비밀번호가 맞지 않습니다.', 'VALID');
    var pw = String(p.newPassword || '');
    if (pw.length < 6) fail_('새 비밀번호는 6자 이상으로 정해 주세요.', 'VALID');
    acc.salt = newSalt_();
    acc.hash = hashPassword_(pw, acc.salt);
    updateRowByNumber_('accounts', acc.__row, acc);
    return {};
  },

  // ===== 관리자·직원 =====
  getAdminData: function (p) {
    var acc = authorize_(p);
    var edus = readRows_('educations'), apps = readRows_('applications'), waits = readRows_('waitlist');
    var out = {
      user: { id: acc.id, name: acc.name, role: acc.role },
      settings: settingsObj_(),
      educations: sortEducations_(edus).map(function (e) { return eduWithCounts_(e, apps, waits); }),
      sheetUrl: getSS_().getUrl(), mode: 'live'
    };
    if (acc.role === '관리자') {
      var order = { '관리자': 0, '직원': 1 };
      out.accounts = readRows_('accounts').map(publicAccount_).sort(function (a, b) {
        return ((order[a.role] === undefined ? 9 : order[a.role]) - (order[b.role] === undefined ? 9 : order[b.role])) || String(a.id).localeCompare(String(b.id), 'ko');
      });
    }
    return out;
  },

  getEduData: function (p) {
    authorize_(p);
    var eduId = cleanStr_(p.eduId, 40);
    var edus = readRows_('educations'), apps = readRows_('applications'), waits = readRows_('waitlist'), cancels = readRows_('cancels'), qs = readRows_('questions');
    var edu = null;
    edus.forEach(function (e) { if (e.id === eduId) edu = e; });
    if (!edu) fail_('교육을 찾을 수 없습니다.', 'NOT_FOUND');
    return {
      education: eduWithCounts_(edu, apps, waits),
      applications: apps.filter(function (a) { return a.eduId === eduId; }).map(stripRow_).sort(function (a, b) { return String(a.appNo).localeCompare(String(b.appNo)); }),
      waitlist: waits.filter(function (w) { return w.eduId === eduId; }).map(function (w) { var o = stripRow_(w); o.waitOrder = waitOrderOf_(waits, w); return o; })
        .sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.waitNo).localeCompare(String(b.waitNo)); }),
      cancels: cancels.filter(function (c) { return c.eduId === eduId; }).map(stripRow_).sort(function (a, b) { return String(b.requestedAt).localeCompare(String(a.requestedAt)); }),
      questions: questionsOf_(qs, eduId).map(pubQuestion_)
    };
  },

  togglePayment: function (p) {
    var acc = authorize_(p);
    var apps = readRows_('applications');
    var app = null;
    apps.forEach(function (a) { if (a.eduId === cleanStr_(p.eduId, 40) && a.appNo === cleanStr_(p.appNo, 60)) app = a; });
    if (!app) fail_('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
    if (app.status !== '미확인' && app.status !== '납부' && app.status !== '미납' && app.status !== '납부확인') fail_('취소·환불된 신청은 입금 상태를 바꿀 수 없습니다.', 'VALID');
    var st = p && p.status ? String(p.status) : '';
    if (st === '납부확인') st = '납부';
    if (st !== '미확인' && st !== '납부' && st !== '미납') {
      if (p && p.paid !== undefined) st = (p.paid === true || String(p.paid) === 'true' || p.paid === 1 || p.paid === '1') ? '납부' : '미확인';
      else fail_('입금 상태를 골라 주세요.', 'VALID');
    }
    var now = nowStamp_();
    app.status = st;
    if (st === '납부') { app.checkedBy = acc.name; app.checkedAt = now; } else { app.checkedBy = ''; app.checkedAt = ''; }
    app.updatedAt = now;
    updateRowByNumber_('applications', app.__row, app);
    invalidatePublicCache_();
    return { application: stripRow_(app) };
  },

  saveMemo: function (p) {
    authorize_(p);
    var apps = readRows_('applications');
    var app = null;
    apps.forEach(function (a) { if (a.eduId === cleanStr_(p.eduId, 40) && a.appNo === cleanStr_(p.appNo, 60)) app = a; });
    if (!app) fail_('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
    app.memo = cleanStr_(p.memo, 1000); app.updatedAt = nowStamp_();
    updateRowByNumber_('applications', app.__row, app);
    return { application: stripRow_(app) };
  },

  adminCancel: function (p) {
    authorize_(p);
    var apps = readRows_('applications'), cancels = readRows_('cancels');
    var app = null;
    apps.forEach(function (a) { if (a.eduId === cleanStr_(p.eduId, 40) && a.appNo === cleanStr_(p.appNo, 60)) app = a; });
    if (!app) fail_('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
    var existing = null;
    cancels.forEach(function (c) { if (c.eduId === app.eduId && c.appNo === app.appNo) existing = c; });
    if (app.status === '환불완료') fail_('이미 환불이 완료된 신청입니다.', 'VALID');
    if (app.status === '취소요청' && existing) return { application: stripRow_(app), cancel: stripRow_(existing), already: true };
    if (app.status !== '미확인' && app.status !== '납부' && app.status !== '미납' && app.status !== '납부확인') fail_('취소할 수 없는 상태입니다.', 'VALID');
    var now = nowStamp_();
    var cancelNo = nextCancelNo_(cancels, app.eduId);
    appendRow_('cancels', {
      cancelNo: cancelNo, eduId: app.eduId, appNo: app.appNo, eduTitle: app.eduTitle, dharmaName: app.dharmaName, phone: app.phone,
      depositDate: app.depositDate, depositor: app.depositor, prevStatus: app.status, reason: cleanStr_(p.reason || '관리자 수동 취소', 500),
      refundBank: cleanStr_(p.refundBank, 40), refundAccount: cleanStr_(p.refundAccount, 60), refundHolder: cleanStr_(p.refundHolder, 40),
      status: '환불대기', requestedAt: now, refundedAt: '', refundedBy: ''
    });
    app.status = '취소요청'; app.cancelledAt = now; app.updatedAt = now;
    updateRowByNumber_('applications', app.__row, app);
    invalidatePublicCache_();
    var c = readRows_('cancels').filter(function (x) { return x.eduId === app.eduId && x.cancelNo === cancelNo; })[0];
    return { application: stripRow_(app), cancel: stripRow_(c) };
  },

  confirmRefund: function (p) {
    var acc = authorize_(p);
    var cancels = readRows_('cancels'), apps = readRows_('applications');
    var c = null;
    cancels.forEach(function (x) { if (x.eduId === cleanStr_(p.eduId, 40) && x.cancelNo === cleanStr_(p.cancelNo, 60)) c = x; });
    if (!c) fail_('취소·환불 내역을 찾을 수 없습니다.', 'NOT_FOUND');
    if (c.status !== '환불대기') fail_('이미 환불 완료 처리된 건입니다.', 'VALID');
    var now = nowStamp_();
    c.status = '환불완료'; c.refundedAt = now; c.refundedBy = acc.name;
    updateRowByNumber_('cancels', c.__row, c);
    var app = null;
    apps.forEach(function (a) { if (a.eduId === c.eduId && a.appNo === c.appNo) app = a; });
    if (app) { app.status = '환불완료'; app.refundedAt = now; app.updatedAt = now; updateRowByNumber_('applications', app.__row, app); }
    invalidatePublicCache_();
    return { cancel: stripRow_(c), application: app ? stripRow_(app) : null };
  },

  promoteWaitlist: function (p) {
    authorize_(p);
    var waits = readRows_('waitlist'), apps = readRows_('applications'), edus = readRows_('educations');
    var w = null;
    waits.forEach(function (x) { if (x.eduId === cleanStr_(p.eduId, 40) && x.waitNo === cleanStr_(p.waitNo, 60)) w = x; });
    if (!w) fail_('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND');
    if (!isActiveWait_(w)) fail_('대기 중인 신청만 참가자로 올릴 수 있습니다.', 'VALID');
    var edu = null;
    edus.forEach(function (e) { if (e.id === w.eduId) edu = e; });
    if (!edu) fail_('교육을 찾을 수 없습니다.', 'NOT_FOUND');
    if (confirmedCount_(apps, edu.id) >= (Number(edu.capacity) || 0)) fail_('정원이 가득 차 있어 참가자로 올릴 수 없습니다. 기존 신청을 취소 처리하거나 정원을 늘린 뒤 다시 시도해 주세요.', 'FULL');
    var now = nowStamp_();
    var appNo = nextAppNo_(apps, edu.id);
    appendRow_('applications', {
      appNo: appNo, eduId: edu.id, eduTitle: edu.title, phone: w.phone, dharmaName: w.dharmaName, birthYear: w.birthYear, ordYear: w.ordYear, temple: w.temple,
      jeonHistory: w.jeonHistory, practiceHistory: w.practiceHistory, reason: w.reason, question: w.question, extra: w.extra || {},
      depositDate: '', depositor: '', fee: Number(edu.fee) || 0, status: '미확인', cancelToken: w.cancelToken, memo: '대기자 승격 (' + w.waitNo + ')',
      idempotencyKey: '', createdAt: now, updatedAt: now, checkedBy: '', checkedAt: '', cancelledAt: '', refundedAt: ''
    });
    w.status = '승격'; w.promotedAppNo = appNo; w.updatedAt = now;
    updateRowByNumber_('waitlist', w.__row, w);
    invalidatePublicCache_();
    var newApp = readRows_('applications').filter(function (a) { return a.eduId === edu.id && a.appNo === appNo; })[0];
    return { application: stripRow_(newApp), waitlist: stripRow_(w) };
  },

  setWaitStatus: function (p) {
    authorize_(p);
    var waits = readRows_('waitlist');
    var w = null;
    waits.forEach(function (x) { if (x.eduId === cleanStr_(p.eduId, 40) && x.waitNo === cleanStr_(p.waitNo, 60)) w = x; });
    if (!w) fail_('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND');
    if (!isActiveWait_(w)) fail_('대기 중인 신청만 바꿀 수 있습니다.', 'VALID');
    var contacted = p.contacted === true || String(p.contacted) === 'true';
    w.status = contacted ? '연락완료' : '대기';
    w.contactedAt = contacted ? nowStamp_() : '';
    if (p.memo !== undefined) w.memo = cleanStr_(p.memo, 500);
    w.updatedAt = nowStamp_();
    updateRowByNumber_('waitlist', w.__row, w);
    invalidatePublicCache_();
    return { waitlist: stripRow_(w) };
  },

  removeWait: function (p) {
    authorize_(p);
    var waits = readRows_('waitlist');
    var w = null;
    waits.forEach(function (x) { if (x.eduId === cleanStr_(p.eduId, 40) && x.waitNo === cleanStr_(p.waitNo, 60)) w = x; });
    if (!w) fail_('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND');
    w.status = '취소'; w.cancelReason = cleanStr_(p.reason || '관리자 취소', 500); w.updatedAt = nowStamp_();
    updateRowByNumber_('waitlist', w.__row, w);
    invalidatePublicCache_();
    return { waitlist: stripRow_(w) };
  },

  saveEducation: function (p) {
    requireAdmin_(p);
    var edus = readRows_('educations');
    var existing = null;
    var want = cleanStr_(p.eduId, 30);
    if (want) { edus.forEach(function (e) { if (e.id === want) existing = e; }); if (!existing) fail_('교육을 찾을 수 없습니다.', 'NOT_FOUND'); }
    var ev = sanitizeEducation_(p.education || {}, existing, edus);
    var now = nowStamp_();
    if (existing) { ev.createdAt = existing.createdAt || now; ev.updatedAt = now; updateRowByNumber_('educations', existing.__row, ev); }
    else { ev.createdAt = now; ev.updatedAt = now; appendRow_('educations', ev); }
    invalidatePublicCache_();
    var fresh = readRows_('educations').filter(function (e) { return e.id === ev.id; })[0];
    return { education: eduWithCounts_(fresh, readRows_('applications'), readRows_('waitlist')) };
  },

  saveQuestions: function (p) {
    requireAdmin_(p);
    var eduId = cleanStr_(p.eduId, 40);
    var all = readRows_('questions');
    var eduExists = readRows_('educations').some(function (e) { return e.id === eduId; });
    if (!eduExists) fail_('교육을 찾을 수 없습니다.', 'NOT_FOUND');
    var rawList = Array.isArray(p.questions) ? p.questions : [];
    if (rawList.length > 30) fail_('추가 문항은 30개까지 만들 수 있습니다.', 'VALID');
    var mine = all.filter(function (q) { return q.eduId === eduId; });
    var used = {}, next = [], now = nowStamp_();
    rawList.forEach(function (q, i) {
      if (!q) return;
      var label = cleanStr_(q.label, 120);
      if (!label) fail_('추가 문항 ' + (i + 1) + '의 질문 내용을 입력해 주세요.', 'VALID');
      var type = ['text', 'textarea', 'select', 'checkbox'].indexOf(q.type) !== -1 ? q.type : 'text';
      var options = [];
      if (type === 'select') {
        var rawOpts = Array.isArray(q.options) ? q.options : String(q.options || '').split(',');
        rawOpts.forEach(function (o) { var s = cleanStr_(o, 50); if (s && options.indexOf(s) === -1) options.push(s); });
        if (!options.length) fail_('"' + label + '" 선택형 문항에는 선택지를 1개 이상 넣어 주세요.', 'VALID');
      }
      var id = cleanStr_(q.id, 40);
      var keep = id && mine.some(function (m) { return m.id === id; });
      if (!keep || used[id]) id = uid_('q');
      used[id] = true;
      next.push({ id: id, eduId: eduId, label: label, type: type, options: options, required: !!q.required, order: next.length + 1, createdAt: now });
    });
    writeAllRows_('questions', all.filter(function (q) { return q.eduId !== eduId; }).concat(next));
    invalidatePublicCache_();
    var out = next.map(pubQuestion_);
    out.sort(function (a, b) { return a.order - b.order; });
    return { questions: out };
  },

  uploadPoster: function (p) {
    requireAdmin_(p);
    var du = String(p.dataUrl || '');
    var m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(du);
    if (!m) fail_('이미지 파일만 올릴 수 있습니다. (PNG · JPG · GIF · WEBP · SVG)', 'VALID');
    var mime = m[1].toLowerCase();
    var bytes = Utilities.base64Decode(m[2].replace(/\s/g, ''));
    if (bytes.length > 5 * 1024 * 1024) fail_('이미지가 너무 큽니다. 5MB 이하로 줄여 주세요.', 'VALID');
    var folderName = '비로자나_교육신청_포스터';
    var it = DriveApp.getFoldersByName(folderName);
    var folder = it.hasNext() ? it.next() : DriveApp.createFolder(folderName);
    var ext = mime === 'image/png' ? '.png' : mime === 'image/gif' ? '.gif' : mime === 'image/webp' ? '.webp' : mime === 'image/svg+xml' ? '.svg' : '.jpg';
    var base = cleanStr_(p.fileName || 'poster', 60).replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || 'poster';
    var fileName = base + '_' + Utilities.formatDate(new Date(), TZ_, 'yyyyMMdd_HHmmss') + ext;
    var file = folder.createFile(Utilities.newBlob(bytes, mime, fileName));
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    var id = file.getId();
    return { url: 'https://drive.google.com/thumbnail?id=' + id + '&sz=1600', fileId: id, fileName: fileName, mode: 'drive' };
  },

  saveSettings: function (p) {
    requireAdmin_(p);
    var s = p.settings || {};
    var orgName = cleanStr_(s.orgName, 40);
    if (!orgName) fail_('사찰·기관명을 입력해 주세요.', 'VALID');
    writeAllRows_('settings', [
      { key: 'orgName', value: orgName, desc: '사찰·기관명' },
      { key: 'defaultContact', value: cleanStr_(s.defaultContact, 60), desc: '기본 문의처' },
      { key: 'appIntro', value: cleanStr_(s.appIntro, 400), desc: '앱 소개문' }
    ]);
    return { settings: settingsObj_() };
  },

  listAccounts: function (p) {
    requireAdmin_(p);
    var order = { '관리자': 0, '직원': 1 };
    var list = readRows_('accounts').map(publicAccount_).sort(function (a, b) {
      return ((order[a.role] === undefined ? 9 : order[a.role]) - (order[b.role] === undefined ? 9 : order[b.role])) || String(a.id).localeCompare(String(b.id), 'ko');
    });
    return { accounts: list };
  },

  createAccount: function (p) {
    requireAdmin_(p);
    var id = cleanStr_(p.id, 20);
    if (!/^[A-Za-z0-9가-힣_-]{2,20}$/.test(id)) fail_('아이디는 2~20자의 영문·숫자·한글·밑줄·붙임표로 지어 주세요.', 'VALID');
    if (findAccount_(id)) fail_('이미 있는 아이디입니다.', 'VALID');
    var name = cleanStr_(p.name, 30);
    if (!name) fail_('이름을 입력해 주세요.', 'VALID');
    var role = p.role === '관리자' ? '관리자' : '직원';
    var pw = String(p.password || '');
    if (pw.length < 6) fail_('비밀번호는 6자 이상으로 정해 주세요.', 'VALID');
    var salt = newSalt_();
    var acc = { id: id, name: name, role: role, salt: salt, hash: hashPassword_(pw, salt), active: true, createdAt: nowStamp_(), lastLogin: '' };
    appendRow_('accounts', acc);
    return { account: publicAccount_(acc) };
  },

  updateAccount: function (p) {
    requireAdmin_(p);
    var acc = findAccount_(cleanStr_(p.id, 20));
    if (!acc) fail_('계정을 찾을 수 없습니다.', 'NOT_FOUND');
    var name = cleanStr_(p.name, 30);
    if (!name) fail_('이름을 입력해 주세요.', 'VALID');
    var role = p.role === '관리자' ? '관리자' : '직원';
    var activeAdmins = readRows_('accounts').filter(function (a) { return a.role === '관리자' && a.active; });
    if (acc.role === '관리자' && acc.active && role !== '관리자' && activeAdmins.length <= 1) fail_('마지막 관리자 계정은 역할을 바꿀 수 없습니다.', 'VALID');
    acc.name = name; acc.role = role;
    updateRowByNumber_('accounts', acc.__row, acc);
    return { account: publicAccount_(acc) };
  },

  resetPassword: function (p) {
    requireAdmin_(p);
    var acc = findAccount_(cleanStr_(p.id, 20));
    if (!acc) fail_('계정을 찾을 수 없습니다.', 'NOT_FOUND');
    var pw = String(p.newPassword || '');
    if (pw.length < 6) fail_('비밀번호는 6자 이상으로 정해 주세요.', 'VALID');
    acc.salt = newSalt_(); acc.hash = hashPassword_(pw, acc.salt);
    updateRowByNumber_('accounts', acc.__row, acc);
    return { account: publicAccount_(acc) };
  },

  toggleAccount: function (p) {
    var me = requireAdmin_(p);
    var acc = findAccount_(cleanStr_(p.id, 20));
    if (!acc) fail_('계정을 찾을 수 없습니다.', 'NOT_FOUND');
    var active = !!p.active;
    if (acc.id === me.id && !active) fail_('본인 계정은 사용 중지할 수 없습니다.', 'VALID');
    var activeAdmins = readRows_('accounts').filter(function (a) { return a.role === '관리자' && a.active; });
    if (acc.role === '관리자' && acc.active && !active && activeAdmins.length <= 1) fail_('마지막 관리자 계정은 사용 중지할 수 없습니다.', 'VALID');
    acc.active = active;
    updateRowByNumber_('accounts', acc.__row, acc);
    return { account: publicAccount_(acc) };
  }
};

// ---------------------------------------------------------------------------
// 라우터·진입점
// ---------------------------------------------------------------------------

function apiInternal_(action, payload) {
  if (PUBLIC_API_.indexOf(action) === -1) return { ok: false, code: 'ACTION', message: '알 수 없는 요청입니다. (' + action + ')' };
  var fn = API_HANDLERS_[action];
  if (typeof fn !== 'function') return { ok: false, code: 'ACTION', message: '알 수 없는 요청입니다. (' + action + ')' };
  payload = payload || {};
  var locked = LOCKED_ACTIONS_.indexOf(action) !== -1;
  var lock = null;
  try {
    if (locked) { lock = LockService.getScriptLock(); lock.waitLock(25000); }
    var out;
    if (action === 'submitApplication') {
      var idemKey = cleanStr_(payload.idempotencyKey, 80);
      var cache = CacheService.getScriptCache();
      if (idemKey) {
        var cached = cache.get(IDEM_PREFIX_ + idemKey);
        if (cached) { var hit = parseJson_(cached, null); if (hit) return hit; }
      }
      var res = fn(payload);
      out = { ok: true };
      Object.keys(res || {}).forEach(function (k) { out[k] = res[k]; });
      if (idemKey) { try { cache.put(IDEM_PREFIX_ + idemKey, JSON.stringify(out), IDEM_TTL_); } catch (e) { /* 무시 */ } }
      return out;
    }
    var r = fn(payload);
    out = { ok: true };
    if (r && typeof r === 'object') Object.keys(r).forEach(function (k) { if (k !== 'ok') out[k] = r[k]; });
    return out;
  } catch (err) {
    return { ok: false, code: (err && err.code) || 'ERR', message: (err && err.message) || '처리하지 못했습니다.' };
  } finally {
    if (lock) { try { lock.releaseLock(); } catch (e2) { /* 무시 */ } }
  }
}

function api(action, payload) { return apiInternal_(String(action || ''), payload || {}); }

function jsonOut_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }

function doGet() {
  return jsonOut_({ ok: true, service: '비로자나 교육신청앱 API (Apps Script 백업)', message: '화면에서 POST(text/plain JSON)로 호출하는 서버입니다. 처음 한 번 setupAll()을 실행해 주세요.' });
}

function doPost(e) {
  try {
    var body = (e && e.postData && e.postData.contents) ? JSON.parse(e.postData.contents) : null;
    if (!body || body.action !== 'api' || !Array.isArray(body.args)) return jsonOut_({ ok: false, code: 'BAD_REQUEST', message: '요청 형식이 올바르지 않습니다.' });
    var action = String(body.args[0] || '');
    var payload = body.args[1] || {};
    if (PUBLIC_API_.indexOf(action) === -1) return jsonOut_({ ok: false, code: 'ACTION', message: '허용되지 않은 요청입니다.' });
    return jsonOut_(apiInternal_(action, payload));
  } catch (err) {
    return jsonOut_({ ok: false, code: 'ERR', message: '요청을 읽지 못했습니다. ' + ((err && err.message) || '') });
  }
}

// ---------------------------------------------------------------------------
// 초기 설정 (편집기에서 한 번만 실행 — 다시 실행하면 입력한 자료가 모두 지워집니다)
// ---------------------------------------------------------------------------

function setupAll() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getSS_();
    Object.keys(SHEET_DEFS_).forEach(function (key) {
      var def = SHEET_DEFS_[key];
      var sh = ss.getSheetByName(def.name);
      if (!sh) sh = ss.insertSheet(def.name);
      sh.clear();
      sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers]).setFontWeight('bold').setBackground('#FAF0F2');
      sh.setFrozenRows(1);
      sh.setColumnWidth(1, 160);
    });
    var seed = buildSeed_();
    writeAllRows_('educations', seed.educations);
    writeAllRows_('questions', seed.questions);
    writeAllRows_('applications', seed.applications);
    writeAllRows_('waitlist', seed.waitlist);
    writeAllRows_('cancels', seed.cancels);
    writeAllRows_('accounts', seed.accounts);
    writeAllRows_('settings', seed.settings);
    invalidatePublicCache_();
    return '설정 완료: 시트 7종과 예시 교육(조사선과 마음수행), 신청 9건, 대기자 2건, 취소환불 2건, 계정 2개를 만들었습니다. 이제 배포 → 웹 앱 → /exec 주소를 config.js의 BEA_GAS_URL에 넣으세요.';
  } finally {
    lock.releaseLock();
  }
}

/** 실제 접수 전에 테스트 신청 자료만 비웁니다 (교육·계정·설정은 그대로) */
function clearApplications() {
  writeAllRows_('applications', []);
  writeAllRows_('waitlist', []);
  writeAllRows_('cancels', []);
  invalidatePublicCache_();
  return '신청접수·대기자명단·취소환불을 비웠습니다. 교육목록·계정관리·설정은 그대로입니다.';
}

// ---------------------------------------------------------------------------
// 예시 자료 (demo-store.js · supabase/schema.sql 과 같은 값)
// ---------------------------------------------------------------------------

function buildSeed_() {
  var eduId = 'josaseon2027';
  var title = '조사선과 마음수행';
  var created = '2026-12-20 09:00';
  var edus = [{
    id: eduId, series: '초기불교에서 선까지 · 제2차 강좌', title: title, hanja: '祖師禪',
    startDate: '2027-02-26', startTime: '08:30', endDate: '2027-02-28', endTime: '16:00',
    intro: '비로자나국제선원에서는 고운사 화엄승가대학원 원장이신 등현스님을 모시고 <초기불교에서 선까지> 제2차 조사선과 마음수행 강좌를 진행합니다. 초기불교에서 마조·달마·승찬·아비달마·유식·중관·신수·혜능에 이르기까지 마음의 정의와 올바른 수행지표를 짚어 봄으로써 화두선을 꽃 피울 수 있는 안목을 여는 특강입니다. 조사선에 대한 깊은 이해와 수행에 관심 있는 분들의 많은 참여 바랍니다.',
    target: '대한불교조계종 비구니 스님 누구나 (숙식 가능)', capacity: 25, fee: 200000,
    bankInfo: '우리은행 1006-401-277347 비로자나국제선원', location: '서울시 서대문구 홍제내길 42 (비로자나국제선원)', contact: '비로자나국제선원 02-6012-1731 · 휴대전화 010-9674-5063',
    poster: '', status: 'open',
    program: [
      { date: '2월 26일(금)', items: ['마조의 마음과 수행실참', '달마의 마음과 수행실참', '승찬대사의 마음과 수행실참'] },
      { date: '2월 27일(토)', items: ['초기불교와 조사선의 마음과 수행', '아비담마의 마음과 수행실참', '견심과 견성: 유식과 중관의 수행실참'] },
      { date: '2월 28일(일)', items: ['신수와 혜능의 마음과 수행실참', '화두란 무엇인가? 돈수와 점수'] }
    ],
    teacher: {
      name: '등현스님', role: '강사 소개 · 초청 강사',
      bio: '근일 대종사를 은사로 득도, 백양사 강원 이후 고운사 선원 등 제방에서 정진\n20여 년간 스리랑카·인도·미얀마에서 수행\n인도 푸나대학 <불교의 열반과 힌두교의 해탈론 비교연구> 박사학위 취득\n현) 중앙승가대 명상학과 교수\n현) 고운사 화엄승가대학원 원장',
      books: '<불교를 꿰뚫다>, <붓다의 언어>'
    },
    createdAt: created, updatedAt: created
  }];

  var questions = [
    { id: 'q1', eduId: eduId, label: '숙식 여부', type: 'select', options: ['숙식 신청', '당일 통학'], required: true, order: 1, createdAt: created }
  ];

  var specs = [
    { no: 1, dharmaName: '묘안', birthYear: 62, ordYear: 35, temple: '청련사', depositDate: '2026-12-20', depositor: '묘안', status: '납부', createdAt: '2026-12-20 10:12', checkedAt: '2026-12-20 11:30', jeonHistory: '은사 스님 은사로 득도, 청련사 선원 2안거', practiceHistory: '하안거·동안거 6회, 화두 참선', reason: '조사선의 흐름을 차분히 정리하고 싶어 신청했습니다.', question: '아비담마 강의는 교재가 따로 있습니까?', extra: { q1: '숙식 신청' } },
    { no: 2, dharmaName: '정혜', birthYear: 58, ordYear: 28, temple: '연화사', depositDate: '2026-12-20', depositor: '정혜', status: '납부', createdAt: '2026-12-20 14:40', checkedAt: '2026-12-21 09:10', jeonHistory: '강원 졸업 후 선원 정진', practiceHistory: '간화선 수행 8년', reason: '수행 중 마음의 정의가 늘 궁금해서 등현스님 강좌를 기다렸습니다.', question: '', extra: { q1: '숙식 신청' } },
    { no: 3, dharmaName: '보현', birthYear: 49, ordYear: 21, temple: '묘덕사', depositDate: '2026-12-21', depositor: '보현', status: '납부', createdAt: '2026-12-21 08:55', checkedAt: '2026-12-21 10:00', jeonHistory: '승가대학원 석사과정', practiceHistory: '위빠사나 및 조사선 병행', reason: '초기불교와 조사선을 함께 공부할 기회라 참여하고 싶습니다.', question: '일자별 강좌 시간표를 알 수 있을까요?', extra: { q1: '숙식 신청' } },
    { no: 4, dharmaName: '혜광', birthYear: 66, ordYear: 40, temple: '정수사', depositDate: '2026-12-21', depositor: '혜광(정수사)', status: '납부', createdAt: '2026-12-21 13:22', checkedAt: '2026-12-21 14:05', jeonHistory: '율원·강원 졸업, 정수사 주지', practiceHistory: '염불과 간화선 수행', reason: '대중 일정을 비우고 오랜만에 강좌를 듣기 위해 신청합니다.', question: '', extra: { q1: '숙식 신청' } },
    { no: 5, dharmaName: '자비', birthYear: 55, ordYear: 30, temple: '보리사', depositDate: '2026-12-22', depositor: '자비', status: '납부', createdAt: '2026-12-22 09:30', checkedAt: '2026-12-22 10:20', jeonHistory: '강원 졸업', practiceHistory: '선원 안거 10회', reason: '견심과 견성, 유식·중관 강의가 기대되어 신청합니다.', question: '현장 등록도 가능한가요?', extra: { q1: '숙식 신청' } },
    { no: 6, dharmaName: '일화', birthYear: 44, ordYear: 18, temple: '청련사', depositDate: '2026-12-22', depositor: '일화', status: '미확인', createdAt: '2026-12-22 16:05', checkedAt: '', jeonHistory: '은사 스님 은사로 득도, 포교 활동', practiceHistory: '염불 수행 5년', reason: '포교 현장에서 신도들에게 조사선을 쉽게 전하고 싶습니다.', question: '', extra: { q1: '숙식 신청' } },
    { no: 7, dharmaName: '향적', birthYear: 71, ordYear: 45, temple: '연화사', depositDate: '2026-12-23', depositor: '향적', status: '미납', createdAt: '2026-12-23 09:15', checkedAt: '', jeonHistory: '강원·율원 졸업', practiceHistory: '정진 수행', reason: '화두란 무엇인가, 돈수와 점수의 강의를 꼭 듣고 싶습니다.', question: '저녁 일정은 몇 시에 마칩니다까?', extra: { q1: '당일 통학' } },
    { no: 8, dharmaName: '무애', birthYear: 52, ordYear: 25, temple: '묘덕사', depositDate: '2026-12-19', depositor: '무애', status: '취소요청', createdAt: '2026-12-19 11:00', checkedAt: '2026-12-19 12:10', jeonHistory: '강원 졸업', practiceHistory: '선원 정진', reason: '초기불교에서 조사선까지의 흐름을 배우고 싶습니다.', question: '', extra: { q1: '숙식 신청' } },
    { no: 9, dharmaName: '연화', birthYear: 60, ordYear: 33, temple: '정수사', depositDate: '2026-12-18', depositor: '연화', status: '환불완료', createdAt: '2026-12-18 09:40', checkedAt: '2026-12-18 10:30', jeonHistory: '강원 졸업', practiceHistory: '간화선 수행', reason: '조사선 강좌에 관심이 있어 신청했습니다.', question: '', extra: { q1: '숙식 신청' } }
  ];
  var applications = specs.map(function (sp) {
    return {
      appNo: eduPrefix_(eduId) + '-' + pad3_(sp.no), eduId: eduId, eduTitle: title,
      phone: '010-0000-' + ('000' + sp.no).slice(-4), dharmaName: sp.dharmaName, birthYear: sp.birthYear, ordYear: sp.ordYear, temple: sp.temple,
      jeonHistory: sp.jeonHistory, practiceHistory: sp.practiceHistory, reason: sp.reason, question: sp.question, extra: sp.extra,
      depositDate: sp.depositDate, depositor: sp.depositor, fee: 200000, status: sp.status,
      cancelToken: 'seedtok' + pad3_(sp.no) + 'x7f2', memo: '', idempotencyKey: '',
      createdAt: sp.createdAt, updatedAt: sp.createdAt,
      checkedBy: sp.checkedAt ? '관리자' : '', checkedAt: sp.checkedAt || '',
      cancelledAt: sp.status === '취소요청' ? '2026-12-23 10:48' : (sp.status === '환불완료' ? '2026-12-21 11:05' : ''),
      refundedAt: sp.status === '환불완료' ? '2026-12-21 14:20' : ''
    };
  });

  var waitlist = [
    { waitNo: eduPrefix_(eduId) + '-W01', eduId: eduId, eduTitle: title, phone: '010-0000-0010', dharmaName: '성도', birthYear: 48, ordYear: 20, temple: '보리사',
      jeonHistory: '강원 졸업, 선원 정진', practiceHistory: '간화선 5년', reason: '정원이 차면 자리가 날 때 꼭 참석하고 싶습니다.', question: '',
      extra: { q1: '숙식 신청' }, status: '대기', cancelToken: 'seedtokW01x7f2', memo: '', contactedAt: '', promotedAppNo: '', cancelReason: '', idempotencyKey: '',
      createdAt: '2026-12-23 15:10', updatedAt: '2026-12-23 15:10' },
    { waitNo: eduPrefix_(eduId) + '-W02', eduId: eduId, eduTitle: title, phone: '010-0000-0011', dharmaName: '진여', birthYear: 57, ordYear: 31, temple: '청련사',
      jeonHistory: '강원 졸업', practiceHistory: '염불·간화선 병행', reason: '조사선 강좌 소식을 늦게 들어 대기 신청합니다.', question: '대기 순번이 되면 문자로 알려 주시나요?',
      extra: { q1: '숙식 신청' }, status: '대기', cancelToken: 'seedtokW02x7f2', memo: '', contactedAt: '', promotedAppNo: '', cancelReason: '', idempotencyKey: '',
      createdAt: '2026-12-24 09:05', updatedAt: '2026-12-24 09:05' }
  ];

  var cancels = [
    { cancelNo: eduPrefix_(eduId) + '-C001', eduId: eduId, appNo: eduPrefix_(eduId) + '-008', eduTitle: title, dharmaName: '무애', phone: '010-0000-0008',
      depositDate: '2026-12-19', depositor: '무애', prevStatus: '납부', reason: '선원 일정이 겹쳐 참석이 어렵습니다.', refundBank: '국민은행', refundAccount: '000-00-000000', refundHolder: '무애',
      status: '환불대기', requestedAt: '2026-12-23 10:48', refundedAt: '', refundedBy: '' },
    { cancelNo: eduPrefix_(eduId) + '-C002', eduId: eduId, appNo: eduPrefix_(eduId) + '-009', eduTitle: title, dharmaName: '연화', phone: '010-0000-0009',
      depositDate: '2026-12-18', depositor: '연화', prevStatus: '납부', reason: '사정이 생겨 부득이 취소합니다.', refundBank: '신한은행', refundAccount: '000-000-000000', refundHolder: '연화',
      status: '환불완료', requestedAt: '2026-12-21 11:05', refundedAt: '2026-12-21 14:20', refundedBy: '관리자' }
  ];

  function mkAccount(id, name, role) {
    var salt = newSalt_();
    return { id: id, name: name, role: role, salt: salt, hash: hashPassword_('temple1234', salt), active: true, createdAt: '2026-12-20 08:30', lastLogin: '' };
  }
  var accounts = [mkAccount('admin', '관리자', '관리자'), mkAccount('staff1', '사무국', '직원')];

  var settings = [
    { key: 'orgName', value: '비로자나국제선원', desc: '사찰·기관명' },
    { key: 'defaultContact', value: '02-6012-1731', desc: '기본 문의처' },
    { key: 'appIntro', value: '비로자나국제선원에서 마련한 스님 대상 교육 일정을 확인하고 신청하실 수 있습니다. 교육을 누르면 자세한 안내와 신청서가 열립니다.', desc: '앱 소개문' }
  ];

  return { educations: edus, questions: questions, applications: applications, waitlist: waitlist, cancels: cancels, accounts: accounts, settings: settings };
}
