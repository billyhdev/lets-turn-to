import { describe, expect, it } from 'vitest';
import { htmlToText, parsePassageJson, passageId, pickBibles } from './content';

const ref = { book: 43, chapter: 3, verseStart: 16, verseEnd: 17 };

describe('passage ids', () => {
  it('builds USFM ids', () => {
    expect(passageId({ book: 43, chapter: 3, verseStart: 16, verseEnd: 16 })).toBe('JHN.3.16');
    expect(passageId(ref)).toBe('JHN.3.16-JHN.3.17');
    expect(passageId({ book: 1, chapter: 1, verseStart: 1, verseEnd: 1 })).toBe('GEN.1.1');
    expect(passageId({ book: 66, chapter: 22, verseStart: 21, verseEnd: 21 })).toBe('REV.22.21');
    expect(passageId({ book: 62, chapter: 4, verseStart: 8, verseEnd: 8 })).toBe('1JN.4.8');
  });
});

describe('JSON passage content', () => {
  const content = [
    {
      name: 'para',
      type: 'tag',
      attrs: { style: 'p' },
      items: [
        { name: 'verse', type: 'tag', attrs: { number: '16', style: 'v', sid: 'JHN 3:16' }, items: [{ text: '16', type: 'text' }] },
        { text: 'For God so loved the world that he gave his one and only Son,', type: 'text', attrs: { verseId: 'JHN.3.16' } },
        {
          name: 'note',
          type: 'note',
          attrs: { style: 'f', caller: '+' },
          items: [
            { name: 'char', type: 'tag', attrs: { style: 'fr' }, items: [{ text: '3:16 ', type: 'text', attrs: { verseId: 'JHN.3.16' } }] },
            { name: 'char', type: 'tag', attrs: { style: 'ft' }, items: [{ text: 'Or his only begotten Son', type: 'text', attrs: { verseId: 'JHN.3.16' } }] },
          ],
        },
        { text: ' that whoever believes in him shall not perish', type: 'text', attrs: { verseId: 'JHN.3.16' } },
      ],
    },
    {
      name: 'para',
      type: 'tag',
      attrs: { style: 'q1' },
      items: [{ text: 'but have eternal life.', type: 'text', attrs: { verseId: 'JHN.3.16' } }],
    },
    {
      name: 'para',
      type: 'tag',
      attrs: { style: 'p' },
      items: [
        { name: 'verse', type: 'tag', attrs: { number: '17', style: 'v', sid: 'JHN 3:17' }, items: [{ text: '17', type: 'text' }] },
        { text: 'For God did not send his Son into the world to condemn the world.', type: 'text', attrs: { verseId: 'JHN.3.17' } },
      ],
    },
  ];

  it('keeps verse text as given, without numbers or notes, joining paragraphs with a space', () => {
    const r = parsePassageJson(content, ref);
    expect(r.verses).toEqual([
      { verse: 16, text: 'For God so loved the world that he gave his one and only Son, that whoever believes in him shall not perish but have eternal life.' },
      { verse: 17, text: 'For God did not send his Son into the world to condemn the world.' },
    ]);
  });

  it('collects footnotes by verse, without the origin reference', () => {
    expect(parsePassageJson(content, ref).footnotes).toEqual([{ verse: 16, text: 'Or his only begotten Son' }]);
  });

  it('ignores verses outside the passage and odd input', () => {
    expect(parsePassageJson(content, { ...ref, verseEnd: 16 }).verses.map((v) => v.verse)).toEqual([16]);
    expect(parsePassageJson(null, ref)).toEqual({ verses: [], footnotes: [] });
  });
});

describe('joined verses (The Message)', () => {
  it('labels a block that covers several verses', () => {
    const msg = [
      {
        name: 'para',
        type: 'tag',
        items: [
          { name: 'verse', type: 'tag', attrs: { number: '16-18', sid: 'JHN 3:16-18' }, items: [{ text: '16-18', type: 'text' }] },
          { text: 'This is how much God loved the world.', type: 'text', attrs: { verseId: 'JHN.3.16-JHN.3.18' } },
        ],
      },
    ];
    expect(parsePassageJson(msg, { book: 43, chapter: 3, verseStart: 16, verseEnd: 16 }).verses).toEqual([
      { verse: 16, text: 'This is how much God loved the world.', label: '16–18' },
    ]);
  });
});

