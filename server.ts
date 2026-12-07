import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const MAX_INLINE_BYTES = 18 * 1024 * 1024;

app.use(express.json({ limit: '25mb' }));

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

interface MediaPayload {
  mimeType: string;
  base64Data: string;
  fileName?: string;
}

interface RubricItemPayload {
  id: string;
  label: string;
  maxMarks: number;
  description: string;
}

const DEFAULT_RUBRIC: RubricItemPayload[] = [
  {
    id: 'problemDefinition',
    label: 'Problem Definition',
    maxMarks: 10,
    description: 'Clarity of networking scenario, requirements, and objectives.',
  },
  {
    id: 'environmentalDescription',
    label: 'Environmental Description',
    maxMarks: 10,
    description:
      'Topology architecture, IPv4/IPv6 addressing/subnetting plan, devices and protocols selected.',
  },
  {
    id: 'methodology',
    label: 'Methodology',
    maxMarks: 10,
    description:
      'Step-by-step configuration logic (routing, VLANs, switching, security, or simulation setup).',
  },
  {
    id: 'result',
    label: 'Result',
    maxMarks: 10,
    description:
      'Verification outputs (ping, traceroute, PDU simulation, throughput/delay analysis).',
  },
  {
    id: 'simulatorDemo',
    label: 'Simulator Demo',
    maxMarks: 10,
    description:
      'Live simulator walkthrough demonstrating packet flow and conceptual understanding.',
  },
];

interface EvaluateRequestBody {
  studentName?: string;
  registerNumber?: string;
  specialization?: string;
  subjectName?: string;
  assessmentTitle?: string;
  evaluatorRole?: string;
  rubric?: RubricItemPayload[];
  documentText?: string;
  videoTranscript?: string;
  attachedDocument?: MediaPayload | null;
  attachedMedia?: MediaPayload | null;
}

interface EvaluateDriveRequestBody {
  studentName?: string;
  registerNumber?: string;
  specialization?: string;
  subjectName?: string;
  assessmentTitle?: string;
  evaluatorRole?: string;
  rubric?: RubricItemPayload[];
  docUrl?: string;
  videoUrl?: string;
}

interface FetchedDriveAsset {
  status: 'ok' | 'restricted' | 'too_large' | 'missing' | 'error';
  fileName?: string;
  mimeType?: string;
  extractedText?: string;
  inlineData?: { mimeType: string; data: string };
  note?: string;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function clampScore(value: unknown, maxMarks: number): number {
  const max = Math.max(1, Math.round(Number(maxMarks) || 10));
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max, n));
}

function normalizeRubric(raw?: RubricItemPayload[]): RubricItemPayload[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_RUBRIC;
  const cleaned = raw
    .filter((item) => item && typeof item.id === 'string' && item.id.trim())
    .map((item, idx) => ({
      id: item.id.trim(),
      label: (item.label || `Criterion ${idx + 1}`).trim(),
      maxMarks: Math.max(1, Math.min(100, Math.round(Number(item.maxMarks) || 10))),
      description: (item.description || '').trim(),
    }));
  return cleaned.length > 0 ? cleaned : DEFAULT_RUBRIC;
}

function extractDriveId(url: string | undefined): string | null {
  if (!url) return null;
  const match = url.match(/[-\w]{25,}/);
  return match ? match[0] : null;
}

async function extractDocxText(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Archive is not a valid DOCX document.');
  }
  const xml = await docXmlFile.async('string');
  const text = xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<w:tab\/>/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.slice(0, 25000);
}

function isDocxMimeOrName(mimeType: string, fileName: string): boolean {
  const m = mimeType.toLowerCase();
  const f = fileName.toLowerCase();
  return (
    m.includes('wordprocessingml.document') ||
    f.endsWith('.docx')
  );
}

function parseContentDispositionFilename(header: string | null): string {
  if (!header) return '';
  const utfMatch = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1]).replace(/["']/g, '');
    } catch {
      return utfMatch[1];
    }
  }
  const match = header.match(/filename="?([^";]+)"?/i);
  return match?.[1] || '';
}

