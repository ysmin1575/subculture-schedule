// 수집기: 세 게임의 공식 공지를 받아 site/data/schedule.json 하나로 정리한다.
// 실행: node collect.mjs   (Node 18 이상, 추가 설치 없음)
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const OUT = new URL('./site/data/schedule.json', import.meta.url);
const LIMBUS_DETAILS = new URL('./limbus-details.json', import.meta.url);

const WUWA_URL = 'https://aki-gm-resources-back.aki-game.net/gamenotice/G153/6eb2a235b30d05efd77bedb5cf60999e/ko.json';
const ZZZ_QUERY = 'game=nap&game_biz=nap_global&lang=ko-kr&bundle_id=nap_global&platform=pc&region=prod_gf_jp&level=60&channel_id=1&uid=1300000000';
const ZZZ_LIST = `https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/getAnnList?${ZZZ_QUERY}`;
const ZZZ_CONTENT = `https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/getAnnContent?${ZZZ_QUERY}`;
const ZZZ_CHALLENGES = 'https://api.ennead.cc/mihoyo/zenless/calendar'; // 팬이 운영하는 곳. 안 되면 건너뛴다.
const LIMBUS_URL = 'https://store.steampowered.com/events/ajaxgetadjacentpartnerevents/?appid=1973530&count_before=0&count_after=30&l=koreana&lang_list=4_0';

