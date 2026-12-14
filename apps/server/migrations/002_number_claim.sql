-- 입장 방식 변경: 입장 코드/QR → 관리자가 번호 등록, 손님이 공용 기기에서 자기 번호 선택
--  · 관리자가 등록한 시점에는 아직 아무 기기도 그 번호를 쓰지 않으므로 token_hash가 비어 있다
--  · 손님이 번호를 고르면(claim) token_hash·claimed_at이 채워지고, 관리자가 해제하면 다시 비워진다

ALTER TABLE participants ALTER COLUMN token_hash DROP NOT NULL;
ALTER TABLE participants ADD COLUMN claimed_at TIMESTAMPTZ;

ALTER TABLE events DROP COLUMN entry_code;
