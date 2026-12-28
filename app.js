// Sidequest OS — Frontend Controller & Razor-Sharp 3D Particle Voice Orb

const STORAGE_KEYS = {
  AGENT_NAME: 'sidequest_agent_name',
  AGENT_VIBE: 'sidequest_agent_vibe',
  MEMORY: 'sidequest_memory',
  LANG: 'sidequest_speech_lang',
  IOS_TIP_DISMISSED: 'sidequest_ios_tip_dismissed',
};

const AGENT_META = [
  {
    key: 'health',
    name: 'Health',
    badge: 'Habits & Wellness',
    accent: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10',
  },
  {
    key: 'mental_wellness',
    name: 'Mental Wellness',
    badge: 'Mood & Grounding',
    accent: 'text-sky-300 border-sky-500/30 bg-sky-500/10',
  },
  {
    key: 'life_manager',
    name: 'Life Manager',
    badge: 'Tasks & Schedule',
    accent: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
  },
  {
    key: 'communication',
    name: 'Communication',
    badge: 'Drafts & Replies',
    accent: 'text-violet-300 border-violet-500/30 bg-violet-500/10',
  },
  {
    key: 'technical_study',
    name: 'Technical & Study',
    badge: 'Sprints & Code',
    accent: 'text-cyan-300 border-cyan-500/30 bg-cyan-500/10',
  },
  {
    key: 'entertainment',
    name: 'Entertainment',
    badge: 'Breaks & Humor',
    accent: 'text-rose-300 border-rose-500/30 bg-rose-500/10',
  },
];

const DEFAULT_MEMORY = {
  tasks: [],
  reminders: [],
  mood_logs: [],
  health_logs: [],
};

// App State
const state = {
  agentName: localStorage.getItem(STORAGE_KEYS.AGENT_NAME) || 'Sidequest',
  agentVibe: localStorage.getItem(STORAGE_KEYS.AGENT_VIBE) || 'Tactical',
  speechLang: localStorage.getItem(STORAGE_KEYS.LANG) || 'en-IN',
  memory: loadMemory(),
  orbState: 'idle', // 'idle' | 'listening' | 'thinking' | 'speaking'
  lastVoiceReply: '',
  isSpeaking: false,
  isListening: false,
  agentCards: {},
  deferredInstallPrompt: null,
};

// DOM Elements
const el = {
  iosTipBanner: document.getElementById('iosTipBanner'),
  dismissIosTipBtn: document.getElementById('dismissIosTipBtn'),
  installAppBtn: document.getElementById('installAppBtn'),
  headerPersonalizeBtn: document.getElementById('headerPersonalizeBtn'),
  headerAgentName: document.getElementById('headerAgentName'),
  greetingText: document.getElementById('greetingText'),
  orbTriggerBtn: document.getElementById('orbTriggerBtn'),
  voiceOrbCanvas: document.getElementById('voiceOrbCanvas'),
  orbNamePill: document.getElementById('orbNamePill'),
  orbAgentName: document.getElementById('orbAgentName'),
  orbVibePill: document.getElementById('orbVibePill'),
  orbStateBadge: document.getElementById('orbStateBadge'),
  orbStateDot: document.getElementById('orbStateDot'),
  orbStateText: document.getElementById('orbStateText'),
  langToggleBtn: document.getElementById('langToggleBtn'),
  langLabel: document.getElementById('langLabel'),
  commandForm: document.getElementById('commandForm'),
  commandInput: document.getElementById('commandInput'),
  micBtn: document.getElementById('micBtn'),
  sendBtn: document.getElementById('sendBtn'),
  statusBanner: document.getElementById('statusBanner'),
  offlineSampleBtn: document.getElementById('offlineSampleBtn'),
  spokenReplyText: document.getElementById('spokenReplyText'),
  speakToggleBtn: document.getElementById('speakToggleBtn'),
  speakToggleLabel: document.getElementById('speakToggleLabel'),
  activeCountLabel: document.getElementById('activeCountLabel'),
  agentGrid: document.getElementById('agentGrid'),
  traceAgentLabel: document.getElementById('traceAgentLabel'),
  traceLogList: document.getElementById('traceLogList'),
  resetDemoBtn: document.getElementById('resetDemoBtn'),
  memoryTasksList: document.getElementById('memoryTasksList'),
  memoryRemindersList: document.getElementById('memoryRemindersList'),
  memoryMoodList: document.getElementById('memoryMoodList'),
  memoryHealthList: document.getElementById('memoryHealthList'),
  personalizeModal: document.getElementById('personalizeModal'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  agentNameInput: document.getElementById('agentNameInput'),
  savePersonalizeBtn: document.getElementById('savePersonalizeBtn'),
};

function loadMemory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.MEMORY);
    if (!raw) return structuredClone(DEFAULT_MEMORY);
    const parsed = JSON.parse(raw);
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
      mood_logs: Array.isArray(parsed.mood_logs) ? parsed.mood_logs : [],
      health_logs: Array.isArray(parsed.health_logs) ? parsed.health_logs : [],
    };
  } catch {
    return structuredClone(DEFAULT_MEMORY);
  }
}

