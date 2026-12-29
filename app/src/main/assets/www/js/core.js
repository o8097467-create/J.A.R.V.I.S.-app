/* =====================================================================
   J.A.R.V.I.S. v2 — Core Layer: Storage Migration, EventBus & Utilities
   ===================================================================== */
(function () {
  'use strict';

  const STORAGE_KEY_V2 = 'jarvis_state_v2';
  const LEGACY_KEYS = {
    stateV1: 'jarvis_state_v1',
    chats: 'jarvis_chats',
    memories: 'jarvis_memories',
    tasks: 'jarvis_tasks',
    notes: 'jarvis_notes',
    settings: 'jarvis_settings',
    apiKey: 'jarvis_api_key'
  };

  const MAX_TELEMETRY = 160;

  const MODES_META = [
    {
      id: 'standard',
      icon: '⚡',
      name: 'Standart HUD',
      short: 'Standart',
      desc: 'Balanslangan tizim',
      summary: 'Standart HUD faol — barcha modullar sinxron va muvozanatli holatda.'
    },
    {
      id: 'edit',
      icon: '🎬',
      name: 'Montaj Rejimi',
      short: 'Montaj',
      desc: 'ozod_editx studiya',
      summary: 'Elektr cyan + oltin aksent. Cheklist, Hook laboratoriyasi va kadr qaydnomasi faol.'
    },
    {
      id: 'gaming',
      icon: '🎮',
      name: "O'yin Rejimi",
      short: "O'yin",
      desc: 'Ixcham, chalg\'itmas',
      summary: 'Past chalg\'ituvchi ixcham HUD. O\'yin sessiya taymeri va sezgirlik ombori tayyor.'
    },
    {
      id: 'study',
      icon: '💻',
      name: 'Dars & Kod Rejimi',
      short: 'Dars/Kod',
      desc: 'BSB/CHSB va kod',
      summary: 'Fokus taymer, maktab/BSB vazifalar filtri va jonli HTML/CSS kod sinov oynasi faol.'
    },
    {
      id: 'night',
      icon: '🌙',
      name: 'Tungi Sokin Rejim',
      short: 'Tungi',
      desc: 'Qorong\'i, qisqa TTS',
      summary: 'Ko\'zga yumshoq obsidian palitra va qisqartirilgan sokin javob rejimi faol.'
    }
  ];

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function todayISO(offsetDays = 0) {
    const d = new Date(Date.now() + offsetDays * 86400000);
    return d.toISOString().slice(0, 10);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeMarkdown(raw) {
    const text = String(raw ?? '');
    // Extract fenced code blocks first
    const blocks = [];
    const withPlaceholders = text.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = blocks.length;
      blocks.push(`<pre><code class="lang-${escapeHtml(lang || 'text')}">${escapeHtml(code.trim())}</code></pre>`);
      return `\u0000CODEBLOCK_${idx}\u0000`;
    });

    let safe = escapeHtml(withPlaceholders);
    safe = safe.replace(/`([^`]+)`/g, '<code>$1</code>');
    safe = safe.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    safe = safe.replace(/^### (.+)$/gm, '<strong>$1</strong>');
    safe = safe.replace(/^- (.+)$/gm, '• $1');
    safe = safe.replace(/\n/g, '<br>');

    safe = safe.replace(/\u0000CODEBLOCK_(\d+)\u0000/g, (_, i) => blocks[Number(i)] || '');
    return safe;
  }

  function validateSafeUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return null;
    try {
      const allowed = ['https:', 'http:', 'tg:', 'mailto:', 'tel:'];
      const u = new URL(trimmed);
      if (allowed.includes(u.protocol)) return u.href;
      return null;
    } catch {
      return null;
    }
  }

  function formatNumber(num) {
    const n = Number(num) || 0;
    if (Math.abs(n) >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (Math.abs(n) >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return Math.round(n).toLocaleString('uz-UZ');
  }

  function formatDateUz(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const months = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
    return `${d.getDate()}-${months[d.getMonth()]}, ${d.getFullYear()}`;
  }

  function formatClockTime(iso) {
    const d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) return '--:--';
    return d.toTimeString().slice(0, 5);
  }

  function downloadFile(filename, content, mime = 'application/json;charset=utf-8') {
    try {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 150);
      return true;
    } catch {
      return false;
    }
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(String(text));
        return true;
      }
    } catch { /* fallback below */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = String(text);
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  function debounce(fn, ms = 180) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  function safeJsonParse(str, fallback = null) {
    try {
      return JSON.parse(str);
    } catch {
      return fallback;
    }
  }

  /* -----------------------------------------------------------------
     UI Helpers: Toast, Dynamic Modal, Confirm Modal, AI Result Drawer
     ----------------------------------------------------------------- */
  function showToast(message, type = 'info', duration = 3000) {
    const stack = document.getElementById('toastStack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s';
      setTimeout(() => el.remove(), 220);
    }, duration);
  }

  function openModal(title, htmlContent, onReady) {
    const modal = document.getElementById('dynamicModal');
    const titleEl = document.getElementById('dynamicModalTitle');
    const bodyEl = document.getElementById('dynamicModalBody');
    if (!modal || !titleEl || !bodyEl) return;
    titleEl.textContent = title;
    bodyEl.innerHTML = htmlContent;
    modal.hidden = false;
    if (typeof onReady === 'function') onReady(bodyEl, () => closeModal());
  }

  function closeModal() {
    const modal = document.getElementById('dynamicModal');
    if (modal) modal.hidden = true;
  }

  function openConfirm({ title = 'Tasdiqlash', message = 'Davom etasizmi?', confirmLabel = 'Tasdiqlash', typedWord = null }) {
    return new Promise((resolve) => {
      const modal = document.getElementById('confirmModal');
      const titleEl = document.getElementById('confirmTitle');
      const msgEl = document.getElementById('confirmMessage');
      const okBtn = document.getElementById('btnConfirmOk');
      const cancelBtn = document.getElementById('btnConfirmCancel');
      const closeBtn = document.getElementById('btnCloseConfirm');
      const typedWrap = document.getElementById('confirmTypedWrap');
      const typedHint = document.getElementById('confirmTypedHint');
      const typedInput = document.getElementById('confirmTypedInput');

      if (!modal) return resolve(window.confirm(message));

      titleEl.textContent = title;
      msgEl.textContent = message;
      okBtn.textContent = confirmLabel;
      typedInput.value = '';

      if (typedWord) {
        typedWrap.hidden = false;
        typedHint.textContent = `Tasdiqlash uchun "${typedWord}" deb yozing:`;
        okBtn.disabled = true;
      } else {
        typedWrap.hidden = true;
        okBtn.disabled = false;
      }

      const onInput = () => {
        if (typedWord) {
          okBtn.disabled = typedInput.value.trim().toUpperCase() !== typedWord.toUpperCase();
        }
      };

      const cleanup = (result) => {
        modal.hidden = true;
        okBtn.disabled = false;
        typedInput.removeEventListener('input', onInput);
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        closeBtn.removeEventListener('click', onCancel);
        resolve(result);
      };

      const onOk = () => cleanup(true);
      const onCancel = () => cleanup(false);

      typedInput.addEventListener('input', onInput);
      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
      closeBtn.addEventListener('click', onCancel);
      modal.hidden = false;
      if (typedWord) typedInput.focus();
    });
  }

  let currentDrawerText = '';
  let currentDrawerTitle = 'AI Natija';

  function openAiDrawer(title, text) {
    currentDrawerTitle = title || 'AI Natija';
    currentDrawerText = String(text || '');
    const drawer = document.getElementById('aiDrawer');
    const titleEl = document.getElementById('aiDrawerTitle');
    const bodyEl = document.getElementById('aiDrawerBody');
    if (!drawer || !titleEl || !bodyEl) return;
    titleEl.textContent = currentDrawerTitle;
    bodyEl.innerHTML = sanitizeMarkdown(currentDrawerText);
    drawer.hidden = false;
  }

  function closeAiDrawer() {
    const drawer = document.getElementById('aiDrawer');
    if (drawer) drawer.hidden = true;
  }

  function getDrawerContent() {
    return { title: currentDrawerTitle, text: currentDrawerText };
  }

  /* -----------------------------------------------------------------
     Default Seed Data (Zero-placeholder, Uzbek, Editable)
     ----------------------------------------------------------------- */
  function createDefaultState() {
    return {
      schemaVersion: 2,
      migratedFrom: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      mode: 'standard',
      settings: {
        userName: 'Ozod',
        provider: 'offline',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        model: 'gpt-4o-mini',
        apiKey: '',
        voiceUri: '',
        ttsRate: 1.0,
        autoSpeak: false,
        nightQuietEnabled: true
      },
      chat: [
        {
          id: uid('msg'),
          role: 'assistant',
          content: "Salom, **Ozod**! J.A.R.V.I.S. v2 operatsion tizimi barcha 5 ta kengaytma moduli bilan ishga tushdi.\n- **ozod_editx Radar** — analitika va video g'oya strategi\n- **Rejimlar Markazi** — Montaj, O'yin, Dars/Kod va Tungi rejimlar\n- **Makros Konstruktori** — ko'p bosqichli avtomatlashtirish\n- **Xotira Inspektori & Promptlar Ombori** — tezkor kontekst va shablonlar\n\nBuyruq berish uchun `Ctrl+K` bosing yoki mikrofon/Arc Reactor tugmasidan foydalaning.",
          timestamp: new Date().toISOString(),
          engine: 'system'
        }
      ],
      memories: [
        {
          id: uid('mem'),
          title: 'Asosiy ijodiy brend: ozod_editx',
          category: 'Ijod',
          content: 'Qisqa formatli (Reels/Shorts/TikTok) yuqori kontrastli qorong\'i/neon/oltin uslubdagi montajlar. Beat-sync va kuchli SFX (riser, impact) ustuvor.',
          tags: ['ozod_editx', 'montaj', 'reels'],
          importance: 5,
          useInContext: true,
          createdAt: new Date().toISOString()
        },
        {
          id: uid('mem'),
          title: 'Javob tili va uslubi',
          category: 'Shaxsiy',
          content: 'Har doim o\'zbek tilida (lotin alifbosida), aniq, amaliy va ortiqcha cho\'zmasdan javob berish.',
          tags: ['til', 'uslub', 'jarvis'],
          importance: 5,
          useInContext: true,
          createdAt: new Date().toISOString()
        },
        {
          id: uid('mem'),
          title: 'O\'qish va dasturlash maqsadi',
          category: "O'qish",
          content: 'BSB/CHSB imtihonlariga tizimli tayyorlanish, Python, HTML/CSS/JS va Telegram botlar bo\'yicha amaliy loyihalar.',
          tags: ['bsb', 'python', 'html'],
          importance: 4,
          useInContext: true,
          createdAt: new Date().toISOString()
        }
      ],
      tasks: [
        {
          id: uid('tsk'),
          title: 'Yangi phonk edit uchun 3 ta hook sinab ko\'rish',
          category: 'Montaj',
          priority: 'Yuqori',
          due: todayISO(1),
          done: false,
          createdAt: new Date().toISOString()
        },
        {
          id: uid('tsk'),
          title: 'Informatika BSB amaliy topshirig\'ini yakunlash',
          category: 'Maktab/BSB',
          priority: 'Yuqori',
          due: todayISO(2),
          done: false,
          createdAt: new Date().toISOString()
        },
        {
          id: uid('tsk'),
          title: 'Telegram kanal uchun haftalik yakuniy post tayyorlash',
          category: 'Montaj',
          priority: "O'rta",
          due: todayISO(3),
          done: false,
          createdAt: new Date().toISOString()
        }
      ],
      notes: [
        {
          id: uid('note'),
          title: 'Rang korreksiyasi eslatmasi',
          tag: 'montaj',
          content: 'Qorong\'i kadrlarda Shadows -12, Contrast +18, Cyan highlightlar va subtle gold glow bilan ishlatish chiroyli chiqmoqda.',
          createdAt: new Date().toISOString()
        }
      ],
      analytics: [
        {
          id: uid('an'),
          platform: 'Instagram',
          handle: '@ozod_editx',
          date: todayISO(-14),
          followers: 1840,
          views: 9200,
          likes: 760,
          shares: 112,
          comments: 48,
          retention: 62,
          topHook: 'Slow-mo flash + Phonk drop (0.8s)'
        },
        {
          id: uid('an'),
          platform: 'Instagram',
          handle: '@ozod_editx',
          date: todayISO(-7),
          followers: 1995,
          views: 13800,
          likes: 1210,
          shares: 204,
          comments: 76,
          retention: 68,
          topHook: 'Kadr almashtirish + Riser impact'
        },
        {
          id: uid('an'),
          platform: 'Instagram',
          handle: '@ozod_editx',
          date: todayISO(-1),
          followers: 2180,
          views: 17400,
          likes: 1590,
          shares: 280,
          comments: 94,
          retention: 74,
          topHook: 'Before/After neon split (1.2s)'
        },
        {
          id: uid('an'),
          platform: 'YouTube',
          handle: '@ozod_editx',
          date: todayISO(-10),
          followers: 910,
          views: 6400,
          likes: 430,
          shares: 52,
          comments: 31,
          retention: 58,
          topHook: 'Cinematic bass hit intro'
        },
        {
          id: uid('an'),
          platform: 'YouTube',
          handle: '@ozod_editx',
          date: todayISO(-2),
          followers: 1060,
          views: 11200,
          likes: 880,
          shares: 115,
          comments: 62,
          retention: 66,
          topHook: 'Speed-ramp + Gold flash transition'
        },
        {
          id: uid('an'),
          platform: 'Telegram',
          handle: '@ozod_editx_tg',
          date: todayISO(-5),
          followers: 620,
          views: 1450,
          likes: 190,
          shares: 68,
          comments: 29,
          retention: 79,
          topHook: 'Yangi preset pack + preview video'
        }
      ],
      modesData: {
        edit: {
          checklist: [
            { id: 'ec1', label: 'Beat-sync va ritm tushishlari tekshirildi', done: false },
            { id: 'ec2', label: 'SFX (riser, whoosh, impact) balanslandi', done: false },
            { id: 'ec3', label: 'Ichki audio toza, shovqinsiz', done: false },
            { id: 'ec4', label: 'Suv belgisi (watermark) yo\'q', done: false },
            { id: 'ec5', label: '1080p/4K 60fps eksport sozlamasi tasdiqlandi', done: false }
          ],
          shotScratchpad: '00:00.0 - 00:01.4 | Tez zoom-in + riser\n00:01.5 - 00:03.2 | Beat drop flash + speed ramp\n00:08.0 - 00:10.5 | Kadr sinxron sekinlashuv',
          lastHooks: []
        },
        gaming: {
          matches: [
            { id: uid('gm'), game: 'PUBG Mobile', result: 'MVP', note: '11 kill, ping 42ms, 60fps barqaror', durationMin: 28, date: todayISO(-1) }
          ],
          preMatchChecklist: [
            { id: 'gc1', label: 'Bildirishnomalar / DND yoqilgan', done: false },
            { id: 'gc2', label: 'Quvvat 40% dan yuqori / qizish yo\'q', done: false },
            { id: 'gc3', label: 'Ping barqaror (60ms dan past)', done: false }
          ],
          sensitivityVault: '4-barmoqli HUD (Layout #1)\nGyro: Always On\nCamera 3rd Person: 120%\nRed Dot ADS: 55% | 3x ADS: 32% | 4x ADS: 22%\nGyro Red Dot: 300% | 3x: 240% | 4x: 185%'
        },
        study: {
          focusMinutes: 25,
          codeScratchpad: '<!DOCTYPE html>\n<html lang="uz">\n<head>\n  <style>\n    body { background:#050911; color:#00e5ff; font-family:sans-serif; display:grid; place-items:center; height:100vh; margin:0; }\n    .box { border:1px solid #00e5ff; padding:20px 28px; border-radius:12px; text-align:center; }\n  </style>\n</head>\n<body>\n  <div class="box">\n    <h2>Salom, Ozod!</h2>\n    <p>Jonli HTML/CSS sinov oynasi ishlayapti ⚡</p>\n  </div>\n</body>\n</html>'
        },
        night: {
          quietStart: '23:00',
          quietEnd: '07:00',
          shortReply: true
        }
      },
      macros: [
        {
          id: 'macro_morning',
          name: 'Ertalabki brifing',
          description: "Standart HUD ga o'tadi, qisqa salomlashuv o'qiydi va bugungi vazifalar bo'yicha AI brifing beradi.",
          enabled: true,
          triggerType: 'contains_or',
          triggerValue: 'ertalabki brifing, kunni boshla, salom jarvis',
          steps: [
            { id: uid('st'), type: 'SWITCH_MODE', enabled: true, value: 'standard', label: 'Standart HUD' },
            { id: uid('st'), type: 'SPEAK_UZ', enabled: true, value: "Xayrli kun, Ozod! Ertalabki brifing tayyorlanmoqda." },
            { id: uid('st'), type: 'RUN_AI_PROMPT', enabled: true, value: "Mening bugungi vazifalarim va oxirgi analitikam asosida qisqa ertalabki reja va motivatsiya ber." }
          ]
        },
        {
          id: 'macro_quick_edit',
          name: 'Tezkor montaj qayd',
          description: "Montaj rejimini yoqadi, 25 daqiqalik taymer qo'yadi va xotiraga montaj sessiyasi yozadi.",
          enabled: true,
          triggerType: 'phrase',
          triggerValue: 'montajni boshla',
          steps: [
            { id: uid('st'), type: 'SWITCH_MODE', enabled: true, value: 'edit', label: 'Montaj Rejimi' },
            { id: uid('st'), type: 'START_TIMER', enabled: true, value: '25', label: 'Montaj sprinti' },
            { id: uid('st'), type: 'SAVE_MEMORY', enabled: true, value: 'Tezkor montaj sessiyasi boshlandi (beat-sync + SFX nazorati).' },
            { id: uid('st'), type: 'SPEAK_UZ', enabled: true, value: 'Montaj rejimi yoqildi. 25 daqiqalik sprint boshlandi.' }
          ]
        },
        {
          id: 'macro_gaming_start',
          name: "O'yin sessiyasi start",
          description: "Ixcham O'yin rejimiga o'tadi va 45 daqiqalik nazorat taymerini ishga tushiradi.",
          enabled: true,
          triggerType: 'contains_and',
          triggerValue: "o'yin, boshla",
          steps: [
            { id: uid('st'), type: 'SWITCH_MODE', enabled: true, value: 'gaming', label: "O'yin Rejimi" },
            { id: uid('st'), type: 'START_TIMER', enabled: true, value: '45', label: "O'yin nazorati" },
            { id: uid('st'), type: 'SPEAK_UZ', enabled: true, value: "O'yin rejimi faol. Omad, Ozod!" }
          ]
        },
        {
          id: 'macro_night_wrap',
          name: 'Tungi yakun va backup',
          description: "Tungi sokin rejimga o'tadi, kun yakunini qaydlarga saqlaydi va tizim holatini xotiraga yozadi.",
          enabled: true,
          triggerType: 'mode_activated',
          triggerValue: 'night',
          steps: [
            { id: uid('st'), type: 'SAVE_MEMORY', enabled: true, value: 'Tungi sokin rejim faollashdi — zaxira nusxa olish tavsiya etiladi.' },
            { id: uid('st'), type: 'CREATE_TASK', enabled: true, value: 'Haftalik JSON zaxira nusxasini yuklab olish' },
            { id: uid('st'), type: 'SPEAK_UZ', enabled: true, value: 'Tungi sokin rejim yoqildi. Yaxshi dam oling.' }
          ]
        }
      ],
      prompts: [
        {
          id: 'pr1',
          category: 'Video Montaj',
          title: 'Viral Reels/Shorts Ssenariy',
          template: "ozod_editx uslubida {{mavzu}} haqida {{davomiylik}} soniyali qisqa video ssenariy tuz. 1.5 soniyali kuchli hook, beat-sync sekundma-sekund tuzilma, SFX tavsiya va o'zbekcha caption + heshteglar ber."
        },
        {
          id: 'pr2',
          category: 'Video Montaj',
          title: 'Hook & Sarlavha Generator',
          template: "{{mavzu}} mavzusida birinchi 2 soniyada tomoshabinni to'xtatib qoladigan 7 ta kuchli hook va sarlavha yoz. Uslub: {{uslub}}."
        },
        {
          id: 'pr3',
          category: 'Kod & Bot',
          title: 'Telegram Bot Arxitekturasi',
          template: "{{til}} tilida {{vazifa}} bajaradigan Telegram bot arxitekturasini tuz. Papkalar tuzilmasi, asosiy handlerlar va xatoliklarni boshqarish kodini misol bilan yoz."
        },
        {
          id: 'pr4',
          category: 'Kod & Bot',
          title: 'Kod Debug & Optimallashtirish',
          template: "Quyidagi {{til}} kodidagi xatolarni top, tushuntir va tezroq ishlaydigan toza variantini ber:\n{{kod}}"
        },
        {
          id: 'pr5',
          category: 'Maktab / Taqdimot',
          title: 'BSB / CHSB Tayyor Reja',
          template: "{{fan}} fanidan {{mavzu}} bo'yicha BSB/CHSB uchun qisqa konspekt, 5 ta muhim formula/qoida va 5 ta namunaviy savol-javob tayyorla."
        },
        {
          id: 'pr6',
          category: 'Maktab / Taqdimot',
          title: 'Slayd Taqdimot Tuzilmasi',
          template: "{{mavzu}} mavzusida {{slayd_soni}} slaydlik taqdimot rejasini tuz. Har bir slayd uchun sarlavha, 3 ta asosiy punkt va vizual g'oya yoz."
        },
        {
          id: 'pr7',
          category: "Ssenariy & She'r",
          title: 'Motivatsion Monolog',
          template: "{{mavzu}} haqida {{ohang}} ohangda {{davomiylik}} soniyali qisqa motivatsion monolog yoz. Oxiri kuchli xulosa bilan tugasin."
        },
        {
          id: 'pr8',
          category: "Ssenariy & She'r",
          title: "Zamonaviy O'zbekcha She'r",
          template: "{{mavzu}} mavzusida {{qofiya}} uslubida 4 bandlik zamonaviy, ritmi ravon o'zbekcha she'r yoz."
        },
        {
          id: 'pr9',
          category: 'AI Agent',
          title: 'Shaxsiy Agent System Prompt',
          template: "{{rol}} sifatida ishlaydigan AI agent uchun tizim promptini yoz. Maqsadi: {{maqsad}}. Cheklovlar: qisqa, xatosiz va o'zbek tilida javob berish."
        },
        {
          id: 'pr10',
          category: 'AI Agent',
          title: 'Avtomatlashtirish Oqimi',
          template: "{{jarayon}} jarayonini bosqichma-bosqich avtomatlashtirish rejasini tuz: trigger, ma'lumot yig'ish, AI qayta ishlash va yakuniy harakatlar."
        }
      ],
      telemetry: []
    };
  }

  /* -----------------------------------------------------------------
     SystemEventBus
     ----------------------------------------------------------------- */
  const listeners = new Set();

  function emitEvent(module, action, status = 'ok', duration = 0, payload = '') {
    const entry = {
      id: uid('ev'),
      timestamp: new Date().toISOString(),
      module: String(module || 'core'),
      action: String(action || 'event'),
      status: String(status || 'ok'),
      duration: Math.max(0, Math.round(Number(duration) || 0)),
      payload: typeof payload === 'string' ? payload.slice(0, 180) : JSON.stringify(payload).slice(0, 180)
    };
    if (state && Array.isArray(state.telemetry)) {
      state.telemetry.unshift(entry);
      if (state.telemetry.length > MAX_TELEMETRY) {
        state.telemetry.length = MAX_TELEMETRY;
      }
      persistSilently();
    }
    listeners.forEach((fn) => {
      try { fn(entry); } catch { /* ignore listener errors */ }
    });
    return entry;
  }

  function onEvent(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /* -----------------------------------------------------------------
     Migration (v1 -> v2, non-destructive) & Storage Persistence
     ----------------------------------------------------------------- */
  function mergeDeep(target, source) {
    if (!source || typeof source !== 'object') return target;
    Object.keys(source).forEach((key) => {
      if (source[key] !== undefined && source[key] !== null) {
        if (Array.isArray(source[key])) {
          target[key] = source[key];
        } else if (typeof source[key] === 'object' && typeof target[key] === 'object' && !Array.isArray(target[key])) {
          target[key] = mergeDeep({ ...target[key] }, source[key]);
        } else {
          target[key] = source[key];
        }
      }
    });
    return target;
  }

  function detectAndMigrateV1(base) {
    let migrated = false;
    const sources = [];

    const rawV1 = localStorage.getItem(LEGACY_KEYS.stateV1);
    if (rawV1) {
      const v1 = safeJsonParse(rawV1, null);
      if (v1 && typeof v1 === 'object') {
        migrated = true;
        sources.push(LEGACY_KEYS.stateV1);
        if (Array.isArray(v1.chat) && v1.chat.length) base.chat = v1.chat;
        if (Array.isArray(v1.memories) && v1.memories.length) {
          base.memories = v1.memories.map((m) => ({
            id: m.id || uid('mem'),
            title: m.title || String(m.text || m.content || 'Xotira').slice(0, 48),
            category: m.category || 'Shaxsiy',
            content: m.content || m.text || '',
            tags: Array.isArray(m.tags) ? m.tags : [],
            importance: Number(m.importance) || 3,
            useInContext: m.useInContext !== false,
            createdAt: m.createdAt || new Date().toISOString()
          }));
        }
        if (Array.isArray(v1.tasks) && v1.tasks.length) base.tasks = v1.tasks;
        if (Array.isArray(v1.notes) && v1.notes.length) base.notes = v1.notes;
        if (v1.settings && typeof v1.settings === 'object') mergeDeep(base.settings, v1.settings);
      }
    }

    const legacyChats = safeJsonParse(localStorage.getItem(LEGACY_KEYS.chats), null);
    if (Array.isArray(legacyChats) && legacyChats.length) {
      base.chat = legacyChats;
      migrated = true;
      sources.push(LEGACY_KEYS.chats);
    }

    const legacyMem = safeJsonParse(localStorage.getItem(LEGACY_KEYS.memories), null);
    if (Array.isArray(legacyMem) && legacyMem.length) {
      base.memories = legacyMem.map((m) => ({
        id: m.id || uid('mem'),
        title: m.title || String(m.text || m.content || 'Xotira').slice(0, 48),
        category: m.category || 'Shaxsiy',
        content: m.content || m.text || (typeof m === 'string' ? m : ''),
        tags: Array.isArray(m.tags) ? m.tags : [],
        importance: Number(m.importance) || 3,
        useInContext: m.useInContext !== false,
        createdAt: m.createdAt || new Date().toISOString()
      }));
      migrated = true;
      sources.push(LEGACY_KEYS.memories);
    }

    const legacyTasks = safeJsonParse(localStorage.getItem(LEGACY_KEYS.tasks), null);
    if (Array.isArray(legacyTasks) && legacyTasks.length) {
      base.tasks = legacyTasks;
      migrated = true;
      sources.push(LEGACY_KEYS.tasks);
    }

    const legacyNotes = safeJsonParse(localStorage.getItem(LEGACY_KEYS.notes), null);
    if (Array.isArray(legacyNotes) && legacyNotes.length) {
      base.notes = legacyNotes;
      migrated = true;
      sources.push(LEGACY_KEYS.notes);
    }

    const legacySettings = safeJsonParse(localStorage.getItem(LEGACY_KEYS.settings), null);
    if (legacySettings && typeof legacySettings === 'object') {
      mergeDeep(base.settings, legacySettings);
      migrated = true;
      sources.push(LEGACY_KEYS.settings);
    }

    const legacyKey = localStorage.getItem(LEGACY_KEYS.apiKey);
    if (legacyKey && !base.settings.apiKey) {
      base.settings.apiKey = legacyKey;
      migrated = true;
      sources.push(LEGACY_KEYS.apiKey);
    }

    if (migrated) {
      base.migratedFrom = sources.join(', ');
    }
    return migrated;
  }

  let state = null;

  function loadState() {
    const defaults = createDefaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY_V2);
      if (raw) {
        const parsed = safeJsonParse(raw, null);
        if (parsed && typeof parsed === 'object') {
          state = mergeDeep(defaults, parsed);
          state.schemaVersion = 2;
          return state;
        }
      }
      const migrated = detectAndMigrateV1(defaults);
      state = defaults;
      persistSilently();
      if (migrated) {
        emitEvent('migration', 'v1_to_v2', 'ok', 0, `Ko'chirildi: ${state.migratedFrom}`);
      } else {
        emitEvent('core', 'state_initialized', 'ok', 0, 'jarvis_state_v2 yaratildi');
      }
      return state;
    } catch {
      state = defaults;
      return state;
    }
  }

  function persistSilently() {
    try {
      state.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(state));
      return true;
    } catch (err) {
      console.warn('Saqlash xatosi:', err);
      return false;
    }
  }

  function saveState() {
    const ok = persistSilently();
    if (!ok) {
      showToast("Saqlash xotirasi to'lgan! Keraksiz jurnallarni tozalang.", 'err');
    }
    return ok;
  }

  function getState() {
    if (!state) loadState();
    return state;
  }

  function getStorageStats() {
    let usedBytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k) || '';
        usedBytes += (k.length + v.length) * 2;
      }
    } catch { /* ignore */ }
    const quotaBytes = 5 * 1024 * 1024; // Typical 5MB localStorage budget
    const pct = Math.min(100, Math.round((usedBytes / quotaBytes) * 1000) / 10);
    return { usedBytes, quotaBytes, pct };
  }

  function buildFullSnapshot() {
    const s = getState();
    const legacyRaw = {};
    Object.values(LEGACY_KEYS).forEach((k) => {
      const val = localStorage.getItem(k);
      if (val !== null) legacyRaw[k] = val;
    });
    return {
      archiveType: 'JARVIS_OS_SNAPSHOT',
      exportedAt: new Date().toISOString(),
      schemaVersion: 2,
      stateV2: s,
      legacyV1: legacyRaw
    };
  }

  function inspectSnapshot(obj) {
    if (!obj || typeof obj !== 'object') {
      return { valid: false, error: "JSON ob'ekt formati noto'g'ri." };
    }
    const payload = obj.stateV2 || (obj.schemaVersion >= 1 || Array.isArray(obj.chat) || Array.isArray(obj.memories) ? obj : null);
    if (!payload || typeof payload !== 'object') {
      return { valid: false, error: "Arxiv ichida jarvis_state_v2 ma'lumotlari topilmadi." };
    }
    return {
      valid: true,
      exportedAt: obj.exportedAt || payload.updatedAt || 'Noma\'lum',
      schemaVersion: obj.schemaVersion || payload.schemaVersion || 1,
      counts: {
        chat: Array.isArray(payload.chat) ? payload.chat.length : 0,
        memories: Array.isArray(payload.memories) ? payload.memories.length : 0,
        tasks: Array.isArray(payload.tasks) ? payload.tasks.length : 0,
        notes: Array.isArray(payload.notes) ? payload.notes.length : 0,
        analytics: Array.isArray(payload.analytics) ? payload.analytics.length : 0,
        macros: Array.isArray(payload.macros) ? payload.macros.length : 0,
        prompts: Array.isArray(payload.prompts) ? payload.prompts.length : 0
      },
      payload,
      legacyV1: obj.legacyV1 && typeof obj.legacyV1 === 'object' ? obj.legacyV1 : null
    };
  }

  function restoreSnapshot(inspected) {
    const defaults = createDefaultState();
    state = mergeDeep(defaults, inspected.payload);
    state.schemaVersion = 2;
    saveState();
    emitEvent('backup', 'snapshot_restored', 'ok', 0, `chat:${state.chat.length}, mem:${state.memories.length}`);
  }

  function resetSection(section) {
    const s = getState();
    if (section === 'analytics') {
      s.analytics = [];
      saveState();
      emitEvent('settings', 'reset_analytics', 'warn', 0, 'Analitika tozalandi');
    } else if (section === 'chat') {
      s.chat = [createDefaultState().chat[0]];
      saveState();
      emitEvent('settings', 'reset_chat', 'warn', 0, 'Suhbat tarixi tozalandi');
    } else if (section === 'factory') {
      localStorage.removeItem(STORAGE_KEY_V2);
      state = createDefaultState();
      saveState();
      emitEvent('settings', 'factory_reset', 'warn', 0, 'Tizim zavod holatiga qaytarildi');
    }
  }

  function getModeMeta(modeId) {
    return MODES_META.find((m) => m.id === modeId) || MODES_META[0];
  }

  function isNightQuietNow() {
    const s = getState();
    if (!s.settings.nightQuietEnabled) return false;
    const h = new Date().getHours();
    return h >= 23 || h < 7;
  }

  // Initialize immediately
  loadState();

  window.JarvisCore = {
    STORAGE_KEY_V2,
    MODES_META,
    uid,
    todayISO,
    escapeHtml,
    sanitizeMarkdown,
    validateSafeUrl,
    formatNumber,
    formatDateUz,
    formatClockTime,
    downloadFile,
    copyText,
    debounce,
    safeJsonParse,
    showToast,
    openModal,
    closeModal,
    openConfirm,
    openAiDrawer,
    closeAiDrawer,
    getDrawerContent,
    emitEvent,
    onEvent,
    getState,
    saveState,
    getStorageStats,
    buildFullSnapshot,
    inspectSnapshot,
    restoreSnapshot,
    resetSection,
    getModeMeta,
    isNightQuietNow
  };
})();
