import assert from 'node:assert/strict';
import { decodeBackupHistory, encodeBackupHistory } from '../src/standalone/backupHistoryCodec';

const legacy = '{"archive":{"exams":[],"students":[]},"branches":[]}';
assert.equal(await decodeBackupHistory(legacy), legacy);
const archive = JSON.stringify({archive:{exams:[],students:[],lowerGrades:{5:{exams:[],students:Array.from({length:600},(_,i)=>({id:i,name:'Örnek Şûle 😃',subject:'Türkçe',notes:'varsayılan '.repeat(24)}))}}},branches:[]});
const compressed = await encodeBackupHistory(archive);
assert.ok(compressed.length < archive.length / 3);
assert.equal(await decodeBackupHistory(compressed), archive);
await assert.rejects(decodeBackupHistory(compressed.slice(0,-16)), /doğrulanamadı/);
assert.equal(await decodeBackupHistory(await encodeBackupHistory('{"tiny":true}')), '{"tiny":true}');
console.log('Legacy history, UTF-8 gzip round trip, and corrupt history guard verified.');
