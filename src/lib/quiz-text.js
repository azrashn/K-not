// Bir PDF satır sonu cümlenin ortasına düşerse soru iki satıra bölünmüş görünür ("… m" / "tablo boyutudur.").
// Sonraki satır küçük harf ya da rakamla devam ediyorsa satır sonu boşluk olur. Kasıtlı satırlar
// (ör. "Kaynakta kullanılan kavramla tamamla:" ön eki) büyük harfle başlayan satırlardır ve korunur.
export const joinWrappedLines = (text) =>
  typeof text === 'string' ? text.replace(/([^\n:])\n(?=[a-zçğıöşü0-9(_])/g, '$1 ') : text
