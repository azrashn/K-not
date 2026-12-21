import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SelfCheck from "../../src/components/SelfCheck";
import LearningWorkspace from "../../src/pages/LearningWorkspace";
import { api } from "../../src/api/endpoints";

vi.mock("../../src/api/endpoints");
const navigate = vi.hoisted(() => vi.fn());
vi.mock("../../src/app/store", () => ({ useApp: () => ({ navigate }) }));
vi.mock("../../src/hooks/useVideoProgress", () => ({
  useVideoProgress: () => ({ flushForQuestion: vi.fn().mockResolvedValue(true) }),
}));

const sid = "c".repeat(64);
const material = { id: "pdf_net", kind: "PDF", source_id: "net", title: "Chapter_3", status: "READY", version: "v1" };
const segment = { id: sid, text: "TCP uses a three-way handshake.", location: { kind: "page", page: 4 } };
const source = (over = {}) => ({
  source_id: sid,
  material_id: material.id,
  title: "Chapter_3",
  kind: "PDF",
  location: { page: 4 },
  quote: "TCP bağlantı kurulumu üç yollu el sıkışma ile yapılır.",
  ...over,
});
const result = {
  claims: [
    { text: "TCP üç yollu el sıkışma kullanır.", label: "IN_SOURCE", translated: true, matched_terms: ["TCP", "SYN"], sources: [source()], missing_terms: [], unmatched_numbers: [], conflict: null },
    { text: "Ethernet çerçevesi en az 128 bayttır.", label: "CONFLICTS", sources: [source({ quote: "En küçük boyut 64 bayttır." })], missing_terms: [], unmatched_numbers: [], conflict: { kind: "NUMBER", claim: ["128"], source: ["64"] } },
    { text: "Kuantum ağlar fotonla çalışır.", label: "NOT_IN_SOURCE", sources: [], missing_terms: [], unmatched_numbers: [], conflict: null },
    { text: "TCP şifreleme anahtarı değişimi sağlar.", label: "PARTIAL", sources: [source()], missing_terms: ["şifreleme"], unmatched_numbers: [], conflict: null },
  ],
  skipped: [{ text: "Bu nasıl çalışır?", reason: "QUESTION" }],
  summary: { IN_SOURCE: 1, NOT_IN_SOURCE: 1, CONFLICTS: 1, PARTIAL: 1, UNCHECKED: 0, total: 4 },
  truncated: false,
  method: "lexical",
  verified: false,
};

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  api.conversations.mockResolvedValue([]);
  api.activity.mockResolvedValue({});
  api.course.mockResolvedValue({ name: "Ağlar" });
  api.knowledgeMaterials.mockResolvedValue({ materials: [material] });
  api.knowledgePreview.mockResolvedValue({ material, segments: [segment] });
  api.knowledgeSource.mockResolvedValue({ ...segment, material_id: material.id, source_id: "net" });
  api.knowledgeVisual.mockResolvedValue(new Blob(["png"]));
});
afterEach(() => vi.restoreAllMocks());

test("empty text cannot be sent; filled text is sent to the course and the result is listed", async () => {
  const user = userEvent.setup();
  api.selfCheck.mockResolvedValue(result);
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  const button = screen.getByRole("button", { name: "Kontrol et" });
  expect(button).toBeDisabled();
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "TCP üç yollu el sıkışma kullanır.");
  await user.click(button);
  expect(api.selfCheck).toHaveBeenCalledWith("course", { text: "TCP üç yollu el sıkışma kullanır." }, expect.any(AbortSignal));
  const summary = await screen.findByText(/4 iddia/);
  expect(summary.closest("p")).toHaveTextContent("Yazdığın 4 iddia karşılaştırıldı: 1 kaynakta var, 1 kısmen, 1 kaynakta yok, 1 çelişiyor");
  expect(screen.getByText(/konunun tamamını anlattığını göstermez/)).toBeInTheDocument();
  expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(4);
  // No score, percentage or verdict is ever shown.
  expect(document.body.textContent).not.toMatch(/%|puan|başarı|hazırsın/i);
});

