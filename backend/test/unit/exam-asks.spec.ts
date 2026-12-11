import { askOf, buildExamProfile, examStyleHint, mergeExamProfiles } from '../../src/learning/exam-style';

// Written for this test; labels were fixed before the rules ran.
const CASES: [string, ReturnType<typeof askOf>][] = [
  ['TCP nedir?', 'DEFINITION'],
  ['Soket kavramını tanımlayınız.', 'DEFINITION'],
  ['Karma tablosu ne demektir?', 'DEFINITION'],
  ['What is a socket?', 'DEFINITION'],
  ['Define flow control.', 'DEFINITION'],
  ['Yığın ile kuyruk arasındaki fark nedir?', 'COMPARISON'],
  ['TCP ile UDP protokollerini karşılaştırınız.', 'COMPARISON'],
  ['Compare circuit switching and packet switching.', 'COMPARISON'],
  ['What is the difference between a process and a thread?', 'COMPARISON'],
  ['Dizide arama neden ikili aramayla hızlanır?', 'REASONING'],
  ['Alıcı tamponu dolarsa ne olur? Açıklayınız.', 'REASONING'],
  ['“UDP güvenilmezdir” ifadesi niçin eksiktir?', 'REASONING'],
  ['Why does TCP retransmit segments?', 'REASONING'],
  ['What happens if the second segment is lost?', 'REASONING'],
  ['1 Gbps hatta 8000 bitlik paketin iletim gecikmesi kaç mikrosaniyedir?', 'CALCULATION'],
  ['Verilen dizinin ortalamasını hesaplayınız.', 'CALCULATION'],
  ['How many segments are needed to send 4000 bytes?', 'CALCULATION'],
  ['İşletim sisteminde kaç tür zamanlayıcı vardır?', null],
  ['Bir sunucu 500 sorgu alıyor. TCP mi UDP mi seçersiniz?', null],
  ['Aşağıdaki kodun çıktısını yazınız.', null],
  ['Ağ tıkanıklığı nedeniyle paket kaybı yaşayan bir sistem tasarlayınız.', null],
];

test.each(CASES)('%s → %s', (question, expected) => expect(askOf(question)).toBe(expected));

const EXAM = '1) TCP nedir?\n2) TCP ile UDP arasındaki farkı yazınız.\n3) Paket kaybı neden olur?\n4) Aşağıdaki çıktıyı yazınız.';

test('the profile counts what its questions ask and leaves the unmatched out', () => {
  const profile = buildExamProfile(EXAM);
  expect(profile.asks).toEqual({ REASONING: 1, COMPARISON: 1, CALCULATION: 0, DEFINITION: 1 });
  expect(examStyleHint(profile)).toContain('Sorularda istenen: gerekçe 1, karşılaştırma 1, tanım 1.');
});

test('counts are summed only when every merged exam has them', () => {
  const profile = buildExamProfile(EXAM);
  expect(mergeExamProfiles([profile, profile]).asks).toEqual({ REASONING: 2, COMPARISON: 2, CALCULATION: 0, DEFINITION: 2 });
  const { asks: _old, ...saved } = profile;
  expect(mergeExamProfiles([profile, saved]).asks).toBeUndefined();
  expect(examStyleHint(saved)).not.toContain('Sorularda istenen');
});