function saveMemory() {
  localStorage.setItem(STORAGE_KEYS.MEMORY, JSON.stringify(state.memory));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// ---------------------------------------------------------------------------
// 1. RAZOR-SHARP 3D FIBONACCI PARTICLE VOICE ORB (PURE CANVAS 2D)
// ---------------------------------------------------------------------------
const orbEngine = (() => {
  const canvas = el.voiceOrbCanvas;
  const ctx = canvas.getContext('2d', { alpha: true });

  const PARTICLE_COUNT = 380;
  const particles = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const y = 1 - (i / (PARTICLE_COUNT - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    const x = Math.cos(theta) * radiusAtY;
    const z = Math.sin(theta) * radiusAtY;

    // Hemisphere color factor: cyan-blue on one hemisphere blending cleanly to coral-orange
    const hemi = (x + 1) * 0.5;
    particles.push({
      bx: x,
      by: y,
      bz: z,
      hemi,
      phase: (i * 0.37) % (Math.PI * 2),
      sizeJitter: 0.9 + ((i * 17) % 10) * 0.02,
    });
  }

  let cssSize = 260;
  let rotY = 0.4;
  let rotX = 0.22;
  let audioLevel = 0;
  let audioCtx = null;
  let analyser = null;
  let micStream = null;
  let freqData = null;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    cssSize = Math.max(180, Math.round(rect.width || 260));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const target = Math.round(cssSize * dpr);
    if (canvas.width !== target || canvas.height !== target) {
      canvas.width = target;
      canvas.height = target;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  resizeCanvas();
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resizeCanvas).observe(canvas);
  } else {
    window.addEventListener('resize', resizeCanvas);
  }

  async function startAudioAnalyser() {
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) return;
      audioCtx = new AudioContextCtor();
      const source = audioCtx.createMediaStreamSource(micStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      freqData = new Uint8Array(analyser.frequencyBinCount);
    } catch {
      // Clean fallback to responsive sine-wave pulse when getUserMedia clashes with SpeechRecognition
      analyser = null;
      freqData = null;
    }
  }

  function stopAudioAnalyser() {
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    analyser = null;
    freqData = null;
    audioLevel = 0;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function mixRgb(c1, c2, t) {
    return [
      Math.round(lerp(c1[0], c2[0], t)),
      Math.round(lerp(c1[1], c2[1], t)),
      Math.round(lerp(c1[2], c2[2], t)),
    ];
  }

  const CYAN = [56, 189, 248]; // #38bdf8
  const SKY = [14, 165, 233]; // #0ea5e9
  const CORAL = [251, 113, 133]; // #fb7185
  const ORANGE = [249, 115, 22]; // #f97316
  const WHITE = [255, 255, 255];

  let lastTime = performance.now();

  function frame(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const t = now * 0.001;

    // Sample Web Audio level if active
    if (state.orbState === 'listening') {
      if (analyser && freqData) {
        analyser.getByteFrequencyData(freqData);
        let sum = 0;
        for (let i = 0; i < freqData.length; i++) sum += freqData[i];
        const norm = sum / (freqData.length * 255);
        audioLevel = lerp(audioLevel, Math.min(1, norm * 2.1), 0.28);
      } else {
        // Responsive sine-wave fallback
        audioLevel = 0.28 + 0.22 * Math.sin(t * 7.5) * Math.cos(t * 3.2);
      }
    } else {
      audioLevel = lerp(audioLevel, 0, 0.15);
    }

    // Rotation & radius dynamics by state
    let spinSpeed = 0.26;
    let baseScale = 1.0;

    if (state.orbState === 'idle') {
      spinSpeed = 0.24;
      baseScale = 1.0 + Math.sin(t * 1.6) * 0.025;
    } else if (state.orbState === 'listening') {
      spinSpeed = 0.55;
      baseScale = 1.04 + audioLevel * 0.16;
    } else if (state.orbState === 'thinking') {
      spinSpeed = 1.65;
      baseScale = 0.89 + Math.sin(t * 5.2) * 0.03;
    } else if (state.orbState === 'speaking') {
      spinSpeed = 0.45;
      baseScale = 1.02 + Math.sin(t * 6.5) * 0.045;
    }

    rotY += dt * spinSpeed;
    rotX = 0.22 + Math.sin(t * 0.45) * 0.12;

    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const cosX = Math.cos(rotX);
    const sinX = Math.sin(rotX);

    const cx = cssSize * 0.5;
    const cy = cssSize * 0.5;
    const sphereRadius = cssSize * 0.34 * baseScale;
    const focal = cssSize * 2.3;

    ctx.clearRect(0, 0, cssSize, cssSize);

    // Project 3D points
    const projected = new Array(PARTICLE_COUNT);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = particles[i];

      let rMod = 1.0;
      if (state.orbState === 'listening') {
        rMod += Math.sin(t * 8 + p.phase) * (0.04 + audioLevel * 0.09);
      } else if (state.orbState === 'speaking') {
        rMod += Math.sin(t * 9.0 + p.by * 5.5 + p.bx * 3.0) * 0.075;
      } else if (state.orbState === 'thinking') {
        rMod += Math.sin(t * 10 + p.phase * 2) * 0.025;
      }

      const px0 = p.bx * rMod;
      const py0 = p.by * rMod;
      const pz0 = p.bz * rMod;

      // Rotate Y then X
      const x1 = px0 * cosY - pz0 * sinY;
      const z1 = px0 * sinY + pz0 * cosY;
      const y2 = py0 * cosX - z1 * sinX;
      const z2 = py0 * sinX + z1 * cosX;

      const worldZ = z2 * sphereRadius;
      const scale = focal / (focal - worldZ);
      const sx = cx + x1 * sphereRadius * scale;
      const sy = cy + y2 * sphereRadius * scale;

      projected[i] = { sx, sy, z: z2, x: x1, y: y2, scale, p };
    }

    // Sort back-to-front by z-depth
    projected.sort((a, b) => a.z - b.z);

    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const item = projected[i];
      const depthNorm = (item.z + 1) * 0.5; // 0 (back) .. 1 (front)

      // Fade back-hemisphere particles slightly for clear 3D depth
      let alpha = 0.22 + Math.pow(depthNorm, 1.35) * 0.78;
      if (state.orbState === 'listening') alpha = Math.min(1, alpha * 1.15);

      // Color gradient across sphere: cyan-blue <-> coral-orange
      let blend = item.p.hemi;
      if (state.orbState === 'thinking') {
        blend = 0.5 + 0.5 * Math.sin(t * 4.5 + item.p.phase + item.x * 2.2);
      }

      const cold = mixRgb(SKY, CYAN, 0.5 + 0.5 * Math.sin(item.p.phase));
      const warm = mixRgb(CORAL, ORANGE, 0.5 + 0.5 * Math.cos(item.p.phase));
      let rgb = mixRgb(cold, warm, blend);

      // Crisp near-white hot dots near front-center highlights
      const centerDist = Math.hypot(item.x, item.y);
      if (item.z > 0.65 && centerDist < 0.62) {
        const hot = Math.min(1, (item.z - 0.65) * 2.5 * (1 - centerDist));
        rgb = mixRgb(rgb, WHITE, hot * 0.85);
      }

      // Crisp solid core: 1.1px - 2.6px scaled by z-depth
      const coreR = (1.1 + depthNorm * 1.45) * item.p.sizeJitter;
      // Tight micro-halo: max ~2.8x core radius fading cleanly to 0 alpha
      const haloR = coreR * 2.6;

      const grad = ctx.createRadialGradient(item.sx, item.sy, coreR * 0.4, item.sx, item.sy, haloR);
      grad.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(alpha * 0.42).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, haloR, 0, Math.PI * 2);
      ctx.fill();

      // Solid razor-sharp core dot
      ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, coreR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalCompositeOperation = 'source-over';
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);

  return {
    startAudioAnalyser,
    stopAudioAnalyser,
  };
})();

