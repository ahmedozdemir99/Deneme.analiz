import { useViewPreference } from '../hooks/useViewPreference';
import { printRankingTable } from '../utils/printRankingTable';
import { examPresentation } from '../utils/examPresentation';
import type { LowerGrade } from '../types/exam';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Trophy,
  Search,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileUp,
  Table2,
  LayoutList,
  ArrowUpRight,
  ArrowDownRight,
  ExternalLink,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  BarChart2,
  BookOpen,
  Printer,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Rectangle,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import type { BarShapeProps } from 'recharts';
import {
  ExamArchiveState,
  ExamMeta,
  SubjectKey,
  StudentExamRecord,
  StudentProfile,
} from '../types/exam';
import { formatLgsScore, formatTrDelta, formatTrNumber, getAttendedExams, participationLabel } from '../utils/analytics';
import { previousRankingExam } from '../utils/rankingScope';
import { exportLeaderboardToExcel } from '../utils/excelHandler';
import { VIVID_PALETTE } from './ChartTypeSelector';

function RankingScoreBar({ x, y, width, height, value, fill, background, payload }: BarShapeProps) {
  const score = formatTrNumber(Array.isArray(value) ? value[1] : value, 2);
  const labelWidth = score.length * 6.7;
  const [whole, fraction] = score.split(',');
  const columnWidth = 48;
  const left = background?.x ?? 0;
  const right = left + (background?.width ?? columnWidth);
  // Every bar shares the same zero coordinate. Reserve a single right-aligned label column
  // near it, even for zero or very short values whose bars cannot contain the label.
  const labelX = right - x >= columnWidth ? x + columnWidth - 4
    : Math.min(right - 4, Math.max(left + columnWidth - 4, x - 4));
  const start = Math.min(x, x + width);
  const end = Math.max(x, x + width);
  const inside = labelX - labelWidth >= start + 3 && labelX <= end - 4;
  return (
    <g role="img" aria-label={`${payload.fullName} (${payload.sinif}): ${score}`}>
      {width !== 0 && (
        <Rectangle x={x} y={y} width={width} height={height} fill={fill}
          radius={width < 0 ? [6, 0, 0, 6] : [0, 6, 6, 0]} />
      )}
      <text className="ranking-bar-value" x={labelX} y={y + height / 2} fontFamily="monospace"
        dominantBaseline="central" fontSize={11} fontWeight={700} pointerEvents="none"
        fill={inside ? '#ffffff' : '#0f172a'} stroke={inside ? '#0f172a' : '#ffffff'}
        strokeWidth={inside ? 1.75 : 2.5} strokeLinejoin="round" paintOrder="stroke">
        {fraction === undefined ? <tspan textAnchor="end">{score}</tspan> : <>
          <tspan x={labelX - 20} textAnchor="end">{whole}</tspan>
          <tspan className="ranking-score-decimals" x={labelX - 20} textAnchor="start">{',' + fraction}</tspan>
        </>}
      </text>
    </g>
  );
}

interface LeaderboardViewProps {
  lowerGrade?: LowerGrade;
  state: ExamArchiveState;
  archive?: ExamArchiveState;
  embedded?: boolean;
  selectedExam?: ExamMeta;
  filters?: {
    query: string;
    setQuery: (query: string) => void;
    classroom: string;
    setClassroom: (classroom: string) => void;
  };
  onSelectStudent: (studentId: string) => void;
  onOpenUpload: () => void;
}

