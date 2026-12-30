import { PriorityLevel } from '../types';

export interface TrainingSample {
  text: string;
  category: string;
  priority: PriorityLevel;
}

interface LabelCounts {
  docCount: number;
  tokenCount: number;
  tokens: Record<string, number>;
}

export interface SerializedNaiveBayes {
  totalDocs: number;
  vocab: string[];
  classes: Record<string, LabelCounts>;
}

export interface TrainedModelArtifact {
  version: string;
  trained_at: string;
  sample_count: number;
  category_model: SerializedNaiveBayes;
  priority_model: SerializedNaiveBayes;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'near', 'from', 'that', 'this', 'have', 'has',
  'was', 'were', 'are', 'not', 'but', 'into', 'onto', 'over', 'under', 'only',
  'will', 'cant', 'cannot', 'been', 'being', 'about', 'after', 'before',
]);

export function extractTokens(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  const tokens: string[] = [...words];
  // Add bigrams for stronger domain phrase matching (e.g., "power socket", "water leak")
  for (let i = 0; i < words.length - 1; i++) {
    tokens.push(`${words[i]}_${words[i + 1]}`);
  }
  return tokens;
}

function trainNaiveBayes(items: Array<{ text: string; label: string }>): SerializedNaiveBayes {
  const classes: Record<string, LabelCounts> = {};
  const vocabSet = new Set<string>();

  for (const item of items) {
    if (!classes[item.label]) {
      classes[item.label] = { docCount: 0, tokenCount: 0, tokens: {} };
    }
    const cls = classes[item.label];
    cls.docCount += 1;
    const toks = extractTokens(item.text);
    for (const tok of toks) {
      vocabSet.add(tok);
      cls.tokens[tok] = (cls.tokens[tok] || 0) + 1;
      cls.tokenCount += 1;
    }
  }

  return {
    totalDocs: items.length,
    vocab: Array.from(vocabSet),
    classes,
  };
}

function predictNaiveBayes(
  model: SerializedNaiveBayes,
  text: string
): { label: string; probability: number; scores: Record<string, number> } {
  const labels = Object.keys(model.classes);
  if (labels.length === 0 || model.totalDocs === 0) {
    return { label: '', probability: 0, scores: {} };
  }

  const tokens = extractTokens(text);
  const vocabSize = Math.max(1, model.vocab.length);
  const logProbs: Record<string, number> = {};
  let maxLog = -Infinity;

  for (const label of labels) {
    const cls = model.classes[label];
    // Log prior with mild Laplace smoothing
    let logP = Math.log((cls.docCount + 0.5) / (model.totalDocs + labels.length * 0.5));
    const denom = cls.tokenCount + vocabSize;
    for (const tok of tokens) {
      const count = cls.tokens[tok] || 0;
      logP += Math.log((count + 1) / denom);
    }
    logProbs[label] = logP;
    if (logP > maxLog) maxLog = logP;
  }

  // Softmax normalization
  const expVals: Record<string, number> = {};
  let sumExp = 0;
  for (const label of labels) {
    const e = Math.exp(logProbs[label] - maxLog);
    expVals[label] = e;
    sumExp += e;
  }

  let bestLabel = labels[0];
  let bestProb = -1;
  const scores: Record<string, number> = {};
  for (const label of labels) {
    const p = sumExp > 0 ? expVals[label] / sumExp : 0;
    scores[label] = Number(p.toFixed(4));
    if (p > bestProb) {
      bestProb = p;
      bestLabel = label;
    }
  }

  return { label: bestLabel, probability: bestProb, scores };
}

export function trainTextModel(samples: TrainingSample[], version = '1.0.0'): TrainedModelArtifact {
  return {
    version,
    trained_at: new Date().toISOString(),
    sample_count: samples.length,
    category_model: trainNaiveBayes(samples.map((s) => ({ text: s.text, label: s.category }))),
    priority_model: trainNaiveBayes(samples.map((s) => ({ text: s.text, label: s.priority }))),
  };
}

export function predictWithModel(
  model: TrainedModelArtifact,
  text: string
): {
  category: string;
  categoryConfidence: number;
  priority: PriorityLevel;
  priorityConfidence: number;
  confidenceLabel: 'LOW' | 'MEDIUM' | 'HIGH';
} {
  const cat = predictNaiveBayes(model.category_model, text);
  const pri = predictNaiveBayes(model.priority_model, text);

  const avg = (cat.probability + pri.probability) / 2;
  const confidenceLabel: 'LOW' | 'MEDIUM' | 'HIGH' =
    cat.probability >= 0.6 && avg >= 0.48 ? 'HIGH' : cat.probability >= 0.35 ? 'MEDIUM' : 'LOW';

  const validPriorities: PriorityLevel[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
  const priority = validPriorities.includes(pri.label as PriorityLevel)
    ? (pri.label as PriorityLevel)
    : 'MEDIUM';

  return {
    category: cat.label,
    categoryConfidence: Number(cat.probability.toFixed(2)),
    priority,
    priorityConfidence: Number(pri.probability.toFixed(2)),
    confidenceLabel,
  };
}
