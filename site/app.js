// 서브컬쳐 일정표 — data/schedule.json(수집기가 만든 파일)을 읽어 그린다.
const DAY = 86400e3;
const PAST_DAYS = 10;   // 오늘 기준 왼쪽으로 보여 줄 날 수
const TOTAL_DAYS = 56;  // 타임라인 전체 날 수
const GAME_ORDER = ['wuwa', 'zzz', 'limbus'];
const GAME_SHORT = { wuwa: '명조', zzz: '젠레스 존 제로', limbus: '림버스 컴퍼니' };
const GAME_TAB_SHORT = { wuwa: '명조', zzz: '젠존제', limbus: '림버스' }; // 폰처럼 좁은 화면의 탭 이름
const PACKS = 'packs';                       // 네 번째 탭: 림버스 거울 던전 테마팩 (data/packs.json)
const PK_MODES = { all: '전체', normal: '일반', hard: '하드' };
const PK_ZONES = [['하드', 1, 5], ['평행중첩', 6, 10], ['익스트림', 11, 15]];   // 하드 던전의 층 구간
const PK_NEW_DAYS = 14;
const TYPES = { update: '업데이트', banner: '픽업', event: '이벤트', challenge: '도전', shop: '상점·패스' };
const TYPE_ORDER = Object.keys(TYPES);
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');

const saved = JSON.parse(localStorage.getItem('schedule-filter') || '{}');
const state = {
  data: null,
  loadFailed: false,
  game: [...GAME_ORDER, PACKS].includes(saved.game) ? saved.game : GAME_ORDER[0],   // 지금 보이는 탭 (게임 하나 또는 테마팩)
  packs: null,
  pk: { mode: 'all', floor: null, group: 'all', q: '', open: null },   // open = 기프트를 보고 있는 팩 번호
  gifts: null,
  types: new Set(saved.types || TYPE_ORDER),
  selected: null,
  scrolled: false,
};

