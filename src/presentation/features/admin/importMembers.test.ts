import { describe, expect, it } from 'vitest';
import { fixPhone, IMPORT_COLUMNS, parseCsv, readImport, toIsoDate } from './importMembers';

const HEAD = IMPORT_COLUMNS.map((c) => c.header).join(',');
const ROW = 'Ada,Obi,12/05/1990,female,Ada@Example.com,8031234567,Abuja,"12, Palm Street",social media,,Ngozi Obi,Sister,08031234568';

describe('import members', () => {
  it('reads quoted cells, semicolons and a byte order mark', () => {
    expect(parseCsv('\uFEFFa;b\r\n"x;1";"say ""hi"""\r\n')).toEqual([['a', 'b'], ['x;1', 'say "hi"']]);
  });

  it('accepts a good row and tidies what Excel changes', () => {
    const [row] = readImport(`${HEAD}\n${ROW}`);
    expect(row.errors).toEqual([]);
    expect(row.line).toBe(2);
    expect(row.form).toMatchObject({
      dateOfBirth: '1990-05-12', gender: 'Female', email: 'ada@example.com', phone: '08031234567',
      stateOfResidence: 'FCT', residentialAddress: '12, Palm Street', howHeardAboutUs: 'Social media',
    });
  });

  it('explains what is wrong with a row, including repeated emails', () => {
    const rows = readImport(`${HEAD}\n${ROW}\n\n${ROW.replace('female', 'x').replace('12/05/1990', '31/02/1990')}`);
    expect(rows[1].line).toBe(4);
    expect(rows[1].errors).toEqual([
      'Enter a valid date of birth.', 'Gender must be Female, Male or Other.', 'Same email as row 2.',
    ]);
  });

  it('rejects files it cannot use', () => {
    expect(() => readImport('Name\nAda')).toThrow(/missing: First name/);
    expect(() => readImport(HEAD)).toThrow(/no members/);
    expect(() => readImport([HEAD, ...Array(201).fill(ROW)].join('\n'))).toThrow(/up to 200/);
  });

  it('reads dates day first and restores the first 0 of a phone', () => {
    expect([toIsoDate('1990-5-2'), toIsoDate('02/05/1990'), toIsoDate('soon')]).toEqual(['1990-05-02', '1990-05-02', '']);
    expect([fixPhone('8031234567'), fixPhone('08031234567')]).toEqual(['08031234567', '08031234567']);
  });
});
