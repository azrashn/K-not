import { buildPool, onePoolLanguage, textLanguage } from '../../../src/learning/generation/source-pool';

const EN = 'The transport layer is built on the services of the network layer. It adds a header to the message and it is used by the application. A segment is sent to the receiver and the receiver is the end of the path.';
const TR = 'Taşıma katmanı ağ katmanının hizmetlerini kullanır ve bir başlık ekler. Bu başlık ile uygulama mesajı bir segment olarak gönderilir. Alıcı da bu segmenti her zaman bir bütün olarak alır ve daha sonra uygulamaya verir. Bu en çok kullanılan yöntemdir.';
const material = (id: string) => ({ id, title: id, kind: 'DOCUMENT', status: 'READY', version: 1 }) as any;
const seg = (id: string, text: string) => ({ id, text, location: {} }) as any;

test('textLanguage names a clearly English or Turkish text, and nothing for a bare label', () => {
  expect(textLanguage(EN)).toBe('en');
  expect(textLanguage(TR)).toBe('tr');
  expect(textLanguage('TCP UDP')).toBeNull();
});

test('a course in two languages is asked in the language with more usable parts', () => {
  const pool = buildPool(
    [material('a'), material('b')],
    new Map([['a', [seg('e1', EN), seg('e2', EN)]], ['b', [seg('t1', TR)]]]),
  );
  const one = onePoolLanguage(pool);
  expect(one.parts.map((p) => p.id)).toEqual(['e1', 'e2']);
  expect(one.parts.map((p) => p.order)).toEqual([0, 1]);
  expect(one.capacity).toBe(2);
});

test('a pool in one language is returned as it is', () => {
  const pool = buildPool([material('a')], new Map([['a', [seg('e1', EN), seg('e2', EN)]]]));
  expect(onePoolLanguage(pool)).toBe(pool);
});
