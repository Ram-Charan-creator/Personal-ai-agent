import {
  GoogleAuthExpiredError,
  buildWhatsAppUrl,
  connectGoogle,
  createGestureController,
  disconnectGoogle,
  isGoogleConnected,
  normalizePhoneDigits,
  searchContacts,
  searchGmail,
  sendGmail,
} from './connectors.js';

const STORAGE_KEYS = {
  AGENT_NAME: 'cherry_agent_name',
  AGENT_VIBE: 'cherry_agent_vibe',
  AUTO_SPEAK: 'cherry_auto_speak',
  GOOGLE_CLIENT_ID: 'cherry_google_client_id',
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
  googleClientId: localStorage.getItem(STORAGE_KEYS.GOOGLE_CLIENT_ID) || '',
  memory: loadJson(STORAGE_KEYS.MEMORY, DEFAULT_MEMORY),
  history: loadJson(STORAGE_KEYS.HISTORY, []),
  resources: loadJson(STORAGE_KEYS.RESOURCES, []),
  pendingActions: [], // { id, kind, label, url?, to?, subject?, body?, status: 'pending'|'done'|'cancelled' }
  previewItem: null,
  activeChatTab: 'chat', // 'chat' | 'resources'
  mobilePreviewView: 'preview', // 'chat' | 'preview'
  orbState: 'idle',
  isSending: false,
  isListening: false,
  isSpeaking: false,
  voiceLoopActive: false,
  gesturesEnabled: false,
  lastPrompt: '',
  deferredInstallPrompt: null,
};

