import { DEFAULT_DB_URL } from './config.js';
import { createBackend } from './backend.js';

/* =========================================================
   기본 설정
   ========================================================= */
const ROOT = 'timeattack';
const COLORS = ['#ff5a5f', '#ff9f1c', '#2ec4b6', '#3a86ff', '#8338ec', '#06a77d', '#ef476f', '#118ab2', '#f15bb5', '#7cb518'];

const DEFAULT_CONFIG = () => {
  const depts = [
    { id: 'sports', name: '스포츠비즈니스과', color: '#ff5a5f' },
    { id: 'child', name: '아동가족과', color: '#ff9f1c' },
    { id: 'psy', name: '심리학과', color: '#2ec4b6' },
    { id: 'robot', name: '로봇공학과', color: '#3a86ff' },
    { id: 'cyber', name: '사이버보안과', color: '#8338ec' },
    { id: 'edu', name: '교육학과', color: '#06a77d' },
  ];
  const seats = { sports: 4, child: 5, psy: 4, robot: 5, cyber: 5, edu: 4 };
  return {
    title: '진로 체험 티켓팅',
    periods: [{ id: 'p3', name: '3교시' }, { id: 'p4', name: '4교시' }],
    depts,
    cap: { p3: { ...seats }, p4: { ...seats } },
    roster: Array.from({ length: 28 }, (_, i) => `${i + 1}번`).filter((n) => n !== '5번'),
    noRepeat: true,
    countdown: 5,
  };
};

/* =========================================================
   작은 도구들
   ========================================================= */
