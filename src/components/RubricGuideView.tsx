import { FormEvent, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Plus,
  Trash2,
} from 'lucide-react';
import { createBlankCriterion, getSubjectMaxMarks } from '../lib/subjects';
import { RubricCriterion, SubjectConfig } from '../types';

interface RubricGuideViewProps {
  subjects: SubjectConfig[];
  activeSubjectId: string;
  onSelectSubject: (subjectId: string) => void;
  onSaveSubject: (updated: SubjectConfig) => void;
  onCreateSubject: (newSubject: SubjectConfig) => void;
  onDeleteSubject: (subjectId: string) => void;
}

export function RubricGuideView({
  subjects,
  activeSubjectId,
  onSelectSubject,
  onSaveSubject,
  onCreateSubject,
  onDeleteSubject,
}: RubricGuideViewProps) {
  const activeSubject =
    subjects.find((s) => s.id === activeSubjectId) ?? subjects[0];

  const [isCreating, setIsCreating] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newAssessmentTitle, setNewAssessmentTitle] = useState('CIA 2 Assessment');
  const [newEvaluatorRole, setNewEvaluatorRole] = useState('');
  const [cloneFromId, setCloneFromId] = useState<string>(activeSubject?.id || '');

  const [expandedBandsId, setExpandedBandsId] = useState<string | null>(null);
  const [confirmDeleteSubject, setConfirmDeleteSubject] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  if (!activeSubject) return null;

  const totalMaxMarks = getSubjectMaxMarks(activeSubject);

  const handleFieldChange = (
    field: keyof Pick<
      SubjectConfig,
      'code' | 'name' | 'assessmentTitle' | 'evaluatorRole'
    >,
    value: string
  ) => {
    onSaveSubject({
      ...activeSubject,
      [field]: value,
    });
  };

  const handleCriterionChange = (
    criterionId: string,
    patch: Partial<RubricCriterion>
  ) => {
    const nextCriteria = activeSubject.criteria.map((c) =>
      c.id === criterionId ? { ...c, ...patch } : c
    );
    onSaveSubject({
      ...activeSubject,
      criteria: nextCriteria,
    });
  };

  const handleBandChange = (
    criterionId: string,
    bandKey: 'exemplary' | 'proficient' | 'satisfactory' | 'needsWork',
    value: string
  ) => {
    const nextCriteria = activeSubject.criteria.map((c) => {
      if (c.id !== criterionId) return c;
      return {
        ...c,
        bands: {
          exemplary: c.bands?.exemplary ?? '',
          proficient: c.bands?.proficient ?? '',
          satisfactory: c.bands?.satisfactory ?? '',
          needsWork: c.bands?.needsWork ?? '',
          [bandKey]: value,
        },
      };
    });
    onSaveSubject({
      ...activeSubject,
      criteria: nextCriteria,
    });
  };

  const handleAddCriterion = () => {
    const next = createBlankCriterion(activeSubject.criteria.length);
    onSaveSubject({
      ...activeSubject,
      criteria: [...activeSubject.criteria, next],
    });
    setSavedNotice('Added new criterion.');
    setTimeout(() => setSavedNotice(null), 2000);
  };

  const handleMoveCriterion = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= activeSubject.criteria.length) return;
    const copy = [...activeSubject.criteria];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    onSaveSubject({
      ...activeSubject,
      criteria: copy,
    });
  };

  const handleRemoveCriterion = (criterionId: string) => {
    if (activeSubject.criteria.length <= 1) return;
    onSaveSubject({
      ...activeSubject,
      criteria: activeSubject.criteria.filter((c) => c.id !== criterionId),
    });
  };

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    const cleanCode = newCode.trim().toUpperCase() || cleanName.slice(0, 6).toUpperCase();
    if (!cleanName) return;

    const templateSubject = subjects.find((s) => s.id === cloneFromId);
    const clonedCriteria: RubricCriterion[] = templateSubject
      ? templateSubject.criteria.map((c, idx) => ({
          ...c,
          id: `${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '')}_${Date.now()}_${idx}`,
          bands: c.bands ? { ...c.bands } : undefined,
        }))
      : [createBlankCriterion(0), createBlankCriterion(1), createBlankCriterion(2)];

    const created: SubjectConfig = {
      id: `subj-${Date.now()}`,
      code: cleanCode,
      name: cleanName,
      assessmentTitle: newAssessmentTitle.trim() || 'CIA 2 Assessment',
      evaluatorRole:
        newEvaluatorRole.trim() ||
        `Professor evaluating a postgraduate ${cleanName} (${
          newAssessmentTitle.trim() || 'CIA 2 Assessment'
        }) submission`,
      criteria: clonedCriteria,
    };

    onCreateSubject(created);
    setNewCode('');
    setNewName('');
    setNewAssessmentTitle('CIA 2 Assessment');
    setNewEvaluatorRole('');
    setIsCreating(false);
    setSavedNotice(`Created subject "${created.name}".`);
    setTimeout(() => setSavedNotice(null), 2500);
  };

  return (
    <section className="mx-auto max-w-[1440px] px-6 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Subjects & Grading Rubrics
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Create subjects, customize evaluation criteria and mark weights, and tailor AI grading instructions per course.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCloneFromId(activeSubject.id);
            setIsCreating((v) => !v);
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isCreating ? 'Cancel New Subject' : 'Add Subject'}</span>
        </button>
      </div>

      {/* Add Subject Form */}
      {isCreating && (
        <form
          onSubmit={handleCreateSubmit}
          className="mb-8 rounded-xl border border-blue-200 bg-white p-6"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            Create New Subject
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="new-subj-code"
                className="block text-xs font-semibold text-slate-700"
              >
                Subject Code
              </label>
              <input
                id="new-subj-code"
                type="text"
                required
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="e.g. CC, BDA, OS"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="new-subj-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Subject Name
              </label>
              <input
                id="new-subj-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Cloud Computing Architecture"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="new-subj-assessment"
                className="block text-xs font-semibold text-slate-700"
              >
                Assessment Title
              </label>
              <input
                id="new-subj-assessment"
                type="text"
                value={newAssessmentTitle}
                onChange={(e) => setNewAssessmentTitle(e.target.value)}
                placeholder="e.g. MCA CIA 2 Case Study"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="new-subj-clone"
                className="block text-xs font-semibold text-slate-700"
              >
                Initialize Rubric From
              </label>
              <select
                id="new-subj-clone"
                value={cloneFromId}
                onChange={(e) => setCloneFromId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    Clone {s.code} — {s.name} ({s.criteria.length} criteria)
                  </option>
                ))}
                <option value="">Start with 3 blank criteria</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="new-subj-role"
                className="block text-xs font-semibold text-slate-700"
              >
                AI Evaluator Context (optional)
              </label>
              <input
                id="new-subj-role"
                type="text"
                value={newEvaluatorRole}
                onChange={(e) => setNewEvaluatorRole(e.target.value)}
                placeholder="e.g. MCA Professor grading AWS/Docker cloud architecture labs"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsCreating(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Create Subject</span>
            </button>
          </div>
        </form>
      )}

      {/* Subject Switcher Tabs */}
      <div className="mb-6 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2">
        {subjects.map((subj) => {
          const isSelected = subj.id === activeSubject.id;
          const subjMax = getSubjectMaxMarks(subj);
          return (
            <button
              key={subj.id}
              type="button"
              onClick={() => {
                setConfirmDeleteSubject(false);
                onSelectSubject(subj.id);
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span>{subj.code}</span>
              <span className="mx-1.5 opacity-60" aria-hidden="true">·</span>
              <span>{subj.name}</span>
              <span className="ml-2 font-mono opacity-80 tabular-nums">
                ({subjMax})
              </span>
            </button>
          );
        })}
      </div>

      {/* Subject Details Editor */}
      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Subject Configuration
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Changes save automatically and immediately update the grading panel and AI rubric prompt.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
              Total Marks: {totalMaxMarks}
            </span>
            {subjects.length > 1 && (
              confirmDeleteSubject ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteSubject(activeSubject.id);
                      setConfirmDeleteSubject(false);
                    }}
                    className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSubject(false)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSubject(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete Subject</span>
                </button>
              )
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="edit-subj-code"
              className="block text-xs font-semibold text-slate-700"
            >
              Code
            </label>
            <input
              id="edit-subj-code"
              type="text"
              value={activeSubject.code}
              onChange={(e) => handleFieldChange('code', e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="edit-subj-name"
              className="block text-xs font-semibold text-slate-700"
            >
              Subject Name
            </label>
            <input
              id="edit-subj-name"
              type="text"
              value={activeSubject.name}
              onChange={(e) => handleFieldChange('name', e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="edit-subj-assessment"
              className="block text-xs font-semibold text-slate-700"
            >
              Assessment Title
            </label>
            <input
              id="edit-subj-assessment"
              type="text"
              value={activeSubject.assessmentTitle}
              onChange={(e) => handleFieldChange('assessmentTitle', e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4">
          <label
            htmlFor="edit-subj-role"
            className="block text-xs font-semibold text-slate-700"
          >
            AI Evaluator Context
          </label>
          <input
            id="edit-subj-role"
            type="text"
            value={activeSubject.evaluatorRole}
            onChange={(e) => handleFieldChange('evaluatorRole', e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Rubric Criteria List Editor */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Rubric Criteria ({activeSubject.criteria.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Edit criterion titles, mark allocations, and grading guidance used by both faculty and AI evaluation.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {savedNotice && (
              <span className="text-xs font-medium text-emerald-700">
                {savedNotice}
              </span>
            )}
            <button
              type="button"
              onClick={handleAddCriterion}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Criterion</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-200">
          {activeSubject.criteria.map((criterion, index) => {
            const isBandsOpen = expandedBandsId === criterion.id;
            return (
              <div key={criterion.id} className="p-6">
                <div className="grid gap-4 lg:grid-cols-12 lg:items-start">
                  <div className="lg:col-span-4">
                    <label className="block text-xs font-semibold text-slate-700">
                      0{index + 1}. Criterion Title
                    </label>
                    <input
                      type="text"
                      value={criterion.label}
                      onChange={(e) =>
                        handleCriterionChange(criterion.id, {
                          label: e.target.value,
                        })
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div className="lg:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Max Marks
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={criterion.maxMarks}
                      onChange={(e) => {
                        const parsed = Math.max(
                          1,
                          Math.min(100, Math.round(Number(e.target.value) || 1))
                        );
                        handleCriterionChange(criterion.id, {
                          maxMarks: parsed,
                        });
                      }}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div className="lg:col-span-4">
                    <label className="block text-xs font-semibold text-slate-700">
                      Grading Description
                    </label>
                    <input
                      type="text"
                      value={criterion.description}
                      onChange={(e) =>
                        handleCriterionChange(criterion.id, {
                          description: e.target.value,
                        })
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-1.5 lg:col-span-2 lg:pt-6">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => handleMoveCriterion(index, -1)}
                      aria-label={`Move ${criterion.label} up`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={index === activeSubject.criteria.length - 1}
                      onClick={() => handleMoveCriterion(index, 1)}
                      aria-label={`Move ${criterion.label} down`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={activeSubject.criteria.length <= 1}
                      onClick={() => handleRemoveCriterion(criterion.id)}
                      aria-label={`Delete ${criterion.label}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedBandsId(isBandsOpen ? null : criterion.id)
                    }
                    className="text-xs font-medium text-blue-700 hover:underline"
                  >
                    {isBandsOpen
                      ? 'Hide performance level descriptors'
                      : 'Edit performance level descriptors (Exemplary / Proficient / Satisfactory / Needs Work)'}
                  </button>

                  {isBandsOpen && (
                    <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Exemplary (90–100%)
                        </label>
                        <textarea
                          rows={2}
                          value={criterion.bands?.exemplary ?? ''}
                          onChange={(e) =>
                            handleBandChange(criterion.id, 'exemplary', e.target.value)
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Proficient (70–89%)
                        </label>
                        <textarea
                          rows={2}
                          value={criterion.bands?.proficient ?? ''}
                          onChange={(e) =>
                            handleBandChange(criterion.id, 'proficient', e.target.value)
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Satisfactory (40–69%)
                        </label>
                        <textarea
                          rows={2}
                          value={criterion.bands?.satisfactory ?? ''}
                          onChange={(e) =>
                            handleBandChange(
                              criterion.id,
                              'satisfactory',
                              e.target.value
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Needs Work (0–39%)
                        </label>
                        <textarea
                          rows={2}
                          value={criterion.bands?.needsWork ?? ''}
                          onChange={(e) =>
                            handleBandChange(criterion.id, 'needsWork', e.target.value)
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
