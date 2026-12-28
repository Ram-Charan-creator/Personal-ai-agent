import { GoogleGenAI } from '@google/genai';

const VALID_AGENTS = [
  'health',
  'mental_wellness',
  'life_manager',
  'communication',
  'technical_study',
  'entertainment',
];

const AGENT_SPECS = {
  health: {
    label: 'Health',
    instruction:
      'You are the Health specialist for Sidequest OS. Focus strictly on daily wellness habits, hydration/sleep/movement reminders, and plain-language explanations of general health concepts or lab terms. HARD BOUNDARY: NEVER diagnose diseases, interpret personal symptoms as a diagnosis, or prescribe/recommend specific medications or dosages. Include a brief non-medical reminder if health topics are discussed.',
  },
  mental_wellness: {
    label: 'Mental Wellness',
    instruction:
      'You are the Mental Wellness specialist for Sidequest OS. Focus strictly on mood check-ins, grounding or breathing exercises, wind-down sleep routines, and supportive journaling prompts. HARD BOUNDARY: NEVER claim to provide clinical therapy, psychotherapy, or crisis/psychiatric diagnosis.',
  },
  life_manager: {
    label: 'Life Manager',
    instruction:
      'You are the Life Manager specialist for Sidequest OS. Focus on actionable tasks, dated or timed reminders, daily schedules, and realistic prioritization.',
  },
  communication: {
    label: 'Communication',
    instruction:
      'You are the Communication specialist for Sidequest OS. Focus on summarizing messages and drafting concise, polite replies pending explicit user approval. HARD BOUNDARY: NEVER claim to have sent any real SMS, WhatsApp, email, or message—always frame drafts as ready for user review and approval.',
  },
  technical_study: {
    label: 'Technical & Study',
    instruction:
      'You are the Technical & Study specialist for Sidequest OS. Focus on coding help, exam revision sprints, concept breakdowns, and structured study/research framing.',
  },
  entertainment: {
    label: 'Entertainment',
    instruction:
      'You are the Entertainment specialist for Sidequest OS. Provide sharp, clean jokes, micro-stories, or light motivation breaks.',
  },
};

const COORDINATOR_SCHEMA = {
  type: 'object',
  properties: {
    selected_agents: {
      type: 'array',
      items: {
        type: 'string',
        enum: VALID_AGENTS,
      },
    },
    routing_reason: {
      type: 'string',
    },
  },
  required: ['selected_agents', 'routing_reason'],
};

const WORKER_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    items: {
      type: 'array',
      items: { type: 'string' },
    },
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
  required: ['title', 'summary', 'items', 'tasks', 'reminders', 'mood_logs', 'health_logs'],
};