const $app = document.getElementById('app');
const $modal = document.getElementById('modal-root');
const $toast = document.getElementById('toast-root');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sidOf = (name) => String(name).trim().replace(/[.#$[\]/]/g, '_').slice(0, 60) || '_';
const uid = (p = '') => p + Math.random().toString(36).slice(2, 8);
const toArr = (v) => (Array.isArray(v) ? v.filter((x) => x != null) : v && typeof v === 'object' ? Object.values(v) : []);
const hashPin = (room, pin) => {
  let h = 2166136261;
  for (const ch of `${room}:${pin}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
};
const deviceId = () => {
  let d = localStorage.getItem('ta-device');
  if (!d) { d = uid('dev') + uid(); localStorage.setItem('ta-device', d); }
  return d;
};
const roomCode = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => a[Math.floor(Math.random() * a.length)]).join('');
};
const fmtSec = (ms) => `${(Math.max(0, ms) / 1000).toFixed(2)}초`;

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = msg;
  $toast.appendChild(el);
  setTimeout(() => el.classList.add('out'), 2600);
  setTimeout(() => el.remove(), 3100);
}

function confetti() {
  const wrap = document.createElement('div');
  wrap.className = 'confetti';
  for (let i = 0; i < 40; i++) {
    const s = document.createElement('i');
    s.style.left = `${Math.random() * 100}%`;
    s.style.background = COLORS[i % COLORS.length];
    s.style.animationDelay = `${Math.random() * 0.3}s`;
    s.style.setProperty('--dx', `${(Math.random() - 0.5) * 200}px`);
    s.style.setProperty('--r', `${Math.random() * 720}deg`);
    wrap.appendChild(s);
  }
  document.body.appendChild(wrap);
  setTimeout(() => wrap.remove(), 2200);
}

function openModal(html, onClick) {
  $modal.innerHTML = `<div class="modal-back"><div class="modal">${html}</div></div>`;
  const back = $modal.firstElementChild;
  back.addEventListener('click', (e) => {
    if (e.target === back || e.target.closest('[data-close]')) return closeModal();
    onClick?.(e);
  });
  return back.querySelector('.modal');
}
const closeModal = () => { $modal.innerHTML = ''; };

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('복사했어요'); }
  catch { prompt('아래 내용을 복사하세요', text); }
}

function download(name, text, type = 'text/csv') {
  const blob = new Blob(['\ufeff' + text], { type: `${type};charset=utf-8` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function qrSvg(text) {
  if (!window.qrcode) return '';
  const q = window.qrcode(0, 'M');
  q.addData(unescape(encodeURIComponent(text)));
  q.make();
  return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

/* =========================================================
   데이터베이스 연결
   ========================================================= */
const params = new URLSearchParams(location.search);
if (params.has('db')) localStorage.setItem('ta-db', params.get('db'));
const dbUrl = params.get('db') || localStorage.getItem('ta-db') || DEFAULT_DB_URL;
let be = null;
let connected = true;

const linkFor = (view, code) => {
  const q = dbUrl && dbUrl !== DEFAULT_DB_URL ? `?db=${encodeURIComponent(dbUrl)}` : '';
  return `${location.origin}${location.pathname}${q}#/${view}/${code}`;
};
const roomPath = (code) => `${ROOT}/${code}`;

/* =========================================================
   방 데이터 해석
   ========================================================= */
function norm(raw) {
  const r = raw || {};
  const c = r.config || {};
  const depts = toArr(c.depts).map((d, i) => ({ ...d, color: d.color || COLORS[i % COLORS.length] }));
  return {
    exists: !!r.config,
    config: {
      ...c,
      title: c.title || '티켓팅',
      periods: toArr(c.periods),
      depts,
      roster: toArr(c.roster),
      cap: c.cap || {},
      noRepeat: c.noRepeat !== false,
      countdown: Number(c.countdown ?? 5),
    },
    state: r.state || { status: 'ready' },
    students: r.students || {},
    seats: r.seats || {},
  };
}
const capOf = (R, p, d) => Number(R.config.cap?.[p]?.[d] ?? 0);
const seatList = (R, p, d) => Object.entries(R.seats?.[p]?.[d] || {})
  .map(([sid, v]) => ({ sid, ...v }))
  .sort((a, b) => (a.at || 0) - (b.at || 0));
const seatOf = (R, sid, p) => R.config.depts.find((d) => R.seats?.[p]?.[d.id]?.[sid])?.id || null;
const deptById = (R, id) => R.config.depts.find((d) => d.id === id);
// 명단(학생 목록): 명단에 있는 이름 + 명단에 없지만 들어온 이름
function people(R) {
  const list = R.config.roster.map((name) => ({ name, sid: sidOf(name) }));
  const known = new Set(list.map((x) => x.sid));
  for (const [sid, s] of Object.entries(R.students)) if (!known.has(sid)) list.push({ name: s.name || sid, sid, extra: true });
  return list;
}
function phase(R) {
  const s = R.state;
  if (s.status === 'open') return be.now() < (s.openAt || 0) ? 'count' : 'live';
  return s.status === 'closed' ? 'closed' : 'ready';
}
const STATUS_LABEL = { ready: '시작 전', count: '카운트다운', live: '진행 중', closed: '마감' };

/* 방 구독 + 카운트다운용 타이머 */
function watchRoom(code, onData) {
  let R = null;
  let last = '';
  const off = be.on(roomPath(code), (v) => { R = norm(v); last = phase(R); onData(R, true); },
    () => toast('데이터베이스를 읽을 수 없어요. 주소와 규칙을 확인해 주세요.', 'bad'));
  const t = setInterval(() => {
    if (!R) return;
    const ph = phase(R);
    if (ph !== last) { last = ph; onData(R, true); }
    else if (ph === 'count' || ph === 'live') onData(R, false);
  }, 150);
  return () => { off(); clearInterval(t); };
}

/* 카운트다운 화면 */
function countdownHTML(R) {
  const left = Math.ceil(((R.state.openAt || 0) - be.now()) / 1000);
  return `<div class="countdown"><div class="cd-label">곧 시작합니다</div><div class="cd-num" data-cd>${Math.max(left, 1)}</div><div class="cd-sub">손가락 준비! 🖐️</div></div>`;
}
function updateCountdown(R) {
  const el = document.querySelector('[data-cd]');
  if (!el) return;
  const left = String(Math.max(Math.ceil(((R.state.openAt || 0) - be.now()) / 1000), 1));
  if (el.textContent !== left) {
    el.textContent = left;
    el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
  }
}

/* 좌석판 (선생님/현황판 공용) */
function boardHTML(R, { mode, seen }) {
  const { periods, depts } = R.config;
  const openAt = R.state.openAt || 0;
  return `<div class="board ${mode}">${periods.map((p) => {
    const total = depts.reduce((n, d) => n + capOf(R, p.id, d.id), 0);
    const filled = depts.reduce((n, d) => n + seatList(R, p.id, d.id).length, 0);
    return `<section class="period">
      <header class="period-head"><h2>${esc(p.name)}</h2><span class="meter"><b>${filled}</b> / ${total}</span></header>
      <div class="dept-grid">${depts.map((d) => {
        const cap = capOf(R, p.id, d.id);
        const list = seatList(R, p.id, d.id);
        const full = list.length >= cap;
        const slots = [];
        for (let i = 0; i < Math.max(cap, list.length); i++) {
          const s = list[i];
          if (s) {
            const key = `${p.id}/${d.id}/${s.sid}`;
            const isNew = seen && !seen.has(key);
            seen?.add(key);
            const t = s.at && openAt ? ` title="${esc(fmtSec(s.at - openAt))}"` : '';
            slots.push(`<li class="seat filled ${isNew ? 'pop' : ''} ${i >= cap ? 'over' : ''}"${t}
              ${mode === 'teacher' ? `data-act="seat" data-p="${p.id}" data-d="${d.id}" data-sid="${esc(s.sid)}"` : ''}>
              <span class="no">${i + 1}</span><span class="nm">${esc(s.name)}</span></li>`);
          } else {
            slots.push(`<li class="seat empty"><span class="no">${i + 1}</span><span class="nm">빈자리</span></li>`);
          }
        }
        return `<article class="dept ${full ? 'full' : ''}" style="--c:${d.color}">
          <header><span class="dn">${esc(d.name)}</span><span class="cnt">${list.length}/${cap}${full ? ' 마감' : ''}</span></header>
          <div class="bar"><i style="width:${cap ? Math.min(100, (list.length / cap) * 100) : 0}%"></i></div>
          <ol class="seats">${slots.join('')}</ol>
        </article>`;
      }).join('')}</div>
    </section>`;
  }).join('')}</div>`;
}

/* =========================================================
   첫 화면
   ========================================================= */
function viewHome() {
  const dbLabel = !dbUrl ? '<span class="warn">연결 안 됨</span>'
    : dbUrl === 'local' ? '<b>체험 모드</b> (이 브라우저 안에서만 공유)'
      : `<b>Firebase</b> <code>${esc(dbUrl.replace(/^https?:\/\//, ''))}</code>`;
  $app.innerHTML = `
  <main class="home">
    <div class="hero">
      <div class="ticket-icon">🎟️</div>
      <h1>선착순 티켓팅</h1>
      <p>먼저 누른 사람이 먼저 가져가요. 선생님이 <b>시작</b>을 누르면 열립니다.</p>
    </div>
    <div class="home-cards">
      <a class="home-card" href="#/teacher"><span>🧑‍🏫</span><b>선생님</b><small>방 만들기 · 설정 · 시작</small></a>
      <button class="home-card" data-act="join"><span>🙋</span><b>학생</b><small>방 코드로 들어가기</small></button>
      <button class="home-card" data-act="board"><span>📺</span><b>현황판</b><small>교실 TV·프로젝터용</small></button>
    </div>
    <p><a class="btn" href="guide.html">📖 학생용 사용법 보기 (움직이는 설명)</a></p>
    <div class="db-line">저장소: ${dbLabel} <button class="link" data-act="db">바꾸기</button></div>
  </main>`;
  $app.onclick = (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'join' || a === 'board') {
      const code = (prompt('방 코드 4자리를 입력하세요') || '').trim().toUpperCase();
      if (code) location.hash = `#/${a === 'join' ? 's' : 'board'}/${code}`;
    }
    if (a === 'db') dbDialog();
  };
  if (!dbUrl) dbDialog();
}

function dbDialog() {
  const m = openModal(`
    <h3>저장소 연결</h3>
    <p class="muted">학생들 휴대폰끼리 실시간으로 자리를 나누려면 무료 <b>Firebase Realtime Database</b> 주소가 필요해요.</p>
    <label class="field"><span>데이터베이스 주소</span>
      <input id="dburl" placeholder="https://○○○-default-rtdb.asia-southeast1.firebasedatabase.app" value="${esc(dbUrl && dbUrl !== 'local' ? dbUrl : '')}"></label>
    <div class="row gap">
      <button class="btn primary" data-act="save">연결하기</button>
      <button class="btn" data-act="local">체험 모드로 써 보기</button>
    </div>
    <p class="muted small">체험 모드는 데이터베이스 없이, 이 컴퓨터의 브라우저 탭끼리만 동작해요. 실제 수업에는 Firebase 주소를 넣어 주세요.</p>`,
  (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'local') { localStorage.setItem('ta-db', 'local'); location.href = location.pathname + '#/'; location.reload(); }
    if (a === 'save') {
      let v = m.querySelector('#dburl').value.trim().replace(/\/+$/, '');
      if (!/^https?:\/\//.test(v)) return toast('https:// 로 시작하는 주소를 넣어 주세요', 'bad');
      localStorage.setItem('ta-db', v);
      location.href = location.pathname + '#/';
      location.reload();
    }
  });
}

/* =========================================================
   선생님: 방 목록
   ========================================================= */
const myRooms = () => { try { return JSON.parse(localStorage.getItem('ta-rooms')) || []; } catch { return []; } };
const saveMyRoom = (code, title) => {
  const list = myRooms().filter((r) => r.code !== code);
  list.unshift({ code, title, at: Date.now(), db: dbUrl });
  localStorage.setItem('ta-rooms', JSON.stringify(list.slice(0, 30)));
};
const unlocked = (code) => sessionStorage.getItem(`ta-ok-${code}`) === '1' || localStorage.getItem(`ta-owner-${code}`) === '1';

function viewTeacherHome() {
  const rooms = myRooms().filter((r) => !r.db || r.db === dbUrl);
  $app.innerHTML = `
  <main class="page narrow">
    <nav class="crumb"><a href="#/">← 처음으로</a></nav>
    <h1>선생님</h1>
    <div class="card">
      <h3>새 티켓팅 방 만들기</h3>
      <p class="muted">과목·인원·학생 명단은 만든 뒤에 <b>설정</b>에서 언제든 바꿀 수 있어요.</p>
      <label class="field"><span>제목</span><input id="t-title" value="진로 체험 티켓팅"></label>
      <label class="field"><span>선생님 비밀번호 <small class="muted">(선택 · 다른 기기에서 관리 화면 열 때)</small></span><input id="t-pin" inputmode="numeric" placeholder="예: 1234"></label>
      ${rooms.length ? `<label class="field"><span>설정 가져오기</span><select id="t-from">
        <option value="">기본값 (3교시·4교시, 6개 과, 27명)</option>
        ${rooms.map((r) => `<option value="${esc(r.code)}">${esc(r.title)} (${esc(r.code)}) 의 설정 복사</option>`).join('')}
      </select></label>` : ''}
      <button class="btn primary big" data-act="create">방 만들기</button>
    </div>
    <div class="card">
      <h3>내가 만든 방</h3>
      ${rooms.length ? `<ul class="room-list">${rooms.map((r) => `<li><a href="#/teacher/${esc(r.code)}"><b>${esc(r.code)}</b> ${esc(r.title)}</a><small>${new Date(r.at).toLocaleString('ko-KR')}</small></li>`).join('')}</ul>`
    : '<p class="muted">아직 없어요.</p>'}
      <div class="row gap"><input id="t-code" placeholder="방 코드로 열기" maxlength="4" style="text-transform:uppercase"><button class="btn" data-act="open">열기</button></div>
    </div>
  </main>`;
  $app.onclick = async (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'open') {
      const c = $app.querySelector('#t-code').value.trim().toUpperCase();
      if (c) location.hash = `#/teacher/${c}`;
    }
    if (a === 'create') {
      const btn = e.target.closest('button');
      btn.disabled = true;
      try {
        const title = $app.querySelector('#t-title').value.trim() || '티켓팅';
        const pin = $app.querySelector('#t-pin').value.trim();
        const from = $app.querySelector('#t-from')?.value;
        let config = DEFAULT_CONFIG();
        if (from) {
          const src = await be.get(`${roomPath(from)}/config`);
          if (src) { config = norm({ config: src }).config; delete config.pinHash; }
        }
        config.title = title;
        let code;
        for (let i = 0; i < 8; i++) {
          code = roomCode();
          const res = await be.tx(`${roomPath(code)}/config`, (cur) => (cur ? undefined : { ...config, createdAt: be.now() }));
          if (res.committed) break;
          code = null;
        }
        if (!code) throw new Error('방 코드를 만들지 못했어요');
        if (pin) await be.set(`${roomPath(code)}/config/pinHash`, hashPin(code, pin));
        await be.set(`${roomPath(code)}/state`, { status: 'ready' });
        localStorage.setItem(`ta-owner-${code}`, '1');
        saveMyRoom(code, title);
        location.hash = `#/teacher/${code}`;
      } catch (err) {
        console.error(err);
        toast(`만들지 못했어요: ${esc(err.message)}`, 'bad');
        btn.disabled = false;
      }
    }
  };
}

/* =========================================================
   선생님: 방 관리
   ========================================================= */
function viewTeacher(code) {
  let R = null;
  const seen = new Set();
  let firstPaint = true;

  const render = () => {
    if (!R.exists) {
      $app.innerHTML = `<main class="page narrow"><nav class="crumb"><a href="#/teacher">← 방 목록</a></nav><div class="card"><h3>방 ${esc(code)} 을(를) 찾을 수 없어요</h3></div></main>`;
      return;
    }
    if (R.config.pinHash && !unlocked(code)) return renderPin();
    const ph = phase(R);
    const C = R.config;
    const ppl = people(R);
    const joined = ppl.filter((x) => R.students[x.sid]?.device).length;
    const studentLink = linkFor('s', code);
    const unassigned = ppl.filter((x) => C.periods.some((p) => !seatOf(R, x.sid, p.id))).length;

    const ctrl = {
      ready: `<button class="btn go huge" data-act="start">🚀 시작! <small>${C.countdown ? `${C.countdown}초 카운트다운` : '바로 열기'}</small></button>
              <button class="btn" data-act="settings">⚙️ 설정</button>`,
      count: `<button class="btn danger" data-act="close">⏹ 멈추기</button>`,
      live: `<button class="btn danger huge" data-act="close">⏹ 마감하기</button>`,
      closed: `<button class="btn" data-act="reopen">▶️ 다시 열기</button>
               <button class="btn" data-act="settings">⚙️ 설정</button>`,
    }[ph];

    $app.innerHTML = `
    <main class="page wide teacher">
      <nav class="crumb"><a href="#/teacher">← 방 목록</a><span class="conn ${connected ? 'on' : 'off'}">${connected ? '● 연결됨' : '● 연결 끊김'}</span></nav>
      <header class="t-head">
        <div>
          <div class="room-code">방 코드 <b>${esc(code)}</b></div>
          <h1>${esc(C.title)}</h1>
        </div>
        <span class="status s-${ph}">${STATUS_LABEL[ph]}</span>
      </header>

      <section class="card share">
        <div class="share-qr" data-act="qr" title="크게 보기">${qrSvg(studentLink)}</div>
        <div class="share-body">
          <div class="muted small">학생 접속 주소 (QR을 누르면 크게 보여요)</div>
          <div class="link-box"><code>${esc(studentLink)}</code></div>
          <div class="row gap wrap">
            <button class="btn" data-act="copy-link">🔗 주소 복사</button>
            <a class="btn" href="${esc(linkFor('board', code))}" target="_blank">📺 현황판 열기</a>
            ${be.kind === 'local' ? '<span class="pill warn">체험 모드: 이 브라우저의 다른 탭에서만 학생 화면을 열 수 있어요</span>' : ''}
          </div>
        </div>
      </section>

      <section class="controls card">
        <div class="ctrl-btns">${ctrl}</div>
        <div class="stats">
          <div><b>${joined}</b><span>접속 / ${ppl.length}명</span></div>
          ${C.periods.map((p) => {
    const done = ppl.filter((x) => seatOf(R, x.sid, p.id)).length;
    return `<div><b>${done}</b><span>${esc(p.name)} 완료</span></div>`;
  }).join('')}
          ${ph === 'live' ? `<div><b data-elapsed>${fmtSec(be.now() - R.state.openAt)}</b><span>경과</span></div>` : ''}
        </div>
        <div class="row gap wrap tools">
          ${unassigned && ph !== 'ready' ? `<button class="btn sm ${ph === 'closed' ? 'primary' : ''}" data-act="autofill" ${ph === 'closed' ? '' : 'disabled title="마감한 뒤에 쓸 수 있어요"'}>🧩 남은 ${unassigned}명 자동 배정${ph === 'closed' ? '' : ' (마감 후)'}</button>` : ''}
          <button class="btn sm" data-act="copy-result">📋 결과 복사</button>
          <button class="btn sm" data-act="csv">📥 엑셀(CSV) 저장</button>
          <button class="btn sm danger-ghost" data-act="reset">🔄 결과 지우고 처음부터</button>
        </div>
      </section>

      ${ph === 'count' ? `<div class="card cd-inline">${countdownHTML(R)}</div>` : ''}

      ${boardHTML(R, { mode: 'teacher', seen: firstPaint ? null : seen })}
      <p class="muted small center">이름을 누르면 그 학생을 자리에서 뺄 수 있어요.</p>

      <section class="card">
        <h3>학생별 현황</h3>
        <div class="table-wrap"><table class="stu-table">
          <thead><tr><th>이름</th><th>접속</th>${C.periods.map((p) => `<th>${esc(p.name)}</th>`).join('')}<th></th></tr></thead>
          <tbody>${ppl.map((x) => {
    const st = R.students[x.sid];
    return `<tr class="${st?.device ? '' : 'off'}">
              <td>${esc(x.name)}${x.extra ? ' <small class="pill">명단 밖</small>' : ''}</td>
              <td>${st?.device ? '<span class="dot on"></span>' : '<span class="dot"></span>'}</td>
              ${C.periods.map((p) => {
      const d = seatOf(R, x.sid, p.id);
      const dd = d && deptById(R, d);
      const at = d && R.seats[p.id][d][x.sid].at;
      return dd ? `<td><span class="tag" style="--c:${dd.color}">${esc(dd.name)}</span> <small class="muted">${R.state.openAt && at ? fmtSec(at - R.state.openAt) : ''}</small></td>`
        : `<td><button class="btn xs" data-act="assign" data-p="${p.id}" data-sid="${esc(x.sid)}" data-name="${esc(x.name)}">+ 넣기</button></td>`;
    }).join('')}
              <td>${st?.device ? `<button class="btn xs ghost" data-act="kick" data-sid="${esc(x.sid)}" data-name="${esc(x.name)}" title="다른 기기로 다시 들어올 수 있게">기기 풀기</button>` : ''}</td>
            </tr>`;
  }).join('')}</tbody>
        </table></div>
      </section>
    </main>`;
    for (const p of C.periods) for (const d of C.depts) for (const s of seatList(R, p.id, d.id)) seen.add(`${p.id}/${d.id}/${s.sid}`);
    firstPaint = false;
  };

  function renderPin() {
    $app.innerHTML = `<main class="page narrow"><nav class="crumb"><a href="#/teacher">← 방 목록</a></nav>
      <div class="card"><h3>선생님 비밀번호</h3><p class="muted">방 ${esc(code)} 관리 화면이에요.</p>
      <div class="row gap"><input id="pin" type="password" inputmode="numeric" autofocus><button class="btn primary" data-act="pin">확인</button></div></div></main>`;
  }

  const base = roomPath(code);
  const off = watchRoom(code, (r, full) => {
    R = r;
    if (full) return render();
    if (phase(R) === 'count') updateCountdown(R);
    const el = document.querySelector('[data-elapsed]');
    if (el) el.textContent = fmtSec(be.now() - R.state.openAt);
  });
  const offConn = be.onConnected((c) => { if (c !== connected) { connected = c; if (R) render(); } });

  $app.onclick = async (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || !R) return;
    const a = t.dataset.act;
    const C = R.config;
    try {
      if (a === 'pin') {
        const v = $app.querySelector('#pin').value.trim();
        if (hashPin(code, v) === C.pinHash) { sessionStorage.setItem(`ta-ok-${code}`, '1'); saveMyRoom(code, C.title); render(); }
        else toast('비밀번호가 달라요', 'bad');
      }
      if (a === 'start') {
        const total = C.periods.map((p) => C.depts.reduce((n, d) => n + capOf(R, p.id, d.id), 0));
        if (total.some((n) => n < C.roster.length) && !confirm(`자리 수(${total.join('/')})가 학생 수(${C.roster.length}명)보다 적어요. 그래도 시작할까요?`)) return;
        await be.set(`${base}/state`, { status: 'open', openAt: be.now() + C.countdown * 1000, startedAt: be.now() });
      }
      if (a === 'close') await be.update(`${base}/state`, { status: 'closed', closedAt: be.now() });
      if (a === 'reopen') await be.update(`${base}/state`, { status: 'open', openAt: R.state.openAt || be.now() });
      if (a === 'reset') {
        if (!confirm('모든 신청 결과를 지우고 "시작 전"으로 되돌릴까요?\n(학생 접속 정보는 그대로 남아요)')) return;
        const upd = { seats: null, state: { status: 'ready' } };
        for (const sid of Object.keys(R.students)) upd[`students/${sid}/picks`] = null;
        await be.update(base, upd);
        seen.clear(); firstPaint = true;
        toast('처음 상태로 되돌렸어요');
      }
      if (a === 'settings') openSettings(code, R);
      if (a === 'autofill') await runAutoFill(code, R);
      if (a === 'copy-link') copyText(linkFor('s', code));
      if (a === 'qr') {
        openModal(`<div class="qr-big">${qrSvg(linkFor('s', code))}</div><p class="center"><b class="room-code-big">${esc(code)}</b></p><p class="center muted">휴대폰 카메라로 찍어서 들어오세요</p><button class="btn" data-close>닫기</button>`);
      }
      if (a === 'copy-result') copyText(resultText(R));
      if (a === 'csv') download(`${C.title}_${code}.csv`, resultCsv(R));
      if (a === 'seat') {
        const { p, d, sid } = t.dataset;
        const s = R.seats[p]?.[d]?.[sid];
        if (s && confirm(`${s.name} 학생을 ${C.periods.find((x) => x.id === p)?.name} ${deptById(R, d)?.name}에서 뺄까요?`)) {
          await be.update(base, { [`seats/${p}/${d}/${sid}`]: null, [`students/${sid}/picks/${p}`]: null });
        }
      }
      if (a === 'kick') {
        if (confirm(`${t.dataset.name} 학생의 기기 연결을 풀까요?\n(신청한 자리는 그대로이고, 다시 이름을 골라 들어올 수 있어요)`)) {
          await be.update(`${base}/students/${t.dataset.sid}`, { device: null });
        }
      }
      if (a === 'assign') openAssign(code, R, t.dataset.p, t.dataset.sid, t.dataset.name);
    } catch (err) {
      console.error(err);
      toast(`실패했어요: ${esc(err.message)}`, 'bad');
    }
  };

  return () => { off(); offConn(); };
}