const el = {
  iosTipBanner: document.getElementById('iosTipBanner'),
  dismissIosTipBtn: document.getElementById('dismissIosTipBtn'),
  installAppBtn: document.getElementById('installAppBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
  headerAgentName: document.getElementById('headerAgentName'),
  gestureStatusPill: document.getElementById('gestureStatusPill'),
  gestureStatusText: document.getElementById('gestureStatusText'),
  mobilePreviewBar: document.getElementById('mobilePreviewBar'),
  mobileClosePreviewBtn: document.getElementById('mobileClosePreviewBtn'),
  workspaceShell: document.getElementById('workspaceShell'),
  leftPane: document.getElementById('leftPane'),
  orbContainer: document.getElementById('orbContainer'),
  orbTriggerBtn: document.getElementById('orbTriggerBtn'),
  voiceOrbCanvas: document.getElementById('voiceOrbCanvas'),
  orbNamePill: document.getElementById('orbNamePill'),
  orbAgentName: document.getElementById('orbAgentName'),
  orbStateDot: document.getElementById('orbStateDot'),
  orbStateText: document.getElementById('orbStateText'),
  previewModeChatMount: document.getElementById('previewModeChatMount'),
  commandForm: document.getElementById('commandForm'),
  miniOrbIndicator: document.getElementById('miniOrbIndicator'),
  miniOrbDot: document.getElementById('miniOrbDot'),
  commandInput: document.getElementById('commandInput'),
  micBtn: document.getElementById('micBtn'),
  sendBtn: document.getElementById('sendBtn'),
  chatColumn: document.getElementById('chatColumn'),
  chatScrollArea: document.getElementById('chatScrollArea'),
  tabChat: document.getElementById('tabChat'),
  tabResources: document.getElementById('tabResources'),
  chatFeed: document.getElementById('chatFeed'),
  workingIndicator: document.getElementById('workingIndicator'),
  workingText: document.getElementById('workingText'),
  statusBanner: document.getElementById('statusBanner'),
  statusBannerText: document.getElementById('statusBannerText'),
  retryBtn: document.getElementById('retryBtn'),
  resourcesList: document.getElementById('resourcesList'),
  panelMemoryList: document.getElementById('panelMemoryList'),
  previewColumn: document.getElementById('previewColumn'),
  previewDomain: document.getElementById('previewDomain'),
  previewExternalLink: document.getElementById('previewExternalLink'),
  closePreviewBtn: document.getElementById('closePreviewBtn'),
  previewCardDomain: document.getElementById('previewCardDomain'),
  previewCardTitle: document.getElementById('previewCardTitle'),
  previewCardReason: document.getElementById('previewCardReason'),
  previewCardImg: document.getElementById('previewCardImg'),
  previewCardOpenBtn: document.getElementById('previewCardOpenBtn'),
  toggleIframeBtn: document.getElementById('toggleIframeBtn'),
  previewIframeWrap: document.getElementById('previewIframeWrap'),
  previewIframe: document.getElementById('previewIframe'),
  gesturePreviewWrap: document.getElementById('gesturePreviewWrap'),
  gestureVideo: document.getElementById('gestureVideo'),
  gestureFeedback: document.getElementById('gestureFeedback'),
  settingsModal: document.getElementById('settingsModal'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  agentNameInput: document.getElementById('agentNameInput'),
  autoSpeakToggle: document.getElementById('autoSpeakToggle'),
  autoSpeakKnob: document.getElementById('autoSpeakKnob'),
  gesturesToggle: document.getElementById('gesturesToggle'),
  gesturesKnob: document.getElementById('gesturesKnob'),
  googleClientIdInput: document.getElementById('googleClientIdInput'),
  googleConnectBtn: document.getElementById('googleConnectBtn'),
  googleConnStatus: document.getElementById('googleConnStatus'),
  googleConnError: document.getElementById('googleConnError'),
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

  let cssSize = 225;
  let rotY = 0.4;
  let rotX = 0.22;
  let audioLevel = 0;
  let audioCtx = null;
  let analyser = null;
  let micStream = null;
  let freqData = null;
  let paused = false;
  let rafId = null;
  let lastTime = performance.now();

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    cssSize = Math.max(120, Math.round(rect.width));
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

  function frame(now) {
    if (paused) {
      rafId = null;
      return;
    }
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

    const sizeFactor = cssSize / 225;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const item = projected[i];
      const depthNorm = Math.max(0, Math.min(1, (item.z + 1) * 0.5));

      let alpha = 0.24 + Math.pow(depthNorm, 1.35) * 0.76;
      if (state.orbState === 'listening') alpha = Math.min(1, alpha * 1.15);
      if (!Number.isFinite(alpha)) alpha = 0.5;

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
    rafId = requestAnimationFrame(frame);
  }

  function pause() {
    paused = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function resume() {
    if (!paused) {
      resizeCanvas();
      return;
    }
    paused = false;
    lastTime = performance.now();
    requestAnimationFrame(() => {
      resizeCanvas();
      if (rafId === null && !paused) {
        rafId = requestAnimationFrame(frame);
      }
    });
  }

  rafId = requestAnimationFrame(frame);

  return {
    startAudioAnalyser,
    stopAudioAnalyser,
    pause,
    resume,
    resizeCanvas,
  };
})();

// ---------------------------------------------------------------------------
// 2. EXACT 3-STATE LAYOUT CONTROLLER (idle | chat-with-orb | chat-and-preview)
// ---------------------------------------------------------------------------
function updateLayout() {
  const hasChat = state.history.length > 0 || state.isSending;
  const isPreviewOpen = Boolean(state.previewItem);

  let layout = 'idle';
  if (isPreviewOpen) {
    layout = 'chat-and-preview';
  } else if (hasChat) {
    layout = 'chat-with-orb';
  }

  el.workspaceShell.dataset.layout = layout;

  if (layout === 'chat-and-preview') {
    orbEngine.resume();
    el.miniOrbIndicator.classList.add('hidden');
    el.miniOrbIndicator.classList.remove('inline-flex');
    el.mobilePreviewBar.classList.remove('hidden');
    el.mobilePreviewBar.classList.add('flex');

    // Mount chat feed inside Left Pane so Chat + Input stay together on Left
    if (el.tabChat.parentElement !== el.previewModeChatMount) {
      el.previewModeChatMount.appendChild(el.tabChat);
    }
    el.tabChat.classList.remove('hidden');
    el.previewModeChatMount.classList.remove('hidden');

    // Mobile (< lg) switcher between Chat and Preview
    const isDesktop = window.innerWidth >= 1024;
    if (!isDesktop) {
      el.leftPane.classList.toggle('hidden', state.mobilePreviewView !== 'chat');
      el.previewColumn.classList.toggle('hidden', state.mobilePreviewView !== 'preview');
    } else {
      el.leftPane.classList.remove('hidden');
      el.previewColumn.classList.remove('hidden');
    }

    document.querySelectorAll('.mobile-view-btn').forEach((btn) => {
      const active = btn.dataset.view === state.mobilePreviewView;
      btn.className = active
        ? 'mobile-view-btn rounded-lg bg-[#18181b] px-3 py-1 text-xs font-semibold text-white'
        : 'mobile-view-btn rounded-lg px-3 py-1 text-xs font-medium text-zinc-400';
    });
  } else {
    el.miniOrbIndicator.classList.add('hidden');
    el.miniOrbIndicator.classList.remove('inline-flex');
    el.mobilePreviewBar.classList.add('hidden');
    el.mobilePreviewBar.classList.remove('flex');
    el.leftPane.classList.remove('hidden');
    el.previewColumn.classList.remove('hidden');

    // Restore tabChat back inside chatScrollArea
    if (el.tabChat.parentElement !== el.chatScrollArea) {
      el.chatScrollArea.insertBefore(el.tabChat, el.tabResources);
    }
    el.previewModeChatMount.classList.add('hidden');
    switchChatTab(state.activeChatTab);

    orbEngine.resume();
  }
}

function switchChatTab(tabName) {
  state.activeChatTab = tabName;
  el.tabChat.classList.toggle('hidden', tabName !== 'chat');
  el.tabResources.classList.toggle('hidden', tabName !== 'resources');

  document.querySelectorAll('.chat-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.className = active
      ? 'chat-tab rounded-lg bg-[#18181b] px-3 py-1.5 text-xs font-semibold text-white transition'
      : 'chat-tab rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200 transition';
  });
}

document.querySelectorAll('.chat-tab').forEach((btn) => {
  btn.addEventListener('click', () => switchChatTab(btn.dataset.tab || 'chat'));
});

document.querySelectorAll('.mobile-view-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.mobilePreviewView = btn.dataset.view || 'preview';
    updateLayout();
  });
});

window.addEventListener('resize', () => {
  if (state.previewItem) updateLayout();
});

// ---------------------------------------------------------------------------
// 3. PREVIEW PANEL
// ---------------------------------------------------------------------------
function openPreview(item) {
  const safeUrl = sanitizeSafeUrl(item?.url, false);
  if (!safeUrl) return;

  const domain = getDomain(safeUrl);
  state.previewItem = {
    title: item.title || item.label || domain,
    url: safeUrl,
    reason: item.note || 'Opened from Cherry',
    domain,
  };
  state.mobilePreviewView = 'preview';

  el.previewDomain.textContent = domain;
  el.previewCardDomain.textContent = domain;
  el.previewCardTitle.textContent = state.previewItem.title;
  el.previewCardReason.textContent = state.previewItem.reason;
  el.previewCardImg.classList.add('hidden');
  el.previewCardImg.src = '';
  el.previewExternalLink.href = safeUrl;
  el.previewCardOpenBtn.href = safeUrl;

  // Fetch Wikipedia thumbnail/summary image when previewing a Wikipedia link
  if (domain.endsWith('wikipedia.org') && safeUrl.includes('/wiki/')) {
    const slug = safeUrl.split('/wiki/')[1]?.split('#')[0];
    if (slug) {
      fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((wiki) => {
          if (state.previewItem?.url !== safeUrl || !wiki) return;
          if (wiki.thumbnail?.source) {
            el.previewCardImg.src = wiki.thumbnail.source;
            el.previewCardImg.alt = wiki.title || state.previewItem.title;
            el.previewCardImg.classList.remove('hidden');
          }
          if (wiki.extract) {
            el.previewCardReason.textContent = wiki.extract.slice(0, 220) + (wiki.extract.length > 220 ? '...' : '');
          }
        })
        .catch(() => {});
    }
  }

  el.previewIframeWrap.classList.add('hidden');
  el.previewIframe.src = 'about:blank';
  el.toggleIframeBtn.textContent = 'Load Inline Preview';

  updateLayout();
}

