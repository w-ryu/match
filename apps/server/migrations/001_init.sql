-- match 초기 스키마
-- ID는 INTEGER IDENTITY: 이벤트당 최대 20명 규모라 BIGINT가 필요 없고,
-- pg / PGlite 모두 JS number로 돌려받을 수 있다.

CREATE TYPE event_status AS ENUM ('DRAFT', 'OPEN', 'VOTING', 'CLOSED', 'PUBLISHED');

CREATE TABLE events (
  id                 INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name               TEXT NOT NULL,
  entry_code         TEXT NOT NULL UNIQUE,
  status             event_status NOT NULL DEFAULT 'DRAFT',
  max_participants   SMALLINT NOT NULL DEFAULT 20
                     CHECK (max_participants BETWEEN 2 AND 20),
  max_selection_rank SMALLINT NOT NULL DEFAULT 3,
  random_seed        TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_events_max_rank
    CHECK (max_selection_rank BETWEEN 1 AND max_participants - 1)
);

CREATE TABLE participants (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  number     SMALLINT NOT NULL CHECK (number BETWEEN 1 AND 20),
  nickname   TEXT,
  is_active  BOOLEAN NOT NULL DEFAULT true,
  token_hash TEXT NOT NULL UNIQUE,
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, number),
  UNIQUE (event_id, id)                -- 아래 복합 FK의 대상
);

-- 투표: 행 기반 (순위별 고정 컬럼 없음)
-- 복합 FK (event_id, voter_id) 로 "투표자·대상이 같은 이벤트 소속"을 DB가 보장
CREATE TABLE votes (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id   INTEGER NOT NULL,
  voter_id   INTEGER NOT NULL,
  target_id  INTEGER NOT NULL,
  rank       SMALLINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_votes_voter  FOREIGN KEY (event_id, voter_id)
    REFERENCES participants(event_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_votes_target FOREIGN KEY (event_id, target_id)
    REFERENCES participants(event_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_votes_rank_range CHECK (rank BETWEEN 1 AND 19),   -- 기본 범위
  CONSTRAINT chk_votes_not_self   CHECK (voter_id <> target_id),
  CONSTRAINT uq_votes_voter_rank   UNIQUE (event_id, voter_id, rank),
  CONSTRAINT uq_votes_voter_target UNIQUE (event_id, voter_id, target_id)
);

CREATE INDEX idx_votes_event_target ON votes (event_id, target_id);

-- 이벤트별 최대 순위 검증 (서버 검증 뒤의 DB 방어선)
-- 이벤트 행을 FOR SHARE로 잠가서, 검증하는 동안 설정·상태가 바뀌지 않게 한다.
CREATE FUNCTION fn_votes_check_event() RETURNS trigger AS $$
DECLARE
  v_max    SMALLINT;
  v_status event_status;
BEGIN
  SELECT max_selection_rank, status INTO v_max, v_status
    FROM events WHERE id = NEW.event_id FOR SHARE;

  IF v_status IS DISTINCT FROM 'VOTING' THEN
    RAISE EXCEPTION 'VOTING_NOT_OPEN' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.rank > v_max THEN
    RAISE EXCEPTION 'RANK_EXCEEDS_MAX' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_votes_check_event
  BEFORE INSERT OR UPDATE ON votes
  FOR EACH ROW EXECUTE FUNCTION fn_votes_check_event();

-- 투표 제출 여부 (관리자 화면 "투표 상태")
CREATE TABLE ballots (
  event_id     INTEGER NOT NULL,
  voter_id     INTEGER NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, voter_id),
  FOREIGN KEY (event_id, voter_id) REFERENCES participants(event_id, id) ON DELETE CASCADE
);

CREATE TABLE match_results (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id      INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  participant_a INTEGER NOT NULL,
  participant_b INTEGER NOT NULL,
  rank_a_to_b   SMALLINT NOT NULL,
  rank_b_to_a   SMALLINT NOT NULL,
  match_score   SMALLINT NOT NULL,
  match_order   SMALLINT NOT NULL,
  max_rank_used SMALLINT NOT NULL,      -- 계산 당시 설정 스냅샷
  FOREIGN KEY (event_id, participant_a) REFERENCES participants(event_id, id) ON DELETE CASCADE,
  FOREIGN KEY (event_id, participant_b) REFERENCES participants(event_id, id) ON DELETE CASCADE,
  CHECK (participant_a < participant_b),
  UNIQUE (event_id, participant_a),
  UNIQUE (event_id, participant_b),
  UNIQUE (event_id, match_order)
);

CREATE TABLE popularity_results (
  event_id       INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  participant_id INTEGER NOT NULL,
  total_votes    SMALLINT NOT NULL,
  total_score    INTEGER  NOT NULL,
  final_rank     SMALLINT NOT NULL,
  is_awarded     BOOLEAN  NOT NULL,
  max_rank_used  SMALLINT NOT NULL,
  PRIMARY KEY (event_id, participant_id),
  FOREIGN KEY (event_id, participant_id) REFERENCES participants(event_id, id) ON DELETE CASCADE
);

-- 순위별 득표수 (1~3순위 고정 컬럼 대신 행으로 저장)
CREATE TABLE popularity_rank_counts (
  event_id       INTEGER NOT NULL,
  participant_id INTEGER NOT NULL,
  rank           SMALLINT NOT NULL CHECK (rank BETWEEN 1 AND 19),
  vote_count     SMALLINT NOT NULL,
  weighted_score INTEGER  NOT NULL,
  PRIMARY KEY (event_id, participant_id, rank),
  FOREIGN KEY (event_id, participant_id)
    REFERENCES popularity_results(event_id, participant_id) ON DELETE CASCADE
);

CREATE TABLE event_audit_logs (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  action     TEXT NOT NULL,
  actor      TEXT NOT NULL,
  before     JSONB,
  after      JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_event ON event_audit_logs (event_id, id DESC);
