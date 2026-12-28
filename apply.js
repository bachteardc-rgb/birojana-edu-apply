/* 비로자나 교육신청앱 — 신청 페이지 (교육 목록 · 상세 · 자동 HTML 포스터 · 신청서 · 신청 조회·취소) */
(function () {
  'use strict';

  var B = window.BEA;

  function $(id) { return document.getElementById(id); }
  function val(id) { var el = $(id); return el ? String(el.value || '') : ''; }
  function esc(s) { return B.esc(s); }

  var state = {
    settings: {},
    educations: [],
    questions: [],
    eduId: null,
    ui: {
      filter: 'all',
      cancelFor: null,
      lookupQuery: null,
      lookupResults: null,
      lookupOpen: false,
      submitted: null,
      myStatus: {}
    }
  };

  var els = {};
  var ctaTicking = false;
  var ctaHide = null;
  var spyObserver = null;
  var spyScrollHandler = null;
  var revealObserver = null;
  var revealTimer = null;
  var resizeObserver = null;

  function prefersReducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }

  // ---------------------------------------------------------------------------
  // 시작
  // ---------------------------------------------------------------------------

  function init() {
    els.list = $('listView'); els.detail = $('detailView'); els.loading = $('loadingView');
    els.grid = $('eduGrid'); els.chips = $('statusChips'); els.count = $('listCount');
    els.listEmpty = $('listEmpty'); els.listIntro = $('listIntro');

    B.bindFontToggle();
    $('footMode').textContent = B.hasServer() ? '' : '지금은 체험 모드입니다. 입력하신 신청은 이 브라우저에만 저장됩니다.';
    $('brandLink').addEventListener('click', function (e) {
      e.preventDefault();
      /* [v2.5] ?edu= 개별 신청 페이지에서는 로고를 눌러도 다른 교육 목록(/)으로 빠져나가지 않는다 — 맨 위로만 */
      if (eduFromUrl()) { B.scrollPageTo(0, { smooth: !prefersReducedMotion() }); return; }
      goList();
    });
    $('posterModalClose').addEventListener('click', closePoster);

    els.chips.addEventListener('click', function (e) {
      var b = e.target.closest('[data-filter]');
      if (!b) return;
      state.ui.filter = b.dataset.filter;
      renderList();
    });
    /* 하단 고정 CTA 바는 .app-shell 의 고정 슬롯(상세 밖)이라 여기서 따로 받는다 */
    var cta = $('ctaBar');
    if (cta) cta.addEventListener('click', function (e) {
      if (e.target.closest('[data-action="cta-main"]')) { e.preventDefault(); handleCtaMain(); }
    });
    els.grid.addEventListener('click', onGridClick);
    els.grid.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var card = e.target.closest('[data-open-edu]');
      if (!card) return;
      e.preventDefault();
      navigateToEdu(card.dataset.openEdu);
    });

    els.detail.addEventListener('click', onDetailClick);
    els.detail.addEventListener('input', onDetailInput);
    els.detail.addEventListener('change', onDetailChange);
    els.detail.addEventListener('focusout', onDetailBlur);
    els.detail.addEventListener('submit', onDetailSubmit);

    window.addEventListener('popstate', function () { route(); B.scrollPageTo(0); resetCtaHide(); });
    window.addEventListener('resize', function () { updateStickyMetrics(); updateCtaBar(); });
    window.addEventListener('bea:comfort', function () { updateStickyMetrics(); setTimeout(updateCtaBar, 0); });
    /* [v2.5] 일반 문서 스크롤 — CTA 바 상태 갱신 + 스크롤 방향에 따른 자동 숨김 */
    B.onPageScroll(function () {
      if (ctaTicking) return;
      ctaTicking = true;
      requestAnimationFrame(function () { ctaTicking = false; updateCtaBar(); });
    }, { passive: true });
    ctaHide = B.initScrollHide($('ctaBar'), function () {
      var bar = $('ctaBar');
      if (!bar || bar.dataset.mode === 'submit') return false; /* 신청서(#sec-apply) 입력 구간에서는 항상 보임 */
      if (document.documentElement.getAttribute('data-font') === '150') return false; /* 아주 큰 글씨 */
      return !isTyping(); /* 키보드 올라온 동안(입력칸 포커스)은 보임 */
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.ui.lookupOpen) closeLookup();
    });

    load();
  }

  function load() {
    return B.callApi('getPublicState').then(function (res) {
      if (!res.ok || !res.state) {
        els.loading.innerHTML = '<div class="wrap wrap--narrow"><div class="notice notice--rose" style="margin:24px 0">교육 정보를 불러오지 못했습니다. ' + esc(res.message || '') + ' <button type="button" class="btn btn--sm" id="retryBtn" style="margin-left:8px">다시 시도</button></div></div>';
        var rb = $('retryBtn');
        if (rb) rb.addEventListener('click', function () { els.loading.innerHTML = '<p class="empty">불러오는 중입니다...</p>'; load(); });
        return;
      }
      applyPublicState(res.state);
      route();
    });
  }

  function reloadPublic() {
    return B.callApi('getPublicState').then(function (res) {
      if (res.ok && res.state) applyPublicState(res.state);
    });
  }

  function applyPublicState(st) {
    state.settings = st.settings || {};
    state.educations = st.educations || [];
    state.questions = st.questions || [];
    var org = state.settings.orgName || '비로자나국제선원';
    $('brandName').textContent = '비로자나 교육신청앱';
    $('brandSub').textContent = org;
    document.title = '비로자나교육';
  }

  function eduFromUrl() {
    try { return new URLSearchParams(location.search).get('edu'); } catch (e) { return ''; }
  }

  function route() {
    var id = eduFromUrl();
    if (id) { state.eduId = id; renderDetail(); }
    else { state.eduId = null; renderList(); }
  }

  function resetEduUi(keepSubmitted) {
    state.ui.cancelFor = null;
    state.ui.lookupQuery = null;
    state.ui.lookupResults = null;
    state.ui.lookupOpen = false;
    document.body.classList.remove('lookup-open');
    state.ui.myStatus = {};
    if (!keepSubmitted) state.ui.submitted = null;
  }

  function navigateToEdu(id) {
    resetEduUi(false);
    history.pushState(null, '', '/?edu=' + encodeURIComponent(id));
    state.eduId = id;
    renderDetail();
    B.scrollPageTo(0);
    resetCtaHide();
  }

  function goList() {
    resetEduUi(false);
    state.eduId = null;
    history.pushState(null, '', '/');
    route();
    B.scrollPageTo(0);
    resetCtaHide();
  }

  /* 입력칸에 포커스가 있으면(키보드 올라옴) 하단 바 자동 숨김을 잠시 멈춘다 */
  function isTyping() {
    var ae = document.activeElement;
    if (!ae || !ae.tagName) return false;
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return false;
    return !!ae.closest('#detailView, #listView');
  }
  function resetCtaHide() { if (ctaHide) ctaHide.reset(); }

  function currentEdu() {
    for (var i = 0; i < state.educations.length; i++) if (state.educations[i].id === state.eduId) return state.educations[i];
    return null;
  }
  function questionsFor(eduId) {
    return state.questions.filter(function (q) { return q.eduId === eduId; })
      .sort(function (a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0); });
  }

  function computeView(edu) {
    var confirmed = Number(edu.confirmedCount) || 0;
    var cap = Number(edu.capacity) || 0;
    return {
      confirmed: confirmed, cap: cap,
      remaining: Math.max(0, cap - confirmed),
      isFull: confirmed >= cap,
      waitCount: Number(edu.waitCount) || 0,
      canApply: edu.status === 'open',
      range: B.formatRange(edu)
    };
  }

  // ---------------------------------------------------------------------------
  // 공통: 스크롤 등장 효과 · 고정 바 높이 · 스크롤 감지
  // ---------------------------------------------------------------------------

  function initReveal() {
    if (revealObserver) { revealObserver.disconnect(); revealObserver = null; }
    var nodes = B.$$('#detailView [data-reveal]').concat(B.$$('#listView [data-reveal]'));
    if (!nodes.length) return;
    var root = document.documentElement;
    if (prefersReducedMotion() || !('IntersectionObserver' in window)) { root.classList.add('rv-all'); return; }
    root.classList.add('rv-ready');

    function showInView() {
      nodes.forEach(function (el) {
        if (el.classList.contains('is-in')) return;
        var r = el.getBoundingClientRect();
        if (r.top < B.getViewportHeight() * 0.94 && r.bottom > 0) el.classList.add('is-in');
      });
    }
    revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('is-in'); revealObserver.unobserve(en.target); }
      });
    }, { root: null, rootMargin: '0px 0px -6% 0px', threshold: 0.05 });
    nodes.forEach(function (el) { revealObserver.observe(el); });
    showInView();
    /* 안전장치: JS 지연·오류 시에도 3초 뒤 모두 강제 표시 */
    if (revealTimer) clearTimeout(revealTimer);
    revealTimer = setTimeout(function () { root.classList.add('rv-all'); }, 3000);
  }

  function updateStickyMetrics() {
    // 상단 앱 이름·편의 바(.site-head)는 이제 스크롤되면 사라진다 → 고정은 1줄 메뉴바(.sec-tabs)만
    var tabs = $('secTabs');
    var th = tabs ? Math.round(tabs.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty('--head-h', '0px');
    document.documentElement.style.setProperty('--tabs-h', th + 'px');
    document.documentElement.style.setProperty('--sticky-h', th + 'px');
  }

  function observeHeaderSize() {
    if (resizeObserver) { try { resizeObserver.disconnect(); } catch (e) { /* 무시 */ } resizeObserver = null; }
    if (typeof ResizeObserver === 'undefined') return;
    resizeObserver = new ResizeObserver(function () { updateStickyMetrics(); });
    var head = $('siteHead'); if (head) resizeObserver.observe(head);
    var tabs = $('secTabs'); if (tabs) resizeObserver.observe(tabs);
  }

  function initScrollSpy() {
    if (spyObserver) { spyObserver.disconnect(); spyObserver = null; }
    if (spyScrollHandler) { B.offPageScroll(spyScrollHandler); spyScrollHandler = null; }
    var tabs = B.$$('#secTabs [data-tab-target]');
    /* 한 탭이 여러 구간을 맡을 수 있다 — '안내' 탭 = 교육 안내(#sec-info) + 강좌·수행 일정(#sec-schedule[data-tab-group="sec-info"]) */
    var secs = [];
    tabs.forEach(function (t) {
      var primary = $(t.dataset.tabTarget);
      if (primary) secs.push(primary);
      B.$$('[data-tab-group="' + t.dataset.tabTarget + '"]').forEach(function (g) {
        if (g !== primary) secs.push(g);
      });
    });
    if (!secs.length) return;
    function ownerOf(secEl) { return secEl.getAttribute('data-tab-group') || secEl.id; }

    function setActive(id) {
      if (state.ui.lookupOpen) return;
      tabs.forEach(function (t) {
        var on = t.dataset.tabTarget === id;
        t.classList.toggle('is-active', on);
        if (on) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current');
      });
    }
    window.__beaSetSecActive = setActive;

    function runSpy() {
      if (state.ui.lookupOpen) return;
      var tb = $('secTabs');
      var hh = (tb ? tb.offsetHeight : 0);
      var st = B.getScrollTop();
      var y = st + hh + 24;
      var cur = secs[0];
      secs.forEach(function (s) {
        var top = s.getBoundingClientRect().top + st;
        if (top <= y) cur = s;
      });
      if (B.getViewportHeight() + st >= B.getScrollHeight() - 6) cur = secs[secs.length - 1];
      setActive(ownerOf(cur));
    }

    var ticking = false;
    spyScrollHandler = function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () { ticking = false; runSpy(); });
    };
    B.onPageScroll(spyScrollHandler, { passive: true });

    if (!('IntersectionObserver' in window)) { setActive(ownerOf(secs[0])); return; }
    var tb = $('secTabs');
    var offset = (tb ? tb.offsetHeight : 0);
    spyObserver = new IntersectionObserver(function () { runSpy(); }, {
      root: null, rootMargin: '-' + Math.round(offset + 4) + 'px 0px -56% 0px', threshold: 0
    });
    secs.forEach(function (s) { spyObserver.observe(s); });
    setActive(ownerOf(secs[0]));
    runSpy();
  }

  // ---------------------------------------------------------------------------
  // 교육 목록
  // ---------------------------------------------------------------------------

  function renderList() {
    els.detail.hidden = true; els.loading.hidden = true; els.list.hidden = false;
    document.body.classList.remove('lookup-open');
    state.ui.lookupOpen = false;
    els.listIntro.textContent = state.settings.appIntro || '비로자나국제선원에서 마련한 스님 대상 교육 일정을 확인하고 신청하실 수 있습니다.';

    var counts = { all: state.educations.length, open: 0, upcoming: 0, closed: 0 };
    state.educations.forEach(function (e) {
      if (e.status === 'open') counts.open += 1;
      else if (e.status === 'upcoming') counts.upcoming += 1;
      else counts.closed += 1;
    });
    var chips = [['all', '전체'], ['open', '접수중'], ['upcoming', '예정'], ['closed', '마감']];
    els.chips.innerHTML = chips.map(function (c) {
      var on = state.ui.filter === c[0];
      return '<button type="button" class="chip' + (on ? ' is-active' : '') + '" data-filter="' + c[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + c[1] + ' ' + counts[c[0]] + '</button>';
    }).join('');

    var f = state.ui.filter;
    var list = state.educations.filter(function (e) {
      if (f === 'all') return true;
      if (f === 'open') return e.status === 'open';
      if (f === 'upcoming') return e.status === 'upcoming';
      return e.status === 'closed' || e.status === 'ended';
    });
    els.count.textContent = '교육 ' + list.length + '개';
    els.grid.innerHTML = list.map(function (edu, i) { return eduCardHtml(edu, i); }).join('');
    els.listEmpty.hidden = list.length > 0;
    updateStickyMetrics();
    observeHeaderSize();
    updateCtaBar();
    initReveal();
  }

  // ---------------------------------------------------------------------------
  // 하단 고정 CTA 바 (신청 상세에서만) — 왼쪽 상태 1줄 + 주 버튼 1개
  // ---------------------------------------------------------------------------

  function updateCtaBar() {
    var bar = $('ctaBar');
    if (!bar) { document.body.classList.remove('has-cta-bar'); return; }
    var edu = currentEdu();
    if (!edu || els.detail.hidden) {
      bar.hidden = true;
      bar.classList.remove('is-scroll-hidden');
      document.body.classList.remove('has-cta-bar');
      return;
    }
    var view = computeView(edu);
    var done = !!(state.ui.submitted && state.ui.submitted.eduId === edu.id);
    if (done || state.ui.lookupOpen) {
      bar.hidden = true;
      bar.classList.remove('is-scroll-hidden');
      document.body.classList.remove('has-cta-bar');
      return;
    }
    var st = $('ctaStatus'), btn = $('ctaBtn');
    if (!st || !btn) return;
    var tb = $('secTabs');
    // 탭으로 이동하면 섹션 제목이 고정 메뉴바 + 12px(scroll-margin) 아래에 오므로 그보다 살짝 더 아래를 기준으로 본다
    var line = (tb ? tb.offsetHeight : 0) + 24;
    var sec = $('sec-apply');
    var inForm = sec ? (sec.getBoundingClientRect().top <= line) : false;
    var statusText, btnText, showBtn = true;
    if (view.canApply) {
      if (view.isFull) {
        statusText = view.waitCount > 0 ? ('정원 마감 · 대기 ' + view.waitCount + '명 접수 중') : '정원 마감 · 대기자 접수';
      } else {
        statusText = view.cap > 0 ? ('잔여 ' + view.remaining + '석') : '접수 중';
      }
      btnText = view.isFull ? '대기 신청' : '신청';
    } else {
      statusText = applyTabLabel(edu, view);
      showBtn = false;
    }
    st.textContent = statusText;
    btn.hidden = !showBtn;
    btn.textContent = btnText;
    bar.dataset.mode = inForm ? 'submit' : 'scroll';
    bar.hidden = false;
    /* 맨 위(또는 신청서 입력 구간)에서는 숨김 해제 */
    if (B.getScrollTop() <= 40 || inForm) bar.classList.remove('is-scroll-hidden');
    document.body.classList.add('has-cta-bar');
  }

  function statusBadgeHtml(edu) {
    if (edu.status === 'open' && edu.isFull) return '<span class="badge badge--amber">정원 마감 · 대기 신청</span>';
    return B.eduStatusBadge(edu.status);
  }

  function eduCardHtml(edu, idx) {
    var r = B.formatRange(edu);
    var thumb = edu.poster
      ? '<img src="' + esc(edu.poster) + '" alt="' + esc(edu.title) + ' 포스터">'
      : '<div class="edu-thumb">' +
          (edu.series ? '<div class="edu-thumb__series">' + esc(edu.series) + '</div>' : '') +
          '<div class="edu-thumb__title">' + esc(edu.title) + '</div>' +
          (edu.hanja ? '<div class="edu-thumb__hanja">' + esc(edu.hanja) + '</div>' : '') +
          '<div class="edu-thumb__date"><span class="nowrap">' + esc(r.big + ' – ' + r.endBig) + '</span></div>' +
        '</div>';
    var btn = edu.status === 'open'
      ? '<button type="button" class="btn" data-open-edu="' + esc(edu.id) + '">' + (edu.isFull ? '대기 신청하기' : '신청하기') + '</button>'
      : '<button type="button" class="btn btn--ghost" data-open-edu="' + esc(edu.id) + '">안내 보기</button>';
    var remain = edu.isFull
      ? ('정원 마감 · 대기 ' + (edu.waitCount || 0) + '명')
      : ('잔여 <b>' + edu.remaining + '석</b> / 정원 ' + edu.capacity + '명');
    return '<article class="edu-card" data-open-edu="' + esc(edu.id) + '" role="link" tabindex="0" aria-label="' + esc(edu.title) + ' 안내 보기" data-reveal style="--rv-delay:' + (idx * 70) + 'ms">' +
      '<div class="edu-card__thumb">' + thumb + '</div>' +
      '<div class="edu-card__body">' +
        '<div class="edu-card__top">' + statusBadgeHtml(edu) + '</div>' +
        '<h2 class="edu-card__title">' + esc(edu.title) + (edu.hanja ? '<span class="hanja">' + esc(edu.hanja) + '</span>' : '') + '</h2>' +
        B.dateCardHtml(edu, { size: 'sm' }) +
        '<div class="edu-card__meta">' +
          (edu.target ? '<span><b>대상</b>' + esc(edu.target) + '</span>' : '') +
          '<span><b>참가비</b>' + esc(B.feeText(edu.fee)) + '</span>' +
        '</div>' +
        '<div class="edu-card__actions"><span class="edu-card__remain">' + remain + '</span>' + btn + '</div>' +
      '</div>' +
    '</article>';
  }

  function onGridClick(e) {
    var card = e.target.closest('[data-open-edu]');
    if (!card) return;
    navigateToEdu(card.dataset.openEdu);
  }

  // ---------------------------------------------------------------------------
  // 교육 상세
  // ---------------------------------------------------------------------------

  function infoRow(label, valueHtml) {
    return '<div class="info-row"><dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd></div>';
  }
  /* [v2.5] 안내 표 '장소' 행 — 주소는 아래 '오시는 길' 한 곳에만 보이게, 괄호 안 시설명만 짧게 */
  function placeShort(loc) {
    var s = String(loc || '').trim();
    if (!s) return '';
    var m = /\(([^()]+)\)\s*$/.exec(s);
    if (m) return m[1].trim();
    return s;
  }

  /* 오시는 길 — 검증된 공식 위치 정보만 사용 (2026-12-27 확인: 카카오 place_id 11059692 · cosmicbuddha.kr) */
  var LOCATION = {
    name: '비로자나국제선원',
    addrRoad: '서울시 서대문구 홍제내길 42',
    addrFull: '(03642) 서울시 서대문구 홍제내길 42 (홍제동 361-6)',
    lat: '37.584398', lng: '126.936399',
    tel1: '02-6012-1731', tel2: '010-9674-5063',
    kakao: 'https://place.map.kakao.com/11059692',
    route: 'https://map.kakao.com/link/to/' + encodeURIComponent('비로자나국제선원') + ',37.584398,126.936399',
    naver: 'https://map.naver.com/p/search/' + encodeURIComponent('비로자나국제선원'),
    google: 'https://maps.google.com/?cid=3780835659905381526',
    embed: 'https://www.openstreetmap.org/export/embed.html?bbox=126.9314,37.5814,126.9414,37.5874&layer=mapnik&marker=37.584398,126.936399'
  };
  function transitRow(label, html) {
    return '<div class="loc-transit__row"><dt>' + esc(label) + '</dt><dd>' + html + '</dd></div>';
  }
  /* 오시는 길 대중교통 — 사용자 제공 공식 원문 그대로 (2026-12-27 #39093 확정) */
  var JOIN_MAP = {
    ktxLabel: 'KTX 이용 시',
    ktxText: '서울역버스환승센터(6번승강장) → 702A, 702B, 703, 708, 752 탑승 → 홍제역 하차 (20분 소요)\n→ 홍제역 3번출구에서 초록색 마을버스 9번(대)(서대문09) 탑승 → 가산빌라 하차 (10분 소요) → 버스 진행 반대방향 20m',
    subwayLabel: '지하철 이용 시',
    subwayText: '3호선 홍제역 3번출구에서 초록색 마을버스 9번(대)(서대문09) 탑승 → 가산빌라 하차 (10분 소요) → 버스 진행 반대방향 20m',
    parkingLabel: '주차',
    parkingText: '주차가 어려우니 가급적 대중교통을 이용해 주세요. 부득이 주차가 필요하신 경우 전화로 별도 연락해 주세요.'
  };
  var JOIN_BOLD_TOKENS = ['서울역버스환승센터(6번승강장)', '702A, 702B, 703, 708, 752', '3호선 홍제역 3번출구', '홍제역 3번출구', '초록색 마을버스 9번(대)(서대문09)', '가산빌라', '버스 진행 반대방향 20m', '홍제역'];
  function joinMapBold(text) {
    var tokens = JOIN_BOLD_TOKENS.slice().sort(function (a, b) { return b.length - a.length; }).map(function (t) {
      return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    });
    var re = new RegExp('(' + tokens.join('|') + ')', 'g');
    return esc(text).split('\n').map(function (line) { return line.replace(re, '<b>$1</b>'); }).join('<br>');
  }
  /* 주소 복사 · 카카오맵 · 길찾기 · 네이버지도 버튼 (오시는 길 섹션·참가 안내 카드 공용)
     [v2.5] withCopy=false — 참가 안내 카드(완료·조회)에서는 '주소 복사'를 두지 않는다(본문 오시는 길 한 곳에만) */
  function locButtonsHtml(withCopy) {
    var L = LOCATION;
    var copyBtn = (withCopy === false) ? '' : '<button type="button" class="btn btn--ghost loc-btn" data-action="copy-address" data-address="' + esc(L.addrRoad) + '">주소 복사</button>';
    return copyBtn +
      '<a class="btn btn--ghost loc-btn" href="' + esc(L.kakao) + '" target="_blank" rel="noopener">카카오맵</a>' +
      '<a class="btn loc-btn loc-btn--rose" href="' + esc(L.route) + '" target="_blank" rel="noopener">길찾기</a>' +
      '<a class="btn btn--ghost loc-btn" href="' + esc(L.naver) + '" target="_blank" rel="noopener">네이버지도</a>';
  }
  function telLinksHtml() {
    var L = LOCATION;
    /* [v2.6] 전화번호 뒤 점(·) 제거 — 줄바꿈으로 깔끔하게 분리 */
    return '<a class="tel" href="' + B.telUri(L.tel1) + '">' + esc(L.tel1) + '</a><br><a class="tel" href="' + B.telUri(L.tel2) + '">' + esc(L.tel2) + '</a>';
  }
  function locationHtml() {
    var L = LOCATION;
    var h = '';
    h += '<h2 class="sec-label" id="locationTitle">LOCATION · 오시는 길</h2>';
    h += '<h3 class="location-name">' + esc(L.name) + '</h3>';
    h += '<button type="button" class="copy-big loc-copy-btn" data-action="copy-location">오시는 길 복사</button>';
    h += '<div class="location-map"><iframe src="' + esc(L.embed) + '" loading="lazy" title="비로자나국제선원 지도" referrerpolicy="no-referrer-when-downgrade"></iframe></div>';
    h += '<div class="location-addr">' +
      '<p class="location-addr__label">주소</p>' +
      '<p class="location-addr__text">' + esc(L.addrFull) + '</p>' +
      '<p class="location-addr__map"><a class="link" href="' + esc(L.google) + '" target="_blank" rel="noopener">구글지도에서 보기</a></p>' +
    '</div>';
    h += '<div class="location-actions">' + locButtonsHtml() + '</div>';
    h += '<div class="location-transit"><div class="loc-transit__title">대중교통 안내</div><dl class="loc-transit__list">';
    h += transitRow(JOIN_MAP.ktxLabel, joinMapBold(JOIN_MAP.ktxText));
    h += transitRow(JOIN_MAP.subwayLabel, joinMapBold(JOIN_MAP.subwayText));
    /* [v2.5] 전화번호는 맨 위 [안내] 표 '문의' 한 곳에만 — 여기서는 번호 없이 주차 안내만 */
    h += transitRow(JOIN_MAP.parkingLabel, esc(JOIN_MAP.parkingText));
    h += '</dl></div>';
    return h;
  }

  /* --------------------------------------------------------------------------
     조사선과 마음수행 — 신청 완료·조회 화면의 '참가 전 꼭 확인해 주세요' (+ 오시는 길)
     다른 교육에는 조사선 문구가 뜨지 않게 교육 id·제목으로 분리
     -------------------------------------------------------------------------- */
  function isJosaseon(edu) {
    if (!edu) return false;
    var id = String(edu.id || '').toLowerCase(), title = String(edu.title || '');
    return id.indexOf('josaseon') !== -1 || title.indexOf('조사선') !== -1;
  }
  var JOIN_NOTICE = {
    title: '참가 전 꼭 확인해 주세요',
    intro: '2월 26일(금) <조사선과 마음수행>이 시작됩니다. 아래 내용을 미리 숙지해 주시기 바랍니다.',
    items: [
      '2월 26일(금) 오전 8시 10분까지 비로자나국제선원(서울시 서대문구 홍제내길 42)으로 도착해 주세요.',
      '개인 물품은 지하 교육관에 두시고, 가사와 두루마기를 착용한 뒤 3층 법당에 착석해 주세요.',
      '화장실은 비구니 스님은 2층·3층, 비구 스님은 1층을 이용해 주세요.',
      '주차는 개인별로 안내해 드린 장소에 주차해 주세요.',
      '개인 세면도구(칫솔, 수건, 목욕용품)를 지참해 주세요.',
      '가능하시면 개인 텀블러나 컵을 사용해 주세요.',
      '이불·요·베개에는 본인 법명을 견출지에 적어 붙이고 사용해 주세요. (숙식 시)',
      '예불과 마지는 죽비로 합니다.'
    ],
    closing: '그 외 궁금한 점이 있으시면 아래 문의 번호로 연락해 주세요. 2월 26일(금) 반갑게 뵙겠습니다.'
  };
  function mapLinksText() {
    var L = LOCATION;
    return '지도 — 카카오맵: ' + L.kakao + ' / 길찾기: ' + L.route + ' / 네이버지도: ' + L.naver + ' / 구글지도: ' + L.google;
  }
  function joinNoticeHtml(edu) {
    if (!isJosaseon(edu)) return '';
    var L = LOCATION;
    var h = '<section class="join-card" role="region" aria-label="' + esc(JOIN_NOTICE.title) + '">';
    h += '<h3 class="join-card__title">' + esc(JOIN_NOTICE.title) + '</h3>';
    h += '<button type="button" class="copy-big join-copy-btn" data-action="copy-join-notice">안내 전체 복사</button>';
    h += '<p class="join-card__intro">' + esc(JOIN_NOTICE.intro) + '</p>';
    h += '<ol class="join-list">' + JOIN_NOTICE.items.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol>';
    h += '<p class="join-card__closing">' + esc(JOIN_NOTICE.closing) + '</p>';
    h += '<div class="join-map">';
    h += '<h4 class="join-map__title">오시는 길</h4>';
    h += '<p class="join-map__addr">' + esc(L.addrFull) + '</p>';
    h += '<dl class="join-map__list">';
    h += '<div class="join-map__row"><dt>' + esc(JOIN_MAP.ktxLabel) + '</dt><dd>' + joinMapBold(JOIN_MAP.ktxText) + '</dd></div>';
    h += '<div class="join-map__row"><dt>' + esc(JOIN_MAP.subwayLabel) + '</dt><dd>' + joinMapBold(JOIN_MAP.subwayText) + '</dd></div>';
    h += '<div class="join-map__row"><dt>' + esc(JOIN_MAP.parkingLabel) + '</dt><dd>' + esc(JOIN_MAP.parkingText) + '</dd></div>';
    h += '</dl>';
    h += '<div class="location-actions join-map__actions">' + locButtonsHtml() + '</div>';
    h += '<p class="join-map__tel"><b>문의</b> ' + telLinksHtml() + '</p>';
    h += '</div></section>';
    return h;
  }
  /* 안내 복사 — 참가 안내(1~8번) + 오시는 길(주소·KTX·지하철·주차·전화) + 지도 링크를 한 번에 */
  function joinNoticeCopyText() {
    var L = LOCATION;
    var lines = ['[' + JOIN_NOTICE.title + ']', JOIN_NOTICE.intro, ''];
    JOIN_NOTICE.items.forEach(function (t, i) { lines.push((i + 1) + '. ' + t); });
    lines.push('', JOIN_NOTICE.closing, '', '<오시는 길 — ' + L.name + '>', L.addrFull);
    lines.push(JOIN_MAP.ktxLabel + ': ' + JOIN_MAP.ktxText);
    lines.push(JOIN_MAP.subwayLabel + ': ' + JOIN_MAP.subwayText);
    lines.push(JOIN_MAP.parkingLabel + ': ' + JOIN_MAP.parkingText);
    lines.push('문의: ' + L.tel1 + ' / ' + L.tel2);
    lines.push(mapLinksText());
    return lines.join('\n');
  }
  /* 오시는 길 복사 — 주소·KTX·지하철·주차·전화 + 지도 링크 */
  function locationCopyText() {
    var L = LOCATION;
    var lines = ['[오시는 길] ' + L.name, L.addrFull];
    lines.push(JOIN_MAP.ktxLabel + ': ' + JOIN_MAP.ktxText);
    lines.push(JOIN_MAP.subwayLabel + ': ' + JOIN_MAP.subwayText);
    lines.push(JOIN_MAP.parkingLabel + ': ' + JOIN_MAP.parkingText);
    lines.push('문의: ' + L.tel1 + ' / ' + L.tel2);
    lines.push(mapLinksText());
    return lines.join('\n');
  }
  /* 교육 안내 표의 '일정' 행: 2027. 02. 26 (금) 08:30 ~ 02. 28 (일) 16:00 · 2박 3일 (앞의 02.26 중복 표기 없앰) */
  function scheduleValueHtml(edu) {
    var s = B.parseYmd(edu.startDate), e = B.parseYmd(edu.endDate) || s;
    if (!s) return '';
    function ymd(d, withYear) {
      return (withYear ? d.getFullYear() + '. ' : '') + B.pad2(d.getMonth() + 1) + '. ' + B.pad2(d.getDate()) + ' (' + B.weekdayKo(d) + ')';
    }
    var sameYear = s.getFullYear() === e.getFullYear();
    var st = edu.startTime || '', et = edu.endTime || '';
    var nights = Math.round((new Date(e.getFullYear(), e.getMonth(), e.getDate()) - new Date(s.getFullYear(), s.getMonth(), s.getDate())) / 86400000);
    var nightText = nights <= 0 ? '당일' : (nights + '박 ' + (nights + 1) + '일');
    var a = ymd(s, true) + (st ? ' ' + st : '');
    var b = ymd(e, !sameYear) + (et ? ' ' + et : '');
    return '<span class="nowrap">' + esc(a) + '</span> ~ <span class="nowrap">' + esc(b) + '</span> · ' + esc(nightText);
  }
  function kvRow(label, valueHtml, isHtml) {
    return '<div class="done-kv__row"><b>' + esc(label) + '</b><span>' + (isHtml ? String(valueHtml || '') : esc(valueHtml)) + '</span></div>';
  }

  function lookupBadgeCount(eduId) {
    return B.myForEdu(eduId).length;
  }

  function renderDetail(opts) {
    opts = opts || {};
    els.list.hidden = true; els.loading.hidden = true; els.detail.hidden = false;
    var edu = currentEdu();
    if (!edu) {
      els.detail.innerHTML = '<div class="wrap wrap--narrow">' +
        '<div class="notice notice--rose" style="margin-top:12px">교육을 찾을 수 없습니다. 링크를 다시 확인해 주세요.</div></div>';
      updateStickyMetrics();
      return;
    }
    var qs = questionsFor(edu.id);
    var view = computeView(edu);
    els.detail.innerHTML = detailHtml(edu, qs, view);
    refreshMyRecords(edu.id);
    updateStickyMetrics();
    observeHeaderSize();
    initScrollSpy();
    updateLookupBadge();
    if (state.ui.lookupOpen) showLookupOverlay(true);
    updateCtaBar();
    initReveal();
    setTimeout(function () { updateStickyMetrics(); updateCtaBar(); }, 350);
    if (opts.scrollTo) {
      var el = $(opts.scrollTo);
      if (el) el.scrollIntoView({ block: 'start' });
    }
  }

  function applyTabLabel(edu, view) {
    if (edu.status === 'open') return view.isFull ? '대기 신청' : '신청';
    if (edu.status === 'upcoming') return '접수 예정';
    if (edu.status === 'closed') return '접수 마감';
    return '종료';
  }

  function detailHtml(edu, qs, view) {
    var r = view.range;
    var hasPoster = !!edu.poster;
    var hanja = edu.hanja ? String(edu.hanja).slice(0, 4) : '';
    var hasProgram = Array.isArray(edu.program) && edu.program.length > 0;
    var t = edu.teacher || {};
    var hasTeacher = !!(t.name || t.bio);
    var waitMode = view.canApply && view.isFull;
    var lc = lookupBadgeCount(edu.id);
    var h = '';

    // ---- 상단 고정 섹션 이동 탭 바 (1줄 · 5칸: 안내·강사·입금·신청·조회·취소 — 교육 안내와 일정표를 '안내' 하나로 통합)
    h += '<nav class="sec-tabs" id="secTabs" aria-label="교육 안내 빠른 이동"><div class="sec-tabs__inner">';
    h += '<button type="button" class="sec-tab" data-tab-target="sec-info">안내</button>';
    if (hasTeacher) h += '<button type="button" class="sec-tab" data-tab-target="sec-teacher">강사</button>';
    h += '<button type="button" class="sec-tab" data-tab-target="sec-pay">입금</button>';
    h += '<button type="button" class="sec-tab sec-tab--apply" data-tab-target="sec-apply"' + (view.canApply ? '' : ' disabled') + '>' + esc(applyTabLabel(edu, view)) + '</button>';
    h += '<button type="button" class="sec-tab sec-tab--lookup" data-action="open-lookup" aria-haspopup="dialog" aria-expanded="false">조회·취소<span class="sec-tab__count" id="lookupCount"' + (lc ? '' : ' hidden') + '>' + lc + '</span></button>';
    h += '</div></nav>';

    h += '<div class="wrap wrap--narrow detail-wrap">';
    /* [v2.5] 개별 교육 신청 페이지(?edu=)에서는 '← 교육 목록으로'를 보이지 않는다 — 각 교육을 따로 신청하는 페이지 */
    h += '<article class="poster-frame">';

    // ---- 히어로: 제목 · 상태 · 일정 카드 (신청 버튼은 상단 고정 탭에만 둔다)
    h += '<header class="hero' + (hasPoster ? ' hero--plain' : '') + '">';
    if (hanja) h += '<div class="watermark" aria-hidden="true">' + esc(hanja) + '</div>';
    if (edu.series) h += '<p class="eyebrow eyebrow--hero">' + esc(edu.series) + '</p>';
    h += '<h1>' + esc(edu.title) + (edu.hanja ? '<span class="hanja">' + esc(edu.hanja) + '</span>' : '') + '</h1>';
    h += '<div class="hero__badges">' + statusBadgeHtml(edu);
    if (waitMode) h += '<span class="badge badge--gray">대기 ' + view.waitCount + '명</span>';
    h += '</div>';
    h += B.dateCardHtml(edu, { size: 'hero' });
    if (waitMode) {
      h += '<div class="full-banner">정원(' + view.cap + '명)이 마감되어 지금은 대기자로 접수됩니다. 지금 신청하시면 <b>대기자 ' + (view.waitCount + 1) + '번</b>으로 등록됩니다. (현재 대기 ' + view.waitCount + '명)</div>';
    } else if (view.canApply && view.cap > 0) {
      h += '<p class="wait-note">정원 ' + view.cap + '명 마감 후에는 대기자로 접수됩니다.</p>';
    }
    if (!hasPoster && edu.intro) h += '<p class="intro">' + esc(edu.intro) + '</p>';
    h += '</header>';

    // ---- 포스터 이미지 (등록된 경우)
    if (hasPoster) {
      h += '<div class="poster-box"><img id="posterImg" src="' + esc(edu.poster) + '" alt="' + esc(edu.title) + ' 포스터"><p class="poster-hint">포스터를 누르면 크게 볼 수 있습니다.</p></div>';
    }

    // ---- ① 안내
    h += '<section class="body-sec" id="sec-info" data-sec data-reveal>';
    h += '<h2 class="sec-label">GUIDANCE · 교육 안내</h2>';
    h += '<dl class="info-grid">';
    h += infoRow('일정', scheduleValueHtml(edu));
    if (edu.target) h += infoRow('대상', esc(edu.target));
    h += infoRow('정원', view.isFull
      ? ('정원(' + view.cap + '명)이 마감되어 지금은 대기자로 접수됩니다.')
      : (view.canApply ? ('정원 ' + view.cap + '명 마감 후에는 대기자로 접수됩니다.') : ('선착순 ' + view.cap + '명 (마감 시 대기자 순번 등록)')));
    h += infoRow('참가비', '<strong>' + esc(B.feeText(edu.fee)) + '</strong>' + (Number(edu.fee) > 0 ? ' (' + esc(B.won(edu.fee)) + ')' : '') + ' <button type="button" class="link-btn" data-tab-target="sec-pay">입금 안내 보기</button>');
    if (edu.location) h += infoRow('장소', esc(placeShort(edu.location)) + ' <button type="button" class="link-btn" data-action="goto-location">오시는 길 보기</button>');
    var contact = edu.contact || ((state.settings.orgName || '') + ' ' + (state.settings.defaultContact || '')).trim();
    if (contact) h += infoRow('문의', B.telLink(contact));
    h += '</dl>';
    var pct = view.cap > 0 ? Math.min(100, Math.round(view.confirmed / view.cap * 100)) : 0;
    var leftText = view.isFull
      ? ('정원 마감' + (view.waitCount ? ' · 대기 ' + view.waitCount + '명' : ''))
      : ('잔여 ' + view.remaining + '석' + (view.waitCount ? ' · 대기 ' + view.waitCount + '명' : ''));
    h += '<div class="seat-bar">' +
      '<span class="seat-bar__text">현재 신청 현황 <strong>' + view.confirmed + ' / ' + view.cap + '명</strong></span>' +
      '<div class="bar-track" aria-hidden="true"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
      '<span class="seat-bar__left' + (view.isFull ? ' is-full' : '') + '">' + esc(leftText) + '</span>' +
      '</div>';
    if (hasPoster && edu.intro) h += '<p class="intro intro--insec">' + esc(edu.intro) + '</p>';
    h += '</section>';

    // ---- ② 강좌·수행 일정 (상단 탭은 '안내' 하나로 통합 — 이 구간도 '안내' 탭 구간으로 친다)
    if (hasProgram) {
      h += '<section class="body-sec" id="sec-schedule" data-sec data-tab-group="sec-info" data-reveal>';
      h += '<h2 class="sec-label">PROGRAM · 강좌 및 수행 일정</h2>';
      var n = 0;
      edu.program.forEach(function (day, di) {
        h += '<div class="day-block"><div class="day-head">' + (di + 1) + '일차' + (day.date ? ' · ' + esc(day.date) : '') + '</div><ul class="day-list">';
        (day.items || []).forEach(function (it) {
          n += 1;
          h += '<li><span class="num">' + n + '.</span><span>' + esc(it) + '</span></li>';
        });
        h += '</ul></div>';
      });
      h += '</section>';
    }

    // ---- ③ 강사
    if (hasTeacher) {
      h += '<section class="body-sec" id="sec-teacher" data-sec data-reveal>';
      h += '<h2 class="sec-label">TEACHER · 강사 소개</h2>';
      h += '<aside class="teacher-card">';
      if (t.role) h += '<div class="teacher-role">' + esc(t.role) + '</div>';
      if (t.name) h += '<h3 class="teacher-name">' + esc(t.name) + '</h3>';
      if (t.bio) {
        var lines = String(t.bio).split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
        h += '<ul class="teacher-bio">' + lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>';
      }
      if (t.books) h += '<div class="teacher-books">저서: ' + esc(t.books) + '</div>';
      h += '</aside></section>';
    }

    // ---- ④ 입금
    h += '<section class="body-sec" id="sec-pay" data-sec data-reveal>';
    h += '<h2 class="sec-label">PAYMENT · 입금 안내</h2>';
    h += payBoxHtml(edu, view);
    h += '</section>';

    h += '</article></div>';

    // ---- ⑤ 신청 (신청서가 곧바로 시작 — 조회·취소는 상단 탭의 별도 화면)
    h += '<div class="wrap wrap--narrow detail-apply-wrap">';
    h += '<section class="apply-wrap" id="sec-apply" data-sec aria-label="신청서 작성"><div class="card form-card" id="formCard" data-reveal>' + formCardHtml(edu, qs, view) + '</div></section>';
    h += '</div>';

    // ---- ⑤-1 오시는 길 (신청서 바로 아래 · 푸터 위)
    h += '<div class="wrap wrap--narrow detail-location-wrap">';
    h += '<section class="location-sec" id="sec-location" aria-labelledby="locationTitle"><div class="card form-card location-card" data-reveal>' + locationHtml() + '</div></section>';
    h += '</div>';

    // ---- ⑥ 조회·취소 전용 화면 (상단 탭에서 열림)
    h += '<div class="lookup-view" id="lookupView" hidden role="dialog" aria-modal="true" aria-labelledby="lookupViewTitle">' +
      '<div class="lookup-view__bar"><div class="wrap wrap--narrow lookup-view__barrow">' +
        '<h2 class="lookup-view__title" id="lookupViewTitle">신청 조회 · 취소</h2>' +
        '<button type="button" class="btn btn--ghost btn--sm" id="lookupCloseBtn" data-action="close-lookup">닫기</button>' +
      '</div></div>' +
      '<div class="wrap wrap--narrow lookup-view__body"><div class="card my-panel" id="myPanel">' + lookupPanelHtml(edu) + '</div></div>' +
    '</div>';

    // 하단 고정 CTA 바(#ctaBar)는 index.html 의 .app-shell 고정 슬롯에 있음 (재렌더해도 그대로 유지)

    return h;
  }

  function payBoxHtml(edu, view) {
    var accNo = B.accountNumberOf(edu.bankInfo);
    var amount = '참가비 ' + esc(B.feeText(edu.fee)) + (Number(edu.fee) > 0 ? ' (' + esc(B.won(edu.fee)) + ')' : '');
    /* [v2.5] 계좌번호는 이 카드 한 곳에만 — 숫자 덩이는 nowrap 으로 감싸 390px에서도 중간 줄바꿈(277/347) 금지 */
    var bank = '';
    if (edu.bankInfo) {
      var bankHtml = esc(edu.bankInfo).replace(/(\d[\d-]{5,}\d)/g, '<span class="nowrap">$1</span>');
      bank = '<div class="pay-box__bank">' + bankHtml + '</div>';
    }
    var copy = accNo ? '<div class="pay-box__copy"><button type="button" class="btn btn--soft" data-action="copy-account" data-account="' + esc(accNo) + '">계좌번호 복사</button><span class="copy-hint">숫자만 복사됨</span></div>' : '';
    if (view.canApply && view.isFull) {
      return '<div class="pay-box" id="payBox">' +
        '<div class="pay-box__title">대기자 확정 연락 후 입금 안내</div>' +
        '<p class="pay-box__note">지금은 참가비를 입금하지 마세요. 정원에 자리가 생겨 <b>대기자 확정 연락을 받으신 뒤</b> 아래 계좌로 입금해 주시면 됩니다.</p>' +
        '<div class="pay-box__amount">' + amount + '</div>' + bank + copy +
      '</div>';
    }
    return '<div class="pay-box" id="payBox">' +
      '<div class="pay-box__title">참가비를 먼저 입금하신 뒤 신청서를 작성해 주세요.</div>' +
      '<div class="pay-box__amount">' + amount + '</div>' + bank + copy +
      '<p class="pay-box__note">입금자명은 신청자 법명과 같게 적어 주시면 확인이 빠릅니다. 입금하신 날짜와 입금자명을 신청서에 적어 주세요.</p>' +
    '</div>';
  }

  function applyPayHtml(edu, view) {
    if (view.canApply && view.isFull) {
      var amountW = esc(B.feeText(edu.fee)) + (Number(edu.fee) > 0 ? ' (' + esc(B.won(edu.fee)) + ')' : '');
      return '<div class="apply-pay apply-pay--wait">' +
        '<div class="apply-pay__row"><span class="apply-pay__label">참가비</span><span class="apply-pay__val">' + amountW + '</span></div>' +
        '<p class="apply-pay__note">지금은 입금하지 마세요. 정원에 자리가 생겨 <b>대기자 확정 연락을 받으신 뒤</b> 입금해 주세요.</p>' +
      '</div>';
    }
    /* [v2.5] 신청 폼 위 중복 계좌번호·복사 버튼 제거 — 딱 1줄 안내와 계좌 카드로 가는 짧은 링크만 */
    return '<div class="apply-pay">' +
      '<p class="apply-pay__note">입금 후 아래 입금일자와 입금자명을 적어 주세요. <button type="button" class="link-btn" data-action="goto-account">입금 계좌 보기</button></p>' +
    '</div>';
  }

  // ---------------------------------------------------------------------------
  // 신청 조회 · 취소 (상단 탭에서 열리는 전용 화면)
  // ---------------------------------------------------------------------------

  function lookupPanelHtml(edu) {
    var q = state.ui.lookupQuery || {};
    var h = '<p class="my-panel__sub">이 기기에 저장된 신청은 바로 아래에 보입니다. 다른 기기에서 신청하셨다면 법명과 휴대전화 번호가 모두 맞아야 조회·취소할 수 있습니다.</p>';
    h += '<div id="myCards">' + myCardsHtml(edu) + '</div>';
    h += '<div class="lookup-box">' +
      '<h3 class="my-panel__title">다른 기기에서 내 신청 조회</h3>' +
      '<div class="lookup-grid">' +
        '<div class="field" style="margin-bottom:0"><label for="lookupName">법명</label><input class="input" id="lookupName" value="' + esc(q.dharmaName || '') + '" placeholder="예: 묘안" autocomplete="off"></div>' +
        '<div class="field" style="margin-bottom:0"><label for="lookupPhone">휴대전화 번호</label><input class="input" id="lookupPhone" type="tel" inputmode="numeric" maxlength="13" value="' + esc(q.phone || '010-') + '" placeholder="010-1234-5678" autocomplete="off"></div>' +
      '</div>' +
      '<button type="button" class="btn btn--ghost" data-action="do-lookup">신청 조회하기</button>' +
      '<div id="lookupResults">' + lookupResultsHtml() + '</div>' +
    '</div>';
    return h;
  }

  function localRecords(eduId) {
    return B.myForEdu(eduId).map(function (rec) {
      var fresh = state.ui.myStatus[rec.kind + ':' + rec.no] || null;
      var out = {
        kind: rec.kind, no: rec.no,
        status: fresh ? fresh.status : rec.status,
        waitOrder: fresh ? fresh.waitOrder : rec.waitOrder,
        promotedAppNo: (fresh && fresh.promotedAppNo) || rec.promotedAppNo || '',
        fee: rec.fee, depositDate: rec.depositDate || '', depositor: rec.depositor || '',
        createdAt: rec.createdAt || '', dharmaName: rec.dharmaName || '', phoneMasked: rec.phoneMasked || '',
        cancelToken: rec.cancelToken, source: 'local'
      };
      if (fresh && fresh.kind === 'application') {
        out.fee = fresh.fee; out.depositDate = fresh.depositDate || ''; out.depositor = fresh.depositor || '';
        out.createdAt = fresh.createdAt || out.createdAt;
      }
      return out;
    });
  }

  function allRecords(eduId) {
    var local = localRecords(eduId);
    var lookup = (state.ui.lookupResults && state.ui.lookupResults.eduId === eduId) ? state.ui.lookupResults.records : [];
    var extra = lookup.filter(function (l) {
      return !local.some(function (r) { return r.kind === l.kind && r.no === l.no; });
    });
    return local.concat(extra);
  }

  function waitOrderText(r) {
    var n = Number(r.waitOrder) || 0;
    return n > 0 ? ('대기 ' + n + '번') : '대기자';
  }

  function recordBadge(r) {
    if (r.kind === 'application') return B.appBadge(r.status, true);
    if (r.status === '승격') return '<span class="badge badge--green">참가 확정</span>';
    if (r.status === '취소') return '<span class="badge badge--gray">취소됨</span>';
    if (r.status === '연락완료') return '<span class="badge badge--amber">연락완료</span>';
    return '<span class="badge badge--amber">' + esc(waitOrderText(r)) + '</span>';
  }

  function recordNote(r) {
    if (r.kind === 'application') {
      var st = B.normStatus(r.status);
      if (st === '미확인') return '통장 확인 전입니다. 입금이 확인되면 납부로 바뀝니다.';
      if (st === '납부') return '참가비 입금이 확인되었습니다.';
      if (st === '미납') return '입금이 확인되지 않았습니다. 입금하신 뒤 확인해 주세요.';
      if (st === '취소요청') return '취소요청(환불대기) 상태입니다. 환불이 확인되면 환불완료로 바뀝니다.';
      if (st === '환불완료') return '환불이 완료되었습니다.';
      return '';
    }
    if (r.status === '대기') return waitOrderText(r) + '으로 등록되어 있습니다. 자리가 나면 남겨 주신 휴대전화로 연락드립니다.';
    if (r.status === '연락완료') return waitOrderText(r) + ' · 연락드렸습니다. 확정되면 참가자로 등록됩니다.';
    if (r.status === '승격') return '참가자로 확정되었습니다. ' + (r.promotedAppNo ? (B.serialText(r.promotedAppNo) + '번 참가 신청 — ') : '') + '입금 안내를 확인해 주세요.';
    if (r.status === '취소') return '대기 신청이 취소되었습니다.';
    return '';
  }

  function myCardsHtml(edu) {
    var all = allRecords(edu.id);
    if (!all.length) {
      return '<div class="notice">이 기기에 저장된 신청 내역이 없습니다. 다른 기기에서 신청하셨다면 아래 <b>다른 기기에서 내 신청 조회</b>에서 법명과 휴대전화 번호로 조회해 주세요.</div>';
    }
    return all.map(function (r) { return myCardHtml(edu, r); }).join('');
  }

  function recordHeading(r) {
    if (r.kind === 'waitlist') return '대기 신청 · ' + waitOrderText(r);
    return '참가 신청 · 번호 ' + B.serialText(r.no);
  }

  function myCardHtml(edu, r) {
    var key = r.kind + ':' + r.no;
    var rs = B.normStatus(r.status);
    var active = (r.kind === 'application' && (rs === '미확인' || rs === '납부' || rs === '미납')) ||
                 (r.kind === 'waitlist' && (r.status === '대기' || r.status === '연락완료'));
    var h = '<div class="my-card" data-record="' + esc(r.kind + ':' + B.serialText(r.no)) + '">';
    h += '<div class="my-card__top"><span class="my-card__no">' + esc(recordHeading(r)) + '</span>' + recordBadge(r) + '</div>';
    h += '<p class="my-card__line"><b>법명</b>' + esc(r.dharmaName || '') + '</p>';
    h += '<p class="my-card__line"><b>휴대전화</b>' + esc(r.phoneMasked || '') + '</p>';
    if (r.createdAt) h += '<p class="my-card__line"><b>' + (r.kind === 'waitlist' ? '신청일시' : '접수일시') + '</b>' + esc(r.createdAt) + '</p>';
    if (r.kind === 'application') {
      h += '<p class="my-card__line"><b>참가비</b>' + esc(B.feeText(r.fee)) + '</p>';
      if (r.depositDate || r.depositor) h += '<p class="my-card__line"><b>입금</b>' + esc(r.depositDate || '-') + ' · ' + esc(r.depositor || '-') + '</p>';
    } else if (r.status === '대기' || r.status === '연락완료') {
      h += '<p class="my-card__line"><b>순번</b>' + esc(waitOrderText(r)) + '</p>';
    }
    h += '<p class="my-card__line">' + esc(recordNote(r)) + '</p>';
    if (active) {
      h += '<div class="my-card__actions"><button type="button" class="btn btn--rose-soft" data-action="open-cancel" data-kind="' + esc(r.kind) + '" data-no="' + esc(r.no) + '" data-source="' + esc(r.source) + '">' + (r.kind === 'waitlist' ? '대기 취소하기' : '신청 취소하기') + '</button></div>';
    }
    if (state.ui.cancelFor === key) h += cancelFormHtml(r);
    h += '</div>';
    /* 본 신청(미확인·납부·미납)이면 참가 안내 + 오시는 길을 함께 보여 준다 (취소·대기 제외) */
    if (r.kind === 'application' && active) h += joinNoticeHtml(edu);
    return h;
  }

  function cancelFormHtml(r) {
    var key = r.kind + ':' + r.no;
    var h = '<div class="cancel-form" data-cancel-form="' + esc(key) + '">';
    h += '<div class="field"><label for="cancelReason">취소 사유 <span class="opt">선택</span></label><textarea class="textarea" id="cancelReason" placeholder="예: 일정이 겹쳐 참석이 어렵습니다."></textarea></div>';
    if (r.kind === 'application') {
      /* [v2.6] 신청 취소는 환불 은행·계좌번호·예금주 모두 필수 */
      h += '<div class="field"><label for="refundBank">환불받을 은행 <span class="req">필수</span></label><input class="input" id="refundBank" placeholder="예: 국민은행"><p class="field-error" id="err_refundBank" hidden></p></div>';
      h += '<div class="form-grid">' +
        '<div class="field"><label for="refundAccount">환불받을 계좌번호 <span class="req">필수</span></label><input class="input" id="refundAccount" inputmode="numeric" placeholder="예: 000-00-000000"><p class="field-error" id="err_refundAccount" hidden></p></div>' +
        '<div class="field"><label for="refundHolder">예금주 <span class="req">필수</span></label><input class="input" id="refundHolder" placeholder="예금주 성명"><p class="field-error" id="err_refundHolder" hidden></p></div>' +
      '</div>';
    }
    h += '<div class="notice notice--amber">' + (r.kind === 'application'
      ? '취소를 요청하면 상태가 <b>취소요청(환불대기)</b>로 바뀌고, 환불이 확인되면 <b>환불완료</b>가 됩니다.'
      : '대기 신청을 취소하면 대기 순번에서 빠집니다.') + '</div>';
    h += '<div class="my-card__actions">' +
      '<button type="button" class="btn btn--rose-soft" data-action="submit-cancel" data-kind="' + esc(r.kind) + '" data-no="' + esc(r.no) + '" data-source="' + esc(r.source) + '">취소 요청하기</button>' +
      '<button type="button" class="btn btn--ghost" data-action="close-cancel">닫기</button>' +
      '</div></div>';
    return h;
  }

  function lookupResultsHtml() {
    var lr = state.ui.lookupResults;
    if (!lr || lr.eduId !== state.eduId) return '';
    if (!lr.records.length) {
      return '<div class="notice notice--amber" style="margin-top:14px">일치하는 신청 내역이 없습니다. 법명과 휴대전화 번호를 다시 확인해 주세요.</div>';
    }
    return '<div style="margin-top:16px"><h3 class="my-panel__title" style="font-size:1.05rem;margin-bottom:8px">조회 결과</h3>' +
      lr.records.map(function (r) { return myCardHtml(currentEdu(), r); }).join('') +
    '</div>';
  }

  function refreshMyPanel() {
    var edu = currentEdu();
    var p = $('myPanel');
    if (!edu || !p) return;
    p.innerHTML = lookupPanelHtml(edu);
    updateLookupBadge();
  }

  function updateLookupBadge() {
    var countEl = $('lookupCount');
    if (!countEl) return;
    var n = state.eduId ? lookupBadgeCount(state.eduId) : 0;
    countEl.textContent = n > 0 ? String(n) : '';
    countEl.hidden = !(n > 0);
    var tab = document.querySelector('#secTabs .sec-tab--lookup');
    if (tab) tab.setAttribute('aria-label', '조회·취소' + (n > 0 ? ' (내 신청 ' + n + '건)' : ''));
  }

  function paintLookupTab(open) {
    var tab = document.querySelector('#secTabs .sec-tab--lookup');
    var v = $('lookupView');
    if (v) v.hidden = !open;
    document.body.classList.toggle('lookup-open', !!open);
    var tabs = B.$$('#secTabs [data-tab-target]');
    if (open) {
      tabs.forEach(function (t) { t.classList.remove('is-active'); t.removeAttribute('aria-current'); });
      if (tab) { tab.classList.add('is-active'); tab.setAttribute('aria-expanded', 'true'); }
    } else {
      if (tab) { tab.classList.remove('is-active'); tab.setAttribute('aria-expanded', 'false'); }
    }
  }

  function showLookupOverlay(silent) {
    var v = $('lookupView');
    if (!v) return;
    refreshMyPanel();
    paintLookupTab(true);
    if (!silent) {
      var title = $('lookupViewTitle');
      if (title) { title.setAttribute('tabindex', '-1'); try { title.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } }
    }
  }

  function openLookup() {
    var edu = currentEdu();
    if (!edu) return;
    state.ui.lookupOpen = true;
    showLookupOverlay(false);
    updateCtaBar();
  }

  function closeLookup() {
    state.ui.lookupOpen = false;
    paintLookupTab(false);
    updateCtaBar();
    if (typeof window.__beaSetSecActive === 'function') {
      // 닫히면 현재 위치의 섹션으로 강조를 되돌린다
      window.dispatchEvent(new Event('scroll'));
    }
  }

  function refreshMyRecords(eduId) {
    var recs = B.myForEdu(eduId);
    if (!recs.length) return;
    B.callApi('getMyRecords', {
      records: recs.map(function (r) { return { eduId: r.eduId, kind: r.kind, no: r.no, cancelToken: r.cancelToken }; })
    }).then(function (res) {
      if (!res.ok || !res.records) return;
      var map = {};
      res.records.forEach(function (r) { map[r.kind + ':' + r.no] = r; });
      state.ui.myStatus = map;
      var changed = false;
      res.records.forEach(function (r) {
        B.patchMyRecord(r.eduId, r.kind, r.no, { status: r.status });
        if (r.kind === 'waitlist' && r.status === '승격' && r.promotedAppNo) {
          var has = B.myForEdu(eduId).some(function (x) { return x.kind === 'application' && x.no === r.promotedAppNo; });
          if (!has) {
            var src = recs.filter(function (x) { return x.kind === 'waitlist' && x.no === r.no; })[0];
            if (src) {
              B.saveMyRecord({ eduId: eduId, eduTitle: src.eduTitle, kind: 'application', no: r.promotedAppNo, cancelToken: src.cancelToken, dharmaName: src.dharmaName, phoneMasked: src.phoneMasked, status: '미납', createdAt: r.createdAt || src.createdAt });
              changed = true;
            }
          }
        }
      });
      if (state.eduId === eduId) refreshMyPanel();
      if (changed) refreshMyRecords(eduId);
    });
  }

  function doLookup(silent) {
    var edu = currentEdu();
    if (!edu) return;
    var nameEl = $('lookupName'), phoneEl = $('lookupPhone');
    var name = (nameEl && nameEl.value || '').trim();
    var phone = (phoneEl && phoneEl.value || '').trim();
    var digits = B.onlyDigits(phone);
    if (!silent) {
      if (!name) { B.toast('법명을 입력해 주세요.', true); if (nameEl) nameEl.focus(); return; }
      if (digits.length < 10 || digits === '010') { B.toast('휴대전화 번호를 입력해 주세요.', true); if (phoneEl) phoneEl.focus(); return; }
    }
    if (!name || digits.length < 10 || digits === '010') return;
    B.callApi('lookupApplication', { eduId: edu.id, dharmaName: name, phone: phone }).then(function (res) {
      if (!res.ok) { if (!silent) B.toast(res.message || '조회하지 못했습니다.', true); return; }
      state.ui.lookupQuery = { dharmaName: name, phone: phone };
      var masked = B.maskPhone(phone);
      var records = [];
      (res.applications || []).forEach(function (a) {
        records.push({ kind: 'application', no: a.appNo, status: a.status, fee: a.fee, depositDate: a.depositDate, depositor: a.depositor, createdAt: a.createdAt, dharmaName: name, phoneMasked: masked, source: 'lookup' });
      });
      (res.waitlists || []).forEach(function (w) {
        records.push({ kind: 'waitlist', no: w.waitNo, status: w.status, waitOrder: w.waitOrder, promotedAppNo: w.promotedAppNo, createdAt: w.createdAt, dharmaName: name, phoneMasked: masked, source: 'lookup' });
      });
      state.ui.lookupResults = { eduId: edu.id, records: records };
      refreshMyPanel();
      if (!silent) B.toast(records.length ? '신청 내역을 찾았습니다.' : '일치하는 신청 내역이 없습니다.');
    });
  }

  function submitCancel(btn) {
    var edu = currentEdu();
    if (!edu) return;
    var kind = btn.dataset.kind, no = btn.dataset.no, source = btn.dataset.source;
    var form = btn.closest('.cancel-form');
    function fv(id) { var el = form ? form.querySelector('#' + id) : null; return el ? String(el.value || '').trim() : ''; }
    /* [v2.6] 신청 취소 — 환불 은행·계좌번호(숫자 6자리 이상)·예금주가 비면 요청 차단 */
    if (kind === 'application' && form) {
      var rErrs = [];
      function rErr(key, inputId, msg) {
        var p = form.querySelector('#err_' + key), inp = form.querySelector('#' + inputId);
        if (p) { p.textContent = msg; p.hidden = false; }
        if (inp) { inp.classList.add('is-invalid'); inp.setAttribute('aria-invalid', 'true'); }
        rErrs.push(inp || p);
      }
      B.$$('.field-error', form).forEach(function (p) { p.hidden = true; p.textContent = ''; });
      B.$$('.is-invalid', form).forEach(function (x) { x.classList.remove('is-invalid'); x.removeAttribute('aria-invalid'); });
      var rb = fv('refundBank'), ra = fv('refundAccount'), rh = fv('refundHolder');
      if (!rb) rErr('refundBank', 'refundBank', '환불받을 은행을 입력해 주세요.');
      if (!ra) rErr('refundAccount', 'refundAccount', '환불받을 계좌번호를 입력해 주세요.');
      else if (B.onlyDigits(ra).length < 6) rErr('refundAccount', 'refundAccount', '환불받을 계좌번호는 숫자 6자리 이상 입력해 주세요.');
      if (!rh) rErr('refundHolder', 'refundHolder', '예금주를 입력해 주세요.');
      if (rErrs.length) {
        var firstBad = rErrs[0];
        try { if (firstBad && firstBad.scrollIntoView) firstBad.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e0) { /* 무시 */ }
        try { if (firstBad && firstBad.focus) firstBad.focus({ preventScroll: true }); } catch (e1) { /* 무시 */ }
        B.toast('환불받을 은행·계좌번호·예금주를 모두 입력해 주세요.', true);
        return;
      }
    }
    var payload = { eduId: edu.id, reason: fv('cancelReason'), refundBank: fv('refundBank'), refundAccount: fv('refundAccount'), refundHolder: fv('refundHolder') };
    var localRec = B.myForEdu(edu.id).filter(function (r) { return r.kind === kind && r.no === no; })[0];
    if (localRec && localRec.cancelToken) payload.cancelToken = localRec.cancelToken;
    if (source === 'lookup' && state.ui.lookupQuery) { payload.dharmaName = state.ui.lookupQuery.dharmaName; payload.phone = state.ui.lookupQuery.phone; }
    if (kind === 'application') payload.appNo = no; else payload.waitNo = no;
    var oldText = btn.textContent;
    btn.disabled = true; btn.textContent = '요청 중...';
    B.callApi(kind === 'waitlist' ? 'cancelWaitlist' : 'requestCancel', payload).then(function (res) {
      if (!res.ok) {
        btn.disabled = false; btn.textContent = oldText;
        B.toast(res.message || '취소 요청을 처리하지 못했습니다.', true);
        return;
      }
      state.ui.cancelFor = null;
      if (kind === 'application') B.patchMyRecord(edu.id, kind, no, { status: '취소요청' });
      else B.patchMyRecord(edu.id, kind, no, { status: '취소' });
      B.toast(kind === 'application' ? '취소 요청이 접수되었습니다. (취소요청 · 환불대기)' : '대기 신청을 취소했습니다.');
      var hadLookup = !!state.ui.lookupQuery;
      var wasOpen = state.ui.lookupOpen;
      reloadPublic().then(function () {
        state.ui.lookupOpen = wasOpen;
        renderDetail();
        if (wasOpen) showLookupOverlay(true);
        if (hadLookup) doLookup(true);
      });
    });
  }

  // ---------------------------------------------------------------------------
  // 신청서
  // ---------------------------------------------------------------------------

  function isChoiceQuestion(q) {
    return q.type === 'select' && Array.isArray(q.options) && q.options.length > 0 && q.options.length <= 5;
  }

  function qFieldHtml(q) {
    var id = 'q_' + q.id;
    var mark = q.required ? '<span class="req">필수</span>' : '<span class="opt">선택</span>';
    if (q.type === 'checkbox') {
      return '<div class="field"><label class="check-field" for="' + esc(id) + '"><input type="checkbox" id="' + esc(id) + '" data-qid="' + esc(q.id) + '" data-qtype="checkbox"><span>' + esc(q.label) + ' ' + mark + '</span></label><p class="field-error" id="err_' + esc(id) + '" hidden></p></div>';
    }
    if (isChoiceQuestion(q)) {
      var name = 'q_' + q.id;
      var opts = q.options.map(function (o) {
        return '<label class="choice"><input type="radio" name="' + esc(name) + '" value="' + esc(o) + '" data-qid="' + esc(q.id) + '" data-qtype="choice"><span>' + esc(o) + '</span></label>';
      }).join('');
      return '<div class="field q-choice-field"><div class="field-label" id="qlbl_' + esc(q.id) + '">' + esc(q.label) + ' ' + mark + '</div>' +
        '<div class="choice-group" role="radiogroup" aria-labelledby="qlbl_' + esc(q.id) + '">' + opts + '</div>' +
        '<p class="field-error" id="err_' + esc(id) + '" hidden></p></div>';
    }
    var input;
    if (q.type === 'select') {
      input = '<select class="select" id="' + esc(id) + '" data-qid="' + esc(q.id) + '" data-qtype="select"><option value="">선택해 주세요</option>' +
        (q.options || []).map(function (o) { return '<option value="' + esc(o) + '">' + esc(o) + '</option>'; }).join('') + '</select>';
    } else if (q.type === 'textarea') {
      input = '<textarea class="textarea" id="' + esc(id) + '" data-qid="' + esc(q.id) + '" data-qtype="textarea" placeholder="내용을 적어 주세요"></textarea>';
    } else {
      input = '<input class="input" id="' + esc(id) + '" data-qid="' + esc(q.id) + '" data-qtype="text" placeholder="내용을 적어 주세요">';
    }
    return '<div class="field"><label for="' + esc(id) + '">' + esc(q.label) + ' ' + mark + '</label>' + input + '<p class="field-error" id="err_' + esc(id) + '" hidden></p></div>';
  }

  function formCardHtml(edu, qs, view) {
    var sub = state.ui.submitted;
    if (sub && sub.eduId === edu.id) return doneHtml(edu, view, sub);
    if (!view.canApply) {
      var msg = edu.status === 'upcoming' ? '아직 접수 기간이 아닙니다. 접수가 시작되면 신청하실 수 있습니다.'
        : (edu.status === 'closed' ? '접수가 마감되었습니다.' : '종료된 교육입니다.');
      return '<div class="form-title">신청 안내</div><div class="notice">' + msg + '</div>';
    }
    var waitMode = view.isFull;
    var today = B.todayStr();
    var lodgingQs = qs.filter(isLodgingQuestion);
    var otherQs = qs.filter(function (q) { return !isLodgingQuestion(q); });
    var h = '';
    h += '<div class="form-title">' + (waitMode ? '대기 신청서 작성' : '신청서 작성') + '</div>';
    h += '<p class="form-sub">' + (waitMode
      ? '정원이 마감되어 지금 신청하시면 대기자로 등록됩니다. 별표(<span class="req">필수</span>)가 붙은 항목은 꼭 적어 주세요.'
      : '별표(<span class="req">필수</span>)가 붙은 항목은 꼭 적어 주세요. 신청하시면 이 휴대폰에 신청 내역이 저장됩니다.') + '</p>';
    if (waitMode) {
      h += '<div class="notice notice--amber" style="margin-bottom:16px"><b>정원(' + view.cap + '명)이 마감되어 지금은 대기자로 접수됩니다.</b> 지금 신청하시면 대기자 ' + (view.waitCount + 1) + '번으로 등록됩니다. 지금은 참가비를 입금하지 마시고 대기자 확정 연락을 받으신 뒤 입금해 주세요.</div>';
    } else {
      h += '<p class="form-wait-note">정원 ' + view.cap + '명 마감 후에는 대기자로 접수됩니다.</p>';
    }
    h += applyPayHtml(edu, view);
    h += '<form id="applyForm" novalidate autocomplete="on">';

    /* ---- 신청자 정보 (수행이력서 기본 칸) ---- */
    h += '<div class="form-sec-head">신청자 정보</div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="f_dharma">법명 <span class="req">필수</span></label><input class="input" id="f_dharma" maxlength="30" placeholder="예: 묘안"><p class="field-error" id="err_dharma" hidden></p></div>' +
      '<div class="field"><label for="f_secular">성명(속명) <span class="opt">선택</span></label><input class="input" id="f_secular" maxlength="30" placeholder="예: 홍길동"><p class="field-error" id="err_secular" hidden></p></div>' +
    '</div>';
    h += '<div class="field">' +
      '<label for="f_phone">휴대전화 번호 <span class="req">필수</span></label>' +
      '<input class="input" id="f_phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel" maxlength="13" value="010-" placeholder="010-1234-5678">' +
      '<p class="field-hint">가입 없이 본인 확인과 취소에 쓰입니다. 숫자만 입력해도 010-0000-0000 형식으로 바뀝니다.</p>' +
      '<p class="field-error" id="err_phone" hidden></p>' +
    '</div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="f_temple">소속 <span class="req">필수</span></label><input class="input" id="f_temple" maxlength="60" placeholder="청련사 / ○○대학교 / ○○복지관"><p class="field-hint">재적사찰, 학교, 기관 등 해당하는 곳을 적어 주세요.</p><p class="field-error" id="err_temple" hidden></p></div>' +
      '<div class="field"><label for="f_rank">법계 <span class="opt">선택</span></label><input class="input" id="f_rank" maxlength="30" autocomplete="off"><p class="field-error" id="err_rank" hidden></p></div>' +
    '</div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="f_birth">세납 <span class="req">필수</span></label><input class="input" id="f_birth" type="text" inputmode="numeric" maxlength="3" placeholder="숫자만 (예: 58)"><p class="field-hint">세납(歲納)은 연세를 숫자로만 적어 주세요.</p><p class="field-error" id="err_birth" hidden></p></div>' +
      '<div class="field"><label for="f_ord">법납 <span class="req">필수</span></label><input class="input" id="f_ord" type="text" inputmode="numeric" maxlength="3" placeholder="숫자만 (예: 28, 사미니계 기준)"><p class="field-hint"><b>법납은 사미니계 기준 작성</b> — 사미니계를 받으신 뒤 지난 햇수를 숫자로만 적어 주세요.</p><p class="field-warn" id="ordWarn" hidden>법납이 세납보다 많습니다. 입력하신 숫자를 한 번 더 확인해 주세요.</p><p class="field-error" id="err_ord" hidden></p></div>' +
    '</div>';
    h += '<div class="field"><label for="f_ango">안거 <span class="opt">선택</span></label><input class="input" id="f_ango" type="text" inputmode="numeric" maxlength="3" placeholder="숫자만 (예: 12)"><p class="field-hint">안거(安居) 횟수를 숫자로만 적어 주세요. 없으면 비워 두셔도 됩니다.</p><p class="field-error" id="err_ango" hidden></p></div>';
    if (lodgingQs.length) h += lodgingQs.map(qFieldHtml).join('');

    /* ---- 학력 · 외전 / 학력 · 내전 / 명상·참선수행 (1안: + 줄 추가) ---- */
    h += histSectionHtml('eduOutside');
    h += histSectionHtml('eduInside');
    h += histSectionHtml('meditationList');

    /* ---- 신청 내용 ---- */
    h += '<div class="form-sec-head">신청 내용</div>';
    h += '<div class="field"><label for="f_reason">이번 &lt;조사선과 마음수행&gt;을 통해 얻고 싶은 본인의 목표점은? <span class="req">필수</span></label><textarea class="textarea" id="f_reason" maxlength="2000" aria-required="true" placeholder="예: 조사선의 가르침을 일상 수행에 어떻게 적용할지 배우고 싶습니다."></textarea><p class="field-error" id="err_reason" hidden></p></div>';
    h += '<div class="field"><label for="f_question">강사님께 질문 <span class="opt">선택</span></label><textarea class="textarea" id="f_question" maxlength="2000" placeholder="강사님께 묻고 싶은 점이 있으면 적어 주세요."></textarea></div>';

    if (otherQs.length) {
      h += '<div class="form-sec-head">추가 문항</div>';
      h += otherQs.map(qFieldHtml).join('');
    }

    if (!waitMode) {
      h += '<div class="form-sec-head">입금 확인</div>';
      h += '<div class="form-grid">' +
        '<div class="field"><label for="f_depositDate">참가비 입금일자 <span class="req">필수</span></label><input class="input" id="f_depositDate" type="date" max="' + today + '" value=""><p class="field-warn" id="dateWarn" hidden>오늘 이후 날짜입니다. 입금하신 날짜를 확인해 주세요.</p><p class="field-error" id="err_depositDate" hidden></p></div>' +
        '<div class="field"><label for="f_depositor">입금자명 <span class="req">필수</span></label><input class="input" id="f_depositor" maxlength="30" placeholder="예: 묘안"><p class="field-error" id="err_depositor" hidden></p></div>' +
      '</div>';
    }

    h += '<div class="form-actions">' +
      '<button type="submit" class="btn btn--lg" id="submitBtn">' + (waitMode ? '대기 신청' : '신청') + '</button>' +
      '<p class="field-hint" style="text-align:center">신청하시면 이 휴대폰에 신청 내역이 저장되고, 확인·취소는 상단 [조회·취소]에서 하실 수 있습니다.</p>' +
    '</div>';
    h += '</form>';
    return h;
  }

  /* ==========================================================================
     수행이력서(1안) — 학력·외전 / 학력·내전 / 명상·참선수행 (+ 줄 추가)
     ========================================================================== */
  function isLodgingQuestion(q) {
    return q && (q.id === 'q1' || String(q.label || '').indexOf('숙식') !== -1);
  }

  var HIST_DEFS = {
    eduOutside: {
      label: '학력 · 외전', addLabel: '',
      cols: [
        { field: 'school', label: '학교명', ph: '예: ○○대학교', max: 60 },
        { field: 'major', label: '전공', ph: '예: 철학과', max: 60 }
      ]
    },
    eduInside: {
      label: '학력 · 내전', addLabel: '',
      cols: [
        { field: 'school', label: '학교명', ph: '예: ○○강원', max: 60 }
      ]
    },
    meditationList: {
      label: '명상·참선수행', addLabel: '+ 수행 1줄 추가',
      cols: [
        { field: 'org', label: '기관명', ph: '예: ○○선원', max: 60 }
      ]
    }
  };
  /* [v2.6] 외전·내전은 고정 1줄 — 줄 추가·삭제 버튼 없음 (명상·참선수행만 추가·삭제 유지) */
  var HIST_FIXED = { eduOutside: true, eduInside: true };
  var HIST_MAX_ROWS = 10;
  var histUid = 0;

  function histRowHtml(kind) {
    var def = HIST_DEFS[kind]; if (!def) return '';
    histUid += 1;
    var uid = histUid;
    var cols = def.cols.map(function (c) {
      var id = 'h_' + kind + '_' + uid + '_' + c.field;
      return '<div class="field"><label for="' + id + '">' + esc(c.label) + '</label>' +
        '<input class="input" id="' + id + '" data-hist-field="' + c.field + '" maxlength="' + c.max + '" placeholder="' + esc(c.ph) + '" autocomplete="off"></div>';
    }).join('');
    return '<div class="hist-row" data-hist-row>' +
      '<div class="hist-row__grid hist-row__grid--' + def.cols.length + '">' + cols + '</div>' +
      '<p class="field-error" data-hist-err hidden></p>' +
      (HIST_FIXED[kind] ? '' : '<div class="hist-row__foot"><button type="button" class="hist-del" data-action="hist-del" aria-label="' + esc(def.label) + ' 이 줄 삭제">삭제</button></div>') +
    '</div>';
  }

  function histSectionHtml(kind) {
    var def = HIST_DEFS[kind]; if (!def) return '';
    return '<div class="form-sec-head">' + esc(def.label) + ' <span class="opt">선택</span></div>' +
      '<div class="hist-block" data-hist-block="' + kind + '">' +
        '<div class="hist-rows" data-hist-rows="' + kind + '">' + histRowHtml(kind) + '</div>' +
        (HIST_FIXED[kind] ? '' : '<button type="button" class="hist-add" data-action="hist-add" data-hist="' + kind + '">' + esc(def.addLabel) + '</button>') +
      '</div>';
  }

  function addHistRow(kind) {
    var def = HIST_DEFS[kind]; if (!def) return;
    if (HIST_FIXED[kind]) return;
    var box = document.querySelector('[data-hist-rows="' + kind + '"]');
    if (!box) return;
    var n = box.querySelectorAll('[data-hist-row]').length;
    if (n >= HIST_MAX_ROWS) { B.toast('한 칸당 최대 ' + HIST_MAX_ROWS + '줄까지 추가할 수 있습니다.', true); return; }
    box.insertAdjacentHTML('beforeend', histRowHtml(kind));
    var rows = box.querySelectorAll('[data-hist-row]');
    var last = rows[rows.length - 1];
    if (!last) return;
    var first = last.querySelector('input');
    try { last.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); } catch (e) { /* 무시 */ }
    if (first) { try { first.focus({ preventScroll: true }); } catch (e2) { /* 무시 */ } }
  }

  function delHistRow(row) {
    if (!row || !row.parentNode) return;
    var box = row.parentNode;
    var rows = box.querySelectorAll('[data-hist-row]');
    if (rows.length > 1) {
      box.removeChild(row);
      return;
    }
    /* 마지막 한 줄은 칸을 없애지 않고 입력 내용만 비운다 */
    B.$$('input', row).forEach(function (inp) { inp.value = ''; });
    B.toast('입력한 내용을 비웠습니다.');
  }

  var HIST_FIELDS = { eduOutside: ['school', 'major'], eduInside: ['school'], meditationList: ['org'] };
  /* 폼에 입력된 학력·수행 줄을 읽어 빈 줄을 뺀 배열로 돌려준다 */
  function readHistRows(form, kind) {
    var fields = HIST_FIELDS[kind];
    if (!fields) return [];
    var box = form.querySelector('[data-hist-rows="' + kind + '"]');
    if (!box) return [];
    var out = [];
    B.$$('[data-hist-row]', box).forEach(function (row) {
      var o = {};
      var any = false;
      fields.forEach(function (f) {
        var inp = row.querySelector('[data-hist-field="' + f + '"]');
        o[f] = inp ? String(inp.value || '').trim() : '';
        if (o[f]) any = true;
      });
      if (any) out.push(o);
    });
    return out;
  }

  /* 완료 화면: 원형 도장 대신 인라인 SVG 체크 아이콘 + 가로 한 줄 도장 배지 (큰 글씨에서도 깨지지 않음) */
  var DONE_ICON = '<span class="done-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"></path></svg></span>';

  function doneHtml(edu, view, sub) {
    var r = sub.res;
    var isWait = r.mode === 'waitlist';
    var extra = sub.extra || {};
    var lodgingQ = null;
    questionsFor(edu.id).forEach(function (q) { if (!lodgingQ && (q.id === 'q1' || /숙식/.test(q.label || ''))) lodgingQ = q; });
    var lodgingVal = lodgingQ && extra[lodgingQ.id] ? String(extra[lodgingQ.id]) : '';
    var h = '<div class="done-panel">';
    h += '<div class="done-panel__mark">' + DONE_ICON + '<span class="done-stamp">' + (isWait ? '대기 접수' : '접수 완료') + '</span></div>';
    h += '<h3 class="done-panel__title">' + (isWait ? ('대기자 ' + r.waitOrder + '번으로 등록되었습니다') : '신청이 접수되었습니다') + '</h3>';
    h += '<p class="done-panel__sub">' + (isWait
      ? '결원이 생기면 순서대로 연락드립니다. 확인·취소는 상단 [조회·취소] 메뉴에서 법명과 휴대전화 번호로 하실 수 있습니다.'
      : '통장 확인 후 입금이 확정되면 \'납부\'로 바뀝니다. 확인·취소는 상단 [조회·취소] 메뉴에서 법명과 휴대전화 번호로 하실 수 있습니다.') + '</p>';
    h += '<div class="done-kv">';
    h += kvRow('법명', r.dharmaName || sub.dharmaName || '');
    h += kvRow('소속', sub.temple || '');
    if (lodgingQ) h += kvRow('숙식', lodgingVal || '-');
    if (!isWait) {
      h += kvRow('입금자명', r.depositor || sub.depositor || '');
      h += kvRow('입금일자', r.depositDate || sub.depositDate || '');
      h += kvRow('금액', B.won(r.fee));
      h += kvRow('상태', B.appBadge('미확인'), true);
    } else {
      h += kvRow('상태', '<span class="badge badge--amber">대기 ' + r.waitOrder + '번</span>', true);
    }
    h += '</div>';
    if (!isWait) h += joinNoticeHtml(edu);
    h += '<div class="done-actions">' +
      '<button type="button" class="btn" data-action="open-lookup">조회·취소 열기</button>' +
      '<button type="button" class="btn btn--ghost" data-action="scroll-top">교육 안내로 돌아가기</button>' +
      '</div>';
    h += '</div>';
    return h;
  }

  // ---------------------------------------------------------------------------
  // 상세 화면 이벤트
  // ---------------------------------------------------------------------------

  function openPoster(src) {
    var m = $('posterModal'); var img = $('posterModalImg');
    if (!m || !img) return;
    img.src = src; img.alt = '포스터 크게 보기';
    m.hidden = false;
  }
  function closePoster() { var m = $('posterModal'); if (m) m.hidden = true; }

  function scrollToEl(id) {
    var el = $(id);
    if (el) el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  }

  function onTabClick(tab) {
    if (tab.disabled) return;
    if (state.ui.lookupOpen) closeLookup();
    var id = tab.dataset.tabTarget;
    var tabs = B.$$('#secTabs [data-tab-target]');
    tabs.forEach(function (t) {
      var on = t === tab;
      t.classList.toggle('is-active', on);
      if (on) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current');
    });
    scrollToEl(id);
  }

  function onDetailClick(e) {
    if (e.target && e.target.id === 'posterImg') { openPoster(e.target.src); return; }
    var tab = e.target.closest('[data-tab-target]');
    if (tab) { e.preventDefault(); onTabClick(tab); return; }
    var a = e.target.closest('[data-action]');
    if (!a) return;
    var act = a.dataset.action;
    if (act === 'go-list') { e.preventDefault(); goList(); }
    else if (act === 'cta-main') { handleCtaMain(); }
    else if (act === 'scroll-my') { onTabClick(document.querySelector('#secTabs .sec-tab--lookup')); openLookup(); }
    else if (act === 'open-lookup') { openLookup(); }
    else if (act === 'close-lookup') { closeLookup(); }
    else if (act === 'scroll-top') { B.scrollPageTo(0, { smooth: !prefersReducedMotion() }); }
    else if (act === 'copy-account') { var accDigits = B.extractAccountDigits(a.dataset.account || ''); B.copyWithToast(accDigits, '계좌번호 복사됨 (숫자만)'); }
    else if (act === 'goto-account') { var pb = $('payBox'); if (pb) pb.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' }); }
    else if (act === 'goto-location') { var lc = $('sec-location'); if (lc) lc.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' }); }
    else if (act === 'copy-address') { B.copyWithToast(a.dataset.address || '', '주소를 복사했습니다.'); }
    else if (act === 'copy-join-notice') { B.copyWithToast(joinNoticeCopyText(), '안내와 오시는 길을 복사했습니다.'); }
    else if (act === 'copy-location') { B.copyWithToast(locationCopyText(), '오시는 길을 복사했습니다.'); }
    else if (act === 'open-cancel') { state.ui.cancelFor = a.dataset.kind + ':' + a.dataset.no; refreshMyPanel(); }
    else if (act === 'close-cancel') { state.ui.cancelFor = null; refreshMyPanel(); }
    else if (act === 'submit-cancel') { submitCancel(a); }
    else if (act === 'do-lookup') { doLookup(false); }
    else if (act === 'hist-add') { addHistRow(a.dataset.hist); }
    else if (act === 'hist-del') { delHistRow(a.closest('.hist-row')); }
  }

  function handleCtaMain() {
    var bar = $('ctaBar');
    if (bar && bar.dataset.mode === 'submit') {
      var af = $('applyForm');
      if (af) { if (af.requestSubmit) af.requestSubmit(); else { var sb = $('submitBtn'); if (sb) sb.click(); } }
    } else {
      var applyTab = document.querySelector('#secTabs .sec-tab[data-tab-target="sec-apply"]');
      if (applyTab) onTabClick(applyTab);
    }
  }

  var NUM_RULES = {
    f_birth: { key: 'birth', label: '세납', min: 1, max: 120, required: true, rangeMsg: '세납은 1~120 사이의 숫자로 입력해 주세요.' },
    f_ord: { key: 'ord', label: '법납', min: 0, max: 100, required: true, rangeMsg: '법납은 0~100 사이의 숫자로 입력해 주세요.' },
    f_ango: { key: 'ango', label: '안거', min: 0, max: 120, required: false, onlyMsg: '안거는 숫자만 적어 주세요.', rangeMsg: '안거는 0~120 사이의 숫자로 입력해 주세요.' }
  };
  function setNumFieldError(inputId, msg) {
    var r = NUM_RULES[inputId]; if (!r) return;
    var p = $('err_' + r.key), inp = $(inputId);
    if (msg) {
      if (p) { p.textContent = msg; p.hidden = false; }
      if (inp) { inp.classList.add('is-invalid'); inp.setAttribute('aria-invalid', 'true'); }
    } else {
      if (p) { p.hidden = true; p.textContent = ''; }
      if (inp) { inp.classList.remove('is-invalid'); inp.removeAttribute('aria-invalid'); }
    }
  }
  /* 세납·법납·안거: 숫자(0-9)만 허용 — 한글·영문·기호·공백이 하나라도 있으면 조용히 지우지 않고 오류 안내 */
  function checkNumField(inputId, opts) {
    opts = opts || {};
    var r = NUM_RULES[inputId]; if (!r) return '';
    var inp = $(inputId); if (!inp) return '';
    var raw = String(inp.value || '');
    if (raw === '') {
      var emptyMsg = opts.emptyOk ? '' : (r.label + '을 입력해 주세요.');
      setNumFieldError(inputId, emptyMsg);
      return emptyMsg;
    }
    if (/\D/.test(raw)) {
      var onlyMsg = r.onlyMsg || (r.label + '은 숫자만 적어 주세요.');
      setNumFieldError(inputId, onlyMsg);
      return onlyMsg;
    }
    var n = parseInt(raw, 10);
    if (n < r.min || n > r.max) {
      setNumFieldError(inputId, r.rangeMsg);
      return r.rangeMsg;
    }
    setNumFieldError(inputId, '');
    return '';
  }
  function updateOrdWarn() {
    var w = $('ordWarn');
    if (!w) return;
    var br = val('f_birth'), or = val('f_ord');
    var b = parseInt(br, 10), o = parseInt(or, 10);
    var show = /^\d+$/.test(br) && /^\d+$/.test(or) && !isNaN(b) && !isNaN(o) && o > b;
    w.hidden = !show;
  }
  function updateDateWarn() {
    var w = $('dateWarn');
    if (!w) return;
    var v = val('f_depositDate');
    w.hidden = !(B.isValidDateStr(v) && v > B.todayStr());
  }

  function formatPhoneField(t) {
    var digits = B.onlyDigits(t.value).slice(0, 11);
    if (!digits) { t.value = ''; return; }
    if (digits === '010' && t.value.indexOf('-') !== -1) { t.value = '010-'; return; }
    t.value = B.phoneInput(t.value);
  }

  function onDetailInput(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'f_phone' || t.id === 'lookupPhone') {
      formatPhoneField(t);
    } else if (t.id === 'f_birth' || t.id === 'f_ord' || t.id === 'f_ango') {
      // 숫자 외 문자를 조용히 지우지 않는다 — 그대로 두고 오류를 보여 준다
      checkNumField(t.id, { emptyOk: true });
      updateOrdWarn();
    } else if (t.id === 'refundBank' || t.id === 'refundAccount' || t.id === 'refundHolder') {
      var cf = t.closest('.cancel-form');
      if (cf) {
        var pe = cf.querySelector('#err_' + t.id);
        if (pe) { pe.hidden = true; pe.textContent = ''; }
        t.classList.remove('is-invalid'); t.removeAttribute('aria-invalid');
      }
    } else if (t.dataset && t.dataset.histField) {
      /* 수행이력서 줄 입력을 고치면 그 줄의 오류 표시를 지운다 */
      var row = t.closest('[data-hist-row]');
      if (row) { markHistRowError(row, ''); B.$$('.is-invalid', row).forEach(function (x) { x.classList.remove('is-invalid'); x.removeAttribute('aria-invalid'); }); }
    }
  }

  function onDetailChange(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'f_birth' || t.id === 'f_ord') { checkNumField(t.id, { emptyOk: false }); updateOrdWarn(); }
    if (t.id === 'f_ango') checkNumField(t.id, { emptyOk: true });
    if (t.id === 'f_depositDate') updateDateWarn();
    if (t.id === 'f_phone' || t.id === 'lookupPhone') formatPhoneField(t);
    if (t.dataset && t.dataset.qtype === 'choice') {
      var fe = t.closest('.field');
      if (fe) { var p = fe.querySelector('.field-error'); if (p) { p.hidden = true; p.textContent = ''; } }
    }
  }

  function onDetailBlur(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'f_birth' || t.id === 'f_ord') { checkNumField(t.id, { emptyOk: false }); updateOrdWarn(); }
    if (t.id === 'f_ango') checkNumField(t.id, { emptyOk: true });
  }

  function clearErrors() {
    B.$$('.field-error', els.detail).forEach(function (p) { p.hidden = true; p.textContent = ''; });
    B.$$('[data-hist-err]', els.detail).forEach(function (p) { p.hidden = true; p.textContent = ''; });
    B.$$('.hist-row', els.detail).forEach(function (r) { r.classList.remove('is-invalid-row'); });
    B.$$('.is-invalid', els.detail).forEach(function (p) { p.classList.remove('is-invalid'); p.removeAttribute('aria-invalid'); });
  }

  /* 수행이력서(1안) 줄 오류 표시 */
  function markHistRowError(row, msg) {
    if (!row) return;
    var p = row.querySelector('[data-hist-err]');
    if (p) { if (msg) { p.textContent = msg; p.hidden = false; } else { p.textContent = ''; p.hidden = true; } }
    if (msg) row.classList.add('is-invalid-row'); else row.classList.remove('is-invalid-row');
  }

  function onDetailSubmit(e) {
    if (e.target && e.target.id === 'applyForm') {
      e.preventDefault();
      handleSubmit(e.target);
    }
  }

  function handleSubmit(form) {
    var edu = currentEdu();
    if (!edu) return;
    var view = computeView(edu);
    var qs = questionsFor(edu.id);
    clearErrors();
    /* [v2.5] 오류 항목을 모아 두고, 문서에서 가장 위에 있는 첫 빈칸/오류로 이동한다 */
    var badList = [];
    function bad(key, inputId, msg) {
      var p = $('err_' + key); var inp = inputId ? $(inputId) : null;
      if (p) { p.textContent = msg; p.hidden = false; }
      if (inp) { inp.classList.add('is-invalid'); inp.setAttribute('aria-invalid', 'true'); }
      var field = (p && p.closest('.field')) || (inp && inp.closest('.field')) || p || inp;
      var focusEl = inp;
      if (!focusEl && field) focusEl = field.querySelector('input:not([type="hidden"]), select, textarea, button');
      badList.push({ sortEl: inp || field || p, scrollEl: field || inp || p, focusEl: focusEl });
    }

    var phone = val('f_phone').trim();
    var phoneDigits = B.onlyDigits(phone);
    if (!phone || phoneDigits === '010' || phoneDigits.length < 3) bad('phone', 'f_phone', '휴대전화 번호를 입력해 주세요.');
    else if (!B.isValidMobile(phone)) bad('phone', 'f_phone', '휴대전화 번호를 010-0000-0000 형식으로 입력해 주세요.');

    var dharmaName = val('f_dharma').trim();
    if (!dharmaName) bad('dharma', 'f_dharma', '법명을 입력해 주세요.');

    var secularName = val('f_secular').trim();

    var temple = val('f_temple').trim();
    if (!temple) bad('temple', 'f_temple', '소속을 입력해 주세요.');

    var dharmaRank = val('f_rank').trim();

    var birthRaw = val('f_birth');
    if (!birthRaw) bad('birth', 'f_birth', '세납을 입력해 주세요.');
    else if (/\D/.test(birthRaw)) bad('birth', 'f_birth', '세납은 숫자만 적어 주세요.');
    else if (parseInt(birthRaw, 10) < 1 || parseInt(birthRaw, 10) > 120) bad('birth', 'f_birth', '세납은 1~120 사이의 숫자로 입력해 주세요.');

    var ordRaw = val('f_ord');
    if (ordRaw === '') bad('ord', 'f_ord', '법납을 입력해 주세요.');
    else if (/\D/.test(ordRaw)) bad('ord', 'f_ord', '법납은 숫자만 적어 주세요.');
    else if (parseInt(ordRaw, 10) > 100) bad('ord', 'f_ord', '법납은 0~100 사이의 숫자로 입력해 주세요.');

    /* 안거: 선택 — 비워 두면 통과, 숫자가 아닌 글자를 적으면 형식 오류로 차단 */
    var angoRaw = val('f_ango').trim();
    if (angoRaw !== '') {
      if (/\D/.test(angoRaw)) bad('ango', 'f_ango', '안거는 숫자만 적어 주세요.');
      else if (parseInt(angoRaw, 10) > 120) bad('ango', 'f_ango', '안거는 0~120 사이의 숫자로 입력해 주세요.');
    }

    /* [v2.6] 주소 입력칸 제거 — 기존 DB의 extra.address 값은 보관만 하고 새로 받지 않는다 */

    /* [v2.7] 수행이력서 1안(외전·내전·명상·참선수행)은 선택, 목표점(교육 신청 이유)은 필수 — 비우면 제출 차단 */
    var reason = val('f_reason').trim();
    if (!reason) bad('reason', 'f_reason', '목표점(교육 신청 이유)을 입력해 주세요.');

    var eduOutside = readHistRows(form, 'eduOutside');
    var eduInside = readHistRows(form, 'eduInside');
    var meditationList = readHistRows(form, 'meditationList');

    /* [v2.5] 교육별 추가 문항도 전부 필수 */
    var extra = {};
    qs.forEach(function (q) {
      var key = 'q_' + q.id;
      if (q.type === 'checkbox') {
        var el = form.querySelector('[data-qid="' + q.id + '"]');
        if (!el) return;
        if (q.required && !el.checked) bad(key, el.id, '이 항목을 확인해 주세요.');
        extra[q.id] = el.checked ? '예' : '';
      } else if (isChoiceQuestion(q)) {
        var checked = form.querySelector('input[type="radio"][data-qid="' + q.id + '"]:checked');
        var cv = checked ? checked.value : '';
        if (q.required && !cv) bad(key, null, '이 항목을 골라 주세요.');
        extra[q.id] = cv;
      } else {
        var el2 = form.querySelector('[data-qid="' + q.id + '"]');
        if (!el2) return;
        var v = String(el2.value || '').trim();
        if (q.required && !v) bad(key, el2.id, q.type === 'select' ? '이 항목을 골라 주세요.' : '이 항목을 입력해 주세요.');
        extra[q.id] = v;
      }
    });

    var depositDate = '', depositor = '';
    if (!view.isFull) {
      depositDate = val('f_depositDate').trim();
      depositor = val('f_depositor').trim();
      if (!depositDate) bad('depositDate', 'f_depositDate', '참가비 입금일자를 입력해 주세요.');
      else if (!B.isValidDateStr(depositDate)) bad('depositDate', 'f_depositDate', '입금일자를 2026-12-27 형식으로 입력해 주세요.');
      if (!depositor) bad('depositor', 'f_depositor', '입금자명을 입력해 주세요.');
    }

    if (badList.length) {
      badList.sort(function (a, b) {
        if (a.sortEl === b.sortEl) return 0;
        var pos = a.sortEl.compareDocumentPosition(b.sortEl);
        if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
        if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
        return 0;
      });
      var first = badList[0];
      try { first.scrollEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e1) { try { first.scrollEl.scrollIntoView(); } catch (e1b) { /* 무시 */ } }
      try { if (first.focusEl && first.focusEl.focus) first.focusEl.focus({ preventScroll: true }); } catch (e2) { /* 무시 */ }
      B.toast('입력하지 않은 필수 항목이 있거나 형식이 맞지 않아요. 해당 칸으로 이동합니다.', true);
      return;
    }

    /* 수행이력서(1안) 확장 키 — extra JSONB 안에 깔끔한 키로 함께 저장 */
    extra.secularName = secularName;
    extra.dharmaRank = dharmaRank;
    extra.angoCount = angoRaw;
    extra.eduOutside = eduOutside;
    extra.eduInside = eduInside;
    extra.meditationList = meditationList;

    var payload = {
      eduId: edu.id, phone: phone, dharmaName: dharmaName,
      birthYear: birthRaw, ordYear: ordRaw, temple: temple,
      jeonHistory: B.linesText(B.eduLines(eduInside, 'inside')), practiceHistory: B.linesText(B.medLines(meditationList)),
      reason: reason, question: val('f_question').trim(), extra: extra,
      depositDate: depositDate, depositor: depositor,
      idempotencyKey: 'idem-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10)
    };

    var warnings = [];
    if (parseInt(ordRaw, 10) > parseInt(birthRaw, 10)) {
      warnings.push({
        title: '법납과 세납을 확인해 주세요',
        body: '<p>입력하신 <b>법납 ' + esc(ordRaw) + '년</b>이(가) <b>세납 ' + esc(birthRaw) + '년</b>보다 많습니다.</p><p>보통 세납(연세)이 법납(수계 후 햇수)보다 많거나 같습니다. 입력하신 내용이 맞으면 그대로 신청해 주세요.</p>',
        okLabel: '그대로 신청', focus: 'f_ord'
      });
    }
    if (!view.isFull && depositDate && depositDate > B.todayStr()) {
      warnings.push({
        title: '입금일자를 확인해 주세요',
        body: '<p>입력하신 입금일자 <b>' + esc(depositDate) + '</b>는 오늘(' + B.todayStr() + ') 이후 날짜입니다.</p><p>입금하신 날짜가 맞으면 그대로 신청해 주세요.</p>',
        okLabel: '그대로 신청', focus: 'f_depositDate'
      });
    }

    (function next(i) {
      if (i >= warnings.length) { doSubmit(payload); return; }
      var w = warnings[i];
      B.confirmModal({ title: w.title, body: w.body, okLabel: w.okLabel, cancelLabel: '다시 입력', okCls: '' }).then(function (ok) {
        if (ok) next(i + 1);
        else { var f = $(w.focus); if (f) f.focus(); }
      });
    })(0);
  }

  function doSubmit(payload) {
    var edu = currentEdu();
    if (!edu) return;
    var view = computeView(edu);
    var btn = $('submitBtn');
    var label = view.isFull ? '대기 신청' : '신청';
    if (btn) { btn.disabled = true; btn.textContent = '접수 중...'; }
    B.callApi('submitApplication', payload).then(function (res) {
      if (!res.ok) {
        if (btn) { btn.disabled = false; btn.textContent = label; }
        B.toast(res.message || '신청을 접수하지 못했습니다.', true);
        if (res.code === 'FULL' || res.code === 'CLOSED') reloadPublic().then(function () { renderDetail(); });
        return;
      }
      var isWait = res.mode === 'waitlist';
      B.saveMyRecord({
        eduId: edu.id, eduTitle: edu.title, kind: isWait ? 'waitlist' : 'application',
        no: isWait ? res.waitNo : res.appNo, cancelToken: res.cancelToken,
        dharmaName: res.dharmaName, phoneMasked: B.maskPhone(payload.phone),
        status: isWait ? '대기' : '미확인', waitOrder: res.waitOrder, fee: res.fee,
        depositDate: res.depositDate || '', depositor: res.depositor || '', createdAt: res.createdAt
      });
      state.ui.submitted = {
        eduId: edu.id, res: res, phone: payload.phone, depositor: payload.depositor, depositDate: payload.depositDate,
        temple: payload.temple, extra: payload.extra, dharmaName: payload.dharmaName
      };
      state.ui.cancelFor = null;
      state.ui.lookupOpen = false;
      reloadPublic().then(function () { renderDetail({ scrollTo: 'sec-apply' }); updateCtaBar(); });
    });
  }

  // 시작
  init();
})();
