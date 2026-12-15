import { examPresentation, lowerGradeOf, reportedCount } from './examPresentation';
import {
  AggregatedKazanimGap,
  ExamArchiveState,
  LowerGrade,
  SUBJECT_LIST,
  SUBJECT_MAP,
  SubjectDiagnostic,
  SubjectKey,
  StudentExamRecord,
  StudentProfile,
} from '../types/exam';

export function formatTrNumber(value: number | undefined, decimals = 2): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  return value.toLocaleString('tr-TR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatTrDelta(value: number | undefined, decimals = 2): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatTrNumber(value, decimals)}`;
}

/** Missing or blank results do not prove a student was absent. */
export function examParticipation(rec: StudentExamRecord | undefined | null, lowerGrade?: LowerGrade): 'complete' | 'verbal' | 'numerical' | 'unconfirmed' | 'missing' {
  if (!rec) return 'missing';
  // Lower grades need not use the two-session LGS format.
  if (lowerGrade) {
    const total = rec.toplam;
    return hasReportedLgsScore(rec.lgsPuan) || total.dogru > 0 || total.yanlis > 0 || total.net !== 0 ||
      Object.values(rec.subjects).some(score => score.reported !== false && (score.dogru > 0 || score.yanlis > 0 || score.net !== 0))
      ? 'complete' : 'unconfirmed';
  }
  const hasAnswers = (keys: SubjectKey[]) => keys.some((key) => {
    const score = rec.subjects?.[key];
    return !!score && (score.dogru > 0 || score.yanlis > 0 ||
      (Number.isFinite(score.net) && score.net !== 0));
  });
  const verbal = hasAnswers(['turkce', 'tarih', 'din', 'ingilizce']);
  const numerical = hasAnswers(['matematik', 'fen']);
  return verbal && numerical ? 'complete' : verbal ? 'verbal' : numerical ? 'numerical' : 'unconfirmed';
}

export function isAttendedExamRecord(rec: StudentExamRecord | undefined | null): boolean {
  return examParticipation(rec) === 'complete';
}

export function hasReportedLgsScore(score: number | undefined): score is number {
  return typeof score === 'number' && Number.isFinite(score) && score > 0;
}

export function formatLgsScore(score: number | undefined, decimals = 2): string {
  return hasReportedLgsScore(score) ? formatTrNumber(score, decimals) : '—';
}

export function participationLabel(rec: StudentExamRecord | undefined, lowerGrade?: LowerGrade): string {
  const status = examParticipation(rec, lowerGrade);
  if (status === 'verbal') return 'Sözel sonucu var';
  if (status === 'numerical') return 'Sayısal sonucu var';
  if (status === 'unconfirmed') return 'Katılım doğrulanmadı';
  return status === 'complete' ? (lowerGrade ? 'Sonuç var' : 'İki oturum') : 'Sonuç kaydı yok';
}