test("each label has its own wording; not-in-source says it does not mean wrong; conflict names the numbers", async () => {
  const user = userEvent.setup();
  api.selfCheck.mockResolvedValue(result);
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "x");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  await screen.findByText(/4 iddia/);
  expect(screen.getByText("Bu iddia için materyallerinde kanıt bulunamadı. Yanlış demek değil.")).toBeInTheDocument();
  expect(screen.getByText("Sayı farklı: sen 128 yazdın, kaynakta 64 geçiyor.")).toBeInTheDocument();
  expect(screen.getByText("Kaynakta bulunamayan: şifreleme.")).toBeInTheDocument();
  expect(screen.getByText("Metin ile kaynak farklı dillerde; yalnızca teknik terimler (TCP, SYN) karşılaştırıldı.")).toBeInTheDocument();
  for (const name of ["Kaynakta var", "Kaynakta yok", "Kaynakla çelişiyor", "Kısmen"])
    expect(screen.getAllByText(name, { selector: ".board-badge" }).length).toBe(1);
  expect(screen.getByText("Kontrol edilmeyen 1 cümle")).toBeInTheDocument();
});

test("clicking the source link opens that material and segment", async () => {
  const user = userEvent.setup();
  api.selfCheck.mockResolvedValue(result);
  const onOpenSource = vi.fn();
  render(<SelfCheck courseId="course" onOpenSource={onOpenSource} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "x");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  const first = (await screen.findAllByRole("listitem"))[0];
  await user.click(within(first).getByRole("button", { name: "Kaynağa git · Chapter_3 · Sayfa 4" }));
  expect(onOpenSource).toHaveBeenCalledWith({ material_id: material.id, id: sid });
});

test("a failed check keeps the text and says so in short Turkish", async () => {
  const user = userEvent.setup();
  api.selfCheck.mockRejectedValue(Object.assign(new Error("Kontrol şu anda yapılamadı. Yeniden deneyin."), { code: "AI_SERVICE_UNAVAILABLE" }));
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  const area = screen.getByLabelText("Konuyu kendi cümlelerinle yaz");
  await user.type(area, "UDP bağlantısız çalışır.");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Kontrol şu anda yapılamadı. Yeniden deneyin. Yazdığın metin korundu.");
  expect(area).toHaveValue("UDP bağlantısız çalışır.");
  expect(screen.getByRole("button", { name: "Kontrol et" })).toBeEnabled();
});

test("the text survives while loading; no claims found shows an empty state; edited text marks the result as old", async () => {
  const user = userEvent.setup();
  let resolve;
  api.selfCheck.mockReturnValue(new Promise((r) => (resolve = r)));
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  const area = screen.getByLabelText("Konuyu kendi cümlelerinle yaz");
  await user.type(area, "Bence zor.");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(screen.getByRole("button", { name: "Kontrol ediliyor…" })).toBeDisabled();
  expect(area).toHaveValue("Bence zor.");
  resolve({ claims: [], skipped: [{ text: "Bence zor.", reason: "OPINION" }], summary: { IN_SOURCE: 0, NOT_IN_SOURCE: 0, CONFLICTS: 0, PARTIAL: 0, UNCHECKED: 0, total: 0 }, truncated: false });
  expect(await screen.findByText(/Kontrol edilecek bir iddia bulunamadı/)).toBeInTheDocument();
  await user.type(area, " daha");
  expect(screen.getByText(/bu sonuç önceki metne aittir/)).toBeInTheDocument();
});

test("workspace: the Araçlar tile leads to the Kendin Anlat tab", async () => {
  const user = userEvent.setup();
  render(<LearningWorkspace courseId="course" />);
  await user.click(await screen.findByRole("tab", { name: "Araçlar" }));
  await user.click(await screen.findByRole("button", { name: /Kendin Anlat/ }));
  expect(navigate).toHaveBeenCalledWith("/dersler/course/kontrol");
});

test("a source link in a check result opens the source", async () => {
  const user = userEvent.setup();
  const onOpenSource = vi.fn();
  api.selfCheck.mockResolvedValue(result);
  render(<SelfCheck courseId="course" onOpenSource={onOpenSource} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "TCP üç yollu el sıkışma kullanır.");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  const first = (await screen.findAllByRole("listitem"))[0];
  await user.click(within(first).getByRole("button", { name: /Kaynağa git/ }));
  expect(onOpenSource).toHaveBeenCalledWith({ material_id: material.id, id: sid });
});

