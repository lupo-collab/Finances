import { describe, expect, it } from 'vitest';
import { cleanClientId } from '../src/live';

const ID = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com';

describe('cleanClientId', () => {
  it('keeps a clean id as it is', () => {
    expect(cleanClientId(ID)).toBe(ID);
  });
  it('drops spaces, line breaks and invisible characters a copy-paste can carry', () => {
    expect(cleanClientId(` ${ID}\n`)).toBe(ID);
    expect(cleanClientId(`​${ID} ﻿`)).toBe(ID);
    expect(cleanClientId(ID.replace('-', '-‍'))).toBe(ID);
  });
  it('returns an empty string for a missing id', () => {
    expect(cleanClientId(undefined)).toBe('');
    expect(cleanClientId(' ​ ')).toBe('');
  });
});