/** Build an analysis-only projection; never modify or delete archived records. */
export function buildAnalysisState(state: ExamArchiveState, lowerGrade?: LowerGrade): ExamArchiveState {
  const ids = new Set(state.exams.map(ex => ex.id));
  const students = state.students.map(student => ({
    ...student, exams: getAttendedExams(student, ids),
  })).filter(student => student.exams.length > 0);
  const mean = (records: StudentExamRecord[], value: (r: StudentExamRecord) => number) =>
    records.length ? Math.round(records.reduce((sum, r) => sum + value(r), 0) / records.length * 100) / 100 : undefined;
  const exams = state.exams.map(ex => {
    const records = students.flatMap(s => s.exams.filter(r => r.examId === ex.id));
    return {
      ...ex, studentCount: records.length,
      schoolAvgLgs: mean(records.filter(r => hasReportedLgsScore(r.lgsPuan)), r => r.lgsPuan),
      schoolAvgToplamNet: mean(records, r => r.toplam.net),
      schoolSubjectNets: Object.fromEntries(SUBJECT_LIST.map(s => [s.key, mean(lowerGrade ? records.filter(r => r.subjects[s.key].reported !== false) : records, r => r.subjects[s.key].net)])),
      // External population averages cannot be verified against the attendance rule.
      generalAvgLgs: undefined, generalAvgToplamNet: undefined, generalSubjectNets: undefined,
    };
  });
  const projected = students.map(student => ({
    ...student,
    exams: student.exams.map(record => {
      const school = students.flatMap(s => s.exams.filter(r => r.examId === record.examId));
      const group = students.filter(s => s.sinif === student.sinif).flatMap(s => s.exams.filter(r => r.examId === record.examId));
      const rank = (rows: StudentExamRecord[]) => 1 + rows.filter(r =>
        lowerGrade ? r.toplam.net > record.toplam.net : r.lgsPuan > record.lgsPuan).length;
      const subjects = { ...record.subjects };
      for (const s of SUBJECT_LIST) {
        subjects[s.key] = { ...subjects[s.key], sinifOrt: mean(lowerGrade ? group.filter(r => r.subjects[s.key].reported !== false) : group, r => r.subjects[s.key].net), kurumOrt: mean(lowerGrade ? school.filter(r => r.subjects[s.key].reported !== false) : school, r => r.subjects[s.key].net), genelOrt: undefined };
      }
      return { ...record, subjects, okulOrtPuan: mean(school.filter(r => hasReportedLgsScore(r.lgsPuan)), r => r.lgsPuan), genelOrtPuan: undefined,
        toplam: { ...record.toplam, sinifOrt: mean(group, r => r.toplam.net), kurumOrt: mean(school, r => r.toplam.net), genelOrt: undefined },
        dereceler: { sinif: rank(group), okul: rank(school) },
        katilimlar: { sinif: group.length, okul: school.length },
      };
    }),
  }));
  return { exams, students: projected };
}

/**
 * Returns unique, chronologically ordered exams that the student actually attended.
 * Optionally restricts to examIds currently present in the archive.
 */
export function getAttendedExams(
  student: StudentProfile,
  validExamIds?: Set<string>
): StudentExamRecord[] {
  if (!student.exams || student.exams.length === 0) return [];
  const byExamId = new Map<string, StudentExamRecord>();
  const lowerGrade = lowerGradeOf(student);
  for (const ex of student.exams) {
    if (examParticipation(ex, lowerGrade) !== "complete") continue;
    if (validExamIds && !validExamIds.has(ex.examId)) continue;
    if (!byExamId.has(ex.examId)) {
      byExamId.set(ex.examId, ex);
    }
  }
  return Array.from(byExamId.values()).sort((a, b) => {
    if (a.examOrder !== b.examOrder) return a.examOrder - b.examOrder;
    return a.examDate.localeCompare(b.examDate);
  });
}

export function getSortedExams(student: StudentProfile): StudentExamRecord[] {
  return getAttendedExams(student);
}

export interface StudentProgressSummary {
  latest: StudentExamRecord;
  previous?: StudentExamRecord;
  first: StudentExamRecord;
  examCount: number;
  lgsDeltaPrev?: number;
  netDeltaPrev?: number;
  lgsDeltaFirst?: number;
  netDeltaFirst?: number;
  bestLgs: number;
  avgLgs: number;
  avgNet: number;
  subjectNetDeltas: Partial<Record<SubjectKey, number>>;
  weakestSubject: SubjectKey;
  strongestSubject: SubjectKey;
}

