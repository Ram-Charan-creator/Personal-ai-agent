// Cherry — Split-Screen Personal AI & Razor-Sharp 3D Particle Orb

const STORAGE_KEYS = {
  AGENT_NAME: 'cherry_agent_name',
  AGENT_VIBE: 'cherry_agent_vibe',
  AUTO_SPEAK: 'cherry_auto_speak',
  MEMORY: 'cherry_memory',
  HISTORY: 'cherry_history',
  RESOURCES: 'cherry_resources',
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

const DEFAULT_MEMORY = { tasks: [], reminders: [] };

const state = {
  agentName: localStorage.getItem(STORAGE_KEYS.AGENT_NAME) || 'Cherry',
  agentVibe: localStorage.getItem(STORAGE_KEYS.AGENT_VIBE) || 'Calm',
  autoSpeak: localStorage.getItem(STORAGE_KEYS.AUTO_SPEAK) !== 'false',
  memory: loadJson(STORAGE_KEYS.MEMORY, DEFAULT_MEMORY),
  history: loadJson(STORAGE_KEYS.HISTORY, []),
  resources: loadJson(STORAGE_KEYS.RESOURCES, []),
  panelOpen: false,
  activeTab: 'chat', // 'chat' | 'resources' | 'preview'
  previewItem: null,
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
  openPanelBtn: document.getElementById('openPanelBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
  headerAgentName: document.getElementById('headerAgentName'),
  leftPane: document.getElementById('leftPane'),
  orbTriggerBtn: document.getElementById('orbTriggerBtn'),
  voiceOrbCanvas: document.getElementById('voiceOrbCanvas'),
  orbNamePill: document.getElementById('orbNamePill'),
  orbAgentName: document.getElementById('orbAgentName'),
  orbStateDot: document.getElementById('orbStateDot'),
  orbStateText: document.getElementById('orbStateText'),
  inputDock: document.getElementById('inputDock'),
  commandForm: document.getElementById('commandForm'),
  commandInput: document.getElementById('commandInput'),
  micBtn: document.getElementById('micBtn'),
  sendBtn: document.getElementById('sendBtn'),
  sendBtnText: document.getElementById('sendBtnText'),
  rightPanel: document.getElementById('rightPanel'),
  closePanelBtn: document.getElementById('closePanelBtn'),
  panelScrollArea: document.getElementById('panelScrollArea'),
  tabChat: document.getElementById('tabChat'),
  tabResources: document.getElementById('tabResources'),
  tabPreview: document.getElementById('tabPreview'),
  chatFeed: document.getElementById('chatFeed'),
  workingIndicator: document.getElementById('workingIndicator'),
  workingText: document.getElementById('workingText'),
  statusBanner: document.getElementById('statusBanner'),
  statusBannerText: document.getElementById('statusBannerText'),
  retryBtn: document.getElementById('retryBtn'),
  resourcesList: document.getElementById('resourcesList'),
  panelMemoryList: document.getElementById('panelMemoryList'),
  previewEmpty: document.getElementById('previewEmpty'),
  previewActive: document.getElementById('previewActive'),
  previewDomain: document.getElementById('previewDomain'),
  previewExternalLink: document.getElementById('previewExternalLink'),
  previewCloseBtn: document.getElementById('previewCloseBtn'),
  previewCardDomain: document.getElementById('previewCardDomain'),
  previewCardTitle: document.getElementById('previewCardTitle'),
  previewCardReason: document.getElementById('previewCardReason'),
  previewCardOpenBtn: document.getElementById('previewCardOpenBtn'),
  toggleIframeBtn: document.getElementById('toggleIframeBtn'),
  previewIframeWrap: document.getElementById('previewIframeWrap'),
  previewIframe: document.getElementById('previewIframe'),
  settingsModal: document.getElementById('settingsModal'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  agentNameInput: document.getElementById('agentNameInput'),
  autoSpeakToggle: document.getElementById('autoSpeakToggle'),
  autoSpeakKnob: document.getElementById('autoSpeakKnob'),
  resetAllBtn: document.getElementById('resetAllBtn'),
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return structuredClone(fallback);
    return JSON.parse(raw);
  } catch {
    return structuredClone(fallback);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEYS.MEMORY, JSON.stringify(state.memory));
  localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(state.history.slice(-12)));
  localStorage.setItem(STORAGE_KEYS.RESOURCES, JSON.stringify(state.resources.slice(-15)));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sanitizeHttpsUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('https://')) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'website';
  }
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

  let cssSize = 230;
  let rotY = 0.4;
  let rotX = 0.22;
  let audioLevel = 0;
  let audioCtx = null;
  let analyser = null;
  let micStream = null;
  let freqData = null;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    cssSize = Math.max(120, Math.round(rect.width || 230));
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
      spinSpeed = 1.9;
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

    const sizeFactor = cssSize / 230;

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

      const coreR = Math.max(0.95, (1.1 + depthNorm * 1.45) * item.p.sizeJitter * sizeFactor);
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

