import { MAX_PARTICIPANTS_LIMIT, MIN_PARTICIPANTS } from "@match/shared";
import { useEffect, useState } from "react";
import { useUpdateSettings } from "../../api/admin";
import type { EventDto } from "../../api/types";
import { Button, Card, ErrorText } from "../../components/ui";
import { errorMessage } from "../../lib/errors";
import { range } from "../../lib/format";
import { SelectField } from "../fields";

export function SettingsPanel({ event }: { event: EventDto }) {
  const update = useUpdateSettings(event.id);
  const [maxParticipants, setMaxParticipants] = useState(event.maxParticipants);
  const [maxSelectionRank, setMaxSelectionRank] = useState(event.maxSelectionRank);

  // 저장 후·다른 곳에서 바뀐 값 반영
  useEffect(() => {
    setMaxParticipants(event.maxParticipants);
    setMaxSelectionRank(event.maxSelectionRank);
  }, [event.maxParticipants, event.maxSelectionRank]);

  const editable = event.settingsEditable;
  // 정원은 2~20 어디로든 바꿀 수 있다. 줄이면 범위 밖 번호 등록은 서버가 함께 삭제한다 (이력에 기록)
  const participantOptions = range(MAX_PARTICIPANTS_LIMIT - MIN_PARTICIPANTS + 1, MIN_PARTICIPANTS);

  // 순위 선택지는 지금 고른 정원 기준. 범위를 넘으면 서버가 거부한다 (자동 보정 없음)
  const rankOptions = range(Math.max(maxParticipants - 1, maxSelectionRank));
  const rankTooHigh = maxSelectionRank > maxParticipants - 1;
  const dirty = maxParticipants !== event.maxParticipants || maxSelectionRank !== event.maxSelectionRank;
  // 설정을 그대로 두어도 1~정원 중 빠진 번호가 있으면 저장으로 채울 수 있다
  const missingCount = Math.max(maxParticipants - Math.min(event.registeredCount, maxParticipants), 0);
  const activeLimit = event.limits.maxSelectionRankByActive;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="space-y-5">
        <h2 className="font-display text-xl text-cream-100">투표 설정</h2>
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label="최대 참여 인원"
            value={maxParticipants}
            options={participantOptions}
            suffix="명"
            onChange={setMaxParticipants}
            disabled={!editable}
          />
          <SelectField
            label="최대 선택 순위"
            value={maxSelectionRank}
            options={rankOptions}
            suffix="순위"
            onChange={setMaxSelectionRank}
            disabled={!editable}
          />
        </div>

        {rankTooHigh && <ErrorText>정원이 {maxParticipants}명이면 최대 {maxParticipants - 1}순위까지 가능해요.</ErrorText>}
        {editable && !rankTooHigh && (
          <p className="text-sm text-fg-muted">
            저장하면 <span className="text-fg">1~{maxParticipants}번</span>이 번호판에 등록돼요. 이미 등록된 번호는 그대로예요.
          </p>
        )}
        <ErrorText>{update.isError && errorMessage(update.error)}</ErrorText>

        {editable ? (
          <Button
            className="w-full"
            disabled={(!dirty && missingCount === 0) || rankTooHigh || update.isPending}
            onClick={() => update.mutate({ maxParticipants, maxSelectionRank })}
          >
            저장
          </Button>
        ) : (
          <p className="rounded-xl border border-line px-4 py-3 text-sm text-fg-muted">
            투표가 시작되어 설정을 바꿀 수 없어요. 바꾸려면 위의 "투표 초기화"로 준비 상태로 돌린 뒤 변경하세요. 투표와 결과는 모두 지워져요.
          </p>
        )}
      </Card>

      <Card className="space-y-4 text-sm">
        <h2 className="font-display text-xl text-cream-100">점수 미리보기</h2>
        <p className="text-fg-muted">순위 점수 = 최대 순위 − 순위 + 1 · 선택하지 않으면 0점</p>
        <div className="flex flex-wrap gap-2">
          {range(maxSelectionRank).map((rank) => (
            <span key={rank} className="rounded-full border border-line px-3 py-1">
              {rank}순위 <span className="font-display text-base italic text-gold-300">{maxSelectionRank - rank + 1}</span>점
            </span>
          ))}
        </div>
        <div className="space-y-1 border-t border-line pt-4 text-fg-muted">
          {editable && (
            <p>
              지금 활성 번호 <span className="text-fg">{event.activeCount}개</span> → 투표 시작 시 최대{" "}
              <span className="text-fg">{activeLimit}순위</span>까지 가능
            </p>
          )}
          {editable && event.maxSelectionRank > activeLimit && (
            <p className="text-gold-300">현재 설정({event.maxSelectionRank}순위)으로는 아직 투표를 시작할 수 없어요.</p>
          )}
          <p>인기투표 수상은 순위 설정과 관계없이 TOP 3예요.</p>
        </div>
      </Card>
    </div>
  );
}
