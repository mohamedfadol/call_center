import type { ErrorRequestHandler } from "express";

import { Prisma } from "../../generated/prisma/client";

import { classifyDatabaseError } from "../utils/database-error";

type ApiErrorResponse = {
  success: false;
  message: string;
  error?: string;
  details?: unknown;
  code?: string;
  requestId?: string;
  retryable?: boolean;
  errorType?: string;
};

type ApplicationError = Error & {
  statusCode?: number;
  status?: number;
  code?: string;
  details?: unknown;
};

const isProduction = process.env.NODE_ENV === "production";

function getPrismaReadableMessage(
  error: Prisma.PrismaClientKnownRequestError,
): string {
  switch (error.code) {
    case "P2002": {
      const target = Array.isArray(error.meta?.target)
        ? error.meta.target.join(", ")
        : String(error.meta?.target ?? "field");
      return `A record already exists with the same ${target}.`;
    }

    case "P2003":
      return "A related record was not found or the relationship is invalid.";

    case "P2025":
      return "The requested record was not found.";

    case "P2000":
      return "One of the provided values is too long.";

    case "P2001":
      return "The requested record does not exist.";

    case "P2011":
      return "A required field cannot be null.";

    case "P2012":
      return "A required value is missing.";

    case "P2014":
      return "The requested operation violates a required relationship.";

    case "P2024":
      return "The database connection pool timed out. Please try again.";

    case "P2034":
      return "The database transaction failed because of a conflict. Please try again.";

    case "P2039":
      return "The database connection could not be acquired from the connection pool.";

    case "P2021":
      return "A required database table is missing. Please contact support.";

    default:
      return `Database operation failed (${error.code}).`;
  }
}

function getRequestId(
  requestId: string | string[] | number | undefined,
): string | undefined {
  if (typeof requestId === "string") {
    return requestId;
  }

  if (typeof requestId === "number") {
    return String(requestId);
  }

  if (Array.isArray(requestId)) {
    return requestId[0];
  }

  return undefined;
}

function logApplicationError(
  error: unknown,
  context: {
    method: string;
    url: string;
    requestId?: string;
    statusCode: number;
    code?: string;
    errorType?: string;
  },
): void {
  console.error("========================================");
  console.error("Tiara Group APPLICATION ERROR");
  console.error("========================================");

  console.error({
    timestamp: new Date().toISOString(),
    ...context,
    error:
      error instanceof Error
        ? {
            name: error.name,
            message: error.message,
            stack: error.stack,
          }
        : error,
  });

  console.error("========================================");
}

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  request,
  response,
  _next,
): void => {
  if (response.headersSent) {
    _next(error);
    return;
  }

  const requestId = getRequestId(request.headers["x-request-id"]);
  const body: ApiErrorResponse = {
    success: false,
    message: "Something went wrong while processing your request.",
  };

  if (requestId) {
    body.requestId = requestId;
  }

  const databaseError = classifyDatabaseError(error);
  if (databaseError.isDatabaseError) {
    const statusCode = 503;

    body.message = "Database temporarily unavailable. Please try again.";

    body.code = "DATABASE_UNAVAILABLE";
    body.errorType = databaseError.type;
    body.retryable = databaseError.retryable;

    if (!isProduction && error instanceof Error) {
      body.error = error.message;
    }

    response.setHeader("Retry-After", "5");

    logApplicationError(error, {
      method: request.method,
      url: request.originalUrl,
      requestId,
      statusCode,
      code: databaseError.code ?? body.code,
      errorType: databaseError.type,
    });

    response.status(statusCode).json(body);
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    let statusCode = 500;

    switch (error.code) {
      case "P2025":
      case "P2001":
        statusCode = 404;
        break;

      case "P2002":
        statusCode = 409;
        break;

      case "P2034":
        statusCode = 409;
        break;

      case "P2024":
      case "P2039":
        statusCode = 503;
        break;

      default:
        statusCode = 500;
    }

    body.message = getPrismaReadableMessage(error);
    body.code = error.code;

    if (statusCode === 503) {
      body.retryable = true;
      response.setHeader("Retry-After", "5");
    }

    if (!isProduction) {
      body.details = error.meta;
      body.error = error.message;
    }

    logApplicationError(error, {
      method: request.method,
      url: request.originalUrl,
      requestId,
      statusCode,
      code: error.code,
    });

    response.status(statusCode).json(body);
    return;
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    const statusCode = 500;
    body.message = "An internal database request was invalid.";
    body.code = "PRISMA_VALIDATION_ERROR";
    if (!isProduction) {
      body.error = error.message;
    }
    logApplicationError(error, {
      method: request.method,
      url: request.originalUrl,
      requestId,
      statusCode,
      code: body.code,
    });

    response.status(statusCode).json(body);
    return;
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    const statusCode = 503;
    body.message = "Database connection is currently unavailable.";
    body.code = "DATABASE_UNAVAILABLE";
    body.retryable = true;
    response.setHeader("Retry-After", "5");
    if (!isProduction) {
      body.error = error.message;
    }

    logApplicationError(error, {
      method: request.method,
      url: request.originalUrl,
      requestId,
      statusCode,
      code: error.errorCode ?? body.code,
    });

    response.status(statusCode).json(body);
    return;
  }

  if (error instanceof SyntaxError && "body" in error) {
    const statusCode = 400;

    body.message = "Invalid JSON request body.";
    body.code = "INVALID_JSON";

    if (!isProduction) {
      body.error = error.message;
    }

    response.status(statusCode).json(body);
    return;
  }

  if (error instanceof Error) {
    const customError = error as ApplicationError;
    const requestedStatus = customError.statusCode ?? customError.status ?? 500;
    const statusCode =
      Number.isInteger(requestedStatus) &&
      requestedStatus >= 400 &&
      requestedStatus <= 599
        ? requestedStatus
        : 500;
    body.message =
      statusCode >= 500 && isProduction
        ? "Something went wrong while processing your request."
        : customError.message || body.message;
    if (customError.code) {
      body.code = customError.code;
    }

    if (!isProduction) {
      if (customError.details !== undefined) {
        body.details = customError.details;
      }
      body.error = error.stack ?? error.message;
    }

    logApplicationError(error, {
      method: request.method,
      url: request.originalUrl,
      requestId,
      statusCode,
      code: customError.code,
    });

    response.status(statusCode).json(body);
    return;
  }

  const statusCode = 500;
  body.code = "INTERNAL_SERVER_ERROR";
  if (!isProduction) {
    body.details = error;
  }

  logApplicationError(error, {
    method: request.method,
    url: request.originalUrl,
    requestId,
    statusCode,
    code: body.code,
  });

  response.status(statusCode).json(body);
};