// ---------------------------------------------------------------------------
// 2. SPLIT-SCREEN PANEL & TABS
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
  el.workingText.textContent = `${state.agentName} is thinking...`;
  document.title = state.agentName;
}

function switchTab(tabName) {
  state.activeTab = tabName;
  el.tabChat.classList.toggle('hidden', tabName !== 'chat');
  el.tabResources.classList.toggle('hidden', tabName !== 'resources');
  el.tabPreview.classList.toggle('hidden', tabName !== 'preview');

  document.querySelectorAll('.panel-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.className = active
      ? 'panel-tab rounded-lg bg-[#18181b] px-3 py-1.5 text-xs font-semibold text-white transition'
      : 'panel-tab rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200 transition';
  });
}

function openPanel(tab = 'chat') {
  state.panelOpen = true;
  el.rightPanel.classList.remove('panel-hidden');
  el.openPanelBtn.classList.add('hidden');
  el.openPanelBtn.classList.remove('inline-flex');

  // Smoothly transition Left Pane to 42% sticky desktop pane while keeping orb visible as-is
  el.leftPane.className =
    'flex w-full flex-col items-center justify-between px-4 py-4 lg:w-[42%] lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] lg:py-6 transition-all duration-300';
  el.inputDock.className = 'mt-4 w-full max-w-md sticky bottom-2 z-20 lg:static';

  switchTab(tab);
}

function closePanel() {
  state.panelOpen = false;
  el.rightPanel.classList.add('panel-hidden');
  el.leftPane.className =
    'mx-auto flex w-full max-w-xl flex-col items-center justify-center px-4 py-5 transition-all duration-300 lg:py-8';
  el.inputDock.className = 'mt-5 w-full max-w-lg';

  if (state.history.length > 0 || state.resources.length > 0 || state.previewItem) {
    el.openPanelBtn.classList.remove('hidden');
    el.openPanelBtn.classList.add('inline-flex');
  }
}

document.querySelectorAll('.panel-tab').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab || 'chat'));
});

el.closePanelBtn.addEventListener('click', closePanel);
el.openPanelBtn.addEventListener('click', () => openPanel(state.activeTab || 'chat'));

// ---------------------------------------------------------------------------
// 3. PREVIEW TAB
// ---------------------------------------------------------------------------
function openPreview(item) {
  const safeUrl = sanitizeHttpsUrl(item?.url);
  if (!safeUrl) return;

  const domain = getDomain(safeUrl);
  state.previewItem = {
    title: item.title || item.label || domain,
    url: safeUrl,
    reason: item.note || 'Opened from Cherry workspace',
    embedHint: Boolean(item.embed_hint),
    domain,
  };

  el.previewEmpty.classList.add('hidden');
  el.previewActive.classList.remove('hidden');
  el.previewDomain.textContent = domain;
  el.previewCardDomain.textContent = domain;
  el.previewCardTitle.textContent = state.previewItem.title;
  el.previewCardReason.textContent = state.previewItem.reason;
  el.previewExternalLink.href = safeUrl;
  el.previewCardOpenBtn.href = safeUrl;

  // Reset iframe unless embed_hint is true
  el.previewIframeWrap.classList.add('hidden');
  el.previewIframe.src = 'about:blank';
  el.toggleIframeBtn.textContent = 'Load Inline Preview';

  if (state.previewItem.embedHint) {
    el.previewIframeWrap.classList.remove('hidden');
    el.previewIframe.src = safeUrl;
    el.toggleIframeBtn.textContent = 'Hide Inline Preview';
  }

  openPanel('preview');
}

