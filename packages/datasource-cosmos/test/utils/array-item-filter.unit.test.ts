import ArrayItemFilter from '../../src/utils/array-item-filter';

describe('ArrayItemFilter.matchesCondition', () => {
  describe('NotIContains', () => {
    it.each([
      ['Hello World', 'xyz', true],
      ['Hello World', 'WORLD', false],
      ['Hello World', 'world', false],
      [null, 'world', false],
      [42, 'world', false],
    ])('field %p with value %p should match: %p', (fieldValue, value, expected) => {
      expect(
        ArrayItemFilter.matchesCondition({ name: fieldValue }, 'name', 'NotIContains', value),
      ).toBe(expected);
    });
  });
});