function openAssign(code, R, p, sid, name) {
  const C = R.config;
  const pName = C.periods.find((x) => x.id === p)?.name;
  const used = C.periods.filter((x) => x.id !== p).map((x) => seatOf(R, sid, x.id)).filter(Boolean);
  openModal(`<h3>${esc(name)} → ${esc(pName)}</h3>
    <p class="muted">선생님이 직접 넣으면 정원이 꽉 차 있어도 들어가요.</p>
    <div class="assign-list">${C.depts.map((d) => {
    const n = seatList(R, p, d.id).length;
    const cap = capOf(R, p, d.id);
    const dup = C.noRepeat && used.includes(d.id);
    return `<button class="assign-btn" style="--c:${d.color}" data-d="${d.id}">
        <b>${esc(d.name)}</b><small>${n}/${cap}${n >= cap ? ' · 꽉 참' : ''}${dup ? ' · 다른 교시에 이미 함' : ''}</small></button>`;
  }).join('')}</div>
    <button class="btn" data-close>취소</button>`,
  async (e) => {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    const d = b.dataset.d;
    await be.update(roomPath(code), {
      [`seats/${p}/${d}/${sid}`]: { name, at: be.now(), by: 'teacher' },
      [`students/${sid}/picks/${p}`]: d,
      [`students/${sid}/name`]: name,
    });
    closeModal();
    toast(`${esc(name)} → ${esc(deptById(R, d)?.name)}`);
  });
}

