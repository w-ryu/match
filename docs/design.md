# match — 호감도 투표·커플 매칭 웹서비스 설계 문서 v0.1

> 상태: 초안 (구현 전 확인용)
> 기준 문서: 「호감도 선택 순위 동적 설정 요구사항 추가」
> 기존 설계 문서가 없어서 기본 흐름(이벤트 상태, 입장, 결과 발표)은 추가 요구사항에서 역산해 정했습니다. 역산한 부분은 **[가정]**으로 표시했습니다.

---

## 0. 기술 스택

| 영역 | 선택 | 이유 |
|---|---|---|
| 언어 | TypeScript (전 구간) | 점수·매칭 로직을 서버/클라이언트가 같은 타입으로 공유 |
| 구조 | npm workspaces 모노레포 | `shared` 패키지를 단일 기준 로직으로 사용 |
| 백엔드 | Node.js + Express | |
| DB | PostgreSQL (운영: Railway) / PGlite (로컬·테스트) | CHECK 제약, 트리거, `SELECT … FOR UPDATE`, JSONB(이력). PGlite는 npm으로 설치되는 WASM PostgreSQL이라 로컬에 DB 설치가 필요 없음 |
| 배포 | 웹: Vercel / API·DB: Railway | Vercel rewrite로 `/api/*`를 Railway로 전달 → 브라우저 기준 같은 도메인, 쿠키 SameSite=Lax 유지 |
| 쿼리 | Kysely + SQL 마이그레이션 | 트랜잭션·락을 SQL 그대로 제어, 타입 안전 |
| 검증 | zod | 요청 스키마를 shared에 두고 서버·클라이언트가 공유 |
| 프론트 | React + Vite + TanStack Query + Tailwind | |
| 테스트 | Vitest (+ Supertest, 테스트용 Postgres) | |

```
match/
├─ packages/shared/        # 점수·매칭·인기투표 순수 함수, 타입, zod 스키마
│  └─ src/{scoring,matching,popularity,schemas,types}.ts
├─ apps/server/            # Express API
│  ├─ migrations/          # SQL 마이그레이션
│  └─ src/{routes,services,repositories,middleware}/
├─ apps/web/               # React (손님 화면 + 관리자 화면)
│  └─ src/{guest,admin,components}/
└─ docs/design.md
```

**원칙:** 계산은 항상 서버에서 하고(요구사항 4), `shared`의 함수는 서버가 사용합니다. 클라이언트는 UI 표시(예: "1순위 = 5점" 안내)에만 같은 함수를 씁니다.

---

## 1. 도메인 개념

| 용어 | 정의 |
|---|---|
| 이벤트(Event) | 한 번의 매칭 행사. 설정과 상태를 가짐 |
| 참여자(Participant) | 이벤트에 입장한 손님. 이벤트 안에서 고유한 **참여 번호**(1~20)를 가짐 |
| 활성 참여자 | `is_active = true`인 참여자. 투표 대상·투표 주체가 될 수 있음 |
| 투표지(Ballot) | 한 참여자가 제출한 순위 목록. `votes` 테이블의 행 여러 개로 표현 |
| 최대 선택 순위(maxRank) | 이벤트별 설정. 손님이 고를 수 있는 최대 순위 수 |
| 인기투표 수상 인원 | 고정값 3 (`POPULARITY_AWARD_COUNT`). maxRank와 무관 |

**[가정]** 성별 구분 없이 모든 활성 참여자가 서로를 선택할 수 있습니다. (요구사항에 성별 규칙이 없음. 필요하면 9장 결정사항 참고)

---

## 2. 이벤트 상태 흐름

```
 DRAFT ──open──▶ OPEN ──startVoting──▶ VOTING ──closeVoting──▶ CLOSED ──publish──▶ PUBLISHED
 (준비)        (입장 대기)            (투표 중)               (마감·결과 계산)      (결과 발표)
   ▲                                     │                        │                    │
   └────────────── resetVoting (확인 필요, 투표·결과 전부 삭제) ◀──┴────────────────────┘
```