function inferMimeType(headerMime: string, fileName: string, kind: 'doc' | 'video'): string {
  const cleanHeader = headerMime.split(';')[0].trim().toLowerCase();
  const lowerName = fileName.toLowerCase();

  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lowerName.endsWith('.txt') || lowerName.endsWith('.md')) return 'text/plain';
  if (lowerName.endsWith('.mp4')) return 'video/mp4';
  if (lowerName.endsWith('.webm')) return 'video/webm';
  if (lowerName.endsWith('.mov')) return 'video/quicktime';
  if (lowerName.endsWith('.mp3')) return 'audio/mpeg';
  if (lowerName.endsWith('.wav')) return 'audio/wav';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';

  if (cleanHeader && cleanHeader !== 'application/octet-stream') {
    return cleanHeader;
  }
  return kind === 'doc' ? 'application/pdf' : 'video/mp4';
}

async function fetchPublicDriveAsset(
  url: string | undefined,
  kind: 'doc' | 'video'
): Promise<FetchedDriveAsset> {
  const fileId = extractDriveId(url);
  if (!fileId) {
    return { status: 'missing', note: 'No valid Google Drive link in row.' };
  }

  try {
    const downloadUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    let res = await fetch(downloadUrl, { redirect: 'follow' });

    if (res.url.includes('accounts.google.com') || res.status === 401 || res.status === 403) {
      return {
        status: 'restricted',
        note: 'Google Drive file is restricted and requires owner sign-in.',
      };
    }

    let contentType = (res.headers.get('content-type') || '').toLowerCase();

    // Handle Google Drive large-file confirmation page or Google Docs HTML redirect
    if (contentType.includes('text/html')) {
      const html = await res.text();
      if (
        html.includes('ServiceLogin') ||
        html.includes('accounts.google.com') ||
        html.includes('You need access') ||
        html.includes('Request access')
      ) {
        return {
          status: 'restricted',
          note: 'Google Drive file is restricted (sharing is not set to "Anyone with the link").',
        };
      }

      // Check for Drive virus-scan confirmation token form
      const confirmMatch = html.match(/confirm=([0-9A-Za-z_-]+)/);
      const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/);
      if (confirmMatch?.[1]) {
        const confirmUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=${encodeURIComponent(confirmMatch[1])}${uuidMatch?.[1] ? `&uuid=${encodeURIComponent(uuidMatch[1])}` : ''}`;
        res = await fetch(confirmUrl, { redirect: 'follow' });
        contentType = (res.headers.get('content-type') || '').toLowerCase();
      } else if (kind === 'doc') {
        // Might be a native Google Docs file: try plain text export
        const docExportUrl = `https://docs.google.com/document/d/${encodeURIComponent(fileId)}/export?format=txt`;
        const docRes = await fetch(docExportUrl, { redirect: 'follow' });
        const docCt = (docRes.headers.get('content-type') || '').toLowerCase();
        if (docRes.ok && docCt.includes('text/plain') && !docRes.url.includes('accounts.google.com')) {
          const text = await docRes.text();
          return {
            status: 'ok',
            fileName: `${fileId}.txt`,
            mimeType: 'text/plain',
            extractedText: text.slice(0, 25000),
          };
        }
        return {
          status: 'restricted',
          note: 'File is either restricted on Google Drive or not directly downloadable.',
        };
      } else {
        return {
          status: 'restricted',
          note: 'Video file requires Google Drive sign-in or confirmation.',
        };
      }
    }

    if (!res.ok) {
      return {
        status: res.status === 401 || res.status === 403 ? 'restricted' : 'error',
        note: `Drive returned HTTP ${res.status}.`,
      };
    }

    const contentLengthHeader = Number(res.headers.get('content-length') || 0);
    if (contentLengthHeader > MAX_INLINE_BYTES) {
      return {
        status: 'too_large',
        note: `File size (${(contentLengthHeader / (1024 * 1024)).toFixed(1)} MB) exceeds 18 MB limit.`,
      };
    }

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > MAX_INLINE_BYTES) {
      return {
        status: 'too_large',
        note: `File size (${(arrayBuf.byteLength / (1024 * 1024)).toFixed(1)} MB) exceeds 18 MB limit.`,
      };
    }

    const buffer = Buffer.from(arrayBuf);
    const fileName =
      parseContentDispositionFilename(res.headers.get('content-disposition')) ||
      fileId;
    const mimeType = inferMimeType(contentType, fileName, kind);

    if (mimeType.includes('text/html')) {
      return {
        status: 'restricted',
        note: 'Google Drive returned an HTML login/access page instead of the file.',
      };
    }

    if (isDocxMimeOrName(mimeType, fileName)) {
      const extractedText = await extractDocxText(buffer);
      return {
        status: 'ok',
        fileName,
        mimeType,
        extractedText,
      };
    }

    if (mimeType.startsWith('text/')) {
      return {
        status: 'ok',
        fileName,
        mimeType,
        extractedText: buffer.toString('utf8').slice(0, 25000),
      };
    }

    return {
      status: 'ok',
      fileName,
      mimeType,
      inlineData: {
        mimeType,
        data: buffer.toString('base64'),
      },
    };
  } catch (err: unknown) {
    return {
      status: 'error',
      note: err instanceof Error ? err.message : 'Unable to fetch Drive file.',
    };
  }
}

