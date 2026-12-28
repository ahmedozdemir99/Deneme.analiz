import { examPresentation, reportedCount } from '../utils/examPresentation';
import type { LowerGrade } from '../types/exam';
import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Download,
  Printer,
  Plus,
  AlertTriangle,
  CheckCircle2,
  TrendingDown,
  BookOpen,
  GitCompareArrows,
  FileSpreadsheet,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  AreaChart,
  Area,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  LabelList,
  Legend,
} from 'recharts';
import type { LabelProps, PieLabelRenderProps } from 'recharts';
import {
  SubjectKey,
  StudentExamRecord,
  StudentProfile,
} from '../types/exam';
import {
  aggregateStudentKazanimlar,
  buildStudentSubjectDiagnostics,
  exportStudentArchiveCsv,
  formatTrDelta,
  formatLgsScore,
  hasReportedLgsScore,
  formatTrNumber,
  getSortedExams,
  getStudentProgressSummary,
} from '../utils/analytics';
import { ManualExamModal } from './ManualExamModal';
import { ChartKind, ChartTypeSelector, VIVID_PALETTE } from './ChartTypeSelector';
import { exportStudentToExcel } from '../utils/excelHandler';

const STUDENT_SUBJECT_COLORS: Record<SubjectKey, string> = {
  turkce: '#1D4ED8', tarih: '#7C3AED', din: '#0E7490',
  ingilizce: '#B45309', matematik: '#BE123C', fen: '#047857',
};
const STUDENT_NET = '#2563EB';
const STUDENT_POINT = '#7C3AED';
const COMPARE_PREVIOUS = '#C2410C';
const COMPARE_SCHOOL = '#047857';
const COMPARE_GENERAL = '#7C3AED';
const ANSWER_COLORS = { Doğru: '#047857', Yanlış: '#BE123C', Boş: '#64748B' } as const;
const compactChartNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
  ? value.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) : '—';

function StudentBarValue({ value, viewBox }: LabelProps) {
  if (typeof value !== 'number' || !Number.isFinite(value) || !viewBox || !('x' in viewBox)) return null;
  const { x, y, width, height } = viewBox;
  if (x == null || y == null || width == null || height == null || width < 9) return null;
  const h = Math.abs(height);
  const label = compactChartNumber(value);
  if (h < 13) return null;
  const horizontal = width >= label.length * 6 + 6;
  const font = horizontal ? 10 : Math.min(10, width - 2, (h - 3) / (label.length * .65));
  if (font < 7) return null;
  const cx = width / 2, cy = h / 2;
  return <svg x={x} y={Math.min(y, y + height)} width={width} height={h} overflow="hidden" pointerEvents="none">
    <text className="student-chart-bar-value" x={cx} y={cy} textAnchor="middle" dominantBaseline="central"
      transform={horizontal ? undefined : `rotate(-90 ${cx} ${cy})`}
      fontSize={font} fontWeight={700} fill="#fff" stroke="#0f172a" strokeWidth={1.6} paintOrder="stroke">
      {label}
    </text>
  </svg>;
}

function StudentPieValue({ cx, cy, midAngle, innerRadius, outerRadius, percent, value }: PieLabelRenderProps) {
  if (typeof value !== 'number' || !percent || percent < .075 || cx == null || cy == null
    || midAngle == null || innerRadius == null || outerRadius == null) return null;
  const r = (innerRadius + outerRadius) / 2;
  const angle = -midAngle * Math.PI / 180;
  return <text className="student-chart-pie-value" x={cx + r * Math.cos(angle)} y={cy + r * Math.sin(angle)}
    textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={700} fill="#fff"
    stroke="#0f172a" strokeWidth={2} paintOrder="stroke" pointerEvents="none">{compactChartNumber(value)}</text>;
}

