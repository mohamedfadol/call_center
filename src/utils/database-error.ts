export type DatabaseErrorType =
    | "POOL_TIMEOUT"
    | "CONNECTION_FAILED"
    | "DATABASE_UNAVAILABLE"
    | "QUERY_TIMEOUT"
    | "UNKNOWN";

export interface DatabaseErrorInfo {
    isDatabaseError: boolean;
    type: DatabaseErrorType;
    retryable: boolean;
    code?: string;
}

export function classifyDatabaseError(
    error: unknown
): DatabaseErrorInfo {
    const err = error as {
        code?: string;
        message?: string;
        cause?: {
            code?: string;
            message?: string;
        };
    };

    const code = String(
        err?.code ?? err?.cause?.code ?? ""
    );

    const message = String(
        err?.message ?? err?.cause?.message ?? ""
    ).toLowerCase();

    if (
        code === "P2024" ||
        code === "45028" ||
        message.includes("connection pool") ||
        message.includes("acquire a database connection")
    ) {
        return {
            isDatabaseError: true,
            type: "POOL_TIMEOUT",
            retryable: true,
            code,
        };
    }

    if (
        ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "P1001"]
            .includes(code) ||
        message.includes("connection refused") ||
        message.includes("can't reach database")
    ) {
        return {
            isDatabaseError: true,
            type: "CONNECTION_FAILED",
            retryable: true,
            code,
        };
    }

    if (code === "P1002" || message.includes("database server timed out")) {
        return {
            isDatabaseError: true,
            type: "DATABASE_UNAVAILABLE",
            retryable: true,
            code,
        };
    }

    if (message.includes("query timeout") || message.includes("query execution timeout")) {
        return {
            isDatabaseError: true,
            type: "QUERY_TIMEOUT",
            retryable: false,
            code,
        };
    }

    return {
        isDatabaseError: false,
        type: "UNKNOWN",
        retryable: false,
        code,
    };
}