// 림버스 컴퍼니 거울 던전 테마팩 목록 모으기 → site/data/packs.json
//
// 공식 공지에는 테마팩 목록이 없어서, 팬 사이트 「단테의 달의기억」의 도감 페이지에서
// 이름·분류·등장 층(글자 정보)만 읽어 온다. 그림은 가져오지 않는다.
// 그 사이트가 늦거나 멈췄을 때는 packs-manual.json에 손으로 적은 팩이 함께 실린다:
//   "add":  [{ "name": "팩 이름", "tier": "일반|하드", "group": "이벤트", "normal": [4, 5], "hard": [4, 5, 6, 7, 8, 9, 10], "long": false, "added": "2026-12-24" }]
//   "hide": ["목록에서 뺄 팩 이름"]
// 하드 층 번호는 1~5 하드, 6~10 평행중첩, 11~15 익스트림이다.
//
// 그림: site/packs-img/ 에 "번호.webp"(예: 1001.webp) 또는 "팩 이름.webp"(jpg·png도 됨)를 넣으면 그 팩 카드에 붙는다.
// 유수민이 모아 둔 표지(Desktop/test/림버스 테마팩/표지)를 가로 200px로 줄여 넣었다.
// 파일 이름에 못 쓰는 글자(\ / : * ? " < > |)는 빼고 적는다. 예: "1호선 : 광기" → "1호선 광기.webp"
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';

const OUT = new URL('./site/data/packs.json', import.meta.url);
const MANUAL = new URL('./packs-manual.json', import.meta.url);
const SOURCE = { name: '단테의 달의기억', url: 'https://limbus.haneuk.com/cardpacks' };
const RECHECK_HOURS = 20;   // 남의 사이트라 하루에 한 번쯤만 다시 읽는다
const readJson = async (url) => { try { return JSON.parse(await readFile(url, 'utf8')); } catch { return null; } };

// "4·5" → [4, 5], "6~10" → [6, 7, 8, 9, 10]
function floors(text) {
  const out = [];
  for (const part of text.split('·')) {
    const [a, b] = part.split('~').map(Number);
    if (!Number.isInteger(a)) continue;
    for (let n = a; n <= (Number.isInteger(b) ? b : a); n++) out.push(n);
  }
  return out;
}

function parse(html) {
  const packs = [];
  for (const chunk of html.split('<li data-glide="true"').slice(1)) {
    const cut = chunk.indexOf('</li>');
    const body = cut < 0 ? chunk : chunk.slice(0, cut);
    const id = (body.match(/href="\/cardpacks\/(\d+)"/) || [])[1];
    const name = (body.match(/aria-label="([^"]+)"/) || [])[1];
    if (!id || !name) continue;
    const lines = body.replace(/<[^>]+>/g, '\n').split('\n').map((t) => t.trim()).filter(Boolean);
    const [tier, group, where = ''] = (lines.find((t) => t.includes(' · ') && /^(일반|하드) · /.test(t)) || '').split(' · ');
    if (!group) continue;
    const pack = { id, name: name.replace(/&amp;/g, '&'), tier, group, normal: [], hard: [], long: lines.includes('장기 전투') };
    for (const seg of where.split(' / ')) {
      const m = seg.match(/^(일반|하드|평행중첩|익스트림) (.+)F$/);
      if (m) pack[m[1] === '일반' ? 'normal' : 'hard'].push(...floors(m[2]));
    }
    packs.push(pack);
  }
  return { packs, date: (html.replace(/<!-- -->/g, '').match(/데이터 (\d{4})(\d{2})(\d{2}) 기준/) || []).slice(1).join('-') || null };
}

const prev = await readJson(OUT);
const manual = (await readJson(MANUAL)) || {};
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);   // 한국 날짜
const due = !prev?.checkedAt || Date.now() - Date.parse(prev.checkedAt) > RECHECK_HOURS * 3600e3;

let packs = (prev?.packs || []).filter((p) => !p.manual);
let checkedAt = prev?.checkedAt || null, sourceDate = prev?.sourceDate || null, error = null;
if (due) {
  try {
    const res = await fetch(SOURCE.url, { headers: { 'User-Agent': 'Mozilla/5.0 (subculture-schedule)' }, signal: AbortSignal.timeout(45000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const got = parse(await res.text());
    if (got.packs.length < 100) throw new Error(`목록을 ${got.packs.length}개밖에 못 읽음 (페이지 모양이 바뀐 듯)`);
    // 처음 본 날을 기억해 둔다. 맨 처음 모을 때는 전부 원래 있던 것으로 친다.
    const seen = new Map((prev?.packs || []).map((p) => [p.id, p.firstSeen ?? null]));
    packs = got.packs.map((p) => ({ ...p, firstSeen: seen.has(p.id) ? seen.get(p.id) : (prev ? today : null) }));
    checkedAt = new Date().toISOString();
    sourceDate = got.date;
  } catch (e) { error = e.message; }
}

// 손으로 적은 것 합치기
const hide = new Set(manual.hide || []);
const names = new Set(packs.map((p) => p.name));
packs = packs.filter((p) => !hide.has(p.name));
for (const m of manual.add || []) {
  if (!m?.name || names.has(m.name) || hide.has(m.name)) continue;   // 원본에 올라오면 손으로 적은 것은 물러난다
  packs.push({ id: `m:${m.name}`, name: m.name, tier: m.tier || '일반', group: m.group || '이벤트', normal: m.normal || [], hard: m.hard || [], long: !!m.long, firstSeen: m.added || null, manual: true });
}

// 그림 붙이기
const fileKey = (name) => name.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
const imgs = new Map();
try {
  for (const f of await readdir(new URL('./site/packs-img/', import.meta.url))) {
    const hit = f.normalize('NFC').match(/^(.+)\.(webp|jpe?g|png)$/i);
    if (hit) imgs.set(hit[1], f);
  }
} catch { /* 그림 폴더가 아직 없음 */ }
packs = packs.map(({ img, ...p }) => {
  const f = imgs.get(p.id) || imgs.get(fileKey(p.name));   // "1001.webp"처럼 번호로 된 파일이 먼저
  return f ? { ...p, img: `packs-img/${encodeURIComponent(f)}` } : p;
});

await mkdir(new URL('./site/data/', import.meta.url), { recursive: true });
await writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), checkedAt, ok: !error, error, source: SOURCE, sourceDate, packs }));
console.log(`[테마팩] ${packs.length}개` + (error ? ` · 원본을 못 읽어 지난 자료 사용 (${error})` : due ? ` · 원본 다시 읽음 (원본 자료 ${sourceDate || '날짜 모름'})` : ' · 원본은 하루 안에 읽어서 건너뜀')
  + (packs.some((p) => p.manual) ? ` · 손으로 적은 것 ${packs.filter((p) => p.manual).length}개` : '')
  + ` · 그림 ${packs.filter((p) => p.img).length}개`);