// ---------------------------------------------------------------------------
// 2. UI STATE & IDENTITY UPDATES
// ---------------------------------------------------------------------------
function setOrbState(nextState) {
  state.orbState = nextState;

  const badgeStyles = {
    idle: {
      text: 'Ready',
      badge: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
      dot: 'bg-sky-400',
    },
    listening: {
      text: 'Listening',
      badge: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
      dot: 'bg-rose-400 animate-pulse',
    },
    thinking: {
      text: 'Routing',
      badge: 'border-orange-500/40 bg-orange-500/15 text-orange-300',
      dot: 'bg-orange-400 animate-ping',
    },
    speaking: {
      text: 'Speaking',
      badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      dot: 'bg-emerald-400 animate-pulse',
    },
  };

  const cfg = badgeStyles[nextState] || badgeStyles.idle;
  el.orbStateBadge.className = `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${cfg.badge}`;
  el.orbStateDot.className = `h-1.5 w-1.5 rounded-full ${cfg.dot}`;
  el.orbStateText.textContent = cfg.text;
}

function syncIdentityUI() {
  el.headerAgentName.textContent = state.agentName;
  el.orbAgentName.textContent = state.agentName;
  el.orbVibePill.textContent = state.agentVibe;
  el.traceAgentLabel.textContent = state.agentName;
  el.commandInput.placeholder = `Ask ${state.agentName} anything — plan, study, reset, draft...`;
  el.greetingText.innerHTML = `Hey, I'm <span class="text-zinc-200 font-semibold">${escapeHtml(state.agentName)}</span>. Tap the orb or type a command.`;
  el.langLabel.textContent = state.speechLang;
}

