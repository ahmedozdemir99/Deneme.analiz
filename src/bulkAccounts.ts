import { FirebaseError } from 'firebase/app';
import { collection, doc, getDocsFromServer, limit, query, serverTimestamp, writeBatch } from 'firebase/firestore';
import { read, utils, writeFile } from 'xlsx';
import { sharedDb } from './firebase';
import { administratorEmail, type AccountImport } from './studentAccess';

type PreviewRow = { line: number; email: string; role: string; number: string; name?: string } &
  ({ entry: AccountImport } | { error: string });

const imports = () => collection(sharedDb, 'denemeAccountImports');
const normalize = (value: string) => value.trim().toLocaleLowerCase('tr');

function decodeCsv(data: ArrayBuffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1254').decode(data);
  }
}

export async function previewAccountFile(file: File): Promise<{ rows: PreviewRow[]; available: boolean }> {
  const data = await file.arrayBuffer();
  const workbook = /\.csv$/i.test(file.name)
    ? read(decodeCsv(data), { type: 'string', raw: true })
    : read(data, { type: 'array', raw: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const values = sheet ? utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: '', blankrows: true }) : [];
  const headers = (values.shift() ?? []).map(normalize);
  const emailColumn = headers.findIndex((value) => ['e-posta', 'eposta', 'email', 'e-mail'].includes(value));
  const roleColumn = headers.indexOf('rol');
  const numberColumn = headers.findIndex((value) => ['okul no', 'okul numarası', 'numara'].includes(value));
  if (emailColumn < 0 || roleColumn < 0) throw new Error('İlk satırda E-posta ve Rol sütunları olmalı. Öğrenciler için Okul No sütununu da ekleyin.');
  const input = values.map((cells, index) => ({
    line: index + 2,
    email: (cells[emailColumn] ?? '').trim().toLowerCase(),
    role: normalize(cells[roleColumn] ?? ''),
    number: (cells[numberColumn] ?? '').trim(),
  })).filter((row) => row.email || row.role || row.number);
  if (!input.length) throw new Error('Dosyada aktarılacak hesap satırı bulunamadı.');

  const [studentRecords, available] = await Promise.all([
    input.some((row) => row.role === 'öğrenci')
      ? getDocsFromServer(collection(sharedDb, 'denemeArchives', 'bilge_ortak_arsiv', 'students'))
      : null,
    getDocsFromServer(query(imports(), limit(1))).then(() => true).catch((error) => {
      if (!(error instanceof FirebaseError) || error.code !== 'permission-denied') throw error;
      return false;
    }),
  ]);
  const studentsByNumber = new Map<string, { id: string; name: string; number: string }[]>();
  for (const record of studentRecords?.docs ?? []) {
    const { name, numara } = record.data();
    if (typeof name !== 'string' || typeof numara !== 'string') continue;
    const key = numara.trim();
    const students = studentsByNumber.get(key) ?? [];
    students.push({ id: record.id, name, number: numara });
    studentsByNumber.set(key, students);
  }
  const emailCounts = new Map<string, number>();
  const numberCounts = new Map<string, number>();
  for (const { email, role, number } of input) {
    emailCounts.set(email, (emailCounts.get(email) ?? 0) + 1);
    if (role === 'öğrenci' && number) numberCounts.set(number, (numberCounts.get(number) ?? 0) + 1);
  }
  const rows = input.map((row): PreviewRow => {
    const { email, role, number } = row;
    if (email.length > 160 || !/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email)) return { ...row, error: 'Geçerli bir e-posta girin.' };
    if (email === administratorEmail) return { ...row, error: 'Yönetici hesabı toplu işlemle değiştirilemez.' };
    if ((emailCounts.get(email) ?? 0) > 1) return { ...row, error: 'Bu e-posta dosyada birden fazla kez var.' };
    if (role === 'öğretmen') return { ...row, entry: { email, role: 'teacher' } };
    if (role !== 'öğrenci') return { ...row, error: 'Rol sütununda Öğrenci veya Öğretmen yazmalı.' };
    if (!number) return { ...row, error: 'Öğrenci için okul numarası gerekli.' };
    if ((numberCounts.get(number) ?? 0) > 1) return { ...row, error: 'Bu okul numarası dosyada birden fazla kez var.' };
    const matches = studentsByNumber.get(number) ?? [];
    if (matches.length !== 1) return { ...row, error: matches.length ? 'Ortak arşivde bu okul numarasına sahip birden fazla öğrenci var.' : 'Okul numarası ortak arşivde bulunamadı.' };
    const [student] = matches;
    return { ...row, name: student.name, entry: { email, role: 'student', studentId: student.id, studentNumber: student.number, studentName: student.name } };
  });
  return { rows, available };
}

export async function saveAccountImports(entries: AccountImport[]) {
  const collectionRef = imports();
  const result = { saved: 0, failed: new Set<string>() };
  for (let start = 0; start < entries.length; start += 15) {
    const group = entries.slice(start, start + 15);
    const batch = writeBatch(sharedDb);
    for (const { email, ...data } of group) batch.set(doc(collectionRef, email), { ...data, updatedAt: serverTimestamp() });
    try {
      await batch.commit();
      result.saved += group.length;
    } catch {
      for (const entry of group) result.failed.add(entry.email);
    }
  }
  return result;
}

export function downloadAccountTemplate() {
  const workbook = utils.book_new();
  const sheet = utils.aoa_to_sheet([['E-posta', 'Rol', 'Okul No']]);
  utils.book_append_sheet(workbook, sheet, 'Hesaplar');
  writeFile(workbook, 'deneme-analiz-hesap-listesi.xlsx');
}
