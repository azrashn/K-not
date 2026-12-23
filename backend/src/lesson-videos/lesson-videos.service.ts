import { Inject, Injectable } from '@nestjs/common';
import { AiServiceClient } from '../ai/ai-client';
import { ApiError, notFound } from '../common/errors';
import type { AuthUser } from '../common/request-context';
import { RateLimiter } from '../common/rate-limit';
import { APP_CONFIG, AppConfig } from '../config/config';
import { AccessService } from '../courses/access.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { AUDIO_KEY, audioPath } from '../tts/signed-url';
import { JOB_ID, lessonFilePath, LessonFile, verifyLessonFile } from './signed';

export const FAILURE_TEXT: Record<string, string> = {
  NO_GROUNDED_NARRATION: 'Bu sayfa için kaynağa dayalı bir anlatım çıkarılamadı.',
  NO_PAGE_TEXT: 'Bu sayfada okunabilir metin yok; anlatım çıkarılamadı.',
  SOURCE_UNREADABLE: 'Kaynak sayfa okunamadı.',
  TIMEOUT: 'Model zamanında yanıt vermedi. Biraz sonra yeniden dene.',
  UNAVAILABLE: 'Anlatımı yazan yerel model şu anda yanıt vermiyor.',
  MODEL_UNAVAILABLE: 'Anlatımı yazan yerel model kurulu değil.',
  TTS_UNAVAILABLE: 'Ses motoru hazır değil.',
  TTS_PROVIDER_FAILED: 'Ses servisi yanıt vermedi; video hazırlanamadı.',
  FFMPEG_UNAVAILABLE: 'Video aracı (ffmpeg) kurulu değil.',
  FFMPEG_FAILED: 'Video birleştirilemedi.',
  FFMPEG_TIMEOUT: 'Video birleştirme zaman aşımına uğradı.',
  RENDER_FAILED: 'Sayfa görüntüsü hazırlanamadı.',
  RESTARTED: 'Sunucu yeniden başladığı için iş yarıda kaldı. Yeniden iste.',
  RATE_LIMIT: 'Anlatımı yazan model şu anda çok yoğun. Biraz sonra yeniden dene.',
  INVALID_OR_UNAVAILABLE_RESPONSE: 'Model okunabilir bir anlatım döndürmedi.',
  TRUNCATED_OUTPUT: 'Modelin yazdığı anlatım yarıda kesildi.',
  REQUEST_REJECTED: 'Model servisi isteği reddetti.',
  AUTH: 'Model servisine giriş reddedildi; sunucu ayarı gerekiyor.',
  AUDIO_FORMAT_MISMATCH: 'Ses parçaları birleştirilemedi.',
  TOO_MANY_SCENES: 'Anlatım tek video için çok uzun çıktı. Daha az sayfa seçip yeniden iste.',
  INTERNAL_ERROR: 'Video hazırlanırken beklenmeyen bir hata oldu.',
};
const GENERIC_FAILURE = 'Video hazırlanamadı.';
/** The stages a job can fail in (ai-service `WORK_STAGES`); anything else is reported as null. */
const STAGES = ['queued', 'script', 'verify', 'audio', 'video'];
const QUOTA_TEXT: Record<string, string> = {
  ACTIVE_JOB_EXISTS: 'Hazırlanan bir videon var. O bitince yenisini isteyebilirsin.',
  HOURLY_LIMIT: 'Bu saat için video hakkın doldu. Biraz sonra yeniden dene.',
};
const NOT_RETRYABLE_TEXT = 'Bu video aynı istekle yeniden denenemez.';

export interface CreateInput {
  pages: { material_id: string; page: number }[];
  question?: string;
  lang?: 'tr' | 'en';
  answer_text?: string;
  figure?: string;
  voice?: VoiceChoice;
}

/** V1d: "standard" = the voice this installation is set up with; "ahenk-cep" = the local Ahenk Cep voice (Turkish). */
export const VOICE_CHOICES = ['standard', 'ahenk-cep'] as const;
export type VoiceChoice = (typeof VOICE_CHOICES)[number];
const VOICE_UNAVAILABLE_TEXT: Record<string, string> = {
  AHENK_MISSING: 'Ahenk Cep sesi bu kurulumda yüklü değil.',
  VOICE_NOT_FOR_LANG: 'Bu ses yalnızca Türkçe okuyor.',
};

const clip = (v: string, n: number) => (v.length > n ? v.slice(0, n - 1) + '…' : v);