// ---------------------------------------------------------------------------
// 3. SPECIALIST AGENT CARDS, TRACE LOG & PERSONAL MEMORY RENDERING
// ---------------------------------------------------------------------------
function renderAgentGrid() {
  let activeCount = 0;
  el.agentGrid.innerHTML = AGENT_META.map((meta) => {
    const card = state.agentCards[meta.key] || { status: 'idle', title: '', summary: '', items: [] };
    const isIdle = card.status === 'idle';
    if (!isIdle) activeCount++;

    const statusPillMap = {
      idle: '<span class="rounded-full border border-[#27272a] bg-[#09090b] px-2 py-0.5 text-[10px] font-medium text-zinc-500">Idle</span>',
      routing: '<span class="rounded-full border border-orange-500/40 bg-orange-500/10 px-2 py-0.5 text-[10px] font-medium text-orange-300">Routing</span>',
      running: '<span class="rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">Running</span>',
      done: '<span class="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">Done</span>',
      error: '<span class="rounded-full border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-300">Error</span>',
    };

    const itemsHtml =
      card.items && card.items.length > 0
        ? `<ul class="mt-2.5 space-y-1.5 border-t border-[#27272a] pt-2.5 text-xs text-zinc-300">
            ${card.items.map((it) => `<li class="flex items-start gap-2"><span class="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-zinc-400"></span><span>${escapeHtml(it)}</span></li>`).join('')}
          </ul>`
        : '';

    return `
      <article class="rounded-2xl border ${isIdle ? 'border-[#27272a] bg-[#18181b]/60 opacity-65' : 'border-zinc-700 bg-[#18181b] opacity-100'} p-4 transition-all">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="rounded-md border px-2 py-0.5 text-[10px] font-semibold ${meta.accent}">${meta.name}</span>
          </div>
          ${statusPillMap[card.status] || statusPillMap.idle}
        </div>
        <p class="mt-2 text-[11px] text-zinc-500">${meta.badge}</p>
        ${
          !isIdle
            ? `<div class="mt-2.5">
                ${card.title ? `<h3 class="text-xs font-semibold text-white">${escapeHtml(card.title)}</h3>` : ''}
                ${card.summary ? `<p class="mt-1 text-xs leading-relaxed text-zinc-300">${escapeHtml(card.summary)}</p>` : ''}
                ${itemsHtml}
              </div>`
            : ''
        }
      </article>
    `;
  }).join('');

  el.activeCountLabel.textContent = `${activeCount} active`;
}

function renderTraceLog(entries) {
  if (!entries || entries.length === 0) {
    el.traceLogList.innerHTML = `<div class="rounded-xl border border-[#27272a] bg-[#09090b] px-3 py-2.5 text-zinc-500">Waiting for command...</div>`;
    return;
  }

  el.traceLogList.innerHTML = entries
    .map((entry) => {
      const isErr = entry.status === 'error';
      const isPending = entry.status === 'running';
      const dot = isErr
        ? 'bg-rose-400'
        : isPending
          ? 'bg-sky-400 animate-pulse'
          : 'bg-emerald-400';

      return `
        <div class="rounded-xl border border-[#27272a] bg-[#09090b] px-3 py-2">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <span class="h-1.5 w-1.5 shrink-0 rounded-full ${dot}"></span>
              <span class="font-semibold text-zinc-200 truncate">${escapeHtml(entry.step)}</span>
            </div>
            ${typeof entry.ms === 'number' ? `<span class="shrink-0 text-[10px] text-zinc-500">${entry.ms}ms</span>` : ''}
          </div>
          <p class="mt-1 text-[11px] text-zinc-400">${escapeHtml(entry.detail)}</p>
        </div>
      `;
    })
    .join('');
}

