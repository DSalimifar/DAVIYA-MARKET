import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';

function isRetryable(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2034') return true;
    const message = String(error.message);
    if (message.includes('40001') || message.toLowerCase().includes('could not serialize')) return true;
  }
  return false;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `fn` in a Serializable transaction and retries on serialization conflicts.
 * Cash registers and stock movements sharing one product rely on this to stay consistent.
 */
export async function runSerializable<T>(db: PrismaService, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await db.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (attempt >= 4 || !isRetryable(error)) throw error;
      await sleep(20 * 2 ** attempt + Math.floor(Math.random() * 25));
    }
  }
}