// ── 날짜 표현 ──
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayDiff = (t, now) => Math.round((startOfDay(t) - startOfDay(now)) / DAY);
const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const md = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`; };
const full = (t) => `${md(t)} ${hm(t)}`;

function span(ms) {
  const h = Math.floor(ms / 3600e3);
  if (h < 1) return `${Math.max(1, Math.floor(ms / 60e3))}분`;
  if (h < 24) return `${h}시간`;
  return `${Math.floor(h / 24)}일 ${h % 24}시간`;
}

// 막대·목록에 붙는 짧은 표시: D-3 / 오늘 04:59 / 2일 뒤 / 종료
function dday(it, now) {
  const s = Date.parse(it.start), e = Date.parse(it.end);
  if (now >= e) return { text: '종료', cls: '' };
  if (now < s) {
    const d = dayDiff(s, now);
    return { text: d === 0 ? `오늘 ${hm(s)}` : `${d}일 뒤`, cls: '' };
  }
  const d = dayDiff(e, now);
  if (d === 0) return { text: `오늘 ${hm(e)}`, cls: 'now' };
  return { text: `D-${d}`, cls: d <= 3 ? 'hot' : '' };
}

// ── 자료 받기 ──
async function load() {
  try {
    const res = await fetch(`data/schedule.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    state.data = await res.json();
    state.loadFailed = false;
  } catch {
    state.loadFailed = true;
  }
  try {
    const res = await fetch(`data/packs.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) state.packs = await res.json();
  } catch { /* 지난번에 받은 것을 그대로 둔다 */ }
  render();
}

const visibleItems = () => state.data.items.filter((it) => state.types.has(it.type));
const saveFilter = () => localStorage.setItem('schedule-filter', JSON.stringify({ game: state.game, types: [...state.types] }));

// ── 그리기 ──
function render() {
  renderStatus();
  if (!state.data) return;
  renderChips();
  const packs = state.game === PACKS;
  $('tlScroll').hidden = packs;
  $('goNow').hidden = packs;
  $('packs').hidden = !packs;
  packs ? renderPacks() : renderTimeline();
  renderLists();
  renderDetail();
}

function renderStatus() {
  const el = $('status');
  if (!state.data) {
    el.className = 'status warn';
    el.textContent = state.loadFailed ? '일정 파일을 읽지 못했어요' : '불러오는 중';
    return;
  }
  const d = state.data;
  const failed = GAME_ORDER.filter((g) => d.games[g] && !d.games[g].ok).map((g) => GAME_SHORT[g]);
  const stale = Date.now() - Date.parse(d.generatedAt) > 36 * 3600e3;
  el.className = 'status' + (failed.length || stale || state.loadFailed ? ' warn' : '');
  el.textContent = failed.length ? `${failed.join('·')} 공지를 못 받아왔어요 · 지난 자료 표시 중`
    : stale ? `갱신이 멈춘 것 같아요 · 마지막 ${full(d.generatedAt)}`
    : `자동 갱신 · ${full(d.generatedAt)}`;

  const now = Date.now();
  const active = d.items.filter((it) => Date.parse(it.start) <= now && now < Date.parse(it.end));
  const n = (type) => active.filter((it) => it.type === type).length;
  $('counts').innerHTML = `<span>진행 중 픽업<b>${n('banner')}</b></span><span>이벤트<b>${n('event')}</b></span>`;
}

function renderChips() {
  const tab = (key, long, short, color) =>
    `<button class="tab" type="button" role="tab" data-game="${key}" aria-selected="${state.game === key}" style="--gc:var(--${color})" aria-label="${long}"><span class="long">${long}</span><span class="short">${short}</span></button>`;
  $('gameTabs').innerHTML = GAME_ORDER.map((g) => tab(g, GAME_SHORT[g], GAME_TAB_SHORT[g], g)).join('') + tab(PACKS, '림버스 테마팩', '테마팩', 'limbus');
  $('typeChips').innerHTML = TYPE_ORDER.map((t) =>
    `<button class="chip" type="button" data-kind="types" data-key="${t}" aria-pressed="${state.types.has(t)}"><span class="sw ${t}"></span>${TYPES[t]}</button>`).join('');
}

function renderTimeline() {
  const now = Date.now();
  const scroll = $('tlScroll');
  // 넓은 모니터에서는 하루 칸을 늘려 타임라인이 창을 꽉 채우게 한다
  const dayW = Math.max(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--day')), scroll.clientWidth / TOTAL_DAYS);
  const t0 = startOfDay(now) - PAST_DAYS * DAY;
  const t1 = t0 + TOTAL_DAYS * DAY;
  const x = (t) => (Math.min(Math.max(t, t0), t1) - t0) / DAY * dayW;
  const today = startOfDay(now);

  let axis = '', bg = '';
  for (let i = 0; i < TOTAL_DAYS; i++) {
    const d = new Date(t0 + i * DAY + 12 * 3600e3); // 한낮 기준으로 날짜를 잡아 서머타임 오차를 피한다
    const we = d.getDay() === 0 || d.getDay() === 6;
    const mo = i === 0 || d.getDate() === 1 ? `<span class="mo">${d.getMonth() + 1}월</span>` : '';
    axis += `<div class="d${we ? ' we' : ''}${startOfDay(d) === today ? ' today' : ''}">${mo}${d.getDate()}<small>${WEEK[d.getDay()]}</small></div>`;
    if (we) bg += `<i class="we" style="left:${i * dayW}px"></i>`;
  }

  const items = visibleItems().filter((it) => Date.parse(it.end) > t0 && Date.parse(it.start) < t1);
  let lanes = '';
  for (const g of GAME_ORDER) {
    if (g !== state.game) continue;
    const meta = state.data.games[g] || {};
    const mine = items.filter((it) => it.game === g)
      .sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || Date.parse(a.end) - Date.parse(b.end));
    const active = mine.filter((it) => Date.parse(it.start) <= now && now < Date.parse(it.end));
    const ending = active.filter((it) => Date.parse(it.end) - now < 7 * DAY).length;
    const v = meta.version;

    let head = '';
    if (v) head += `<span class="v"><b>${esc(v.label)}</b>${v.name ? ` 「${esc(v.name)}」` : ''}</span>`;
    head += `<span class="kpi"><span>진행 중<b>${active.length}</b></span><span class="${ending ? 'hot' : ''}">7일 안 종료<b>${ending}</b></span>`;
    if (v && v.end && Date.parse(v.end) > now) head += `<span>다음 버전까지<b>D-${dayDiff(Date.parse(v.end), now)}</b></span>`;
    head += '</span>';

    let rows = '';
    if (v && v.end && Date.parse(v.end) > t0) {
      const vs = v.start ? Date.parse(v.start) : t0;
      rows += `<div class="row"><div class="vtrack" style="left:${x(vs)}px;width:${x(Date.parse(v.end)) - x(vs)}px"></div>`
        + `<span class="vtrack-label" style="left:${x(Date.parse(v.end))}px">${esc(v.label)} 종료 ${full(v.end)}</span></div>`;
    }
    for (const it of mine) {
      const s = Date.parse(it.start), e = Date.parse(it.end);
      const left = x(s), width = Math.max(x(e) - left, 8);
      const dd = dday(it, now);
      const cls = ['bar', it.type, s < t0 ? 'cut-l' : '', now >= e ? 'ended' : '', now < s ? 'future' : '', state.selected === it.id ? 'sel' : ''].join(' ');
      const extra = it.note || it.sub;
      const label = `${esc(it.title)}${extra ? `<em>${esc(extra)}</em>` : ''}<span class="dd ${dd.cls}">${dd.text}</span>`;
      // 화면에 실제로 보이는 쪽(최근 3일 이후)이 짧으면 이름을 막대 밖에 적는다
      const narrow = x(e) - x(Math.max(s, today - 3 * DAY)) < 150;
      rows += `<div class="row"><button class="${cls}" type="button" data-id="${esc(it.id)}" style="left:${left}px;width:${width}px"`
        + ` aria-label="${esc(`${TYPES[it.type]} ${it.title}, ${full(s)}부터 ${full(e)}까지`)}">${narrow ? '' : `<span class="bl">${label}</span>`}</button>`
        + (narrow ? `<span class="out" style="left:${left + width}px">${label}</span>` : '') + '</div>';
    }

    let note = '';
    if (!meta.ok && meta.error) note = `<div class="lane-note err">공지를 받아오지 못해 ${meta.fetchedAt ? full(meta.fetchedAt) + ' 자료를' : '빈 상태를'} 보여 주고 있어요.</div>`;
    else if (!mine.length) note = '<div class="lane-note">이 기간에 표시할 일정이 없어요.</div>';

    lanes += `<section class="lane" style="--gc:var(--${g})"><div class="lane-head">${head}</div>${note}${rows}</section>`;
  }

  const tl = $('tl');
  tl.style.width = `${TOTAL_DAYS * dayW}px`;
  tl.style.setProperty('--day', `${dayW}px`);
  tl.style.setProperty('--vw', `${scroll.clientWidth}px`);
  tl.innerHTML = `<div class="axis">${axis}</div><div class="bg">${bg}</div><div class="now" style="left:${x(now)}px"></div>${lanes}`;

  if (!state.scrolled) { goNow(); state.scrolled = true; }
}

function goNow() {
  const scroll = $('tlScroll');
  const nowLine = scroll.querySelector('.now');
  if (nowLine) scroll.scrollLeft = nowLine.offsetLeft - scroll.clientWidth * 0.22;
}

// ── 테마팩 ──
// [4, 5] → "4·5", [4, 5, 6, 7] → "4~7"
function floorText(list) {
  const runs = [];
  for (const n of list) {
    const last = runs[runs.length - 1];
    if (last && n === last[1] + 1) last[1] = n; else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? a : b === a + 1 ? `${a}·${b}` : `${a}~${b}`)).join('·');
}

function renderPacks() {
  const f = state.pk, data = state.packs;
  const open = !!(f.open && data?.packs.some((p) => p.id === f.open));
  $('pkList').hidden = open;
  $('pkDetail').hidden = !open;
  if (open) return renderPackDetail();
  const btn = (kind, v, label, on) => `<button type="button" data-pk="${kind}" data-v="${esc(v)}" aria-pressed="${on}">${label}</button>`;
  $('pkMode').innerHTML = Object.entries(PK_MODES).map(([k, label]) => btn('mode', k, label, f.mode === k)).join('');
  // 던전이 "전체"일 때 1~5층은 일반·하드 어느 쪽에 나와도 걸린다
  const zones = f.mode === 'normal' ? [['', 1, 5]] : f.mode === 'all' ? [['일반·하드', 1, 5], ...PK_ZONES.slice(1)] : PK_ZONES;
  $('pkFloors').innerHTML = btn('floor', '', '전체', !f.floor) + zones.map(([name, a, b]) => {
    let s = name ? `<small>${name}</small>` : '';
    for (let n = a; n <= b; n++) s += btn('floor', n, n, f.floor === n);
    return `<span class="fg">${s}</span>`;
  }).join('');

  const all = data?.packs || [];
  const groups = [...new Set(all.map((p) => p.group))];
  $('pkGroups').innerHTML = [['all', '전체', all.length], ...groups.map((g) => [g, g, all.filter((p) => p.group === g).length])]
    .map(([v, label, n]) => `<button class="chip" type="button" data-pk="group" data-v="${esc(v)}" aria-pressed="${f.group === v}">${esc(label)}<b>${n}</b></button>`).join('');
  renderPackGrid();
}

// 카드와 상세 화면이 같이 쓰는 팩 설명 (분류·꼬리표·이름·등장 층·칸 그림)
function packBody(p) {
  const f = state.pk;
  const cells = (list, count, mode) => {
    let s = '';
    for (let n = 1; n <= count; n++) s += `<i class="${list.includes(n) ? 'on' : ''}${(f.mode === mode || f.mode === 'all') && f.floor === n ? ' sel' : ''}"></i>`;
    return s;
  };
  const where = [p.normal.length ? `일반 ${floorText(p.normal)}F` : '', p.hard.length ? `하드 ${floorText(p.hard)}F` : ''].filter(Boolean).join(' / ') || '등장 층 정보 없음';
  const isNew = p.firstSeen && Date.now() - Date.parse(p.firstSeen) < PK_NEW_DAYS * DAY;
  return `<span class="pk-top"><span>${esc(p.group)}</span>`
    + (p.tier === '하드' ? '<span class="pk-tag tier">난이도 하드</span>' : '')
    + (p.long ? '<span class="pk-tag">장기 전투</span>' : '')
    + (isNew ? '<span class="pk-tag new">새로 올라옴</span>' : '')
    + (p.manual ? '<span class="pk-tag">직접 추가</span>' : '') + '</span>'
    + `<span class="pk-name">${esc(p.name)}</span><span class="pk-where">${where}</span>`
    + `<span class="pk-map" aria-hidden="true"><span>일반</span><span class="pk-cells">${cells(p.normal, 5, 'normal')}</span>`
    + `<span>하드</span><span class="pk-cells">${cells(p.hard, 15, 'hard')}</span></span>`;
}

function renderPackGrid() {
  const f = state.pk, data = state.packs;
  if (!data) {
    $('pkMeta').textContent = '';
    $('pkGrid').innerHTML = '<li class="pk-empty">테마팩 자료를 아직 받지 못했어요. 잠시 뒤에 다시 열어 주세요.</li>';
    return;
  }
  const shown = data.packs.filter((p) => {
    if (f.group !== 'all' && p.group !== f.group) return false;
    if (f.q && !p.name.toLowerCase().includes(f.q)) return false;
    if (f.mode === 'all') return !f.floor || p.normal.includes(f.floor) || p.hard.includes(f.floor);
    return f.floor ? p[f.mode].includes(f.floor) : p[f.mode].length > 0;
  });
  $('pkMeta').innerHTML = `<span><b>${shown.length}</b>개 / 전체 ${data.packs.length}개</span>`
    + `<span class="legend">칸 그림 = 일반 1~5층 / 하드 1~5 · 평행중첩 6~10 · 익스트림 11~15층</span>`
    + `<span class="src${data.ok ? '' : ' warn'}">${data.ok ? '' : '원본을 읽지 못해 지난 자료예요 · '}자료 출처 ${esc(data.source.name)}`
    + `${data.sourceDate ? ` · 원본 자료 ${esc(data.sourceDate)}` : ''}${data.checkedAt ? ` · 확인 ${full(data.checkedAt)}` : ''} · 게임 그림과 글의 권리는 Project Moon에 있습니다</span>`;
  $('pkGrid').innerHTML = shown.map((p) =>
    `<li><button class="pk-card" type="button" data-pkopen="${esc(p.id)}" aria-label="${esc(p.name)} 기프트 보기">`
    + (p.img ? `<img class="pk-img" src="${esc(p.img)}" alt="" loading="lazy">` : '')
    + `<span class="pk-body">${packBody(p)}</span></button></li>`).join('') || '<li class="pk-empty">이 조건에 맞는 테마팩이 없어요.</li>';
}

// 기프트 자료(packs-gifts.json)는 팩을 처음 열 때 한 번만 받는다
async function loadGifts() {
  if (state.gifts || state.giftsBusy) return;
  state.giftsBusy = true;
  try {
    const res = await fetch('packs-gifts.json');
    if (!res.ok) throw new Error(res.status);
    state.gifts = await res.json();
    state.giftsFailed = false;
  } catch { state.giftsFailed = true; }
  state.giftsBusy = false;
  if (state.game === PACKS && state.pk.open) renderPackDetail();
}

function renderPackDetail() {
  const p = state.packs?.packs.find((x) => x.id === state.pk.open);
  const el = $('pkDetail');
  if (!p) return;
  const g = state.gifts, mine = g?.packs[p.id];
  const key = `${p.id}:${g ? 'ok' : state.giftsFailed ? 'fail' : 'wait'}`;
  if (el.dataset.key === key) return;   // 1분마다 다시 그릴 때 깜빡이지 않게
  el.dataset.key = key;
  const pic = (id, cls) => `<img class="${cls}" src="gifts-img/${id}.webp" alt="" loading="lazy">`;
  const name = (id) => esc(g.gifts[id] || '이름 모름');

  let html = '<div class="pkd-bar"><button class="btn" type="button" data-pkopen="">← 목록으로</button></div>'
    + `<div class="pkd-top">${p.img ? `<img class="pkd-cover" src="${esc(p.img)}" alt="">` : ''}<div class="pk-body">${packBody(p)}</div></div>`;
  if (!g) html += `<p class="pk-empty">${state.giftsFailed ? '기프트 자료를 읽지 못했어요. 잠시 뒤에 다시 열어 주세요.' : '기프트 자료를 불러오는 중이에요.'}</p>`;
  else if (!mine) html += '<p class="pk-empty">이 팩의 기프트 자료는 아직 없어요.</p>';
  else {
    html += `<section class="pkd-sec"><h3 class="sec">전용 · 보상 기프트 <small>${mine.special.length}종</small></h3>`
      + (mine.special.length ? `<ul class="gift-list">${mine.special.map(([id, how, note]) =>
        `<li>${pic(id, 'gi')}<span><b>${name(id)}</b><small>${esc(how)}${note ? ` · ${esc(note.replace(/ \(.*\)$/, ''))}부터 획득` : ''}</small></span></li>`).join('')}</ul>`
        : '<p class="pkd-none">이 팩에만 있는 전용·보상 기프트는 없어요.</p>') + '</section>';

    const poolCount = mine.pool.reduce((n, k) => n + k[1].length, 0);
    html += `<section class="pkd-sec"><h3 class="sec">기프트 풀 <small>${poolCount}종 · 키워드별</small></h3>`
      + mine.pool.map(([kw, ids]) => `<div class="pool-kw"><span class="kw">${esc(kw)}<b>${ids.length}</b></span>`
        + `<ul class="gift-tiles">${ids.map((id) => `<li>${pic(id, 'gi')}<span>${name(id)}</span></li>`).join('')}</ul></div>`).join('') + '</section>';

    html += `<section class="pkd-sec"><h3 class="sec">이벤트별 기프트 <small>${mine.events.length}개 이벤트</small></h3>`
      + (mine.events.length ? `<ul class="ev-list">${mine.events.map(([ev, kind, ids]) =>
        `<li><span class="ev-n">${esc(ev)}</span><span class="pk-tag">${esc(kind)}</span><span class="ev-g">`
        + (ids.map((id) => `<span class="gchip">${pic(id, 'gs')}${name(id)}</span>`).join('') || '<span class="pkd-none">기프트 없음</span>') + '</span></li>').join('')}</ul>`
        : '<p class="pkd-none">등록된 이벤트가 없어요.</p>') + '</section>';
  }
  el.innerHTML = html;
}

function renderLists() {
  const now = Date.now();
  const d = state.data;
  // 버전 종료(=다음 버전 시작)도 목록에 함께 넣는다
  const versions = GAME_ORDER.filter((g) => d.games[g]?.version?.end).map((g) => ({
    id: `version:${g}`, game: g, type: 'update', title: `${d.games[g].version.label} 버전 종료 · 다음 버전`,
    start: d.games[g].version.start || d.games[g].version.end, end: d.games[g].version.end,
  }));
  const li = (it, when) => {
    const dd = dday(it, now);
    return `<li style="--gc:var(--${it.game})"><button type="button" data-id="${esc(it.id)}"><span class="gbar"></span>`
      + `<span><span class="t">${esc(it.title)}</span><span class="m">${GAME_SHORT[it.game]} · ${TYPES[it.type]} · ${full(when(it))}</span></span>`
      + `<span class="dd ${dd.cls}">${dd.text}</span></button></li>`;
  };
  const all = [...visibleItems(), ...versions];
  const ending = all.filter((it) => Date.parse(it.start) <= now && now < Date.parse(it.end) && Date.parse(it.end) - now < 7 * DAY)
    .sort((a, b) => Date.parse(a.end) - Date.parse(b.end));
  const starting = visibleItems().filter((it) => Date.parse(it.start) > now && Date.parse(it.start) - now < 14 * DAY)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  $('endingList').innerHTML = ending.map((it) => li(it, (i) => i.end)).join('') || '<li class="empty">7일 안에 끝나는 일정이 없어요.</li>';
  $('startingList').innerHTML = starting.map((it) => li(it, (i) => i.start)).join('') || '<li class="empty">공지된 예정 일정이 아직 없어요.</li>';

  const news = (state.game === 'limbus' && d.games.limbus?.news) || [];
  $('newsPanel').hidden = !news.length;
  $('newsList').innerHTML = news.map((n) =>
    `<li><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a><time>${full(n.time)}</time></li>`).join('');
}

function renderDetail() {
  const el = $('detail');
  const it = state.data.items.find((i) => i.id === state.selected);
  el.classList.toggle('open', !!it);
  if (!it) {
    el.style.removeProperty('--gc');
    el.innerHTML = '<h3 class="sec">상세</h3><p class="hint">막대나 목록을 누르면 기간과 남은 시간이 여기에 떠요.</p>';
    return;
  }
  const now = Date.now(), s = Date.parse(it.start), e = Date.parse(it.end);
  const left = now >= e ? '끝난 일정이에요' : now < s ? `${span(s - now)} 뒤 시작` : `${span(e - now)} 남음`;
  const pct = Math.min(100, Math.max(0, (now - s) / (e - s) * 100));
  el.style.setProperty('--gc', `var(--${it.game})`);
  el.innerHTML = `<button class="x" type="button" aria-label="닫기">×</button>`
    + (it.img ? `<img src="${esc(it.img)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : '')
    + `<span class="dg">${GAME_SHORT[it.game]}</span><span class="dt">${TYPES[it.type]}${it.sub ? ' · ' + esc(it.sub) : ''}</span>`
    + `<h3>${esc(it.title)}</h3>${it.note ? `<p class="note">${esc(it.note)}</p>` : ''}`
    + `<p class="when">${it.allDay ? md(s) : `${full(s)} ~ ${full(e)}`}</p>`
    + `<div class="left">${left}</div><div class="prog"><i style="width:${pct}%"></i></div>`
    + (it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">공지 원문 보기</a>` : '');
}

// ── 누르기 ──
document.addEventListener('click', (ev) => {
  const tab = ev.target.closest('.tab');
  if (tab) { state.game = tab.dataset.game; state.selected = null; state.pk.open = null; saveFilter(); return render(); }
  const open = ev.target.closest('[data-pkopen]');
  if (open) {
    // 팩을 열 때 보던 자리를 기억했다가, 목록으로 돌아오면 그 자리로 되돌린다
    const box = $('packs'), id = open.dataset.pkopen;
    if (id) { state.pk.back = [box.scrollTop, window.scrollY]; state.pk.open = id; loadGifts(); }
    else state.pk.open = null;
    renderPacks();
    if (id) { box.scrollTop = 0; if (box.getBoundingClientRect().top < 0) box.scrollIntoView(); }
    else { box.scrollTop = state.pk.back?.[0] || 0; window.scrollTo(0, state.pk.back?.[1] || 0); }
    return;
  }
  const pk = ev.target.closest('[data-pk]');
  if (pk) {
    const kind = pk.dataset.pk, v = pk.dataset.v;
    if (kind === 'floor') state.pk.floor = Number(v) || null;
    else state.pk[kind] = v;
    if (kind === 'mode') state.pk.floor = null;
    return renderPacks();
  }
  const chip = ev.target.closest('.chip');
  if (chip) {
    const key = chip.dataset.key;
    state.types.has(key) ? state.types.delete(key) : state.types.add(key);
    saveFilter();
    return render();
  }
  if (ev.target.closest('.detail .x')) { state.selected = null; return render(); }
  const pick = ev.target.closest('[data-id]');
  if (pick) {
    const id = pick.dataset.id;
    // 옆 목록은 세 게임을 다 보여 주므로, 누르면 그 게임 탭으로 넘어간다
    if (id.startsWith('version:')) { state.game = id.slice(8); saveFilter(); return render(); }
    state.selected = state.selected === id && pick.classList.contains('bar') ? null : id;
    const it = state.data.items.find((i) => i.id === id);
    if (it && it.game !== state.game) { state.game = it.game; saveFilter(); }
    render();
    if (!pick.classList.contains('bar')) {
      document.querySelector(`.bar[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
});
$('goNow').addEventListener('click', goNow);
$('pkSearch').addEventListener('input', (ev) => { state.pk.q = ev.target.value.trim().toLowerCase(); renderPackGrid(); });
window.addEventListener('resize', () => state.data && state.game !== PACKS && renderTimeline());

load();
setInterval(() => state.data && render(), 60e3);   // 남은 시간·지금 선 갱신
setInterval(load, 10 * 60e3);                      // 새 일정 파일 확인