function ChartValueTable({ heading, columns, rows }: {
  heading: string; columns: string[]; rows: { label: string; values: (number | null)[] }[];
}) {
  return <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50/60">
    <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-700">Grafik değerleri</summary>
    <div className="overflow-x-auto">
      <table aria-label={heading} className="w-full border-collapse text-xs">
        <thead><tr className="border-y border-slate-200 bg-slate-100/80">
          <th scope="col" className="px-2 py-2 text-left">Kapsam</th>
          {columns.map(column => <th key={column} scope="col" className="px-2 py-2 text-right">{column}</th>)}
        </tr></thead>
        <tbody>{rows.map((row, r) => <tr key={r} className="border-b border-slate-200 last:border-b-0">
          <th scope="row" className="wrap-anywhere px-2 py-2 text-left font-medium">{row.label}</th>
          {row.values.map((value, i) => <td key={i} className="whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums">{compactChartNumber(value)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </details>;
}

const rankScopes = [
  ['sinif', 'Sınıf'],
  ['okul', 'Okul'],
  ['ilce', 'İlçe'],
  ['il', 'İl'],
  ['genel', 'Genel'],
] as const;

function describeExamRanks({ dereceler, katilimlar }: StudentExamRecord) {
  const ranks = rankScopes.flatMap(([scope, label]) => {
    const rank = dereceler[scope];
    const total = katilimlar?.[scope];
    return rank ? [total ? `${label}: ${rank}/${total}` : `${label}: ${rank}`] : [];
  });
  if (dereceler.yuzdelik !== undefined) ranks.push(`Yüzdelik: %${formatTrNumber(dereceler.yuzdelik, 2)}`);
  return ranks.join(' · ');
}

type StudentDetailViewProps = {
  student: StudentProfile;
  lowerGrade?: LowerGrade;
} & ({
  nextExamOrder: number;
  onBack: () => void;
  onAddManualExam: (studentId: string, record: StudentExamRecord) => void;
  onOpenUpload: () => void;
} | {
  nextExamOrder?: never;
  onBack?: never;
  onAddManualExam?: never;
  onOpenUpload?: never;
});

export const StudentDetailView: React.FC<StudentDetailViewProps> = (props) => {
  const { student, lowerGrade } = props;
  const count = (score: StudentExamRecord['toplam'], field: 'dogru' | 'yanlis' | 'bos') => reportedCount(score, field) ?? '—';
  const { subjects: SUBJECT_LIST, subjectMap: SUBJECT_MAP, point, pointShort } = examPresentation(lowerGrade);
  const sortedExams = useMemo(() => getSortedExams(student), [student]);
  const summary = useMemo(() => getStudentProgressSummary(student), [student]);
  const diagnostics = useMemo(() => buildStudentSubjectDiagnostics(student), [student]);
  const kazanimlar = useMemo(() => aggregateStudentKazanimlar(student), [student]);

  const [tableMode, setTableMode] = useState<'full' | 'compact'>('full');
  const [trendMetric, setTrendMetric] = useState<'net' | 'lgs' | 'all_subjects'>('net');
  const [trendChartType, setTrendChartType] = useState<ChartKind>('area');
  const [subjectChartType, setSubjectChartType] = useState<ChartKind>('bar');
  const [dybChartType, setDybChartType] = useState<ChartKind>('bar');
  const [selectedSubject, setSelectedSubject] = useState<SubjectKey>('matematik');

  // Pair selection for Önceki ↔ Sonraki exam comparison
  const [baseExamId, setBaseExamId] = useState<string>('AUTO_PREV');
  const [targetExamId, setTargetExamId] = useState<string>('AUTO_LATEST');

  const [kazanimSubjectFilter, setKazanimSubjectFilter] = useState<SubjectKey | 'ALL'>('ALL');
  const [kazanimStatusFilter, setKazanimStatusFilter] = useState<
    'ALL' | 'eksik' | 'gelistirilmeli' | 'basarili'
  >('eksik');
  const [isManualOpen, setIsManualOpen] = useState(false);

  const filteredKazanimlar = useMemo(() => {
    return kazanimlar.filter((k) => {
      if (kazanimSubjectFilter !== 'ALL' && k.subject !== kazanimSubjectFilter) return false;
      if (kazanimStatusFilter !== 'ALL' && k.status !== kazanimStatusFilter) return false;
      return true;
    });
  }, [kazanimlar, kazanimSubjectFilter, kazanimStatusFilter]);

  const kazanimCounts = useMemo(() => {
    const eksik = kazanimlar.filter((k) => k.status === 'eksik').length;
    const gelistirilmeli = kazanimlar.filter((k) => k.status === 'gelistirilmeli').length;
    const basarili = kazanimlar.filter((k) => k.status === 'basarili').length;
    return { eksik, gelistirilmeli, basarili, total: kazanimlar.length };
  }, [kazanimlar]);

  const compareTarget = useMemo(() => {
    if (sortedExams.length === 0) return undefined;
    if (targetExamId === 'AUTO_LATEST') return sortedExams[sortedExams.length - 1];
    return sortedExams.find((e) => e.examId === targetExamId) ?? sortedExams[sortedExams.length - 1];
  }, [sortedExams, targetExamId]);

  const compareBase = useMemo(() => {
    if (sortedExams.length < 2 || !compareTarget) return undefined;
    if (baseExamId === 'AUTO_PREV') {
      const idx = sortedExams.findIndex((e) => e.examId === compareTarget.examId);
      return idx > 0 ? sortedExams[idx - 1] : sortedExams[0];
    }
    const found = sortedExams.find((e) => e.examId === baseExamId);
    return found ?? sortedExams[0];
  }, [sortedExams, compareTarget, baseExamId]);

  if (!summary || !compareTarget) return null;

  const { latest, previous, lgsDeltaPrev, netDeltaPrev, examCount } = summary;
  const latestRanks = describeExamRanks(latest);

  // Chart 1 data: Multi-exam progression (Net, LGS, and all 6 subjects)
  const progressionData = sortedExams.map((ex, idx) => ({
    name: `D${idx + 1}`,
    fullName: ex.examName,
    ogrenciNet: ex.toplam.net,
    okulNet: ex.toplam.kurumOrt ?? null,
    genelNet: ex.toplam.genelOrt ?? null,
    ogrenciLgs: hasReportedLgsScore(ex.lgsPuan) ? ex.lgsPuan : null,
    okulLgs: ex.okulOrtPuan ?? null,
    genelLgs: ex.genelOrtPuan ?? null,
    turkce: ex.subjects.turkce.reported === false ? null : ex.subjects.turkce.net,
    tarih: ex.subjects.tarih.reported === false ? null : ex.subjects.tarih.net,
    din: ex.subjects.din.reported === false ? null : ex.subjects.din.net,
    ingilizce: ex.subjects.ingilizce.reported === false ? null : ex.subjects.ingilizce.net,
    matematik: ex.subjects.matematik.reported === false ? null : ex.subjects.matematik.net,
    fen: ex.subjects.fen.reported === false ? null : ex.subjects.fen.net,
  }));

  const singleBenchmarkData =
    trendMetric === 'all_subjects'
      ? SUBJECT_LIST.map((s) => ({
          label: s.shortLabel,
          deger: latest.subjects[s.key].reported === false ? null : latest.subjects[s.key].net,
          color: STUDENT_SUBJECT_COLORS[s.key],
        }))
      : trendMetric === 'net'
      ? [
          { label: 'Öğrenci', deger: latest.toplam.net, color: STUDENT_NET },
          ...(latest.toplam.sinifOrt !== undefined
            ? [{ label: `${student.sinif} Ort.`, deger: latest.toplam.sinifOrt, color: '#8B5CF6' }]
            : []),
          ...(latest.toplam.kurumOrt !== undefined
            ? [{ label: 'Okul Ort.', deger: latest.toplam.kurumOrt, color: COMPARE_SCHOOL }]
            : []),
          ...(latest.toplam.genelOrt !== undefined
            ? [{ label: 'Genel Ort.', deger: latest.toplam.genelOrt, color: COMPARE_GENERAL }]
            : []),
        ]
      : [
          { label: 'Öğrenci', deger: hasReportedLgsScore(latest.lgsPuan) ? latest.lgsPuan : null, color: STUDENT_POINT },
          ...(latest.okulOrtPuan !== undefined
            ? [{ label: 'Okul Ort.', deger: latest.okulOrtPuan, color: COMPARE_SCHOOL }]
            : []),
          ...(latest.genelOrtPuan !== undefined
            ? [{ label: 'Genel Ort.', deger: latest.genelOrtPuan, color: COMPARE_GENERAL }]
            : []),
        ];

  // Chart 2 data: Subject-by-subject comparison (uses selected compareBase vs compareTarget!)
  const subjectCompareData = SUBJECT_LIST.map((s) => ({
    ders: s.shortLabel,
    dersAd: s.label,
    color: STUDENT_SUBJECT_COLORS[s.key],
    sonrakiDeneme: compareTarget.subjects[s.key].reported === false ? null : compareTarget.subjects[s.key].net,
    oncekiDeneme: compareBase && compareBase.subjects[s.key].reported !== false ? compareBase.subjects[s.key].net : null,
    okulOrt: compareTarget.subjects[s.key].kurumOrt ?? null,
    genelOrt: compareTarget.subjects[s.key].genelOrt ?? null,
  }));

  // Chart 3 data: Selected subject D/Y/B across exams
  const subjectBreakdownData = sortedExams.map((ex, idx) => {
    const sc = ex.subjects[selectedSubject];
    return {
      name: `D${idx + 1}`,
      fullName: ex.examName,
      Doğru: reportedCount(sc, 'dogru') ?? null,
      Yanlış: reportedCount(sc, 'yanlis') ?? null,
      Boş: reportedCount(sc, 'bos') ?? null,
      Net: sc.reported === false ? null : sc.net,
    };
  });

  const latestSelectedSubject = compareTarget.subjects[selectedSubject];
  const dybPieData = [
    { name: 'Doğru', value: reportedCount(latestSelectedSubject, 'dogru') ?? null, color: ANSWER_COLORS.Doğru },
    { name: 'Yanlış', value: reportedCount(latestSelectedSubject, 'yanlis') ?? null, color: ANSWER_COLORS.Yanlış },
    { name: 'Boş', value: reportedCount(latestSelectedSubject, 'bos') ?? null, color: ANSWER_COLORS.Boş },
  ];

  const trendKeys = trendMetric === 'all_subjects' ? SUBJECT_LIST.map(s => s.key)
    : trendMetric === 'net' ? ['ogrenciNet', 'okulNet', 'genelNet'] as const : ['ogrenciLgs', 'okulLgs', 'genelLgs'] as const;
  const primaryTrendColor = trendMetric === 'lgs' ? STUDENT_POINT : STUDENT_NET;
  const positive = (value: number | null) => value !== null && value > 0;

  const handleExportCsv = () => {
    const csv = exportStudentArchiveCsv(student, lowerGrade);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${student.name.replace(/\s+/g, '_')}_deneme_arsivi.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Action & Breadcrumb Row */}
      {props.onBack && <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={props.onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 transition-colors hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Öğrenci Kartlarına Dön
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsManualOpen(true)}
            className="deneme-button inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Manuel Deneme Ekle
          </button>
          <button
            type="button"
            onClick={() => exportStudentToExcel(student)}
            className="deneme-button inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel İndir (.xlsx)
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="deneme-button inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="deneme-button inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Yazdır / PDF
          </button>
        </div>
      </div>}

      {/* Student Identity & Summary KPI Strip */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              {student.name}
            </h1>
            <p className="mt-1 text-sm font-medium text-slate-500 tabular-nums">
              Şube: {student.sinif} · Okul No: {student.numara} · Toplam {examCount} Deneme Kaydı ·
              Son Sınav: {latest.examName}
            </p>
            {latestRanks && (
              <p className="mt-2 text-sm text-slate-600 tabular-nums">Sıralama · {latestRanks}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-6 border-t border-slate-100 pt-4 sm:grid-cols-4 lg:border-t-0 lg:pt-0">
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Son {point}
              </span>
              <span className="mt-1 block font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {formatLgsScore(latest.lgsPuan)}
              </span>
              {lgsDeltaPrev !== undefined ? (
                <span
                  className={`mt-0.5 inline-flex items-center font-mono text-xs font-semibold tabular-nums ${
                    lgsDeltaPrev > 0
                      ? 'text-emerald-700'
                      : lgsDeltaPrev < 0
                      ? 'text-red-700'
                      : 'text-slate-500'
                  }`}
                >
                  {lgsDeltaPrev > 0 ? (
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  ) : lgsDeltaPrev < 0 ? (
                    <ArrowDownRight className="h-3.5 w-3.5" />
                  ) : (
                    <Minus className="h-3 w-3" />
                  )}
                  {formatTrDelta(lgsDeltaPrev, 2)} (Önceki)
                </span>
              ) : (
                <span className="mt-0.5 block font-mono text-xs text-slate-500 tabular-nums">
                  Okul Ort: {formatTrNumber(latest.okulOrtPuan, 1)}
                </span>
              )}
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Son Toplam Net
              </span>
              <span className="mt-1 block font-mono text-2xl font-bold text-blue-700 tabular-nums">
                {formatTrNumber(latest.toplam.net, 2)}
              </span>
              {netDeltaPrev !== undefined ? (
                <span
                  className={`mt-0.5 inline-flex items-center font-mono text-xs font-semibold tabular-nums ${
                    netDeltaPrev > 0
                      ? 'text-emerald-700'
                      : netDeltaPrev < 0
                      ? 'text-red-700'
                      : 'text-slate-500'
                  }`}
                >
                  {netDeltaPrev > 0 ? (
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  ) : netDeltaPrev < 0 ? (
                    <ArrowDownRight className="h-3.5 w-3.5" />
                  ) : (
                    <Minus className="h-3 w-3" />
                  )}
                  {formatTrDelta(netDeltaPrev, 2)} Net
                </span>
              ) : (
                <span className="mt-0.5 block font-mono text-xs text-slate-500 tabular-nums">
                  Okul Ort: {formatTrNumber(latest.toplam.kurumOrt, 2)}
                </span>
              )}
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Doğru / Yanlış / Boş
              </span>
              <span className="mt-1 block font-mono text-lg font-bold text-slate-900 tabular-nums">
                <span className="text-emerald-700">{count(latest.toplam, 'dogru')}D</span> /{' '}
                <span className="text-red-700">{count(latest.toplam, 'yanlis')}Y</span> /{' '}
                <span className="text-slate-500">{count(latest.toplam, 'bos')}B</span>
              </span>
              <span className="mt-0.5 block font-mono text-xs text-slate-500 tabular-nums">
                Başarı: %{latest.toplam.basariYuzdesi} ({latest.toplam.soru} Soru)
              </span>
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                En Yüksek {pointShort}
              </span>
              <span className="mt-1 block font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {formatTrNumber(summary.bestLgs, 2)}
              </span>
              <span className="mt-0.5 block font-mono text-xs text-slate-500 tabular-nums">
                Ort. Net: {formatTrNumber(summary.avgNet, 2)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Dedicated Önceki ↔ Sonraki Deneme Karşılaştırma Paneli (Ders Ders & Toplam Net) */}
      <section aria-labelledby="student-exam-comparison" className="min-w-0 rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-3 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 id="student-exam-comparison" className="flex items-center gap-2 text-base font-bold text-slate-900">
              <GitCompareArrows className="size-4 shrink-0 text-blue-700" aria-hidden="true" />
              Önceki ve Sonraki Deneme Karşılaştırması (Ders Ders & Toplam Net)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {compareBase
                ? 'Seçtiğiniz iki deneme arasındaki tüm derslerin D/Y/B/Net ve toplam net değişimini inceleyin.'
                : '2. deneme eklendiğinde önceki ve sonraki denemeyi ders ders ve toplam net bazında karşılaştırabilirsiniz.'}
            </p>
          </div>

          {sortedExams.length >= 2 ? (
            <div className="no-print grid w-full min-w-0 max-w-sm gap-2 text-xs lg:w-80 lg:shrink-0">
              <label className="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] items-center gap-2 font-medium text-slate-600">
                <span>Önceki:</span>
                <select
                  aria-label="Önceki deneme"
                  value={baseExamId}
                  onChange={(e) => setBaseExamId(e.target.value)}
                  className="min-h-10 w-full min-w-0 truncate rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
                >
                  <option value="AUTO_PREV">Bir Önceki Deneme</option>
                  {sortedExams.map((ex) => (
                    <option key={ex.examId} value={ex.examId}>
                      {ex.examName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] items-center gap-2 font-medium text-slate-600">
                <span>Sonraki:</span>
                <select
                  aria-label="Sonraki deneme"
                  value={targetExamId}
                  onChange={(e) => setTargetExamId(e.target.value)}
                  className="min-h-10 w-full min-w-0 truncate rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none"
                >
                  <option value="AUTO_LATEST">Son Deneme ({latest.examName})</option>
                  {sortedExams.map((ex) => (
                    <option key={ex.examId} value={ex.examId}>
                      {ex.examName}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : props.onOpenUpload && (
            <div className="no-print flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsManualOpen(true)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                + Manuel Deneme Ekle
              </button>
              <button
                type="button"
                onClick={props.onOpenUpload}
                className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                2. Deneme PDF Yükle
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Deneme karşılaştırma tablosu">
          <table className={`w-full border-collapse text-left text-xs ${compareBase ? 'min-w-[544px] table-fixed' : 'min-w-[740px]'}`}>
            {compareBase && (
              <colgroup>
                <col className="w-[100px] sm:w-[24%]" />
                <col className="w-[86px] sm:w-[15%]" />
                <col className="w-[86px] sm:w-[15%]" />
                <col className="w-[88px] sm:w-[14%]" />
                <col className="w-[96px] sm:w-[16%]" />
                <col className="w-[88px] sm:w-[16%]" />
              </colgroup>
            )}
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th scope="col" className="px-2.5 py-2.5 sm:px-4">Ders</th>
                {compareBase ? (
                  <>
                    <th scope="col" className="border-l border-slate-200 px-2 py-2.5 text-right sm:px-3">
                      <span className="block">Önceki</span>
                      <span className="line-clamp-2 wrap-anywhere text-[10px] font-medium text-slate-600" title={compareBase.examName}>{compareBase.examName}</span>
                    </th>
                    <th scope="col" className="border-l border-slate-200 px-2 py-2.5 text-right sm:px-3">
                      <span className="block">Sonraki</span>
                      <span className="line-clamp-2 wrap-anywhere text-[10px] font-medium text-slate-600" title={compareTarget.examName}>{compareTarget.examName}</span>
                    </th>
                    <th className="px-3 py-2.5 text-right">Net Değişimi (Δ)</th>
                    <th className="px-3 py-2.5 text-right">D / Y / B Farkı</th>
                    <th className="px-4 py-2.5 text-right">Başarı % Farkı</th>
                  </>
                ) : (
                  <>
                    <th className="px-3 py-2.5 text-right">Öğrenci (D · Y · B)</th>
                    <th className="px-3 py-2.5 text-right">Öğrenci Net</th>
                    <th className="px-3 py-2.5 text-right">Sınıf Ort.</th>
                    <th className="px-3 py-2.5 text-right">Okul Ort.</th>
                    <th className="px-3 py-2.5 text-right">Genel Ort.</th>
                    <th className="px-4 py-2.5 text-right">Okula Göre Fark</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
              {SUBJECT_LIST.map((s) => {
                const cur = compareTarget.subjects[s.key];
                const prev = compareBase?.subjects[s.key];
                if (prev) {
                  const netDiff = Math.round((cur.net - prev.net) * 100) / 100;
                  const dDiff = cur.dogru - prev.dogru;
                  const yDiff = cur.yanlis - prev.yanlis;
                  const bDiff = cur.bos - prev.bos;
                  const pctDiff = cur.basariYuzdesi - prev.basariYuzdesi;
                  return (
                    <tr key={s.key} className="hover:bg-slate-50/70">
                      <th scope="row" className="px-2.5 py-2.5 font-sans font-semibold text-slate-900 sm:px-4">
                        <span className="inline-flex items-center gap-1.5 sm:gap-2">
                          <span
                            className="size-2 shrink-0 rounded-full sm:size-2.5"
                            style={{ backgroundColor: s.color }}
                          />
                          <span>{s.label} ({s.questionCount})</span>
                        </span>
                      </th>
                      <td className="border-l border-slate-200 px-2 py-2.5 text-right text-slate-600 sm:px-3">
                        <span className="block whitespace-nowrap font-semibold text-slate-800">
                          {formatTrNumber(prev.reported === false ? undefined : prev.net, 2)}
                        </span>
                        <span className="block whitespace-nowrap text-[10px] text-slate-600">
                          ({count(prev, 'dogru')}D {count(prev, 'yanlis')}Y {count(prev, 'bos')}B)
                        </span>
                      </td>
                      <td className="border-l border-slate-200 px-2 py-2.5 text-right text-slate-700 sm:px-3">
                        <span className="block whitespace-nowrap font-bold text-slate-900">
                          {formatTrNumber(cur.reported === false ? undefined : cur.net, 2)}
                        </span>
                        <span className="block whitespace-nowrap text-[10px] text-slate-600">
                          ({count(cur, 'dogru')}D {count(cur, 'yanlis')}Y {count(cur, 'bos')}B)
                        </span>
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-bold ${
                          netDiff > 0
                            ? 'text-emerald-700'
                            : netDiff < 0
                            ? 'text-red-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {netDiff > 0 ? '▲ ' : netDiff < 0 ? '▼ ' : ''}
                        {formatTrDelta(netDiff, 2)} Net
                      </td>
                      <td className="px-3 py-2.5 text-right text-[11px] text-slate-600">
                        {dDiff >= 0 ? `+${dDiff}` : dDiff}D / {yDiff >= 0 ? `+${yDiff}` : yDiff}Y /{' '}
                        {bDiff >= 0 ? `+${bDiff}` : bDiff}B
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-semibold ${
                          pctDiff > 0
                            ? 'text-emerald-700'
                            : pctDiff < 0
                            ? 'text-red-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {pctDiff > 0 ? `+${pctDiff}` : pctDiff}%
                      </td>
                    </tr>
                  );
                }

                const vsSchool =
                  cur.kurumOrt !== undefined
                    ? Math.round((cur.net - cur.kurumOrt) * 100) / 100
                    : undefined;
                return (
                  <tr key={s.key} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-sans font-semibold text-slate-900">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        {s.label} ({s.questionCount})
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-600">
                      <span className="text-emerald-700">{count(cur, 'dogru')}D</span> ·{' '}
                      <span className="text-red-700">{count(cur, 'yanlis')}Y</span> ·{' '}
                      <span className="text-slate-400">{count(cur, 'bos')}B</span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-slate-900">
                      {formatTrNumber(cur.reported === false ? undefined : cur.net, 2)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-600">
                      {formatTrNumber(cur.sinifOrt, 2)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-600">
                      {formatTrNumber(cur.kurumOrt, 2)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-600">
                      {formatTrNumber(cur.genelOrt, 2)}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-semibold ${
                        vsSchool === undefined
                          ? 'text-slate-400'
                          : vsSchool >= 0
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      {vsSchool !== undefined ? `${formatTrDelta(vsSchool, 2)} Net` : '—'}
                    </td>
                  </tr>
                );
              })}

              {/* TOPLAM NET Comparison Row */}
              {compareBase ? (
                <tr className="border-t-2 border-slate-300 bg-blue-50/50 font-bold">
                  <th scope="row" className="px-2.5 py-3 font-sans text-blue-950 sm:px-4">TOPLAM NET (90 Soru)</th>
                  <td className="border-l border-slate-200 px-2 py-3 text-right text-slate-800 sm:px-3">
                    <span className="block whitespace-nowrap">{formatTrNumber(compareBase.toplam.net, 2)}</span>
                    <span className="block whitespace-nowrap text-[10px] font-normal text-slate-600">
                      ({count(compareBase.toplam, 'dogru')}D {count(compareBase.toplam, 'yanlis')}Y{' '}
                      {count(compareBase.toplam, 'bos')}B)
                    </span>
                  </td>
                  <td className="border-l border-slate-200 px-2 py-3 text-right text-blue-900 sm:px-3">
                    <span className="block whitespace-nowrap">{formatTrNumber(compareTarget.toplam.net, 2)}</span>
                    <span className="block whitespace-nowrap text-[10px] font-normal text-slate-600">
                      ({count(compareTarget.toplam, 'dogru')}D {count(compareTarget.toplam, 'yanlis')}Y{' '}
                      {count(compareTarget.toplam, 'bos')}B)
                    </span>
                  </td>
                  {(() => {
                    const tDiff =
                      Math.round((compareTarget.toplam.net - compareBase.toplam.net) * 100) / 100;
                    const dDiff = compareTarget.toplam.dogru - compareBase.toplam.dogru;
                    const yDiff = compareTarget.toplam.yanlis - compareBase.toplam.yanlis;
                    const bDiff = compareTarget.toplam.bos - compareBase.toplam.bos;
                    const lgsDiff =
                      Math.round((compareTarget.lgsPuan - compareBase.lgsPuan) * 100) / 100;
                    return (
                      <>
                        <td
                          className={`px-3 py-3 text-right ${
                            tDiff > 0
                              ? 'text-emerald-700'
                              : tDiff < 0
                              ? 'text-red-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {tDiff > 0 ? '▲ ' : tDiff < 0 ? '▼ ' : ''}
                          {formatTrDelta(tDiff, 2)} Net
                        </td>
                        <td className="px-3 py-3 text-right text-[11px] text-slate-700">
                          {dDiff >= 0 ? `+${dDiff}` : dDiff}D / {yDiff >= 0 ? `+${yDiff}` : yDiff}Y
                          / {bDiff >= 0 ? `+${bDiff}` : bDiff}B
                        </td>
                        <td
                          className={`px-4 py-3 text-right ${
                            lgsDiff >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {pointShort} {formatTrDelta(lgsDiff, 2)} p
                        </td>
                      </>
                    );
                  })()}
                </tr>
              ) : (
                <tr className="border-t-2 border-slate-300 bg-blue-50/50 font-bold">
                  <td className="px-4 py-3 font-sans text-blue-950">TOPLAM NET (90 Soru)</td>
                  <td className="px-3 py-3 text-right">
                    <span className="text-emerald-700">{count(compareTarget.toplam, 'dogru')}D</span> ·{' '}
                    <span className="text-red-700">{count(compareTarget.toplam, 'yanlis')}Y</span> ·{' '}
                    <span className="text-slate-500">{count(compareTarget.toplam, 'bos')}B</span>
                  </td>
                  <td className="px-3 py-3 text-right text-blue-800">
                    {formatTrNumber(compareTarget.toplam.net, 2)}
                  </td>
                  <td className="px-3 py-3 text-right text-slate-700">
                    {formatTrNumber(compareTarget.toplam.sinifOrt, 2)}
                  </td>
                  <td className="px-3 py-3 text-right text-slate-700">
                    {formatTrNumber(compareTarget.toplam.kurumOrt, 2)}
                  </td>
                  <td className="px-3 py-3 text-right text-slate-700">
                    {formatTrNumber(compareTarget.toplam.genelOrt, 2)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right ${
                      compareTarget.toplam.kurumOrt !== undefined &&
                      compareTarget.toplam.net >= compareTarget.toplam.kurumOrt
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {compareTarget.toplam.kurumOrt !== undefined
                      ? `${formatTrDelta(
                          compareTarget.toplam.net - compareTarget.toplam.kurumOrt,
                          2
                        )} Net`
                      : '—'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Row-by-Row Deneme Arşivi Table */}
      <section id="deneme-gecmisi" className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Satır Satır Deneme Arşivi (Tüm Dersler · Doğru / Yanlış / Boş / Net)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Her yeni deneme PDF&apos;i yüklendiğinde bu öğrencinin sonuçları otomatik olarak yeni satır olarak eklenir.
            </p>
          </div>
          <div className="no-print inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setTableMode('full')}
              className={`deneme-segment rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                tableMode === 'full'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tam D·Y·B·Net Sütunları
            </button>
            <button
              type="button"
              onClick={() => setTableMode('compact')}
              className={`deneme-segment rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                tableMode === 'compact'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Kompakt Görünüm
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          {tableMode === 'full' ? (
            <table className="w-full min-w-[1440px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th
                    rowSpan={2}
                    className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-4 py-2.5 align-bottom"
                  >
                    Deneme Adı / Tarih
                  </th>
                  {SUBJECT_LIST.map((s) => (
                    <th
                      key={s.key}
                      colSpan={4}
                      className="border-r border-slate-200 px-2 py-2 text-center font-bold text-slate-800"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        {s.label} ({s.questionCount})
                      </span>
                    </th>
                  ))}
                  <th
                    colSpan={4}
                    className="border-r border-slate-200 bg-blue-50/70 px-2 py-2 text-center font-bold text-blue-900"
                  >
                    TOPLAM (90)
                  </th>
                  <th rowSpan={2} className="px-3 py-2.5 text-right align-bottom">
                    {point}
                  </th>
                  <th rowSpan={2} className="px-3 py-2.5 text-right align-bottom">
                    Δ Önceki Net
                  </th>
                </tr>
                <tr className="border-b border-slate-200 bg-slate-50/80 font-mono text-[10px] font-semibold text-slate-500">
                  {SUBJECT_LIST.map((s) => (
                    <React.Fragment key={`${s.key}_sub`}>
                      <th className="px-1.5 py-1.5 text-right text-emerald-700">D</th>
                      <th className="px-1.5 py-1.5 text-right text-red-700">Y</th>
                      <th className="px-1.5 py-1.5 text-right text-slate-500">B</th>
                      <th className="border-r border-slate-200 px-2 py-1.5 text-right text-slate-800">
                        Net
                      </th>
                    </React.Fragment>
                  ))}
                  <th className="bg-blue-50/50 px-1.5 py-1.5 text-right text-emerald-700">D</th>
                  <th className="bg-blue-50/50 px-1.5 py-1.5 text-right text-red-700">Y</th>
                  <th className="bg-blue-50/50 px-1.5 py-1.5 text-right text-slate-600">B</th>
                  <th className="border-r border-slate-200 bg-blue-50/50 px-2 py-1.5 text-right text-blue-900">
                    Net
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                {sortedExams.map((ex, idx) => {
                  const prevEx = idx > 0 ? sortedExams[idx - 1] : undefined;
                  const deltaNet = prevEx
                    ? Math.round((ex.toplam.net - prevEx.toplam.net) * 100) / 100
                    : undefined;
                  const deltaLgs = prevEx
                    ? Math.round((ex.lgsPuan - prevEx.lgsPuan) * 100) / 100
                    : undefined;
                  return (
                    <tr key={ex.examId} className="hover:bg-slate-50/80">
                      <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-4 py-2.5 font-sans">
                        <div className="font-semibold text-slate-900">{ex.examName}</div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {ex.examDate}
                        </div>
                        <div className="max-w-52 text-[11px] text-slate-600">{describeExamRanks(ex)}</div>
                      </td>
                      {SUBJECT_LIST.map((s) => {
                        const sc = ex.subjects[s.key];
                        return (
                          <React.Fragment key={`${ex.examId}_${s.key}`}>
                            <td className="px-1.5 py-2.5 text-right text-emerald-700">
                              {count(sc, 'dogru')}
                            </td>
                            <td className="px-1.5 py-2.5 text-right text-red-700">{count(sc, 'yanlis')}</td>
                            <td className="px-1.5 py-2.5 text-right text-slate-400">{count(sc, 'bos')}</td>
                            <td
                              className={`border-r border-slate-200 px-2 py-2.5 text-right font-semibold ${
                                sc.net < 0 ? 'text-red-700' : 'text-slate-900'
                              }`}
                            >
                              {formatTrNumber(sc.reported === false ? undefined : sc.net, 2)}
                            </td>
                          </React.Fragment>
                        );
                      })}
                      <td className="bg-blue-50/30 px-1.5 py-2.5 text-right font-semibold text-emerald-700">
                        {count(ex.toplam, 'dogru')}
                      </td>
                      <td className="bg-blue-50/30 px-1.5 py-2.5 text-right font-semibold text-red-700">
                        {count(ex.toplam, 'yanlis')}
                      </td>
                      <td className="bg-blue-50/30 px-1.5 py-2.5 text-right text-slate-500">
                        {count(ex.toplam, 'bos')}
                      </td>
                      <td className="border-r border-slate-200 bg-blue-50/30 px-2 py-2.5 text-right font-bold text-blue-800">
                        {formatTrNumber(ex.toplam.net, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900">
                        <div>{formatLgsScore(ex.lgsPuan)}</div>
                        {deltaLgs !== undefined && (
                          <div
                            className={`text-[10px] font-medium ${
                              deltaLgs >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {formatTrDelta(deltaLgs, 1)} p
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        {deltaNet === undefined ? (
                          <span className="text-slate-400">İlk Deneme</span>
                        ) : (
                          <span
                            className={
                              deltaNet > 0
                                ? 'text-emerald-700'
                                : deltaNet < 0
                                ? 'text-red-700'
                                : 'text-slate-500'
                            }
                          >
                            {deltaNet > 0 ? '▲ ' : deltaNet < 0 ? '▼ ' : ''}
                            {formatTrDelta(deltaNet, 2)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              {previous && (
                <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-mono text-xs font-semibold tabular-nums">
                  <tr>
                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-4 py-2.5 font-sans text-slate-900">
                      Son İki Deneme Farkı (Δ)
                    </td>
                    {SUBJECT_LIST.map((s) => {
                      const dDiff = latest.subjects[s.key].dogru - previous.subjects[s.key].dogru;
                      const yDiff = latest.subjects[s.key].yanlis - previous.subjects[s.key].yanlis;
                      const bDiff = latest.subjects[s.key].bos - previous.subjects[s.key].bos;
                      const nDiff =
                        Math.round(
                          (latest.subjects[s.key].net - previous.subjects[s.key].net) * 100
                        ) / 100;
                      return (
                        <React.Fragment key={`diff_${s.key}`}>
                          <td className="px-1.5 py-2.5 text-right text-slate-600">
                            {dDiff > 0 ? `+${dDiff}` : dDiff}
                          </td>
                          <td className="px-1.5 py-2.5 text-right text-slate-600">
                            {yDiff > 0 ? `+${yDiff}` : yDiff}
                          </td>
                          <td className="px-1.5 py-2.5 text-right text-slate-500">
                            {bDiff > 0 ? `+${bDiff}` : bDiff}
                          </td>
                          <td
                            className={`border-r border-slate-200 px-2 py-2.5 text-right ${
                              nDiff > 0
                                ? 'text-emerald-700'
                                : nDiff < 0
                                ? 'text-red-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {formatTrDelta(nDiff, 2)}
                          </td>
                        </React.Fragment>
                      );
                    })}
                    <td className="bg-blue-50/40 px-1.5 py-2.5 text-right text-slate-700">
                      {latest.toplam.dogru - previous.toplam.dogru >= 0
                        ? `+${latest.toplam.dogru - previous.toplam.dogru}`
                        : latest.toplam.dogru - previous.toplam.dogru}
                    </td>
                    <td className="bg-blue-50/40 px-1.5 py-2.5 text-right text-slate-700">
                      {latest.toplam.yanlis - previous.toplam.yanlis >= 0
                        ? `+${latest.toplam.yanlis - previous.toplam.yanlis}`
                        : latest.toplam.yanlis - previous.toplam.yanlis}
                    </td>
                    <td className="bg-blue-50/40 px-1.5 py-2.5 text-right text-slate-500">
                      {latest.toplam.bos - previous.toplam.bos >= 0
                        ? `+${latest.toplam.bos - previous.toplam.bos}`
                        : latest.toplam.bos - previous.toplam.bos}
                    </td>
                    <td
                      className={`border-r border-slate-200 bg-blue-50/40 px-2 py-2.5 text-right ${
                        (netDeltaPrev ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatTrDelta(netDeltaPrev, 2)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right ${
                        (lgsDeltaPrev ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatTrDelta(lgsDeltaPrev, 2)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-500">—</td>
                  </tr>
                </tfoot>
              )}
            </table>
          ) : (
            <table className="w-full min-w-[920px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Deneme</th>
                  {SUBJECT_LIST.map((s) => (
                    <th key={s.key} className="px-2.5 py-2.5 text-right">
                      {s.shortLabel} (D·Y·B / Net)
                    </th>
                  ))}
                  <th className="bg-blue-50/60 px-3 py-2.5 text-right text-blue-900">
                    Toplam (D·Y·B / Net)
                  </th>
                  <th className="px-3 py-2.5 text-right">{pointShort}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                {sortedExams.map((ex, idx) => {
                  const prevEx = idx > 0 ? sortedExams[idx - 1] : undefined;
                  return (
                    <tr key={ex.examId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-sans">
                        <div className="font-semibold text-slate-900">{ex.examName}</div>
                        <div className="font-mono text-[11px] text-slate-400">{ex.examDate}</div>
                        <div className="max-w-52 text-[11px] text-slate-600">{describeExamRanks(ex)}</div>
                      </td>
                      {SUBJECT_LIST.map((s) => {
                        const sc = ex.subjects[s.key];
                        const diff = prevEx
                          ? Math.round((sc.net - prevEx.subjects[s.key].net) * 100) / 100
                          : undefined;
                        return (
                          <td key={s.key} className="px-2.5 py-2.5 text-right">
                            <div
                              className={`font-bold ${
                                sc.net < 0 ? 'text-red-700' : 'text-slate-900'
                              }`}
                            >
                              {formatTrNumber(sc.reported === false ? undefined : sc.net, 2)}
                              {diff !== undefined && (
                                <span
                                  className={`ml-1 text-[10px] ${
                                    diff >= 0 ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  ({formatTrDelta(diff, 1)})
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {count(sc, 'dogru')}D · {count(sc, 'yanlis')}Y · {count(sc, 'bos')}B
                            </div>
                          </td>
                        );
                      })}
                      <td className="bg-blue-50/30 px-3 py-2.5 text-right">
                        <div className="font-bold text-blue-800">
                          {formatTrNumber(ex.toplam.net, 2)}
                        </div>
                        <div className="text-[10px] text-slate-600">
                          {count(ex.toplam, 'dogru')}D · {count(ex.toplam, 'yanlis')}Y · {count(ex.toplam, 'bos')}B
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900">
                        {formatLgsScore(ex.lgsPuan)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Colorful Comparison Charts Grid with Selectable Chart Types */}
      <div id="ilerleme-grafikleri" className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Chart 1: Progression / Benchmark */}
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-5 sm:px-5">
          <div className="mb-4 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {examCount >= 2
                    ? 'Denemeler Arası Gelişim Grafiği'
                    : 'Ortalama & Ders Performans Grafiği'}
                </h2>
                <p className="text-xs text-slate-500">
                  Toplam neti, {point.toLocaleLowerCase("tr")} ve dersleri karşılaştırın.
                </p>
              </div>
              <ChartTypeSelector
                value={trendChartType}
                options={examCount >= 2 ? ['area', 'line', 'bar'] : ['bar', 'hbar', 'pie']}
                onChange={setTrendChartType}
              />
            </div>

            <div className="no-print inline-flex w-fit rounded-lg border border-slate-200 bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setTrendMetric('net')}
                className={`deneme-segment rounded-md px-2.5 py-1 text-xs font-semibold ${
                  trendMetric === 'net' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Toplam Net
              </button>
              <button
                type="button"
                onClick={() => setTrendMetric('lgs')}
                className={`deneme-segment rounded-md px-2.5 py-1 text-xs font-semibold ${
                  trendMetric === 'lgs' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {point}
              </button>
              <button
                type="button"
                onClick={() => setTrendMetric('all_subjects')}
                className={`deneme-segment rounded-md px-2.5 py-1 text-xs font-semibold ${
                  trendMetric === 'all_subjects'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Tüm Dersler (6 Renk)
              </button>
            </div>
          </div>

          <div className="h-68 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {examCount >= 2 ? (
                trendChartType === 'bar' ? (
                  <BarChart accessibilityLayer={false} data={progressionData} margin={{ top: 20, right: 16, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis width={35} tick={{ fontSize: 11, fill: '#475569' }} />
                    <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                    {trendMetric === 'all_subjects' ? (
                      SUBJECT_LIST.map((s) => (
                        <Bar key={s.key} dataKey={s.key} name={s.label} fill={STUDENT_SUBJECT_COLORS[s.key]} radius={[4, 4, 0, 0]} label={StudentBarValue} />
                      ))
                    ) : (
                      <>
                        <Bar
                          dataKey={trendMetric === 'net' ? 'ogrenciNet' : 'ogrenciLgs'}
                          name={student.name}
                          fill={primaryTrendColor}
                          radius={[4, 4, 0, 0]} label={StudentBarValue}
                        />
                        <Bar
                          dataKey={trendMetric === 'net' ? 'okulNet' : 'okulLgs'}
                          name="Okul Ort."
                          fill={COMPARE_SCHOOL}
                          radius={[4, 4, 0, 0]} label={StudentBarValue}
                        />
                        <Bar
                          dataKey={trendMetric === 'net' ? 'genelNet' : 'genelLgs'}
                          name="Genel Ort."
                          fill={COMPARE_GENERAL}
                          radius={[4, 4, 0, 0]} label={StudentBarValue}
                        />
                      </>
                    )}
                  </BarChart>
                ) : trendChartType === 'line' ? (
                  <LineChart accessibilityLayer={false} data={progressionData} margin={{ top: 20, right: 16, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis width={35} tick={{ fontSize: 11, fill: '#475569' }} />
                    <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                    {trendMetric === 'all_subjects' ? (
                      SUBJECT_LIST.map((s) => (
                        <Line
                          key={s.key}
                          type="monotone"
                          dataKey={s.key}
                          name={s.label}
                          stroke={STUDENT_SUBJECT_COLORS[s.key]}
                          strokeWidth={2.5}
                          dot={{ r: 4 }}
                        />
                      ))
                    ) : (
                      <>
                        <Line
                          type="monotone"
                          dataKey={trendMetric === 'net' ? 'ogrenciNet' : 'ogrenciLgs'}
                          name={student.name}
                          stroke={primaryTrendColor}
                          strokeWidth={3}
                          dot={{ r: 5, fill: primaryTrendColor }}
                        >
                          {progressionData.length <= 8 && <LabelList position="top" offset={9} fill="#0f172a" stroke="#fff" strokeWidth={2} paintOrder="stroke" fontSize={10} fontWeight={700} formatter={compactChartNumber} className="student-chart-point-value" />}
                        </Line>
                        <Line
                          type="monotone"
                          dataKey={trendMetric === 'net' ? 'okulNet' : 'okulLgs'}
                          name="Okul Ort."
                          stroke={COMPARE_SCHOOL}
                          strokeWidth={2.25}
                          strokeDasharray="4 4"
                          dot={{ r: 4 }}
                        />
                        <Line
                          type="monotone"
                          dataKey={trendMetric === 'net' ? 'genelNet' : 'genelLgs'}
                          name="Genel Ort."
                          stroke={COMPARE_GENERAL}
                          strokeWidth={2}
                          strokeDasharray="3 3"
                          dot={{ r: 3 }}
                        />
                      </>
                    )}
                  </LineChart>
                ) : (
                  <AreaChart accessibilityLayer={false} data={progressionData} margin={{ top: 20, right: 16, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis width={35} tick={{ fontSize: 11, fill: '#475569' }} />
                    <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                    {trendMetric === 'all_subjects' ? (
                      SUBJECT_LIST.map((s) => (
                        <Area
                          key={s.key}
                          type="monotone"
                          dataKey={s.key}
                          name={s.label}
                          stroke={STUDENT_SUBJECT_COLORS[s.key]}
                          fill={STUDENT_SUBJECT_COLORS[s.key]}
                          fillOpacity={0.14}
                          strokeWidth={2}
                        />
                      ))
                    ) : (
                      <>
                        <Area
                          type="monotone"
                          dataKey={trendMetric === 'net' ? 'ogrenciNet' : 'ogrenciLgs'}
                          name={student.name}
                          stroke={primaryTrendColor}
                          fill={primaryTrendColor}
                          fillOpacity={0.28}
                          strokeWidth={2.5}
                        >
                          {progressionData.length <= 8 && <LabelList position="top" offset={9} fill="#0f172a" stroke="#fff" strokeWidth={2} paintOrder="stroke" fontSize={10} fontWeight={700} formatter={compactChartNumber} className="student-chart-point-value" />}
                        </Area>
                        <Area
                          type="monotone"
                          dataKey={trendMetric === 'net' ? 'okulNet' : 'okulLgs'}
                          name="Okul Ort."
                          stroke={COMPARE_SCHOOL}
                          fill={COMPARE_SCHOOL}
                          fillOpacity={0.18}
                          strokeWidth={2}
                        />
                        <Area
                          type="monotone"
                          dataKey={trendMetric === 'net' ? 'genelNet' : 'genelLgs'}
                          name="Genel Ort."
                          stroke={COMPARE_GENERAL}
                          fill={COMPARE_GENERAL}
                          fillOpacity={0.14}
                          strokeWidth={2}
                        />
                      </>
                    )}
                  </AreaChart>
                )
              ) : trendChartType === 'pie' ? (
                <PieChart accessibilityLayer={false}>
                  <Legend itemSorter={null} wrapperStyle={{ fontSize: '11px' }} />
                  <Pie
                    data={singleBenchmarkData.filter((d) => positive(d.deger))}
                    dataKey="deger"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={88}
                    paddingAngle={3}
                    label={StudentPieValue}
                    labelLine={false}
                  >
                    {singleBenchmarkData
                      .filter((d) => positive(d.deger))
                      .map((entry, idx) => (
                        <Cell key={entry.label} fill={entry.color || VIVID_PALETTE[idx % VIVID_PALETTE.length]} />
                      ))}
                  </Pie>
                </PieChart>
              ) : trendChartType === 'hbar' ? (
                <BarChart accessibilityLayer={false}
                  data={singleBenchmarkData}
                  layout="vertical"
                  margin={{ top: 8, right: 16, left: 16, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis type="category" dataKey="label" width={70} tick={{ fontSize: 11, fill: '#334155' }} />
                  <Bar dataKey="deger" name="Değer" radius={[0, 6, 6, 0]} maxBarSize={36} label={StudentBarValue}>
                    {singleBenchmarkData.map((entry, idx) => (
                      <Cell key={entry.label} fill={entry.color || VIVID_PALETTE[idx % VIVID_PALETTE.length]} />
                    ))}
                  </Bar>
                </BarChart>
              ) : (
                <BarChart accessibilityLayer={false}
                  data={singleBenchmarkData}
                  margin={{ top: 20, right: 16, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis width={35} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Bar
                    dataKey="deger"
                    name={
                      trendMetric === 'lgs'
                        ? point
                        : trendMetric === 'all_subjects'
                        ? 'Ders Neti'
                        : 'Toplam Net'
                    }
                    radius={[6, 6, 0, 0]}
                    maxBarSize={54} label={StudentBarValue}
                  >
                    {singleBenchmarkData.map((entry, idx) => (
                      <Cell key={entry.label} fill={entry.color || VIVID_PALETTE[idx % VIVID_PALETTE.length]} />
                    ))}
                  </Bar>
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
          <ChartValueTable heading="Deneme gelişimi değerleri"
            columns={examCount < 2 ? ['Değer'] : trendMetric === 'all_subjects' ? SUBJECT_LIST.map(s => s.shortLabel) : ['Öğrenci', 'Okul Ort.', 'Genel Ort.']}
            rows={examCount < 2 ? singleBenchmarkData.map(d => ({ label: d.label, values: [d.deger] }))
              : progressionData.map(d => ({ label: d.name + ' · ' + d.fullName, values: trendKeys.map(key => d[key]) }))} />
        </section>

        {/* Chart 2: Subject-by-Subject Comparison (Selectable Types & Colorful) */}
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-5 sm:px-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Ders Bazlı Net Karşılaştırması
              </h2>
              <p className="text-xs text-slate-500">
                {compareBase
                  ? `${compareBase.examName} ↔ ${compareTarget.examName} + Okul/Genel Ort.`
                  : 'Ders netleri, okul ve genel ortalamalarla karşılaştırılır.'}
              </p>
            </div>
            <ChartTypeSelector
              value={subjectChartType}
              options={['bar', 'radar', 'line', 'area', 'pie']}
              onChange={setSubjectChartType}
            />
          </div>

          <div className="h-68 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {subjectChartType === 'bar' ? (
                <BarChart accessibilityLayer={false} data={subjectCompareData} margin={{ top: 20, right: 10, left: 0, bottom: 4 }} barGap={1} barCategoryGap="7%">
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="ders" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis width={35} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                  {compareBase && (
                    <Bar
                      dataKey="oncekiDeneme"
                      name="Önceki Deneme"
                      fill={COMPARE_PREVIOUS}
                      radius={[4, 4, 0, 0]} label={StudentBarValue}
                    />
                  )}
                  {subjectCompareData.some(d => d.okulOrt !== null) && <Bar dataKey="okulOrt" name="Okul Ort." fill={COMPARE_SCHOOL} radius={[4, 4, 0, 0]} label={StudentBarValue} />}
                  {subjectCompareData.some(d => d.genelOrt !== null) && <Bar dataKey="genelOrt" name="Genel Ort." fill={COMPARE_GENERAL} fillOpacity={0.5} radius={[4, 4, 0, 0]} label={StudentBarValue} />}
                  <Bar
                    dataKey="sonrakiDeneme"
                    name={compareBase ? 'Sonraki Deneme' : 'Öğrenci Net'}
                    fill={STUDENT_NET}
                    radius={[4, 4, 0, 0]} label={StudentBarValue}
                  />
                </BarChart>
              ) : subjectChartType === 'radar' ? (
                <RadarChart accessibilityLayer={false} data={subjectCompareData} cx="50%" cy="50%" outerRadius="72%">
                  <PolarGrid stroke="#CBD5E1" />
                  <PolarAngleAxis dataKey="ders" tick={{ fontSize: 11, fill: '#334155' }} />
                  <PolarRadiusAxis tick={{ fontSize: 10, fill: '#64748B' }} />
                  <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                  {compareBase && (
                    <Radar
                      name="Önceki Deneme"
                      dataKey="oncekiDeneme"
                      stroke={COMPARE_PREVIOUS}
                      fill={COMPARE_PREVIOUS}
                      fillOpacity={0.28}
                    />
                  )}
                  <Radar
                    name="Okul Ort."
                    dataKey="okulOrt"
                    stroke={COMPARE_SCHOOL}
                    fill={COMPARE_SCHOOL}
                    fillOpacity={0.2}
                  />
                  {subjectCompareData.some(d => d.genelOrt !== null) && <Radar name="Genel Ort." dataKey="genelOrt" stroke={COMPARE_GENERAL} fill={COMPARE_GENERAL} fillOpacity={0.12} />}
                  <Radar
                    name={compareBase ? 'Sonraki Deneme' : 'Öğrenci'}
                    dataKey="sonrakiDeneme"
                    stroke={STUDENT_NET}
                    fill={STUDENT_NET}
                    fillOpacity={0.35}
                  />
                </RadarChart>
              ) : subjectChartType === 'line' ? (
                <LineChart accessibilityLayer={false} data={subjectCompareData} margin={{ top: 20, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="ders" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis width={35} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                  {compareBase && (
                    <Line
                      type="monotone"
                      dataKey="oncekiDeneme"
                      name="Önceki Deneme"
                      stroke={COMPARE_PREVIOUS}
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="okulOrt"
                    name="Okul Ort."
                    stroke={COMPARE_SCHOOL}
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="genelOrt"
                    name="Genel Ort."
                    stroke={COMPARE_GENERAL}
                    strokeWidth={2}
                    strokeDasharray="3 3"
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="sonrakiDeneme"
                    name={compareBase ? 'Sonraki Deneme' : 'Öğrenci'}
                    stroke={STUDENT_NET}
                    strokeWidth={3}
                    dot={{ r: 5 }}
                  >
                    <LabelList position="top" offset={9} fill="#0f172a" stroke="#fff" strokeWidth={2} paintOrder="stroke" fontSize={10} fontWeight={700} formatter={compactChartNumber} className="student-chart-point-value" />
                  </Line>
                </LineChart>
              ) : subjectChartType === 'area' ? (
                <AreaChart accessibilityLayer={false} data={subjectCompareData} margin={{ top: 20, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="ders" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis width={35} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                  {compareBase && (
                    <Area
                      type="monotone"
                      dataKey="oncekiDeneme"
                      name="Önceki Deneme"
                      stroke={COMPARE_PREVIOUS}
                      fill={COMPARE_PREVIOUS}
                      fillOpacity={0.22}
                      strokeWidth={2}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="okulOrt"
                    name="Okul Ort."
                    stroke={COMPARE_SCHOOL}
                    fill={COMPARE_SCHOOL}
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                  {subjectCompareData.some(d => d.genelOrt !== null) && <Area type="monotone" dataKey="genelOrt" name="Genel Ort." stroke={COMPARE_GENERAL} fill={COMPARE_GENERAL} fillOpacity={0.12} strokeWidth={2} />}
                  <Area
                    type="monotone"
                    dataKey="sonrakiDeneme"
                    name={compareBase ? 'Sonraki Deneme' : 'Öğrenci'}
                    stroke={STUDENT_NET}
                    fill={STUDENT_NET}
                    fillOpacity={0.3}
                    strokeWidth={2.5}
                  >
                    <LabelList position="top" offset={9} fill="#0f172a" stroke="#fff" strokeWidth={2} paintOrder="stroke" fontSize={10} fontWeight={700} formatter={compactChartNumber} className="student-chart-point-value" />
                  </Area>
                </AreaChart>
              ) : (
                <PieChart accessibilityLayer={false}>
                  <Legend itemSorter={null} wrapperStyle={{ fontSize: '11px' }} />
                  <Pie
                    data={subjectCompareData.filter((d) => positive(d.sonrakiDeneme))}
                    dataKey="sonrakiDeneme"
                    nameKey="dersAd"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={88}
                    paddingAngle={3}
                    label={StudentPieValue}
                    labelLine={false}
                  >
                    {subjectCompareData
                      .filter((d) => positive(d.sonrakiDeneme))
                      .map((entry) => (
                        <Cell key={entry.ders} fill={entry.color} />
                      ))}
                  </Pie>
                </PieChart>
              )}
            </ResponsiveContainer>
          </div>
          <ChartValueTable heading="Ders bazlı net karşılaştırması değerleri"
            columns={compareBase ? ['Önceki', 'Okul Ort.', 'Genel Ort.', 'Sonraki'] : ['Öğrenci', 'Okul Ort.', 'Genel Ort.']}
            rows={subjectCompareData.map(d => ({ label: d.dersAd, values: [
              ...(compareBase ? [d.oncekiDeneme, d.okulOrt, d.genelOrt, d.sonrakiDeneme] : [d.sonrakiDeneme, d.okulOrt, d.genelOrt]),
            ] }))} />
        </section>
      </div>

      {/* Chart 3: Per-Subject D / Y / B Inspector (Selectable Types) */}
      <section className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-5 sm:px-5">
        <div className="mb-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Ders İçi Doğru / Yanlış / Boş Dağılımı ({SUBJECT_MAP[selectedSubject].label})
              </h2>
              <p className="text-xs text-slate-500">
                Net kaybının yanlış işaretlemeden mi yoksa boş sorulardan mı kaynaklandığını ders bazında inceleyin.
              </p>
            </div>
            <ChartTypeSelector
              value={dybChartType}
              options={['bar', 'stacked', 'area', 'pie']}
              onChange={setDybChartType}
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SUBJECT_LIST.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-pressed={selectedSubject === s.key}
                onClick={() => setSelectedSubject(s.key)}
                className={`deneme-segment inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selectedSubject === s.key
                    ? 'text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
                style={selectedSubject === s.key ? { backgroundColor: STUDENT_SUBJECT_COLORS[s.key] } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: selectedSubject === s.key ? '#ffffff' : STUDENT_SUBJECT_COLORS[s.key],
                  }}
                />
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {dybChartType === 'pie' ? (
              <PieChart accessibilityLayer={false}>
                <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                <Pie
                  data={dybPieData.filter(d => positive(d.value))}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={84}
                  paddingAngle={3}
                    label={StudentPieValue}
                    labelLine={false}
                >
                  {dybPieData.filter(d => positive(d.value)).map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
              </PieChart>
            ) : dybChartType === 'area' ? (
              <AreaChart accessibilityLayer={false} data={subjectBreakdownData} margin={{ top: 20, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis width={30} allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                <Area type="monotone" dataKey="Doğru" stroke={ANSWER_COLORS.Doğru} fill={ANSWER_COLORS.Doğru} fillOpacity={0.28} strokeWidth={2.5} >
                  {subjectBreakdownData.length <= 8 && <LabelList position="top" offset={9} fill="#0f172a" stroke="#fff" strokeWidth={2} paintOrder="stroke" fontSize={10} fontWeight={700} formatter={compactChartNumber} className="student-chart-point-value" />}
                </Area>
                <Area type="monotone" dataKey="Yanlış" stroke={ANSWER_COLORS.Yanlış} fill={ANSWER_COLORS.Yanlış} fillOpacity={0.22} strokeWidth={2.5} />
                <Area type="monotone" dataKey="Boş" stroke={ANSWER_COLORS.Boş} fill={ANSWER_COLORS.Boş} fillOpacity={0.18} strokeWidth={2} />
              </AreaChart>
            ) : (
              <BarChart accessibilityLayer={false} data={subjectBreakdownData} margin={{ top: 20, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis width={30} allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="Doğru"
                  stackId={dybChartType === 'stacked' ? 'a' : undefined}
                  fill={ANSWER_COLORS.Doğru}
                  radius={dybChartType === 'stacked' ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                  maxBarSize={44} label={StudentBarValue}
                />
                <Bar
                  dataKey="Yanlış"
                  stackId={dybChartType === 'stacked' ? 'a' : undefined}
                  fill={ANSWER_COLORS.Yanlış}
                  radius={dybChartType === 'stacked' ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                  maxBarSize={44} label={StudentBarValue}
                />
                <Bar
                  dataKey="Boş"
                  stackId={dybChartType === 'stacked' ? 'a' : undefined}
                  fill={ANSWER_COLORS.Boş}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={44} label={StudentBarValue}
                />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
        <ChartValueTable heading="Doğru, yanlış ve boş değerleri" columns={['Doğru', 'Yanlış', 'Boş', 'Net']}
          rows={dybChartType === 'pie' ? [{label: compareTarget.examName, values: [
            ...dybPieData.map(d => d.value), latestSelectedSubject.reported === false ? null : latestSelectedSubject.net,
          ]}] : subjectBreakdownData.map(d => ({ label: d.name + ' · ' + d.fullName, values: [d.Doğru, d.Yanlış, d.Boş, d.Net] }))} />
      </section>

      {/* Diagnostics: Eksikler ve Geliştirme Gereken Yerler */}
      <section id="ders-eksikleri" className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Eksikler ve Geliştirme Gereken Yerler — Ders Bazlı Teşhis
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Başarı yüzdesi, yanlış işaretleme oranı, boş bırakma eğilimi ve önceki denemeye göre değişimler değerlendirilerek önceliklendirilmiştir.
          </p>
        </div>

        <div className="divide-y divide-slate-200">
          {diagnostics.map((d) => {
            const isCritical = d.severity === 'critical';
            const isWarning = d.severity === 'warning';
            return (
              <div
                key={d.subject}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    {isCritical ? (
                      <TrendingDown className="h-4 w-4 text-red-600" />
                    ) : isWarning ? (
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900">{d.title}</h3>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          isCritical
                            ? 'text-red-700'
                            : isWarning
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatTrNumber(d.latestNet, 2)} Net · %{d.basariYuzdesi}
                      </span>
                      {d.netDelta !== undefined && (
                        <span
                          className={`font-mono text-xs font-medium tabular-nums ${
                            d.netDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          (Önceki: {formatTrDelta(d.netDelta, 2)})
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600">{d.detail}</p>
                    <p className="text-xs leading-relaxed text-slate-800">
                      <span className="font-semibold text-slate-900">Öneri: </span>
                      {d.action}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Kazanım Bazlı Eksik Analizi */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <BookOpen className="h-4 w-4 text-blue-700" />
              Kazanım Bazlı Eksik Analizi
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              Toplam {kazanimCounts.total} kazanım · {kazanimCounts.eksik} eksik (&lt;%50) ·{' '}
              {kazanimCounts.gelistirilmeli} geliştirilmeli (%50–74) · {kazanimCounts.basarili}{' '}
              başarılı (≥%75)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={kazanimSubjectFilter}
              onChange={(e) => setKazanimSubjectFilter(e.target.value as SubjectKey | 'ALL')}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">Tüm Dersler</option>
              {SUBJECT_LIST.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
              {(
                [
                  { id: 'eksik', label: `Eksik (${kazanimCounts.eksik})` },
                  { id: 'gelistirilmeli', label: `Orta (${kazanimCounts.gelistirilmeli})` },
                  { id: 'basarili', label: `Başarılı (${kazanimCounts.basarili})` },
                  { id: 'ALL', label: 'Tümü' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setKazanimStatusFilter(tab.id)}
                  className={`deneme-segment rounded-md px-2.5 py-1 text-xs font-medium tabular-nums ${
                    kazanimStatusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {kazanimlar.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500">
            Bu öğrenci için yüklenen PDF&apos;lerde ayrıntılı kazanım tablosu bulunamadı (yalnızca özet net listesi veya manuel giriş yapılmış olabilir).
          </div>
        ) : filteredKazanimlar.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500">
            Seçili filtreye uyan kazanım bulunmuyor.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Ders</th>
                  <th className="px-4 py-2.5">Kazanım</th>
                  <th className="px-3 py-2.5 text-right">Soru</th>
                  <th className="px-3 py-2.5 text-right">D / Y / B</th>
                  <th className="px-4 py-2.5 text-right">Başarı %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredKazanimlar.map((k, idx) => (
                  <tr key={`${k.subject}_${idx}`} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-slate-700">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: SUBJECT_MAP[k.subject].color }}
                        />
                        {SUBJECT_MAP[k.subject].label}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-800">
                      <span>{k.text}</span>
                      {k.examCount > 1 && (
                        <span className="ml-2 font-mono text-[11px] text-slate-400">
                          ({k.examCount} deneme)
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                      {k.totalSoru}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums">
                      <span className="text-emerald-700">{k.totalDogru}</span> /{' '}
                      <span className="text-red-700">{k.totalYanlis}</span> /{' '}
                      <span className="text-slate-400">{k.totalBos}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                      <span
                        className={
                          k.basariYuzdesi < 50
                            ? 'text-red-700'
                            : k.basariYuzdesi < 75
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }
                      >
                        %{k.basariYuzdesi}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {props.onAddManualExam && <ManualExamModal
        student={student}
        nextExamOrder={props.nextExamOrder}
        isOpen={isManualOpen}
        onClose={() => setIsManualOpen(false)}
        lowerGrade={lowerGrade}
        onSave={props.onAddManualExam.bind(null, student.id)}
      />}
    </div>
  );
};