export function getStudentSummaryForExam(
  student: StudentProfile,
  examId?: string
): StudentProgressSummary | null {
  const sorted = getSortedExams(student);
  if (sorted.length === 0) return null;

  let targetIdx = sorted.length - 1;
  if (examId && examId !== 'ALL') {
    targetIdx = sorted.findIndex((e) => e.examId === examId);
    if (targetIdx === -1) return null;
  }

  const latest = sorted[targetIdx];
  const previous = targetIdx >= 1 ? sorted[targetIdx - 1] : undefined;
  const first = sorted[0];

  const subjectNetDeltas: Partial<Record<SubjectKey, number>> = {};
  if (previous) {
    for (const s of SUBJECT_LIST) {
      if (latest.subjects[s.key].reported === false || previous.subjects[s.key].reported === false) continue;
      subjectNetDeltas[s.key] =
        Math.round((latest.subjects[s.key].net - previous.subjects[s.key].net) * 100) / 100;
    }
  }

  let weakestSubject: SubjectKey = 'matematik';
  let weakestPct = Infinity;
  let strongestSubject: SubjectKey = 'turkce';
  let strongestPct = -Infinity;

  for (const s of SUBJECT_LIST) {
    if (latest.subjects[s.key].reported === false || latest.subjects[s.key].countsReported === false) continue;
    const pct = latest.subjects[s.key].basariYuzdesi;
    if (pct < weakestPct) {
      weakestPct = pct;
      weakestSubject = s.key;
    }
    if (pct > strongestPct) {
      strongestPct = pct;
      strongestSubject = s.key;
    }
  }

  const scores = sorted.map(e => e.lgsPuan).filter(hasReportedLgsScore);
  const bestLgs = scores.length ? Math.max(...scores) : Number.NaN;
  const avgLgs = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : Number.NaN;
  const avgNet =
    sorted.reduce((sum, exam) => sum + exam.toplam.net, 0) / sorted.length;

  return {
    latest,
    previous,
    first,
    examCount: sorted.length,
    lgsDeltaPrev: previous && hasReportedLgsScore(latest.lgsPuan) && hasReportedLgsScore(previous.lgsPuan)
      ? Math.round((latest.lgsPuan - previous.lgsPuan) * 1000) / 1000
      : undefined,
    netDeltaPrev: previous
      ? Math.round((latest.toplam.net - previous.toplam.net) * 100) / 100
      : undefined,
    lgsDeltaFirst:
      targetIdx >= 1 && hasReportedLgsScore(latest.lgsPuan) && hasReportedLgsScore(first.lgsPuan)
        ? Math.round((latest.lgsPuan - first.lgsPuan) * 1000) / 1000 : undefined,
    netDeltaFirst:
      targetIdx >= 1 ? Math.round((latest.toplam.net - first.toplam.net) * 100) / 100 : undefined,
    bestLgs,
    avgLgs,
    avgNet,
    subjectNetDeltas,
    weakestSubject,
    strongestSubject,
  };
}

export function getStudentProgressSummary(student: StudentProfile): StudentProgressSummary | null {
  return getStudentSummaryForExam(student, 'ALL');
}

