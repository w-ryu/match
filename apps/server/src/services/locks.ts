import type { Selectable, Transaction } from "kysely";
import type { Database, EventsTable } from "../db/schema";
import { AppError } from "../errors";

export type EventRow = Selectable<EventsTable>;

/**
 * 이벤트 행 잠금. 같은 이벤트에 대한 작업의 순서를 정하는 유일한 장치.
 *
 *  - "update" (FOR UPDATE): 설정 변경, 상태 전이, 참여자 활성 변경, 입장(번호 부여)
 *  - "share"  (FOR SHARE) : 투표 제출. 제출끼리는 동시에 진행되고,
 *                           update 잠금과는 서로 기다린다.
 *
 * 예) 투표 제출 중에 관리자가 "투표 마감"을 누르면, 제출 트랜잭션이 끝난 뒤에 마감된다.
 */
export async function lockEvent(
  trx: Transaction<Database>,
  id: number,
  mode: "update" | "share",
): Promise<EventRow> {
  const query = trx.selectFrom("events").selectAll().where("id", "=", id);
  const event = await (mode === "update" ? query.forUpdate() : query.forShare()).executeTakeFirst();
  if (!event) throw AppError.notFound("EVENT_NOT_FOUND");
  return event;
}