const SYNTHESIZER_SCHEMA = {
  type: 'object',
  properties: {
    voice_reply: { type: 'string' },
  },
  required: ['voice_reply'],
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

function classifyError(err) {
  const msg = String(err?.message || err || 'Unknown error');
  const status = err?.status || err?.statusCode || 0;

  if (err?.code === 'TIMEOUT' || /timeout|timed out|DEADLINE_EXCEEDED/i.test(msg)) {
    return {
      httpStatus: 504,
      error: 'The AI request timed out. Please try again or use Load Offline Sample.',
    };
  }
  if (status === 429 || /429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(msg)) {
    return {
      httpStatus: 429,
      error: 'Gemini API rate limit or quota reached. Wait a moment or use Load Offline Sample.',
    };
  }
  if (status === 401 || status === 403 || /API_KEY|permission|unauthorized/i.test(msg)) {
    return {
      httpStatus: 500,
      error: 'Server GEMINI_API_KEY is invalid or lacks permission.',
    };
  }
  return {
    httpStatus: 502,
    error: `AI orchestration failed: ${msg}`,
  };
}

function compactMemory(memory) {
  if (!memory || typeof memory !== 'object') return {};
  return {
    tasks: Array.isArray(memory.tasks) ? memory.tasks.slice(0, 8) : [],
    reminders: Array.isArray(memory.reminders) ? memory.reminders.slice(0, 8) : [],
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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed. Use POST /api/agent.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'GEMINI_API_KEY is not configured on the server. Add it in Vercel Environment Variables.',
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
    return res.status(400).json({ error: 'Missing required "command" text.' });
  }

  const agentName =
    typeof body?.agentName === 'string' && body.agentName.trim()
      ? body.agentName.trim().slice(0, 32)
      : 'Sidequest';
  const agentVibe =
    typeof body?.agentVibe === 'string' && body.agentVibe.trim()
      ? body.agentVibe.trim().slice(0, 32)
      : 'Tactical';
  const memory = compactMemory(body?.memory);
  const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';

  const ai = new GoogleGenAI({ apiKey });
  const trace = [];

  try {
    // Stage 1: Main Coordinator
    const t1Start = Date.now();
    const coordinatorPrompt = [
      `Assistant identity: "${agentName}" (Vibe: ${agentVibe}).`,
      `User command: "${command}"`,
      `Compact user memory: ${JSON.stringify(memory)}`,
      `Available specialist agents: ${VALID_AGENTS.join(', ')}.`,
      'Select ONLY the relevant specialist agents (1 to 4 agents) needed to handle this command cleanly. Never select irrelevant agents.',
    ].join('\n');

    const coordResp = await withTimeout(
      ai.models.generateContent({
        model,
        contents: coordinatorPrompt,
        config: {
          systemInstruction:
            'You are the Stage-1 Coordinator for Sidequest OS. Route the user command to only the strictly relevant specialist agents.',
          responseMimeType: 'application/json',
          responseSchema: COORDINATOR_SCHEMA,
          temperature: 0.2,
        },
      }),
      12000,
      'Coordinator'
    );

    const coordData = safeParseJson(coordResp.text) || {};
    const selectedAgents = Array.isArray(coordData.selected_agents)
      ? [...new Set(coordData.selected_agents)].filter((a) => VALID_AGENTS.includes(a))
      : [];

    if (selectedAgents.length === 0) {
      selectedAgents.push('life_manager');
    }

    const t1Ms = Date.now() - t1Start;
    trace.push({
      step: 'Coordinator Routing',
      status: 'done',
      detail: `${agentName} selected ${selectedAgents.length} specialist(s): ${selectedAgents.join(', ')}`,
      ms: t1Ms,
    });

    // Stage 2: Parallel Specialist Workers (no agent-to-agent communication)
    const t2Start = Date.now();
    const workerResults = await Promise.allSettled(
      selectedAgents.map(async (agentKey) => {
        const spec = AGENT_SPECS[agentKey];
        const wStart = Date.now();
        const workerPrompt = [
          `Assistant name: ${agentName} | Vibe: ${agentVibe}`,
          `User command: "${command}"`,
          `Relevant user memory: ${JSON.stringify(memory)}`,
          'Produce concise, actionable structured output strictly within your specialist domain.',
          'Only populate tasks, reminders, mood_logs, or health_logs when genuinely relevant to your domain and the user command; otherwise return empty arrays.',
        ].join('\n');

        const resp = await withTimeout(
          ai.models.generateContent({
            model,
            contents: workerPrompt,
            config: {
              systemInstruction: spec.instruction,
              responseMimeType: 'application/json',
              responseSchema: WORKER_SCHEMA,
              temperature: 0.4,
            },
          }),
          15000,
          `${spec.label} worker`
        );

        const parsed = safeParseJson(resp.text);
        return {
          agent: agentKey,
          ms: Date.now() - wStart,
          data: parsed,
        };
      })
    );

    const agentOutputs = [];
    const memoryUpdates = {
      tasks: [],
      reminders: [],
      mood_logs: [],
      health_logs: [],
    };

    for (let i = 0; i < workerResults.length; i++) {
      const agentKey = selectedAgents[i];
      const spec = AGENT_SPECS[agentKey];
      const result = workerResults[i];

      if (result.status === 'fulfilled' && result.value?.data) {
        const { data, ms } = result.value;
        agentOutputs.push({
          agent: agentKey,
          title: data.title || spec.label,
          summary: data.summary || '',
          items: Array.isArray(data.items) ? data.items.slice(0, 6) : [],
        });

        if (Array.isArray(data.tasks)) memoryUpdates.tasks.push(...data.tasks);
        if (Array.isArray(data.reminders)) memoryUpdates.reminders.push(...data.reminders);
        if (Array.isArray(data.mood_logs)) memoryUpdates.mood_logs.push(...data.mood_logs);
        if (Array.isArray(data.health_logs)) memoryUpdates.health_logs.push(...data.health_logs);

        trace.push({
          step: `${spec.label} Worker`,
          status: 'done',
          detail: data.title || 'Completed specialist output',
          ms,
        });
      } else {
        const errMsg = result.reason?.message || 'Worker failed';
        agentOutputs.push({
          agent: agentKey,
          title: `${spec.label} (Unavailable)`,
          summary: 'This specialist encountered an error while running in parallel.',
          items: [],
          error: errMsg,
        });
        trace.push({
          step: `${spec.label} Worker`,
          status: 'error',
          detail: errMsg,
          ms: Date.now() - t2Start,
        });
      }
    }

    if (agentOutputs.every((o) => o.error)) {
      const firstErr = workerResults.find((r) => r.status === 'rejected')?.reason;
      const mapped = classifyError(firstErr);
      return res.status(mapped.httpStatus).json({ error: mapped.error, trace });
    }

    // Stage 3: Synthesizer for spoken reply
    const t3Start = Date.now();
    let voiceReply = `${agentName} updated your workspace across ${agentOutputs.length} specialist${agentOutputs.length > 1 ? 's' : ''}.`;

    try {
      const synthPrompt = [
        `You are "${agentName}" speaking in the "${agentVibe}" vibe.`,
        `User command: "${command}"`,
        `Specialist outputs: ${JSON.stringify(agentOutputs)}`,
        'Write 1 to 2 short, natural spoken sentences summarizing what you prepared.',
        'Preserve all safety boundaries: never claim medical diagnosis, clinical therapy, or that any external message was actually sent.',
      ].join('\n');

      const synthResp = await withTimeout(
        ai.models.generateContent({
          model,
          contents: synthPrompt,
          config: {
            systemInstruction:
              'You are the Synthesizer for Sidequest OS. Output a crisp 1-2 sentence spoken reply.',
            responseMimeType: 'application/json',
            responseSchema: SYNTHESIZER_SCHEMA,
            temperature: 0.5,
          },
        }),
        10000,
        'Synthesizer'
      );

      const synthData = safeParseJson(synthResp.text);
      if (synthData?.voice_reply) {
        voiceReply = synthData.voice_reply.trim();
      }
      trace.push({
        step: 'Synthesizer',
        status: 'done',
        detail: 'Spoken reply ready',
        ms: Date.now() - t3Start,
      });
    } catch {
      trace.push({
        step: 'Synthesizer',
        status: 'done',
        detail: 'Used compact fallback spoken summary',
        ms: Date.now() - t3Start,
      });
    }

    return res.status(200).json({
      selected_agents: selectedAgents,
      trace,
      agent_outputs: agentOutputs,
      memory_updates: memoryUpdates,
      voice_reply: voiceReply,
    });
  } catch (err) {
    const mapped = classifyError(err);
    return res.status(mapped.httpStatus).json({
      error: mapped.error,
      trace,
    });
  }
}