/* 남은 학생 자동 배정: 빈자리에 넣고, 같은 과 금지에 걸리면 다른 학생과 자리를 바꿔서라도 넣음 */
function planAutoFill(R) {
  const C = R.config;
  const seats = JSON.parse(JSON.stringify(R.seats || {}));
  const now = be.now();
  const getD = (sid, p) => C.depts.find((d) => seats[p]?.[d.id]?.[sid])?.id;
  const count = (p, d) => Object.keys(seats[p]?.[d] || {}).length;
  const put = (sid, v, p, d) => { ((seats[p] ||= {})[d] ||= {})[sid] = v; };
  const okFor = (sid, p, d) => !C.noRepeat || !C.periods.some((x) => x.id !== p && getD(sid, x.id) === d);
  const placed = [];
  const swapped = [];
  const failed = [];
  for (const p of C.periods) {
    for (const x of people(R)) {
      if (getD(x.sid, p.id)) continue;
      const free = C.depts.filter((d) => count(p.id, d.id) < capOf(R, p.id, d.id));
      const d = free.find((f) => okFor(x.sid, p.id, f.id));
      if (d) { put(x.sid, { name: x.name, at: now, by: 'auto' }, p.id, d.id); placed.push(`${x.name}→${p.name} ${d.name}`); continue; }
      let done = false;
      for (const F of free) {
        for (const D of C.depts) {
          if (done || D.id === F.id || !okFor(x.sid, p.id, D.id)) continue;
          for (const [ysid, yv] of Object.entries(seats[p.id]?.[D.id] || {})) {
            if (!okFor(ysid, p.id, F.id)) continue;
            delete seats[p.id][D.id][ysid];
            put(ysid, { ...yv, by: 'auto' }, p.id, F.id);
            put(x.sid, { name: x.name, at: now, by: 'auto' }, p.id, D.id);
            swapped.push(`${yv.name}: ${D.name}→${F.name}`);
            placed.push(`${x.name}→${p.name} ${D.name}`);
            done = true;
            break;
          }
        }
      }
      if (!done) failed.push(`${x.name}(${p.name})`);
    }
  }
  return { seats, placed, swapped, failed };
}

