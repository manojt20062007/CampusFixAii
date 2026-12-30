import { Department, Incident, PriorityLevel } from './types';

interface SuggestionResult {
  source: 'RULE_BASED' | 'AI_ASSISTED';
  suggested_category: string;
  suggested_priority: PriorityLevel;
  suggested_department_id: string;
  suggested_department_name: string;
  confidence_label: 'LOW' | 'MEDIUM' | 'HIGH';
  rationale: string;
  duplicate_candidates: Array<{
    incident_id: string;
    reference_code: string;
    title: string;
    status: Incident['status'];
    similarity_score: number;
    reason: string;
  }>;
}

const CATEGORY_KEYWORDS: Array<{ category: string; keywords: string[]; priorityHint?: PriorityLevel }> = [
  {
    category: 'Electrical',
    keywords: ['spark', 'short circuit', 'wire', 'power', 'socket', 'switch', 'fan', 'light', 'tube', 'mcb', 'outage', 'blackout', 'electric'],
    priorityHint: 'HIGH',
  },
  {
    category: 'Plumbing',
    keywords: ['leak', 'water', 'pipe', 'tap', 'flush', 'washroom', 'restroom', 'drain', 'overflow', 'toilet', 'sink', 'plumb'],
    priorityHint: 'MEDIUM',
  },
  {
    category: 'HVAC / AC',
    keywords: ['ac', 'air condition', 'cooler', 'vent', 'thermostat', 'cooling', 'heat', 'hvac'],
    priorityHint: 'MEDIUM',
  },
  {
    category: 'IT / Network',
    keywords: ['wifi', 'wi-fi', 'internet', 'router', 'lan', 'projector', 'smartboard', 'computer', 'lab pc', 'network', 'printer'],
    priorityHint: 'MEDIUM',
  },
  {
    category: 'Safety & Security',
    keywords: ['fire', 'smoke', 'alarm', 'lock', 'broken glass', 'railing', 'hazard', 'gas', 'emergency', 'unsafe', 'cctv'],
    priorityHint: 'CRITICAL',
  },
  {
    category: 'Civil & Structural',
    keywords: ['wall', 'crack', 'ceiling', 'plaster', 'tile', 'door', 'window', 'stair', 'floor', 'roof', 'seepage'],
    priorityHint: 'MEDIUM',
  },
  {
    category: 'Furniture',
    keywords: ['chair', 'desk', 'bench', 'table', 'board', 'cupboard', 'locker', 'podium'],
    priorityHint: 'LOW',
  },
  {
    category: 'Housekeeping',
    keywords: ['garbage', 'trash', 'clean', 'smell', 'stain', 'pest', 'spill', 'dust'],
    priorityHint: 'LOW',
  },
];

const CRITICAL_TERMS = ['fire', 'smoke', 'spark', 'short circuit', 'electrocute', 'gas leak', 'collapse', 'hazard', 'emergency', 'flood'];
const HIGH_TERMS = ['burst', 'overflow', 'blackout', 'no power', 'broken lock', 'broken glass', 'unsafe', 'main gate', 'outage'];
const LOW_TERMS = ['loose', 'squeak', 'paint', 'minor', 'cosmetic', 'wobble', 'dust'];

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3)
  );
}