test("a compound claim lists each half with its own badge, and a conflicting half names the number", async () => {
  const user = userEvent.setup();
  const compound = {
    ...result,
    claims: [{
      text: "TCP el sıkışma kullanır ve Ethernet çerçevesi 9000 bayttır.", label: "CONFLICTS", translated: false, matched_terms: [],
      sources: [source()], missing_terms: [], unmatched_numbers: [], conflict: { kind: "NUMBER", claim: ["9000"], source: ["1500"] },
      parts: [
        { text: "TCP el sıkışma kullanır", label: "IN_SOURCE", sources: [source()], missing_terms: [], unmatched_numbers: [], conflict: null, parts: [] },
        { text: "Ethernet çerçevesi 9000 bayttır", label: "CONFLICTS", sources: [source()], missing_terms: [], unmatched_numbers: [], conflict: { kind: "NUMBER", claim: ["9000"], source: ["1500"] }, parts: [] },
      ],
    }],
    summary: { IN_SOURCE: 0, NOT_IN_SOURCE: 0, CONFLICTS: 1, PARTIAL: 0, UNCHECKED: 0, total: 1 },
  };
  api.selfCheck.mockResolvedValue(compound);
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "x");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  const parts = await screen.findByRole("list", { name: "İddianın parçaları" });
  expect(within(parts).getAllByRole("listitem")).toHaveLength(2);
  expect(within(parts).getByText("Kaynakta var")).toBeInTheDocument();
  expect(within(parts).getByText(/Sayı farklı: sen 9000 yazdın, kaynakta 1500 geçiyor/)).toBeInTheDocument();
});

test("the rest of a long text is checked on request and the earlier results stay", async () => {
  const user = userEvent.setup();
  const claim = (t, label) => ({ text: t, label, translated: false, matched_terms: [], sources: label === "IN_SOURCE" ? [source()] : [], missing_terms: [], unmatched_numbers: [], conflict: null, parts: [] });
  const sum = (o) => ({ IN_SOURCE: 0, NOT_IN_SOURCE: 0, CONFLICTS: 0, PARTIAL: 0, UNCHECKED: 0, ...o });
  api.selfCheck
    .mockResolvedValueOnce({ claims: [claim("Birinci iddia metni burada", "IN_SOURCE")], skipped: [], summary: sum({ IN_SOURCE: 1, total: 1 }), truncated: true, remaining: 1, next_offset: 1 })
    .mockResolvedValueOnce({ claims: [claim("İkinci iddia metni burada", "NOT_IN_SOURCE")], skipped: [], summary: sum({ NOT_IN_SOURCE: 1, total: 1 }), truncated: false, remaining: 0, next_offset: 2 });
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "uzun metin");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  await user.click(await screen.findByRole("button", { name: "Kalan 1 iddiayı kontrol et" }));
  expect(api.selfCheck).toHaveBeenLastCalledWith("course", { text: "uzun metin", offset: 1 }, expect.any(AbortSignal));
  expect(await screen.findByText("İkinci iddia metni burada")).toBeInTheDocument();
  expect(screen.getByText("Birinci iddia metni burada")).toBeInTheDocument();
  expect(screen.getByText(/2 iddia karşılaştırıldı/).closest("p")).toHaveTextContent("Yazdığın 2 iddia karşılaştırıldı: 1 kaynakta var, 1 kaynakta yok");
  expect(screen.queryByRole("button", { name: /Kalan/ })).toBeNull();
});

test("a claim compared through a translation shows the translation, a dictionary match says so", async () => {
  const user = userEvent.setup();
  const row = (translation) => ({ text: "TCP el sıkışma kullanır", label: "IN_SOURCE", translated: true, matched_terms: [], translation, sources: [source()], missing_terms: [], unmatched_numbers: [], conflict: null, parts: [] });
  api.selfCheck.mockResolvedValue({
    ...result,
    claims: [row({ text: "TCP uses a handshake", method: "model", to: "en" }), row({ text: null, method: "dictionary", to: "en" })],
    summary: { IN_SOURCE: 2, NOT_IN_SOURCE: 0, CONFLICTS: 0, PARTIAL: 0, UNCHECKED: 0, total: 2 },
  });
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "x");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(await screen.findByText("Çeviri üzerinden karşılaştırıldı (İngilizce): “TCP uses a handshake”")).toBeInTheDocument();
  expect(screen.getByText("Kaynak başka dilde; terimler sözlükle eşlenerek karşılaştırıldı.")).toBeInTheDocument();
});

