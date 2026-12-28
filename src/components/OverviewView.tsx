import { examPresentation } from '../utils/examPresentation';
import type { LowerGrade, SubjectKey } from '../types/exam';
import React, { useId, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  ReferenceLine,
  Bar,
  LineChart,
  Line,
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
  type LabelProps,
  Tooltip,
  Legend,
} from 'recharts';
import {
  ArrowUpRight,
  ArrowDownRight,
  FileUp,
  ChevronDown,
  ChevronRight,
  Users,
  Search,
  FileSpreadsheet,
} from 'lucide-react';
import { ExamArchiveState } from '../types/exam';
import {
  buildClassComparison,
  formatTrDelta,
  formatTrNumber,
  getStudentProgressSummary,
} from '../utils/analytics';
import { ChartKind, ChartTypeSelector, VIVID_PALETTE } from './ChartTypeSelector';
import { exportSchoolArchiveToExcel } from '../utils/excelHandler';

// One colour per series, the same in every chart type and in the legend.
const SERIES = { sonraki: '#2563EB', onceki: '#EA580C', genel: '#047857', okulOrt: '#B91C1C' } as const;

const PROGRESS_SUBJECT_COLORS = {
  turkce: '#1D4ED8',
  tarih: '#7C3AED',
  din: '#0E7490',
  ingilizce: '#B45309',
  matematik: '#BE123C',
  fen: '#047857',
} as const;

interface OverviewViewProps {
  lowerGrade?: LowerGrade;
  state: ExamArchiveState;
  onSelectStudent: (studentId: string) => void;
  onOpenUpload: () => void;
}

function ClassBarValue({ value, viewBox }: LabelProps) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !viewBox ||
    !('x' in viewBox)
  ) return null;

  const { x, y, width, height } = viewBox;
  if (x == null || y == null || width == null || height == null) return null;
  const barHeight = Math.abs(height);
  if (width < 9 || barHeight < 12) return null;

  const label = formatTrNumber(value, 2);
  const fontSize = Math.min(12, width - 3, (barHeight - 4) / (label.length * 0.72));
  if (fontSize < 7) return null;

  const cx = width / 2;
  const cy = barHeight / 2;
  return (
    <svg x={x} y={Math.min(y, y + height)} width={width} height={barHeight} overflow="hidden" pointerEvents="none">
      <text
        className="class-bar-value"
        x={cx}
        y={cy}
        transform={`rotate(-90 ${cx} ${cy})`}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={fontSize}
        fontWeight={700}
        fill="#FFFFFF"
        stroke="#0F172A"
        strokeOpacity={0.85}
        strokeWidth={1.6}
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        {label}
      </text>
    </svg>
  );
}