async function runAutoFill(code, R) {
  const plan = planAutoFill(R);
  if (!plan.placed.length) return toast(plan.failed.length ? `빈자리가 부족해요: ${esc(plan.failed.join(', '))}` : '배정할 학생이 없어요', plan.failed.length ? 'bad' : '');
  const msg = [`${plan.placed.length}명을 배정할게요.`, ...plan.placed.map((s) => `· ${s}`)];
  if (plan.swapped.length) msg.push('', '같은 과 금지 때문에 자리를 바꾸는 학생:', ...plan.swapped.map((s) => `· ${s}`));
  if (plan.failed.length) msg.push('', `자리가 없어 못 넣는 학생: ${plan.failed.join(', ')}`);
  if (!confirm(msg.join('\n'))) return;
  const upd = { seats: plan.seats };
  for (const x of people(R)) {
    const picks = {};
    for (const p of R.config.periods) { const d = R.config.depts.find((dd) => plan.seats[p.id]?.[dd.id]?.[x.sid]); if (d) picks[p.id] = d.id; }
    if (Object.keys(picks).length) { upd[`students/${x.sid}/picks`] = picks; upd[`students/${x.sid}/name`] = x.name; }
  }
  await be.update(roomPath(code), upd);
  toast('자동 배정했어요', 'good');
}

function resultText(R) {
  const C = R.config;
  const lines = [`[${C.title}] 결과`];
  for (const p of C.periods) {
    lines.push('', `■ ${p.name}`);
    for (const d of C.depts) lines.push(`- ${d.name} (${seatList(R, p.id, d.id).length}/${capOf(R, p.id, d.id)}): ${seatList(R, p.id, d.id).map((s) => s.name).join(', ') || '없음'}`);
    const none = people(R).filter((x) => !seatOf(R, x.sid, p.id)).map((x) => x.name);
    if (none.length) lines.push(`- 미신청: ${none.join(', ')}`);
  }
  return lines.join('\n');
}
function resultCsv(R) {
  const C = R.config;
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = [['번호', '이름', ...C.periods.map((p) => p.name)].map(q).join(',')];
  people(R).forEach((x, i) => {
    rows.push([i + 1, x.name, ...C.periods.map((p) => deptById(R, seatOf(R, x.sid, p.id))?.name || '')].map(q).join(','));
  });
  return rows.join('\r\n');
}

