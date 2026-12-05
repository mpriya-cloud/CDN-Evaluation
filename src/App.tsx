import { useCallback, useEffect, useState } from 'react';
import { RubricGuideView } from './components/RubricGuideView';
import { SubmissionsWorkbench } from './components/SubmissionsWorkbench';
import { ActiveTab, TopBar } from './components/TopBar';
import { exportSubmissionsToCsv, parseSubmissionsCsv } from './lib/csv';
import { ParseResult, StudentSubmission } from './types';

const STORAGE_KEY = 'ca2_dcn_evaluator_state_v1';
const SHEET_URL_KEY = 'ca2_dcn_sheet_url_v1';
const DEFAULT_ASSET_URL = `${import.meta.env.BASE_URL}assets/aistudio/MCA_CIA_2__Responses__06c7587f`;

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('submissions');
  const [parseState, setParseState] = useState<ParseResult>({
    submissions: [],
    detectedOverwrittenHeader: false,
    sourceLabel: 'MCA_CIA_2__Responses',
  });
  const [savedSheetUrl, setSavedSheetUrl] = useState<string>(
    () => localStorage.getItem(SHEET_URL_KEY) || ''
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadDefaultSheet = useCallback(async (clearSaved = false) => {
    setIsLoading(true);
    setLoadError(null);
    try {
      if (clearSaved) {
        localStorage.removeItem(STORAGE_KEY);
      }
      const res = await fetch(DEFAULT_ASSET_URL);
      if (!res.ok) {
        throw new Error(`Unable to load attached responses sheet (${res.status}).`);
      }
      const csvText = await res.text();
      const parsed = parseSubmissionsCsv(csvText, 'MCA_CIA_2__Responses');
      setParseState(parsed);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load default CSV.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as ParseResult;
        if (Array.isArray(parsed.submissions) && parsed.submissions.length > 0) {
          setParseState(parsed);
          setIsLoading(false);
          return;
        }
      } catch {
        // Ignore corrupted storage and reload from bundled file
      }
    }
    loadDefaultSheet(false);
  }, [loadDefaultSheet]);

  const persistState = useCallback((next: ParseResult) => {
    setParseState(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const handleUpdateSubmission = useCallback((updated: StudentSubmission) => {
    setParseState((prev) => {
      const next: ParseResult = {
        ...prev,
        submissions: prev.submissions.map((item) =>
          item.id === updated.id ? updated : item
        ),
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  }, []);

  const handleLoadSheetCsv = useCallback(
    (csvText: string, sourceLabel: string, sheetUrl: string): StudentSubmission[] => {
      const parsed = parseSubmissionsCsv(csvText, sourceLabel);
      persistState(parsed);
      setSavedSheetUrl(sheetUrl);
      try {
        localStorage.setItem(SHEET_URL_KEY, sheetUrl);
      } catch {
        // Ignore storage errors
      }
      setActiveTab('submissions');
      return parsed.submissions;
    },
    [persistState]
  );

  const handleExportCsv = () => {
    const csv = exportSubmissionsToCsv(parseState.submissions);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'CA2_DCN_Evaluated_Responses.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onExportCsv={handleExportCsv}
      />

      <main>
        {isLoading ? (
          <div className="mx-auto max-w-[1440px] px-6 py-12">
            <div className="space-y-4">
              <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
              <div className="h-24 w-full animate-pulse rounded-xl bg-slate-200" />
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="h-96 animate-pulse rounded-xl bg-slate-200 lg:col-span-5" />
                <div className="h-96 animate-pulse rounded-xl bg-slate-200 lg:col-span-7" />
              </div>
            </div>
          </div>
        ) : loadError ? (
          <div className="mx-auto max-w-[1440px] px-6 py-12">
            <div className="rounded-xl border border-red-200 bg-white p-8 text-center">
              <p className="font-display text-base font-semibold text-slate-900">
                {loadError}
              </p>
              <button
                type="button"
                onClick={() => loadDefaultSheet(true)}
                className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Retry Loading Sheet
              </button>
            </div>
          </div>
        ) : activeTab === 'submissions' ? (
          <SubmissionsWorkbench
            submissions={parseState.submissions}
            detectedOverwrittenHeader={parseState.detectedOverwrittenHeader}
            sourceLabel={parseState.sourceLabel}
            initialSheetUrl={savedSheetUrl}
            onUpdateSubmission={handleUpdateSubmission}
            onLoadSheetCsv={handleLoadSheetCsv}
            onResetDefault={() => loadDefaultSheet(true)}
          />
        ) : (
          <RubricGuideView />
        )}
      </main>
    </div>
  );
}