test("rule-based conflicts are explained: opposite word, swapped direction, reversed comparison", async () => {
  const user = userEvent.setup();
  const row = (text, conflict) => ({ text, label: "CONFLICTS", translated: false, matched_terms: [], translation: null, sources: [source()], missing_terms: [], unmatched_numbers: [], conflict, parts: [] });
  api.selfCheck.mockResolvedValue({
    ...result,
    claims: [
      row("a", { kind: "ANTONYM", claim: ["decreases"], source: ["increases"] }),
      row("b", { kind: "DIRECTION", claim: ["server", "client"], source: ["client", "server"] }),
      row("c", { kind: "COMPARISON", claim: ["udp", "tcp"], source: ["tcp", "udp"] }),
    ],
    summary: { IN_SOURCE: 0, NOT_IN_SOURCE: 0, CONFLICTS: 3, PARTIAL: 0, UNCHECKED: 0, total: 3 },
  });
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "x");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(await screen.findByText("Kaynakta zıt ifade var: sen “decreases” yazdın, kaynakta “increases” geçiyor.")).toBeInTheDocument();
  expect(screen.getByText("Kaynakta yön ters: kaynakta istemci → sunucu, sen sunucu → istemci yazdın.")).toBeInTheDocument();
  expect(screen.getByText("Kaynakta karşılaştırma ters yazılmış.")).toBeInTheDocument();
});

test("a meaning warning is a note with the source quote; the badge stays what the words said", async () => {
  const user = userEvent.setup();
  api.selfCheck.mockResolvedValue({
    ...result,
    claims: [{ text: "Süreç A, B'yi bekler", label: "IN_SOURCE", translated: false, matched_terms: [], translation: null, sources: [source()], missing_terms: [], unmatched_numbers: [], conflict: null, parts: [], meaning_warning: { quote: "Process B waits for process A" } }],
    summary: { IN_SOURCE: 1, NOT_IN_SOURCE: 0, CONFLICTS: 0, PARTIAL: 0, UNCHECKED: 0, total: 1 },
  });
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "x");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(await screen.findByRole("note", { name: "" })).toBeDefined();
  expect(screen.getByText("Anlam farklı olabilir, kaynağa bak: “Process B waits for process A”")).toBeInTheDocument();
  expect(screen.getByText("Kaynakta var", { selector: ".board-badge" })).toBeInTheDocument();
});

test("found with a part that could not be compared says so", async () => {
  const user = userEvent.setup();
  const part = (text, label) => ({ text, label, sources: [], missing_terms: [], unmatched_numbers: [], conflict: null, parts: [], meaning_warning: null });
  api.selfCheck.mockResolvedValue({
    ...result,
    claims: [{ text: "TCP el sıkışma kullanır ve sunucu SYNACK ile yanıt verir", label: "IN_SOURCE", partly_unchecked: true, translated: false, matched_terms: [], translation: null, meaning_warning: null, sources: [source()], missing_terms: [], unmatched_numbers: [], conflict: null,
      parts: [part("TCP el sıkışma kullanır", "IN_SOURCE"), part("sunucu SYNACK ile yanıt verir", "UNCHECKED")] }],
    summary: { IN_SOURCE: 1, NOT_IN_SOURCE: 0, CONFLICTS: 0, PARTIAL: 0, UNCHECKED: 0, total: 1 },
  });
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "x");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(await screen.findByText("Karşılaştırılabilen kısımlar kaynakta var; bir kısmı karşılaştırılamadı.")).toBeInTheDocument();
  expect(screen.getAllByText("Kaynakta var", { selector: ".board-badge" })).toHaveLength(2); // the claim and its found part
  expect(screen.getByText("Karşılaştırılamadı", { selector: ".board-badge" })).toBeInTheDocument();
});

test("preparation starts when the panel is shown, and a waiting check tells how many materials are being prepared", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    let finish;
    api.selfCheck.mockReturnValue(new Promise((r) => (finish = r)));
    api.selfCheckPrepare.mockResolvedValue({ started: true });
    api.selfCheckReadiness.mockResolvedValue({ total: 7, pending: 4, preparing: true });
    render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
    expect(api.selfCheckPrepare).toHaveBeenCalledWith("course");
    await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "x");
    await user.click(screen.getByRole("button", { name: "Kontrol et" }));
    await vi.advanceTimersByTimeAsync(3500);
    expect(await screen.findByText(/4 materyal ilk kez hazırlanıyor; bu bir kez birkaç dakika sürebilir\./)).toBeInTheDocument();
    finish({ ...result });
  } finally {
    vi.useRealTimers();
  }
});

