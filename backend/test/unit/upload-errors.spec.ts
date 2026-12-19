import { PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import { ApiExceptionFilter, tooLargeMessage, uploadLimits } from '../../src/common/errors';

const MIB = 1024 * 1024;
const limits = uploadLimits({ uploadMaxBytes: 30 * MIB });

function run(exception: unknown, url: string) {
  const res: any = { status: jest.fn(() => res), json: jest.fn(() => res) };
  const host: any = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ originalUrl: url, url }) }) };
  new ApiExceptionFilter({ uploadMaxBytes: 30 * MIB } as any).catch(exception, host);
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
}

test('limits per type: PDF from config, PPTX/TXT study limit', () => {
  expect(limits.PDF).toBe(30 * MIB);
  expect(limits.PPTX).toBe(limits.TXT);
});

test('E2E O3: multer "File too large" becomes a Turkish message naming the PDF limit', () => {
  const r = run(new PayloadTooLargeException('File too large'), '/api/courses/c1/documents');
  expect(r.status).toBe(413);
  expect(r.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  expect(r.body.error.message).toBe('Dosya 30 MB sınırını aşıyor. PDF dosyaları en fazla 30 MB olabilir.');
});

test('study file and video routes name their own limits', () => {
  expect(tooLargeMessage('/api/courses/c1/knowledge/materials', limits)).toMatch(/^Dosya 20 MB sınırını aşıyor\. PPTX ve TXT/);
  expect(tooLargeMessage('/api/courses/c1/videos', limits)).toBe('Video 100 MB sınırını aşıyor.');
  expect(tooLargeMessage('/api/other', limits)).not.toMatch(/too large/i);
});

test('framework 415 is Turkish and lists the supported types', () => {
  const r = run(new UnsupportedMediaTypeException(), '/api/courses/c1/documents');
  expect(r.body.error.message).toBe('Bu dosya türü desteklenmiyor. PDF, PPTX, Word (.docx) ya da TXT yükleyin.');
});
