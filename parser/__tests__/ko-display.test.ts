// The Korean transcript as the operator sees it: native verse numbers become digits, other words stay.

import { describe, expect, it } from 'vitest';
import { showVerseNumbers } from '../ko/display';

describe('showVerseNumbers', () => {
  it.each([
    ['갈라디아서 두 장 세 절', '갈라디아서 2장 3절'],
    ['갈라디아서 두장 세절 말씀', '갈라디아서 2장 3절 말씀'],
    ['로마서 여덟 장 스물여덟 절을 보면', '로마서 8장 28절을 보면'],
    ['로마서 여덟 장 스물 여덟 절', '로마서 8장 28절'],
    ['시편 스물세 편 한 절', '시편 23편 1절'],
    ['시편 백 열아홉 편 백다섯 절', '시편 119편 105절'],
    ['갈라디아서 두장세절', '갈라디아서 2장3절'],
    ['갈라디아서두장 세절', '갈라디아서2장 3절'],
    ['열여섯 절에서 열여덟 절까지', '16절에서 18절까지'],
  ])('%s', (said, shown) => {
    expect(showVerseNumbers(said)).toBe(shown);
  });

  it.each(['창세기 1장 1절', '갈라디아서 이 장 삼 절', '두 장로님이 오셨습니다', '한 장면', '네 절기', '한편 바울은', '한 편의 시', '이 세 절을 보면', '이십 세 절', '두 사람이', '만세 절', ''])(
    'leaves "%s" as it is',
    (said) => {
      expect(showVerseNumbers(said)).toBe(said);
    },
  );
});
