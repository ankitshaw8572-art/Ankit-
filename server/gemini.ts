import { GoogleGenAI, Type } from '@google/genai';

let cachedAiClient: GoogleGenAI | null = null;
let cachedTtsAiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

function getTtsAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  if (!cachedTtsAiClient) {
    cachedTtsAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAiClient;
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } {
  const match = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid base64 image data URL.');
  }
  return { mimeType: match[1], data: match[2] };
}

export async function analyzePhotoMatch(referenceDataUrl: string, capturedDataUrl: string) {
  const ai = getAiClient();
  const refPart = parseDataUrl(referenceDataUrl);
  const capPart = parseDataUrl(capturedDataUrl);

  const response = await ai.models.generateContent({
    model: 'gemini-helium',
    contents: {
      parts: [
        { inlineData: refPart },
        { inlineData: capPart },
        {
          text: 'Compare the first reference photo with the second captured photo for identity / subject verification. Determine if they depict the same person or subject, estimate a realistic confidence score from 0 to 100, list key visual similarities or discrepancies, and indicate whether manual human review is required (always require manual review if confidence < 75 or not matched). Note: AI matching alone is never final identity proof.',
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          matched: { type: Type.BOOLEAN },
          confidence: { type: Type.NUMBER },
          analysis: { type: Type.STRING },
          differences: { type: Type.ARRAY, items: { type: Type.STRING } },
          manualReviewRequired: { type: Type.BOOLEAN },
        },
        required: ['matched', 'confidence', 'analysis', 'differences', 'manualReviewRequired'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  const confidence = Number(parsed.confidence ?? 0);
  const matched = Boolean(parsed.matched) && confidence >= 70;
  return {
    matched,
    confidence,
    analysis: String(parsed.analysis ?? 'Comparison completed.'),
    differences: Array.isArray(parsed.differences) ? parsed.differences.map(String) : [],
    manualReviewRequired: Boolean(parsed.manualReviewRequired) || !matched || confidence < 75,
  };
}

export async function extractTextOcr(
  images: string[],
  mode: 'printed' | 'handwritten' | 'auto',
  languageHint: string
) {
  const ai = getAiClient();
  const imageParts = images.map((img) => ({ inlineData: parseDataUrl(img) }));
  const modePrompt =
    mode === 'handwritten'
      ? 'Focus on careful recognition of handwritten text.'
      : mode === 'printed'
        ? 'Focus on clean, exact extraction of printed typography and tables.'
        : 'Extract both printed and handwritten text accurately.';

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-helium',
      contents: {
        parts: [
          ...imageParts,
          {
            text: `Perform high-accuracy OCR on the provided image(s). ${modePrompt} Preserve line breaks and structure. Language hint: ${languageHint || 'Auto (supports English, Hindi, Bengali, and other Indian/global scripts)'}. Return JSON with extractedText and detectedLanguages.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            extractedText: { type: Type.STRING },
            detectedLanguages: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['extractedText', 'detectedLanguages'],
        },
      },
    });

    return JSON.parse((response.text ?? '{"extractedText":"","detectedLanguages":[]}').trim());
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      return {
        extractedText:
          '[Notice: AI free-tier quota is currently exhausted. Standard OCR is temporarily resting. Please try again later or check API key billing.]',
        detectedLanguages: ['en'],
      };
    }
    throw err;
  }
}

export async function translateText(text: string, sourceLang: string, targetLang: string) {
  const ai = getAiClient();
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-helium',
      contents: `Translate the following text accurately.\nSource Language: ${sourceLang || 'Auto-detect'}\nTarget Language: ${targetLang}\n\nText:\n${text}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedLanguage: { type: Type.STRING },
            translatedText: { type: Type.STRING },
          },
          required: ['detectedLanguage', 'translatedText'],
        },
      },
    });

    return JSON.parse((response.text ?? '{}').trim());
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      return {
        detectedLanguage: sourceLang || 'Auto',
        translatedText: text,
      };
    }
    throw err;
  }
}

const uiTranslationServerCache = new Map<string, string>();
let uiTranslateCooldownUntil = 0;

function isQuotaExhaustedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /429|RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(msg);
}

