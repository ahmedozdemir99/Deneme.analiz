import React, { useEffect, useRef, useState } from 'react';
import {
  FileUp,
  FileText,
  FileSpreadsheet,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Download,
} from 'lucide-react';
import { ExamMeta, ParsedExamBundle } from '../types/exam';
import { LowerPdfSectionConflict, type LowerGrade, type LowerPdfSectionCorrection } from '../standalone/lowerGradeImport';
import { parseExamPdf } from '../utils/pdfParser';
import { downloadGradeExcelTemplate, parseExamExcel } from '../utils/excelHandler';

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingExams: ExamMeta[];
  onBundlesParsed: (bundles: ParsedExamBundle[], targetExamId?: string) => {
    totalRecords: number;
    matchedCount: number;
    newStudentsCount: number;
    examCount: number;
  };
  nextExamOrder: number;
  lowerGrade?: LowerGrade;
}

interface UploadResultSummary {
  examCount: number;
  totalRecords: number;
  matchedCount: number;
  newStudentsCount: number;
  fileNames: string[];
}

function isExcelFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xls') ||
    lower.endsWith('.csv') ||
    file.type.includes('spreadsheet') ||
    file.type.includes('excel') ||
    file.type === 'text/csv'
  );
}

function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

export const UploadModal: React.FC<UploadModalProps> = ({
  isOpen,
  onClose,
  onBundlesParsed,
  existingExams,
  nextExamOrder,
  lowerGrade,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [targetExamId, setTargetExamId] = useState('');
  const [customExamName, setCustomExamName] = useState('');
  const [wrongPenalty, setWrongPenalty] = useState<0 | 2 | 3 | 4>(3);
  const [examDate, setExamDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sectionReview, setSectionReview] = useState<{ file: File; correction: LowerPdfSectionCorrection } | null>(null);
  const [resultSummary, setResultSummary] = useState<UploadResultSummary | null>(null);

  useEffect(() => {
    if (isOpen && (resultSummary || errorMsg) && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [isOpen, resultSummary, errorMsg]);

  if (!isOpen) return null;

  const handleFilesAdded = (files: FileList | null) => {
    if (!files) return;
    setSectionReview(null);
    const supported = Array.from(files).filter((f) => isPdfFile(f) || isExcelFile(f));
    if (supported.length === 0) {
      setErrorMsg('Lütfen PDF (.pdf) veya Excel (.xlsx, .xls, .csv) formatında deneme sonuç dosyası seçin.');
      return;
    }
    setErrorMsg(null);
    setResultSummary(null);
    setSelectedFiles((prev) => {
      const existingNames = new Set(prev.map((p) => `${p.name}_${p.size}`));
      const uniqueNew = supported.filter((f) => !existingNames.has(`${f.name}_${f.size}`));
      return [...prev, ...uniqueNew];
    });
  };

  const removeFile = (index: number) => {
    setSectionReview(null);
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleParseAll = async (approved?: typeof sectionReview) => {
    if (isParsing || selectedFiles.length === 0) return;
    setSectionReview(null);
    setIsParsing(true);
    setErrorMsg(null);
    setResultSummary(null);

    try {
      const bundles: ParsedExamBundle[] = [];
      for (let i = 0; i < selectedFiles.length; i++) {
        const file = selectedFiles[i];
        const buffer = await file.arrayBuffer();
        const customName =
          selectedFiles.length === 1 && customExamName.trim() ? customExamName.trim() : undefined;

        if (isExcelFile(file)) {
          setProgressText(`"${file.name}" Excel tablosu okunuyor...`);
          setProgressPct(Math.round(((i + 0.5) / selectedFiles.length) * 100));
          const bundle = await parseExamExcel(buffer, file.name, {
            customExamName: customName,
            examDate,
            examOrder: nextExamOrder + i,
            lowerGrade,
            wrongPenalty,
          });
          bundles.push(bundle);
          setProgressPct(Math.round(((i + 1) / selectedFiles.length) * 100));
        } else {
          setProgressText(`"${file.name}" okunuyor...`);
          const bundle = await parseExamPdf(buffer, file.name, {
            customExamName: customName,
            examDate,
            examOrder: nextExamOrder + i,
            lowerGrade,
            lowerPdfSectionCorrection: approved?.file === file && selectedFiles.length === 1 ? approved.correction : undefined,
            onProgress: (cur, total) => {
              const fileBase = (i / selectedFiles.length) * 100;
              const fileSpan = (1 / selectedFiles.length) * 100;
              setProgressPct(Math.round(fileBase + (cur / Math.max(1, total)) * fileSpan));
              setProgressText(`${file.name} · Sayfa ${cur} / ${total}`);
            },
          });
          bundles.push(bundle);
        }
      }

      if (targetExamId && bundles.length !== 1) throw new Error('Birleştirmek için tek dosya seçin.');
      const stats = onBundlesParsed(bundles, targetExamId || undefined);
      setResultSummary({
        ...stats,
        fileNames: selectedFiles.map((f) => f.name),
      });
      setSelectedFiles([]);
      setCustomExamName('');
      setTargetExamId('');
      setProgressPct(100);
    } catch (err) {
      if (err instanceof LowerPdfSectionConflict && selectedFiles.length === 1) {
        setSectionReview({ file: selectedFiles[0], correction: err.correction });
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Dosya ayrıştırılırken beklenmeyen bir hata oluştu.'
      );
    } finally {
      setIsParsing(false);
    }
  };

  const handleClose = () => {
    if (isParsing) return;
    setSectionReview(null);
    setErrorMsg(null);
    setResultSummary(null);
    setSelectedFiles([]);
    setTargetExamId('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex min-h-0 items-center justify-center overflow-hidden bg-slate-900/50 p-2 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="flex max-h-full min-h-0 w-full min-w-0 max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4">
          <div>
            <h2 id="upload-modal-title" className="text-base sm:text-lg font-bold text-slate-900">
              {lowerGrade ? `${lowerGrade}. Sınıf Deneme Yükle (PDF / Excel)` : 'Toplu Deneme Sonuç Dosyası Yükle (PDF / Excel)'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              PDF veya Excel (.xlsx, .xls, .csv) dosyalarını yükleyin; öğrenciler otomatik eşleştirilir.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isParsing}
            className="shrink-0 rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
            aria-label="Kapat"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div ref={bodyRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3 sm:space-y-4 sm:px-6 sm:py-5">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFilesAdded(e.dataTransfer.files);
            }}
            onClick={() => !isParsing && fileInputRef.current?.click()}
            className={`cursor-pointer rounded-lg border-2 border-dashed px-3 py-4 sm:px-6 sm:py-7 text-center transition-colors ${
              isDragging
                ? 'border-blue-600 bg-blue-50/70'
                : 'border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              multiple
              className="hidden"
              onChange={(e) => handleFilesAdded(e.target.files)}
            />
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-blue-700">
              <FileUp className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-slate-900">
              PDF veya Excel dosyasını sürükleyip bırakın veya seçin
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Desteklenen formatlar: <strong>PDF</strong> (Toplu Sonuç Belgesi / Okul Net Listesi) ve{' '}
              <strong>Excel (.xlsx, .xls, .csv)</strong> (tek veya çift satır başlıklı D/Y/B/Net tabloları).
            </p>
          </div>

          {/* Excel Template Helper Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="flex items-center gap-2 text-slate-600">
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700" />
              Kendi Excel dosyanızı hazırlamak için hazır şablonu kullanabilirsiniz.
            </span>
            <button
              type="button"
              onClick={() => downloadGradeExcelTemplate(lowerGrade)}
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
            >
              <Download className="h-3.5 w-3.5" />
              Örnek Şablon (.xlsx)
            </button>
          </div>

          {/* Selected files list */}
          {selectedFiles.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>Seçilen Dosyalar ({selectedFiles.length})</span>
                <button
                  type="button"
                  onClick={() => setSelectedFiles([])}
                  disabled={isParsing}
                  className="text-slate-500 hover:text-slate-800"
                >
                  Temizle
                </button>
              </div>
              <div className="max-h-36 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                {selectedFiles.map((file, idx) => {
                  const excel = isExcelFile(file);
                  return (
                    <div
                      key={`${file.name}_${idx}`}
                      className="flex items-center justify-between px-3 py-2 text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {excel ? (
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700" />
                        ) : (
                          <FileText className="h-4 w-4 shrink-0 text-blue-700" />
                        )}
                        <span className="truncate font-medium text-slate-800">{file.name}</span>
                        <span className="shrink-0 font-mono text-xs text-slate-400 tabular-nums">
                          {file.size >= 1024 * 1024
                            ? `${(file.size / (1024 * 1024)).toFixed(2)} MB`
                            : `${Math.max(1, Math.round(file.size / 1024))} KB`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFile(idx)}
                        disabled={isParsing}
                        className="ml-2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label="Dosyayı kaldır"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Optional metadata */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="exam-name-input"
                className="block text-xs font-medium text-slate-700"
              >
                Deneme Adı (İsteğe Bağlı)
              </label>
              <input
                id="exam-name-input"
                type="text"
                value={customExamName}
                onChange={(e) => setCustomExamName(e.target.value)}
                disabled={isParsing || selectedFiles.length > 1}
                placeholder="Boş bırakılırsa dosyadan otomatik alınır"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
              />
            </div>
            <div>
              <label
                htmlFor="exam-date-input"
                className="block text-xs font-medium text-slate-700"
              >
                Sınav Tarihi
              </label>
              <input
                id="exam-date-input"
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                disabled={isParsing}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Progress */}
          {isParsing && (
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3.5">
              <div className="flex items-center justify-between text-xs font-medium text-blue-900">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
                  {progressText || 'Dosya ayrıştırılıyor...'}
                </span>
                <span className="font-mono tabular-nums">%{progressPct}</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-blue-200/70">
                <div
                  className="h-full bg-blue-700 transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {lowerGrade && selectedFiles.some(isExcelFile) && (
            <label className="block text-sm font-medium text-slate-700">
              Excel / CSV için net kuralı (net sütunu yoksa)
              <select className="mt-1 w-full rounded-lg border p-2" value={wrongPenalty} disabled={isParsing}
                onChange={e => setWrongPenalty(Number(e.target.value) as 0 | 2 | 3 | 4)}>
                <option value={3}>3 yanlış 1 doğruyu götürür</option>
                <option value={4}>4 yanlış 1 doğruyu götürür</option>
                <option value={2}>2 yanlış 1 doğruyu götürür</option>
                <option value={0}>Yanlışlar doğruları götürmez</option>
              </select>
            </label>
          )}

          {/* Error */}
          <label className="block text-sm font-medium text-slate-700">
            Deneme ekleme yöntemi
            <select className="mt-1 w-full rounded-lg border p-2" value={targetExamId} onChange={e => setTargetExamId(e.target.value)} disabled={isParsing}>
              <option value="">Yeni deneme olarak ekle</option>
              {existingExams.map(ex => <option key={ex.id} value={ex.id}>Birleştir: {ex.name} ({ex.examDate})</option>)}
            </select>
            {targetExamId && <span className="text-xs text-amber-700">Yalnızca aynı sınava ait tek dosya seçin. Mevcut deneme korunarak sonuçlar birleştirilir.</span>}
          </label>
          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="min-w-0">
                <p>{errorMsg}</p>
                {sectionReview && selectedFiles.length === 1 && selectedFiles[0] === sectionReview.file && (
                  <button
                    type="button"
                    className="deneme-button mt-2 rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-red-100"
                    onClick={() => void handleParseAll(sectionReview)}
                  >
                    {sectionReview.correction.from
                      ? `${sectionReview.correction.from} → ${sectionReview.correction.to} olarak düzelt ve yükle`
                      : `Şube belirsiz (${sectionReview.correction.to}) olarak yükle`}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Success */}
          {resultSummary && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 text-sm text-emerald-900">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                {resultSummary.examCount} deneme başarıyla arşive eklendi
              </div>
              <p className="mt-1 text-xs text-emerald-800 tabular-nums">
                Toplam {resultSummary.totalRecords} öğrenci kaydı işlendi ·{' '}
                {resultSummary.matchedCount} mevcut öğrenci eşleştirildi ·{' '}
                {resultSummary.newStudentsCount} yeni öğrenci kartı oluşturuldu.
              </p>
              <p className="mt-1 text-[11px] text-emerald-700">
                Önceki ve sonraki deneme karşılaştırmaları tüm öğrenci kartlarında ve Genel Bakış ekranında güncellendi.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-col gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-6 sm:py-3.5">

          <div className="grid w-full auto-rows-fr grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-stretch gap-2 sm:flex sm:w-auto">
            <button
              type="button"
              onClick={handleClose}
              disabled={isParsing}
              className="deneme-button rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40"
            >
              {resultSummary ? 'Tamam' : 'İptal'}
            </button>
            <button
              type="button"
              onClick={() => void handleParseAll()}
              disabled={selectedFiles.length === 0 || isParsing}
              className="deneme-button rounded-lg bg-blue-700 px-3 py-2 text-sm sm:px-4 font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isParsing ? 'Okunuyor...' : 'Analiz Et ve Arşive Ekle'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