function closePreview() {
  state.previewItem = null;
  el.previewIframe.src = 'about:blank';
  el.previewIframeWrap.classList.add('hidden');
  updateLayout();
}

el.closePreviewBtn.addEventListener('click', closePreview);
el.mobileClosePreviewBtn.addEventListener('click', closePreview);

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

// ---------------------------------------------------------------------------
// 4. ORB STATE & IDENTITY UI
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
  el.miniOrbDot.className = `h-2.5 w-2.5 rounded-full ${cfg.dot}`;
}

function syncIdentityUI() {
  el.headerAgentName.textContent = state.agentName;
  el.orbAgentName.textContent = state.agentName;
  el.commandInput.placeholder = `Ask ${state.agentName} anything...`;
  el.workingText.textContent = `${state.agentName} is thinking...`;
  document.title = state.agentName;
}

// ---------------------------------------------------------------------------
// 5. CALM AUTOMATIC VOICE PLAYBACK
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
    return (
      voices.find((v) => /te[-_]?IN/i.test(v.lang) && /natural|neural|google/i.test(v.name)) ||
      voices.find((v) => /te[-_]?IN/i.test(v.lang)) ||
      voices.find((v) => /^te/i.test(v.lang)) ||
      null
    );
  }

  return (
    voices.find((v) => /en[-_]?IN/i.test(v.lang) && /natural|neural|google|rishi|veena/i.test(v.name)) ||
    voices.find((v) => /en[-_]?US/i.test(v.lang) && /natural|neural|google|aria|jenny|samantha|ava/i.test(v.name)) ||
    voices.find((v) => /en[-_]?IN/i.test(v.lang)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    null
  );
}

let speechWatchdog = null;

function clearSpeechWatchdog() {
  if (speechWatchdog) {
    clearTimeout(speechWatchdog);
    speechWatchdog = null;
  }
}

function resumeVoiceLoopIfActive() {
  if (state.voiceLoopActive && !state.isListening && !state.isSending && !state.isSpeaking) {
    setTimeout(() => {
      if (state.voiceLoopActive && !state.isListening && !state.isSending && !state.isSpeaking) {
        startVoiceRecognition();
      }
    }, 300);
  }
}

function stopSpeaking() {
  clearSpeechWatchdog();
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  state.isSpeaking = false;
  if (state.orbState === 'speaking') {
    setOrbState('idle');
  }
}

function speakText(rawText) {
  clearSpeechWatchdog();

  if (!state.autoSpeak || !('speechSynthesis' in window)) {
    setOrbState('idle');
    resumeVoiceLoopIfActive();
    return;
  }

  const text = cleanForSpeech(rawText);
  if (!text) {
    setOrbState('idle');
    resumeVoiceLoopIfActive();
    return;
  }

  stopSpeaking();

  const hasTeluguScript = /[\u0C00-\u0C7F]/.test(text);
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = hasTeluguScript ? 'te-IN' : 'en-IN';
  const voice = pickBestVoice(hasTeluguScript);
  if (voice) utterance.voice = voice;
  utterance.rate = 0.94;
  utterance.pitch = 1.02;

  let started = false;

  const finishSpeech = () => {
    clearSpeechWatchdog();
    state.isSpeaking = false;
    if (state.orbState === 'speaking') setOrbState('idle');
    resumeVoiceLoopIfActive();
  };

  utterance.onstart = () => {
    started = true;
    state.isSpeaking = true;
    setOrbState('speaking');
  };
  utterance.onend = finishSpeech;
  utterance.onerror = finishSpeech;

  window.speechSynthesis.speak(utterance);

  // Watchdog: if browser blocks autoplay TTS or never fires onend, resume voice loop cleanly
  const maxMs = Math.min(18000, Math.max(3500, text.length * 100));
  speechWatchdog = setTimeout(() => {
    if (!started || (!window.speechSynthesis.speaking && !window.speechSynthesis.pending)) {
      finishSpeech();
    }
  }, 900);

  // Hard cap watchdog in case onend hangs
  setTimeout(() => {
    if (state.isSpeaking) {
      stopSpeaking();
      resumeVoiceLoopIfActive();
    }
  }, maxMs);
}

if ('speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    window.speechSynthesis.getVoices();
  };
}

// ---------------------------------------------------------------------------
// 6. HANDS-FREE VOICE AUTO-DETECT, AUTO-STOP & AUTO-SEND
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

function isStopVoiceCommand(text) {
  const norm = String(text || '')
    .toLowerCase()
    .replace(/[.,!?]/g, '')
    .trim();
  return /^(stop|stop listening|cherry stop|stop cherry|pause|quit|ఆపు|ఆపేయ్|ఆపండి)$/.test(norm);
}

function submitVoiceTranscript(transcript) {
  if (hasSubmittedVoice) return;
  const cleaned = String(transcript || '').trim();
  if (!cleaned) return;
  hasSubmittedVoice = true;
  if (isStopVoiceCommand(cleaned)) {
    state.voiceLoopActive = false;
    el.commandInput.value = '';
    stopListening();
    stopSpeaking();
    return;
  }
  stopListening();
  sendMessage(cleaned);
}