/* ---------- 설정 창 ---------- */
function openSettings(code, R) {
  const draft = JSON.parse(JSON.stringify(R.config));
  delete draft.exists;
  const locked = R.state.status === 'open';

  const paint = () => {
    const seatsSum = (pid) => draft.depts.reduce((n, d) => n + Number(draft.cap?.[pid]?.[d.id] || 0), 0);
    const rosterN = draft.roster.length;
    m.innerHTML = `
    <div class="settings">
      <h3>⚙️ 설정</h3>
      ${locked ? '<p class="pill warn">진행 중에는 바꿀 수 없어요. 먼저 마감해 주세요.</p>' : ''}
      <fieldset ${locked ? 'disabled' : ''}>
      <label class="field"><span>제목</span><input data-f="title" value="${esc(draft.title)}"></label>
      <div class="row gap wrap">
        <label class="field"><span>카운트다운(초)</span><input data-f="countdown" type="number" min="0" max="30" value="${draft.countdown}"></label>
        <label class="check"><input type="checkbox" data-f="noRepeat" ${draft.noRepeat ? 'checked' : ''}> 같은 과는 한 번만 (다른 교시에 똑같은 과 신청 금지)</label>
      </div>

      <h4>교시</h4>
      <div class="chips-edit">${draft.periods.map((p, i) => `<span class="chip-edit"><input data-period="${i}" value="${esc(p.name)}"><button class="x" data-act="del-period" data-i="${i}" title="삭제">✕</button></span>`).join('')}
        <button class="btn sm" data-act="add-period">+ 교시 추가</button></div>

      <h4>과 · 정원</h4>
      <div class="table-wrap"><table class="cap-table">
        <thead><tr><th>과 이름</th>${draft.periods.map((p) => `<th>${esc(p.name)}</th>`).join('')}<th></th></tr></thead>
        <tbody>${draft.depts.map((d, i) => `<tr>
          <td><span class="swatch" style="background:${d.color}"></span><input data-dept="${i}" value="${esc(d.name)}"></td>
          ${draft.periods.map((p) => `<td><input class="num" type="number" min="0" max="99" data-cap="${p.id}|${d.id}" value="${Number(draft.cap?.[p.id]?.[d.id] || 0)}"></td>`).join('')}
          <td><button class="x" data-act="del-dept" data-i="${i}" title="삭제">✕</button></td></tr>`).join('')}
        </tbody>
        <tfoot><tr><td><button class="btn sm" data-act="add-dept">+ 과 추가</button> <b class="right">합계</b></td>${draft.periods.map((p) => {
      const s = seatsSum(p.id);
      return `<td class="${s < rosterN ? 'bad' : s > rosterN ? 'muted' : 'good'}"><b>${s}</b>자리</td>`;
    }).join('')}<td></td></tr></tfoot>
      </table></div>
      <p class="muted small">학생 ${rosterN}명 기준으로 합계가 <span class="good">초록</span>이면 딱 맞고, <span class="bad">빨강</span>이면 자리가 모자라요.</p>

      <h4>학생 명단 <small class="muted">(한 줄에 한 명 · ${rosterN}명)</small></h4>
      <textarea data-f="roster" rows="8" placeholder="홍길동&#10;김철수">${esc(draft.roster.join('\n'))}</textarea>
      <div class="row gap wrap"><button class="btn sm" data-act="numbers">1번~N번으로 채우기</button>
      <span class="muted small">명단을 비워 두면 학생이 직접 이름을 입력해요.</span></div>

      <h4>선생님 비밀번호</h4>
      <input data-f="pin" type="password" inputmode="numeric" placeholder="${draft.pinHash ? '바꾸려면 새 비밀번호 입력 (비우면 그대로)' : '설정 안 함'}">
      ${draft.pinHash ? '<label class="check"><input type="checkbox" data-f="clearPin"> 비밀번호 없애기</label>' : ''}
      </fieldset>
      <div class="row gap end sticky-actions">
        <button class="btn" data-act="defaults" ${locked ? 'disabled' : ''}>기본값으로</button>
        <button class="btn" data-close>닫기</button>
        <button class="btn primary" data-act="save" ${locked ? 'disabled' : ''}>저장</button>
      </div>
    </div>`;
  };

  const sync = () => {
    m.querySelectorAll('[data-period]').forEach((el) => { draft.periods[el.dataset.period].name = el.value; });
    m.querySelectorAll('[data-dept]').forEach((el) => { draft.depts[el.dataset.dept].name = el.value; });
    m.querySelectorAll('[data-cap]').forEach((el) => {
      const [p, d] = el.dataset.cap.split('|');
      draft.cap[p] = draft.cap[p] || {};
      draft.cap[p][d] = Math.max(0, Number(el.value) || 0);
    });
    const f = (k) => m.querySelector(`[data-f="${k}"]`);
    draft.title = f('title').value;
    draft.countdown = Math.max(0, Math.min(30, Number(f('countdown').value) || 0));
    draft.noRepeat = f('noRepeat').checked;
    const seenNames = new Set();
    draft.roster = f('roster').value.split('\n').map((s) => s.trim()).filter((s) => s && !seenNames.has(sidOf(s)) && seenNames.add(sidOf(s)));
  };

  const m = openModal('', async (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    sync();
    const a = t.dataset.act;
    if (a === 'add-period') { const id = uid('p'); draft.periods.push({ id, name: `${draft.periods.length + 1}번째 시간` }); draft.cap[id] = {}; }
    if (a === 'del-period' && confirm('이 교시를 지울까요?')) draft.periods.splice(t.dataset.i, 1);
    if (a === 'add-dept') { draft.depts.push({ id: uid('d'), name: '새 과', color: COLORS[draft.depts.length % COLORS.length] }); }
    if (a === 'del-dept' && confirm(`${draft.depts[t.dataset.i].name}을(를) 지울까요?`)) draft.depts.splice(t.dataset.i, 1);
    if (a === 'numbers') {
      const n = Number(prompt('학생 수는 몇 명인가요?', draft.roster.length || 27));
      if (n > 0) draft.roster = Array.from({ length: Math.min(n, 200) }, (_, i) => `${i + 1}번`);
    }
    if (a === 'defaults' && confirm('기본값(3·4교시, 6개 과, 27명)으로 되돌릴까요?')) {
      const d = DEFAULT_CONFIG();
      Object.assign(draft, { ...d, title: draft.title, pinHash: draft.pinHash });
    }
    if (a === 'save') {
      if (!draft.periods.length || !draft.depts.length) return toast('교시와 과가 하나 이상 있어야 해요', 'bad');
      const pin = m.querySelector('[data-f="pin"]').value.trim();
      const clearPin = m.querySelector('[data-f="clearPin"]')?.checked;
      const cfg = { ...draft };
      if (pin) cfg.pinHash = hashPin(code, pin);
      if (clearPin) delete cfg.pinHash;
      // 지운 교시/과의 정원 정리
      const cap = {};
      for (const p of cfg.periods) { cap[p.id] = {}; for (const d of cfg.depts) cap[p.id][d.id] = Number(cfg.cap?.[p.id]?.[d.id] || 0); }
      cfg.cap = cap;
      await be.set(`${roomPath(code)}/config`, JSON.parse(JSON.stringify(cfg)));
      saveMyRoom(code, cfg.title);
      closeModal();
      toast('저장했어요');
      return;
    }
    paint();
  });
  m.classList.add('wide');
  m.addEventListener('input', (e) => {
    // 합계 즉시 갱신
    if (e.target.matches('[data-cap], [data-f="roster"]')) { sync(); const pos = e.target.selectionStart; const sel = e.target.dataset.cap ? `[data-cap="${e.target.dataset.cap}"]` : '[data-f="roster"]'; paint(); const el = m.querySelector(sel); el?.focus(); try { el?.setSelectionRange?.(pos, pos); } catch { /* number input */ } }
  });
  paint();
}

/* =========================================================
   학생 화면
   ========================================================= */
