import { ChangeEvent, FormEvent, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Link2,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Upload,
  Video,
} from 'lucide-react';
import { fetchApiJson } from '../lib/api';
import { getDrivePreviewUrl, getDriveViewUrl } from '../lib/csv';
import {
  EvaluationStatus,
  RUBRIC_CRITERIA,
  RubricScores,
  StudentSubmission,
} from '../types';

interface SubmissionsWorkbenchProps {
  submissions: StudentSubmission[];
  detectedOverwrittenHeader: boolean;
  sourceLabel: string;
  initialSheetUrl: string;
  onUpdateSubmission: (updated: StudentSubmission) => void;
  onLoadSheetCsv: (
    csvText: string,
    sourceLabel: string,
    sheetUrl: string
  ) => StudentSubmission[];
  onResetDefault: () => void;
}

type StatusFilter = 'All' | 'Pending' | 'Failed' | 'Evaluated';
type EvidenceTab = 'doc' | 'video' | 'ai';

interface AttachedFileState {
  fileName: string;
  mimeType: string;
  base64Data: string;
  sizeLabel: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function StatusDisplay({ status }: { status: EvaluationStatus }) {
  if (status === 'Evaluated' || status === 'Auto-Evaluated') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{status}</span>
      </span>
    );
  }
  if (status === 'Failed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap shrink-0">
        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Failed</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap shrink-0">
      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Pending</span>
    </span>
  );
}