/** A voice of the status answer, only its known fields (anything else from upstream is dropped). */
function publicVoice(v: any) {
  if (!v || !(VOICE_CHOICES as readonly string[]).includes(v.id)) return null;
  return {
    id: v.id as VoiceChoice, available: v.available === true,
    langs: Array.isArray(v.langs) ? v.langs.filter((l: unknown) => l === 'tr' || l === 'en') : [],
    credit: typeof v.credit === 'string' ? v.credit : null,
  };
}

@Injectable()
export class LessonVideosService {
  private readonly createLimiter = new RateLimiter(10);
  private readonly readLimiter = new RateLimiter(240);
  private readonly fileLimiter = new RateLimiter(600);
  private readonly previewLimiter = new RateLimiter(20);

  constructor(
    private readonly ai: AiServiceClient,
    private readonly access: AccessService,
    private readonly knowledge: KnowledgeService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  get enabled(): boolean {
    return this.config.lessonVideoEnabled && Boolean(this.config.ttsUrlSecret);
  }

  async status(user: AuthUser, course: string, lang: 'tr' | 'en' = 'tr') {
    await this.access.requireMember(user, course);
    if (!this.enabled) return { available: false, reasons: [this.config.lessonVideoEnabled ? 'URL_SECRET_MISSING' : 'DISABLED'] };
    const r = await this.ai.call('GET', `/api/v1/lesson-videos/status?lang=${lang}`, { timeoutMs: 4000 });
    if (r.kind !== 'response' || r.status !== 200) return { available: false, reasons: ['AI_SERVICE_UNREACHABLE'] };
    return {
      available: r.body?.available === true, reasons: Array.isArray(r.body?.reasons) ? r.body.reasons : [], limits: r.body?.limits,
      voices: Array.isArray(r.body?.voices) ? r.body.voices.map(publicVoice).filter(Boolean) : [],
    };
  }

  /** V1f: when the student already has this video (same pages, question, language and voice) ready or being made,
   *  the answer is that job with `reused: true`; no new video is made and no limit is used. */
  async create(user: AuthUser, course: string, input: CreateInput): Promise<{ jobId: string; reused?: true }> {
    await this.access.requireMember(user, course);
    if (!this.enabled) throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Anlatımlı video bu kurulumda kapalı.');
    if (!this.createLimiter.take(user.id)) throw new ApiError('RATE_LIMITED', 'Biraz bekleyip tekrar deneyin.');
    const materials = await this.knowledge.materials(user, course);
    const pages = input.pages.map((p) => {
      const m = materials.find((x) => x.id === p.material_id && x.status === 'READY' && ['PDF', 'PPTX'].includes(x.kind));
      if (!m?.row?.storageKey) throw notFound('Material');
      return {
        material_id: m.id, version: m.version, storage_key: m.row.storageKey, page: p.page,
        label: clip(`${m.title.replace(/\.(pdf|pptx)$/i, '')} · s.${p.page}`, 80),
      };
    });
    const r = await this.ai.call('POST', '/api/v1/lesson-videos', {
      body: {
        user_id: user.id, course_id: course, pages, question: (input.question ?? '').trim(), lang: input.lang, answer_text: input.answer_text ?? '',
        ...(input.figure ? { figure: input.figure } : {}),
        voice: input.voice ?? 'standard',
      },
      timeoutMs: 10_000,
    });
    if (r.kind === 'timeout') throw new ApiError('PROVIDER_TIMEOUT', 'Video servisi yanıt vermedi.');
    if (r.kind === 'unreachable') throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Video servisine ulaşılamadı.');
    const code: string = r.body?.error?.code ?? '';
    if (r.status === 429) throw new ApiError('RATE_LIMITED', QUOTA_TEXT[code] ?? 'Biraz bekleyip tekrar deneyin.');
    if (r.status === 503) {
      const reason = code.replace(/^UNAVAILABLE_/, '');
      throw new ApiError('AI_SERVICE_UNAVAILABLE', VOICE_UNAVAILABLE_TEXT[reason] ?? 'Video üretimi şu anda kullanılamıyor.', { reason });
    }
    if (r.status === 422) throw new ApiError('VALIDATION_ERROR', 'Video isteği geçersiz.');
    if (r.status !== 202 || !JOB_ID.test(String(r.body?.job_id))) throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Video isteği alınamadı.');
    return r.body.reused === true ? { jobId: r.body.job_id, reused: true } : { jobId: r.body.job_id };
  }

  /** V1d: about five seconds of one voice, as a signed audio URL (the same signed /api/tts/audio route as the board voice). */
  async voicePreview(user: AuthUser, course: string, voice: VoiceChoice, lang: 'tr' | 'en'): Promise<{ url: string; durationMs: number; voice: unknown }> {
    await this.access.requireMember(user, course);
    if (!this.enabled) throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Anlatımlı video bu kurulumda kapalı.');
    if (!this.previewLimiter.take(user.id)) throw new ApiError('RATE_LIMITED', 'Biraz bekleyip tekrar deneyin.');
    const r = await this.ai.call('POST', '/api/v1/lesson-videos/voice-preview', { body: { voice, lang }, timeoutMs: 60_000 });
    if (r.kind === 'timeout') throw new ApiError('PROVIDER_TIMEOUT', 'Ses örneği zamanında hazırlanamadı.');
    if (r.kind === 'unreachable') throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Video servisine ulaşılamadı.');
    const code: string = r.body?.error?.code ?? '';
    if (r.status === 422) throw new ApiError('VALIDATION_ERROR', VOICE_UNAVAILABLE_TEXT[code] ?? 'Ses örneği isteği geçersiz.', code ? { reason: code } : null);
    if (r.status === 503) {
      const reason = code.replace(/^UNAVAILABLE_/, '');
      throw new ApiError('AI_SERVICE_UNAVAILABLE', VOICE_UNAVAILABLE_TEXT[reason] ?? 'Ses örneği şu anda hazırlanamıyor.', { reason });
    }
    if (r.status !== 200 || !AUDIO_KEY.test(String(r.body?.key))) throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Ses örneği şu anda hazırlanamıyor.');
    return {
      url: audioPath(this.config.ttsPublicPrefix, this.config.ttsUrlSecret!, r.body.key, Math.floor(Date.now() / 1000)),
      durationMs: Number(r.body.duration_ms) || 0, voice: r.body.voice ?? null,
    };
  }

  /** The job record, or a 404 for anything that is not this user's job in this course (no difference between "missing" and "someone else's"). */
  private async ownedJob(user: AuthUser, course: string, jobId: string): Promise<any> {
    await this.access.requireMember(user, course);
    if (!JOB_ID.test(jobId)) throw notFound('Video');
    const r = await this.ai.call('GET', `/api/v1/lesson-videos/${jobId}`, { timeoutMs: 5000 });
    if (r.kind === 'timeout' || r.kind === 'unreachable') throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Video servisine ulaşılamadı.');
    const job = r.status === 200 ? r.body : null;
    if (!job || job.user_id !== user.id || job.course_id !== course) throw notFound('Video');
    return job;
  }

  async get(user: AuthUser, course: string, jobId: string) {
    if (!this.readLimiter.take(user.id)) throw new ApiError('RATE_LIMITED', 'Biraz bekleyip tekrar deneyin.');
    const job = await this.ownedJob(user, course, jobId);
    return this.publicJob(course, job);
  }

  /** The same failed job queued again (only the owner, only a failure that can pass by itself). Same job id. */
  async retry(user: AuthUser, course: string, jobId: string): Promise<{ jobId: string }> {
    if (!this.enabled) throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Anlatımlı video bu kurulumda kapalı.');
    if (!this.createLimiter.take(user.id)) throw new ApiError('RATE_LIMITED', 'Biraz bekleyip tekrar deneyin.');
    const job = await this.ownedJob(user, course, jobId);
    if (job.status !== 'FAILED' || job.retryable !== true) throw new ApiError('NOT_RETRYABLE', NOT_RETRYABLE_TEXT);
    const r = await this.ai.call('POST', `/api/v1/lesson-videos/${jobId}/retry`, { timeoutMs: 10_000 });
    if (r.kind === 'timeout') throw new ApiError('PROVIDER_TIMEOUT', 'Video servisi yanıt vermedi.');
    if (r.kind === 'unreachable') throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Video servisine ulaşılamadı.');
    const code: string = r.body?.error?.code ?? '';
    if (r.status === 404) throw notFound('Video');
    if (r.status === 409) throw new ApiError('NOT_RETRYABLE', NOT_RETRYABLE_TEXT);
    if (r.status === 429) throw new ApiError('RATE_LIMITED', QUOTA_TEXT[code] ?? 'Biraz bekleyip tekrar deneyin.');
    if (r.status !== 202 || r.body?.job_id !== jobId) throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Video isteği alınamadı.');
    return { jobId };
  }

  publicJob(course: string, job: any) {
    const base = {
      jobId: job.id, status: job.status as string, stage: job.stage ?? null, step: job.step ?? 0, steps: job.steps ?? 4,
      code: job.code ?? null, message: job.status === 'FAILED' ? FAILURE_TEXT[job.code] ?? GENERIC_FAILURE : null,
      failedStage: job.status === 'FAILED' && STAGES.includes(job.failed_stage) ? (job.failed_stage as string) : null,
      retryable: job.status === 'FAILED' && job.retryable === true,
      cached: job.cached === true, createdAt: Math.round((job.created_at ?? 0) * 1000),
    };
    if (job.status !== 'READY') return { ...base, result: null, urls: null };
    const now = Math.floor(Date.now() / 1000);
    const secret = this.config.ttsUrlSecret!;
    const url = (f: LessonFile) => lessonFilePath(this.config.ttsPublicPrefix, secret, course, job.id, f, now);
    const r = job.result ?? {};
    return {
      ...base,
      result: {
        durationMs: r.duration_ms ?? 0, beats: r.beats ?? 0, dropped: r.dropped ?? 0, droppedReasons: r.dropped_reasons ?? null, lang: r.lang ?? 'tr', voiceLang: r.voice_lang ?? r.lang ?? 'tr',
        pages: Array.isArray(r.pages) ? r.pages : [], marks: Array.isArray(r.marks) ? r.marks : [],
      },
      urls: { file: url('file'), captions: url('captions.vtt'), chapterTrack: url('chapters.vtt') },
    };
  }

  async chapters(user: AuthUser, course: string, jobId: string) {
    const job = await this.ownedJob(user, course, jobId);
    if (job.status !== 'READY') throw notFound('Video');
    const r = await this.ai.call('GET', `/api/v1/lesson-videos/${jobId}/chapters`, { timeoutMs: 5000 });
    if (r.kind !== 'response') throw new ApiError('AI_SERVICE_UNAVAILABLE', 'Video servisine ulaşılamadı; sahne listesi yüklenemedi. Biraz sonra yeniden dene.');
    if (r.status !== 200 || !Array.isArray(r.body)) throw notFound('Video');
    return {
      chapters: r.body.map((c: any) => ({
        scene: c.scene, kind: c.kind, materialId: c.material_id ?? null, page: c.page ?? null, label: c.label ?? '', title: c.title ?? null,
        startMs: c.start_ms, endMs: c.end_ms, lineText: c.line_text ?? null,
        supportLabel: c.support_label ?? null, supportReason: c.support_reason ?? null,
        region: c.region ?? null,
      })),
    };
  }

  /** Newest first: this user's finished videos of the course that narrate `materialId` (and `page`).
   *  `available: false` with a `reason` says the list could not be read (switched off, video service down):
   *  an empty list then does not mean "no videos". */
  async list(user: AuthUser, course: string, materialId?: string, page?: number) {
    await this.access.requireMember(user, course);
    if (!this.enabled) return { videos: [], available: false, reason: this.config.lessonVideoEnabled ? 'URL_SECRET_MISSING' : 'DISABLED' };
    if (!this.readLimiter.take(user.id)) throw new ApiError('RATE_LIMITED', 'Biraz bekleyip tekrar deneyin.');
    const r = await this.ai.call('GET', `/api/v1/lesson-videos?user_id=${encodeURIComponent(user.id)}&course_id=${encodeURIComponent(course)}`, { timeoutMs: 5000 });
    if (r.kind !== 'response' || r.status !== 200 || !Array.isArray(r.body?.jobs)) return { videos: [], available: false, reason: 'AI_SERVICE_UNREACHABLE' };
    const videos = r.body.jobs
      .filter((j: any) => j.status === 'READY' && j.user_id === user.id && j.course_id === course)
      .map((j: any) => this.publicJob(course, j))
      .filter((j: any) => !materialId || j.result?.marks?.some((m: any) => m.material_id === materialId && (page === undefined || m.page === page)));
    return { videos, available: true, reason: null };
  }

  /** The file behind a signed URL, or null (bad / expired signature, unknown job): every refusal looks the same. */
  async file(job: string, name: string, exp: unknown, sig: unknown, range: string | undefined, client: string): Promise<globalThis.Response | null> {
    if (!this.enabled || !this.fileLimiter.take(client)) return null;
    if (!verifyLessonFile(this.config.ttsUrlSecret!, job, name, exp, sig, Math.floor(Date.now() / 1000))) return null;
    const headers: Record<string, string> = { Authorization: `Bearer ${this.config.ragInternalApiToken}` };
    if (range && /^bytes=\d*-\d*$/.test(range)) headers.Range = range;
    try {
      const upstream = await fetch(`${this.config.aiServiceUrl}/api/v1/lesson-videos/${job}/${name}`, {
        headers, redirect: 'error', signal: AbortSignal.timeout(30_000),
      });
      if (!(upstream.status === 200 || upstream.status === 206) || !upstream.body) return null;
      return upstream;
    } catch {
      return null;
    }
  }
}
