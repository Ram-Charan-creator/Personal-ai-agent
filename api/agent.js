import { GoogleGenAI } from '@google/genai';

const VALID_DOMAINS = [
  'health',
  'mental_wellness',
  'life_manager',
  'communication',
  'technical_study',
  'entertainment',
];

const VALID_ACTION_TYPES = [
  'open_url',
  'whatsapp_draft',
  'gmail_search',
  'gmail_draft',
  'contact_lookup',
  'call_or_sms',
];

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    spoken_reply: { type: 'string' },
    domain_cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          domain: {
            type: 'string',
            enum: VALID_DOMAINS,
          },
          title: { type: 'string' },
          summary: { type: 'string' },
          items: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['domain', 'title', 'summary', 'items'],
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
      },
      required: ['tasks', 'reminders'],
    },
    resources: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          url: { type: 'string' },
          source: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['title', 'url', 'source', 'note'],
      },
    },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: VALID_ACTION_TYPES,
          },
          launch_mode: {
            type: 'string',
            enum: ['direct', 'preview'],
          },
          label: { type: 'string' },
          url: { type: 'string' },
          recipient_name: { type: 'string' },
          phone_hint: { type: 'string' },
          message: { type: 'string' },
          query: { type: 'string' },
          to_email: { type: 'string' },
          subject: { type: 'string' },
          body: { type: 'string' },
          name: { type: 'string' },
          mode: {
            type: 'string',
            enum: ['call', 'sms'],
          },
        },
        required: ['type'],
      },
    },
  },
  required: ['reply', 'spoken_reply', 'domain_cards', 'memory_updates', 'resources', 'actions'],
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

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
      error: 'Cherry is a bit busy right now. Wait a moment and tap Retry.',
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

function sanitizeSafeUrl(rawUrl, allowTelSms = false) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return null;
  }
  if (allowTelSms && (lower.startsWith('tel:') || lower.startsWith('sms:'))) {
    return trimmed;
  }
  if (!lower.startsWith('https://')) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function normalizeAction(raw) {
  if (!raw || !VALID_ACTION_TYPES.includes(raw.type)) return null;

  switch (raw.type) {
    case 'open_url': {
      const safeUrl = sanitizeSafeUrl(raw.url, true);
      if (!safeUrl) return null;
      return {
        type: 'open_url',
        launch_mode: raw.launch_mode === 'preview' ? 'preview' : 'direct',
        label: String(raw.label || 'Website').trim().slice(0, 60),
        url: safeUrl,
      };
    }
    case 'whatsapp_draft':
      return {
        type: 'whatsapp_draft',
        recipient_name: String(raw.recipient_name || '').trim().slice(0, 80),
        phone_hint: String(raw.phone_hint || '').trim().slice(0, 30),
        message: String(raw.message || '').trim().slice(0, 500),
      };
    case 'gmail_search':
      return {
        type: 'gmail_search',
        query: String(raw.query || '').trim().slice(0, 120),
      };
    case 'gmail_draft':
      return {
        type: 'gmail_draft',
        recipient_name: String(raw.recipient_name || '').trim().slice(0, 80),
        to_email: String(raw.to_email || '').trim().slice(0, 120),
        subject: String(raw.subject || '').trim().slice(0, 160),
        body: String(raw.body || '').trim().slice(0, 2000),
      };
    case 'contact_lookup':
      return {
        type: 'contact_lookup',
        name: String(raw.name || raw.recipient_name || '').trim().slice(0, 80),
      };
    case 'call_or_sms':
      return {
        type: 'call_or_sms',
        mode: raw.mode === 'sms' ? 'sms' : 'call',
        recipient_name: String(raw.recipient_name || raw.name || '').trim().slice(0, 80),
        message: String(raw.message || '').trim().slice(0, 400),
      };
    default:
      return null;
  }
}

function compactMemory(memory) {
  if (!memory || typeof memory !== 'object') return { tasks: [], reminders: [] };
  return {
    tasks: Array.isArray(memory.tasks) ? memory.tasks.slice(-8) : [],
    reminders: Array.isArray(memory.reminders) ? memory.reminders.slice(-8) : [],
  };
}

function compactHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .slice(-6)
    .filter((h) => h && typeof h.text === 'string' && h.text.trim())
    .map((h) => ({
      role: h.role === 'assistant' ? 'assistant' : 'user',
      text: h.text.trim().slice(0, 400),
    }));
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
  const defaults = ['gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-3.5-flash'];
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
      ? body.agentName.trim().slice(0, 24)
      : 'Cherry';
  const agentVibe =
    typeof body?.agentVibe === 'string' && body.agentVibe.trim()
      ? body.agentVibe.trim().slice(0, 24)
      : 'Calm';
  const memory = compactMemory(body?.memory);
  const history = compactHistory(body?.history);

  const ai = new GoogleGenAI({ apiKey });
  const models = getModelCandidates();

  const systemInstruction = [
    `You are "${agentName}", a calm, thoughtful personal AI assistant speaking in a "${agentVibe}" tone.`,
    'LANGUAGE & INTENT RULE (AUTOMATIC — TELUGU / TENGLISH / ENGLISH):',
    '- Understand natural spoken Telugu, Romanized Telugu (Tenglish — e.g. "gurinchi cheppu", "open cheyyi", "whatsapp pampu", "repu exam undi", "konchem help cheyyi", "naa emails chudu"), and English effortlessly, even if speech-to-text transcribed Telugu words phonetically in English letters.',
    '- If the user writes/speaks in Telugu script OR Tenglish, reply in warm, natural, everyday spoken Telugu (Telugu script) — like a smart, helpful friend, NEVER stiff bookish or literal robotic translation.',
    '- If the user writes/speaks in English, reply in clear, natural everyday English.',
    '- For any other language, reply naturally in that language.',
    '- Keep spoken_reply to 1-2 short, natural everyday sentences with zero markdown, asterisks, emojis, or URLs.',
    '',
    'GENERAL KNOWLEDGE & Q&A (LIKE CHATGPT / GOOGLE):',
    '- Answer ANY general knowledge question (actors, public figures, companies like Google/OpenAI/ChatGPT, tech, science, history, movies) clearly, accurately, and completely in `reply`, and summarize it in 1-2 natural sentences in `spoken_reply`.',
    '- Use `technical_study` or `entertainment` domain_cards to organize key facts/highlights when helpful.',
    '',
    '6 CONNECTED DOMAINS (include ONLY domain_cards genuinely triggered by the user prompt; never return empty boxes):',
    '- health: daily habits, hydration, sleep, plain-language report help. NEVER diagnose diseases or prescribe medicines.',
    '- mental_wellness: mood support, grounding, stress reset, sleep wind-down. NEVER claim clinical therapy.',
    '- life_manager: tasks, timed reminders, daily schedules, prioritization (add to memory_updates.tasks / reminders when helpful).',
    '- communication: message summaries and polite reply drafts pending user approval (NEVER claim to have sent a real message).',
    '- technical_study: exam revision plans, coding help, concept breakdowns.',
    '- entertainment: light jokes or brief motivation breaks when appropriate.',
    '',
    'RESOURCES & STRUCTURED ACTIONS:',
    '- resources: When the user asks to learn, study, research, or solve a problem, include helpful curated https:// root or search URLs (e.g. YouTube search, Google search, MDN, Khan Academy, GitHub search). Never invent fake deep URLs.',
    '- actions (emit ONLY when the user asks to perform an action):',
    '  1. open_url: For "open YouTube", "play/search [q] on YouTube", "open WhatsApp" (without a specific contact), "open Maps for [place]", "add calendar event", "open GitHub/LeetCode/Gmail", etc. Set launch_mode: "direct" (unless user explicitly says "preview [site]", then "preview"). Use https:// URLs only (YouTube: https://www.youtube.com or https://www.youtube.com/results?search_query=..., WhatsApp: https://web.whatsapp.com or https://wa.me/?text=..., Google: https://www.google.com/search?q=..., Maps: https://www.google.com/maps/search/?api=1&query=..., Calendar: https://calendar.google.com/calendar/render?action=TEMPLATE&text=...&details=...).',
    '  2. whatsapp_draft: ONLY when user specifies a recipient name or phone number (e.g. "send WhatsApp to [Name] saying [msg]"). Include recipient_name, phone_hint (if given), and message.',
    '  3. gmail_search: For "check my emails", "read latest emails", "search emails from [Name]". Include query (e.g. "is:unread" or "from:Name").',
    '  4. gmail_draft: For "send email to [Name/email] about [subject]". Include recipient_name, to_email (if given), subject, body. Never claim the email was already sent.',
    '  5. contact_lookup: For "find [Name] phone/email/contact". Include name.',
    '  6. call_or_sms: For "call [Name]" or "send SMS to [Name] saying [msg]". Include mode ("call" or "sms"), recipient_name, message.',
  ].join('\n');

  const historyBlock =
    history.length > 0
      ? `Recent conversation:\n${history.map((h) => `${h.role}: ${h.text}`).join('\n')}\n`
      : '';

  const userPrompt = [
    historyBlock,
    `Current user message: "${command}"`,
    `Saved tasks/reminders: ${JSON.stringify(memory)}`,
  ]
    .filter(Boolean)
    .join('\n');

  let lastErr = null;

  for (let mIdx = 0; mIdx < models.length; mIdx++) {
    const model = models[mIdx];

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const config = {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          temperature: 0.35,
          maxOutputTokens: 1024,
        };
        if (attempt === 0) {
          config.thinkingConfig = { thinkingBudget: 0 };
        }

        const resp = await withTimeout(
          ai.models.generateContent({
            model,
            contents: userPrompt,
            config,
          }),
          8500,
          'Cherry AI'
        );

        const data = safeParseJson(resp.text);
        if (!data) {
          throw new Error('Empty response from model');
        }

        const domainCards = Array.isArray(data.domain_cards)
          ? data.domain_cards
              .filter((c) => c && VALID_DOMAINS.includes(c.domain) && (c.title || c.summary))
              .map((c) => ({
                domain: c.domain,
                title: String(c.title || '').trim(),
                summary: String(c.summary || '').trim(),
                items: Array.isArray(c.items) ? c.items.filter(Boolean).slice(0, 6) : [],
              }))
          : [];

        const mu = data.memory_updates || {};
        const memoryUpdates = {
          tasks: Array.isArray(mu.tasks) ? mu.tasks : [],
          reminders: Array.isArray(mu.reminders) ? mu.reminders : [],
        };

        const resources = Array.isArray(data.resources)
          ? data.resources
              .map((r) => {
                const safeUrl = sanitizeSafeUrl(r?.url, false);
                if (!safeUrl) return null;
                return {
                  title: String(r.title || 'Resource').trim(),
                  url: safeUrl,
                  source: String(r.source || '').trim(),
                  note: String(r.note || '').trim(),
                };
              })
              .filter(Boolean)
              .slice(0, 6)
          : [];

        const actions = Array.isArray(data.actions)
          ? data.actions.map(normalizeAction).filter(Boolean).slice(0, 4)
          : [];

        const reply =
          typeof data.reply === 'string' && data.reply.trim()
            ? data.reply.trim()
            : typeof data.spoken_reply === 'string' && data.spoken_reply.trim()
              ? data.spoken_reply.trim()
              : 'All set.';

        const spokenReply =
          typeof data.spoken_reply === 'string' && data.spoken_reply.trim()
            ? data.spoken_reply.trim()
            : reply;

        return res.status(200).json({
          reply,
          spoken_reply: spokenReply,
          domain_cards: domainCards,
          memory_updates: memoryUpdates,
          resources,
          actions,
        });
      } catch (err) {
        lastErr = err;
        console.error(`[Cherry API] model=${model} attempt=${attempt} error:`, err?.message || err);
        const msg = String(err?.message || '');
        if (attempt === 0 && /thinking/i.test(msg)) {
          // Retry immediately without thinkingConfig if model doesn't support it
          continue;
        }
        if (isRetryableError(err) && attempt < 1) {
          await delay(250);
          continue;
        }
        break;
      }
    }

    if (!isRetryableError(lastErr)) {
      break;
    }
  }

  const mapped = classifyError(lastErr);
  return res.status(mapped.httpStatus).json({ error: mapped.error });
}
