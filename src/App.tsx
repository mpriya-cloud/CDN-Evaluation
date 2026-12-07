import { useCallback, useEffect, useState } from 'react';
import { RubricGuideView } from './components/RubricGuideView';
import { SubmissionsWorkbench } from './components/SubmissionsWorkbench';
import { ActiveTab, TopBar } from './components/TopBar';
import {
  computeSubmissionTotal,
  exportSubmissionsToCsv,
  parseSubmissionsCsv,
} from './lib/csv';
import { DEFAULT_SUBJECTS } from './lib/subjects';
import {
  ParseResult,
  StudentSubmission,
  SubjectConfig,
  SubjectWorkspaceState,
} from './types';

const MULTI_STORAGE_KEY = 'ca2_evaluator_multi_subject_v1';
const LEGACY_STORAGE_KEY = 'ca2_dcn_evaluator_state_v2';
const LEGACY_SHEET_URL_KEY = 'ca2_dcn_sheet_url_v1';
const DEFAULT_ASSET_URL = `${import.meta.env.BASE_URL}assets/aistudio/MCA_CIA_2__Responses__ba35b53f`;

interface PersistedAppState {
  subjects: SubjectConfig[];
  activeSubjectId: string;
  workspacesBySubject: Record<string, SubjectWorkspaceState>;
}

function createEmptyWorkspace(sourceLabel = 'No sheet loaded'): SubjectWorkspaceState {
  return {
    sheetUrl: '',
    parseResult: {
      submissions: [],
      detectedOverwrittenHeader: false,
      sourceLabel,
    },
  };
}

