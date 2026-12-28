/* 비로자나 교육신청앱 — 관리자 화면
   현황 · 명단 · 입금 · 대기 · 취소 · 문서 · 교육 · 설정 */
(function () {
  'use strict';

  var B = window.BEA;
  var TOKEN_KEY = 'bea_admin_token';
  var USER_KEY = 'bea_admin_user';

  /* 이 폰에서 한 번 로그인하면 다시 묻지 않도록 localStorage 에 보관 (예전 sessionStorage 토큰은 한 번 옮겨온다) */
  function readStoredToken() {
    try {
      var t = localStorage.getItem(TOKEN_KEY) || '';
      if (!t) {
        var old = sessionStorage.getItem(TOKEN_KEY) || '';
        if (old) {
          localStorage.setItem(TOKEN_KEY, old);
          var oldUser = sessionStorage.getItem(USER_KEY);
          if (oldUser) localStorage.setItem(USER_KEY, oldUser);
          sessionStorage.removeItem(TOKEN_KEY);
          sessionStorage.removeItem(USER_KEY);
          t = old;
        }
      }
      return t;
    } catch (e) { return ''; }
  }
  function storeSession(token, user) {
    try {
      if (token) {
        localStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(USER_KEY, JSON.stringify(user || null));
      } else {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
      }
    } catch (e) { /* 무시 */ }
    try { sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(USER_KEY); } catch (e2) { /* 무시 */ }
  }

  function $(id) { return document.getElementById(id); }
  function val(id) { var el = $(id); return el ? String(el.value || '') : ''; }
  function esc(s) { return B.esc(s); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  var A = {
    token: '', user: null, settings: {}, educations: [], accounts: [], mode: 'demo', sheetUrl: '',
    eduId: null, edu: null, apps: [], waits: [], cancels: [], questions: [],
    serialMap: {},
    tab: 'dash',
    ui: {
      search: '', statusFilter: 'all', sortKey: 'serial', sortDir: 'asc', openDate: null,
      eduForm: null, eduFormMode: 'edit', posterMode: 'none', qDraft: null,
      exportNoRefund: true, reportSheetHtml: '', reportZoom: false, pdfBusy: false, moreOpen: false
    }
  };

  var els = {};
  var bound = false;
  var adminHide = null;

  // ---------------------------------------------------------------------------
  // 시작 · 로그인
  // ---------------------------------------------------------------------------

  function init() {
    els.adminTop = $('adminTop'); els.loginView = $('loginView'); els.staffView = $('staffView');
    els.tabs = $('tabs'); els.tabContent = $('tabContent'); els.eduSelect = $('eduSelect');
    els.bottomBar = $('adminBottomBar');
    els.moreBackdrop = $('adminMoreBackdrop'); els.moreSheet = $('adminMoreSheet');

    B.bindFontToggle();

    $('loginForm').addEventListener('submit', onLoginSubmit);
    $('refreshBtn').addEventListener('click', function () { refreshAll().then(function () { B.toast('최신 내용으로 새로고침했습니다.'); }); });
    $('logoutBtn').addEventListener('click', doLogout);
    $('pwBtn').addEventListener('click', openChangePassword);
    els.eduSelect.addEventListener('change', function () { switchEdu(els.eduSelect.value); });

    $('reportCloseBtn').addEventListener('click', closeReport);
    $('reportPrintBtn').addEventListener('click', downloadReportPdf);
    $('reportSaveHtmlBtn').addEventListener('click', saveReportHtml);

    els.tabs.addEventListener('click', function (e) {
      var t = e.target.closest('[data-tab]');
      if (!t) return;
      switchTab(t.dataset.tab);
    });
    if (els.bottomBar) {
      els.bottomBar.addEventListener('click', function (e) {
        var m = e.target.closest('[data-more]');
        if (m) { toggleMoreSheet(); return; }
        var t = e.target.closest('[data-tab]');
        if (!t) return;
        switchTab(t.dataset.tab);
      });
    }
    if (els.moreBackdrop) els.moreBackdrop.addEventListener('click', closeMoreSheet);
    if (els.moreSheet) {
      els.moreSheet.addEventListener('click', function (e) {
        if (e.target.closest('[data-more-close]')) { closeMoreSheet(); return; }
        var t = e.target.closest('[data-tab]');
        if (!t) return;
        switchTab(t.dataset.tab);
      });
    }
    els.tabContent.addEventListener('click', onTabClick);
    els.tabContent.addEventListener('input', onTabInput);
    els.tabContent.addEventListener('change', onTabChange);
    document.addEventListener('click', onDocCopyClick);
    var zoomBtn = $('reportZoomBtn');
    if (zoomBtn) zoomBtn.addEventListener('click', toggleReportZoom);
    window.addEventListener('resize', function () { if (!$('reportView').hidden) fitReportSheet(); syncMoreSheetBottom(); });

    /* [v2.6] 관리자 하단 메뉴바는 스크롤해도 자동 숨김 없음 — 항상 고정 표시 (신청 페이지 .cta-bar 만 자동 숨김 유지) */
    adminHide = null;

    A.token = readStoredToken();
    if (A.token) {
      /* 자동 로그인: 토큰이 만료·무효면 조용히 로그인 화면으로 */
      loadAdmin(null, true).then(function () { if (!A.user) showLogin(); });
    } else {
      showLogin();
    }
  }

  /* 환불 계좌 복사 등 — 탭 밖(모달)에서도 동작 */
  function onDocCopyClick(e) {
    var el = e.target.closest('[data-act="copy-refund"]');
    if (!el) return;
    e.preventDefault();
    var digits = B.extractAccountDigits(el.dataset.account || '');
    if (!digits) { B.toast('복사할 계좌번호가 없습니다.', true); return; }
    B.copyWithToast(digits, '계좌번호 복사됨 (숫자만)');
  }
  function copyAccountBtnHtml(account) {
    return '<button type="button" class="btn btn--ghost btn--sm copy-btn" data-act="copy-refund" data-account="' + esc(account || '') + '" aria-label="계좌번호 복사">복사</button>';
  }

  function showLogin() {
    A.user = null;
    els.adminTop.hidden = true; els.staffView.hidden = true; els.loginView.hidden = false;
    document.body.classList.remove('admin-staff-on');
    updateFaviconBadge(0);
    var hint = $('loginHint');
    if (B.serverLabel() === '체험 모드') {
      hint.innerHTML = '체험 안내: <b>admin</b> / <b>temple1234</b> — 실제 사용 전에 비밀번호를 바꿔 주세요. (직원 계정 예시: staff1 / temple1234)';
    } else {
      hint.textContent = '계정은 관리자가 발급합니다. 비밀번호를 잊으셨다면 관리자에게 초기화를 요청해 주세요.';
    }
  }

  function onLoginSubmit(e) {
    e.preventDefault();
    var id = val('loginId').trim(), pw = val('loginPw');
    var alertEl = $('loginAlert');
    alertEl.hidden = true;
    if (!id || !pw) { alertEl.textContent = '아이디와 비밀번호를 모두 입력해 주세요.'; alertEl.hidden = false; return; }
    var btn = $('loginSubmitBtn');
    btn.disabled = true; btn.textContent = '로그인 중...';
    B.callApi('login', { id: id, password: pw }).then(function (res) {
      btn.disabled = false; btn.textContent = '로그인';
      if (!res.ok) { alertEl.textContent = res.message || '로그인하지 못했습니다.'; alertEl.hidden = false; return; }
      A.token = res.token;
      storeSession(A.token, res.user);
      $('loginPw').value = '';
      loadAdmin();
    });
  }

  function doLogout() {
    var t = A.token;
    B.callApi('logout', { token: t }).then(function () {
      A.token = '';
      storeSession('', null);
      resetStateForLogout();
      showLogin();
      B.toast('로그아웃했습니다.');
    });
  }
  function resetStateForLogout() {
    A.user = null; A.educations = []; A.eduId = null; A.edu = null; A.apps = []; A.waits = []; A.cancels = []; A.questions = []; A.accounts = []; A.tab = 'dash';
    A.ui.eduForm = null; A.ui.qDraft = null; A.ui.search = ''; A.ui.statusFilter = 'all'; A.ui.openDate = null;
    els.eduSelect.innerHTML = '';
    els.tabContent.innerHTML = '';
  }

  function handleAuthExpired(silent) {
    A.token = '';
    storeSession('', null);
    resetStateForLogout();
    showLogin();
    if (!silent) B.toast('로그인이 만료되었습니다. 다시 로그인해 주세요.', true);
  }
  function isAuthError(res) {
    return res && (res.code === 'AUTH' || res.code === 'UNAUTHORIZED' || res.code === 'FORBIDDEN');
  }

  // ---------------------------------------------------------------------------
  // 자료 불러오기
  // ---------------------------------------------------------------------------

  function loadAdmin(preferEduId, silent) {
    return B.callApi('getAdminData', { token: A.token }).then(function (res) {
      if (!res.ok) {
        if (isAuthError(res)) { handleAuthExpired(!!silent); return; }
        B.toast(res.message || '관리 자료를 불러오지 못했습니다.', true);
        return;
      }
      A.user = res.user; A.settings = res.settings || {}; A.educations = res.educations || [];
      if (A.token) storeSession(A.token, res.user);
      A.accounts = res.accounts || []; A.mode = res.mode || 'demo'; A.sheetUrl = res.sheetUrl || '';
      if (preferEduId) A.eduId = preferEduId;
      if (!A.eduId || !A.educations.some(function (e) { return e.id === A.eduId; })) {
        A.eduId = A.educations.length ? A.educations[0].id : null;
      }
      els.loginView.hidden = true; els.adminTop.hidden = false; els.staffView.hidden = false;
      document.body.classList.add('admin-staff-on');
      updateChrome();
      return loadEdu();
    });
  }

  function buildSerialMap(apps) {
    var map = {};
    (apps || []).slice().sort(function (a, b) { return String(a.appNo).localeCompare(String(b.appNo)); })
      .forEach(function (a, i) { map[a.appNo] = i + 1; });
    A.serialMap = map;
  }
  function serialOf(a) {
    if (!a) return '';
    return A.serialMap[a.appNo] || Number(B.serialText(a.appNo)) || '';
  }
  function serialOfAppNo(appNo) {
    return A.serialMap[appNo] || B.serialText(appNo);
  }
  function appByKey(k) {
    var n = String(k);
    for (var i = 0; i < A.apps.length; i++) if (String(serialOf(A.apps[i])) === n) return A.apps[i];
    return null;
  }
  function waitSerial(w) { return B.serialText(w && w.waitNo); }
  function waitByKey(k) {
    var n = String(k);
    for (var i = 0; i < A.waits.length; i++) if (String(waitSerial(A.waits[i])) === n) return A.waits[i];
    return null;
  }
  function cancelSerial(c) { return B.serialText(c && c.cancelNo); }
  function cancelByKey(k) {
    var n = String(k);
    for (var i = 0; i < A.cancels.length; i++) if (String(cancelSerial(A.cancels[i])) === n) return A.cancels[i];
    return null;
  }

  function loadEdu() {
    if (!A.eduId) {
      A.edu = null; A.apps = []; A.waits = []; A.cancels = []; A.questions = []; A.serialMap = {};
      A.ui.eduForm = null; A.ui.qDraft = null; A.ui.openDate = null;
      renderTabs(); renderTab();
      return Promise.resolve();
    }
    return B.callApi('getEduData', { token: A.token, eduId: A.eduId }).then(function (res) {
      if (!res.ok) {
        if (isAuthError(res)) { handleAuthExpired(false); return; }
        B.toast(res.message || '교육 자료를 불러오지 못했습니다.', true);
        return;
      }
      A.edu = res.education;
      A.apps = (res.applications || []).map(function (a) { a.status = B.normStatus(a.status); return a; });
      A.waits = res.waitlist || [];
      A.cancels = (res.cancels || []).map(function (c) { c.prevStatus = B.normStatus(c.prevStatus); return c; });
      A.questions = res.questions || [];
      buildSerialMap(A.apps);
      A.ui.eduForm = null; A.ui.eduFormMode = 'edit'; A.ui.qDraft = null; A.ui.openDate = null;
      A.ui.posterMode = A.edu.poster ? (/^data:/.test(A.edu.poster) ? 'upload' : 'url') : 'none';
      updateChrome();
      renderTabs(); renderTab();
    });
  }

  function refreshAll() {
    return loadAdmin(A.eduId);
  }

  function switchEdu(eduId) {
    if (!eduId || eduId === A.eduId) return;
    A.eduId = eduId;
    A.ui.search = ''; A.ui.statusFilter = 'all'; A.ui.openDate = null; A.ui.eduForm = null; A.ui.qDraft = null;
    loadEdu();
  }

  function updateChrome() {
    var org = (A.settings && A.settings.orgName) || '비로자나국제선원';
    $('admOrg').textContent = '비로자나 교육신청앱';
    var subEl = $('admOrgSub'); if (subEl) subEl.textContent = org;
    updateFaviconBadge(pendingRefundCount());
    if (A.user) {
      $('stUserName').textContent = A.user.name + ' (' + A.user.id + ')';
      $('stUserRole').textContent = A.user.role;
    }
    els.eduSelect.innerHTML = A.educations.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (e.id === A.eduId ? ' selected' : '') + '>' + esc(e.title) + ' · ' + esc(B.eduStatusLabel(e.status)) + (e.status === 'open' ? (' (' + e.confirmedCount + '/' + e.capacity + ')') : '') + '</option>';
    }).join('') || '<option value="">등록된 교육 없음</option>';
    if (A.eduId) els.eduSelect.value = A.eduId;
  }

  // ---------------------------------------------------------------------------
  // 탭 (짧은 2글자 메뉴)
  // ---------------------------------------------------------------------------

  function tabsFor() {
    var list = [
      { id: 'dash', label: '현황' },
      { id: 'list', label: '명단' },
      { id: 'bydate', label: '입금' },
      { id: 'wait', label: '대기' },
      { id: 'cancel', label: '취소' },
      { id: 'export', label: '문서' }
    ];
    if (A.user && A.user.role === '관리자') {
      list.push({ id: 'edu', label: '교육' });
      list.push({ id: 'settings', label: '설정' });
    }
    return list;
  }

  function pendingRefundCount() {
    return A.cancels.filter(function (c) { return c.status === '환불대기'; }).length;
  }

  /* [v2.7] 환불 대기 건수 배지 — ① 파비콘 우상단 빨간 원+흰 숫자 합성 ② 탭 제목 '(N) 비로자나교육 관리'
     ③ 홈 화면 설치 앱 배지(navigator.setAppBadge). 아이콘 로드 실패·캔버스 차단 시에도 앱 오류 없이 조용히 원본 유지 */
  var FAVICON_ORIG = 'icons/favicon-64.png?v=20261228e';
  var faviconImg = null, faviconReady = false, faviconBadge = 0;
  function faviconLinks() {
    return Array.prototype.slice.call(document.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]'));
  }
  function rememberFaviconHrefs() {
    faviconLinks().forEach(function (l) {
      if (!l.hasAttribute('data-orig-href')) l.setAttribute('data-orig-href', l.getAttribute('href') || '');
    });
  }
  function paintFaviconLinks(url) {
    faviconLinks().forEach(function (l) { l.setAttribute('href', url); });
  }
  function restoreFaviconLinks() {
    faviconLinks().forEach(function (l) {
      var orig = l.getAttribute('data-orig-href');
      if (orig) l.setAttribute('href', orig);
    });
  }
  function drawFaviconBadge(count) {
    if (!faviconReady) return;
    try {
      var c = document.createElement('canvas'); c.width = 64; c.height = 64;
      var ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, 64, 64);
      ctx.drawImage(faviconImg, 0, 0, 64, 64);
      var label = count > 9 ? '9+' : String(count);
      var r = 17, cx = 64 - r - 1, cy = r + 1;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#D32F2F'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = '#FFFFFF'; ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 ' + (label.length > 1 ? 18 : 25) + 'px Arial, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, cy + 1);
      paintFaviconLinks(c.toDataURL('image/png'));
    } catch (e) { /* 캔버스 미지원 시 원본 아이콘 유지 */ }
  }
  function loadFaviconImage() {
    if (faviconImg) return;
    try {
      faviconImg = new Image();
      faviconImg.onload = function () { faviconReady = true; if (faviconBadge > 0) drawFaviconBadge(faviconBadge); };
      faviconImg.onerror = function () { /* 로드 실패 시 배지 아이콘만 건너뜀 */ };
      faviconImg.src = FAVICON_ORIG;
    } catch (e) { faviconImg = null; }
  }
  function updateFaviconBadge(count) {
    count = Math.max(0, parseInt(count, 10) || 0);
    faviconBadge = count;
    rememberFaviconHrefs();
    if (count > 0) {
      document.title = '(' + count + ') 비로자나교육 관리';
      try {
        if (navigator.setAppBadge) { var p = navigator.setAppBadge(count); if (p && p.catch) p.catch(function () {}); }
      } catch (e1) { /* 무시 */ }
      loadFaviconImage();
      if (faviconReady) drawFaviconBadge(count);
    } else {
      document.title = '비로자나교육 관리';
      try {
        if (navigator.clearAppBadge) { var q = navigator.clearAppBadge(); if (q && q.catch) q.catch(function () {}); }
      } catch (e2) { /* 무시 */ }
      restoreFaviconLinks();
    }
  }

  function renderTabs() {
    var tabs = tabsFor();
    if (!tabs.some(function (t) { return t.id === A.tab; })) A.tab = 'dash';
    var pending = pendingRefundCount();
    updateFaviconBadge(pending);
    els.tabs.innerHTML = tabs.map(function (t) {
      var on = A.tab === t.id;
      var badge = (t.id === 'cancel' && pending > 0) ? '<span class="tab__badge">' + pending + '</span>' : '';
      return '<button type="button" class="tab' + (on ? ' is-active' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-tab="' + t.id + '">' + esc(t.label) + badge + '</button>';
    }).join('');

    // 모바일 하단 고정 바 — 현황·명단·입금·대기 + 더보기(취소·문서·교육·설정 시트)
    var moreIds = ['cancel', 'export', 'edu', 'settings'];
    if (els.bottomBar) {
      var bottomIds = ['dash', 'list', 'bydate', 'wait'];
      var bHtml = bottomIds.map(function (id) {
        var tb = tabs.filter(function (x) { return x.id === id; })[0];
        if (!tb) return '';
        var bon = A.tab === id;
        return '<button type="button" class="admin-bottom-bar__btn' + (bon ? ' is-active' : '') + '" aria-current="' + (bon ? 'page' : 'false') + '" data-tab="' + id + '">' + esc(tb.label) + '</button>';
      }).join('');
      var moreOn = moreIds.indexOf(A.tab) !== -1;
      bHtml += '<button type="button" class="admin-bottom-bar__btn' + (moreOn ? ' is-active' : '') + '" aria-haspopup="dialog" aria-expanded="' + (A.ui.moreOpen ? 'true' : 'false') + '" data-more="1">더보기' +
        (pending > 0 ? '<span class="admin-bottom-bar__badge" aria-label="환불대기 ' + pending + '건">' + pending + '</span>' : '') + '</button>';
      els.bottomBar.innerHTML = bHtml;
    }
    if (els.moreSheet) {
      /* [v2.6] 더보기 — 하단 메뉴바 바로 위에 딱 붙는 같은 디자인의 슬림 1줄 연장 바 (취소·문서·교육·설정 4칸) */
      var mHtml = '<div class="admin-more-sheet__grid">';
      mHtml += moreIds.map(function (id) {
        var mt = tabs.filter(function (x) { return x.id === id; })[0];
        if (!mt) return '';
        var mon = A.tab === id;
        var mb = (id === 'cancel' && pending > 0) ? '<span class="admin-more-sheet__badge" aria-label="환불대기 ' + pending + '건">' + pending + '</span>' : '';
        return '<button type="button" class="admin-more-sheet__btn' + (mon ? ' is-active' : '') + '" aria-current="' + (mon ? 'page' : 'false') + '" data-tab="' + id + '">' + esc(mt.label) + mb + '</button>';
      }).join('');
      els.moreSheet.innerHTML = mHtml + '</div>';
    }
  }

  /* 연장 바를 하단 메뉴바 높이에 딱 붙게 맞춘다 (env(safe-area-inset-bottom) 포함 실측 높이) */
  function syncMoreSheetBottom() {
    if (!els.moreSheet || !els.bottomBar) return;
    var bh = Math.round(els.bottomBar.getBoundingClientRect().height);
    if (bh > 0) els.moreSheet.style.bottom = bh + 'px';
  }
  function setMoreSheet(open) {
    A.ui.moreOpen = !!open;
    if (els.moreBackdrop) els.moreBackdrop.hidden = !open;
    if (els.moreSheet) {
      els.moreSheet.hidden = !open;
      if (open) syncMoreSheetBottom();
    }
    renderTabs();
    if (open) syncMoreSheetBottom();
  }
  function closeMoreSheet() { if (A.ui.moreOpen) setMoreSheet(false); }
  function toggleMoreSheet() { setMoreSheet(!A.ui.moreOpen); }

  /* [v2.5] 하단 바 자동 숨김 가능 여부 — 더보기 시트가 열려 있을 때는 절대 숨기지 않음 */
  function adminBarCanHide() {
    if (!document.body.classList.contains('admin-staff-on')) return false;
    if (A.ui && A.ui.moreOpen) return false;
    if (document.documentElement.getAttribute('data-font') === '150') return false;
    var ae = document.activeElement;
    if (ae && ae.tagName && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return false;
    return true;
  }

  function switchTab(id) {
    A.tab = id;
    A.ui.moreOpen = false;
    if (els.moreBackdrop) els.moreBackdrop.hidden = true;
    if (els.moreSheet) els.moreSheet.hidden = true;
    renderTabs();
    renderTab();
    B.scrollPageTo(0);
    if (adminHide) adminHide.reset();
  }
  function goTab(id) { switchTab(id); }

  function renderTab() {
    var tabs = tabsFor();
    if (!tabs.some(function (t) { return t.id === A.tab; })) A.tab = 'dash';
    var html = '';
    if (!A.edu && A.tab !== 'settings' && A.tab !== 'edu') {
      html = tabHead('교육이 없습니다', '교육 탭에서 새 교육을 만들어 주세요.');
    } else if (A.tab === 'dash') html = renderDash();
    else if (A.tab === 'list') html = renderList();
    else if (A.tab === 'bydate') html = renderByDate();
    else if (A.tab === 'wait') html = renderWait();
    else if (A.tab === 'cancel') html = renderCancel();
    else if (A.tab === 'export') html = renderExport();
    else if (A.tab === 'edu') html = renderEdu();
    else if (A.tab === 'settings') html = renderSettings();
    els.tabContent.innerHTML = html;
  }

  function tabHead(title, desc) {
    return '<div class="tab-head"><div><h2 class="tab-title">' + esc(title) + '</h2>' + (desc ? '<p class="tab-desc">' + desc + '</p>' : '') + '</div></div>';
  }
  /* tabHead 설명은 짧은 1줄만 — 줄바꿈 없는 HTML 조각을 받는다 */

  function telA(phone) {
    var p = String(phone || '').trim();
    if (!p) return '-';
    return '<a class="tel" href="' + B.telUri(p) + '" onclick="event.stopPropagation()">' + esc(p) + '</a>';
  }

  function feeOf(a) { return Number(a && a.fee) || 0; }
  function sumFee(list) { return list.reduce(function (s, a) { return s + feeOf(a); }, 0); }
  function findApp(appNo) { for (var i = 0; i < A.apps.length; i++) if (A.apps[i].appNo === appNo) return A.apps[i]; return null; }
  function findWait(waitNo) { for (var i = 0; i < A.waits.length; i++) if (A.waits[i].waitNo === waitNo) return A.waits[i]; return null; }
  function findCancel(cancelNo) { for (var i = 0; i < A.cancels.length; i++) if (A.cancels[i].cancelNo === cancelNo) return A.cancels[i]; return null; }
  function sortedQuestions() { return A.questions.slice().sort(function (a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0); }); }

  /* 숙식 문항 자동 인식 (q1 또는 라벨에 '숙식' 포함) */
  function lodgingQuestion() {
    var qs = sortedQuestions();
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i];
      if (q.id === 'q1' || String(q.label || '').indexOf('숙식') !== -1) return q;
    }
    return null;
  }
  function hasLodging() { return !!lodgingQuestion(); }
  function otherQuestions() {
    var lq = lodgingQuestion();
    return sortedQuestions().filter(function (q) { return !lq || q.id !== lq.id; });
  }
  function lodgingRaw(obj) {
    var q = lodgingQuestion();
    if (!q) return '';
    var v = ((obj && obj.extra) || {})[q.id];
    return (v === undefined || v === null) ? '' : String(v);
  }
  function lodgingKind(obj) {
    var v = lodgingRaw(obj);
    if (v.indexOf('숙식') !== -1) return 'stay';
    if (v.indexOf('통학') !== -1) return 'commute';
    return v ? 'other' : '';
  }
  function lodgingLabel(obj) {
    var k = lodgingKind(obj);
    return k === 'stay' ? '숙식' : (k === 'commute' ? '통학' : (k === 'other' ? '미정' : '-'));
  }
  function lodgingBadge(obj) {
    var k = lodgingKind(obj);
    if (k === 'stay') return '<span class="badge badge--rose">숙식</span>';
    if (k === 'commute') return '<span class="badge badge--gray">통학</span>';
    if (k === 'other') return '<span class="badge badge--amber">미정</span>';
    return '-';
  }
  function lodgingCounts(list) {
    var stay = 0, commute = 0, other = 0;
    (list || []).forEach(function (a) {
      var k = lodgingKind(a);
      if (k === 'stay') stay += 1; else if (k === 'commute') commute += 1; else other += 1;
    });
    return { stay: stay, commute: commute, other: other, total: (list || []).length };
  }

  function extraCell(a, q) {
    var v = (a.extra || {})[q.id];
    if (q.type === 'checkbox') return v ? '예' : '아니오';
    return v === undefined || v === null ? '' : String(v);
  }
  function kv(label, value, isHtml) {
    var v = (value === null || value === undefined) ? '' : String(value);
    var empty = !v || v === '-';
    return '<div class="kv__row"><dt>' + esc(label) + '</dt><dd' + (empty ? ' class="empty-val"' : '') + '>' + (isHtml ? (v || '-') : (v ? esc(v) : '-')) + '</dd></div>';
  }

  // ---------------------------------------------------------------------------
  // ① 현황
  // ---------------------------------------------------------------------------

  function buckets(list, valueFn, defs) {
    return defs.map(function (d) {
      var n = list.filter(function (a) { var v = Number(valueFn(a)) || 0; return v >= d[1] && v <= d[2]; }).length;
      return { label: d[0], count: n };
    });
  }
  var AGE_BUCKETS = [['30대 이하', 0, 39], ['40대', 40, 49], ['50대', 50, 59], ['60대', 60, 69], ['70대 이상', 70, 999]];
  var ORD_BUCKETS = [['5년 이하', 0, 5], ['6~10년', 6, 10], ['11~20년', 11, 20], ['21~30년', 21, 30], ['31년 이상', 31, 999]];

  function barChartHtml(title, rows) {
    var max = Math.max.apply(null, rows.map(function (r) { return r.count; }).concat([1]));
    var h = '<div class="bar-chart__head">' + esc(title) + '</div><div class="bar-chart">';
    rows.forEach(function (r) {
      var pct = r.count > 0 ? Math.max(4, Math.round(r.count / max * 100)) : 0;
      h += '<div class="bar-row"><span class="bar-row__label">' + esc(r.label) + '</span>' +
        '<div class="bar-row__track"><div class="bar-row__fill" style="width:' + pct + '%"></div></div>' +
        '<span class="bar-row__val">' + r.count + '명</span></div>';
    });
    h += '</div>';
    return h;
  }

  function lodgingCardHtml(confirmedApps, paid) {
    if (!hasLodging()) return '';
    var c = lodgingCounts(confirmedApps);
    var cp = lodgingCounts(paid);
    /* [v2.6] 숙식 · 통학 — 2분할 버튼. 누르면 명단 탭에서 확정 신청 기준 해당 명단만 걸러 보여 준다 */
    var h = '<div class="card lodging-card" id="lodgingCard">' +
      '<div class="lodging-card__head"><span class="lodging-card__title">숙식 현황</span><span class="lodging-card__basis">확정 신청 기준 · 누르면 명단</span></div>' +
      '<div class="lodging-card__nums">' +
        '<button type="button" class="lodging-num" data-act="go-tab-filter" data-tab="list" data-filter="숙식" aria-label="숙식 신청자 명단 보기"><span class="lodging-num__label">숙식</span><span class="lodging-num__val">' + c.stay + '<small>명</small></span></button>' +
        '<button type="button" class="lodging-num" data-act="go-tab-filter" data-tab="list" data-filter="통학" aria-label="당일 통학 신청자 명단 보기"><span class="lodging-num__label">통학</span><span class="lodging-num__val">' + c.commute + '<small>명</small></span></button>' +
        (c.other ? '<button type="button" class="lodging-num" data-act="go-tab-filter" data-tab="list" data-filter="숙식미정" aria-label="숙식 미정 명단 보기"><span class="lodging-num__label">미정</span><span class="lodging-num__val">' + c.other + '<small>명</small></span></button>' : '') +
      '</div>' +
      '<p class="lodging-card__sub">숙식 ' + c.stay + '명 · 통학 ' + c.commute + '명' + (c.other ? ' · 미정 ' + c.other + '명' : '') +
        ' <span class="muted">— 확정 ' + c.total + '명 · 납부 ' + paid.length + '명(숙식 ' + cp.stay + ' · 통학 ' + cp.commute + ')</span></p>' +
    '</div>';
    return h;
  }

  function renderDash() {
    var edu = A.edu;
    var apps = A.apps, cancels = A.cancels, waits = A.waits;
    var paid = apps.filter(function (a) { return a.status === '납부'; });
    var unconfirmed = apps.filter(function (a) { return a.status === '미확인'; });
    var unpaid = apps.filter(function (a) { return a.status === '미납'; });
    var pending = cancels.filter(function (c) { return c.status === '환불대기'; }).length;
    var refunded = cancels.filter(function (c) { return c.status === '환불완료'; }).length;
    var activeWaits = waits.filter(function (w) { return w.status === '대기' || w.status === '연락완료'; }).length;
    var confirmed = paid.length + unconfirmed.length + unpaid.length;
    var cap = Number(edu.capacity) || 0;
    var pct = cap ? Math.min(100, Math.round(confirmed / cap * 100)) : 0;
    var r = B.formatRange(edu);
    var confirmedApps = paid.concat(unconfirmed, unpaid);
    var lc = lodgingCounts(confirmedApps);

    var h = '<div class="tab-head"><div><h2 class="tab-title">' + esc(edu.title) + ' · 현황</h2>' +
      '<p class="tab-desc"><span class="nowrap">' + esc(r.startLine) + '</span> ~ <span class="nowrap">' + esc(r.endLine) + '</span> · 정원 ' + cap + '명</p></div>' + B.eduStatusBadge(edu.status) + '</div>';

    if (pending > 0) {
      h += '<button type="button" class="alert-banner" data-act="go-tab" data-tab="cancel">' +
        '<span>환불 대기 ' + pending + '건</span>' +
        '<span class="alert-banner__go">취소 탭 →</span></button>';
    }

    h += '<div class="card progress-row"><div class="progress-row__top"><span class="progress-row__title">정원 현황</span>' +
      '<span class="progress-row__nums">' + confirmed + ' / ' + cap + '명 · 잔여 ' + Math.max(0, cap - confirmed) + '석</span></div>' +
      '<div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
      '<p class="progress-row__sub">확정 ' + confirmed + '명 (납부 ' + paid.length + ' · 미확인 ' + unconfirmed.length + ' · 미납 ' + unpaid.length + ')' +
      (hasLodging() ? ' · 숙식 ' + lc.stay + ' · 통학 ' + lc.commute : '') +
      ' · 대기 ' + activeWaits + '명 · 환불대기 ' + pending + '건</p></div>';

    h += '<div class="stat-grid stat-grid--5">' +
      '<button type="button" class="stat-card stat-card--green" data-act="go-tab-filter" data-tab="list" data-filter="납부"><span class="stat-card__label">납부</span><span class="stat-card__num">' + paid.length + '건</span><span class="stat-card__sub">' + esc(B.won(sumFee(paid))) + '</span></button>' +
      '<button type="button" class="stat-card stat-card--slate" data-act="go-tab-filter" data-tab="list" data-filter="미확인"><span class="stat-card__label">미확인</span><span class="stat-card__num">' + unconfirmed.length + '건</span><span class="stat-card__sub">입금 확인 전</span></button>' +
      '<button type="button" class="stat-card stat-card--rose" data-act="go-tab-filter" data-tab="list" data-filter="미납"><span class="stat-card__label">미납</span><span class="stat-card__num">' + unpaid.length + '건</span><span class="stat-card__sub">실제 미입금</span></button>' +
      '<button type="button" class="stat-card stat-card--amber" data-act="go-tab" data-tab="wait"><span class="stat-card__label">대기</span><span class="stat-card__num">' + activeWaits + '명</span><span class="stat-card__sub">참여 대기</span></button>' +
      '<button type="button" class="stat-card stat-card--gray" data-act="go-tab" data-tab="cancel"><span class="stat-card__label">취소·환불</span><span class="stat-card__num">' + (pending + refunded) + '건</span><span class="stat-card__sub">대기 ' + pending + ' · 완료 ' + refunded + '</span></button>' +
      '</div>';

    h += lodgingCardHtml(confirmedApps, paid);

    // 최근 신청 5건
    var recent = apps.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }).slice(0, 5);
    h += '<div class="dash-grid">';
    h += '<div class="card dash-card"><div class="dash-card__title"><span>최근 신청 5건</span><button type="button" class="btn btn--ghost btn--sm" data-act="go-tab" data-tab="list">명단</button></div>';
    if (!recent.length) h += '<div class="notice">아직 신청이 없습니다.</div>';
    recent.forEach(function (a) {
      h += '<div class="recent-item"><div class="recent-item__main"><span class="recent-item__name">' + esc(a.dharmaName) + '</span>' +
        '<span class="recent-item__meta">' + esc(a.temple) + (hasLodging() ? ' · ' + esc(lodgingLabel(a)) : '') + ' · 번호 ' + esc(serialOf(a)) + '</span></div>' +
        '<div class="recent-item__side">' + telA(a.phone) + B.appBadge(a.status) + '</div></div>';
    });
    h += '</div>';

    h += '<div class="card dash-card"><div class="dash-card__title"><span>세납·법납 분포 <span class="muted" style="font-weight:600;font-size:0.9rem">(확정 신청 ' + confirmedApps.length + '명)</span></span></div>' +
      barChartHtml('세납 (연세)', buckets(confirmedApps, function (a) { return a.birthYear; }, AGE_BUCKETS)) +
      barChartHtml('법납 (수계 햇수)', buckets(confirmedApps, function (a) { return a.ordYear; }, ORD_BUCKETS)) +
      '</div>';
    h += '</div>';
    return h;
  }

  // ---------------------------------------------------------------------------
  // ② 명단
  // ---------------------------------------------------------------------------

  function filteredApps() {
    var q = A.ui.search.trim().toLowerCase();
    var qd = B.onlyDigits(q);
    return A.apps.filter(function (a) {
      if (A.ui.statusFilter !== 'all') {
        if (A.ui.statusFilter === '취소') {
          if (a.status !== '취소요청' && a.status !== '환불완료') return false;
        } else if (A.ui.statusFilter === '숙식' || A.ui.statusFilter === '통학' || A.ui.statusFilter === '숙식미정') {
          /* 숙식 · 통학 필터는 확정 신청(미확인·납부·미납) 기준 */
          if (!(a.status === '미확인' || a.status === '납부' || a.status === '미납')) return false;
          var kind = lodgingKind(a);
          var want = A.ui.statusFilter === '숙식' ? 'stay' : (A.ui.statusFilter === '통학' ? 'commute' : 'other');
          if (kind !== want) return false;
        } else if (a.status !== A.ui.statusFilter) return false;
      }
      if (!q) return true;
      var ex = B.extInfo(a);
      var hay = [a.dharmaName, ex.secularName, a.temple, a.phone, a.depositor].join(' ').toLowerCase();
      if (hay.indexOf(q) !== -1) return true;
      if (qd.length >= 3 && B.onlyDigits(a.phone).indexOf(qd) !== -1) return true;
      return false;
    });
  }

  function sortApps(list) {
    var k = A.ui.sortKey, dir = A.ui.sortDir === 'asc' ? 1 : -1;
    function v(a) {
      if (k === 'serial') return Number(serialOf(a)) || 0;
      if (k === 'fee') return Number(a.fee) || 0;
      if (k === 'lodging') return lodgingLabel(a);
      if (k === 'status') return String(a.status || '');
      var x = a[k];
      return String(x === undefined || x === null ? '' : x);
    }
    return list.slice().sort(function (x, y) {
      var a = v(x), b = v(y);
      if (typeof a === 'number') return ((a - b) * dir) || ((Number(serialOf(x)) || 0) - (Number(serialOf(y)) || 0));
      return (a.localeCompare(b, 'ko') * dir) || String(x.appNo).localeCompare(String(y.appNo));
    });
  }

  /* 입금 상태 버튼 — 지금 상태 버튼은 숨긴다 (v2.5)
     · 납부(확정): 버튼 없음 → [상세]만 (되돌리기는 상세 모달 안에서만)
     · 미확인: [입금확인] [미납]
     · 미납:   [입금확인] [미확인]
     · 그 밖(취소요청·환불완료 등): 버튼 없음 */
  function toggleBtnHtml(a) {
    var st = B.normStatus(a.status);
    var defs;
    if (st === '미확인') defs = [['납부', '입금확인', 'tog--green'], ['미납', '미납', 'tog--rose']];
    else if (st === '미납') defs = [['납부', '입금확인', 'tog--green'], ['미확인', '미확인', 'tog--gray']];
    else return '';
    return '<span class="tog-group" role="group" aria-label="입금 상태">' + defs.map(function (d) {
      return '<button type="button" class="tog ' + d[2] + '" data-act="set-pay" data-no="' + esc(serialOf(a)) + '" data-status="' + d[0] + '">' + d[1] + '</button>';
    }).join('') + '</span>';
  }

  function appsTableHtml(list, withSort) {
    var cols = [['serial', '번호', 'num'], ['dharmaName', '법명'], ['temple', '소속']];
    if (hasLodging()) cols.push(['lodging', '숙식']);
    cols.push([null, '연락처'], ['depositDate', '입금일'], ['depositor', '입금자'], ['fee', '금액', 'num'], ['status', '상태'], [null, '처리']);
    var head = '<thead><tr>' + cols.map(function (c) {
      if (!c[0] || !withSort) return '<th' + (c[2] ? ' class="' + c[2] + '"' : '') + '>' + c[1] + '</th>';
      var mark = A.ui.sortKey === c[0] ? '<span class="sort-mark">' + (A.ui.sortDir === 'asc' ? '↑' : '↓') + '</span>' : '';
      return '<th class="th-sort' + (c[2] ? ' ' + c[2] : '') + '" data-act="sort" data-sort="' + c[0] + '">' + c[1] + mark + '</th>';
    }).join('') + '</tr></thead>';
    var body = '<tbody>' + list.map(function (a) {
      return '<tr>' +
        '<td class="cell-strong num">' + esc(serialOf(a)) + '</td>' +
        '<td class="cell-strong">' + esc(a.dharmaName) + '</td>' +
        '<td>' + esc(a.temple) + '</td>' +
        (hasLodging() ? '<td class="nowrap">' + lodgingBadge(a) + '</td>' : '') +
        '<td>' + telA(a.phone) + '</td>' +
        '<td class="nowrap">' + esc(a.depositDate || '-') + '</td>' +
        '<td>' + esc(a.depositor || '-') + '</td>' +
        '<td class="num">' + esc(B.won(a.fee)) + '</td>' +
        '<td>' + B.appBadge(a.status) + '</td>' +
        '<td><div class="cell-actions">' + toggleBtnHtml(a) + '<button type="button" class="btn btn--ghost btn--sm" data-act="open-detail" data-no="' + esc(serialOf(a)) + '">상세</button></div></td>' +
      '</tr>';
    }).join('') + '</tbody>';
    return '<table class="tbl">' + head + body + '</table>';
  }

  function appCardHtml(a) {
    return '<div class="data-card">' +
      '<div class="data-card__top"><span class="data-card__name">' + esc(a.dharmaName) + '</span>' + B.appBadge(a.status) + '</div>' +
      '<div class="data-card__row"><b>번호</b><span>' + esc(serialOf(a)) + '</span></div>' +
      '<div class="data-card__row"><b>소속</b><span>' + esc(a.temple) + '</span></div>' +
      (hasLodging() ? '<div class="data-card__row"><b>숙식</b><span>' + lodgingBadge(a) + '</span></div>' : '') +
      '<div class="data-card__row"><b>휴대전화</b><span>' + telA(a.phone) + '</span></div>' +
      '<div class="data-card__row"><b>입금일 · 입금자</b><span>' + esc(a.depositDate || '-') + ' · ' + esc(a.depositor || '-') + '</span></div>' +
      '<div class="data-card__row"><b>금액</b><span>' + esc(B.won(a.fee)) + '</span></div>' +
      '<div class="data-card__actions">' + toggleBtnHtml(a) + '<button type="button" class="btn btn--ghost btn--sm" data-act="open-detail" data-no="' + esc(serialOf(a)) + '">상세</button></div>' +
    '</div>';
  }

  function appsResultsHtml(list) {
    if (!list.length) return '<div class="notice">조건에 맞는 신청이 없습니다.</div>';
    return '<div class="only-desktop"><div class="table-wrap">' + appsTableHtml(list, true) + '</div></div>' +
      '<div class="only-mobile"><div class="data-cards">' + list.map(appCardHtml).join('') + '</div></div>';
  }

  function renderList() {
    var counts = { all: A.apps.length, '미확인': 0, '납부': 0, '미납': 0, '취소': 0, '숙식': 0, '통학': 0, '숙식미정': 0 };
    A.apps.forEach(function (a) {
      var st = B.normStatus(a.status);
      if (counts[st] !== undefined) counts[st] += 1;
      if (st === '취소요청' || st === '환불완료') counts['취소'] += 1;
      if (st === '미확인' || st === '납부' || st === '미납') {
        var k = lodgingKind(a);
        if (k === 'stay') counts['숙식'] += 1;
        else if (k === 'commute') counts['통학'] += 1;
        else if (k === 'other') counts['숙식미정'] += 1;
      }
    });
    var filters = [['all', '전체'], ['미확인', '미확인'], ['납부', '납부'], ['미납', '미납'], ['취소', '취소']];
    if (hasLodging()) {
      filters.push(['숙식', '숙식'], ['통학', '통학']);
      if (counts['숙식미정'] > 0) filters.push(['숙식미정', '미정']);
    }
    var list = sortApps(filteredApps());
    var h = tabHead('신청명단');
    h += '<div class="toolbar">' +
      '<input class="input search-input" id="admSearch" type="search" placeholder="법명·소속·전화 검색" value="' + esc(A.ui.search) + '" aria-label="신청명단 검색">' +
      '<div class="chips" role="group" aria-label="상태 고르기">' + filters.map(function (f) {
        var on = A.ui.statusFilter === f[0];
        return '<button type="button" class="chip' + (on ? ' is-active' : '') + '" data-act="filter" data-filter="' + f[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + f[1] + ' ' + counts[f[0]] + '</button>';
      }).join('') + '</div></div>';
    var filterName = { '숙식': '숙식', '통학': '통학', '숙식미정': '숙식 미정' }[A.ui.statusFilter] || '';
    h += '<p class="result-count" id="listCountText" style="margin-bottom:10px">' + (filterName ? '<b>' + esc(filterName) + ' 명단</b> · ' : '') + '신청 ' + list.length + '건</p>';
    h += '<div id="listResults">' + appsResultsHtml(list) + '</div>';
    return h;
  }

  function refreshListResults() {
    var list = sortApps(filteredApps());
    var filterName = { '숙식': '숙식', '통학': '통학', '숙식미정': '숙식 미정' }[A.ui.statusFilter] || '';
    var c = $('listCountText'); if (c) c.innerHTML = (filterName ? '<b>' + esc(filterName) + ' 명단</b> · ' : '') + '신청 ' + list.length + '건';
    var box = $('listResults'); if (box) box.innerHTML = appsResultsHtml(list);
  }

  /* 수행이력서(1안) 확장 항목으로 받은 값들의 상세 표시용 목록 (없는 항목은 숨김) */
  function extDetailKvHtml(obj) {
    var ex = B.extInfo(obj);
    var h = '';
    if (ex.secularName) h += kv('성명(속명)', ex.secularName);
    if (ex.dharmaRank) h += kv('법계', ex.dharmaRank);
    if (ex.angoCount !== '') h += kv('안거', ex.angoCount + '회');
    return h;
  }
  function extHistKvHtml(obj) {
    var ex = B.extInfo(obj);
    var h = '';
    var outLines = B.eduLines(ex.eduOutside);
    var inLines = B.eduLines(ex.eduInside, 'inside');
    var medLines = B.medLines(ex.meditationList);
    if (outLines.length) h += kv('학력 · 외전', outLines.join('\n'));
    if (inLines.length) h += kv('학력 · 내전', inLines.join('\n'));
    if (!inLines.length && obj.jeonHistory) h += kv('내전 이력', B.stripHistPeriod(obj.jeonHistory));
    if (medLines.length) h += kv('명상·참선수행', medLines.join('\n'));
    if (!medLines.length && obj.practiceHistory) h += kv('선방·수행이력', B.stripHistPeriod(obj.practiceHistory));
    return h;
  }

  function openDetail(appNoOrObj) {
    var a = (typeof appNoOrObj === 'string') ? findApp(appNoOrObj) : appNoOrObj;
    if (!a) return;
    var qs = otherQuestions();
    var extraHtml = qs.map(function (q) { return kv(q.label + (q.required ? ' (필수)' : ''), extraCell(a, q)); }).join('');
    var body = '';
    body += '<div class="modal-section-title">신청 정보</div><dl class="kv">';
    body += kv('번호', serialOf(a) + '번');
    body += kv('상태', B.appBadge(a.status, true), true);
    body += kv('법명', a.dharmaName);
    body += extDetailKvHtml(a);
    body += kv('소속', a.temple);
    if (hasLodging()) body += kv('숙식', lodgingBadge(a), true);
    body += kv('세납 / 법납', a.birthYear + ' / ' + a.ordYear);
    body += kv('휴대전화', telA(a.phone), true);
    body += kv('금액', B.feeText(a.fee) + ' (' + B.won(a.fee) + ')');
    body += kv('입금일자', a.depositDate || '');
    body += kv('입금자명', a.depositor || '');
    body += kv('접수일시', a.createdAt);
    if (a.checkedAt) body += kv('입금확인 처리', (a.checkedBy || '') + ' · ' + a.checkedAt);
    if (a.cancelledAt) body += kv('취소요청일시', a.cancelledAt);
    if (a.refundedAt) body += kv('환불완료일시', a.refundedAt);
    var cancelRec = A.cancels.filter(function (c) { return c.appNo === a.appNo; })[0] || null;
    if (cancelRec && cancelRec.refundAccount) body += kv('환불 계좌', '<span>' + esc(cancelRec.refundAccount) + '</span> ' + copyAccountBtnHtml(cancelRec.refundAccount), true);
    body += '</dl>';
    body += '<div class="modal-section-title">수행 이력 · 신청 내용</div><dl class="kv">';
    body += extHistKvHtml(a);
    body += kv('목표점', a.reason || '');
    body += kv('강사님께 질문', a.question || '');
    body += extraHtml;
    body += '</dl>';
    body += '<div class="modal-section-title">관리자 메모</div>' +
      '<div class="field" style="margin-top:6px"><label for="detailMemo">메모</label><textarea class="textarea" id="detailMemo" maxlength="1000" placeholder="예: 12/26 오전 통화"></textarea></div>';
    var memoBox = $('detailMemo');
    void memoBox;

    var stNow = B.normStatus(a.status);
    var canState = stNow === '미확인' || stNow === '납부' || stNow === '미납';
    var canCancel = canState;

    B.openModal({
      title: a.dharmaName + ' · ' + serialOf(a) + '번',
      wide: true,
      body: body,
      onOpen: function (root) {
        var ta = root.querySelector('#detailMemo');
        if (ta) ta.value = a.memo || '';
        var saveBtn = root.querySelector('#detailMemoSave');
        if (saveBtn) saveBtn.addEventListener('click', function () { saveMemo(a.appNo, val('detailMemo')); });
      },
      actions: [
        { label: '닫기', cls: 'btn--ghost', onClick: B.closeModal },
        { label: '메모 저장', cls: 'btn--soft', id: 'detailMemoSave' },
        { label: '취소', cls: 'btn--gray', disabled: !canCancel, onClick: function () { B.closeModal(); manualCancel(a.appNo); } },
        { label: '입금확인', cls: 'btn--green' + (canState && stNow === '납부' ? ' is-done' : ''), disabled: !canState || stNow === '납부', onClick: function () { B.closeModal(); setPaymentStatus(a.appNo, '납부'); } },
        { label: '미납', cls: 'btn--rose-soft' + (canState && stNow === '미납' ? ' is-done' : ''), disabled: !canState || stNow === '미납', onClick: function () { B.closeModal(); setPaymentStatus(a.appNo, '미납'); } },
        { label: '미확인', cls: 'btn--gray' + (canState && stNow === '미확인' ? ' is-done' : ''), disabled: !canState || stNow === '미확인', onClick: function () { B.closeModal(); setPaymentStatus(a.appNo, '미확인'); } }
      ]
    });
  }

  function saveMemo(appNo, memo) {
    B.callApi('saveMemo', { token: A.token, eduId: A.eduId, appNo: appNo, memo: memo }).then(function (res) {
      if (!res.ok) { B.toast(res.message || '메모를 저장하지 못했습니다.', true); return; }
      B.toast('메모를 저장했습니다.');
      var a = findApp(appNo); if (a) a.memo = memo;
    });
  }

  function setPaymentStatus(appNo, status) {
    var a = findApp(appNo);
    if (!a) return;
    status = B.normStatus(status);
    if (B.normStatus(a.status) === status) return;
    B.callApi('togglePayment', { token: A.token, eduId: A.eduId, appNo: appNo, status: status }).then(function (res) {
      if (!res.ok) { B.toast(res.message || '상태를 바꾸지 못했습니다.', true); refreshAll(); return; }
      var msg = status === '납부' ? '납부(입금확인)로 바꿨습니다.' : (status === '미납' ? '미납으로 표시했습니다.' : '미확인으로 되돌렸습니다.');
      B.toast(a.dharmaName + ' · ' + msg);
      refreshAll();
    });
  }

  function manualCancel(appNo) {
    var a = findApp(appNo);
    if (!a) return;
    B.confirmModal({
      title: '취소',
      body: '<p><b>' + esc(a.dharmaName) + '</b> (' + esc(serialOf(a)) + '번, ' + esc(a.status) + ') 신청을 취소 처리하시겠습니까?</p><p>상태가 <b>취소요청(환불대기)</b>로 바뀝니다.</p>',
      okLabel: '취소', okCls: 'btn--rose-soft', cancelLabel: '닫기'
    }).then(function (ok) {
      if (!ok) return;
      B.callApi('adminCancel', { token: A.token, eduId: A.eduId, appNo: appNo, reason: '관리자 수동 취소' }).then(function (res) {
        if (!res.ok) { B.toast(res.message || '취소 처리하지 못했습니다.', true); return; }
        B.toast('취소요청(환불대기)으로 처리했습니다.');
        refreshAll();
      });
    });
  }

  // ---------------------------------------------------------------------------
  // ③ 입금 (날짜별)
  // ---------------------------------------------------------------------------

  function byDateGroups() {
    var map = {};
    A.apps.forEach(function (a) {
      var d = a.depositDate || '미정';
      if (!map[d]) map[d] = [];
      map[d].push(a);
    });
    return Object.keys(map).sort(function (x, y) {
      if (x === '미정') return 1;
      if (y === '미정') return -1;
      return y.localeCompare(x);
    }).map(function (d) {
      var list = map[d];
      var paid = list.filter(function (a) { return a.status === '납부'; });
      var notPaid = list.filter(function (a) { return a.status === '미확인' || a.status === '미납'; });
      var other = list.filter(function (a) { return a.status !== '납부' && a.status !== '미확인' && a.status !== '미납'; });
      return { date: d, list: list, count: paid.length + notPaid.length, paidCount: paid.length, paidSum: sumFee(paid), unpaidCount: notPaid.length, unpaidSum: sumFee(notPaid), otherCount: other.length };
    });
  }

  function renderByDate() {
    var groups = byDateGroups();
    var h = tabHead('날짜별 입금');
    if (!groups.length) return h + '<div class="notice">아직 신청이 없습니다.</div>';
    var tPaid = 0, tUnpaid = 0, tCount = 0;
    groups.forEach(function (g) { tPaid += g.paidSum; tUnpaid += g.unpaidSum; tCount += g.count; });

    h += '<div class="only-desktop"><div class="table-wrap"><table class="tbl"><thead><tr><th>입금일</th><th class="num">건수</th><th class="num">납부</th><th class="num">미확인·미납</th><th class="num">합계</th></tr></thead><tbody>';
    groups.forEach(function (g) {
      var open = A.ui.openDate === g.date;
      h += '<tr class="day-agg__row" data-act="toggle-date" data-date="' + esc(g.date) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<td class="cell-strong">' + esc(g.date === '미정' ? '입금일 미정' : g.date) + ' <span class="cell-sub" style="display:inline;margin-left:6px">' + (open ? '접기' : '펼치기') + '</span></td>' +
        '<td class="num">' + g.count + '건' + (g.otherCount ? ' <span class="cell-sub" style="display:inline">(제외 ' + g.otherCount + ')</span>' : '') + '</td>' +
        '<td class="num">' + g.paidCount + '건 · ' + esc(B.won(g.paidSum)) + '</td>' +
        '<td class="num">' + g.unpaidCount + '건 · ' + esc(B.won(g.unpaidSum)) + '</td>' +
        '<td class="num cell-strong">' + esc(B.won(g.paidSum + g.unpaidSum)) + '</td></tr>';
      if (open) {
        h += '<tr class="day-agg__detail"><td colspan="5"><div class="day-agg__detail-inner"><div class="table-wrap">' + appsTableHtml(sortApps(g.list), true) + '</div></div></td></tr>';
      }
    });
    h += '<tr><td class="cell-strong">전체 합계</td><td class="num cell-strong">' + tCount + '건</td><td class="num cell-strong">' + esc(B.won(tPaid)) + '</td><td class="num cell-strong">' + esc(B.won(tUnpaid)) + '</td><td class="num cell-strong">' + esc(B.won(tPaid + tUnpaid)) + '</td></tr>';
    h += '</tbody></table></div></div>';

    h += '<div class="only-mobile"><div class="data-cards">';
    groups.forEach(function (g) {
      var open = A.ui.openDate === g.date;
      h += '<div class="data-card"><div class="data-card__top"><span class="data-card__name">' + esc(g.date === '미정' ? '입금일 미정' : g.date) + '</span><span class="badge badge--gray">' + g.count + '건</span></div>' +
        '<div class="data-card__row"><b>납부</b><span>' + g.paidCount + '건 · ' + esc(B.won(g.paidSum)) + '</span></div>' +
        '<div class="data-card__row"><b>미확인·미납</b><span>' + g.unpaidCount + '건 · ' + esc(B.won(g.unpaidSum)) + '</span></div>' +
        '<div class="data-card__row"><b>합계</b><span>' + esc(B.won(g.paidSum + g.unpaidSum)) + '</span></div>' +
        '<div class="data-card__actions"><button type="button" class="btn btn--ghost btn--sm" data-act="toggle-date" data-date="' + esc(g.date) + '">' + (open ? '접기' : '펼치기') + '</button></div>' +
        (open ? '<div class="data-cards" style="margin-top:10px">' + g.list.map(appCardHtml).join('') + '</div>' : '') +
      '</div>';
    });
    h += '</div></div>';
    return h;
  }

  // ---------------------------------------------------------------------------
  // ④ 대기
  // ---------------------------------------------------------------------------

  function extraKvHtml(obj) {
    var qs = otherQuestions();
    if (!qs.length) return '';
    return qs.map(function (q) { return kv(q.label, q.type === 'checkbox' ? ((obj || {})[q.id] ? '예' : '아니오') : ((obj || {})[q.id] || '')); }).join('');
  }

  function renderWait() {
    var active = A.waits.filter(function (w) { return w.status === '대기' || w.status === '연락완료'; })
      .sort(function (a, b) { return (Number(a.waitOrder) || 0) - (Number(b.waitOrder) || 0); });
    var inactive = A.waits.filter(function (w) { return !(w.status === '대기' || w.status === '연락완료'); })
      .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });

    var h = tabHead('대기자', '참여를 누르면 참가자(미확인 신청)로 올라가고, 대기 순번은 자동으로 다시 매겨집니다.');
    if (!active.length) h += '<div class="notice">지금 대기 중인 신청이 없습니다.</div>';
    h += '<div class="wait-list">';
    active.forEach(function (w) {
      var contacted = w.status === '연락완료';
      var wk = waitSerial(w);
      h += '<div class="wait-card">' +
        '<div class="wait-card__top"><span class="wait-order">대기 ' + (w.waitOrder || '-') + '번</span>' +
        '<span class="wait-card__name">' + esc(w.dharmaName) + '</span>' +
        (contacted ? '<span class="badge badge--green">연락완료</span>' : '<span class="badge badge--amber">대기</span>') +
        '</div>' +
        '<div class="wait-card__meta">' +
          '<span><b>소속</b>' + esc(w.temple) + '</span>' +
          (hasLodging() ? '<span><b>숙식</b>' + lodgingBadge(w) + '</span>' : '') +
          '<span><b>휴대전화</b>' + telA(w.phone) + '</span>' +
          '<span><b>세납/법납</b>' + esc(w.birthYear) + ' / ' + esc(w.ordYear) + '</span>' +
          '<span><b>신청일시</b>' + esc(w.createdAt) + '</span>' +
        '</div>' +
        '<details class="wait-details"><summary>목표점 · 질문 · 수행 이력 보기</summary><dl class="kv">' +
          extDetailKvHtml(w) + extHistKvHtml(w) +
          kv('목표점', w.reason || '') + kv('강사님께 질문', w.question || '') + extraKvHtml(w.extra) +
        '</dl></details>' +
        '<div class="wait-actions">' +
          '<button type="button" class="btn btn--green wait-act" data-act="promote-wait" data-no="' + esc(wk) + '">참여</button>' +
          '<button type="button" class="btn wait-act wait-act--contact' + (contacted ? ' is-done' : '') + '" data-act="wait-contact-toggle" data-no="' + esc(wk) + '" aria-pressed="' + (contacted ? 'true' : 'false') + '" aria-label="' + (contacted ? '연락 완료 (다시 누르면 연락 전으로)' : '연락 (누르면 완료로)') + '">' + (contacted ? '완료' : '연락') + '</button>' +
          '<button type="button" class="btn btn--gray wait-act" data-act="remove-wait" data-no="' + esc(wk) + '">취소</button>' +
        '</div>' +
        '<div class="memo-row"><input class="input" data-memo-for="' + esc(wk) + '" maxlength="500" placeholder="연락 메모" value="' + esc(w.memo || '') + '" aria-label="대기자 연락 메모"><button type="button" class="btn btn--ghost btn--sm" data-act="save-wait-memo" data-no="' + esc(wk) + '">메모 저장</button></div>' +
      '</div>';
    });
    h += '</div>';

    if (inactive.length) {
      h += '<div class="card panel" style="margin-top:20px"><div class="panel__title">참여·취소된 대기자 ' + inactive.length + '명</div>';
      inactive.forEach(function (w) {
        var badge = w.status === '승격'
          ? '<span class="badge badge--green">참여' + (w.promotedAppNo ? ' · 번호 ' + esc(serialOfAppNo(w.promotedAppNo)) : '') + '</span>'
          : '<span class="badge badge--gray">취소됨</span>';
        h += '<div class="acc-row"><div class="acc-row__main"><span class="acc-row__id">' + esc(w.dharmaName) + '</span><span class="acc-row__name">' + esc(w.temple) + ' · 번호 ' + esc(waitSerial(w)) + '</span>' + badge + '</div>' +
          '<div class="acc-row__actions">' + telA(w.phone) + '</div></div>';
      });
      h += '</div>';
    }
    return h;
  }

  function promoteWait(waitNo) {
    var w = findWait(waitNo);
    if (!w) return;
    B.confirmModal({
      title: '참여',
      body: '<p><b>' + esc(w.dharmaName) + '</b> 스님 (대기 ' + (w.waitOrder || '-') + '번)을 참가자로 올리시겠습니까?</p><p>상태는 <b>미확인</b>이 되고 순번은 자동으로 다시 매겨집니다.</p>',
      okLabel: '참여', okCls: 'btn--green', cancelLabel: '닫기'
    }).then(function (ok) {
      if (!ok) return;
      B.callApi('promoteWaitlist', { token: A.token, eduId: A.eduId, waitNo: waitNo }).then(function (res) {
        if (!res.ok) { B.toast(res.message || '참여 처리하지 못했습니다.', true); return; }
        B.toast(w.dharmaName + ' 스님을 참가자로 올렸습니다. (번호 ' + B.serialText(res.application.appNo) + ')');
        refreshAll();
      });
    });
  }

  function setWaitContact(waitNo, contacted) {
    var w = findWait(waitNo);
    if (!w) return;
    B.callApi('setWaitStatus', { token: A.token, eduId: A.eduId, waitNo: waitNo, contacted: contacted }).then(function (res) {
      if (!res.ok) { B.toast(res.message || '변경하지 못했습니다.', true); return; }
      B.toast(contacted ? w.dharmaName + ' 님을 연락 완료로 표시했습니다.' : '연락 전으로 되돌렸습니다.');
      refreshAll();
    });
  }

  function saveWaitMemo(waitNo, key) {
    var w = findWait(waitNo);
    if (!w) return;
    var input = document.querySelector('[data-memo-for="' + key + '"]');
    var memo = input ? input.value : '';
    B.callApi('setWaitStatus', { token: A.token, eduId: A.eduId, waitNo: waitNo, contacted: w.status === '연락완료', memo: memo }).then(function (res) {
      if (!res.ok) { B.toast(res.message || '메모를 저장하지 못했습니다.', true); return; }
      B.toast('연락 메모를 저장했습니다.');
      refreshAll();
    });
  }

  function removeWait(waitNo) {
    var w = findWait(waitNo);
    if (!w) return;
    B.confirmModal({
      title: '취소',
      body: '<p><b>' + esc(w.dharmaName) + '</b> 스님 (대기 ' + (w.waitOrder || '-') + '번)의 대기 신청을 취소할까요?</p>',
      okLabel: '취소', okCls: 'btn--rose-soft', cancelLabel: '닫기'
    }).then(function (ok) {
      if (!ok) return;
      B.callApi('removeWait', { token: A.token, eduId: A.eduId, waitNo: waitNo, reason: '관리자 취소' }).then(function (res) {
        if (!res.ok) { B.toast(res.message || '취소하지 못했습니다.', true); return; }
        B.toast('대기 신청을 취소했습니다.');
        refreshAll();
      });
    });
  }

  // ---------------------------------------------------------------------------
  // ⑤ 취소·환불
  // ---------------------------------------------------------------------------

  function cancelCardHtml(c, isPending) {
    var app = findApp(c.appNo);
    var fee = app ? feeOf(app) : (Number(A.edu && A.edu.fee) || 0);
    var h = '<div class="cancel-card' + (isPending ? ' cancel-card--pending' : '') + '">';
    h += '<div class="cancel-card__top"><div><span class="cancel-card__name">' + esc(c.dharmaName) + '</span> <span class="muted" style="font-size:0.9rem">번호 ' + esc(cancelSerial(c)) + '</span></div>' +
      (isPending ? '<span class="badge badge--rose">취소요청 · 환불대기</span>' : '<span class="badge badge--gray">환불완료</span>') + '</div>';
    h += '<div class="cancel-grid">';
    h += kv('신청 번호', serialOfAppNo(c.appNo) + '번');
    if (hasLodging() && app) h += kv('숙식', lodgingBadge(app), true);
    h += kv('휴대전화', telA(c.phone), true);
    h += kv('입금일자', c.depositDate || '-');
    h += kv('입금자명', c.depositor || '-');
    h += kv('원래 입금상태', c.prevStatus || '-');
    h += kv('금액', B.won(fee));
    h += kv('취소 사유', c.reason || '-');
    h += kv('요청일시', c.requestedAt || '-');
    h += kv('환불 은행', c.refundBank || '-');
    h += kv('환불 계좌', c.refundAccount ? ('<span>' + esc(c.refundAccount) + '</span> ' + copyAccountBtnHtml(c.refundAccount)) : '-', true);
    h += kv('예금주', c.refundHolder || '-');
    if (!isPending) {
      h += kv('환불 완료일시', c.refundedAt || '-');
      h += kv('처리자', c.refundedBy || '-');
    }
    h += '</div>';
    if (isPending) {
      h += '<div class="cancel-actions"><button type="button" class="btn btn--green" data-act="refund-done" data-no="' + esc(cancelSerial(c)) + '">환불완료</button></div>';
    }
    h += '</div>';
    return h;
  }

  function renderCancel() {
    var pending = A.cancels.filter(function (c) { return c.status === '환불대기'; }).sort(function (a, b) { return String(b.requestedAt).localeCompare(String(a.requestedAt)); });
    var done = A.cancels.filter(function (c) { return c.status !== '환불대기'; }).sort(function (a, b) { return String(b.refundedAt || b.requestedAt).localeCompare(String(a.refundedAt || a.requestedAt)); });
    var h = tabHead('취소·환불', '환불완료를 누르면 정산 합계에서 빠집니다.');
    h += '<div class="card panel"><div class="panel__title">환불대기 ' + pending.length + '건</div>';
    if (!pending.length) h += '<div class="notice">환불을 기다리는 요청이 없습니다.</div>';
    else { h += '<div class="data-cards">' + pending.map(function (c) { return cancelCardHtml(c, true); }).join('') + '</div>'; }
    h += '</div>';
    h += '<div class="card panel"><div class="panel__title">환불완료 ' + done.length + '건</div>';
    if (!done.length) h += '<div class="notice">아직 환불 완료된 건이 없습니다.</div>';
    else { h += '<div class="data-cards">' + done.map(function (c) { return cancelCardHtml(c, false); }).join('') + '</div>'; }
    h += '</div>';
    return h;
  }

  function confirmRefund(cancelNo) {
    var c = findCancel(cancelNo);
    if (!c) return;
    var app = findApp(c.appNo);
    var fee = app ? feeOf(app) : 0;
    B.confirmModal({
      title: '환불 완료 (1/2)',
      body: '<p><b>' + esc(c.dharmaName) + '</b> 스님의 환불을 완료 처리하시겠습니까?</p><dl class="kv">' +
        kv('신청 번호', serialOfAppNo(c.appNo) + '번') + kv('원래 입금상태', c.prevStatus) + kv('금액', B.won(fee)) +
        kv('환불 은행', c.refundBank || '-') + kv('환불 계좌', c.refundAccount ? ('<span>' + esc(c.refundAccount) + '</span> ' + copyAccountBtnHtml(c.refundAccount)) : '-', true) + kv('예금주', c.refundHolder || '-') + '</dl>',
      okLabel: '다음', okCls: '', cancelLabel: '닫기'
    }).then(function (ok) {
      if (!ok) return;
      return B.confirmModal({
        title: '환불 완료 (2/2)',
        body: '<p>아래 계좌로 <b>' + esc(B.won(fee)) + '</b>를 환불하셨습니까?</p><p>확인하면 <b>환불완료</b>로 바뀌고 정산 합계에서 빠집니다.</p>',
        okLabel: '환불완료', okCls: 'btn--green', cancelLabel: '취소'
      }).then(function (ok2) { if (ok2) doConfirmRefund(cancelNo); });
    });
  }

  function doConfirmRefund(cancelNo) {
    B.callApi('confirmRefund', { token: A.token, eduId: A.eduId, cancelNo: cancelNo }).then(function (res) {
      if (!res.ok) { B.toast(res.message || '환불 완료 처리하지 못했습니다.', true); return; }
      B.toast('환불완료로 처리했습니다.');
      refreshAll();
    });
  }

  // ---------------------------------------------------------------------------
  // ⑥ 문서 (PDF · 엑셀)
  // ---------------------------------------------------------------------------

  function renderExport() {
    var edu = A.edu;
    var paid = A.apps.filter(function (a) { return a.status === '납부'; });
    var unconfirmed = A.apps.filter(function (a) { return a.status === '미확인'; });
    var unpaid = A.apps.filter(function (a) { return a.status === '미납'; });
    var pending = A.apps.filter(function (a) { return a.status === '취소요청'; });
    var refunded = A.apps.filter(function (a) { return a.status === '환불완료'; });
    var excludeOn = A.ui.exportNoRefund !== false;
    var activeTotal = paid.length + unconfirmed.length + unpaid.length;
    var finalCount = excludeOn ? activeTotal : (activeTotal + pending.length);

    var h = tabHead('문서', 'PDF 정리표와 엑셀 정산서를 내려받습니다.');
    h += '<div class="export-grid">';

    h += '<div class="card export-card">' +
      '<div class="export-card__title">신청서 정리 내역 (PDF)</div>' +
      '<p class="export-card__desc">PDF 저장을 누르면 인쇄 창 없이 A4 가로 .pdf 파일로 바로 내려받습니다.</p>' +
      '<ul class="export-card__list">' +
        '<li>핵심 열: 번호 · 법명·속명 · 세납/법납 · 소속 · 연락처 · 숙식 · 수행이력서 · 목표점·질문</li>' +
        '<li>확정 인원과 숙식 · 통학 인원 집계 (납부내역 제외)</li>' +
        '<li>지금 신청 ' + A.apps.length + '건</li>' +
      '</ul>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">' +
        '<button type="button" class="btn btn--lg" data-act="download-pdf" id="exportPdfBtn">PDF 저장</button>' +
      '</div>' +
      '</div>';

    h += '<div class="card export-card">' +
      '<div class="export-card__title">최종 참가 정산내역 엑셀 (.xlsx)</div>' +
      '<p class="export-card__desc">시트 4개(정산요약 · 간편정산서 · 최종참가명단 · 환불제외목록)를 바로 내려받습니다. 금액은 천 단위 쉼표(#,##0)로 오른쪽 정렬되고, 취소요청·환불완료는 합계에서 빠집니다.</p>' +
      '<ul class="export-card__list">' +
        '<li><b>정산요약</b>: 인원 · 숙식/통학 · 납부/미확인/미납 · 금액 합계</li>' +
        '<li><b>간편정산서</b>: 이름 · 입금자명 · 입금일자 · 금액 (확정 대상)</li>' +
        '<li><b>최종참가명단</b>: 번호 · 상태 · 법명 · 성명(속명) · 법계 · 세납 · 법납 · 안거 · 소속 · 숙식 · 휴대전화 · 입금일자 · 입금자명 · 금액 · 학력·외전 · 학력·내전 · 명상·참선수행 · 목표점 · 강사님께 질문 · 추가문항 · 접수일시 · 입금확인자 · 입금확인일시 · 관리자 메모</li>' +
        '<li><b>환불제외목록</b>: 환불완료 · 취소요청 기록</li>' +
      '</ul>' +
      '<label class="check-field"><input type="checkbox" id="xlsxExclude"' + (excludeOn ? ' checked' : '') + '><span>취소요청·환불완료 제외</span></label>' +
      '<div class="settle-line"><span>납부 <b>' + paid.length + '건 · ' + esc(B.won(sumFee(paid))) + '</b></span><span>미확인 <b>' + unconfirmed.length + '건</b></span><span>미납 <b>' + unpaid.length + '건</b></span><span>취소 <b>' + pending.length + '건</b></span><span>환불완료 <b>' + refunded.length + '건</b></span></div>' +
      '<div class="settle-line" style="margin-top:6px"><span>최종참가명단 <b>' + finalCount + '명</b> · 최종 정산 합계 <b>' + esc(B.won(sumFee(paid))) + '</b></span></div>' +
      '<div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">' +
        '<button type="button" class="btn btn--lg" data-act="download-xlsx" id="xlsxBtn">엑셀(.xlsx) 다운로드</button>' +
        '<button type="button" class="btn btn--ghost btn--lg" data-act="download-csv" id="xlsxCsvBtn" hidden>CSV로 받기</button>' +
      '</div>' +
      '<p class="export-status" id="xlsxStatus"></p>' +
      '</div>';

    h += '</div>';
    return h;
  }

  // ---- ExcelJS 불러오기 (CDN → 실패 시 CSV 폴백) — 금액 서식(#,##0)·오른쪽 정렬·열 너비를 실제 엑셀 파일에 저장
  var EXCELJS_SOURCES = [
    'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js'
  ];
  var excelJsPromise = null;

  function loadExcelJs() {
    if (window.ExcelJS) return Promise.resolve(true);
    if (excelJsPromise) return excelJsPromise;
    excelJsPromise = new Promise(function (resolve) {
      var i = 0;
      function tryNext() {
        if (i >= EXCELJS_SOURCES.length) { excelJsPromise = null; resolve(false); return; }
        var s = document.createElement('script');
        s.src = EXCELJS_SOURCES[i];
        i += 1;
        s.async = true;
        var done = false;
        var timer = setTimeout(function () { if (done) return; done = true; s.remove(); tryNext(); }, 12000);
        s.onload = function () { if (done) return; done = true; clearTimeout(timer); if (window.ExcelJS) resolve(true); else tryNext(); };
        s.onerror = function () { if (done) return; done = true; clearTimeout(timer); s.remove(); tryNext(); };
        document.head.appendChild(s);
      }
      tryNext();
    });
    return excelJsPromise;
  }

  function fileBase() {
    var t = (A.edu && A.edu.title) || '교육';
    return String(t).replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_');
  }

  function buildSettlementData() {
    var edu = A.edu;
    var exclude = A.ui.exportNoRefund !== false;
    var apps = A.apps.slice().sort(function (a, b) { return String(a.appNo).localeCompare(String(b.appNo)); });
    var included = apps.filter(function (a) { return exclude ? !(a.status === '취소요청' || a.status === '환불완료') : true; });
    var paid = apps.filter(function (a) { return a.status === '납부'; });
    var unconfirmed = apps.filter(function (a) { return a.status === '미확인'; });
    var unpaid = apps.filter(function (a) { return a.status === '미납'; });
    var pending = apps.filter(function (a) { return a.status === '취소요청'; });
    var refunded = apps.filter(function (a) { return a.status === '환불완료'; });
    var activeWaits = A.waits.filter(function (w) { return w.status === '대기' || w.status === '연락완료'; }).length;
    var paidSum = sumFee(paid), unconfSum = sumFee(unconfirmed), unpaidSum = sumFee(unpaid), refundedSum = sumFee(refunded), pendingSum = sumFee(pending);
    var r = B.formatRange(edu);
    var lc = lodgingCounts(included);
    var qs = otherQuestions();

    var summary = [
      { label: '교육명', value: edu.title + (edu.series ? ' (' + edu.series + ')' : ''), note: '' },
      { label: '일정', value: r.full, note: '' },
      { label: '정원', value: (Number(edu.capacity) || 0) + '명', note: '' },
      { label: '최종 참가 인원', value: included.length + '명', note: exclude ? '취소요청·환불완료 제외' : '취소요청 포함' }
    ];
    if (hasLodging()) {
      summary.push({ label: '숙식 (최종참가명단)', value: lc.stay + '명', note: '' });
      summary.push({ label: '당일 통학 (최종참가명단)', value: lc.commute + '명', note: '' });
      if (lc.other) summary.push({ label: '숙식 미정', value: lc.other + '명', note: '' });
    }
    summary = summary.concat([
      { label: '납부 건수', value: paid.length, note: '건' },
      { label: '납부 금액', value: paidSum, note: '원', money: true },
      { label: '미확인 건수', value: unconfirmed.length, note: '건' },
      { label: '미확인 금액', value: unconfSum, note: '원', money: true },
      { label: '미납 건수', value: unpaid.length, note: '건' },
      { label: '미납 금액', value: unpaidSum, note: '원', money: true },
      { label: '취소요청(환불대기) 건수', value: pending.length, note: '건' },
      { label: '취소요청(환불대기) 금액', value: pendingSum, note: '원', money: true },
      { label: '환불완료 제외 건수', value: refunded.length, note: '건' },
      { label: '환불완료 제외 금액', value: refundedSum, note: '원', money: true },
      { label: '최종 정산 합계', value: paidSum, note: '원', money: true, strong: true },
      { label: '대기자', value: activeWaits, note: '명' },
      { label: '작성일시', value: B.nowStamp(), note: '' }
    ]);

    /* [v2.6] 최종참가명단 — 받는 모든 정보 전부 (주소 없음 · 외전=학교·전공, 내전=학교만, 수행=기관명만) */
    var finalHeader = ['번호', '상태', '법명', '성명(속명)', '법계', '세납', '법납', '안거', '소속'];
    if (hasLodging()) finalHeader.push('숙식');
    finalHeader = finalHeader.concat([
      '휴대전화', '입금일자', '입금자명', '금액',
      '학력·외전', '학력·내전', '명상·참선수행', '목표점', '강사님께 질문'
    ]);
    finalHeader = finalHeader.concat(qs.map(function (q) { return q.label; }));
    finalHeader = finalHeader.concat(['접수일시', '입금확인자', '입금확인일시', '관리자 메모']);

    var finalRows = included.map(function (a) {
      var ex = B.extInfo(a);
      var row = [serialOf(a), a.status, a.dharmaName, ex.secularName, ex.dharmaRank, a.birthYear, a.ordYear,
        ex.angoCount === '' ? '' : Number(ex.angoCount), a.temple];
      if (hasLodging()) row.push(lodgingLabel(a));
      /* 배열이 있으면 새 배열, 없으면 구형 텍스트(jeonHistory·practiceHistory)에서 연도·기간만 떼어낸 값 */
      var outTxt = B.eduLines(ex.eduOutside).join('\n');
      var inTxt = B.eduLines(ex.eduInside, 'inside').join('\n') || (a.jeonHistory ? B.stripHistPeriod(a.jeonHistory) : '');
      var medTxt = B.medLines(ex.meditationList).join('\n') || (a.practiceHistory ? B.stripHistPeriod(a.practiceHistory) : '');
      row = row.concat([
        a.phone, a.depositDate || '', a.depositor || '', feeOf(a),
        outTxt, inTxt, medTxt,
        a.reason || '', a.question || ''
      ]);
      row = row.concat(qs.map(function (q) { return extraCell(a, q); }));
      row = row.concat([a.createdAt || '', a.checkedBy || '', a.checkedAt || '', a.memo || '']);
      return row;
    });
    // 합계 줄 — 금액 열만 합계, 인원은 앞 칸
    var totalRow = finalHeader.map(function () { return ''; });
    totalRow[0] = '합계';
    totalRow[1] = included.length + '명';
    totalRow[finalHeader.indexOf('금액')] = sumFee(included);
    if (hasLodging()) totalRow[finalHeader.indexOf('숙식')] = '숙식 ' + lc.stay + '명 · 통학 ' + lc.commute + '명';

    /* [v2.6] 간편정산서 — 확정 대상(취소요청·환불완료 제외) 이름 · 입금자명 · 입금일자 · 금액 4열 */
    var confirmed = apps.filter(function (a) { return a.status === '미확인' || a.status === '납부' || a.status === '미납'; });
    var simpleHeader = ['이름', '입금자명', '입금일자', '금액'];
    var simpleRows = confirmed.map(function (a) {
      return [a.dharmaName, a.depositor || '', a.depositDate || '', feeOf(a)];
    });
    var simpleTotalRow = ['합계', '', '', sumFee(confirmed)];

    var excludedHeader = ['번호', '법명', '소속', '숙식', '연락처', '입금일', '입금자', '금액', '상태', '취소사유', '환불은행', '환불계좌', '예금주', '요청일시', '환불완료일시', '처리자'];
    var excludedRows = A.cancels.slice().sort(function (a, b) { return String(a.requestedAt).localeCompare(String(b.requestedAt)); }).map(function (c) {
      var app = findApp(c.appNo);
      return [cancelSerial(c), c.dharmaName, app ? app.temple : '', app ? lodgingLabel(app) : '-', c.phone, c.depositDate || '', c.depositor || '', app ? feeOf(app) : '', c.status === '환불대기' ? '취소요청(환불대기)' : '환불완료', c.reason || '',
        c.refundBank || '', c.refundAccount || '', c.refundHolder || '', c.requestedAt || '', c.refundedAt || '', c.refundedBy || ''];
    });

    return { summary: summary, simpleHeader: simpleHeader, simpleRows: simpleRows, simpleTotalRow: simpleTotalRow,
      finalHeader: finalHeader, finalRows: finalRows, totalRow: totalRow, excludedHeader: excludedHeader, excludedRows: excludedRows };
  }

  var XLSX_COL_W = {
    '번호': 6, '상태': 12, '법명': 10, '성명(속명)': 12, '법계': 10, '세납': 7, '법납': 7, '안거': 7, '소속': 16, '숙식': 7,
    '휴대전화': 15, '입금일자': 12, '입금자명': 12, '금액': 12,
    '학력·외전': 24, '학력·내전': 20, '명상·참선수행': 20, '목표점': 32, '강사님께 질문': 28,
    '접수일시': 17, '입금확인자': 10, '입금확인일시': 17, '관리자 메모': 24,
    '이름': 12, '연락처': 14, '입금일': 12, '입금자': 11,
    '취소사유': 24, '환불은행': 12, '환불계좌': 20, '예금주': 10,
    '요청일시': 17, '환불완료일시': 17, '처리자': 10
  };
  function xlsxColWidth(header) { return { width: XLSX_COL_W[header] || 20 }; }

  function buildSettlementWorkbook(d) {
    var E = window.ExcelJS;
    var wb = new E.Workbook();
    wb.creator = '비로자나 교육신청앱';
    var FONT_NAME = '맑은 고딕';
    var THIN = { style: 'thin', color: { argb: 'FFCFC7C8' } };
    var BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    var HEAD_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAF0F2' } };
    var TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCF5F6' } };

    function baseFont(bold, size) { return { name: FONT_NAME, size: size || 10, bold: !!bold }; }
    function styleHead(ws, rowNo, count) {
      for (var c = 1; c <= count; c++) {
        var cell = ws.getCell(rowNo, c);
        cell.font = baseFont(true);
        cell.fill = HEAD_FILL;
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
        cell.border = BORDER;
      }
    }
    function styleMoney(cell, bold) {
      cell.font = baseFont(bold);
      cell.numFmt = '#,##0'; // 숫자 타입 그대로, 천 단위 쉼표만 표시 서식으로
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
    }
    function addSheetRows(ws, headers, rows, moneyCol, totalRowNo) {
      ws.columns = headers.map(xlsxColWidth);
      ws.addRow(headers);
      styleHead(ws, 1, headers.length);
      rows.forEach(function (values) {
        var r = ws.addRow(values.map(function (v) { return (v === undefined || v === null) ? '' : v; }));
        var isTotal = totalRowNo && r.number === totalRowNo;
        for (var c = 1; c <= headers.length; c++) {
          var cell = ws.getCell(r.number, c);
          cell.font = baseFont(isTotal);
          cell.border = BORDER;
          cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
          if (isTotal) cell.fill = TOTAL_FILL;
          if (c === moneyCol) {
            if (typeof cell.value === 'number') styleMoney(cell, isTotal);
            else cell.alignment = { horizontal: 'right', vertical: 'middle' };
          }
        }
      });
    }

    // 1) 정산요약 — 항목 26 · 값/금액 16 · 비고 26 으로 좁혀 금액이 항목 옆에 바로 붙는다
    var ws1 = wb.addWorksheet('정산요약');
    ws1.columns = [{ width: 26 }, { width: 16 }, { width: 26 }];
    ws1.mergeCells('A1:C1');
    var titleCell = ws1.getCell('A1');
    titleCell.value = '비로자나 교육신청앱 — 최종 참가 정산내역';
    titleCell.font = baseFont(true, 14);
    titleCell.alignment = { horizontal: 'left', vertical: 'middle' };
    ws1.getRow(1).height = 26;
    ws1.addRow(['항목', '값', '비고']);
    styleHead(ws1, 2, 3);
    d.summary.forEach(function (s, i) {
      var rowNo = i + 3;
      var c1 = ws1.getCell(rowNo, 1), c2 = ws1.getCell(rowNo, 2), c3 = ws1.getCell(rowNo, 3);
      c1.value = s.label; c1.font = baseFont(s.strong); c1.alignment = { horizontal: 'left', vertical: 'middle' }; c1.border = BORDER;
      c2.value = s.value;
      if (s.money) styleMoney(c2, s.strong);
      else { c2.font = baseFont(s.strong); c2.alignment = { horizontal: 'left', vertical: 'middle' }; }
      c2.border = BORDER;
      c3.value = s.note || ''; c3.font = baseFont(s.strong); c3.alignment = { horizontal: 'left', vertical: 'middle' }; c3.border = BORDER;
      if (s.strong) { c1.fill = TOTAL_FILL; c2.fill = TOTAL_FILL; c3.fill = TOTAL_FILL; }
    });

    // 2) 간편정산서 — 이름 · 입금자명 · 입금일자 · 금액 4열, 맨 아래 합계 줄 굵게
    var wsSimple = wb.addWorksheet('간편정산서');
    var rowsSimple = d.simpleRows.concat([d.simpleTotalRow]);
    addSheetRows(wsSimple, d.simpleHeader, rowsSimple, d.simpleHeader.indexOf('금액') + 1, rowsSimple.length + 1);

    // 3) 최종참가명단 — 금액 열만 숫자 + #,##0 + 오른쪽 정렬, 합계 줄은 맨 아래 굵게
    var ws2 = wb.addWorksheet('최종참가명단');
    var rows2 = d.finalRows.concat([d.totalRow]);
    addSheetRows(ws2, d.finalHeader, rows2, d.finalHeader.indexOf('금액') + 1, rows2.length + 1);

    // 4) 환불제외목록
    var ws3 = wb.addWorksheet('환불제외목록');
    addSheetRows(ws3, d.excludedHeader, d.excludedRows, d.excludedHeader.indexOf('금액') + 1, 0);
    ws3.getColumn(d.excludedHeader.indexOf('상태') + 1).width = 18;

    return wb;
  }

  function downloadXlsx() {
    var status = $('xlsxStatus');
    var btn = $('xlsxBtn');
    if (btn) btn.disabled = true;
    function restore() { if (btn) btn.disabled = false; }
    function fail(msg) {
      if (status) status.textContent = msg;
      var cb = $('xlsxCsvBtn'); if (cb) cb.hidden = false;
      restore();
    }
    if (status) status.textContent = '엑셀 파일을 만드는 중입니다...';
    loadExcelJs().then(function (ok) {
      if (!ok) {
        B.toast('엑셀 라이브러리를 불러오지 못했습니다. CSV로 받아 주세요.', true);
        fail('엑셀 라이브러리를 불러오지 못했습니다. "CSV로 받기"를 눌러 주세요.');
        return;
      }
      var d, wb;
      try {
        d = buildSettlementData();
        wb = buildSettlementWorkbook(d);
      } catch (e) {
        B.toast('엑셀 파일을 만들지 못했습니다.', true);
        fail('엑셀 파일을 만들지 못했습니다: ' + (e && e.message ? e.message : e) + ' — CSV로 받아 주세요.');
        return;
      }
      wb.xlsx.writeBuffer().then(function (buf) {
        try {
          var fname = fileBase() + '_최종참가_정산내역_' + B.todayStr() + '.xlsx';
          var mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
          B.downloadFile(fname, new Blob([buf], { type: mime }), mime);
          if (status) status.textContent = fname + ' 파일을 내려받았습니다. (정산요약 · 간편정산서 · 최종참가명단 · 환불제외목록)';
          B.toast('최종 참가 정산내역 엑셀을 내려받았습니다.');
          restore();
        } catch (e2) {
          B.toast('엑셀 파일을 만들지 못했습니다.', true);
          fail('엑셀 파일을 만들지 못했습니다: ' + (e2 && e2.message ? e2.message : e2) + ' — CSV로 받아 주세요.');
        }
      }, function (err) {
        B.toast('엑셀 파일을 만들지 못했습니다.', true);
        fail('엑셀 파일을 만들지 못했습니다: ' + (err && err.message ? err.message : err) + ' — CSV로 받아 주세요.');
      });
    });
  }

  function downloadCsv() {
    var d = buildSettlementData();
    var rows = [d.finalHeader].concat(d.finalRows);
    rows.push(d.totalRow);
    var lines = rows.map(function (row) {
      return row.map(function (c) {
        var s = String(c === null || c === undefined ? '' : c);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    });
    B.downloadFile(fileBase() + '_최종참가명단_' + B.todayStr() + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    var status = $('xlsxStatus'); if (status) status.textContent = 'CSV 파일을 내려받았습니다. (최종참가명단)';
    B.toast('CSV 파일로 내려받았습니다.');
  }

  // ---- 신청서 정리 내역 보고서 (PDF) — 컴퓨터 화면 그대로(고정폭 1080px) 축소판
  function buildReportSheetHtml() {
    var edu = A.edu;
    var r = B.formatRange(edu);
    var apps = A.apps.slice().sort(function (a, b) { return String(a.appNo).localeCompare(String(b.appNo)); });
    var qs = otherQuestions();
    var confirmedApps = apps.filter(function (a) { return a.status === '미확인' || a.status === '납부' || a.status === '미납'; });
    var activeWaits = A.waits.filter(function (w) { return w.status === '대기' || w.status === '연락완료'; }).length;
    var lc = lodgingCounts(confirmedApps);

    var h = '<h1>' + esc(edu.title) + ' — 신청서 정리 내역</h1>';
    h += '<p class="r-sub">' + esc(r.compact.replace(/\u00A0/g, ' ')) + ' · 정원 ' + (Number(edu.capacity) || 0) + '명 · ' + esc(B.nowStamp()) + '</p>';
    /* [v2.6] 참가비 납부내역(납부·미확인·미납·입금·금액) 일체 미포함 — 확정 인원과 숙식/통학 집계만 */
    h += '<p class="r-summary-line">확정 ' + confirmedApps.length + '명' +
      (hasLodging() ? ' · 숙식 ' + lc.stay + '명 · 통학 ' + lc.commute + '명' : '') +
      '<span class="r-summary-extra"> · 대기 ' + activeWaits + '명 · 전체 ' + apps.length + '건</span></p>';
    if (!apps.length) {
      h += '<div class="report-empty">아직 신청 내역이 없습니다.</div>';
      return h;
    }

    /* 열 폭(합 100%): 번호 4 · 법명·속명 10 · 세납/법납 8 · 소속 12 · 연락처 11 · 숙식 7 · 수행이력서 24 · 목표점·질문 24 */
    var cols = [
      { label: '번호', w: 4, cls: 'c-no' },
      { label: '법명·속명', w: 10 },
      { label: '세납/법납', w: 8, cls: 'c-no' },
      { label: '소속', w: 12 },
      { label: '연락처', w: 11, cls: 'c-no' },
      { label: '숙식', w: 7, cls: 'c-no' },
      { label: '수행이력서(외전·내전·수행)', w: 24 },
      { label: '목표점·질문', w: 24 }
    ];
    h += '<table class="report-table"><colgroup>' + cols.map(function (c) { return '<col style="width:' + c.w + '%">'; }).join('') + '</colgroup><thead><tr>' +
      cols.map(function (c) { return '<th>' + esc(c.label) + '</th>'; }).join('') +
      '</tr></thead><tbody>';

    apps.forEach(function (a) {
      var ex = B.extInfo(a);
      var outLines = B.eduLines(ex.eduOutside), inLines = B.eduLines(ex.eduInside, 'inside'), medLines = B.medLines(ex.meditationList);
      var nameCell = a.dharmaName;
      if (ex.secularName) nameCell += '\n속명 ' + ex.secularName;
      var rankAngo = [ex.dharmaRank, ex.angoCount !== '' ? '안거 ' + ex.angoCount + '회' : ''].filter(Boolean).join(' · ');
      if (rankAngo) nameCell += '\n' + rankAngo;
      var birthCell = a.birthYear + ' / ' + a.ordYear;
      var templeCell = a.temple;
      var histLines = [];
      if (outLines.length) histLines.push('외전: ' + outLines.join('\n'));
      if (inLines.length) histLines.push('내전: ' + inLines.join('\n'));
      if (medLines.length) histLines.push('수행: ' + medLines.join('\n'));
      if (!inLines.length && a.jeonHistory) histLines.push('내전: ' + B.stripHistPeriod(a.jeonHistory));
      if (!medLines.length && a.practiceHistory) histLines.push('수행: ' + B.stripHistPeriod(a.practiceHistory));
      var history = histLines.length ? histLines.join('\n') : '-';
      var contentLines = ['목표: ' + (a.reason || '-')];
      if (a.question) contentLines.push('질문: ' + a.question);
      qs.forEach(function (q) { var v = extraCell(a, q); contentLines.push(q.label + ': ' + (v === '' ? '-' : v)); });
      var content = contentLines.join('\n');
      h += '<tr>' +
        '<td class="c-no">' + esc(serialOf(a)) + '</td>' +
        '<td><b>' + esc(a.dharmaName) + '</b>' + (nameCell.length > String(a.dharmaName).length ? esc(nameCell.slice(String(a.dharmaName).length)) : '') + '</td>' +
        '<td>' + esc(birthCell) + '</td>' +
        '<td>' + esc(templeCell) + '</td>' +
        '<td class="c-no">' + esc(a.phone) + '</td>' +
        '<td class="c-no">' + esc(hasLodging() ? lodgingLabel(a) : '-') + '</td>' +
        '<td>' + esc(history) + '</td>' +
        '<td>' + esc(content) + '</td>' +
      '</tr>';
    });
    h += '</tbody><tfoot><tr>' +
      '<td colspan="8" class="c-strong">확정 ' + confirmedApps.length + '명' + (hasLodging() ? ' · 숙식 ' + lc.stay + '명 · 통학 ' + lc.commute + '명' : '') + ' (전체 ' + apps.length + '건)</td>' +
      '</tr></tfoot></table>';
    return h;
  }

  /* 모바일에서는 1080px 종이를 화면 폭에 맞춰 transform:scale 로 축소 — 컴퓨터 화면의 축소판 */
  function fitReportSheet() {
    var view = $('reportView'), frame = $('pdfScaleFrame'), sheet = $('reportSheet');
    if (!view || !frame || !sheet || view.hidden) return;
    var zoom = !!A.ui.reportZoom;
    var zoomBtn = $('reportZoomBtn');
    if (zoomBtn) {
      zoomBtn.textContent = zoom ? '맞춤' : '확대';
      zoomBtn.setAttribute('aria-pressed', zoom ? 'true' : 'false');
    }
    sheet.style.transform = 'none';
    sheet.style.width = '1080px';
    sheet.style.transformOrigin = 'top left';
    var avail = frame.clientWidth;
    var naturalH = sheet.scrollHeight;
    if (!zoom && avail > 0 && avail < 1080) {
      var ratio = avail / 1080;
      sheet.style.transform = 'scale(' + ratio + ')';
      frame.style.height = Math.ceil(naturalH * ratio) + 'px';
      frame.classList.add('is-scaled');
      view.classList.add('is-fit');
    } else {
      sheet.style.transform = 'none';
      frame.style.height = 'auto';
      frame.classList.remove('is-scaled');
      view.classList.remove('is-fit');
    }
  }
  function toggleReportZoom() {
    A.ui.reportZoom = !A.ui.reportZoom;
    fitReportSheet();
    var frame = $('pdfScaleFrame');
    if (frame) { frame.scrollTop = 0; frame.scrollLeft = 0; }
  }

  function openReport() {
    if (!A.edu) return;
    A.ui.reportZoom = false;
    A.ui.reportSheetHtml = buildReportSheetHtml();
    $('reportTitle').textContent = A.edu.title + ' · 신청서 정리 내역';
    $('reportSheet').innerHTML = A.ui.reportSheetHtml;
    $('reportView').hidden = false;
    document.body.classList.add('report-open');
    $('reportView').scrollTop = 0;
    fitReportSheet();
    requestAnimationFrame(function () { fitReportSheet(); });
    setTimeout(fitReportSheet, 150);
  }
  function closeReport() {
    $('reportView').hidden = true;
    document.body.classList.remove('report-open');
  }
  function printReport() {
    try { window.print(); } catch (e) { B.toast('인쇄 창을 열지 못했습니다.', true); }
  }

  // ---- PDF 저장: 인쇄 창 없이 원클릭 .pdf 다운로드 (html2canvas + jsPDF — 처음 누를 때만 CDN에서 불러옴)
  var PDF_LIBS = [
    { test: function () { return !!window.html2canvas; }, urls: ['https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js'] },
    { test: function () { return !!(window.jspdf && window.jspdf.jsPDF); }, urls: ['https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js'] }
  ];
  var pdfLibsPromise = null;

  function loadOneScript(urls, test) {
    return new Promise(function (resolve) {
      if (test()) { resolve(true); return; }
      var i = 0;
      function tryNext() {
        if (i >= urls.length) { resolve(false); return; }
        var s = document.createElement('script');
        s.src = urls[i]; i += 1; s.async = true;
        var done = false;
        var timer = setTimeout(function () { if (done) return; done = true; s.remove(); tryNext(); }, 8000);
        s.onload = function () { if (done) return; done = true; clearTimeout(timer); if (test()) resolve(true); else tryNext(); };
        s.onerror = function () { if (done) return; done = true; clearTimeout(timer); s.remove(); tryNext(); };
        document.head.appendChild(s);
      }
      tryNext();
    });
  }

  function loadPdfLibs() {
    if (PDF_LIBS.every(function (x) { return x.test(); })) return Promise.resolve(true);
    if (pdfLibsPromise) return pdfLibsPromise;
    pdfLibsPromise = Promise.all(PDF_LIBS.map(function (x) { return loadOneScript(x.urls, x.test); })).then(function (r) {
      var ok = r.every(Boolean);
      if (!ok) pdfLibsPromise = null;
      return ok;
    });
    return pdfLibsPromise;
  }

  function setPdfBusy(busy) {
    var btns = document.querySelectorAll('#reportPrintBtn, #exportPdfBtn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].disabled = !!busy;
      btns[i].textContent = busy ? 'PDF 생성 중...' : 'PDF 저장';
    }
  }

  function sliceCanvas(src, y0, y1, scale) {
    var sy = Math.max(0, Math.round(y0 * scale));
    var ey = Math.min(src.height, Math.round(y1 * scale));
    var c = document.createElement('canvas');
    c.width = src.width;
    c.height = Math.max(1, ey - sy);
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, sy, src.width, ey - sy, 0, 0, src.width, ey - sy);
    return c;
  }

  function downloadReportPdf() {
    if (!A.edu || A.ui.pdfBusy) return;
    A.ui.pdfBusy = true;
    setPdfBusy(true);
    var sheet = null;
    var SCALE = 2;
    var MARGIN = 10, PAGE_W = 277, PAGE_H = 190; // A4 가로 297×210mm, 사방 10mm 여백

    loadPdfLibs().then(function (ok) {
      if (!ok) throw new Error('PDF 라이브러리를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
      // 미리보기의 transform:scale 영향을 받지 않도록 별도 오프스크린 종이(1080px)를 새로 그려 캡처한다
      sheet = document.createElement('div');
      sheet.className = 'pdf-sheet';
      sheet.setAttribute('aria-hidden', 'true');
      sheet.style.cssText = 'position:fixed;left:-9999px;top:0;width:1080px;max-width:none;margin:0;border:0;border-radius:0;box-shadow:none;transform:none;background:#fff;z-index:-1;';
      sheet.innerHTML = buildReportSheetHtml();
      document.body.appendChild(sheet);
      var fontsReady = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
      return fontsReady.then(function () {
        return new Promise(function (resolve) { requestAnimationFrame(function () { resolve(); }); });
      }).then(function () {
        return window.html2canvas(sheet, { backgroundColor: '#ffffff', scale: SCALE, logging: false, useCORS: true, windowWidth: 1080, scrollX: 0, scrollY: 0 });
      });
    }).then(function (canvas) {
      var pxPerMm = canvas.width / PAGE_W;
      var maxH = (PAGE_H * pxPerMm) / SCALE; // 한 장에 담기는 종이 높이(css px)
      var sheetRect = sheet.getBoundingClientRect();
      function bandOf(el) {
        var r = el.getBoundingClientRect();
        return { top: r.top - sheetRect.top, bottom: r.bottom - sheetRect.top };
      }
      var head = null;
      var bands = [];
      var table = sheet.querySelector('.report-table');
      if (table) {
        var thead = table.querySelector('thead');
        if (thead) head = bandOf(thead);
        var trs = table.querySelectorAll('tbody tr, tfoot tr');
        for (var i = 0; i < trs.length; i++) {
          var b = bandOf(trs[i]);
          b.foot = trs[i].parentNode.tagName === 'TFOOT';
          bands.push(b);
        }
      }
      var totalH = Math.ceil(sheetRect.height);

      // 행(tr) 경계에서만 쪽을 나눈다 — 행 중간이 찢기지 않게. 둘째 쪽부터는 표 머리글을 다시 얹는다.
      var pages = [];
      if (!bands.length) {
        pages.push({ top: 0, bottom: totalH, head: false });
      } else {
        var headH = head ? (head.bottom - head.top) : 0;
        var k = 0;
        var first = true;
        while (k < bands.length) {
          var pageTop = first ? 0 : bands[k].top;
          var avail = maxH - (first ? 0 : headH);
          var pageEnd = null;
          var j = k;
          while (j < bands.length) {
            if (bands[j].bottom - pageTop > avail) {
              if (j === k) { pageEnd = bands[j].bottom; j++; }
              break;
            }
            pageEnd = bands[j].bottom;
            j++;
          }
          // 합계 줄(tfoot)만 다음 쪽으로 떨어지지 않게, 직전 행을 함께 넘긴다
          if (j < bands.length && bands[j].foot && j - 1 > k) { j -= 1; pageEnd = bands[j - 1].bottom; }
          pages.push({ top: pageTop, bottom: pageEnd, head: !first });
          k = j;
          first = false;
        }
      }

      var JsPDF = window.jspdf.jsPDF;
      var pdf = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
      for (var p = 0; p < pages.length; p++) {
        if (p > 0) pdf.addPage('a4', 'landscape');
        var bodyC = sliceCanvas(canvas, pages[p].top, pages[p].bottom, SCALE);
        var pageC = bodyC;
        if (pages[p].head && head) {
          var headC = sliceCanvas(canvas, head.top, head.bottom, SCALE);
          pageC = document.createElement('canvas');
          pageC.width = canvas.width;
          pageC.height = headC.height + bodyC.height;
          var ctx = pageC.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, pageC.width, pageC.height);
          ctx.drawImage(headC, 0, 0);
          ctx.drawImage(bodyC, 0, headC.height);
        }
        var drawW = PAGE_W, drawH = pageC.height / pxPerMm;
        if (drawH > PAGE_H) { drawW = PAGE_W * (PAGE_H / drawH); drawH = PAGE_H; }
        pdf.addImage(pageC, 'PNG', MARGIN + (PAGE_W - drawW) / 2, MARGIN, drawW, drawH);
      }
      var fname = fileBase() + '_신청서정리내역_' + B.todayStr() + '.pdf';
      pdf.save(fname);
      B.toast('PDF 파일을 저장했습니다.');
    }).catch(function (err) {
      B.toast((err && err.message) ? err.message : 'PDF 파일을 만들지 못했습니다.', true);
    }).then(function () {
      if (sheet && sheet.parentNode) sheet.parentNode.removeChild(sheet);
      A.ui.pdfBusy = false;
      setPdfBusy(false);
    });
  }
  function saveReportHtml() {
    if (!A.edu) return;
    A.ui.reportSheetHtml = buildReportSheetHtml();
    var title = A.edu.title + ' — 신청서 정리 내역';
    var css = 'body{margin:0;background:#F4F1F1;color:#1F1A1B;font-family:"Pretendard","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif;line-height:1.6;word-break:keep-all}' +
      '.report-toolbar{display:flex;justify-content:flex-end;gap:10px;padding:12px 20px;background:#FFFCFD;border-bottom:1px solid #ddd2d4}' +
      '.report-toolbar button{min-height:48px;padding:10px 24px;border-radius:14px;border:1px solid #8F4A54;background:#8F4A54;color:#fff;font-weight:700;font-size:16px;cursor:pointer}' +
      '.report-sheet{background:#fff;width:1080px;max-width:calc(100% - 32px);margin:22px auto;padding:30px 34px 36px;border:1px solid #D9D2D3;border-radius:6px;box-sizing:border-box}' +
      '.report-sheet h1{font-size:24px;margin:0 0 4px}.r-sub{font-size:13px;color:#4A4143;margin:0 0 10px}' +
      '.r-summary-line{font-size:15px;font-weight:700;background:#FCF5F6;border:1px solid #E5D5D8;border-radius:8px;padding:8px 12px;margin:0 0 12px}.r-summary-extra{font-weight:600;color:#7C6F72}' +
      '.report-table{width:100%;border-collapse:collapse;table-layout:fixed}.report-table thead{display:table-header-group}' +
      '.report-table th{border:1px solid #B9B0B1;background:#FAF0F2;padding:6px 6px;font-size:12.5px;text-align:left;white-space:normal;word-break:keep-all}' +
      '.report-table td{border:1px solid #CFC7C8;padding:6px 6px;font-size:12.5px;line-height:1.45;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere;word-break:keep-all}' +
      '.report-table tr{page-break-inside:avoid;break-inside:avoid}.report-table .c-no{white-space:nowrap}.report-table .c-num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.report-table .c-strong{font-weight:800}.report-table tfoot td{background:#FCF5F6;font-weight:700}' +
      '.report-empty{padding:24px;text-align:center;color:#7C6F72;border:1px dashed #B9B0B1;border-radius:8px}' +
      '@page{size:A4 landscape;margin:10mm}' +
      '@media print{body{background:#fff}.report-toolbar{display:none}.report-sheet{width:auto;max-width:none;margin:0;padding:0;border:0;border-radius:0}.report-sheet h1{font-size:17pt}.r-sub{font-size:10pt;margin-bottom:8pt}.r-summary-line{font-size:9pt;padding:3pt 6pt;margin-bottom:8pt}.report-table th{font-size:8pt;padding:3pt 4pt}.report-table td{font-size:8.5pt;padding:3pt 4pt;line-height:1.42}}';
    var html = '<!DOCTYPE html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + esc(title) + '</title>\n<style>\n' + css + '\n</style>\n</head>\n<body>\n<div class="report-toolbar"><button type="button" onclick="window.print()">PDF 저장 (인쇄)</button></div>\n<div class="report-sheet">\n' + A.ui.reportSheetHtml + '\n</div>\n</body>\n</html>';
    B.downloadFile(fileBase() + '_신청서정리내역_' + B.todayStr() + '.html', html, 'text/html;charset=utf-8');
    B.toast('신청서 정리 내역을 HTML 파일로 저장했습니다.');
  }

  // ---------------------------------------------------------------------------
  // ⑦ 교육 관리 (관리자 전용)
  // ---------------------------------------------------------------------------

  function blankEdu() {
    return {
      id: '', series: '', title: '', hanja: '',
      startDate: '', startTime: '09:00', endDate: '', endTime: '16:00',
      intro: '', target: '', capacity: 30, fee: 0, bankInfo: '', location: '', contact: '',
      poster: '', status: 'upcoming',
      program: [{ date: '', items: [''] }],
      teacher: { name: '', role: '강사 소개 · 초청 강사', bio: '', books: '' }
    };
  }
  function cloneEduForForm(edu) {
    var c = clone(edu);
    ['series', 'title', 'hanja', 'startDate', 'startTime', 'endDate', 'endTime', 'intro', 'target', 'bankInfo', 'location', 'contact', 'poster'].forEach(function (k) {
      if (c[k] === undefined || c[k] === null) c[k] = '';
    });
    c.capacity = Number(c.capacity) || 0; c.fee = Number(c.fee) || 0;
    c.program = (Array.isArray(c.program) && c.program.length)
      ? c.program.map(function (d) { return { date: d.date || '', items: (d.items && d.items.length) ? d.items.slice() : [''] }; })
      : [{ date: '', items: [''] }];
    c.teacher = Object.assign({ name: '', role: '', bio: '', books: '' }, c.teacher || {});
    return c;
  }
  function ensureEduDraft() {
    if (!A.ui.eduForm) {
      if (A.ui.eduFormMode === 'new') A.ui.eduForm = blankEdu();
      else A.ui.eduForm = A.edu ? cloneEduForForm(A.edu) : blankEdu();
    }
    return A.ui.eduForm;
  }
  function ensureQDraft() {
    if (!A.ui.qDraft) {
      A.ui.qDraft = A.ui.eduFormMode === 'new' && !A.questions.length ? [] : A.questions.map(function (q) {
        return { id: q.id, label: q.label, type: q.type, options: (q.options || []).slice(), required: !!q.required };
      });
    }
    return A.ui.qDraft;
  }

  function previewLineHtml(d) {
    if (!d.startDate) return '<span class="muted">시작일을 입력하면 요일과 박수가 자동으로 계산됩니다.</span>';
    return B.dateCardHtml(d, { size: 'sm' });
  }

  function renderEdu() {
    var d = ensureEduDraft();
    var isNew = A.ui.eduFormMode === 'new';
    var qd = ensureQDraft();
    var h = tabHead('교육 관리', '교육 정보와 추가 문항을 고칩니다.');

    h += '<div class="card panel">' +
      '<div class="panel__head"><div><div class="panel__title">' + (isNew ? '새 교육 만들기' : '교육 정보 — ' + esc(A.edu ? A.edu.id : '')) + '</div>' +
      '<p class="panel__desc">' + (isNew ? '새 교육 ID와 일정을 적어 주세요.' : '바꾼 뒤 저장을 눌러 주세요.') + '</p></div>' +
      (A.edu ? '<span class="badge badge--gray">' + esc(A.edu.title) + '</span>' : '') + '</div>' +
      '<div class="panel__actions">' +
        '<button type="button" class="btn btn--ghost btn--sm" data-act="edu-new">새 교육</button>' +
        (A.edu ? '<button type="button" class="btn btn--ghost btn--sm" data-act="edu-dup">복제</button>' +
          '<button type="button" class="btn btn--ghost btn--sm" data-act="copy-link">신청 링크 복사</button>' : '') +
      '</div>';

    h += '<form id="eduForm" novalidate autocomplete="off">';
    h += '<div class="form-sec-head">기본 정보</div>';
    h += '<div class="form-grid form-grid--3">' +
      '<div class="field"><label for="ef_id">교육 ID ' + (isNew ? '<span class="req">필수</span>' : '') + '</label><input class="input" id="ef_id" maxlength="30" value="' + esc(d.id || '') + '"' + (isNew ? '' : ' readonly') + ' placeholder="예: josaseon2027">' + (isNew ? '<p class="field-hint">영문 소문자로 시작하는 2~30자</p>' : '') + '</div>' +
      '<div class="field"><label for="ef_status">상태</label><select class="select" id="ef_status">' + [['open', '접수중'], ['upcoming', '예정'], ['closed', '마감'], ['ended', '종료']].map(function (s) { return '<option value="' + s[0] + '"' + (d.status === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="ef_series">시리즈명</label><input class="input" id="ef_series" maxlength="80" value="' + esc(d.series || '') + '" placeholder="예: 초기불교에서 선까지"></div>' +
    '</div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="ef_title">강의명 <span class="req">필수</span></label><input class="input" id="ef_title" maxlength="80" value="' + esc(d.title || '') + '" placeholder="예: 조사선과 마음수행"></div>' +
      '<div class="field"><label for="ef_hanja">한자 병기 <span class="opt">선택</span></label><input class="input" id="ef_hanja" maxlength="20" value="' + esc(d.hanja || '') + '" placeholder="예: 祖師禪"></div>' +
    '</div>';

    h += '<div class="form-sec-head">일정 <span class="opt">요일·박수 자동 계산</span></div>';
    h += '<div class="form-grid form-grid--3">' +
      '<div class="field"><label for="ef_startDate">시작일</label><input class="input" id="ef_startDate" type="date" value="' + esc(d.startDate || '') + '"></div>' +
      '<div class="field"><label for="ef_startTime">시작 시각</label><input class="input" id="ef_startTime" type="time" value="' + esc(d.startTime || '') + '"></div>' +
      '<div class="field"><label for="ef_endDate">종료일</label><input class="input" id="ef_endDate" type="date" value="' + esc(d.endDate || '') + '"></div>' +
    '</div>';
    h += '<div class="form-grid form-grid--3">' +
      '<div class="field"><label for="ef_endTime">종료 시각</label><input class="input" id="ef_endTime" type="time" value="' + esc(d.endTime || '') + '"></div>' +
      '<div class="field"><label for="ef_capacity">정원 (명)</label><input class="input" id="ef_capacity" inputmode="numeric" value="' + esc(d.capacity) + '"></div>' +
      '<div class="field"><label for="ef_fee">참가비 (원)</label><input class="input" id="ef_fee" inputmode="numeric" value="' + esc(d.fee) + '"></div>' +
    '</div>';
    h += '<div class="edu-meta-preview" id="eduPreview">' + previewLineHtml(d) + '</div>';

    h += '<div class="form-sec-head">안내 내용</div>';
    h += '<div class="field"><label for="ef_intro">소개문</label><textarea class="textarea" id="ef_intro" maxlength="3000" placeholder="교육 소개 글을 적어 주세요.">' + esc(d.intro || '') + '</textarea></div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="ef_target">대상</label><input class="input" id="ef_target" maxlength="200" value="' + esc(d.target || '') + '" placeholder="예: 대한불교조계종 비구니 스님 누구나 (숙식 가능)"></div>' +
      '<div class="field"><label for="ef_bankInfo">입금계좌</label><input class="input" id="ef_bankInfo" maxlength="120" value="' + esc(d.bankInfo || '') + '" placeholder="예: 우리은행 1006-401-277347 비로자나국제선원"></div>' +
    '</div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="ef_location">장소</label><input class="input" id="ef_location" maxlength="200" value="' + esc(d.location || '') + '"></div>' +
      '<div class="field"><label for="ef_contact">문의처</label><input class="input" id="ef_contact" maxlength="200" value="' + esc(d.contact || '') + '">' + (d.contact ? '<p class="field-hint">' + B.telLink(d.contact) + '</p>' : '') + '</div>' +
    '</div>';

    h += '<div class="form-sec-head">강사 정보</div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="ef_tName">강사명</label><input class="input" id="ef_tName" maxlength="40" value="' + esc(d.teacher.name || '') + '" placeholder="예: 등현스님"></div>' +
      '<div class="field"><label for="ef_tRole">역할</label><input class="input" id="ef_tRole" maxlength="60" value="' + esc(d.teacher.role || '') + '" placeholder="예: 강사 소개 · 초청 강사"></div>' +
    '</div>';
    h += '<div class="field"><label for="ef_tBio">약력 <span class="opt">한 줄에 하나씩</span></label><textarea class="textarea" id="ef_tBio" maxlength="1500" placeholder="한 줄에 하나씩 적으면 점 목록으로 보입니다.">' + esc(d.teacher.bio || '') + '</textarea></div>';
    h += '<div class="field"><label for="ef_tBooks">저서</label><input class="input" id="ef_tBooks" maxlength="200" value="' + esc(d.teacher.books || '') + '" placeholder="예: <불교를 꿰뚫다>, <붓다의 언어>"></div>';

    // ---- 일자별 강좌·수행 일정 편집기
    h += '<div class="form-sec-head">일자별 강좌·수행 일정</div>';
    h += '<div class="day-editor" id="dayEditor">';
    (d.program || []).forEach(function (day, di) {
      h += '<div class="day-edit-block" data-day="' + di + '">' +
        '<div class="day-edit-block__head"><span class="day-edit-block__num">' + (di + 1) + '일차</span>' +
        '<input class="input js-day-date" style="max-width:260px" maxlength="40" value="' + esc(day.date || '') + '" placeholder="예: 2월 26일(금)" aria-label="' + (di + 1) + '일차 날짜">' +
        '<button type="button" class="btn btn--gray btn--sm" data-act="day-del" data-day="' + di + '">삭제</button></div>';
      (day.items || []).forEach(function (it, ii) {
        h += '<div class="lesson-row"><span class="lesson-row__no">' + (ii + 1) + '.</span>' +
          '<input class="input js-lesson-input" maxlength="120" value="' + esc(it || '') + '" placeholder="강좌 이름" aria-label="' + (di + 1) + '일차 강좌 ' + (ii + 1) + '">' +
          '<button type="button" class="btn btn--ghost btn--sm" data-act="lesson-del" data-day="' + di + '" data-idx="' + ii + '">삭제</button></div>';
      });
      h += '<button type="button" class="btn btn--ghost btn--sm" data-act="lesson-add" data-day="' + di + '">+ 강좌</button>' +
      '</div>';
    });
    h += '</div>';
    h += '<div style="margin-top:12px"><button type="button" class="btn btn--ghost btn--sm" data-act="day-add">+ 일차</button></div>';

    // ---- 포스터 이미지
    var pm = A.ui.posterMode || 'none';
    h += '<div class="form-sec-head">포스터 이미지</div>';
    h += '<div class="poster-choice" role="radiogroup" aria-label="포스터 방식">' +
      '<label class="radio-row"><input type="radio" name="posterMode" value="none"' + (pm === 'none' ? ' checked' : '') + '><span>사용 안 함 (자동 HTML 디자인)</span></label>' +
      '<label class="radio-row"><input type="radio" name="posterMode" value="upload"' + (pm === 'upload' ? ' checked' : '') + '><span>이미지 파일 올리기 (최대 5MB)</span></label>' +
      '<label class="radio-row"><input type="radio" name="posterMode" value="url"' + (pm === 'url' ? ' checked' : '') + '><span>이미지 주소(URL) 입력</span></label>' +
    '</div>';
    if (pm === 'upload') {
      h += '<div class="field"><label for="ef_posterFile">포스터 파일</label><input class="input" id="ef_posterFile" type="file" accept="image/*"></div>';
    } else if (pm === 'url') {
      h += '<div class="field"><label for="ef_posterUrl">포스터 이미지 주소</label><input class="input" id="ef_posterUrl" maxlength="2000" value="' + esc(d.poster || '') + '" placeholder="https://..."></div>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-act="poster-apply" style="margin-bottom:10px">주소 적용</button>';
    }
    if (d.poster) {
      h += '<div class="poster-preview"><img src="' + esc(d.poster) + '" alt="포스터 미리보기"></div>';
    }

    /* [v2.7] 저장·취소 한 줄 동일 너비 — flex: 1 1 0 */
    h += '<div class="form-actions" style="flex-direction:row;flex-wrap:wrap">' +
      '<button type="button" class="btn btn--lg" id="eduSaveBtn" data-act="edu-save" style="flex:1 1 0">' + (isNew ? '새 교육 저장' : '저장') + '</button>' +
      '<button type="button" class="btn btn--ghost btn--lg" data-act="edu-reset" style="flex:1 1 0">취소</button>' +
    '</div>';
    h += '</form>';
    h += '</div>';

    // ---- 추가 문항 빌더
    h += '<div class="card panel"><div class="panel__head"><div><div class="panel__title">추가 문항</div>' +
      '<p class="panel__desc">신청서 아래쪽에 더할 질문입니다. 숙식 문항은 통계·표에 자동으로 집계됩니다.</p></div>' +
      '<button type="button" class="btn btn--ghost btn--sm" data-act="q-add">+ 문항</button></div>';
    if (isNew && qd.length) h += '<div class="notice" style="margin-bottom:12px">교육을 저장할 때 아래 문항도 함께 저장됩니다.</div>';
    if (!qd.length) h += '<div class="notice">추가 문항이 없습니다.</div>';
    h += '<div class="q-builder" id="qBuilder">' + qd.map(function (q, i) { return qItemHtml(q, i, qd.length); }).join('') + '</div>';
    if (qd.length) {
      h += '<div class="form-actions" style="flex-direction:row;flex-wrap:wrap"><button type="button" class="btn btn--lg" id="qSaveBtn" data-act="q-save" style="flex:1 1 220px">문항 저장</button></div>';
    }
    h += '</div>';
    return h;
  }

  function qItemHtml(q, i, n) {
    var optsText = Array.isArray(q.options) ? q.options.join(', ') : String(q.options || '');
    return '<div class="q-item" data-idx="' + i + '">' +
      '<div class="q-item__head"><span class="q-item__no">문항 ' + (i + 1) + '</span>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-act="q-up" data-idx="' + i + '"' + (i === 0 ? ' disabled' : '') + '>위로</button>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-act="q-down" data-idx="' + i + '"' + (i === n - 1 ? ' disabled' : '') + '>아래로</button>' +
        '<button type="button" class="btn btn--gray btn--sm" data-act="q-del" data-idx="' + i + '">삭제</button>' +
      '</div>' +
      '<div class="q-item__grid">' +
        '<div class="field"><label for="q_label_' + i + '">질문</label><input class="input js-q-label" id="q_label_' + i + '" maxlength="120" value="' + esc(q.label || '') + '" placeholder="예: 숙식 여부"></div>' +
        '<div class="field"><label for="q_type_' + i + '">유형</label><select class="select js-q-type" id="q_type_' + i + '">' + ['text', 'textarea', 'select', 'checkbox'].map(function (t) {
          return '<option value="' + t + '"' + (q.type === t ? ' selected' : '') + '>' + B.QTYPE_LABEL[t] + '</option>';
        }).join('') + '</select></div>' +
      '</div>' +
      '<div class="field"><label for="q_opts_' + i + '">선택지 <span class="opt">선택형일 때만</span></label><input class="input js-q-options" id="q_opts_' + i + '" value="' + esc(optsText) + '" placeholder="쉼표(,)로 구분 — 예: 숙식 신청, 당일 통학"></div>' +
      '<label class="check-inline"><input type="checkbox" class="js-q-required"' + (q.required ? ' checked' : '') + '><span>필수 문항</span></label>' +
    '</div>';
  }

  function syncEduFormFromDom() {
    var d = A.ui.eduForm;
    if (!d || !$('eduForm')) return;
    d.series = val('ef_series'); d.title = val('ef_title'); d.hanja = val('ef_hanja');
    d.startDate = val('ef_startDate'); d.startTime = val('ef_startTime'); d.endDate = val('ef_endDate'); d.endTime = val('ef_endTime');
    d.intro = val('ef_intro'); d.target = val('ef_target'); d.capacity = val('ef_capacity'); d.fee = val('ef_fee');
    d.bankInfo = val('ef_bankInfo'); d.location = val('ef_location'); d.contact = val('ef_contact'); d.status = val('ef_status');
    if (A.ui.eduFormMode === 'new') d.id = val('ef_id');
    d.teacher = { name: val('ef_tName'), role: val('ef_tRole'), bio: val('ef_tBio'), books: val('ef_tBooks') };
    d.program = B.$$('.day-edit-block', $('eduForm')).map(function (blk) {
      var dateEl = blk.querySelector('.js-day-date');
      var items = B.$$('.js-lesson-input', blk).map(function (inp) { return inp.value; });
      return { date: dateEl ? dateEl.value : '', items: items };
    });
    if (A.ui.posterMode === 'none') d.poster = '';
    else if (A.ui.posterMode === 'url') d.poster = val('ef_posterUrl').trim();
  }

  function syncQuestionsFromDom() {
    var box = $('qBuilder');
    if (!box) return;
    var d = ensureQDraft();
    B.$$('.q-item', box).forEach(function (item) {
      var idx = Number(item.dataset.idx);
      if (!d[idx]) return;
      var label = item.querySelector('.js-q-label');
      var type = item.querySelector('.js-q-type');
      var opts = item.querySelector('.js-q-options');
      var req = item.querySelector('.js-q-required');
      if (label) d[idx].label = label.value;
      if (type) d[idx].type = type.value;
      if (opts) d[idx].options = String(opts.value || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      if (req) d[idx].required = !!req.checked;
    });
  }

  function updateEduPreview() {
    var el = $('eduPreview');
    if (!el) return;
    el.innerHTML = previewLineHtml({ startDate: val('ef_startDate'), startTime: val('ef_startTime'), endDate: val('ef_endDate'), endTime: val('ef_endTime') });
  }

  function eduNew() {
    A.ui.eduForm = blankEdu();
    A.ui.eduFormMode = 'new';
    A.ui.qDraft = [];
    A.ui.posterMode = 'none';
    renderTab();
    var t = $('eduForm'); if (t) t.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function eduDuplicate() {
    if (!A.edu) return;
    var d = cloneEduForForm(A.edu);
    d.id = '';
    if (d.status === 'open' || d.status === 'ended') d.status = 'upcoming';
    A.ui.eduForm = d;
    A.ui.eduFormMode = 'new';
    A.ui.qDraft = sortedQuestions().map(function (q) { return { id: '', label: q.label, type: q.type, options: (q.options || []).slice(), required: !!q.required }; });
    A.ui.posterMode = d.poster ? (/^data:/.test(d.poster) ? 'upload' : 'url') : 'none';
    renderTab();
    B.toast('교육 정보를 복제했습니다. 새 교육 ID와 일정을 바꿔 주세요.');
    var t = $('eduForm'); if (t) t.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function eduReset() {
    A.ui.eduForm = null;
    A.ui.eduFormMode = A.edu ? 'edit' : 'new';
    A.ui.qDraft = null;
    A.ui.posterMode = A.edu && A.edu.poster ? (/^data:/.test(A.edu.poster) ? 'upload' : 'url') : 'none';
    renderTab();
  }
  function copyEduLink() {
    var id = A.ui.eduFormMode === 'new' ? (A.ui.eduForm && A.ui.eduForm.id) : (A.edu && A.edu.id);
    if (!id) { B.toast('교육 ID를 먼저 입력해 주세요.', true); return; }
    var url = location.origin + '/?edu=' + encodeURIComponent(id);
    B.copyWithToast(url, '신청 링크를 복사했습니다: ' + url);
  }

  function eduSave() {
    syncEduFormFromDom();
    var d = A.ui.eduForm;
    var isNew = A.ui.eduFormMode === 'new';
    if (isNew && !String(d.id || '').trim()) {
      B.toast('교육 ID를 입력해 주세요. (예: josaseon2027)', true);
      var idEl = $('ef_id'); if (idEl) idEl.focus();
      return;
    }
    var payloadEdu = {
      id: String(d.id || '').trim(), series: d.series, title: d.title, hanja: d.hanja,
      startDate: d.startDate, startTime: d.startTime, endDate: d.endDate, endTime: d.endTime,
      intro: d.intro, target: d.target, capacity: d.capacity, fee: d.fee,
      bankInfo: d.bankInfo, location: d.location, contact: d.contact,
      poster: A.ui.posterMode === 'none' ? '' : String(d.poster || '').trim(),
      status: d.status, program: d.program, teacher: d.teacher
    };
    var pendingQ = null;
    if (isNew && A.ui.qDraft && A.ui.qDraft.length) {
      syncQuestionsFromDom();
      pendingQ = clone(A.ui.qDraft);
    }
    var btn = $('eduSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = '저장 중...'; }
    B.callApi('saveEducation', { token: A.token, eduId: isNew ? '' : A.edu.id, education: payloadEdu }).then(function (res) {
      if (!res.ok) {
        if (btn) { btn.disabled = false; btn.textContent = isNew ? '새 교육 저장' : '저장'; }
        B.toast(res.message || '교육을 저장하지 못했습니다.', true);
        return;
      }
      var savedId = res.education.id;
      var afterQ = function () {
        B.toast(isNew ? '새 교육을 만들었습니다.' : '교육 정보를 저장했습니다.');
        A.eduId = savedId;
        A.ui.eduForm = null; A.ui.qDraft = null;
        loadAdmin(savedId);
      };
      if (pendingQ && pendingQ.length) {
        B.callApi('saveQuestions', { token: A.token, eduId: savedId, questions: pendingQ }).then(function (r2) {
          if (!r2.ok) B.toast('교육은 저장했지만 추가 문항은 저장하지 못했습니다: ' + (r2.message || ''), true);
          afterQ();
        });
      } else {
        afterQ();
      }
    });
  }

  function onPosterFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { B.toast('이미지 파일만 올릴 수 있습니다.', true); return; }
    if (file.size > 5 * 1024 * 1024) { B.toast('이미지가 5MB를 넘습니다.', true); return; }
    var d = ensureEduDraft();
    function attempt(maxW, q) {
      resizeImageFile(file, maxW, q).then(function (dataUrl) {
        return B.callApi('uploadPoster', { token: A.token, dataUrl: dataUrl, fileName: file.name }).then(function (res) {
          if (res.ok) {
            d.poster = res.url; A.ui.posterMode = 'upload';
            B.toast('포스터 이미지를 올렸습니다. 저장을 눌러 적용해 주세요.');
            syncEduFormFromDom();
            renderTab();
            return;
          }
          if (A.mode === 'demo' && maxW > 480) { attempt(480, 0.6); return; }
          B.toast(res.message || '포스터를 올리지 못했습니다.', true);
        });
      }).catch(function (err) { B.toast((err && err.message) || '이미지를 읽지 못했습니다.', true); });
    }
    attempt(1200, 0.82);
  }

  function resizeImageFile(file, maxW, quality) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          var type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          var out = c.toDataURL(type, quality);
          if (type === 'image/jpeg' && out.length > 700000) out = c.toDataURL('image/jpeg', 0.6);
          resolve(out);
        };
        img.onerror = function () { reject(new Error('이미지를 읽지 못했습니다.')); };
        img.src = reader.result;
      };
      reader.onerror = function () { reject(new Error('파일을 읽지 못했습니다.')); };
      reader.readAsDataURL(file);
    });
  }

  function saveQuestions() {
    syncQuestionsFromDom();
    var qd = ensureQDraft();
    if (A.ui.eduFormMode === 'new' || !A.edu) { B.toast('교육을 먼저 저장해 주세요.', true); return; }
    var btn = $('qSaveBtn'); if (btn) { btn.disabled = true; btn.textContent = '저장 중...'; }
    syncEduFormFromDom();
    B.callApi('saveQuestions', { token: A.token, eduId: A.edu.id, questions: qd }).then(function (res) {
      if (!res.ok) {
        if (btn) { btn.disabled = false; btn.textContent = '문항 저장'; }
        B.toast(res.message || '추가 문항을 저장하지 못했습니다.', true);
        return;
      }
      A.questions = res.questions || [];
      A.ui.qDraft = null;
      B.toast('추가 문항을 저장했습니다. (' + A.questions.length + '개)');
      renderTab();
    });
  }

  // ---------------------------------------------------------------------------
  // ⑧ 계정·설정 (관리자 전용)
  // ---------------------------------------------------------------------------

  function renderSettings() {
    var s = A.settings || {};
    var h = tabHead('계정·설정');
    var u = A.user || {};
    /* [v2.5] 갱신·비번·로그아웃 버튼이 모바일 상단에서 빠진 자리 — 설정 탭 맨 위 [내 계정] */
    h += '<div class="card panel"><div class="panel__title">내 계정</div>' +
      '<p class="panel__desc">' + esc(u.name || '') + (u.id ? ' (' + esc(u.id) + ')' : '') + (u.role ? ' · ' + esc(u.role) : '') + '</p>' +
      '<div class="account-actions">' +
        '<button type="button" class="btn btn--ghost" data-act="refresh-now">새로고침</button>' +
        '<button type="button" class="btn btn--ghost" data-act="change-pw">비밀번호 변경</button>' +
        '<button type="button" class="btn btn--ghost" data-act="logout-now">로그아웃</button>' +
      '</div></div>';
    h += '<div class="card panel"><div class="panel__title">기관 설정</div>' +
      '<div class="form-grid">' +
        '<div class="field"><label for="setOrg">사찰·기관명 <span class="req">필수</span></label><input class="input" id="setOrg" maxlength="40" value="' + esc(s.orgName || '') + '"></div>' +
        '<div class="field"><label for="setContact">기본 문의처</label><input class="input" id="setContact" maxlength="60" value="' + esc(s.defaultContact || '') + '">' + (s.defaultContact ? '<p class="field-hint">' + B.telLink(s.defaultContact) + '</p>' : '') + '</div>' +
      '</div>' +
      '<div class="field"><label for="setIntro">앱 소개문</label><textarea class="textarea" id="setIntro" maxlength="400">' + esc(s.appIntro || '') + '</textarea></div>' +
      '<button type="button" class="btn" data-act="settings-save">저장</button></div>';

    h += '<div class="card panel"><div class="panel__title">연결 상태</div>' +
      '<div class="status-kv">' +
        '<div class="status-kv__item"><b>저장 위치</b><span>' + esc(B.serverLabel()) + '</span></div>' +
        '<div class="status-kv__item"><b>교육</b><span>' + A.educations.length + '개</span></div>' +
        '<div class="status-kv__item"><b>계정</b><span>' + A.accounts.length + '개</span></div>' +
      '</div>' +
      (B.hasServer()
        ? '<p class="panel__desc">' + esc(B.serverLabel()) + '로 연결되어 있습니다. ' + (A.sheetUrl ? '<a class="link" href="' + esc(A.sheetUrl) + '" target="_blank" rel="noopener">시트 열기</a>' : '') + '</p>'
        : '<p class="panel__desc">체험 모드입니다. 이 브라우저에만 저장됩니다.</p>' +
          '<button type="button" class="btn btn--gray" data-act="demo-reset">체험 모드 초기화</button>') +
      '</div>';

    h += '<div class="card panel"><div class="panel__head"><div><div class="panel__title">관리자·직원 계정</div></div>' +
      '<button type="button" class="btn" data-act="acc-new">계정 추가</button></div>';
    if (!A.accounts.length) h += '<div class="notice">표시할 계정이 없습니다.</div>';
    A.accounts.forEach(function (a) {
      h += '<div class="acc-row"><div class="acc-row__main"><span class="acc-row__id">' + esc(a.id) + '</span><span class="acc-row__name">' + esc(a.name) + '</span>' +
        '<span class="badge ' + (a.role === '관리자' ? 'badge--open' : 'badge--gray') + '">' + esc(a.role) + '</span>' +
        (a.active ? '' : '<span class="badge badge--gray">사용 중지</span>') +
        '<span class="muted" style="font-size:0.9rem">' + (a.lastLogin ? '최근 로그인 ' + esc(a.lastLogin) : '로그인 기록 없음') + '</span></div>' +
        '<div class="acc-row__actions">' +
          '<button type="button" class="btn btn--ghost btn--sm" data-act="acc-edit" data-id="' + esc(a.id) + '">수정</button>' +
          '<button type="button" class="btn btn--ghost btn--sm" data-act="acc-reset" data-id="' + esc(a.id) + '">초기화</button>' +
          '<button type="button" class="btn ' + (a.active ? 'btn--gray' : 'btn--green') + ' btn--sm" data-act="acc-toggle" data-id="' + esc(a.id) + '" data-active="' + (a.active ? '1' : '0') + '">' + (a.active ? '중지' : '사용') + '</button>' +
        '</div></div>';
    });
    h += '</div>';
    return h;
  }

  function saveSettings() {
    var settings = { orgName: val('setOrg').trim(), defaultContact: val('setContact').trim(), appIntro: val('setIntro').trim() };
    if (!settings.orgName) { B.toast('사찰·기관명을 입력해 주세요.', true); $('setOrg').focus(); return; }
    B.callApi('saveSettings', { token: A.token, settings: settings }).then(function (res) {
      if (!res.ok) { B.toast(res.message || '설정을 저장하지 못했습니다.', true); return; }
      A.settings = res.settings;
      updateChrome();
      B.toast('설정을 저장했습니다.');
    });
  }

  function openAccountModal(mode, acc) {
    var title = mode === 'new' ? '계정 추가' : (mode === 'edit' ? '계정 수정 — ' + acc.id : '비밀번호 초기화 — ' + acc.id);
    var body = '';
    if (mode === 'new') {
      body = '<div class="field"><label for="accId">아이디</label><input class="input" id="accId" maxlength="20" placeholder="2~20자 영문·숫자·한글"></div>' +
        '<div class="field"><label for="accName">이름</label><input class="input" id="accName" maxlength="30" placeholder="예: 사무국"></div>' +
        '<div class="field"><label for="accRole">역할</label><select class="select" id="accRole"><option value="직원">직원</option><option value="관리자">관리자</option></select></div>' +
        '<div class="field"><label for="accPw">초기 비밀번호 (6자 이상)</label><input class="input" id="accPw" type="text" autocomplete="off" placeholder="6자 이상"></div>';
    } else if (mode === 'edit') {
      body = '<div class="field"><label for="accName">이름</label><input class="input" id="accName" maxlength="30" value="' + esc(acc.name) + '"></div>' +
        '<div class="field"><label for="accRole">역할</label><select class="select" id="accRole"><option value="직원"' + (acc.role === '직원' ? ' selected' : '') + '>직원</option><option value="관리자"' + (acc.role === '관리자' ? ' selected' : '') + '>관리자</option></select></div>';
    } else {
      body = '<div class="field"><label for="accPw">새 비밀번호 (6자 이상)</label><input class="input" id="accPw" type="text" autocomplete="off" placeholder="6자 이상"></div>' +
        '<div class="field"><label for="accPw2">새 비밀번호 한 번 더</label><input class="input" id="accPw2" type="text" autocomplete="off"></div>';
    }
    B.openModal({
      title: title, body: body,
      actions: [
        { label: '취소', cls: 'btn--ghost', onClick: B.closeModal },
        { label: mode === 'reset' ? '초기화' : '저장', cls: '', id: 'accModalOk' }
      ],
      onOpen: function (root) {
        var ok = root.querySelector('#accModalOk');
        if (ok) ok.addEventListener('click', function () {
          var p = { token: A.token };
          var action = '';
          if (mode === 'new') {
            p.id = val('accId').trim(); p.name = val('accName').trim(); p.role = val('accRole'); p.password = val('accPw');
            action = 'createAccount';
          } else if (mode === 'edit') {
            p.id = acc.id; p.name = val('accName').trim(); p.role = val('accRole');
            action = 'updateAccount';
          } else {
            p.id = acc.id; p.newPassword = val('accPw');
            if (val('accPw') !== val('accPw2')) { B.toast('새 비밀번호가 서로 다릅니다.', true); return; }
            action = 'resetPassword';
          }
          B.closeModal();
          B.callApi(action, p).then(function (res) {
            if (!res.ok) { B.toast(res.message || '처리하지 못했습니다.', true); return; }
            B.toast(mode === 'new' ? '계정을 추가했습니다.' : (mode === 'edit' ? '계정을 수정했습니다.' : '비밀번호를 초기화했습니다.'));
            refreshAll();
          });
        });
      }
    });
  }

  function toggleAccount(acc, active) {
    B.confirmModal({
      title: active ? '계정 사용' : '계정 중지',
      body: '<p><b>' + esc(acc.id) + '</b> (' + esc(acc.name) + ') 계정을 ' + (active ? '다시 사용하도록 되돌리시겠습니까?' : '사용 중지하시겠습니까?') + '</p>',
      okLabel: active ? '사용' : '중지', okCls: active ? 'btn--green' : 'btn--gray', cancelLabel: '닫기'
    }).then(function (ok) {
      if (!ok) return;
      B.callApi('toggleAccount', { token: A.token, id: acc.id, active: active }).then(function (res) {
        if (!res.ok) { B.toast(res.message || '처리하지 못했습니다.', true); return; }
        B.toast(active ? '계정을 다시 사용하도록 했습니다.' : '계정을 사용 중지했습니다.');
        refreshAll();
      });
    });
  }

  function demoReset() {
    B.confirmModal({
      title: '체험 모드 초기화',
      body: '<p>이 브라우저에 저장된 체험용 자료를 모두 지우고 처음 상태로 되돌립니다.</p>',
      okLabel: '초기화', okCls: 'btn--rose-soft', cancelLabel: '닫기'
    }).then(function (ok) {
      if (!ok) return;
      if (window.BEA_DEMO && typeof window.BEA_DEMO.reset === 'function') window.BEA_DEMO.reset();
      A.token = '';
      try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* 무시 */ }
      resetStateForLogout();
      showLogin();
      B.toast('체험 모드 데이터를 처음 상태로 되돌렸습니다.');
    });
  }

  function openChangePassword() {
    B.openModal({
      title: '비밀번호 변경',
      body: '<div class="field"><label for="cpCur">현재 비밀번호</label><input class="input" id="cpCur" type="password" autocomplete="current-password"></div>' +
        '<div class="field"><label for="cpNew">새 비밀번호 (6자 이상)</label><input class="input" id="cpNew" type="password" autocomplete="new-password"></div>' +
        '<div class="field"><label for="cpNew2">새 비밀번호 한 번 더</label><input class="input" id="cpNew2" type="password" autocomplete="new-password"></div>',
      actions: [
        { label: '취소', cls: 'btn--ghost', onClick: B.closeModal },
        { label: '변경', cls: '', id: 'cpOkBtn' }
      ],
      onOpen: function (root) {
        var ok = root.querySelector('#cpOkBtn');
        if (ok) ok.addEventListener('click', function () {
          if (val('cpNew') !== val('cpNew2')) { B.toast('새 비밀번호가 서로 다릅니다.', true); return; }
          if (val('cpNew').length < 6) { B.toast('새 비밀번호는 6자 이상으로 정해 주세요.', true); return; }
          spendChangePassword(val('cpCur'), val('cpNew'));
        });
      }
    });
  }
  function spendChangePassword(cur, nw) {
    B.callApi('changePassword', { token: A.token, currentPassword: cur, newPassword: nw }).then(function (res) {
      if (!res.ok) { B.toast(res.message || '비밀번호를 바꾸지 못했습니다.', true); return; }
      B.closeModal();
      B.toast('비밀번호를 바꿨습니다.');
    });
  }

  // ---------------------------------------------------------------------------
  // 탭 안쪽 이벤트 (위임)
  // ---------------------------------------------------------------------------

  function onTabClick(e) {
    if (e.target.closest('a.tel')) return;
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.dataset.act;

    if (act === 'go-tab') { goTab(el.dataset.tab); }
    else if (act === 'go-tab-filter') { A.ui.statusFilter = el.dataset.filter || 'all'; A.ui.search = ''; goTab(el.dataset.tab || 'list'); }
    else if (act === 'sort') {
      var k = el.dataset.sort;
      if (A.ui.sortKey === k) A.ui.sortDir = A.ui.sortDir === 'asc' ? 'desc' : 'asc';
      else { A.ui.sortKey = k; A.ui.sortDir = 'asc'; }
      if (A.tab === 'list') { refreshListResults(); }
      else if (A.tab === 'bydate') renderTab();
    }
    else if (act === 'filter') { A.ui.statusFilter = el.dataset.filter; renderTab(); }
    else if (act === 'set-pay') { var ap = appByKey(el.dataset.no); if (ap) setPaymentStatus(ap.appNo, el.dataset.status); }
    else if (act === 'open-detail') { var ad = appByKey(el.dataset.no); if (ad) openDetail(ad); }
    else if (act === 'toggle-date') {
      var d = el.dataset.date;
      A.ui.openDate = (A.ui.openDate === d) ? null : d;
      renderTab();
    }
    else if (act === 'promote-wait') { var wp = waitByKey(el.dataset.no); if (wp) promoteWait(wp.waitNo); }
    else if (act === 'wait-contact-toggle') {
      var wct = waitByKey(el.dataset.no);
      if (wct) setWaitContact(wct.waitNo, wct.status !== '연락완료');
    }
    else if (act === 'remove-wait') { var wr = waitByKey(el.dataset.no); if (wr) removeWait(wr.waitNo); }
    else if (act === 'save-wait-memo') { var wm = waitByKey(el.dataset.no); if (wm) saveWaitMemo(wm.waitNo, el.dataset.no); }
    else if (act === 'refund-done') { var cr = cancelByKey(el.dataset.no); if (cr) confirmRefund(cr.cancelNo); }
    else if (act === 'open-report') { openReport(); }
    else if (act === 'download-pdf') { downloadReportPdf(); }
    else if (act === 'print-report') { openReport(); setTimeout(printReport, 250); }
    else if (act === 'save-html') { saveReportHtml(); }
    else if (act === 'download-xlsx') { downloadXlsx(); }
    else if (act === 'download-csv') { downloadCsv(); }
    else if (act === 'edu-new') { eduNew(); }
    else if (act === 'edu-dup') { eduDuplicate(); }
    else if (act === 'edu-reset') { eduReset(); }
    else if (act === 'edu-save') { eduSave(); }
    else if (act === 'copy-link') { copyEduLink(); }
    else if (act === 'day-add') { syncEduFormFromDom(); A.ui.eduForm.program.push({ date: '', items: [''] }); renderTab(); }
    else if (act === 'day-del') {
      syncEduFormFromDom();
      var di = Number(el.dataset.day);
      A.ui.eduForm.program.splice(di, 1);
      if (!A.ui.eduForm.program.length) A.ui.eduForm.program.push({ date: '', items: [''] });
      renderTab();
    }
    else if (act === 'lesson-add') {
      syncEduFormFromDom();
      var li = Number(el.dataset.day);
      A.ui.eduForm.program[li].items.push('');
      renderTab();
    }
    else if (act === 'lesson-del') {
      syncEduFormFromDom();
      var lj = Number(el.dataset.day), lk = Number(el.dataset.idx);
      var items = A.ui.eduForm.program[lj].items;
      items.splice(lk, 1);
      if (!items.length) items.push('');
      renderTab();
    }
    else if (act === 'poster-apply') {
      syncEduFormFromDom();
      var u = String(A.ui.eduForm.poster || '').trim();
      if (u && !B.safeUrl(u)) { B.toast('http(s)로 시작하는 이미지 주소를 입력해 주세요.', true); return; }
      renderTab();
    }
    else if (act === 'q-add') {
      syncQuestionsFromDom(); syncEduFormFromDom();
      ensureQDraft().push({ label: '', type: 'text', options: [], required: false });
      renderTab();
    }
    else if (act === 'q-del') {
      syncQuestionsFromDom(); syncEduFormFromDom();
      ensureQDraft().splice(Number(el.dataset.idx), 1);
      renderTab();
    }
    else if (act === 'q-up') {
      syncQuestionsFromDom(); syncEduFormFromDom();
      var qu = Number(el.dataset.idx); var arr = ensureQDraft();
      if (qu > 0) { var t = arr[qu - 1]; arr[qu - 1] = arr[qu]; arr[qu] = t; }
      renderTab();
    }
    else if (act === 'q-down') {
      syncQuestionsFromDom(); syncEduFormFromDom();
      var qd = Number(el.dataset.idx); var arr2 = ensureQDraft();
      if (qd < arr2.length - 1) { var t2 = arr2[qd + 1]; arr2[qd + 1] = arr2[qd]; arr2[qd] = t2; }
      renderTab();
    }
    else if (act === 'q-save') { saveQuestions(); }
    else if (act === 'settings-save') { saveSettings(); }
    else if (act === 'acc-new') { openAccountModal('new'); }
    else if (act === 'acc-edit') { var a1 = A.accounts.filter(function (x) { return x.id === el.dataset.id; })[0]; if (a1) openAccountModal('edit', a1); }
    else if (act === 'acc-reset') { var a2 = A.accounts.filter(function (x) { return x.id === el.dataset.id; })[0]; if (a2) openAccountModal('reset', a2); }
    else if (act === 'acc-toggle') { var a3 = A.accounts.filter(function (x) { return x.id === el.dataset.id; })[0]; if (a3) toggleAccount(a3, el.dataset.active !== '1'); }
    else if (act === 'refresh-now') { refreshAll().then(function () { B.toast('최신 내용으로 새로고침했습니다.'); }); }
    else if (act === 'change-pw') { openChangePassword(); }
    else if (act === 'logout-now') { doLogout(); }
    else if (act === 'demo-reset') { demoReset(); }
  }

  function onTabInput(e) {
    if (e.target && e.target.id === 'admSearch') {
      A.ui.search = e.target.value;
      refreshListResults();
    }
  }

  function onTabChange(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'admSearch') { A.ui.search = t.value; refreshListResults(); return; }
    if (t.dataset && t.dataset.act === 'wait-contact') { var wc = waitByKey(t.dataset.no); if (wc) setWaitContact(wc.waitNo, t.checked); return; }
    if (t.id === 'xlsxExclude') { A.ui.exportNoRefund = t.checked; renderTab(); return; }
    if (t.name === 'posterMode') {
      syncEduFormFromDom();
      var prev = A.ui.posterMode;
      A.ui.posterMode = t.value;
      if (t.value === 'none') { A.ui.eduForm.poster = ''; }
      else if (t.value === 'url' && prev === 'none') { A.ui.eduForm.poster = ''; }
      renderTab();
      return;
    }
    if (t.id === 'ef_posterFile') {
      var f = t.files && t.files[0];
      if (f) onPosterFile(f);
      return;
    }
    if (t.id === 'ef_startDate' || t.id === 'ef_startTime' || t.id === 'ef_endDate' || t.id === 'ef_endTime') {
      updateEduPreview();
    }
    if (t.id === 'ef_contact') {
      syncEduFormFromDom();
      renderTab();
    }
  }

  // 시작
  init();
})();
