import { GeneralOutcomeFollowup, type SaveGeneralOutcomes } from './GeneralOutcomeFollowup';
import { summarizeSchoolOutcomes } from '../utils/outcomeFollowup';
import { examPresentation } from '../utils/examPresentation';
import type { LowerGrade } from '../types/exam';
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import { ExamArchiveState, SubjectKey } from '../types/exam';
import {
  formatTrNumber,
  getAttendedExams,
} from '../utils/analytics';

interface SchoolWeaknessViewProps {
  lowerGrade?: LowerGrade;
  onSaveOutcomes?: SaveGeneralOutcomes;
  state: ExamArchiveState;
  onSelectStudent: (studentId: string) => void;
}

export const SchoolWeaknessView: React.FC<SchoolWeaknessViewProps> = ({
  state,
  onSelectStudent,
  lowerGrade,
  onSaveOutcomes,
}) => {
  const { subjects: SUBJECT_LIST, subjectMap: SUBJECT_MAP } = examPresentation(lowerGrade);
  const sortedExams = useMemo(
    () => [...state.exams].sort((a, b) => a.examOrder - b.examOrder),
    [state.exams]
  );

  const [selectedExamId, setSelectedExamId] = useState<string>(() => {
    const ordered = [...state.exams].sort((a, b) => a.examOrder - b.examOrder);
    return ordered.length > 0 ? ordered[ordered.length - 1].id : 'ALL';
  });
  const [selectedClass, setSelectedClass] = useState('ALL');
  const [selectedSubject, setSelectedSubject] = useState<SubjectKey | 'ALL'>('ALL');

  const [supportMode, setSupportMode] = useState<'latest' | 'three' | 'all'>('three');
  const [critical, setCritical] = useState(35);
  const [threshold, setThreshold] = useState(50);
  const [level, setLevel] = useState('support');

  useEffect(() => {
    if (sortedExams.length === 0) {
      setSelectedExamId('ALL');
    } else if (selectedExamId !== 'ALL' && !sortedExams.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(sortedExams[sortedExams.length - 1].id);
    }
  }, [sortedExams, selectedExamId]);

  const classes = useMemo(() => {
    const set = new Set(state.students.map((s) => s.sinif));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [state.students]);

  const { participantCount, outcomes: kazanimWeaknesses } = useMemo(
    () => summarizeSchoolOutcomes(state, selectedClass, selectedExamId, selectedSubject),
    [state, selectedClass, selectedSubject, selectedExamId],
  );

  const subjectUrgentStudents = useMemo(() => {
    const subjects = selectedSubject === 'ALL' ? SUBJECT_LIST.map(s => s.key) : [selectedSubject];
    const validIds = new Set(state.exams.map(e => e.id));
    const cutoff = sortedExams.find(e => e.id === selectedExamId)?.examOrder;
    return state.students
      .filter(student => selectedClass === 'ALL' || student.sinif === selectedClass)
      .flatMap(student => {
        const history = getAttendedExams(student, validIds).filter(e => cutoff === undefined || e.examOrder <= cutoff);
        if (selectedExamId !== 'ALL' && !history.some(e => e.examId === selectedExamId)) return [];
        const exams = supportMode === 'latest' ? history.slice(-1) : supportMode === 'three' ? history.slice(-3) : history;
        return subjects.flatMap(subject => {
          const scores = exams.map(e => e.subjects[subject]).filter(s => s && s.soru > 0 && s.reported !== false && s.countsReported !== false);
          if (!scores.length) return [];
          const pct = scores.reduce((sum, s) => sum + 100 * s.dogru / s.soru, 0) / scores.length;
          const net = scores.reduce((sum, s) => sum + s.net, 0) / scores.length;
          const tier = pct < critical || net <= 0 ? 'critical' : pct < threshold ? 'priority' : pct < 70 ? 'develop' : pct < 85 ? 'good' : 'very-good';
          if (level === 'support' ? !['critical','priority'].includes(tier) : level !== 'all' && tier !== level) return [];
          const last = scores[scores.length - 1];
          const prev = scores[scores.length - 2];
          const delta = prev ? 100 * (last.dogru / last.soru - prev.dogru / prev.soru) : null;
          return [{ student, subject, score: last, pct, net, tier, delta, count: scores.length }];
        });
      })
      .sort((a, b) => a.pct - b.pct || a.net - b.net);
  }, [state, sortedExams, selectedClass, selectedSubject, selectedExamId, supportMode, critical, threshold, level, SUBJECT_LIST]);

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Okul Geneli Eksik ve Kazanım Analizi</h1>
          <p className="text-xs text-slate-500">
            Deneme, şube veya ders bazında en düşük başarıya sahip kazanımları ve öncelikli destek gerektiren öğrencileri tespit edin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sortedExams.length > 0 && (
            <select
              aria-label="Eksik analizi denemesi"
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="max-w-[220px] rounded-lg border border-blue-300 bg-blue-50/50 px-3 py-1.5 text-xs font-semibold text-blue-900 focus:border-blue-600 focus:outline-none"
            >
              {sortedExams.map((ex, idx) => (
                <option key={ex.id} value={ex.id}>
                  #{idx + 1} {ex.name}
                </option>
              ))}
              {sortedExams.length > 1 && <option value="ALL">Tüm Denemeler (Son Sonuç)</option>}
            </select>
          )}

          <select
            aria-label="Eksik analizi şubesi"
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">Tüm Şubeler</option>
            {classes.map((cls) => (
              <option key={cls} value={cls}>
                Şube {cls}
              </option>
            ))}
          </select>

          <select
            aria-label="Eksik analizi dersi"
            value={selectedSubject}
            onChange={(e) => setSelectedSubject(e.target.value as SubjectKey | 'ALL')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">Tüm Dersler</option>
            {SUBJECT_LIST.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <GeneralOutcomeFollowup key={selectedExamId+':'+selectedClass+':'+selectedSubject} state={state} lowerGrade={lowerGrade} examId={selectedExamId}
        classroom={selectedClass} subject={selectedSubject} onSave={onSaveOutcomes}/>
      {/* Main 2-column Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Weakest Kazanımlar Table */}
        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-2">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-bold text-slate-900">
              En Düşük Başarılı Kazanımlar ({kazanimWeaknesses.length} Kazanım)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {selectedClass === 'ALL' ? 'Tüm şubeler' : selectedClass + ' şubesi'} · {participantCount} katılımcı
              {selectedExamId === 'ALL' ? ' · Her öğrencinin son tamamladığı deneme' : ''}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Başarı, doğru yanıtların ölçülen sorulara oranıdır. Boş bırakılan sorular sayılır; sonucu olmayanlar sayılmaz.
            </p>
          </div>

          {kazanimWeaknesses.length === 0 ? (
            <div className="px-5 py-12 text-center text-xs text-slate-500">
              Bu seçimde kazanım verisi yok. Kazanım tablosu içeren bir sonuç dosyası yükleyin veya soru sonuçlarını yukarıdan eşleştirin.
            </div>
          ) : (
            <div className="max-h-[600px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Ders</th>
                    <th className="px-4 py-2.5">Kazanım</th>
                    <th className="px-3 py-2.5 text-right">Ölçülen / Katılan</th>
                    <th className="px-4 py-2.5 text-right">Başarı</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {kazanimWeaknesses.map((k, idx) => (
                    <tr key={`${k.subject}_${idx}`} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-slate-700">
                        {SUBJECT_MAP[k.subject].shortLabel}
                      </td>
                      <td className="px-4 py-2.5 text-slate-800">{k.text}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                        {k.studentCount} / {participantCount}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                        <span
                          className={
                            k.pct < 35
                              ? 'text-red-700'
                              : k.pct < 60
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }
                        >
                          %{formatTrNumber(k.pct,1)}
                        </span>
                        <small className="block font-medium text-slate-600">{k.correct}/{k.total} doğru</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Urgent Support Students Sidebar */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              Destek Gerektiren Öğrenciler
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">{subjectUrgentStudents.length} ders kaydı · Doğru cevap / soru sayısı</p>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <label className="col-span-2">Değerlendirme dönemi
                <select className="mt-1 w-full rounded border p-2" value={supportMode} onChange={e => setSupportMode(e.target.value as typeof supportMode)}>
                  <option value="latest">Son / seçili deneme</option><option value="three">Son 3 deneme ortalaması</option><option value="all">Tüm denemelerin ortalaması</option>
                </select>
              </label>
              <label>Acil eşik (%)<input className="mt-1 w-full rounded border p-2" type="number" min={0} max={threshold} value={critical} onChange={e => setCritical(Math.max(0, Math.min(threshold, Number(e.target.value))))} /></label>
              <label>Destek eşiği (%)<input className="mt-1 w-full rounded border p-2" type="number" min={critical} max={70} value={threshold} onChange={e => setThreshold(Math.max(critical, Math.min(70, Number(e.target.value))))} /></label>
              <label className="col-span-2">Destek düzeyi<select className="mt-1 w-full rounded border p-2" value={level} onChange={e => setLevel(e.target.value)}>
                <option value="support">Acil ve öncelikli destek</option><option value="critical">Acil destek</option><option value="priority">Öncelikli destek</option><option value="develop">Geliştirilmeli</option><option value="good">İyi</option><option value="very-good">Çok iyi</option><option value="all">Tüm düzeyler</option>
              </select></label>
            </div>
          </div>

          {subjectUrgentStudents.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500">
              Bu filtrede kritik eşik altında öğrenci bulunmuyor.
            </div>
          ) : (
            <div className="max-h-[600px] divide-y divide-slate-100 overflow-y-auto">
              {subjectUrgentStudents.map(({ student, subject, pct, net, tier, delta, count }) => (
                <button
                  key={`${student.id}_${subject}`}
                  type="button"
                  onClick={() => onSelectStudent(student.id)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-slate-900">{student.name}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                      {student.sinif} · {SUBJECT_MAP[subject].label} · {count} deneme
                    </div>
                    <div className="mt-1 text-[11px]">{tier === 'critical' ? 'Acil destek' : tier === 'priority' ? 'Öncelikli destek' : tier === 'develop' ? 'Geliştirilmeli' : tier === 'good' ? 'İyi' : 'Çok iyi'}{delta !== null && delta < 0 ? ' · Düşüş: ' + formatTrNumber(delta, 1) + ' puan' : ''}</div>
                  </div>
                  <div className="ml-2 flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-red-700 tabular-nums">
                      %{formatTrNumber(pct, 1)} · {formatTrNumber(net, 2)} Net
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
