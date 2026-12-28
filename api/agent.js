import { GoogleGenAI } from '@google/genai';

const VALID_AGENTS = [
  'health',
  'mental_wellness',
  'life_manager',
  'communication',
  'technical_study',
  'entertainment',
];

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    agent_outputs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          agent: {
            type: 'string',
            enum: VALID_AGENTS,
          },
          title: { type: 'string' },
          summary: { type: 'string' },
          items: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['agent', 'title', 'summary', 'items'],
      },
    },
    memory_updates: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              done: { type: 'boolean' },
            },
            required: ['text', 'done'],
          },
        },
        reminders: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              time: { type: 'string' },
            },
            required: ['text', 'time'],
          },
        },
        mood_logs: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              mood: { type: 'string' },
              note: { type: 'string' },
            },
            required: ['mood', 'note'],
          },
        },
        health_logs: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              metric: { type: 'string' },
              note: { type: 'string' },
            },
            required: ['metric', 'note'],
          },
        },
      },
      required: ['tasks', 'reminders', 'mood_logs', 'health_logs'],
    },
    voice_reply: { type: 'string' },
  },
  required: ['agent_outputs', 'memory_updates', 'voice_reply'],
};

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${ms}ms`);
      err.code = 'TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function isRetryableError(err) {
  const status = err?.status || err?.statusCode || 0;
  const msg = String(err?.message || err || '');
  return (
    status === 429 ||
    status === 503 ||
    /429|503|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|rate limit/i.test(msg)
  );
}

function classifyError(err) {
  const msg = String(err?.message || err || 'Unknown error');
  const status = err?.status || err?.statusCode || 0;

  if (err?.code === 'TIMEOUT' || /timeout|timed out|DEADLINE_EXCEEDED/i.test(msg)) {
    return {
      httpStatus: 504,
      error: 'Request took too long. Please tap Retry.',
    };
  }
  if (status === 429 || status === 503 || /429|503|UNAVAILABLE|RESOURCE_EXHAUSTED|rate limit|quota/i.test(msg)) {
    return {
      httpStatus: 429,
      error: 'The AI service is busy right now. Wait a moment and tap Retry.',
    };
  }
  if (status === 401 || status === 403 || /API_KEY|permission|unauthorized/i.test(msg)) {
    return {
      httpStatus: 500,
      error: 'Server API key is invalid or missing permission.',
    };
  }
  return {
    httpStatus: 502,
    error: 'Something went wrong while reaching Cherry. Please tap Retry.',
  };
}

function compactMemory(memory) {
  if (!memory || typeof memory !== 'object') return {};
  return {
    tasks: Array.isArray(memory.tasks) ? memory.tasks.slice(-8) : [],
    reminders: Array.isArray(memory.reminders) ? memory.reminders.slice(-8) : [],
    mood_logs: Array.isArray(memory.mood_logs) ? memory.mood_logs.slice(-4) : [],
    health_logs: Array.isArray(memory.health_logs) ? memory.health_logs.slice(-4) : [],
  };
}

function safeParseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    return JSON.parse(cleaned);
  }
}

function getModelCandidates() {
  const primary = (process.env.GEMINI_MODEL || 'gemini-flash-latest').trim();
  const envFallbacks = (process.env.GEMINI_FALLBACK_MODELS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const defaults = ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
  return [...new Set([primary, ...envFallbacks, ...defaults])];
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed. Use POST /api/agent.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'GEMINI_API_KEY is not configured on the server.',
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
  }

  const command = typeof body?.command === 'string' ? body.command.trim() : '';
  if (!command) {
    return res.status(400).json({ error: 'Please enter a message.' });
  }

  const agentName =
    typeof body?.agentName === 'string' && body.agentName.trim()
      ? body.agentName.trim().slice(0, 28)
      : 'Cherry';
  const agentVibe =
    typeof body?.agentVibe === 'string' && body.agentVibe.trim()
      ? body.agentVibe.trim().slice(0, 24)
      : 'Calm';
  const memory = compactMemory(body?.memory);

  const ai = new GoogleGenAI({ apiKey });
  const models = getModelCandidates();

  const systemInstruction = [
    `You are "${agentName}", a calm, thoughtful personal AI assistant speaking in a "${agentVibe}" tone.`,
    'LANGUAGE RULE (AUTOMATIC):',
    '- If the user writes in Telugu script, reply naturally in simple everyday Telugu.',
    '- If the user writes in Romanized Telugu (Tenglish), reply naturally in simple everyday Telugu (Telugu script).',
    '- If the user writes in English, reply in clear, everyday English.',
    '- For any other language, reply naturally in that language.',
    '- Zero robotic phrasing, zero generic hype, no markdown/asterisks/emojis/URLs in voice_reply.',
    '',
    'DOMAINS (select ONLY the domains genuinely triggered by the user prompt; never return empty or irrelevant cards):',
    '- health: daily habits, hydration, sleep, plain-language report help. NEVER diagnose diseases or prescribe medicines.',
    '- mental_wellness: mood support, grounding, stress reset, sleep wind-down. NEVER claim clinical therapy.',
    '- life_manager: tasks, timed reminders, daily schedules, prioritization (populate memory_updates.tasks / reminders when helpful).',
    '- communication: message summaries and polite reply drafts pending user approval (NEVER claim to have sent a real message).',
    '- technical_study: exam revision plans, coding help, concept breakdowns.',
    '- entertainment: light jokes or brief motivation breaks when appropriate.',
    '',
    'voice_reply must be 1 to 2 short, calm, natural spoken sentences summarizing the result like a thoughtful friend.',
  ].join('\n');

  const userPrompt = [
    `User message: "${command}"`,
    `Saved memory context: ${JSON.stringify(memory)}`,
  ].join('\n');

  let lastErr = null;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      const resp = await withTimeout(
        ai.models.generateContent({
          model,
          contents: userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: RESPONSE_SCHEMA,
            temperature: 0.35,
          },
        }),
        20000,
        'Cherry AI'
      );

      const data = safeParseJson(resp.text);
      if (!data) {
        throw new Error('Empty response from model');
      }

      const cleanOutputs = Array.isArray(data.agent_outputs)
        ? data.agent_outputs
            .filter((o) => o && VALID_AGENTS.includes(o.agent) && (o.title || o.summary))
            .map((o) => ({
              agent: o.agent,
              title: String(o.title || '').trim(),
              summary: String(o.summary || '').trim(),
              items: Array.isArray(o.items) ? o.items.filter(Boolean).slice(0, 6) : [],
            }))
        : [];

      const mu = data.memory_updates || {};
      const memoryUpdates = {
        tasks: Array.isArray(mu.tasks) ? mu.tasks : [],
        reminders: Array.isArray(mu.reminders) ? mu.reminders : [],
        mood_logs: Array.isArray(mu.mood_logs) ? mu.mood_logs : [],
        health_logs: Array.isArray(mu.health_logs) ? mu.health_logs : [],
      };

      const voiceReply =
        typeof data.voice_reply === 'string' && data.voice_reply.trim()
          ? data.voice_reply.trim()
          : `All set. I updated your plan.`;

      return res.status(200).json({
        agent_outputs: cleanOutputs,
        memory_updates: memoryUpdates,
        voice_reply: voiceReply,
      });
    } catch (err) {
      lastErr = err;
      if (isRetryableError(err) && i < models.length - 1) {
        continue;
      }
      break;
    }
  }

  const mapped = classifyError(lastErr);
  return res.status(mapped.httpStatus).json({ error: mapped.error });
}
