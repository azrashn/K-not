import { expect, test } from "vitest";
import { matchPrevious, wordDiff } from "../../src/lib/self-check-compare";

const claim = (text, label = "CONFLICTS") => ({ text, label });

test("eşleşme sıra numarasına değil benzerliğe bakar; çok değişen cümle eşleşmez", () => {
  const before = [claim("Kuyrukta son giren eleman ilk çıkar"), claim("UDP güvenilir bir protokoldür")];
  const now = [claim("UDP güvenilir bir protokol değildir"), claim("Ağaçların kökü tek düğümdür"), claim("Kuyrukta ilk giren eleman ilk çıkar")];
  expect(matchPrevious(now, before)).toEqual([before[1], null, before[0]]);
});

test("bir önceki iddia yalnızca bir yeni iddiayla eşleşir", () => {
  const before = [claim("TCP güvenilir bir protokoldür")];
  const out = matchPrevious([claim("TCP güvenilir bir protokoldür"), claim("TCP güvenilir bir protokoldür evet")], before);
  expect(out.filter(Boolean)).toHaveLength(1);
});

test("fark yalnızca değişen sözcüğü işaretler", () => {
  const d = wordDiff("Kuyrukta son giren ilk çıkar", "Kuyrukta ilk giren ilk çıkar");
  expect(d.before.filter((w) => w.changed).map((w) => w.word)).toEqual(["son"]);
  expect(d.after.filter((w) => w.changed).map((w) => w.word)).toEqual(["ilk"]);
});