| 상태 | 설정 변경 | 입장 | 투표 제출 |
|---|---|---|---|
| DRAFT | 가능 | 불가 | 불가 |
| OPEN | 가능 | 번호 등록 가능, 손님 화면은 "곧 투표가 시작돼요" | 불가 |
| VOTING | **불가** | 손님이 번호 선택(claim), 늦게 온 손님 번호 추가 가능 | 가능 (다시 투표는 관리자 해제 후) |
| CLOSED | 불가 | 불가 | 불가 |
| PUBLISHED | 불가 | 불가 | 불가 |

- **startVoting 검증:** 활성 참여자 수 `n ≥ 2` 이고 `maxRank ≤ n - 1`. 실패하면 `422 MAX_RANK_EXCEEDS_ACTIVE` 와 현재 `n`, 허용 최대값을 응답.
- **closeVoting:** 같은 트랜잭션에서 매칭·인기투표 결과를 계산해 스냅샷으로 저장.
- **resetVoting:** VOTING / CLOSED / PUBLISHED에서 가능. `votes`, `match_results`, `popularity_*`를 삭제하고 DRAFT로 전환. 참여자와 참여 번호는 유지. 요청 본문에 `confirm: true`가 없으면 거부(화면의 확인 대화상자와 별개로 서버에서도 확인).
- 모든 상태 전이·설정 변경·초기화는 `event_audit_logs`에 기록.

---

## 3. 설정 규칙

| 항목 | 범위 | 기본값 |
|---|---|---|
| `max_participants` | 2 ~ 20 | 20 **[가정]** |
| `max_selection_rank` | 1 ~ (`max_participants` − 1) | `min(3, max_participants − 1)` |

- 설정 저장 시 검증: `1 ≤ maxRank ≤ maxParticipants − 1`, 그리고 `maxParticipants ≥ 현재 입장한 참여자 수`.
- `maxParticipants`를 낮춰서 `maxRank`가 범위를 넘으면 **자동 보정하지 않고 거부**합니다. 관리자가 두 값을 함께 고치도록 화면에서 안내.
- 저장 시점 검증(설정 인원 기준)과 투표 시작 시점 검증(실제 활성 인원 기준)은 별개입니다. 예: 정원 10명·maxRank 5로 저장했지만 실제 4명만 활성이면 투표 시작이 막힘.

---

## 4. 점수 계산 (shared/scoring.ts)

요구사항의 공식을 그대로 사용합니다. 순위별 점수표를 하드코딩하지 않습니다.

```ts
export function calculateRankScore(rank: number, maxRank: number): number {
  if (!Number.isInteger(rank) || !Number.isInteger(maxRank) ||
      maxRank < 1 || rank < 1 || rank > maxRank) {
    throw new Error("Invalid rank");
  }
  return maxRank - rank + 1;
}

/** 선택하지 않은 경우(rank 없음) 0점 */
export function scoreOrZero(rank: number | null, maxRank: number): number {
  return rank === null ? 0 : calculateRankScore(rank, maxRank);
}
```

---

## 5. 커플 매칭 (shared/matching.ts) — Greedy

### 입력
- `maxRank`, 활성 참여자 ID 목록, 투표 행 목록 `{voterId, targetId, rank}`, 이벤트 `randomSeed`

### 절차
1. 활성 참여자끼리의 투표만 남긴다.
2. **상호 선택 쌍**만 후보로 만든다: A→B, B→A가 모두 있는 `{A, B}` (A < B로 정규화해 중복 제거).
3. 후보별 값 계산
   - `matchScore = score(rankAB) + score(rankBA)`
   - `bestRank = min(rankAB, rankBA)` (작을수록 높은 순위)
   - `tieKey = cyrb53(randomSeed + ":" + A + ":" + B)` — 쌍마다 고정된 값 (브라우저·Node 공용 순수 JS 해시. shared를 웹에서도 import하므로 `node:crypto`를 쓰지 않음. 해시가 겹치면 참여자 ID로 최종 비교)
4. 정렬: `matchScore` 내림차순 → `bestRank` 오름차순 → `tieKey` 오름차순
5. 앞에서부터 보면서 두 사람 모두 아직 매칭되지 않았으면 확정. 이미 매칭된 사람이 포함된 후보는 건너뜀.

정렬 후 한 번 훑는 방식은 요구사항의 "최상위 확정 → 관련 후보 제외 → 반복"과 결과가 같고 O(E log E)입니다.