function RankingTableViewport({ children, embedded }: { children: React.ReactNode; embedded?: boolean }) {
  const pane = useRef<HTMLDivElement>(null);
  const id = useId();
  const [maximum, setMaximum] = useState(0);
  const [position, setPosition] = useState(0);

  useEffect(() => {
    const element = pane.current;
    const table = element?.firstElementChild;
    if (!element || !table) return;
    const measure = () => {
      setMaximum(Math.max(0, element.scrollWidth - element.clientWidth));
      setPosition(Math.round(element.scrollLeft));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(table);
    return () => observer.disconnect();
  }, []);

  const move = (delta: number) => pane.current?.scrollBy({ left: delta });
  const arrowStyle = 'grid size-8 shrink-0 place-items-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-blue-50 disabled:opacity-40';

  return (
    <div className={`min-w-0 rounded-xl border border-slate-200 bg-white ${embedded ? 'order-4' : ''}`}>
      {maximum > 1 && (
        <div className="no-print hidden items-center gap-3 rounded-t-xl border-b border-slate-200 bg-slate-50 px-3 py-1.5 md:flex">
          <span className="shrink-0 text-xs font-semibold text-slate-600">Tabloyu yatay kaydır</span>
          <button type="button" className={arrowStyle} disabled={position <= 0}
            aria-label="Tabloyu sola kaydır" aria-controls={id} onClick={() => move(-300)}>
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <input type="range" aria-label="Tablonun yatay konumu" aria-controls={id}
            className="min-w-0 flex-1 accent-blue-700" min={0} max={maximum}
            value={Math.min(position, maximum)} onChange={event => {
              if (pane.current) pane.current.scrollLeft = event.currentTarget.valueAsNumber;
            }} />
          <button type="button" className={arrowStyle} disabled={position >= maximum - 1}
            aria-label="Tabloyu sağa kaydır" aria-controls={id} onClick={() => move(300)}>
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
      <div ref={pane} id={id} role="region" aria-label="Deneme sonuçları tablosu"
        tabIndex={maximum > 1 ? 0 : undefined} onScroll={event => setPosition(Math.round(event.currentTarget.scrollLeft))}
        className="min-w-0 overflow-x-auto rounded-b-xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700">
        {children}
      </div>
    </div>
  );
}

type GeneralRankMetric =
  | 'avg_lgs'
  | 'avg_net'
  | 'latest_lgs'
  | 'latest_net'
  | 'best_lgs'
  | 'delta_net';

type MatrixViewMode = 'summary' | 'full_matrix';
const RECENT_EXAM_COUNT = 5;
type SortDirection = 'desc' | 'asc';

export interface LeaderboardStudentRow {
  student: StudentProfile;
  schoolRank: number;
  examMap: Map<string, StudentExamRecord>;
  attendedCount: number;
  avgLgs: number;
  avgToplamNet: number;
  avgSubjectNets: Record<SubjectKey, number>;
  subjectDeltaPrev: Partial<Record<SubjectKey, number>>;
  bestLgs: number;
  latestExam: StudentExamRecord;
  lgsDeltaPrev?: number;
  netDeltaPrev?: number;
}

const GENERAL_METRICS: Array<{ id: GeneralRankMetric; label: string; shortLabel: string }> = [
  { id: 'avg_lgs', label: 'Ortalama LGS Puanı', shortLabel: 'Ort. Puan' },
  { id: 'avg_net', label: 'Ortalama Toplam Net', shortLabel: 'Ort. Net' },
  { id: 'latest_lgs', label: 'Son Deneme Puanı', shortLabel: 'Son Puan' },
  { id: 'latest_net', label: 'Son Deneme Net', shortLabel: 'Son Net' },
  { id: 'best_lgs', label: 'En Yüksek Puan (Rekor)', shortLabel: 'Rekor Puan' },
  { id: 'delta_net', label: 'Gelişim (Δ Net)', shortLabel: 'Gelişim Δ' },
];

const SINGLE_EXAM_METRICS: typeof GENERAL_METRICS = [
  { id: 'avg_lgs', label: 'Deneme Puanı', shortLabel: 'Puan' },
  { id: 'avg_net', label: 'Toplam Net', shortLabel: 'Toplam Net' },
  { id: 'delta_net', label: 'Önceki Denemeye Göre Gelişim (Δ Net)', shortLabel: 'Gelişim Δ' },
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function getRankBadgeStyle(rank: number): string {
  if (rank === 1) return 'bg-amber-100 text-amber-900 border-amber-300';
  if (rank === 2) return 'bg-slate-200 text-slate-800 border-slate-300';
  if (rank === 3) return 'bg-orange-100 text-orange-900 border-orange-300';
  return 'bg-slate-50 text-slate-600 border-slate-200';
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  state,
  archive = state,
  embedded = false,
  selectedExam: providedExam,
  filters,
  onSelectStudent,
  onOpenUpload,
  lowerGrade,
}) => {
  const { subjects: SUBJECT_LIST, subjectMap: SUBJECT_MAP, point, pointShort } = examPresentation(lowerGrade);
  const rawResults = useMemo(() => new Map(archive.students.map(student => [student.id, new Map(student.exams.map(record => [record.examId, record]))])), [archive.students]);
  const [localQuery, setLocalQuery] = useState('');
  const [localClass, setLocalClass] = useState('ALL');
  const searchQuery = filters?.query ?? localQuery;
  const setSearchQuery = filters?.setQuery ?? setLocalQuery;
  const selectedClass = filters?.classroom ?? localClass;
  const setSelectedClass = filters?.setClassroom ?? setLocalClass;
  const [selectedSubject, setSelectedSubject] = useState<SubjectKey | 'ALL'>('ALL');
  const [generalMetric, setGeneralMetric] = useState<GeneralRankMetric>(lowerGrade ? 'avg_net' : 'avg_lgs');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [viewMode, setViewMode] = useState<MatrixViewMode>('summary');
  const [examColumns, setExamColumns] = useState('recent');
  const printTable = useRef<HTMLTableElement>(null);
  const [printBlocked, setPrintBlocked] = useState(false);
  const [chartView, setChartView] = useViewPreference(`ranking-chart-${lowerGrade ?? 8}-${embedded ? 'embedded' : 'main'}`, ['hidden', 'shown'], 'hidden');
  const showChart = chartView === 'shown';
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const availableExams = useMemo(
    () => [...state.exams].sort((a, b) => a.examOrder - b.examOrder),
    [state.exams],
  );
  const examOrdinals = new Map(availableExams.map((exam, index) => [exam.id, index + 1]));
  const singleChoice = examColumns.startsWith('exam:')
    ? availableExams.find(exam => exam.id === examColumns.slice(5))
    : undefined;
  const selectedExam = providedExam ?? singleChoice;
  const sortedExams = useMemo(
    () => selectedExam ? [selectedExam] : availableExams,
    [availableExams, selectedExam],
  );
  const columnChoice = examColumns === 'all' ? 'all' : singleChoice ? examColumns : 'recent';
  const visibleExams = selectedExam || columnChoice === 'all' ? sortedExams : sortedExams.slice(-RECENT_EXAM_COUNT);
  const comparisonExams = selectedExam ? [] : visibleExams;
  const tableViewKey = `${viewMode}:${selectedExam?.id ?? columnChoice}`;

  const metrics = selectedExam ? SINGLE_EXAM_METRICS : GENERAL_METRICS;
  const metric = selectedExam && !metrics.some(m => m.id === generalMetric)
    ? (generalMetric === 'latest_net' ? 'avg_net' : 'avg_lgs') : generalMetric;
  const averagePrefix = selectedExam ? '' : 'Ort. ';

  // Active metric metadata for titles, KPIs, and chart
  const activeCriterionLabel = useMemo(() => {
    if (selectedSubject !== 'ALL') {
      return `${SUBJECT_MAP[selectedSubject].label} ${selectedExam ? 'Neti' : 'Ortalama Neti'}`;
    }
    return selectedExam && metric === 'avg_lgs' ? point : (metrics.find(m => m.id === metric)?.label ?? 'Ortalama LGS Puanı').replace('LGS Puanı', point);
  }, [selectedSubject, metric, metrics, SUBJECT_MAP, point, selectedExam]);

  const getPrimarySortValue = (row: Omit<LeaderboardStudentRow, 'schoolRank'>): number => {
    if (selectedSubject !== 'ALL') {
      return row.avgSubjectNets[selectedSubject];
    }
    switch (metric) {
      case 'avg_net':
        return row.avgToplamNet;
      case 'latest_lgs':
        return row.latestExam.lgsPuan > 0 ? row.latestExam.lgsPuan : Number.NEGATIVE_INFINITY;
      case 'latest_net':
        return row.latestExam.toplam.net;
      case 'best_lgs':
        return Number.isFinite(row.bestLgs) ? row.bestLgs : Number.NEGATIVE_INFINITY;
      case 'delta_net':
        return row.netDeltaPrev ?? Number.NaN;
      case 'avg_lgs':
      default:
        return Number.isFinite(row.avgLgs) ? row.avgLgs : Number.NEGATIVE_INFINITY;
    }
  };

  // Build dynamic student rows with per-exam records and attended-only averages
  // (e.g. attended 3 of 3 exams -> divided by 3; attended 2 of 3 exams -> divided by 2)
  const allRows: LeaderboardStudentRow[] = useMemo(() => {
    const validExamIds = new Set(sortedExams.map((e) => e.id));
    const raw: Omit<LeaderboardStudentRow, 'schoolRank'>[] = [];

    for (const student of state.students) {
      const attendedExams = getAttendedExams(student, validExamIds);
      if (attendedExams.length === 0) continue;

      const examMap = new Map<string, StudentExamRecord>();
      for (const ex of attendedExams) {
        examMap.set(ex.examId, ex);
      }

      // Strictly divide by the exact number of exams this student attended
      const attendedCount = attendedExams.length;
      const scoredExams = attendedExams.filter((exam) => Number.isFinite(exam.lgsPuan) && exam.lgsPuan > 0);
      const avgLgs = scoredExams.length
        ? scoredExams.reduce((sum, exam) => sum + exam.lgsPuan, 0) / scoredExams.length
        : Number.NaN;
      const avgToplamNet = attendedExams.reduce((sum, exam) => sum + exam.toplam.net, 0) / attendedCount;

      const avgSubjectNets = {} as Record<SubjectKey, number>;
      const subjectDeltaPrev: Partial<Record<SubjectKey, number>> = {};
      const latestExam = attendedExams[attendedCount - 1];
      const prevExam = selectedExam
        ? previousRankingExam(student, selectedExam, state.exams)
        : attendedCount >= 2 ? attendedExams[attendedCount - 2] : undefined;

      for (const s of SUBJECT_LIST) {
        const reported = lowerGrade || embedded || selectedExam ? attendedExams.filter(exam => exam.subjects[s.key].reported !== false) : attendedExams;
        avgSubjectNets[s.key] = reported.length
          ? reported.reduce((sum, exam) => sum + exam.subjects[s.key].net, 0) / reported.length : Number.NaN;
        if (prevExam && latestExam.subjects[s.key].reported !== false && prevExam.subjects[s.key].reported !== false) {
          subjectDeltaPrev[s.key] = round2(
            latestExam.subjects[s.key].net - prevExam.subjects[s.key].net
          );
        }
      }

      const bestLgs = scoredExams.length ? Math.max(...scoredExams.map((ex) => ex.lgsPuan)) : Number.NaN;

      raw.push({
        student,
        examMap,
        attendedCount,
        avgLgs,
        avgToplamNet,
        avgSubjectNets,
        subjectDeltaPrev,
        bestLgs,
        latestExam,
        lgsDeltaPrev: prevExam && latestExam.lgsPuan > 0 && prevExam.lgsPuan > 0
          ? round2(latestExam.lgsPuan - prevExam.lgsPuan) : undefined,
        netDeltaPrev: prevExam ? round2(latestExam.toplam.net - prevExam.toplam.net) : undefined,
      });
    }

    if (embedded && selectedSubject !== 'ALL') {
      // A missing subject is not a zero.
      for (let i = raw.length - 1; i >= 0; i--) {
        if (!Number.isFinite(raw[i].avgSubjectNets[selectedSubject])) raw.splice(i, 1);
      }
    }

    const dir = sortDirection === 'desc' ? 1 : -1;

    raw.sort((a, b) => {
      const aVal = getPrimarySortValue(a);
      const bVal = getPrimarySortValue(b);
      // Missing LGS scores must never outrank students with measured scores.
      const aMissing = !Number.isFinite(aVal);
      const bMissing = !Number.isFinite(bVal);
      if (aMissing !== bMissing) return aMissing ? 1 : -1;
      if (aMissing && bMissing) return b.avgToplamNet - a.avgToplamNet;
      if (aVal !== bVal) {
        return (bVal - aVal) * dir;
      }
      // Tie-breakers: avgToplamNet then avgLgs
      if (a.avgToplamNet !== b.avgToplamNet) {
        return (b.avgToplamNet - a.avgToplamNet) * dir;
      }
      return (b.avgLgs - a.avgLgs) * dir;
    });

    return raw.map((item, idx) => ({
      ...item,
      schoolRank: idx + 1,
    }));
  }, [state.students, state.exams, sortedExams, selectedExam, selectedSubject, metric, sortDirection, lowerGrade, embedded]);

  const classes = useMemo(() => {
    const eligible = embedded
      ? state.students.filter(student => !selectedExam || student.exams.some(e => e.examId === selectedExam.id))
      : state.students;
    return [...new Set(eligible.map(student => student.sinif))].sort((a, b) => a.localeCompare(b, 'tr'));
  }, [embedded, selectedExam, state.students]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return allRows.filter((row) => {
      if (selectedClass !== 'ALL' && row.student.sinif !== selectedClass) return false;
      if (!q) return true;
      return (
        row.student.name.toLocaleLowerCase('tr').includes(q) ||
        row.student.numara.includes(q) ||
        row.student.sinif.toLocaleLowerCase('tr').includes(q)
      );
    });
  }, [allRows, searchQuery, selectedClass]);

  // Footer aggregate averages for the currently visible (filtered) students
  const footerAverages = useMemo(() => {
    if (filteredRows.length === 0) return null;
    const count = filteredRows.length;
    const scoredRows = filteredRows.filter((r) => Number.isFinite(r.avgLgs));
    const avgLgs = scoredRows.length
      ? round2(scoredRows.reduce((acc, r) => acc + r.avgLgs, 0) / scoredRows.length)
      : Number.NaN;
    const avgToplamNet = round2(
      filteredRows.reduce((acc, r) => acc + r.avgToplamNet, 0) / count
    );

    const avgSubjectNets = {} as Record<SubjectKey, number>;
    for (const s of SUBJECT_LIST) {
      const reported = filteredRows.filter(row => Number.isFinite(row.avgSubjectNets[s.key]));
      avgSubjectNets[s.key] = reported.length ? round2(reported.reduce((acc, row) => acc + row.avgSubjectNets[s.key], 0) / reported.length) : Number.NaN;
    }

    const perExam = new Map<
      string,
      {
        count: number;
        avgNet: number;
        avgLgs: number;
        subjectNets: Record<SubjectKey, number>;
      }
    >();

    for (const ex of sortedExams) {
      const participants = filteredRows
        .map((r) => r.examMap.get(ex.id))
        .filter((rec): rec is StudentExamRecord => Boolean(rec));

      if (participants.length > 0) {
        const subjectNets = {} as Record<SubjectKey, number>;
        for (const s of SUBJECT_LIST) {
          const reported = lowerGrade ? participants.filter(record => record.subjects[s.key].reported !== false) : participants;
          subjectNets[s.key] = reported.length ? round2(reported.reduce((acc, rec) => acc + rec.subjects[s.key].net, 0) / reported.length) : Number.NaN;
        }
        perExam.set(ex.id, {
          count: participants.length,
          avgNet: round2(
            participants.reduce((acc, rec) => acc + rec.toplam.net, 0) / participants.length
          ),
          avgLgs: (() => {
            const scored = participants.filter((rec) => Number.isFinite(rec.lgsPuan) && rec.lgsPuan > 0);
            return scored.length
              ? round2(scored.reduce((acc, rec) => acc + rec.lgsPuan, 0) / scored.length)
              : Number.NaN;
          })(),
          subjectNets,
        });
      }
    }

    return { avgLgs, avgToplamNet, avgSubjectNets, perExam };
  }, [filteredRows, sortedExams]);

  // Top-15 chart dataset reflecting the active subject or general metric
  const chartData = useMemo(() => {
    return filteredRows.filter(row => Number.isFinite(getPrimarySortValue(row))).slice(0, 15).map((row, idx) => {
      const val = getPrimarySortValue(row);
      const shortName =
        row.student.name.length > 18 ? `${row.student.name.slice(0, 17)}…` : row.student.name;
      return {
        rank: idx + 1,
        name: `${idx + 1}. ${shortName}`,
        fullName: row.student.name,
        sinif: row.student.sinif,
        value: val,
      };
    });
  }, [filteredRows, selectedSubject, metric]);

  const toggleExpand = (studentId: string) => {
    setExpandedIds((prev) => ({ ...prev, [studentId]: !prev[studentId] }));
  };

  const handleHeaderSortSubject = (subjectKey: SubjectKey) => {
    if (selectedSubject === subjectKey) {
      setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSelectedSubject(subjectKey);
      setSortDirection('desc');
    }
  };

  const handleHeaderSortGeneral = (nextMetric: GeneralRankMetric) => {
    if (selectedSubject === 'ALL' && metric === nextMetric) {
      setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSelectedSubject('ALL');
      setGeneralMetric(nextMetric);
      setSortDirection('desc');
    }
  };

  if (availableExams.length === 0 || (providedExam && state.students.length === 0)) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-8 py-16 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-blue-700">
          <Trophy className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Sıralama için deneme verisi bekleniyor</h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
          Deneme PDF veya Excel dosyalarınızı yüklediğinizde tüm öğrenciler yüksek net ve puandan aza doğru otomatik sıralanır ve 1., 2., 3. deneme ortalamaları hesaplanır.
        </p>
        <button
          type="button"
          onClick={onOpenUpload}
          className="deneme-button mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800"
        >
          <FileUp className="h-4 w-4" />
          Deneme PDF / Excel Yükle
        </button>
      </div>
    );
  }

  const topStudent = filteredRows[0];
  const activeSubjectMeta = selectedSubject !== 'ALL' ? SUBJECT_MAP[selectedSubject] : null;

  const handlePrint = () => {
    if (!printTable.current) return;
    const summary = viewMode === 'summary';
    const school = state.exams.find(exam => exam.schoolName)?.schoolName;
    const detail = [
      school,
      `${lowerGrade ?? 8}. sınıf`,
      selectedClass === 'ALL' ? 'Tüm şubeler' : selectedClass,
      `${filteredRows.length} öğrenci`,
      `Sıralama: ${activeCriterionLabel} (${sortDirection === 'desc' ? 'çoktan aza' : 'azdan çoğa'})`,
    ].filter(Boolean).join(' · ');
    setPrintBlocked(!printRankingTable(printTable.current, {
      title: selectedExam ? `${selectedExam.name} · Deneme Sonuçları` : 'Deneme Sonuçları · Toplu Liste',
      detail,
      summary,
      subjectCount: SUBJECT_LIST.length,
      fixedColumns: SUBJECT_LIST.length + 4 + (summary && activeSubjectMeta ? 1 : 0),
      examCount: comparisonExams.length,
    }));
  };

  return (
    <section aria-label={embedded ? 'Toplu liste sıralaması' : undefined}
      className={embedded ? 'flex min-w-0 flex-col gap-4' : 'space-y-4'}>
      {/* Page Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            {selectedExam ? selectedExam.name + ' · Deneme Sıralaması' : embedded ? 'Toplu Liste · Deneme Ortalamaları' : 'Çok İşlevli Başarı Sıralaması ve Deneme Ortalamaları'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {selectedExam
              ? 'Liste yalnızca seçili denemenin sonuçlarını gösterir. Gelişim, öğrencinin bir önceki tamamladığı denemeye göre hesaplanır.'
              : 'Ortalamalar öğrencinin yalnızca girdiği denemelerden hesaplanır. Yeni deneme eklendiğinde otomatik güncellenir.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 lg:flex lg:shrink-0 lg:flex-wrap lg:items-center">
          <button
            type="button"
            onClick={() => setChartView(showChart ? 'hidden' : 'shown')}
            className={`deneme-button inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-center text-xs sm:px-3 font-semibold transition-colors ${
              showChart
                ? 'border-blue-700 bg-blue-700 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5" />
            İlk 15 Grafiği
          </button>

          <button
            type="button"
            onClick={() => exportLeaderboardToExcel(sortedExams, filteredRows, lowerGrade, selectedExam)}
            className="deneme-button inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1.5 text-center text-xs sm:px-3 font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel İndir (.xlsx)
          </button>
          <button type="button" disabled={!filteredRows.length} onClick={handlePrint}
            className="deneme-button col-span-2 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-blue-800 bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
            <Printer className="size-3.5" aria-hidden="true" /> Yazdır / PDF
          </button>
        </div>
      </div>
      {printBlocked && <p role="alert" className="text-sm text-red-700">Yazdırma penceresi engellendi. Bu site için açılır pencerelere izin verip yeniden dene.</p>}

      {!providedExam && (
        <div className="no-print flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
          <label className="flex w-full min-w-0 flex-wrap items-center gap-2 text-xs font-semibold text-slate-700 sm:w-auto">
            <span className="shrink-0">Deneme seçimi</span>
            <select aria-label="Deneme seçimi" value={columnChoice} onChange={event => {
              const next = event.currentTarget.value;
              setExamColumns(next);
              if (next.startsWith('exam:') || selectedExam) {
                setSelectedSubject('ALL');
                setGeneralMetric(lowerGrade ? 'avg_net' : 'avg_lgs');
                setSortDirection('desc');
                setExpandedIds({});
              }
            }} className="min-h-10 w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 sm:w-64">
              <option value="recent">Genel ortalama · Son 5 deneme sütunu</option>
              <option value="all">Genel ortalama · Tüm deneme sütunları ({availableExams.length})</option>
              <optgroup label="Tek denemeye göre sırala">
                {availableExams.slice().reverse().map(exam => (
                  <option key={exam.id} value={`exam:${exam.id}`}>{examOrdinals.get(exam.id)}. Deneme · {exam.name}</option>
                ))}
              </optgroup>
            </select>
          </label>
          <p className="text-xs text-slate-600" role="status">
            {selectedExam
              ? `${selectedExam.name}: Sıralama yalnızca bu denemenin sonuçlarına göre yapılır.`
              : `${visibleExams.length} / ${availableExams.length} deneme sütunu açık. Ortalamalar, öğrencinin katıldığı tüm denemelerden hesaplanır.`}
          </p>
        </div>
      )}

      {/* 3 Compact Top KPI Cards — adapt dynamically to active subject or general metric */}
      <div className={`grid grid-cols-1 gap-3 sm:grid-cols-3 ${embedded ? "order-2" : ""}`}>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <span>
              {sortDirection === 'desc' ? '1. Sıra' : 'Son Sıra'} ·{' '}
              {activeSubjectMeta ? activeSubjectMeta.label : selectedClass === 'ALL' ? 'Okul' : selectedClass}
            </span>
            <Trophy className="h-4 w-4 text-amber-500" />
          </div>
          {topStudent ? (
            <>
              <div className="mt-1.5 truncate text-base font-extrabold text-slate-900">
                {topStudent.student.name}
              </div>
              <div className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
                {topStudent.student.sinif} ·{' '}
                {activeSubjectMeta ? (
                  <>
                    {activeSubjectMeta.shortLabel} {averagePrefix}{' '}
                    <strong style={{ color: activeSubjectMeta.color }}>
                      {formatTrNumber(topStudent.avgSubjectNets[activeSubjectMeta.key], 2)}
                    </strong>{' '}
                    Net · {averagePrefix}{formatTrNumber(topStudent.avgLgs, 2)} p
                  </>
                ) : (
                  <>
                    {averagePrefix}
                    <strong className="text-slate-900">
                      {formatTrNumber(topStudent.avgLgs, 2)}
                    </strong>{' '}
                    {pointShort} ·{' '}
                    <strong className="text-blue-700">
                      {formatTrNumber(topStudent.avgToplamNet, 2)}
                    </strong>{' '}
                    Net
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="mt-2 text-xs text-slate-400">Veri yok</div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {activeSubjectMeta
              ? `${activeSubjectMeta.label} Genel Ortalaması`
              : selectedClass === 'ALL'
              ? selectedExam ? 'Seçili Deneme Ortalaması' : 'Genel Deneme Ortalaması'
              : `${selectedClass} Ortalaması`}
          </div>
          {footerAverages ? (
            <>
              <div className="mt-1.5 flex items-baseline gap-3">
                {activeSubjectMeta ? (
                  <>
                    <span
                      className="font-mono text-xl font-extrabold tabular-nums"
                      style={{ color: activeSubjectMeta.color }}
                    >
                      {formatTrNumber(footerAverages.avgSubjectNets[activeSubjectMeta.key], 2)} Net
                    </span>
                    <span className="font-mono text-xs font-medium text-slate-500 tabular-nums">
                      {!lowerGrade && `/ ${activeSubjectMeta.questionCount} soru`}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-mono text-xl font-extrabold text-slate-900 tabular-nums">
                      {formatTrNumber(footerAverages.avgLgs, 2)}
                    </span>
                    <span className="font-mono text-sm font-bold text-blue-700 tabular-nums">
                      {formatTrNumber(footerAverages.avgToplamNet, 2)} Net
                    </span>
                  </>
                )}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                {SUBJECT_LIST.map(
                  (s) => `${s.shortLabel} ${formatTrNumber(footerAverages.avgSubjectNets[s.key], 1)}`
                ).join(' · ')}
              </div>
            </>
          ) : (
            <div className="mt-2 text-xs text-slate-400">Veri yok</div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Aktif Sıralama &amp; Kapsam
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-xl font-extrabold text-slate-900 tabular-nums">
              {filteredRows.length}
            </span>
            <span className="text-xs font-medium text-slate-500">öğrenci</span>
            <span className="text-slate-300">·</span>
            <span className="font-mono text-xl font-extrabold text-blue-700 tabular-nums">
              {sortedExams.length}
            </span>
            <span className="text-xs font-medium text-slate-500">deneme</span>
          </div>
          <div className="mt-1 truncate text-[11px] font-medium text-slate-600">
            Ölçüt: <strong className="text-slate-900">{activeCriterionLabel}</strong> (
            {sortDirection === 'desc' ? 'Çok → Az' : 'Az → Çok'})
          </div>
        </div>
      </div>

      {/* Multifunctional Ranking Controls Card */}
      <section className={`min-w-0 space-y-3.5 rounded-xl border border-slate-200 bg-white p-4 ${embedded ? "order-1" : ""}`}>
        {/* Row 1: General Ranking Metric Pills + Direction Toggle */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:items-center">
            <span className="col-span-full mr-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Genel Sıralama:
            </span>
            {metrics.map((m) => {
              const active = selectedSubject === 'ALL' && metric === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedSubject('ALL');
                    setGeneralMetric(m.id);
                  }}
                  className={`min-h-10 rounded-lg border px-1.5 py-1.5 text-center text-xs font-semibold transition-colors sm:px-2.5 ${
                    active
                      ? 'border-blue-700 bg-blue-700 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-800'
                  }`}
                >
                  {m.shortLabel}
                </button>
              );
            })}
          </div>

          {/* Sort Direction + View Mode */}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={() => setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              className="deneme-button inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              title="Sıralama yönünü değiştir"
            >
              {sortDirection === 'desc' ? (
                <>
                  <ArrowDownWideNarrow className="h-3.5 w-3.5 text-blue-700" />
                  Çok → Az
                </>
              ) : (
                <>
                  <ArrowUpNarrowWide className="h-3.5 w-3.5 text-amber-600" />
                  Az → Çok
                </>
              )}
            </button>

            <div className="grid min-h-10 grid-cols-2 rounded-lg border border-slate-200 bg-slate-100 p-0.5 sm:inline-grid">
              <button
                type="button"
                onClick={() => setViewMode('summary')}
                className={`deneme-segment inline-flex items-center justify-center gap-1.5 rounded-md px-1.5 py-1 text-center sm:px-2.5 text-xs font-semibold transition-colors ${
                  viewMode === 'summary'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutList className="h-3.5 w-3.5" />
                Özet + Denemeler
              </button>
              <button
                type="button"
                onClick={() => setViewMode('full_matrix')}
                className={`deneme-segment inline-flex items-center justify-center gap-1.5 rounded-md px-1.5 py-1 text-center sm:px-2.5 text-xs font-semibold transition-colors ${
                  viewMode === 'full_matrix'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                Tüm Dersler Matrisi
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: Subject-Specific Average Net Ranking Bar */}
        <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:items-center border-t border-slate-100 pt-3">
          <span className="col-span-full mr-1 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <BookOpen className="h-3.5 w-3.5 text-slate-400" />
            Derse Göre Sırala:
          </span>
          <button
            type="button"
            onClick={() => setSelectedSubject('ALL')}
            className={`min-h-10 rounded-lg border px-1.5 py-1.5 text-center text-xs font-semibold transition-colors sm:px-2.5 ${
              selectedSubject === 'ALL'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            Tüm Dersler
          </button>
          {SUBJECT_LIST.map((s) => {
            const isSelected = selectedSubject === s.key;
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedSubject(s.key)}
                className={`deneme-button inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-1.5 py-1.5 text-center text-xs font-semibold transition-colors sm:px-2.5 ${
                  isSelected
                    ? 'border-transparent text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
                style={isSelected ? { backgroundColor: s.color } : undefined}
              >
                <span
                  className="inline-block size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: isSelected ? '#FFFFFF' : s.color }}
                />
                {s.label}
              </button>
            );
          })}
        </div>

        {/* Row 3: Search + Class Filter */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Öğrenci adı veya okul numarası ara..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={() => setSelectedClass('ALL')}
              className={`deneme-segment min-h-9 rounded-md px-2.5 text-center text-xs font-medium transition-colors tabular-nums ${
                selectedClass === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Tümü ({allRows.length})
            </button>
            {classes.map((cls) => {
              const cnt = allRows.filter((r) => r.student.sinif === cls).length;
              return (
                <button
                  key={cls}
                  type="button"
                  onClick={() => setSelectedClass(cls)}
                  className={`deneme-segment min-h-9 rounded-md px-2.5 text-center text-xs font-medium transition-colors tabular-nums ${
                    selectedClass === cls
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cls} ({cnt})
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Optional Top-15 Colorful Visual Chart */}
      {showChart && chartData.length > 0 && (
        <section className={`min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-5 ${embedded ? "order-3" : ""}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {sortDirection === 'desc' ? 'İlk' : 'Son'} {chartData.length} Öğrenci —{' '}
                {activeCriterionLabel}
              </h2>
              <p className="text-xs text-slate-500">
                Seçili ders/ölçüt ve şube filtresine göre otomatik güncellenen sıralama grafiği
              </p>
            </div>
          </div>
          <div className="h-[380px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 14, left: 4, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis type="number" domain={[(min: number) => Math.min(0, min), 'auto']} tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={150}
                  tick={{ fontSize: 11, fill: '#0F172A', fontWeight: 600 }}
                />
                <Bar dataKey="value" shape={RankingScoreBar} maxBarSize={22} isAnimationActive={false}>
                  {chartData.map((_, idx) => (
                    <Cell
                      key={`cell_${idx}`}
                      fill={
                        activeSubjectMeta
                          ? activeSubjectMeta.color
                          : VIVID_PALETTE[idx % VIVID_PALETTE.length]
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Main Ranking Table */}
      {filteredRows.length === 0 ? (
        <div className={`rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 ${embedded ? "order-4" : ""}`}>
          {selectedExam ? 'Seçili denemede bu filtrelere uygun sonuç bulunamadı.' : selectedSubject !== 'ALL' && embedded ? 'Bu ders ve filtreler için sonuç bulunamadı.' : 'Arama kriterlerine uygun öğrenci bulunamadı.'}
        </div>
      ) : viewMode === 'summary' ? (
        /* SUMMARY + EXPANDABLE PER-EXAM SUBJECT BREAKDOWN TABLE */
        <RankingTableViewport key={tableViewKey} embedded={embedded}>
          <table ref={printTable} className="ranking-screen-grid ranking-screen-summary w-full min-w-[920px] text-left text-xs">
            <thead className="border-b border-slate-300 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="sm:sticky left-0 z-20 w-14 border-r border-slate-200 bg-slate-50 px-3 py-3 text-center">
                  Sıra
                </th>
                <th className="sticky left-0 sm:left-14 z-20 min-w-[135px] sm:min-w-[190px] border-r border-slate-200 bg-slate-50 px-3 py-3">
                  Öğrenci
                </th>

                {/* When a specific subject is selected, show that subject's Average prominently first! */}
                {activeSubjectMeta && (
                  <th
                    className="border-r border-slate-200 px-3 py-3 text-right text-white"
                    style={{ backgroundColor: activeSubjectMeta.color }}
                  >
                    {averagePrefix}{activeSubjectMeta.shortLabel}
                  </th>
                )}

                <th
                  onClick={() => handleHeaderSortGeneral('avg_lgs')}
                  className={`screen-metric-lgs screen-metric-boundary cursor-pointer px-3 py-3 text-right transition-colors hover:bg-blue-100/70 ${
                    selectedSubject === 'ALL' && metric === 'avg_lgs'
                      ? 'bg-blue-100 text-blue-900'
                      : 'bg-blue-50/60 text-blue-900'
                  }`}
                  title={averagePrefix + point + ' ile sırala'}
                >
                  {averagePrefix}{pointShort}
                </th>
                <th
                  onClick={() => handleHeaderSortGeneral('avg_net')}
                  className={`screen-metric-net screen-metric-split cursor-pointer border-r border-slate-400 px-3 py-3 text-right transition-colors hover:bg-teal-100 ${
                    selectedSubject === 'ALL' && metric === 'avg_net'
                      ? 'bg-teal-100 text-teal-950'
                      : 'bg-teal-50 text-teal-950'
                  }`}
                  title={selectedExam ? "Deneme toplam netine göre sırala" : "Ortalama toplam nete göre sırala"}
                >
                  {selectedExam ? "Toplam Net" : "Ort. Net"}
                </th>
                {SUBJECT_LIST.map((s) => {
                  const isActiveSubj = selectedSubject === s.key;
                  return (
                    <th
                      key={s.key}
                      onClick={() => handleHeaderSortSubject(s.key)}
                      className={`cursor-pointer px-2.5 py-3 text-right transition-colors hover:bg-slate-200/70 ${
                        isActiveSubj ? 'bg-slate-200 font-extrabold text-slate-900' : ''
                      }`}
                      title={`${s.label} ${selectedExam ? 'netine' : 'ortalama netine'} göre sırala`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="inline-block size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        {s.shortLabel}
                      </span>
                    </th>
                  );
                })}
                {comparisonExams.map((ex) => (
                  <th
                    key={ex.id}
                    className="min-w-[108px] border-l border-slate-200 bg-slate-100/70 px-3 py-2.5 text-right lg:px-2"
                    title={`${examOrdinals.get(ex.id)}. Deneme: ${ex.name} (${ex.examDate})`}
                  >
                    <div className="font-bold text-slate-800">
                      {selectedExam ? 'Seçili Deneme' : `${examOrdinals.get(ex.id)}. Deneme`}
                      {activeSubjectMeta ? ` (${activeSubjectMeta.shortLabel})` : ''}
                    </div>
                    <div className="max-w-[100px] truncate text-[10px] font-normal text-slate-500 md:whitespace-normal md:wrap-break-word">
                      {ex.name}
                    </div>
                  </th>
                ))}
                <th className="min-w-[68px] border-l border-slate-200 px-3 py-3 text-center">Kart</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-300">
              {filteredRows.map((row, index) => {
                const displayRank = index + 1;
                const isExpanded = Boolean(expandedIds[row.student.id]);
                const totalCols =
                  4 +
                  (activeSubjectMeta ? 1 : 0) +
                  SUBJECT_LIST.length +
                  comparisonExams.length +
                  1;

                return (
                  <React.Fragment key={row.student.id}>
                    <tr
                      onClick={() => toggleExpand(row.student.id)}
                      className={`cursor-pointer transition-colors hover:bg-blue-50/40 ${
                        isExpanded ? 'bg-blue-50/30' : 'bg-white'
                      }`}
                    >
                      {/* Sticky Rank */}
                      <td className="sm:sticky left-0 z-10 border-r border-slate-100 bg-inherit px-2 py-2.5 text-center">
                        <span
                          className={`inline-flex h-6 min-w-7 items-center justify-center rounded-md border px-1.5 font-mono text-[11px] font-bold tabular-nums ${getRankBadgeStyle(
                            displayRank
                          )}`}
                        >
                          {displayRank}
                        </span>
                      </td>

                      {/* Sticky Student Name */}
                      <td className="sticky left-0 sm:left-14 z-10 border-r border-slate-200 bg-inherit px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          <div className="min-w-0">
                            <div className="max-w-[160px] break-words font-bold text-slate-900">
                              {row.student.name}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                              {row.student.sinif} · No: {row.student.numara}{selectedExam ? '' : ' · '}
                              <span
                                className={
                                  row.attendedCount < sortedExams.length
                                    ? 'font-semibold text-amber-700'
                                    : 'text-slate-600'
                                }
                                title={`Bu öğrenci ${sortedExams.length} denemeden ${row.attendedCount} tanesine girdi; ortalamaları ${row.attendedCount}'e bölünerek hesaplandı.`}
                              >
                                {selectedExam ? null : `${row.attendedCount}/${sortedExams.length} deneme (÷${row.attendedCount})`}
                              </span>
                              {selectedExam && <> · {row.latestExam.toplam.dogru}D/{row.latestExam.toplam.yanlis}Y/{row.latestExam.toplam.bos}B</>}
                              {selectedClass !== 'ALL' ? ` · Okul #${row.schoolRank}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Active Subject Highlight Column */}
                      {activeSubjectMeta && (
                        <td className="border-r border-slate-200 bg-slate-50/90 px-3 py-2.5 text-right font-mono tabular-nums">
                          <div
                            className="text-sm font-extrabold"
                            style={{ color: activeSubjectMeta.color }}
                          >
                            {formatTrNumber(row.avgSubjectNets[activeSubjectMeta.key], 2)}
                          </div>
                          {row.subjectDeltaPrev[activeSubjectMeta.key] !== undefined && (
                            <div
                              className={`text-[10px] font-semibold ${
                                (row.subjectDeltaPrev[activeSubjectMeta.key] ?? 0) > 0
                                  ? 'text-emerald-700'
                                  : (row.subjectDeltaPrev[activeSubjectMeta.key] ?? 0) < 0
                                  ? 'text-red-700'
                                  : 'text-slate-400'
                              }`}
                            >
                              {formatTrDelta(row.subjectDeltaPrev[activeSubjectMeta.key], 2)}
                            </div>
                          )}
                        </td>
                      )}

                      {/* Average LGS */}
                      <td className="screen-metric-lgs screen-metric-boundary bg-blue-50/30 px-3 py-2.5 text-right font-mono font-extrabold text-slate-900 tabular-nums">
                        <div>{formatTrNumber(row.avgLgs, 2)}</div>
                        {row.lgsDeltaPrev !== undefined && (
                          <div
                            className={`inline-flex items-center text-[10px] font-semibold ${
                              row.lgsDeltaPrev > 0
                                ? 'text-emerald-700'
                                : row.lgsDeltaPrev < 0
                                ? 'text-red-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {row.lgsDeltaPrev > 0 ? (
                              <ArrowUpRight className="h-2.5 w-2.5" />
                            ) : row.lgsDeltaPrev < 0 ? (
                              <ArrowDownRight className="h-2.5 w-2.5" />
                            ) : null}
                            {formatTrDelta(row.lgsDeltaPrev, 1)}
                          </div>
                        )}
                      </td>

                      {/* Average Toplam Net */}
                      <td className={`screen-metric-net screen-metric-split border-r border-slate-400 bg-teal-50/60 px-3 py-2.5 text-right font-mono font-extrabold text-blue-700 tabular-nums`}>
                        <div>{formatTrNumber(row.avgToplamNet, 2)}</div>
                        {row.netDeltaPrev !== undefined && (
                          <div
                            className={`text-[10px] font-semibold ${
                              row.netDeltaPrev > 0
                                ? 'text-emerald-700'
                                : row.netDeltaPrev < 0
                                ? 'text-red-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {formatTrDelta(row.netDeltaPrev, 2)}
                          </div>
                        )}
                      </td>

                      {/* 6 Subject Average Nets */}
                      {SUBJECT_LIST.map((s) => {
                        const val = row.avgSubjectNets[s.key];
                        const isActiveSubj = selectedSubject === s.key;
                        return (
                          <td
                            key={s.key}
                            className={`px-2.5 py-2.5 text-right font-mono tabular-nums ${
                              isActiveSubj
                                ? 'bg-slate-100 font-extrabold text-slate-900'
                                : val < 0
                                ? 'font-semibold text-red-700'
                                : 'text-slate-700'
                            }`}
                          >
                            {formatTrNumber(val, 2)}
                          </td>
                        );
                      })}

                      {/* Per-Exam Columns (1. Deneme, 2. Deneme, 3. Deneme, ...) */}
                      {comparisonExams.map((ex) => {
                        const rec = row.examMap.get(ex.id);
                        return (
                          <td
                            key={ex.id}
                            className="border-l border-slate-100 px-3 py-2.5 text-right font-mono tabular-nums"
                          >
                            {rec ? (
                              activeSubjectMeta ? (
                                <div>
                                  <div
                                    className="font-bold"
                                    style={{
                                      color:
                                        rec.subjects[activeSubjectMeta.key].net < 0
                                          ? '#B91C1C'
                                          : '#0F172A',
                                    }}
                                  >
                                    {formatTrNumber(rec.subjects[activeSubjectMeta.key].net, 2)}{' '}
                                    <span className="text-[10px] font-normal text-slate-400">
                                      net
                                    </span>
                                  </div>
                                  <div className="text-[10px] font-medium text-slate-500">
                                    {rec.subjects[activeSubjectMeta.key].dogru}D ·{' '}
                                    {rec.subjects[activeSubjectMeta.key].yanlis}Y
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <div className="font-bold text-slate-900">
                                    {formatTrNumber(rec.toplam.net, 2)}{' '}
                                    <span className="text-[10px] font-normal text-slate-400">
                                      net
                                    </span>
                                  </div>
                                  <div className="text-[10px] font-medium text-slate-500">
                                    {formatLgsScore(rec.lgsPuan)} p
                                  </div>
                                </div>
                              )
                            ) : (
                              <span
                                className="text-[10px] font-medium text-slate-400"
                                title="Tam sınav ortalamasına dahil edilmedi"
                              >
                                {participationLabel(rawResults.get(row.student.id)?.get(ex.id), lowerGrade)}
                              </span>
                            )}
                          </td>
                        );
                      })}

                      {/* Open Student Card */}
                      <td
                        className="border-l border-slate-100 px-2.5 py-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectStudent(row.student.id)}
                          className="deneme-segment inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-blue-700 hover:border-blue-300 hover:bg-blue-50"
                          title="Öğrenci kartını aç"
                        >
                          Aç
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>

                    {/* Expanded Inline 1., 2., 3. Exam Full Subject Breakdown */}
                    {isExpanded && (
                      <tr className="bg-slate-50/90">
                        <td colSpan={totalCols} className="px-4 py-3">
                          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                            <table className="w-full min-w-[680px] text-left text-xs">
                              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                                <tr>
                                  <th className="px-3 py-2">Deneme</th>
                                  <th className="px-2.5 py-2">Tarih</th>
                                  {SUBJECT_LIST.map((s) => (
                                    <th
                                      key={s.key}
                                      className={`px-2.5 py-2 text-right ${
                                        selectedSubject === s.key
                                          ? 'bg-slate-200/80 font-bold text-slate-900'
                                          : ''
                                      }`}
                                    >
                                      {s.label} Net
                                    </th>
                                  ))}
                                  <th className="px-2.5 py-2 text-right">Toplam Net</th>
                                  <th className="px-3 py-2 text-right">{point}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {visibleExams.map((ex) => {
                                  const rec = row.examMap.get(ex.id);
                                  return (
                                    <tr key={ex.id} className={rec ? 'hover:bg-slate-50/60' : 'bg-slate-50/40 text-slate-400'}>
                                      <td className="px-3 py-2 font-semibold text-slate-800">
                                        {examOrdinals.get(ex.id)}. Deneme — {ex.name}
                                        {!rec && (
                                          <span className="ml-2 text-[10px] font-medium text-amber-700">
                                            ({participationLabel(rawResults.get(row.student.id)?.get(ex.id), lowerGrade)} · ortalamaya dahil değil)
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-2.5 py-2 font-mono text-[11px] text-slate-500 tabular-nums">
                                        {rec?.examDate || ex.examDate || '—'}
                                      </td>
                                      {SUBJECT_LIST.map((s) => (
                                        <td
                                          key={s.key}
                                          className={`px-2.5 py-2 text-right font-mono tabular-nums ${
                                            selectedSubject === s.key
                                              ? 'bg-slate-100 font-bold text-slate-900'
                                              : rec && rec.subjects[s.key].net < 0
                                              ? 'font-semibold text-red-700'
                                              : 'text-slate-700'
                                          }`}
                                        >
                                          {rec ? formatTrNumber(rec.subjects[s.key].reported === false ? undefined : rec.subjects[s.key].net, 2) : '—'}
                                        </td>
                                      ))}
                                      <td className="px-2.5 py-2 text-right font-mono font-bold text-blue-700 tabular-nums">
                                        {rec ? formatTrNumber(rec.toplam.net, 2) : '—'}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono font-bold text-slate-900 tabular-nums">
                                        {rec && rec.lgsPuan > 0 ? formatLgsScore(rec.lgsPuan) : '—'}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              {!selectedExam && <tfoot className="border-t-2 border-slate-200 bg-blue-50/60 font-bold">
                                <tr>
                                  <td className="px-3 py-2 text-blue-900" colSpan={2}>
                                    DENEME ORTALAMASI (Girdiği {row.attendedCount} deneme · ÷{row.attendedCount})
                                  </td>
                                  {SUBJECT_LIST.map((s) => (
                                    <td
                                      key={s.key}
                                      className="px-2.5 py-2 text-right font-mono text-blue-900 tabular-nums"
                                    >
                                      {formatTrNumber(row.avgSubjectNets[s.key], 2)}
                                    </td>
                                  ))}
                                  <td className="px-2.5 py-2 text-right font-mono text-blue-800 tabular-nums">
                                    {formatTrNumber(row.avgToplamNet, 2)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono text-slate-900 tabular-nums">
                                    {formatTrNumber(row.avgLgs, 2)}
                                  </td>
                                </tr>
                              </tfoot>}
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>

            {/* Footer School / Filtered Average Row */}
            {footerAverages && (
              <tfoot className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900">
                <tr>
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-100 px-2 py-3 text-center text-[11px] text-slate-500">
                    ORT
                  </td>
                  <td className="sticky left-0 sm:left-14 z-10 border-r border-slate-300 bg-slate-100 px-3 py-3 text-xs">
                    {selectedClass === 'ALL' ? 'Genel Ortalama' : `${selectedClass} Ortalaması`} (
                    {filteredRows.length} öğr.)
                  </td>
                  {activeSubjectMeta && (
                    <td
                      className="border-r border-slate-300 bg-slate-200/80 px-3 py-3 text-right font-mono tabular-nums"
                      style={{ color: activeSubjectMeta.color }}
                    >
                      {formatTrNumber(footerAverages.avgSubjectNets[activeSubjectMeta.key], 2)}
                    </td>
                  )}
                  <td className="screen-metric-lgs screen-metric-boundary bg-blue-100/70 px-3 py-3 text-right font-mono text-slate-900 tabular-nums">
                    {formatTrNumber(footerAverages.avgLgs, 2)}
                  </td>
                  <td className={`screen-metric-net screen-metric-split border-r border-slate-400 bg-teal-100/65 px-3 py-3 text-right font-mono text-blue-800 tabular-nums`}>
                    {formatTrNumber(footerAverages.avgToplamNet, 2)}
                  </td>
                  {SUBJECT_LIST.map((s) => (
                    <td
                      key={s.key}
                      className="px-2.5 py-3 text-right font-mono text-slate-800 tabular-nums"
                    >
                      {formatTrNumber(footerAverages.avgSubjectNets[s.key], 2)}
                    </td>
                  ))}
                  {comparisonExams.map((ex) => {
                    const exAvg = footerAverages.perExam.get(ex.id);
                    return (
                      <td
                        key={ex.id}
                        className="border-l border-slate-200 px-3 py-3 text-right font-mono tabular-nums"
                      >
                        {exAvg ? (
                          activeSubjectMeta ? (
                            <div className="text-slate-900">
                              {formatTrNumber(exAvg.subjectNets[activeSubjectMeta.key], 2)} net
                            </div>
                          ) : (
                            <div>
                              <div className="text-slate-900">
                                {formatTrNumber(exAvg.avgNet, 2)} net
                              </div>
                              <div className="text-[10px] font-medium text-slate-500">
                                {formatTrNumber(exAvg.avgLgs, 2)} p
                              </div>
                            </div>
                          )
                        ) : (
                          '—'
                        )}
                      </td>
                    );
                  })}
                  <td className="border-l border-slate-200 px-2 py-3" />
                </tr>
              </tfoot>
            )}
          </table>
        </RankingTableViewport>
      ) : (
        /* FULL MULTI-EXAM SUBJECT MATRIX TABLE (ORTALAMA | 1. Deneme | 2. Deneme | 3. Deneme ...) */
        <RankingTableViewport key={tableViewKey} embedded={embedded}>
          <table ref={printTable} className="ranking-screen-grid w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100 text-[11px] font-bold text-slate-700">
                <th
                  rowSpan={2}
                  className="sm:sticky left-0 z-20 w-12 border-r border-slate-200 bg-slate-100 px-2 py-2 text-center"
                >
                  Sıra
                </th>
                <th
                  rowSpan={2}
                  className="sticky left-0 sm:left-12 z-20 min-w-[135px] sm:min-w-[170px] border-r border-slate-300 bg-slate-100 px-3 py-2"
                >
                  Öğrenci
                </th>
                <th
                  colSpan={SUBJECT_LIST.length + 2}
                  className="border-r border-slate-300 bg-blue-100/80 px-3 py-2 text-center text-blue-900"
                >
                  {selectedExam ? "SEÇİLİ DENEME SONUÇLARI" : "GENEL ORTALAMA (Girdiği Deneme Sayısına Göre)"}
                </th>
                {!selectedExam && visibleExams.map((ex, idx) => (
                  <th
                    key={ex.id}
                    colSpan={SUBJECT_LIST.length + 2}
                    className={`border-r border-slate-300 px-3 py-2 text-center ${
                      idx % 2 === 0 ? 'bg-slate-50 text-slate-800' : 'bg-indigo-50/50 text-indigo-900'
                    }`}
                  >
                    {examOrdinals.get(ex.id)}. DENEME — {ex.name}
                  </th>
                ))}
              </tr>

              <tr className="border-b border-slate-300 bg-slate-50 text-[10px] font-semibold text-slate-600">
                {SUBJECT_LIST.map((s) => (
                  <th
                    key={`avg_${s.key}`}
                    onClick={() => handleHeaderSortSubject(s.key)}
                    className={`cursor-pointer px-2 py-2 text-right transition-colors hover:bg-blue-100 ${
                      selectedSubject === s.key
                        ? 'bg-blue-200/80 font-extrabold text-slate-900'
                        : 'bg-blue-50/60'
                    }`}
                  >
                    {s.shortLabel}
                  </th>
                ))}
                <th
                  onClick={() => handleHeaderSortGeneral('avg_net')}
                  className="screen-metric-net screen-metric-boundary cursor-pointer bg-teal-50 px-2 py-2 text-right font-bold text-teal-950 hover:bg-teal-100"
                >
                  Net
                </th>
                <th
                  onClick={() => handleHeaderSortGeneral('avg_lgs')}
                  className={`screen-metric-lgs screen-metric-split cursor-pointer border-r border-slate-400 bg-blue-50/80 px-2.5 py-2 text-right font-bold text-slate-900 hover:bg-blue-100`}
                >
                  {pointShort}
                </th>

                {!selectedExam && visibleExams.map((ex) => (
                  <React.Fragment key={`sub_${ex.id}`}>
                    {SUBJECT_LIST.map((s) => (
                      <th
                        key={`${ex.id}_${s.key}`}
                        className={`px-2 py-2 text-right ${
                          selectedSubject === s.key ? 'bg-slate-200/70 font-bold text-slate-900' : ''
                        }`}
                      >
                        {s.shortLabel}
                      </th>
                    ))}
                    <th className="bg-slate-100/70 px-2 py-2 text-right font-bold text-blue-700">
                      Net
                    </th>
                    <th className="border-r border-slate-300 bg-slate-100/70 px-2.5 py-2 text-right font-bold text-slate-900">
                      {pointShort}
                    </th>
                  </React.Fragment>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-300">
              {filteredRows.map((row, index) => {
                const displayRank = index + 1;
                return (
                  <tr
                    key={row.student.id}
                    onClick={() => onSelectStudent(row.student.id)}
                    className="cursor-pointer bg-white transition-colors hover:bg-blue-50/40"
                  >
                    <td className="sm:sticky left-0 z-10 border-r border-slate-100 bg-inherit px-2 py-2 text-center">
                      <span
                        className={`inline-flex h-5 min-w-6 items-center justify-center rounded border px-1 font-mono text-[10px] font-bold tabular-nums ${getRankBadgeStyle(
                          displayRank
                        )}`}
                      >
                        {displayRank}
                      </span>
                    </td>
                    <td className="sticky left-0 sm:left-12 z-10 border-r border-slate-300 bg-inherit px-3 py-2">
                      <div className="max-w-[160px] break-words font-bold text-slate-900">
                        {row.student.name}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                        {row.student.sinif} ·{' '}
                        <span
                          className={
                            row.attendedCount < sortedExams.length ? 'font-semibold text-amber-700' : ''
                          }
                        >
                          {selectedExam ? `${row.latestExam.toplam.dogru}D/${row.latestExam.toplam.yanlis}Y/${row.latestExam.toplam.bos}B` : `${row.attendedCount}/${sortedExams.length}D (÷${row.attendedCount})`}
                        </span>
                      </div>
                    </td>

                    {SUBJECT_LIST.map((s) => (
                      <td
                        key={`avgv_${s.key}`}
                        className={`px-2 py-2 text-right font-mono text-[11px] tabular-nums ${
                          selectedSubject === s.key
                            ? 'bg-blue-100/80 font-extrabold text-slate-900'
                            : 'bg-blue-50/20 text-slate-700'
                        }`}
                      >
                        {formatTrNumber(row.avgSubjectNets[s.key], 2)}
                      </td>
                    ))}
                    <td className="screen-metric-net screen-metric-boundary bg-teal-50/60 px-2 py-2 text-right font-mono text-[11px] font-bold text-blue-700 tabular-nums">
                      {formatTrNumber(row.avgToplamNet, 2)}
                    </td>
                    <td className={`screen-metric-lgs screen-metric-split border-r border-slate-400 bg-blue-50/40 px-2.5 py-2 text-right font-mono text-[11px] font-extrabold text-slate-900 tabular-nums`}>
                      {formatTrNumber(row.avgLgs, 2)}
                    </td>

                    {!selectedExam && visibleExams.map((ex) => {
                      const rec = row.examMap.get(ex.id);
                      return (
                        <React.Fragment key={`val_${ex.id}`}>
                          {SUBJECT_LIST.map((s) => {
                            const sc = rec?.subjects[s.key];
                            return (
                              <td
                                key={`${ex.id}_v_${s.key}`}
                                className={`px-2 py-2 text-right font-mono text-[11px] tabular-nums ${
                                  selectedSubject === s.key
                                    ? 'bg-slate-100/90 font-bold text-slate-900'
                                    : sc && sc.net < 0
                                    ? 'font-semibold text-red-700'
                                    : 'text-slate-600'
                                }`}
                              >
                                {sc ? formatTrNumber(sc.net, 2) : '—'}
                              </td>
                            );
                          })}
                          <td className="bg-slate-50/70 px-2 py-2 text-right font-mono text-[11px] font-bold text-blue-700 tabular-nums">
                            {rec ? formatTrNumber(rec.toplam.net, 2) : '—'}
                          </td>
                          <td className="border-r border-slate-300 bg-slate-50/70 px-2.5 py-2 text-right font-mono text-[11px] font-bold text-slate-900 tabular-nums">
                            {rec && rec.lgsPuan > 0 ? formatLgsScore(rec.lgsPuan) : '—'}
                          </td>
                        </React.Fragment>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>

            {footerAverages && (
              <tfoot className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900">
                <tr>
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-100 px-2 py-2.5 text-center text-[10px] text-slate-500">
                    ORT
                  </td>
                  <td className="sticky left-0 sm:left-12 z-10 border-r border-slate-300 bg-slate-100 px-3 py-2.5 text-xs">
                    Genel Ortalama ({filteredRows.length})
                  </td>
                  {SUBJECT_LIST.map((s) => (
                    <td
                      key={`favg_${s.key}`}
                      className="bg-blue-100/60 px-2 py-2.5 text-right font-mono text-[11px] tabular-nums"
                    >
                      {formatTrNumber(footerAverages.avgSubjectNets[s.key], 2)}
                    </td>
                  ))}
                  <td className="screen-metric-net screen-metric-boundary bg-teal-100/65 px-2 py-2.5 text-right font-mono text-[11px] text-blue-900 tabular-nums">
                    {formatTrNumber(footerAverages.avgToplamNet, 2)}
                  </td>
                  <td className={`screen-metric-lgs screen-metric-split border-r border-slate-400 bg-blue-100 px-2.5 py-2.5 text-right font-mono text-[11px] text-slate-900 tabular-nums`}>
                    {formatTrNumber(footerAverages.avgLgs, 2)}
                  </td>

                  {!selectedExam && visibleExams.map((ex) => {
                    const exAvg = footerAverages.perExam.get(ex.id);
                    return (
                      <React.Fragment key={`fex_${ex.id}`}>
                        {SUBJECT_LIST.map((s) => (
                          <td
                            key={`fex_${ex.id}_${s.key}`}
                            className="px-2 py-2.5 text-right font-mono text-[11px] text-slate-700 tabular-nums"
                          >
                            {exAvg ? formatTrNumber(exAvg.subjectNets[s.key], 2) : '—'}
                          </td>
                        ))}
                        <td className="bg-slate-200/70 px-2 py-2.5 text-right font-mono text-[11px] text-blue-800 tabular-nums">
                          {exAvg ? formatTrNumber(exAvg.avgNet, 2) : '—'}
                        </td>
                        <td className="border-r border-slate-300 bg-slate-200/70 px-2.5 py-2.5 text-right font-mono text-[11px] text-slate-900 tabular-nums">
                          {exAvg ? formatTrNumber(exAvg.avgLgs, 2) : '—'}
                        </td>
                      </React.Fragment>
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </RankingTableViewport>
      )}
    </section>
  );
};