function renderMemory() {
  // Tasks
  if (state.memory.tasks.length === 0) {
    el.memoryTasksList.innerHTML = '<li class="text-zinc-500">No tasks yet.</li>';
  } else {
    el.memoryTasksList.innerHTML = state.memory.tasks
      .map(
        (task, idx) => `
      <li class="flex items-start gap-2">
        <input type="checkbox" data-task-idx="${idx}" ${task.done ? 'checked' : ''} class="task-checkbox mt-0.5 h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-sky-400 cursor-pointer" />
        <span class="${task.done ? 'line-through text-zinc-500' : 'text-zinc-200'}">${escapeHtml(task.text)}</span>
      </li>`
      )
      .join('');
  }

  // Reminders
  if (state.memory.reminders.length === 0) {
    el.memoryRemindersList.innerHTML = '<li class="text-zinc-500">No reminders yet.</li>';
  } else {
    el.memoryRemindersList.innerHTML = state.memory.reminders
      .map(
        (rem) => `
      <li class="flex items-start justify-between gap-2">
        <span class="text-zinc-200">${escapeHtml(rem.text)}</span>
        <span class="shrink-0 rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-sky-300 border border-[#27272a]">${escapeHtml(rem.time)}</span>
      </li>`
      )
      .join('');
  }

  // Mood Logs
  if (state.memory.mood_logs.length === 0) {
    el.memoryMoodList.innerHTML = '<li class="text-zinc-500">No mood logs yet.</li>';
  } else {
    el.memoryMoodList.innerHTML = state.memory.mood_logs
      .slice(-5)
      .reverse()
      .map(
        (m) => `
      <li class="text-zinc-300">
        <span class="font-semibold text-sky-300">${escapeHtml(m.mood)}:</span> ${escapeHtml(m.note)}
      </li>`
      )
      .join('');
  }

  // Health Logs
  if (state.memory.health_logs.length === 0) {
    el.memoryHealthList.innerHTML = '<li class="text-zinc-500">No health habit logs yet.</li>';
  } else {
    el.memoryHealthList.innerHTML = state.memory.health_logs
      .slice(-5)
      .reverse()
      .map(
        (h) => `
      <li class="text-zinc-300">
        <span class="font-semibold text-emerald-300">${escapeHtml(h.metric)}:</span> ${escapeHtml(h.note)}
      </li>`
      )
      .join('');
  }
}

el.memoryTasksList.addEventListener('change', (e) => {
  const target = e.target;
  if (!target.classList.contains('task-checkbox')) return;
  const idx = Number(target.dataset.taskIdx);
  if (Number.isInteger(idx) && state.memory.tasks[idx]) {
    state.memory.tasks[idx].done = target.checked;
    saveMemory();
    renderMemory();
  }
});

// ---------------------------------------------------------------------------
// 4. SPOKEN REPLY PLAYER (window.speechSynthesis)
// ---------------------------------------------------------------------------
function stopSpeaking() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  state.isSpeaking = false;
  el.speakToggleLabel.textContent = 'Speak';
  if (state.orbState === 'speaking') {
    setOrbState('idle');
  }
}

function speakText(text) {
  if (!text || !('speechSynthesis' in window)) return;
  stopSpeaking();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = state.speechLang;
  utterance.rate = 1.02;
  utterance.pitch = 1.0;

  utterance.onstart = () => {
    state.isSpeaking = true;
    el.speakToggleLabel.textContent = 'Stop';
    setOrbState('speaking');
  };
  utterance.onend = () => {
    state.isSpeaking = false;
    el.speakToggleLabel.textContent = 'Speak';
    if (state.orbState === 'speaking') setOrbState('idle');
  };
  utterance.onerror = () => {
    state.isSpeaking = false;
    el.speakToggleLabel.textContent = 'Speak';
    if (state.orbState === 'speaking') setOrbState('idle');
  };

  window.speechSynthesis.speak(utterance);
}

el.speakToggleBtn.addEventListener('click', () => {
  if (state.isSpeaking) {
    stopSpeaking();
  } else if (state.lastVoiceReply) {
    speakText(state.lastVoiceReply);
  }
});

// ---------------------------------------------------------------------------
// 5. VOICE INPUT (Web Speech API + Audio Analyser)
// ---------------------------------------------------------------------------
const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