function startVoiceRecognition() {
  if (!SpeechRecognitionCtor || state.isSending || state.isSpeaking) return;
  if (state.isListening) return;

  hasSubmittedVoice = false;
  recognition = new SpeechRecognitionCtor();
  recognition.lang = navigator.language || 'en-IN';
  recognition.interimResults = true;
  recognition.continuous = true;
  recognition.maxAlternatives = 1;

  state.isListening = true;
  setOrbState('listening');
  el.micBtn.classList.add('border-rose-500/60', 'text-rose-300');

  let latestTranscript = '';

  recognition.onresult = (event) => {
    let combined = '';
    for (let i = 0; i < event.results.length; i++) {
      combined += event.results[i][0].transcript;
    }
    latestTranscript = combined.trim();
    el.commandInput.value = latestTranscript;

    clearSilenceTimer();
    if (latestTranscript) {
      silenceTimer = setTimeout(() => {
        submitVoiceTranscript(latestTranscript);
      }, 1800);
    }
  };

  recognition.onspeechend = () => {
    clearSilenceTimer();
    if (latestTranscript) {
      silenceTimer = setTimeout(() => {
        submitVoiceTranscript(latestTranscript);
      }, 900);
    }
  };

  recognition.onerror = (event) => {
    if (event.error === 'no-speech' && state.voiceLoopActive && !hasSubmittedVoice) {
      return;
    }
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      state.voiceLoopActive = false;
      stopListening();
      showError('Microphone permission denied. Please allow mic access or type.', false);
      return;
    }
    stopListening();
    if (state.voiceLoopActive && !state.isSending && !state.isSpeaking) {
      setTimeout(() => resumeVoiceLoopIfActive(), 350);
    }
  };

  recognition.onend = () => {
    const transcript = (latestTranscript || el.commandInput.value).trim();
    const shouldKeepLoop = state.voiceLoopActive && !hasSubmittedVoice && !transcript;
    stopListening();
    if (transcript && !hasSubmittedVoice) {
      submitVoiceTranscript(transcript);
    } else if (shouldKeepLoop) {
      setTimeout(() => {
        if (state.voiceLoopActive && !state.isListening && !state.isSending && !state.isSpeaking) {
          startVoiceRecognition();
        }
      }, 250);
    }
  };

  try {
    recognition.start();
  } catch {
    state.voiceLoopActive = false;
    stopListening();
    showError('Could not start microphone. Please type your message instead.', false);
  }
}

function toggleListening() {
  if (state.isSending) return;
  if (state.isListening || state.voiceLoopActive) {
    state.voiceLoopActive = false;
    const current = el.commandInput.value.trim();
    if (current && state.isListening) {
      submitVoiceTranscript(current);
    } else {
      stopListening();
    }
    return;
  }

  stopSpeaking();
  hideError();

  if (!SpeechRecognitionCtor) {
    showError('Voice input is not supported in this browser. Type your message instead.', false);
    el.commandInput.focus();
    return;
  }

  state.voiceLoopActive = true;
  startVoiceRecognition();
}

el.orbTriggerBtn.addEventListener('click', toggleListening);
el.micBtn.addEventListener('click', toggleListening);

