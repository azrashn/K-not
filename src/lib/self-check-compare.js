// "Düzelt ve tekrar kontrol et": yeni sonuçtaki cümleyi önceki denemedeki cümleyle eşleştirir.
// Yalnızca ekrandaki oturum içindir; hiçbir şey kaydedilmez.

const words = (text) => text.toLocaleLowerCase("tr").match(/[\p{L}\p{N}]+/gu) || [];

// Ortak sözcüklerin payı (0..1). Sıra değil sözcükler karşılaştırılır.
export function similarity(a, b) {
  const x = new Set(words(a));
  const y = new Set(words(b));
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared += 1;
  return shared / (x.size + y.size - shared);
}

export const MATCH_MIN = 0.5;

// Her yeni iddiaya en fazla bir önceki iddia: önce en benzer çiftler. Çok değişen (bölünen, birleşen,
// baştan yazılan) cümle eşleşmez; yanlış iki etiketi yan yana göstermektense hiç göstermemek doğrudur.
export function matchPrevious(claims, previous = []) {
  const pairs = [];
  claims.forEach((c, i) =>
    previous.forEach((p, k) => {
      const score = similarity(c.text, p.text);
      if (score >= MATCH_MIN) pairs.push({ i, k, score });
    }),
  );
  pairs.sort((a, b) => b.score - a.score);
  const out = claims.map(() => null);
  const used = new Set();
  for (const { i, k } of pairs) {
    if (out[i] || used.has(k)) continue;
    out[i] = previous[k];
    used.add(k);
  }
  return out;
}

// Sözcük sırasını koruyan fark (en uzun ortak dizi): [{ word, changed }] her iki cümle için.
export function wordDiff(before, after) {
  const a = before.split(/\s+/).filter(Boolean);
  const b = after.split(/\s+/).filter(Boolean);
  const key = (w) => words(w).join("");
  const table = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      table[i][j] = key(a[i]) === key(b[j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const left = a.map((word) => ({ word, changed: true }));
  const right = b.map((word) => ({ word, changed: true }));
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (key(a[i]) === key(b[j])) {
      left[i].changed = right[j].changed = false;
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) i += 1;
    else j += 1;
  }
  return { before: left, after: right };
}