export function SubmissionsWorkbench({
  submissions,
  detectedOverwrittenHeader,
  sourceLabel,
  initialSheetUrl,
  onUpdateSubmission,
  onLoadSheetCsv,
  onResetDefault,
}: SubmissionsWorkbenchProps) {
  const [selectedId, setSelectedId] = useState<string>(
    () => submissions[0]?.id ?? ''
  );
  const [sheetUrlInput, setSheetUrlInput] = useState(initialSheetUrl);
  const [isLoadingSheet, setIsLoadingSheet] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [evidenceTab, setEvidenceTab] = useState<EvidenceTab>('doc');
  const [showDocPreview, setShowDocPreview] = useState(false);
  const [showVideoPreview, setShowVideoPreview] = useState(false);

  // Manual Upload / Paste Fallback inputs
  const [docTextInput, setDocTextInput] = useState('');
  const [videoTranscriptInput, setVideoTranscriptInput] = useState('');
  const [attachedDoc, setAttachedDoc] = useState<AttachedFileState | null>(null);
  const [attachedMedia, setAttachedMedia] = useState<AttachedFileState | null>(null);
  const [isDraftingAi, setIsDraftingAi] = useState(false);
  const [isAutoEvaluatingDrive, setIsAutoEvaluatingDrive] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    running: boolean;
    current: number;
    total: number;
    succeeded: number;
    blocked: number;
  } | null>(null);
  const batchCancelRef = useRef(false);

  const [aiError, setAiError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const activeSubmission = useMemo(() => {
    return (
      submissions.find((s) => s.id === selectedId) ?? submissions[0] ?? null
    );
  }, [submissions, selectedId]);

  const filteredSubmissions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return submissions.filter((s) => {
      const matchesStatus =
        statusFilter === 'All'
          ? true
          : statusFilter === 'Evaluated'
          ? s.status === 'Evaluated' || s.status === 'Auto-Evaluated'
          : s.status === statusFilter;

      const matchesQuery =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.registerNumber.toLowerCase().includes(q) ||
        s.specialization.toLowerCase().includes(q);

      return matchesStatus && matchesQuery;
    });
  }, [submissions, searchQuery, statusFilter]);

  const stats = useMemo(() => {
    const totalCount = submissions.length;
    const evaluatedList = submissions.filter(
      (s) => s.status === 'Evaluated' || s.status === 'Auto-Evaluated'
    );
    const failedCount = submissions.filter((s) => s.status === 'Failed').length;
    const pendingCount = submissions.filter((s) => s.status === 'Pending').length;
    const avgScore =
      evaluatedList.length > 0
        ? (
            evaluatedList.reduce((sum, s) => sum + s.total, 0) /
            evaluatedList.length
          ).toFixed(1)
        : '—';

    return {
      totalCount,
      evaluatedCount: evaluatedList.length,
      needsAttention: failedCount + pendingCount,
      avgScore,
    };
  }, [submissions]);

  const activeIndex = activeSubmission
    ? submissions.findIndex((s) => s.id === activeSubmission.id)
    : -1;

  const handleSelectStudent = (id: string) => {
    setSelectedId(id);
    setShowDocPreview(false);
    setShowVideoPreview(false);
    setAiError(null);
    setSaveNotice(null);
    setDocTextInput('');
    setVideoTranscriptInput('');
    setAttachedDoc(null);
    setAttachedMedia(null);
  };

  const evaluateStudentFromDrive = async (
    student: StudentSubmission
  ): Promise<{ ok: boolean; error?: string }> => {
    const { ok, data } = await fetchApiJson<{
      problem_definition?: number;
      environmental_description?: number;
      methodology?: number;
      result?: number;
      simulator_demo?: number;
      total?: number;
      remarks?: string;
    }>('/api/evaluate-drive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentName: student.name,
        registerNumber: student.registerNumber,
        specialization: student.specialization,
        docUrl: student.docUrl,
        videoUrl: student.videoUrl,
      }),
    });

    if (!ok) {
      const errorMessage = data.error || 'Unable to auto-evaluate Drive links.';
      onUpdateSubmission({
        ...student,
        status: 'Failed',
        originalError: errorMessage,
      });
      return { ok: false, error: errorMessage };
    }

    onUpdateSubmission({
      ...student,
      scores: {
        problemDefinition: Number(data.problem_definition) || 0,
        environmentalDescription: Number(data.environmental_description) || 0,
        methodology: Number(data.methodology) || 0,
        result: Number(data.result) || 0,
        simulatorDemo: Number(data.simulator_demo) || 0,
      },
      total: Number(data.total) || 0,
      remarks: data.remarks || '',
      status: 'Auto-Evaluated',
      originalError: undefined,
    });
    return { ok: true };
  };

  const runBatchEvaluation = async (targetSubmissions: StudentSubmission[]) => {
    const queue = targetSubmissions.filter(
      (s) => s.status === 'Pending' || s.status === 'Failed'
    );
    if (queue.length === 0) {
      setSaveNotice('All submissions in this sheet are already evaluated.');
      return;
    }

    batchCancelRef.current = false;
    setAiError(null);
    setSaveNotice(null);
    let succeeded = 0;
    let blocked = 0;

    setBatchProgress({
      running: true,
      current: 0,
      total: queue.length,
      succeeded: 0,
      blocked: 0,
    });

    for (let i = 0; i < queue.length; i++) {
      if (batchCancelRef.current) break;
      const student = queue[i];
      setSelectedId(student.id);
      setBatchProgress({
        running: true,
        current: i + 1,
        total: queue.length,
        succeeded,
        blocked,
      });

      try {
        const outcome = await evaluateStudentFromDrive(student);
        if (outcome.ok) {
          succeeded++;
        } else {
          blocked++;
        }
      } catch {
        blocked++;
      }

      setBatchProgress({
        running: true,
        current: i + 1,
        total: queue.length,
        succeeded,
        blocked,
      });
    }

    setBatchProgress({
      running: false,
      current: queue.length,
      total: queue.length,
      succeeded,
      blocked,
    });
  };

  const handleLoadFromGoogleSheet = async (autoEvaluateAfterLoad: boolean) => {
    const url = sheetUrlInput.trim();
    if (!url) {
      setSheetError('Paste a Google Sheets link first.');
      return;
    }

    setIsLoadingSheet(true);
    setSheetError(null);
    setAiError(null);
    setSaveNotice(null);
    setBatchProgress(null);

    try {
      const { ok, data } = await fetchApiJson<{
        csvText: string;
        spreadsheetId: string;
      }>('/api/load-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetUrl: url }),
      });

      if (!ok) {
        throw new Error(data.error || 'Unable to load Google Sheet.');
      }

      const label = `Google Sheet (${data.spreadsheetId.slice(0, 8)}...)`;
      const loadedSubmissions = onLoadSheetCsv(data.csvText, label, url);
      if (loadedSubmissions.length > 0) {
        setSelectedId(loadedSubmissions[0].id);
      }

      if (autoEvaluateAfterLoad && loadedSubmissions.length > 0) {
        setIsLoadingSheet(false);
        await runBatchEvaluation(loadedSubmissions);
        return;
      }

      setSaveNotice(
        `Loaded ${loadedSubmissions.length} submission row(s) from Google Sheets.`
      );
    } catch (err: unknown) {
      setSheetError(
        err instanceof Error ? err.message : 'Unable to load Google Sheet.'
      );
    } finally {
      setIsLoadingSheet(false);
    }
  };

  const handleSheetSubmit = (e: FormEvent) => {
    e.preventDefault();
    handleLoadFromGoogleSheet(true);
  };

  const handleSingleDriveAutoEvaluate = async () => {
    if (!activeSubmission) return;
    setIsAutoEvaluatingDrive(true);
    setAiError(null);
    setSaveNotice(null);

    try {
      const outcome = await evaluateStudentFromDrive(activeSubmission);
      if (!outcome.ok) {
        setAiError(outcome.error || 'Drive auto-evaluation failed.');
      } else {
        setSaveNotice(
          'Auto-evaluated directly from Google Drive files. Review and adjust scores if needed.'
        );
      }
    } catch (err: unknown) {
      setAiError(
        err instanceof Error ? err.message : 'Unable to reach evaluation server.'
      );
    } finally {
      setIsAutoEvaluatingDrive(false);
    }
  };

  const handleStopBatch = () => {
    batchCancelRef.current = true;
  };

  const handleScoreChange = (key: keyof RubricScores, rawValue: string) => {
    if (!activeSubmission) return;
    let nextVal: number | '' = '';
    if (rawValue !== '') {
      const parsed = Math.max(0, Math.min(10, Math.round(Number(rawValue))));
      nextVal = Number.isFinite(parsed) ? parsed : 0;
    }

    const updatedScores: RubricScores = {
      ...activeSubmission.scores,
      [key]: nextVal,
    };

    const total =
      (Number(updatedScores.problemDefinition) || 0) +
      (Number(updatedScores.environmentalDescription) || 0) +
      (Number(updatedScores.methodology) || 0) +
      (Number(updatedScores.result) || 0) +
      (Number(updatedScores.simulatorDemo) || 0);

    onUpdateSubmission({
      ...activeSubmission,
      scores: updatedScores,
      total,
    });
  };

  const handleRemarksChange = (remarks: string) => {
    if (!activeSubmission) return;
    onUpdateSubmission({
      ...activeSubmission,
      remarks,
    });
  };

  const handleSaveAndNext = () => {
    if (!activeSubmission) return;
    const finalizedScores: RubricScores = {
      problemDefinition: Number(activeSubmission.scores.problemDefinition) || 0,
      environmentalDescription:
        Number(activeSubmission.scores.environmentalDescription) || 0,
      methodology: Number(activeSubmission.scores.methodology) || 0,
      result: Number(activeSubmission.scores.result) || 0,
      simulatorDemo: Number(activeSubmission.scores.simulatorDemo) || 0,
    };

    const total =
      Number(finalizedScores.problemDefinition) +
      Number(finalizedScores.environmentalDescription) +
      Number(finalizedScores.methodology) +
      Number(finalizedScores.result) +
      Number(finalizedScores.simulatorDemo);

    onUpdateSubmission({
      ...activeSubmission,
      scores: finalizedScores,
      total,
      status: 'Evaluated',
      originalError: undefined,
    });

    if (activeIndex >= 0 && activeIndex < submissions.length - 1) {
      handleSelectStudent(submissions[activeIndex + 1].id);
    } else {
      setSaveNotice('Saved final student evaluation.');
      setTimeout(() => setSaveNotice(null), 2500);
    }
  };

  const handleResetRow = () => {
    if (!activeSubmission) return;
    onUpdateSubmission({
      ...activeSubmission,
      scores: {
        problemDefinition: '',
        environmentalDescription: '',
        methodology: '',
        result: '',
        simulatorDemo: '',
      },
      total: 0,
      remarks: '',
      status: 'Pending',
    });
    setSaveNotice('Row reset to Pending.');
    setTimeout(() => setSaveNotice(null), 2000);
  };

  const handleAttachmentUpload = async (
    e: ChangeEvent<HTMLInputElement>,
    kind: 'doc' | 'media'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 18 * 1024 * 1024) {
      setAiError('File exceeds 18 MB upload limit for browser-to-server transfer.');
      e.target.value = '';
      return;
    }

    setAiError(null);
    if (kind === 'doc' && file.type.startsWith('text/')) {
      const text = await file.text();
      setDocTextInput(text.slice(0, 25000));
      setAttachedDoc(null);
      e.target.value = '';
      return;
    }

    const base64Data = await fileToBase64(file);
    const payload: AttachedFileState = {
      fileName: file.name,
      mimeType: file.type || (kind === 'doc' ? 'application/pdf' : 'video/mp4'),
      base64Data,
      sizeLabel: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
    };

    if (kind === 'doc') {
      setAttachedDoc(payload);
    } else {
      setAttachedMedia(payload);
    }
    e.target.value = '';
  };

  const handleAiDraft = async () => {
    if (!activeSubmission) return;
    setIsDraftingAi(true);
    setAiError(null);

    try {
      const { ok, data } = await fetchApiJson<{
        problem_definition?: number;
        environmental_description?: number;
        methodology?: number;
        result?: number;
        simulator_demo?: number;
        total?: number;
        remarks?: string;
      }>('/api/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: activeSubmission.name,
          registerNumber: activeSubmission.registerNumber,
          specialization: activeSubmission.specialization,
          documentText: docTextInput,
          videoTranscript: videoTranscriptInput,
          attachedDocument: attachedDoc
            ? {
                fileName: attachedDoc.fileName,
                mimeType: attachedDoc.mimeType,
                base64Data: attachedDoc.base64Data,
              }
            : null,
          attachedMedia: attachedMedia
            ? {
                fileName: attachedMedia.fileName,
                mimeType: attachedMedia.mimeType,
                base64Data: attachedMedia.base64Data,
              }
            : null,
        }),
      });

      if (!ok) {
        throw new Error(data.error || 'AI evaluation failed.');
      }

      onUpdateSubmission({
        ...activeSubmission,
        scores: {
          problemDefinition: Number(data.problem_definition) || 0,
          environmentalDescription: Number(data.environmental_description) || 0,
          methodology: Number(data.methodology) || 0,
          result: Number(data.result) || 0,
          simulatorDemo: Number(data.simulator_demo) || 0,
        },
        total: Number(data.total) || 0,
        remarks: data.remarks || '',
        status: 'Auto-Evaluated',
        originalError: undefined,
      });
      setSaveNotice('AI draft scores populated. Review and click Save & Next to confirm.');
    } catch (err: unknown) {
      setAiError(
        err instanceof Error ? err.message : 'Unable to complete AI rubric draft.'
      );
    } finally {
      setIsDraftingAi(false);
    }
  };

  const docViewUrl = activeSubmission
    ? getDriveViewUrl(activeSubmission.docUrl)
    : null;
  const docPreviewUrl = activeSubmission
    ? getDrivePreviewUrl(activeSubmission.docUrl)
    : null;
  const videoViewUrl = activeSubmission
    ? getDriveViewUrl(activeSubmission.videoUrl)
    : null;
  const videoPreviewUrl = activeSubmission
    ? getDrivePreviewUrl(activeSubmission.videoUrl)
    : null;

  return (
    <section className="mx-auto max-w-[1440px] px-6 py-6">
      {/* Header & Action Controls */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            MCA CIA 2 Submission Queue
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Source: {sourceLabel}</span>
            <span aria-hidden="true">·</span>
            <span>50-Mark DCN Rubric</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setBatchProgress(null);
              setSheetError(null);
              onResetDefault();
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reload Sample Sheet</span>
          </button>

          {batchProgress?.running ? (
            <button
              type="button"
              onClick={handleStopBatch}
              className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-800 whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                Stop ({batchProgress.current}/{batchProgress.total})
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={stats.needsAttention === 0 || isLoadingSheet}
              onClick={() => runBatchEvaluation(submissions)}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Auto-Evaluate All Pending</span>
            </button>
          )}
        </div>
      </div>

      {/* Google Sheet Link Loader */}
      <form
        onSubmit={handleSheetSubmit}
        className="mb-6 rounded-xl border border-slate-200 bg-white p-4"
      >
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Link2
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="url"
              value={sheetUrlInput}
              onChange={(e) => setSheetUrlInput(e.target.value)}
              placeholder="Paste Google Sheet link (e.g. https://docs.google.com/spreadsheets/d/.../edit)"
              aria-label="Google Sheet Link"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={isLoadingSheet || Boolean(batchProgress?.running)}
              onClick={() => handleLoadFromGoogleSheet(false)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isLoadingSheet ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              <span>Load Sheet</span>
            </button>
            <button
              type="submit"
              disabled={isLoadingSheet || Boolean(batchProgress?.running)}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isLoadingSheet ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Load & Auto-Evaluate</span>
            </button>
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Ensure your Google Sheet and linked Drive submission files have sharing set to <span className="font-medium text-slate-700">Anyone with the link (Viewer)</span> so rows and submissions can be read automatically.
        </p>
        {sheetError && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>{sheetError}</span>
          </div>
        )}
      </form>

      {batchProgress && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5 text-slate-800">
            {batchProgress.running ? (
              <Loader2 className="h-4 w-4 animate-spin text-blue-700" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            )}
            <span className="font-semibold">
              {batchProgress.running
                ? `Evaluating row ${batchProgress.current} of ${batchProgress.total} from Drive links...`
                : 'Batch Drive evaluation finished.'}
            </span>
          </div>
          <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
            <span className="text-emerald-700">
              Evaluated: {batchProgress.succeeded}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-red-700">
              Restricted / Unreachable: {batchProgress.blocked}
            </span>
          </div>
        </div>
      )}

      {detectedOverwrittenHeader && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div className="leading-relaxed">
            <span className="font-semibold">Recovered shifted sheet columns:</span>{' '}
            Your sheet had Case Study Document Drive links in Column G even though its header was overwritten with <span className="font-mono">Problem Definition (10)</span>. Both Drive files have been mapped cleanly for each student, and exporting CSV will restore Column G and place grades in Columns H–O.
          </div>
        </div>
      )}

      {/* 4-Metric Summary Strip */}
      <div className="mb-6 grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white md:grid-cols-4 md:divide-x md:divide-y-0">
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Total Submissions</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.totalCount}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Evaluated</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {stats.evaluatedCount}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Pending / Failed</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {stats.needsAttention}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Evaluated Average</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.avgScore}
            <span className="ml-1 text-xs font-normal text-slate-500">/ 50</span>
          </div>
        </div>
      </div>

      {/* Master-Detail Workbench */}
      {submissions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900">
            No student rows loaded
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Paste a Google Sheets link above or reload the sample responses sheet.
          </p>
          <button
            type="button"
            onClick={onResetDefault}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Load Sample Sheet
          </button>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left Queue */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-5">
            <div className="border-b border-slate-200 p-4">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search student, register no, specialization..."
                  aria-label="Search student submissions"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="mt-3 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(['All', 'Failed', 'Pending', 'Evaluated'] as StatusFilter[]).map(
                  (filter) => (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setStatusFilter(filter)}
                      className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        statusFilter === filter
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {filter}
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="max-h-[680px] divide-y divide-slate-100 overflow-y-auto">
              {filteredSubmissions.length === 0 ? (
                <div className="px-4 py-10 text-center text-xs text-slate-500">
                  No submissions match your current search or filter.
                </div>
              ) : (
                filteredSubmissions.map((student) => {
                  const isSelected = activeSubmission?.id === student.id;
                  return (
                    <button
                      key={student.id}
                      type="button"
                      onClick={() => handleSelectStudent(student.id)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-blue-50/70'
                          : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-900">
                          {student.name}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-500">
                          <span className="font-mono tabular-nums">
                            {student.registerNumber || 'No Reg No'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{student.specialization}</span>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <StatusDisplay status={student.status} />
                        <span className="font-mono text-xs font-medium text-slate-700 tabular-nums">
                          {student.total} / 50
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Evaluation Detail */}
          {activeSubmission && (
            <div className="space-y-6 lg:col-span-7">
              {/* Student Header & Submission Files */}
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex items-center gap-3">
                      <h2 className="font-display text-xl font-bold text-slate-900">
                        {activeSubmission.name}
                      </h2>
                      <StatusDisplay status={activeSubmission.status} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono text-slate-700 tabular-nums">
                        {activeSubmission.registerNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeSubmission.specialization}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Row {activeSubmission.rowNumber}
                      </span>
                      {activeSubmission.timestamp && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {activeSubmission.timestamp}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isAutoEvaluatingDrive || Boolean(batchProgress?.running)}
                      onClick={handleSingleDriveAutoEvaluate}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      {isAutoEvaluatingDrive ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Evaluating...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Auto-Evaluate Drive Links</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={activeIndex <= 0}
                      onClick={() =>
                        activeIndex > 0 &&
                        handleSelectStudent(submissions[activeIndex - 1].id)
                      }
                      aria-label="Previous student"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <span className="font-mono text-xs text-slate-600 tabular-nums">
                      {activeIndex + 1} / {submissions.length}
                    </span>
                    <button
                      type="button"
                      disabled={activeIndex >= submissions.length - 1}
                      onClick={() =>
                        activeIndex < submissions.length - 1 &&
                        handleSelectStudent(submissions[activeIndex + 1].id)
                      }
                      aria-label="Next student"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {(aiError ||
                  (activeSubmission.originalError &&
                    activeSubmission.status === 'Failed')) && (
                  <div className="mt-4 space-y-2.5 rounded-lg border border-red-200 bg-red-50/70 p-3.5 text-xs text-red-900">
                    <div>
                      <span className="font-semibold">Evaluation issue:</span>{' '}
                      <span className="font-mono break-words">
                        {aiError || activeSubmission.originalError}
                      </span>
                    </div>
                    {(aiError || activeSubmission.originalError || '').includes(
                      'restricted'
                    ) && (
                      <div className="border-t border-red-200/80 pt-2 text-slate-800">
                        <p className="leading-relaxed text-slate-700">
                          These Google Drive files are set to Restricted. In Google Drive, set sharing on your Form uploads folder to <span className="font-semibold">Anyone with the link (Viewer)</span> and click <span className="font-semibold">Auto-Evaluate Drive Links</span>, or switch to <span className="font-semibold">Upload / Paste Files</span> below.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Evidence Tabs */}
                <div className="mt-5 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setEvidenceTab('doc')}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      evidenceTab === 'doc'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Case Study Document</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEvidenceTab('video')}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      evidenceTab === 'video'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Video className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Simulator Recording</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEvidenceTab('ai')}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      evidenceTab === 'ai'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Upload / Paste Files</span>
                  </button>
                </div>

                {/* Evidence Panel Content */}
                {evidenceTab === 'doc' && (
                  <div className="mt-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900">
                          Case Study Document Link
                        </div>
                        <div className="mt-0.5 truncate font-mono text-xs text-slate-500">
                          {activeSubmission.docUrl || 'No document URL provided'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {docPreviewUrl && (
                          <button
                            type="button"
                            onClick={() => setShowDocPreview((v) => !v)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                          >
                            {showDocPreview ? 'Hide Preview' : 'Inline Preview'}
                          </button>
                        )}
                        {docViewUrl && (
                          <a
                            href={docViewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                          >
                            <span>Open in Drive</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>

                    {showDocPreview && docPreviewUrl && (
                      <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                        <iframe
                          title={`${activeSubmission.name} Case Study Document`}
                          src={docPreviewUrl}
                          className="h-[360px] w-full"
                        />
                      </div>
                    )}
                  </div>
                )}

                {evidenceTab === 'video' && (
                  <div className="mt-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900">
                          Simulator Screen Recording
                        </div>
                        <div className="mt-0.5 truncate font-mono text-xs text-slate-500">
                          {activeSubmission.videoUrl || 'No video URL provided'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {videoPreviewUrl && (
                          <button
                            type="button"
                            onClick={() => setShowVideoPreview((v) => !v)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                          >
                            {showVideoPreview ? 'Hide Player' : 'Inline Player'}
                          </button>
                        )}
                        {videoViewUrl && (
                          <a
                            href={videoViewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                          >
                            <span>Open in Drive</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>

                    {showVideoPreview && videoPreviewUrl && (
                      <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                        <iframe
                          title={`${activeSubmission.name} Simulator Recording`}
                          src={videoPreviewUrl}
                          className="h-[360px] w-full"
                          allow="autoplay"
                        />
                      </div>
                    )}
                  </div>
                )}

                {evidenceTab === 'ai' && (
                  <div className="mt-4 space-y-4">
                    <p className="text-xs leading-relaxed text-slate-600">
                      Fallback for restricted Drive links: attach this student’s PDF/DOCX or recording directly, or paste extracted text, to run AI rubric grading.
                    </p>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs hover:border-blue-500 hover:bg-blue-50/40">
                        <span className="truncate font-medium text-slate-700">
                          {attachedDoc
                            ? `${attachedDoc.fileName} (${attachedDoc.sizeLabel})`
                            : 'Attach Case Study PDF / DOCX / TXT'}
                        </span>
                        <Upload className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                        <input
                          type="file"
                          accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg"
                          onChange={(e) => handleAttachmentUpload(e, 'doc')}
                          className="hidden"
                        />
                      </label>

                      <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs hover:border-blue-500 hover:bg-blue-50/40">
                        <span className="truncate font-medium text-slate-700">
                          {attachedMedia
                            ? `${attachedMedia.fileName} (${attachedMedia.sizeLabel})`
                            : 'Attach Simulator Audio / Video (<18MB)'}
                        </span>
                        <Upload className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                        <input
                          type="file"
                          accept="video/*,audio/*"
                          onChange={(e) => handleAttachmentUpload(e, 'media')}
                          className="hidden"
                        />
                      </label>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="doc-text-input"
                          className="block text-xs font-medium text-slate-700"
                        >
                          Case Study Text (optional if file attached)
                        </label>
                        <textarea
                          id="doc-text-input"
                          rows={4}
                          value={docTextInput}
                          onChange={(e) => setDocTextInput(e.target.value)}
                          placeholder="Paste problem definition, IP addressing plan, configuration steps, and ping/traceroute outputs..."
                          className="mt-1.5 w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="video-transcript-input"
                          className="block text-xs font-medium text-slate-700"
                        >
                          Simulator Walkthrough Notes / Transcript
                        </label>
                        <textarea
                          id="video-transcript-input"
                          rows={4}
                          value={videoTranscriptInput}
                          onChange={(e) => setVideoTranscriptInput(e.target.value)}
                          placeholder="Paste spoken walkthrough transcript or observations from watching the simulator demo..."
                          className="mt-1.5 w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isDraftingAi}
                        onClick={handleAiDraft}
                        className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
                      >
                        {isDraftingAi ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>Drafting Scores...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Draft Rubric Scores with AI</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 50-Mark Rubric Scoring Form */}
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    50-Mark Rubric Assessment
                  </h3>
                  <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {activeSubmission.total}
                    <span className="ml-1 text-xs font-normal text-slate-500">/ 50</span>
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  {RUBRIC_CRITERIA.map((criterion, idx) => {
                    const rawVal = activeSubmission.scores[criterion.key];
                    const sliderVal = rawVal === '' ? 0 : Number(rawVal);

                    return (
                      <div key={criterion.key} className="py-4">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="max-w-md">
                            <label
                              htmlFor={`score-${criterion.key}`}
                              className="text-sm font-semibold text-slate-900"
                            >
                              0{idx + 1}. {criterion.label}
                            </label>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {criterion.description}
                            </p>
                          </div>

                          <div className="flex items-center gap-3">
                            <input
                              type="range"
                              min={0}
                              max={criterion.maxMarks}
                              step={1}
                              value={sliderVal}
                              onChange={(e) =>
                                handleScoreChange(criterion.key, e.target.value)
                              }
                              aria-label={`${criterion.label} slider`}
                              className="h-1.5 w-28 cursor-pointer accent-blue-700"
                            />
                            <div className="flex items-center gap-1">
                              <input
                                id={`score-${criterion.key}`}
                                type="number"
                                min={0}
                                max={criterion.maxMarks}
                                value={rawVal}
                                placeholder="0"
                                onChange={(e) =>
                                  handleScoreChange(criterion.key, e.target.value)
                                }
                                className="w-14 rounded-lg border border-slate-300 px-2 py-1.5 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                              />
                              <span className="font-mono text-xs text-slate-500">
                                /{criterion.maxMarks}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-2 border-t border-slate-100 pt-4">
                  <label
                    htmlFor="faculty-remarks"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Faculty Remarks
                  </label>
                  <textarea
                    id="faculty-remarks"
                    rows={3}
                    value={activeSubmission.remarks}
                    onChange={(e) => handleRemarksChange(e.target.value)}
                    placeholder="Enter concise feedback on topology, subnetting, protocol configuration, and simulator walkthrough..."
                    className="mt-1.5 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                {saveNotice && (
                  <p className="mt-3 text-xs font-medium text-emerald-700">
                    {saveNotice}
                  </p>
                )}

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleResetRow}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    Reset Row to Pending
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveAndNext}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
                  >
                    <span>
                      {activeIndex < submissions.length - 1
                        ? 'Save & Next Student'
                        : 'Save Evaluation'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