// ---------------------------------------------------------------------------
// 7. ACTION EXECUTOR (OPEN URL, CONTACTS, GMAIL, WHATSAPP, CALL/SMS)
// ---------------------------------------------------------------------------
function createPendingId() {
  return `pa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

async function resolveActionsForTurn(actions, turnObj) {
  if (!Array.isArray(actions) || actions.length === 0) return;

  for (const act of actions) {
    if (act.type === 'open_url') {
      const safeUrl = sanitizeSafeUrl(act.url, true);
      if (!safeUrl) continue;

      if (safeUrl.startsWith('https://')) {
        openPreview({ title: act.label, url: safeUrl, note: 'Opened inside Cherry' });
        if (window.innerWidth < 1024) {
          state.mobilePreviewView = 'preview';
        }
      }

      turnObj.launch_links.push({ label: act.label || 'Website', url: safeUrl });
      continue;
    }

    if (act.type === 'gmail_search') {
      if (!isGoogleConnected()) {
        turnObj.auth_prompt = 'Connect Google to search and read your Gmail.';
        continue;
      }
      try {
        const emails = await searchGmail(act.query || '');
        turnObj.emails.push(...emails);
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          turnObj.auth_prompt = err.message;
        } else {
          turnObj.action_notes.push(err.message);
        }
      }
      continue;
    }

    if (act.type === 'contact_lookup') {
      if (!isGoogleConnected()) {
        turnObj.auth_prompt = 'Connect Google to look up contacts.';
        continue;
      }
      try {
        const contacts = await searchContacts(act.name);
        turnObj.contacts.push(...contacts);
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          turnObj.auth_prompt = err.message;
        } else {
          turnObj.action_notes.push(err.message);
        }
      }
      continue;
    }

    if (act.type === 'whatsapp_draft') {
      const message = act.message || '';
      if (!act.recipient_name && !act.phone_hint) {
        const url = `https://wa.me/${message ? `?text=${encodeURIComponent(message)}` : ''}`;
        const pending = {
          id: createPendingId(),
          kind: 'whatsapp',
          label: 'WhatsApp',
          to: '',
          body: message || 'Open WhatsApp chat',
          url,
          status: 'pending',
        };
        state.pendingActions.push(pending);
        turnObj.pending_ids.push(pending.id);
        continue;
      }
      if (act.phone_hint && normalizePhoneDigits(act.phone_hint)) {
        const url = buildWhatsAppUrl(act.phone_hint, message);
        if (url) {
          const pending = {
            id: createPendingId(),
            kind: 'whatsapp',
            label: `WhatsApp ${act.recipient_name || act.phone_hint}`,
            to: act.phone_hint,
            body: message,
            url,
            status: 'pending',
          };
          state.pendingActions.push(pending);
          turnObj.pending_ids.push(pending.id);
        }
      } else if (isGoogleConnected() && act.recipient_name) {
        try {
          const matches = await searchContacts(act.recipient_name);
          const withPhones = matches.filter((c) => c.phones.length > 0);
          if (withPhones.length === 1) {
            const phone = withPhones[0].phones[0];
            const url = buildWhatsAppUrl(phone, message);
            const pending = {
              id: createPendingId(),
              kind: 'whatsapp',
              label: `WhatsApp ${withPhones[0].name}`,
              to: phone,
              body: message,
              url,
              status: 'pending',
            };
            state.pendingActions.push(pending);
            turnObj.pending_ids.push(pending.id);
          } else if (withPhones.length > 1) {
            turnObj.contact_choices.push({
              kind: 'whatsapp',
              message,
              contacts: withPhones,
            });
          } else {
            turnObj.action_notes.push(`No phone number found for "${act.recipient_name}" in Google Contacts.`);
          }
        } catch (err) {
          if (err instanceof GoogleAuthExpiredError) turnObj.auth_prompt = err.message;
          else turnObj.action_notes.push(err.message);
        }
      } else if (!isGoogleConnected()) {
        turnObj.auth_prompt = 'Connect Google to resolve contact phone numbers for WhatsApp.';
      }
      continue;
    }

    if (act.type === 'gmail_draft') {
      let toEmail = (act.to_email || '').trim();
      if (!toEmail && isGoogleConnected() && act.recipient_name) {
        try {
          const matches = await searchContacts(act.recipient_name);
          const withEmails = matches.filter((c) => c.emails.length > 0);
          if (withEmails.length === 1) {
            toEmail = withEmails[0].emails[0];
          } else if (withEmails.length > 1) {
            turnObj.contact_choices.push({
              kind: 'gmail',
              subject: act.subject || '',
              body: act.body || '',
              contacts: withEmails,
            });
            continue;
          }
        } catch (err) {
          if (err instanceof GoogleAuthExpiredError) {
            turnObj.auth_prompt = err.message;
            continue;
          }
        }
      }

      if (!toEmail && !isGoogleConnected()) {
        turnObj.auth_prompt = 'Connect Google to look up recipient emails and send via Gmail.';
        continue;
      }

      const pending = {
        id: createPendingId(),
        kind: 'gmail',
        label: `Email ${act.recipient_name || toEmail}`,
        to: toEmail,
        subject: act.subject || '(No Subject)',
        body: act.body || '',
        status: 'pending',
      };
      state.pendingActions.push(pending);
      turnObj.pending_ids.push(pending.id);
      continue;
    }

    if (act.type === 'call_or_sms') {
      if (!isGoogleConnected()) {
        turnObj.auth_prompt = 'Connect Google Contacts to look up phone numbers.';
        continue;
      }
      try {
        const matches = await searchContacts(act.recipient_name);
        const withPhones = matches.filter((c) => c.phones.length > 0);
        if (withPhones.length === 1) {
          const digits = normalizePhoneDigits(withPhones[0].phones[0]);
          const url =
            act.mode === 'sms'
              ? `sms:${digits}${act.message ? `?body=${encodeURIComponent(act.message)}` : ''}`
              : `tel:${digits}`;
          const pending = {
            id: createPendingId(),
            kind: act.mode,
            label: `${act.mode === 'sms' ? 'SMS' : 'Call'} ${withPhones[0].name}`,
            to: withPhones[0].phones[0],
            body: act.message || '',
            url,
            status: 'pending',
          };
          state.pendingActions.push(pending);
          turnObj.pending_ids.push(pending.id);
        } else if (withPhones.length > 1) {
          turnObj.contact_choices.push({
            kind: act.mode,
            message: act.message || '',
            contacts: withPhones,
          });
        } else {
          turnObj.action_notes.push(`No phone number found for "${act.recipient_name}".`);
        }
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) turnObj.auth_prompt = err.message;
        else turnObj.action_notes.push(err.message);
      }
    }
  }
}

async function executePendingAction(actionId) {
  const item = state.pendingActions.find((p) => p.id === actionId);
  if (!item || item.status !== 'pending') return;

  if (item.kind === 'gmail') {
    if (!item.to) {
      showError('Missing recipient email address.', false);
      return;
    }
    try {
      item.status = 'sending';
      renderChatFeed();
      await sendGmail({ to: item.to, subject: item.subject, body: item.body });
      item.status = 'done';
      renderChatFeed();
    } catch (err) {
      item.status = 'pending';
      renderChatFeed();
      showError(err.message || 'Failed to send email.', false);
    }
    return;
  }

  if (item.url) {
    window.open(item.url, '_blank', 'noopener,noreferrer');
    item.status = 'done';
    renderChatFeed();
  }
}

function cancelPendingAction(actionId) {
  const item = state.pendingActions.find((p) => p.id === actionId);
  if (!item) return;
  item.status = 'cancelled';
  renderChatFeed();
}