export function buildStudentSubjectDiagnostics(student: StudentProfile): SubjectDiagnostic[] {
  const summary = getStudentProgressSummary(student);
  if (!summary) return [];
  const { latest, previous, subjectNetDeltas } = summary;

  const diagnostics: SubjectDiagnostic[] = [];

  const lowerGrade = lowerGradeOf(student);
  const presentation = examPresentation(lowerGrade);
  for (const meta of presentation.subjects) {
    const score = latest.subjects[meta.key];
    if (score.reported === false || score.countsReported === false || (lowerGrade && score.soru <= 0)) continue;
    const delta = subjectNetDeltas[meta.key];
    const wrongRatio = score.soru > 0 ? score.yanlis / score.soru : 0;
    const blankRatio = score.soru > 0 ? score.bos / score.soru : 0;
    const vsSchoolDiff =
      score.kurumOrt !== undefined
        ? Math.round((score.net - score.kurumOrt) * 100) / 100
        : undefined;

    const isNegativeOrVeryLow = score.net <= 0 || score.basariYuzdesi < 35;
    const isHighWrongPenalty = score.yanlis >= 4 && score.yanlis >= score.dogru;
    const isHighBlank = blankRatio >= 0.4;
    const isSharpDrop = delta !== undefined && delta <= -1.5;
    const isBelowSchool = vsSchoolDiff !== undefined && vsSchoolDiff < -1.5;

    if (isNegativeOrVeryLow || isSharpDrop) {
      let detail = `${score.dogru} doğru, ${score.yanlis} yanlış, ${score.bos} boş (${formatTrNumber(score.net)} net · %${score.basariYuzdesi} başarı).`;
      let action = `${meta.label} temel konu tekrarlarına öncelik verilmeli ve eksik kazanımlar üzerinden kademeli soru çözümü planlanmalıdır.`;

      if (isSharpDrop && previous) {
        detail += ` Önceki denemeye göre ${formatTrDelta(delta)} net düşüş var.`;
        action = `Son denemedeki düşüşün nedeni (konu eksiği veya dikkat hatası) kazanım bazında incelenip hedefli telafi testi uygulanmalıdır.`;
      } else if (isHighWrongPenalty) {
        detail += ` Yanlış sayısı doğru sayısına eşit veya fazla — emin olunmayan sorularda tahmin nedeniyle net kaybı oluşuyor.`;
        action = `Emin olunmayan soruları boş bırakma stratejisi uygulanmalı ve yanlış yapılan soruların çözüm analizi yapılmalıdır.`;
      } else if (isHighBlank) {
        detail += ` Soruların %${Math.round(blankRatio * 100)}'i boş bırakılmış (konu eksiği veya süre yönetimi sorunu).`;
        action = `Temel kavram eksiği olan kazanımlar tamamlanmalı ve süreli branş denemeleriyle çözüm hızı artırılmalıdır.`;
      }

      diagnostics.push({
        subject: meta.key,
        severity: 'critical',
        title: `${meta.label} — Öncelikli Geliştirme Alanı`,
        detail,
        action,
        latestNet: score.net,
        netDelta: delta,
        basariYuzdesi: score.basariYuzdesi,
        wrongRatio,
        blankRatio,
        vsSchoolDiff,
      });
    } else if (score.basariYuzdesi < 65 || isHighWrongPenalty || isHighBlank || isBelowSchool) {
      let detail = `${score.dogru} doğru, ${score.yanlis} yanlış, ${score.bos} boş (${formatTrNumber(score.net)} net · %${score.basariYuzdesi} başarı).`;
      let action = `Orta ve yeni nesil soru pratikleri artırılarak net ortalaması yukarı çekilmelidir.`;

      if (isHighWrongPenalty) {
        detail += ` Yüksek yanlış oranı (${score.yanlis} Y) netleri aşağı çekiyor.`;
        action = `Soru kökünü dikkatli okuma ve yanlış analizi defteri tutma alışkanlığı kazandırılmalıdır.`;
      } else if (isHighBlank) {
        detail += ` ${score.bos} boş soru ile süre veya konu pekiştirme eksiği görülüyor.`;
        action = `Boş bırakılan kazanımlarda çözümlü örneklerle pratik yapılmalıdır.`;
      } else if (isBelowSchool && vsSchoolDiff !== undefined) {
        detail += ` Okul ortalamasının ${formatTrNumber(Math.abs(vsSchoolDiff))} net altında.`;
      }

      diagnostics.push({
        subject: meta.key,
        severity: 'warning',
        title: `${meta.label} — Geliştirilmeli`,
        detail,
        action,
        latestNet: score.net,
        netDelta: delta,
        basariYuzdesi: score.basariYuzdesi,
        wrongRatio,
        blankRatio,
        vsSchoolDiff,
      });
    } else {
      let detail = `${score.dogru} doğru, ${score.yanlis} yanlış, ${score.bos} boş (${formatTrNumber(score.net)} net · %${score.basariYuzdesi} başarı).`;
      if (delta !== undefined && delta > 0) {
        detail += ` Önceki denemeye göre ${formatTrDelta(delta)} net artış sağlandı.`;
      }
      diagnostics.push({
        subject: meta.key,
        severity: 'strength',
        title: `${meta.label} — Güçlü Performans`,
        detail,
        action: `Mevcut başarıyı korumak için düzenli yeni nesil soru ve haftalık branş tekrarları sürdürülmelidir.`,
        latestNet: score.net,
        netDelta: delta,
        basariYuzdesi: score.basariYuzdesi,
        wrongRatio,
        blankRatio,
        vsSchoolDiff,
      });
    }
  }

  const severityOrder = { critical: 0, warning: 1, strength: 2 };
  diagnostics.sort((a, b) => {
    if (severityOrder[a.severity] !== severityOrder[b.severity]) {
      return severityOrder[a.severity] - severityOrder[b.severity];
    }
    const weightDiff = lowerGrade ? 0 : SUBJECT_MAP[b.subject].weight - SUBJECT_MAP[a.subject].weight;
    if (a.severity === 'critical' && weightDiff !== 0) return weightDiff;
    return a.basariYuzdesi - b.basariYuzdesi;
  });

  return diagnostics;
}

