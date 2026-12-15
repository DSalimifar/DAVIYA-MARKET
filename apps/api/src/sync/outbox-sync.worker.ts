import { Injectable, Logger } from '@nestjs/common';
import { OutboxEvent, PrismaClient } from '@prisma/client';

export interface SyncTransportResult {
  outcome: 'ACKNOWLEDGED' | 'TRANSIENT_ERROR' | 'PERMANENT_REJECTED';
  reason?: string;
}

export interface SyncTransportAdapter {
  dispatch(event: OutboxEvent): Promise<SyncTransportResult>;
}

@Injectable()
export class OutboxSyncWorker {
  private readonly logger = new Logger(OutboxSyncWorker.name);
  private readonly MAX_RETRIES = 12;

  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Processes pending/retryable outbox events in deterministic sequence order.
   * Implements OFFLINE_SYNC.md Sections 2, 3 & 6:
   * - Never silently deletes unacknowledged events
   * - Separates transient network failures (RETRY_WAIT) from business rejections (REJECTED)
   */
  async processBatch(adapter: SyncTransportAdapter, batchSize = 50): Promise<{ processed: number }> {
    const now = new Date();

    const candidates = await this.prisma.outboxEvent.findMany({
      where: {
        OR: [
          { status: 'PENDING' },
          {
            status: 'RETRY_WAIT',
            nextRetryAt: { lte: now },
          },
        ],
      },
      orderBy: [{ sequenceNo: 'asc' }, { createdAt: 'asc' }],
      take: batchSize,
    });

    let processed = 0;

    for (const event of candidates) {
      // Optimistic state lock to prevent concurrent worker double-sending
      const locked = await this.prisma.outboxEvent.updateMany({
        where: {
          id: event.id,
          status: event.status,
        },
        data: {
          status: 'SENDING',
        },
      });

      if (locked.count === 0) {
        continue;
      }

      try {
        const result = await adapter.dispatch(event);

        if (result.outcome === 'ACKNOWLEDGED') {
          await this.prisma.outboxEvent.update({
            where: { id: event.id },
            data: {
              status: 'ACKNOWLEDGED',
              nextRetryAt: null,
            },
          });
          processed += 1;
        } else if (result.outcome === 'PERMANENT_REJECTED') {
          await this.prisma.outboxEvent.update({
            where: { id: event.id },
            data: {
              status: 'REJECTED',
              nextRetryAt: null,
            },
          });
          this.logger.warn(`Outbox event ${event.id} permanently rejected: ${result.reason ?? 'Unknown rule error'}`);
          processed += 1;
        } else {
          await this.scheduleRetry(event);
          processed += 1;
        }
      } catch (err) {
        this.logger.error(`Transient dispatch failure for outbox event ${event.id}`, err);
        await this.scheduleRetry(event);
        processed += 1;
      }
    }

    return { processed };
  }

  private async scheduleRetry(event: OutboxEvent): Promise<void> {
    const nextAttempt = event.retryCount + 1;
    if (nextAttempt > this.MAX_RETRIES) {
      await this.prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: 'REJECTED',
          retryCount: nextAttempt,
          nextRetryAt: null,
        },
      });
      return;
    }

    // Exponential backoff capped at 15 minutes (in milliseconds)
    const backoffMs = Math.min(Math.pow(2, nextAttempt) * 1000, 15 * 60 * 1000);
    const nextRetryAt = new Date(Date.now() + backoffMs);

    await this.prisma.outboxEvent.update({
      where: { id: event.id },
      data: {
        status: 'RETRY_WAIT',
        retryCount: nextAttempt,
        nextRetryAt,
      },
    });
  }
}
