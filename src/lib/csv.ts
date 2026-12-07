import {
  EvaluationStatus,
  ParseResult,
  RubricCriterion,
  StudentSubmission,
  SubjectConfig,
} from '../types';
import { DEFAULT_DCN_CRITERIA, getSubjectMaxMarks } from './subjects';

export function extractDriveFileId(url: string): string | null {
  if (!url) return null;
  const match = url.match(/[-\w]{25,}/);
  return match ? match[0] : null;
}

export function getDriveViewUrl(url: string): string | null {
  const id = extractDriveFileId(url);
  return id ? `https://drive.google.com/file/d/${id}/view` : null;
}

export function getDrivePreviewUrl(url: string): string | null {
  const id = extractDriveFileId(url);
  return id ? `https://drive.google.com/file/d/${id}/preview` : null;
}

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentField += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentField);
        currentField = '';
      } else if (char === '\r' && nextChar === '\n') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
        i++;
      } else if (char === '\n' || char === '\r') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      } else {
        currentField += char;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.trim() !== ''));
}

function parseScoreCell(value: string | undefined, maxMarks: number): number | '' {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return '';
  return Math.max(0, Math.min(maxMarks, parsed));
}

function normalizeStatus(value: string | undefined): EvaluationStatus {
  const clean = (value || '').trim();
  if (clean === 'Evaluated') return 'Evaluated';
  if (clean === 'Auto-Evaluated') return 'Auto-Evaluated';
  if (clean === 'Failed') return 'Failed';
  return 'Pending';
}

function isDriveLink(val: string | undefined): boolean {
  if (!val) return false;
  return val.includes('drive.google.com') || val.includes('docs.google.com');
}

function findHeaderIndex(headers: string[], keywords: string[]): number {
  return headers.findIndex((h) => {
    const lower = h.toLowerCase();
    return keywords.some((kw) => lower.includes(kw));
  });
}

export function computeSubmissionTotal(
  scores: Record<string, number | ''>,
  criteria: RubricCriterion[]
): number {
  return criteria.reduce((sum, c) => sum + (Number(scores[c.id]) || 0), 0);
}

