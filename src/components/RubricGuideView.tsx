import { RUBRIC_CRITERIA } from '../types';

interface RubricRowDetail {
  exemplary: string;
  proficient: string;
  satisfactory: string;
  needsWork: string;
}

const RUBRIC_BANDS: Record<string, RubricRowDetail> = {
  problemDefinition: {
    exemplary:
      'Clear real-world networking scenario, quantified traffic/SLA requirements, and explicit problem boundaries.',
    proficient:
      'Well-defined networking scenario and clear objectives with minor gaps in constraints.',
    satisfactory:
      'General network description present, but lacks measurable requirements or scope clarity.',
    needsWork:
      'Vague problem statement or copied template text with no clear networking objective.',
  },
  environmentalDescription: {
    exemplary:
      'Complete topology diagram, VLSM/CIDR subnetting table, IPv4/IPv6 plan, and justified device/protocol selection.',
    proficient:
      'Accurate topology and addressing table covering most interfaces and chosen protocols.',
    satisfactory:
      'Basic topology listed, but addressing/subnetting table is incomplete or lacks justification.',
    needsWork:
      'Missing topology structure, conflicting IP plans, or no device/protocol specification.',
  },
  methodology: {
    exemplary:
      'Reproducible step-by-step CLI/simulator configuration for routing, VLANs, ACLs, or QoS with rationale.',
    proficient:
      'Solid configuration workflow covering core protocol setup with minor command omissions.',
    satisfactory:
      'High-level steps listed without concrete interface, routing, or security configuration details.',
    needsWork:
      'Incorrect protocol configuration logic or missing implementation steps.',
  },
  result: {
    exemplary:
      'Comprehensive verification logs (ping, traceroute, PDU simulation, latency/throughput metrics) confirming end-to-end reachability.',
    proficient:
      'Clear connectivity outputs and test screenshots verifying primary paths work as expected.',
    satisfactory:
      'Minimal verification screenshots without throughput, failure-case, or packet-path analysis.',
    needsWork:
      'No verification outputs provided or failed connectivity tests left unresolved.',
  },
  simulatorDemo: {
    exemplary:
      'Live walkthrough demonstrating packet flow, protocol convergence, and confident conceptual explanation.',
    proficient:
      'Clear screen recording showing working simulation and accurate walkthrough of main components.',
    satisfactory:
      'Brief recording showing static topology or minimal explanation of packet behavior.',
    needsWork:
      'Recording missing, unreadable, or lacks live simulator execution.',
  },
};

export function RubricGuideView() {
  return (
    <section className="mx-auto max-w-[1440px] px-6 py-8">
      <div className="mb-8 max-w-3xl">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          MCA DCN CA2 Grading Rubric
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Standardized 50-mark postgraduate evaluation matrix for Data Communication and Networks case studies and simulator demonstrations.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
              <th className="px-5 py-3.5 w-52">Criterion (10 Marks)</th>
              <th className="px-5 py-3.5">Exemplary (9–10)</th>
              <th className="px-5 py-3.5">Proficient (7–8)</th>
              <th className="px-5 py-3.5">Satisfactory (4–6)</th>
              <th className="px-5 py-3.5">Needs Work (0–3)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {RUBRIC_CRITERIA.map((criterion, index) => {
              const band = RUBRIC_BANDS[criterion.key];
              return (
                <tr key={criterion.key} className="align-top hover:bg-slate-50/60">
                  <td className="px-5 py-4">
                    <div className="font-display font-semibold text-slate-900">
                      0{index + 1}. {criterion.label}
                    </div>
                    <div className="mt-1 text-xs leading-relaxed text-slate-500">
                      {criterion.description}
                    </div>
                  </td>
                  <td className="px-5 py-4 text-xs leading-relaxed text-slate-700">
                    {band.exemplary}
                  </td>
                  <td className="px-5 py-4 text-xs leading-relaxed text-slate-700">
                    {band.proficient}
                  </td>
                  <td className="px-5 py-4 text-xs leading-relaxed text-slate-700">
                    {band.satisfactory}
                  </td>
                  <td className="px-5 py-4 text-xs leading-relaxed text-slate-700">
                    {band.needsWork}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
