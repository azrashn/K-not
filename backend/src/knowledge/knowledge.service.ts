import { Injectable, Logger } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { AiServiceClient } from "../ai/ai-client";
import { AccessService } from "../courses/access.service";
import { PrismaService, isUniqueViolation } from "../prisma/prisma.service";
import { Storage, pagesKey } from "../storage/storage";
import { AuthUser } from "../common/request-context";
import { ApiError, notFound } from "../common/errors";
import { newId } from "../common/ids";
import { VideosService } from "../videos/videos.service";
import { classifyLearning } from "../videos/learning-state";
import { applyWatchGate } from "./watch-gate";
import { RateLimiter } from "../common/rate-limit";
import { LearningHistoryService } from "../learning/history.service";
import { resolveScope, summaryOnlyIds, validateViewport, inViewport } from "./context";
import { pickSpread, verifiedSummaryItems, SummaryFocus } from "./summary";
import { FIND_MIN, findInSegments } from "./find";
import { TtlLru, bucketTime } from "./links-cache";
import { courseChanged, courseGeneration } from "./course-changes";
import { correctionsDigest } from "../videos/transcript-corrections";
import { STUDY_FILE_MAX_BYTES, mbText } from "../common/limits";
import { boardSteps } from "../board/steps";
import { cleanSelfCheck, cleanTerms, cleanWebCheck } from "./self-check";
import { extractSummary, selectKeyPages } from "./summary-extract";

/** Time of each step of ask(), added up per step. Only durations and counts are logged, no content. */
class StepTimer {
  readonly ms: Record<string, number> = {};
  private last = performance.now();
  mark(step: string) {
    const now = performance.now();
    this.ms[step] = (this.ms[step] ?? 0) + (now - this.last);
    this.last = now;
  }
}

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
interface Material {
  id: string;
  kind: string;
  title: string;
  version: string;
  source_id: string;
  status: string;
  row: any;
}
interface Receipt {
  user: string;
  course: string;
  question: string;
  evidence: any[];
  expires: number;
  resolved: string;
  answer: string;
  relations: any[];
  conflicts: any[];
  context?: any;
  pendingSteps?: PendingSteps;
}
interface PendingSteps {
  materialId?: string;
  scope?: any;
  messageId: string | null;
  answer: string;
  result?: Promise<any>;
}

// Answers that explain something get board steps; guidance, clarification, NO_EVIDENCE,
// VISUAL_UNAVAILABLE, MODE_NOT_SATISFIED and retrieve-only answers do not.
const STEP_ANSWERS = new Set([
  "GENERATED_UNVERIFIED",
  "SOURCE_EXCERPTS",
  "GENERATION_FAILED_SOURCE_EXCERPTS",
  "INVALID_CITATIONS",
]);

const deferBoardSteps = () =>
  !["0", "false", "no", "off"].includes(
    (process.env.BOARD_STEPS_DEFERRED ?? "true").trim().toLowerCase(),
  );
const stepEvidence = (evidence: any[]) =>
  evidence.map((e, i) => ({ source: String(e.id), n: i + 1, text: String(e.text || "") }));

