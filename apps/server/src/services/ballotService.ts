import type { Kysely } from "kysely";
import { ballotToVoteRows, validateBallot } from "@match/shared";
import type { Database } from "../db/schema";
import { AppError } from "../errors";
import { lockEvent } from "./locks";
import type { GuestContext } from "./participantService";

export interface MyBallot {
  /** 순서 = 순위 */
  targetNumbers: number[];
  submittedAt: Date | null;
}

export type VoteStatus = "SUBMITTED" | "NOT_SUBMITTED" | "INACTIVE";

export class BallotService {
  constructor(private readonly db: Kysely<Database>) {}

  async getMine(guest: GuestContext): Promise<MyBallot> {
    const votes = await this.db
      .selectFrom("votes as v")
      .innerJoin("participants as t", "t.id", "v.target_id")
      .select("t.number")
      .where("v.event_id", "=", guest.eventId)
      .where("v.voter_id", "=", guest.participantId)
      .orderBy("v.rank")
      .execute();
    const ballot = await this.db
      .selectFrom("ballots")
      .select("submitted_at")
      .where("event_id", "=", guest.eventId)
      .where("voter_id", "=", guest.participantId)
      .executeTakeFirst();
    return { targetNumbers: votes.map((v) => v.number), submittedAt: ballot?.submitted_at ?? null };
  }

  /**
   * 투표 제출 (처음 제출과 수정이 같은 동작: 기존 투표를 지우고 다시 쓴다).
   *
   * 트랜잭션 안에서:
   *  1. 이벤트 FOR SHARE 잠금 → 마감·초기화·설정 변경과 겹치지 않음
   *  2. 상태 VOTING, 투표자 활성 확인
   *  3. shared의 validateBallot (번호 기준으로 검사)
   *  4. 기존 votes 삭제 → 새 행 삽입 (DB 트리거가 최대 순위를 한 번 더 검사)
   *  5. ballots 제출 시각 갱신
   */
  async submit(guest: GuestContext, targetNumbers: number[]): Promise<MyBallot> {
    return this.db.transaction().execute(async (trx) => {
      const event = await lockEvent(trx, guest.eventId, "share");
      if (event.status !== "VOTING") {
        throw new AppError(409, "VOTING_NOT_OPEN", { status: event.status });
      }

      const people = await trx
        .selectFrom("participants")
        .select(["id", "number", "is_active"])
        .where("event_id", "=", event.id)
        .execute();

      const me = people.find((p) => p.id === guest.participantId);
      if (!me?.is_active) throw new AppError(403, "VOTER_INACTIVE");

      // 참여 번호는 이벤트 안에서 고유하므로, 검증은 번호 그대로 한다
      const activeNumbers = new Set(people.filter((p) => p.is_active).map((p) => p.number));
      const error = validateBallot({
        voterId: me.number,
        targetIds: targetNumbers,
        maxRank: event.max_selection_rank,
        activeParticipantIds: activeNumbers,
      });
      if (error) {
        throw new AppError(422, error, { maxSelectionRank: event.max_selection_rank });
      }

      const idByNumber = new Map(people.map((p) => [p.number, p.id]));
      const rows = ballotToVoteRows(
        me.id,
        targetNumbers.map((n) => idByNumber.get(n)!),
      );

      await trx
        .deleteFrom("votes")
        .where("event_id", "=", event.id)
        .where("voter_id", "=", me.id)
        .execute();
      await trx
        .insertInto("votes")
        .values(rows.map((r) => ({ event_id: event.id, voter_id: r.voterId, target_id: r.targetId, rank: r.rank })))
        .execute();

      const submittedAt = new Date();
      await trx
        .insertInto("ballots")
        .values({ event_id: event.id, voter_id: me.id, submitted_at: submittedAt })
        .onConflict((oc) => oc.columns(["event_id", "voter_id"]).doUpdateSet({ submitted_at: submittedAt }))
        .execute();

      return { targetNumbers: [...targetNumbers], submittedAt };
    });
  }

  /**
   * 관리자 투표 현황표.
   * ranks 배열 길이 = maxSelectionRank → 화면이 이 길이만큼 "n순위" 컬럼을 만든다.
   */
  async adminStatus(eventId: number) {
    const event = await this.db
      .selectFrom("events")
      .select(["id", "status", "max_selection_rank"])
      .where("id", "=", eventId)
      .executeTakeFirst();
    if (!event) throw AppError.notFound("EVENT_NOT_FOUND");

    const [people, votes, ballots] = await Promise.all([
      this.db
        .selectFrom("participants")
        .select(["id", "number", "nickname", "is_active"])
        .where("event_id", "=", eventId)
        .orderBy("number")
        .execute(),
      this.db
        .selectFrom("votes as v")
        .innerJoin("participants as t", "t.id", "v.target_id")
        .select(["v.voter_id", "v.rank", "t.number as targetNumber"])
        .where("v.event_id", "=", eventId)
        .execute(),
      this.db.selectFrom("ballots").select(["voter_id", "submitted_at"]).where("event_id", "=", eventId).execute(),
    ]);

    const maxRank = event.max_selection_rank;
    const submittedAt = new Map(ballots.map((b) => [b.voter_id, b.submitted_at]));

    const rows = people.map((p) => {
      const ranks: (number | null)[] = new Array(maxRank).fill(null);
      for (const v of votes) {
        // 설정 범위 밖 순위는 DB 트리거 때문에 생길 수 없지만, 배열 범위는 방어
        if (v.voter_id === p.id && v.rank <= maxRank) ranks[v.rank - 1] = v.targetNumber;
      }
      const status: VoteStatus = !p.is_active ? "INACTIVE" : submittedAt.has(p.id) ? "SUBMITTED" : "NOT_SUBMITTED";
      return {
        participantId: p.id,
        number: p.number,
        nickname: p.nickname,
        isActive: p.is_active,
        ranks,
        status,
        submittedAt: submittedAt.get(p.id) ?? null,
      };
    });

    const active = rows.filter((r) => r.isActive);
    return {
      status: event.status,
      maxSelectionRank: maxRank,
      summary: {
        activeCount: active.length,
        submittedCount: active.filter((r) => r.status === "SUBMITTED").length,
      },
      rows,
    };
  }
}
