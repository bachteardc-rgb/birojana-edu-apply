/* 비로자나 교육신청앱 — 관리자 화면
   현황 · 신청명단 · 날짜별 입금 · 대기자 · 취소·환불 · PDF·엑셀 · 교육관리 · 계정·설정 */
(function () {
  'use strict';

  var B = window.BEA;
  var TOKEN_KEY = 'bea_admin_token';

  function $(id) { return document.getElementById(id); }
  function val(id) { var el = $(id); return el ? String(el.value || '') : ''; }
  function esc(s) { return B.esc(s); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  var A = {
    token: '', user: null, settings: {}, educations: [], accounts: [], mode: 'demo', sheetUrl: '',
    eduId: null, edu: null, apps: [], waits: [], cancels: [], questions: [],
    tab: 'dash',
    ui: {
      search: '', statusFilter: 'all', sortKey: 'appNo', sortDir: 'asc', openDate: null,
      eduForm: null, eduFormMode: 'edit', posterMode: 'none', qDraft: null,
      exportNoRefund: true, reportSheetHtml: ''
    }
  };

  var els = {};
  var bound = false;

  // ---------------------------------------------------------------------------
  // 시작 · 로그인
  // ---------------------------------------------------------------------------

  function init() {
    els.adminTop = $('adminTop'); els.loginView = $('loginView'); els.staffView = $('staffView');
    els.tabs = $('tabs'); els.tabContent = $('tabContent'); els.eduSelect = $('eduSelect');

    B.bindFontToggle();

    $('loginForm').addEventListener('submit', onLoginSubmit);
    $('refreshBtn').addEventListener('click', function () { refreshAll().then(function () { B.toast('최신 내용으로 새로고침했습니다.'); }); });
    $('logoutBtn').addEventListener('click', doLogout);
    $('pwBtn').addEventListener('click', openChangePassword);
    els.eduSelect.addEventListener('change', function () { switchEdu(els.eduSelect.value); });

    $('reportCloseBtn').addEventListener('click', closeReport);
    $('reportPrintBtn').addEventListener('click', printReport);
    $('reportSaveHtmlBtn').addEventListener('click', saveReportHtml);

    els.tabs.addEventListener('click', function (e) {
      var t = e.target.closest('[data-tab]');
      if (!t) return;
      goTab(t.dataset.tab);
    });
    els.tabContent.addEventListener('click', onTabClick);
    els.tabContent.addEventListener('input', onTabInput);
    els.tabContent.addEventListener('change', onTabChange);

    try { A.token = sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { A.token = ''; }
    if (A.token) {
      loadAdmin().then(function () { if (!A.user) showLogin(); });
    } else {
      showLogin();
    }
  }

  function showLogin() {
    A.user = null;
    els.adminTop.hidden = true; els.staffView.hidden = true; els.loginView.hidden = false;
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
      try { sessionStorage.setItem(TOKEN_KEY, A.token); } catch (e1) { /* 무시 */ }
      $('loginPw').value = '';
      loadAdmin();
    });
  }

  function doLogout() {
    var t = A.token;
    B.callApi('logout', { token: t }).then(function () {
      A.token = '';
      try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* 무시 */ }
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

  function handleAuthExpired() {
    A.token = '';
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* 무시 */ }
    resetStateForLogout();
    showLogin();
    B.toast('로그인이 만료되었습니다. 다시 로그인해 주세요.', true);
  }

  // ---------------------------------------------------------------------------
  // 자료 불러오기
  // ---------------------------------------------------------------------------

  function loadAdmin(preferEduId) {
    return B.callApi('getAdminData', { token: A.token }).then(function (res) {
      if (!res.ok) {
        if (res.code === 'AUTH' || res.code === 'FORBIDDEN') { handleAuthExpired(); return; }
        B.toast(res.message || '관리 자료를 불러오지 못했습니다.', true);
        return;
      }
      A.user = res.user; A.settings = res.settings || {}; A.educations = res.educations || [];
      A.accounts = res.accounts || []; A.mode = res.mode || 'demo'; A.sheetUrl = res.sheetUrl || '';
      if (preferEduId) A.eduId = preferEduId;
      if (!A.eduId || !A.educations.some(function (e) { return e.id === A.eduId; })) {
        A.eduId = A.educations.length ? A.educations[0].id : null;
      }
      els.loginView.hidden = true; els.adminTop.hidden = false; els.staffView.hidden = false;
      updateChrome();
      return loadEdu();
    });
  }

  function loadEdu() {
    if (!A.eduId) {
      A.edu = null; A.apps = []; A.waits = []; A.cancels = []; A.questions = [];
      A.ui.eduForm = null; A.ui.qDraft = null; A.ui.openDate = null;
      renderTabs(); renderTab();
      return Promise.resolve();
    }
    return B.callApi('getEduData', { token: A.token, eduId: A.eduId }).then(function (res) {
      if (!res.ok) {
        if (res.code === 'AUTH' || res.code === 'FORBIDDEN') { handleAuthExpired(); return; }
        B.toast(res.message || '교육 자료를 불러오지 못했습니다.', true);
        return;
      }
      A.edu = res.education; A.apps = res.applications || []; A.waits = res.waitlist || [];
      A.cancels = res.cancels || []; A.questions = res.questions || [];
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
    document.title = '비로자나 교육신청앱 · 관리';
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
  // 탭
  // ---------------------------------------------------------------------------

  function tabsFor() {
    var list = [
      { id: 'dash', label: '현황' },
      { id: 'list', label: '신청명단' },
      { id: 'bydate', label: '날짜별 입금' },
      { id: 'wait', label: '대기자' },
      { id: 'cancel', label: '취소·환불' },
      { id: 'export', label: 'PDF·엑셀' }
    ];
    if (A.user && A.user.role === '관리자') {
      list.push({ id: 'edu', label: '교육관리' });
      list.push({ id: 'settings', label: '계정·설정' });
    }
    return list;
  }

  function pendingRefundCount() {
    return A.cancels.filter(function (c) { return c.status === '환불대기'; }).length;
  }

  function renderTabs() {
    var tabs = tabsFor();
    if (!tabs.some(function (t) { return t.id === A.tab; })) A.tab = 'dash';
    var pending = pendingRefundCount();
    els.tabs.innerHTML = tabs.map(function (t) {
      var on = A.tab === t.id;
      var badge = (t.id === 'cancel' && pending > 0) ? '<span class="tab__badge">' + pending + '</span>' : '';
      return '<button type="button" class="tab' + (on ? ' is-active' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-tab="' + t.id + '">' + esc(t.label) + badge + '</button>';
    }).join('');
  }

  function goTab(id) {
    A.tab = id;
    renderTabs();
    renderTab();
    var top = els.tabs.offsetTop - 4;
    if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
  }

  function renderTab() {
    var tabs = tabsFor();
    if (!tabs.some(function (t) { return t.id === A.tab; })) A.tab = 'dash';
    var html = '';
    if (!A.edu && A.tab !== 'settings' && A.tab !== 'edu') {
      html = tabHead('교육이 없습니다', '아직 등록된 교육이 없습니다. 교육관리 탭에서 새 교육을 만들어 주세요.');
    } else if (A.tab === 'dash') html = renderDash();
    else if (A.tab === 'list') html = renderList();
    else if (A.tab === 'bydate') html = renderByDate();
    else if (A.tab === 'wait') html = renderWait();
    else if (A.tab === 'cancel') html = renderCancel();
    else if (A.tab === 'export') html = renderExport();
    else if (A.tab === 'edu') html = renderEdu();
    else if (A.tab === 'settings') html = renderSettings();
    els.tabContent.innerHTML = html;
    if (A.tab === 'export') warmSheetJs();
  }

  function tabHead(title, desc) {
    return '<div class="tab-head"><div><h2 class="tab-title">' + esc(title) + '</h2>' + (desc ? '<p class="tab-desc">' + esc(desc) + '</p>' : '') + '</div></div>';
  }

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

  function renderDash() {
    var edu = A.edu;
    var apps = A.apps, cancels = A.cancels, waits = A.waits;
    var paid = apps.filter(function (a) { return a.status === '납부확인'; });
    var unpaid = apps.filter(function (a) { return a.status === '미납'; });
    var pending = cancels.filter(function (c) { return c.status === '환불대기'; }).length;
    var refunded = cancels.filter(function (c) { return c.status === '환불완료'; }).length;
    var activeWaits = waits.filter(function (w) { return w.status === '대기' || w.status === '연락완료'; }).length;
    var confirmed = paid.length + unpaid.length;
    var cap = Number(edu.capacity) || 0;
    var pct = cap ? Math.min(100, Math.round(confirmed / cap * 100)) : 0;

    var h = '<div class="tab-head"><div><h2 class="tab-title">' + esc(edu.title) + ' · 현황</h2>' +
      '<p class="tab-desc">' + esc(B.formatRange(edu).full) + ' · 정원 ' + cap + '명</p></div>' + B.eduStatusBadge(edu.status) + '</div>';

    if (pending > 0) {
      h += '<button type="button" class="alert-banner" data-act="go-tab" data-tab="cancel">' +
        '<span>취소·환불 대기 ' + pending + '건이 있습니다. 환불 계좌를 확인하고 처리해 주세요.</span>' +
        '<span class="alert-banner__go">취소·환불 탭으로 이동 →</span></button>';
    }

    h += '<div class="card progress-row"><div class="progress-row__top"><span class="progress-row__title">정원 현황 (확정 신청 기준)</span>' +
      '<span class="progress-row__nums">' + confirmed + ' / ' + cap + '명 · 잔여 ' + Math.max(0, cap - confirmed) + '석</span></div>' +
      '<div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
      '<p class="progress-row__sub">확정 신청 ' + confirmed + '명 (납부확인 ' + paid.length + ' · 미납 ' + unpaid.length + ') · 대기자 ' + activeWaits + '명 · 취소요청 ' + pending + '건 · 환불완료 ' + refunded + '건</p></div>';

    h += '<div class="stat-grid">' +
      '<button type="button" class="stat-card stat-card--green" data-act="go-tab-filter" data-tab="list" data-filter="납부확인"><span class="stat-card__label">납부확인</span><span class="stat-card__num">' + paid.length + '건</span><span class="stat-card__sub">' + esc(B.won(sumFee(paid))) + '</span></button>' +
      '<button type="button" class="stat-card stat-card--rose" data-act="go-tab-filter" data-tab="list" data-filter="미납"><span class="stat-card__label">미납</span><span class="stat-card__num">' + unpaid.length + '건</span><span class="stat-card__sub">' + esc(B.won(sumFee(unpaid))) + '</span></button>' +
      '<button type="button" class="stat-card stat-card--amber" data-act="go-tab" data-tab="wait"><span class="stat-card__label">대기자</span><span class="stat-card__num">' + activeWaits + '명</span><span class="stat-card__sub">참가자로 올리기 대기</span></button>' +
      '<button type="button" class="stat-card stat-card--gray" data-act="go-tab" data-tab="cancel"><span class="stat-card__label">취소·환불</span><span class="stat-card__num">' + (pending + refunded) + '건</span><span class="stat-card__sub">환불대기 ' + pending + ' · 환불완료 ' + refunded + '</span></button>' +
      '</div>';

    // 최근 신청 5건
    var recent = apps.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }).slice(0, 5);
    h += '<div class="dash-grid">';
    h += '<div class="card dash-card"><div class="dash-card__title"><span>최근 신청 5건</span><button type="button" class="btn btn--ghost btn--sm" data-act="go-tab" data-tab="list">신청명단 보기</button></div>';
    if (!recent.length) h += '<div class="notice">아직 신청이 없습니다.</div>';
    recent.forEach(function (a) {
      h += '<div class="recent-item"><div class="recent-item__main"><span class="recent-item__name">' + esc(a.dharmaName) + '</span>' +
        '<span class="recent-item__meta">' + esc(a.temple) + ' · ' + esc(a.appNo) + '</span></div>' +
        '<div class="recent-item__side">' + telA(a.phone) + B.appBadge(a.status) + '</div></div>';
    });
    h += '</div>';

    var confirmedApps = paid.concat(unpaid);
    h += '<div class="card dash-card"><div class="dash-card__title"><span>세납·법납 분포 <span class="muted" style="font-weight:600;font-size:0.9rem">(확정 신청 ' + confirmedApps.length + '명)</span></span></div>' +
      barChartHtml('세납 (연세)', buckets(confirmedApps, function (a) { return a.birthYear; }, AGE_BUCKETS)) +
      barChartHtml('법납 (수계 햇수)', buckets(confirmedApps, function (a) { return a.ordYear; }, ORD_BUCKETS)) +
      '</div>';
    h += '</div>';
    return h;
  }

  // ---------------------------------------------------------------------------
  // ② 신청명단
  // ---------------------------------------------------------------------------

  function filteredApps() {
    var q = A.ui.search.trim().toLowerCase();
    var qd = B.onlyDigits(q);
    return A.apps.filter(function (a) {
      if (A.ui.statusFilter !== 'all' && a.status !== A.ui.statusFilter) return false;
      if (!q) return true;
      var hay = [a.dharmaName, a.temple, a.phone, a.depositor, a.appNo, a.reason || ''].join(' ').toLowerCase();
      if (hay.indexOf(q) !== -1) return true;
      if (qd.length >= 3 && B.onlyDigits(a.phone).indexOf(qd) !== -1) return true;
      return false;
    });
  }

  function sortApps(list) {
    var k = A.ui.sortKey, dir = A.ui.sortDir === 'asc' ? 1 : -1;
    function v(a) {
      if (k === 'birthYear' || k === 'ordYear' || k === 'fee') return Number(a[k]) || 0;
      var x = a[k];
      return String(x === undefined || x === null ? '' : x);
    }
    return list.slice().sort(function (x, y) {
      var a = v(x), b = v(y);
      if (typeof a === 'number') return ((a - b) * dir) || String(x.appNo).localeCompare(String(y.appNo));
      return (a.localeCompare(b, 'ko') * dir) || String(x.appNo).localeCompare(String(y.appNo));
    });
  }

  function toggleBtnHtml(a) {
    var can = a.status === '미납' || a.status === '납부확인';
    if (!can) return '<button type="button" class="tog tog--gray" disabled aria-label="' + esc(a.status) + '">' + esc(a.status) + '</button>';
    var paid = a.status === '납부확인';
    return '<button type="button" class="tog ' + (paid ? 'tog--green' : 'tog--rose') + '" data-act="toggle-pay" data-no="' + esc(a.appNo) + '" data-paid="' + (paid ? '1' : '0') + '" aria-label="' + (paid ? '납부확인 → 미납으로 바꾸기' : '미납 → 납부확인으로 바꾸기') + '">' + (paid ? '납부확인' : '미납') + '</button>';
  }

  function appsTableHtml(list, withSort) {
    var cols = [
      ['appNo', '접수번호'], ['dharmaName', '법명'], ['birthYear', '세납/법납'], ['temple', '재적사찰'],
      [null, '연락처'], ['depositDate', '입금일자'], ['depositor', '입금자명'], ['fee', '참가비', 'num'], ['status', '상태'], [null, '처리']
    ];
    var head = '<thead><tr>' + cols.map(function (c) {
      if (!c[0] || !withSort) return '<th' + (c[2] ? ' class="' + c[2] + '"' : '') + '>' + c[1] + '</th>';
      var mark = A.ui.sortKey === c[0] ? '<span class="sort-mark">' + (A.ui.sortDir === 'asc' ? '↑' : '↓') + '</span>' : '';
      return '<th class="th-sort' + (c[2] ? ' ' + c[2] : '') + '" data-act="sort" data-sort="' + c[0] + '">' + c[1] + mark + '</th>';
    }).join('') + '</tr></thead>';
    var body = '<tbody>' + list.map(function (a) {
      return '<tr>' +
        '<td class="cell-strong">' + esc(a.appNo) + '</td>' +
        '<td class="cell-strong">' + esc(a.dharmaName) + '</td>' +
        '<td class="nowrap">' + esc(a.birthYear) + ' / ' + esc(a.ordYear) + '</td>' +
        '<td>' + esc(a.temple) + '</td>' +
        '<td>' + telA(a.phone) + '</td>' +
        '<td class="nowrap">' + esc(a.depositDate || '-') + '</td>' +
        '<td>' + esc(a.depositor || '-') + '</td>' +
        '<td class="num">' + esc(B.won(a.fee)) + '</td>' +
        '<td>' + B.appBadge(a.status) + '</td>' +
        '<td><div class="cell-actions">' + toggleBtnHtml(a) + '<button type="button" class="btn btn--ghost btn--sm" data-act="open-detail" data-no="' + esc(a.appNo) + '">상세</button></div></td>' +
      '</tr>';
    }).join('') + '</tbody>';
    return '<table class="tbl">' + head + body + '</table>';
  }

  function appCardHtml(a) {
    return '<div class="data-card">' +
      '<div class="data-card__top"><span class="data-card__name">' + esc(a.dharmaName) + '</span>' + B.appBadge(a.status) + '</div>' +
      '<div class="data-card__row"><b>접수번호</b><span>' + esc(a.appNo) + '</span></div>' +
      '<div class="data-card__row"><b>재적사찰</b><span>' + esc(a.temple) + '</span></div>' +
      '<div class="data-card__row"><b>휴대전화</b><span>' + telA(a.phone) + '</span></div>' +
      '<div class="data-card__row"><b>세납 / 법납</b><span>' + esc(a.birthYear) + ' / ' + esc(a.ordYear) + '</span></div>' +
      '<div class="data-card__row"><b>입금일자 · 입금자명</b><span>' + esc(a.depositDate || '-') + ' · ' + esc(a.depositor || '-') + '</span></div>' +
      '<div class="data-card__row"><b>참가비</b><span>' + esc(B.won(a.fee)) + '</span></div>' +
      '<div class="data-card__actions">' + toggleBtnHtml(a) + '<button type="button" class="btn btn--ghost btn--sm" data-act="open-detail" data-no="' + esc(a.appNo) + '">상세 보기</button></div>' +
    '</div>';
  }

  function appsResultsHtml(list) {
    if (!list.length) return '<div class="notice">조건에 맞는 신청이 없습니다.</div>';
    return '<div class="only-desktop"><div class="table-wrap">' + appsTableHtml(list, true) + '</div></div>' +
      '<div class="only-mobile"><div class="data-cards">' + list.map(appCardHtml).join('') + '</div></div>';
  }

  function renderList() {
    var counts = { all: A.apps.length, '미납': 0, '납부확인': 0, '취소요청': 0, '환불완료': 0 };
    A.apps.forEach(function (a) { if (counts[a.status] !== undefined) counts[a.status] += 1; });
    var filters = [['all', '전체'], ['미납', '미납'], ['납부확인', '납부확인'], ['취소요청', '취소요청'], ['환불완료', '환불완료']];
    var list = sortApps(filteredApps());
    var h = tabHead('신청명단', '법명·재적사찰·전화번호·입금자명·접수번호로 찾을 수 있습니다. 상태 버튼을 누르면 미납 ↔ 납부확인이 바로 바뀝니다.');
    h += '<div class="toolbar">' +
      '<input class="input search-input" id="admSearch" type="search" placeholder="검색: 법명, 재적사찰, 전화번호, 입금자명, 접수번호" value="' + esc(A.ui.search) + '" aria-label="신청명단 검색">' +
      '<div class="chips" role="group" aria-label="상태 고르기">' + filters.map(function (f) {
        var on = A.ui.statusFilter === f[0];
        return '<button type="button" class="chip' + (on ? ' is-active' : '') + '" data-act="filter" data-filter="' + f[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + f[1] + ' ' + counts[f[0]] + '</button>';
      }).join('') + '</div></div>';
    h += '<p class="result-count" id="listCountText" style="margin-bottom:10px">신청 ' + list.length + '건</p>';
    h += '<div id="listResults">' + appsResultsHtml(list) + '</div>';
    return h;
  }

  function refreshListResults() {
    var list = sortApps(filteredApps());
    var c = $('listCountText'); if (c) c.textContent = '신청 ' + list.length + '건';
    var box = $('listResults'); if (box) box.innerHTML = appsResultsHtml(list);
  }

  function openDetail(appNo) {
    var a = findApp(appNo);
    if (!a) return;
    var qs = sortedQuestions();
    var extraHtml = qs.map(function (q) { return kv(q.label + (q.required ? ' (필수)' : ''), extraCell(a, q)); }).join('');
    var body = '';
    body += '<div class="modal-section-title">신청 정보</div><dl class="kv">';
    body += kv('접수번호', a.appNo);
    body += kv('상태', B.appBadge(a.status, true), true);
    body += kv('법명', a.dharmaName);
    body += kv('세납 / 법납', a.birthYear + ' / ' + a.ordYear);
    body += kv('재적사찰', a.temple);
    body += kv('휴대전화', telA(a.phone), true);
    body += kv('참가비', B.feeText(a.fee) + ' (' + B.won(a.fee) + ')');
    body += kv('입금일자', a.depositDate || '');
    body += kv('입금자명', a.depositor || '');
    body += kv('접수일시', a.createdAt);
    if (a.checkedAt) body += kv('납부확인 처리', (a.checkedBy || '') + ' · ' + a.checkedAt);
    if (a.cancelledAt) body += kv('취소요청일시', a.cancelledAt);
    if (a.refundedAt) body += kv('환불완료일시', a.refundedAt);
    body += '</dl>';
    body += '<div class="modal-section-title">수행 이력 · 신청 내용</div><dl class="kv">';
    body += kv('내전 이력', a.jeonHistory || '');
    body += kv('선방·수행이력', a.practiceHistory || '');
    body += kv('교육 신청이유', a.reason || '');
    body += kv('질문', a.question || '');
    body += extraHtml;
    body += '</dl>';
    body += '<div class="modal-section-title">관리자 메모</div>' +
      '<div class="field" style="margin-top:6px"><label for="detailMemo">메모 (내부용)</label><textarea class="textarea" id="detailMemo" maxlength="1000" placeholder="예: 12/26 오전 통화, 입금 확인 예정">' + esc(a.memo || '') + '</textarea></div>';

    var canToggle = a.status === '미납' || a.status === '납부확인';
    var canCancel = a.status === '미납' || a.status === '납부확인';

    B.openModal({
      title: a.dharmaName + ' · ' + a.appNo,
      wide: true,
      body: body,
      onOpen: function (root) {
        var saveBtn = root.querySelector('#detailMemoSave');
        if (saveBtn) saveBtn.addEventListener('click', function () { saveMemo(a.appNo, val('detailMemo')); });
      },
      actions: [
        { label: '닫기', cls: 'btn--ghost', onClick: B.closeModal },
        { label: '메모 저장', cls: 'btn--soft', id: 'detailMemoSave' },
        { label: '수동 취소 처리', cls: 'btn--gray', disabled: !canCancel, onClick: function () { B.closeModal(); manualCancel(a.appNo); } },
        { label: (a.status === '납부확인' ? '미납으로 되돌리기' : '납부확인으로 바꾸기'), cls: (a.status === '납부확인' ? 'btn--rose-soft' : 'btn--green'), disabled: !canToggle, onClick: function () { B.closeModal(); togglePay(a.appNo, a.status !== '납부확인'); } }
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

  function togglePay(appNo, paid) {
    var a = findApp(appNo);
    if (!a) return;
    B.callApi('togglePayment', { token: A.token, eduId: A.eduId, appNo: appNo, paid: paid }).then(function (res) {
      if (!res.ok) { B.toast(res.message || '상태를 바꾸지 못했습니다.', true); refreshAll(); return; }
      B.toast(a.dharmaName + ' · ' + (paid ? '납부확인으로 바꿨습니다.' : '미납으로 바꿨습니다.'));
      refreshAll();
    });
  }

  function manualCancel(appNo) {
    var a = findApp(appNo);
    if (!a) return;
    B.confirmModal({
      title: '수동 취소 처리',
      body: '<p><b>' + esc(a.dharmaName) + '</b> (' + esc(a.appNo) + ', 현재 ' + esc(a.status) + ') 신청을 취소 처리하시겠습니까?</p><p>상태가 <b>취소요청(환불대기)</b>로 바뀌고 취소·환불 탭에 나타납니다.</p>',
      okLabel: '취소 처리', okCls: 'btn--rose-soft', cancelLabel: '닫기'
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
  // ③ 날짜별 입금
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
      var paid = list.filter(function (a) { return a.status === '납부확인'; });
      var unpaid = list.filter(function (a) { return a.status === '미납'; });
      var other = list.filter(function (a) { return a.status !== '납부확인' && a.status !== '미납'; });
      return { date: d, list: list, count: paid.length + unpaid.length, paidCount: paid.length, paidSum: sumFee(paid), unpaidCount: unpaid.length, unpaidSum: sumFee(unpaid), otherCount: other.length };
    });
  }

  function renderByDate() {
    var groups = byDateGroups();
    var h = tabHead('날짜별 입금 현황', '입금일자 기준으로 날짜별 집계를 보여 드립니다. 날짜 줄을 누르면 해당 날짜 건별 목록이 펼쳐지고, 각 건의 미납 ↔ 납부확인을 바로 바꿀 수 있습니다. (취소·환불 건은 집계에서 뺍니다.)');
    if (!groups.length) return h + '<div class="notice">아직 신청이 없습니다.</div>';
    var tPaid = 0, tUnpaid = 0, tCount = 0;
    groups.forEach(function (g) { tPaid += g.paidSum; tUnpaid += g.unpaidSum; tCount += g.count; });

    // PC 표
    h += '<div class="only-desktop"><div class="table-wrap"><table class="tbl"><thead><tr><th>입금일자</th><th class="num">건수</th><th class="num">납부확인</th><th class="num">미납</th><th class="num">합계</th></tr></thead><tbody>';
    groups.forEach(function (g) {
      var open = A.ui.openDate === g.date;
      h += '<tr class="day-agg__row" data-act="toggle-date" data-date="' + esc(g.date) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<td class="cell-strong">' + esc(g.date === '미정' ? '입금일 미정' : g.date) + ' <span class="cell-sub" style="display:inline;margin-left:6px">' + (open ? '접기' : '펼치기') + '</span></td>' +
        '<td class="num">' + g.count + '건' + (g.otherCount ? ' <span class="cell-sub" style="display:inline">(취소·환불 ' + g.otherCount + ')</span>' : '') + '</td>' +
        '<td class="num">' + g.paidCount + '건 · ' + esc(B.won(g.paidSum)) + '</td>' +
        '<td class="num">' + g.unpaidCount + '건 · ' + esc(B.won(g.unpaidSum)) + '</td>' +
        '<td class="num cell-strong">' + esc(B.won(g.paidSum + g.unpaidSum)) + '</td></tr>';
      if (open) {
        h += '<tr class="day-agg__detail"><td colspan="5"><div class="day-agg__detail-inner"><div class="table-wrap">' + appsTableHtml(sortApps(g.list), true) + '</div></div></td></tr>';
      }
    });
    h += '<tr><td class="cell-strong">전체 합계</td><td class="num cell-strong">' + tCount + '건</td><td class="num cell-strong">' + esc(B.won(tPaid)) + '</td><td class="num cell-strong">' + esc(B.won(tUnpaid)) + '</td><td class="num cell-strong">' + esc(B.won(tPaid + tUnpaid)) + '</td></tr>';
    h += '</tbody></table></div></div>';

    // 모바일 카드
    h += '<div class="only-mobile"><div class="data-cards">';
    groups.forEach(function (g) {
      var open = A.ui.openDate === g.date;
      h += '<div class="data-card"><div class="data-card__top"><span class="data-card__name">' + esc(g.date === '미정' ? '입금일 미정' : g.date) + '</span><span class="badge badge--gray">' + g.count + '건</span></div>' +
        '<div class="data-card__row"><b>납부확인</b><span>' + g.paidCount + '건 · ' + esc(B.won(g.paidSum)) + '</span></div>' +
        '<div class="data-card__row"><b>미납</b><span>' + g.unpaidCount + '건 · ' + esc(B.won(g.unpaidSum)) + '</span></div>' +
        '<div class="data-card__row"><b>합계</b><span>' + esc(B.won(g.paidSum + g.unpaidSum)) + '</span></div>' +
        '<div class="data-card__actions"><button type="button" class="btn btn--ghost btn--sm" data-act="toggle-date" data-date="' + esc(g.date) + '">' + (open ? '목록 접기' : '목록 펼치기') + '</button></div>' +
        (open ? '<div class="data-cards" style="margin-top:10px">' + g.list.map(appCardHtml).join('') + '</div>' : '') +
      '</div>';
    });
    h += '</div></div>';
    return h;
  }

  // ---------------------------------------------------------------------------
  // ④ 대기자
  // ---------------------------------------------------------------------------

  function extraKvHtml(obj) {
    var qs = sortedQuestions();
    if (!qs.length) return '';
    return qs.map(function (q) { return kv(q.label, q.type === 'checkbox' ? ((obj || {})[q.id] ? '예' : '아니오') : ((obj || {})[q.id] || '')); }).join('');
  }

  function renderWait() {
    var active = A.waits.filter(function (w) { return w.status === '대기' || w.status === '연락완료'; })
      .sort(function (a, b) { return (Number(a.waitOrder) || 0) - (Number(b.waitOrder) || 0); });
    var inactive = A.waits.filter(function (w) { return !(w.status === '대기' || w.status === '연락완료'); })
      .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });

    var h = tabHead('대기자 명단', '대기 순번대로 보여 드립니다. "참가자로 올리기(승격)"를 누르면 신청명단으로 옮겨지고 상태가 미납으로 바뀌며, 대기 순번이 자동으로 다시 매겨집니다.');
    if (!active.length) h += '<div class="notice">지금 대기 중인 신청이 없습니다.</div>';
    h += '<div class="wait-list">';
    active.forEach(function (w) {
      var contacted = w.status === '연락완료';
      h += '<div class="wait-card">' +
        '<div class="wait-card__top"><span class="wait-order">대기 ' + (w.waitOrder || '-') + '번</span>' +
        '<span class="wait-card__name">' + esc(w.dharmaName) + '</span>' +
        (contacted ? '<span class="badge badge--green">연락완료</span>' : '<span class="badge badge--amber">대기</span>') +
        '<span class="muted" style="font-size:0.9rem">' + esc(w.waitNo) + '</span></div>' +
        '<div class="wait-card__meta">' +
          '<span><b>재적사찰</b>' + esc(w.temple) + '</span>' +
          '<span><b>휴대전화</b>' + telA(w.phone) + '</span>' +
          '<span><b>세납/법납</b>' + esc(w.birthYear) + ' / ' + esc(w.ordYear) + '</span>' +
          '<span><b>신청일시</b>' + esc(w.createdAt) + '</span>' +
        '</div>' +
        '<details class="wait-details"><summary>신청이유 · 질문 · 수행 이력 보기</summary><dl class="kv">' +
          kv('내전 이력', w.jeonHistory || '') + kv('선방·수행이력', w.practiceHistory || '') +
          kv('교육 신청이유', w.reason || '') + kv('질문', w.question || '') + extraKvHtml(w.extra) +
        '</dl></details>' +
        '<div class="wait-card__actions">' +
          '<button type="button" class="btn btn--green" data-act="promote-wait" data-no="' + esc(w.waitNo) + '">참가자로 올리기(승격)</button>' +
          '<label class="check-inline"><input type="checkbox" data-act="wait-contact" data-no="' + esc(w.waitNo) + '"' + (contacted ? ' checked' : '') + '><span>연락완료</span></label>' +
          '<button type="button" class="btn btn--gray" data-act="remove-wait" data-no="' + esc(w.waitNo) + '">대기자 삭제(취소)</button>' +
        '</div>' +
        '<div class="memo-row"><input class="input" data-memo-for="' + esc(w.waitNo) + '" maxlength="500" placeholder="연락 메모 (예: 12/26 오전 통화, 자리 나면 연락 요청)" value="' + esc(w.memo || '') + '" aria-label="대기자 연락 메모"><button type="button" class="btn btn--ghost btn--sm" data-act="save-wait-memo" data-no="' + esc(w.waitNo) + '">메모 저장</button></div>' +
      '</div>';
    });
    h += '</div>';

    if (inactive.length) {
      h += '<div class="card panel" style="margin-top:20px"><div class="panel__title">승격·취소된 대기자 ' + inactive.length + '명</div><div class="panel__desc">기록으로만 보관합니다.</div>';
      inactive.forEach(function (w) {
        var badge = w.status === '승격' ? '<span class="badge badge--green">참가자 승격' + (w.promotedAppNo ? ' · ' + esc(w.promotedAppNo) : '') + '</span>' : '<span class="badge badge--gray">취소됨</span>';
        h += '<div class="acc-row"><div class="acc-row__main"><span class="acc-row__id">' + esc(w.dharmaName) + '</span><span class="acc-row__name">' + esc(w.temple) + ' · ' + esc(w.waitNo) + '</span>' + badge + '</div>' +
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
      title: '참가자로 올리기(승격)',
      body: '<p><b>' + esc(w.dharmaName) + '</b> 스님 (대기 ' + (w.waitOrder || '-') + '번)을 참가자로 올리시겠습니까?</p><p>신청명단으로 옮겨지고 상태는 <b>미납</b>이 됩니다. 대기 순번은 자동으로 다시 매겨집니다.</p>',
      okLabel: '승격하기', okCls: 'btn--green', cancelLabel: '닫기'
    }).then(function (ok) {
      if (!ok) return;
      B.callApi('promoteWaitlist', { token: A.token, eduId: A.eduId, waitNo: waitNo }).then(function (res) {
        if (!res.ok) { B.toast(res.message || '승격하지 못했습니다.', true); return; }
        B.toast(w.dharmaName + ' 스님을 참가자로 올렸습니다. (접수번호 ' + res.application.appNo + ')');
        refreshAll();
      });
    });
  }

  function setWaitContact(waitNo, contacted) {
    var w = findWait(waitNo);
    if (!w) return;
    B.callApi('setWaitStatus', { token: A.token, eduId: A.eduId, waitNo: waitNo, contacted: contacted }).then(function (res) {
      if (!res.ok) { B.toast(res.message || '변경하지 못했습니다.', true); return; }
      B.toast(contacted ? w.dharmaName + ' 님을 연락완료로 표시했습니다.' : '연락완료를 해제했습니다.');
      refreshAll();
    });
  }

  function saveWaitMemo(waitNo) {
    var w = findWait(waitNo);
    if (!w) return;
    var input = document.querySelector('[data-memo-for="' + waitNo + '"]');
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
      title: '대기자 삭제(취소)',
      body: '<p><b>' + esc(w.dharmaName) + '</b> 스님 (대기 ' + (w.waitOrder || '-') + '번)의 대기 신청을 취소 처리하시겠습니까?</p><p>대기 순번은 자동으로 다시 매겨집니다.</p>',
      okLabel: '대기 취소', okCls: 'btn--rose-soft', cancelLabel: '닫기'
    }).then(function (ok) {
      if (!ok) return;
      B.callApi('removeWait', { token: A.token, eduId: A.eduId, waitNo: waitNo, reason: '관리자 취소' }).then(function (res) {
        if (!res.ok) { B.toast(res.message || '취소하지 못했습니다.', true); return; }
        B.toast('대기 신청을 취소 처리했습니다.');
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
    h += '<div class="cancel-card__top"><div><span class="cancel-card__name">' + esc(c.dharmaName) + '</span> <span class="muted" style="font-size:0.9rem">' + esc(c.cancelNo) + '</span></div>' +
      (isPending ? '<span class="badge badge--rose">취소요청 · 환불대기</span>' : '<span class="badge badge--gray">환불완료</span>') + '</div>';
    h += '<div class="cancel-grid">';
    h += kv('접수번호', c.appNo);
    h += kv('휴대전화', telA(c.phone), true);
    h += kv('입금일자', c.depositDate || '-');
    h += kv('입금자명', c.depositor || '-');
    h += kv('원래 입금상태', c.prevStatus || '-');
    h += kv('참가비', B.won(fee));
    h += kv('취소 사유', c.reason || '-');
    h += kv('요청일시', c.requestedAt || '-');
    h += kv('환불 은행', c.refundBank || '-');
    h += kv('환불 계좌', c.refundAccount || '-');
    h += kv('예금주', c.refundHolder || '-');
    if (!isPending) {
      h += kv('환불 완료일시', c.refundedAt || '-');
      h += kv('처리자', c.refundedBy || '-');
    }
    h += '</div>';
    if (isPending) {
      h += '<div class="cancel-actions"><button type="button" class="btn btn--green" data-act="refund-done" data-no="' + esc(c.cancelNo) + '">환불 완료 체크</button></div>';
    }
    h += '</div>';
    return h;
  }

  function renderCancel() {
    var pending = A.cancels.filter(function (c) { return c.status === '환불대기'; }).sort(function (a, b) { return String(b.requestedAt).localeCompare(String(a.requestedAt)); });
    var done = A.cancels.filter(function (c) { return c.status !== '환불대기'; }).sort(function (a, b) { return String(b.refundedAt || b.requestedAt).localeCompare(String(a.refundedAt || a.requestedAt)); });
    var h = tabHead('취소·환불 관리', '환불 완료를 체크하면 상태가 환불완료로 바뀌고 최종 참가 정산내역 합계에서 빠집니다. 환불 기록은 시트와 이 탭에 그대로 보존됩니다.');
    h += '<div class="card panel"><div class="panel__title">취소요청 · 환불대기 ' + pending.length + '건</div>';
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
      title: '환불 완료 확인 (1/2)',
      body: '<p><b>' + esc(c.dharmaName) + '</b> 스님의 환불을 완료 처리하시겠습니까?</p><dl class="kv">' +
        kv('접수번호', c.appNo) + kv('원래 입금상태', c.prevStatus) + kv('참가비', B.won(fee)) +
        kv('환불 은행', c.refundBank || '-') + kv('환불 계좌', c.refundAccount || '-') + kv('예금주', c.refundHolder || '-') + '</dl>',
      okLabel: '다음 단계', okCls: '', cancelLabel: '닫기'
    }).then(function (ok) {
      if (!ok) return;
      return B.confirmModal({
        title: '환불 완료 확인 (2/2)',
        body: '<p>아래 은행·계좌로 <b>' + esc(B.won(fee)) + '</b>를 환불하셨습니까?</p><p>확인을 누르면 상태가 <b>환불완료</b>로 바뀌고 최종 참가 정산내역 합계에서 제외됩니다.</p>',
        okLabel: '환불 완료로 확정', okCls: 'btn--green', cancelLabel: '취소'
      }).then(function (ok2) { if (ok2) doConfirmRefund(cancelNo); });
    });
  }

  function doConfirmRefund(cancelNo) {
    B.callApi('confirmRefund', { token: A.token, eduId: A.eduId, cancelNo: cancelNo }).then(function (res) {
      if (!res.ok) { B.toast(res.message || '환불 완료 처리하지 못했습니다.', true); return; }
      B.toast('환불완료로 처리했습니다. 정산 합계에서 제외됩니다.');
      refreshAll();
    });
  }

  // ---------------------------------------------------------------------------
  // ⑥ PDF · 엑셀
  // ---------------------------------------------------------------------------

  function renderExport() {
    var edu = A.edu;
    var paid = A.apps.filter(function (a) { return a.status === '납부확인'; });
    var unpaid = A.apps.filter(function (a) { return a.status === '미납'; });
    var pending = A.apps.filter(function (a) { return a.status === '취소요청'; });
    var refunded = A.apps.filter(function (a) { return a.status === '환불완료'; });
    var excludeOn = A.ui.exportNoRefund !== false;
    var finalCount = excludeOn ? (paid.length + unpaid.length) : (paid.length + unpaid.length + pending.length);

    var h = tabHead('PDF · 엑셀 내보내기', '신청서 정리 내역은 인쇄에 맞춘 보고서로 미리 보고 PDF로 저장합니다. 최종 참가 정산내역은 브라우저에서 바로 엑셀(.xlsx) 파일로 만들어 내려받습니다.');
    h += '<div class="export-grid">';

    h += '<div class="card export-card">' +
      '<div class="export-card__title">신청서 정리 내역 PDF</div>' +
      '<p class="export-card__desc">A4 가로 보고서로 미리 보여 드립니다. 인쇄 창에서 "PDF로 저장"을 고르시면 PDF 파일로 받으실 수 있고, 별도의 HTML 파일로도 저장할 수 있습니다.</p>' +
      '<ul class="export-card__list">' +
        '<li>맨 위 요약 카드: 총 신청 · 확정 참가 · 납부확인 · 미납 · 대기자 · 취소·환불</li>' +
        '<li>번호 · 법명 · 세납/법납 · 재적사찰 · 연락처 · 내전 이력 · 선방/수행이력 · 교육 신청이유 · 질문 · 추가문항 · 입금상태/일자/입금자명</li>' +
        '<li>장문 칸은 자연스럽게 줄바꿈되고, 한 신청 건은 페이지 가운데에서 잘리지 않게 묶여 인쇄됩니다</li>' +
        '<li>지금 신청 ' + A.apps.length + '건</li>' +
      '</ul>' +
      '<button type="button" class="btn btn--lg" data-act="open-report">미리보기 · PDF 저장</button>' +
      '</div>';

    h += '<div class="card export-card">' +
      '<div class="export-card__title">최종 참가 정산내역 엑셀 (.xlsx)</div>' +
      '<p class="export-card__desc">시트 3개로 구성된 엑셀 파일을 브라우저에서 바로 만들어 내려받습니다. <b>환불완료자와 취소요청 건은 합계에서 제외</b>됩니다.</p>' +
      '<ul class="export-card__list">' +
        '<li><b>정산요약</b>: 교육명 · 일정 · 정원 · 최종 참가 인원 · 납부확인/미납 건수·금액 · 취소요청 · 환불완료 제외 · 최종 정산 합계</li>' +
        '<li><b>최종참가명단</b>: 번호 · 접수번호 · 법명 · 세납 · 법납 · 재적사찰 · 전화번호 · 납부상태 · 참가비 · 입금일자 · 입금자명 · 내전이력 · 선방/수행이력 · 신청이유 · 질문 · 추가문항 답변 · 관리자메모</li>' +
        '<li><b>환불제외목록</b>: 환불완료 · 취소요청 기록 보존</li>' +
      '</ul>' +
      '<label class="check-field"><input type="checkbox" id="xlsxExclude"' + (excludeOn ? ' checked' : '') + '><span>최종참가명단에서 취소요청·환불완료 제외 (기본 켜짐)</span></label>' +
      '<div class="settle-line"><span>납부확인 <b>' + paid.length + '건 · ' + esc(B.won(sumFee(paid))) + '</b></span><span>미납 <b>' + unpaid.length + '건 · ' + esc(B.won(sumFee(unpaid))) + '</b></span><span>취소요청 <b>' + pending.length + '건</b></span><span>환불완료 <b>' + refunded.length + '건</b></span></div>' +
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

  // ---- SheetJS 불러오기 (CDN → 실패 시 CSV 폴백)
  var XLSX_SOURCES = [
    'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'
  ];
  var sheetJsPromise = null;

  function loadSheetJs() {
    if (window.XLSX) return Promise.resolve(true);
    if (sheetJsPromise) return sheetJsPromise;
    sheetJsPromise = new Promise(function (resolve) {
      var i = 0;
      function tryNext() {
        if (i >= XLSX_SOURCES.length) { sheetJsPromise = null; resolve(false); return; }
        var s = document.createElement('script');
        s.src = XLSX_SOURCES[i];
        i += 1;
        s.async = true;
        var done = false;
        var timer = setTimeout(function () { if (done) return; done = true; s.remove(); tryNext(); }, 8000);
        s.onload = function () { if (done) return; done = true; clearTimeout(timer); if (window.XLSX) resolve(true); else tryNext(); };
        s.onerror = function () { if (done) return; done = true; clearTimeout(timer); s.remove(); tryNext(); };
        document.head.appendChild(s);
      }
      tryNext();
    });
    return sheetJsPromise;
  }
  function warmSheetJs() { if (!window.XLSX) loadSheetJs(); }

  function fileBase() {
    var t = (A.edu && A.edu.title) || '교육';
    return String(t).replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_');
  }

  function buildSettlementData() {
    var edu = A.edu, qs = sortedQuestions();
    var exclude = A.ui.exportNoRefund !== false;
    var apps = A.apps.slice().sort(function (a, b) { return String(a.appNo).localeCompare(String(b.appNo)); });
    var included = apps.filter(function (a) { return exclude ? !(a.status === '취소요청' || a.status === '환불완료') : true; });
    var paid = apps.filter(function (a) { return a.status === '납부확인'; });
    var unpaid = apps.filter(function (a) { return a.status === '미납'; });
    var pending = apps.filter(function (a) { return a.status === '취소요청'; });
    var refunded = apps.filter(function (a) { return a.status === '환불완료'; });
    var activeWaits = A.waits.filter(function (w) { return w.status === '대기' || w.status === '연락완료'; }).length;
    var paidSum = sumFee(paid), unpaidSum = sumFee(unpaid), refundedSum = sumFee(refunded), pendingSum = sumFee(pending);
    var r = B.formatRange(edu);

    var summary = [
      ['비로자나 교육신청앱 — 최종 참가 정산내역'],
      ['항목', '내용'],
      ['교육명', edu.title + (edu.series ? ' (' + edu.series + ')' : '')],
      ['일정', r.full],
      ['정원', Number(edu.capacity) || 0],
      ['최종 참가 인원', included.length + '명' + (exclude ? ' (취소요청·환불완료 제외)' : ' (취소요청 포함)')],
      ['납부확인 건수', paid.length],
      ['납부확인 금액 (원)', paidSum],
      ['미납 건수', unpaid.length],
      ['미납 금액 (원)', unpaidSum],
      ['취소요청(환불대기) 건수', pending.length],
      ['취소요청(환불대기) 금액 (원)', pendingSum],
      ['환불완료 제외 건수', refunded.length],
      ['환불완료 제외 금액 (원)', refundedSum],
      ['최종 정산 합계 (원)', paidSum],
      ['대기자', activeWaits],
      ['작성일시', B.nowStamp()]
    ];

    var finalHeader = ['번호', '접수번호', '법명', '세납', '법납', '재적사찰', '전화번호', '납부상태', '참가비', '입금일자', '입금자명', '내전이력', '선방/수행이력', '신청이유', '질문']
      .concat(qs.map(function (q) { return 'Q. ' + q.label; })).concat(['관리자메모']);
    var finalRows = included.map(function (a, i) {
      return [i + 1, a.appNo, a.dharmaName, Number(a.birthYear) || 0, Number(a.ordYear) || 0, a.temple, a.phone, a.status, feeOf(a), a.depositDate || '', a.depositor || '',
        a.jeonHistory || '', a.practiceHistory || '', a.reason || '', a.question || '']
        .concat(qs.map(function (q) { return extraCell(a, q); }))
        .concat([a.memo || '']);
    });

    var excludedHeader = ['취소번호', '접수번호', '법명', '전화번호', '입금일자', '입금자명', '원래 입금상태', '참가비', '취소사유', '환불은행', '환불계좌', '예금주', '환불상태', '요청일시', '환불완료일시', '환불처리자'];
    var excludedRows = A.cancels.slice().sort(function (a, b) { return String(a.requestedAt).localeCompare(String(b.requestedAt)); }).map(function (c) {
      var app = findApp(c.appNo);
      return [c.cancelNo, c.appNo, c.dharmaName, c.phone, c.depositDate || '', c.depositor || '', c.prevStatus || '', app ? feeOf(app) : '', c.reason || '',
        c.refundBank || '', c.refundAccount || '', c.refundHolder || '', c.status === '환불대기' ? '취소요청(환불대기)' : '환불완료', c.requestedAt || '', c.refundedAt || '', c.refundedBy || ''];
    });

    return { summary: summary, finalHeader: finalHeader, finalRows: finalRows, excludedHeader: excludedHeader, excludedRows: excludedRows };
  }

  function downloadXlsx() {
    var status = $('xlsxStatus');
    if (status) status.textContent = '엑셀 파일을 만드는 중입니다...';
    loadSheetJs().then(function (ok) {
      if (!ok) {
        if (status) status.textContent = '엑셀 라이브러리를 불러오지 못했습니다. 아래 "CSV로 받기" 버튼으로 받으실 수 있습니다.';
        var csvBtn = $('xlsxCsvBtn'); if (csvBtn) csvBtn.hidden = false;
        B.toast('엑셀 라이브러리를 불러오지 못했습니다. CSV로 받아 주세요.', true);
        return;
      }
      try {
        var d = buildSettlementData();
        var wb = XLSX.utils.book_new();
        var ws1 = XLSX.utils.aoa_to_sheet(d.summary);
        ws1['!cols'] = [{ wch: 26 }, { wch: 72 }];
        var ws2 = XLSX.utils.aoa_to_sheet([d.finalHeader].concat(d.finalRows));
        ws2['!cols'] = [{ wch: 5 }, { wch: 18 }, { wch: 10 }, { wch: 6 }, { wch: 6 }, { wch: 14 }, { wch: 15 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 28 }, { wch: 28 }, { wch: 36 }, { wch: 28 }]
          .concat(sortedQuestions().map(function () { return { wch: 24 }; })).concat([{ wch: 20 }]);
        var ws3 = XLSX.utils.aoa_to_sheet([d.excludedHeader].concat(d.excludedRows));
        ws3['!cols'] = [{ wch: 16 }, { wch: 18 }, { wch: 10 }, { wch: 15 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 10 }, { wch: 28 }, { wch: 12 }, { wch: 18 }, { wch: 12 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 12 }];
        XLSX.utils.book_append_sheet(wb, ws1, '정산요약');
        XLSX.utils.book_append_sheet(wb, ws2, '최종참가명단');
        XLSX.utils.book_append_sheet(wb, ws3, '환불제외목록');
        var fname = fileBase() + '_최종참가_정산내역_' + B.todayStr() + '.xlsx';
        XLSX.writeFile(wb, fname);
        if (status) status.textContent = fname + ' 파일을 내려받았습니다. (시트 3개: 정산요약 · 최종참가명단 · 환불제외목록)';
        B.toast('최종 참가 정산내역 엑셀을 내려받았습니다.');
      } catch (e) {
        if (status) status.textContent = '엑셀 파일을 만들지 못했습니다: ' + (e && e.message ? e.message : e) + ' — CSV로 받아 주세요.';
        var cb = $('xlsxCsvBtn'); if (cb) cb.hidden = false;
        B.toast('엑셀 파일을 만들지 못했습니다.', true);
      }
    });
  }

  function downloadCsv() {
    var d = buildSettlementData();
    var rows = [d.finalHeader].concat(d.finalRows);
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

  // ---- 신청서 정리 내역 보고서
  function buildReportSheetHtml() {
    var edu = A.edu;
    var r = B.formatRange(edu);
    var apps = A.apps.slice().sort(function (a, b) { return String(a.appNo).localeCompare(String(b.appNo)); });
    var qs = sortedQuestions();
    var paid = apps.filter(function (a) { return a.status === '납부확인'; });
    var unpaid = apps.filter(function (a) { return a.status === '미납'; });
    var pending = A.cancels.filter(function (c) { return c.status === '환불대기'; }).length;
    var refunded = A.cancels.filter(function (c) { return c.status === '환불완료'; }).length;
    var activeWaits = A.waits.filter(function (w) { return w.status === '대기' || w.status === '연락완료'; }).length;
    var items = [
      ['총 신청', apps.length + '건'],
      ['확정 참가', (paid.length + unpaid.length) + '명'],
      ['납부확인', paid.length + '건 · ' + B.won(sumFee(paid))],
      ['미납', unpaid.length + '건 · ' + B.won(sumFee(unpaid))],
      ['대기자', activeWaits + '명'],
      ['취소·환불', '대기 ' + pending + '건 · 완료 ' + refunded + '건']
    ];
    var h = '<h1>' + esc(edu.title) + ' — 신청서 정리 내역</h1>';
    h += '<p class="r-sub">' + esc(r.full) + ' · 정원 ' + (Number(edu.capacity) || 0) + '명 · 작성일시 ' + esc(B.nowStamp()) + '</p>';
    h += '<div class="report-summary">' + items.map(function (it) {
      return '<div class="report-summary__item"><b>' + esc(it[0]) + '</b><span>' + esc(it[1]) + '</span></div>';
    }).join('') + '</div>';
    if (!apps.length) {
      h += '<div class="report-empty">아직 신청 내역이 없습니다.</div>';
      return h;
    }
    h += '<table class="report-table"><colgroup>' +
      '<col style="width:4%"><col style="width:14%"><col style="width:6%"><col style="width:7%"><col style="width:11%">' +
      '<col style="width:10%"><col style="width:10%"><col style="width:12%"><col style="width:8%"><col style="width:9%"><col style="width:9%">' +
      '</colgroup><thead><tr>' +
      '<th>번호</th><th>법명</th><th>세납<br>법납</th><th>재적사찰</th><th>연락처</th><th>내전 이력</th><th>선방·수행<br>이력</th><th>교육 신청이유</th><th>질문</th><th>추가문항</th><th>입금상태<br>일자 · 입금자명</th>' +
      '</tr></thead><tbody>';
    apps.forEach(function (a, i) {
      var extraText = qs.map(function (q) {
        var v = extraCell(a, q);
        return q.label + ': ' + (v === '' ? '-' : v);
      }).join('\n');
      var money = a.status + '\n' + (a.depositDate || '-') + ' · ' + (a.depositor || '-');
      h += '<tr>' +
        '<td class="c-no">' + (i + 1) + '</td>' +
        '<td><b>' + esc(a.dharmaName) + '</b><br><span class="c-no">' + esc(a.appNo) + '</span></td>' +
        '<td class="c-no">' + esc(a.birthYear) + ' / ' + esc(a.ordYear) + '</td>' +
        '<td>' + esc(a.temple) + '</td>' +
        '<td class="c-no">' + esc(a.phone) + '</td>' +
        '<td>' + esc(a.jeonHistory || '-') + '</td>' +
        '<td>' + esc(a.practiceHistory || '-') + '</td>' +
        '<td>' + esc(a.reason || '-') + '</td>' +
        '<td>' + esc(a.question || '-') + '</td>' +
        '<td>' + esc(extraText || '-') + '</td>' +
        '<td class="c-status">' + esc(money) + '</td>' +
      '</tr>';
    });
    h += '</tbody></table>';
    return h;
  }

  function openReport() {
    if (!A.edu) return;
    A.ui.reportSheetHtml = buildReportSheetHtml();
    $('reportTitle').textContent = A.edu.title + ' · 신청서 정리 내역';
    $('reportSheet').innerHTML = A.ui.reportSheetHtml;
    $('reportView').hidden = false;
    document.body.classList.add('report-open');
    window.scrollTo(0, 0);
    $('reportView').scrollTop = 0;
  }
  function closeReport() {
    $('reportView').hidden = true;
    document.body.classList.remove('report-open');
  }
  function printReport() {
    try { window.print(); } catch (e) { B.toast('인쇄 창을 열지 못했습니다.', true); }
  }
  function saveReportHtml() {
    if (!A.edu) return;
    var title = A.edu.title + ' — 신청서 정리 내역';
    var css = 'body{margin:0;background:#F4F1F1;color:#1F1A1B;font-family:"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif;line-height:1.6;word-break:keep-all}' +
      '.report-toolbar{display:flex;justify-content:flex-end;gap:10px;padding:12px 20px;background:#FFFCFD;border-bottom:1px solid #ddd2d4}' +
      '.report-toolbar button{min-height:48px;padding:10px 24px;border-radius:999px;border:1px solid #8F4A54;background:#8F4A54;color:#fff;font-weight:700;font-size:16px;cursor:pointer}' +
      '.report-sheet{background:#fff;width:min(1180px,calc(100% - 32px));margin:22px auto;padding:34px 38px 40px;border:1px solid #D9D2D3;border-radius:6px}' +
      '.report-sheet h1{font-size:26px;margin:0 0 4px}.r-sub{font-size:15px;color:#4A4143;margin:0 0 14px}' +
      '.report-summary{display:flex;flex-wrap:wrap;gap:8px 10px;margin-bottom:16px}' +
      '.report-summary__item{border:1px solid #D9D2D3;border-radius:8px;padding:8px 14px;font-size:15px;background:#FCF5F6}' +
      '.report-summary__item b{display:block;font-size:15px;color:#7C6F72;font-weight:600}.report-summary__item span{font-weight:800;font-size:17px}' +
      '.report-table{width:100%;border-collapse:collapse;table-layout:fixed}.report-table thead{display:table-header-group}' +
      '.report-table th{border:1px solid #B9B0B1;background:#FAF0F2;padding:6px 7px;font-size:15px;text-align:left;white-space:normal;word-break:keep-all}' +
      '.report-table td{border:1px solid #CFC7C8;padding:6px 7px;font-size:15px;line-height:1.5;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}' +
      '.report-table tr{page-break-inside:avoid;break-inside:avoid}.report-empty{padding:24px;text-align:center;color:#7C6F72;border:1px dashed #B9B0B1;border-radius:8px}' +
      '@page{size:A4 landscape;margin:9mm}' +
      '@media print{body{background:#fff}.report-toolbar{display:none}.report-sheet{width:auto;margin:0;padding:0;border:0;border-radius:0}.report-sheet h1{font-size:17pt}.r-sub{font-size:10pt;margin-bottom:8pt}.report-summary{gap:4pt 6pt;margin-bottom:8pt}.report-summary__item{padding:3pt 7pt;font-size:8.5pt}.report-summary__item b{font-size:8pt}.report-summary__item span{font-size:9.5pt}.report-table th{font-size:8pt;padding:3pt 4pt}.report-table td{font-size:8.5pt;padding:3pt 4pt;line-height:1.42}}';
    var html = '<!DOCTYPE html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + esc(title) + '</title>\n<style>\n' + css + '\n</style>\n</head>\n<body>\n<div class="report-toolbar"><button type="button" onclick="window.print()">인쇄 · PDF로 저장</button></div>\n<div class="report-sheet">\n' + A.ui.reportSheetHtml + '\n</div>\n</body>\n</html>';
    B.downloadFile(fileBase() + '_신청서정리내역_' + B.todayStr() + '.html', html, 'text/html;charset=utf-8');
    B.toast('신청서 정리 내역을 HTML 파일로 저장했습니다.');
  }

  // ---------------------------------------------------------------------------
  // ⑦ 교육관리 (관리자 전용)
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
    var r = B.formatRange(d);
    if (!d.startDate) return '<span class="muted">시작일을 입력하면 요일과 박수가 자동으로 계산됩니다.</span>';
    return '<b>' + esc(r.line) + '</b> · ' + esc(r.nights) + '<br><span class="muted">' + esc(r.full) + '</span>';
  }

  function renderEdu() {
    var d = ensureEduDraft();
    var isNew = A.ui.eduFormMode === 'new';
    var qd = ensureQDraft();
    var h = tabHead('교육 관리', '새 교육을 만들거나 기존 교육을 고쳐 씁니다. 포스터 이미지를 넣지 않으면 「조사선과 마음수행」 틀의 자동 HTML 디자인이 신청 화면에 적용됩니다.');

    h += '<div class="card panel">' +
      '<div class="panel__head"><div><div class="panel__title">' + (isNew ? '새 교육 만들기' : '교육 정보 수정 — ' + esc(A.edu ? A.edu.id : '')) + '</div>' +
      '<p class="panel__desc">' + (isNew ? '기존 교육을 복제했다면 새 교육 ID(영문 소문자·숫자·붙임표)와 일정을 바꿔 주세요.' : '바꾼 뒤 아래 "변경 저장하기"를 눌러 주세요.') + '</p></div>' +
      (A.edu ? '<span class="badge badge--gray">' + esc(A.edu.title) + '</span>' : '') + '</div>' +
      '<div class="panel__actions">' +
        '<button type="button" class="btn btn--ghost btn--sm" data-act="edu-new">새 교육 만들기</button>' +
        (A.edu ? '<button type="button" class="btn btn--ghost btn--sm" data-act="edu-dup">조사선 프레임을 틀로 바로 복제</button>' +
          '<button type="button" class="btn btn--ghost btn--sm" data-act="copy-link">신청 링크 복사</button>' : '') +
      '</div>';

    h += '<form id="eduForm" novalidate autocomplete="off">';
    h += '<div class="form-sec-head">기본 정보</div>';
    h += '<div class="form-grid form-grid--3">' +
      '<div class="field"><label for="ef_id">교육 ID ' + (isNew ? '<span class="req">필수</span>' : '') + '</label><input class="input" id="ef_id" maxlength="30" value="' + esc(d.id || '') + '"' + (isNew ? '' : ' readonly') + ' placeholder="예: josaseon2027">' + (isNew ? '<p class="field-hint">영문 소문자로 시작하는 영문·숫자·붙임표(-) 2~30자</p>' : '<p class="field-hint">ID는 바꿀 수 없습니다.</p>') + '</div>' +
      '<div class="field"><label for="ef_status">상태</label><select class="select" id="ef_status">' + [['open', '접수중'], ['upcoming', '예정'], ['closed', '마감'], ['ended', '종료']].map(function (s) { return '<option value="' + s[0] + '"' + (d.status === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="ef_series">시리즈명</label><input class="input" id="ef_series" maxlength="80" value="' + esc(d.series || '') + '" placeholder="예: 초기불교에서 선까지 · 제2차 강좌"></div>' +
    '</div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="ef_title">강의명 <span class="req">필수</span></label><input class="input" id="ef_title" maxlength="80" value="' + esc(d.title || '') + '" placeholder="예: 조사선과 마음수행"></div>' +
      '<div class="field"><label for="ef_hanja">한자 병기 <span class="opt">선택 · 워터마크</span></label><input class="input" id="ef_hanja" maxlength="20" value="' + esc(d.hanja || '') + '" placeholder="예: 祖師禪"></div>' +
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
      '<div class="field"><label for="ef_contact">문의처</label><input class="input" id="ef_contact" maxlength="200" value="' + esc(d.contact || '') + '"><p class="field-hint">전화번호는 신청 화면에서 누르면 바로 전화가 걸리는 링크로 보입니다. ' + B.telLink(d.contact || '') + '</p></div>' +
    '</div>';

    h += '<div class="form-sec-head">강사 정보</div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="ef_tName">강사명</label><input class="input" id="ef_tName" maxlength="40" value="' + esc(d.teacher.name || '') + '" placeholder="예: 등현스님"></div>' +
      '<div class="field"><label for="ef_tRole">역할</label><input class="input" id="ef_tRole" maxlength="60" value="' + esc(d.teacher.role || '') + '" placeholder="예: 강사 소개 · 초청 강사"></div>' +
    '</div>';
    h += '<div class="field"><label for="ef_tBio">약력 <span class="opt">한 줄에 하나씩</span></label><textarea class="textarea" id="ef_tBio" maxlength="1500" placeholder="한 줄에 하나씩 적으면 점 목록으로 보입니다.">' + esc(d.teacher.bio || '') + '</textarea></div>';
    h += '<div class="field"><label for="ef_tBooks">저서</label><input class="input" id="ef_tBooks" maxlength="200" value="' + esc(d.teacher.books || '') + '" placeholder="예: <불교를 꿰뚫다>, <붓다의 언어>"></div>';

    // ---- 일자별 강좌·수행 일정 편집기
    h += '<div class="form-sec-head">일자별 강좌·수행 일정 <span class="opt">일차 추가·강좌 행 추가 가능</span></div>';
    h += '<div class="day-editor" id="dayEditor">';
    (d.program || []).forEach(function (day, di) {
      h += '<div class="day-edit-block" data-day="' + di + '">' +
        '<div class="day-edit-block__head"><span class="day-edit-block__num">' + (di + 1) + '일차</span>' +
        '<input class="input js-day-date" style="max-width:260px" maxlength="40" value="' + esc(day.date || '') + '" placeholder="예: 2월 26일(금)" aria-label="' + (di + 1) + '일차 날짜">' +
        '<button type="button" class="btn btn--gray btn--sm" data-act="day-del" data-day="' + di + '">이 일차 삭제</button></div>';
      (day.items || []).forEach(function (it, ii) {
        h += '<div class="lesson-row"><span class="lesson-row__no">' + (ii + 1) + '.</span>' +
          '<input class="input js-lesson-input" maxlength="120" value="' + esc(it || '') + '" placeholder="강좌 이름 (예: 마조의 마음과 수행실참)" aria-label="' + (di + 1) + '일차 강좌 ' + (ii + 1) + '">' +
          '<button type="button" class="btn btn--ghost btn--sm" data-act="lesson-del" data-day="' + di + '" data-idx="' + ii + '">삭제</button></div>';
      });
      h += '<button type="button" class="btn btn--ghost btn--sm" data-act="lesson-add" data-day="' + di + '">+ 강좌 행 추가</button>' +
      '</div>';
    });
    h += '</div>';
    h += '<div style="margin-top:12px"><button type="button" class="btn btn--ghost btn--sm" data-act="day-add">+ 일차 추가</button></div>';

    // ---- 포스터 이미지
    var pm = A.ui.posterMode || 'none';
    h += '<div class="form-sec-head">포스터 이미지</div>';
    h += '<div class="poster-choice" role="radiogroup" aria-label="포스터 방식">' +
      '<label class="radio-row"><input type="radio" name="posterMode" value="none"' + (pm === 'none' ? ' checked' : '') + '><span>사용 안 함 (자동 HTML 디자인 적용)</span></label>' +
      '<label class="radio-row"><input type="radio" name="posterMode" value="upload"' + (pm === 'upload' ? ' checked' : '') + '><span>이미지 파일 올리기 (최대 5MB · 자동 리사이즈, 저장소에 저장)</span></label>' +
      '<label class="radio-row"><input type="radio" name="posterMode" value="url"' + (pm === 'url' ? ' checked' : '') + '><span>이미지 주소(URL) 입력</span></label>' +
    '</div>';
    if (pm === 'upload') {
      h += '<div class="field"><label for="ef_posterFile">포스터 파일</label><input class="input" id="ef_posterFile" type="file" accept="image/*"></div>';
    } else if (pm === 'url') {
      h += '<div class="field"><label for="ef_posterUrl">포스터 이미지 주소</label><input class="input" id="ef_posterUrl" maxlength="2000" value="' + esc(d.poster || '') + '" placeholder="https://..."></div>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-act="poster-apply" style="margin-bottom:10px">주소 적용 · 미리보기</button>';
    }
    if (d.poster) {
      h += '<div class="poster-preview"><img src="' + esc(d.poster) + '" alt="포스터 미리보기"></div>';
      h += '<p class="field-hint" style="margin-top:6px">포스터가 있으면 신청 화면에 포스터 이미지가 크게 보이고, 없으면 자동 HTML 디자인이 적용됩니다.</p>';
    }

    h += '<div class="form-actions" style="flex-direction:row;flex-wrap:wrap">' +
      '<button type="button" class="btn btn--lg" id="eduSaveBtn" data-act="edu-save" style="flex:1 1 220px">' + (isNew ? '새 교육 저장하기' : '변경 저장하기') + '</button>' +
      '<button type="button" class="btn btn--ghost btn--lg" data-act="edu-reset" style="flex:0 1 auto">' + (isNew ? '편집 취소' : '되돌리기') + '</button>' +
    '</div>';
    h += '</form>';
    h += '</div>';

    // ---- 추가 문항 빌더
    h += '<div class="card panel"><div class="panel__head"><div><div class="panel__title">추가 문항 빌더</div>' +
      '<p class="panel__desc">이 교육 신청서 아래쪽에 더할 질문입니다. 단답형 · 장문형 · 선택형(쉼표로 선택지 구분) · 체크박스 중에서 고르고, 위아래로 순서를 바꿀 수 있습니다.</p></div>' +
      '<button type="button" class="btn btn--ghost btn--sm" data-act="q-add">+ 문항 추가</button></div>';
    if (isNew) h += '<div class="notice notice--amber" style="margin-bottom:12px">새 교육은 저장할 때 아래 추가 문항도 함께 저장됩니다.</div>';
    if (!qd.length) h += '<div class="notice">아직 추가 문항이 없습니다. "+ 문항 추가"를 눌러 만들어 주세요.</div>';
    h += '<div class="q-builder" id="qBuilder">' + qd.map(function (q, i) { return qItemHtml(q, i, qd.length); }).join('') + '</div>';
    if (qd.length) {
      h += '<div class="form-actions" style="flex-direction:row;flex-wrap:wrap"><button type="button" class="btn btn--lg" id="qSaveBtn" data-act="q-save" style="flex:1 1 220px">추가 문항 저장</button></div>';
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
      '<div class="field"><label for="q_opts_' + i + '">선택지 <span class="opt">선택형일 때만</span></label><input class="input js-q-options" id="q_opts_' + i + '" value="' + esc(optsText) + '" placeholder="쉼표(,)로 구분 — 예: 숙식 신청, 당일 통학, 추후 확인"></div>' +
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
    B.toast('조사선 프레임을 틀로 바로 복제했습니다. 새 교육 ID와 일정을 바꾼 뒤 저장해 주세요.');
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
      B.toast('교육 ID를 입력해 주세요. (영문 소문자·숫자·붙임표, 예: josaseon2027)', true);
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
        if (btn) { btn.disabled = false; btn.textContent = isNew ? '새 교육 저장하기' : '변경 저장하기'; }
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
    if (file.size > 5 * 1024 * 1024) { B.toast('이미지가 5MB를 넘습니다. 더 작은 파일을 골라 주세요.', true); return; }
    var d = ensureEduDraft();
    function attempt(maxW, q) {
      resizeImageFile(file, maxW, q).then(function (dataUrl) {
        return B.callApi('uploadPoster', { token: A.token, dataUrl: dataUrl, fileName: file.name }).then(function (res) {
          if (res.ok) {
            d.poster = res.url; A.ui.posterMode = 'upload';
            B.toast('포스터 이미지를 올렸습니다. "변경 저장하기"를 눌러 적용해 주세요.');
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
    if (A.ui.eduFormMode === 'new' || !A.edu) { B.toast('교육을 먼저 저장하면 추가 문항을 저장할 수 있습니다.', true); return; }
    var btn = $('qSaveBtn'); if (btn) { btn.disabled = true; btn.textContent = '저장 중...'; }
    syncEduFormFromDom();
    B.callApi('saveQuestions', { token: A.token, eduId: A.edu.id, questions: qd }).then(function (res) {
      if (!res.ok) {
        if (btn) { btn.disabled = false; btn.textContent = '추가 문항 저장'; }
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
    var h = tabHead('계정·설정', '기관 정보와 연결 상태, 관리자·직원 계정을 관리합니다.');
    h += '<div class="card panel"><div class="panel__title">기관 설정</div><p class="panel__desc">신청 페이지 위쪽의 이름과 소개문, 기본 문의처입니다.</p>' +
      '<div class="form-grid">' +
        '<div class="field"><label for="setOrg">사찰·기관명 <span class="req">필수</span></label><input class="input" id="setOrg" maxlength="40" value="' + esc(s.orgName || '') + '"></div>' +
        '<div class="field"><label for="setContact">기본 문의처</label><input class="input" id="setContact" maxlength="60" value="' + esc(s.defaultContact || '') + '">' + (s.defaultContact ? '<p class="field-hint">' + B.telLink(s.defaultContact) + '</p>' : '') + '</div>' +
      '</div>' +
      '<div class="field"><label for="setIntro">앱 소개문</label><textarea class="textarea" id="setIntro" maxlength="400">' + esc(s.appIntro || '') + '</textarea></div>' +
      '<button type="button" class="btn" data-act="settings-save">설정 저장</button></div>';

    h += '<div class="card panel"><div class="panel__title">연결 상태</div>' +
      '<div class="status-kv">' +
        '<div class="status-kv__item"><b>저장 위치</b><span>' + esc(B.serverLabel()) + '</span></div>' +
        '<div class="status-kv__item"><b>교육</b><span>' + A.educations.length + '개</span></div>' +
        '<div class="status-kv__item"><b>계정</b><span>' + A.accounts.length + '개</span></div>' +
      '</div>' +
      (B.hasServer()
        ? '<p class="panel__desc">' + esc(B.serverLabel()) + '로 연결되어 있습니다. ' + (A.sheetUrl ? '<a class="link" href="' + esc(A.sheetUrl) + '" target="_blank" rel="noopener">시트 열기</a>' : '') + '</p>'
        : '<p class="panel__desc">지금은 체험 모드입니다. 입력한 자료는 이 브라우저에만 저장됩니다. 실제 사용 전에는 config.js에 Supabase(서울 리전) 주소와 공개 키를 채워 연결해 주세요. (supabase/배포_안내.md 참고)</p>' +
          '<button type="button" class="btn btn--gray" data-act="demo-reset">체험 모드 데이터 초기화</button>') +
      '</div>';

    h += '<div class="card panel"><div class="panel__head"><div><div class="panel__title">관리자·직원 계정</div>' +
      '<p class="panel__desc">계정을 추가하거나 중지하고, 비밀번호를 초기화할 수 있습니다. 처음 비밀번호는 실제 사용 전에 꼭 바꿔 주세요.</p></div>' +
      '<button type="button" class="btn" data-act="acc-new">계정 추가</button></div>';
    if (!A.accounts.length) h += '<div class="notice">표시할 계정이 없습니다.</div>';
    A.accounts.forEach(function (a) {
      h += '<div class="acc-row"><div class="acc-row__main"><span class="acc-row__id">' + esc(a.id) + '</span><span class="acc-row__name">' + esc(a.name) + '</span>' +
        '<span class="badge ' + (a.role === '관리자' ? 'badge--open' : 'badge--gray') + '">' + esc(a.role) + '</span>' +
        (a.active ? '' : '<span class="badge badge--gray">사용 중지</span>') +
        '<span class="muted" style="font-size:0.9rem">' + (a.lastLogin ? '최근 로그인 ' + esc(a.lastLogin) : '로그인 기록 없음') + '</span></div>' +
        '<div class="acc-row__actions">' +
          '<button type="button" class="btn btn--ghost btn--sm" data-act="acc-edit" data-id="' + esc(a.id) + '">수정</button>' +
          '<button type="button" class="btn btn--ghost btn--sm" data-act="acc-reset" data-id="' + esc(a.id) + '">비밀번호 초기화</button>' +
          '<button type="button" class="btn ' + (a.active ? 'btn--gray' : 'btn--green') + ' btn--sm" data-act="acc-toggle" data-id="' + esc(a.id) + '" data-active="' + (a.active ? '1' : '0') + '">' + (a.active ? '사용 중지' : '다시 사용') + '</button>' +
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
        '<div class="field"><label for="accRole">역할</label><select class="select" id="accRole"><option value="직원">직원 (신청 관리 · 설정 제외)</option><option value="관리자">관리자 (모든 기능)</option></select></div>' +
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
            B.toast(mode === 'new' ? '계정을 추가했습니다.' : (mode === 'edit' ? '계정을 수정했습니다.' : '비밀번호를 초기화했습니다. 새 비밀번호를 본인에게 알려 주세요.'));
            refreshAll();
          });
        });
      }
    });
  }

  function toggleAccount(acc, active) {
    B.confirmModal({
      title: active ? '계정 다시 사용' : '계정 사용 중지',
      body: '<p><b>' + esc(acc.id) + '</b> (' + esc(acc.name) + ') 계정을 ' + (active ? '다시 사용하도록 되돌리시겠습니까?' : '사용 중지하시겠습니까? 사용 중지된 계정은 로그인할 수 없습니다.') + '</p>',
      okLabel: active ? '다시 사용' : '사용 중지', okCls: active ? 'btn--green' : 'btn--gray', cancelLabel: '닫기'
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
      title: '체험 모드 데이터 초기화',
      body: '<p>이 브라우저에 저장된 체험용 자료(교육·신청·대기자·취소환불·계정)를 모두 지우고 처음 예시 상태로 되돌립니다.</p><p>되돌릴 수 없습니다. 계속하시겠습니까?</p>',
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
    else if (act === 'go-tab-filter') { A.ui.statusFilter = el.dataset.filter || 'all'; A.ui.search = ''; goTab(el.dataset.tab); }
    else if (act === 'sort') {
      var k = el.dataset.sort;
      if (A.ui.sortKey === k) A.ui.sortDir = A.ui.sortDir === 'asc' ? 'desc' : 'asc';
      else { A.ui.sortKey = k; A.ui.sortDir = 'asc'; }
      if (A.tab === 'list') { refreshListResults(); }
      else if (A.tab === 'bydate') renderTab();
    }
    else if (act === 'filter') { A.ui.statusFilter = el.dataset.filter; renderTab(); }
    else if (act === 'toggle-pay') { togglePay(el.dataset.no, el.dataset.paid !== '1'); }
    else if (act === 'open-detail') { openDetail(el.dataset.no); }
    else if (act === 'toggle-date') {
      var d = el.dataset.date;
      A.ui.openDate = (A.ui.openDate === d) ? null : d;
      renderTab();
    }
    else if (act === 'promote-wait') { promoteWait(el.dataset.no); }
    else if (act === 'remove-wait') { removeWait(el.dataset.no); }
    else if (act === 'save-wait-memo') { saveWaitMemo(el.dataset.no); }
    else if (act === 'refund-done') { confirmRefund(el.dataset.no); }
    else if (act === 'open-report') { openReport(); }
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
    if (t.dataset && t.dataset.act === 'wait-contact') { setWaitContact(t.dataset.no, t.checked); return; }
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