@Injectable()
export class KnowledgeService {
  private readonly log = new Logger("knowledge");
  /** How many times a page record was read from storage and parsed (ask log shows the change per request). */
  readonly pageReads = { storage: 0, parse: 0 };
  readonly cacheStats = { pageHits: 0, materialHits: 0, materialLoads: 0 };
  private readonly receipts = new Map<string, Receipt>();
  private readonly limiter = new RateLimiter(15);
  // Self-check has its own budget: it must not be starved by chat questions (and the other way round).
  private readonly selfLimiter = new RateLimiter(10);
  private readonly webLimiter = new RateLimiter(6);
  private readonly prepareLimiter = new RateLimiter(12);
  private readonly synchronizing = new Map<string, Promise<void>>();
  // Page text of a PDF, already split into parts. The page record of one indexing version never changes
  // (its storage key holds the version), so it is kept for 10 minutes. Only data is cached: every request
  // still passes requireMember and materials() before it can ask for these parts.
  private readonly pageCache = new TtlLru<any[]>(40, 10 * 60_000);
  // Material list of a course for one user, 30 s. The list differs per user (own videos and files,
  // own or course-wide documents), so the user id is part of the key. A change in a course raises its
  // generation number (course-changes.ts), which makes every older entry of that course unreachable.
  private readonly materialCache = new TtlLru<Material[]>(200, 30_000);
  private readonly linkCache = new TtlLru<{ material_id: string; links: any[]; preparing: boolean }>(200, 10 * 60_000);
  // Scene frames of a video are read (OCR) once, in the background; a failure is remembered 10 minutes.
  private readonly frameJobs = new Map<string, Promise<void>>();
  private readonly frameFailed = new TtlLru<true>(100, 10 * 60_000);
  /** Ö3: per material version, the source ids its verified summary quotes. Memory only (no table): a restart
   *  costs one summary per material again. Failures are not kept, so the next question tries again. */
  private readonly summarySources = new TtlLru<string[]>(200, 6 * 3600_000);
  private readonly summaryRuns = new Map<string, Promise<string[]>>();
  private readonly practices = new Map<
    string,
    {
      user: string;
      course: string;
      material: string;
      source: string;
      expected: string;
      expires: number;
    }
  >();
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly ai: AiServiceClient,
    private readonly storage: Storage,
    private readonly videos: VideosService,
    private readonly history: LearningHistoryService,
  ) {}

  private async call(
    method: "POST" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<any> {
    const r = await this.ai.call(method, "/api/v1/knowledge" + path, {
      body,
      // /explain may add a second, 60 s board steps call after the answer.
      timeoutMs: path === "/explain" ? 190000 : 120000,
    });
    if (r.kind === "response" && [413, 422].includes(r.status))
      throw new ApiError(
        "VALIDATION_ERROR",
        "Materyalin biçimi veya içerik sınırları desteklenmiyor. Daha küçük, geçerli bir dosya kullanın.",
      );
    if (r.kind !== "response" || r.status !== 200)
      throw new ApiError(
        "AI_SERVICE_UNAVAILABLE",
        "Ortak ders kaynakları şu anda hazırlanamadı. Yeniden deneyin.",
      );
    return r.body;
  }
  /** Material list of a course. Membership is checked on every call; only the list is cached.
   *  `fresh` skips the cached list (checks made after retrieval or before a change must not use it). */
  async materials(
    user: AuthUser,
    course: string,
    opts: { fresh?: boolean } = {},
  ): Promise<Material[]> {
    await this.access.requireMember(user, course);
    const generation = courseGeneration(course);
    const key = `${course}:${generation}:${user.id}`;
    if (!opts.fresh) {
      const hit = this.materialCache.get(key);
      if (hit) {
        this.cacheStats.materialHits++;
        return hit;
      }
    }
    this.cacheStats.materialLoads++;
    const loaded = await this.loadMaterials(user, course);
    // Stored under the generation read before loading: a change that happened meanwhile makes it unreachable.
    this.materialCache.set(key, loaded);
    return loaded;
  }
  private async loadMaterials(user: AuthUser, course: string): Promise<Material[]> {
    const [docs, videos, files] = await Promise.all([
      this.prisma.document.findMany({
        where: {
          courseId: course,
          deletedAt: null,
          OR: [{ ownerId: user.id }, { visibility: "COURSE" }],
        },
        take: 101,
      }),
      this.prisma.video.findMany({
        where: { courseId: course, ownerId: user.id },
        take: 101,
      }),
      this.prisma.studyMaterial.findMany({
        where: { courseId: course, ownerId: user.id },
        take: 101,
      }),
    ]);
    // One digest per video of its transcript fixes (empty when there are none).
    const corrections = new Map<string, string>();
    if (videos.length) {
      const rows = await this.prisma.transcriptCorrection.findMany({
        where: { videoId: { in: videos.map((v) => v.id) } },
        select: { videoId: true, chunkIndex: true, text: true },
      });
      for (const v of videos)
        corrections.set(v.id, correctionsDigest(rows.filter((r) => r.videoId === v.id)));
    }
    let videoStates: Record<string, string> = {};
    if (videos.length) {
      try {
        videoStates = Object.fromEntries(
          (await this.videos.list(user, course)).videos.map((v) => [
            v.id,
            v.status === "indexed" ? "READY" : v.status,
          ]),
        );
      } catch {
        videoStates = Object.fromEntries(
          videos.map((v) => [v.id, "UNAVAILABLE"]),
        );
      }
    }
    const result = [
      ...docs.map((d) => ({
        id: "pdf_" + d.id,
        kind: "PDF",
        title: d.title,
        source_id: d.id,
        status: d.status,
        version: hash(
          d.contentSha256 +
            ":" +
            d.indexingVersion +
            ":" +
            d.updatedAt.toISOString(),
        ),
        row: d,
      })),
      ...videos.map((v) => ({
        id: "video_" + v.id,
        kind: "VIDEO",
        title: v.title,
        source_id: v.id,
        status: videoStates[v.id] || "UNAVAILABLE",
        // A transcript fix changes the text the index holds, so it changes the version: the video is
        // indexed again and answers that cited the old words are marked as changed, not rewritten.
        version: hash(
          v.contentSha256 + ":video-text-v1" +
            (corrections.get(v.id) ? ":" + corrections.get(v.id) : ""),
        ),
        row: v,
      })),
      ...files.map((f) => ({
        id: "file_" + f.id,
        kind: f.kind,
        title: f.title,
        source_id: f.id,
        status: "READY",
        version: hash(f.sha256 + ":typed-text-v1"),
        row: f,
      })),
    ];
    if (result.length > 100)
      throw new ApiError(
        "VALIDATION_ERROR",
        "Bu yerel profil ders başına en fazla 100 materyali arar.",
      );
    return result;
  }
  async list(user: AuthUser, course: string) {
    return {
      materials: (await this.materials(user, course)).map(({ row, ...m }) => ({
        ...m,
        can_manage: row.ownerId === user.id,
        filename: row.originalFilename || row.filename,
        retryable:
          m.kind === "PDF"
            ? row.status === "FAILED" && row.errorRetryable
            : m.kind === "VIDEO" && m.status === "failed",
        page_count:
          m.kind === "PDF"
            ? row.pageCount
            : m.kind === "PPTX"
              ? Math.max(
                  1,
                  ...(row.segments as any[]).map((s) => s.location?.slide || 1),
                )
              : null,
      })),
    };
  }
  async rename(user: AuthUser, course: string, id: string, title: string) {
    const m = (await this.materials(user, course, { fresh: true })).find(
      (m) => m.id === id && m.row.ownerId === user.id,
    );
    if (!m) throw notFound("Material");
    const data = { title: title.trim() };
    if (m.kind === "PDF")
      await this.prisma.document.update({ where: { id: m.source_id }, data });
    else if (m.kind === "VIDEO")
      await this.prisma.video.update({ where: { id: m.source_id }, data });
    else
      await this.prisma.studyMaterial.update({
        where: { id: m.source_id },
        data,
      });
    courseChanged(course);
    return { id, title: data.title };
  }
  private manifest(course: string, materials: Material[]) {
    return {
      course_id: course,
      materials: materials
        .filter((m) => m.status === "READY")
        .map(({ id, version, kind, title }) => ({ id, version, kind, title })),
    };
  }
  private pieces(text: string, location: any): any[] {
    const out = [];
    for (let i = 0; i < text.length; i += 1650)
      if (text.slice(i, i + 1800).trim()) {
        out.push({
          text: text.slice(i, i + 1800),
          location: {
            ...location,
            char_start: i,
            char_end: Math.min(i + 1800, text.length),
          },
        });
      }
    return out;
  }
  private async segments(user: AuthUser, course: string, m: Material) {
    let segments: any[] = [];
    // Key: material + indexing version (+ material version, which the part ids are built from).
    const cacheKey =
      m.kind === "PDF" ? `${m.id}:${m.row.indexingVersion}:${m.version}` : null;
    if (cacheKey) {
      const hit = this.pageCache.get(cacheKey);
      if (hit) {
        this.cacheStats.pageHits++;
        return hit;
      }
    }
    if (m.kind === "PDF") {
      this.pageReads.storage++;
      const raw = await this.storage.readText(
        pagesKey(m.source_id, m.row.indexingVersion),
      );
      if (!raw)
        throw new ApiError("DOCUMENT_NOT_READY", "PDF sayfa kaydı bulunamadı.");
      this.pageReads.parse++;
      const pages = JSON.parse(raw).pages;
      for (const page of pages) {
        const pieces = this.pieces(page.text, {
          kind: "page",
          page: page.page,
          // Set by the ingestion service only for pages read from an image (OCR); absent = text layer.
          ...(page.text_source === "ocr" ? { text_source: "ocr" } : {}),
        });
        segments.push(
          ...(pieces.length
            ? pieces
            : [
                {
                  text: "[Bu sayfada çıkarılabilir metin yok.]",
                  location: { kind: "page", page: page.page, empty: true },
                },
              ]),
        );
      }
    } else if (m.kind === "VIDEO") {
      const t = await this.videos.transcript(user, course, m.source_id);
      for (const c of t.chunks) {
        const start = Math.round(c.start_seconds * 1000),
          end = Math.round(c.end_seconds * 1000);
        if (
          Number.isSafeInteger(start) &&
          Number.isSafeInteger(end) &&
          start >= 0 &&
          end > start
        ) {
          segments.push(
            ...this.pieces(c.text, {
              kind: "video",
              start_ms: start,
              end_ms: end,
            }),
          );
        }
      }
    } else segments = m.row.segments;
    if (!Array.isArray(segments) || segments.length > 1000)
      throw new ApiError(
        "VALIDATION_ERROR",
        "Materyal kaynak sınırını aşıyor.",
      );
    const withIds = segments.map((s) => ({
      ...s,
      id: hash(m.id + m.version + JSON.stringify(s.location) + s.text),
    }));
    if (cacheKey) this.pageCache.set(cacheKey, withIds);
    return withIds;
  }
  private async sync(user: AuthUser, course: string, materials: Material[]) {
    const manifest = this.manifest(course, materials);
    const state = await this.call("POST", "/state", manifest);
    let updated = 0;
    for (const m of materials.filter(
      (m) => m.status === "READY" && state.versions?.[m.id] !== m.version,
    )) {
      const key = course + ":" + m.id;
      const existing = this.synchronizing.get(key);
      if (existing) {
        await existing;
        continue;
      }
      const action = (async () => {
        const segments = await this.segments(user, course, m);
        // Small index batches are bounded below the internal body limit.
        await this.call("POST", "/index", {
          course_id: course,
          material: manifest.materials.find((x) => x.id === m.id),
          segments,
        });
      })();
      this.synchronizing.set(key, action);
      try {
        await action;
        updated++;
      } finally {
        this.synchronizing.delete(key);
      }
    }
    return updated;
  }
  async upload(user: AuthUser, course: string, file?: Express.Multer.File) {
    await this.access.requireMember(user, course);
    if (!file || file.size === 0)
      throw new ApiError("VALIDATION_ERROR", "Dosya boş. PDF, PPTX, Word (.docx) ya da TXT dosyası seçin.");
    if (file.size > STUDY_FILE_MAX_BYTES)
      throw new ApiError(
        "PAYLOAD_TOO_LARGE",
        `Dosya ${mbText(STUDY_FILE_MAX_BYTES)} sınırını aşıyor. PPTX ve TXT dosyaları en fazla ${mbText(STUDY_FILE_MAX_BYTES)} olabilir.`,
      );
    const filename = file.originalname
      .split(/[\\/]/)
      .pop()!
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .slice(0, 255);
    // A Word file becomes a text material: its text is what gets stored and searched.
    const word = /\.docx$/i.test(filename);
    const kind = /\.pptx$/i.test(filename)
      ? "PPTX"
      : word || /\.txt$/i.test(filename)
        ? "TXT"
        : null;
    if (!kind) {
      const ext = /\.([A-Za-z0-9]{1,10})$/.exec(filename)?.[1]?.toLowerCase();
      throw new ApiError(
        "UNSUPPORTED_MEDIA_TYPE",
        `Bu dosya türü desteklenmiyor${ext ? ` (.${ext})` : ""}. PDF, PPTX, Word (.docx) ya da TXT yükleyin.`,
      );
    }
    const digest = createHash("sha256").update(file.buffer).digest("hex");
    const extracted = await this.call("POST", "/extract", {
      kind: word ? "DOCX" : kind,
      content: file.buffer.toString("base64"),
    });
    if (!Array.isArray(extracted.segments) || !extracted.segments.length)
      throw new ApiError(
        "VALIDATION_ERROR",
        "Çıkarılabilir materyal içeriği bulunamadı.",
      );
    const id = newId(),
      storageKey = `materials/${id}/original.${kind.toLowerCase()}`;
    const temp = await this.storage.createTemp();
    try {
      await new Promise<void>((resolve, reject) => {
        temp.stream.once("error", reject);
        temp.stream.end(word ? Buffer.from(String(extracted.text ?? ""), "utf8") : file.buffer, resolve);
      });
      await this.storage.move(temp.key, storageKey);
      const material = await this.prisma.studyMaterial.create({
        data: {
          id,
          courseId: course,
          ownerId: user.id,
          kind,
          title: filename,
          filename,
          sha256: digest,
          storageKey,
          segments: extracted.segments,
        },
      });
      courseChanged(course);
      return { id: "file_" + material.id, kind, title: filename };
    } catch (e) {
      await this.storage.delete(storageKey);
      if (isUniqueViolation(e))
        throw new ApiError(
          "DUPLICATE_DOCUMENT",
          "Bu materyali derse zaten ekledin.",
        );
      throw e;
    } finally {
      await this.storage.delete(temp.key);
    }
  }
  async remove(user: AuthUser, course: string, id: string) {
    const m = (await this.materials(user, course, { fresh: true })).find(
      (m) => m.id === id && m.id.startsWith("file_"),
    );
    if (!m) throw notFound("Material");
    await this.call("DELETE", `/${course}/${id}`);
    if (m.row.storageKey) await this.storage.delete(m.row.storageKey);
    await this.prisma.studyMaterial.delete({ where: { id: m.source_id } });
    courseChanged(course);
    this.invalidate(id);
    await this.history.redact(id);
    return { deleted: true };
  }
  private invalidate(material: string) {
    for (const [id, value] of this.receipts)
      if (value.evidence.some((e) => e.material_id === material))
        this.receipts.delete(id);
  }
  private ensureEvidence(evidence: any[], materials: Material[]) {
    if (!Array.isArray(evidence) || evidence.length > 8)
      throw new ApiError("INTERNAL_ERROR", "Kaynak yanıtı doğrulanamadı.");
    for (const e of evidence) {
      const m = materials.find(
        (m) =>
          m.id === e.material_id &&
          m.version === e.version &&
          m.status === "READY",
      );
      const l = e.location;
      if (
        !m ||
        e.kind !== m.kind ||
        !/^[a-f0-9]{64}$/.test(e.id) ||
        typeof e.text !== "string" ||
        e.text.length > 2200 ||
        !l ||
        e.id !== hash(m.id + m.version + JSON.stringify(l) + e.text) ||
        (m.kind === "VIDEO"
          ? !(
              Number.isSafeInteger(l.start_ms) &&
              Number.isSafeInteger(l.end_ms) &&
              l.start_ms >= 0 &&
              l.end_ms > l.start_ms
            )
          : m.kind === "PDF"
            ? !(
                Number.isSafeInteger(l.page) &&
                l.page >= 1 &&
                l.page <= m.row.pageCount
              )
            : m.kind === "PPTX"
              ? !(
                  Number.isSafeInteger(l.slide) &&
                  l.slide >= 1 &&
                  l.slide <= 300
                )
              : l.kind !== "text")
      ) {
        throw new ApiError(
          "INTERNAL_ERROR",
          "Kaynak kapsamı veya konumu doğrulanamadı.",
        );
      }
    }
  }
  async source(
    user: AuthUser,
    course: string,
    materialId: string,
    segmentId: string,
  ) {
    const m = (await this.materials(user, course)).find(
      (m) => m.id === materialId && m.status === "READY",
    );
    if (!m) throw notFound("Material");
    const source = (await this.segments(user, course, m)).find(
      (s) => s.id === segmentId,
    );
    if (!source) throw notFound("Source revision");
    return {
      ...source,
      material_id: m.id,
      source_id: m.source_id,
      kind: m.kind,
      title: m.title,
    };
  }
  async preview(user: AuthUser, course: string, materialId: string) {
    const m = (await this.materials(user, course)).find(
      (m) => m.id === materialId && m.status === "READY",
    );
    if (!m) throw notFound("Material");
    return {
      material: {
        id: m.id,
        kind: m.kind,
        title: m.title,
        source_id: m.source_id,
      },
      segments: await this.segments(user, course, m),
    };
  }
  async find(user: AuthUser, course: string, materialId: string, query: string) {
    if (String(query).trim().length < FIND_MIN)
      throw new ApiError("VALIDATION_ERROR", `Arama en az ${FIND_MIN} karakter olmalı.`);
    const preview = await this.preview(user, course, materialId);
    const hits = findInSegments(preview.segments as any[], query);
    return {
      material: preview.material,
      query: String(query).trim(),
      hits,
      segments_searched: preview.segments.length,
    };
  }
  /** Starts reading the video's scene frames, unless that is already running or failed lately.
   *  Returns true while frames are expected to become available. */
  private prepareFrames(user: AuthUser, course: string, m: Material): boolean {
    const key = `${course}:${m.id}:${m.version}`;
    if (this.frameJobs.has(key)) return true;
    if (this.frameFailed.get(key)) return false;
    const job = (async () => {
      const { frames } = await this.videos.frames(user, course, m.source_id);
      if (!frames.length) throw new Error("no frames");
      const batch = 6;
      for (let i = 0; i < frames.length; i += batch) {
        const out: any[] = [];
        for (let j = i; j < Math.min(i + batch, frames.length); j++) {
          const f = frames[j];
          const next = frames[j + 1];
          const res = await this.videos.media(user, course, m.source_id, f.index);
          out.push({
            start_ms: f.timestamp_ms,
            end_ms: next ? Math.max(next.timestamp_ms, f.timestamp_ms + 1) : f.timestamp_ms + 60_000,
            image_base64: Buffer.from(await res.arrayBuffer()).toString("base64"),
          });
        }
        await this.call("POST", "/frame-text", {
          course_id: course,
          material_id: m.id,
          version: m.version,
          first: i === 0,
          final: i + batch >= frames.length,
          frames: out,
        });
      }
    })()
      .catch(() => {
        this.frameFailed.set(key, true);
      })
      .finally(() => {
        this.frameJobs.delete(key);
      });
    this.frameJobs.set(key, job);
    return true;
  }
  /** Pages/slides <-> video moments that look like the same explanation. An estimate from text
   *  similarity, returned as-is; an empty list is a valid, honest answer. */
  async links(
    user: AuthUser,
    course: string,
    materialId: string,
    q: { page?: number; time_ms?: number },
  ) {
    if ((q.page === undefined) === (q.time_ms === undefined))
      throw new ApiError("VALIDATION_ERROR", "page veya time_ms'den yalnızca biri verilmelidir.");
    const materials = await this.materials(user, course);
    const m = materials.find((m) => m.id === materialId && m.status === "READY");
    if (!m) throw notFound("Material");
    if (q.page !== undefined ? m.kind !== "PDF" && m.kind !== "PPTX" : m.kind !== "VIDEO")
      throw new ApiError(
        "VALIDATION_ERROR",
        q.page !== undefined ? "page yalnızca PDF veya sunum için kullanılır." : "time_ms yalnızca video için kullanılır.",
      );
    const ready = materials.filter((x) => x.status === "READY");
    const at = q.page !== undefined ? q.page : bucketTime(q.time_ms as number);
    // The key covers who asks (private materials differ per user) and every ready version.
    const key = [
      user.id,
      course,
      m.id,
      m.version,
      q.page !== undefined ? "p" : "t",
      at,
      hash(ready.map((x) => x.id + x.version).sort().join()),
    ].join("|");
    const cached = this.linkCache.get(key);
    if (cached) return cached;
    await this.sync(user, course, ready);
    const found = await this.call("POST", "/links", {
      ...this.manifest(course, ready),
      material_id: m.id,
      version: m.version,
      ...(q.page !== undefined ? { page: q.page } : { time_ms: at }),
    });
    // Videos whose on-screen text has not been read yet: read it in the background and say so.
    let preparing = false;
    for (const id of Array.isArray(found?.frames_missing) ? found.frames_missing : []) {
      const video = ready.find((x) => x.id === id && x.kind === "VIDEO");
      if (video && this.prepareFrames(user, course, video)) preparing = true;
    }
    const result = {
      material_id: m.id,
      links: (Array.isArray(found?.links) ? found.links : []).slice(0, 3),
      preparing,
    };
    if (!preparing) this.linkCache.set(key, result);
    return result;
  }
  async selfCheck(
    user: AuthUser,
    course: string,
    body: { text: string; material_ids?: string[]; offset?: number },
  ) {
    if (!this.selfLimiter.take(user.id))
      throw new ApiError("RATE_LIMITED", "Biraz bekleyip yeniden deneyin.");
    const materials = await this.materials(user, course);
    const scoped = resolveScope(
      materials,
      undefined,
      body.material_ids?.length
        ? { mode: "selected", material_ids: body.material_ids }
        : { mode: "course" },
    );
    if (!scoped.length)
      throw new ApiError(
        "VALIDATION_ERROR",
        "Kontrol için hazır materyal yok. Önce bir materyal yükleyin.",
      );
    await this.sync(user, course, scoped);
    // The text is only forwarded; it is never logged or stored.
    const r = await this.ai.call("POST", "/api/v1/knowledge/self-check", {
      body: { ...this.manifest(course, scoped), text: body.text, offset: body.offset ?? 0 },
      timeoutMs: 90000,
    });
    if (r.kind === "timeout")
      throw new ApiError(
        "PROVIDER_TIMEOUT",
        "Kontrol beklenenden uzun sürdü. Metni kısaltıp yeniden deneyin.",
      );
    if (r.kind === "response" && r.status === 422)
      throw new ApiError("VALIDATION_ERROR", "Metin kontrol edilemedi. Boş olmayan, en fazla 4000 karakterlik bir metin yazın.");
    if (r.kind !== "response" || r.status !== 200)
      throw new ApiError(
        "AI_SERVICE_UNAVAILABLE",
        "Kontrol şu anda yapılamadı. Yeniden deneyin.",
      );
    return cleanSelfCheck(
      r.body,
      new Map(scoped.map((m) => [m.id, { title: m.title, kind: m.kind }])),
    );
  }
  /** A few words of the materials the student may start writing from. Only what is already indexed is
   *  read; a hint that cannot be fetched is simply not shown. */
  async selfCheckTerms(user: AuthUser, course: string, materialIds?: string[]) {
    const scoped = (await this.materials(user, course)).filter(
      (m) => m.status === "READY" && (!materialIds?.length || materialIds.includes(m.id)),
    );
    if (!scoped.length) return { terms: [] };
    const r = await this.ai.call("POST", "/api/v1/knowledge/self-check/terms", {
      body: this.manifest(course, scoped),
      timeoutMs: 10000,
    });
    return cleanTerms(r.kind === "response" && r.status === 200 ? r.body : null);
  }
  /** How many ready materials are not in the search index yet (they are prepared on first use, which can take
   *  minutes). Shown to the student while a check waits. */
  async selfCheckReadiness(user: AuthUser, course: string) {
    const ready = (await this.materials(user, course)).filter((m) => m.status === "READY");
    if (!ready.length) return { total: 0, pending: 0, preparing: false };
    const state = await this.call("POST", "/state", this.manifest(course, ready));
    const pending = ready.filter((m) => state.versions?.[m.id] !== m.version);
    return {
      total: ready.length,
      pending: pending.length,
      preparing: pending.some((m) => this.synchronizing.has(course + ":" + m.id)),
    };
  }
  /** Starts preparing the materials in the background (nothing is waited for). */
  async selfCheckPrepare(user: AuthUser, course: string) {
    if (!this.prepareLimiter.take(user.id))
      throw new ApiError("RATE_LIMITED", "Biraz bekleyip yeniden deneyin.");
    const ready = (await this.materials(user, course)).filter((m) => m.status === "READY");
    if (ready.length) void this.sync(user, course, ready).catch(() => undefined);
    return { started: ready.length > 0 };
  }
  /** Optional web check of ONE claim, started by the student. Only the claim text leaves; the answer is
   *  kept apart from the course materials (see ai-service self_check_web.py). */
  async selfCheckWeb(user: AuthUser, course: string, claim: string) {
    await this.access.requireMember(user, course);
    if (!this.webLimiter.take(user.id))
      throw new ApiError("RATE_LIMITED", "Biraz bekleyip yeniden deneyin.");
    const r = await this.ai.call("POST", "/api/v1/knowledge/self-check/web", {
      body: { claim },
      timeoutMs: 30000,
    });
    if (r.kind === "timeout")
      throw new ApiError("PROVIDER_TIMEOUT", "Web araması uzun sürdü. Daha sonra yeniden deneyin.");
    if (r.kind !== "response" || r.status !== 200)
      throw new ApiError("AI_SERVICE_UNAVAILABLE", "Web araması şu anda yapılamadı.");
    return cleanWebCheck(r.body);
  }
  /** Ö3 "summary only": the model writes the material's summary (the same rule as "Özetle": a point stays only
   *  when its quote is literally in the page it cites) and the answer may come only from the quoted pages.
   *  No extractive fallback here: a guessed "important page" is not a summary. */
  async summarySourceIds(user: AuthUser, course: string, m: Material): Promise<string[]> {
    const key = `${course}:${m.id}:${m.version}`;
    const hit = this.summarySources.get(key);
    if (hit) return hit;
    let run = this.summaryRuns.get(key);
    if (!run) {
      run = (async () => {
        const usable = (await this.segments(user, course, m)).filter(
          (s: any) => typeof s.text === "string" && s.text.trim(),
        );
        if (!usable.length)
          throw new ApiError("VALIDATION_ERROR", "Bu dosyada özetlenecek metin yok.");
        const { picked, terms } = selectKeyPages(usable, 10);
        const items = await this.modelSummary("summary", picked, terms);
        const ids = [...new Set(items.map((i) => i.source.id))];
        this.summarySources.set(key, ids);
        return ids;
      })().finally(() => this.summaryRuns.delete(key));
      this.summaryRuns.set(key, run);
    }
    try {
      return await run;
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      throw new ApiError(
        e.code,
        `“${m.title}” dosyasının özeti çıkarılamadı: ${e.message} Bu dosya için “tam metin” ya da “hariç” seçebilirsin.`,
        { material_id: m.id, reason: "SUMMARY_FAILED" },
        e.retryable,
      );
    }
  }
  async summarize(
    user: AuthUser,
    course: string,
    materialId: string,
    focus: "summary" | "concepts",
  ) {
    if (!this.limiter.take(user.id))
      throw new ApiError("RATE_LIMITED", "Biraz bekleyin.");
    const preview = await this.preview(user, course, materialId);
    const usable = preview.segments.filter(
      (s: any) => typeof s.text === "string" && s.text.trim(),
    );
    if (!usable.length)
      throw new ApiError(
        "VALIDATION_ERROR",
        "Bu materyalde özetlenecek metin yok.",
      );
    // The model reads the pages that say the most (one per section of the material, chosen by the key terms
    // the material itself stresses), not an even sample that may be title slides.
    const { picked, terms: keyTerms } = selectKeyPages(usable, 10);
    let items: any[] = [];
    let failure: ApiError | null = null;
    try {
      items = await this.modelSummary(focus, picked, keyTerms);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      failure = e;
    }
    if (!items.length) {
      // The model could not give a verifiable summary: the key sentences of the whole material, selected
      // (not rewritten), are better than nothing and say so ("method").
      const extracted = extractSummary(focus, usable);
      if (extracted.length)
        return { material: preview.material, focus, status: "SOURCE_VERIFIED", method: "extractive", items: extracted };
      throw failure ?? new ApiError("GENERATION_FAILED", "Özet kaynak doğrulamasından geçmedi; yayınlanmadı.");
    }
    return {
      material: preview.material,
      focus,
      status: "SOURCE_VERIFIED",
      method: "model",
      items,
    };
  }
  /** The model writes the points from the pages that say the most; a point stays only when its quote is a
   *  literal piece of the page it cites. */
  private async modelSummary(focus: SummaryFocus, picked: any[], keyTerms: string[]) {
    const r = await this.ai.call("POST", "/api/v1/knowledge/summary", {
      body: {
        focus,
        language: "tr",
        terms: keyTerms,
        evidence: picked.map((s: any) => ({
          id: s.id,
          text: s.text,
          location: s.location,
        })),
      },
      timeoutMs: 120000,
    });
    if (r.kind === "timeout")
      throw new ApiError(
        "PROVIDER_TIMEOUT",
        "Özet beklenenden uzun sürdü. Lütfen yeniden deneyin.",
      );
    if (
      r.kind === "unreachable" ||
      (r.kind === "response" && r.status === 503)
    )
      throw new ApiError(
        "AI_SERVICE_UNAVAILABLE",
        "Özeti hazırlayan yerel model yanıt veremedi. Lütfen biraz sonra yeniden deneyin.",
      );
    if (r.kind === "response" && r.status === 422)
      throw new ApiError(
        "VALIDATION_ERROR",
        "Kaynaklara dayalı, doğrulanabilir bir özet çıkarılamadı. Farklı bir materyal deneyin.",
      );
    if (r.kind !== "response" || r.status !== 200)
      throw new ApiError("GENERATION_FAILED", "Özet hazırlanamadı.");
    const items = verifiedSummaryItems(focus, r.body, picked as any);
    if (!items.length)
      throw new ApiError(
        "GENERATION_FAILED",
        "Özet kaynak doğrulamasından geçmedi; yayınlanmadı.",
      );
    return items;
  }
  /** Ö4 "bu sayfadan 10 flashcard": the model writes question/answer cards from one page (or, without a page,
   *  from the pages "Özetle" reads); a card is published only when its quote is literally in the page it cites.
   *  No extractive fallback: a card that cannot be tied to the source is not published. */
  async flashcards(user: AuthUser, course: string, materialId: string, page: number | null, count: number) {
    if (!this.limiter.take(user.id))
      throw new ApiError("RATE_LIMITED", "Biraz bekleyin.");
    const preview = await this.preview(user, course, materialId);
    const usable = preview.segments.filter(
      (s: any) => typeof s.text === "string" && s.text.trim(),
    );
    const onPage = (s: any) => s.location?.page === page || s.location?.slide === page;
    const sources = page === null ? selectKeyPages(usable, 10).picked : usable.filter(onPage).slice(0, 12);
    if (!sources.length)
      throw new ApiError(
        "VALIDATION_ERROR",
        page === null ? "Bu materyalde kart çıkarılacak metin yok." : `Bu materyalin ${page}. sayfasında kart çıkarılacak metin yok.`,
      );
    const r = await this.ai.call("POST", "/api/v1/knowledge/summary", {
      body: {
        focus: "flashcards",
        language: "tr",
        count,
        evidence: sources.map((s: any) => ({ id: s.id, text: s.text, location: s.location })),
      },
      timeoutMs: 120000,
    });
    if (r.kind === "timeout")
      throw new ApiError("PROVIDER_TIMEOUT", "Kartlar beklenenden uzun sürdü. Lütfen yeniden deneyin.");
    if (r.kind === "unreachable" || (r.kind === "response" && r.status === 503))
      throw new ApiError("AI_SERVICE_UNAVAILABLE", "Kartları hazırlayan yerel model yanıt veremedi. Lütfen biraz sonra yeniden deneyin.");
    if (r.kind === "response" && r.status === 422)
      throw new ApiError("VALIDATION_ERROR", "Bu sayfadan kaynağa bağlı kart çıkarılamadı. Başka bir sayfa deneyin.");
    if (r.kind !== "response" || r.status !== 200)
      throw new ApiError("GENERATION_FAILED", "Kartlar hazırlanamadı.");
    const items = verifiedSummaryItems("flashcards", r.body, sources as any).slice(0, count);
    if (!items.length)
      throw new ApiError("GENERATION_FAILED", "Kartlar kaynak doğrulamasından geçmedi; yayınlanmadı.");
    const proposed = Array.isArray(r.body?.items) ? r.body.items.length + (Number(r.body?.dropped) || 0) : items.length;
    return {
      material: preview.material,
      page,
      status: "SOURCE_VERIFIED",
      method: "model",
      items,
      dropped: Math.max(0, proposed - items.length),
    };
  }

  /** Ö4 "bu konuyu kısaca anlat": the ordinary answer flow on the open page, in its short mode. */
  async quickExplain(user: AuthUser, course: string, body: { active_material_id: string; viewport?: any; question?: string }) {
    return this.ask(user, course, {
      question: body.question?.trim() || "Bu sayfayı kısaca anlat.",
      active_material_id: body.active_material_id,
      viewport: body.viewport,
      scope: { mode: "active" },
      reference_mode: body.viewport ? "viewport" : "auto",
      response_mode: "short",
    });
  }

  async visual(user: AuthUser, course: string, id: string, page: number) {
    const m = (await this.materials(user, course)).find(
      (x) =>
        x.id === id && x.status === "READY" && ["PDF", "PPTX"].includes(x.kind),
    );
    if (!m?.row.storageKey) throw notFound("Original material");
    const r = await this.call("POST", "/render", {
      course_id: course,
      material_id: id,
      version: m.version,
      storage_key: m.row.storageKey,
      page,
    });
    if (
      r.material_id !== id ||
      r.version !== m.version ||
      r.page !== page ||
      !Number.isSafeInteger(r.page_count) ||
      typeof r.image !== "string"
    )
      throw new ApiError("INTERNAL_ERROR", "Sayfa görüntüsü doğrulanamadı.");
    if (
      !(await this.materials(user, course, { fresh: true })).some(
        (x) => x.id === id && x.version === m.version,
      )
    )
      throw notFound("Source revision");
    const bytes = Buffer.from(r.image, "base64");
    if (
      !bytes
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    )
      throw new ApiError("INTERNAL_ERROR", "Geçersiz sayfa görüntüsü.");
    return { bytes, count: r.page_count };
  }
  async file(user: AuthUser, course: string, materialId: string) {
    const m = (await this.materials(user, course)).find(
      (m) => m.id === materialId && m.id.startsWith("file_"),
    );
    if (!m?.row.storageKey) throw notFound("Original material");
    return {
      stream: await this.storage.openRead(m.row.storageKey),
      filename: m.row.filename,
      mime:
        m.kind === "PPTX"
          ? "application/vnd.openxmlformats-officedocument.presentationml.presentation"
          : "text/plain; charset=utf-8",
    };
  }
  async practice(user: AuthUser, course: string, conversation: string) {
    if (!this.limiter.take(user.id))
      throw new ApiError("RATE_LIMITED", "Biraz bekleyin.");
    const receipt = this.receipts.get(conversation);
    if (
      !receipt ||
      receipt.user !== user.id ||
      receipt.course !== course ||
      receipt.expires < Date.now()
    )
      throw notFound("Conversation");
    const selected = receipt.evidence[0];
    if (!selected)
      throw new ApiError(
        "VALIDATION_ERROR",
        "Pratik için gerçek bir kaynak gerekiyor.",
      );
    const actual = await this.source(
      user,
      course,
      selected.material_id,
      selected.id,
    );
    const words: string[] = String(actual.text).match(/[\p{L}]{6,}/gu) || [];
    const target = [...new Set(words)].sort((a, b) => b.length - a.length)[0];
    if (!target)
      throw new ApiError(
        "VALIDATION_ERROR",
        "Bu kaynak kısa boşluk doldurma pratiğine uygun değil.",
      );
    for (const [id, p] of this.practices)
      if (p.expires < Date.now()) this.practices.delete(id);
    while (this.practices.size >= 128)
      this.practices.delete(this.practices.keys().next().value!);
    const id = randomUUID();
    this.practices.set(id, {
      user: user.id,
      course,
      material: selected.material_id,
      source: selected.id,
      expected: target,
      expires: Date.now() + 600000,
    });
    return {
      id,
      kind: "SOURCE_CLOZE",
      prompt:
        "Kaynakta geçen ifadeyi tamamla: " +
        actual.text.split(target).join("_____"),
      source: {
        material_id: selected.material_id,
        id: selected.id,
        title: actual.title,
        kind: actual.kind,
        location: actual.location,
      },
      note: "Basit kaynak hatırlama pratiği; kavramsal öğrenme veya sınav puanı değildir. Sonuç kalıcı kaydedilmez.",
    };
  }
  async gradePractice(
    user: AuthUser,
    course: string,
    id: string,
    answer: string,
  ) {
    const p = this.practices.get(id);
    if (
      !p ||
      p.user !== user.id ||
      p.course !== course ||
      p.expires < Date.now()
    )
      throw notFound("Practice");
    const source = await this.source(user, course, p.material, p.source);
    const normalize = (s: string) =>
      s.trim().replace(/İ/g, "i").toLocaleLowerCase("tr").normalize("NFC");
    const matched = normalize(answer) === normalize(p.expected);
    return {
      outcome: matched ? "EXACT_MATCH" : "REVIEW_SOURCE",
      expected: p.expected,
      feedback: matched
        ? "İfade kaynak metniyle eşleşti."
        : "İfade eşleşmedi. Kaynağı açıp ilgili bölümü tekrar incele.",
      source: {
        material_id: p.material,
        id: p.source,
        title: source.title,
        kind: source.kind,
        location: source.location,
      },
      mastery_estimated: false,
      persisted: false,
    };
  }
  /** The unchecked text of an answer still being written. The key carries the user, so nobody reads another's. */
  async answerDraft(user: AuthUser, course: string, draftId: string): Promise<{ text: string }> {
    await this.access.requireMember(user, course);
    if (!/^[A-Za-z0-9-]{8,64}$/.test(draftId)) return { text: "" };
    const key = encodeURIComponent(`${user.id}:${draftId}`);
    const r = await this.ai.call("GET", `/api/v1/knowledge/explain/drafts/${key}`, { timeoutMs: 4000 });
    return { text: r.kind === "response" && r.status === 200 ? String(r.body?.text ?? "") : "" };
  }
  /** "Ekrandan seçip sor": the text written inside the part of the screen the student drew. */
  async regionText(user: AuthUser, course: string, image: unknown): Promise<{ text: string }> {
    const found = await this.readRegion(user, course, image, "/region-text");
    return { text: typeof found?.text === "string" ? found.text.slice(0, 800) : "" };
  }
  /** The graphs and drawings of the same part, told by the local picture model (slower, may be empty). */
  async regionDescribe(user: AuthUser, course: string, image: unknown): Promise<{ description: string }> {
    const found = await this.readRegion(user, course, image, "/region-describe");
    return { description: typeof found?.description === "string" ? found.description.slice(0, 600) : "" };
  }
  private async readRegion(user: AuthUser, course: string, image: unknown, path: string): Promise<any> {
    await this.access.requireMember(user, course);
    if (typeof image !== "string" || !image || image.length > 240_000 || !/^[A-Za-z0-9+/=]+$/.test(image))
      throw new ApiError("VALIDATION_ERROR", "Seçilen alan okunamadı.");
    if (!this.limiter.take(user.id))
      throw new ApiError("RATE_LIMITED", "Biraz bekleyip yeniden deneyin.");
    return this.call("POST", path, { image_base64: image });
  }
  /** How a short answer in other words looks to the model; null when it cannot say. */
  async gradeShort(body: { question: string; expected: string; quote: string; response: string }) {
    try {
      const found = await this.call("POST", "/grade-short", body);
      return ["CORRECT", "INCORRECT"].includes(found?.verdict)
        ? { verdict: found.verdict as "CORRECT" | "INCORRECT", reason: String(found.reason ?? "").slice(0, 300) }
        : null;
    } catch {
      return null; // the answer is saved either way
    }
  }
  async ask(user: AuthUser, course: string, body: any) {
    if (!this.limiter.take(user.id))
      throw new ApiError("RATE_LIMITED", "Biraz bekleyip yeniden deneyin.");
    const timer = new StepTimer();
    const reads0 = { ...this.pageReads };
    const hits0 = { ...this.cacheStats };
    // Fresh on purpose: a document that was just indexed again would otherwise show its old version for
    // up to 30 s and the re-check after retrieval would reject the answer.
    let materials = await this.materials(user, course, { fresh: true });
    timer.mark("materyal_oku");
    const requestedScope =
      body.scope ||
      (body.strategy === "single" ? { mode: "active" } : { mode: "course" });
    const scoped = resolveScope(
      materials,
      body.active_material_id,
      requestedScope,
    ).filter((m) => !body.watched_only || m.kind === "VIDEO");
    const summaryOnly = summaryOnlyIds(scoped, requestedScope, Boolean(body.watched_only));
    const active = materials.find((m) => m.id === body.active_material_id);
    const viewport =
      body.viewport ||
      (active?.kind === "VIDEO" && body.current_time_ms !== undefined
        ? { kind: "video", timestamp_ms: body.current_time_ms }
        : undefined);
    validateViewport(active, viewport);
    const cache = new Map<string, any[]>();
    const readSegments = async (m: Material) => {
      if (!cache.has(m.id))
        cache.set(m.id, await this.segments(user, course, m));
      return cache.get(m.id)!;
    };
    let eligibleIds: string[] | null = null;
    if (body.watched_only) {
      eligibleIds = [];
      const progress = await this.prisma.videoProgress.findMany({
        where: {
          userId: user.id,
          videoId: { in: scoped.map((m) => m.source_id) },
        },
      });
      for (const m of scoped) {
        const intervals = progress.find(
          (p) => p.videoId === m.source_id,
        )?.intervals;
        for (const s of await readSegments(m))
          if (classifyLearning(s.location, intervals).state === "WATCHED")
            eligibleIds.push(s.id);
      }
      if (eligibleIds.length > 4000)
        throw new ApiError(
          "VALIDATION_ERROR",
          "İzlenen bölüm kapsamını daha az videoyla sınırlandırın.",
        );
    }
    const enriched = (m: Material, s: any) => ({
      ...s,
      material_id: m.id,
      version: m.version,
      kind: m.kind,
      title: m.title,
    });
    const contextEvidence: any[] = [];
    if (active && scoped.some((m) => m.id === active.id)) {
      const segments = await readSegments(active);
      if (
        body.active_source_id &&
        !segments.some((s) => s.id === body.active_source_id)
      )
        throw notFound("Active source");
      const pieces = viewport
        ? segments.filter((s) => inViewport(s.location, viewport))
        : segments.filter((s) => s.id === body.active_source_id);
      if (
        viewport &&
        body.active_source_id &&
        !pieces.some((s) => s.id === body.active_source_id)
      )
        throw new ApiError(
          "VALIDATION_ERROR",
          "Seçili kaynak açık sayfa veya zamanla eşleşmiyor.",
        );
      if (
        viewport?.selected_text &&
        !pieces
          .map((s) => s.text)
          .join("\n")
          .includes(viewport.selected_text)
      )
        throw new ApiError(
          "VALIDATION_ERROR",
          "Seçili metin açık kaynakta doğrulanamadı.",
        );
      contextEvidence.push(
        ...pieces.slice(0, 3).map((s) => enriched(active, s)),
      );
    }
    const references: any[] = [];
    for (const id of body.explicit_source_ids || []) {
      let match;
      for (const m of scoped) {
        const s = (await readSegments(m)).find((s) => s.id === id);
        if (s) {
          match = enriched(m, s);
          break;
        }
      }
      if (!match) throw notFound("Explicit source");
      references.push(match);
    }
    for (const [id, r] of this.receipts)
      if (r.expires < Date.now()) this.receipts.delete(id);
    let question = body.question,
      prior: Receipt | undefined;
    if (body.parent_message_id && !body.chat_id)
      throw new ApiError(
        "VALIDATION_ERROR",
        "Mesaj referansı konuşmayla birlikte gönderilmelidir.",
      );
    const thread = !body.retrieve_only
      ? await this.history.thread(user.id, course, body.chat_id, body.question)
      : null;
    if (
      body.chat_id &&
      (body.parent_message_id || !this.receipts.has(body.conversation_id))
    ) {
      const saved = body.parent_message_id
        ? await this.history.message(
            user.id,
            course,
            body.chat_id,
            body.parent_message_id,
          )
        : await this.history.last(user.id, course, body.chat_id);
      const p = saved?.payload as any;
      if (p?.evidence?.length) {
        // MySQL normalizes JSON key order. Rehydrate authoritative source locations
        // instead of re-hashing a JSON payload that may have a different key order.
        const restored = [];
        for (const e of p.evidence) {
          const m = materials.find(
            (m) =>
              m.id === e.material_id &&
              m.version === e.version &&
              m.status === "READY",
          );
          if (!m)
            throw new ApiError(
              "NOT_RETRYABLE",
              "Konuşmanın kaynağı değişmiş. Yeni konuşma başlatın.",
            );
          const actual = (await readSegments(m)).find((s) => s.id === e.id);
          if (!actual) throw notFound("Source revision");
          restored.push({
            ...e,
            ...actual,
            material_id: m.id,
            kind: m.kind,
            version: m.version,
          });
        }
        const restoredId = randomUUID();
        this.receipts.set(restoredId, {
          user: user.id,
          course,
          question: p.question,
          resolved: p.resolved_question || p.question,
          answer: p.answer,
          evidence: restored,
          relations: p.associations || [],
          conflicts: p.conflicts || [],
          context: p.resolved_context,
          expires: Date.now() + 600000,
        });
        body = { ...body, conversation_id: restoredId };
      }
    }
    if (body.conversation_id) {
      prior = this.receipts.get(body.conversation_id);
      if (!prior || prior.user !== user.id || prior.course !== course)
        throw notFound("Conversation");
      if (
        prior.evidence.some(
          (e) =>
            !materials.some(
              (m) =>
                m.id === e.material_id &&
                m.version === e.version &&
                m.status === "READY",
            ),
        )
      ) {
        throw new ApiError(
          "NOT_RETRYABLE",
          "Konuşmadaki kaynak değişmiş. Yeni konuşma başlatıp soruyu yeniden gönder.",
        );
      }
      this.ensureEvidence(prior.evidence, materials);
      const normalized = question
        .replace(/İ/g, "i")
        .replace(/ı/g, "i")
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "");
      if (body.response_mode && body.response_mode !== "default")
        question = prior.resolved;
      else if (
        /\b(onceki|ikinci|birinci|bunu|bunun|bu konu\w*|bu adim\w*|ornek\w*|goster|devam|basit|adim|ayrinti|previous|second)\b/.test(
          normalized,
        )
      ) {
        question = (
          prior.resolved.slice(0, 900) +
          "\nTakip sorusu: " +
          question
        ).slice(-2000);
      }
    }
    let evidence: any[],
      relations: any[] = [],
      conflicts: any[] = [],
      indexed = 0;
    // Turkish question, English transcript: the watch gate compares words, so it needs both.
    let queryTranslation = "";
    let retrievalDebug: any = null,
      clarification: string | undefined;
    if (
      body.explain_now ||
      (prior && body.response_mode && body.response_mode !== "default")
    ) {
      if (!prior || prior.question !== body.question)
        throw new ApiError("NOT_RETRYABLE", "Soruyu yeniden gönderin.");
      if (
        prior.evidence.some((e) => !scoped.some((m) => m.id === e.material_id))
      )
        throw new ApiError(
          "VALIDATION_ERROR",
          "Önceki yanıtın kaynakları seçili kapsamın dışında. Kapsamı genişletin veya yeni soru sorun.",
        );
      evidence = prior.evidence;
      relations = prior.relations;
      conflicts = prior.conflicts;
    } else {
      timer.mark("baglam_kur");
      indexed = await this.sync(user, course, scoped);
      // Ö3: one summary at a time (each is a model call); the cache makes the next question instant.
      const summarySources: Record<string, string[]> = {};
      for (const m of scoped.filter((x) => summaryOnly.includes(x.id)))
        summarySources[m.id] = await this.summarySourceIds(user, course, m);
      const found = await this.call("POST", "/search", {
        ...this.manifest(course, scoped),
        question,
        active_material_id: body.active_material_id,
        current_time_ms: body.current_time_ms,
        // "Bu anı açıkla": yalnızca izlenen anın ± VIDEO_MOMENT_RADIUS_S aralığı (ai-service).
        moment_only: body.moment_only ? true : undefined,
        active_source_id: body.active_source_id,
        context_evidence: contextEvidence,
        explicit_evidence: references,
        reference_mode: body.reference_mode || "auto",
        selected_text: contextEvidence.length
          ? viewport?.selected_text
          : undefined,
        eligible_source_ids: eligibleIds,
        summary_source_ids: summaryOnly.length ? summarySources : undefined,
        strategy: body.strategy || "aligned",
      });
      evidence = found.evidence;
      relations = found.associations || [];
      conflicts = found.conflicts || [];
      retrievalDebug = found.debug || null;
      queryTranslation = typeof found.query_translation === "string" ? found.query_translation : "";
      clarification = found.clarification;
      timer.mark("getir");
    }
    const allowedSources = new Set(
      (Array.isArray(evidence) ? evidence : []).map((e) => e.id),
    );
    const validPair = (ids: any) =>
      Array.isArray(ids) &&
      ids.length === 2 &&
      ids.every((id) => typeof id === "string" && allowedSources.has(id));
    if (
      !Array.isArray(relations) ||
      relations.length > 10 ||
      relations.some(
        (r) => r.kind !== "RELATED_TOPIC" || !validPair(r.source_ids),
      ) ||
      !Array.isArray(conflicts) ||
      conflicts.length > 6 ||
      conflicts.some(
        (c) => c.kind !== "POSSIBLE_CONFLICT" || !validPair(c.sources),
      )
    ) {
      throw new ApiError(
        "INTERNAL_ERROR",
        "Materyal ilişkisi kaynak kapsamı dışında.",
      );
    }
    // Only bounded provenance is exposed. Arbitrary upstream fields/terms must
    // not bypass the evidence scope checks through an association payload.
    relations = relations.map((r) => ({
      kind: "RELATED_TOPIC",
      source_ids: r.source_ids,
      estimated: true,
    }));
    conflicts = conflicts.map((c) => ({
      kind: "POSSIBLE_CONFLICT",
      sources: c.sources,
      confirmed: false,
      message:
        "Benzer kaynak ifadelerinde farklı olumsuzlama var; özgün materyalleri karşılaştırın.",
    }));
    // Source records/visibility may change while extraction/retrieval is running.
    timer.mark("dogrulama");
    materials = await this.materials(user, course, { fresh: true });
    timer.mark("materyal_oku");
    this.ensureEvidence(
      evidence,
      resolveScope(materials, body.active_material_id, requestedScope),
    );
    // A supplementary PDF must not silently bypass an explicitly targeted
    // video's watch policy merely because it ranked a little higher.
    // Only what the student typed counts, and "video ile açıkla" asks for a video, not about the lecture video.
    const [typed, ...attached] = body.question.split("\n\nSeçtiğim alandaki ");
    // An area selected on screen (a page, or the video's current picture) is what the student is looking at:
    // asking about it does not wait for the rest of the video.
    const selectedOnPage = attached.length > 0;
    const directVideoQuestion = !selectedOnPage && /\b(video|videoda|videodaki|hocanın)\b/i.test(
      typed.replace(/\bvideo (ile|olarak)\b/gi, ""),
    );
    const targetVideo = evidence.find(
      (e) =>
        e.kind === "VIDEO" &&
        (e.material_id === active?.id ||
          references.some((r) => r.id === e.id) ||
          directVideoQuestion),
    );
    if (targetVideo)
      evidence = [
        targetVideo,
        ...evidence.filter((e) => e.id !== targetVideo.id),
      ];
    const progress = await this.prisma.videoProgress.findMany({
      where: {
        userId: user.id,
        videoId: {
          in: materials
            .filter(
              (m) =>
                evidence.some((e) => e.material_id === m.id) &&
                m.kind === "VIDEO",
            )
            .map((m) => m.source_id),
        },
      },
    });
    const learning = evidence
      .filter((e) => e.kind === "VIDEO")
      .map((e) => {
        const m = materials.find((m) => m.id === e.material_id)!;
        return {
          source_id: e.id,
          material_id: m.id,
          location: e.location ?? null,
          ...classifyLearning(
            e.location,
            progress.find((p) => p.videoId === m.source_id)?.intervals,
          ),
        };
      });
    const videoTarget =
      !selectedOnPage &&
      (active?.kind === "VIDEO" ||
        references.some((e) => e.kind === "VIDEO") ||
        directVideoQuestion);
    // Unwatched/partially watched video spans never reach the model, board
    // steps or the claim check unless the student asked to explain now.
    const foundIds = evidence.map((e) => e.id);
    const gate = applyWatchGate(evidence, learning, {
      explainNow: Boolean(body.explain_now),
      videoTarget,
      question: queryTranslation ? `${body.question} ${queryTranslation}` : body.question,
    });
    evidence = gate.evidence;
    const guidance = Boolean(gate.guidance);
    const imageSource = contextEvidence.find((c) =>
      evidence.some((e) => e.id === c.id),
    );
    const wantsImage = Boolean(
      viewport &&
        (body.analyze_visual ||
          viewport.region ||
          imageSource?.location.empty ||
          /(altt|üstte|yukar|aşağı|görsel|grafik|şekil|diyagram|formül|tablo|çizim|bağlantı|diagram|figure|chart)/iu.test(
            body.question,
          )),
    );
    timer.mark("dogrulama");
    let image: any = null,
      visualError = false;
    if (
      wantsImage &&
      active &&
      imageSource &&
      !guidance &&
      !body.retrieve_only
    ) {
      try {
        if (["PDF", "PPTX"].includes(active.kind)) {
          const r = await this.visual(
            user,
            course,
            active.id,
            viewport.page || viewport.slide,
          );
          image = {
            image_base64: r.bytes.toString("base64"),
            image_source_id: imageSource.id,
            image_region: viewport.region || null,
            image_location: imageSource.location,
          };
        } else if (active.kind === "VIDEO") {
          const frames: { index: number; timestamp_ms: number }[] = (
            await this.videos.frames(user, course, active.source_id)
          ).frames.filter(
            (f: { index: number; timestamp_ms: number }) =>
              f.timestamp_ms >= imageSource.location.start_ms &&
              f.timestamp_ms < imageSource.location.end_ms,
          );
          const frame = frames.sort(
            (a, b) =>
              Math.abs(a.timestamp_ms - viewport.timestamp_ms) -
              Math.abs(b.timestamp_ms - viewport.timestamp_ms),
          )[0];
          if (!frame) throw new Error("No frame in source span");
          const r = await this.videos.media(
            user,
            course,
            active.source_id,
            frame.index,
          );
          if (!r.ok) throw new Error("Frame unavailable");
          const reader = r.body!.getReader(),
            parts: Uint8Array[] = [];
          let size = 0;
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              size += value.byteLength;
              if (size > 6000000) throw new Error("Frame limit");
              parts.push(value);
            }
          } finally {
            await reader.cancel();
          }
          image = {
            image_base64: Buffer.concat(parts).toString("base64"),
            image_source_id: imageSource.id,
            image_region: viewport.region || null,
            image_location: {
              ...imageSource.location,
              frame_index: frame.index,
              frame_ms: frame.timestamp_ms,
            },
          };
        }
      } catch {
        visualError = true;
      }
    }
    const generated = body.retrieve_only
      ? { answer: "", status: "EVIDENCE_ONLY", llm_used: false }
      : visualError
        ? {
            answer:
              "Açık kaynağın görüntüsü şu anda analiz edilemedi. Sayfa/slayt veya video karesini yeniden açıp bölge seçerek deneyebilir misin?",
            status: "VISUAL_UNAVAILABLE",
            llm_used: false,
            visual_analysis: { status: "SOURCE_IMAGE_UNAVAILABLE" },
          }
        : clarification && !evidence.length
          ? { answer: clarification, status: "CLARIFICATION", llm_used: false }
          : guidance
            ? {
                answer: gate.guidance!.message,
                status: "GUIDANCE",
                llm_used: false,
              }
            : await this.call("POST", "/explain", {
                ...(body.draft_id ? { draft_id: `${user.id}:${body.draft_id}` } : {}),
                question,
                evidence,
                ...(image || {}),
                selected_text: contextEvidence.some((c) =>
                  evidence.some((e) => e.id === c.id),
                )
                  ? viewport?.selected_text
                  : undefined,
                response_mode: body.response_mode || "default",
                scope: requestedScope?.mode || "course",
                ...(deferBoardSteps() ? { defer_steps: true } : {}),
                conversation_context: prior?.answer.slice(0, 3000) || "",
              });
    timer.mark("model");
    // Re-check immediately before returning model text as well.
    const recheck = await this.materials(user, course, { fresh: true });
    timer.mark("materyal_oku");
    this.ensureEvidence(
      evidence,
      resolveScope(recheck, body.active_material_id, requestedScope),
    );
    const resolvedContext = {
      active_material_id: active?.id || null,
      material_type: active?.kind || null,
      viewport: viewport || null,
      source_ids: contextEvidence.map((e) => e.id),
      explicit_source_ids: references.map((e) => e.id),
    };
    // Additive board steps: model steps checked again, else steps from the evidence itself.
    const generatedAny = generated as any;
    const board = boardSteps(
      STEP_ANSWERS.has(generatedAny.status),
      stepEvidence(evidence),
      generatedAny,
      // Excerpts quoted as they are stay the evidence's own steps.
      generatedAny.status === "SOURCE_EXCERPTS" ? "" : String(generatedAny.answer || ""),
    );
    // Deferred: the saved message keeps the evidence steps; the screen waits for the model's.
    const stepsPending = generatedAny.steps_status === "PENDING" && board.steps.length > 0;
    const receipt = randomUUID();
    while (this.receipts.size >= 128)
      this.receipts.delete(this.receipts.keys().next().value!);
    this.receipts.set(receipt, {
      user: user.id,
      course,
      question: body.question,
      resolved: question,
      evidence,
      relations,
      conflicts,
      context: resolvedContext,
      answer: String(generated.answer || "").slice(0, 3000),
      expires: Date.now() + 600000,
    });
    const result = {
      ...generated,
      ...board,
      steps_summary:
        board.steps_status === "MODEL" || board.steps_status === "REPAIRED"
          ? generatedAny.steps_summary
          : undefined,
      question: body.question,
      resolved_question: question,
      conversation_id: receipt,
      chat_id: thread?.id || null,
      message_id: null as string | null,
      evidence: evidence.map((e, i) => ({
        ...e,
        title: materials.find((m) => m.id === e.material_id)!.title,
        n: i + 1,
        source_id: materials.find((m) => m.id === e.material_id)!.source_id,
      })),
      video_learning: learning,
      withheld_video_sources: gate.withheld,
      associations: relations,
      conflicts,
      indexed_materials: indexed,
      resolved_context: resolvedContext,
      response_mode: body.response_mode || "default",
      learning_policy: {
        guidance,
        explanation_authorized: Boolean(body.explain_now),
        primary_source_id: evidence[0]?.id || null,
      },
      retrieval: {
        course_id: course,
        scope: requestedScope,
        watched_only: Boolean(body.watched_only),
        searched: scoped.map((m) => ({
          id: m.id,
          kind: m.kind,
          title: m.title,
          // Ö3: how the material was read. Materials outside the scope ("hariç") are not listed.
          mode: summaryOnly.includes(m.id) ? "SUMMARY_ONLY" : "FULL",
        })),
        found_source_ids: foundIds,
        debug: retrievalDebug,
        used_source_ids: Array.isArray(generated.claims)
          ? [
              ...new Set(
                generated.claims
                  .flatMap((c: any) => c.sources)
                  .map((n: number) => evidence[n - 1]?.id)
                  .filter(Boolean),
              ),
            ]
          : [],
        mode: generated.status,
      },
      support_confirmed: false,
      note: "Kaynaklar otomatik çıkarılmış olabilir. Alıntı, açıklamanın doğruluğunu kanıtlamaz. İzleme konu hâkimiyeti değildir.",
    };
    if (thread)
      result.message_id = await this.history.save(
        user.id,
        course,
        thread.id,
        body.explain_now ? "Şimdi açıkla: " + body.question : body.question,
        result,
      );
    timer.mark("kaydet");
    this.log.log(
      "ask_timing " +
        JSON.stringify({
          ms: Object.fromEntries(
            Object.entries(timer.ms).map(([k, v]) => [k, Math.round(v * 100) / 100]),
          ),
          storage_reads: this.pageReads.storage - reads0.storage,
          page_cache_hits: this.cacheStats.pageHits - hits0.pageHits,
          material_loads: this.cacheStats.materialLoads - hits0.materialLoads,
          material_cache_hits: this.cacheStats.materialHits - hits0.materialHits,
          page_parses: this.pageReads.parse - reads0.parse,
        }),
    );
    if (!stepsPending) return result;
    this.receipts.get(receipt)!.pendingSteps = {
      materialId: body.active_material_id,
      scope: requestedScope,
      messageId: result.message_id,
      answer: String(generated.answer || "").slice(0, 8000),
    };
    return { ...result, steps: [], steps_status: "PENDING", steps_summary: undefined };
  }

  /** Board steps of an answer that was returned without them. Runs the model once per answer. */
  async answerSteps(user: AuthUser, course: string, id: string) {
    const receipt = this.receipts.get(id);
    if (
      !receipt?.pendingSteps ||
      receipt.user !== user.id ||
      receipt.course !== course ||
      receipt.expires < Date.now()
    )
      throw notFound("Answer");
    const pending = receipt.pendingSteps;
    const stillAllowed = async () =>
      this.ensureEvidence(
        receipt.evidence,
        resolveScope(await this.materials(user, course, { fresh: true }), pending.materialId, pending.scope),
      );
    await stillAllowed();
    pending.result ??= this.generateSteps(user, course, receipt.resolved, receipt.evidence, pending);
    const board = await pending.result;
    await stillAllowed();
    return board;
  }

  private async generateSteps(
    user: AuthUser,
    course: string,
    question: string,
    evidence: any[],
    pending: PendingSteps,
  ) {
    let generated: any;
    try {
      generated = await this.call("POST", "/explain/steps", {
        question,
        evidence,
        answer: pending.answer,
      });
    } catch {
      generated = undefined; // the answer stands; the board falls back to the evidence
    }
    const board = boardSteps(true, stepEvidence(evidence), generated, pending.answer);
    const fromModel = board.steps_status === "MODEL" || board.steps_status === "REPAIRED";
    const result = { ...board, steps_summary: fromModel ? generated.steps_summary : undefined };
    if (fromModel && pending.messageId)
      await this.history.addSteps(user.id, course, pending.messageId, result);
    return result;
  }
}