async function runGeminiEvaluation(params: {
  studentName: string;
  registerNumber: string;
  specialization: string;
  subjectName?: string;
  assessmentTitle?: string;
  evaluatorRole?: string;
  rubric?: RubricItemPayload[];
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
}) {
  const ai = getGeminiClient();
  const rubric = normalizeRubric(params.rubric);
  const totalMaxMarks = rubric.reduce((sum, item) => sum + item.maxMarks, 0);
  const subjectLabel = (params.subjectName || 'Data Communication and Networks').trim();
  const assessmentLabel = (params.assessmentTitle || 'Case Study & Demo').trim();
  const roleLabel = (
    params.evaluatorRole ||
    `Professor evaluating a ${subjectLabel} (${assessmentLabel}) submission`
  ).trim();

  const rubricLines = rubric
    .map(
      (item, idx) =>
        `${idx + 1}. [id: "${item.id}"] ${item.label} (0-${item.maxMarks}): ${
          item.description || 'Evaluate quality and completeness.'
        }`
    )
    .join('\n');

  const systemInstruction = `You are an ${roleLabel}.
Evaluate the student's submission materials for ${subjectLabel} (${assessmentLabel}) strictly on this ${totalMaxMarks}-mark rubric:
${rubricLines}

For every criterion id listed above, return an integer score within its 0-to-maxMarks range. If a required video/demo or document artifact is missing, restricted, or unavailable, score the affected criteria conservatively and note it in remarks.
Return 2-3 concise, constructive sentences in remarks tailored to the submitted evidence.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts: params.parts },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          scores: {
            type: Type.ARRAY,
            description: 'One score entry for each criterion id in the rubric.',
            items: {
              type: Type.OBJECT,
              properties: {
                criterionId: {
                  type: Type.STRING,
                  description: 'Exact criterion id from the rubric.',
                },
                score: {
                  type: Type.INTEGER,
                  description: 'Integer score between 0 and the criterion maxMarks.',
                },
              },
              required: ['criterionId', 'score'],
            },
          },
          remarks: {
            type: Type.STRING,
            description: '2-3 concise sentences of constructive faculty feedback.',
          },
        },
        required: ['scores', 'remarks'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as {
    scores?: Array<{ criterionId?: string; score?: number }>;
    remarks?: string;
  };

  const returnedMap = new Map<string, number>();
  if (Array.isArray(parsed.scores)) {
    for (const entry of parsed.scores) {
      if (entry && typeof entry.criterionId === 'string') {
        returnedMap.set(entry.criterionId.trim(), Number(entry.score));
      }
    }
  }

  const scoresById: Record<string, number> = {};
  let total = 0;
  for (const item of rubric) {
    const clamped = clampScore(returnedMap.get(item.id), item.maxMarks);
    scoresById[item.id] = clamped;
    total += clamped;
  }

  return {
    scoresById,
    total,
    remarks:
      typeof parsed.remarks === 'string' && parsed.remarks.trim()
        ? parsed.remarks.trim()
        : 'Evaluation drafted from submitted materials.',
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

function parseGoogleSheetUrl(rawUrl: string): {
  spreadsheetId: string | null;
  gid: string | null;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { spreadsheetId: null, gid: null };

  const idMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const spreadsheetId = idMatch?.[1]
    ? idMatch[1]
    : /^[a-zA-Z0-9-_]{25,}$/.test(trimmed)
    ? trimmed
    : null;

  const gidMatch = trimmed.match(/[?&#]gid=([0-9]+)/);
  const gid = gidMatch?.[1] ?? null;

  return { spreadsheetId, gid };
}

app.post('/api/load-sheet', async (req, res) => {
  try {
    const sheetUrl = String((req.body as { sheetUrl?: string })?.sheetUrl || '').trim();
    const { spreadsheetId, gid } = parseGoogleSheetUrl(sheetUrl);

    if (!spreadsheetId) {
      res.status(400).json({
        error:
          'Enter a valid Google Sheets link (e.g. https://docs.google.com/spreadsheets/d/.../edit).',
      });
      return;
    }

    const exportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
      spreadsheetId
    )}/export?format=csv${gid ? `&gid=${encodeURIComponent(gid)}` : ''}`;

    const sheetRes = await fetch(exportUrl, { redirect: 'follow' });
    const contentType = (sheetRes.headers.get('content-type') || '').toLowerCase();

    if (
      sheetRes.url.includes('accounts.google.com') ||
      sheetRes.status === 401 ||
      sheetRes.status === 403 ||
      contentType.includes('text/html')
    ) {
      res.status(422).json({
        accessBlocked: true,
        error:
          'This Google Sheet is Restricted. In Google Sheets, click Share -> General access -> Anyone with the link (Viewer), then load again.',
      });
      return;
    }

    if (!sheetRes.ok) {
      res.status(sheetRes.status).json({
        error: `Google Sheets returned HTTP ${sheetRes.status}. Verify the sheet link is correct.`,
      });
      return;
    }

    const csvText = await sheetRes.text();
    if (!csvText.trim()) {
      res.status(422).json({
        error: 'The linked Google Sheet appears to be empty.',
      });
      return;
    }

    res.json({
      csvText,
      spreadsheetId,
      gid,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unable to fetch Google Sheet.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/evaluate', async (req, res) => {
  try {
    const body = (req.body ?? {}) as EvaluateRequestBody;
    const studentName = (body.studentName || 'Unknown Student').trim();
    const registerNumber = (body.registerNumber || 'N/A').trim();
    const specialization = (body.specialization || 'General').trim();
    let documentText = (body.documentText || '').trim();
    const videoTranscript = (body.videoTranscript || '').trim();

    if (
      !documentText &&
      !videoTranscript &&
      !body.attachedDocument?.base64Data &&
      !body.attachedMedia?.base64Data
    ) {
      res.status(400).json({
        error:
          'Provide case study text, a video walkthrough transcript, or an uploaded PDF/DOCX/recording to evaluate.',
      });
      return;
    }

    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [];

    let docInline: { mimeType: string; data: string } | null = null;
    if (body.attachedDocument?.base64Data && body.attachedDocument?.mimeType) {
      const fileName = body.attachedDocument.fileName || '';
      if (isDocxMimeOrName(body.attachedDocument.mimeType, fileName)) {
        const extracted = await extractDocxText(
          Buffer.from(body.attachedDocument.base64Data, 'base64')
        );
        documentText = documentText
          ? `${documentText}\n\n${extracted}`
          : extracted;
      } else {
        docInline = {
          mimeType: body.attachedDocument.mimeType,
          data: body.attachedDocument.base64Data,
        };
      }
    }

    parts.push({
      text: `Student: ${studentName} (${registerNumber}) · Specialization: ${specialization}

--- CASE STUDY DOCUMENT TEXT ---
${documentText || (docInline ? '[See attached case study file]' : 'No document text provided.')}

--- SIMULATOR VIDEO WALKTHROUGH TRANSCRIPT / NOTES ---
${videoTranscript || (body.attachedMedia ? '[See attached simulator media]' : 'No video transcript provided.')}`,
    });

    if (docInline) {
      parts.push({ inlineData: docInline });
    }

    if (body.attachedMedia?.base64Data && body.attachedMedia?.mimeType) {
      parts.push({
        inlineData: {
          mimeType: body.attachedMedia.mimeType,
          data: body.attachedMedia.base64Data,
        },
      });
    }

    const evaluation = await runGeminiEvaluation({
      studentName,
      registerNumber,
      specialization,
      subjectName: body.subjectName,
      assessmentTitle: body.assessmentTitle,
      evaluatorRole: body.evaluatorRole,
      rubric: body.rubric,
      parts,
    });

    res.json(evaluation);
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unexpected server evaluation error.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/evaluate-drive', async (req, res) => {
  try {
    const body = (req.body ?? {}) as EvaluateDriveRequestBody;
    const studentName = (body.studentName || 'Unknown Student').trim();
    const registerNumber = (body.registerNumber || 'N/A').trim();
    const specialization = (body.specialization || 'General').trim();

    const [docAsset, videoAsset] = await Promise.all([
      fetchPublicDriveAsset(body.docUrl, 'doc'),
      fetchPublicDriveAsset(body.videoUrl, 'video'),
    ]);

    if (docAsset.status !== 'ok' && videoAsset.status !== 'ok') {
      const reasons = [
        docAsset.note ? `Document: ${docAsset.note}` : null,
        videoAsset.note ? `Video: ${videoAsset.note}` : null,
      ]
        .filter(Boolean)
        .join(' ');

      res.status(422).json({
        accessBlocked: true,
        error:
          reasons ||
          'Submitted Google Drive files are not publicly downloadable. Set Drive sharing to "Anyone with the link" or upload the local files in AI Rubric Draft.',
        docStatus: docAsset.status,
        videoStatus: videoAsset.status,
      });
      return;
    }

    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [];

    const docContext =
      docAsset.status === 'ok'
        ? docAsset.extractedText || `[Attached file: ${docAsset.fileName}]`
        : `Unavailable (${docAsset.note || docAsset.status})`;

    const videoContext =
      videoAsset.status === 'ok'
        ? videoAsset.extractedText || `[Attached simulator recording: ${videoAsset.fileName}]`
        : `Unavailable (${videoAsset.note || videoAsset.status})`;

    parts.push({
      text: `Student: ${studentName} (${registerNumber}) · Specialization: ${specialization}

--- CASE STUDY DOCUMENT ---
${docContext}

--- SIMULATOR RECORDING ---
${videoContext}`,
    });

    if (docAsset.status === 'ok' && docAsset.inlineData) {
      parts.push({ inlineData: docAsset.inlineData });
    }
    if (videoAsset.status === 'ok' && videoAsset.inlineData) {
      parts.push({ inlineData: videoAsset.inlineData });
    }

    const evaluation = await runGeminiEvaluation({
      studentName,
      registerNumber,
      specialization,
      subjectName: body.subjectName,
      assessmentTitle: body.assessmentTitle,
      evaluatorRole: body.evaluatorRole,
      rubric: body.rubric,
      parts,
    });

    res.json({
      ...evaluation,
      docStatus: docAsset.status,
      videoStatus: videoAsset.status,
      docNote: docAsset.note,
      videoNote: videoAsset.note,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unexpected Drive evaluation error.';
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