describe('choosing the key’s Bibles', () => {
  it('prefers abbreviations, then names, English only', () => {
    const picked = pickBibles([
      { id: 'a', abbreviation: 'NIV11', name: 'New International Version 2011', language: { id: 'eng' } },
      { id: 'b', abbreviation: 'NLT', name: 'New Living Translation', language: { id: 'eng' } },
      { id: 'c', abbreviation: 'xyz', name: 'The Message', language: { id: 'eng' } },
      { id: 'd', abbreviation: 'NIV', name: 'Nueva Versión Internacional', language: { id: 'spa' } },
    ]);
    expect(picked.map((p) => [p.code, p.bible.id])).toEqual([
      ['NIV', 'a'],
      ['NLT', 'b'],
      ['MSG', 'c'],
    ]);
  });
});

describe('choosing the key’s Korean Bible', () => {
  it('takes the Korean Living Bible, and only from the Korean ones', () => {
    const picked = pickBibles([
      { id: 'a', abbreviation: 'KLB', name: 'Kalam Living Bible', language: { id: 'eng' } },
      { id: 'b', abbreviation: 'KOKLB', name: 'Korean Living Bible 1985', language: { id: 'kor' } },
      { id: 'c', abbreviation: 'NIV', name: 'Not the English one', language: { id: 'kor' } },
    ]);
    expect(picked.map((p) => [p.code, p.bible.id])).toEqual([
      ['KLB', 'b'],
      ['KLB-A', 'a'], // the English one, offered under its own code
      ['NIV-C', 'c'],
    ]);
  });
});

describe('offering everything on the key', () => {
  const eng = (id: string, abbreviation: string, name: string) => ({ id, abbreviation, name, language: { id: 'eng' } });
  const codes = (list: Parameters<typeof pickBibles>[0]) => pickBibles(list).map((p) => p.code);

  it('adds the other English and Korean versions by name, after the well-known ones', () => {
    const kor = { id: 'k', abbreviation: 'KRNB', name: 'A Korean Bible', language: { id: 'kor' } };
    expect(codes([eng('1', 'NASB', 'New American Standard Bible'), eng('2', 'engASV', 'American Standard Version'), kor, eng('3', 'NIV', 'New International Version')])).toEqual([
      'NIV',
      'KRNB',
      'ASV',
      'NASB',
    ]);
  });

  it('leaves out the built-in versions and other languages', () => {
    expect(codes([eng('1', 'engKJV', 'King James Version'), eng('2', 'WEB', 'World English Bible'), { ...eng('3', 'RVR', 'Reina Valera'), language: { id: 'spa' } }])).toEqual([]);
  });

  it('leaves out versions whose verse numbers differ, which could show the wrong verse', () => {
    expect(codes([eng('1', 'engDRA', 'Douay-Rheims American 1899'), eng('2', 'engLXXup', 'Brenton English Septuagint'), eng('3', 'JPS', 'JPS TaNaKH 1917')])).toEqual([]);
  });

  it('keeps two editions with the same abbreviation apart, whatever order they arrive in', () => {
    const a = eng('aaaaaa11', 'ASV', 'American Standard Version');
    const b = eng('bbbbbb22', 'ASV', 'American Standard Version');
    expect(codes([a, b])).toEqual(['ASV', 'ASV-BBBBBB']);
    expect(codes([b, a])).toEqual(['ASV', 'ASV-BBBBBB']);
  });
});

describe('notices', () => {
  it('turns API HTML into plain text', () => {
    expect(htmlToText('<p>Copyright &copy; 2011 by <b>Biblica, Inc.&reg;</b></p>')).toBe('Copyright © 2011 by Biblica, Inc.®');
  });
});
