import assert from 'node:assert/strict';
import { LowerPdfSectionConflict, requireLowerGradeBundle, reviewLowerPdfSections } from '../src/standalone/lowerGradeImport';
import type { ParsedExamBundle } from '../src/types/exam';

const row = (numara: string, sinif: string) => ({
  numara, sinif, name: 'Örnek ' + numara, studentKey: numara,
  record: { dereceler: { sinif: 3 }, toplam: {}, subjects: {} },
}) as ParsedExamBundle['records'][number];
const records = [row('15','6-A'), row('19','')];
const approval = { from:'', to:'6-XX' };
assert.throws(() => reviewLowerPdfSections(records,6,undefined,6),
  error => error instanceof LowerPdfSectionConflict && error.correction.from === '' && error.correction.to === '6-XX');
assert.equal(records[1].sinif,'');
assert.doesNotThrow(() => reviewLowerPdfSections(records,6,approval,5));
assert.equal(records[1].sinif,'');
reviewLowerPdfSections(records,6,approval,6);
assert.equal(records[1].sinif,'6-XX');
assert.equal(records[1].record.dereceler.sinif,undefined);
const mixed = [row('1','6-A'),row('2','7-B'),row('3','')];
reviewLowerPdfSections(mixed,6,approval,6);
assert.throws(() => requireLowerGradeBundle({records:mixed} as ParsedExamBundle,6));
const duplicate = [row('015','6-A'),row('15','')];
reviewLowerPdfSections(duplicate,6,approval,6);
assert.equal(duplicate[1].sinif,'');
const wrong = [row('1','6-A'),row('2','3-B')];
assert.throws(() => reviewLowerPdfSections(wrong,6), LowerPdfSectionConflict);
reviewLowerPdfSections(wrong,6,{from:'3-B',to:'6-B'});
assert.equal(wrong[1].sinif,'6-B');