el.toggleIframeBtn.addEventListener('click', () => {
  if (!state.previewItem) return;
  const isHidden = el.previewIframeWrap.classList.contains('hidden');
  if (isHidden) {
    el.previewIframe.src = state.previewItem.url;
    el.previewIframeWrap.classList.remove('hidden');
    el.toggleIframeBtn.textContent = 'Hide Inline Preview';
  } else {
    el.previewIframeWrap.classList.add('hidden');
    el.previewIframe.src = 'about:blank';
    el.toggleIframeBtn.textContent = 'Load Inline Preview';
  }
});

el.previewCloseBtn.addEventListener('click', () => {
  state.previewItem = null;
  el.previewIframe.src = 'about:blank';
  el.previewIframeWrap.classList.add('hidden');
  el.previewActive.classList.add('hidden');
  el.previewEmpty.classList.remove('hidden');
  switchTab('chat');
});

// ---------------------------------------------------------------------------
// 4. CALM AUTOMATIC VOICE PLAYBACK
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
// 5. HANDS-FREE VOICE AUTO-DETECT, AUTO-STOP & AUTO-SEND
// ---------------------------------------------------------------------------
const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let silenceTimer = null;
let hasSubmittedVoice = false;

function clearSilenceTimer() {
  if (silenceTimer) {
    clearTimeout(silenceTimer);
    silenceTimer = null;
  }
}