### 참고: 동점 규칙의 의미
점수 합이 같으면 두 순위의 합도 같습니다(`score = maxRank − rank + 1`이므로). 그 상태에서 `bestRank`까지 같으면 두 순위의 조합 자체가 같습니다. 그래서 3번째 규칙 다음에는 바로 랜덤 시드 단계로 가는 것이 맞습니다.

### randomSeed
- 이벤트 생성 시 32바이트 랜덤 값으로 만들어 `events.random_seed`에 저장. 초기화해도 유지 **[가정]**.
- 쌍 단위 해시를 쓰기 때문에 후보 목록의 순서나 DB 조회 순서가 결과에 영향을 주지 않음 → 재계산해도 같은 결과.

---

## 6. 인기투표 (shared/popularity.ts)

참여자별로 계산:
- `rankCounts[r]` (r = 1 ~ maxRank): r순위로 받은 표 수
- `totalVotes = Σ rankCounts[r]`
- `weightedScore[r] = rankCounts[r] × score(r)`
- `totalScore = Σ weightedScore[r]`

정렬: `totalScore` 내림차순 → `rankCounts[1]` 내림차순 → … → `rankCounts[maxRank]` 내림차순.
모든 값이 같으면 **공동 순위**(표준 경쟁 순위: 1, 1, 3 …).

수상: `POPULARITY_AWARD_COUNT = 3` (maxRank와 분리된 상수)
- **[가정]** `최종 순위 ≤ 3` 인 참여자 전원 수상. 그래서 공동 순위가 있으면 수상자가 3명을 넘을 수 있음 (예: 1, 2, 3, 3 → 4명).
- **[가정]** `totalScore = 0`인 참여자는 순위는 매기되 수상에서 제외.

---

## 7. 데이터베이스 (PostgreSQL)

> 실제 스키마는 `apps/server/migrations/001_init.sql`이 기준입니다. 구현하면서 바뀐 점:
> - ID는 `BIGSERIAL` 대신 `INTEGER GENERATED ALWAYS AS IDENTITY` (규모상 충분하고, pg·PGlite 모두 JS number로 반환)
> - `votes`, `ballots`, `match_results`, `popularity_results`에 `(event_id, participant_id)` 복합 FK → 다른 이벤트 참여자를 DB가 차단
> - 트리거 실행 순서: BEFORE 트리거가 CHECK보다 먼저 실행되므로, 20순위 투표는 트리거(`RANK_EXCEEDS_MAX`)에서 먼저 막힘

