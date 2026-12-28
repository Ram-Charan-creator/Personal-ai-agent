// Cherry Connectors: Google OAuth (Gmail + Contacts), Phone/WhatsApp, & MediaPipe Gestures

const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/contacts.readonly',
].join(' ');

export class GoogleAuthExpiredError extends Error {
  constructor(message = 'Google session expired. Tap Reconnect Google.') {
    super(message);
    this.name = 'GoogleAuthExpiredError';
  }
}

// Short-lived access token kept in memory ONLY (never localStorage)
let googleAccessToken = null;
let googleTokenClient = null;
let hasCompletedInitialGoogleLogin = false;

export function isGoogleConnected() {
  return Boolean(googleAccessToken);
}

export function disconnectGoogle() {
  if (googleAccessToken && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(googleAccessToken, () => {});
    } catch {
      // ignore
    }
  }
  googleAccessToken = null;
}

function loadGisScript() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-cherry-gis="1"]');
    if (existing) {
      existing.addEventListener('load', resolve, { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.cherryGis = '1';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Failed to load Google Sign-In'));
    document.head.appendChild(script);
  });
}

export async function connectGoogle(clientId) {
  const cleanId = String(clientId || '').trim();
  if (!cleanId) {
    throw new Error('Paste your Google OAuth Client ID in Settings first.');
  }
  await loadGisScript();

  return new Promise((resolve, reject) => {
    googleTokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: cleanId,
      scope: GOOGLE_SCOPES,
      callback: (resp) => {
        if (resp.error) {
          reject(new Error(resp.error_description || resp.error || 'Google sign-in cancelled'));
          return;
        }
        googleAccessToken = resp.access_token;
        hasCompletedInitialGoogleLogin = true;
        resolve(googleAccessToken);
      },
      error_callback: (err) => {
        reject(new Error(err?.message || 'Google OAuth popup failed'));
      },
    });

    googleTokenClient.requestAccessToken({
      prompt: hasCompletedInitialGoogleLogin ? '' : 'consent',
    });
  });
}

async function googleFetch(url, options = {}) {
  if (!googleAccessToken) {
    throw new GoogleAuthExpiredError('Connect Google in Settings to use Gmail & Contacts.');
  }
  const resp = await fetch(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: `Bearer ${googleAccessToken}`,
    },
  });

  if (resp.status === 401) {
    googleAccessToken = null;
    throw new GoogleAuthExpiredError('Google session expired. Tap Reconnect Google.');
  }

  if (!resp.ok) {
    const errData = await resp.json().catch(() => ({}));
    throw new Error(errData?.error?.message || `Google API error (${resp.status})`);
  }

  return resp.json();
}

// ---------------------------------------------------------------------------
// Contacts Lookup (People API)
// ---------------------------------------------------------------------------
function mapPerson(person) {
  const name = person?.names?.[0]?.displayName || 'Unknown';
  const emails = (person?.emailAddresses || []).map((e) => e.value).filter(Boolean);
  const phones = (person?.phoneNumbers || []).map((p) => p.value).filter(Boolean);
  return { name, emails, phones };
}

export async function searchContacts(query) {
  const q = String(query || '').trim();
  if (!q) return [];

  const searchUrl = `https://people.googleapis.com/v1/people:searchContacts?query=${encodeURIComponent(q)}&readMask=names,emailAddresses,phoneNumbers&pageSize=10`;
  const data = await googleFetch(searchUrl);
  let results = (data.results || []).map((r) => mapPerson(r.person)).filter((c) => c.emails.length || c.phones.length);

  if (results.length === 0) {
    const listUrl = 'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,phoneNumbers&pageSize=100';
    const listData = await googleFetch(listUrl);
    const lower = q.toLowerCase();
    results = (listData.connections || [])
      .map(mapPerson)
      .filter((c) => c.name.toLowerCase().includes(lower) && (c.emails.length || c.phones.length))
      .slice(0, 6);
  }

  return results;
}

