// 테마팩별 기프트 문서(유수민이 모아 둔 「테마팩 기프트」 폴더) → site/packs-gifts.json
//
//   node tools/packs-gifts-build.mjs "<…/테마팩 기프트>"
//
// 폴더 안의 「테마팩/번호 이름.md」 128개를 읽는다. 문서마다 세 구역이 있다:
//   전용 · 보상 기프트 / 기프트 풀(키워드별) / 이벤트별 기프트
// 결과 모양:
//   gifts: { "9423": "깨진 안경" }
//   packs: { "1012": { special: [[9423, "전용", "하드 (하드 1~5층부터)"]], pool: [["화상", [9003, …]]], events: [["지네사도", "공통", [9041]]] } }
// 그림은 따로 tools/shrink-images.py 로 줄여 site/gifts-img/번호.webp 에 넣는다.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const src = process.argv[2];
if (!src) throw new Error('기프트 폴더 경로를 적어 주세요');
const OUT = new URL('../site/packs-gifts.json', import.meta.url);

const GIFT = /\[([^\]]+)\]\(\.\.\/기프트%20사진\/(\d+)%20/g;   // [이름](../기프트 사진/번호 이름.webp)
const gifts = {};
const refs = (text) => [...text.matchAll(GIFT)].map(([, name, id]) => { gifts[id] = name; return Number(id); });
const cells = (line) => line.split('|').slice(1, -1).map((c) => c.trim());

const packs = {};
const problems = [];
for (const file of (await readdir(join(src, '테마팩'))).sort()) {
  const id = (file.match(/^(\d+) .+\.md$/) || [])[1];
  if (!id) continue;
  const pack = { special: [], pool: [], events: [] };
  let section = '', expectPool = 0, expectEvents = 0, keyword = null;
  for (const line of (await readFile(join(src, '테마팩', file), 'utf8')).split(/\r?\n/)) {
    let m;
    if (line.startsWith('## ')) {
      section = line.startsWith('## 전용') ? 'special' : line.startsWith('## 기프트 풀') ? 'pool' : line.startsWith('## 이벤트별') ? 'events' : '';
      if ((m = line.match(/^## 기프트 풀 \((\d+)\)/))) expectPool = Number(m[1]);
      if ((m = line.match(/^## 이벤트별 기프트 \((\d+)개 이벤트\)/))) expectEvents = Number(m[1]);
    } else if (section === 'pool' && (m = line.match(/^### (.+) \((\d+)\)$/))) {
      keyword = [m[1], [], Number(m[2])];
      pack.pool.push(keyword);
    } else if (line.startsWith('|') && !/^\|\s*(:?-+:?\s*\|)+\s*$/.test(line)) {
      const c = cells(line);
      if (section === 'special' && c.length === 4 && c[0] !== '사진') {
        const [gift] = refs(c[1]);
        if (gift) pack.special.push([gift, c[2], c[3] === '—' ? '' : c[3]]);
        else problems.push(`${file}: 전용·보상 줄을 못 읽음`);
      } else if (section === 'pool' && keyword && c[0] !== '기프트') {
        keyword[1].push(...refs(line));
      } else if (section === 'events' && c.length === 3 && c[0] !== '이벤트') {
        pack.events.push([c[0].replace(/^\[([^\]]+)\]\(.*\)$/, '$1'), c[1], refs(c[2])]);
      }
    }
  }
  // 문서 제목에 적힌 개수와 실제로 읽은 개수가 맞는지
  for (const [name, list, expect] of pack.pool) if (list.length !== expect) problems.push(`${file}: ${name} ${list.length}개 읽음 (문서에는 ${expect})`);
  const poolTotal = pack.pool.reduce((n, k) => n + k[1].length, 0);
  if (poolTotal !== expectPool) problems.push(`${file}: 기프트 풀 ${poolTotal}개 읽음 (문서에는 ${expectPool})`);
  if (pack.events.length !== expectEvents) problems.push(`${file}: 이벤트 ${pack.events.length}개 읽음 (문서에는 ${expectEvents})`);
  pack.pool = pack.pool.map(([name, list]) => [name, list]);
  packs[id] = pack;
}

if (problems.length) { console.error(problems.join('\n')); throw new Error(`문서와 안 맞는 곳 ${problems.length}군데 — 파일을 쓰지 않음`); }
await writeFile(OUT, JSON.stringify({ gifts, packs }));
console.log(`팩 ${Object.keys(packs).length}개 · 기프트 ${Object.keys(gifts).length}종 → site/packs-gifts.json`);