```sql
CREATE TYPE event_status AS ENUM ('DRAFT','OPEN','VOTING','CLOSED','PUBLISHED');

CREATE TABLE events (
  id                 BIGSERIAL PRIMARY KEY,
  name               TEXT NOT NULL,
  entry_code         TEXT NOT NULL UNIQUE,          -- 손님 입장 링크/QR용
  status             event_status NOT NULL DEFAULT 'DRAFT',
  max_participants   SMALLINT NOT NULL DEFAULT 20
                     CHECK (max_participants BETWEEN 2 AND 20),
  max_selection_rank SMALLINT NOT NULL DEFAULT 3,
  random_seed        TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_max_rank
    CHECK (max_selection_rank BETWEEN 1 AND max_participants - 1)
);

CREATE TABLE participants (
  id          BIGSERIAL PRIMARY KEY,
  event_id    BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  number      SMALLINT NOT NULL CHECK (number BETWEEN 1 AND 20),
  nickname    TEXT,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  token_hash  TEXT NOT NULL,                        -- 손님 세션 토큰 해시
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, number),
  UNIQUE (event_id, id)                             -- votes 복합 FK용
);

CREATE TABLE votes (
  id         BIGSERIAL PRIMARY KEY,
  event_id   BIGINT NOT NULL,
  voter_id   BIGINT NOT NULL,
  target_id  BIGINT NOT NULL,
  rank       SMALLINT NOT NULL CHECK (rank BETWEEN 1 AND 19),   -- 기본 범위
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (event_id, voter_id)  REFERENCES participants(event_id, id) ON DELETE CASCADE,
  FOREIGN KEY (event_id, target_id) REFERENCES participants(event_id, id) ON DELETE CASCADE,
  CHECK (voter_id <> target_id),
  UNIQUE (event_id, voter_id, rank),       -- 같은 순위 중복 불가
  UNIQUE (event_id, voter_id, target_id)   -- 같은 사람 중복 선택 불가
);

-- 이벤트별 최대 순위 검증 (DB 방어선)
CREATE FUNCTION fn_votes_check_max_rank() RETURNS trigger AS $$
DECLARE v_max SMALLINT; v_status event_status;
BEGIN
  SELECT max_selection_rank, status INTO v_max, v_status
    FROM events WHERE id = NEW.event_id FOR SHARE;
  IF v_status <> 'VOTING' THEN
    RAISE EXCEPTION 'VOTING_NOT_OPEN' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.rank > v_max THEN
    RAISE EXCEPTION 'RANK_EXCEEDS_MAX' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_votes_check_max_rank
  BEFORE INSERT OR UPDATE ON votes
  FOR EACH ROW EXECUTE FUNCTION fn_votes_check_max_rank();

CREATE TABLE ballots (                     -- 투표 상태 표시용 (제출 여부/시각)
  event_id     BIGINT NOT NULL,
  voter_id     BIGINT NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, voter_id),
  FOREIGN KEY (event_id, voter_id) REFERENCES participants(event_id, id) ON DELETE CASCADE
);

CREATE TABLE match_results (
  id            BIGSERIAL PRIMARY KEY,
  event_id      BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  participant_a BIGINT NOT NULL,
  participant_b BIGINT NOT NULL,
  rank_a_to_b   SMALLINT NOT NULL,
  rank_b_to_a   SMALLINT NOT NULL,
  match_score   SMALLINT NOT NULL,
  match_order   SMALLINT NOT NULL,          -- 확정 순서
  max_rank_used SMALLINT NOT NULL,          -- 계산 당시 maxRank 스냅샷
  UNIQUE (event_id, participant_a),
  UNIQUE (event_id, participant_b)
);

CREATE TABLE popularity_results (
  event_id       BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  participant_id BIGINT NOT NULL,
  total_votes    SMALLINT NOT NULL,
  total_score    INTEGER  NOT NULL,
  final_rank     SMALLINT NOT NULL,
  is_awarded     BOOLEAN  NOT NULL,
  max_rank_used  SMALLINT NOT NULL,
  PRIMARY KEY (event_id, participant_id)
);

CREATE TABLE popularity_rank_counts (       -- 순위별 득표수 (고정 컬럼 없음)
  event_id       BIGINT NOT NULL,
  participant_id BIGINT NOT NULL,
  rank           SMALLINT NOT NULL CHECK (rank BETWEEN 1 AND 19),
  vote_count     SMALLINT NOT NULL,
  weighted_score INTEGER  NOT NULL,
  PRIMARY KEY (event_id, participant_id, rank),
  FOREIGN KEY (event_id, participant_id)
    REFERENCES popularity_results(event_id, participant_id) ON DELETE CASCADE
);

CREATE TABLE event_audit_logs (
  id         BIGSERIAL PRIMARY KEY,
  event_id   BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  action     TEXT NOT NULL,     -- SETTINGS_CHANGED | STATUS_CHANGED | VOTING_RESET | PARTICIPANT_TOGGLED
  actor      TEXT NOT NULL,     -- 관리자 식별자
  before     JSONB,
  after      JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**JSONB 대신 `popularity_rank_counts` 테이블을 고른 이유:** 순위 범위를 CHECK로 막을 수 있고, 관리자 화면의 순위별 컬럼을 일반 쿼리로 바로 만들 수 있습니다. JSONB는 이력(before/after)처럼 구조가 자유로운 곳에만 씁니다.

### 트랜잭션·락 규칙
| 작업 | 이벤트 행 락 | 이유 |
|---|---|---|
| 투표 제출 | `FOR SHARE` | 제출끼리는 동시에 진행, 상태 변경과는 직렬화 |
| 설정 변경 / 상태 전이 / 초기화 | `FOR UPDATE` | 진행 중인 제출이 끝난 뒤에 실행됨 |

→ "투표 시작 직후 설정 변경" 이나 "초기화 도중 제출" 같은 경쟁 상태가 생기지 않습니다.

---

## 8. 투표 제출 규칙 (서버)

요청 본문은 **순서가 있는 배열**입니다. 순위는 서버가 `index + 1`로 붙이므로 중간 순위가 빌 수 없습니다.

```json
PUT /api/guest/ballot
{ "targetNumbers": [12, 7, 3] }     // 참여 번호. 12번 = 1순위, 7번 = 2순위, 3번 = 3순위
```
손님 API는 내부 참여자 ID 대신 참여 번호를 씁니다(화면에 보이는 값이고, 이벤트 안에서 고유). 서버가 번호를 ID로 바꿔 저장합니다.

트랜잭션 안에서 검증:
1. 이벤트 `FOR SHARE` 락, `status = VOTING`
2. 투표자가 활성 상태
3. `1 ≤ targetIds.length ≤ maxRank`
4. 중복 없음, 자기 자신 없음
5. 모든 대상이 같은 이벤트의 활성 참여자
6. 기존 투표 삭제 → 새 행 삽입 → `ballots` upsert

오류 코드: `VOTING_NOT_OPEN`, `EMPTY_BALLOT`, `RANK_EXCEEDS_MAX`, `DUPLICATE_TARGET`, `SELF_VOTE`, `INACTIVE_TARGET`

---

## 9. API

### 관리자 (`/api/admin`, 관리자 세션 필요)
| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/unlock` | 4자리 PIN(`ADMIN_PIN`) → 토큰 발급. 토큰은 브라우저 메모리에만 두고 `Authorization: Bearer`로 전송 → **관리자 화면을 열 때마다(새로고침·새 탭) 잠금 화면**. 같은 IP 5회 실패 또는 전체 10분 내 20회 실패 시 5분 잠금 |
| GET/POST | `/events` | 목록 / 생성 |
| GET | `/events/:id` | 상세 (설정, 상태, 활성 인원, 허용 maxRank) |
| PATCH | `/events/:id/settings` | `{maxParticipants?, maxSelectionRank?}` — DRAFT/OPEN만 |
| POST | `/events/:id/open` | DRAFT → OPEN |
| POST | `/events/:id/voting/start` | OPEN → VOTING (활성 인원 검증) |
| POST | `/events/:id/voting/close` | VOTING → CLOSED (+결과 계산) |
| POST | `/events/:id/results/publish` | CLOSED → PUBLISHED |
| POST | `/events/:id/voting/reset` | `{confirm: true}` → DRAFT |
| GET | `/events/:id/participants` | 참여자 목록 |
| PATCH | `/events/:id/participants/:pid` | `{isActive}` |
| GET | `/events/:id/votes` | 투표 현황 (`maxRank` + 참여자별 순위 배열 + 상태) |
| GET | `/events/:id/results` | 매칭 + 인기투표 |
| GET | `/events/:id/audit-logs` | 변경·초기화 이력 |

