import { RubricCriterion, SubjectConfig } from '../types';

export const DEFAULT_DCN_CRITERIA: RubricCriterion[] = [
  {
    id: 'problemDefinition',
    label: 'Problem Definition',
    maxMarks: 10,
    description: 'Clarity of networking scenario, requirements, and objectives.',
    bands: {
      exemplary:
        'Clear real-world networking scenario, quantified traffic/SLA requirements, and explicit problem boundaries.',
      proficient:
        'Well-defined networking scenario and clear objectives with minor gaps in constraints.',
      satisfactory:
        'General network description present, but lacks measurable requirements or scope clarity.',
      needsWork:
        'Vague problem statement or copied template text with no clear networking objective.',
    },
  },
  {
    id: 'environmentalDescription',
    label: 'Environmental Description',
    maxMarks: 10,
    description:
      'Topology architecture, IPv4/IPv6 addressing/subnetting plan, devices and protocols selected.',
    bands: {
      exemplary:
        'Complete topology diagram, VLSM/CIDR subnetting table, IPv4/IPv6 plan, and justified device/protocol selection.',
      proficient:
        'Accurate topology and addressing table covering most interfaces and chosen protocols.',
      satisfactory:
        'Basic topology listed, but addressing/subnetting table is incomplete or lacks justification.',
      needsWork:
        'Missing topology structure, conflicting IP plans, or no device/protocol specification.',
    },
  },
  {
    id: 'methodology',
    label: 'Methodology',
    maxMarks: 10,
    description:
      'Step-by-step configuration logic (routing, VLANs, switching, security, or simulation setup).',
    bands: {
      exemplary:
        'Reproducible step-by-step CLI/simulator configuration for routing, VLANs, ACLs, or QoS with rationale.',
      proficient:
        'Solid configuration workflow covering core protocol setup with minor command omissions.',
      satisfactory:
        'High-level steps listed without concrete interface, routing, or security configuration details.',
      needsWork:
        'Incorrect protocol configuration logic or missing implementation steps.',
    },
  },
  {
    id: 'result',
    label: 'Result',
    maxMarks: 10,
    description:
      'Verification outputs (ping, traceroute, PDU simulation, throughput/delay analysis).',
    bands: {
      exemplary:
        'Comprehensive verification logs (ping, traceroute, PDU simulation, latency/throughput metrics) confirming end-to-end reachability.',
      proficient:
        'Clear connectivity outputs and test screenshots verifying primary paths work as expected.',
      satisfactory:
        'Minimal verification screenshots without throughput, failure-case, or packet-path analysis.',
      needsWork:
        'No verification outputs provided or failed connectivity tests left unresolved.',
    },
  },
  {
    id: 'simulatorDemo',
    label: 'Simulator Demo',
    maxMarks: 10,
    description:
      'Live simulator walkthrough demonstrating packet flow and conceptual understanding.',
    bands: {
      exemplary:
        'Live walkthrough demonstrating packet flow, protocol convergence, and confident conceptual explanation.',
      proficient:
        'Clear screen recording showing working simulation and accurate walkthrough of main components.',
      satisfactory:
        'Brief recording showing static topology or minimal explanation of packet behavior.',
      needsWork:
        'Recording missing, unreadable, or lacks live simulator execution.',
    },
  },
];

export const DEFAULT_SUBJECTS: SubjectConfig[] = [
  {
    id: 'dcn-ca2',
    code: 'DCN',
    name: 'Data Communication and Networks',
    assessmentTitle: 'MCA CIA 2 Case Study',
    evaluatorRole:
      'MCA Professor evaluating a postgraduate Data Communication and Networks (DCN) CA2 Case Study and simulator walkthrough submission',
    criteria: DEFAULT_DCN_CRITERIA,
  },
];

export function getSubjectMaxMarks(subject: SubjectConfig): number {
  return subject.criteria.reduce((sum, c) => sum + (Number(c.maxMarks) || 0), 0);
}

export function createBlankCriterion(index: number): RubricCriterion {
  return {
    id: `criterion_${Date.now()}_${index}`,
    label: `Criterion ${index + 1}`,
    maxMarks: 10,
    description: 'Describe what students must demonstrate to earn full marks.',
    bands: {
      exemplary: 'Thorough, accurate, and clearly justified work.',
      proficient: 'Solid implementation with minor omissions.',
      satisfactory: 'Basic coverage lacking depth or verification.',
      needsWork: 'Incomplete, incorrect, or missing evidence.',
    },
  };
}
