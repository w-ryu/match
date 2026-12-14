import { describe, expect, it } from "vitest";
import { canTransition, isResettable, isSettingsEditable, type EventStatus } from "../src";

const ALL: EventStatus[] = ["DRAFT", "OPEN", "VOTING", "CLOSED", "PUBLISHED"];

describe("상태 전이", () => {
  it("정해진 순서로만 한 단계씩 이동", () => {
    const allowed = ALL.flatMap((from) => ALL.filter((to) => canTransition(from, to)).map((to) => `${from}>${to}`));
    expect(allowed).toEqual(["DRAFT>OPEN", "OPEN>VOTING", "VOTING>CLOSED", "CLOSED>PUBLISHED"]);
  });

  it("설정 변경은 준비·입장 대기 상태에서만", () => {
    expect(ALL.filter(isSettingsEditable)).toEqual(["DRAFT", "OPEN"]);
  });

  it("초기화는 투표 시작 이후 상태에서만", () => {
    expect(ALL.filter(isResettable)).toEqual(["VOTING", "CLOSED", "PUBLISHED"]);
  });
});