### 손님 (매장 공용 폰·태블릿)
입장 코드·QR 없이, 사이트 첫 화면(`/`)이 곧 번호판입니다. 번호는 관리자가 등록하고 손님은 자기 번호를 고릅니다.

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/current` | 현재 이벤트(준비가 아닌 가장 최근 이벤트)와 번호판: 활성 번호 + 선택 여부 |
| POST | `/api/events/:id/claim` | `{ number }` 내 번호 고르기 (투표 중에만). 이 기기에 손님 쿠키 발급. 이미 선택된 번호는 `NUMBER_TAKEN` |
| POST | `/api/guest/leave` | 다음 손님에게 넘기기: 기기의 쿠키만 삭제 (번호는 계속 선택됨) |
| GET | `/api/guest/me` | 투표 화면 데이터: `maxSelectionRank`, 고를 수 있는 번호, 내 투표 |
| PUT | `/api/guest/ballot` | 투표 제출 |

관리자 번호 관리: `POST /admin/events/:id/participants {numbers}`(등록), `DELETE …/:pid`(투표 시작 전·미선택 번호만), `POST …/:pid/release`(해제: 다시 고를 수 있게, 이전 투표는 유지), `PATCH …/:pid {isActive}`.

공용 기기 개인정보: 제출 → 완료 화면 8초 → 자동으로 번호판. 투표 화면 90초 무입력 시에도 번호판으로. 앞 손님 선택이 다음 손님에게 보이지 않게 쿠키와 화면 캐시를 모두 지움.

**[가정]** 실시간 갱신은 처음에는 3초 폴링(TanStack Query `refetchInterval`), 필요하면 SSE로 교체.

---

## 10. 화면

### 손님 투표 화면
```
┌──────────────────────────────┐
│ 내 번호 7        선택 2 / 5   │
├──────────────────────────────┤
│ 1순위 [ 12 ] ↑ ↓ ✕           │  ← 슬롯 수 = maxSelectionRank (서버 값)
│ 2순위 [  3 ] ↑ ↓ ✕           │
│ 3순위 [ 비어 있음 ]           │
│ 4순위 [ 비어 있음 ]           │
│ 5순위 [ 비어 있음 ]           │
├──────────────────────────────┤
│ (1)(2)(3✓)(4)(5)(6)          │  ← 번호 칩 그리드
│ (7 나)(8)(9)(10)(11)(12✓)    │     auto-fill, 최소 56px
├──────────────────────────────┤
│        [ 투표 제출 ]          │  ← 1개 이상 선택 시 활성
└──────────────────────────────┘
```
- **구현 반영:** 순위가 19개까지 늘어나도 번호를 바로 고를 수 있도록 실제 화면은 **번호 칩 → 순위 슬롯** 순서(모바일), 태블릿 이상은 좌우 2열. 칩에는 선택된 순위 배지 표시.
- 번호를 누르면 다음 빈 순위에 들어가고, 다시 누르면 빠짐. 빠지면 아래 순위가 자동으로 당겨짐.
- 투표 중 누군가 비활성화되면 그 번호를 선택에서 자동으로 빼고 안내.
- ↑↓로 순위 교환. 내 번호·비활성 번호는 비활성 칩으로 표시.
- 슬롯 목록은 세로 스택이라 순위가 19개여도 가로로 넘치지 않음. 하단 제출 버튼은 `sticky`.
- 상태 관리: `selected: number[]` 배열 하나 (순서 = 순위). 슬롯 수는 `maxSelectionRank`로만 결정.

### 관리자 화면
- 이벤트 설정: 정원·maxRank 입력, 허용 범위 실시간 표시, DRAFT/OPEN 외에는 잠금 + "초기화 후 변경 가능" 안내
- 투표 현황 표: `참여 번호 | 1순위 … maxRank순위 | 투표 상태` — 컬럼은 `maxRank`로 생성
- 인기투표 결과 표: `순위 | 번호 | 총점 | 총 득표 | 1순위 득표 … maxRank순위 득표 | 수상`
- 컬럼이 많으면 표 컨테이너 가로 스크롤 + 첫 열(번호) `sticky`. 태블릿 세로 모드에서는 행 탭 시 상세 시트 표시.
- 초기화 버튼: 삭제될 항목 수(투표 N건, 매칭 M쌍)를 보여주는 확인 대화상자 → `confirm: true` 전송

---

## 10-1. 디자인 시스템 (업소 포스터 기준)

포스터의 분위기: **어두운 바, 따뜻한 간접조명, 샴페인 골드 글씨, 여백 많은 고급스러움.** 화면도 다크 테마 하나로 통일합니다. 색은 포스터 이미지에서 직접 추출한 값입니다.

### 색상 토큰
| 토큰 | 값 | 포스터에서 가져온 곳 | 용도 |
|---|---|---|---|
| `ink-950` | `#0a0502` | 실루엣 | 페이지 가장 바깥 배경 |
| `ink-900` | `#170d05` | 하단 어두운 영역 | 기본 배경 |
| `ink-800` | `#271709` | 중앙 배경 | 카드·슬롯 배경 |
| `ink-700` | `#3a2512` | 테이블 반사 | 입력창, 눌린 상태 |
| `line` | `#4c3016` | 아치 조명 테두리 | 테두리, 구분선 |
| `gold-700` | `#916039` | 중간 톤 | 비활성 골드, 보조 아이콘 |
| `gold-500` | `#ac8453` | GRAND OPENING 구분선 | 얇은 선, 보조 텍스트 강조 |
| `gold-400` | `#cf9966` | 글씨 그라디언트 하단 | 버튼 hover |
| `gold-300` | `#f2ba71` | 날짜 글씨 하이라이트 | 주 강조색, 선택된 번호, 주 버튼 |
| `cream-100` | `#f7e9d9` | 선반 조명 | 가장 밝은 글씨, 빛 번짐 |
| `fg` | `#f3e6d3` | — | 본문 (Tailwind 클래스 `text-fg`) |
| `fg-muted` | `#a88a66` | — | 보조 설명, 비활성 번호 (`text-fg-muted`) |
| `danger` | `#d9775b` | 톤을 맞춘 주황빛 빨강 | 초기화·오류 (빨간 원색은 쓰지 않음) |

