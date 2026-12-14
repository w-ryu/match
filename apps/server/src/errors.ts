import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";

/**
 * 의도한 오류. 응답 형식: { error: { code, details? } }
 * code는 화면에서 메시지를 고르는 키로 쓴다 (예: MAX_RANK_EXCEEDS_ACTIVE).
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }

  static notFound(code = "NOT_FOUND"): AppError {
    return new AppError(404, code);
  }
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(AppError.notFound("ROUTE_NOT_FOUND"));
};

/** PostgreSQL 오류 코드 → HTTP 응답 (서버 검증을 통과했지만 DB 방어선에 걸린 경우) */
function fromDatabaseError(err: unknown): AppError | null {
  if (typeof err !== "object" || err === null || !("code" in err)) return null;
  const { code, message } = err as { code: unknown; message?: string };
  switch (code) {
    case "23514": // check_violation
      return new AppError(422, "CONSTRAINT_VIOLATION");
    case "23505": // unique_violation
      return new AppError(409, "CONFLICT");
    case "23503": // foreign_key_violation
      return new AppError(422, "INVALID_REFERENCE");
    case "P0001": // 트리거의 RAISE EXCEPTION ('VOTING_NOT_OPEN', 'RANK_EXCEEDS_MAX')
      return new AppError(422, message ?? "DATABASE_RULE");
    default:
      return null;
  }
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: { code: err.code, ...(err.details ? { details: err.details } : {}) },
    });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        details: {
          issues: err.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })),
        },
      },
    });
    return;
  }
  if ((err as { type?: string })?.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "INVALID_JSON" } });
    return;
  }
  const dbError = fromDatabaseError(err);
  if (dbError) {
    res.status(dbError.status).json({ error: { code: dbError.code } });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { code: "INTERNAL_ERROR" } });
};
