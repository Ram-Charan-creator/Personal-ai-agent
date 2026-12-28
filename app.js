// Cherry — Minimal Personal AI Frontend & Razor-Sharp 3D Particle Orb

const STORAGE_KEYS = {
  AGENT_NAME: 'cherry_agent_name',
  AGENT_VIBE: 'cherry_agent_vibe',
  AUTO_SPEAK: 'cherry_auto_speak',
  MEMORY: 'cherry_memory',
  IOS_TIP_DISMISSED: 'cherry_ios_tip_dismissed',
};

const DOMAIN_LABELS = {
  health: 'Health',
  mental_wellness: 'Wellness',
  life_manager: 'Plan & Tasks',
  communication: 'Draft',
  technical_study: 'Study',
  entertainment: 'Break',
};

const DEFAULT_MEMORY = {
  tasks: [],
  reminders: [],
  mood_logs: [],
  health_logs: [],
};

const state = {
  agentName: localStorage.getItem(STORAGE_KEYS.AGENT_NAME) || 'Cherry',
  agentVibe: localStorage.getItem(STORAGE_KEYS.AGENT_VIBE) || 'Calm',
  autoSpeak: localStorage.getItem(STORAGE_KEYS.AUTO_SPEAK) !== 'false',
  memory: loadMemory(),
  orbState: 'idle', // 'idle' | 'listening' | 'thinking' | 'speaking'
  isSending: false,
  isListening: false,
  isSpeaking: false,
  lastPrompt: '',
  deferredInstallPrompt: null,
};

