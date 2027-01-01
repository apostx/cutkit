import { describe, expect, it } from 'vitest';
import { countWords, speakingTime } from '../src/model/prompter';
import { behindMotion } from '../src/picture/behind';

describe('súgógép', () => {
  it('a szavakat és az elmondás idejét számolja', () => {
    expect(countWords('  Sziasztok!\n\nMa  kenyeret sütünk. ')).toBe(4);
    expect(countWords(' ')).toBe(0);
    expect(speakingTime('egy két há négy', 120)).toBe(2);
  });
});

describe('szöveg az ember mögött', () => {
  it('beúszik, a helyén marad, majd elhalványul', () => {
    expect(behindMotion(0, 5)).toEqual({ alpha: 0, drop: 0.06 });
    expect(behindMotion(2, 5)).toEqual({ alpha: 1, drop: 0 });
    expect(behindMotion(4.9, 5).alpha).toBeLessThan(0.7);
    expect(behindMotion(0.5, 1).alpha).toBe(1); // rövid szövegnél is eléri a teljes erőt
  });
});