// ───────── 공통 도구 ─────────

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function strip(html) {
  return (html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

// 공지에 적힌 현지 시각을 표준 시각 문자열로. tz는 UTC와의 시차(시간). 24:59 같은 표기도 다음 날로 넘겨 준다.
function iso(y, mo, d, h, mi, tz = 9) {
  return new Date(Date.UTC(+y, +mo - 1, +d, +h - tz, +mi)).toISOString();
}
const msIso = (ms) => new Date(ms).toISOString();

// ───────── 명조 ─────────

const W_DATE = String.raw`(\d{4})년 ?(\d{1,2})월 ?(\d{1,2})일 ?(\d{1,2}):(\d{2})`;
const wDate = (m, i, tz) => iso(m[i], m[i + 1], m[i + 2], m[i + 3], m[i + 4], tz);

// "기간✦ 시작 ~ 끝 (한국 시간)" 을 찾는다. 시작이 "N.N 버전 업데이트 후"면 versionStart를 쓴다.
function wuwaPeriod(text, versionStart) {
  const re = new RegExp(String.raw`기간\s*✦?\s*:?\s*(?:${W_DATE}|[\d.]+ ?버전 업데이트 ?(?:이후|후))\s*~\s*${W_DATE}\s*\(?\s*(한국 시간|UTC\+8)?`);
  const m = text.match(re);
  if (!m) return null;
  const tz = m[11] === 'UTC+8' ? 8 : 9;
  const start = m[1] ? wDate(m, 1, tz) : versionStart;
  if (!start) return null;
  return { start, end: wDate(m, 6, tz) };
}

function wuwaType(title) {
  if (/튜닝/.test(title)) return 'banner';
  if (/코스튬|패키지|방송국/.test(title)) return 'shop';
  if (/이벤트|콘텐츠/.test(title)) return 'event';
  return null;
}

async function wuwa() {
  const d = await getJson(WUWA_URL);
  const seen = new Set();
  const notices = [...(d.game || []), ...(d.activity || []), ...(d.recommend || [])]
    .filter((n) => !seen.has(n.id) && seen.add(n.id));

  const items = [];
  const skipped = [];
  let version = null;

  const vn = notices.find((n) => /버전 업데이트 내용 안내/.test(n.tabTitle || ''));
  if (vn) {
    const title = vn.tabTitle.replace(/\s+/g, ' ');
    const text = strip(vn.content);
    const label = (title.match(/(\d+\.\d+) ?버전/) || [])[1] || '';
    const name = (title.match(/「([^」]+)」/) || [])[1] || '';
    const mt = text.match(new RegExp(String.raw`점검 시간\s*:?\s*${W_DATE}\s*~\s*${W_DATE}\s*\(?\s*(한국 시간|UTC\+8)?`));
    const tz = mt && mt[11] === 'UTC+8' ? 8 : 9;
    const start = mt ? wDate(mt, 6, tz) : msIso(vn.startTimeMs);
    version = { label, name, start, end: msIso(vn.endTimeMs) };
    if (mt) {
      items.push({
        id: `wuwa:${vn.id}:maint`, game: 'wuwa', type: 'update', title: `${label} 버전 업데이트 점검`,
        sub: name, start: wDate(mt, 1, tz), end: start, img: vn.tabBanner || null,
      });
    }
  }

  for (const n of notices) {
    if (n === vn) continue;
    const full = (n.tabTitle || '').replace(/\s+/g, ' ').trim();
    const type = wuwaType(full);
    if (!type) { skipped.push(`${full} (일정 아님)`); continue; }
    const text = strip(n.content);
    const period = wuwaPeriod(text, version && version.start);
    if (!period) { skipped.push(`${full} (기간 없음·상시)`); continue; }
    const bracket = full.match(/^\[([^\]]+)\]\s*(.*)$/);
    const item = {
      id: `wuwa:${n.id}`, game: 'wuwa', type,
      title: bracket ? bracket[1] : full, sub: bracket ? bracket[2] : '',
      start: period.start, end: period.end, img: n.tabBanner || null,
    };
    if (type === 'banner') {
      const up = text.match(/5성 (?:캐릭터|무기) ((?:「[^」]+」,? ?)+)/);
      if (up) item.note = '5성 ' + up[1].match(/「[^」]+」/g).map((s) => s.slice(1, -1)).join(', ');
    }
    items.push(item);
  }
  return { version, items, skipped };
}

// ───────── 젠레스 존 제로 ─────────

const Z_DATE = String.raw`(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2})(?::\d{2})?`;
const zDate = (m, i) => iso(m[i], m[i + 1], m[i + 2], m[i + 3], m[i + 4], 9); // 한국어 공지는 KST로 적혀 있다

function zzzPeriod(text, versionStart) {
  const re = new RegExp(String.raw`(?:${Z_DATE}\s*(?:\(KST\))?|[\d.]+ ?버전 업데이트 ?(?:이후|후))\s*~\s*${Z_DATE}`);
  const m = text.match(re);
  if (!m) return null;
  const start = m[1] ? zDate(m, 1) : versionStart;
  if (!start) return null;
  return { start, end: zDate(m, 6) };
}

const Z_CHALLENGE_NAMES = { shiyu_defense: '시유 방어전', deadly_assault: '위기 습격' };

async function zzz() {
  const [list, content] = await Promise.all([getJson(ZZZ_LIST), getJson(ZZZ_CONTENT)]);
  if (list.retcode !== 0 || content.retcode !== 0) throw new Error(`retcode ${list.retcode}/${content.retcode}`);

  const body = new Map();
  for (const a of [...(content.data.list || []), ...(content.data.pic_list || [])]) body.set(a.ann_id, a);
  const anns = [
    ...(list.data.list || []).flatMap((g) => g.list || []),
    ...(list.data.pic_list || []).flatMap((g) => (g.type_list || []).flatMap((t) => t.list || [])),
  ];

  const items = [];
  const skipped = [];
  let version = null;

  const read = (a) => {
    const b = body.get(a.ann_id) || {};
    return { title: strip(a.title || b.title), text: strip(b.content), img: a.banner || a.img || b.banner || null };
  };

  const va = anns.find((a) => /버전.*업데이트 공지/.test(strip(a.title)));
  if (va) {
    const { title, text, img } = read(va);
    const label = (title.match(/(\d+\.\d+) ?버전/) || [])[1] || '';
    const name = (title.match(/「([^」]+)」/) || [])[1] || '';
    const ms = text.match(new RegExp(String.raw`업데이트 시작 시간\]?\s*${Z_DATE}`));
    const hours = +(text.match(/예상 소요 시간\s*:?\s*(\d+)시간/) || [])[1] || 5;
    const me = text.match(new RegExp(String.raw`버전 종료 시각은\s*${Z_DATE}`));
    if (ms) {
      const maintStart = zDate(ms, 1);
      const start = new Date(Date.parse(maintStart) + hours * 3600e3).toISOString();
      version = { label, name, start, end: me ? zDate(me, 1) : null };
      items.push({
        id: `zzz:${va.ann_id}:maint`, game: 'zzz', type: 'update', title: `${label} 버전 업데이트 점검`,
        sub: name, start: maintStart, end: start, img,
      });
    }
  }

  for (const a of anns) {
    if (a === va) continue;
    const { title, text, img } = read(a);
    if (!title) continue;
    const name = (title.match(/「([^」]+)」/) || [])[1] || title;

    if (/기간 한정 채널/.test(title)) {
      const period = zzzPeriod(text, version && version.start);
      if (!period) { skipped.push(`${title} (기간 못 읽음)`); continue; }
      const re = /「([^」]+)」 ?변조 이벤트 이벤트 기간 동안 한정 (S급 ?(?:에이전트|W-엔진)) ?\[([^\]]+)\]/g;
      const found = [...text.matchAll(re)];
      if (!found.length) {
        items.push({ id: `zzz:${a.ann_id}`, game: 'zzz', type: 'banner', title, sub: '', ...period, img });
      }
      found.forEach((m, i) => items.push({
        id: `zzz:${a.ann_id}:${i}`, game: 'zzz', type: 'banner', title: m[1],
        sub: /W-엔진/.test(m[2]) ? 'W-엔진 채널' : '독점 채널', note: `${m[2]} ${m[3]}`, ...period, img,
      }));
      continue;
    }

    const type = /이벤트 설명/.test(title) ? 'event' : /펀드/.test(title) ? 'shop' : null;
    if (!type) { skipped.push(`${title} (일정 아님)`); continue; }
    const at = text.indexOf('이벤트 기간');
    const period = zzzPeriod(at >= 0 ? text.slice(at) : text, version && version.start);
    if (!period) { skipped.push(`${title} (기간 없음·상시)`); continue; }
    items.push({ id: `zzz:${a.ann_id}`, game: 'zzz', type, title: name, sub: type === 'shop' ? '패스' : '', ...period, img });
  }

  // 시유 방어전·위기 습격 주기는 공지에 없어서 팬 운영 자료에서 가져온다. 실패해도 나머지는 그대로 쓴다.
  try {
    const cal = await getJson(ZZZ_CHALLENGES);
    for (const c of cal.challenges || []) {
      if (!c.start_time || !c.end_time) continue;
      items.push({
        id: `zzz:ch:${c.type_name}`, game: 'zzz', type: 'challenge',
        title: Z_CHALLENGE_NAMES[c.type_name] || c.name, sub: '도전 콘텐츠 주기',
        start: msIso(c.start_time * 1000), end: msIso(c.end_time * 1000), img: null,
      });
    }
  } catch (e) {
    skipped.push(`도전 콘텐츠 주기 (보조 자료 접속 실패: ${e.message})`);
  }

  return { version, items, skipped };
}