export function parseSubmissionsCsv(
  csvText: string,
  sourceLabel: string,
  criteria: RubricCriterion[] = DEFAULT_DCN_CRITERIA
): ParseResult {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return {
      submissions: [],
      detectedOverwrittenHeader: false,
      sourceLabel,
    };
  }

  const headers = rows[0].map((h) => h.trim());
  const dataRows = rows.slice(1);

  const hasDriveInCol7 = dataRows.some((r) => isDriveLink(r[6]));
  const col7Overwritten =
    hasDriveInCol7 && Boolean(headers[6]?.toLowerCase().includes('problem definition'));

  const timestampIdx = findHeaderIndex(headers, ['timestamp', 'submitted']);
  const nameIdx = findHeaderIndex(headers, ['name of the student', 'student name', 'name']);
  const regIdx = findHeaderIndex(headers, ['register', 'roll', 'reg no', 'regno']);
  const specIdx = findHeaderIndex(headers, [
    'specialization',
    'branch',
    'department',
    'section',
    'email',
  ]);
  const videoHeaderIdx = findHeaderIndex(headers, [
    'screen recording',
    'simulator',
    'video',
    'demo',
  ]);
  const docHeaderIdx = findHeaderIndex(headers, [
    'case study',
    'document',
    'report',
    'assignment',
    'pdf',
    'file',
  ]);
  const pDefIdx = findHeaderIndex(headers, ['problem definition']);
  const remarksIdx = findHeaderIndex(headers, ['faculty remarks', 'remarks', 'feedback']);
  const statusIdx = findHeaderIndex(headers, ['evaluation status', 'status']);

  const criterionColIndices = criteria.map((criterion) => {
    const labelPrefix = criterion.label.toLowerCase();
    const matched = headers.findIndex(
      (h, colIndex) =>
        h.toLowerCase().includes(labelPrefix) &&
        !dataRows.some((r) => isDriveLink(r[colIndex]))
    );
    return matched;
  });

  const submissions: StudentSubmission[] = dataRows.map((cols, idx) => {
    const timestamp = (cols[timestampIdx >= 0 ? timestampIdx : 0] || '').trim();
    const name =
      (cols[nameIdx >= 0 ? nameIdx : 2] || '').trim() || `Student ${idx + 1}`;
    const registerNumber = (cols[regIdx >= 0 ? regIdx : 3] || '').trim();
    const specialization =
      (cols[specIdx >= 0 ? specIdx : 4] || '').trim() || 'General';

    let videoUrl = videoHeaderIdx >= 0 ? (cols[videoHeaderIdx] || '').trim() : '';
    let docUrl =
      docHeaderIdx >= 0 && !col7Overwritten ? (cols[docHeaderIdx] || '').trim() : '';

    if (!videoUrl || !docUrl) {
      const driveCols = cols
        .map((val, colIndex) => ({ val: val.trim(), colIndex }))
        .filter((entry) => isDriveLink(entry.val));

      if (!videoUrl && driveCols.length > 0) {
        const firstNonDoc = driveCols.find((d) => d.val !== docUrl);
        if (firstNonDoc) videoUrl = firstNonDoc.val;
      }
      if (!docUrl && driveCols.length > 0) {
        const firstNonVideo = driveCols.find((d) => d.val !== videoUrl);
        if (firstNonVideo) docUrl = firstNonVideo.val;
      }
    }

    const scoreStartIdx = col7Overwritten
      ? 7
      : pDefIdx >= 0 && !dataRows.some((r) => isDriveLink(r[pDefIdx]))
      ? pDefIdx
      : 7;

    const scores: Record<string, number | ''> = {};
    criteria.forEach((criterion, cIdx) => {
      const colIdx =
        criterionColIndices[cIdx] >= 0
          ? criterionColIndices[cIdx]
          : scoreStartIdx + cIdx;
      scores[criterion.id] = parseScoreCell(cols[colIdx], criterion.maxMarks);
    });

    const fallbackRemarksIdx = scoreStartIdx + criteria.length + 1;
    const fallbackStatusIdx = scoreStartIdx + criteria.length + 2;

    const rawRemarks = (
      cols[remarksIdx >= 0 ? remarksIdx : fallbackRemarksIdx] || ''
    ).trim();
    const rawStatus = normalizeStatus(
      cols[statusIdx >= 0 ? statusIdx : fallbackStatusIdx]
    );

    const computedTotal = computeSubmissionTotal(scores, criteria);
    const isErrorRemark = rawRemarks.startsWith('Error:');

    return {
      id: `${registerNumber || 'row'}-${idx + 2}`,
      rowNumber: idx + 2,
      timestamp,
      name,
      registerNumber,
      specialization,
      videoUrl,
      docUrl,
      scores,
      total: computedTotal,
      remarks: isErrorRemark ? '' : rawRemarks,
      status: rawStatus,
      originalError: isErrorRemark ? rawRemarks : undefined,
    };
  });

  return {
    submissions,
    detectedOverwrittenHeader: col7Overwritten,
    sourceLabel,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportSubmissionsToCsv(
  submissions: StudentSubmission[],
  subject: SubjectConfig
): string {
  const maxTotal = getSubjectMaxMarks(subject);
  const headers = [
    'Timestamp',
    'Score',
    'Name of the Student',
    'Register Number',
    'Specialization',
    'Simulator / Demo Link',
    'Document / Report Link',
    ...subject.criteria.map((c) => `${c.label} (${c.maxMarks})`),
    `Total Marks (${maxTotal})`,
    'Faculty Remarks',
    'Evaluation Status',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const s of submissions) {
    const total = computeSubmissionTotal(s.scores, subject.criteria);

    const row = [
      s.timestamp,
      s.status === 'Evaluated' || s.status === 'Auto-Evaluated'
        ? `${total} / ${maxTotal}`
        : '',
      s.name,
      s.registerNumber,
      s.specialization,
      s.videoUrl,
      s.docUrl,
      ...subject.criteria.map((c) => s.scores[c.id] ?? ''),
      total,
      s.remarks,
      s.status,
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return lines.join('\r\n');
}