const el = {
  iosTipBanner: document.getElementById('iosTipBanner'),
  dismissIosTipBtn: document.getElementById('dismissIosTipBtn'),
  installAppBtn: document.getElementById('installAppBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
  headerAgentName: document.getElementById('headerAgentName'),
  stickyOrbBar: document.getElementById('stickyOrbBar'),
  orbTriggerBtn: document.getElementById('orbTriggerBtn'),
  voiceOrbCanvas: document.getElementById('voiceOrbCanvas'),
  orbNamePill: document.getElementById('orbNamePill'),
  orbAgentName: document.getElementById('orbAgentName'),
  orbStateDot: document.getElementById('orbStateDot'),
  orbStateText: document.getElementById('orbStateText'),
  commandForm: document.getElementById('commandForm'),
  commandInput: document.getElementById('commandInput'),
  micBtn: document.getElementById('micBtn'),
  sendBtn: document.getElementById('sendBtn'),
  sendBtnText: document.getElementById('sendBtnText'),
  resultsSection: document.getElementById('resultsSection'),
  userBubbleWrap: document.getElementById('userBubbleWrap'),
  userBubble: document.getElementById('userBubble'),
  workingIndicator: document.getElementById('workingIndicator'),
  workingText: document.getElementById('workingText'),
  statusBanner: document.getElementById('statusBanner'),
  statusBannerText: document.getElementById('statusBannerText'),
  retryBtn: document.getElementById('retryBtn'),
  replyCard: document.getElementById('replyCard'),
  replyText: document.getElementById('replyText'),
  resultsGrid: document.getElementById('resultsGrid'),
  settingsModal: document.getElementById('settingsModal'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  agentNameInput: document.getElementById('agentNameInput'),
  autoSpeakToggle: document.getElementById('autoSpeakToggle'),
  autoSpeakKnob: document.getElementById('autoSpeakKnob'),
  savedMemoryList: document.getElementById('savedMemoryList'),
  resetMemoryBtn: document.getElementById('resetMemoryBtn'),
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
    particles.push({
      bx: x,
      by: y,
      bz: z,
      hemi: (x + 1) * 0.5,
      phase: (i * 0.37) % (Math.PI * 2),
      sizeJitter: 0.9 + ((i * 17) % 10) * 0.02,
    });
  }

  let cssSize = 220;
  let rotY = 0.4;
  let rotX = 0.22;
  let audioLevel = 0;
  let audioCtx = null;
  let analyser = null;
  let micStream = null;
  let freqData = null;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    cssSize = Math.max(88, Math.round(rect.width || 220));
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

    if (state.orbState === 'listening') {
      if (analyser && freqData) {
        analyser.getByteFrequencyData(freqData);
        let sum = 0;
        for (let i = 0; i < freqData.length; i++) sum += freqData[i];
        const norm = sum / (freqData.length * 255);
        audioLevel = lerp(audioLevel, Math.min(1, norm * 2.1), 0.28);
      } else {
        audioLevel = 0.28 + 0.22 * Math.sin(t * 7.5) * Math.cos(t * 3.2);
      }
    } else {
      audioLevel = lerp(audioLevel, 0, 0.15);
    }

    let spinSpeed = 0.24;
    let baseScale = 1.0;

    if (state.orbState === 'idle') {
      spinSpeed = 0.24;
      baseScale = 1.0 + Math.sin(t * 1.6) * 0.025;
    } else if (state.orbState === 'listening') {
      spinSpeed = 0.6;
      baseScale = 1.04 + audioLevel * 0.16;
    } else if (state.orbState === 'thinking') {
      spinSpeed = 1.85;
      baseScale = 0.9 + Math.sin(t * 5.5) * 0.03;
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

    const projected = new Array(PARTICLE_COUNT);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = particles[i];
      let rMod = 1.0;

      if (state.orbState === 'listening') {
        rMod += Math.sin(t * 8 + p.phase) * (0.04 + audioLevel * 0.09);
      } else if (state.orbState === 'speaking') {
        rMod += Math.sin(t * 9.0 + p.by * 5.5 + p.bx * 3.0) * 0.07;
      } else if (state.orbState === 'thinking') {
        rMod += Math.sin(t * 10 + p.phase * 2) * 0.025;
      }

      const px0 = p.bx * rMod;
      const py0 = p.by * rMod;
      const pz0 = p.bz * rMod;

      const x1 = px0 * cosY - pz0 * sinY;
      const z1 = px0 * sinY + pz0 * cosY;
      const y2 = py0 * cosX - z1 * sinX;
      const z2 = py0 * sinX + z1 * cosX;

      const worldZ = z2 * sphereRadius;
      const scale = focal / (focal - worldZ);
      const sx = cx + x1 * sphereRadius * scale;
      const sy = cy + y2 * sphereRadius * scale;

      projected[i] = { sx, sy, z: z2, x: x1, y: y2, p };
    }

    projected.sort((a, b) => a.z - b.z);
    ctx.globalCompositeOperation = 'lighter';

    const sizeFactor = cssSize / 220;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const item = projected[i];
      const depthNorm = (item.z + 1) * 0.5;

      let alpha = 0.24 + Math.pow(depthNorm, 1.35) * 0.76;
      if (state.orbState === 'listening') alpha = Math.min(1, alpha * 1.15);

      let blend = item.p.hemi;
      if (state.orbState === 'thinking') {
        blend = 0.5 + 0.5 * Math.sin(t * 5.0 + item.p.phase + item.x * 2.2);
      }

      const cold = mixRgb(SKY, CYAN, 0.5 + 0.5 * Math.sin(item.p.phase));
      const warm = mixRgb(CORAL, ORANGE, 0.5 + 0.5 * Math.cos(item.p.phase));
      let rgb = mixRgb(cold, warm, blend);

      const centerDist = Math.hypot(item.x, item.y);
      if (item.z > 0.65 && centerDist < 0.62) {
        const hot = Math.min(1, (item.z - 0.65) * 2.5 * (1 - centerDist));
        rgb = mixRgb(rgb, WHITE, hot * 0.85);
      }

      const coreR = Math.max(0.85, (1.05 + depthNorm * 1.4) * item.p.sizeJitter * sizeFactor);
      const haloR = coreR * 2.5;

      const grad = ctx.createRadialGradient(item.sx, item.sy, coreR * 0.4, item.sx, item.sy, haloR);
      grad.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(alpha * 0.42).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, haloR, 0, Math.PI * 2);
      ctx.fill();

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

// Compact orb smoothly when scrolling results
window.addEventListener(
  'scroll',
  () => {
    if (window.scrollY > 40) {
      el.stickyOrbBar.classList.add('is-compact');
    } else {
      el.stickyOrbBar.classList.remove('is-compact');
    }
  },
  { passive: true }
);

// ---------------------------------------------------------------------------
// 2. ORB STATE & IDENTITY UI
// ---------------------------------------------------------------------------
function setOrbState(nextState) {
  state.orbState = nextState;

  const map = {
    idle: { text: 'Ready', dot: 'bg-sky-400' },
    listening: { text: 'Listening...', dot: 'bg-rose-400 animate-pulse' },
    thinking: { text: 'Thinking...', dot: 'bg-orange-400 animate-ping' },
    speaking: { text: 'Speaking...', dot: 'bg-emerald-400 animate-pulse' },
  };

  const cfg = map[nextState] || map.idle;
  el.orbStateDot.className = `h-1.5 w-1.5 rounded-full ${cfg.dot}`;
  el.orbStateText.textContent = cfg.text;
}

function syncIdentityUI() {
  el.headerAgentName.textContent = state.agentName;
  el.orbAgentName.textContent = state.agentName;
  el.commandInput.placeholder = `Ask ${state.agentName} anything...`;
  el.workingText.textContent = `${state.agentName} is working...`;
  document.title = state.agentName;
}

// ---------------------------------------------------------------------------
// 3. CALM AUTOMATIC VOICE PLAYBACK
// ---------------------------------------------------------------------------
function cleanForSpeech(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`~#>\[\]()]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestVoice(isTelugu) {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (voices.length === 0) return null;

  if (isTelugu) {
    return voices.find((v) => /te[-_]?IN/i.test(v.lang)) || voices.find((v) => /^te/i.test(v.lang)) || null;
  }

  // Prefer natural/calm en-IN or en-US voices
  return (
    voices.find((v) => /en[-_]?IN/i.test(v.lang) && /natural|google|samantha|rishi|veena/i.test(v.name)) ||
    voices.find((v) => /en[-_]?US/i.test(v.lang) && /natural|google|samantha|ava|allison/i.test(v.name)) ||
    voices.find((v) => /en[-_]?IN/i.test(v.lang)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    null
  );
}

function stopSpeaking() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  state.isSpeaking = false;
  if (state.orbState === 'speaking') {
    setOrbState('idle');
  }
}

function speakText(rawText) {
  if (!state.autoSpeak || !('speechSynthesis' in window)) {
    setOrbState('idle');
    return;
  }

  const text = cleanForSpeech(rawText);
  if (!text) {
    setOrbState('idle');
    return;
  }

  stopSpeaking();

  const hasTeluguScript = /[\u0C00-\u0C7F]/.test(text);
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = hasTeluguScript ? 'te-IN' : 'en-IN';
  const voice = pickBestVoice(hasTeluguScript);
  if (voice) utterance.voice = voice;
  utterance.rate = 0.96;
  utterance.pitch = 1.0;

  utterance.onstart = () => {
    state.isSpeaking = true;
    setOrbState('speaking');
  };
  utterance.onend = () => {
    state.isSpeaking = false;
    if (state.orbState === 'speaking') setOrbState('idle');
  };
  utterance.onerror = () => {
    state.isSpeaking = false;
    if (state.orbState === 'speaking') setOrbState('idle');
  };

  window.speechSynthesis.speak(utterance);
}

if ('speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    window.speechSynthesis.getVoices();
  };
}

// ---------------------------------------------------------------------------
// 4. SPEECH RECOGNITION (DEVICE DEFAULT)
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
  if (state.isSending) return;
  if (state.isListening) {
    stopListening();
    return;
  }

  stopSpeaking();
  hideError();

  if (!SpeechRecognitionCtor) {
    showError('Voice input is not supported in this browser. Type your message instead.', false);
    el.commandInput.focus();
    return;
  }

  recognition = new SpeechRecognitionCtor();
  recognition.lang = navigator.language || 'en-IN';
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
      showError('Microphone unavailable. Please type your message instead.', false);
    }
  };

  recognition.onend = () => {
    const transcript = (finalTranscript || el.commandInput.value).trim();
    stopListening();
    if (transcript) {
      sendMessage(transcript);
    }
  };

  try {
    recognition.start();
  } catch {
    stopListening();
    showError('Could not start microphone. Please type your message instead.', false);
  }
}

el.orbTriggerBtn.addEventListener('click', toggleListening);
el.micBtn.addEventListener('click', toggleListening);

// ---------------------------------------------------------------------------
// 5. UNIFIED MESSAGE SENDING & RESULTS RENDERING
// ---------------------------------------------------------------------------
function showError(msg, canRetry = true) {
  el.statusBannerText.textContent = msg;
  el.retryBtn.classList.toggle('hidden', !canRetry);
  el.statusBanner.classList.remove('hidden');
  el.statusBanner.classList.add('flex');
}

function hideError() {
  el.statusBanner.classList.add('hidden');
  el.statusBanner.classList.remove('flex');
  el.statusBannerText.textContent = '';
}

function renderResults(outputs) {
  if (!Array.isArray(outputs) || outputs.length === 0) {
    el.resultsGrid.innerHTML = '';
    return;
  }

  el.resultsGrid.innerHTML = outputs
    .map((card) => {
      const label = DOMAIN_LABELS[card.agent] || card.agent;
      const itemsHtml =
        Array.isArray(card.items) && card.items.length > 0
          ? `<ul class="mt-2.5 space-y-1.5 text-xs text-zinc-300">
              ${card.items.map((item) => `<li class="flex items-start gap-2"><span class="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-sky-400"></span><span>${escapeHtml(item)}</span></li>`).join('')}
            </ul>`
          : '';

      return `
        <article class="rounded-2xl border border-[#27272a] bg-[#18181b] px-4 py-3.5">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-xs font-semibold text-white">${escapeHtml(card.title || label)}</h3>
            <span class="text-[10px] font-medium uppercase tracking-wider text-zinc-500">${escapeHtml(label)}</span>
          </div>
          ${card.summary ? `<p class="mt-1.5 text-xs leading-relaxed text-zinc-300">${escapeHtml(card.summary)}</p>` : ''}
          ${itemsHtml}
        </article>
      `;
    })
    .join('');
}

function mergeMemoryUpdates(updates) {
  if (!updates || typeof updates !== 'object') return;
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
  renderSavedMemoryInSettings();
}

async function sendMessage(rawText) {
  const text = String(rawText || '').trim();
  if (!text || state.isSending) return;

  state.isSending = true;
  state.lastPrompt = text;

  stopListening();
  stopSpeaking();
  hideError();

  // Clear input, disable send, show user bubble + working state
  el.commandInput.value = '';
  el.sendBtn.disabled = true;
  el.sendBtnText.textContent = '...';
  setOrbState('thinking');

  el.userBubble.textContent = text;
  el.userBubbleWrap.classList.remove('hidden');

  el.workingText.textContent = `${state.agentName} is working...`;
  el.workingIndicator.classList.remove('hidden');
  el.workingIndicator.classList.add('flex');

  el.replyCard.classList.add('hidden');
  el.resultsGrid.innerHTML = '';

  // Smooth auto-scroll to results below sticky orb
  el.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch('/api/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        command: text,
        memory: state.memory,
        agentName: state.agentName,
        agentVibe: state.agentVibe,
      }),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok || !data) {
      throw new Error(data?.error || 'Could not reach Cherry right now. Please tap Retry.');
    }

    el.workingIndicator.classList.add('hidden');
    el.workingIndicator.classList.remove('flex');

    const reply = data.voice_reply || 'Done.';
    el.replyText.textContent = reply;
    el.replyCard.classList.remove('hidden');

    renderResults(data.agent_outputs);
    mergeMemoryUpdates(data.memory_updates);

    el.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    speakText(reply);
  } catch (err) {
    el.workingIndicator.classList.add('hidden');
    el.workingIndicator.classList.remove('flex');
    setOrbState('idle');

    const message =
      err?.name === 'AbortError'
        ? 'Request timed out. Tap Retry to try again.'
        : err?.message || 'Something went wrong. Tap Retry.';
    showError(message, true);
  } finally {
    clearTimeout(timeoutId);
    state.isSending = false;
    el.sendBtn.disabled = false;
    el.sendBtnText.textContent = 'Send';
  }
}

el.commandForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sendMessage(el.commandInput.value);
});

document.querySelectorAll('.demo-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    sendMessage(chip.dataset.prompt || '');
  });
});

el.retryBtn.addEventListener('click', () => {
  if (state.lastPrompt) {
    sendMessage(state.lastPrompt);
  }
});

// ---------------------------------------------------------------------------
// 6. MINIMAL SETTINGS MODAL
// ---------------------------------------------------------------------------
function updateVibeChips(selected) {
  document.querySelectorAll('.vibe-chip').forEach((btn) => {
    const active = btn.dataset.vibe === selected;
    btn.className = active
      ? 'vibe-chip rounded-full border border-sky-500 bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-200 transition'
      : 'vibe-chip rounded-full border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-600 transition';
  });
}

function updateAutoSpeakToggleUI() {
  el.autoSpeakToggle.setAttribute('aria-checked', String(state.autoSpeak));
  el.autoSpeakToggle.classList.toggle('bg-sky-500', state.autoSpeak);
  el.autoSpeakToggle.classList.toggle('bg-zinc-700', !state.autoSpeak);
  el.autoSpeakKnob.classList.toggle('translate-x-4', state.autoSpeak);
  el.autoSpeakKnob.classList.toggle('translate-x-0.5', !state.autoSpeak);
}

function renderSavedMemoryInSettings() {
  const items = [];
  state.memory.tasks.forEach((t) => items.push({ kind: 'Task', text: t.text }));
  state.memory.reminders.forEach((r) => items.push({ kind: r.time || 'Reminder', text: r.text }));

  if (items.length === 0) {
    el.savedMemoryList.innerHTML = '<li class="text-zinc-500">No saved tasks or reminders.</li>';
    return;
  }

  el.savedMemoryList.innerHTML = items
    .slice(-10)
    .reverse()
    .map(
      (item) =>
        `<li class="flex items-start justify-between gap-2"><span class="text-zinc-200">${escapeHtml(item.text)}</span><span class="shrink-0 text-[10px] text-zinc-500">${escapeHtml(item.kind)}</span></li>`
    )
    .join('');
}

function openSettingsModal() {
  el.agentNameInput.value = state.agentName;
  updateVibeChips(state.agentVibe);
  updateAutoSpeakToggleUI();
  renderSavedMemoryInSettings();
  el.settingsModal.classList.remove('hidden');
}

function closeSettingsModal() {
  el.settingsModal.classList.add('hidden');
}

el.settingsBtn.addEventListener('click', openSettingsModal);
el.orbNamePill.addEventListener('click', openSettingsModal);
el.closeSettingsBtn.addEventListener('click', closeSettingsModal);
el.saveSettingsBtn.addEventListener('click', closeSettingsModal);

el.settingsModal.addEventListener('click', (e) => {
  if (e.target === el.settingsModal) closeSettingsModal();
});

el.agentNameInput.addEventListener('input', () => {
  const val = el.agentNameInput.value.trim() || 'Cherry';
  state.agentName = val.slice(0, 24);
  localStorage.setItem(STORAGE_KEYS.AGENT_NAME, state.agentName);
  syncIdentityUI();
});

document.querySelectorAll('.vibe-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    state.agentVibe = chip.dataset.vibe || 'Calm';
    localStorage.setItem(STORAGE_KEYS.AGENT_VIBE, state.agentVibe);
    updateVibeChips(state.agentVibe);
  });
});

el.autoSpeakToggle.addEventListener('click', () => {
  state.autoSpeak = !state.autoSpeak;
  localStorage.setItem(STORAGE_KEYS.AUTO_SPEAK, String(state.autoSpeak));
  updateAutoSpeakToggleUI();
  if (!state.autoSpeak) stopSpeaking();
});

el.resetMemoryBtn.addEventListener('click', () => {
  state.memory = structuredClone(DEFAULT_MEMORY);
  saveMemory();
  renderSavedMemoryInSettings();
});

// ---------------------------------------------------------------------------
// 7. PWA INSTALL, iOS TIP & SERVICE WORKER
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
  if (localStorage.getItem(STORAGE_KEYS.IOS_TIP_DISMISSED) === '1') return;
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
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Initial Render
syncIdentityUI();
setOrbState('idle');
checkIosSafariTip();