// ---------------------------------------------------------------------------
// Gmail Read & Send
// ---------------------------------------------------------------------------
export async function searchGmail(query = '') {
  const q = String(query || '').trim();
  const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  const listData = await googleFetch(listUrl);
  const messages = listData.messages || [];
  if (messages.length === 0) return [];

  const details = await Promise.all(
    messages.map((m) =>
      googleFetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`
      )
    )
  );

  return details.map((d) => {
    const headers = d.payload?.headers || [];
    const getHeader = (name) => headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';
    return {
      id: d.id,
      subject: getHeader('Subject') || '(No Subject)',
      from: getHeader('From') || 'Unknown sender',
      date: getHeader('Date') || '',
      snippet: d.snippet || '',
    };
  });
}

function base64UrlEncodeUtf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendGmail({ to, subject, body }) {
  const cleanTo = String(to || '').trim();
  if (!cleanTo) throw new Error('Missing recipient email address.');

  const rfc2822 = [
    `To: ${cleanTo}`,
    `Subject: ${String(subject || '(No Subject)').trim()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    String(body || ''),
  ].join('\r\n');

  const raw = base64UrlEncodeUtf8(rfc2822);
  return googleFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
}

// ---------------------------------------------------------------------------
// Phone & WhatsApp Formatting
// ---------------------------------------------------------------------------
export function normalizePhoneDigits(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function buildWhatsAppUrl(rawPhone, message = '') {
  const digits = normalizePhoneDigits(rawPhone);
  if (!digits) return null;
  const textParam = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${textParam}`;
}

// ---------------------------------------------------------------------------
// Optional Hand Gestures (@mediapipe/tasks-vision, Lazy-Loaded)
// ---------------------------------------------------------------------------
export function createGestureController({ videoEl, onGesture, onStatus }) {
  let recognizer = null;
  let stream = null;
  let rafId = null;
  let active = false;
  let lastVideoTime = -1;
  let lastTriggerAt = 0;

  async function initRecognizer() {
    if (recognizer) return recognizer;
    const visionMod = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs');
    const { FilesetResolver, GestureRecognizer } = visionMod;
    const wasmFileset = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm'
    );

    const modelAssetPath =
      'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/latest/gesture_recognizer.task';

    try {
      recognizer = await GestureRecognizer.createFromOptions(wasmFileset, {
        baseOptions: { modelAssetPath, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 1,
      });
    } catch {
      recognizer = await GestureRecognizer.createFromOptions(wasmFileset, {
        baseOptions: { modelAssetPath, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 1,
      });
    }
    return recognizer;
  }

  function loop() {
    if (!active) return;
    if (videoEl.readyState >= 2 && videoEl.currentTime !== lastVideoTime) {
      lastVideoTime = videoEl.currentTime;
      const now = performance.now();
      const result = recognizer.recognizeForVideo(videoEl, now);

      if (now - lastTriggerAt > 1500) {
        const landmarks = result?.landmarks?.[0];
        if (landmarks && landmarks.length >= 9) {
          const thumbTip = landmarks[4];
          const indexTip = landmarks[8];
          const pinchDist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
          if (pinchDist < 0.05) {
            lastTriggerAt = now;
            onGesture?.('Pinch');
          }
        }

        const topGesture = result?.gestures?.[0]?.[0];
        if (topGesture && topGesture.score >= 0.65 && now - lastTriggerAt > 1500) {
          if (topGesture.categoryName === 'Open_Palm' || topGesture.categoryName === 'Thumb_Up') {
            lastTriggerAt = now;
            onGesture?.(topGesture.categoryName);
          }
        }
      }
    }
    rafId = requestAnimationFrame(loop);
  }

  async function start() {
    if (active) return;
    onStatus?.('Loading camera & gesture model...');
    await initRecognizer();

    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: 320, height: 240 },
      audio: false,
    });
    videoEl.srcObject = stream;
    await videoEl.play();

    active = true;
    onStatus?.('Gestures active');
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    active = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    if (videoEl) {
      videoEl.srcObject = null;
    }
    onStatus?.('Off');
  }

  return {
    start,
    stop,
    isActive: () => active,
  };
}