export function generateRuleBasedSuggestion(params: {
  title: string;
  description: string;
  block: string;
  floor: string;
  room_or_area: string;
  departments: Department[];
  categories: string[];
  existingIncidents: Incident[];
  excludeIncidentId?: string;
}): SuggestionResult {
  const combined = `${params.title} ${params.description}`.toLowerCase();

  let bestCategory = params.categories[0] || 'General Maintenance';
  let bestScore = 0;
  let matchedTerms: string[] = [];

  for (const rule of CATEGORY_KEYWORDS) {
    const hits = rule.keywords.filter((kw) => combined.includes(kw));
    if (hits.length > bestScore) {
      bestScore = hits.length;
      const available =
        params.categories.find((c) => c.toLowerCase() === rule.category.toLowerCase()) ||
        params.categories.find((c) => c.toLowerCase().includes(rule.category.split(' ')[0].toLowerCase()));
      bestCategory = available || rule.category;
      matchedTerms = hits;
    }
  }

  let suggestedPriority: PriorityLevel = 'MEDIUM';
  let priorityReason = 'Default priority for standard campus maintenance reports.';
  if (CRITICAL_TERMS.some((t) => combined.includes(t))) {
    suggestedPriority = 'CRITICAL';
    priorityReason = 'Detected urgent safety/hazard terminology.';
  } else if (HIGH_TERMS.some((t) => combined.includes(t))) {
    suggestedPriority = 'HIGH';
    priorityReason = 'Detected high-impact service disruption terminology.';
  } else if (LOW_TERMS.some((t) => combined.includes(t))) {
    suggestedPriority = 'LOW';
    priorityReason = 'Detected minor or cosmetic maintenance terminology.';
  }

  const activeDepts = params.departments.filter((d) => d.active);
  const deptMatch =
    activeDepts.find((d) =>
      d.categories.some((c) => c.toLowerCase() === bestCategory.toLowerCase())
    ) ||
    activeDepts.find((d) => d.name.toLowerCase().includes(bestCategory.split(' ')[0].toLowerCase())) ||
    activeDepts[0];

  const confidence: 'LOW' | 'MEDIUM' | 'HIGH' =
    bestScore >= 2 ? 'HIGH' : bestScore === 1 ? 'MEDIUM' : 'LOW';

  // Duplicate candidate detection (same tenant, non-closed, matching location or high token overlap)
  const targetTokens = tokenize(`${params.title} ${params.description} ${params.room_or_area}`);
  const duplicateCandidates = params.existingIncidents
    .filter(
      (inc) =>
        inc.id !== params.excludeIncidentId &&
        inc.status !== 'CLOSED' &&
        inc.status !== 'DUPLICATE_LINKED'
    )
    .map((inc) => {
      const sameBlock = inc.block.toLowerCase() === params.block.toLowerCase();
      const sameFloor = inc.floor.toLowerCase() === params.floor.toLowerCase();
      const sameRoom = inc.room_or_area.toLowerCase() === params.room_or_area.toLowerCase();
      const incTokens = tokenize(`${inc.title} ${inc.description} ${inc.room_or_area}`);
      let overlap = 0;
      targetTokens.forEach((t) => {
        if (incTokens.has(t)) overlap++;
      });
      const jaccard =
        targetTokens.size + incTokens.size - overlap > 0
          ? overlap / (targetTokens.size + incTokens.size - overlap)
          : 0;
      const locBonus = sameBlock && sameFloor && sameRoom ? 0.35 : sameBlock && sameFloor ? 0.15 : 0;
      const score = Math.min(0.99, Number((jaccard * 0.8 + locBonus).toFixed(2)));
      const reasons: string[] = [];
      if (sameBlock && sameFloor && sameRoom) reasons.push('Same block, floor, and room');
      else if (sameBlock && sameFloor) reasons.push('Same block and floor');
      if (overlap >= 2) reasons.push(`${overlap} matching keywords`);
      return {
        incident_id: inc.id,
        reference_code: inc.reference_code,
        title: inc.title,
        status: inc.status,
        similarity_score: score,
        reason: reasons.join(' · ') || 'Similar complaint text',
      };
    })
    .filter((c) => c.similarity_score >= 0.32)
    .sort((a, b) => b.similarity_score - a.similarity_score)
    .slice(0, 4);

  return {
    source: 'RULE_BASED',
    suggested_category: bestCategory,
    suggested_priority: suggestedPriority,
    suggested_department_id: deptMatch?.id || '',
    suggested_department_name: deptMatch?.name || 'General Maintenance',
    confidence_label: confidence,
    rationale:
      matchedTerms.length > 0
        ? `Rule-based match on keywords (${matchedTerms.slice(0, 4).join(', ')}). ${priorityReason} Reviewers can override.`
        : `No strong keyword match found; defaulted to ${bestCategory}. ${priorityReason} Reviewers can override.`,
    duplicate_candidates: duplicateCandidates,
  };
}