function confirmLatestPendingAction() {
  const pending = [...state.pendingActions].reverse().find((p) => p.status === 'pending');
  if (pending) {
    executePendingAction(pending.id);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 8. CHAT & RESOURCES RENDERING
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

      const launchLinksHtml =
        Array.isArray(turn.launch_links) && turn.launch_links.length > 0
          ? `<div class="mt-2.5 flex flex-wrap gap-2">
              ${turn.launch_links
                .map(
                  (lnk, lIdx) => `
                <div class="inline-flex items-center gap-1 rounded-xl border border-[#27272a] bg-[#09090b] p-1">
                  <a href="${escapeHtml(lnk.url)}" target="_blank" rel="noopener noreferrer" class="rounded-lg bg-white px-3 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 transition">
                    Open ${escapeHtml(lnk.label)} &#8599;
                  </a>
                  ${
                    lnk.url.startsWith('https://')
                      ? `<button type="button" class="preview-launch-btn rounded-lg px-2 py-1 text-[11px] text-zinc-300 hover:text-white transition" data-turn="${turnIdx}" data-link="${lIdx}">Preview</button>`
                      : ''
                  }
                </div>`
                )
                .join('')}
            </div>`
          : '';

      const emailsHtml =
        Array.isArray(turn.emails) && turn.emails.length > 0
          ? `<div class="mt-2.5 space-y-2">
              ${turn.emails
                .map(
                  (em) => `
                <div class="rounded-xl border border-[#27272a] bg-[#09090b] p-3 text-xs">
                  <p class="font-semibold text-white">${escapeHtml(em.subject)}</p>
                  <p class="mt-0.5 text-[11px] text-sky-400">${escapeHtml(em.from)}</p>
                  <p class="mt-1 text-zinc-400">${escapeHtml(em.snippet)}</p>
                </div>`
                )
                .join('')}
            </div>`
          : '';

      const contactsHtml =
        Array.isArray(turn.contacts) && turn.contacts.length > 0
          ? `<div class="mt-2.5 space-y-2">
              ${turn.contacts
                .map(
                  (c) => `
                <div class="rounded-xl border border-[#27272a] bg-[#09090b] p-3 text-xs">
                  <p class="font-semibold text-white">${escapeHtml(c.name)}</p>
                  ${c.phones.length ? `<p class="mt-0.5 text-zinc-300">Phone: ${escapeHtml(c.phones.join(', '))}</p>` : ''}
                  ${c.emails.length ? `<p class="mt-0.5 text-zinc-300">Email: ${escapeHtml(c.emails.join(', '))}</p>` : ''}
                </div>`
                )
                .join('')}
            </div>`
          : '';

      const choicesHtml =
        Array.isArray(turn.contact_choices) && turn.contact_choices.length > 0
          ? `<div class="mt-2.5 space-y-2">
              ${turn.contact_choices
                .map(
                  (grp, gIdx) => `
                <div class="rounded-xl border border-[#27272a] bg-[#09090b] p-3 text-xs">
                  <p class="text-zinc-400 mb-2">Multiple contacts matched — pick one:</p>
                  <div class="flex flex-wrap gap-1.5">
                    ${grp.contacts
                      .map(
                        (c, cIdx) => `
                      <button type="button" class="pick-contact-btn rounded-lg border border-[#27272a] bg-[#18181b] px-2.5 py-1 text-[11px] text-zinc-200 hover:border-sky-500 transition" data-turn="${turnIdx}" data-group="${gIdx}" data-contact="${cIdx}">
                        ${escapeHtml(c.name)} (${escapeHtml(grp.kind === 'gmail' ? c.emails[0] : c.phones[0])})
                      </button>`
                      )
                      .join('')}
                  </div>
                </div>`
                )
                .join('')}
            </div>`
          : '';

      const pendingHtml =
        Array.isArray(turn.pending_ids) && turn.pending_ids.length > 0
          ? `<div class="mt-2.5 space-y-2">
              ${turn.pending_ids
                .map((pid) => {
                  const p = state.pendingActions.find((x) => x.id === pid);
                  if (!p) return '';
                  const badge =
                    p.status === 'done'
                      ? '<span class="text-[10px] font-medium text-emerald-400">Completed</span>'
                      : p.status === 'cancelled'
                        ? '<span class="text-[10px] font-medium text-zinc-500">Cancelled</span>'
                        : p.status === 'sending'
                          ? '<span class="text-[10px] font-medium text-sky-400">Sending...</span>'
                          : '<span class="text-[10px] font-medium text-amber-300">Needs Approval</span>';

                  const actionLabel =
                    p.kind === 'gmail'
                      ? 'Send Email'
                      : p.kind === 'whatsapp'
                        ? 'Open WhatsApp ↗'
                        : p.kind === 'sms'
                          ? 'Send SMS ↗'
                          : 'Call ↗';

                  return `
                    <div class="rounded-xl border border-amber-500/30 bg-[#09090b] p-3 text-xs space-y-1.5">
                      <div class="flex items-center justify-between gap-2">
                        <span class="font-semibold text-white">${escapeHtml(p.label)}</span>
                        ${badge}
                      </div>
                      ${p.to ? `<p class="text-[11px] text-zinc-400">To: ${escapeHtml(p.to)}</p>` : ''}
                      ${p.subject ? `<p class="text-[11px] text-zinc-300">Subject: ${escapeHtml(p.subject)}</p>` : ''}
                      ${p.body ? `<p class="text-zinc-300 whitespace-pre-wrap">${escapeHtml(p.body)}</p>` : ''}
                      ${
                        p.status === 'pending'
                          ? `<div class="pt-1 flex items-center gap-2">
                              <button type="button" class="confirm-pending-btn rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 transition" data-pending-id="${escapeHtml(p.id)}">${actionLabel}</button>
                              <button type="button" class="cancel-pending-btn rounded-lg border border-[#27272a] bg-[#18181b] px-3 py-1.5 text-[11px] text-zinc-300 hover:text-white transition" data-pending-id="${escapeHtml(p.id)}">Cancel</button>
                            </div>`
                          : ''
                      }
                    </div>
                  `;
                })
                .join('')}
            </div>`
          : '';

      const authPromptHtml = turn.auth_prompt
        ? `<div class="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
            <span>${escapeHtml(turn.auth_prompt)}</span>
            <button type="button" class="inline-google-connect shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200 transition">Connect Google</button>
          </div>`
        : '';

      const notesHtml =
        Array.isArray(turn.action_notes) && turn.action_notes.length > 0
          ? `<p class="mt-2 text-[11px] text-zinc-400">${turn.action_notes.map(escapeHtml).join(' · ')}</p>`
          : '';

      const resourcesHtml =
        Array.isArray(turn.resources) && turn.resources.length > 0
          ? `<div class="mt-3 border-t border-[#27272a]/70 pt-2.5">
              <span class="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">Sources &amp; Resources</span>
              <div class="flex flex-wrap gap-1.5">
              ${turn.resources
                .map(
                  (r, rIdx) => `
                <button type="button" class="preview-resource-btn inline-flex items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-zinc-600 hover:text-white transition" data-turn="${turnIdx}" data-resource="${rIdx}">
                  <span class="h-1.5 w-1.5 rounded-full bg-orange-400"></span>
                  <span>${escapeHtml(r.title)}${r.source ? ` · ${escapeHtml(r.source)}` : ''}</span>
                </button>`
                )
                .join('')}
              </div>
            </div>`
          : '';

      return `
        <div class="rounded-2xl border border-[#27272a] bg-[#18181b] px-4 py-3.5">
          <p class="text-sm leading-relaxed text-zinc-100">${escapeHtml(turn.text)}</p>
          ${cardsHtml}
          ${launchLinksHtml}
          ${emailsHtml}
          ${contactsHtml}
          ${choicesHtml}
          ${pendingHtml}
          ${authPromptHtml}
          ${notesHtml}
          ${resourcesHtml}
        </div>
      `;
    })
    .join('');

  el.chatScrollArea.scrollTop = el.chatScrollArea.scrollHeight;
  el.previewModeChatMount.scrollTop = el.previewModeChatMount.scrollHeight;
}

