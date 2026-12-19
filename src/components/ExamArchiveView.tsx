import { examPresentation } from '../utils/examPresentation';
import type { LowerGrade, LowerGradeArchive } from '../types/exam';
import { findDuplicateStudentCards, mergeDuplicateStudentCards } from '../utils/storage';
import { applySessionNumberCorrection, findSessionNumberCorrections } from '../utils/splitSessions';
import { makeArchiveJson, readArchiveJson, readBranchExams } from '../utils/branchArchive';
import type { BranchExam } from '../utils/branchHistory';
import React, { useRef, useState } from 'react';
import {
  FileUp,
  Trash2,
  Pencil,
  Check,
  X,
  Download,
  Upload,
  FileText,
  FileSpreadsheet,
  Cloud,
  CloudCheck,
  CloudUpload,
  CloudDownload,
  LogOut,
  Loader2,
} from 'lucide-react';
import { ExamArchiveState } from '../types/exam';
import { examParticipation, formatTrNumber } from '../utils/analytics';
import { downloadExcelTemplate, exportSchoolArchiveToExcel } from '../utils/excelHandler';
import { UseCloudBackupResult } from '../hooks/useCloudBackup';
import { formatBackupTime } from './CloudBackupControl';

interface ExamArchiveViewProps {
  state: ExamArchiveState;
  lowerGrade?: LowerGrade;
  onOpenExam?: (examId: string) => void;
  archive: ExamArchiveState;
  cloud: UseCloudBackupResult;
  onOpenUpload: () => void;
  onDeleteExam: (examId: string) => void;
  onRenameExam: (examId: string, newName: string) => void;
  onApplySessionCorrection?: (state: ExamArchiveState) => void;
  onImportJson?: (state: ExamArchiveState, branches?: BranchExam[]) => Promise<void>;
  onRestoreJsonLocal?: (state: ExamArchiveState, branches?: BranchExam[]) => void;
}