export function aggregateStudentKazanimlar(student: StudentProfile): AggregatedKazanimGap[] {
  const sorted = getSortedExams(student);
  const map = new Map<string, AggregatedKazanimGap>();

  for (const exam of sorted) {
    for (const k of exam.kazanimlar) {
      const key = `${k.subject}__${k.text.toLowerCase().trim()}`;
      const existing = map.get(key);
      if (existing) {
        existing.examCount += 1;
        existing.totalSoru += k.soru;
        existing.totalDogru += k.dogru;
        existing.totalYanlis += k.yanlis;
        existing.totalBos += k.bos;
        existing.latestExamName = exam.examName;
      } else {
        map.set(key, {
          subject: k.subject,
          text: k.text,
          examCount: 1,
          totalSoru: k.soru,
          totalDogru: k.dogru,
          totalYanlis: k.yanlis,
          totalBos: k.bos,
          basariYuzdesi: k.basariYuzdesi,
          latestExamName: exam.examName,
          status: 'eksik',
        });
      }
    }
  }

  const list = Array.from(map.values()).map((item) => {
    const pct = item.totalSoru > 0 ? Math.round((item.totalDogru / item.totalSoru) * 100) : 0;
    const status: AggregatedKazanimGap['status'] =
      pct < 50 ? 'eksik' : pct < 75 ? 'gelistirilmeli' : 'basarili';
    return { ...item, basariYuzdesi: pct, status };
  });

  list.sort((a, b) => {
    if (a.basariYuzdesi !== b.basariYuzdesi) return a.basariYuzdesi - b.basariYuzdesi;
    const aMissed = a.totalSoru - a.totalDogru;
    const bMissed = b.totalSoru - b.totalDogru;
    return bMissed - aMissed;
  });

  return list;
}

export interface ClassStudentRow {
  studentId: string;
  name: string;
  numara: string;
  sinif: string;
  lgsPuan: number;
  toplamNet: number;
  subjectNets: Record<SubjectKey, number>;
  lgsDelta?: number;
  toplamNetDelta?: number;
  subjectNetDeltas: Partial<Record<SubjectKey, number>>;
}

export interface ClassSummaryRow {
  sinif: string;
  studentCount: number;
  avgLgs: number;
  avgToplamNet: number;
  subjectNets: Record<SubjectKey, number>;
  avgLgsDelta?: number;
  avgNetDelta?: number;
  subjectNetDeltas: Partial<Record<SubjectKey, number>>;
  students: ClassStudentRow[];
}