**골드 글씨 그라디언트** (로고·날짜처럼 큰 제목에만):
```css
background: linear-gradient(180deg, #f7dcae 0%, #e8b06c 55%, #a9763f 100%);
-webkit-background-clip: text; color: transparent;
```

**배경 조명**: 화면 위쪽 가운데에 따뜻한 빛이 번지는 효과
```css
background:
  radial-gradient(ellipse 80% 50% at 50% 0%, rgba(242,186,113,.14), transparent 70%),
  #170d05;
```

### 글꼴
| 역할 | 글꼴 | 포스터 요소 |
|---|---|---|
| 영문 로고·제목 | Cormorant Garamond, 자간 0.35em, 대문자 | MATCH, GRAND OPENING |
| 숫자 강조 (참여 번호, 순위, 점수) | Cormorant Garamond 이탤릭 600 | 2026.12.15 |
| 한글 감성 문구 | 손글씨 계열 (후보: 나눔손글씨 펜, Gowun Batang) | "매치로 가까워졌어요" |
| 한글 본문·UI | Pretendard | — |

손글씨체는 입장 환영 문구, 매칭 결과 발표처럼 **감정적인 순간에만** 씁니다. 버튼·표·설명에는 쓰지 않습니다.

### 반복 모티프
- **다이아몬드 구분선**: 가운데 작은 마름모가 있는 얇은 골드 선 (`—◆—`). 섹션 구분에 사용.
- **양옆 선 제목**: `── GRAND OPENING ──` 형식. 화면 소제목에 사용.
- **아치**: 포스터 오른쪽 위 아치 조명. 매칭 결과 카드 윗부분을 아치 모양으로.
- **빛 번짐**: 선택된 요소에 `box-shadow: 0 0 24px rgba(242,186,113,.35)`.

