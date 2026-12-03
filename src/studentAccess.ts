import { FirebaseError } from 'firebase/app';
import type { User } from 'firebase/auth';
import { doc, getDocFromServer, runTransaction, setDoc } from 'firebase/firestore';
import { sharedDb } from './firebase';
import type { StudentProfile } from './types/exam';
import { sanitizeFirestoreId } from './utils/cloudBackup';

const archiveId = 'bilge_ortak_arsiv';
const administratorEmail = 'ahmedkadiri99@gmail.com';

function studentDocument(id: string) {
  return doc(sharedDb, 'denemeArchives', archiveId, 'students', id);
}

function linkDocument(uid: string) {
  return doc(sharedDb, 'denemeStudentLinks', uid);
}

export async function readDenemeRole(user: User): Promise<'admin' | 'teacher' | 'student'> {
  try {
    const config = await getDocFromServer(doc(sharedDb, 'denemeAccessConfig', 'studentPortal'));
    if (config.data()?.enabled !== true) return 'teacher';
  } catch (error) {
    // The previous deployed rules do not expose the rollout document.
    if (!(error instanceof FirebaseError) || error.code !== 'permission-denied') throw error;
    await getDocFromServer(doc(sharedDb, 'denemeArchives', archiveId));
    return 'teacher';
  }

  if (user.email === administratorEmail) return 'admin';
  const [profile, admin, legacy] = await Promise.all([
    getDocFromServer(doc(sharedDb, 'users', user.uid)),
    getDocFromServer(doc(sharedDb, 'admins', user.uid)),
    getDocFromServer(doc(sharedDb, 'denemeLegacyTeachers', user.uid)),
  ]);
  if (admin.exists()) return 'admin';
  return profile.data()?.role === 'teacher' || legacy.exists() ? 'teacher' : 'student';
}

export async function readStudentResults(uid: string): Promise<StudentProfile | null> {
  const link = await getDocFromServer(linkDocument(uid));
  if (!link.exists()) return null;
  const student = await getDocFromServer(studentDocument(link.data().studentId));
  if (!student.exists()) return null;
  const { numara, name, sinif, exams } = student.data();
  if (!Array.isArray(exams)) throw new Error('Öğrenci kaydı okunamadı.');
  return { id: student.id, numara, name, sinif, exams };
}

export async function linkDenemeStudent(uid: string, student: StudentProfile) {
  const snapshot = await getDocFromServer(studentDocument(sanitizeFirestoreId(student.id, 'stu')));
  const record = snapshot.data();
  if (!record || record.numara !== student.numara || record.name !== student.name) {
    throw new Error('Öğrenci ortak arşivde bulunamadı. Önce güncel arşivi ortak buluta yedekleyin veya buluttan geri yükleyin.');
  }
  await setDoc(linkDocument(uid), {
    studentId: snapshot.id,
    studentNumber: record.numara,
    studentName: record.name,
  });
}

export async function unlinkDenemeStudent(uid: string, student: StudentProfile) {
  const ref = linkDocument(uid);
  await runTransaction(sharedDb, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.data()?.studentId !== sanitizeFirestoreId(student.id, 'stu')) {
      throw new Error('Bu hesap seçili öğrenciye bağlı değil.');
    }
    transaction.delete(ref);
  });
}