function stopListening() {
  clearSilenceTimer();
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

function submitVoiceTranscript(transcript) {
  if (hasSubmittedVoice) return;
  const cleaned = String(transcript || '').trim();
  if (!cleaned) return;
  hasSubmittedVoice = true;
  stopListening();
  sendMessage(cleaned);
}

function toggleListening() {
  if (state.isSending) return;
  if (state.isListening) {
    const current = el.commandInput.value.trim();
    if (current) {
      submitVoiceTranscript(current);
    } else {
      stopListening();
    }
    return;
  }

  stopSpeaking();
  hideError();

  if (!SpeechRecognitionCtor) {
    openPanel('chat');
    showError('Voice input is not supported in this browser. Type your message instead.', false);
    el.commandInput.focus();
    return;
  }

  hasSubmittedVoice = false;
  recognition = new SpeechRecognitionCtor();
  recognition.lang = navigator.language || 'en-IN';
  recognition.interimResults = true;
  recognition.continuous = true;
  recognition.maxAlternatives = 1;

  state.isListening = true;
  setOrbState('listening');
  el.micBtn.classList.add('border-rose-500/60', 'text-rose-300');
  orbEngine.startAudioAnalyser();

  let latestTranscript = '';

  recognition.onresult = (event) => {
    let combined = '';
    for (let i = 0; i < event.results.length; i++) {
      combined += event.results[i][0].transcript;
    }
    latestTranscript = combined.trim();
    el.commandInput.value = latestTranscript;

    // 1.5s silence debounce after last speech result
    clearSilenceTimer();
    if (latestTranscript) {
      silenceTimer = setTimeout(() => {
        submitVoiceTranscript(latestTranscript);
      }, 1500);
    }
  };

  recognition.onspeechend = () => {
    clearSilenceTimer();
    if (latestTranscript) {
      silenceTimer = setTimeout(() => {
        submitVoiceTranscript(latestTranscript);
      }, 650);
    }
  };

  recognition.onerror = (event) => {
    stopListening();
    if (event.error !== 'aborted' && event.error !== 'no-speech') {
      openPanel('chat');
      showError('Microphone unavailable. Please type your message instead.', false);
    }
  };

  recognition.onend = () => {
    const transcript = (latestTranscript || el.commandInput.value).trim();
    stopListening();
    if (transcript && !hasSubmittedVoice) {
      submitVoiceTranscript(transcript);
    }
  };

  try {
    recognition.start();
  } catch {
    stopListening();
    openPanel('chat');
    showError('Could not start microphone. Please type your message instead.', false);
  }
}

el.orbTriggerBtn.addEventListener('click', toggleListening);
el.micBtn.addEventListener('click', toggleListening);

// ---------------------------------------------------------------------------
// 6. CHAT, RESOURCES & UNIFIED SEND MESSAGE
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

function renderChatFeed() {
  if (state.history.length === 0) {
    el.chatFeed.innerHTML = '';
    return;
  }

  el.chatFeed.innerHTML = state.history
    .map((turn, turnIdx) => {
      if (turn.role === 'user') {
        return `
          <div class="flex justify-end">
            <div class="max-w-[85%] rounded-2xl rounded-tr-sm border border-[#27272a] bg-[#18181b] px-4 py-2.5 text-sm text-zinc-100">
              ${escapeHtml(turn.text)}
            </div>
          </div>
        `;
      }

      const cardsHtml =
        Array.isArray(turn.domain_cards) && turn.domain_cards.length > 0
          ? `<div class="mt-2.5 space-y-2.5">
              ${turn.domain_cards
                .map((c) => {
                  const label = DOMAIN_LABELS[c.domain] || c.domain;
                  const itemsHtml =
                    Array.isArray(c.items) && c.items.length > 0
                      ? `<ul class="mt-2 space-y-1 text-xs text-zinc-300">
                          ${c.items.map((it) => `<li class="flex items-start gap-2"><span class="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-sky-400"></span><span>${escapeHtml(it)}</span></li>`).join('')}
                        </ul>`
                      : '';
                  return `
                    <div class="rounded-xl border border-[#27272a] bg-[#09090b] p-3">
                      <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-semibold text-white">${escapeHtml(c.title || label)}</span>
                        <span class="text-[10px] font-medium uppercase tracking-wider text-zinc-500">${escapeHtml(label)}</span>
                      </div>
                      ${c.summary ? `<p class="mt-1 text-xs leading-relaxed text-zinc-300">${escapeHtml(c.summary)}</p>` : ''}
                      ${itemsHtml}
                    </div>
                  `;
                })
                .join('')}
            </div>`
          : '';

      const actionsHtml =
        Array.isArray(turn.actions) && turn.actions.length > 0
          ? `<div class="mt-2.5 flex flex-wrap gap-2">
              ${turn.actions
                .map(
                  (a, aIdx) => `
                <div class="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 p-1">
                  <a href="${escapeHtml(a.url)}" target="_blank" rel="noopener noreferrer" class="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 transition">
                    Open ${escapeHtml(a.label)} &#8599;
                  </a>
                  <button type="button" class="preview-action-btn rounded-lg px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 transition" data-turn="${turnIdx}" data-action="${aIdx}">
                    Preview
                  </button>
                </div>
              `
                )
                .join('')}
            </div>`
          : '';

      const resourcesHtml =
        Array.isArray(turn.resources) && turn.resources.length > 0
          ? `<div class="mt-2.5 flex flex-wrap gap-1.5">
              ${turn.resources
                .map(
                  (r, rIdx) => `
                <button type="button" class="preview-resource-btn inline-flex items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-zinc-600 hover:text-white transition" data-turn="${turnIdx}" data-resource="${rIdx}">
                  <span class="h-1.5 w-1.5 rounded-full bg-orange-400"></span>
                  <span>${escapeHtml(r.title)}</span>
                </button>
              `
                )
                .join('')}
            </div>`
          : '';

      return `
        <div class="rounded-2xl border border-[#27272a] bg-[#18181b] px-4 py-3.5">
          <p class="text-sm leading-relaxed text-zinc-100">${escapeHtml(turn.text)}</p>
          ${cardsHtml}
          ${actionsHtml}
          ${resourcesHtml}
        </div>
      `;
    })
    .join('');

  el.panelScrollArea.scrollTop = el.panelScrollArea.scrollHeight;
}

el.chatFeed.addEventListener('click', (e) => {
  const actionBtn = e.target.closest('.preview-action-btn');
  if (actionBtn) {
    const turn = state.history[Number(actionBtn.dataset.turn)];
    const action = turn?.actions?.[Number(actionBtn.dataset.action)];
    if (action) openPreview({ title: action.label, url: action.url, note: 'Website action', embed_hint: action.embed_hint });
    return;
  }

  const resBtn = e.target.closest('.preview-resource-btn');
  if (resBtn) {
    const turn = state.history[Number(resBtn.dataset.turn)];
    const resource = turn?.resources?.[Number(resBtn.dataset.resource)];
    if (resource) openPreview(resource);
  }
});

function renderResourcesTab() {
  if (state.resources.length === 0) {
    el.resourcesList.innerHTML = '<p class="text-xs text-zinc-500">No resources yet. Ask Cherry to study or look something up.</p>';
  } else {
    el.resourcesList.innerHTML = state.resources
      .slice()
      .reverse()
      .map(
        (r, idx) => `
      <div class="rounded-xl border border-[#27272a] bg-[#18181b] p-3 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold text-white truncate">${escapeHtml(r.title)}</p>
          <p class="mt-0.5 text-[11px] text-zinc-400 truncate">${escapeHtml(r.source || getDomain(r.url))}${r.note ? ` · ${escapeHtml(r.note)}` : ''}</p>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" class="res-tab-preview rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[11px] text-zinc-300 hover:text-white transition" data-idx="${state.resources.length - 1 - idx}">Preview</button>
          <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer" class="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 transition">&#8599;</a>
        </div>
      </div>
    `
      )
      .join('');
  }

  const memItems = [];
  state.memory.tasks.forEach((t, idx) => memItems.push({ type: 'task', idx, text: t.text, done: Boolean(t.done) }));
  state.memory.reminders.forEach((r) => memItems.push({ type: 'reminder', text: r.text, time: r.time }));

  if (memItems.length === 0) {
    el.panelMemoryList.innerHTML = '<p class="text-xs text-zinc-500">No saved tasks or reminders yet.</p>';
  } else {
    el.panelMemoryList.innerHTML = memItems
      .map((item) => {
        if (item.type === 'task') {
          return `
            <label class="flex items-start gap-2 rounded-xl border border-[#27272a] bg-[#18181b] px-3 py-2 text-xs cursor-pointer">
              <input type="checkbox" data-task-idx="${item.idx}" ${item.done ? 'checked' : ''} class="panel-task-cb mt-0.5 h-3.5 w-3.5 accent-sky-400" />
              <span class="${item.done ? 'line-through text-zinc-500' : 'text-zinc-200'}">${escapeHtml(item.text)}</span>
            </label>
          `;
        }
        return `
          <div class="flex items-center justify-between gap-2 rounded-xl border border-[#27272a] bg-[#18181b] px-3 py-2 text-xs">
            <span class="text-zinc-200">${escapeHtml(item.text)}</span>
            <span class="shrink-0 text-[10px] text-sky-400">${escapeHtml(item.time || 'Reminder')}</span>
          </div>
        `;
      })
      .join('');
  }
}

el.resourcesList.addEventListener('click', (e) => {
  const btn = e.target.closest('.res-tab-preview');
  if (!btn) return;
  const item = state.resources[Number(btn.dataset.idx)];
  if (item) openPreview(item);
});

el.panelMemoryList.addEventListener('change', (e) => {
  const cb = e.target;
  if (!cb.classList.contains('panel-task-cb')) return;
  const idx = Number(cb.dataset.taskIdx);
  if (state.memory.tasks[idx]) {
    state.memory.tasks[idx].done = cb.checked;
    saveState();
    renderResourcesTab();
  }
});

function mergeUpdates(data) {
  const mu = data.memory_updates || {};
  if (Array.isArray(mu.tasks) && mu.tasks.length) {
    state.memory.tasks.push(...mu.tasks);
  }
  if (Array.isArray(mu.reminders) && mu.reminders.length) {
    state.memory.reminders.push(...mu.reminders);
  }
  if (Array.isArray(data.resources) && data.resources.length) {
    for (const r of data.resources) {
      if (!state.resources.some((existing) => existing.url === r.url)) {
        state.resources.push(r);
      }
    }
  }
  saveState();
  renderResourcesTab();
}

async function sendMessage(rawText) {
  const text = String(rawText || '').trim();
  if (!text || state.isSending) return;

  state.isSending = true;
  state.lastPrompt = text;

  stopListening();
  stopSpeaking();
  hideError();

  el.commandInput.value = '';
  el.sendBtn.disabled = true;
  el.sendBtnText.textContent = '...';
  setOrbState('thinking');

  // Open split-screen right panel immediately while keeping orb visible as-is
  openPanel('chat');

  // Append user bubble immediately
  state.history.push({ role: 'user', text });
  if (state.history.length > 12) state.history = state.history.slice(-12);
  renderChatFeed();

  el.workingText.textContent = `${state.agentName} is thinking...`;
  el.workingIndicator.classList.remove('hidden');
  el.workingIndicator.classList.add('flex');
  el.panelScrollArea.scrollTop = el.panelScrollArea.scrollHeight;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25000);

  try {
    const historyPayload = state.history.slice(-7, -1).map((h) => ({ role: h.role, text: h.text }));

    const response = await fetch('/api/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        command: text,
        memory: state.memory,
        history: historyPayload,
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

    const safeActions = Array.isArray(data.actions)
      ? data.actions.filter((a) => sanitizeHttpsUrl(a?.url))
      : [];
    const safeResources = Array.isArray(data.resources)
      ? data.resources.filter((r) => sanitizeHttpsUrl(r?.url))
      : [];

    state.history.push({
      role: 'assistant',
      text: data.reply || data.spoken_reply || 'Done.',
      domain_cards: Array.isArray(data.domain_cards) ? data.domain_cards : [],
      resources: safeResources,
      actions: safeActions,
    });
    if (state.history.length > 12) state.history = state.history.slice(-12);

    mergeUpdates({ ...data, resources: safeResources });
    renderChatFeed();

    // Handle website actions: route to Preview tab + attempt auto_open once if flagged
    if (safeActions.length > 0) {
      const firstAction = safeActions[0];
      if (firstAction.auto_open) {
        window.open(firstAction.url, '_blank', 'noopener,noreferrer');
      }
      openPreview({
        title: firstAction.label,
        url: firstAction.url,
        note: 'Opened from Cherry command',
        embed_hint: firstAction.embed_hint,
      });
    }

    speakText(data.spoken_reply || data.reply);
  } catch (err) {
    el.workingIndicator.classList.add('hidden');
    el.workingIndicator.classList.remove('flex');
    setOrbState('idle');

    const msg =
      err?.name === 'AbortError'
        ? 'Request timed out. Tap Retry to try again.'
        : err?.message || 'Something went wrong. Tap Retry.';
    showError(msg, true);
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
// 7. MINIMAL SETTINGS MODAL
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

function openSettingsModal() {
  el.agentNameInput.value = state.agentName;
  updateVibeChips(state.agentVibe);
  updateAutoSpeakToggleUI();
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

el.resetAllBtn.addEventListener('click', () => {
  stopListening();
  stopSpeaking();
  hideError();
  state.memory = structuredClone(DEFAULT_MEMORY);
  state.history = [];
  state.resources = [];
  state.previewItem = null;
  saveState();
  renderChatFeed();
  renderResourcesTab();
  closePanel();
  el.openPanelBtn.classList.add('hidden');
  closeSettingsModal();
});

// ---------------------------------------------------------------------------
// 8. PWA INSTALL, iOS TIP & SERVICE WORKER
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
renderChatFeed();
renderResourcesTab();
if (state.history.length > 0) {
  openPanel('chat');
}
