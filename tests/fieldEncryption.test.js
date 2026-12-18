const assert = require('node:assert/strict');
const test = require('node:test');
require('dotenv').config();

const { decryptBuffer, decryptString, encryptBuffer, encryptString } = require('../utils/fieldEncryption');

test('encrypted resume bytes decrypt to the original data', () => {
  const original = Buffer.from('%PDF-1.7 sensitive resume contents');
  assert.deepEqual(decryptBuffer(encryptBuffer(original)), original);
});

test('encrypted field values do not contain their plaintext', () => {
  const value = '123456789012';
  const encrypted = encryptString(value);
  assert.notEqual(encrypted, value);
  assert.equal(encrypted.includes(value), false);
  assert.equal(decryptString(encrypted), value);
});

test('unencrypted legacy field values remain readable during migration', () => {
  assert.equal(decryptString('123456789012'), '123456789012');
});

test('tampered encrypted data fails authentication', () => {
  const encrypted = encryptBuffer(Buffer.from('private data'));
  encrypted[encrypted.length - 1] ^= 1;
  assert.throws(() => decryptBuffer(encrypted));
});

