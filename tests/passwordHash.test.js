const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const test = require('node:test');

const { hashPassword, verifyPassword, isPrehashedPassword } = require('../utils/passwordHash');
const { getPasswordPolicyErrors } = require('../utils/passwordPolicy');

test('password policy requires five characters, an initial capital, a number, and a special character', () => {
  assert.deepEqual(getPasswordPolicyErrors('Ab1!x'), []);
  assert.match(getPasswordPolicyErrors('ab1!x').join(' '), /uppercase letter/);
  assert.match(getPasswordPolicyErrors('Abc!x').join(' '), /number/);
  assert.match(getPasswordPolicyErrors('Ab12x').join(' '), /special character/);
  assert.match(getPasswordPolicyErrors('A1!x').join(' '), /5 characters/);
  assert.match(getPasswordPolicyErrors('Ab1 x').join(' '), /special character/);
  assert.deepEqual(getPasswordPolicyErrors(`Ab1!${'x'.repeat(100)}`), []);
});

test('password hashes accept long passwords beyond bcrypt’s native byte limit', async () => {
  const password = `${'LongPassword9!'.repeat(12)}extra`;
  const storedHash = await hashPassword(password);

  assert.equal(isPrehashedPassword(storedHash), true);
  assert.equal(await verifyPassword(password, storedHash), true);
  assert.equal(await verifyPassword(`${password}different`, storedHash), false);
});

test('password verification still supports existing bcrypt hashes', async () => {
  const password = 'LegacyPassword9!';
  const legacyHash = await bcrypt.hash(password, 4);

  assert.equal(isPrehashedPassword(legacyHash), false);
  assert.equal(await verifyPassword(password, legacyHash), true);
  assert.equal(await verifyPassword('wrong-password', legacyHash), false);
});
