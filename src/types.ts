export type EvaluationStatus = 'Pending' | 'Evaluated' | 'Auto-Evaluated' | 'Failed';

export interface RubricBandDetail {
  exemplary: string;
  proficient: string;
  satisfactory: string;
  needsWork: string;
}

export interface RubricCriterion {
  id: string;
  label: string;
  maxMarks: number;
  description: string;
  bands?: RubricBandDetail;
}

export interface SubjectConfig {
  id: string;
  code: string;
  name: string;
  assessmentTitle: string;
  evaluatorRole: string;
  criteria: RubricCriterion[];
}

export interface StudentSubmission {
  id: string;
  rowNumber: number;
  timestamp: string;
  name: string;
  registerNumber: string;
  specialization: string;
  videoUrl: string;
  docUrl: string;
  scores: Record<string, number | ''>;
  total: number;
  remarks: string;
  status: EvaluationStatus;
  originalError?: string;
}

export interface ParseResult {
  submissions: StudentSubmission[];
  detectedOverwrittenHeader: boolean;
  sourceLabel: string;
}

export interface SubjectWorkspaceState {
  sheetUrl: string;
  parseResult: ParseResult;
}
