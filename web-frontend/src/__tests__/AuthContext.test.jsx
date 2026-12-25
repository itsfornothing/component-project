import { describe, it, expect } from 'vitest';
import { decodeJwtPayload } from '../context/AuthContext.jsx';

function encodeBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function makeUnsignedToken(payload) {
  const header = encodeBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256' })));
  const body = encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  return `${header}.${body}.fake-signature`;
}

describe('decodeJwtPayload', () => {
  it('decodes an unpadded base64url payload', () => {
    const payload = {
      sub: 'user-1',
      role: 'officer',
      departmentId: 'dept-1',
      name: 'Zoë ??>',
    };
    const decoded = decodeJwtPayload(makeUnsignedToken(payload));
    expect(decoded).toEqual(payload);
  });

  it('decodes payloads with explicit base64url padding', () => {
    const token = makeUnsignedToken({ sub: '1', role: 'citizen' });
    const [, body] = token.split('.');
    const remainder = body.length % 4;
    const padded = body + '='.repeat(remainder === 0 ? 0 : 4 - remainder);
    expect(decodeJwtPayload(`h.${body}.s`)).toEqual({ sub: '1', role: 'citizen' });
    expect(decodeJwtPayload(`h.${padded}.s`)).toEqual({ sub: '1', role: 'citizen' });
  });

  it('returns null for malformed tokens', () => {
    expect(decodeJwtPayload('not-a-jwt')).toBeNull();
    expect(decodeJwtPayload('a.!!!.c')).toBeNull();
    expect(decodeJwtPayload('')).toBeNull();
  });
});
