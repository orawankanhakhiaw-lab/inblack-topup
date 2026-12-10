import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cookieToken,cookie,COOKIE,hash} from './session.js';
import {otpCode,otpDigest} from './otp.js';
test('OTP format and keyed digest is scoped to email',()=>{
 for(let i=0;i<100;i++)assert.match(otpCode(),/^\d{6}$/);
 assert.notEqual(otpDigest('secret','a@test.example','123456'),otpDigest('secret','b@test.example','123456'));
 assert.notEqual(otpDigest('secret','a@test.example','123456'),otpDigest('other','a@test.example','123456'));
});
test('secure host-only cookie and strict token parser',()=>{
 const token='a'.repeat(64);
 assert.equal(cookieToken('other=1; '+COOKIE+'='+token),token);
 assert.equal(cookieToken(COOKIE+'='+token+'; '+COOKIE+'='+token),null);
 assert.equal(cookieToken(COOKIE+'=bad'),null);
 assert.match(cookie(token),/Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=86400/);
 assert.notEqual(hash(token),token);
});