function stopListening() {
  state.isListening = false;
  orbEngine.stopAudioAnalyser();
  if (recognition) {
    try {
      recognition.stop();
    } catch {
      // ignore
    }
  }
  el.micBtn.classList.remove('border-rose-500/60', 'text-rose-300');
  if (state.orbState === 'listening') setOrbState('idle');
}

function toggleListening() {
  if (state.orbState === 'thinking') return;
  if (state.isListening) {
    stopListening();
    return;
  }

  stopSpeaking();
  hideErrorBanner();

  if (!SpeechRecognitionCtor) {
    showErrorBanner('Voice recognition is not supported in this browser. Type your command below.');
    el.commandInput.focus();
    return;
  }

  recognition = new SpeechRecognitionCtor();
  recognition.lang = state.speechLang;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  state.isListening = true;
  setOrbState('listening');
  el.micBtn.classList.add('border-rose-500/60', 'text-rose-300');
  orbEngine.startAudioAnalyser();

  let finalTranscript = '';

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const part = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalTranscript += part;
      } else {
        interim += part;
      }
    }
    el.commandInput.value = (finalTranscript || interim).trim();
  };

  recognition.onerror = (event) => {
    stopListening();
    if (event.error !== 'aborted' && event.error !== 'no-speech') {
      showErrorBanner(`Microphone error (${event.error}). You can type your command instead.`);
    }
  };

  recognition.onend = () => {
    const cmd = el.commandInput.value.trim();
    stopListening();
    if (cmd && finalTranscript.trim()) {
      runAgentCommand(cmd);
    }
  };

  try {
    recognition.start();
  } catch {
    stopListening();
    showErrorBanner('Could not start microphone. Please use the text input.');
  }
}

el.orbTriggerBtn.addEventListener('click', toggleListening);
el.micBtn.addEventListener('click', toggleListening);

el.langToggleBtn.addEventListener('click', () => {
  state.speechLang = state.speechLang === 'en-IN' ? 'te-IN' : 'en-IN';
  localStorage.setItem(STORAGE_KEYS.LANG, state.speechLang);
  syncIdentityUI();
});

// ---------------------------------------------------------------------------
// 6. ORCHESTRATION RUNNER & OFFLINE SAMPLE
// ---------------------------------------------------------------------------
function showErrorBanner(msg) {
  el.statusBanner.textContent = msg;
  el.statusBanner.classList.remove('hidden');
}

function hideErrorBanner() {
  el.statusBanner.classList.add('hidden');
  el.statusBanner.textContent = '';
}

function applyOrchestrationResult(payload, liveTracePrefix = []) {
  // Reset cards first
  state.agentCards = {};

  if (Array.isArray(payload.agent_outputs)) {
    for (const out of payload.agent_outputs) {
      state.agentCards[out.agent] = {
        status: out.error ? 'error' : 'done',
        title: out.title || out.agent,
        summary: out.summary || '',
        items: Array.isArray(out.items) ? out.items : [],
      };
    }
  }
  renderAgentGrid();

  // Merge memory updates
  const updates = payload.memory_updates || {};
  if (Array.isArray(updates.tasks) && updates.tasks.length) {
    state.memory.tasks.push(...updates.tasks);
  }
  if (Array.isArray(updates.reminders) && updates.reminders.length) {
    state.memory.reminders.push(...updates.reminders);
  }
  if (Array.isArray(updates.mood_logs) && updates.mood_logs.length) {
    state.memory.mood_logs.push(...updates.mood_logs);
  }
  if (Array.isArray(updates.health_logs) && updates.health_logs.length) {
    state.memory.health_logs.push(...updates.health_logs);
  }
  saveMemory();
  renderMemory();

  // Update Trace Log
  const fullTrace = [...liveTracePrefix, ...(Array.isArray(payload.trace) ? payload.trace : [])];
  renderTraceLog(fullTrace);

  // Spoken Reply
  const reply = payload.voice_reply || `${state.agentName} finished updating your workspace.`;
  state.lastVoiceReply = reply;
  el.spokenReplyText.textContent = reply;
  speakText(reply);
}