### 컴포넌트 적용
| 컴포넌트 | 기본 | 선택/활성 | 비활성 |
|---|---|---|---|
| 번호 칩 | `ink-800` 배경 + `line` 테두리 + `text` 숫자 | `gold-300` 배경 + `ink-950` 숫자 + 빛 번짐 | 투명도 35%, 내 번호는 "나" 표시 |
| 순위 슬롯 | `ink-800`, 왼쪽에 이탤릭 순위 숫자(`gold-500`) | 채워지면 테두리 `gold-300` | 빈 슬롯은 점선 테두리 |
| 주 버튼 | `gold-300` 배경 + `ink-950` 글씨, 모서리 둥글게(999px) | hover `gold-400` | `ink-700` + `text-muted` |
| 보조 버튼 | 투명 + `gold-500` 테두리 | | |
| 관리자 표 | `ink-900` 행, `line` 구분선, 머리글은 영문 자간 넓게 | 행 hover `ink-800` | |

### 화면별 분위기
- **입장 화면**: 가운데 MATCH 로고(그라디언트) → 손글씨 환영 문구 → 다이아몬드 구분선 → 큰 이탤릭 참여 번호.
- **투표 화면**: 장식은 최소한으로. 정보(슬롯, 칩, 선택 수)가 먼저 보이도록.
- **결과 발표**: 아치 카드 안에 "매치로 가까워졌어요" + 상대 번호. 매칭이 안 된 경우에도 같은 톤의 차분한 문구.
- **관리자 화면**: 같은 색을 쓰되 장식(손글씨, 빛 번짐)은 빼고 정보 밀도를 높임.

### Tailwind 설정 (apps/web)
Tailwind v4를 써서 설정 파일 대신 `apps/web/src/index.css`의 `@theme`에 토큰을 정의합니다. `--color-gold-300` → `bg-gold-300`, `text-gold-300`처럼 바로 클래스가 됩니다. 골드 그라디언트 글씨(`text-gold-gradient`), 빛 번짐(`glow`), 넓은 자간(`tracking-poster`)은 `@utility`로 추가했습니다.