function TrendPointValue({
  value,
  viewBox,
  color,
  align,
}: LabelProps & { color: string; align: 'left' | 'center' | 'right' }) {
  if (typeof value !== 'number' || !Number.isFinite(value) || !viewBox || !('x' in viewBox)) return null;
  const { x, y } = viewBox;
  if (x == null || y == null) return null;

  return (
    <text
      className="trend-point-value"
      x={x + (align === 'left' ? -4 : align === 'right' ? 4 : 0)}
      y={y - 8}
      textAnchor={align === 'left' ? 'end' : align === 'right' ? 'start' : 'middle'}
      fontSize={11}
      fontWeight={700}
      fill={color}
      stroke="#FFFFFF"
      strokeWidth={2.5}
      strokeLinejoin="round"
      paintOrder="stroke"
      pointerEvents="none"
    >
      {formatTrNumber(value, 2)}
    </text>
  );
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  state,
  onSelectStudent,
  onOpenUpload,
  lowerGrade,
}) => {
  const { subjects: SUBJECT_LIST, point, pointShort, pointMean } = examPresentation(lowerGrade);
  const sortedExams = useMemo(
    () => [...state.exams].sort((a, b) => a.examOrder - b.examOrder),
    [state.exams]
  );

  // Pair selection for exam-to-exam comparison (Önceki vs Sonraki)
  const [targetExamId, setTargetExamId] = useState<string>('LATEST');
  const [compareExamId, setCompareExamId] = useState<string>('AUTO_PREV');

  // Chart type & metric states
  const [classChartType, setClassChartType] = useState<ChartKind>('bar');
  const [classChartMetric, setClassChartMetric] = useState<'avgLgs' | 'avgToplamNet'>(lowerGrade ? 'avgToplamNet' : 'avgLgs');
  const [subjectChartType, setSubjectChartType] = useState<ChartKind>('bar');
  const [trendChartType, setTrendChartType] = useState<ChartKind>('area');
  const [trendMode, setTrendMode] = useState<'overall' | 'lgs' | 'subjects'>('overall');
  const [trendExamId, setTrendExamId] = useState('');

  // Class table student-names visibility & search
  const [showStudentRows, setShowStudentRows] = useState(false);
  const [collapsedClasses, setCollapsedClasses] = useState<Record<string, boolean>>({});
  const [tableSearch, setTableSearch] = useState('');
  const [classSubject, setClassSubject] = useState<SubjectKey | ''>('');
  const selectedClassSubject = SUBJECT_LIST.find((subject) => subject.key === classSubject);
  const tableSubjects = selectedClassSubject ? [selectedClassSubject] : SUBJECT_LIST;

  const activeExam = useMemo(() => {
    if (sortedExams.length === 0) return undefined;
    if (targetExamId === 'LATEST') return sortedExams[sortedExams.length - 1];
    return sortedExams.find((e) => e.id === targetExamId) ?? sortedExams[sortedExams.length - 1];
  }, [sortedExams, targetExamId]);

  const compareExam = useMemo(() => {
    if (!activeExam || sortedExams.length < 2) return undefined;
    if (compareExamId === 'NONE') return undefined;
    if (compareExamId === 'AUTO_PREV') {
      const idx = sortedExams.findIndex((e) => e.id === activeExam.id);
      return idx > 0 ? sortedExams[idx - 1] : undefined;
    }
    const found = sortedExams.find((e) => e.id === compareExamId);
    return found && found.id !== activeExam.id ? found : undefined;
  }, [sortedExams, activeExam, compareExamId]);

  const classRows = useMemo(
    () => buildClassComparison(state, activeExam?.id, compareExam?.id),
    [state, activeExam, compareExam]
  );

  // Use the selected exam's reported subject values only; a missing score is not zero.
  const classSubjectNets = useMemo(() => {
    const means = new Map<string, number>();
    if (!classSubject) return means;
    for (const row of classRows) {
      const scores = row.students.map((student) => student.subjectNets[classSubject]).filter(Number.isFinite);
      if (scores.length) means.set(row.sinif, Math.round(scores.reduce((sum, net) => sum + net, 0) / scores.length * 100) / 100);
    }
    return means;
  }, [classRows, classSubject]);

  const classSubjectScale = Math.max(1, ...Array.from(classSubjectNets.values(), Math.abs));
  const hasNegativeSubjectNet = Array.from(classSubjectNets.values()).some((net) => net < 0);
  const subjectPicker = (label: string) => (
    <label className="flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-700">
      <span className="shrink-0">Ders:</span>
      <select
        aria-label={label}
        value={classSubject}
        onChange={(event) => setClassSubject(event.target.value as SubjectKey | '')}
        className="min-h-10 min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
      >
        <option value="">Tüm dersler</option>
        {SUBJECT_LIST.map((subject) => <option key={subject.key} value={subject.key}>{subject.label}</option>)}
      </select>
    </label>
  );

  const examPicker = (label: string) => (
    <label className="flex min-w-0 max-w-full items-center gap-2 text-xs font-semibold text-slate-700">
      <span className="shrink-0">Deneme:</span>
      <select
        aria-label={label}
        value={activeExam?.id ?? ''}
        onChange={(event) => setTargetExamId(event.target.value)}
        className="min-h-10 min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
      >
        {[...sortedExams].reverse().map((exam) => (
          <option key={exam.id} value={exam.id}>{exam.name}-D{sortedExams.indexOf(exam) + 1}</option>
        ))}
      </select>
    </label>
  );

  const filteredClassRows = useMemo(() => {
    const q = tableSearch.trim().toLocaleLowerCase('tr');
    if (!q) return classRows;
    return classRows
      .map((cls) => {
        const classMatch = cls.sinif.toLocaleLowerCase('tr').includes(q);
        const matchingStudents = cls.students.filter(
          (st) =>
            classMatch ||
            st.name.toLocaleLowerCase('tr').includes(q) ||
            st.numara.includes(q)
        );
        return { ...cls, students: matchingStudents };
      })
      .filter((cls) => cls.students.length > 0 || cls.sinif.toLocaleLowerCase('tr').includes(q));
  }, [classRows, tableSearch]);

  const subjectChartData = useMemo(() => {
    if (!activeExam) return [];
    return SUBJECT_LIST.map((s) => ({
      ders: s.shortLabel,
      dersAd: s.label,
      color: s.color,
      sonrakiOrt: activeExam.schoolSubjectNets?.[s.key] ?? (lowerGrade ? Number.NaN : 0),
      oncekiOrt: compareExam ? (compareExam.schoolSubjectNets?.[s.key] ?? (lowerGrade ? Number.NaN : 0)) : null,
      genelOrt: activeExam.generalSubjectNets?.[s.key] ?? null,
    }));
  }, [activeExam, compareExam, lowerGrade, SUBJECT_LIST]);

  const schoolMean = classChartMetric === 'avgLgs' ? activeExam?.schoolAvgLgs : activeExam?.schoolAvgToplamNet;
  const hasGeneral = subjectChartData.some((row) => row.genelOrt != null);
  // Yeşil seri: dosyada genel ortalama varsa o, yoksa tüm denemelerin okul ortalaması.
  const greenData = useMemo(() => subjectChartData.map((row, i) => {
    const key = SUBJECT_LIST[i].key;
    const nets = sortedExams
      .map((ex) => ex.schoolSubjectNets?.[key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const archiveMean = nets.length > 1 ? nets.reduce((a, b) => a + b, 0) / nets.length : null;
    return { ...row, yesilOrt: hasGeneral ? row.genelOrt : archiveMean };
  }), [subjectChartData, sortedExams, hasGeneral, SUBJECT_LIST]);
  const hasGreen = greenData.some((row) => row.yesilOrt != null);
  const greenName = hasGeneral ? 'Genel Ort.' : 'Tüm Den. Ort.';
  const examTrendData = useMemo(() => {
    return sortedExams.map((ex, idx) => ({
      id: ex.id,
      name: `D${idx + 1}`,
      fullName: ex.name,
      okulLgs: ex.schoolAvgLgs ?? null,
      genelLgs: ex.generalAvgLgs ?? null,
      okulNet: ex.schoolAvgToplamNet ?? null,
      genelNet: ex.generalAvgToplamNet ?? null,
      turkce: ex.schoolSubjectNets?.turkce ?? null,
      tarih: ex.schoolSubjectNets?.tarih ?? null,
      din: ex.schoolSubjectNets?.din ?? null,
      ingilizce: ex.schoolSubjectNets?.ingilizce ?? null,
      matematik: ex.schoolSubjectNets?.matematik ?? null,
      fen: ex.schoolSubjectNets?.fen ?? null,
    }));
  }, [sortedExams]);
  const overviewCompareId = useId();
  const overviewExamId = useId();
  const overviewPickerStyle = 'h-11 min-w-0 w-full truncate rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-800 focus:border-blue-600 focus:outline-none';
  const trendGradientId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const trendSeries = trendMode === 'subjects'
    ? SUBJECT_LIST.map((s) => ({ key: s.key, label: s.label, color: PROGRESS_SUBJECT_COLORS[s.key] }))
    : trendMode === 'lgs'
      ? ([
          { key: 'okulLgs', label: 'Okul ' + point, color: '#6D28D9' },
          { key: 'genelLgs', label: 'Genel ' + point, color: '#BE123C' },
        ] as const).filter((s) => s.key === 'okulLgs' || examTrendData.some((exam) => exam[s.key] != null))
      : ([
          { key: 'okulNet', label: 'Okul Toplam Net', color: '#0369A1' },
          { key: 'genelNet', label: 'Genel Toplam Net', color: '#A16207' },
        ] as const).filter((s) => s.key === 'okulNet' || examTrendData.some((exam) => exam[s.key] != null));
  const trendExam = examTrendData.find((ex) => ex.id === trendExamId) ?? examTrendData.at(-1);
  const showTrendPointValues = trendMode !== 'subjects' && trendChartType !== 'bar';
  const pairedTrendLabels = showTrendPointValues && trendSeries.length > 1;
  const trendMinWidth = Math.max(260, (pairedTrendLabels ? 126 : showTrendPointValues ? 80 : 48) + examTrendData.length * (
    trendMode === 'subjects' && trendChartType === 'bar' ? 106 : pairedTrendLabels ? 88 : 44
  ));
  const TrendChart = trendChartType === 'bar' ? BarChart : trendChartType === 'line' ? LineChart : AreaChart;

  const topPerformers = useMemo(() => {
    return state.students
      .map((s) => ({ student: s, summary: getStudentProgressSummary(s) }))
      .filter((x): x is { student: typeof x.student; summary: NonNullable<typeof x.summary> } =>
        Boolean(x.summary)
      )
      .sort((a, b) => lowerGrade ? b.summary.latest.toplam.net - a.summary.latest.toplam.net : b.summary.latest.lgsPuan - a.summary.latest.lgsPuan)
      .slice(0, 8);
  }, [state.students, lowerGrade]);

  const topRisers = useMemo(() => {
    if (!activeExam || !compareExam) return [];
    return state.students
      .map((student) => {
        const cur = student.exams.find((e) => e.examId === activeExam.id);
        const prev = student.exams.find((e) => e.examId === compareExam.id);
        if (!cur || !prev) return null;
        const deltaNet = Math.round((cur.toplam.net - prev.toplam.net) * 100) / 100;
        const deltaLgs = lowerGrade && (!cur.lgsPuan || !prev.lgsPuan) ? Number.NaN : Math.round((cur.lgsPuan - prev.lgsPuan) * 100) / 100;
        return { student, deltaNet, deltaLgs, curNet: cur.toplam.net };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.deltaNet - a.deltaNet)
      .slice(0, 8);
  }, [state.students, activeExam, compareExam, lowerGrade]);

  const toggleClassExpand = (sinif: string) => {
    setCollapsedClasses((prev) => ({ ...prev, [sinif]: !prev[sinif] }));
  };

  const toggleAllClasses = () => {
    if (showStudentRows) {
      setShowStudentRows(false);
    } else {
      setShowStudentRows(true);
      setCollapsedClasses({});
    }
  };

  if (state.exams.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-8 py-16 text-center">
        <h2 className="text-lg font-bold text-slate-900">Okul Geneli Analiz İçin Deneme Yükleyin</h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
          İlk deneme sonuç PDF&apos;ini yüklediğinizde şube karşılaştırmaları, öğrenci net tabloları ve renkli grafikler burada oluşur.
        </p>
        <button
          type="button"
          onClick={onOpenUpload}
          className="deneme-button mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
        >
          <FileUp className="h-4 w-4" />
          PDF Yükle
        </button>
      </div>
    );
  }

  const lgsDiffGeneral =
    activeExam?.schoolAvgLgs !== undefined && activeExam?.generalAvgLgs !== undefined
      ? Math.round((activeExam.schoolAvgLgs - activeExam.generalAvgLgs) * 100) / 100
      : undefined;

  const netDiffGeneral =
    activeExam?.schoolAvgToplamNet !== undefined && activeExam?.generalAvgToplamNet !== undefined
      ? Math.round((activeExam.schoolAvgToplamNet - activeExam.generalAvgToplamNet) * 100) / 100
      : undefined;

  const schoolLgsDelta =
    activeExam?.schoolAvgLgs !== undefined && compareExam?.schoolAvgLgs !== undefined
      ? Math.round((activeExam.schoolAvgLgs - compareExam.schoolAvgLgs) * 100) / 100
      : undefined;

  const schoolNetDelta =
    activeExam?.schoolAvgToplamNet !== undefined && compareExam?.schoolAvgToplamNet !== undefined
      ? Math.round((activeExam.schoolAvgToplamNet - compareExam.schoolAvgToplamNet) * 100) / 100
      : undefined;

  return (
    <div className="space-y-6">
      {/* Header & Exam Pair Comparison Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Okul ve Şube Genel Bakış</h1>
          <p className="text-xs text-slate-500">
            {activeExam?.schoolName} {activeExam?.location ? `· ${activeExam.location}` : ''}
          </p>
        </div>

        <div className="w-full min-w-0 shrink-0 sm:max-w-xs">
          {sortedExams.length >= 2 ? (
            <div className="grid min-w-0 grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 text-xs font-semibold text-slate-700">
              <label htmlFor={overviewCompareId}>Önceki:</label>
              <select
                id={overviewCompareId}
                value={compareExamId}
                onChange={(event) => setCompareExamId(event.target.value)}
                className={overviewPickerStyle}
              >
                <option value="AUTO_PREV">Bir Önceki Deneme</option>
                {sortedExams.filter((exam) => exam.id !== activeExam?.id).map((exam) => (
                  <option key={exam.id} value={exam.id}>{exam.name}-D{sortedExams.indexOf(exam) + 1}</option>
                ))}
                <option value="NONE">Karşılaştırma Yok</option>
              </select>

              <label htmlFor={overviewExamId}>Deneme:</label>
              <select
                id={overviewExamId}
                aria-label="Genel Bakış için deneme"
                value={activeExam?.id ?? ''}
                onChange={(event) => setTargetExamId(event.target.value)}
                className={overviewPickerStyle}
              >
                {[...sortedExams].reverse().map((exam) => (
                  <option key={exam.id} value={exam.id}>{exam.name}-D{sortedExams.indexOf(exam) + 1}</option>
                ))}
              </select>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenUpload}
              className="deneme-button inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
            >
              <FileUp className="h-3.5 w-3.5" />
              2. Deneme PDF Yükleyerek Karşılaştır
            </button>
          )}
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Kayıtlı Öğrenci
          </span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {state.students.length}
          </div>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {classRows.length} şube · Aktif sınavda {activeExam?.studentCount ?? 0} katılımcı
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Arşivlenen Deneme
          </span>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {state.exams.length}
          </div>
          <p className="mt-1 truncate text-xs text-slate-500">
            Aktif: {activeExam?.name}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Okul {pointShort} Ortalaması
          </span>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatTrNumber(activeExam?.schoolAvgLgs, 2)}
            </span>
            {schoolLgsDelta !== undefined ? (
              <span
                className={`font-mono text-xs font-bold tabular-nums ${
                  schoolLgsDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {schoolLgsDelta >= 0 ? '▲ ' : '▼ '}
                {formatTrDelta(schoolLgsDelta, 2)}
              </span>
            ) : lgsDiffGeneral !== undefined ? (
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  lgsDiffGeneral >= 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {formatTrDelta(lgsDiffGeneral, 1)} (Genel)
              </span>
            ) : null}
          </div>
          <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            Genel Ort: {formatTrNumber(activeExam?.generalAvgLgs, 2)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Okul Toplam Net Ort.
          </span>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-blue-700 tabular-nums">
              {formatTrNumber(activeExam?.schoolAvgToplamNet, 2)}
            </span>
            {schoolNetDelta !== undefined ? (
              <span
                className={`font-mono text-xs font-bold tabular-nums ${
                  schoolNetDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {schoolNetDelta >= 0 ? '▲ ' : '▼ '}
                {formatTrDelta(schoolNetDelta, 2)} Net
              </span>
            ) : netDiffGeneral !== undefined ? (
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  netDiffGeneral >= 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {formatTrDelta(netDiffGeneral, 2)}
              </span>
            ) : null}
          </div>
          <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            Genel Ort: {formatTrNumber(activeExam?.generalAvgToplamNet, 2)} / 90 soru
          </p>
        </div>
      </div>

      {/* School-wide Önceki vs Sonraki Subject & Total Net Comparison Strip */}
      {compareExam && activeExam && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Önceki ↔ Sonraki Deneme Karşılaştırması (Ders Ders & Toplam Net)
              </h2>
              <p className="text-xs text-slate-500">
                {compareExam.name} → {activeExam.name}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {SUBJECT_LIST.map((s) => {
              const prevNet = compareExam.schoolSubjectNets?.[s.key] ?? 0;
              const curNet = activeExam.schoolSubjectNets?.[s.key] ?? 0;
              const diff = Math.round((curNet - prevNet) * 100) / 100;
              const totalQuestions = ['turkce', 'matematik', 'fen'].includes(s.key) ? 20 : 10;
              const successRate = (curNet / totalQuestions) * 100;
              return (
                <div
                  key={s.key}
                  className="rounded-lg border border-slate-200 bg-slate-50/60 p-3"
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    {s.shortLabel}
                  </div>
                  <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {formatTrNumber(curNet, 2)}
                  </div>
                  <div className="text-xs font-semibold text-blue-700 tabular-nums" title="Ortalama net / dersin soru sayısı × 100">
                    {formatTrNumber(successRate, 1)}% · {formatTrNumber(curNet, 2)}/{totalQuestions}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-slate-400">Önc: {formatTrNumber(prevNet, 2)}</span>
                    <span
                      className={`font-bold ${
                        diff > 0 ? 'text-emerald-700' : diff < 0 ? 'text-red-700' : 'text-slate-500'
                      }`}
                    >
                      {formatTrDelta(diff, 2)}
                    </span>
                  </div>
                </div>
              );
            })}

            <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3">
              <div className="text-xs font-bold text-blue-900">TOPLAM NET</div>
              <div className="mt-1 font-mono text-base font-bold text-blue-800 tabular-nums">
                {formatTrNumber(activeExam.schoolAvgToplamNet, 2)}
              </div>
              <div className="mt-0.5 flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="text-blue-600/80">
                  Önc: {formatTrNumber(compareExam.schoolAvgToplamNet, 2)}
                </span>
                <span
                  className={`font-bold ${
                    (schoolNetDelta ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {formatTrDelta(schoolNetDelta, 2)}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Charts Row (Colorful + Selectable Chart Types) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Chart 1: Class Comparison */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Şube Bazlı {selectedClassSubject ? selectedClassSubject.label + ' Net' : classChartMetric === 'avgLgs' ? point : 'Toplam Net'} Ortalamaları
              </h2>
              <p className="text-xs text-slate-500">{selectedClassSubject ? `${activeExam?.name ?? ''} · —: Veri yok` : `${activeExam?.name ?? ''} · Her şube ayrı renkte.`}</p>
            </div>
            {!selectedClassSubject && <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setClassChartMetric('avgLgs')}
                  className={`deneme-segment rounded-md px-2 py-1 font-semibold ${
                    classChartMetric === 'avgLgs'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  {pointShort}
                </button>
                <button
                  type="button"
                  onClick={() => setClassChartMetric('avgToplamNet')}
                  className={`deneme-segment rounded-md px-2 py-1 font-semibold ${
                    classChartMetric === 'avgToplamNet'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Net
                </button>
              </div>
              <ChartTypeSelector
                value={classChartType}
                options={['bar', 'hbar', 'line', 'area', 'pie']}
                onChange={setClassChartType}
              />
            </div>}
          </div>
          <div className="mb-4 flex min-w-0 flex-wrap items-center gap-2">
            {examPicker('Şube grafiği için deneme')}
            {subjectPicker('Şube grafiği için ders')}
          </div>

          {selectedClassSubject ? (
            <ul aria-label="Şubelerin seçili ders net ortalamaları" className="space-y-2 text-sm">
              {classRows.map((row, index) => {
                const net = classSubjectNets.get(row.sinif);
                const zero = hasNegativeSubjectNet ? 50 : 0;
                const width = net === undefined ? 0 : Math.abs(net) / classSubjectScale * (hasNegativeSubjectNet ? 50 : 100);
                return (
                  <li key={row.sinif} className="grid grid-cols-[3rem_minmax(0,1fr)_3.5rem] items-center gap-2">
                    <span className="font-semibold text-slate-700">{row.sinif}</span>
                    <span aria-hidden="true" className="relative block h-4 rounded bg-slate-100">
                      {hasNegativeSubjectNet && <span className="absolute inset-y-0 left-1/2 border-l border-slate-400" />}
                      {net !== undefined && <span className="absolute inset-y-0 rounded" style={{
                        left: `${net < 0 ? zero - width : zero}%`,
                        width: `${width}%`,
                        backgroundColor: VIVID_PALETTE[index % VIVID_PALETTE.length],
                      }} />}
                    </span>
                    <span className="text-right font-bold tabular-nums text-slate-900">{net === undefined ? '—' : formatTrNumber(net, 2)}</span>
                  </li>
                );
              })}
              {classRows.length === 0 && <li className="text-slate-600">Bu denemede şube verisi yok.</li>}
            </ul>
          ) : <>
          {schoolMean !== undefined && (
            <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-700">
              {classChartType !== 'pie' && <span aria-hidden="true" className="w-5 border-t-2 border-dashed" style={{ borderColor: SERIES.okulOrt }} />}
              Okul ortalaması: {formatTrNumber(schoolMean, 2)}
            </p>
          )}
          <div className="h-68 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {classChartType === 'bar' ? (
                <BarChart data={classRows} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  {schoolMean !== undefined && <ReferenceLine y={schoolMean} stroke={SERIES.okulOrt} strokeDasharray="5 4" strokeWidth={2} ifOverflow="extendDomain" />}
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="sinif" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Bar
                    dataKey={classChartMetric}
                    name={classChartMetric === 'avgLgs' ? pointMean : 'Toplam Net Ort.'}
                    radius={[6, 6, 0, 0]}
                  >
                    {classRows.map((entry, idx) => (
                      <Cell key={entry.sinif} fill={VIVID_PALETTE[idx % VIVID_PALETTE.length]} />
                    ))}
                    <LabelList dataKey={classChartMetric} content={<ClassBarValue />} />
                  </Bar>
                </BarChart>
              ) : classChartType === 'hbar' ? (
                <BarChart
                  data={classRows}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                >
                  {schoolMean !== undefined && <ReferenceLine x={schoolMean} stroke={SERIES.okulOrt} strokeDasharray="5 4" strokeWidth={2} ifOverflow="extendDomain" />}
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis type="category" dataKey="sinif" width={42} tick={{ fontSize: 11, fill: '#334155' }} />
                  <Tooltip
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? formatTrNumber(val, 2) : String(val ?? '')
                    }
                    contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                  />
                  <Bar
                    dataKey={classChartMetric}
                    name={classChartMetric === 'avgLgs' ? pointMean : 'Toplam Net Ort.'}
                    radius={[0, 6, 6, 0]}
                  >
                    {classRows.map((entry, idx) => (
                      <Cell key={entry.sinif} fill={VIVID_PALETTE[idx % VIVID_PALETTE.length]} />
                    ))}
                  </Bar>
                </BarChart>
              ) : classChartType === 'line' ? (
                <LineChart data={classRows} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  {schoolMean !== undefined && <ReferenceLine y={schoolMean} stroke={SERIES.okulOrt} strokeDasharray="5 4" strokeWidth={2} ifOverflow="extendDomain" />}
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="sinif" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? formatTrNumber(val, 2) : String(val ?? '')
                    }
                    contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                  />
                  <Line
                    type="monotone"
                    dataKey={classChartMetric}
                    name={classChartMetric === 'avgLgs' ? pointMean : 'Toplam Net Ort.'}
                    stroke="#7C3AED"
                    strokeWidth={3}
                    dot={{ r: 5, fill: '#EC4899', strokeWidth: 2, stroke: '#fff' }}
                  />
                </LineChart>
              ) : classChartType === 'area' ? (
                <AreaChart data={classRows} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <defs>
                    <linearGradient id="classAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#06B6D4" stopOpacity={0.05} />
                    </linearGradient>
                  </defs>
                  {schoolMean !== undefined && <ReferenceLine y={schoolMean} stroke={SERIES.okulOrt} strokeDasharray="5 4" strokeWidth={2} ifOverflow="extendDomain" />}
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="sinif" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? formatTrNumber(val, 2) : String(val ?? '')
                    }
                    contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                  />
                  <Area
                    type="monotone"
                    dataKey={classChartMetric}
                    name={classChartMetric === 'avgLgs' ? pointMean : 'Toplam Net Ort.'}
                    stroke="#6366F1"
                    strokeWidth={2.5}
                    fill="url(#classAreaGrad)"
                  />
                </AreaChart>
              ) : (
                <PieChart>
                  <Tooltip
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? formatTrNumber(val, 2) : String(val ?? '')
                    }
                    contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Pie
                    data={classRows}
                    dataKey={classChartMetric}
                    nameKey="sinif"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={88}
                    paddingAngle={2}
                  >
                    {classRows.map((entry, idx) => (
                      <Cell key={entry.sinif} fill={VIVID_PALETTE[idx % VIVID_PALETTE.length]} />
                    ))}
                  </Pie>
                </PieChart>
              )}
            </ResponsiveContainer>
          </div></>}
        </section>

        {/* Chart 2: Subject Comparison (Colorful + Selectable Chart Types) */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Ders Bazlı Net Ortalamaları Karşılaştırması
              </h2>
              <p className="text-xs text-slate-500">
                {compareExam
                  ? `${compareExam.name} vs ${activeExam?.name} ve ${hasGeneral ? 'Genel Ortalama' : 'Tüm Denemeler Ortalaması'}`
                  : `Okul ders ortalamaları vs. ${hasGeneral ? 'Genel Ortalama' : 'Tüm Denemeler Ortalaması'}`}
              </p>
            </div>
            <ChartTypeSelector
              value={subjectChartType}
              options={['bar', 'radar', 'line', 'area', 'pie']}
              onChange={setSubjectChartType}
            />
          </div>

          <div className={subjectChartType === 'bar' ? 'h-72 w-full overflow-x-auto' : 'h-68 w-full'}>
            <ResponsiveContainer width="100%" height="100%" minWidth={subjectChartType === 'bar' ? 312 : undefined}>
              {subjectChartType === 'bar' ? (
                <BarChart
                  data={greenData}
                  margin={{ top: 8, right: 6, left: 0, bottom: 4 }}
                  barGap={2}
                  barCategoryGap="9%"
                  maxBarSize={38}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" vertical={false} />
                  <XAxis dataKey="ders" interval={0} tick={{ fontSize: 11, fontWeight: 600, fill: '#334155' }} />
                  <YAxis width={28} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Legend itemSorter={null} wrapperStyle={{ fontSize: '12px' }} />
                  {compareExam && (
                    <Bar dataKey="oncekiOrt" name="Önceki Deneme" fill={SERIES.onceki} radius={[5, 5, 0, 0]}>
                      <LabelList dataKey="oncekiOrt" content={<ClassBarValue />} />
                    </Bar>
                  )}
                  {hasGreen && (
                    <Bar dataKey="yesilOrt" name={greenName} fill={SERIES.genel} radius={[5, 5, 0, 0]}>
                      <LabelList dataKey="yesilOrt" content={<ClassBarValue />} />
                    </Bar>
                  )}
                  <Bar dataKey="sonrakiOrt" name={compareExam ? 'Sonraki Deneme' : 'Okul Ort.'} fill={SERIES.sonraki} radius={[5, 5, 0, 0]}>
                    <LabelList dataKey="sonrakiOrt" content={<ClassBarValue />} />
                  </Bar>
                </BarChart>
              ) : subjectChartType === 'radar' ? (
                <RadarChart data={greenData} cx="50%" cy="50%" outerRadius="72%">
                  <PolarGrid stroke="#CBD5E1" />
                  <PolarAngleAxis dataKey="ders" tick={{ fontSize: 11, fill: '#334155' }} />
                  <PolarRadiusAxis tick={{ fontSize: 10, fill: '#64748B' }} />
                  <Tooltip
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? formatTrNumber(val, 2) : String(val ?? '')
                    }
                    contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  {compareExam && (
                    <Radar
                      name="Önceki Deneme"
                      dataKey="oncekiOrt"
                      stroke={SERIES.onceki}
                      fill={SERIES.onceki}
                      fillOpacity={0.28}
                    />
                  )}
                  {hasGreen && <Radar
                    name={greenName}
                    dataKey="yesilOrt"
                    stroke={SERIES.genel}
                    fill={SERIES.genel}
                    fillOpacity={0.2}
                  />}
                  <Radar
                    name={compareExam ? 'Sonraki Deneme' : 'Okul Ort.'}
                    dataKey="sonrakiOrt"
                    stroke={SERIES.sonraki}
                    fill={SERIES.sonraki}
                    fillOpacity={0.35}
                  />
                </RadarChart>
              ) : subjectChartType === 'line' ? (
                <LineChart data={greenData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="ders" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? formatTrNumber(val, 2) : String(val ?? '')
                    }
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.dersAd ?? ''}
                    contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  {compareExam && (
                    <Line
                      type="monotone"
                      dataKey="oncekiOrt"
                      name="Önceki Deneme"
                      stroke={SERIES.onceki}
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                    />
                  )}
                  {hasGreen && <Line
                    type="monotone"
                    dataKey="yesilOrt"
                    name={greenName}
                    stroke={SERIES.genel}
                    strokeWidth={2.5}
                    strokeDasharray="4 4"
                    dot={{ r: 4 }}
                  />}
                  <Line
                    type="monotone"
                    dataKey="sonrakiOrt"
                    name={compareExam ? 'Sonraki Deneme' : 'Okul Ort.'}
                    stroke={SERIES.sonraki}
                    strokeWidth={3}
                    dot={{ r: 5 }}
                  />
                </LineChart>
              ) : subjectChartType === 'area' ? (
                <AreaChart data={greenData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="ders" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? formatTrNumber(val, 2) : String(val ?? '')
                    }
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.dersAd ?? ''}
                    contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  {compareExam && (
                    <Area
                      type="monotone"
                      dataKey="oncekiOrt"
                      name="Önceki Deneme"
                      stroke={SERIES.onceki}
                      fill={SERIES.onceki}
                      fillOpacity={0.22}
                      strokeWidth={2}
                    />
                  )}
                  {hasGreen && <Area
                    type="monotone"
                    dataKey="yesilOrt"
                    name={greenName}
                    stroke={SERIES.genel}
                    fill={SERIES.genel}
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />}
                  <Area
                    type="monotone"
                    dataKey="sonrakiOrt"
                    name={compareExam ? 'Sonraki Deneme' : 'Okul Ort.'}
                    stroke={SERIES.sonraki}
                    fill={SERIES.sonraki}
                    fillOpacity={0.3}
                    strokeWidth={2.5}
                  />
                </AreaChart>
              ) : (
                <PieChart>
                  <Tooltip
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? `${formatTrNumber(val, 2)} Net` : String(val ?? '')
                    }
                    contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Pie
                    data={subjectChartData.filter((d) => d.sonrakiOrt > 0)}
                    dataKey="sonrakiOrt"
                    nameKey="dersAd"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={88}
                    paddingAngle={3}
                  >
                    {subjectChartData
                      .filter((d) => d.sonrakiOrt > 0)
                      .map((entry) => (
                        <Cell key={entry.ders} fill={entry.color} />
                      ))}
                  </Pie>
                </PieChart>
              )}
            </ResponsiveContainer>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table aria-label="Ders net ortalamaları" className="w-full text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-200">
                  <th scope="col" className="py-1.5 text-left font-semibold text-slate-600">Ders</th>
                  {compareExam && <th scope="col" className="py-1.5 text-right font-bold" style={{ color: SERIES.onceki }}>Önceki</th>}
                  {hasGreen && <th scope="col" className="py-1.5 text-right font-bold" style={{ color: SERIES.genel }}>{greenName}</th>}
                  <th scope="col" className="py-1.5 text-right font-bold" style={{ color: SERIES.sonraki }}>{compareExam ? 'Sonraki' : 'Okul Ort.'}</th>
                </tr>
              </thead>
              <tbody>
                {greenData.map((row) => (
                  <tr key={row.ders} className="border-b border-slate-100">
                    <th scope="row" className="py-1.5 text-left font-medium text-slate-700">{row.dersAd}</th>
                    {compareExam && <td className="py-1.5 text-right">{row.oncekiOrt != null && Number.isFinite(row.oncekiOrt) ? formatTrNumber(row.oncekiOrt, 2) : '—'}</td>}
                    {hasGreen && <td className="py-1.5 text-right">{row.yesilOrt != null ? formatTrNumber(row.yesilOrt, 2) : '—'}</td>}
                    <td className="py-1.5 text-right">{Number.isFinite(row.sonrakiOrt) ? formatTrNumber(row.sonrakiOrt, 2) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!hasGeneral && (
              <p className="mt-1 text-[11px] text-slate-500">{hasGreen
                  ? `Dosyada genel ortalama okunamadı; yeşil değer arşivdeki ${sortedExams.length} denemenin okul ortalamasıdır.`
                  : 'Bu denemenin yüklenen dosyasında genel ortalama okunamadı.'}</p>
            )}
          </div>
        </section>
      </div>

      {/* All archived LGS exams; the selector below only changes the detail readout. */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Denemeler Arası Okul Gelişim Grafiği (Önceki → Sonraki)
            </h2>
            <p className="text-xs text-slate-500">
              Arşivdeki tüm {lowerGrade ? "" : "LGS "}denemeler ({examTrendData.length}) sırasıyla gösteriliyor.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px]">
              {([
                ['overall', 'Toplam Net'],
                ['lgs', point],
                ['subjects', 'Ders Ders (6 Renk)'],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={trendMode === mode}
                  onClick={() => setTrendMode(mode)}
                  className={`deneme-segment rounded-md px-2.5 py-1 font-semibold ${
                    trendMode === mode ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <ChartTypeSelector
              value={trendChartType}
              options={['area', 'line', 'bar']}
              onChange={setTrendChartType}
            />
          </div>
        </div>

        <div className="h-72 w-full overflow-x-auto">
          <ResponsiveContainer width="100%" height="100%" minWidth={trendMinWidth}>
            <TrendChart
              data={examTrendData}
              margin={{
                top: showTrendPointValues ? 26 : 8,
                right: pairedTrendLabels ? 46 : showTrendPointValues ? 25 : 16,
                left: pairedTrendLabels ? 12 : 0,
                bottom: 4,
              }}
              {...(trendChartType === 'bar' ? { barGap: 2, barCategoryGap: '9%' } : {})}
            >
              {trendChartType === 'area' && (
                <defs>
                  {trendSeries.map(({ key, color }) => (
                    <linearGradient key={key} id={`progress-fill-${trendGradientId}-${key}`} x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor={color} stopOpacity={0.30} />
                      <stop offset="100%" stopColor={color} stopOpacity={0.04} />
                    </linearGradient>
                  ))}
                </defs>
              )}
              <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" vertical={trendChartType !== 'bar'} />
              <XAxis dataKey="name" interval={0}
                padding={showTrendPointValues ? { left: 4, right: 4 } : undefined} tick={{ fontSize: 11, fontWeight: 600, fill: '#334155' }} />
              <YAxis width={36} tick={{ fontSize: 11, fill: '#475569' }} />
              <Legend itemSorter={null} wrapperStyle={{ fontSize: '11px' }} />
              {trendSeries.map(({ key, label, color }, index) =>
                trendChartType === 'bar' ? (
                  <Bar key={key} dataKey={key} name={label} fill={color} maxBarSize={40} radius={[4, 4, 0, 0]}>
                    <LabelList dataKey={key} content={<ClassBarValue />} />
                  </Bar>
                ) : trendChartType === 'line' ? (
                  <Line key={key} type="monotone" dataKey={key} name={label} stroke={color} strokeWidth={2.5} dot={{ r: 4, fill: color, stroke: '#FFFFFF', strokeWidth: 1.25 }}>
                    {showTrendPointValues && (
                      <LabelList
                        dataKey={key}
                        content={<TrendPointValue color={color} align={pairedTrendLabels ? (index === 0 ? 'left' : 'right') : 'center'} />}
                      />
                    )}
                  </Line>
                ) : (
                  <Area key={key} type="monotone" dataKey={key} name={label} stroke={color} fill={`url(#progress-fill-${trendGradientId}-${key})`} fillOpacity={1} strokeWidth={2.5} dot={{ r: 4, fill: color, stroke: '#FFFFFF', strokeWidth: 1.25 }}>
                    {showTrendPointValues && (
                      <LabelList
                        dataKey={key}
                        content={<TrendPointValue color={color} align={pairedTrendLabels ? (index === 0 ? 'left' : 'right') : 'center'} />}
                      />
                    )}
                  </Area>
                )
              )}
            </TrendChart>
          </ResponsiveContainer>
        </div>

        {trendExam && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
              Deneme değerleri
              <select
                value={trendExam.id}
                onChange={(e) => setTrendExamId(e.target.value)}
                className="min-w-0 max-w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
              >
                {examTrendData.map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.name} · {ex.fullName}</option>
                ))}
              </select>
            </label>
            <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {trendSeries.map(({ key, label, color }) => (
                <div key={key} className="flex items-baseline gap-1.5">
                  <dt className="text-slate-600">{label}</dt>
                  <dd className="font-bold tabular-nums" style={{ color }}>{formatTrNumber(trendExam[key] ?? undefined, 2)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </section>

      {/* Detailed Class & Student Comparison Table (User-requested student names!) */}
      <details className="group/class-table rounded-xl border border-slate-200 bg-white">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-5 py-4 text-left focus-visible:outline-2 focus-visible:outline-blue-600 [&::-webkit-details-marker]:hidden">
          <span className="text-base font-bold text-slate-900">
            Şube Karşılaştırma Tablosu (Ders Netleri ve Öğrenci İsimleri)
          </span>
          <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500 group-open/class-table:rotate-180" />
        </summary>
        <div className="hidden flex-col gap-3 border-y group-open/class-table:flex border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">
            Öğrenci netlerini görmek için şubeye, öğrenci kartını görmek için ismine dokunun.
          </p>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {examPicker('Şube tablosu için deneme')}
            {subjectPicker('Şube tablosu için ders')}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Öğrenci veya şube ara..."
                className="w-48 rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={toggleAllClasses}
              className={`deneme-button inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                showStudentRows
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {showStudentRows ? 'Öğrencileri Gizle' : 'Öğrenci İsimlerini Göster'}
            </button>

            <button
              type="button"
              onClick={() => exportSchoolArchiveToExcel(state, activeExam?.id, compareExam?.id)}
              className="deneme-button inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel (.xlsx)
            </button>
          </div>
        </div>

        <div className="hidden overflow-x-auto group-open/class-table:block">
          <table className={`w-full border-collapse text-left text-xs ${selectedClassSubject ? '' : 'min-w-[880px]'}`}>
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-4 py-3">
                  Şube / Öğrenci Adı
                </th>
                <th className="px-3 py-3 text-right">Kişi / No</th>
                {tableSubjects.map((s) => (
                  <th key={s.key} className="px-2.5 py-3 text-right">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: s.color }}
                      />
                      {s.shortLabel} Net
                    </span>
                  </th>
                ))}
                {!selectedClassSubject && <><th className="bg-blue-50/60 px-3 py-3 text-right text-blue-900">Toplam Net</th>
                <th className="px-4 py-3 text-right">{point}</th></>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
              {filteredClassRows.map((row, classIdx) => {
                const isExpanded = showStudentRows && !collapsedClasses[row.sinif];
                const classColor = VIVID_PALETTE[classIdx % VIVID_PALETTE.length];
                return (
                  <React.Fragment key={row.sinif}>
                    {/* Class Summary Header Row */}
                    <tr
                      onClick={() => {
                        if (!showStudentRows) {
                          setShowStudentRows(true);
                          setCollapsedClasses((prev) => {
                            const next: Record<string, boolean> = {};
                            for (const r of classRows) next[r.sinif] = r.sinif !== row.sinif;
                            return next;
                          });
                        } else {
                          toggleClassExpand(row.sinif);
                        }
                      }}
                      className="cursor-pointer bg-slate-50/90 font-semibold transition-colors hover:bg-slate-100/80"
                    >
                      <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50/95 px-4 py-2.5 font-sans">
                        <div className="flex items-center gap-2">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                          ) : (
                            <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                          )}
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: classColor }}
                          />
                          <span className="font-bold text-slate-900">{row.sinif}</span>
                          <span className="text-[11px] font-medium text-slate-500">
                            (Şube Ortalaması)
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600">
                        {row.studentCount} öğr.
                      </td>
                      {tableSubjects.map((s) => {
                        const diff = selectedClassSubject ? undefined : row.subjectNetDeltas[s.key];
                        return (
                          <td key={s.key} className="px-2.5 py-2.5 text-right text-slate-800">
                            <div>{formatTrNumber(selectedClassSubject ? classSubjectNets.get(row.sinif) ?? Number.NaN : row.subjectNets[s.key], 2)}</div>
                            {diff !== undefined && (
                              <div
                                className={`text-[10px] ${
                                  diff >= 0 ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {formatTrDelta(diff, 2)}
                              </div>
                            )}
                          </td>
                        );
                      })}
                      {!selectedClassSubject && <><td className="bg-blue-50/40 px-3 py-2.5 text-right font-bold text-blue-800">
                        <div>{formatTrNumber(row.avgToplamNet, 2)}</div>
                        {row.avgNetDelta !== undefined && (
                          <div
                            className={`text-[10px] ${
                              row.avgNetDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {formatTrDelta(row.avgNetDelta, 2)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-slate-900">
                        <div>{formatTrNumber(row.avgLgs, 2)}</div>
                        {row.avgLgsDelta !== undefined && (
                          <div
                            className={`text-[10px] ${
                              row.avgLgsDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {formatTrDelta(row.avgLgsDelta, 1)} p
                          </div>
                        )}
                      </td></>}
                    </tr>

                    {/* Per-Student Rows Inside Each Class */}
                    {isExpanded &&
                      row.students.map((st) => (
                        <tr
                          key={st.studentId}
                          onClick={() => onSelectStudent(st.studentId)}
                          className="cursor-pointer bg-white transition-colors hover:bg-blue-50/50"
                        >
                          <td className="sticky left-0 z-10 border-r border-slate-200 bg-white py-2 pl-10 pr-4 font-sans">
                            <span className="font-medium text-slate-900 hover:text-blue-700">
                              {st.name}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right text-[11px] text-slate-400">
                            #{st.numara}
                          </td>
                          {tableSubjects.map((s) => {
                            const net = st.subjectNets[s.key];
                            const diff = selectedClassSubject ? undefined : st.subjectNetDeltas[s.key];
                            return (
                              <td
                                key={s.key}
                                className={`px-2.5 py-2 text-right ${
                                  net < 0 ? 'font-semibold text-red-700' : 'text-slate-700'
                                }`}
                              >
                                <span>{formatTrNumber(net, 2)}</span>
                                {diff !== undefined && (
                                  <span
                                    className={`ml-1 text-[10px] ${
                                      diff >= 0 ? 'text-emerald-700' : 'text-red-700'
                                    }`}
                                  >
                                    ({formatTrDelta(diff, 1)})
                                  </span>
                                )}
                              </td>
                            );
                          })}
                          {!selectedClassSubject && <><td className="bg-blue-50/20 px-3 py-2 text-right font-semibold text-blue-700">
                            <span>{formatTrNumber(st.toplamNet, 2)}</span>
                            {st.toplamNetDelta !== undefined && (
                              <span
                                className={`ml-1 text-[10px] ${
                                  st.toplamNetDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                ({formatTrDelta(st.toplamNetDelta, 2)})
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-right font-semibold text-slate-900">
                            {formatTrNumber(st.lgsPuan, 2)}
                          </td></>}
                        </tr>
                      ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>

      {/* Top Performers & Risers */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-bold text-slate-900">Okul Liderlik Tablosu (İlk 8)</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {topPerformers.map(({ student, summary }, idx) => (
              <button
                key={student.id}
                type="button"
                onClick={() => onSelectStudent(student.id)}
                className="flex w-full items-center justify-between gap-3 px-5 py-2.5 !text-left transition-colors hover:bg-slate-50"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="w-5 font-mono text-xs font-bold tabular-nums"
                    style={{ color: VIVID_PALETTE[idx % VIVID_PALETTE.length] }}
                  >
                    {idx + 1}.
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900">
                      {student.name}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {student.sinif} · No: {student.numara}
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-sm font-bold text-slate-900">
                    {formatTrNumber(summary.latest.lgsPuan, 2)}
                  </div>
                  <div className="text-xs text-blue-700">
                    {formatTrNumber(summary.latest.toplam.net, 2)} Net
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-bold text-slate-900">
              En Çok Gelişim Gösterenler
              {compareExam && activeExam ? ` (${compareExam.name} → ${activeExam.name})` : ''}
            </h2>
          </div>
          {topRisers.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500">
              Öğrenci gelişim sıralaması en az 2 deneme yüklendiğinde otomatik hesaplanır.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {topRisers.map(({ student, deltaNet, curNet }) => (
                <button
                  key={student.id}
                  type="button"
                  onClick={() => onSelectStudent(student.id)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-2.5 !text-left transition-colors hover:bg-slate-50"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{student.name}</div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {student.sinif} · Güncel: {formatTrNumber(curNet, 2)} Net
                    </div>
                  </div>
                  <div className="flex items-center gap-1 font-mono text-sm font-bold tabular-nums">
                    {deltaNet >= 0 ? (
                      <ArrowUpRight className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <ArrowDownRight className="h-4 w-4 text-red-600" />
                    )}
                    <span className={deltaNet >= 0 ? 'text-emerald-700' : 'text-red-700'}>
                      {formatTrDelta(deltaNet, 2)} Net
                    </span>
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