test("a direction the source does not state is explained, not shown as found", async () => {
  const user = userEvent.setup();
  api.selfCheck.mockResolvedValue({
    ...result,
    claims: [{ text: "Sunucu istemciye SYN gönderir", label: "PARTIAL", note: "DIRECTION_UNCONFIRMED", partly_unchecked: false, translated: false, matched_terms: [], translation: null, meaning_warning: null, sources: [source()], missing_terms: [], unmatched_numbers: [], conflict: null, parts: [] }],
    summary: { IN_SOURCE: 0, NOT_IN_SOURCE: 0, CONFLICTS: 0, PARTIAL: 1, UNCHECKED: 0, total: 1 },
  });
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "x");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(await screen.findByText(/kimden kime olduğu \(yön\) kaynakta açıkça yazmıyor/)).toBeInTheDocument();
  expect(screen.getByText("Kısmen", { selector: ".board-badge" })).toBeInTheDocument();
});

test("with a source open, the check is limited to it by default; the student can widen it to the course", async () => {
  const user = userEvent.setup();
  api.selfCheck.mockResolvedValue(result);
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} openSource={{ id: "pdf_net", title: "Chapter_3" }} />);
  expect(screen.getByRole("radio", { name: /Açık kaynaktan aklımda kalanlar/ })).toBeChecked();
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "TCP üç yollu el sıkışma kullanır.");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(api.selfCheck).toHaveBeenLastCalledWith(
    "course", { text: "TCP üç yollu el sıkışma kullanır.", material_ids: ["pdf_net"] }, expect.any(AbortSignal));
  expect(await screen.findByText(/Kapsam:/)).toHaveTextContent("Chapter_3");

  await user.click(screen.getByRole("radio", { name: "Tüm ders kaynakları" }));
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(api.selfCheck).toHaveBeenLastCalledWith(
    "course", { text: "TCP üç yollu el sıkışma kullanır." }, expect.any(AbortSignal));
});

test("without an open source the open-source choice is disabled and the whole course is checked", async () => {
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  const [open, course] = screen.getAllByRole("radio");
  expect(open).toBeDisabled();
  expect(course).toBeChecked();
});

test("a claim not found shows the closest source sentence as something to compare with, not as support, and offers no web search", async () => {
  const user = userEvent.setup();
  api.selfCheck.mockResolvedValue({
    ...result,
    claims: [{
      text: "Zaman aşımında cwnd yarıya indirilir.", label: "NOT_IN_SOURCE", related_only: true,
      sources: [source({ quote: "sets cwnd to 1 MSS" })], missing_terms: [], unmatched_numbers: [], conflict: null,
    }],
    skipped: [], summary: { IN_SOURCE: 0, NOT_IN_SOURCE: 1, CONFLICTS: 0, PARTIAL: 0, UNCHECKED: 0, total: 1 },
  });
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "Zaman aşımında cwnd yarıya indirilir.");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(await screen.findByText(/en yakın cümlesi aşağıda/)).toBeInTheDocument();
  expect(screen.getByText("Kaynakta yok")).toBeInTheDocument();
  expect(screen.getByText(/sets cwnd to 1 MSS/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Web'de ara" })).toBeNull();
  expect(screen.getByRole("button", { name: /Kaynağa git/ })).toBeInTheDocument();
});

test("a lone term is not judged: the student is asked what they know about it", async () => {
  const user = userEvent.setup();
  api.selfCheck.mockResolvedValue({
    claims: [], skipped: [{ text: "TCP.", reason: "TOO_SHORT" }],
    summary: { IN_SOURCE: 0, NOT_IN_SOURCE: 0, CONFLICTS: 0, PARTIAL: 0, UNCHECKED: 0, total: 0 }, truncated: false,
  });
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "TCP.");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(await screen.findByText("“TCP” hakkında ne biliyorsun? Ne yaptığını ya da nasıl çalıştığını tam cümlelerle yaz.")).toBeInTheDocument();
});
test("kaynakta yok: neden söylenir ve en yakın kaynak sayfasına gidilebilir", async () => {
  const user = userEvent.setup();
  const claim = { text: "TCP paketleri şifreler.", label: "NOT_IN_SOURCE", related_only: true, sources: [source()], missing_terms: ["şifreler"], unmatched_numbers: [], conflict: null };
  api.selfCheck.mockResolvedValue({ ...result, claims: [claim], skipped: [], summary: { IN_SOURCE: 0, NOT_IN_SOURCE: 1, CONFLICTS: 0, PARTIAL: 0, UNCHECKED: 0, total: 1 } });
  const onOpenSource = vi.fn();
  render(<SelfCheck courseId="course" onOpenSource={onOpenSource} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "x");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(await screen.findByText("Nedeni: incelenen kaynak bölümlerinde şu sözcükler geçmiyor: şifreler.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Kaynağa git · Chapter_3 · Sayfa 4" }));
  expect(onOpenSource).toHaveBeenCalledWith({ material_id: material.id, id: sid });
});