export async function translateUiBatch(
  texts: string[],
  targetLang: string
): Promise<Record<string, string>> {
  const cleanLang = (targetLang || 'English').trim();
  const result: Record<string, string> = {};
  if (!cleanLang || cleanLang === 'English') {
    for (const item of texts) result[item] = item;
    return result;
  }

  const missing: string[] = [];
  for (const raw of texts) {
    const clean = (raw || '').trim();
    if (!clean) continue;
    const cacheKey = `${cleanLang}::${clean}`;
    const cached = uiTranslationServerCache.get(cacheKey);
    if (cached) {
      result[clean] = cached;
    } else if (!missing.includes(clean)) {
      missing.push(clean);
    }
  }

  if (missing.length === 0 || Date.now() < uiTranslateCooldownUntil) {
    return result;
  }

  const ai = getAiClient();
  const capped = missing.slice(0, 60);
  let response;
  try {
    response = await ai.models.generateContent({
      model: 'gemini-helium',
      contents: `Translate each short web-portal UI label, button text, heading, or message below from English into ${cleanLang}.
Rules:
- Keep technical acronyms/units/shortcuts like EID, SID, PIN, DIGIPIN, OCR, IST, GB, MB, KB, PDF, JSON, IP, CTRL+B intact where natural.
- Keep translations concise, natural, and UI-friendly.
- For "Hinglish", write natural Hindi/English words in Roman script (e.g., "Settings aur Personalization Center", "Aaj ka Kaam").
- Return JSON with a "translations" array in the exact same order and exact length (${capped.length}) as the input items.

Input items:
${JSON.stringify(capped)}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            translations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['translations'],
        },
      },
    });
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      uiTranslateCooldownUntil = Date.now() + 10 * 60 * 1000;
      return result;
    }
    throw err;
  }

  try {
    const parsed = JSON.parse((response.text ?? '{"translations":[]}').trim()) as {
      translations?: string[];
    };
    const arr = Array.isArray(parsed.translations) ? parsed.translations : [];
    for (let i = 0; i < capped.length; i++) {
      const src = capped[i];
      const translated = typeof arr[i] === 'string' && arr[i].trim() ? arr[i].trim() : src;
      result[src] = translated;
      if (uiTranslationServerCache.size >= 3000) {
        const firstKey = uiTranslationServerCache.keys().next().value;
        if (firstKey) uiTranslationServerCache.delete(firstKey);
      }
      uiTranslationServerCache.set(`${cleanLang}::${src}`, translated);
    }
  } catch {
    for (const src of capped) {
      result[src] = src;
    }
  }

  return result;
}

export async function circleToSearch(params: {
  selectedText?: string;
  imageDataUrl?: string;
  targetLanguage: string;
}) {
  const ai = getAiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.imageDataUrl) {
    parts.push({ inlineData: parseDataUrl(params.imageDataUrl) });
  }

  const queryDesc = params.selectedText
    ? `Selected text: "${params.selectedText}".`
    : 'Analyze the circled/selected visual region.';

  parts.push({
    text: `You are powering a built-in Circle to Search utility. ${queryDesc}
Provide:
1. Object / Entity / Concept Identification
2. Translation into ${params.targetLanguage || 'English'} (if applicable)
3. Clear, helpful explanation and factual context
4. Relevant search insights`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-helium',
    contents: { parts },
    config: {
      tools: [{ googleSearch: {} }],
    },
  });

  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources = chunks
    .map((c) => c.web)
    .filter((w): w is { uri: string; title: string } => Boolean(w?.uri))
    .map((w) => ({ title: w.title || w.uri, uri: w.uri }));

  return {
    answer: response.text ?? 'No explanation returned.',
    sources,
  };
}

export async function askTutorialAssistant(params: {
  question: string;
  language: string;
  role: 'admin' | 'agent';
}) {
  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-helium',
    contents: params.question,
    config: {
      systemInstruction: `You are the built-in Tutorial Assistant for Dharmendra Working Portal.
Respond strictly in ${params.language || 'English'} with clear, numbered step-by-step instructions.
Current user role: ${params.role.toUpperCase()}.
Platform workflows you explain accurately:
- Login: Email & Password (no OTP), plus Registered Mobile cross-check for Agents.
- Email + Mobile Cross-Check Recovery: Enter registered email & mobile; if matched, use the secure recovery link to view User ID & set a new password (old password is never shown).
- File Opener & Manager: Open, view, annotate, sign, and convert PDF, Word, Excel, PowerPoint, Image, Text, and ZIP files.
- Maintenance & Agent Login Red Bar: Admin starts/schedules IST maintenance; Agents see a red countdown bar on the login page.
- Settings, Smart Notifications & App Lock: Appearance (Light default), 4 Experience modes, category toggles, and App PIN / Biometric lock.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answer: { type: Type.STRING },
          steps: { type: Type.ARRAY, items: { type: Type.STRING } },
          relatedSection: { type: Type.STRING },
        },
        required: ['answer', 'steps', 'relatedSection'],
      },
    },
  });

  const parsed = JSON.parse(response.text || '{}') as {
    answer?: string;
    steps?: string[];
    relatedSection?: string;
  };
  const answer = parsed.answer || 'Unable to generate guidance right now.';
  const steps = Array.isArray(parsed.steps) ? parsed.steps : [];
  const relatedSection = parsed.relatedSection || 'Portal Guide';
  const reply = steps.length
    ? `${answer}\n\n${steps.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}`
    : answer;

  return {
    reply,
    answer,
    steps,
    relatedSection,
  };
}

