// 림버스 일정 반영하고 올리기 — 매주 작업의 2단계
//
//   node tools/limbus-publish.mjs        ← 매주 작업은 항상 이 모양 그대로 부른다
//   node tools/limbus-publish.mjs --dry  ← 사람이 시험할 때만: 검사하고 결과만 보여 준다
//
// 하는 일: limbus-new.json(이번 주에 그림에서 읽은 것)을 찾아 검사 → limbus-details.json에 합치기
// → 수집기 돌려 확인 → limbus-details.json 하나만 커밋해서 올리기 → 받아 둔 그림 지우기.
// 검사에서 하나라도 걸리면 아무것도 고치지 않고 멈춘다.
//
// limbus-new.json 모양 (covered 말고는 전부 선택):
//   {
//     "covered": ["읽은 공지 gid"],
//     "upsert":  [{ "type", "title", "start", "end", "note", "source" }],   ← 제목+시작이 같으면 고치고, 없으면 넣는다
//     "remove":  [{ "title", "start" }],                                    ← 틀린 항목 지우기
//     "info":    { "label": "시즌 이름", "end": "종료 시각 또는 null" },
//     "unsure":  ["사람이 확인할 것"],                                       ← 기존 목록 뒤에 붙는다
//     "unsureReplace": ["..."]                                              ← 주면 목록 전체를 이것으로 바꾼다
//   }
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORK = join(ROOT, '.limbus-work');
const DETAILS = join(ROOT, 'limbus-details.json');
const DRY = process.argv.includes('--dry');
const DAY = 86400e3;
const TYPES = ['banner', 'event', 'update', 'challenge', 'shop'];
const WHEN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/;

const stop = (msg) => { console.log(`\n[멈춤] ${msg}`); process.exit(1); };
const git = (...args) => execFileSync('git', args, {
  cwd: ROOT, encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
}).trim();
const key = (it) => `${it.title}\u0000${it.start}`;
const nowKst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19) + '+09:00';

// 1. 받아 오기 단계가 남긴 목록
let todo;
try { todo = JSON.parse(readFileSync(join(WORK, 'todo.json'), 'utf8')); }
catch { stop('받아 오기 단계의 기록(.limbus-work/todo.json)이 없습니다. limbus-fetch.mjs를 먼저 돌리세요.'); }
const fetchedAt = Date.parse(todo.fetchedAt);

