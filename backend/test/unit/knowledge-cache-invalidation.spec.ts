/** S1b: document upload/delete and PDF job results clear the cached material list. No MySQL, no AI service. */
import { DocumentsService } from "../../src/documents/documents.service";
import { JobsService } from "../../src/jobs/jobs.service";
import { VideosService } from "../../src/videos/videos.service";
import { courseGeneration } from "../../src/knowledge/course-changes";
import { alice, build, makeDoc } from "../support/knowledge-fakes";

const statusOf = (list: any, id: string) => list.materials.find((m: any) => m.source_id === id)?.status;

describe("belge yükleme ve silme (documents.service)", () => {
  function documents() {
    const t = build();
    const prisma: any = {
      document: {
        create: async ({ data }: any) => { t.docs.push(makeDoc(data.id, "v1", data)); },
        delete: async ({ where }: any) => { t.docs.splice(t.docs.findIndex((d) => d.id === where.id), 1); },
        findFirst: async () => null,
        findUniqueOrThrow: async ({ where }: any) => ({ createdAt: new Date(0), ...t.docs.find((d) => d.id === where.id) }),
      },
      $transaction: async (fn: any) => fn({}),
    };
    const access: any = {
      requireMember: async () => "INSTRUCTOR",
      requireManageable: async (_u: any, id: string) => ({ document: t.docs.find((d) => d.id === id) }),
    };
    const jobs: any = {
      createJobTx: async () => ({ id: "j1" }),
      softDelete: async (id: string) => { t.docs.find((d) => d.id === id).deletedAt = new Date(); },
    };
    const storage: any = { move: async () => undefined, delete: async () => undefined };
    const svc = new DocumentsService(prisma, access, jobs, { active: async () => ({ id: "iv1" }) } as any, storage, { schedulerEnabled: false } as any);
    (svc as any).log = { log: () => undefined };
    return { t, svc, storage };
  }
  const file = { magicOk: true, size: 10, originalname: "yeni.pdf", sha256: "f".repeat(64), tempKey: "tmp/x" };

  test("yükleme: courseChanged çağrılır, liste yeni belgeyi gösterir", async () => {
    const { t, svc } = documents();
    await t.svc.list(alice, "c1");
    const before = courseGeneration("c1");
    const created: any = await svc.upload(alice, "c1", file as any, { document_type: "slide" });
    expect(courseGeneration("c1")).toBe(before + 1);
    expect(statusOf(await t.svc.list(alice, "c1"), created.id)).toBe("UPLOADED");
    expect(t.calls.documentFind).toBe(2);
  });

  test("dosya taşınamazsa geri alınan kayıt için de liste temizlenir", async () => {
    const { svc, storage } = documents();
    storage.move = async () => { throw new Error("disk"); };
    const before = courseGeneration("c1");
    await expect(svc.upload(alice, "c1", file as any, { document_type: "slide" })).rejects.toThrow("disk");
    expect(courseGeneration("c1")).toBe(before + 1);
  });

  test("silme: courseChanged çağrılır, silinen belge listeden hemen çıkar", async () => {
    const { t, svc } = documents();
    expect(statusOf(await t.svc.list(alice, "c1"), "d1")).toBe("READY");
    const before = courseGeneration("c1");
    await svc.remove(alice, "d1");
    expect(courseGeneration("c1")).toBe(before + 1);
    expect(statusOf(await t.svc.list(alice, "c1"), "d1")).toBeUndefined();
  });

  test.each([["retry", "FAILED"], ["reindex", "READY"]] as const)("%s: courseChanged çağrılır, liste yeni durumu gösterir", async (action, from) => {
    const { t, svc } = documents();
    Object.assign(t.docs[0], { status: from, errorRetryable: true, createdAt: new Date(0) });
    const jobs: any = (svc as any).jobs;
    jobs.createJobTx = async () => { t.docs[0].status = "UPLOADED"; return { id: "j2" }; };
    expect(statusOf(await t.svc.list(alice, "c1"), "d1")).toBe(from);
    const before = courseGeneration("c1");
    await svc[action](alice, "d1");
    expect(courseGeneration("c1")).toBe(before + 1);
    expect(statusOf(await t.svc.list(alice, "c1"), "d1")).toBe("UPLOADED");
  });
});