export function buildClassComparison(
  state: ExamArchiveState,
  targetExamId?: string,
  compareExamId?: string
): ClassSummaryRow[] {
  const byClass = new Map<
    string,
    Array<{ student: StudentProfile; target: StudentExamRecord; compare?: StudentExamRecord }>
  >();

  for (const student of state.students) {
    const sorted = getSortedExams(student);
    if (sorted.length === 0) continue;

    const target = targetExamId
      ? sorted.find((e) => e.examId === targetExamId)
      : sorted[sorted.length - 1];
    if (!target) continue;

    let compare: StudentExamRecord | undefined;
    if (compareExamId) {
      compare = sorted.find((e) => e.examId === compareExamId);
    } else {
      const targetIdx = sorted.findIndex((e) => e.examId === target.examId);
      if (targetIdx > 0) compare = sorted[targetIdx - 1];
    }

    const arr = byClass.get(student.sinif) ?? [];
    arr.push({ student, target, compare });
    byClass.set(student.sinif, arr);
  }

  const rows: ClassSummaryRow[] = [];
  for (const [sinif, entries] of byClass.entries()) {
    const count = entries.length;
    const lowerGrade = lowerGradeOf({ sinif });
    const scored = lowerGrade ? entries.filter(e => hasReportedLgsScore(e.target.lgsPuan)) : entries;
    const avgLgs = scored.length
      ? Math.round((scored.reduce((s, e) => s + e.target.lgsPuan, 0) / scored.length) * 100) / 100 : Number.NaN;
    const avgToplamNet =
      Math.round((entries.reduce((s, e) => s + e.target.toplam.net, 0) / count) * 100) / 100;

    const subjectNets = {} as Record<SubjectKey, number>;
    const subjectNetDeltas: Partial<Record<SubjectKey, number>> = {};

    const comparedEntries = entries.filter((e) => e.compare !== undefined);

    for (const s of SUBJECT_LIST) {
      const reports = lowerGrade ? entries.filter(e => e.target.subjects[s.key].reported !== false) : entries;
      subjectNets[s.key] = reports.length
        ? Math.round((reports.reduce((acc, e) => acc + e.target.subjects[s.key].net, 0) / reports.length) * 100) / 100 : Number.NaN;
      const pairs = lowerGrade ? comparedEntries.filter(e => e.target.subjects[s.key].reported !== false && e.compare!.subjects[s.key].reported !== false) : comparedEntries;
      if (pairs.length > 0) {
        const avgDiff =
          pairs.reduce(
            (acc, e) => acc + (e.target.subjects[s.key].net - e.compare!.subjects[s.key].net),
            0
          ) / pairs.length;
        subjectNetDeltas[s.key] = Math.round(avgDiff * 100) / 100;
      }
    }

    let avgNetDelta: number | undefined;
    let avgLgsDelta: number | undefined;
    if (comparedEntries.length > 0) {
      avgNetDelta =
        Math.round(
          (comparedEntries.reduce(
            (acc, e) => acc + (e.target.toplam.net - e.compare!.toplam.net),
            0
          ) /
            comparedEntries.length) *
            100
        ) / 100;
      const scorePairs = lowerGrade ? comparedEntries.filter(e => hasReportedLgsScore(e.target.lgsPuan) && hasReportedLgsScore(e.compare!.lgsPuan)) : comparedEntries;
      if (scorePairs.length) avgLgsDelta = Math.round(scorePairs.reduce(
        (sum, e) => sum + e.target.lgsPuan - e.compare!.lgsPuan, 0) / scorePairs.length * 100) / 100;
    }

    const students: ClassStudentRow[] = entries
      .map(({ student, target, compare }) => {
        const sNets = {} as Record<SubjectKey, number>;
        const sDeltas: Partial<Record<SubjectKey, number>> = {};
        for (const s of SUBJECT_LIST) {
          sNets[s.key] = target.subjects[s.key].reported === false ? Number.NaN : target.subjects[s.key].net;
          if (compare && target.subjects[s.key].reported !== false && compare.subjects[s.key].reported !== false) {
            sDeltas[s.key] =
              Math.round((target.subjects[s.key].net - compare.subjects[s.key].net) * 100) / 100;
          }
        }
        return {
          studentId: student.id,
          name: student.name,
          numara: student.numara,
          sinif: student.sinif,
          lgsPuan: target.lgsPuan,
          toplamNet: target.toplam.net,
          subjectNets: sNets,
          lgsDelta: compare && (!lowerGrade || (hasReportedLgsScore(compare.lgsPuan) && hasReportedLgsScore(target.lgsPuan)))
            ? Math.round((target.lgsPuan - compare.lgsPuan) * 100) / 100
            : undefined,
          toplamNetDelta: compare
            ? Math.round((target.toplam.net - compare.toplam.net) * 100) / 100
            : undefined,
          subjectNetDeltas: sDeltas,
        };
      })
      .sort((a, b) => lowerGrade ? b.toplamNet - a.toplamNet : b.lgsPuan - a.lgsPuan);

    rows.push({
      sinif,
      studentCount: count,
      avgLgs,
      avgToplamNet,
      subjectNets,
      avgLgsDelta,
      avgNetDelta,
      subjectNetDeltas,
      students,
    });
  }

  return rows.sort((a, b) => a.sinif.localeCompare(b.sinif, 'tr'));
}