function viewStudent(code) {
  const base = roomPath(code);
  const dev = deviceId();
  const meKey = `ta-me-${code}`;
  let me = (() => { try { return JSON.parse(localStorage.getItem(meKey)); } catch { return null; } })();
  let R = null;
  let busy = false;
  let joining = false;
  let tab = null;
  const seen = new Set();
  let painted = false;

  const setMe = (v) => { me = v; v ? localStorage.setItem(meKey, JSON.stringify(v)) : localStorage.removeItem(meKey); };

  const render = () => {
    if (!R.exists) {
      $app.innerHTML = `<main class="page narrow"><nav class="crumb"><a href="#/">← 처음으로</a></nav><div class="card center"><h3>방 <b>${esc(code)}</b>을(를) 찾을 수 없어요</h3><p class="muted">방 코드를 다시 확인해 주세요.</p></div></main>`;
      return;
    }
    // 선생님이 기기를 풀었거나 초기화했으면 다시 이름 고르기
    if (me && !joining && R.students[me.sid]?.device !== dev) setMe(null);
    if (!me) return renderPicker();
    selfHeal();
    renderMain();
  };

  function renderPicker() {
    const C = R.config;
    $app.innerHTML = `
    <main class="page narrow student">
      <header class="s-head"><div class="room-code">방 <b>${esc(code)}</b></div><h1>${esc(C.title)}</h1></header>
      <div class="card">
        <h3>내 이름을 눌러 주세요</h3>
        <p class="small"><a href="guide.html" target="_blank">📖 처음이에요? 사용법 보기</a></p>
        ${C.roster.length ? `<div class="name-grid">${C.roster.map((n) => {
      const taken = !!R.students[sidOf(n)]?.device;
      return `<button class="name-btn" data-act="pick-name" data-name="${esc(n)}" ${taken ? 'disabled' : ''}>${esc(n)}${taken ? ' <small>🔒</small>' : ''}</button>`;
    }).join('')}</div>
        <p class="muted small">🔒 표시는 이미 다른 기기에서 들어온 이름이에요. 내 이름이 잠겨 있으면 선생님께 말씀드리세요.</p>`
    : `<div class="row gap"><input id="nm" placeholder="이름" maxlength="20"><button class="btn primary" data-act="type-name">들어가기</button></div>`}
      </div>
    </main>`;
  }

  function renderMain() {
    const C = R.config;
    const ph = phase(R);
    if (ph === 'count') {
      $app.innerHTML = `<main class="full-cd">${countdownHTML(R)}<div class="me-name">👋 ${esc(me.name)}</div></main>`;
      return;
    }
    const mine = Object.fromEntries(C.periods.map((p) => [p.id, seatOf(R, me.sid, p.id)]));
    if (!tab || !C.periods.find((p) => p.id === tab)) tab = (C.periods.find((p) => !mine[p.id]) || C.periods[0])?.id;
    const live = ph === 'live';
    const allDone = C.periods.every((p) => mine[p.id]);

    const summary = `<div class="my-sum">${C.periods.map((p) => {
      const d = mine[p.id] && deptById(R, mine[p.id]);
      return `<div class="my-item ${d ? 'ok' : ''}" style="${d ? `--c:${d.color}` : ''}"><span>${esc(p.name)}</span><b>${d ? esc(d.name) : '아직'}</b></div>`;
    }).join('')}</div>`;

    let banner = '';
    if (ph === 'ready') banner = `<div class="banner wait"><div class="pulse">🎟️</div><div><b>곧 시작해요</b><br><span class="muted">선생님이 시작 버튼을 누르면 버튼이 열려요. 화면을 켜 두세요!</span></div></div>`;
    if (ph === 'closed') banner = '<div class="banner closed"><b>마감되었습니다</b> · 결과를 확인하세요</div>';
    if (live && allDone) banner = '<div class="banner done">🎉 신청 완료! 수고했어요</div>';
    if (live && !allDone) banner = '<div class="banner live">⚡ 지금 신청하세요! 먼저 누른 사람이 가져가요</div>';
    const stuck = C.periods.filter((x) => !mine[x.id] && !C.depts.some((d) => capOf(R, x.id, d.id) > seatList(R, x.id, d.id).length
      && !(C.noRepeat && C.periods.some((y) => y.id !== x.id && mine[y.id] === d.id))));
    if ((live || ph === 'closed') && stuck.length) {
      banner += `<div class="banner stuck">🙋 ${stuck.map((x) => esc(x.name)).join(', ')}에 고를 수 있는 자리가 없어요. 걱정 마세요, <b>선생님이 자리를 정해 줄 거예요.</b></div>`;
    }

    const p = C.periods.find((x) => x.id === tab);
    const usedElsewhere = C.periods.filter((x) => x.id !== tab).map((x) => mine[x.id]).filter(Boolean);
    const cards = C.depts.map((d) => {
      const cap = capOf(R, tab, d.id);
      const list = seatList(R, tab, d.id);
      const left = Math.max(0, cap - list.length);
      const isMine = mine[tab] === d.id;
      const dup = C.noRepeat && usedElsewhere.includes(d.id);
      let btn;
      let cls = '';
      if (isMine) { btn = '<span class="state mine">✅ 내 자리</span>'; cls = 'mine'; }
      else if (mine[tab]) { btn = '<span class="state">이 교시는 신청 완료</span>'; cls = 'dim'; }
      else if (dup) { btn = '<span class="state">다른 교시에 이미 신청</span>'; cls = 'dim'; }
      else if (!left) { btn = '<span class="state">마감</span>'; cls = 'full'; }
      else if (!live) { btn = `<button class="pick-btn" disabled>${ph === 'closed' ? '마감' : '대기 중'}</button>`; }
      else { btn = `<button class="pick-btn" data-act="pick" data-d="${d.id}" ${busy ? 'disabled' : ''}>신청하기</button>`; }
      const chips = list.map((s) => {
        const key = `${tab}/${d.id}/${s.sid}`;
        const isNew = painted && !seen.has(key);
        seen.add(key);
        return `<span class="chip ${s.sid === me.sid ? 'me' : ''} ${isNew ? 'pop' : ''}">${esc(s.name)}</span>`;
      }).join('');
      return `<article class="pick-card ${cls}" style="--c:${d.color}">
        <div class="pc-top"><b>${esc(d.name)}</b><span class="left ${left ? '' : 'zero'}">${left ? `${left}자리 남음` : '0자리'}</span></div>
        <div class="bar"><i style="width:${cap ? Math.min(100, (list.length / cap) * 100) : 0}%"></i></div>
        <div class="chips">${chips || '<span class="muted small">아직 아무도 없어요</span>'}</div>
        <div class="pc-btn">${btn}</div>
      </article>`;
    }).join('');

    $app.innerHTML = `
    <main class="page narrow student">
      <header class="s-head">
        <div class="row between"><div class="room-code">방 <b>${esc(code)}</b> <span class="conn ${connected ? 'on' : 'off'}">●</span></div>
        <button class="link small" data-act="logout">${esc(me.name)} · 내가 아니에요</button></div>
        <h1>${esc(C.title)}</h1>
      </header>
      ${banner}
      ${summary}
      <nav class="tabs">${C.periods.map((x) => `<button class="tab ${x.id === tab ? 'on' : ''}" data-act="tab" data-p="${x.id}">${esc(x.name)} ${mine[x.id] ? '✅' : ''}</button>`).join('')}</nav>
      <h2 class="tab-title">${esc(p?.name || '')} 신청 ${C.noRepeat && C.periods.length > 1 ? '<small class="muted">· 같은 과는 한 번만</small>' : ''}</h2>
      <div class="pick-grid">${cards}</div>
    </main>`;
    for (const x of C.periods) for (const d of C.depts) for (const s of seatList(R, x.id, d.id)) seen.add(`${x.id}/${d.id}/${s.sid}`);
    painted = true;
  }

  // 신청 도중 창을 닫는 등으로 "자리는 없는데 신청 표시만 남은" 경우 정리
  function selfHeal() {
    if (busy) return;
    const picks = R.students[me.sid]?.picks || {};
    for (const [p, d] of Object.entries(picks)) {
      if (!R.seats?.[p]?.[d]?.[me.sid]) be.remove(`${base}/students/${me.sid}/picks/${p}`).catch(() => {});
    }
  }

  async function join(name) {
    const sid = sidOf(name);
    joining = true;
    try {
      const res = await be.tx(`${base}/students/${sid}`, (cur) => {
        if (cur && cur.device && cur.device !== dev) return undefined;
        return { ...(cur || {}), name, device: dev, joinedAt: cur?.joinedAt || be.now() };
      });
      if (!res.committed) return toast('이미 다른 기기에서 들어온 이름이에요. 선생님께 말씀드리세요.', 'bad');
      setMe({ sid, name });
    } finally { joining = false; }
    render();
  }

  async function pick(d) {
    const C = R.config;
    const p = tab;
    const cap = capOf(R, p, d);
    busy = true;
    renderMain();
    let claimed = false;
    try {
      // 1) 내 신청표에 먼저 표시 (한 교시 하나, 같은 과 두 번 금지)
      const c = await be.tx(`${base}/students/${me.sid}/picks`, (cur) => {
        cur = cur || {};
        if (cur[p]) return undefined;
        if (C.noRepeat && Object.entries(cur).some(([pp, dd]) => pp !== p && dd === d)) return undefined;
        return { ...cur, [p]: d };
      });
      if (!c.committed) { toast('이미 신청한 교시이거나, 다른 교시에 한 과예요', 'bad'); return; }
      claimed = true;
      // 2) 자리 잡기 (선착순)
      const s = await be.tx(`${base}/seats/${p}/${d}`, (cur) => {
        cur = cur || {};
        if (cur[me.sid]) return cur;
        if (Object.keys(cur).length >= cap) return undefined;
        return { ...cur, [me.sid]: { name: me.name, at: be.now() } };
      });
      if (!s.committed) {
        toast('😢 아쉽게도 방금 마감됐어요. 다른 과를 골라 주세요!', 'bad');
        if (navigator.vibrate) navigator.vibrate([80, 60, 80]);
        return;
      }
      claimed = false;
      const order = seatList({ ...R, seats: { [p]: { [d]: s.value } } }, p, d).findIndex((x) => x.sid === me.sid) + 1;
      toast(`🎉 ${esc(C.periods.find((x) => x.id === p)?.name)} <b>${esc(deptById(R, d)?.name)}</b> 성공! (${order}번째)`, 'good');
      confetti();
      if (navigator.vibrate) navigator.vibrate(120);
      const next = C.periods.find((x) => x.id !== p && !seatOf(R, me.sid, x.id));
      if (next) tab = next.id;
    } catch (err) {
      console.error(err);
      toast('연결이 불안정해요. 다시 눌러 주세요.', 'bad');
    } finally {
      if (claimed) {
        await be.tx(`${base}/students/${me.sid}/picks`, (cur) => {
          if (!cur || cur[p] !== d) return cur ?? null;
          const n = { ...cur }; delete n[p]; return n;
        }).catch(() => {});
      }
      busy = false;
      if (R) render();
    }
  }

  const off = watchRoom(code, (r, full) => {
    R = r;
    if (busy && full) return renderMain();
    if (full) return render();
    if (phase(R) === 'count') updateCountdown(R);
  });
  const offConn = be.onConnected((c) => { if (c !== connected) { connected = c; if (R && me) render(); } });

  $app.onclick = async (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || !R) return;
    const a = t.dataset.act;
    if (a === 'pick-name') {
      if (confirm(`${t.dataset.name} 맞나요?`)) join(t.dataset.name);
    }
    if (a === 'type-name') {
      const n = $app.querySelector('#nm').value.trim();
      if (n) join(n);
    }
    if (a === 'logout') {
      if (!confirm('이름 선택 화면으로 돌아갈까요? (신청한 자리는 그대로 남아요)')) return;
      await be.update(`${base}/students/${me.sid}`, { device: null }).catch(() => {});
      setMe(null);
      render();
    }
    if (a === 'tab') { tab = t.dataset.p; renderMain(); }
    if (a === 'pick' && !busy) pick(t.dataset.d);
  };

  return () => { off(); offConn(); };
}

