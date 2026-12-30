import fs from 'fs';
import path from 'path';
import { config } from './config';
import { callGeminiTriage } from './gemini';
import {
  predictWithModel,
  TrainedModelArtifact,
  TrainingSample,
  trainTextModel,
} from './ml/textClassifier';
import { Department, Incident, PriorityLevel } from './types';

export interface SuggestionResult {
  source: 'RULE_BASED' | 'ML_TRAINED' | 'AI_ASSISTED';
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

const BASELINE_DATA_PATH = path.resolve(__dirname, 'ml/trainingData.json');
const MODEL_ARTIFACT_PATH = path.resolve(__dirname, 'ml/model.json');

let activeModel: TrainedModelArtifact | null = null;

function loadActiveModel(): TrainedModelArtifact | null {
  if (activeModel) return activeModel;
  try {
    if (fs.existsSync(MODEL_ARTIFACT_PATH)) {
      activeModel = JSON.parse(
        fs.readFileSync(MODEL_ARTIFACT_PATH, 'utf8')
      ) as TrainedModelArtifact;
      return activeModel;
    }
    if (fs.existsSync(BASELINE_DATA_PATH)) {
      const samples = JSON.parse(
        fs.readFileSync(BASELINE_DATA_PATH, 'utf8')
      ) as TrainingSample[];
      activeModel = trainTextModel(samples, '1.0.0');
      return activeModel;
    }
  } catch (err) {
    console.warn('[ml] Failed to load model artifact:', err);
  }
  return null;
}

export function getClassifierStatus() {
  const model = loadActiveModel();
  return {
    gemini_enabled: Boolean(config.geminiApiKey),
    gemini_model: config.geminiApiKey ? config.geminiModel : null,
    ml_model_loaded: Boolean(model),
    ml_version: model?.version || null,
    ml_trained_at: model?.trained_at || null,
    ml_sample_count: model?.sample_count || 0,
    ml_vocab_size: model?.category_model.vocab.length || 0,
    active_pipeline: config.geminiApiKey
      ? ['GEMINI_MULTIMODAL', 'ML_NAIVE_BAYES', 'RULE_BASED']
      : ['ML_NAIVE_BAYES', 'RULE_BASED'],
  };
}

/**
 * Retrains the in-memory Naive Bayes model by combining the baseline labeled dataset
 * with real incidents stored in the database (feedback loop from reviewer corrections).
 */
export function retrainClassifierFromIncidents(incidents: Incident[]) {
  let baseline: TrainingSample[] = [];
  if (fs.existsSync(BASELINE_DATA_PATH)) {
    baseline = JSON.parse(fs.readFileSync(BASELINE_DATA_PATH, 'utf8')) as TrainingSample[];
  }

  const liveSamples: TrainingSample[] = incidents
    .filter((i) => i.status !== 'DUPLICATE_LINKED' && i.status !== 'REJECTED')
    .map((i) => ({
      text: `${i.title} ${i.description}`,
      category: i.category,
      priority: i.priority,
    }));

  const combined = [...baseline, ...liveSamples];
  const version = `1.${liveSamples.length}.${Math.floor(Date.now() / 1000) % 1000}`;
  activeModel = trainTextModel(combined, version);

  return {
    version: activeModel.version,
    baseline_samples: baseline.length,
    live_incident_samples: liveSamples.length,
    total_samples: activeModel.sample_count,
    vocab_size: activeModel.category_model.vocab.length,
    trained_at: activeModel.trained_at,
  };
}

const CATEGORY_KEYWORDS: Array<{
  category: string;
  keywords: string[];
  priorityHint?: PriorityLevel;
}> = [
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

function matchDepartment(departments: Department[], category: string): Department | undefined {
  const activeDepts = departments.filter((d) => d.active);
  return (
    activeDepts.find((d) =>
      d.categories.some((c) => c.toLowerCase() === category.toLowerCase())
    ) ||
    activeDepts.find((d) =>
      d.name.toLowerCase().includes(category.split(' ')[0].toLowerCase())
    ) ||
    activeDepts[0]
  );
}

function findDuplicateCandidates(params: {
  title: string;
  description: string;
  block: string;
  floor: string;
  room_or_area: string;
  existingIncidents: Incident[];
  excludeIncidentId?: string;
}) {
  const targetTokens = tokenize(`${params.title} ${params.description} ${params.room_or_area}`);
  return params.existingIncidents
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
      const locBonus =
        sameBlock && sameFloor && sameRoom ? 0.35 : sameBlock && sameFloor ? 0.15 : 0;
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
        params.categories.find((c) =>
          c.toLowerCase().includes(rule.category.split(' ')[0].toLowerCase())
        );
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

  const deptMatch = matchDepartment(params.departments, bestCategory);
  const confidence: 'LOW' | 'MEDIUM' | 'HIGH' =
    bestScore >= 2 ? 'HIGH' : bestScore === 1 ? 'MEDIUM' : 'LOW';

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
    duplicate_candidates: findDuplicateCandidates(params),
  };
}

/**
 * 3-Tier Hybrid AI Pipeline:
 *   1. Gemini Multimodal API (text + live issue photo, never selfie) when GEMINI_API_KEY is set
 *   2. Custom-trained Naive Bayes text classifier (model.json / online retrained)
 *   3. Rule-based keyword engine fallback
 */
export async function getHybridSuggestion(params: {
  title: string;
  description: string;
  block: string;
  floor: string;
  room_or_area: string;
  departments: Department[];
  categories: string[];
  existingIncidents: Incident[];
  issuePhotoDataUrl?: string;
  excludeIncidentId?: string;
}): Promise<SuggestionResult> {
  const duplicateCandidates = findDuplicateCandidates(params);

  // Tier 1: Gemini Multimodal API (if configured)
  if (config.geminiApiKey) {
    const gemini = await callGeminiTriage({
      title: params.title,
      description: params.description,
      block: params.block,
      floor: params.floor,
      room_or_area: params.room_or_area,
      allowedCategories: params.categories,
      issuePhotoDataUrl: params.issuePhotoDataUrl,
    });
    if (gemini) {
      const dept = matchDepartment(params.departments, gemini.category);
      return {
        source: 'AI_ASSISTED',
        suggested_category: gemini.category,
        suggested_priority: gemini.priority,
        suggested_department_id: dept?.id || '',
        suggested_department_name: dept?.name || 'General Maintenance',
        confidence_label: gemini.confidence_label,
        rationale: `Gemini AI (${config.geminiModel}${
          params.issuePhotoDataUrl ? ' + issue photo' : ''
        }): ${gemini.rationale} Reviewers can override.`,
        duplicate_candidates: duplicateCandidates,
      };
    }
  }

  // Tier 2: Custom-trained Naive Bayes text classifier
  const model = loadActiveModel();
  if (model) {
    const pred = predictWithModel(model, `${params.title} ${params.description}`);
    const matchedCat =
      params.categories.find((c) => c.toLowerCase() === pred.category.toLowerCase()) ||
      params.categories.find((c) =>
        c.toLowerCase().includes(pred.category.split(' ')[0].toLowerCase())
      );

    if (matchedCat && pred.categoryConfidence >= 0.25) {
      const dept = matchDepartment(params.departments, matchedCat);
      return {
        source: 'ML_TRAINED',
        suggested_category: matchedCat,
        suggested_priority: pred.priority,
        suggested_department_id: dept?.id || '',
        suggested_department_name: dept?.name || 'General Maintenance',
        confidence_label: pred.confidenceLabel,
        rationale: `Custom-trained Naive Bayes model v${model.version} (${model.sample_count} labeled complaints; category ${Math.round(
          pred.categoryConfidence * 100
        )}%, priority ${Math.round(pred.priorityConfidence * 100)}%). Reviewers can override.`,
        duplicate_candidates: duplicateCandidates,
      };
    }
  }

  // Tier 3: Rule-based fallback
  return generateRuleBasedSuggestion(params);
}
