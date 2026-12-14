import { describe, expect, it } from 'vitest';
import { deckIndex, moveDeck } from '@/lib/partner-deck';
describe('navegação da apresentação', () => {
  it('mantém o slide informado no link', () => { expect(deckIndex('7')).toBe(6); });
  it('usa o primeiro slide para coordenadas inválidas', () => { for (const v of [null, '0', '-1', '13', 'abc', '1.5']) expect(deckIndex(v)).toBe(0); });
  it('não avança além do último slide nem volta antes do primeiro', () => { expect(moveDeck(11, 1)).toBe(11); expect(moveDeck(0, -1)).toBe(0); expect(moveDeck(3, 1)).toBe(4); });
});
