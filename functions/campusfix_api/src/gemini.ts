import { config } from './config';
import { PriorityLevel } from './types';

export interface GeminiTriageOutput {
  category: string;
  priority: PriorityLevel;
  confidence_label: 'LOW' | 'MEDIUM' | 'HIGH';
  rationale: string;
}

/**
 * Calls the Gemini REST API (multimodal: complaint text + optional live issue photo).
 * STRICT PRIVACY: Never pass the reporter selfie to external AI APIs.
 * Returns null cleanly on missing API key, timeout, or invalid response so
 * CampusFix AI falls back seamlessly to the custom-trained ML model.
 */
export async function callGeminiTriage(params: {
  title: string;
  description: string;
  block: string;
  floor: string;
  room_or_area: string;
  allowedCategories: string[];
  issuePhotoDataUrl?: string;
}): Promise<GeminiTriageOutput | null> {
  const apiKey = config.geminiApiKey;
  if (!apiKey) return null;

  const model = config.geminiModel || 'gemini-2.0-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const prompt = [
    'You are CampusFix AI, a college campus infrastructure triage assistant.',
    'Classify this complaint into ONE category from the allowed list and ONE priority (LOW, MEDIUM, HIGH, CRITICAL).',
    `Allowed categories: ${params.allowedCategories.join(', ')}`,
    `Location: ${params.block} | ${params.floor} | ${params.room_or_area}`,
    `Title: ${params.title}`,
    `Description: ${params.description}`,
    'Respond ONLY with compact JSON matching:',
    '{"category":"<exact allowed category>","priority":"LOW|MEDIUM|HIGH|CRITICAL","confidence_label":"LOW|MEDIUM|HIGH","rationale":"<1 short sentence explaining visual/text evidence>"}',
  ].join('\n');

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];

  if (params.issuePhotoDataUrl) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
      params.issuePhotoDataUrl
    );
    if (match) {
      parts.push({
        inline_data: {
          mime_type: match[1],
          data: match[2],
        },
      });
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 200,
          responseMimeType: 'application/json',
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      console.warn(`[gemini] HTTP ${res.status} — falling back to trained ML classifier.`);
      return null;
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;

    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as Partial<GeminiTriageOutput>;

    const validPriorities: PriorityLevel[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
    const matchedCategory =
      params.allowedCategories.find(
        (c) => c.toLowerCase() === String(parsed.category || '').toLowerCase()
      ) || params.allowedCategories[0];

    const priority = validPriorities.includes(parsed.priority as PriorityLevel)
      ? (parsed.priority as PriorityLevel)
      : 'MEDIUM';

    const conf =
      parsed.confidence_label === 'HIGH' ||
      parsed.confidence_label === 'MEDIUM' ||
      parsed.confidence_label === 'LOW'
        ? parsed.confidence_label
        : 'MEDIUM';

    return {
      category: matchedCategory,
      priority,
      confidence_label: conf,
      rationale: String(parsed.rationale || 'Classified via Gemini multimodal analysis.').slice(
        0,
        280
      ),
    };
  } catch (err) {
    console.warn(
      '[gemini] Triage request failed — falling back to trained ML classifier:',
      err instanceof Error ? err.message : err
    );
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
