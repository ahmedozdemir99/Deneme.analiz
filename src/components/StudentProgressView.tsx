import { useEffect, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { SUBJECT_LIST, SUBJECT_MAP, type StudentProfile, type SubjectKey } from '../types/exam';
import { aggregateStudentKazanimlar, formatTrDelta, formatTrNumber, getSortedExams } from '../utils/analytics';
import { readStudentReport } from '../utils/studentAccess';

export function StudentProgressView({ studentId, onSignOut }: { studentId: string; onSignOut: () => void }) {
  const [result, setResult] = useState<{ student: StudentProfile | null; failed: boolean }>();
  const [refresh, setRefresh] = useState(0);
  const [subject, setSubject] = useState<SubjectKey | 'total'>('total');

  useEffect(() => {
    let active = true;
    readStudentReport(studentId)
      .then(student => { if (active) setResult({ student, failed: false }); })
      .catch(() => { if (active) setResult({ student: null, failed: true }); });
    return () => { active = false; };
  }, [studentId, refresh]);

  const student = result?.student;
  const records = student ? getSortedExams(student) : [];
  const latest = records.at(-1);
  const previous = records.at(-2);
  const missing = student ? aggregateStudentKazanimlar(student).filter(gap => gap.status !== 'basarili') : [];
  const graph = records.map((exam, i) => ({
    index: i + 1,
    name: exam.examName,
    net: subject === 'total' ? exam.toplam.net : exam.subjects[subject]?.net,
  }));

  return (
    <main className="mx-auto min-h-dvh max-w-4xl space-y-4 px-4 py-6 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Gelişim Takibim</h1>
          {student && <p className="mt-1 text-sm text-slate-600">{student.name} · {student.sinif}</p>}
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={!result} onClick={() => {
            setResult(undefined);
            setRefresh(value => value + 1);
          }} className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold disabled:opacity-60">Yenile</button>
          <button type="button" onClick={onSignOut} className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold">Çıkış Yap</button>
        </div>
      </header>
      {!result && <p role="status" className="text-sm">Sonuçlar yükleniyor…</p>}
      {result?.failed && <p role="alert" className="rounded-lg bg-amber-50 p-4 text-sm text-amber-950">
        Sonuçlar açılamadı. Yeniden deneyin veya öğretmeninizden öğrenci eşleşmesini kontrol etmesini isteyin.
      </p>}
      {student && !latest && <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm">Henüz tamamlanmış deneme sonucu bulunmuyor.</p>}
      {latest && (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="font-semibold">Son Denemem</h2>
            <p className="mt-1 text-sm text-slate-600">{latest.examName} · {latest.examDate}</p>
            <p className="mt-2 text-xl font-bold">{formatTrNumber(latest.toplam.net)} net</p>
            {latest.lgsPuan > 0 && <p className="text-sm text-slate-600">LGS puanı {formatTrNumber(latest.lgsPuan)}</p>}
            {previous && <p className="text-sm text-slate-600">Önceki denemeye göre {formatTrDelta(latest.toplam.net - previous.toplam.net)} net</p>}
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Net Gelişimim</h2>
              <label className="flex items-center gap-2 text-sm">
                Ders
                <select value={subject} onChange={event => {
                  const value = event.target.value;
                  if (value === 'total' || SUBJECT_LIST.some(item => item.key === value)) setSubject(value as SubjectKey | 'total');
                }} className="min-h-10 rounded-lg border border-slate-300 px-2">
                  <option value="total">Toplam Net</option>
                  {SUBJECT_LIST.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
                </select>
              </label>
            </div>
            <div className="mt-3 h-52">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={graph}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="index" />
                  <YAxis width={36} />
                  <Tooltip labelFormatter={index => graph.find(point => point.index === Number(index))?.name ?? ''} />
                  <Line dataKey="net" name="Net" stroke="#1d4ed8" strokeWidth={2} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="font-semibold">Deneme Geçmişim</h2>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {[...records].reverse().map(exam => <li key={exam.examId} className="flex justify-between gap-3 py-2">
                <span>{exam.examName} <span className="text-slate-600">· {exam.examDate}</span></span>
                <span className="shrink-0 font-semibold">{formatTrNumber(exam.toplam.net)} net</span>
              </li>)}
            </ul>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="font-semibold">Tekrar Edeceğim Kazanımlar</h2>
            {missing.length ? <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {missing.map(gap => <li key={gap.subject + ':' + gap.text} className="py-2">
                <span className="font-semibold">{SUBJECT_MAP[gap.subject].label}</span> · {gap.text}
              </li>)}
            </ul> : <p className="mt-2 text-sm text-slate-600">Bu denemelerde tekrar edilecek kazanım görünmüyor.</p>}
          </section>
        </>
      )}
    </main>
  );
}