// 2. 이번 주에 읽은 것 찾기: 작업 폴더 → 스크래치패드들 (받아 오기보다 뒤에 쓰인 것만)
const places = [join(WORK, 'new.json')];
for (const base of new Set([tmpdir(), process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Temp')].filter(Boolean))) {
  const root = join(base, 'claude', 's');
  let ids = [];
  try { ids = readdirSync(root); } catch { /* 없음 */ }
  for (const id of ids) places.push(join(root, id, 'scratchpad', 'limbus-new.json'));
}
const found = places.map((p) => { try { return { p, m: statSync(p).mtimeMs }; } catch { return null; } })
  .filter((x) => x && x.m >= fetchedAt - 1000).sort((a, b) => b.m - a.m)[0];
if (!found) stop(`이번 주에 읽은 것(limbus-new.json)을 못 찾았습니다. 스크래치패드 폴더나 ${places[0]} 에 써 주세요.`);
let fresh;
try { fresh = JSON.parse(readFileSync(found.p, 'utf8')); } catch (e) { stop(`${found.p} 를 읽지 못했습니다: ${e.message}`); }
console.log(`[1] 읽은 것: ${found.p}`);

// 3. 검사
const errs = [];
const listGids = new Set(todo.listGids || []);
const arr = (v, name) => { if (v === undefined) return []; if (!Array.isArray(v)) { errs.push(`${name}는 목록이어야 합니다`); return []; } return v; };
const coveredNew = arr(fresh.covered, 'covered').map(String);
const upsert = arr(fresh.upsert, 'upsert'), remove = arr(fresh.remove, 'remove');
const unsureAdd = arr(fresh.unsure, 'unsure'), unsureRep = fresh.unsureReplace === undefined ? null : arr(fresh.unsureReplace, 'unsureReplace');
for (const g of coveredNew) if (!/^\d+$/.test(g) || !listGids.has(g)) errs.push(`covered의 "${g}"는 지금 스팀 공지 목록에 없는 gid입니다`);
const failedGids = new Set((todo.notices || []).filter((n) => n.failed?.length).map((n) => n.gid));
for (const g of coveredNew) if (failedGids.has(g)) errs.push(`gid ${g}는 못 받은 그림이 있어서 읽은 목록에 넣을 수 없습니다`);
upsert.forEach((it, i) => {
  const at = `upsert[${i}] "${String(it?.title).slice(0, 30)}"`;
  if (!it || typeof it !== 'object') return errs.push(`${at}: 항목 모양이 아닙니다`);
  if (!TYPES.includes(it.type)) errs.push(`${at}: type은 ${TYPES.join('/')} 중 하나여야 합니다`);
  if (typeof it.title !== 'string' || !it.title.trim() || it.title.length > 200) errs.push(`${at}: title이 비었거나 너무 깁니다`);
  for (const f of ['start', 'end']) if (!WHEN.test(it[f] || '') || Number.isNaN(Date.parse(it[f]))) errs.push(`${at}: ${f}는 2026-12-10T12:00:00+09:00 모양이어야 합니다`);
  if (WHEN.test(it.start || '') && WHEN.test(it.end || '') && Date.parse(it.end) <= Date.parse(it.start)) errs.push(`${at}: 종료가 시작보다 앞입니다`);
  if (it.note !== undefined && (typeof it.note !== 'string' || it.note.length > 400)) errs.push(`${at}: note는 400자 안쪽 글이어야 합니다`);
  if (!listGids.has(String(it.source))) errs.push(`${at}: source가 지금 스팀 공지 목록의 gid가 아닙니다`);
  for (const k of Object.keys(it)) if (!['type', 'title', 'start', 'end', 'note', 'source'].includes(k)) errs.push(`${at}: 모르는 칸 "${k}"`);
});
remove.forEach((r, i) => { if (typeof r?.title !== 'string' || !WHEN.test(r?.start || '')) errs.push(`remove[${i}]: title과 start가 있어야 합니다`); });
for (const u of [...unsureAdd, ...(unsureRep || [])]) if (typeof u !== 'string' || u.length > 600) errs.push('unsure 항목은 600자 안쪽 글이어야 합니다');
if (fresh.info !== undefined && (typeof fresh.info !== 'object' || fresh.info === null || (fresh.info.end != null && !WHEN.test(fresh.info.end)))) errs.push('info는 { label, end } 모양이어야 합니다');
if (!coveredNew.length && !upsert.length && !remove.length) errs.push('covered, upsert, remove가 모두 비어 있습니다');
if (errs.length) stop(`검사에서 걸렸습니다. 아무것도 고치지 않았습니다.\n- ${errs.join('\n- ')}`);

// 4. 합치기
const before = readFileSync(DETAILS, 'utf8');
const d = { filledAt: null, coveredNotices: [], info: { label: null, end: null }, items: [], unsure: [], ...JSON.parse(before) };
const log = { 넣음: [], 고침: [], 지움: [], '끝난 지 14일 넘어 정리': [] };
const gone = new Set(remove.map(key));
d.items = d.items.filter((it) => { if (gone.has(key(it))) { log.지움.push(it); return false; } return true; });
for (const it of upsert) {
  const clean = { type: it.type, title: it.title.trim(), start: it.start, end: it.end, ...(it.note ? { note: it.note } : {}), source: String(it.source) };
  const i = d.items.findIndex((x) => key(x) === key(clean));
  if (i < 0) { d.items.push(clean); log.넣음.push(clean); }
  else if (JSON.stringify(d.items[i]) !== JSON.stringify(clean)) { d.items[i] = clean; log.고침.push(clean); }
}
d.items = d.items.filter((it) => { if (Date.now() - Date.parse(it.end) > 14 * DAY) { log['끝난 지 14일 넘어 정리'].push(it); return false; } return true; });
// 읽은 목록: 이번 것을 더하고, 스팀 목록에서 이미 사라진 옛 gid는 뺀다 (수집기는 목록에 있는 공지만 본다)
d.coveredNotices = [...new Set([...d.coveredNotices.map(String), ...coveredNew])].filter((g) => listGids.has(g));
if (fresh.info) d.info = { label: fresh.info.label ?? null, end: fresh.info.end ?? null };
d.unsure = unsureRep ?? [...new Set([...(d.unsure || []), ...unsureAdd])];
d.filledAt = nowKst();

console.log(`[2] 합친 결과: 일정 ${d.items.length}개, 읽은 공지 ${d.coveredNotices.length}개, 확인할 것 ${d.unsure.length}개`);
for (const [name, items] of Object.entries(log)) for (const it of items) console.log(`    ${name}: [${it.type}] ${it.title} | ${it.start.slice(0, 16)} ~ ${it.end.slice(0, 16)}`);
if (DRY) { console.log('\n[시험] --dry 라서 여기까지만 합니다. 고치거나 올린 것은 없습니다.'); process.exit(0); }

// 5. 쓰고, 수집기로 확인
writeFileSync(DETAILS, JSON.stringify(d, null, 2) + '\n');
let collected;
try { collected = execFileSync(process.execPath, ['collect.mjs'], { cwd: ROOT, encoding: 'utf8', timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'] }); }
catch (e) { writeFileSync(DETAILS, before); stop(`수집기가 실패해서 일정 파일을 되돌렸습니다.\n${(e.stdout || '') + (e.stderr || e.message)}`); }
const line = collected.split('\n').find((l) => l.includes('[림버스 컴퍼니]')) || '';
if (!/일정 \d+개/.test(line)) { writeFileSync(DETAILS, before); stop(`수집기 출력에 림버스 일정 수가 안 보여서 일정 파일을 되돌렸습니다.\n${collected.slice(-600)}`); }
console.log(`[3] 수집기: ${line.trim()}`);

// 6. 이 파일 하나만 올리기
const cleanup = () => { rmSync(WORK, { recursive: true, force: true }); rmSync(found.p, { force: true }); };
if (!git('status', '--porcelain', '--', 'limbus-details.json')) {
  cleanup();
  console.log('\n[결과] 일정 파일에 바뀐 것이 없어 올리지 않았습니다.');
  process.exit(0);
}
try {
  git('add', '--', 'limbus-details.json');
  git('commit', '-q', '--only', '-m', `림버스 일정 갱신 (${d.filledAt.slice(0, 10)})`, '-m', 'Co-Authored-By: Claude <noreply@anthropic.com>', '--', 'limbus-details.json');
} catch (e) { stop(`커밋 실패: ${e.stderr || e.message}`); }
try { git('push'); }
catch (e) { stop(`올리기(git push) 실패 — 다시 시도하지 않았습니다. 커밋은 이 PC에 남아 있습니다.\n${e.stderr || e.message}`); }
cleanup();
console.log(`[4] 올림: ${git('log', '-1', '--format=%h %s')}`);
console.log(`    ${git('status', '-sb').split('\n')[0]}`);
console.log('\n[결과] 성공 — limbus-details.json 하나를 올렸고, 받아 둔 그림은 지웠습니다.');
