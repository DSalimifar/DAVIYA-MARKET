import { describe, expect, it } from 'vitest';
import { isAllowedOrigin } from './cors';

describe('CORS origin policy', () => {
  it('allows requests without an Origin header', () => {
    expect(isAllowedOrigin(undefined, [], true)).toBe(true);
  });

  it('allows explicitly configured origins in production', () => {
    expect(isAllowedOrigin('https://pos.example.ir', ['https://pos.example.ir'], true)).toBe(true);
    expect(isAllowedOrigin('https://evil.example.ir', ['https://pos.example.ir'], true)).toBe(false);
  });

  it('allows private LAN origins in development so phones and tablets can connect', () => {
    expect(isAllowedOrigin('http://192.168.1.20:5173', [], false)).toBe(true);
    expect(isAllowedOrigin('http://10.0.0.5:5173', [], false)).toBe(true);
    expect(isAllowedOrigin('http://172.20.3.4:5173', [], false)).toBe(true);
    expect(isAllowedOrigin('http://shop-pc.local:5173', [], false)).toBe(true);
  });

  it('still rejects public origins in development', () => {
    expect(isAllowedOrigin('https://evil.example.ir', [], false)).toBe(false);
    expect(isAllowedOrigin('http://172.40.0.1:5173', [], false)).toBe(false);
  });

  it('never allows private LAN origins in production unless configured', () => {
    expect(isAllowedOrigin('http://192.168.1.20:5173', [], true)).toBe(false);
    expect(isAllowedOrigin('http://192.168.1.20:5173', ['*'], true)).toBe(true);
  });
});
