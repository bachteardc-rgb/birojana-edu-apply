/* 비로자나 교육신청앱 — 신청 페이지와 관리자 페이지가 함께 쓰는 공통 스크립트 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // 기본 도우미
  // ---------------------------------------------------------------------------

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function show(el) { if (el) el.hidden = false; }
  function hide(el) { if (el) el.hidden = true; }

  function esc(v) {
    return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (ch) {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  }
  function nl2br(s) { return esc(s).replace(/\n/g, '<br>'); }

  function comma(n) {
    var v = Math.round(Number(n) || 0);
    var neg = v < 0;
    return (neg ? '-' : '') + Math.abs(v).toLocaleString('ko-KR');
  }
  function won(n) { return comma(n) + '원'; }
  function feeText(n) {
    n = Math.round(Number(n) || 0);
    if (n <= 0) return '무료';
    if (n % 10000 === 0 && n < 100000000) return (n / 10000) + '만원';
    return won(n);
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad3(n) { var s = String(n); return s.length >= 3 ? s : ('000' + s).slice(-3); }

  function nowStamp(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function isValidDateStr(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m) return false;
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || d < 1) return false;
    return d <= new Date(y, mo, 0).getDate();
  }
  function parseYmd(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m) return null;
    var d = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    return isNaN(d.getTime()) ? null : d;
  }
  function weekdayKo(d) { return '일월화수목금토'.charAt(d.getDay()); }
  function isValidTime(str) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(str || '')); }
  function addDays(ymd, n) {
    var d = parseYmd(ymd);
    if (!d) return null;
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function dateKo(ymd) {
    var d = parseYmd(ymd);
    if (!d) return String(ymd || '');
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + weekdayKo(d) + ')';
  }
  function shortDateKo(ymd) {
    var d = parseYmd(ymd);
    if (!d) return String(ymd || '');
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + weekdayKo(d) + ')';
  }

  /* 교육 일정 → 화면 표시용 문구 (요일·박수 자동 계산)
     모바일에서 종료 시각만 둘째 줄로 떨어지지 않도록 '큰 대표 시작일 + 2행 일정표'로 나눠 쓴다. */
  function formatRange(edu) {
    edu = edu || {};
    var s = parseYmd(edu.startDate), e = parseYmd(edu.endDate) || s;
    if (!s) return { ok: false, line: '', full: '', nights: '', nightText: '', big: '', endBig: '', yearText: '', startLine: '', endLine: '', sameYear: true, sameDay: true, compact: '' };
    if (!e) e = s;
    var nights = Math.round((new Date(e.getFullYear(), e.getMonth(), e.getDate()) - new Date(s.getFullYear(), s.getMonth(), s.getDate())) / 86400000);
    if (nights < 0) nights = 0;
    var nightText = nights === 0 ? '당일' : (nights + '박 ' + (nights + 1) + '일');
    var st = edu.startTime || '', et = edu.endTime || '';
    function md(d) { return pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()); }
    function ymd(d) { return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()); }
    var sameYear = s.getFullYear() === e.getFullYear();
    var sameDay = sameYear && s.getMonth() === e.getMonth() && s.getDate() === e.getDate();
    var yearText = sameYear
      ? (s.getFullYear() + '년 ' + weekdayKo(s) + (sameDay ? '' : '–' + weekdayKo(e)))
      : (s.getFullYear() + '년 ' + weekdayKo(s) + '–' + e.getFullYear() + '년 ' + weekdayKo(e));
    var startLine = md(s) + ' (' + weekdayKo(s) + ')' + (st ? ' ' + st : '');
    var endLine = (sameYear ? md(e) : ymd(e)) + ' (' + weekdayKo(e) + ')' + (et ? ' ' + et : '');
    var nb = function (x) { return String(x).replace(/ /g, '\u00A0'); };
    var compact = yearText + ' · ' + nb(startLine) + ' ~ ' + nb(endLine) + ' · ' + nightText;
    var endDate = edu.endDate || edu.startDate;
    var full = dateKo(edu.startDate) + (st ? ' ' + st : '') + ' ~ ' + dateKo(endDate) + (et ? ' ' + et : '') + ' (' + nightText + ')';
    return {
      ok: true, line: compact, full: full, nights: nightText, nightText: nightText,
      big: md(s), endBig: md(e), yearText: yearText, startLine: startLine, endLine: endLine,
      sameYear: sameYear, sameDay: sameDay, compact: compact
    };
  }

  /* 일정 카드: 큰 대표 시작일 + 연도·요일 + 박수 배지 + 시작/마침 2행 */
  function dateCardHtml(edu, opts) {
    var r = formatRange(edu);
    if (!r.ok) return '';
    opts = opts || {};
    var h = '<div class="date-card date-card--' + (opts.size || 'hero') + '">';
    h += '<div class="date-card__top">' +
      '<span class="date-card__big">' + esc(r.big) + '</span>' +
      '<span class="date-card__year">' + esc(r.yearText) + '</span>' +
      '<span class="date-card__nights">' + esc(r.nightText) + '</span>' +
      '</div>';
    h += '<dl class="date-card__rows">' +
      '<div class="date-card__row"><dt>시작</dt><dd><span class="nowrap">' + esc(r.startLine) + '</span></dd></div>' +
      '<div class="date-card__row"><dt>마침</dt><dd><span class="nowrap">' + esc(r.endLine) + '</span></dd></div>' +
      '</dl>';
    h += '</div>';
    return h;
  }

  /* 내부 유니크 키(JOSASEON2027-001 / -W01 / -C001) → 화면 표시용 일련번호(1, 2, 3…) */
  function serialText(no) {
    var s = String(no === null || no === undefined ? '' : no);
    var m = /(?:-|_)(?:W|C|w|c)?0*(\d+)$/.exec(s);
    if (m) return m[1];
    m = /0*(\d+)$/.exec(s);
    return m ? m[1] : s;
  }

  // ---------------------------------------------------------------------------
  // 전화번호·계좌
  // ---------------------------------------------------------------------------

  function onlyDigits(v) { return String(v === null || v === undefined ? '' : v).replace(/\D/g, ''); }

  /* 입력 중 자동 하이픈: 01012345678 → 010-1234-5678, 0260121731 → 02-6012-1731 */
  function phoneInput(v) {
    var d = onlyDigits(v).slice(0, 11);
    if (!d) return '';
    if (d.charAt(0) === '0' && (d.charAt(1) === '2' || d.charAt(1) === '3' || d.charAt(1) === '4' || d.charAt(1) === '5' || d.charAt(1) === '6')) {
      // 지역번호 (02, 031, 032 ...)
      var area = (d.charAt(1) === '2') ? d.slice(0, 2) : d.slice(0, 3);
      var rest = d.slice(area.length);
      if (d.charAt(1) === '2') {
        if (rest.length <= 3) return area + (rest ? '-' + rest : '');
        if (rest.length <= 7) return area + '-' + rest.slice(0, 3) + '-' + rest.slice(3);
        return area + '-' + rest.slice(0, 4) + '-' + rest.slice(4, 8);
      }
      if (rest.length <= 4) return area + (rest ? '-' + rest : '');
      return area + '-' + rest.slice(0, 4) + '-' + rest.slice(4, 8);
    }
    if (d.length <= 3) return d;
    if (d.length <= 7) return d.slice(0, 3) + '-' + d.slice(3);
    return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7, 11);
  }
  function isValidMobile(v) { return /^01[016789]-\d{3,4}-\d{4}$/.test(String(v || '').trim()); }
  function isValidPhone(v) { return /^0\d{1,2}-\d{3,4}-\d{4}$/.test(String(v || '').trim()); }
  function maskPhone(v) {
    var d = onlyDigits(v);
    if (d.length < 7) return String(v || '');
    return d.slice(0, 3) + '-****-' + d.slice(-4);
  }
  function telUri(v) { return 'tel:' + onlyDigits(v); }

  /* 글 안의 전화번호를 모두 누를 수 있는 tel: 링크로 바꾼다 */
  function telLink(text) {
    var s = esc(text || '');
    s = s.replace(/0\d{1,2}-\d{3,4}-\d{4}/g, function (m) {
      return '<a class="tel" href="' + telUri(m) + '" onclick="event.stopPropagation()">' + m + '</a>';
    });
    return s.replace(/\n/g, '<br>');
  }

  /* "우리은행 1006-401-277347 비로자나국제선원" → 계좌번호만 뽑는다 */
  function accountNumberOf(bankInfo) {
    var m = /\b\d{2,6}-\d{2,6}-\d{4,8}\b/.exec(String(bankInfo || ''));
    if (m) return m[0];
    var m2 = /\b\d{6,16}\b/.exec(String(bankInfo || '').replace(/\s+/g, ' '));
    return m2 ? m2[0] : '';
  }

  /* 계좌번호에서 은행명·예금주·하이픈·공백을 빼고 순수 숫자만 — 이체 붙여넣기용
     '우리은행 1006-401-277347 비로자나국제선원' → '1006401277347' */
  function extractAccountDigits(str) {
    var s = String(str === null || str === undefined ? '' : str);
    var m = s.match(/\d[\d-\s]*\d/);
    if (m) {
      var digits = m[0].replace(/\D/g, '');
      if (digits) return digits;
    }
    return s.replace(/\D/g, '');
  }

  function safeUrl(u) {
    var s = String(u || '').trim();
    if (/^https?:\/\//i.test(s)) return s;
    if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(s)) return s;
    return '';
  }

  // ---------------------------------------------------------------------------
  // 스크롤 — [v2.5] 일반 문서 스크롤(window · document.scrollingElement) 기준
  //   (모바일 100dvh 내부 스크롤 껍데기 제거 — .app-shell/.app-scroll 은 이제 일반 블록)
  // ---------------------------------------------------------------------------

  function isMobileShell() {
    try { return !!(window.matchMedia && window.matchMedia('(max-width: 760px)').matches); } catch (e) { return false; }
  }
  /* 스크롤 담당 요소: 이제 항상 window(문서) — 예전 이름 호환용으로 남겨 둔다 */
  function scrollEl() { return null; }
  function getScrollTop() {
    return window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
  }
  function getViewportHeight() {
    return window.innerHeight || document.documentElement.clientHeight || 0;
  }
  function getScrollHeight() {
    return Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
  }
  function scrollPageTo(top, opts) {
    opts = opts || {};
    var smooth = (opts.behavior === 'smooth') || (!!opts.smooth && opts.behavior !== 'auto');
    var y = Math.max(0, Number(top) || 0);
    try { window.scrollTo({ top: y, behavior: smooth ? 'smooth' : 'instant' }); }
    catch (e) { window.scrollTo(0, y); }
  }
  /* 스크롤 이벤트 듣기 — 이제 window(문서) 하나만 */
  function onPageScroll(fn, opts) {
    window.addEventListener('scroll', fn, opts || { passive: true });
  }
  function offPageScroll(fn, opts) {
    window.removeEventListener('scroll', fn, opts);
  }

  /* [v2.5] 스크롤 방향 자동 숨김(하단 바) — GPU transform 만 바꾼다
     · 아래로 스크롤(delta > 8px && scrollY > 80) → .is-scroll-hidden
     · 위로 스크롤(delta < -8px) · 맨 위(scrollY <= 40) · 맨 아래 근처(scrollY + innerHeight >= scrollHeight - 60) → 보임
     · canHide() 가 false 이면(입력 중·아주 큰 글씨·더보기 시트 열림 등) 항상 보임 */
  function initScrollHide(bar, canHide) {
    if (!bar) return null;
    var TH = 8;
    var lastY = getScrollTop();
    var ticking = false;
    function setHidden(on) {
      if (on) bar.classList.add('is-scroll-hidden');
      else bar.classList.remove('is-scroll-hidden');
    }
    function update() {
      ticking = false;
      if (!bar || bar.hidden || (canHide && !canHide())) { setHidden(false); lastY = getScrollTop(); return; }
      var y = getScrollTop();
      var vh = getViewportHeight();
      var sh = getScrollHeight();
      if (y <= 40 || (y + vh >= sh - 60)) { setHidden(false); lastY = y; return; }
      var delta = y - lastY;
      if (delta > TH && y > 80) { setHidden(true); lastY = y; return; }
      if (delta < -TH) { setHidden(false); lastY = y; return; }
    }
    function onScroll() {
      if (ticking) return;
      ticking = true;
      try { window.requestAnimationFrame(update); } catch (e) { update(); }
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { setHidden(false); lastY = getScrollTop(); });
    return {
      update: update,
      reset: function () { setHidden(false); lastY = getScrollTop(); }
    };
  }

  // ---------------------------------------------------------------------------
  // 수행이력서(1안) 확장 항목 — extra JSONB 안의 새 키 읽기 (없으면 빈 값)
  // ---------------------------------------------------------------------------

  function extraText(v) { return (v === null || v === undefined) ? '' : String(v).trim(); }
  function extraRows(v) {
    if (!Array.isArray(v)) return [];
    return v.filter(function (x) { return x && typeof x === 'object'; });
  }
  function extInfo(obj) {
    var ex = (obj && obj.extra && typeof obj.extra === 'object') ? obj.extra : {};
    return {
      secularName: extraText(ex.secularName),
      dharmaRank: extraText(ex.dharmaRank),
      angoCount: extraText(ex.angoCount),
      address: extraText(ex.address),
      eduOutside: extraRows(ex.eduOutside),
      eduInside: extraRows(ex.eduInside),
      meditationList: extraRows(ex.meditationList)
    };
  }
  /* 학력·외전 → '학교명 · 전공' / 학력·내전(kind='inside') → '학교명' — 수학 기간(period)은 표시하지 않는다 */
  function eduRowLine(r, kind) {
    if (kind === 'inside' || kind === 'eduInside') return [extraText(r && r.school)].filter(Boolean).join(' · ');
    return [extraText(r && r.school), extraText(r && r.major)].filter(Boolean).join(' · ');
  }
  /* 명상·참선수행 한 줄 → '기관명' — 수행 기간(period)은 표시하지 않는다 */
  function medRowLine(r) {
    return [extraText(r && r.org)].filter(Boolean).join(' · ');
  }
  function eduLines(rows, kind) { return (rows || []).map(function (r) { return eduRowLine(r, kind); }).filter(Boolean); }
  function medLines(rows) { return (rows || []).map(medRowLine).filter(Boolean); }
  /* 구형 텍스트(jeonHistory·practiceHistory)에 섞인 연도·기간(1995~1999 · 2014~2020 · 6안거)을 떼어 낸다 */
  function stripHistPeriod(text) {
    return String(text || '').split('\n').map(function (line) {
      var parts = line.split(/\s*·\s*/).filter(function (p) {
        var t = String(p || '').trim();
        if (!t) return false;
        if (/\d{4}/.test(t)) return false;       /* 2013 · 2014~2020 같은 연도·기간 */
        if (/^\d+\s*안거$/.test(t)) return false; /* 6안거 */
        t = t.replace(/\s*\d+\s*안거/g, '').trim(); /* '석남사외 6안거' → '석남사외' */
        return !!t;
      });
      return parts.join(' · ');
    }).filter(Boolean).join('\n');
  }
  function linesText(lines) { return (lines || []).filter(Boolean).join('\n'); }
  function hasExtInfo(x) {
    return !!(x && (x.secularName || x.dharmaRank || x.angoCount || x.address ||
      x.eduOutside.length || x.eduInside.length || x.meditationList.length));
  }

  // ---------------------------------------------------------------------------
  // 이름표
  // ---------------------------------------------------------------------------

  var EDU_STATUS_LABEL = { open: '접수중', upcoming: '예정', closed: '마감', ended: '종료' };
  var EDU_STATUS_CLASS = { open: 'badge--open', upcoming: 'badge--upcoming', closed: 'badge--gray', ended: 'badge--gray' };
  /* 입금 상태 3단계: 미확인(신규 기본) → 납부(입금확인) / 미납(실제 미입금) + 취소·환불 */
  var APP_STATUS = ['미확인', '납부', '미납', '취소요청', '환불완료'];
  var APP_STATUS_CLASS = { '미확인': 'gray', '납부': 'green', '미납': 'rose', '취소요청': 'rose', '환불완료': 'gray' };
  var APP_STATUS_LONG = { '미확인': '미확인 (입금 확인 전)', '납부': '납부', '미납': '미납', '취소요청': '취소요청(환불대기)', '환불완료': '환불완료' };
  /* 예전 값 호환: '납부확인' → '납부' */
  function normStatus(st) { return st === '납부확인' ? '납부' : st; }
  var QTYPE_LABEL = { text: '단답형', textarea: '장문형', select: '선택형', checkbox: '체크박스' };

  function eduStatusLabel(s) { return EDU_STATUS_LABEL[s] || s || ''; }
  function eduStatusBadge(s) { return '<span class="badge ' + (EDU_STATUS_CLASS[s] || 'badge--gray') + '">' + esc(eduStatusLabel(s)) + '</span>'; }
  function appBadge(st, longText) {
    st = normStatus(st);
    var cls = APP_STATUS_CLASS[st] || 'gray';
    var label = longText ? (APP_STATUS_LONG[st] || st) : st;
    return '<span class="badge badge--' + cls + '">' + esc(label) + '</span>';
  }

  // ---------------------------------------------------------------------------
  // 편의 지원 — 글자 크기 3단계(100% · 125% · 150%) + 선명한 색(고대비)
  // ---------------------------------------------------------------------------

  var FONT_KEY = 'bea_font';
  var CONTRAST_KEY = 'bea_contrast';
  var FONT_LABEL = { '100': '보통 글씨', '125': '큰 글씨', '150': '아주 큰 글씨' };

  function normalizeFont(v) {
    v = String(v || '');
    if (v === 'large' || v === '125') return '125';
    if (v === 'xlarge' || v === '150') return '150';
    return '100';
  }
  function savedFont() {
    try { return normalizeFont(localStorage.getItem(FONT_KEY)); } catch (e) { return '100'; }
  }
  /* 이전 이름(글자 크게 토글) 호환 */
  function savedFontLegacy() {
    var v = savedFont();
    return v === '100' ? 'normal' : (v === '150' ? 'xlarge' : 'large');
  }
  function applyFont() {
    var v = savedFont();
    if (v === '100') delete document.documentElement.dataset.font;
    else document.documentElement.dataset.font = v;
    return v;
  }
  function setFont(v) {
    v = normalizeFont(v);
    try { localStorage.setItem(FONT_KEY, v); } catch (e) { /* 무시 */ }
    applyFont();
    $$('.js-font-size').forEach(paintFontBtn);
  }
  function paintFontBtn(btn) {
    var on = normalizeFont(btn.dataset.size) === savedFont();
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function savedContrast() {
    try { return localStorage.getItem(CONTRAST_KEY) === '1'; } catch (e) { return false; }
  }
  function applyContrast() {
    var on = savedContrast();
    document.documentElement.classList.toggle('contrast', on);
    return on;
  }
  function setContrast(on) {
    try { localStorage.setItem(CONTRAST_KEY, on ? '1' : '0'); } catch (e) { /* 무시 */ }
    applyContrast();
    $$('.js-contrast').forEach(paintContrastBtn);
  }
  function paintContrastBtn(btn) {
    btn.setAttribute('aria-pressed', savedContrast() ? 'true' : 'false');
  }
  var comfortBound = false;
  function bindComfort() {
    if (comfortBound) {
      $$('.js-font-size').forEach(paintFontBtn);
      $$('.js-contrast').forEach(paintContrastBtn);
      return;
    }
    comfortBound = true;
    $$('.js-font-size').forEach(function (btn) {
      paintFontBtn(btn);
      btn.addEventListener('click', function () {
        var v = normalizeFont(btn.dataset.size);
        setFont(v);
        toast(FONT_LABEL[v] + ' (' + v + '%)로 바꿨습니다.');
        try { window.dispatchEvent(new Event('bea:comfort')); } catch (e) { /* 무시 */ }
      });
    });
    $$('.js-contrast').forEach(function (btn) {
      paintContrastBtn(btn);
      btn.addEventListener('click', function () {
        var on = !savedContrast();
        setContrast(on);
        toast(on ? '선명한 색으로 바꿨습니다.' : '기본 색으로 되돌렸습니다.');
      });
    });
  }
  /* 예전 이름 호환 */
  function bindFontToggle() { bindComfort(); }

  // ---------------------------------------------------------------------------
  // 서버 연결 — 1순위 Supabase(RPC bea_api) → 2순위 Apps Script(/exec) → 3순위 체험 모드
  // ---------------------------------------------------------------------------

  function supabaseUrl() { return String(window.BEA_SUPABASE_URL || '').trim().replace(/\/+$/, ''); }
  function supabaseKey() { return String(window.BEA_SUPABASE_ANON_KEY || '').trim(); }
  function isSupabase() { return !!(supabaseUrl() && supabaseKey()); }
  function gasUrl() { return String(window.BEA_GAS_URL || '').trim(); }
  function isGas() { return !isSupabase() && !!gasUrl(); }
  function hasServer() { return isSupabase() || isGas(); }
  function serverLabel() {
    if (isSupabase()) return 'Supabase 연동';
    if (isGas()) return '구글 시트 연동';
    return '체험 모드';
  }

  function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }

  function parseJsonResponse(txt) {
    var data = null;
    try { data = JSON.parse(txt); } catch (e) { data = null; }
    if (!data || typeof data !== 'object') { var e3 = new Error('서버 응답을 읽지 못했습니다.'); e3.retry = true; throw e3; }
    if (data.ok === true) return data;
    return { ok: false, code: data.code || 'ERR', message: data.message || data.error || '요청을 처리하지 못했습니다.' };
  }

  /* Supabase: POST /rest/v1/rpc/bea_api  { p_action, p_payload } */
  function callSupabaseOnce(action, payload) {
    var key = supabaseKey();
    return fetch(supabaseUrl() + '/rest/v1/rpc/bea_api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': key, 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({ p_action: action, p_payload: payload || {} })
    }).then(function (resp) {
      if (resp.status === 429) { var e1 = new Error('서버가 잠시 바쁩니다.'); e1.retry = true; throw e1; }
      if (resp.status >= 500) { var e2 = new Error('서버가 잠시 응답하지 못했습니다.'); e2.retry = true; throw e2; }
      if (!resp.ok) throw new Error('서버 응답이 올바르지 않습니다 (HTTP ' + resp.status + ').');
      return resp.text();
    }).then(parseJsonResponse);
  }

  /* Apps Script(/exec): POST { action:'api', args:[action, payload] } */
  function callGasOnce(action, payload) {
    return fetch(gasUrl(), {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'api', args: [action, payload || {}] })
    }).then(function (resp) {
      if (resp.status === 429) { var e1 = new Error('서버가 잠시 바쁩니다.'); e1.retry = true; throw e1; }
      if (resp.status >= 500) { var e2 = new Error('서버가 잠시 응답하지 못했습니다.'); e2.retry = true; throw e2; }
      if (!resp.ok) throw new Error('서버 응답이 올바르지 않습니다 (HTTP ' + resp.status + ').');
      return resp.text();
    }).then(parseJsonResponse);
  }

  /* 429·일시 잠금·네트워크 오류 시 지수 백오프로 최대 3회 다시 시도 */
  function withRetry(fn) {
    var attempt = 0;
    function run() {
      return fn().catch(function (err) {
        var retryable = (err && err.retry) || (err instanceof TypeError) || /Failed to fetch|NetworkError|load failed/i.test(String(err && err.message));
        if (retryable && attempt < 3) {
          attempt += 1;
          return sleep(600 * Math.pow(2, attempt - 1)).then(run);
        }
        return { ok: false, code: 'NETWORK', message: '연결이 잠시 원활하지 않습니다. 잠시 후 다시 시도해 주세요.' };
      });
    }
    return run();
  }

  /* Supabase 모드의 포스터 업로드: Storage 버킷 bea-posters 로 직접 올리고 공개 주소를 돌려준다 */
  function uploadPosterSupabase(payload) {
    var du = String((payload && payload.dataUrl) || '');
    var m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(du);
    if (!m) return Promise.resolve({ ok: false, code: 'VALID', message: '이미지 파일만 올릴 수 있습니다.' });
    var mime = m[1].toLowerCase();
    var bin;
    try { bin = atob(m[2].replace(/\s/g, '')); } catch (e) { return Promise.resolve({ ok: false, code: 'VALID', message: '이미지 데이터를 읽지 못했습니다.' }); }
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var ext = mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : mime === 'image/gif' ? '.gif' : '.jpg';
    var path = 'poster_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8) + ext;
    var key = supabaseKey();
    var base = supabaseUrl();
    return fetch(base + '/storage/v1/object/bea-posters/' + path, {
      method: 'POST',
      headers: { 'apikey': key, 'Authorization': 'Bearer ' + key, 'Content-Type': mime, 'cache-control': '3600' },
      body: bytes
    }).then(function (resp) {
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      return { ok: true, url: base + '/storage/v1/object/public/bea-posters/' + path, mode: 'storage', fileName: path };
    }).catch(function () {
      return { ok: false, code: 'UPLOAD', message: '포스터 저장소(bea-posters)에 올리지 못했습니다. 포스터 이미지 주소(URL) 입력을 사용해 주세요.' };
    });
  }

  function callApi(action, payload) {
    payload = payload || {};
    if (isSupabase()) {
      if (action === 'uploadPoster') return uploadPosterSupabase(payload);
      return withRetry(function () { return callSupabaseOnce(action, payload); });
    }
    if (isGas()) return withRetry(function () { return callGasOnce(action, payload); });
    if (!window.BEA_DEMO || typeof window.BEA_DEMO.api !== 'function') {
      return Promise.resolve({ ok: false, code: 'NODEMO', message: '체험 모듈을 불러오지 못했습니다. 페이지를 새로고침해 주세요.' });
    }
    var out;
    try { out = window.BEA_DEMO.api(action, payload); } catch (e) { return Promise.resolve({ ok: false, code: 'ERR', message: (e && e.message) || '체험 처리 중 문제가 생겼습니다.' }); }
    return Promise.resolve(out);
  }

  // ---------------------------------------------------------------------------
  // 알림·모달
  // ---------------------------------------------------------------------------

  var toastTimer = null;
  function toast(msg, isErr) {
    var el = $('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.className = 'toast ' + (isErr ? 'err' : 'ok');
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3400);
  }

  function modalEls() {
    var m = $('#modal');
    if (!m) return null;
    return { root: m, title: $('#modalTitle', m), body: $('#modalBody', m), actions: $('#modalActions', m) };
  }
  var modalOnClose = null;

  function closeModal() {
    var m = modalEls();
    if (!m) return;
    m.root.hidden = true;
    m.body.innerHTML = '';
    m.actions.innerHTML = '';
    var fn = modalOnClose;
    modalOnClose = null;
    if (fn) { try { fn(); } catch (e) { /* 무시 */ } }
  }

  function openModal(opts) {
    var m = modalEls();
    if (!m) return;
    opts = opts || {};
    var box = $('#modalBox');
    if (box) box.classList.toggle('modal--wide', !!opts.wide);
    modalOnClose = (typeof opts.onClose === 'function') ? opts.onClose : null;
    m.title.textContent = opts.title || '';
    m.body.innerHTML = opts.body || '';
    m.actions.innerHTML = '';
    (opts.actions || []).forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + (a.cls || 'btn--ghost');
      if (a.id) b.id = a.id;
      if (a.disabled) b.disabled = true;
      b.textContent = a.label;
      b.addEventListener('click', function () { if (a.onClick) a.onClick(); });
      m.actions.appendChild(b);
    });
    m.root.hidden = false;
    if (opts.onOpen) { try { opts.onOpen(m.root); } catch (e) { /* 무시 */ } }
  }

  function infoDialog(title, bodyHtml) {
    openModal({ title: title, body: bodyHtml, actions: [{ label: '확인', cls: '', onClick: closeModal }] });
  }

  /* 확인 모달 → Promise<boolean> */
  function confirmModal(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var done = false;
      function finish(v) { if (done) return; done = true; closeModal(); resolve(v); }
      openModal({
        title: opts.title || '확인',
        body: opts.body || '<p>' + esc(opts.message || '') + '</p>',
        onClose: function () { if (!done) { done = true; resolve(false); } },
        actions: [
          { label: opts.cancelLabel || '취소', cls: 'btn--ghost', onClick: function () { finish(false); } },
          { label: opts.okLabel || '확인', cls: opts.okCls || '', id: 'modalOkBtn', onClick: function () { finish(true); } }
        ]
      });
    });
  }

  function copyText(text) {
    text = String(text === null || text === undefined ? '' : text);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }
  function copyWithToast(text, okMsg) {
    return copyText(text).then(function (ok) {
      toast(ok ? (okMsg || '복사했습니다.') : '복사하지 못했습니다. 길게 눌러 직접 복사해 주세요.', !ok);
      return ok;
    });
  }

  function downloadFile(filename, content, mime) {
    var blob = (content instanceof Blob) ? content : new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      try { document.body.removeChild(a); } catch (e) { /* 무시 */ }
      URL.revokeObjectURL(url);
    }, 1500);
  }

  document.addEventListener('click', function (e) {
    var m = $('#modal');
    if (m && !m.hidden && e.target === m) { closeModal(); return; }
    var pm = $('#posterModal');
    if (pm && !pm.hidden && e.target === pm) pm.hidden = true;
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var m = $('#modal');
    if (m && !m.hidden) { closeModal(); return; }
    var pm = $('#posterModal');
    if (pm && !pm.hidden) pm.hidden = true;
  });

  // ---------------------------------------------------------------------------
  // 이 기기에 저장한 내 신청 (가입 없이 조회·취소)
  // 저장 항목: eduId, eduTitle, kind(application|waitlist), no(접수번호|대기번호),
  //           cancelToken, dharmaName, phoneMasked, status, createdAt
  // ---------------------------------------------------------------------------

  var MY_KEY = 'bea_my_v1';

  function getMyAll() {
    try {
      var raw = localStorage.getItem(MY_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function setMyAll(arr) {
    try { localStorage.setItem(MY_KEY, JSON.stringify(arr || [])); } catch (e) { /* 무시 */ }
  }
  function myForEdu(eduId) {
    return getMyAll().filter(function (r) { return r && r.eduId === eduId; });
  }
  function saveMyRecord(rec) {
    var arr = getMyAll().filter(function (r) { return !(r.eduId === rec.eduId && r.kind === rec.kind && r.no === rec.no); });
    arr.push(rec);
    setMyAll(arr);
  }
  function patchMyRecord(eduId, kind, no, patch) {
    var arr = getMyAll();
    var changed = false;
    arr.forEach(function (r) {
      if (r.eduId === eduId && r.kind === kind && r.no === no) {
        Object.keys(patch || {}).forEach(function (k) { r[k] = patch[k]; });
        changed = true;
      }
    });
    if (changed) setMyAll(arr);
    return changed;
  }

  // ---------------------------------------------------------------------------
  // 내보내기 (공통)
  // ---------------------------------------------------------------------------

  window.BEA = {
    $: $, $$: $$, show: show, hide: hide, esc: esc, nl2br: nl2br,
    comma: comma, won: won, feeText: feeText, pad2: pad2, pad3: pad3,
    nowStamp: nowStamp, todayStr: todayStr, isValidDateStr: isValidDateStr, parseYmd: parseYmd,
    weekdayKo: weekdayKo, isValidTime: isValidTime, addDays: addDays, dateKo: dateKo, shortDateKo: shortDateKo,
    formatRange: formatRange, dateCardHtml: dateCardHtml, serialText: serialText,
    onlyDigits: onlyDigits, phoneInput: phoneInput, isValidMobile: isValidMobile, isValidPhone: isValidPhone,
    maskPhone: maskPhone, telUri: telUri, telLink: telLink, accountNumberOf: accountNumberOf, extractAccountDigits: extractAccountDigits, safeUrl: safeUrl,
    EDU_STATUS_LABEL: EDU_STATUS_LABEL, APP_STATUS: APP_STATUS, QTYPE_LABEL: QTYPE_LABEL,
    eduStatusLabel: eduStatusLabel, eduStatusBadge: eduStatusBadge, appBadge: appBadge, normStatus: normStatus,
    savedFont: savedFont, savedFontLegacy: savedFontLegacy, applyFont: applyFont, setFont: setFont, bindFontToggle: bindFontToggle, bindComfort: bindComfort,
    savedContrast: savedContrast, setContrast: setContrast,
    supabaseUrl: supabaseUrl, supabaseKey: supabaseKey, isSupabase: isSupabase, gasUrl: gasUrl, isGas: isGas,
    hasServer: hasServer, serverLabel: serverLabel, callApi: callApi, sleep: sleep,
    toast: toast, openModal: openModal, closeModal: closeModal, infoDialog: infoDialog, confirmModal: confirmModal,
    copyText: copyText, copyWithToast: copyWithToast, downloadFile: downloadFile,
    isMobileShell: isMobileShell, scrollEl: scrollEl, getScrollTop: getScrollTop, getViewportHeight: getViewportHeight,
    getScrollHeight: getScrollHeight, scrollPageTo: scrollPageTo, onPageScroll: onPageScroll, offPageScroll: offPageScroll,
    initScrollHide: initScrollHide,
    extInfo: extInfo, eduRowLine: eduRowLine, medRowLine: medRowLine, eduLines: eduLines, medLines: medLines,
    stripHistPeriod: stripHistPeriod,
    linesText: linesText, hasExtInfo: hasExtInfo, extraText: extraText,
    getMyAll: getMyAll, myForEdu: myForEdu, saveMyRecord: saveMyRecord, patchMyRecord: patchMyRecord
  };

  applyFont();
  applyContrast();
  bindComfort();

  /* [v2.5] PWA 서비스 워커 등록 — 설치 요건 충족용 최소 등록 (네트워크 우선, 자동 설치 배너 없음) */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () {
      try { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () { /* 무시 */ }); } catch (e) { /* 무시 */ }
    });
  }
})();
