import { Injectable } from '@nestjs/common';

/**
 * Outcome of trying to claim an `Idempotency-Key`.
 *
 * - `claimed`: this request owns the key, so it must create the job.
 * - `replay`: the same request already completed; return that job unchanged.
 * - `conflict`: the key is taken by a different payload, or a first request is
 *   still running and has not produced a job yet.
 */
export type IdempotencyClaim =
  | { status: 'claimed' }
  | { status: 'replay'; jobId: string }
  | { status: 'conflict'; reason: 'different-payload' | 'in-flight' };

interface IdempotencyRecord {
  requestHash: string;
  jobId?: string;
}

/**
 * Storage contract for idempotency keys.
 *
 * The claim must be atomic (`attribute_not_exists` / a conditional write):
 * read-then-write lets two concurrent retries both create a job, which is the
 * exact bug the header exists to prevent.
 */
export abstract class IdempotencyRepository {
  abstract begin(key: string, requestHash: string): Promise<IdempotencyClaim>;

  /** Links the claimed key to the job it produced. */
  abstract complete(key: string, jobId: string): Promise<void>;

  /** Drops a claim whose request failed, so a retry can take it again. */
  abstract release(key: string): Promise<void>;

  /** Test helper. */
  abstract clear(): Promise<void>;
}

/** In-memory stand-in for unit tests and the e2e suite. */
@Injectable()
export class InMemoryIdempotencyRepository extends IdempotencyRepository {
  private readonly records = new Map<string, IdempotencyRecord>();

  async begin(key: string, requestHash: string): Promise<IdempotencyClaim> {
    const existing = this.records.get(key);

    if (existing === undefined) {
      this.records.set(key, { requestHash });
      return { status: 'claimed' };
    }
    if (existing.requestHash !== requestHash) {
      return { status: 'conflict', reason: 'different-payload' };
    }
    if (existing.jobId === undefined) {
      return { status: 'conflict', reason: 'in-flight' };
    }

    return { status: 'replay', jobId: existing.jobId };
  }

  async complete(key: string, jobId: string): Promise<void> {
    const existing = this.records.get(key);
    if (existing !== undefined) {
      existing.jobId = jobId;
    }
  }

  async release(key: string): Promise<void> {
    this.records.delete(key);
  }

  async clear(): Promise<void> {
    this.records.clear();
  }
}