const one = (text, label) => ({
  claims: [{ text, label, sources: [], missing_terms: [], unmatched_numbers: [], conflict: label === "CONFLICTS" ? { kind: "ANTONYM", claim: ["son"], source: ["ilk"] } : null }],
  skipped: [],
  summary: { IN_SOURCE: 0, NOT_IN_SOURCE: 0, CONFLICTS: 0, PARTIAL: 0, UNCHECKED: 0, total: 1, [label]: 1 },
});

test("çapa kelimeler dörtlü gösterilir ve değiştirilir; yoksa satır görünmez", async () => {
  const user = userEvent.setup();
  api.selfCheckTerms.mockResolvedValue({ terms: ["LIFO", "yığın", "push", "pop", "kuyruk"] });
  const { unmount } = render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  const list = await screen.findByRole("list", { name: "Çapa kelimeler" });
  expect(within(list).getAllByRole("listitem").map((x) => x.textContent)).toEqual(["LIFO", "yığın", "push", "pop"]);
  await user.click(screen.getByRole("button", { name: "Farklı terimler göster" }));
  expect(within(list).getAllByRole("listitem").map((x) => x.textContent)).toEqual(["kuyruk"]);
  unmount();
  api.selfCheckTerms.mockResolvedValue({ terms: [] });
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  expect(screen.queryByRole("list", { name: "Çapa kelimeler" })).toBeNull();
});

test("Eminim + çelişki notu; düzeltip tekrar kontrol edince Önce → Şimdi ve işaret sıfırlanır", async () => {
  const user = userEvent.setup();
  api.selfCheck
    .mockResolvedValueOnce(one("Kuyrukta son giren ilk çıkar", "CONFLICTS"))
    .mockResolvedValueOnce(one("Kuyrukta ilk giren ilk çıkar", "IN_SOURCE"));
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  const box = screen.getByLabelText("Konuyu kendi cümlelerinle yaz");
  await user.type(box, "Kuyrukta son giren ilk çıkar");
  await user.click(screen.getByRole("button", { name: "Eminim" }));
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(await screen.findByText("Emindin, ama bu cümle kaynakla çelişiyor.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Eminim" })).toHaveAttribute("aria-pressed", "false");
  await user.click(screen.getByRole("button", { name: "Düzelt ve tekrar kontrol et" }));
  expect(box).toHaveFocus();
  await user.clear(box);
  await user.type(box, "Kuyrukta ilk giren ilk çıkar");
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect((await screen.findByText(/^Önce:/)).textContent).toBe("Önce: Kaynakla çelişiyor → Şimdi: Kaynakta var");
  expect(screen.getByText(/Önceki cümlen:/)).toHaveTextContent("Kuyrukta son giren ilk çıkar");
  expect(screen.queryByText("Emindin, ama bu cümle kaynakla çelişiyor.")).toBeNull();
});

test("the draft is kept for the next visit, a hint word is added to the text, several sources can be picked", async () => {
  const user = userEvent.setup();
  api.selfCheckTerms.mockResolvedValue({ terms: ["segment", "ACK"] });
  api.selfCheck.mockResolvedValue(result);
  const first = render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  await user.type(screen.getByLabelText("Konuyu kendi cümlelerinle yaz"), "TCP");
  await user.click(await screen.findByRole("button", { name: "segment" }));
  expect(screen.getByLabelText("Konuyu kendi cümlelerinle yaz")).toHaveValue("TCP segment");
  first.unmount();
  render(<SelfCheck courseId="course" onOpenSource={vi.fn()} />);
  expect(screen.getByLabelText("Konuyu kendi cümlelerinle yaz")).toHaveValue("TCP segment");
  await user.click(screen.getByRole("radio", { name: "Seçtiğim kaynaklar" }));
  await user.click(await screen.findByRole("checkbox", { name: material.title }));
  await user.click(screen.getByRole("button", { name: "Kontrol et" }));
  expect(api.selfCheck).toHaveBeenLastCalledWith("course", { text: "TCP segment", material_ids: [material.id] }, expect.any(AbortSignal));
});