export async function analyzeDocumentWithAi(params: {
  task:
    | 'summary'
    | 'qa'
    | 'highlight'
    | 'search'
    | 'translate'
    | 'missing_fields'
    | 'extract_info';
  fileName: string;
  textContent?: string;
  imageDataUrl?: string;
  query?: string;
  targetLanguage?: string;
}) {
  const ai = getAiClient();
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.imageDataUrl) {
    parts.push({ inlineData: parseDataUrl(params.imageDataUrl) });
  }
  const snippet = (params.textContent || '').slice(0, 24000);
  const taskPrompts: Record<typeof params.task, string> = {
    summary: 'Provide a concise executive summary and bulleted key takeaways of this document.',
    qa: `Answer the following question accurately based ONLY on the document: "${params.query || 'Summarize key points.'}"`,
    highlight: 'Extract and highlight all critical facts, deadlines, amounts, action items, and compliance clauses.',
    search: `Search the document for all matching Names, Dates, IDs, or references related to: "${params.query || 'all names, dates, and IDs'}".`,
    translate: `Translate the document content accurately into ${params.targetLanguage || 'English'} preserving structure.`,
    missing_fields: 'Inspect the document like a verification checklist and list any missing fields, blank signatures, incomplete IDs, or pending verification items.',
    extract_info: 'Extract structured document information (Entity Names, IDs, Dates, Contact Details, Document Type, Status) cleanly.',
  };

  parts.push({
    text: `Document Name: ${params.fileName}\nTask: ${taskPrompts[params.task]}\n\nDocument Content:\n${snippet || '[See attached visual/image content]'}`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-helium',
    contents: { parts },
  });

  return {
    output: response.text ?? 'No analysis produced.',
  };
}

export interface ParsedSlipExtraction {
  detectedName: string;
  eidNumber: string;
  sidNumber: string;
  slipDate: string;
  slipTime: string;
  cropBox: {
    ymin: number;
    xmin: number;
    ymax: number;
    xmax: number;
  };
  rawSnippet: string;
}

