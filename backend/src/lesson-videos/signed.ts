/**
 * Signed, expiring URLs for the lesson video files. `<video>` and `<track>` cannot send an
 * Authorization header, so the URL is the permission: HMAC-SHA256(secret, "lv.<job>.<file>.<exp>").
 * The URL is only ever handed to the job's owner (GET status), valid for at most 24 h.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const LV_URL_TTL_SECONDS = 24 * 3600;
export const JOB_ID = /^[a-f0-9]{32}$/;
export const FILES = ['file', 'captions.vtt', 'chapters.vtt'] as const;
export type LessonFile = (typeof FILES)[number];
const SIG = /^[0-9a-f]{64}$/;

export function lvExpiryFor(nowSeconds: number): number {
  return Math.floor((nowSeconds + LV_URL_TTL_SECONDS) / 3600) * 3600;
}

export function signLessonFile(secret: string, job: string, file: string, exp: number): string {
  return createHmac('sha256', secret).update(`lv.${job}.${file}.${exp}`).digest('hex');
}

export function verifyLessonFile(secret: string, job: string, file: string, exp: unknown, sig: unknown, nowSeconds: number): boolean {
  if (!JOB_ID.test(job) || !(FILES as readonly string[]).includes(file) || typeof sig !== 'string' || !SIG.test(sig)) return false;
  const e = typeof exp === 'string' && /^\d{1,12}$/.test(exp) ? Number(exp) : NaN;
  if (!Number.isSafeInteger(e) || e < nowSeconds || e > nowSeconds + LV_URL_TTL_SECONDS) return false;
  return timingSafeEqual(Buffer.from(signLessonFile(secret, job, file, e), 'hex'), Buffer.from(sig, 'hex'));
}

export function lessonFilePath(prefix: string, secret: string, course: string, job: string, file: LessonFile, nowSeconds: number): string {
  const exp = lvExpiryFor(nowSeconds);
  return `${prefix.replace(/\/+$/, '')}/courses/${course}/lesson-videos/${job}/${file}?exp=${exp}&sig=${signLessonFile(secret, job, file, exp)}`;
}
