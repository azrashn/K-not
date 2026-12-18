/** In-memory stand-ins to build a KnowledgeService without MySQL or the AI service. */
import { createHash } from "node:crypto";
import { KnowledgeService } from "../../src/knowledge/knowledge.service";
import { ApiError } from "../../src/common/errors";

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const alice = { id: "alice", role: "STUDENT" } as any;
export const bob = { id: "bob", role: "STUDENT" } as any;
export const mallory = { id: "mallory", role: "STUDENT" } as any;

export function makeDoc(id: string, indexingVersion = "v1", extra: any = {}) {
  return {
    id, title: "Ders " + id, status: "READY", indexingVersion, contentSha256: sha(id + indexingVersion),
    updatedAt: new Date(0), pageCount: 2, ownerId: "alice", visibility: "COURSE", courseId: "c1", deletedAt: null,
    ...extra,
  };
}

export function build() {
  const docs: any[] = [makeDoc("d1")];
  const files: any[] = [];
  const videos: any[] = [];
  const pageText: Record<string, string> = {}; // storage key -> text of page 1
  const calls = { documentFind: 0, storageRead: 0, requireMember: 0 };
  const members = new Set(["alice", "bob"]);
  const indexed = new Map<string, { version: string; segments: any[] }>();
  const prisma: any = {
    document: {
      findMany: async () => { calls.documentFind++; return docs.filter((d) => !d.deletedAt); },
      update: async ({ where, data }: any) => Object.assign(docs.find((d) => d.id === where.id), data),
    },
    video: { findMany: async () => [...videos] },
    studyMaterial: {
      findMany: async ({ where }: any) => files.filter((f) => f.ownerId === where.ownerId),
      create: async ({ data }: any) => { files.push({ ...data, updatedAt: new Date(0) }); return data; },
      delete: async ({ where }: any) => { files.splice(files.findIndex((f) => f.id === where.id), 1); },
      update: async ({ where, data }: any) => Object.assign(files.find((f) => f.id === where.id), data),
    },
    transcriptCorrection: { findMany: async () => [] },
    videoProgress: { findMany: async () => [] },
  };
  const access: any = {
    requireMember: async (u: any) => {
      calls.requireMember++;
      if (!members.has(u.id)) throw new ApiError("NOT_FOUND", "Course not found");
    },
  };
  const storage: any = {
    readText: async (key: string) => { calls.storageRead++; return key in pageText ? JSON.stringify({ pages: [{ page: 1, text: pageText[key] }] }) : null; },
    delete: async () => undefined,
  };
  const ai: any = {
    call: async (_m: string, p: string, o: any) => {
      const b = o.body;
      if (p.endsWith("/state")) return { kind: "response", status: 200, body: { versions: Object.fromEntries([...indexed].map(([k, v]) => [k, v.version])) } };
      if (p.endsWith("/index")) { indexed.set(b.material.id, { version: b.material.version, segments: b.segments }); return { kind: "response", status: 200, body: {} }; }
      if (p.endsWith("/search")) {
        const m = b.materials[0];
        const seg = indexed.get(m.id)!.segments[0];
        return { kind: "response", status: 200, body: { evidence: [{ ...seg, material_id: m.id, version: m.version, kind: m.kind, title: m.title }] } };
      }
      return { kind: "response", status: 200, body: { answer: "Cevap.", status: "SOURCE_EXCERPTS" } };
    },
  };
  const history: any = { thread: async () => null, save: async () => "m", message: async () => null, last: async () => null, redact: async () => undefined };
  const svc = new KnowledgeService(prisma, access, ai, storage, {} as any, history);
  (svc as any).log = { log: () => undefined };
  (svc as any).limiter = { take: () => true };
  const ask = (user: any, active = "pdf_d1") =>
    svc.ask(user, "c1", { question: "Türev nedir?", active_material_id: active, scope: { mode: "active" }, viewport: { kind: "page", page: 1 } });
  return { svc, docs, files, videos, pageText, calls, members, ask };
}
