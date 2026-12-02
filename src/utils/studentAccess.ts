import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  runTransaction,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { sharedDb } from '../firebase';
import type { StudentProfile } from '../types/exam';
import { sanitizeFirestoreId } from './cloudBackup';

const archivePath = ['denemeArchives', 'bilge_ortak_arsiv', 'students'] as const;
const studentAccessCollection = collection(sharedDb, 'denemeStudentAccess');

export type DenemeAccess =
  | { role: 'teacher'; canLinkStudents: boolean }
  | { role: 'student'; studentId: string }
  | { role: 'unassigned' };

export function normalizeStudentEmail(email: string): string {
  return email.trim().toLowerCase();
}

function archiveStudent(id: string) {
  return doc(sharedDb, ...archivePath, id);
}

export async function readDenemeAccess(user: User): Promise<DenemeAccess> {
  const config = await getDocFromServer(doc(sharedDb, 'denemeAccess', 'config'));
  const mode = config.data()?.mode;
  const teacher = await getDocFromServer(doc(sharedDb, 'denemeTeachers', user.uid));
  if (teacher.data()?.active === true) return { role: 'teacher', canLinkStudents: mode === 'students' };

  if (mode === 'students' && user.email) {
    const link = await getDocFromServer(doc(studentAccessCollection, normalizeStudentEmail(user.email)));
    const studentId = link.data()?.studentId;
    if (typeof studentId === 'string') return { role: 'student', studentId };
  }
  return { role: 'unassigned' };
}

export async function readStudentReport(studentId: string): Promise<StudentProfile> {
  const snapshot = await getDocFromServer(archiveStudent(studentId));
  const data = snapshot.data();
  if (!data || !Array.isArray(data.exams)) throw new Error('Öğrenci raporu bulunamadı.');
  return { id: snapshot.id, name: data.name, numara: data.numara, sinif: data.sinif, exams: data.exams };
}

export async function listStudentEmails(student: StudentProfile): Promise<string[]> {
  const studentId = sanitizeFirestoreId(student.id, 'stu');
  const snapshot = await getDocsFromServer(query(studentAccessCollection, where('studentId', '==', studentId)));
  return snapshot.docs.map(link => link.id).sort();
}

export async function linkStudentEmail(student: StudentProfile, email: string): Promise<void> {
  const normalizedEmail = normalizeStudentEmail(email);
  if (!/^[^\s/]+@[^\s/]+\.[^\s/]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    throw new Error('Öğrencinin geçerli Google e-posta adresini girin.');
  }
  const studentId = sanitizeFirestoreId(student.id, 'stu');
  const link = doc(studentAccessCollection, normalizedEmail);
  await runTransaction(sharedDb, async tx => {
    const current = await tx.get(link);
    if (current.exists()) throw new Error('Bu Google hesabı zaten eşleştirilmiş. Önce eski bağlantıyı kaldırın.');

    const snapshot = await tx.get(archiveStudent(studentId));
    const data = snapshot.data();
    if (!data || data.name !== student.name || data.numara !== student.numara || data.sinif !== student.sinif) {
      throw new Error('Öğrencinin güncel kaydını önce ortak buluta yedekleyin.');
    }
    // Recheck the identity when serving a report so reusing an archive ID cannot reveal a different pupil's results.
    tx.set(link, { studentId, name: data.name, number: data.numara, classroom: data.sinif });
  });
}

export function unlinkStudentEmail(student: StudentProfile, email: string): Promise<void> {
  const link = doc(studentAccessCollection, normalizeStudentEmail(email));
  const studentId = sanitizeFirestoreId(student.id, 'stu');
  return runTransaction(sharedDb, async tx => {
    const snapshot = await tx.get(link);
    if (snapshot.data()?.studentId === studentId) tx.delete(link);
  });
}
