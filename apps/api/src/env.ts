import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Local development: API is started from apps/api, while .env usually lives at the repo root.
for (const path of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
  if (existsSync(path)) config({ path, override: false });
}

const DEV_FALLBACK = 'dev-only-secret-change-this-please-123456';

/** Refuse to boot production with a missing, short or example JWT secret. */
function validate(): void {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!secret || secret.length < 32 || secret === DEV_FALLBACK || secret.startsWith('dev-only') || secret.startsWith('replace-this')) {
      throw new Error('JWT_SECRET must be set to a unique random value of at least 32 characters in production.');
    }
  }
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = DEV_FALLBACK;
}

validate();

export const JWT_SECRET = process.env.JWT_SECRET as string;
export const IS_PRODUCTION = process.env.NODE_ENV === 'production';