export const ExamArchiveView: React.FC<ExamArchiveViewProps> = ({
  state,
  archive,
  lowerGrade,
  onOpenExam,
  cloud,
  onOpenUpload,
  onDeleteExam,
  onRenameExam,
  onImportJson,
  onRestoreJsonLocal,
  onApplySessionCorrection,
}) => {
  const { pointMean } = examPresentation(lowerGrade);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const jsonMode = useRef<'cloud' | 'device'>('cloud');

  const partialCounts = React.useMemo(() => {
    const result = new Map<string, number>();
    for (const student of archive.students) {
      const partial = new Set(student.exams.filter(r => {
        const status = examParticipation(r, lowerGrade);
        return status === 'verbal' || status === 'numerical';
      }).map(r => r.examId));
      for (const id of partial) result.set(id, (result.get(id) ?? 0) + 1);
    }
    return result;
  }, [archive.students, lowerGrade]);

  const corrections = React.useMemo(() => !lowerGrade && onApplySessionCorrection ? findSessionNumberCorrections(archive) : [], [archive, lowerGrade, onApplySessionCorrection]);

  const duplicateCards = React.useMemo(() => onApplySessionCorrection ? findDuplicateStudentCards(archive) : [], [archive, onApplySessionCorrection]);
  const sortedExams = [...state.exams].sort((a, b) => a.examOrder - b.examOrder);

  const handleExportBackup = () => {
    const blob = new Blob([lowerGrade ? makeArchiveJson({exams:[], students:[], lowerGrades:{[lowerGrade]: archive as LowerGradeArchive}}, []) : makeArchiveJson(archive, readBranchExams())], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `deneme_tum_siniflar_yedek_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = readArchiveJson(text);
      setImportError(null);
      if (jsonMode.current === 'device' && onRestoreJsonLocal) onRestoreJsonLocal(parsed.state, parsed.branchExams);
      else await onImportJson?.(parsed.state, parsed.branchExams);
    } catch {
      setImportError('JSON yedek dosyası okunamadı. Lütfen geçerli bir arşiv yedeği seçin.');
    } finally {
      if (jsonInputRef.current) jsonInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {duplicateCards.length > 0 && (
        <section aria-label="Mükerrer öğrenci kartları" className="rounded-xl border border-blue-200 bg-blue-50 p-4">
          <h2 className="font-bold text-blue-950">Mükerrer öğrenci kartları</h2>
          {duplicateCards.map(c => (
            <div key={c.duplicate.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <p className="text-sm text-slate-900">{c.keep.numara} · {c.keep.sinif} · {c.keep.name} / {c.duplicate.name}</p>
              <button type="button" className="rounded-lg bg-blue-800 px-3 py-2 text-xs font-semibold text-white"
                onClick={() => {
                  if (!window.confirm(c.duplicate.name + ' ile ' + c.keep.name + ' (' + c.keep.numara + ') tek öğrenci kartında birleştirilsin mi? Her iki karttaki deneme sonuçları korunur.')) return;
                  onApplySessionCorrection?.(mergeDuplicateStudentCards(archive,c.keep.id,c.duplicate.id));
                }}>{c.keep.numara} numaralı öğrenci kartlarını birleştir</button>
            </div>
          ))}
        </section>
      )}
      {corrections.length > 0 && (
        <section aria-label="Oturum eşleştirme" className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <h2 className="font-bold text-amber-950">Oturum eşleştirme</h2>
          <p className="mb-2 text-xs text-amber-900">Okul numaraları farklı olduğunda kayıtlar yalnızca onayla birleşir.</p>
          {corrections.map(c => (
            <div key={JSON.stringify([c.examId,c.keep.id,c.source.id])} className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200 py-2">
              <div className="text-sm text-slate-900">
                <strong>{c.keep.name}</strong> · {c.examName}
                <p className="text-xs">{c.previousExams.length ? 'Önceki denemelerde ' + c.keep.numara + ': ' + c.previousExams.join(', ') + '.' : 'Önceki denemelerde bu numara doğrulanamadı.'} Kayıtlar: {c.keep.numara} ve {c.source.numara}.</p>
              </div>
              <button type="button" className="rounded-lg bg-amber-900 px-3 py-2 text-xs font-semibold text-white"
                onClick={() => {
                  if (!window.confirm(c.source.numara + ' numaralı oturum, ' + c.keep.numara + ' numaralı öğrenciye bağlansın mı? Önceki denemeler değişmez. Tam sınav LGS puanı üretilmez.')) return;
                  onApplySessionCorrection?.(applySessionNumberCorrection(archive,c.examId,c.keep.id,c.source.id));
                }}>
                {c.keep.numara} numarada birleştir
              </button>
            </div>
          ))}
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">{lowerGrade ? lowerGrade + ". Sınıf Deneme Arşivi" : "Yüklenen Deneme Arşivi"}</h1>
          <p className="text-xs text-slate-500">
            Yeni deneme PDF&apos;leri ekleyin, mevcut sınavları düzenleyin veya arşiv yedeğinizi dışa aktarın.
          </p>
        </div>

        <div className="deneme-actions grid w-full auto-rows-fr grid-cols-2 gap-2 md:grid-cols-3">
          <button
            type="button"
            onClick={() => exportSchoolArchiveToExcel(state, undefined, undefined, lowerGrade)}
            disabled={state.exams.length === 0}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-center border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Tüm Arşivi Excel İndir (.xlsx)
          </button>
          <button
            type="button"
            onClick={downloadExcelTemplate}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-center border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Excel Şablonu
          </button>
          <button
            type="button"
            onClick={handleExportBackup}
            disabled={lowerGrade ? state.exams.length === 0 && !(archive as LowerGradeArchive).branchExams?.length : state.exams.length === 0 && readBranchExams().length === 0 && !Object.values(archive.lowerGrades ?? {}).some(grade => grade.exams.length > 0 || grade.branchExams?.length)}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-center border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Yedek Dosyasını İndir
          </button>
          {onImportJson && <button
            type="button"
            onClick={() => { jsonMode.current = 'cloud'; jsonInputRef.current?.click(); }}
            disabled={cloud.syncStatus === 'syncing' || cloud.syncStatus === 'hydrating'}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-center border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" />
            JSON Yükle ve Buluta Kaydet
          </button>}
          {onRestoreJsonLocal && <button type="button"
            onClick={() => { jsonMode.current = 'device'; jsonInputRef.current?.click(); }}
            disabled={cloud.syncStatus === 'syncing' || cloud.syncStatus === 'hydrating'}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 disabled:opacity-40">
            <Upload className="h-3.5 w-3.5" /> JSON’u Cihaza Geri Yükle
          </button>}
          <input
            ref={jsonInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleImportFile}
          />
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-center bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <FileUp className="h-3.5 w-3.5" />
            PDF / Excel Yükle
          </button>
        </div>
      </div>

      {importError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {importError}
        </div>
      )}

      {/* Cloud Backup & Exit Sync Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                cloud.user ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'
              }`}
            >
              {cloud.syncStatus === 'syncing' || cloud.syncStatus === 'hydrating' ? (
                <Loader2 className="h-5 w-5 animate-spin text-blue-700" />
              ) : cloud.user ? (
                <CloudCheck className="h-5 w-5" />
              ) : (
                <Cloud className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Bulut Yedekleme (Yalnızca Manuel)
              </h2>
              {cloud.user ? (
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {cloud.user.displayName || cloud.user.email} · Son yedek:{' '}
                  <strong className="font-semibold text-slate-800">
                    {formatBackupTime(cloud.lastBackupAt)}
                  </strong>{' '}
                  · Buluta yükleme ve buluttan geri yükleme yalnızca ilgili düğmeye bastığınızda yapılır.
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-slate-500">
                  Google hesabınızla bağlanarak mevcut bulut yedeğinizi açabilir ve yeni eklenen denemeleri yedekleyebilirsiniz.
                </p>
              )}
              {cloud.errorMessage && (
                <div className="mt-2.5 rounded-lg border border-red-200 bg-red-50/80 p-3 text-xs text-red-800">
                  <p className="font-medium leading-relaxed">{cloud.errorMessage}</p>
                  {cloud.errorCode === 'auth/unauthorized-domain' && cloud.currentHostname && (
                    <div className="mt-2.5 grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-stretch">
                      <code className="rounded bg-white px-2 py-1 font-mono text-[11px] font-semibold text-slate-900 ring-1 ring-red-200">
                        {cloud.currentHostname}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(cloud.currentHostname);
                        }}
                        className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-50"
                      >
                        Alan Adını Kopyala
                      </button>
                      <a
                        href={`https://console.firebase.google.com/project/${cloud.firebaseProjectId}/authentication/settings`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md bg-red-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-800"
                      >
                        Firebase Yetkili Alan Adlarını Aç
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="deneme-actions grid w-full auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3 lg:max-w-lg">
            {cloud.user ? (
              <>
                <button
                  type="button"
                  onClick={() => void cloud.backupNow()}
                  disabled={cloud.syncStatus === 'offline' || cloud.syncStatus === 'syncing' || cloud.syncStatus === 'hydrating'}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-center bg-blue-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
                >
                  <CloudUpload className="h-3.5 w-3.5" />
                  Buluta Yedekle
                </button>
                <button
                  type="button"
                  onClick={() => void cloud.restoreFromCloud()}
                  disabled={cloud.syncStatus === 'syncing' || cloud.syncStatus === 'hydrating'}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-center border border-[#881337] bg-[#881337] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#6b102b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#881337] disabled:opacity-50"
                >
                  <CloudDownload className="h-3.5 w-3.5" />
                  Buluttan Geri Yükle
                </button>
                <button
                  type="button"
                  onClick={() => void cloud.signOutFromCloud()}
                  disabled={cloud.syncStatus === 'syncing' || cloud.syncStatus === 'hydrating'}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-center border border-red-200 bg-red-50/70 px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Çıkış Yap
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void cloud.signInWithGoogle()}
                  disabled={cloud.isSigningIn}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 text-center py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
                >
                  {cloud.isSigningIn ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Cloud className="h-3.5 w-3.5" />
                  )}
                  Google ile Buluta Bağlan
                </button>
                {!cloud.isInIframe && (
                  <button
                    type="button"
                    onClick={() => void cloud.signInWithGoogleRedirect()}
                    disabled={cloud.isSigningIn}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-center border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                  >
                    Yönlendirme ile Giriş (Mobil/PWA)
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      {/* Exams Table */}
      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        {sortedExams.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-700">Arşivde henüz kayıtlı deneme yok.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={onOpenUpload}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-center bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <FileUp className="h-3.5 w-3.5" />
                PDF Yükle
              </button>
            </div>
          </div>
        ) : (
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">Sıra</th>
                <th className="px-4 py-3">Deneme Adı & Dosya</th>
                <th className="px-3 py-3">Tarih</th>
                <th className="px-3 py-3 text-right">Öğrenci</th>
                <th className="px-3 py-3 text-right">Okul {pointMean}</th>
                <th className="px-3 py-3 text-right">Genel {pointMean}</th>
                <th className="px-3 py-3 text-right">Okul Net Ort.</th>
                <th className="px-4 py-3 text-right">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {sortedExams.map((ex, idx) => {
                const isEditing = editingId === ex.id;
                const isConfirming = confirmDeleteId === ex.id;
                return (
                  <tr key={ex.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-slate-400 tabular-nums">
                      #{idx + 1}
                    </td>
                    <td className="px-4 py-3">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            className="w-64 rounded border border-blue-500 px-2 py-1 text-xs font-semibold text-slate-900 focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onRenameExam(ex.id, editValue);
                              setEditingId(null);
                            }}
                            className="rounded p-1 text-emerald-700 hover:bg-emerald-50"
                            aria-label="Kaydet"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100"
                            aria-label="İptal"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <div>
                          <div className="font-semibold text-slate-900">{ex.name}</div>
                          {onOpenExam && <button type="button" className="min-h-11 text-xs font-semibold text-blue-800 hover:underline" onClick={() => onOpenExam(ex.id)}>Sonuçları Aç</button>}
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                            <FileText className="h-3 w-3 shrink-0 text-slate-400" />
                            <span className="max-w-xs truncate">{ex.fileName}</span>
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-slate-600 tabular-nums">
                      {ex.examDate}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums">
                      {ex.studentCount}
                      {(partialCounts.get(ex.id) ?? 0) > 0 && (
                        <div className="mt-1 text-[10px] font-medium text-amber-700">+{partialCounts.get(ex.id)} tek oturum sonucu</div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-bold text-slate-900 tabular-nums">
                      {formatTrNumber(ex.schoolAvgLgs, 2)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                      {formatTrNumber(ex.generalAvgLgs, 2)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-bold text-blue-700 tabular-nums">
                      {formatTrNumber(ex.schoolAvgToplamNet, 2)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1.5 text-xs">
                          <span className="text-red-700">Silinsin mi?</span>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteExam(ex.id);
                              setConfirmDeleteId(null);
                            }}
                            className="rounded bg-red-600 px-2 py-1 font-semibold text-white hover:bg-red-700"
                          >
                            Evet
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Vazgeç
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(ex.id);
                              setEditValue(ex.name);
                            }}
                            className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            title="Deneme adını düzenle"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(ex.id)}
                            className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                            title="Denemeyi arşivden kaldır"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
};