async function runAgentCommand(commandText) {
  const command = commandText.trim();
  if (!command) return;

  stopListening();
  stopSpeaking();
  hideErrorBanner();

  setOrbState('thinking');
  el.sendBtn.disabled = true;

  // Show immediate Stage-1 trace
  const initialTrace = [
    {
      step: `${state.agentName} received input`,
      status: 'done',
      detail: `"${command}" (${state.agentVibe})`,
    },
    {
      step: 'Coordinator Routing',
      status: 'running',
      detail: 'Selecting relevant specialist agents...',
    },
  ];
  renderTraceLog(initialTrace);

  // Reset cards to idle while routing
  state.agentCards = {};
  renderAgentGrid();

  try {
    const response = await fetch('/api/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        command,
        memory: state.memory,
        agentName: state.agentName,
        agentVibe: state.agentVibe,
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `Request failed with status ${response.status}`);
    }

    const prefix = [
      {
        step: `${state.agentName} received input`,
        status: 'done',
        detail: `"${command}"`,
      },
    ];
    applyOrchestrationResult(data, prefix);
  } catch (err) {
    setOrbState('idle');
    showErrorBanner(err.message || 'Unable to reach /api/agent. Use Load Offline Sample if offline.');
    renderTraceLog([
      {
        step: `${state.agentName} received input`,
        status: 'done',
        detail: `"${command}"`,
      },
      {
        step: 'Orchestration Error',
        status: 'error',
        detail: err.message || 'Network or API error',
      },
    ]);
  } finally {
    el.sendBtn.disabled = false;
  }
}

el.commandForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const cmd = el.commandInput.value.trim();
  if (!cmd) return;
  runAgentCommand(cmd);
});

document.querySelectorAll('.demo-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const prompt = chip.dataset.prompt || '';
    el.commandInput.value = prompt;
    runAgentCommand(prompt);
  });
});

el.offlineSampleBtn.addEventListener('click', () => {
  stopListening();
  stopSpeaking();
  hideErrorBanner();

  const sampleCommand = 'Tomorrow I have an exam, remind me to study, and help me manage my sleep schedule.';
  el.commandInput.value = sampleCommand;

  const samplePayload = {
    selected_agents: ['technical_study', 'life_manager', 'health'],
    trace: [
      {
        step: `${state.agentName} received input`,
        status: 'done',
        detail: 'Loaded from Expo Demo Cache (No Internet)',
        ms: 4,
      },
      {
        step: 'Coordinator Routing',
        status: 'done',
        detail: `${state.agentName} selected 3 specialist(s): technical_study, life_manager, health`,
        ms: 180,
      },
      {
        step: 'Technical & Study Worker',
        status: 'done',
        detail: 'Active Recall Exam Sprint',
        ms: 420,
      },
      {
        step: 'Life Manager Worker',
        status: 'done',
        detail: 'Evening Study & Sleep Blocks',
        ms: 390,
      },
      {
        step: 'Health Worker',
        status: 'done',
        detail: 'Sleep Wind-Down Habit',
        ms: 350,
      },
      {
        step: 'Synthesizer',
        status: 'done',
        detail: 'Spoken reply ready',
        ms: 140,
      },
    ],
    agent_outputs: [
      {
        agent: 'technical_study',
        title: 'Active Recall Exam Sprint',
        summary: 'Two focused 45-minute revision blocks beat late-night cramming.',
        items: [
          'Block 1 (7:00 PM): Top 3 high-weight topics + summary sheet',
          'Block 2 (8:00 PM): 20-minute timed practice questions',
        ],
      },
      {
        agent: 'life_manager',
        title: 'Evening Schedule & Reminders',
        summary: 'Locked in study blocks and a hard stop before sleep.',
        items: [
          'Study sprint reminder set for 7:00 PM',
          'Pack exam essentials at 9:30 PM',
        ],
      },
      {
        agent: 'health',
        title: 'Sleep & Hydration Habit',
        summary: 'Daily wellness support only — aim for 7.5 hours of rest before exam morning.',
        items: [
          'Screens off 30 minutes before bed (10:00 PM)',
          'Drink a glass of water now and skip late caffeine',
        ],
      },
    ],
    memory_updates: {
      tasks: [
        { text: 'Complete 45-min active recall sprint on top 3 exam topics', done: false },
        { text: 'Pack exam bag and ID by 9:30 PM', done: false },
      ],
      reminders: [
        { text: 'Start exam revision sprint', time: '7:00 PM' },
        { text: 'Wind down for sleep', time: '10:00 PM' },
      ],
      mood_logs: [],
      health_logs: [{ metric: 'Sleep Target', note: '10:30 PM lights out for 7.5h rest' }],
    },
    voice_reply: `${state.agentName} locked in your 7 PM revision sprint and a 10 PM wind-down reminder so you stay sharp tomorrow.`,
  };

  applyOrchestrationResult(samplePayload);
});

el.resetDemoBtn.addEventListener('click', () => {
  stopListening();
  stopSpeaking();
  hideErrorBanner();
  state.memory = structuredClone(DEFAULT_MEMORY);
  saveMemory();
  state.agentCards = {};
  state.lastVoiceReply = '';
  el.commandInput.value = '';
  el.spokenReplyText.textContent =
    'Ready when you are. Run a command or tap a demo chip to watch parallel specialist agents coordinate in real time.';
  renderAgentGrid();
  renderTraceLog([]);
  renderMemory();
  setOrbState('idle');
});