el.chatFeed.addEventListener('click', (e) => {
  const launchPreview = e.target.closest('.preview-launch-btn');
  if (launchPreview) {
    const turn = state.history[Number(launchPreview.dataset.turn)];
    const lnk = turn?.launch_links?.[Number(launchPreview.dataset.link)];
    if (lnk) openPreview({ title: lnk.label, url: lnk.url, note: 'Website preview' });
    return;
  }

  const resBtn = e.target.closest('.preview-resource-btn');
  if (resBtn) {
    const turn = state.history[Number(resBtn.dataset.turn)];
    const resource = turn?.resources?.[Number(resBtn.dataset.resource)];
    if (resource) openPreview(resource);
    return;
  }

  const confirmBtn = e.target.closest('.confirm-pending-btn');
  if (confirmBtn) {
    executePendingAction(confirmBtn.dataset.pendingId);
    return;
  }

  const cancelBtn = e.target.closest('.cancel-pending-btn');
  if (cancelBtn) {
    cancelPendingAction(cancelBtn.dataset.pendingId);
    return;
  }

  const googleBtn = e.target.closest('.inline-google-connect');
  if (googleBtn) {
    handleGoogleConnect();
    return;
  }

  const pickBtn = e.target.closest('.pick-contact-btn');
  if (pickBtn) {
    const turn = state.history[Number(pickBtn.dataset.turn)];
    const grp = turn?.contact_choices?.[Number(pickBtn.dataset.group)];
    const contact = grp?.contacts?.[Number(pickBtn.dataset.contact)];
    if (!grp || !contact) return;

    let pending = null;
    if (grp.kind === 'gmail') {
      pending = {
        id: createPendingId(),
        kind: 'gmail',
        label: `Email ${contact.name}`,
        to: contact.emails[0],
        subject: grp.subject || '(No Subject)',
        body: grp.body || '',
        status: 'pending',
      };
    } else if (grp.kind === 'whatsapp') {
      const phone = contact.phones[0];
      pending = {
        id: createPendingId(),
        kind: 'whatsapp',
        label: `WhatsApp ${contact.name}`,
        to: phone,
        body: grp.message || '',
        url: buildWhatsAppUrl(phone, grp.message || ''),
        status: 'pending',
      };
    } else {
      const digits = normalizePhoneDigits(contact.phones[0]);
      pending = {
        id: createPendingId(),
        kind: grp.kind,
        label: `${grp.kind === 'sms' ? 'SMS' : 'Call'} ${contact.name}`,
        to: contact.phones[0],
        body: grp.message || '',
        url: grp.kind === 'sms' ? `sms:${digits}?body=${encodeURIComponent(grp.message || '')}` : `tel:${digits}`,
        status: 'pending',
      };
    }

    if (pending) {
      state.pendingActions.push(pending);
      turn.pending_ids = turn.pending_ids || [];
      turn.pending_ids.push(pending.id);
      turn.contact_choices.splice(Number(pickBtn.dataset.group), 1);
      renderChatFeed();
    }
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
      </div>`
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
  el.sendBtn.classList.add('animate-pulse');
  setOrbState('thinking');

  state.history.push({ role: 'user', text });
  if (state.history.length > 12) state.history = state.history.slice(-12);
  renderChatFeed();
  updateLayout();

  el.workingText.textContent = `${state.agentName} is thinking...`;
  el.workingIndicator.classList.remove('hidden');
  el.workingIndicator.classList.add('flex');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);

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

    const safeResources = Array.isArray(data.resources)
      ? data.resources.filter((r) => sanitizeSafeUrl(r?.url, false))
      : [];

    const assistantTurn = {
      role: 'assistant',
      text: data.reply || data.spoken_reply || 'Done.',
      domain_cards: Array.isArray(data.domain_cards) ? data.domain_cards : [],
      resources: safeResources,
      launch_links: [],
      emails: [],
      contacts: [],
      contact_choices: [],
      pending_ids: [],
      action_notes: [],
      auth_prompt: '',
    };

    await resolveActionsForTurn(data.actions, assistantTurn);

    // Auto-open the first curated resource in Preview when no direct open_url action was triggered
    const hasDirectLaunch = assistantTurn.launch_links.length > 0;
    if (!hasDirectLaunch && safeResources.length > 0) {
      openPreview(safeResources[0]);
      if (window.innerWidth < 1024) {
        state.mobilePreviewView = 'chat';
      }
    }

    state.history.push(assistantTurn);
    if (state.history.length > 12) state.history = state.history.slice(-12);

    mergeUpdates({ ...data, resources: safeResources });
    renderChatFeed();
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
    resumeVoiceLoopIfActive();
  } finally {
    clearTimeout(timeoutId);
    state.isSending = false;
    el.sendBtn.disabled = false;
    el.sendBtn.classList.remove('animate-pulse');
    updateLayout();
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
// 9. SETTINGS, GOOGLE OAUTH & HAND GESTURES
// ---------------------------------------------------------------------------
function updateVibeChips(selected) {
  document.querySelectorAll('.vibe-chip').forEach((btn) => {
    const active = btn.dataset.vibe === selected;
    btn.className = active
      ? 'vibe-chip rounded-full border border-sky-500 bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-200 transition'
      : 'vibe-chip rounded-full border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-600 transition';
  });
}

function updateToggleUI(btn, knob, on) {
  btn.setAttribute('aria-checked', String(on));
  btn.classList.toggle('bg-sky-500', on);
  btn.classList.toggle('bg-zinc-700', !on);
  knob.classList.toggle('translate-x-4', on);
  knob.classList.toggle('translate-x-0.5', !on);
}

function syncGoogleUI() {
  const connected = isGoogleConnected();
  el.googleConnStatus.textContent = connected ? 'Connected' : 'Not connected';
  el.googleConnStatus.className = connected ? 'text-[11px] text-emerald-400' : 'text-[11px] text-zinc-500';
  el.googleConnectBtn.textContent = connected ? 'Disconnect' : 'Connect Google';
  el.googleClientIdInput.value = state.googleClientId;
}

async function handleGoogleConnect() {
  el.googleConnError.classList.add('hidden');
  if (isGoogleConnected()) {
    disconnectGoogle();
    syncGoogleUI();
    return;
  }
  const clientId = el.googleClientIdInput.value.trim() || state.googleClientId;
  if (!clientId) {
    openSettingsModal();
    el.googleConnError.textContent = 'Paste your Google OAuth Client ID first.';
    el.googleConnError.classList.remove('hidden');
    return;
  }
  state.googleClientId = clientId;
  localStorage.setItem(STORAGE_KEYS.GOOGLE_CLIENT_ID, clientId);
  try {
    el.googleConnectBtn.disabled = true;
    await connectGoogle(clientId);
    syncGoogleUI();
  } catch (err) {
    const msg = err?.message || 'Google connection failed.';
    el.googleConnError.textContent = `${msg} (Check Test Users & Authorized Origins in Google Cloud Console)`;
    el.googleConnError.classList.remove('hidden');
    if (state.history.length > 0) {
      showError(el.googleConnError.textContent, false);
    }
  } finally {
    el.googleConnectBtn.disabled = false;
  }
}

el.googleConnectBtn.addEventListener('click', handleGoogleConnect);
el.googleClientIdInput.addEventListener('input', () => {
  state.googleClientId = el.googleClientIdInput.value.trim();
  localStorage.setItem(STORAGE_KEYS.GOOGLE_CLIENT_ID, state.googleClientId);
});

const gestureCtrl = createGestureController({
  videoEl: el.gestureVideo,
  onStatus: (statusText) => {
    el.gestureStatusText.textContent = statusText;
    el.gestureFeedback.textContent = statusText;
  },
  onGesture: (gesture) => {
    el.gestureFeedback.textContent = `Detected: ${gesture}`;
    if (gesture === 'Pinch') {
      toggleListening();
    } else if (gesture === 'Open_Palm') {
      stopSpeaking();
      stopListening();
    } else if (gesture === 'Thumb_Up') {
      confirmLatestPendingAction();
    }
  },
});

el.gesturesToggle.addEventListener('click', async () => {
  if (state.gesturesEnabled) {
    gestureCtrl.stop();
    state.gesturesEnabled = false;
    el.gesturePreviewWrap.classList.add('hidden');
    el.gestureStatusPill.classList.add('hidden');
    el.gestureStatusPill.classList.remove('inline-flex');
    updateToggleUI(el.gesturesToggle, el.gesturesKnob, false);
    return;
  }

  try {
    state.gesturesEnabled = true;
    updateToggleUI(el.gesturesToggle, el.gesturesKnob, true);
    el.gestureStatusPill.classList.remove('hidden');
    el.gestureStatusPill.classList.add('inline-flex');
    el.gesturePreviewWrap.classList.remove('hidden');
    await gestureCtrl.start();
  } catch (err) {
    gestureCtrl.stop();
    state.gesturesEnabled = false;
    el.gesturePreviewWrap.classList.add('hidden');
    el.gestureStatusPill.classList.add('hidden');
    el.gestureStatusPill.classList.remove('inline-flex');
    updateToggleUI(el.gesturesToggle, el.gesturesKnob, false);
    showError(err?.message || 'Camera permission denied for Hand Gestures.', false);
  }
});

function openSettingsModal() {
  el.agentNameInput.value = state.agentName;
  updateVibeChips(state.agentVibe);
  updateToggleUI(el.autoSpeakToggle, el.autoSpeakKnob, state.autoSpeak);
  updateToggleUI(el.gesturesToggle, el.gesturesKnob, state.gesturesEnabled);
  syncGoogleUI();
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
  updateToggleUI(el.autoSpeakToggle, el.autoSpeakKnob, state.autoSpeak);
  if (!state.autoSpeak) stopSpeaking();
});

el.resetAllBtn.addEventListener('click', () => {
  stopListening();
  stopSpeaking();
  hideError();
  state.memory = structuredClone(DEFAULT_MEMORY);
  state.history = [];
  state.resources = [];
  state.pendingActions = [];
  state.previewItem = null;
  saveState();
  renderChatFeed();
  renderResourcesTab();
  updateLayout();
  closeSettingsModal();
});

// Optional fallback Google Client ID from /api/config
fetch('/api/config')
  .then((r) => (r.ok ? r.json() : null))
  .then((cfg) => {
    if (cfg?.googleClientId && !state.googleClientId) {
      state.googleClientId = cfg.googleClientId;
      syncGoogleUI();
    }
  })
  .catch(() => {});

// ---------------------------------------------------------------------------
// 10. PWA INSTALL, iOS TIP & SERVICE WORKER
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
updateLayout();
