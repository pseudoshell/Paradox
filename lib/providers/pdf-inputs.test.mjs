import assert from 'node:assert/strict';
import test from 'node:test';
import { MIN_FILE_INPUT_BALANCE_USD, allowsFileInputs, pdfNamesInRequest } from './pdf-inputs.ts';

const dataPdf = 'data:application/pdf;base64,JVBERi0=';

test('an attached PDF is counted from the request shape the formatter reads', () => {
  assert.deepEqual(pdfNamesInRequest([{ pdfs: [{ name: 'probe.pdf', data: dataPdf }] }]), ['probe.pdf']);
  assert.deepEqual(
    pdfNamesInRequest([{ attachments: [{ category: 'pdf', name: 'report.pdf', url: dataPdf }] }]),
    ['report.pdf'],
  );
});

test('images and text attachments are not treated as file input', () => {
  const names = pdfNamesInRequest([{
    pdfs: [],
    attachments: [
      { category: 'image', name: 'shot.png', url: 'data:image/png;base64,AAA' },
      { category: 'code', name: 'main.ts', url: dataPdf },
    ],
  }]);
  assert.deepEqual(names, []);
});

test('an attachment without a usable URL is not sent and not counted', () => {
  const names = pdfNamesInRequest([
    { pdfs: [{ name: 'broken.pdf', data: 'javascript:alert(1)' }] },
    { attachments: [{ category: 'pdf', name: 'no-url.pdf' }] },
    { attachments: [{ category: 'pdf', name: 'blob.pdf', url: 'blob:https://example.com/x' }] },
  ]);
  assert.deepEqual(names, []);
});

test('the provider takes files at the balance it states, and not below it', () => {
  assert.equal(allowsFileInputs(MIN_FILE_INPUT_BALANCE_USD), true);
  assert.equal(allowsFileInputs(MIN_FILE_INPUT_BALANCE_USD - 0.01), false);
  assert.equal(allowsFileInputs(0), false);
  assert.equal(allowsFileInputs(-0.2), false);
  assert.equal(allowsFileInputs(null), true, 'an unknown balance must not block a turn');
});
