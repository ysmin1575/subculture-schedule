// 림버스 공지 받아 오기 — 매주 작업의 1단계
//
//   node tools/limbus-fetch.mjs              ← 매주 작업은 항상 이 모양 그대로 부른다
//   node tools/limbus-fetch.mjs --again=GID  ← 사람이 어떤 공지를 다시 읽히고 싶을 때만
//
// 하는 일: 최신 상태 받기(git pull) → 스팀 공지 목록 받기 → 아직 안 읽은 공지의 글과 그림을
// .limbus-work/ 아래에 내려받기 → 무엇을 읽어야 하는지 출력.
// 일정 파일은 건드리지 않는다. 고치고 올리는 일은 limbus-publish.mjs가 한다.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORK = join(ROOT, '.limbus-work');
const DETAILS = join(ROOT, 'limbus-details.json');
const LIST_URL = 'https://store.steampowered.com/events/ajaxgetadjacentpartnerevents/?appid=1973530&count_before=0&count_after=30&l=koreana&lang_list=4_0';
const WANT = /정기 업데이트 안내|신규 콘텐츠|신규 인격, E\.G\.O 정보 안내|발푸르기스의 밤|시즌/;
const DAY = 86400e3;
const again = new Set(process.argv.slice(2).filter((a) => a.startsWith('--again=')).map((a) => a.slice(8)));

// 윈도우에서는 인터넷 요청 뒤에 process.exit()을 부르면 Node가 죽는 일이 있어, 멈출 때는 던져서 끝까지 빠져나온다
class Stop extends Error {}
const stop = (msg) => { throw new Stop(msg); };
const git = (...args) => execFileSync('git', args, {
  cwd: ROOT, encoding: 'utf8', timeout: 90000, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
}).trim();
const kst = (sec) => new Date(sec * 1000 + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');

async function main() {
// 1. 최신 상태 받기
try { console.log(`[1] 최신 상태 받기: ${git('pull', '--ff-only').split('\n').pop()}`); }
catch (e) { stop(`git pull --ff-only 실패 — 아무것도 고치지 않았습니다.\n${e.stderr || e.message}`); }
const dirty = git('status', '--porcelain');
if (dirty) console.log(`    (알림) 저장소에 올리지 않은 변경이 있습니다. 올리기 단계는 limbus-details.json만 올립니다.\n${dirty}`);

// 2. 지금 일정 파일
let details = { filledAt: null, coveredNotices: [], items: [] };
try { details = { ...details, ...JSON.parse(readFileSync(DETAILS, 'utf8')) }; } catch { /* 아직 없음 */ }
const covered = new Set((details.coveredNotices || []).map(String));
const filledAt = details.filledAt ? Date.parse(details.filledAt) : 0;

// 3. 스팀 공지 목록
let list;
try {
  const res = await fetch(LIST_URL, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  list = await res.json();
} catch (e) { stop(`스팀 공지 목록을 못 받았습니다 (${e.message}). 기존 파일은 그대로입니다.`); }

const notices = (list.events || []).map((e) => {
  const p = e.announcement_body || {};
  return { gid: String(p.gid || ''), title: p.headline || e.event_name || '', posted: p.posttime || 0, updated: p.updatetime || 0, body: p.body || '' };
}).filter((n) => n.gid);
console.log(`[2] 스팀 공지 ${notices.length}개 받음`);

const todo = [];
for (const n of notices) {
  if (again.has(n.gid)) { todo.push({ ...n, reason: '다시 읽기(사람이 지정)' }); continue; }
  if (!WANT.test(n.title) || Date.now() - n.posted * 1000 > 21 * DAY) continue;
  if (!covered.has(n.gid)) todo.push({ ...n, reason: '아직 안 읽음' });
  else if (n.updated > n.posted && n.updated * 1000 > filledAt) todo.push({ ...n, reason: '읽은 뒤에 공지가 수정됨' });
}

rmSync(WORK, { recursive: true, force: true });
if (!todo.length) {
  console.log('\n[결과] 새로 읽을 공지 없음 — 고치거나 올릴 것이 없습니다. 올리기 명령은 부르지 않아도 됩니다.');
  return;
}

// 4. 글과 그림 내려받기
mkdirSync(WORK, { recursive: true });
const IMG = /\{STEAM_CLAN_IMAGE\}\/[\w/.-]+\.(?:png|jpe?g|gif|webp)|https:\/\/[\w.-]+\/[\w/.%-]+\.(?:png|jpe?g|gif|webp)/gi;
const out = [];
for (const n of todo) {
  const dir = join(WORK, n.gid);
  mkdirSync(dir, { recursive: true });
  const urls = [...new Set((n.body.match(IMG) || []).map((u) => u.replace('{STEAM_CLAN_IMAGE}', 'https://clan.akamai.steamstatic.com/images')))]
    .filter((u) => new URL(u).hostname.endsWith('.steamstatic.com'));
  const text = n.body.replace(/\[img[^\]]*\][^[]*\[\/img\]|\[img[^\]]*\]/gi, '\n(그림)\n').replace(/\[[^\]]+\]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  writeFileSync(join(dir, 'body.txt'), text || '(글 없음 — 그림만 있는 공지)');
  const images = [], failed = [];
  for (const [i, url] of urls.entries()) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!/^image\//.test(res.headers.get('content-type') || '')) throw new Error('그림이 아님');
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 25e6) throw new Error('너무 큼');
      const file = join(dir, `${String(i + 1).padStart(2, '0')}${url.slice(url.lastIndexOf('.')).toLowerCase()}`);
      writeFileSync(file, buf);
      images.push(file);
    } catch (e) { failed.push(`${url} (${e.message})`); }
  }
  out.push({ gid: n.gid, title: n.title, posted: kst(n.posted), updated: n.updated > n.posted ? kst(n.updated) : null, reason: n.reason, bodyFile: join(dir, 'body.txt'), images, failed });
}
writeFileSync(join(WORK, 'todo.json'), JSON.stringify({ fetchedAt: new Date().toISOString(), listGids: notices.map((n) => n.gid), notices: out }, null, 2));

// 5. 무엇을 읽어야 하는지 알려 주기
console.log(`\n[결과] 읽을 공지 ${out.length}개`);
for (const n of out) {
  console.log(`\n■ ${n.title}\n  gid ${n.gid} · 올린 때 ${n.posted} (KST)${n.updated ? ` · 수정 ${n.updated}` : ''} · ${n.reason}`);
  console.log(`  글: ${n.bodyFile}`);
  n.images.forEach((f) => console.log(`  그림: ${f}`));
  n.failed.forEach((f) => console.log(`  못 받은 그림: ${f}`));
}
if (out.some((n) => n.failed.length)) console.log('\n(주의) 못 받은 그림이 있는 공지는 읽은 목록(covered)에 넣지 마세요. 다음 주에 다시 시도됩니다.');
console.log(`\n다음 할 일: 위 글과 그림을 Read로 직접 보고, 결과를 limbus-new.json으로 써 둔 뒤 올리기 명령을 부른다.`);
console.log(`  쓸 곳: 이 세션의 스크래치패드 폴더 (없으면 ${join(WORK, 'new.json')})`);
}

try { await main(); }
catch (e) { if (!(e instanceof Stop)) throw e; console.log(`\n[멈춤] ${e.message}`); process.exitCode = 1; }
