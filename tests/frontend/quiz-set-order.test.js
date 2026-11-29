import { describe, expect, test } from "vitest";
import { orderSetQuestions } from "../../src/lib/quiz-set-order";

const q = (id, available = true) => ({ id, available });

describe("quiz set order (E2E O7)", () => {
  test("a question keeps its place when the finished set is listed by slot", () => {
    // While generating: the cloze (slot 5) was made before the retried multiple choice (slot 1).
    let o = orderSetQuestions([], [q("cloze"), q("tf"), q("short"), q("open")]);
    expect(o.ids).toEqual(["cloze", "tf", "short", "open"]);
    // Finished: the server now lists by slot, the multiple choice first.
    o = orderSetQuestions(o.ids, [q("mc"), q("tf"), q("short"), q("open"), q("cloze")]);
    expect(o.ids).toEqual(["cloze", "tf", "short", "open", "mc"]);
    expect(new Set(o.ids).size).toBe(5);
  });

  test("unavailable or removed questions drop out", () => {
    const o = orderSetQuestions(["a", "b", "c"], [q("a"), q("b", false)]);
    expect(o.questions.map((x) => x.id)).toEqual(["a"]);
  });
});
