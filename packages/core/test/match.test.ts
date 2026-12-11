import { describe, expect, it } from 'vitest';
import { pickMatch } from '../src/match';

const read = (m: { name: string; year?: number }) => m;

describe('pickMatch', () => {
  it('a film from a clearly different year is not the same film', () => {
    expect(pickMatch([{ name: 'Panchayat', year: 2020 }], 'Panchayat', 2026, read)).toBeUndefined();
  });
  it('a series still matches when our year is a later season', () => {
    expect(pickMatch([{ name: 'Panchayat', year: 2020 }], 'Panchayat', 2026, read, false)?.year).toBe(2020);
  });
  it('a matching year alone never picks a different name', () => {
    expect(pickMatch([{ name: 'Jeevan Ya Bheema Con', year: 2019 }], 'Jeevan Bheema Yojana', 2019, read)).toBeUndefined();
  });
  it('a folder name without the apostrophe still matches', () => {
    expect(pickMatch([{ name: "The Devil's Hour", year: 2022 }], 'The Devils Hour', 2026, read, false)?.year).toBe(2022);
  });
  it('prefers the entry from the right year', () => {
    const list = [{ name: 'Dune', year: 1984 }, { name: 'Dune', year: 2021 }];
    expect(pickMatch(list, 'Dune', 2021, read)?.year).toBe(2021);
  });
});