**대비 확인 (`ink-900` 배경 기준, 계산값):** `text` 15.6:1, `gold-300` 11.0:1, `danger` 6.1:1, `text-muted` 5.9:1, `gold-500` 5.6:1 — 모두 WCAG AA(4.5:1) 통과. 주 버튼(`gold-300` 위 `ink-950` 글씨)은 11.6:1. `gold-700`은 대비가 낮아서 글씨에는 쓰지 않고 장식에만 씁니다.

---

## 11. 테스트 계획

| 요구사항 | 테스트 위치 | 내용 |
|---|---|---|
| maxRank 1, 2, 3, 5, 7, 19 정상 작동 | shared 단위 + API 통합 | 각 값으로 점수·매칭·인기투표·제출 왕복 |
| 정원보다 큰 maxRank 설정 불가 | API + DB CHECK | 정원 5에 maxRank 5 → 422 |
| 활성 인원보다 큰 maxRank로 투표 시작 불가 | API | 정원 10/maxRank 5, 활성 4명 → 422 |
| maxRank 초과 투표 불가 | API + 트리거 | 배열 길이 초과 → 422, DB 직접 INSERT → 예외 |
| 투표 시작 후 설정 변경 차단 | API | VOTING/CLOSED/PUBLISHED에서 PATCH → 409 |
| 순위별 점수 동적 계산 | shared 단위 | 경계값, 잘못된 입력 예외 |
| 매칭 점수 정확성 | shared 단위 | 직접 계산한 기대값과 비교 |
| 높은 점수 커플부터 매칭 | shared 단위 | 겹치는 후보가 있을 때 확정 순서 |
| 동점 처리 | shared 단위 | bestRank 비교, 같은 시드 → 같은 결과, 입력 순서 섞어도 같은 결과 |
| 인기투표 점수 정확성 | shared 단위 | 순위별 득표 × 점수 합 |
| 인기투표 동점·공동 순위 | shared 단위 | 1순위 득표부터 순차 비교, 완전 동점 → 공동 |
| 수상 인원 TOP 3 유지 | shared 단위 | maxRank 1/5/7/19에서 수상 기준 3 |
| 초기화 | API 통합 | 투표·결과 삭제, 참여자 유지, 이력 기록, confirm 없으면 거부 |
| 동시성 | API 통합 | 투표 제출과 초기화를 동시에 실행해도 일관성 유지 |

추가로 shared에 **속성 기반 테스트**(fast-check)를 둡니다: 무작위 투표에서 "한 사람은 최대 한 쌍", "모든 매칭은 상호 선택", "결과가 입력 순서에 무관".

---

## 12. 결정이 필요한 사항

기본값으로 진행하되, 바꾸실 것이 있으면 알려 주세요.

1. **성별 구분** — 현재 모든 참여자가 서로 선택 가능. 남녀 매칭만 허용해야 하면 `participants.group` 컬럼과 후보 필터 추가.
2. **손님 입장 방식** — 현재 입장 링크 접속 시 번호 자동 부여. 관리자가 번호를 직접 배정하는 방식이 필요한지.
3. **투표 중 비활성화된 참여자** — 현재: 결과 계산 시 그 사람이 한 투표와 그 사람이 받은 투표를 모두 제외하고, 남은 순위의 점수는 원래 순위 그대로 계산.
4. **인기투표 공동 3위** — 현재 공동 순위 전원 수상(3명 초과 가능). 정확히 3명으로 자르려면 규칙 필요.
5. **0점 참여자 수상 제외** — 현재 제외.
6. **정원 기본값** — 현재 20.

---

## 13. 구현 순서 (단계별 확인)

1. 모노레포 스캐폴딩 + shared 패키지(점수·매칭·인기투표) + 단위 테스트
2. DB 마이그레이션 + 서버 기본 구조(이벤트·설정·상태 전이·이력)
3. 손님 입장·투표 제출 API + 통합 테스트
4. 결과 계산·발표·초기화 API
5. 손님 화면 (10-1 디자인 시스템 토큰부터 적용)
6. 관리자 화면
7. 전체 시나리오 테스트(maxRank 1/2/3/5/7/19)