/* =========================================================
   현황판 (TV/프로젝터)
   ========================================================= */
function viewBoard(code) {
  let R = null;
  const seen = new Set();
  let first = true;
  document.body.classList.add('dark');
  const render = () => {
    if (!R.exists) { $app.innerHTML = `<main class="page narrow"><div class="card center"><h3>방 ${esc(code)}을(를) 찾을 수 없어요</h3></div></main>`; return; }
    const C = R.config;
    const ph = phase(R);
    const ppl = people(R);
    const link = linkFor('s', code);
    $app.innerHTML = `
    <main class="bigboard">
      <header class="bb-head">
        <div class="bb-title"><h1>${esc(C.title)}</h1><span class="status s-${ph}">${STATUS_LABEL[ph]}</span></div>
        <div class="bb-join"><div class="bb-qr">${qrSvg(link)}</div><div><div class="muted">방 코드</div><div class="bb-code">${esc(code)}</div></div></div>
      </header>
      ${ph === 'count' ? `<div class="bb-overlay">${countdownHTML(R)}</div>` : ''}
      ${ph === 'ready' ? `<div class="bb-wait">QR을 찍고 이름을 골라 기다려 주세요 · 접속 <b>${ppl.filter((x) => R.students[x.sid]?.device).length}</b> / ${ppl.length}명</div>` : ''}
      ${boardHTML(R, { mode: 'board', seen: first ? null : seen })}
    </main>`;
    for (const p of C.periods) for (const d of C.depts) for (const s of seatList(R, p.id, d.id)) seen.add(`${p.id}/${d.id}/${s.sid}`);
    first = false;
  };
  const off = watchRoom(code, (r, full) => { R = r; if (full) render(); else if (phase(R) === 'count') updateCountdown(R); });
  $app.onclick = null;
  return () => { off(); document.body.classList.remove('dark'); };
}

/* =========================================================
   라우터
   ========================================================= */
let cleanup = null;
async function route() {
  cleanup?.();
  cleanup = null;
  closeModal();
  window.scrollTo(0, 0);
  const [, view = '', raw = ''] = location.hash.replace(/^#/, '').split('/');
  const code = decodeURIComponent(raw).toUpperCase();
  if (!dbUrl || !view) return viewHome();
  if (!be) {
    try { be = await createBackend(dbUrl); }
    catch (err) {
      console.error(err);
      $app.innerHTML = `<main class="page narrow"><div class="card"><h3>저장소에 연결하지 못했어요</h3><p class="muted">${esc(err.message)}</p><a class="btn" href="#/">처음으로</a></div></main>`;
      return;
    }
  }
  if (view === 'teacher') cleanup = code ? viewTeacher(code) : viewTeacherHome();
  else if (view === 's' && code) cleanup = viewStudent(code);
  else if (view === 'board' && code) cleanup = viewBoard(code);
  else viewHome();
}
window.addEventListener('hashchange', route);
route();
