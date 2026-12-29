export const DEFAULT_PROOF_POINTS = [
  {
    id: 'sqm-chile',
    customer: 'SQM',
    region: 'Northern Chile',
    vertical: 'lithium / iodine / nitrate mining',
    summary:
      'SQM uses FlytBase with partner Adentu across a 678 km² operation in the Atacama Desert — cutting DJI Dock inspections from days to hours, achieving >95% mission reliability, doubling inspection frequency, and improving iodine extraction yield.',
    bestFor: ['operations', 'site_director', 'general'],
    url: 'https://flytbase.com/case-studies/sqm-678-km2-mine-autonomous-inspection-adentu-and-flytbase',
  },
  {
    id: 'anglo-quellaveco',
    customer: 'Anglo American',
    region: 'Peru (Quellaveco)',
    vertical: 'copper mining',
    summary:
      'Anglo American deployed FlytBase drone-in-a-box docks with UAV LATAM at Quellaveco copper mine in Peru — automating scheduled aerial inspections across steep mountainous terrain without on-site pilots and reducing crew exposure in hazardous areas.',
    bestFor: ['hse', 'site_director', 'operations'],
    url: 'https://flytbase.com/case-studies/anglo-american-autonomous-mining-drones-peru-case-study',
  },
  {
    id: 'shell-energy',
    customer: 'Shell',
    region: 'Global',
    vertical: 'energy / hazardous industrial sites',
    summary:
      'Shell trusts FlytBase for mission-critical autonomous drone operations across large, safety-critical industrial sites.',
    bestFor: ['hse', 'general'],
    url: 'https://flytbase.com/',
  },
  {
    id: 'csx-rail',
    customer: 'CSX',
    region: 'North America',
    vertical: 'rail / large 24x7 industrial infrastructure',
    summary:
      'CSX uses FlytBase for 24/7 autonomous aerial operations across sprawling, high-risk industrial rail yards where manual inspections are slow and hazardous.',
    bestFor: ['operations', 'site_director'],
    url: 'https://flytbase.com/',
  },
];

export const DEFAULT_BRIEF = {
  vertical: 'Large-scale lithium, copper, and iron ore mining operations in Latin America',
  reference: 'Sociedad Química y Minera de Chile (SQM)',
  roles: 'Head of Operations, VP of HSE, Site Director',
  angle: 'Autonomous drone inspection replacing contracted crews at hazardous, 24/7 extraction sites',
  customers: 'SQM, Anglo American, NovaAndino, Codelco, Shell, CSX, UK Police, Airbus, Dole, Statnett',
  sender: 'Vadic Jaiswal',
  senderTitle: 'BDR - Outbound',
  languageMode: 'both', // 'en' | 'es' | 'both'
  count: 3,
  maxContactsPerAccount: 3,
  generateVariants: true,
  generateSequence: true,
  proofPoints: DEFAULT_PROOF_POINTS.map(p => `${p.customer}: ${p.summary}`).join('\n'),
  csv: '',
};

export const LOW_CREDIBILITY_DOMAINS = [
  'instagram.com',
  'tiktok.com',
  'facebook.com',
  'x.com',
  'twitter.com',
  'pinterest.com',
  'reddit.com',
];

export const LISTICLE_DOMAINS = [
  'tamtam.ai',
  'zoominfo.com',
  'rocketreach.co',
  'signalhire.com',
  'apollo.io',
];

export const ICP_WEIGHTS = {
  scale: 25,
  verticalFit: 25,
  geography: 20,
  hazardAnd24x7: 15,
  techAndExpansion: 15,
};

export const COMPETITOR_DRONE_VENDORS = [
  'percepto',
  'skydio',
  'dronedeploy',
  'flyability',
  'ondas',
  'aileron',
  'azur drones',
  'dronematrix',
  'nokia drone',
  'aerodyne',
  'terra drone',
];

export const PERSONA_PLAYBOOKS = {
  operations: {
    label: 'Head of Operations / Gerente de Operaciones',
    match: /(operation|operacion|plant|processing|milling|production|produccion|mine manager|superintendent)/i,
    priorities: [
      'inspection cycle time (days/weeks down to hours)',
      'uptime, leach recovery, haul-road & asset availability',
      'eliminating truck travel and manual bottlenecks across vast sites',
    ],
    ctaStyle: 'peer operational benchmark / 20-min workflow comparison',
    defaultProofOrder: ['sqm-chile', 'anglo-quellaveco', 'csx-rail', 'shell-energy'],
  },
  hse: {
    label: 'VP of HSE / Gerente de Seguridad, Salud y Medio Ambiente',
    match: /(hse|ehs|hsse|safety|seguridad|health|salud|environment|medio ambiente|sso|ssoma|sustainability)/i,
    priorities: [
      'removing field crews and contractors from high-risk or remote inspection zones',
      'reducing manual exposure hours at hazardous, 24/7 industrial sites',
      'repeatable, well-documented site inspections without putting personnel on site',
    ],
    ctaStyle: 'safety exposure reduction walkthrough / 20-min call',
    defaultProofOrder: ['anglo-quellaveco', 'shell-energy', 'sqm-chile', 'csx-rail'],
  },
  site_director: {
    label: 'Site Director / Gerente General de Faena',
    match: /(site director|general manager|gerente general|faena|mine director|vp mining|country manager|asset director|director de operaciones)/i,
    priorities: [
      'contractor inspection spend vs autonomous dock ROI',
      'multi-site standardization, BVLOS readiness, and local partner execution',
      'safe, continuous 24/7 visibility across remote operations',
    ],
    ctaStyle: 'executive peer benchmark from Chile/Peru / 20-min call',
    defaultProofOrder: ['csx-rail', 'sqm-chile', 'anglo-quellaveco', 'shell-energy'],
  },
  general: {
    label: 'Mining Executive',
    match: /.*/,
    priorities: [
      'autonomous 24/7 aerial visibility at large industrial extraction sites',
      'lower contractor exposure and faster inspection turnaround',
    ],
    ctaStyle: 'low-friction 20-min intro call',
    defaultProofOrder: ['sqm-chile', 'anglo-quellaveco', 'shell-energy', 'csx-rail'],
  },
};

export const BANNED_PHRASES_EN = [
  'i hope this finds you well',
  'i hope this email finds you well',
  'in today\'s fast-paced',
  'game-changer',
  'game changer',
  'revolutionary',
  'revolutionize',
  'synergy',
  'cut through the noise',
  'quick question for you',
  'reaching out because',
  'circle back',
  'just checking in',
  'delve',
  'leverage our cutting-edge',
  'unlock unprecedented',
];

export const BANNED_PHRASES_ES = [
  'espero que se encuentre bien',
  'espero que este correo te encuentre bien',
  'revolucionario',
  'sinergia',
  'en el mundo actual',
  'solución integral de vanguardia',
  'me pongo en contacto porque',
];