// ---------------------------------------------------------------------------
// 7. PERSONALIZE YOUR AI MODAL
// ---------------------------------------------------------------------------
function updateModalSelectionUI(selectedVibe) {
  document.querySelectorAll('.vibe-chip').forEach((btn) => {
    const active = btn.dataset.vibe === selectedVibe;
    btn.className = active
      ? 'vibe-chip rounded-full border border-sky-500 bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-200 transition'
      : 'vibe-chip rounded-full border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-600 transition';
  });
}

let draftVibe = state.agentVibe;

function openPersonalizeModal() {
  el.agentNameInput.value = state.agentName;
  draftVibe = state.agentVibe;
  updateModalSelectionUI(draftVibe);
  el.personalizeModal.classList.remove('hidden');
  el.agentNameInput.focus();
}

function closePersonalizeModal() {
  el.personalizeModal.classList.add('hidden');
}

function commitPersonalization() {
  const nextName = el.agentNameInput.value.trim() || 'Sidequest';
  state.agentName = nextName.slice(0, 28);
  state.agentVibe = draftVibe || 'Tactical';
  localStorage.setItem(STORAGE_KEYS.AGENT_NAME, state.agentName);
  localStorage.setItem(STORAGE_KEYS.AGENT_VIBE, state.agentVibe);
  syncIdentityUI();
  closePersonalizeModal();
}

el.headerPersonalizeBtn.addEventListener('click', openPersonalizeModal);
el.orbNamePill.addEventListener('click', openPersonalizeModal);
el.closeModalBtn.addEventListener('click', closePersonalizeModal);
el.savePersonalizeBtn.addEventListener('click', commitPersonalization);

el.personalizeModal.addEventListener('click', (e) => {
  if (e.target === el.personalizeModal) closePersonalizeModal();
});

document.querySelectorAll('.preset-name-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const name = chip.dataset.name || 'Sidequest';
    el.agentNameInput.value = name;
    state.agentName = name;
    localStorage.setItem(STORAGE_KEYS.AGENT_NAME, state.agentName);
    syncIdentityUI();
  });
});

document.querySelectorAll('.vibe-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    draftVibe = chip.dataset.vibe || 'Tactical';
    state.agentVibe = draftVibe;
    localStorage.setItem(STORAGE_KEYS.AGENT_VIBE, state.agentVibe);
    updateModalSelectionUI(draftVibe);
    syncIdentityUI();
  });
});

el.agentNameInput.addEventListener('input', () => {
  const val = el.agentNameInput.value.trim() || 'Sidequest';
  state.agentName = val.slice(0, 28);
  localStorage.setItem(STORAGE_KEYS.AGENT_NAME, state.agentName);
  syncIdentityUI();
});

// ---------------------------------------------------------------------------
// 8. PWA INSTALL PROMPT, iOS TIP & SERVICE WORKER
// ---------------------------------------------------------------------------
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  el.installAppBtn.classList.remove('hidden');
  el.installAppBtn.classList.add('inline-flex');
});

window.addEventListener('appinstalled', () => {
  state.deferredInstallPrompt = null;
  el.installAppBtn.classList.add('hidden');
  el.installAppBtn.classList.remove('inline-flex');
});

el.installAppBtn.addEventListener('click', async () => {
  if (!state.deferredInstallPrompt) return;
  state.deferredInstallPrompt.prompt();
  await state.deferredInstallPrompt.userChoice;
  state.deferredInstallPrompt = null;
  el.installAppBtn.classList.add('hidden');
  el.installAppBtn.classList.remove('inline-flex');
});

function checkIosSafariTip() {
  const dismissed = localStorage.getItem(STORAGE_KEYS.IOS_TIP_DISMISSED) === '1';
  if (dismissed) return;
  const ua = window.navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|OPiOS|EdgiOS/.test(ua);
  const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

  if (isIos && isSafari && !isStandalone) {
    el.iosTipBanner.classList.remove('hidden');
  }
}

el.dismissIosTipBtn.addEventListener('click', () => {
  localStorage.setItem(STORAGE_KEYS.IOS_TIP_DISMISSED, '1');
  el.iosTipBanner.classList.add('hidden');
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker registration failed silently
    });
  });
}

// Initial Render
syncIdentityUI();
renderAgentGrid();
renderTraceLog([]);
renderMemory();
setOrbState('idle');
checkIosSafariTip();