// ───────── 림버스 컴퍼니 ─────────

async function limbus() {
  const d = await getJson(LIMBUS_URL);
  let details = { coveredNotices: [], items: [], info: null };
  try { details = { ...details, ...JSON.parse(await readFile(LIMBUS_DETAILS, 'utf8')) }; } catch { /* 아직 없음 */ }

  const posts = (d.events || []).map((e) => e.announcement_body).filter(Boolean);
  const news = posts.slice(0, 6).map((p) => ({
    title: p.headline, time: msIso(p.posttime * 1000),
    url: `https://store.steampowered.com/news/app/1973530/view/${p.gid}`,
  }));

  const items = [];
  const skipped = [];

  // 그림을 읽어 채운 세부 일정
  (details.items || []).forEach((it, i) => {
    if (!it.start || !it.end || !it.title) { skipped.push(`${it.title || '(제목 없음)'} (세부 파일에 기간 없음)`); return; }
    items.push({
      id: `limbus:d:${i}`, game: 'limbus', type: it.type || 'event', title: it.title, sub: '',
      note: it.note || undefined, start: new Date(it.start).toISOString(), end: new Date(it.end).toISOString(), img: null,
      url: it.source ? `https://store.steampowered.com/news/app/1973530/view/${it.source}` : undefined,
    });
  });

  // 아직 그림을 못 읽은 정기 업데이트 공지는 날짜만이라도 표시한다
  for (const p of posts) {
    const m = p.headline.match(/(\d{4})년 (\d{1,2})월 (\d{1,2})일 정기 업데이트 안내/);
    if (!m || (details.coveredNotices || []).includes(p.gid)) continue;
    if (Date.parse(iso(m[1], m[2], m[3], 23, 59)) < Date.now() - 2 * 86400e3) continue; // 지난 점검은 뺀다
    items.push({
      id: `limbus:n:${p.gid}`, game: 'limbus', type: 'update', title: '정기 업데이트', sub: '세부 일정 확인 전',
      note: '점검 시각과 추출·이벤트 기간은 공지 그림에 있어요.', allDay: true,
      start: iso(m[1], m[2], m[3], 0, 0), end: iso(m[1], m[2], m[3], 23, 59), img: null,
      url: `https://store.steampowered.com/news/app/1973530/view/${p.gid}`,
    });
  }

  const info = details.info && details.info.label
    ? { label: details.info.label, name: '', start: null, end: details.info.end ? new Date(details.info.end).toISOString() : null }
    : null;
  return { version: info, items, skipped, news, detailsFilledAt: details.filledAt || null };
}

