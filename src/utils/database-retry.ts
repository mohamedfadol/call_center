import {classifyDatabaseError} from "./database-error";

interface RetryOptions {
    attempts?: number;
    baseDelayMs?: number;
}

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export async function withDatabaseRetry<T>(
    operation: () => Promise<T>,
    options: RetryOptions = {}
): Promise<T> {
    const attempts = options.attempts ?? 2;
    const baseDelayMs = options.baseDelayMs ?? 200;

    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            return await operation();
        } catch (error) {
            const classified = classifyDatabaseError(error);

            if (!classified.retryable || attempt === attempts) {
                throw error;
            }

            const delay = baseDelayMs * Math.pow(2, attempt - 1);

            await sleep(delay);
        }
    }

    throw new Error("Unexpected retry state");
}