export async function parseAcknowledgementSlipsWithAi(
  imageDataUrls: string[]
): Promise<Array<{ sourceImageIndex: number; slips: ParsedSlipExtraction[] }>> {
  const ai = getAiClient();

  const analyzeSingleImage = async (dataUrl: string, sourceImageIndex: number) => {
    const imagePart = { inlineData: parseDataUrl(dataUrl) };
    const response = await ai.models.generateContent({
      model: 'gemini-helium',
      contents: {
        parts: [
          imagePart,
          {
            text: `Inspect this image of Indian Aadhaar/Service/Document Acknowledgement Slip(s) or Receipt(s).
Detect EVERY acknowledgement slip present in the image (usually 1 slip, or multiple slips if arranged together).
For each slip found, extract carefully:
1. detectedName: Full applicant / resident / person name printed on that slip (English or Hindi/regional script transliterated cleanly if needed, keep exact spelling printed).
2. eidNumber: Enrolment ID / EID / Enrolment Number (usually 14 digits or 14 digits + timestamp, or digits printed after "Enrolment No" / "EID"). Return "" if absent.
3. sidNumber: SID / SRN / Service Request Number / Acknowledgement No printed on that slip. Return "" if absent.
4. slipDate: Date printed on the slip formatted as YYYY-MM-DD if clearly legible (e.g. 14/12/2026 -> 2026-12-14), or "".
5. slipTime: Time printed on the slip in 24-hour HH:MM format if legible (e.g. 05:12 PM -> 17:12), or "".
6. cropBox: Tight bounding box around that slip document/receipt in normalized 0 to 1000 coordinates: { ymin, xmin, ymax, xmax }. Leave a small clean margin around the slip edges and exclude surrounding desk/background clutter.
7. rawSnippet: Short 1-line summary of the key printed text read from the slip for human verification.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            slips: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  detectedName: { type: Type.STRING },
                  eidNumber: { type: Type.STRING },
                  sidNumber: { type: Type.STRING },
                  slipDate: { type: Type.STRING },
                  slipTime: { type: Type.STRING },
                  cropBox: {
                    type: Type.OBJECT,
                    properties: {
                      ymin: { type: Type.NUMBER },
                      xmin: { type: Type.NUMBER },
                      ymax: { type: Type.NUMBER },
                      xmax: { type: Type.NUMBER },
                    },
                    required: ['ymin', 'xmin', 'ymax', 'xmax'],
                  },
                  rawSnippet: { type: Type.STRING },
                },
                required: [
                  'detectedName',
                  'eidNumber',
                  'sidNumber',
                  'slipDate',
                  'slipTime',
                  'cropBox',
                  'rawSnippet',
                ],
              },
            },
          },
          required: ['slips'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{"slips":[]}').trim()) as {
      slips?: Array<Partial<ParsedSlipExtraction>>;
    };

    const rawSlips = Array.isArray(parsed.slips) ? parsed.slips : [];
    const normalizedSlips: ParsedSlipExtraction[] = rawSlips.map((s) => {
      const box = s.cropBox || { ymin: 0, xmin: 0, ymax: 1000, xmax: 1000 };
      const ymin = Math.max(0, Math.min(950, Number(box.ymin) || 0));
      const xmin = Math.max(0, Math.min(950, Number(box.xmin) || 0));
      const ymax = Math.max(ymin + 30, Math.min(1000, Number(box.ymax) || 1000));
      const xmax = Math.max(xmin + 30, Math.min(1000, Number(box.xmax) || 1000));
      return {
        detectedName: String(s.detectedName || '').trim(),
        eidNumber: String(s.eidNumber || '').trim(),
        sidNumber: String(s.sidNumber || '').trim(),
        slipDate: String(s.slipDate || '').trim(),
        slipTime: String(s.slipTime || '').trim(),
        cropBox: { ymin, xmin, ymax, xmax },
        rawSnippet: String(s.rawSnippet || '').trim(),
      };
    });

    return {
      sourceImageIndex,
      slips:
        normalizedSlips.length > 0
          ? normalizedSlips
          : [
              {
                detectedName: '',
                eidNumber: '',
                sidNumber: '',
                slipDate: '',
                slipTime: '',
                cropBox: { ymin: 0, xmin: 0, ymax: 1000, xmax: 1000 },
                rawSnippet: 'Could not isolate slip text automatically.',
              },
            ],
    };
  };

  return Promise.all(imageDataUrls.slice(0, 12).map((img, idx) => analyzeSingleImage(img, idx)));
}

export type VideoSceneVisualType =
  | 'diagram'
  | 'steps'
  | 'comparison'
  | 'stat_highlight'
  | 'summary';

export interface GeneratedVideoScene {
  index: number;
  heading: string;
  narration: string;
  visualType: VideoSceneVisualType;
  keyPoints: string[];
  highlightStat: string;
  durationSec: number;
  startSec: number;
  endSec: number;
  audioWavBase64?: string;
}

export interface GeneratedTimedVideoPlan {
  title: string;
  subtitle: string;
  language: string;
  totalSeconds: number;
  scenes: GeneratedVideoScene[];
  ttsReadyCount: number;
  ttsNotice?: string;
}

export async function generateTimedVideoPlanAndAudio(params: {
  prompt: string;
  targetSeconds: number;
  language?: string;
  voiceName?: string;
}): Promise<GeneratedTimedVideoPlan> {
  const ai = getAiClient();
  const ttsAi = getTtsAiClient();

  const totalSeconds = Math.max(5, Math.min(300, Math.round(Number(params.targetSeconds) || 30)));
  const cleanPrompt = params.prompt.trim().slice(0, 1500);
  if (!cleanPrompt) {
    throw new Error('Please describe what video you want to create.');
  }

  const sceneCount =
    totalSeconds <= 12
      ? 2
      : totalSeconds <= 25
        ? 3
        : totalSeconds <= 45
          ? 4
          : totalSeconds <= 90
            ? 6
            : totalSeconds <= 180
              ? 8
              : 10;

  const avgSceneSec = Math.round((totalSeconds / sceneCount) * 10) / 10;
  const maxWordsPerScene = Math.max(8, Math.round(avgSceneSec * 2.1));
  const languageDirective =
    params.language && params.language !== 'Auto'
      ? `Write all headings, keyPoints, highlightStat, and spoken narration strictly in ${params.language}.`
      : 'Write all headings, keyPoints, highlightStat, and spoken narration in the exact same language as the user request (for example Hindi if written in Hindi/Devanagari, Hinglish if written in Hinglish, or English if in English).';

  const planResponse = await ai.models.generateContent({
    model: 'gemini-helium',
    contents: `Create a tightly timed ${totalSeconds}-second explainer/presentation video script and storyboard for this request:
"${cleanPrompt}"

Strict timing & format rules:
- Produce EXACTLY ${sceneCount} scenes.
- The sum of all scene durationSec values MUST equal ${totalSeconds} seconds.
- Each scene's narration MUST be natural spoken voiceover fitting comfortably inside ~${avgSceneSec} seconds (around ${maxWordsPerScene} spoken words per scene—never write overly long paragraphs so speech finishes within the scene timer).
- Make the explanation genuinely clear, educational, visual, and complete within ${totalSeconds} seconds from hook to takeaway.
- ${languageDirective}
- For each scene choose the best visualType: "diagram", "steps", "comparison", "stat_highlight", or "summary".
- Provide 2 to 4 crisp, readable visual bullet points (keyPoints) per scene (4–8 words each) plus a short punchy highlightStat (like "3 Key Steps" or "100% Clear" or a core number/formula).`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          subtitle: { type: Type.STRING },
          detectedLanguage: { type: Type.STRING },
          scenes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                heading: { type: Type.STRING },
                narration: { type: Type.STRING },
                visualType: { type: Type.STRING },
                keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                highlightStat: { type: Type.STRING },
                durationSec: { type: Type.NUMBER },
              },
              required: ['heading', 'narration', 'visualType', 'keyPoints', 'highlightStat', 'durationSec'],
            },
          },
        },
        required: ['title', 'subtitle', 'detectedLanguage', 'scenes'],
      },
    },
  });

  const parsed = JSON.parse((planResponse.text ?? '{}').trim()) as {
    title?: string;
    subtitle?: string;
    detectedLanguage?: string;
    scenes?: Array<{
      heading?: string;
      narration?: string;
      visualType?: string;
      keyPoints?: string[];
      highlightStat?: string;
      durationSec?: number;
    }>;
  };

  const rawScenes = Array.isArray(parsed.scenes) && parsed.scenes.length > 0
    ? parsed.scenes.slice(0, 12)
    : [
        {
          heading: 'Overview',
          narration: cleanPrompt,
          visualType: 'summary',
          keyPoints: [cleanPrompt.slice(0, 60)],
          highlightStat: `${totalSeconds}s`,
          durationSec: totalSeconds,
        },
      ];

  // Normalize scene durations mathematically so sum === totalSeconds exact to 0.1s
  const rawWeights = rawScenes.map((s) => Math.max(2, Number(s.durationSec) || avgSceneSec));
  const rawWeightSum = rawWeights.reduce((acc, v) => acc + v, 0);
  const normalizedDurations = rawWeights.map((w) =>
    Math.max(2, Math.round((w / rawWeightSum) * totalSeconds * 10) / 10)
  );
  const currentSum = normalizedDurations.reduce((acc, v) => acc + v, 0);
  const delta = Math.round((totalSeconds - currentSum) * 10) / 10;
  normalizedDurations[normalizedDurations.length - 1] = Math.max(
    2,
    Math.round((normalizedDurations[normalizedDurations.length - 1] + delta) * 10) / 10
  );

  const allowedTypes: VideoSceneVisualType[] = ['diagram', 'steps', 'comparison', 'stat_highlight', 'summary'];
  let cursor = 0;
  const scenes: GeneratedVideoScene[] = rawScenes.map((s, idx) => {
    const dur = normalizedDurations[idx];
    const startSec = Math.round(cursor * 10) / 10;
    cursor += dur;
    const endSec = idx === rawScenes.length - 1 ? totalSeconds : Math.round(cursor * 10) / 10;
    const vt = allowedTypes.includes(s.visualType as VideoSceneVisualType)
      ? (s.visualType as VideoSceneVisualType)
      : idx === 0
        ? 'diagram'
        : idx === rawScenes.length - 1
          ? 'summary'
          : 'steps';
    return {
      index: idx,
      heading: String(s.heading || `Part ${idx + 1}`).trim(),
      narration: String(s.narration || '').trim(),
      visualType: vt,
      keyPoints: Array.isArray(s.keyPoints)
        ? s.keyPoints.map((k) => String(k).trim()).filter(Boolean).slice(0, 4)
        : [],
      highlightStat: String(s.highlightStat || `${idx + 1}/${rawScenes.length}`).trim(),
      durationSec: dur,
      startSec,
      endSec,
    };
  });

  const allowedVoices = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
  const selectedVoice = allowedVoices.includes(String(params.voiceName || ''))
    ? String(params.voiceName)
    : 'Kore';

  let ttsReadyCount = 0;
  let ttsNotice = '';

  // Synthesize WAV narration per scene in controlled batches of 3
  const batchSize = 3;
  for (let i = 0; i < scenes.length; i += batchSize) {
    const batch = scenes.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (scene) => {
        if (!scene.narration) return;
        try {
          const ttsRes = await ttsAi.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: scene.narration,
                    speechMetadata: {
                      style: 'Clear, engaging, well-paced explainer narrator',
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: selectedVoice },
                },
              },
            },
          });
          const audioBase64 = ttsRes.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (audioBase64) {
            scene.audioWavBase64 = audioBase64;
            ttsReadyCount += 1;
          }
        } catch (err) {
          if (!ttsNotice) {
            ttsNotice =
              err instanceof Error
                ? `Voice synthesis partial fallback (${err.message})`
                : 'Some voice clips used browser speech fallback.';
          }
        }
      })
    );
  }

  return {
    title: String(parsed.title || cleanPrompt.slice(0, 50)).trim(),
    subtitle: String(parsed.subtitle || `${totalSeconds}-second visual explanation`).trim(),
    language: String(parsed.detectedLanguage || params.language || 'Auto').trim(),
    totalSeconds,
    scenes,
    ttsReadyCount,
    ttsNotice: ttsNotice || undefined,
  };
}

export const CALL_AI_VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'] as const;
export type CallAiVoice = (typeof CALL_AI_VOICES)[number];

export async function synthesizeCallReplySpeech(params: {
  text: string;
  voiceName?: string;
}): Promise<{ audioWavBase64: string; mimeType: string; voice: CallAiVoice } | null> {
  const cleanText = String(params.text || '').trim().slice(0, 400);
  if (!cleanText) return null;

  const selectedVoice: CallAiVoice = (CALL_AI_VOICES as readonly string[]).includes(
    String(params.voiceName || '')
  )
    ? (String(params.voiceName) as CallAiVoice)
    : 'Kore';

  const ttsAi = getTtsAiClient();
  const interaction = await ttsAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: cleanText,
        annotations: [
          {
            type: 'speech_metadata',
            style: 'Clear, natural, polite spoken phone-call reply',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          voice: selectedVoice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) return null;
  return {
    audioWavBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
    voice: selectedVoice,
  };
}
