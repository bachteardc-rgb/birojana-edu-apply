/* 비로자나 교육신청앱 — 체험 모드(미연동) 내장 저장소·모의 서버
   config.js의 window.BEA_GAS_URL이 비어 있을 때 실제 서버(구글 시트·Apps Script) 대신
   브라우저에서 동작합니다. 실제 배포 후 /exec 주소를 넣으면 이 파일은 쓰이지 않습니다. */
(function () {
  'use strict';

  var STORE_KEY = 'bea_demo_v1';
  var VERSION = 2;
  var SESSION_MS = 365 * 24 * 3600 * 1000; // 365일 자동 로그인
  var IDEM_MS = 10 * 60 * 1000;

  // ---------------------------------------------------------------------------
  // 작은 도우미
  // ---------------------------------------------------------------------------

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fail(message, code) { var e = new Error(message); e.code = code || 'ERR'; throw e; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad3(n) { var s = String(n); return s.length >= 3 ? s : ('000' + s).slice(-3); }
  function nowStamp(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function isValidDate(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m) return false;
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || d < 1) return false;
    return d <= new Date(y, mo, 0).getDate();
  }
  function isValidTimeStr(str) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(str || '')); }
  function onlyDigits(v) { return String(v === null || v === undefined ? '' : v).replace(/\D/g, ''); }
  function cleanStr(v, max) { return String(v === null || v === undefined ? '' : v).trim().slice(0, max || 200); }
  function asInt(v) { var n = parseInt(String(v), 10); return isNaN(n) ? 0 : n; }
  function isTrue(v) { return v === true || String(v).toUpperCase() === 'TRUE' || v === 1 || v === '1' || v === '예'; }
  function safeUrl(u) {
    var s = String(u || '').trim();
    if (/^https?:\/\//i.test(s)) return s;
    if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(s)) return s;
    return '';
  }
  function normalizeMobile(v) {
    var d = onlyDigits(v);
    if (d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return cleanStr(v, 20);
  }
  function isValidMobile(v) { return /^01[016789]-\d{3,4}-\d{4}$/.test(normalizeMobile(v)); }
  function uid(prefix) { return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function newToken() { return uid('t') + Math.random().toString(36).slice(2, 10); }

  /* 체험 모드 전용 비밀번호 해시(평문 저장 방지용 — 실제 서버는 Apps Script에서 SHA-256 사용) */
  function hashPw(salt, pw) {
    var s = String(salt) + ':' + String(pw);
    var h1 = 0x811c9dc5, h2 = 0x01000193, h3 = 0x9e3779b9;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = ((h1 ^ c) * 16777619) >>> 0;
      h2 = ((h2 + c) * 2654435761) >>> 0;
      h3 = ((h3 ^ (c + i)) * 2246822519) >>> 0;
      h2 = (h2 ^ (h2 >>> 13)) >>> 0;
    }
    function hx(n) { return ('00000000' + (n >>> 0).toString(16)).slice(-8); }
    return hx(h1) + hx(h2) + hx(h3);
  }
  function makeAccount(id, name, role, pw, createdAt) {
    var salt = uid('s');
    return { id: id, name: name, role: role, salt: salt, hash: hashPw(salt, pw), active: true, createdAt: createdAt || nowStamp(), lastLogin: '' };
  }

  // ---------------------------------------------------------------------------
  // 예시 자료 (조사선과 마음수행 · 시드 신청 9건 · 대기자 2건)
  // ---------------------------------------------------------------------------

  var DEMO_EDU_ID = 'josaseon2027';
  var DEMO_TITLE = '조사선과 마음수행';

  function buildSeed() {
    var createdAt = '2026-12-20 09:00';
    var edu = {
      id: DEMO_EDU_ID,
      series: '초기불교에서 선까지 · 제2차 강좌',
      title: DEMO_TITLE,
      hanja: '祖師禪',
      startDate: '2027-02-26', startTime: '08:30',
      endDate: '2027-02-28', endTime: '16:00',
      intro: '비로자나국제선원에서는 고운사 화엄승가대학원 원장이신 등현스님을 모시고 <초기불교에서 선까지> 제2차 조사선과 마음수행 강좌를 진행합니다. 초기불교에서 마조·달마·승찬·아비달마·유식·중관·신수·혜능에 이르기까지 마음의 정의와 올바른 수행지표를 짚어 봄으로써 화두선을 꽃 피울 수 있는 안목을 여는 특강입니다. 조사선에 대한 깊은 이해와 수행에 관심 있는 분들의 많은 참여 바랍니다.',
      target: '대한불교조계종 비구니 스님 누구나 (숙식 가능)',
      capacity: 25,
      fee: 200000,
      bankInfo: '우리은행 1006-401-277347 비로자나국제선원',
      location: '서울시 서대문구 홍제내길 42 (비로자나국제선원)',
      contact: '비로자나국제선원 02-6012-1731 · 휴대전화 010-9674-5063',
      poster: '',
      status: 'open',
      program: [
        { date: '2월 26일(금)', items: ['마조의 마음과 수행실참', '달마의 마음과 수행실참', '승찬대사의 마음과 수행실참'] },
        { date: '2월 27일(토)', items: ['초기불교와 조사선의 마음과 수행', '아비담마의 마음과 수행실참', '견심과 견성: 유식과 중관의 수행실참'] },
        { date: '2월 28일(일)', items: ['신수와 혜능의 마음과 수행실참', '화두란 무엇인가? 돈수와 점수'] }
      ],
      teacher: {
        name: '등현스님',
        role: '강사 소개 · 초청 강사',
        bio: '근일 대종사를 은사로 득도, 백양사 강원 이후 고운사 선원 등 제방에서 정진\n20여 년간 스리랑카·인도·미얀마에서 수행\n인도 푸나대학 <불교의 열반과 힌두교의 해탈론 비교연구> 박사학위 취득\n현) 중앙승가대 명상학과 교수\n현) 고운사 화엄승가대학원 원장',
        books: '<불교를 꿰뚫다>, <붓다의 언어>'
      },
      createdAt: createdAt,
      updatedAt: createdAt
    };

    var questions = [
      { id: 'q1', eduId: DEMO_EDU_ID, label: '숙식 여부', type: 'select', options: ['숙식 신청', '당일 통학'], required: true, order: 1 }
    ];

    // 가상 스님 법명 + 010-0000-XXXX 더미 번호
    // 가상 스님 법명 + 010-0000-XXXX 더미 번호
    //   [v2.5] 수행이력서 1안 신청양식에 맞춘 더미 — 성명(속명)·법계·안거·주소·외전·내전·명상·참선수행·목표점·숙식 (수계년도 없음)
    var specs = [
      { no: 1, dharmaName: '묘안', birthYear: 62, ordYear: 35, temple: '청련사', depositDate: '2026-12-20', depositor: '묘안', status: '납부', createdAt: '2026-12-20 10:12', checkedAt: '2026-12-20 11:30',
        jeonHistory: '청련사 강원 · 2009~2012 · 사교과\n백련율원 · 2013 · 비구니계', practiceHistory: '청련사 선원 · 2014~2020 · 6안거\n고운선원 · 2021~2022 · 2안거',
        reason: '조사선의 흐름을 차분히 정리하고 싶어 신청했습니다.', question: '아비담마 강의는 교재가 따로 있습니까?',
        extra: {
          q1: '숙식 신청', secularName: '서은하', dharmaRank: '비구니', angoCount: '12', address: '서울 종로구 청련길 18',
          eduOutside: [{ school: '가온대학교', period: '1995~1999', major: '국어국문학' }, { school: '선화대학교', period: '2010~2012', major: '불교학 석사' }],
          eduInside: [{ school: '청련사 강원', period: '2009~2012', major: '사교과' }, { school: '백련율원', period: '2013', major: '비구니계' }],
          meditationList: [{ org: '청련사 선원', period: '2014~2020 · 6안거' }, { org: '고운선원', period: '2021~2022 · 2안거' }]
        } },
      { no: 2, dharmaName: '정혜', birthYear: 58, ordYear: 28, temple: '연화사', depositDate: '2026-12-20', depositor: '정혜', status: '납부', createdAt: '2026-12-20 14:40', checkedAt: '2026-12-21 09:10',
        jeonHistory: '연화사 강원 · 2011~2014 · 교리', practiceHistory: '연화사 선원 · 2015~2022 · 8안거',
        reason: '수행 중 마음의 정의가 늘 궁금해서 등현스님 강좌를 기다렸습니다.', question: '',
        extra: {
          q1: '숙식 신청', secularName: '오세린', dharmaRank: '비구니', angoCount: '8', address: '부산 금정구 연화로 24',
          eduOutside: [{ school: '한결대학교', period: '1998~2002', major: '심리학' }],
          eduInside: [{ school: '연화사 강원', period: '2011~2014', major: '교리' }],
          meditationList: [{ org: '연화사 선원', period: '2015~2022 · 8안거' }]
        } },
      { no: 3, dharmaName: '보현', birthYear: 49, ordYear: 21, temple: '묘덕사', depositDate: '2026-12-21', depositor: '보현', status: '납부', createdAt: '2026-12-21 08:55', checkedAt: '2026-12-21 10:00',
        jeonHistory: '묘덕사 강원 · 2003~2006 · 사교과', practiceHistory: '묘덕사 선원 · 2007~2021 · 12안거',
        reason: '초기불교와 조사선을 함께 공부할 기회라 참여하고 싶습니다.', question: '일자별 강좌 시간표를 알 수 있을까요?',
        extra: {
          q1: '숙식 신청', secularName: '문채운', dharmaRank: '비구', angoCount: '15', address: '대구 달성군 묘덕길 7',
          eduOutside: [{ school: '새벽대학교', period: '1990~1994', major: '철학' }, { school: '가온불교대학원', period: '2005~2007', major: '선학' }],
          eduInside: [{ school: '묘덕사 강원', period: '2003~2006', major: '사교과' }],
          meditationList: [{ org: '묘덕사 선원', period: '2007~2021 · 12안거' }]
        } },
      { no: 4, dharmaName: '혜광', birthYear: 66, ordYear: 40, temple: '정수사', depositDate: '2026-12-21', depositor: '혜광(정수사)', status: '납부', createdAt: '2026-12-21 13:22', checkedAt: '2026-12-21 14:05',
        jeonHistory: '정수사 강원 · 1994~1997 · 율학\n정수사 율원 · 1998~2001 · 비구율', practiceHistory: '정수사 선원 · 2002~2016 · 15안거',
        reason: '대중 일정을 비우고 오랜만에 강좌를 듣기 위해 신청합니다.', question: '',
        extra: {
          q1: '숙식 신청', secularName: '장세아', dharmaRank: '비구', angoCount: '22', address: '전남 순천시 정수사길 33',
          eduOutside: [{ school: '하람대학교', period: '1982~1986', major: '농학' }],
          eduInside: [{ school: '정수사 강원', period: '1994~1997', major: '율학' }, { school: '정수사 율원', period: '1998~2001', major: '비구율' }],
          meditationList: [{ org: '정수사 선원', period: '2002~2016 · 15안거' }]
        } },
      { no: 5, dharmaName: '자비', birthYear: 55, ordYear: 30, temple: '보리사', depositDate: '2026-12-22', depositor: '자비', status: '납부', createdAt: '2026-12-22 09:30', checkedAt: '2026-12-22 10:20',
        jeonHistory: '보리사 강원 · 2006~2009 · 교리', practiceHistory: '보리사 선원 · 2010~2020 · 10안거',
        reason: '견심과 견성, 유식·중관 강의가 기대되어 신청합니다.', question: '현장 등록도 가능한가요?',
        extra: {
          q1: '숙식 신청', secularName: '배소헌', dharmaRank: '비구', angoCount: '10', address: '서울 은평구 보리길 11',
          eduOutside: [{ school: '한빛대학교', period: '1993~1997', major: '행정학' }],
          eduInside: [{ school: '보리사 강원', period: '2006~2009', major: '교리' }],
          meditationList: [{ org: '보리사 선원', period: '2010~2020 · 10안거' }]
        } },
      { no: 6, dharmaName: '일화', birthYear: 44, ordYear: 18, temple: '청련사', depositDate: '2026-12-22', depositor: '일화', status: '미확인', createdAt: '2026-12-22 16:05', checkedAt: '',
        jeonHistory: '청련사 예비승가학교 · 2022~2023 · 기초교리', practiceHistory: '청련사 선원 · 2023~2025 · 3안거',
        reason: '포교 현장에서 신도들에게 조사선을 쉽게 전하고 싶습니다.', question: '',
        extra: {
          q1: '숙식 신청', secularName: '윤다인', dharmaRank: '사미니', angoCount: '3', address: '충북 청주시 청련사길 5',
          eduOutside: [{ school: '상생대학교', period: '2008~2012', major: '사회복지학' }],
          eduInside: [{ school: '청련사 예비승가학교', period: '2022~2023', major: '기초교리' }],
          meditationList: [{ org: '청련사 선원', period: '2023~2025 · 3안거' }]
        } },
      { no: 7, dharmaName: '향적', birthYear: 71, ordYear: 45, temple: '연화사', depositDate: '2026-12-23', depositor: '향적', status: '미납', createdAt: '2026-12-23 09:15', checkedAt: '',
        jeonHistory: '연화사 강원 · 2000~2003 · 사교과\n연화율원 · 2004 · 율학', practiceHistory: '연화사 선원 · 2005~2020 · 14안거',
        reason: '화두란 무엇인가, 돈수와 점수의 강의를 꼭 듣고 싶습니다.', question: '저녁 일정은 몇 시에 마칩니다까?',
        extra: {
          q1: '당일 통학', secularName: '조하람', dharmaRank: '비구', angoCount: '18', address: '경남 양산시 연화로 62',
          eduOutside: [{ school: '새벽대학교', period: '1988~1992', major: '역사학' }],
          eduInside: [{ school: '연화사 강원', period: '2000~2003', major: '사교과' }, { school: '연화율원', period: '2004', major: '율학' }],
          meditationList: [{ org: '연화사 선원', period: '2005~2020 · 14안거' }]
        } },
      { no: 8, dharmaName: '무애', birthYear: 52, ordYear: 25, temple: '묘덕사', depositDate: '2026-12-19', depositor: '무애', status: '취소요청', createdAt: '2026-12-19 11:00', checkedAt: '2026-12-19 12:10',
        jeonHistory: '묘덕사 강원 · 2014~2017 · 교리', practiceHistory: '묘덕사 선원 · 2018~2023 · 6안거',
        reason: '초기불교에서 조사선까지의 흐름을 배우고 싶습니다.', question: '',
        extra: {
          q1: '숙식 신청', secularName: '임소담', dharmaRank: '비구', angoCount: '6', address: '경북 구미시 묘덕길 9',
          eduOutside: [{ school: '한결대학교', period: '2000~2004', major: '컴퓨터공학' }],
          eduInside: [{ school: '묘덕사 강원', period: '2014~2017', major: '교리' }],
          meditationList: [{ org: '묘덕사 선원', period: '2018~2023 · 6안거' }]
        } },
      { no: 9, dharmaName: '연화', birthYear: 60, ordYear: 33, temple: '정수사', depositDate: '2026-12-18', depositor: '연화', status: '환불완료', createdAt: '2026-12-18 09:40', checkedAt: '2026-12-18 10:30',
        jeonHistory: '정수사 강원 · 2008~2011 · 사교과', practiceHistory: '정수사 선원 · 2012~2020 · 9안거',
        reason: '조사선 강좌에 관심이 있어 신청했습니다.', question: '',
        extra: {
          q1: '숙식 신청', secularName: '고은결', dharmaRank: '비구니', angoCount: '9', address: '전북 익산시 정수사길 21',
          eduOutside: [{ school: '서은대학교', period: '1994~1998', major: '간호학' }],
          eduInside: [{ school: '정수사 강원', period: '2008~2011', major: '사교과' }],
          meditationList: [{ org: '정수사 선원', period: '2012~2020 · 9안거' }]
        } }
    ];

    var applications = specs.map(function (sp) {
      return {
        appNo: DEMO_EDU_ID.toUpperCase() + '-' + pad3(sp.no),
        eduId: DEMO_EDU_ID, eduTitle: DEMO_TITLE,
        phone: '010-0000-' + ('000' + sp.no).slice(-4),
        dharmaName: sp.dharmaName, birthYear: sp.birthYear, ordYear: sp.ordYear, temple: sp.temple,
        jeonHistory: sp.jeonHistory, practiceHistory: sp.practiceHistory, reason: sp.reason, question: sp.question,
        extra: sp.extra, depositDate: sp.depositDate, depositor: sp.depositor, fee: 200000,
        status: sp.status, cancelToken: 'seedtok' + pad3(sp.no) + 'x7f2',
        memo: '', createdAt: sp.createdAt, updatedAt: sp.createdAt,
        checkedBy: sp.checkedAt ? '관리자' : '', checkedAt: sp.checkedAt || '',
        cancelledAt: sp.status === '취소요청' ? '2026-12-23 10:48' : (sp.status === '환불완료' ? '2026-12-21 11:05' : ''),
        refundedAt: sp.status === '환불완료' ? '2026-12-21 14:20' : ''
      };
    });

    var waitlist = [
      {
        waitNo: DEMO_EDU_ID.toUpperCase() + '-W01', eduId: DEMO_EDU_ID, eduTitle: DEMO_TITLE,
        phone: '010-0000-0010', dharmaName: '성도', birthYear: 48, ordYear: 20, temple: '보리사',
        jeonHistory: '보리사 강원 · 2004~2007 · 교리', practiceHistory: '보리사 선원 · 2008~2021 · 11안거',
        reason: '정원이 차면 자리가 날 때 꼭 참석하고 싶습니다.', question: '',
        extra: {
          q1: '숙식 신청', secularName: '류한별', dharmaRank: '비구', angoCount: '14', address: '강원 춘천시 보리길 3',
          eduOutside: [{ school: '하람대학교', period: '1991~1995', major: '교육학' }],
          eduInside: [{ school: '보리사 강원', period: '2004~2007', major: '교리' }],
          meditationList: [{ org: '보리사 선원', period: '2008~2021 · 11안거' }]
        },
        status: '대기', cancelToken: 'seedtokW01x7f2', memo: '', contactedAt: '', promotedAppNo: '', cancelReason: '',
        createdAt: '2026-12-23 15:10', updatedAt: '2026-12-23 15:10'
      },
      {
        waitNo: DEMO_EDU_ID.toUpperCase() + '-W02', eduId: DEMO_EDU_ID, eduTitle: DEMO_TITLE,
        phone: '010-0000-0011', dharmaName: '진여', birthYear: 57, ordYear: 31, temple: '청련사',
        jeonHistory: '청련사 강원 · 2013~2016 · 사교과', practiceHistory: '청련사 선원 · 2017~2023 · 7안거',
        reason: '조사선 강좌 소식을 늦게 들어 대기 신청합니다.', question: '대기 순번이 되면 문자로 알려 주시나요?',
        extra: {
          q1: '숙식 신청', secularName: '서아린', dharmaRank: '비구니', angoCount: '7', address: '서울 서대문구 청련길 30',
          eduOutside: [{ school: '가온대학교', period: '1999~2003', major: '불문학' }],
          eduInside: [{ school: '청련사 강원', period: '2013~2016', major: '사교과' }],
          meditationList: [{ org: '청련사 선원', period: '2017~2023 · 7안거' }]
        },
        status: '대기', cancelToken: 'seedtokW02x7f2', memo: '', contactedAt: '', promotedAppNo: '', cancelReason: '',
        createdAt: '2026-12-24 09:05', updatedAt: '2026-12-24 09:05'
      }
    ];

    var cancels = [
      {
        cancelNo: DEMO_EDU_ID.toUpperCase() + '-C001', appNo: DEMO_EDU_ID.toUpperCase() + '-008', eduId: DEMO_EDU_ID, eduTitle: DEMO_TITLE,
        dharmaName: '무애', phone: '010-0000-0008', depositDate: '2026-12-19', depositor: '무애', prevStatus: '납부',
        reason: '선원 일정이 겹쳐 참석이 어렵습니다.', refundBank: '국민은행', refundAccount: '000-00-000000', refundHolder: '무애',
        status: '환불대기', requestedAt: '2026-12-23 10:48', refundedAt: '', refundedBy: ''
      },
      {
        cancelNo: DEMO_EDU_ID.toUpperCase() + '-C002', appNo: DEMO_EDU_ID.toUpperCase() + '-009', eduId: DEMO_EDU_ID, eduTitle: DEMO_TITLE,
        dharmaName: '연화', phone: '010-0000-0009', depositDate: '2026-12-18', depositor: '연화', prevStatus: '납부',
        reason: '사정이 생겨 부득이 취소합니다.', refundBank: '신한은행', refundAccount: '000-000-000000', refundHolder: '연화',
        status: '환불완료', requestedAt: '2026-12-21 11:05', refundedAt: '2026-12-21 14:20', refundedBy: '관리자'
      }
    ];

    var accounts = [
      makeAccount('admin', '관리자', '관리자', 'temple1234', '2026-12-20 08:30'),
      makeAccount('staff1', '사무국', '직원', 'temple1234', '2026-12-20 08:40')
    ];

    return {
      version: VERSION,
      settings: { orgName: '비로자나국제선원', defaultContact: '02-6012-1731', appIntro: '비로자나국제선원에서 마련한 스님 대상 교육 일정을 확인하고 신청하실 수 있습니다. 교육을 누르면 자세한 안내와 신청서가 열립니다.' },
      educations: [edu],
      questions: questions,
      applications: applications,
      waitlist: waitlist,
      cancels: cancels,
      accounts: accounts,
      sessions: {},
      idem: {}
    };
  }

  // ---------------------------------------------------------------------------
  // 저장소
  // ---------------------------------------------------------------------------

  var memoryFallback = null;

  function load() {
    var db = null;
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) db = JSON.parse(raw);
    } catch (e) { db = null; }
    if (!db) {
      if (memoryFallback) return clone(memoryFallback);
      db = buildSeed();
      persist(db);
      return db;
    }
    if (db.version !== VERSION || !Array.isArray(db.educations)) {
      db = buildSeed();
      persist(db);
    }
    return db;
  }

  function persist(db) {
    // 지난 세션·중복방지 기록 정리
    var now = Date.now();
    Object.keys(db.sessions || {}).forEach(function (t) { if (!db.sessions[t] || db.sessions[t].exp < now) delete db.sessions[t]; });
    Object.keys(db.idem || {}).forEach(function (k) { if (!db.idem[k] || now - db.idem[k].at > IDEM_MS) delete db.idem[k]; });
    try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch (e) { memoryFallback = clone(db); }
  }

  function reset() {
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* 무시 */ }
    memoryFallback = null;
    return true;
  }

  // ---------------------------------------------------------------------------
  // 공통 계산 (Code.gs와 같은 규칙)
  // ---------------------------------------------------------------------------

  function findEdu(db, id) {
    var found = null;
    (db.educations || []).forEach(function (e) { if (e.id === id) found = e; });
    return found;
  }
  function findApp(db, eduId, appNo) {
    var found = null;
    db.applications.forEach(function (a) { if (a.eduId === eduId && a.appNo === appNo) found = a; });
    return found;
  }
  function findWait(db, eduId, waitNo) {
    var found = null;
    db.waitlist.forEach(function (w) { if (w.eduId === eduId && w.waitNo === waitNo) found = w; });
    return found;
  }
  function findCancel(db, eduId, cancelNo) {
    var found = null;
    db.cancels.forEach(function (c) { if (c.eduId === eduId && c.cancelNo === cancelNo) found = c; });
    return found;
  }
  function isActiveWait(w) { return w.status === '대기' || w.status === '연락완료'; }
  function activeWaits(db, eduId) {
    return db.waitlist.filter(function (w) { return w.eduId === eduId && isActiveWait(w); })
      .sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.waitNo).localeCompare(String(b.waitNo)); });
  }
  function waitOrderOf(db, w) {
    var list = activeWaits(db, w.eduId);
    for (var i = 0; i < list.length; i++) if (list[i].waitNo === w.waitNo) return i + 1;
    return 0;
  }
  function confirmedCount(db, eduId) {
    var n = 0;
    db.applications.forEach(function (a) { if (a.eduId === eduId && (a.status === '미확인' || a.status === '납부' || a.status === '미납' || a.status === '납부확인')) n += 1; });
    return n;
  }
  function eventWithCounts(db, edu) {
    var e = clone(edu);
    var confirmed = confirmedCount(db, edu.id);
    var cap = Number(edu.capacity) || 0;
    e.confirmedCount = confirmed;
    e.waitCount = activeWaits(db, edu.id).length;
    e.remaining = Math.max(0, cap - confirmed);
    e.isFull = confirmed >= cap;
    return e;
  }
  function eduPrefix(eduId) { return String(eduId || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function nextAppNo(db, eduId) {
    var max = 0;
    db.applications.forEach(function (a) {
      if (a.eduId !== eduId) return;
      var m = /-(\d+)$/.exec(String(a.appNo));
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return eduPrefix(eduId) + '-' + pad3(max + 1);
  }
  function nextWaitNo(db, eduId) {
    var max = 0;
    db.waitlist.forEach(function (w) {
      if (w.eduId !== eduId) return;
      var m = /-W(\d+)$/.exec(String(w.waitNo));
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return eduPrefix(eduId) + '-W' + pad2(max + 1);
  }
  function nextCancelNo(db, eduId) {
    var max = 0;
    db.cancels.forEach(function (c) {
      if (c.eduId !== eduId) return;
      var m = /-C(\d+)$/.exec(String(c.cancelNo));
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return eduPrefix(eduId) + '-C' + pad3(max + 1);
  }
  function sortEdu(educations) {
    var order = { open: 0, upcoming: 1, closed: 2, ended: 3 };
    return educations.slice().sort(function (a, b) {
      var d = (order[a.status] === undefined ? 9 : order[a.status]) - (order[b.status] === undefined ? 9 : order[b.status]);
      if (d !== 0) return d;
      return String(a.startDate).localeCompare(String(b.startDate)) || String(a.createdAt).localeCompare(String(b.createdAt));
    });
  }
  function questionsOf(db, eduId) {
    return db.questions.filter(function (q) { return q.eduId === eduId; })
      .sort(function (a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0); });
  }
  function publicQuestion(q) {
    return { id: q.id, eduId: q.eduId, label: q.label, type: q.type, options: Array.isArray(q.options) ? q.options : [], required: !!q.required, order: Number(q.order) || 0 };
  }
  function publicState(db) {
    var list = sortEdu(db.educations).map(function (edu) { return eventWithCounts(db, edu); });
    return {
      settings: clone(db.settings),
      educations: list,
      questions: db.questions.map(publicQuestion)
    };
  }

  function authorize(db, token) {
    token = String(token || '').trim();
    if (!token) fail('로그인이 필요합니다. 다시 로그인해 주세요.', 'AUTH');
    var sess = (db.sessions || {})[token];
    if (!sess || sess.exp < Date.now()) fail('로그인이 만료되었습니다. 다시 로그인해 주세요.', 'AUTH');
    var acc = null;
    db.accounts.forEach(function (a) { if (a.id === sess.id) acc = a; });
    if (!acc || !acc.active) fail('사용할 수 없는 계정입니다. 다시 로그인해 주세요.', 'AUTH');
    return acc;
  }
  function requireAdmin(db, token) {
    var acc = authorize(db, token);
    if (acc.role !== '관리자') fail('관리자만 할 수 있는 기능입니다.', 'FORBIDDEN');
    return acc;
  }
  function pubAccount(a) { return { id: a.id, name: a.name, role: a.role, active: !!a.active, createdAt: a.createdAt, lastLogin: a.lastLogin || '' }; }
  function stripApp(a) { return clone(a); }

  // ---------------------------------------------------------------------------
  // 신청서 값 검증
  // ---------------------------------------------------------------------------

  function cleanHistRows(arr, fields, maxes) {
    if (!Array.isArray(arr)) return [];
    var out = [];
    arr.forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var o = {}, any = false;
      fields.forEach(function (f, i) {
        o[f] = cleanStr(r[f], maxes[i] || 60);
        if (o[f]) any = true;
      });
      if (any && out.length < 10) out.push(o);
    });
    return out;
  }

  function cleanExtra(questions, rawExtra) {
    var raw = (rawExtra && typeof rawExtra === 'object') ? rawExtra : {};
    var out = {};
    questions.forEach(function (q) {
      var v = raw[q.id];
      if (q.type === 'checkbox') {
        var on = isTrue(v);
        if (q.required && !on) fail('"' + q.label + '" 항목을 확인해 주세요.', 'VALID');
        out[q.id] = on ? '예' : '';
      } else if (q.type === 'select') {
        var s = cleanStr(v, 60);
        if (!s) { if (q.required) fail('"' + q.label + '" 항목을 골라 주세요.', 'VALID'); out[q.id] = ''; return; }
        if ((q.options || []).indexOf(s) === -1) fail('"' + q.label + '" 항목의 선택지를 다시 골라 주세요.', 'VALID');
        out[q.id] = s;
      } else if (q.type === 'textarea') {
        var t = cleanStr(v, 1000);
        if (q.required && !t) fail('"' + q.label + '" 항목을 입력해 주세요.', 'VALID');
        out[q.id] = t;
      } else {
        var x = cleanStr(v, 200);
        if (q.required && !x) fail('"' + q.label + '" 항목을 입력해 주세요.', 'VALID');
        out[q.id] = x;
      }
    });
    /* 수행이력서(1안) 확장 키 — Supabase bea_clean_extra 와 같은 규칙으로 정리해 보관 */
    out.secularName = cleanStr(raw.secularName, 30);
    out.dharmaRank = cleanStr(raw.dharmaRank, 30);
    var ango = cleanStr(raw.angoCount, 3);
    out.angoCount = /^\d{1,3}$/.test(ango) ? ango : '';
    out.address = cleanStr(raw.address, 200);
    out.eduOutside = cleanHistRows(raw.eduOutside, ['school', 'period', 'major'], [60, 40, 60]);
    out.eduInside = cleanHistRows(raw.eduInside, ['school', 'period', 'major'], [60, 40, 60]);
    out.meditationList = cleanHistRows(raw.meditationList, ['org', 'period'], [60, 40]);
    return out;
  }

  function validateApplicant(p) {
    var phone = normalizeMobile(p.phone);
    if (!isValidMobile(phone)) fail('휴대전화 번호를 확인해 주세요. (예: 010-1234-5678)', 'VALID');
    var dharmaName = cleanStr(p.dharmaName, 30);
    if (!dharmaName) fail('법명을 입력해 주세요.', 'VALID');
    var byRaw = String(p.birthYear === null || p.birthYear === undefined ? '' : p.birthYear).trim();
    if (!/^\d{1,3}$/.test(byRaw)) fail('세납은 숫자로 입력해 주세요.', 'VALID');
    var birthYear = parseInt(byRaw, 10);
    if (birthYear < 1 || birthYear > 120) fail('세납은 1에서 120 사이의 숫자로 입력해 주세요.', 'VALID');
    var oyRaw = String(p.ordYear === null || p.ordYear === undefined ? '' : p.ordYear).trim();
    if (!/^\d{1,3}$/.test(oyRaw)) fail('법납은 숫자로 입력해 주세요.', 'VALID');
    var ordYear = parseInt(oyRaw, 10);
    if (ordYear < 0 || ordYear > 120) fail('법납은 0에서 120 사이의 숫자로 입력해 주세요.', 'VALID');
    var temple = cleanStr(p.temple, 60);
    if (!temple) fail('소속을 입력해 주세요.', 'VALID');
    var jeonHistory = cleanStr(p.jeonHistory, 1000);
    var practiceHistory = cleanStr(p.practiceHistory, 1000);
    var reason = cleanStr(p.reason, 2000);
    if (!reason) fail('교육 신청이유를 입력해 주세요.', 'VALID');
    var question = cleanStr(p.question, 2000);
    return { phone: phone, dharmaName: dharmaName, birthYear: birthYear, ordYear: ordYear, temple: temple, jeonHistory: jeonHistory, practiceHistory: practiceHistory, reason: reason, question: question };
  }

  function validateDeposit(p) {
    var depositDate = cleanStr(p.depositDate, 10);
    if (!isValidDate(depositDate)) fail('참가비 입금일자를 입력해 주세요. (예: 2026-12-27)', 'VALID');
    var depositor = cleanStr(p.depositor, 30);
    if (!depositor) fail('입금자명을 입력해 주세요.', 'VALID');
    return { depositDate: depositDate, depositor: depositor };
  }

  function sanitizeEducation(db, raw, existing) {
    raw = raw || {};
    var ev = {};
    if (existing) {
      ev.id = existing.id;
    } else {
      ev.id = cleanStr(raw.id, 30).toLowerCase();
      if (!/^[a-z][a-z0-9-]{1,29}$/.test(ev.id)) fail('교육 ID는 영문 소문자로 시작하는 2~30자의 영문·숫자·붙임표(-)로 지어 주세요.', 'VALID');
      if (findEdu(db, ev.id)) fail('이미 쓰고 있는 교육 ID입니다. 다른 ID를 입력해 주세요.', 'VALID');
    }
    ev.title = cleanStr(raw.title, 80);
    if (!ev.title) fail('강의명을 입력해 주세요.', 'VALID');
    ev.series = cleanStr(raw.series, 80);
    ev.hanja = cleanStr(raw.hanja, 20);
    if (!isValidDate(raw.startDate)) fail('시작일을 입력해 주세요.', 'VALID');
    if (!isValidDate(raw.endDate)) fail('종료일을 입력해 주세요.', 'VALID');
    if (raw.endDate < raw.startDate) fail('종료일은 시작일과 같거나 그 뒤여야 합니다.', 'VALID');
    ev.startDate = raw.startDate; ev.endDate = raw.endDate;
    if (!isValidTimeStr(raw.startTime)) fail('시작 시각을 입력해 주세요. (예: 08:30)', 'VALID');
    if (!isValidTimeStr(raw.endTime)) fail('종료 시각을 입력해 주세요. (예: 16:00)', 'VALID');
    ev.startTime = raw.startTime; ev.endTime = raw.endTime;
    if ((ev.startDate + ' ' + ev.startTime) > (ev.endDate + ' ' + ev.endTime)) fail('종료 일시는 시작 일시보다 뒤여야 합니다.', 'VALID');
    ev.intro = cleanStr(raw.intro, 3000);
    ev.target = cleanStr(raw.target, 200);
    var cap = parseInt(raw.capacity, 10);
    if (!(cap >= 1 && cap <= 10000)) fail('정원은 1명에서 10,000명 사이의 숫자로 입력해 주세요.', 'VALID');
    ev.capacity = cap;
    var fee = parseInt(String(raw.fee === '' || raw.fee === null || raw.fee === undefined ? '0' : raw.fee).replace(/,/g, ''), 10);
    if (isNaN(fee) || fee < 0 || fee > 100000000) fail('참가비는 0원에서 100,000,000원 사이의 숫자로 입력해 주세요.', 'VALID');
    ev.fee = fee;
    ev.bankInfo = cleanStr(raw.bankInfo, 120);
    ev.location = cleanStr(raw.location, 200);
    ev.contact = cleanStr(raw.contact, 200);
    var poster = String(raw.poster || '').trim();
    if (poster && !safeUrl(poster)) fail('포스터 주소는 http(s) 주소나 이미지 파일이어야 합니다.', 'VALID');
    ev.poster = poster;
    if (['open', 'upcoming', 'closed', 'ended'].indexOf(raw.status) === -1) fail('교육 상태를 골라 주세요.', 'VALID');
    ev.status = raw.status;

    var prog = [];
    (Array.isArray(raw.program) ? raw.program : []).slice(0, 14).forEach(function (d) {
      if (!d) return;
      var items = [];
      (Array.isArray(d.items) ? d.items : []).slice(0, 24).forEach(function (it) {
        var s = cleanStr(it, 120);
        if (s) items.push(s);
      });
      var date = cleanStr(d.date, 40);
      if (!date && !items.length) return;
      prog.push({ date: date, items: items });
    });
    ev.program = prog;

    var t = raw.teacher || {};
    ev.teacher = {
      name: cleanStr(t.name, 40), role: cleanStr(t.role, 60),
      bio: cleanStr(t.bio, 1500), books: cleanStr(t.books, 200)
    };
    return ev;
  }

  function hasTokenAuth(record, p) {
    var token = String(p.cancelToken || '').trim();
    if (token && token === record.cancelToken) return true;
    var name = cleanStr(p.dharmaName, 30);
    var digits = onlyDigits(p.phone);
    if (name && digits.length >= 10 && record.dharmaName === name && onlyDigits(record.phone) === digits) return true;
    return false;
  }

  // ---------------------------------------------------------------------------
  // 요청 처리
  // ---------------------------------------------------------------------------

  var handlers = {

    // ===== 공개 (신청 페이지) =====

    getPublicState: function (db) {
      return { state: publicState(db) };
    },

    submitApplication: function (db, p) {
      var edu = findEdu(db, p.eduId);
      if (!edu) fail('교육을 찾을 수 없습니다.', 'NOT_FOUND');
      if (edu.status === 'closed') fail('지금은 신청을 받지 않습니다. (마감)', 'CLOSED');
      if (edu.status === 'upcoming') fail('아직 접수 기간이 아닙니다. (예정)', 'CLOSED');
      if (edu.status === 'ended') fail('종료된 교육입니다.', 'CLOSED');

      var idemKey = cleanStr(p.idempotencyKey, 80);
      if (idemKey && db.idem[idemKey]) return clone(db.idem[idemKey].result);

      var who = validateApplicant(p);
      var qs = questionsOf(db, edu.id);
      var extra = cleanExtra(qs, p.extra);
      var now = nowStamp();
      var token = newToken();
      var confirmed = confirmedCount(db, edu.id);

      var result;
      if (confirmed >= (Number(edu.capacity) || 0)) {
        // 정원 마감 → 대기자 자동 등록
        var waitNo = nextWaitNo(db, edu.id);
        var order = activeWaits(db, edu.id).length + 1;
        var w = {
          waitNo: waitNo, eduId: edu.id, eduTitle: edu.title, phone: who.phone,
          dharmaName: who.dharmaName, birthYear: who.birthYear, ordYear: who.ordYear, temple: who.temple,
          jeonHistory: who.jeonHistory, practiceHistory: who.practiceHistory, reason: who.reason, question: who.question,
          extra: extra, status: '대기', cancelToken: token, memo: '', contactedAt: '', promotedAppNo: '', cancelReason: '',
          createdAt: now, updatedAt: now
        };
        db.waitlist.push(w);
        result = { mode: 'waitlist', waitNo: waitNo, waitOrder: order, cancelToken: token, eduId: edu.id, eduTitle: edu.title, dharmaName: who.dharmaName, createdAt: now };
      } else {
        var dep = validateDeposit(p);
        var appNo = nextAppNo(db, edu.id);
        var app = {
          appNo: appNo, eduId: edu.id, eduTitle: edu.title, phone: who.phone,
          dharmaName: who.dharmaName, birthYear: who.birthYear, ordYear: who.ordYear, temple: who.temple,
          jeonHistory: who.jeonHistory, practiceHistory: who.practiceHistory, reason: who.reason, question: who.question,
          extra: extra, depositDate: dep.depositDate, depositor: dep.depositor, fee: Number(edu.fee) || 0,
          status: '미확인', cancelToken: token, memo: '', createdAt: now, updatedAt: now,
          checkedBy: '', checkedAt: '', cancelledAt: '', refundedAt: ''
        };
        db.applications.push(app);
        result = { mode: 'application', appNo: appNo, cancelToken: token, eduId: edu.id, eduTitle: edu.title, dharmaName: who.dharmaName, fee: app.fee, depositDate: dep.depositDate, depositor: dep.depositor, status: '미확인', createdAt: now };
      }
      if (idemKey) db.idem[idemKey] = { at: Date.now(), result: clone(result) };
      return result;
    },

    lookupApplication: function (db, p) {
      var name = cleanStr(p.dharmaName, 30);
      var digits = onlyDigits(p.phone);
      if (!name) fail('법명을 입력해 주세요.', 'VALID');
      if (digits.length < 10) fail('휴대전화 번호를 입력해 주세요.', 'VALID');
      var eduId = cleanStr(p.eduId, 40);
      var applications = db.applications.filter(function (a) {
        return a.eduId === eduId && a.dharmaName === name && onlyDigits(a.phone) === digits;
      }).map(function (a) {
        return { appNo: a.appNo, status: a.status, fee: a.fee, depositDate: a.depositDate, depositor: a.depositor, createdAt: a.createdAt, cancelledAt: a.cancelledAt, refundedAt: a.refundedAt };
      });
      var waitlists = db.waitlist.filter(function (w) {
        return w.eduId === eduId && w.dharmaName === name && onlyDigits(w.phone) === digits;
      }).map(function (w) {
        return { waitNo: w.waitNo, status: w.status, waitOrder: waitOrderOf(db, w), promotedAppNo: w.promotedAppNo || '', createdAt: w.createdAt };
      });
      return { applications: applications, waitlists: waitlists };
    },

    /* 이 기기에 저장된 접수번호 + cancelToken으로 현재 상태를 새로 읽는다 */
    getMyRecords: function (db, p) {
      var list = Array.isArray(p.records) ? p.records.slice(0, 30) : [];
      var out = [];
      list.forEach(function (r) {
        if (!r) return;
        var token = String(r.cancelToken || '');
        if (r.kind === 'waitlist') {
          var w = findWait(db, r.eduId, r.no);
          if (!w || !token || w.cancelToken !== token) return;
          out.push({ eduId: w.eduId, kind: 'waitlist', no: w.waitNo, status: w.status, waitOrder: waitOrderOf(db, w), promotedAppNo: w.promotedAppNo || '', createdAt: w.createdAt });
        } else {
          var a = findApp(db, r.eduId, r.no);
          if (!a || !token || a.cancelToken !== token) return;
          out.push({ eduId: a.eduId, kind: 'application', no: a.appNo, status: a.status, fee: a.fee, depositDate: a.depositDate, depositor: a.depositor, createdAt: a.createdAt, cancelledAt: a.cancelledAt || '', refundedAt: a.refundedAt || '' });
        }
      });
      return { records: out };
    },

    requestCancel: function (db, p) {
      var app = findApp(db, p.eduId, p.appNo);
      if (!app) fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      if (!hasTokenAuth(app, p)) fail('본인 확인에 실패했습니다. 법명과 휴대전화 번호를 확인해 주세요.', 'AUTH');
      var edu = findEdu(db, app.eduId);
      var existing = db.cancels.filter(function (c) { return c.eduId === app.eduId && c.appNo === app.appNo; })[0] || null;
      if (app.status === '환불완료') fail('이미 환불이 완료된 신청입니다.', 'VALID');
      if (app.status === '취소요청' && existing) return { application: stripApp(app), cancel: clone(existing), already: true };
      if (app.status !== '미확인' && app.status !== '납부' && app.status !== '미납' && app.status !== '납부확인') fail('취소할 수 없는 상태입니다.', 'VALID');

      var now = nowStamp();
      var prev = app.status;
      var c = {
        cancelNo: nextCancelNo(db, app.eduId), appNo: app.appNo, eduId: app.eduId, eduTitle: app.eduTitle,
        dharmaName: app.dharmaName, phone: app.phone, depositDate: app.depositDate, depositor: app.depositor,
        prevStatus: prev, reason: cleanStr(p.reason, 500),
        refundBank: cleanStr(p.refundBank, 40), refundAccount: cleanStr(p.refundAccount, 60), refundHolder: cleanStr(p.refundHolder, 40),
        status: '환불대기', requestedAt: now, refundedAt: '', refundedBy: ''
      };
      db.cancels.push(c);
      app.status = '취소요청';
      app.cancelledAt = now;
      app.updatedAt = now;
      void edu;
      return { application: stripApp(app), cancel: clone(c) };
    },

    cancelWaitlist: function (db, p) {
      var w = findWait(db, p.eduId, p.waitNo);
      if (!w) fail('대기 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      if (!hasTokenAuth(w, p)) fail('본인 확인에 실패했습니다. 법명과 휴대전화 번호를 확인해 주세요.', 'AUTH');
      if (w.status === '승격') fail('이미 참가자로 확정되었습니다. 신청 취소로 진행해 주세요.', 'VALID');
      if (w.status === '취소') return { waitlist: clone(w), already: true };
      w.status = '취소';
      w.cancelReason = cleanStr(p.reason, 500);
      w.updatedAt = nowStamp();
      return { waitlist: clone(w) };
    },

    // ===== 로그인 =====

    login: function (db, p) {
      var id = cleanStr(p.id, 30);
      var pw = String(p.password || '');
      var acc = null;
      db.accounts.forEach(function (a) { if (a.id === id) acc = a; });
      if (!acc || !acc.active || String(acc.hash) !== hashPw(acc.salt, pw)) fail('아이디 또는 비밀번호가 맞지 않습니다.', 'LOGIN');
      var token = newToken() + newToken();
      db.sessions = db.sessions || {};
      db.sessions[token] = { id: acc.id, exp: Date.now() + SESSION_MS };
      acc.lastLogin = nowStamp();
      return { token: token, user: { id: acc.id, name: acc.name, role: acc.role } };
    },

    logout: function (db, p) {
      var token = String(p.token || '').trim();
      if (token && db.sessions) delete db.sessions[token];
      return {};
    },

    changePassword: function (db, p) {
      var acc = authorize(db, p.token);
      if (String(acc.hash) !== hashPw(acc.salt, String(p.currentPassword || ''))) fail('현재 비밀번호가 맞지 않습니다.', 'VALID');
      var pw = String(p.newPassword || '');
      if (pw.length < 6) fail('새 비밀번호는 6자 이상으로 정해 주세요.', 'VALID');
      acc.salt = uid('s');
      acc.hash = hashPw(acc.salt, pw);
      return {};
    },

    // ===== 관리자·직원 =====

    getAdminData: function (db, p) {
      var acc = authorize(db, p.token);
      var list = sortEdu(db.educations).map(function (edu) { return eventWithCounts(db, edu); });
      var out = { user: { id: acc.id, name: acc.name, role: acc.role }, settings: clone(db.settings), educations: list, sheetUrl: '', mode: 'demo' };
      if (acc.role === '관리자') {
        var order = { '관리자': 0, '직원': 1 };
        out.accounts = db.accounts.map(pubAccount).sort(function (a, b) {
          return ((order[a.role] === undefined ? 9 : order[a.role]) - (order[b.role] === undefined ? 9 : order[b.role])) || String(a.id).localeCompare(String(b.id), 'ko');
        });
      }
      return out;
    },

    getEduData: function (db, p) {
      authorize(db, p.token);
      var edu = findEdu(db, p.eduId);
      if (!edu) fail('교육을 찾을 수 없습니다.', 'NOT_FOUND');
      var apps = db.applications.filter(function (a) { return a.eduId === edu.id; }).map(stripApp)
        .sort(function (a, b) { return String(a.appNo).localeCompare(String(b.appNo)); });
      var waits = db.waitlist.filter(function (w) { return w.eduId === edu.id; }).map(function (w) {
        var o = clone(w); o.waitOrder = waitOrderOf(db, w); return o;
      }).sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.waitNo).localeCompare(String(b.waitNo)); });
      var cancels = db.cancels.filter(function (c) { return c.eduId === edu.id; }).map(clone)
        .sort(function (a, b) { return String(b.requestedAt).localeCompare(String(a.requestedAt)); });
      var qs = questionsOf(db, edu.id).map(publicQuestion);
      return { education: eventWithCounts(db, edu), applications: apps, waitlist: waits, cancels: cancels, questions: qs };
    },

    togglePayment: function (db, p) {
      var acc = authorize(db, p.token);
      var app = findApp(db, p.eduId, p.appNo);
      if (!app) fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      if (app.status !== '미확인' && app.status !== '납부' && app.status !== '미납' && app.status !== '납부확인') fail('취소·환불된 신청은 입금 상태를 바꿀 수 없습니다.', 'VALID');
      var st = p && p.status ? String(p.status) : '';
      if (st === '납부확인') st = '납부';
      if (st !== '미확인' && st !== '납부' && st !== '미납') {
        if (p && p.paid !== undefined) st = (p.paid === true || String(p.paid) === 'true') ? '납부' : '미확인';
        else fail('입금 상태를 골라 주세요.', 'VALID');
      }
      var now = nowStamp();
      app.status = st;
      if (st === '납부') { app.checkedBy = acc.name; app.checkedAt = now; } else { app.checkedBy = ''; app.checkedAt = ''; }
      app.updatedAt = now;
      return { application: stripApp(app) };
    },

    saveMemo: function (db, p) {
      authorize(db, p.token);
      var app = findApp(db, p.eduId, p.appNo);
      if (!app) fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      app.memo = cleanStr(p.memo, 1000);
      app.updatedAt = nowStamp();
      return { application: stripApp(app) };
    },

    adminCancel: function (db, p) {
      authorize(db, p.token);
      var app = findApp(db, p.eduId, p.appNo);
      if (!app) fail('신청 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      if (app.status === '환불완료') fail('이미 환불이 완료된 신청입니다.', 'VALID');
      var existing = db.cancels.filter(function (c) { return c.eduId === app.eduId && c.appNo === app.appNo; })[0] || null;
      if (app.status === '취소요청' && existing) return { application: stripApp(app), cancel: clone(existing), already: true };
      var now = nowStamp();
      var c = {
        cancelNo: nextCancelNo(db, app.eduId), appNo: app.appNo, eduId: app.eduId, eduTitle: app.eduTitle,
        dharmaName: app.dharmaName, phone: app.phone, depositDate: app.depositDate, depositor: app.depositor,
        prevStatus: app.status, reason: cleanStr(p.reason || '관리자 수동 취소', 500),
        refundBank: cleanStr(p.refundBank, 40), refundAccount: cleanStr(p.refundAccount, 60), refundHolder: cleanStr(p.refundHolder, 40),
        status: '환불대기', requestedAt: now, refundedAt: '', refundedBy: ''
      };
      db.cancels.push(c);
      app.status = '취소요청';
      app.cancelledAt = now;
      app.updatedAt = now;
      return { application: stripApp(app), cancel: clone(c) };
    },

    confirmRefund: function (db, p) {
      var acc = authorize(db, p.token);
      var c = findCancel(db, p.eduId, p.cancelNo);
      if (!c) fail('취소·환불 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      if (c.status !== '환불대기') fail('이미 환불 완료 처리된 건입니다.', 'VALID');
      var now = nowStamp();
      c.status = '환불완료'; c.refundedAt = now; c.refundedBy = acc.name;
      var app = findApp(db, c.eduId, c.appNo);
      if (app) { app.status = '환불완료'; app.refundedAt = now; app.updatedAt = now; }
      return { cancel: clone(c), application: app ? stripApp(app) : null };
    },

    promoteWaitlist: function (db, p) {
      authorize(db, p.token);
      var w = findWait(db, p.eduId, p.waitNo);
      if (!w) fail('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      if (!isActiveWait(w)) fail('대기 중인 신청만 참가자로 올릴 수 있습니다.', 'VALID');
      var edu = findEdu(db, w.eduId);
      if (!edu) fail('교육을 찾을 수 없습니다.', 'NOT_FOUND');
      if (confirmedCount(db, edu.id) >= (Number(edu.capacity) || 0)) fail('정원이 가득 차 있어 참가자로 올릴 수 없습니다. 기존 신청을 취소 처리하거나 정원을 늘린 뒤 다시 시도해 주세요.', 'FULL');
      var now = nowStamp();
      var appNo = nextAppNo(db, edu.id);
      var app = {
        appNo: appNo, eduId: edu.id, eduTitle: edu.title, phone: w.phone,
        dharmaName: w.dharmaName, birthYear: w.birthYear, ordYear: w.ordYear, temple: w.temple,
        jeonHistory: w.jeonHistory, practiceHistory: w.practiceHistory, reason: w.reason, question: w.question,
        extra: clone(w.extra || {}), depositDate: '', depositor: '', fee: Number(edu.fee) || 0,
        status: '미확인', cancelToken: w.cancelToken, memo: '대기자 승격 (' + w.waitNo + ')',
        createdAt: now, updatedAt: now, checkedBy: '', checkedAt: '', cancelledAt: '', refundedAt: ''
      };
      db.applications.push(app);
      w.status = '승격'; w.promotedAppNo = appNo; w.updatedAt = now;
      return { application: stripApp(app), waitlist: clone(w) };
    },

    setWaitStatus: function (db, p) {
      var acc = authorize(db, p.token);
      var w = findWait(db, p.eduId, p.waitNo);
      if (!w) fail('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      if (!isActiveWait(w)) fail('대기 중인 신청만 바꿀 수 있습니다.', 'VALID');
      w.status = p.contacted ? '연락완료' : '대기';
      w.contactedAt = p.contacted ? nowStamp() : '';
      if (p.memo !== undefined) w.memo = cleanStr(p.memo, 500);
      w.updatedAt = nowStamp();
      void acc;
      return { waitlist: clone(w) };
    },

    removeWait: function (db, p) {
      authorize(db, p.token);
      var w = findWait(db, p.eduId, p.waitNo);
      if (!w) fail('대기자 내역을 찾을 수 없습니다.', 'NOT_FOUND');
      w.status = '취소';
      w.cancelReason = cleanStr(p.reason || '관리자 취소', 500);
      w.updatedAt = nowStamp();
      return { waitlist: clone(w) };
    },

    saveEducation: function (db, p) {
      requireAdmin(db, p.token);
      var existing = p.eduId ? findEdu(db, p.eduId) : null;
      if (p.eduId && !existing) fail('교육을 찾을 수 없습니다.', 'NOT_FOUND');
      var edu = sanitizeEducation(db, p.education || {}, existing);
      var now = nowStamp();
      if (existing) {
        edu.createdAt = existing.createdAt || now;
        edu.updatedAt = now;
        for (var i = 0; i < db.educations.length; i++) if (db.educations[i].id === existing.id) db.educations[i] = edu;
      } else {
        edu.createdAt = now; edu.updatedAt = now;
        db.educations.push(edu);
      }
      return { education: eventWithCounts(db, edu) };
    },

    saveQuestions: function (db, p) {
      requireAdmin(db, p.token);
      var edu = findEdu(db, p.eduId);
      if (!edu) fail('교육을 찾을 수 없습니다.', 'NOT_FOUND');
      var rawList = Array.isArray(p.questions) ? p.questions : [];
      if (rawList.length > 30) fail('추가 문항은 30개까지 만들 수 있습니다.', 'VALID');
      var mine = db.questions.filter(function (q) { return q.eduId === edu.id; });
      var usedIds = {};
      var next = [];
      rawList.forEach(function (q, i) {
        if (!q) return;
        var label = cleanStr(q.label, 120);
        if (!label) fail('추가 문항 ' + (i + 1) + '의 질문 내용을 입력해 주세요.', 'VALID');
        var type = ['text', 'textarea', 'select', 'checkbox'].indexOf(q.type) !== -1 ? q.type : 'text';
        var options = [];
        if (type === 'select') {
          var rawOpts = Array.isArray(q.options) ? q.options : String(q.options || '').split(',');
          rawOpts.forEach(function (o) {
            var s = cleanStr(o, 50);
            if (s && options.indexOf(s) === -1) options.push(s);
          });
          if (!options.length) fail('"' + label + '" 선택형 문항에는 선택지를 1개 이상 넣어 주세요.', 'VALID');
        }
        var id = cleanStr(q.id, 40);
        var keep = false;
        if (id) mine.forEach(function (m) { if (m.id === id) keep = true; });
        if (!keep || usedIds[id]) id = uid('q');
        usedIds[id] = true;
        next.push({ id: id, eduId: edu.id, label: label, type: type, options: options, required: !!q.required, order: next.length + 1 });
      });
      db.questions = db.questions.filter(function (q) { return q.eduId !== edu.id; }).concat(next);
      return { questions: next.map(publicQuestion) };
    },

    uploadPoster: function (db, p) {
      requireAdmin(db, p.token);
      var du = String(p.dataUrl || '');
      var m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(du);
      if (!m) fail('이미지 파일만 올릴 수 있습니다. (PNG · JPG · WEBP)', 'VALID');
      var bytes = Math.floor(m[2].replace(/\s/g, '').length * 3 / 4);
      if (bytes > 5 * 1024 * 1024) fail('이미지가 너무 큽니다. 5MB 이하로 줄여 주세요.', 'VALID');
      // 체험 모드에서는 브라우저에 이미지를 그대로 보관합니다 (45,000자 이하)
      if (du.length > 45000) fail('체험 모드에서는 작은 이미지만 보관할 수 있습니다. 실제 배포(구글 시트 연동)에서는 구글 드라이브에 저장됩니다.', 'VALID');
      return { url: du, mode: 'demo', fileName: cleanStr(p.fileName || 'poster', 60) };
    },

    saveSettings: function (db, p) {
      requireAdmin(db, p.token);
      var s = p.settings || {};
      var orgName = cleanStr(s.orgName, 40);
      if (!orgName) fail('사찰·기관명을 입력해 주세요.', 'VALID');
      db.settings = {
        orgName: orgName,
        defaultContact: cleanStr(s.defaultContact, 60),
        appIntro: cleanStr(s.appIntro, 400)
      };
      return { settings: clone(db.settings) };
    },

    listAccounts: function (db, p) {
      requireAdmin(db, p.token);
      var order = { '관리자': 0, '직원': 1 };
      var list = db.accounts.map(pubAccount).sort(function (a, b) {
        return ((order[a.role] === undefined ? 9 : order[a.role]) - (order[b.role] === undefined ? 9 : order[b.role])) || String(a.id).localeCompare(String(b.id), 'ko');
      });
      return { accounts: list };
    },

    createAccount: function (db, p) {
      requireAdmin(db, p.token);
      var id = cleanStr(p.id, 20);
      if (!/^[A-Za-z0-9가-힣_-]{2,20}$/.test(id)) fail('아이디는 2~20자의 영문·숫자·한글·밑줄·붙임표로 지어 주세요.', 'VALID');
      if (db.accounts.some(function (a) { return a.id === id; })) fail('이미 있는 아이디입니다.', 'VALID');
      var name = cleanStr(p.name, 30);
      if (!name) fail('이름을 입력해 주세요.', 'VALID');
      var role = p.role === '관리자' ? '관리자' : '직원';
      var pw = String(p.password || '');
      if (pw.length < 6) fail('비밀번호는 6자 이상으로 정해 주세요.', 'VALID');
      var acc = makeAccount(id, name, role, pw, nowStamp());
      db.accounts.push(acc);
      return { account: pubAccount(acc) };
    },

    updateAccount: function (db, p) {
      requireAdmin(db, p.token);
      var acc = null;
      db.accounts.forEach(function (a) { if (a.id === cleanStr(p.id, 20)) acc = a; });
      if (!acc) fail('계정을 찾을 수 없습니다.', 'NOT_FOUND');
      var name = cleanStr(p.name, 30);
      if (!name) fail('이름을 입력해 주세요.', 'VALID');
      var role = p.role === '관리자' ? '관리자' : '직원';
      var activeAdmins = db.accounts.filter(function (a) { return a.role === '관리자' && a.active; });
      if (acc.role === '관리자' && acc.active && role !== '관리자' && activeAdmins.length <= 1) fail('마지막 관리자 계정은 역할을 바꿀 수 없습니다.', 'VALID');
      acc.name = name; acc.role = role;
      return { account: pubAccount(acc) };
    },

    resetPassword: function (db, p) {
      requireAdmin(db, p.token);
      var acc = null;
      db.accounts.forEach(function (a) { if (a.id === cleanStr(p.id, 20)) acc = a; });
      if (!acc) fail('계정을 찾을 수 없습니다.', 'NOT_FOUND');
      var pw = String(p.newPassword || '');
      if (pw.length < 6) fail('비밀번호는 6자 이상으로 정해 주세요.', 'VALID');
      acc.salt = uid('s');
      acc.hash = hashPw(acc.salt, pw);
      return { account: pubAccount(acc) };
    },

    toggleAccount: function (db, p) {
      var me = requireAdmin(db, p.token);
      var acc = null;
      db.accounts.forEach(function (a) { if (a.id === cleanStr(p.id, 20)) acc = a; });
      if (!acc) fail('계정을 찾을 수 없습니다.', 'NOT_FOUND');
      var active = !!p.active;
      if (acc.id === me.id && !active) fail('본인 계정은 사용 중지할 수 없습니다.', 'VALID');
      var activeAdmins = db.accounts.filter(function (a) { return a.role === '관리자' && a.active; });
      if (acc.role === '관리자' && acc.active && !active && activeAdmins.length <= 1) fail('마지막 관리자 계정은 사용 중지할 수 없습니다.', 'VALID');
      acc.active = active;
      return { account: pubAccount(acc) };
    }
  };

  function api(action, payload) {
    try {
      var fn = handlers[action];
      if (!fn) return { ok: false, code: 'ACTION', message: '알 수 없는 요청입니다. (' + action + ')' };
      var db = load();
      var res = fn(db, payload || {});
      persist(db);
      var out = { ok: true };
      if (res && typeof res === 'object') Object.keys(res).forEach(function (k) { out[k] = res[k]; });
      return out;
    } catch (e) {
      return { ok: false, code: (e && e.code) || 'ERR', message: (e && e.message) || '처리하지 못했습니다.' };
    }
  }

  window.BEA_DEMO = { api: api, reset: reset, STORE_KEY: STORE_KEY };
})();
