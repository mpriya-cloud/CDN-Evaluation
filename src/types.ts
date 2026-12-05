export type EvaluationStatus = 'Pending' | 'Evaluated' | 'Auto-Evaluated' | 'Failed';

export interface RubricScores {
  problemDefinition: number | '';
  environmentalDescription: number | '';
  methodology: number | '';
  result: number | '';
  simulatorDemo: number | '';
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
  scores: RubricScores;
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

export interface RubricCriterion {
  key: keyof RubricScores;
  label: string;
  maxMarks: number;
  description: string;
}

export const RUBRIC_CRITERIA: RubricCriterion[] = [
  {
    key: 'problemDefinition',
    label: 'Problem Definition',
    maxMarks: 10,
    description: 'Clarity of networking scenario, requirements, and objectives.',
  },
  {
    key: 'environmentalDescription',
    label: 'Environmental Description',
    maxMarks: 10,
    description: 'Topology architecture, IPv4/IPv6 addressing/subnetting plan, devices and protocols selected.',
  },
  {
    key: 'methodology',
    label: 'Methodology',
    maxMarks: 10,
    description: 'Step-by-step configuration logic (routing, VLANs, switching, security, or simulation setup).',
  },
  {
    key: 'result',
    label: 'Result',
    maxMarks: 10,
    description: 'Verification outputs (ping, traceroute, PDU simulation, throughput/delay analysis).',
  },
  {
    key: 'simulatorDemo',
    label: 'Simulator Demo',
    maxMarks: 10,
    description: 'Live simulator walkthrough demonstrating packet flow and conceptual understanding.',
  },
];