export interface SchoolKazanimWeakness {
  subject: SubjectKey;
  text: string;
  studentCount: number;
  avgSuccessPct: number;
  strugglingStudentCount: number;
}

export function buildSchoolKazanimWeaknesses(
  state: ExamArchiveState,
  classFilter = 'ALL',
  examId?: string
): SchoolKazanimWeakness[] {
  const map = new Map<
    string,
    { subject: SubjectKey; text: string; count: number; correctStudents: number; struggling: number }
  >();

  for (const student of state.students) {
    if (classFilter !== 'ALL' && student.sinif !== classFilter) continue;
    const sorted = getSortedExams(student);
    const target =
      examId && examId !== 'ALL'
        ? sorted.find((e) => e.examId === examId)
        : sorted[sorted.length - 1];
    if (!target) continue;

    for (const k of target.kazanimlar) {
      const key = `${k.subject}__${k.text.toLowerCase().trim()}`;
      const entry = map.get(key) ?? {
        subject: k.subject,
        text: k.text,
        count: 0,
        correctStudents: 0,
        struggling: 0,
      };
      if (k.dogru > 0) entry.correctStudents += 1;
      entry.count += 1;
      if (k.basariYuzdesi < 50) entry.struggling += 1;
      map.set(key, entry);
    }
  }

  return Array.from(map.values())
    .map((e) => ({
      subject: e.subject,
      text: e.text,
      studentCount: e.count,
      avgSuccessPct: Math.round((e.correctStudents / Math.max(1, e.count)) * 100),
      strugglingStudentCount: e.struggling,
    }))
    .sort((a, b) => a.avgSuccessPct - b.avgSuccessPct);
}

export function exportStudentArchiveCsv(student: StudentProfile, grade = lowerGradeOf(student)): string {
  const { subjects: SUBJECT_LIST, point } = examPresentation(grade);
  const sorted = getSortedExams(student);
  const headers = [
    'Deneme Adı',
    'Tarih',
    point,
    'Okul Sıra',
    'Genel Sıra',
    ...SUBJECT_LIST.flatMap((s) => [
      `${s.shortLabel} D`,
      `${s.shortLabel} Y`,
      `${s.shortLabel} B`,
      `${s.shortLabel} Net`,
    ]),
    'Toplam D',
    'Toplam Y',
    'Toplam B',
    'Toplam Net',
  ];

  const rows = sorted.map((ex) => [
    `"${ex.examName.replace(/"/g, '""')}"`,
    ex.examDate,
    formatTrNumber(ex.lgsPuan, 3),
    ex.dereceler.okul ?? '',
    ex.dereceler.genel ?? '',
    ...SUBJECT_LIST.flatMap((s) => {
      const sc = ex.subjects[s.key];
      return [reportedCount(sc, 'dogru') ?? '', reportedCount(sc, 'yanlis') ?? '', reportedCount(sc, 'bos') ?? '', formatTrNumber(sc.net, 2)];
    }),
    reportedCount(ex.toplam, 'dogru') ?? '',
    reportedCount(ex.toplam, 'yanlis') ?? '',
    reportedCount(ex.toplam, 'bos') ?? '',
    formatTrNumber(ex.toplam.net, 2),
  ]);

  return '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
}