// ───────── 모아서 쓰기 ─────────

const GAMES = [
  { id: 'wuwa', name: '명조: 워더링 웨이브', run: wuwa, mustHaveItems: true },
  { id: 'zzz', name: '젠레스 존 제로', run: zzz, mustHaveItems: true },
  { id: 'limbus', name: '림버스 컴퍼니', run: limbus, mustHaveItems: false },
];

let previous = { games: {}, items: [] };
try { previous = JSON.parse(await readFile(OUT, 'utf8')); } catch { /* 첫 실행 */ }

const now = new Date().toISOString();
const out = { generatedAt: now, games: {}, items: [] };

for (const g of GAMES) {
  try {
    const r = await g.run();
    if (g.mustHaveItems && !r.items.length) throw new Error('일정을 하나도 읽지 못함');
    const items = r.items.filter((it) => Date.parse(it.end) > Date.parse(it.start));
    out.games[g.id] = {
      name: g.name, ok: true, fetchedAt: now, error: null,
      version: r.version, news: r.news || [], detailsFilledAt: r.detailsFilledAt || null,
    };
    out.items.push(...items);
    console.log(`[${g.name}] 일정 ${items.length}개` + (r.version ? ` · ${r.version.label}` : ''));
    for (const s of r.skipped) console.log(`    건너뜀: ${s}`);
  } catch (e) {
    // 실패하면 지난번에 받아 둔 것을 그대로 두고, 실패했다는 표시만 남긴다
    const old = previous.games[g.id];
    out.games[g.id] = { ...(old || { name: g.name, version: null, news: [], fetchedAt: null }), ok: false, error: e.message };
    out.items.push(...previous.items.filter((it) => it.game === g.id));
    console.log(`[${g.name}] 실패: ${e.message} → 지난 자료 유지`);
  }
}

out.items.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
await mkdir(new URL('./site/data/', import.meta.url), { recursive: true });
await writeFile(OUT, JSON.stringify(out, null, 1));
console.log(`저장: site/data/schedule.json (전체 ${out.items.length}개)`);