function saveAppState(state: PersistedAppState) {
  try {
    localStorage.setItem(MULTI_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('submissions');
  const [subjects, setSubjects] = useState<SubjectConfig[]>(DEFAULT_SUBJECTS);
  const [activeSubjectId, setActiveSubjectId] = useState<string>(DEFAULT_SUBJECTS[0].id);
  const [workspacesBySubject, setWorkspacesBySubject] = useState<
    Record<string, SubjectWorkspaceState>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const activeSubject =
    subjects.find((s) => s.id === activeSubjectId) ?? subjects[0];
  const activeWorkspace =
    workspacesBySubject[activeSubject.id] ?? createEmptyWorkspace();

  const loadDefaultDcnSheet = useCallback(async (clearSaved = false) => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(DEFAULT_ASSET_URL);
      if (!res.ok) {
        throw new Error(`Unable to load attached responses sheet (${res.status}).`);
      }
      const csvText = await res.text();
      const dcnSubject = DEFAULT_SUBJECTS[0];
      const parsed = parseSubmissionsCsv(
        csvText,
        'MCA_CIA_2__Responses',
        dcnSubject.criteria
      );

      let nextSubjectsForSave = DEFAULT_SUBJECTS;
      setSubjects((prev) => {
        nextSubjectsForSave = clearSaved ? DEFAULT_SUBJECTS : prev;
        return nextSubjectsForSave;
      });
      setActiveSubjectId(dcnSubject.id);
      setWorkspacesBySubject((prev) => {
        const nextWorkspaces: Record<string, SubjectWorkspaceState> = {
          ...(clearSaved ? {} : prev),
          [dcnSubject.id]: {
            sheetUrl: clearSaved ? '' : prev[dcnSubject.id]?.sheetUrl || '',
            parseResult: parsed,
          },
        };
        saveAppState({
          subjects: nextSubjectsForSave,
          activeSubjectId: dcnSubject.id,
          workspacesBySubject: nextWorkspaces,
        });
        return nextWorkspaces;
      });
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load default CSV.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const savedMulti = localStorage.getItem(MULTI_STORAGE_KEY);
    if (savedMulti) {
      try {
        const parsed = JSON.parse(savedMulti) as PersistedAppState;
        if (
          Array.isArray(parsed.subjects) &&
          parsed.subjects.length > 0 &&
          parsed.workspacesBySubject
        ) {
          setSubjects(parsed.subjects);
          setActiveSubjectId(
            parsed.subjects.some((s) => s.id === parsed.activeSubjectId)
              ? parsed.activeSubjectId
              : parsed.subjects[0].id
          );
          setWorkspacesBySubject(parsed.workspacesBySubject);
          setIsLoading(false);
          return;
        }
      } catch {
        // Ignore corrupted storage
      }
    }

    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    const legacySheetUrl = localStorage.getItem(LEGACY_SHEET_URL_KEY) || '';
    if (legacyRaw) {
      try {
        const legacyParsed = JSON.parse(legacyRaw) as ParseResult;
        if (
          Array.isArray(legacyParsed.submissions) &&
          legacyParsed.submissions.length > 0
        ) {
          const dcnSubject = DEFAULT_SUBJECTS[0];
          const migratedState: PersistedAppState = {
            subjects: DEFAULT_SUBJECTS,
            activeSubjectId: dcnSubject.id,
            workspacesBySubject: {
              [dcnSubject.id]: {
                sheetUrl: legacySheetUrl,
                parseResult: legacyParsed,
              },
            },
          };
          setSubjects(migratedState.subjects);
          setActiveSubjectId(migratedState.activeSubjectId);
          setWorkspacesBySubject(migratedState.workspacesBySubject);
          saveAppState(migratedState);
          setIsLoading(false);
          return;
        }
      } catch {
        // Fall through to default asset fetch
      }
    }

    loadDefaultDcnSheet(false);
  }, [loadDefaultDcnSheet]);

  const commitState = useCallback(
    (
      nextSubjects: SubjectConfig[],
      nextActiveId: string,
      nextWorkspaces: Record<string, SubjectWorkspaceState>
    ) => {
      setSubjects(nextSubjects);
      setActiveSubjectId(nextActiveId);
      setWorkspacesBySubject(nextWorkspaces);
      saveAppState({
        subjects: nextSubjects,
        activeSubjectId: nextActiveId,
        workspacesBySubject: nextWorkspaces,
      });
    },
    []
  );

  const handleSelectSubject = useCallback(
    (subjectId: string) => {
      if (!subjects.some((s) => s.id === subjectId)) return;
      commitState(subjects, subjectId, workspacesBySubject);
    },
    [subjects, workspacesBySubject, commitState]
  );

  const handleSaveSubject = useCallback(
    (updated: SubjectConfig) => {
      const nextSubjects = subjects.map((s) =>
        s.id === updated.id ? updated : s
      );
      const currentWorkspace =
        workspacesBySubject[updated.id] ?? createEmptyWorkspace();
      const recalculatedSubmissions = currentWorkspace.parseResult.submissions.map(
        (sub) => ({
          ...sub,
          total: computeSubmissionTotal(sub.scores, updated.criteria),
        })
      );
      const nextWorkspaces: Record<string, SubjectWorkspaceState> = {
        ...workspacesBySubject,
        [updated.id]: {
          ...currentWorkspace,
          parseResult: {
            ...currentWorkspace.parseResult,
            submissions: recalculatedSubmissions,
          },
        },
      };
      commitState(nextSubjects, activeSubjectId, nextWorkspaces);
    },
    [subjects, activeSubjectId, workspacesBySubject, commitState]
  );

  const handleCreateSubject = useCallback(
    (newSubject: SubjectConfig) => {
      const nextSubjects = [...subjects, newSubject];
      const nextWorkspaces: Record<string, SubjectWorkspaceState> = {
        ...workspacesBySubject,
        [newSubject.id]: createEmptyWorkspace('Manual / Ready for Sheet'),
      };
      commitState(nextSubjects, newSubject.id, nextWorkspaces);
    },
    [subjects, workspacesBySubject, commitState]
  );

  const handleDeleteSubject = useCallback(
    (subjectId: string) => {
      if (subjects.length <= 1) return;
      const nextSubjects = subjects.filter((s) => s.id !== subjectId);
      const nextWorkspaces = { ...workspacesBySubject };
      delete nextWorkspaces[subjectId];
      const nextActiveId =
        activeSubjectId === subjectId ? nextSubjects[0].id : activeSubjectId;
      commitState(nextSubjects, nextActiveId, nextWorkspaces);
    },
    [subjects, activeSubjectId, workspacesBySubject, commitState]
  );

  const handleUpdateSubmission = useCallback(
    (updated: StudentSubmission) => {
      const ws = workspacesBySubject[activeSubject.id] ?? createEmptyWorkspace();
      const nextWorkspaces: Record<string, SubjectWorkspaceState> = {
        ...workspacesBySubject,
        [activeSubject.id]: {
          ...ws,
          parseResult: {
            ...ws.parseResult,
            submissions: ws.parseResult.submissions.map((item) =>
              item.id === updated.id ? updated : item
            ),
          },
        },
      };
      commitState(subjects, activeSubject.id, nextWorkspaces);
    },
    [activeSubject.id, subjects, workspacesBySubject, commitState]
  );

  const handleAddSubmission = useCallback(
    (draft: Omit<StudentSubmission, 'id' | 'rowNumber'>): StudentSubmission => {
      const ws = workspacesBySubject[activeSubject.id] ?? createEmptyWorkspace();
      const existing = ws.parseResult.submissions;
      const nextRowNumber =
        existing.length > 0
          ? Math.max(...existing.map((s) => s.rowNumber)) + 1
          : 2;

      const created: StudentSubmission = {
        ...draft,
        id: `${draft.registerNumber || 'manual'}-${Date.now()}`,
        rowNumber: nextRowNumber,
      };

      const nextWorkspaces: Record<string, SubjectWorkspaceState> = {
        ...workspacesBySubject,
        [activeSubject.id]: {
          ...ws,
          parseResult: {
            ...ws.parseResult,
            sourceLabel:
              existing.length === 0 ? 'Manual Entry' : ws.parseResult.sourceLabel,
            submissions: [...existing, created],
          },
        },
      };
      commitState(subjects, activeSubject.id, nextWorkspaces);
      return created;
    },
    [activeSubject.id, subjects, workspacesBySubject, commitState]
  );

  const handleLoadSheetCsv = useCallback(
    (csvText: string, sourceLabel: string, sheetUrl: string): StudentSubmission[] => {
      const parsed = parseSubmissionsCsv(
        csvText,
        sourceLabel,
        activeSubject.criteria
      );
      const nextWorkspaces: Record<string, SubjectWorkspaceState> = {
        ...workspacesBySubject,
        [activeSubject.id]: {
          sheetUrl,
          parseResult: parsed,
        },
      };
      commitState(subjects, activeSubject.id, nextWorkspaces);
      setActiveTab('submissions');
      return parsed.submissions;
    },
    [activeSubject, subjects, workspacesBySubject, commitState]
  );

  const handleImportCsv = useCallback(
    (csvText: string, fileName: string): StudentSubmission[] => {
      const parsed = parseSubmissionsCsv(
        csvText,
        `CSV (${fileName})`,
        activeSubject.criteria
      );
      const ws = workspacesBySubject[activeSubject.id] ?? createEmptyWorkspace();
      const nextWorkspaces: Record<string, SubjectWorkspaceState> = {
        ...workspacesBySubject,
        [activeSubject.id]: {
          sheetUrl: ws.sheetUrl,
          parseResult: parsed,
        },
      };
      commitState(subjects, activeSubject.id, nextWorkspaces);
      return parsed.submissions;
    },
    [activeSubject, subjects, workspacesBySubject, commitState]
  );

  const handleResetDefault = useCallback(() => {
    void loadDefaultDcnSheet(false);
  }, [loadDefaultDcnSheet]);

  const handleExportCsv = () => {
    const csv = exportSubmissionsToCsv(
      activeWorkspace.parseResult.submissions,
      activeSubject
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeCode = activeSubject.code.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Subject';
    link.href = url;
    link.download = `${safeCode}_Evaluated_Responses.csv`;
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
                onClick={() => loadDefaultDcnSheet(true)}
                className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Retry Loading Sheet
              </button>
            </div>
          </div>
        ) : activeTab === 'submissions' ? (
          <SubmissionsWorkbench
            subjects={subjects}
            activeSubject={activeSubject}
            onSelectSubject={handleSelectSubject}
            onOpenRubricsTab={() => setActiveTab('rubric')}
            submissions={activeWorkspace.parseResult.submissions}
            sourceLabel={activeWorkspace.parseResult.sourceLabel}
            initialSheetUrl={activeWorkspace.sheetUrl}
            onUpdateSubmission={handleUpdateSubmission}
            onAddSubmission={handleAddSubmission}
            onLoadSheetCsv={handleLoadSheetCsv}
            onImportCsv={handleImportCsv}
            onResetDefault={handleResetDefault}
          />
        ) : (
          <RubricGuideView
            subjects={subjects}
            activeSubjectId={activeSubject.id}
            onSelectSubject={handleSelectSubject}
            onSaveSubject={handleSaveSubject}
            onCreateSubject={handleCreateSubject}
            onDeleteSubject={handleDeleteSubject}
          />
        )}
      </main>
    </div>
  );
}
