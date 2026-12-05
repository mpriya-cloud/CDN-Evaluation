import { EvaluationStatus, ParseResult, StudentSubmission } from '../types';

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

function parseScoreCell(value: string | undefined): number | '' {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return '';
  return Math.max(0, Math.min(10, parsed));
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

export function parseSubmissionsCsv(csvText: string, sourceLabel: string): ParseResult {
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
    hasDriveInCol7 && headers[6]?.toLowerCase().includes('problem definition');

  const timestampIdx = findHeaderIndex(headers, ['timestamp', 'submitted']);
  const nameIdx = findHeaderIndex(headers, ['name of the student', 'student name', 'name']);
  const regIdx = findHeaderIndex(headers, ['register', 'roll', 'reg no', 'regno']);
  const specIdx = findHeaderIndex(headers, ['specialization', 'branch', 'department', 'email']);
  const videoHeaderIdx = findHeaderIndex(headers, ['screen recording', 'simulator', 'video']);
  const docHeaderIdx = findHeaderIndex(headers, ['case study', 'document', 'report', 'pdf']);
  const pDefIdx = findHeaderIndex(headers, ['problem definition']);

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

    // Fallback: locate Drive links directly in row cells when headers are missing or overwritten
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

    // Score columns: if Col 7 was overwritten by Problem Definition header, grades start at index 7 (Col 8)
    const scoreStartIdx = col7Overwritten
      ? 7
      : pDefIdx >= 0 && !dataRows.some((r) => isDriveLink(r[pDefIdx]))
      ? pDefIdx
      : 7;

    const c1 = parseScoreCell(cols[scoreStartIdx]);
    const c2 = parseScoreCell(cols[scoreStartIdx + 1]);
    const c3 = parseScoreCell(cols[scoreStartIdx + 2]);
    const c4 = parseScoreCell(cols[scoreStartIdx + 3]);
    const c5 = parseScoreCell(cols[scoreStartIdx + 4]);

    const rawRemarks = (cols[scoreStartIdx + 6] || '').trim();
    const rawStatus = normalizeStatus(cols[scoreStartIdx + 7]);

    const computedTotal =
      (Number(c1) || 0) +
      (Number(c2) || 0) +
      (Number(c3) || 0) +
      (Number(c4) || 0) +
      (Number(c5) || 0);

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
      scores: {
        problemDefinition: c1,
        environmentalDescription: c2,
        methodology: c3,
        result: c4,
        simulatorDemo: c5,
      },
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

export function exportSubmissionsToCsv(submissions: StudentSubmission[]): string {
  const headers = [
    'Timestamp',
    'Score',
    'Name of the Student',
    'Register Number',
    'Specialization',
    'Screen recording demonstrating the simulator in operation',
    'Case Study Document (Drive Link)',
    'Problem Definition (10)',
    'Environmental Description (10)',
    'Methodology (10)',
    'Result (10)',
    'Simulator Demo (10)',
    'Total Marks (50)',
    'Faculty Remarks',
    'Evaluation Status',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const s of submissions) {
    const total =
      (Number(s.scores.problemDefinition) || 0) +
      (Number(s.scores.environmentalDescription) || 0) +
      (Number(s.scores.methodology) || 0) +
      (Number(s.scores.result) || 0) +
      (Number(s.scores.simulatorDemo) || 0);

    const row = [
      s.timestamp,
      s.status === 'Evaluated' || s.status === 'Auto-Evaluated' ? `${total} / 50` : '',
      s.name,
      s.registerNumber,
      s.specialization,
      s.videoUrl,
      s.docUrl,
      s.scores.problemDefinition,
      s.scores.environmentalDescription,
      s.scores.methodology,
      s.scores.result,
      s.scores.simulatorDemo,
      total,
      s.remarks,
      s.status,
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return lines.join('\r\n');
}
