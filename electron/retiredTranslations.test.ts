import { describe, expect, it } from 'vitest';
import { withoutRetired } from './retiredTranslations';

describe('settings saved when 개역한글 was built in', () => {
  it('takes it off the list and keeps the rest in order', () => {
    expect(withoutRetired(['KRV', 'NIV', 'WEB'])).toEqual(['NIV', 'WEB']);
    expect(withoutRetired(['KRV'])).toEqual([]);
  });

  it('leaves other lists alone', () => {
    expect(withoutRetired(['WEB', 'KLB'])).toBeNull();
    expect(withoutRetired([])).toBeNull();
  });
});
