import type { Kysely } from "kysely";
import {
  calculatePopularity,
  canTransition,
  isResettable,
  runGreedyMatching,
  type VoteRow,
} from "@match/shared";
import type { Database } from "../db/schema";
import { AppError } from "../errors";
import { writeAudit } from "./audit";
import { lockEvent } from "./locks";

/**
 * 투표 마감(결과 계산·저장) / 결과 조회 / 투표 초기화.
 *
 * 결과는 마감 순간에 한 번 계산해 스냅샷으로 저장한다 (max_rank_used 포함).
 * 이후 참여자 활성 변경은 막혀 있으므로(PARTICIPANTS_LOCKED) 발표 전후 결과가 바뀌지 않는다.
 */
export class ResultService {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly actor = "admin",
  ) {}

  /** VOTING → CLOSED. 같은 트랜잭션에서 매칭·인기투표를 계산해 저장 */
  async close(eventId: number) {
    return this.db.transaction().execute(async (trx) => {
      // FOR UPDATE: 진행 중인 투표 제출(FOR SHARE)이 끝난 뒤에 마감된다
      const event = await lockEvent(trx, eventId, "update");
      if (!canTransition(event.status, "CLOSED")) {
        throw new AppError(409, "INVALID_TRANSITION", { from: event.status, to: "CLOSED" });
      }

      const people = await trx
        .selectFrom("participants")
        .select(["id", "is_active"])
        .where("event_id", "=", eventId)
        .execute();
      const activeIds = people.filter((p) => p.is_active).map((p) => p.id);

      const votes: VoteRow[] = (
        await trx.selectFrom("votes").select(["voter_id", "target_id", "rank"]).where("event_id", "=", eventId).execute()
      ).map((v) => ({ voterId: v.voter_id, targetId: v.target_id, rank: v.rank }));

      const maxRank = event.max_selection_rank;
      // 비활성 참여자의 투표·받은 표는 shared 함수 안에서 제외된다
      const matches = runGreedyMatching({ maxRank, activeParticipantIds: activeIds, votes, randomSeed: event.random_seed });
      const popularity = calculatePopularity({ maxRank, activeParticipantIds: activeIds, votes });

      if (matches.length > 0) {
        await trx
          .insertInto("match_results")
          .values(
            matches.map((m) => ({
              event_id: eventId,
              participant_a: m.a,
              participant_b: m.b,
              rank_a_to_b: m.rankAToB,
              rank_b_to_a: m.rankBToA,
              match_score: m.matchScore,
              match_order: m.order,
              max_rank_used: maxRank,
            })),
          )
          .execute();
      }

      if (popularity.length > 0) {
        await trx
          .insertInto("popularity_results")
          .values(
            popularity.map((p) => ({
              event_id: eventId,
              participant_id: p.participantId,
              total_votes: p.totalVotes,
              total_score: p.totalScore,
              final_rank: p.finalRank,
              is_awarded: p.isAwarded,
              max_rank_used: maxRank,
            })),
          )
          .execute();
        await trx
          .insertInto("popularity_rank_counts")
          .values(
            popularity.flatMap((p) =>
              p.rankCounts.map((count, i) => ({
                event_id: eventId,
                participant_id: p.participantId,
                rank: i + 1,
                vote_count: count,
                weighted_score: p.weightedScores[i]!,
              })),
            ),
          )
          .execute();
      }

      await trx.updateTable("events").set({ status: "CLOSED", updated_at: new Date() }).where("id", "=", eventId).execute();

      const voterCount = new Set(votes.filter((v) => activeIds.includes(v.voterId)).map((v) => v.voterId)).size;
      await writeAudit(trx, {
        eventId,
        action: "STATUS_CHANGED",
        actor: this.actor,
        before: { status: event.status },
        after: { status: "CLOSED", activeCount: activeIds.length, voterCount, matchCount: matches.length, maxSelectionRank: maxRank },
      });

      return { matchCount: matches.length, voterCount, activeCount: activeIds.length };
    });
  }

  /** 관리자 결과 화면: 매칭 순서·점수, 인기투표 순위별 득표 (참여 번호 기준) */
  async adminResults(eventId: number) {
    const event = await this.db
      .selectFrom("events")
      .select(["id", "status"])
      .where("id", "=", eventId)
      .executeTakeFirst();
    if (!event) throw AppError.notFound("EVENT_NOT_FOUND");
    if (event.status !== "CLOSED" && event.status !== "PUBLISHED") {
      throw new AppError(409, "RESULTS_NOT_READY", { status: event.status });
    }

    const [matches, popularity, counts] = await Promise.all([
      this.db
        .selectFrom("match_results as m")
        .innerJoin("participants as a", "a.id", "m.participant_a")
        .innerJoin("participants as b", "b.id", "m.participant_b")
        .select([
          "m.match_order as order",
          "a.number as numberA",
          "b.number as numberB",
          "m.rank_a_to_b as rankAToB",
          "m.rank_b_to_a as rankBToA",
          "m.match_score as matchScore",
          "m.max_rank_used as maxRankUsed",
        ])
        .where("m.event_id", "=", eventId)
        .orderBy("m.match_order")
        .execute(),
      this.db
        .selectFrom("popularity_results as r")
        .innerJoin("participants as p", "p.id", "r.participant_id")
        .select([
          "r.participant_id as participantId",
          "p.number",
          "r.total_votes as totalVotes",
          "r.total_score as totalScore",
          "r.final_rank as finalRank",
          "r.is_awarded as isAwarded",
          "r.max_rank_used as maxRankUsed",
        ])
        .where("r.event_id", "=", eventId)
        .orderBy("r.final_rank")
        .orderBy("p.number")
        .execute(),
      this.db
        .selectFrom("popularity_rank_counts")
        .select(["participant_id", "rank", "vote_count"])
        .where("event_id", "=", eventId)
        .execute(),
    ]);

    // 순위별 득표: 행으로 저장된 것을 배열로 (길이 = 계산 당시 maxRank)
    const maxRankUsed = popularity[0]?.maxRankUsed ?? matches[0]?.maxRankUsed ?? 0;
    const byParticipant = new Map<number, number[]>();
    for (const c of counts) {
      const row = byParticipant.get(c.participant_id) ?? new Array<number>(maxRankUsed).fill(0);
      row[c.rank - 1] = c.vote_count;
      byParticipant.set(c.participant_id, row);
    }

    return {
      status: event.status,
      maxRankUsed,
      matches: matches.map(({ maxRankUsed: _ignored, ...m }) => m),
      popularity: popularity.map(({ participantId, maxRankUsed: _ignored, ...p }) => ({
        ...p,
        rankCounts: byParticipant.get(participantId) ?? new Array<number>(maxRankUsed).fill(0),
      })),
    };
  }

  /** 손님 화면(발표 후): 커플 번호와 인기투표 수상 번호만 공개 */
  async publicResults(eventId: number) {
    const [matches, awarded] = await Promise.all([
      this.db
        .selectFrom("match_results as m")
        .innerJoin("participants as a", "a.id", "m.participant_a")
        .innerJoin("participants as b", "b.id", "m.participant_b")
        .select(["a.number as a", "b.number as b"])
        .where("m.event_id", "=", eventId)
        .orderBy("a.number")
        .execute(),
      this.db
        .selectFrom("popularity_results as r")
        .innerJoin("participants as p", "p.id", "r.participant_id")
        .select(["p.number", "r.final_rank as rank"])
        .where("r.event_id", "=", eventId)
        .where("r.is_awarded", "=", true)
        .orderBy("r.final_rank")
        .orderBy("p.number")
        .execute(),
    ]);
    return { couples: matches, popular: awarded };
  }

  /**
   * 투표 초기화 → DRAFT.
   * 투표·제출 기록·결과를 모두 지우고, 기기가 고른 번호도 모두 해제한다 (번호 등록은 유지).
   * 화면의 확인 대화상자와 별개로 서버도 confirm: true 를 요구한다.
   */
  async reset(eventId: number, confirm: boolean) {
    if (!confirm) throw new AppError(400, "CONFIRM_REQUIRED");

    return this.db.transaction().execute(async (trx) => {
      const event = await lockEvent(trx, eventId, "update");
      if (!isResettable(event.status)) {
        throw new AppError(409, "RESET_NOT_ALLOWED", { status: event.status });
      }

      const deleted = {
        votes: Number((await trx.deleteFrom("votes").where("event_id", "=", eventId).executeTakeFirst()).numDeletedRows),
        ballots: Number((await trx.deleteFrom("ballots").where("event_id", "=", eventId).executeTakeFirst()).numDeletedRows),
        matches: Number(
          (await trx.deleteFrom("match_results").where("event_id", "=", eventId).executeTakeFirst()).numDeletedRows,
        ),
        popularity: Number(
          (await trx.deleteFrom("popularity_results").where("event_id", "=", eventId).executeTakeFirst()).numDeletedRows,
        ),
      };
      const released = Number(
        (
          await trx
            .updateTable("participants")
            .set({ token_hash: null, claimed_at: null })
            .where("event_id", "=", eventId)
            .where("token_hash", "is not", null)
            .executeTakeFirst()
        ).numUpdatedRows,
      );

      await trx.updateTable("events").set({ status: "DRAFT", updated_at: new Date() }).where("id", "=", eventId).execute();
      await writeAudit(trx, {
        eventId,
        action: "VOTING_RESET",
        actor: this.actor,
        before: { status: event.status, ...deleted, claimedNumbers: released },
        after: { status: "DRAFT" },
      });
      return { ...deleted, released };
    });
  }
}
