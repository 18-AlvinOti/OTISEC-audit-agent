// Marketing copy for the workbench page (`/`). Kept out of the route so it can be edited
// without touching audit logic. Review every claim here before publishing — these render
// verbatim on www.otisec.live.

export const HERO_METRICS = [
  { value: '12', label: 'Parallel Agents', chip: '12×', tone: 'signal' },
  { value: '$2.1B', label: 'Exploit Ledger', note: '(67% Logic)', chip: '2024', tone: 'rose' },
] as const

export const GATES = [
  { n: '01', title: 'Attack-Execution', desc: 'Simulates concrete exploit call trace' },
  { n: '02', title: 'Reachability', desc: 'Confirms unprivileged external entry' },
  { n: '03', title: 'Trigger Condition', desc: 'Validates realistic on-chain state bounds' },
  { n: '04', title: 'Economic Impact', desc: 'Proves material TVL drain or lock' },
]

export const PROTOCOL_STRIP = ['Aave V3', 'Uniswap V4', 'Balancer V3', 'UMA Protocol', '1inch Aqua', 'GMX']

export const CAPABILITIES = [
  { icon: 'scale', dark: true, tag: 'PAIRED OPS', title: 'Symmetry Sniper', desc: 'Detects asymmetric logic in deposit/withdraw, mint/burn, and single-vs-batch paths where the mismatch breaks an invariant or leaks value.' },
  { icon: 'zap', dark: false, tag: 'TRANSIENT STORAGE', title: 'EIP-1153 Analysis', desc: 'Audits TSTORE/TLOAD usage for state pollution, stale reads between calls, and read-only reentrancy windows during unsettled flash accounting.' },
  { icon: 'anchor', dark: true, tag: 'UNISWAP V4', title: 'Hook Auditor', desc: 'Validates hook address flags, CREATE2 salt bits, callback access gating to PoolManager, and liquidity-lock denial vectors in remove callbacks.' },
  { icon: 'chart', dark: false, tag: '8 DIMENSIONS', title: 'Bayesian Risk Score', desc: 'Posterior risk scoring across oracle safety, access control, reentrancy guards, arithmetic safety, flash loan exposure, and governance risk.' },
  { icon: 'clipboard', dark: true, tag: 'V2 + V3', title: 'Aave Checklist', desc: 'Automated validation against 38 curated Aave security items — collateral logic, isolation mode caps, interest rate model bounds, and liquidation paths.' },
  { icon: 'search', dark: false, rose: true, tag: 'CHAINLIGHT 2024', title: 'Exploit Postmortem', desc: "Maps code patterns against ChainLight's registry of $2.1B in 2024 hacks: 67% logic flaws, 41% flash-loan amplified — directly informing detection weight." },
] as const

export const SELF_SERVE_FEATURES = [
  '12-lens parallelized business-logic vulnerability sweep',
  'Mandatory 4-gate validation filter (Execution, Reachability, Trigger, Impact)',
  'Auto-generated Foundry PoC test cases & Bayesian risk scoring',
  'Aave V2/V3 38-item & Uniswap V4 Hook compliance checks',
]

export const RETAINER_FEATURES = [
  { strong: 'Line-by-line manual review', rest: 'by two lead security researchers' },
  { strong: 'Stateful Foundry fuzzing suites', rest: '& custom economic invariant harnesses' },
  { strong: 'Certora formal verification rules', rest: 'for critical solvency & conservation laws' },
  { strong: 'Full mitigation fix review', rest: '& direct private War-Room channel' },
  { strong: 'Signed Institutional PDF Certificate', rest: '& board-ready attestation' },
]