describe("video ekleme ve silme (videos.service)", () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  const engineId = "up_0123456789";
  const mp4 = Buffer.concat([Buffer.alloc(4), Buffer.from("ftypisom0000")]);

  function videoService() {
    const t = build();
    const prisma: any = {
      video: {
        findUnique: async () => null,
        // Another record already holds these bytes, so the engine is not asked to store them again.
        findFirst: async ({ where }: any) => (where.id ? t.videos.find((v) => v.id === where.id) : { engineVideoId: engineId }),
        create: async ({ data }: any) => { const row = { ...data, createdAt: new Date(0) }; t.videos.push(row); return row; },
        count: async () => 2,
        delete: async ({ where }: any) => { t.videos.splice(t.videos.findIndex((v) => v.id === where.id), 1); },
      },
    };
    global.fetch = jest.fn(async (url: any) =>
      String(url).endsWith("/api/local/import-file")
        ? new Response(mp4, { status: 200, headers: { "x-video-title": "ders", "x-video-extension": ".mp4" } })
        : new Response(JSON.stringify({ id: engineId, status: "indexed" }), { status: 200 })) as any;
    const svc = new VideosService(prisma, { requireMember: async () => undefined } as any, {} as any);
    return { t, svc };
  }
  const listed = async (t: ReturnType<typeof build>) =>
    (await t.svc.list(alice, "c1") as any).materials.filter((m: any) => m.kind === "VIDEO").map((m: any) => m.source_id);

  test.each([
    ["dosya yükleme", (s: VideosService) => s.upload(alice, "c1", { originalname: "a.mp4", size: mp4.length, buffer: mp4 } as any)],
    ["bağlantıdan ekleme", (s: VideosService) => s.importLink(alice, "c1", "https://www.youtube.com/watch?v=dQw4w9WgXcQ")],
  ])("%s: courseChanged çağrılır, liste yeni videoyu gösterir", async (_name, add) => {
    const { t, svc } = videoService();
    expect(await listed(t)).toEqual([]);
    const before = courseGeneration("c1");
    const created: any = await add(svc);
    expect(courseGeneration("c1")).toBe(before + 1);
    expect(await listed(t)).toEqual([created.id]);
  });

  test("silme: courseChanged çağrılır, video listeden hemen çıkar", async () => {
    const { t, svc } = videoService();
    t.videos.push({ id: "v1", courseId: "c1", ownerId: "alice", title: "x", engineVideoId: engineId, contentSha256: "a".repeat(64), createdAt: new Date(0) });
    expect(await listed(t)).toEqual(["v1"]);
    const before = courseGeneration("c1");
    await svc.remove(alice, "c1", "v1");
    expect(courseGeneration("c1")).toBe(before + 1);
    expect(await listed(t)).toEqual([]);
  });
});

describe("PDF işi READY / FAILED (jobs.service)", () => {
  function jobs(attempts = 1) {
    const t = build();
    Object.assign(t.docs[0], { status: "INDEXING", activeJobId: "j1" });
    const job: any = {
      id: "j1", documentId: "d1", attempt: 1, kind: "INITIAL", status: "RUNNING", stage: "INDEXING", lastEventSeq: 0,
      indexingVersion: "v1", indexVersionId: "iv1",
      indexVersion: { status: "ACTIVE", collectionName: "col", embeddingFingerprint: "fp" },
    };
    const tx: any = {
      $queryRaw: async () => [{ id: "x" }],
      documentProcessingJob: {
        findUniqueOrThrow: async () => job,
        update: async ({ data }: any) => Object.assign(job, data),
      },
      document: {
        findUniqueOrThrow: async () => ({ ...t.docs[0] }),
        update: async ({ data }: any) => Object.assign(t.docs[0], data),
      },
    };
    let beforeCommit = -1;
    const prisma: any = {
      $transaction: async (fn: any) => { const r = await fn(tx); beforeCommit = courseGeneration("c1"); return r; },
    };
    const svc = new JobsService(prisma, {} as any, {} as any, {} as any, { ingestMaxAutoAttempts: attempts } as any);
    (svc as any).log = { log: () => undefined, warn: () => undefined };
    return { t, svc, beforeCommit: () => beforeCommit };
  }
  const event = (type: string, extra: any) => ({
    schema_version: "ingest.v1", job_id: "j1", document_id: "d1", attempt: 1, seq: 1, worker_id: "w", type,
    stage: "INDEXING", progress: 1, emitted_at: new Date().toISOString(), ...extra,
  });
  const succeeded = event("SUCCEEDED", {
    result: { page_count: 1, chunk_count: 1, indexing_version: "v1", collection: "col", embedding_fingerprint: "fp", pages_artifact_key: "k" },
  });
  const failed = event("FAILED", { error: { code: "CORRUPT_PDF", message: "bad", retryable: false } });

  test.each([["READY", succeeded], ["FAILED", failed]])("%s olayı: commit'ten sonra courseChanged, liste yeni durumu gösterir", async (status, ev) => {
    const { t, svc, beforeCommit } = jobs();
    expect(statusOf(await t.svc.list(alice, "c1"), "d1")).toBe("INDEXING");
    const before = courseGeneration("c1");
    expect(await svc.applyEvent("j1", ev)).toMatchObject({ status: 200, body: { applied: true } });
    expect(beforeCommit()).toBe(before);
    expect(courseGeneration("c1")).toBe(before + 1);
    expect(statusOf(await t.svc.list(alice, "c1"), "d1")).toBe(status);
  });

  test("olay dışı hata (zaman aşımı, gönderim reddi) da listeyi temizler", async () => {
    const { t, svc } = jobs();
    await t.svc.list(alice, "c1");
    const before = courseGeneration("c1");
    expect(await svc.failJob("j1", "STALLED", "x", false, null)).toBe(true);
    expect(courseGeneration("c1")).toBe(before + 1);
    expect(statusOf(await t.svc.list(alice, "c1"), "d1")).toBe("FAILED");
  });

  test("yinelenen olay listeyi temizlemez", async () => {
    const { svc } = jobs();
    await svc.applyEvent("j1", succeeded);
    const before = courseGeneration("c1");
    // The job is finished now, so the same event is refused without any change.
    await svc.applyEvent("j1", succeeded);
    expect(courseGeneration("c1")).toBe(before);
  });
});
