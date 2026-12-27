/* 비로자나 교육신청앱 — 신청 페이지 (교육 목록 · 상세 · 자동 HTML 포스터 · 신청서 · 내 신청 조회·취소) */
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
      submitted: null,
      myStatus: {}
    }
  };

  var els = {};

  // ---------------------------------------------------------------------------
  // 시작
  // ---------------------------------------------------------------------------

  function init() {
    els.list = $('listView'); els.detail = $('detailView'); els.loading = $('loadingView');
    els.grid = $('eduGrid'); els.chips = $('statusChips'); els.count = $('listCount');
    els.listEmpty = $('listEmpty'); els.listIntro = $('listIntro');

    B.bindFontToggle();
    $('footMode').textContent = B.hasServer() ? '' : '지금은 체험 모드입니다. 입력하신 신청은 이 브라우저에만 저장됩니다.';
    $('brandLink').addEventListener('click', function (e) { e.preventDefault(); goList(); });
    $('posterModalClose').addEventListener('click', closePoster);

    els.chips.addEventListener('click', function (e) {
      var b = e.target.closest('[data-filter]');
      if (!b) return;
      state.ui.filter = b.dataset.filter;
      renderList();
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
    els.detail.addEventListener('submit', onDetailSubmit);

    window.addEventListener('popstate', function () { route(); window.scrollTo(0, 0); });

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
    if (!B.hasServer() && window.BEA_DEMO) {
      // 체험 모드는 즉시 읽는다
    }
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
    document.title = '비로자나 교육신청앱 · ' + org;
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
    state.ui.myStatus = {};
    if (!keepSubmitted) state.ui.submitted = null;
  }

  function navigateToEdu(id) {
    resetEduUi(false);
    history.pushState(null, '', '/?edu=' + encodeURIComponent(id));
    state.eduId = id;
    renderDetail();
    window.scrollTo(0, 0);
  }

  function goList() {
    resetEduUi(false);
    state.eduId = null;
    history.pushState(null, '', '/');
    route();
    window.scrollTo(0, 0);
  }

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
  // 교육 목록
  // ---------------------------------------------------------------------------

  function renderList() {
    els.detail.hidden = true; els.loading.hidden = true; els.list.hidden = false;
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
    els.grid.innerHTML = list.map(eduCardHtml).join('');
    els.listEmpty.hidden = list.length > 0;
  }

  function eduCardHtml(edu) {
    var r = B.formatRange(edu);
    var thumb = edu.poster
      ? '<img src="' + esc(edu.poster) + '" alt="' + esc(edu.title) + ' 포스터">'
      : '<div class="edu-thumb">' +
          (edu.series ? '<div class="edu-thumb__series">' + esc(edu.series) + '</div>' : '') +
          '<div class="edu-thumb__title">' + esc(edu.title) + '</div>' +
          (edu.hanja ? '<div class="edu-thumb__hanja">' + esc(edu.hanja) + '</div>' : '') +
          '<div class="edu-thumb__date">' + esc(r.line) + '</div>' +
        '</div>';
    var btn = edu.status === 'open'
      ? '<button type="button" class="btn" data-open-edu="' + esc(edu.id) + '">' + (edu.isFull ? '대기 신청하기' : '신청하기') + '</button>'
      : '<button type="button" class="btn btn--ghost" data-open-edu="' + esc(edu.id) + '">안내 보기</button>';
    var remain = edu.isFull
      ? ('정원 마감 · 대기 ' + (edu.waitCount || 0) + '명')
      : ('잔여 <b>' + edu.remaining + '석</b> / 정원 ' + edu.capacity + '명');
    return '<article class="edu-card" data-open-edu="' + esc(edu.id) + '" role="link" tabindex="0" aria-label="' + esc(edu.title) + ' 안내 보기">' +
      '<div class="edu-card__thumb">' + thumb + '</div>' +
      '<div class="edu-card__body">' +
        '<div class="edu-card__top">' + B.eduStatusBadge(edu.status) + '<span class="badge badge--gray">' + esc(r.nights) + '</span></div>' +
        '<h2 class="edu-card__title">' + esc(edu.title) + (edu.hanja ? '<span class="hanja">' + esc(edu.hanja) + '</span>' : '') + '</h2>' +
        '<p class="edu-card__date">' + esc(r.line) + '</p>' +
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

  function applyBtnLabel(edu, view) {
    if (edu.status === 'open') return view.isFull ? ('대기 신청하기 (현재 대기 ' + view.waitCount + '명)') : '신청서 작성하기';
    if (edu.status === 'upcoming') return '접수 예정';
    if (edu.status === 'closed') return '접수 마감';
    return '종료된 교육';
  }

  function applyButtonsHtml(edu, view, isMine, btnId) {
    var h = '<button type="button" class="btn btn--lg" id="' + btnId + '" data-action="scroll-form"' + (view.canApply ? '' : ' disabled') + '>' + esc(applyBtnLabel(edu, view)) + '</button>';
    if (isMine) h += '<button type="button" class="btn btn--lg btn--soft" data-action="scroll-my">내 신청 확인 · 취소</button>';
    return h;
  }

  function infoRow(label, valueHtml) {
    return '<div class="info-row"><dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd></div>';
  }
  function kvRow(label, value) {
    return '<div class="done-kv__row"><b>' + esc(label) + '</b><span>' + esc(value) + '</span></div>';
  }

  function renderDetail(opts) {
    opts = opts || {};
    els.list.hidden = true; els.loading.hidden = true; els.detail.hidden = false;
    var edu = currentEdu();
    if (!edu) {
      els.detail.innerHTML = '<div class="wrap wrap--narrow"><a class="back-link" href="/" data-action="go-list">← 교육 목록으로</a>' +
        '<div class="notice notice--rose" style="margin-top:12px">교육을 찾을 수 없습니다. 목록에서 다시 골라 주세요.</div></div>';
      return;
    }
    var qs = questionsFor(edu.id);
    var view = computeView(edu);
    els.detail.innerHTML = detailHtml(edu, qs, view);
    refreshMyRecords(edu.id);
    if (opts.scrollTo) {
      var el = $(opts.scrollTo);
      if (el) el.scrollIntoView({ block: 'start' });
    }
  }

  function detailHtml(edu, qs, view) {
    var r = view.range;
    var hasPoster = !!edu.poster;
    var isMine = B.myForEdu(edu.id).length > 0;
    var hanja = edu.hanja ? String(edu.hanja).slice(0, 4) : '';
    var h = '';
    h += '<div class="wrap wrap--narrow">';
    h += '<a class="back-link" href="/" data-action="go-list">← 교육 목록으로</a>';
    h += '<article class="poster-frame">';

    // ---- 히어로: 제목 · 날짜/박수 뱃지 · 상단 신청 버튼
    h += '<header class="hero' + (hasPoster ? ' hero--plain' : '') + '">';
    if (hanja) h += '<div class="watermark" aria-hidden="true">' + esc(hanja) + '</div>';
    if (edu.series) h += '<p class="eyebrow eyebrow--hero">' + esc(edu.series) + '</p>';
    h += '<h1>' + esc(edu.title) + (edu.hanja ? '<span class="hanja">' + esc(edu.hanja) + '</span>' : '') + '</h1>';
    h += '<div class="date-line"><span>' + esc(r.line) + '</span><span class="date-badge">' + esc(r.nights) + '</span></div>';
    h += '<div class="hero-actions">' + applyButtonsHtml(edu, view, isMine, 'heroApplyBtn') + '</div>';
    if (view.canApply && view.isFull) {
      h += '<div class="full-banner">현재 정원이 마감되어 대기자 ' + (view.waitCount + 1) + '번으로 등록됩니다. (현재 대기 ' + view.waitCount + '명)</div>';
    }
    if (!hasPoster && edu.intro) h += '<p class="intro">' + esc(edu.intro) + '</p>';
    h += '</header>';

    // ---- 포스터 이미지 (등록된 경우)
    if (hasPoster) {
      h += '<div class="poster-box"><img id="posterImg" src="' + esc(edu.poster) + '" alt="' + esc(edu.title) + ' 포스터"><p class="poster-hint">포스터를 누르면 크게 볼 수 있습니다.</p></div>';
      if (edu.intro) h += '<section class="body-sec"><h2 class="sec-label">INTRO · 소개</h2><p class="intro" style="margin-top:0">' + esc(edu.intro) + '</p></section>';
    }

    // ---- 교육 안내
    h += '<section class="body-sec">';
    h += '<h2 class="sec-label">GUIDANCE · 교육 안내</h2>';
    h += '<dl class="info-grid">';
    h += infoRow('일정', esc(r.full));
    if (edu.target) h += infoRow('대상', esc(edu.target));
    h += infoRow('정원', '선착순 ' + view.cap + '명 (마감 시 대기자 순번 등록)');
    var accNo = B.accountNumberOf(edu.bankInfo);
    var feeLine = '<strong>' + esc(B.feeText(edu.fee)) + '</strong>';
    if (Number(edu.fee) > 0) feeLine += ' (' + esc(B.won(edu.fee)) + ')';
    if (edu.bankInfo) feeLine += ' · ' + esc(edu.bankInfo) + (accNo ? ' <button type="button" class="copy-chip" data-action="copy-account" data-account="' + esc(accNo) + '">계좌 복사</button>' : '');
    h += infoRow('참가비', feeLine);
    if (edu.location) h += infoRow('장소', esc(edu.location));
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
    h += '</section>';

    // ---- 일자별 강좌 일정 + 강사 소개
    var hasProgram = Array.isArray(edu.program) && edu.program.length > 0;
    var t = edu.teacher || {};
    var hasTeacher = !!(t.name || t.bio);
    if (hasProgram || hasTeacher) {
      h += '<section class="two-col">';
      if (hasProgram) {
        h += '<div><h2 class="sec-label">PROGRAM · 강좌 및 수행 일정</h2>';
        var n = 0;
        edu.program.forEach(function (day, di) {
          h += '<div class="day-block"><div class="day-head">' + (di + 1) + '일차' + (day.date ? ' · ' + esc(day.date) : '') + '</div><ul class="day-list">';
          (day.items || []).forEach(function (it) {
            n += 1;
            h += '<li><span class="num">' + n + '.</span><span>' + esc(it) + '</span></li>';
          });
          h += '</ul></div>';
        });
        h += '</div>';
      }
      if (hasTeacher) {
        h += '<aside class="teacher-card">';
        if (t.role) h += '<div class="teacher-role">' + esc(t.role) + '</div>';
        if (t.name) h += '<h3 class="teacher-name">' + esc(t.name) + '</h3>';
        if (t.bio) {
          var lines = String(t.bio).split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
          h += '<ul class="teacher-bio">' + lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>';
        }
        if (t.books) h += '<div class="teacher-books">저서: ' + esc(t.books) + '</div>';
        h += '</aside>';
      }
      h += '</section>';
    }

    // ---- 하단 신청 CTA
    h += '<div class="cta-bar"><div class="cta-note">' +
      (view.canApply
        ? (view.isFull ? '정원이 마감되어 대기자로 접수합니다. 아래 버튼으로 대기 신청서를 작성해 주세요.' : '참가비 입금 후 아래 버튼으로 신청서를 작성해 주세요.')
        : '지금은 신청을 받지 않습니다.') +
      '</div><div class="cta-bar__btns">' + applyButtonsHtml(edu, view, isMine, 'ctaApplyBtn') + '</div></div>';
    h += '</article>';
    h += '</div>';

    // ---- 내 신청 확인·취소 + 신청서
    h += '<div class="wrap wrap--narrow">';
    h += '<section class="card my-panel" id="myPanel" aria-label="내 신청 확인 및 취소">' + myPanelHtml(edu) + '</section>';
    h += '<section class="apply-wrap" id="apply-form" aria-label="신청서 작성"><div class="card form-card" id="formCard">' + formCardHtml(edu, qs, view) + '</div></section>';
    h += '</div>';
    return h;
  }

  // ---------------------------------------------------------------------------
  // 내 신청 확인 · 취소 / 다른 기기 조회
  // ---------------------------------------------------------------------------

  function myPanelHtml(edu) {
    var q = state.ui.lookupQuery || {};
    var h = '<div class="my-panel__head"><h2 class="my-panel__title">내 신청 확인 · 취소</h2></div>';
    h += '<p class="my-panel__sub">같은 휴대폰으로 다시 오시면 신청 내역이 자동으로 보입니다. 다른 기기에서는 법명과 휴대전화 번호가 모두 맞아야 조회·취소할 수 있습니다.</p>';
    h += '<div id="myCards">' + myCardsHtml(edu) + '</div>';
    h += '<div class="lookup-box">' +
      '<h3 class="my-panel__title" style="font-size:1.05rem">다른 기기에서 내 신청 조회</h3>' +
      '<div class="lookup-grid">' +
        '<div class="field" style="margin-bottom:0"><label for="lookupName">법명</label><input class="input" id="lookupName" value="' + esc(q.dharmaName || '') + '" placeholder="예: 묘안" autocomplete="off"></div>' +
        '<div class="field" style="margin-bottom:0"><label for="lookupPhone">휴대전화 번호</label><input class="input" id="lookupPhone" type="tel" inputmode="numeric" value="' + esc(q.phone || '') + '" placeholder="010-1234-5678" autocomplete="off"></div>' +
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
      if (r.status === '미납') return '입금 확인 전입니다. 참가비를 입금하시면 확인 후 납부확인으로 바뀝니다.';
      if (r.status === '납부확인') return '참가비 입금이 확인되었습니다.';
      if (r.status === '취소요청') return '취소요청(환불대기) 상태입니다. 환불이 확인되면 환불완료로 바뀝니다.';
      if (r.status === '환불완료') return '환불이 완료되었습니다.';
      return '';
    }
    if (r.status === '대기') return waitOrderText(r) + '으로 등록되어 있습니다. 자리가 나면 남겨 주신 휴대전화로 연락드립니다.';
    if (r.status === '연락완료') return waitOrderText(r) + ' · 연락드렸습니다. 확정되면 참가자로 등록됩니다.';
    if (r.status === '승격') return '참가자로 확정되었습니다. 접수번호 ' + (r.promotedAppNo || '-') + ' — 입금 안내를 확인해 주세요.';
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

  function myCardHtml(edu, r) {
    var key = r.kind + ':' + r.no;
    var active = (r.kind === 'application' && (r.status === '미납' || r.status === '납부확인')) ||
                 (r.kind === 'waitlist' && (r.status === '대기' || r.status === '연락완료'));
    var kindLabel = r.kind === 'waitlist' ? '대기 신청' : '참가 신청';
    var h = '<div class="my-card" data-record="' + esc(key) + '">';
    h += '<div class="my-card__top"><span class="my-card__no">' + kindLabel + ' · ' + esc(r.no) + '</span>' + recordBadge(r) + '</div>';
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
    return h;
  }

  function cancelFormHtml(r) {
    var key = r.kind + ':' + r.no;
    var paid = r.kind === 'application' && r.status === '납부확인';
    var h = '<div class="cancel-form" data-cancel-form="' + esc(key) + '">';
    h += '<div class="field"><label for="cancelReason">취소 사유 <span class="opt">선택</span></label><textarea class="textarea" id="cancelReason" placeholder="예: 일정이 겹쳐 참석이 어렵습니다."></textarea></div>';
    if (r.kind === 'application') {
      h += '<div class="field"><label for="refundBank">환불받을 은행 <span class="' + (paid ? 'req' : 'opt') + '">' + (paid ? '납부확인 · 환불 계좌' : '선택') + '</span></label><input class="input" id="refundBank" placeholder="예: 국민은행"></div>';
      h += '<div class="form-grid">' +
        '<div class="field"><label for="refundAccount">환불받을 계좌번호</label><input class="input" id="refundAccount" inputmode="numeric" placeholder="예: 000-00-000000"></div>' +
        '<div class="field"><label for="refundHolder">예금주</label><input class="input" id="refundHolder" placeholder="예금주 성명"></div>' +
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
    p.innerHTML = myPanelHtml(edu);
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
    if (!silent) {
      if (!name) { B.toast('법명을 입력해 주세요.', true); if (nameEl) nameEl.focus(); return; }
      if (B.onlyDigits(phone).length < 10) { B.toast('휴대전화 번호를 입력해 주세요.', true); if (phoneEl) phoneEl.focus(); return; }
    }
    if (!name || B.onlyDigits(phone).length < 10) return;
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
      reloadPublic().then(function () {
        renderDetail({ scrollTo: 'myPanel' });
        if (hadLookup) {
          var q = state.ui.lookupQuery;
          var nEl = $('lookupName'), pEl = $('lookupPhone');
          if (nEl) nEl.value = q.dharmaName; if (pEl) pEl.value = q.phone;
          doLookup(true);
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // 신청서
  // ---------------------------------------------------------------------------

  function qFieldHtml(q) {
    var id = 'q_' + q.id;
    var mark = q.required ? '<span class="req">필수</span>' : '<span class="opt">선택</span>';
    if (q.type === 'checkbox') {
      return '<div class="field"><label class="check-field" for="' + esc(id) + '"><input type="checkbox" id="' + esc(id) + '" data-qid="' + esc(q.id) + '" data-qtype="checkbox"><span>' + esc(q.label) + ' ' + mark + '</span></label><p class="field-error" id="err_' + esc(id) + '" hidden></p></div>';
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
      return '<div class="form-title">신청서 작성</div><div class="notice">' + msg + '</div>';
    }
    var waitMode = view.isFull;
    var accNo = B.accountNumberOf(edu.bankInfo);
    var today = B.todayStr();
    var h = '';
    h += '<div class="form-title">신청서 작성</div>';
    h += '<p class="form-sub">별표(<span class="req">필수</span>)가 붙은 항목은 꼭 적어 주세요. 제출하시면 접수번호가 발급되고, 이 휴대폰에 신청 내역이 저장됩니다.</p>';
    if (waitMode) {
      h += '<div class="notice notice--amber" style="margin-bottom:16px"><b>현재 정원이 마감되어 대기자 ' + (view.waitCount + 1) + '번으로 등록됩니다.</b> 지금은 참가비를 입금하지 마시고 대기자 확정 연락을 받으신 뒤 입금해 주세요.</div>';
    }
    h += '<form id="applyForm" novalidate autocomplete="on">';

    h += '<div class="form-sec-head">신청자 정보</div>';
    h += '<div class="field">' +
      '<label for="f_phone">휴대전화 번호 <span class="req">필수</span></label>' +
      '<input class="input" id="f_phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel" maxlength="13" placeholder="010-1234-5678">' +
      '<p class="field-hint">가입 없이 본인 확인과 취소에 쓰입니다. 숫자만 입력해도 010-0000-0000 형식으로 바뀝니다.</p>' +
      '<p class="field-error" id="err_phone" hidden></p>' +
    '</div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="f_dharma">법명 <span class="req">필수</span></label><input class="input" id="f_dharma" maxlength="30" placeholder="예: 묘안"><p class="field-error" id="err_dharma" hidden></p></div>' +
      '<div class="field"><label for="f_temple">재적사찰 <span class="req">필수</span></label><input class="input" id="f_temple" maxlength="60" placeholder="예: 청련사"><p class="field-error" id="err_temple" hidden></p></div>' +
    '</div>';
    h += '<div class="form-grid">' +
      '<div class="field"><label for="f_birth">세납 <span class="req">필수</span></label><input class="input" id="f_birth" inputmode="numeric" maxlength="3" placeholder="숫자만 (예: 58)"><p class="field-hint">세납(歲納)은 연세를 숫자로 적어 주세요.</p><p class="field-error" id="err_birth" hidden></p></div>' +
      '<div class="field"><label for="f_ord">법납 <span class="req">필수</span></label><input class="input" id="f_ord" inputmode="numeric" maxlength="3" placeholder="숫자만 (예: 28)"><p class="field-hint">법납(法臘)은 수계하신 뒤 지난 햇수를 숫자로 적어 주세요.</p><p class="field-warn" id="ordWarn" hidden>법납이 세납보다 많습니다. 입력하신 숫자를 한 번 더 확인해 주세요.</p><p class="field-error" id="err_ord" hidden></p></div>' +
    '</div>';

    h += '<div class="form-sec-head">수행 이력</div>';
    h += '<div class="field"><label for="f_jeon">내전 이력 <span class="opt">선택</span></label><textarea class="textarea" id="f_jeon" maxlength="1000" placeholder="은사, 강원·율원·선원 등에서 공부하신 이력을 적어 주세요."></textarea></div>';
    h += '<div class="field"><label for="f_practice">선방이나 수행이력 <span class="opt">선택</span></label><textarea class="textarea" id="f_practice" maxlength="1000" placeholder="안거·정진·수행 경험을 적어 주세요."></textarea></div>';

    h += '<div class="form-sec-head">신청 내용</div>';
    h += '<div class="field"><label for="f_reason">교육 신청이유 <span class="req">필수</span></label><textarea class="textarea" id="f_reason" maxlength="2000" placeholder="이번 강좌에 신청하시는 이유를 적어 주세요."></textarea><p class="field-error" id="err_reason" hidden></p></div>';
    h += '<div class="field"><label for="f_question">질문 <span class="opt">선택</span></label><textarea class="textarea" id="f_question" maxlength="2000" placeholder="강사님께 묻고 싶은 점이 있으면 적어 주세요."></textarea></div>';

    if (qs.length) {
      h += '<div class="form-sec-head">추가 문항</div>';
      h += qs.map(qFieldHtml).join('');
    }

    // ---- 입금 안내 (신청 버튼 바로 위)
    if (waitMode) {
      h += '<div class="pay-box" id="payBox">' +
        '<div class="pay-box__title">대기자 확정 연락 후 입금 안내</div>' +
        '<p class="pay-box__note">지금은 참가비를 입금하지 마세요. 정원에 자리가 생겨 <b>대기자 확정 연락을 받으신 뒤</b> 아래 계좌로 입금해 주시면 됩니다.</p>' +
        '<div class="pay-box__amount">참가비 ' + esc(B.feeText(edu.fee)) + (Number(edu.fee) > 0 ? ' (' + esc(B.won(edu.fee)) + ')' : '') + '</div>' +
        (edu.bankInfo ? '<div class="pay-box__bank">' + esc(edu.bankInfo) + '</div>' : '') +
        (accNo ? '<div class="pay-box__copy"><span class="pay-box__account">계좌번호 ' + esc(accNo) + '</span><button type="button" class="btn btn--soft" data-action="copy-account" data-account="' + esc(accNo) + '">계좌번호 복사</button></div>' : '') +
      '</div>';
    } else {
      h += '<div class="pay-box" id="payBox">' +
        '<div class="pay-box__title">참가비를 먼저 입금하신 뒤 신청 버튼을 눌러 주세요.</div>' +
        '<div class="pay-box__amount">참가비 ' + esc(B.feeText(edu.fee)) + (Number(edu.fee) > 0 ? ' (' + esc(B.won(edu.fee)) + ')' : '') + '</div>' +
        (edu.bankInfo ? '<div class="pay-box__bank">' + esc(edu.bankInfo) + '</div>' : '') +
        (accNo ? '<div class="pay-box__copy"><span class="pay-box__account">계좌번호 ' + esc(accNo) + '</span><button type="button" class="btn btn--soft" data-action="copy-account" data-account="' + esc(accNo) + '">계좌번호 복사</button></div>' : '') +
        '<p class="pay-box__note">입금자명은 신청자 법명과 같게 적어 주시면 확인이 빠릅니다. 입금하신 날짜와 입금자명을 아래에 적어 주세요.</p>' +
        '<div class="form-grid" style="margin-top:14px">' +
          '<div class="field"><label for="f_depositDate">참가비 입금일자 <span class="req">필수</span></label><input class="input" id="f_depositDate" type="date" max="' + today + '" value=""><p class="field-warn" id="dateWarn" hidden>오늘 이후 날짜입니다. 입금하신 날짜를 확인해 주세요.</p><p class="field-error" id="err_depositDate" hidden></p></div>' +
          '<div class="field"><label for="f_depositor">입금자명 <span class="req">필수</span></label><input class="input" id="f_depositor" maxlength="30" placeholder="예: 묘안"><p class="field-error" id="err_depositor" hidden></p></div>' +
        '</div>' +
      '</div>';
    }

    h += '<div class="form-actions">' +
      '<button type="submit" class="btn btn--lg" id="submitBtn">' + (waitMode ? '대기 신청서 제출하기' : '신청서 제출하기') + '</button>' +
      '<p class="field-hint" style="text-align:center">제출하시면 접수번호가 발급되고, 이 휴대폰에 신청 내역이 저장됩니다.</p>' +
    '</div>';
    h += '</form>';
    return h;
  }

  function doneHtml(edu, view, sub) {
    var r = sub.res;
    var isWait = r.mode === 'waitlist';
    var h = '<div class="done-panel">';
    h += '<div class="done-panel__mark">' + (isWait ? '대기' : '접수') + '</div>';
    h += '<h3 class="done-panel__title">' + (isWait ? ('대기자 ' + r.waitOrder + '번으로 등록되었습니다') : '신청이 접수되었습니다') + '</h3>';
    h += '<p class="done-panel__sub">' + (isWait
      ? '현재 정원이 마감되어 <b>대기자 ' + r.waitOrder + '번</b>으로 등록되었습니다. 자리가 나면 남겨 주신 휴대전화로 연락드립니다. 확정 연락을 받으신 뒤 참가비를 입금해 주세요.'
      : '참가비 입금이 확인되면 <b>납부확인</b>으로 바뀝니다. 아래 접수번호를 저장해 두시면 조회·취소에 편합니다.') + '</p>';
    h += '<div class="done-kv">';
    h += kvRow(isWait ? '대기번호' : '접수번호', (isWait ? r.waitNo : r.appNo) || r.no || '');
    h += kvRow('법명', r.dharmaName);
    h += kvRow('휴대전화', sub.phone);
    if (!isWait) {
      h += kvRow('참가비', B.feeText(r.fee) + ' (' + B.won(r.fee) + ')');
      h += kvRow('입금일자', r.depositDate || sub.depositDate || '');
      h += kvRow('입금자명', r.depositor || sub.depositor || '');
    }
    h += kvRow(isWait ? '등록일시' : '접수일시', r.createdAt);
    h += '</div>';
    h += '<div class="done-actions">' +
      '<button type="button" class="btn" data-action="scroll-my">내 신청 확인 · 취소하기</button>' +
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
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function scrollToForm() {
    scrollToEl('apply-form');
    setTimeout(function () {
      var f = $('f_phone');
      if (f && !f.disabled) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
    }, 420);
  }

  function onDetailClick(e) {
    if (e.target && e.target.id === 'posterImg') { openPoster(e.target.src); return; }
    var a = e.target.closest('[data-action]');
    if (!a) return;
    var act = a.dataset.action;
    if (act === 'go-list') { e.preventDefault(); goList(); }
    else if (act === 'scroll-form') { if (!a.disabled) scrollToForm(); }
    else if (act === 'scroll-my') { scrollToEl('myPanel'); }
    else if (act === 'scroll-top') { window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else if (act === 'copy-account') { B.copyWithToast(a.dataset.account || '', '계좌번호 ' + (a.dataset.account || '') + ' 를 복사했습니다.'); }
    else if (act === 'open-cancel') { state.ui.cancelFor = a.dataset.kind + ':' + a.dataset.no; refreshMyPanel(); }
    else if (act === 'close-cancel') { state.ui.cancelFor = null; refreshMyPanel(); }
    else if (act === 'submit-cancel') { submitCancel(a); }
    else if (act === 'do-lookup') { doLookup(false); }
  }

  function updateOrdWarn() {
    var w = $('ordWarn');
    if (!w) return;
    var b = parseInt(val('f_birth'), 10), o = parseInt(val('f_ord'), 10);
    var show = val('f_birth') !== '' && val('f_ord') !== '' && !isNaN(b) && !isNaN(o) && o > b;
    w.hidden = !show;
  }
  function updateDateWarn() {
    var w = $('dateWarn');
    if (!w) return;
    var v = val('f_depositDate');
    w.hidden = !(B.isValidDateStr(v) && v > B.todayStr());
  }

  function onDetailInput(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'f_phone' || t.id === 'lookupPhone') {
      t.value = B.phoneInput(t.value);
    } else if (t.id === 'f_birth' || t.id === 'f_ord') {
      t.value = String(t.value || '').replace(/\D/g, '').slice(0, 3);
      updateOrdWarn();
    }
  }

  function onDetailChange(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'f_birth' || t.id === 'f_ord') updateOrdWarn();
    if (t.id === 'f_depositDate') updateDateWarn();
  }

  function clearErrors() {
    B.$$('.field-error', els.detail).forEach(function (p) { p.hidden = true; p.textContent = ''; });
    B.$$('.is-invalid', els.detail).forEach(function (p) { p.classList.remove('is-invalid'); p.removeAttribute('aria-invalid'); });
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
    var firstBad = null;
    function bad(key, inputId, msg) {
      var p = $('err_' + key); var inp = $(inputId);
      if (p) { p.textContent = msg; p.hidden = false; }
      if (inp) { inp.classList.add('is-invalid'); inp.setAttribute('aria-invalid', 'true'); }
      if (!firstBad) firstBad = inp || p;
    }

    var phone = val('f_phone').trim();
    if (!phone) bad('phone', 'f_phone', '휴대전화 번호를 입력해 주세요.');
    else if (!B.isValidMobile(phone)) bad('phone', 'f_phone', '휴대전화 번호를 010-0000-0000 형식으로 입력해 주세요.');

    var dharmaName = val('f_dharma').trim();
    if (!dharmaName) bad('dharma', 'f_dharma', '법명을 입력해 주세요.');

    var temple = val('f_temple').trim();
    if (!temple) bad('temple', 'f_temple', '재적사찰을 입력해 주세요.');

    var birthRaw = val('f_birth').trim();
    if (!birthRaw) bad('birth', 'f_birth', '세납을 입력해 주세요.');
    else if (!/^\d{1,3}$/.test(birthRaw) || parseInt(birthRaw, 10) < 1 || parseInt(birthRaw, 10) > 120) bad('birth', 'f_birth', '세납은 1~120 사이의 숫자로 입력해 주세요.');

    var ordRaw = val('f_ord').trim();
    if (ordRaw === '') bad('ord', 'f_ord', '법납을 입력해 주세요.');
    else if (!/^\d{1,3}$/.test(ordRaw) || parseInt(ordRaw, 10) > 120) bad('ord', 'f_ord', '법납은 0~120 사이의 숫자로 입력해 주세요.');

    var reason = val('f_reason').trim();
    if (!reason) bad('reason', 'f_reason', '교육 신청이유를 입력해 주세요.');

    var extra = {};
    qs.forEach(function (q) {
      var el = form.querySelector('[data-qid="' + q.id + '"]');
      if (!el) return;
      var key = 'q_' + q.id;
      if (q.type === 'checkbox') {
        if (q.required && !el.checked) bad(key, el.id, '이 항목을 확인해 주세요.');
        extra[q.id] = el.checked ? '예' : '';
      } else {
        var v = String(el.value || '').trim();
        if (q.required && !v) bad(key, el.id, q.type === 'select' ? '이 항목을 골라 주세요.' : '이 항목을 입력해 주세요.');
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

    if (firstBad) {
      try { firstBad.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e1) { firstBad.scrollIntoView(); }
      try { firstBad.focus({ preventScroll: true }); } catch (e2) { /* 무시 */ }
      B.toast('입력하지 않았거나 형식이 맞지 않는 항목이 있습니다.', true);
      return;
    }

    var payload = {
      eduId: edu.id, phone: phone, dharmaName: dharmaName,
      birthYear: birthRaw, ordYear: ordRaw, temple: temple,
      jeonHistory: val('f_jeon').trim(), practiceHistory: val('f_practice').trim(),
      reason: reason, question: val('f_question').trim(), extra: extra,
      depositDate: depositDate, depositor: depositor,
      idempotencyKey: 'idem-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10)
    };

    var warnings = [];
    if (parseInt(ordRaw, 10) > parseInt(birthRaw, 10)) {
      warnings.push({
        title: '법납과 세납을 확인해 주세요',
        body: '<p>입력하신 <b>법납 ' + esc(ordRaw) + '년</b>이(가) <b>세납 ' + esc(birthRaw) + '년</b>보다 많습니다.</p><p>보통 세납(연세)이 법납(수계 후 햇수)보다 많거나 같습니다. 입력하신 내용이 맞으면 그대로 제출해 주세요.</p>',
        okLabel: '그대로 제출', focus: 'f_ord'
      });
    }
    if (!view.isFull && depositDate && depositDate > B.todayStr()) {
      warnings.push({
        title: '입금일자를 확인해 주세요',
        body: '<p>입력하신 입금일자 <b>' + esc(depositDate) + '</b>는 오늘(' + B.todayStr() + ') 이후 날짜입니다.</p><p>입금하신 날짜가 맞으면 그대로 제출해 주세요.</p>',
        okLabel: '그대로 제출', focus: 'f_depositDate'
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
    var label = view.isFull ? '대기 신청서 제출하기' : '신청서 제출하기';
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
        status: isWait ? '대기' : '미납', waitOrder: res.waitOrder, fee: res.fee,
        depositDate: res.depositDate || '', depositor: res.depositor || '', createdAt: res.createdAt
      });
      state.ui.submitted = { eduId: edu.id, res: res, phone: payload.phone, depositor: payload.depositor, depositDate: payload.depositDate };
      state.ui.cancelFor = null;
      reloadPublic().then(function () { renderDetail({ scrollTo: 'apply-form' }); });
    });
  }

  // 시작
  init();
})();
