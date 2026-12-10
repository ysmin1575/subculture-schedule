# 림버스 컴퍼니 세부 일정 채우기 (매주)

림버스 컴퍼니의 추출·이벤트 기간은 스팀 공지의 **그림 안에** 적혀 있어서 수집기(`collect.mjs`)가 읽지 못한다.
그래서 매주 Claude가 공지 그림을 직접 읽고 `limbus-details.json`을 채운다. 이 문서가 그 방법이다.

## 1. 공지 목록 받기

```
https://store.steampowered.com/events/ajaxgetadjacentpartnerevents/?appid=1973530&count_before=0&count_after=30&l=koreana&lang_list=4_0
```

- `events[].announcement_body` 안의 `gid`, `headline`(한국어 제목), `posttime`, `body`를 쓴다.
- gid는 반드시 `announcement_body.gid`를 쓴다. `events[].gid`는 끝자리가 다른 별개의 값이고, 수집기는 `announcement_body.gid`로 맞춰 본다.
- 읽을 공지: 최근 3주 안에 올라온 것 중 제목에 **"정기 업데이트 안내"**, **"신규 콘텐츠"**, **"신규 인격, E.G.O 정보 안내"**, **"발푸르기스의 밤"**, **"시즌"** 이 들어간 것.
- `limbus-details.json`의 `coveredNotices`에 이미 있는 `gid`는 건너뛴다. 단 `posttime`보다 `updatetime`이 뒤라면(공지가 수정됨) 다시 읽는다.

## 2. 그림 읽기

- `body` 안의 `{STEAM_CLAN_IMAGE}/43587230/파일.png`는 `https://clan.akamai.steamstatic.com/images/43587230/파일.png`로 바꿔서 받는다.
- 그림은 작업 폴더가 아니라 임시 폴더에 받는다. 다 읽으면 지운다.
- 그림을 하나씩 직접 보고, **날짜와 시각이 적힌 일정**만 뽑는다.

## 3. 무엇을 적나

`limbus-details.json`의 모양:

```json
{
  "filledAt": "2026-12-10T15:00:00+09:00",
  "coveredNotices": ["읽은 공지 gid", "..."],
  "info": { "label": "지금 시즌 이름 (공지에서 확인한 경우만)", "end": "시즌 종료 시각 또는 null" },
  "items": [
    {
      "type": "banner",
      "title": "추출 이름 또는 일정 이름 (공지에 적힌 한국어 그대로)",
      "start": "2026-12-10T12:00:00+09:00",
      "end": "2026-12-24T10:00:00+09:00",
      "note": "확률 상승 인격·E.G.O 등 한 줄 (선택)",
      "source": "근거 공지 gid"
    }
  ],
  "unsure": ["그림에서 읽기 애매했던 것, 사람이 확인할 것"]
}
```

`type`은 다섯 가지 중 하나:

| type | 뜻 | 예 |
|---|---|---|
| `banner` | 추출(뽑기) | 대상 추출, 발푸르기스의 밤 추출 |
| `event` | 기간 한정 이벤트·스토리 | 이벤트 스테이지, 출석 이벤트, 보상 교환 기간 |
| `update` | 점검·업데이트 | 정기 점검 (시작~종료 시각) |
| `challenge` | 기간이 있는 전투 콘텐츠 | 굴절철도, 거울 던전 시즌 |
| `shop` | 패스·상품 판매 기간 | 림버스 패스, 패키지 |

## 4. 규칙

1. **그림에서 본 것만 적는다.** 기간이 안 적혀 있으면 넣지 않는다. 짐작으로 종료일을 만들지 않는다.
2. 시각은 공지에 적힌 KST 그대로 `+09:00`을 붙인다. 종료 시각이 없는 일정은 넣지 않고 `unsure`에 적는다.
   본문에는 "정기 업데이트 전"이라고만 있고 공지 속 게임 화면 캡처에 시각이 보이면 그 시각을 써도 된다. 이때는 `note`에 본문 표현을 함께 적고 `unsure`에도 남긴다.
3. 이름은 공지의 한국어 표기를 그대로 쓴다. 번역하거나 줄이지 않는다.
4. 같은 일정이 이미 있으면(제목과 시작이 같음) 새로 넣지 않고, 달라진 값만 고친다.
5. 끝난 지 14일이 넘은 항목은 지운다. `coveredNotices`도 6주 넘은 gid는 지운다.
6. 다 채웠으면 `node collect.mjs`를 돌려 `site/data/schedule.json`에 반영되는지 확인한다.
   그다음 `limbus-details.json`만 커밋해서 올린다(`git add limbus-details.json` → `git commit` → `git push`). 올리면 GitHub가 사이트를 다시 만든다. 다른 파일은 함께 올리지 않는다. (2026-12-10 사용자 허용)
7. 읽기 애매한 것은 틀린 값을 넣느니 `unsure`에 남긴다.
