/* =====================================================================
   J.A.R.V.I.S. v2 — AI, Voice, Content Strategist & Offline Fallback
   ===================================================================== */
(function () {
  'use strict';

  const C = window.JarvisCore;

  let activeRecognition = null;
  let isListening = false;

  /* -----------------------------------------------------------------
     Context & Voice Utilities
     ----------------------------------------------------------------- */
  function getActiveMemories() {
    const s = C.getState();
    return (s.memories || [])
      .filter((m) => m.useInContext !== false)
      .sort((a, b) => (Number(b.importance) || 0) - (Number(a.importance) || 0));
  }

  function buildSystemPrompt() {
    const s = C.getState();
    const mode = C.getModeMeta(s.mode);
    const activeMem = getActiveMemories().slice(0, 12);
    const memLines = activeMem.map((m) => `- [${m.category} | ★${m.importance}] ${m.title}: ${m.content}`).join('\n');
    const shortRule = s.mode === 'night' || C.isNightQuietNow()
      ? 'Tungi sokin rejim faol: javoblarni imkon qadar qisqa (1-3 gap) ber.'
      : '';
    const modeRule = {
      standard: 'Umumiy balanslangan shaxsiy yordamchi bo\'lib javob ber.',
      edit: 'Video montaj, hook, beat-sync, SFX va ozod_editx o\'sishi bo\'yicha ekspert sifatida javob ber.',
      gaming: 'Ixcham, tezkor va aniq o\'yin strategiyasi/sensitivlik maslahatchisi sifatida javob ber.',
      study: 'Aniq texnik tushuntirish, misollar va BSB/CHSB ga qulay konspekt uslubida javob ber.',
      night: 'Sokin, qisqa va ko\'zni charchatmaydigan javob ber.'
    }[s.mode] || '';

    return [
      `Sen J.A.R.V.I.S. — ${s.settings.userName || 'Ozod'} uchun yaratilgan shaxsiy sun'iy intellekt operatsion tizimisan.`,
      "Har doim o'zbek tilida (lotin alifbosida), aniq, amaliy va tabiiy ohangda javob ber.",
      `Hozirgi rejim: ${mode.name}. ${modeRule}`,
      shortRule,
      memLines ? `\nFAOL XOTIRA KONTEKSTI:\n${memLines}` : ''
    ].filter(Boolean).join('\n');
  }

  function getVoicesList() {
    if (!('speechSynthesis' in window)) return [];
    return window.speechSynthesis.getVoices() || [];
  }

  function findBestVoice(preferredUri) {
    const voices = getVoicesList();
    if (!voices.length) return null;
    if (preferredUri) {
      const exact = voices.find((v) => v.voiceURI === preferredUri);
      if (exact) return exact;
    }
    // Prefer Uzbek -> Turkish/Russian (phonetically closer) -> default
    return (
      voices.find((v) => /^uz/i.test(v.lang)) ||
      voices.find((v) => /uzbek/i.test(v.name)) ||
      voices.find((v) => /^tr/i.test(v.lang)) ||
      voices.find((v) => /^ru/i.test(v.lang)) ||
      voices.find((v) => v.default) ||
      voices[0]
    );
  }

  function speakUz(text, options = {}) {
    if (!('speechSynthesis' in window)) {
      return { ok: false, reason: "Brauzerda TTS (SpeechSynthesis) qo'llab-quvvatlanmaydi." };
    }
    try {
      const s = C.getState();
      let clean = String(text || '')
        .replace(/```[\s\S]*?```/g, ' kod bloki ')
        .replace(/[*_`#>~]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!clean) return { ok: false, reason: "Bo'sh matn." };
      if ((s.mode === 'night' || C.isNightQuietNow()) && !options.full && clean.length > 140) {
        clean = clean.slice(0, 140).replace(/\s+\S*$/, '') + '.';
      }

      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      const voice = findBestVoice(s.settings.voiceUri);
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang;
      } else {
        utter.lang = 'uz-UZ';
      }
      utter.rate = Number(s.settings.ttsRate) || 1.0;
      utter.pitch = s.mode === 'night' ? 0.92 : 1.0;
      utter.onerror = (e) => C.emitEvent('tts', 'speak_error', 'err', 0, e.error || 'TTS xato');
      window.speechSynthesis.speak(utter);
      C.emitEvent('tts', 'speak', 'ok', 0, clean.slice(0, 70));
      return { ok: true };
    } catch (err) {
      C.emitEvent('tts', 'speak_exception', 'err', 0, err.message || 'error');
      return { ok: false, reason: err.message || 'TTS xatosi' };
    }
  }

  function stopSpeaking() {
    try {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    } catch { /* ignore */ }
  }

  function startVoiceInput({ onResult, onStateChange }) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      C.showToast("Bu brauzerda ovozli tanish (SpeechRecognition) yo'q. Matn orqali yozing.", 'warn');
      return false;
    }
    if (isListening && activeRecognition) {
      try { activeRecognition.stop(); } catch { /* ignore */ }
      return false;
    }
    try {
      const rec = new SR();
      activeRecognition = rec;
      rec.lang = 'uz-UZ';
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        isListening = true;
        onStateChange?.(true);
        C.emitEvent('voice', 'listen_start', 'ok', 0, 'uz-UZ');
      };
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        C.emitEvent('voice', 'listen_result', 'ok', 0, transcript);
        if (transcript.trim()) onResult?.(transcript.trim());
      };
      rec.onerror = (e) => {
        isListening = false;
        onStateChange?.(false);
        C.emitEvent('voice', 'listen_error', 'warn', 0, e.error || 'unknown');
        const msgMap = {
          'not-allowed': "Mikrofon ruxsati berilmadi.",
          'no-speech': "Ovoz eshitilmadi, qayta urinib ko'ring.",
          network: "Ovozli tanish uchun internet kerak."
        };
        C.showToast(msgMap[e.error] || `Ovozli xatolik: ${e.error}`, 'warn');
      };
      rec.onend = () => {
        isListening = false;
        activeRecognition = null;
        onStateChange?.(false);
      };
      rec.start();
      return true;
    } catch (err) {
      isListening = false;
      onStateChange?.(false);
      C.showToast('Mikrofonni ishga tushirib bo\'lmadi.', 'err');
      return false;
    }
  }

  /* -----------------------------------------------------------------
     Analytics Helpers (shared by Radar & Content Strategist)
     ----------------------------------------------------------------- */
  function computeAnalyticsSummary(entries) {
    const list = Array.isArray(entries) ? entries : (C.getState().analytics || []);
    if (!list.length) {
      return {
        totalAudience: 0,
        avgEngagement: 0,
        avgRetention: 0,
        bestPlatform: '—',
        topHook: 'Hali saqlanmagan',
        streakDays: 0,
        delta7Followers: 0,
        delta30Followers: 0,
        byPlatform: {}
      };
    }

    const byPlatform = {};
    list.forEach((e) => {
      const p = e.platform || 'Instagram';
      if (!byPlatform[p]) byPlatform[p] = [];
      byPlatform[p].push(e);
    });

    let totalAudience = 0;
    let bestPlatform = '—';
    let bestScore = -1;

    Object.keys(byPlatform).forEach((p) => {
      const sorted = byPlatform[p].slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const latest = sorted[sorted.length - 1];
      totalAudience += Number(latest.followers) || 0;
      const avgViews = sorted.reduce((acc, x) => acc + (Number(x.views) || 0), 0) / sorted.length;
      const avgEng = sorted.reduce((acc, x) => {
        const v = Math.max(1, Number(x.views) || 0);
        return acc + (((Number(x.likes) || 0) + (Number(x.shares) || 0) + (Number(x.comments) || 0)) / v) * 100;
      }, 0) / sorted.length;
      const score = avgViews * 0.4 + avgEng * 220;
      if (score > bestScore) {
        bestScore = score;
        bestPlatform = p;
      }
    });

    const avgEngagement = list.reduce((acc, x) => {
      const v = Math.max(1, Number(x.views) || 0);
      return acc + (((Number(x.likes) || 0) + (Number(x.shares) || 0) + (Number(x.comments) || 0)) / v) * 100;
    }, 0) / list.length;

    const avgRetention = list.reduce((acc, x) => acc + (Number(x.retention) || 0), 0) / list.length;

    const topEntry = list.slice().sort((a, b) => (Number(b.views) || 0) - (Number(a.views) || 0))[0];

    // Follower deltas per platform
    const calcDelta = (days) => {
      const cutoff = C.todayISO(-days);
      let delta = 0;
      Object.values(byPlatform).forEach((arr) => {
        const sorted = arr.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
        if (sorted.length < 2) return;
        const latest = sorted[sorted.length - 1];
        const prev = sorted.filter((x) => x.date <= cutoff).pop() || sorted[0];
        delta += (Number(latest.followers) || 0) - (Number(prev.followers) || 0);
      });
      return delta;
    };

    // Consistency streak (distinct recent dates)
    const uniqueDates = [...new Set(list.map((e) => e.date).filter(Boolean))].sort().reverse();
    let streakDays = uniqueDates.length ? 1 : 0;
    for (let i = 1; i < uniqueDates.length; i++) {
      const d1 = new Date(uniqueDates[i - 1]);
      const d2 = new Date(uniqueDates[i]);
      const diff = Math.round((d1 - d2) / 86400000);
      if (diff <= 7) streakDays++;
      else break;
    }

    return {
      totalAudience,
      avgEngagement: Math.round(avgEngagement * 10) / 10,
      avgRetention: Math.round(avgRetention),
      bestPlatform,
      topHook: topEntry?.topHook || 'Qayd etilmagan',
      streakDays,
      delta7Followers: calcDelta(7),
      delta30Followers: calcDelta(30),
      byPlatform
    };
  }

  /* -----------------------------------------------------------------
     AI Content Strategist: 3 Grounded Concepts ("Keyingi Video G'oyasi")
     ----------------------------------------------------------------- */
  function generateVideoConceptsLocal(topicHint = '') {
    const sum = computeAnalyticsSummary();
    const platform = sum.bestPlatform !== '—' ? sum.bestPlatform : 'Instagram';
    const topic = topicHint.trim() || 'Dark/Neon Cinematic Edit';
    const ret = sum.avgRetention || 65;

    return [
      {
        title: `1. "${topic}" — Contrast Beat-Drop`,
        platform,
        hook: `0.0–1.5s: "${sum.topHook}" uslubini kuchaytiring — qora kadrdan keskin neon/gold flash bilan chiqish va ekranda 3 so'zli savol: "KUTMAGANMIDINGIZ?"`,
        framing: `Yuqori kontrast (Shadows -15, Highlights +12), elektr cyan va oltin rang ajratish, 9:16 markaziy fokus.`,
        pacing: `0–3s: tez zoom-in + riser | 3–10s: har 0.6s beat-sync kadr almashish + speed ramp | 10–25s: slow-mo asosiy kadr + glow outline | Outro: keskin stop + "@ozod_editx" minimal logo.`,
        audio: `Aggressive Phonk yoki Dark Trap (130–145 BPM). SFX: low sub-drop (1.5s), metallic whoosh (har o'tishda), riser (0.0–1.4s).`,
        caption: `Eng kuchli ${topic.toLowerCase()} kadrlaridan biri ⚡ O'rtacha ushlab turish maqsadi: ${Math.min(92, ret + 8)}%+. Fikringizni yozing!\n#ozod_editx #uzbekedit #reelsuz #phonkedit #montaj #shorts`
      },
      {
        title: `2. Before / After Raw → Final (${platform} uchun)`,
        platform,
        hook: `0.0–1.5s: Vertikal chiziq ekran bo'ylab sirg'alib "ODDIY KADR → OZOD_EDITX" farqini birinchi soniyadayoq ko'rsatadi.`,
        framing: `Chap tomon xira/desaturated raw kadr, o'ng tomon HDR dark-gold grade + sharpness. Ustiga kichik HUD timer qo'shing.`,
        pacing: `0–3s: split-screen isbot | 3–10s: 3 ta tez layer (CC, Shake, SFX) qo'shilishi | 10–25s: to'liq tayyor natija beat bilan | Outro: "Preset kerakmi? Kommentga +"`,
        audio: `Cinematic atmospheric intro → 3.0s da qattiq bass impact. SFX: UI click (layer qo'shilganda), camera shutter, bass boom.`,
        caption: `Oddiy kadrdan kino darajadagi montajgacha — 3 ta qadamda! Qaysi bosqich ko'proq yoqdi?\n#videoedit #aftereffects #capcutuz #colorgrading #ozod_editx #creatoruz`
      },
      {
        title: `3. Micro-Storytelling + Retensiya Loop`,
        platform: platform === 'YouTube' ? 'YouTube' : 'Telegram',
        hook: `0.0–1.5s: "90% montajchilar shu xatoni qiladi..." — qizil xato belgisi va darhol yechim kadriga kesish.`,
        framing: `Qorong'i fon, o'tkir oq/cyan subtitlar (har bir so'z highlight), minimal 2D arrow/box grafikalar.`,
        pacing: `0–3s: muammo hook | 3–10s: xato kadr namunasi (4s) + yechim (3s) | 10–25s: to'liq polished natija + seamless loop (oxiri boshiga ulanadi) | Outro: qayta ko'rishga undovchi kesish.`,
        audio: `Minimal deep synth pulse + toza impact SFX. Gap/subtitr bo'lsa fon musiqasi -18dB.`,
        caption: `Retention ${ret}% dan yuqori bo'lishi uchun eng oddiy, lekin ishlaydigan formula 🎯 Saqlab qo'ying!\n#montajsirlari #contentcreator #ozod_editx #edituz #reels #shortsuz`
      }
    ];
  }

  function generateHooksLocal(topic) {
    const t = (topic || 'montaj').trim();
    return [
      `1. "Bu ${t} usulidan keyin eski videolaringizni o'chirib tashlaysiz."`,
      `2. "90% odam ${t}da aynan mana shu 1 soniyani yo'qotadi!"`,
      `3. "Xom kadr vs 20 daqiqalik ${t} — farqni oxirigacha ko'ring."`,
      `4. "Faqat bitta SFX o'zgardi... ${t} darajasi 3x oshdi ⚡"`,
      `5. "Agar ${t}ingiz kam ko'rilsa, birinchi 1.5 soniyani shunday qiling:"`
    ];
  }

  /* -----------------------------------------------------------------
     Mode Switching Intent & Macro Trigger Matcher
     ----------------------------------------------------------------- */
  function detectModeCommand(text) {
    const low = String(text || '').toLowerCase();
    if (/montaj rejim|edit mode|edit rejim/.test(low)) {
      return /chiq|o'chir|yop/.test(low) ? 'standard' : 'edit';
    }
    if (/o'yin rejim|oyin rejim|gaming mode|pubg rejim/.test(low)) {
      return /chiq|o'chir|yop/.test(low) ? 'standard' : 'gaming';
    }
    if (/dars rejim|kod rejim|study mode|dev mode/.test(low)) {
      return /chiq|o'chir|yop/.test(low) ? 'standard' : 'study';
    }
    if (/tungi rejim|sokin rejim|night mode|stealth/.test(low)) {
      return /chiq|o'chir|yop/.test(low) ? 'standard' : 'night';
    }
    if (/standart rejim|asosiy rejim|oddiy rejim/.test(low)) {
      return 'standard';
    }
    return null;
  }

  function matchMacroByText(text) {
    const low = String(text || '').toLowerCase().trim();
    const macros = (C.getState().macros || []).filter((m) => m.enabled !== false);
    for (const m of macros) {
      const val = String(m.triggerValue || '').toLowerCase().trim();
      if (!val) continue;
      if (m.triggerType === 'phrase' && low === val) return m;
      if (m.triggerType === 'phrase' && low.includes(val)) return m;
      if (m.triggerType === 'contains_or') {
        const kws = val.split(',').map((k) => k.trim()).filter(Boolean);
        if (kws.some((k) => low.includes(k))) return m;
      }
      if (m.triggerType === 'contains_and') {
        const kws = val.split(',').map((k) => k.trim()).filter(Boolean);
        if (kws.length && kws.every((k) => low.includes(k))) return m;
      }
    }
    return null;
  }

  /* -----------------------------------------------------------------
     Real Android Native Command Engine (window.JarvisNative bridge)
     ----------------------------------------------------------------- */
  function hasNativeBridge() {
    return typeof window.JarvisNative !== 'undefined' && window.JarvisNative && typeof window.JarvisNative.launchApp === 'function';
  }

  function tryNativeCommand(prompt) {
    const raw = String(prompt || '').trim();
    const low = raw.toLowerCase();

    // 0. v3.0 Autopilot Permissions & Status
    if (/avtopilot.*(yoq|ruxsat|sozla|och)|accessibility/.test(low)) {
      if (!hasNativeBridge()) return "🤖 Avtopilot faqat **J.A.R.V.I.S. APK v3.0** da ishlaydi.";
      const enabled = typeof window.JarvisNative.isAutopilotEnabled === 'function' && window.JarvisNative.isAutopilotEnabled();
      if (enabled) return "✅ **Avtopilot allaqachon FAOL!** Endi skrenshot, aylantirish, tugma bosish va matn yozish buyruqlarini berishingiz mumkin.";
      window.JarvisNative.openAutopilotSettings();
      return "⚙️ **Maxsus imkoniyatlar (Accessibility)** ochildi! Ro'yxatdan **«J.A.R.V.I.S.»** ni topib yoqing — shunda ekranni boshqarish faollashadi.";
    }

    // 0b. Global System Actions (Screenshot, Home, Back, Recents, Notifications, Quick Settings, Lock)
    if (/skrenshot|screenshot|ekranni rasm/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.globalAction) return "📸 Skrenshot faqat APK v3.0 da ishlaydi.";
      const res = window.JarvisNative.globalAction('screenshot');
      return res.startsWith('OK') ? "📸 **Skrenshot olindi!**" : `⚠️ ${res.replace('ERR: ', '')}`;
    }
    if (/bildirishnoma.*och|xabarlar panel/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.globalAction) return "Faqat APK v3.0 da ishlaydi.";
      const res = window.JarvisNative.globalAction('notifications');
      return res.startsWith('OK') ? "🔔 **Bildirishnomalar paneli ochildi.**" : `⚠️ ${res.replace('ERR: ', '')}`;
    }
    if (/tezkor sozlama/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.globalAction) return "Faqat APK v3.0 da ishlaydi.";
      const res = window.JarvisNative.globalAction('quick_settings');
      return res.startsWith('OK') ? "⚡ **Tezkor sozlamalar ochildi.**" : `⚠️ ${res.replace('ERR: ', '')}`;
    }
    if (/^(uyga qayt|home|bosh ekran)/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.globalAction) return "Faqat APK v3.0 da ishlaydi.";
      const res = window.JarvisNative.globalAction('home');
      return res.startsWith('OK') ? "🏠 **Bosh ekranga qaytildi.**" : `⚠️ ${res.replace('ERR: ', '')}`;
    }
    if (/^(orqaga qayt|orqaga|back)/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.globalAction) return "Faqat APK v3.0 da ishlaydi.";
      const res = window.JarvisNative.globalAction('back');
      return res.startsWith('OK') ? "↩️ **Orqaga qaytildi.**" : `⚠️ ${res.replace('ERR: ', '')}`;
    }
    if (/oxirgi ilova|recent/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.globalAction) return "Faqat APK v3.0 da ishlaydi.";
      const res = window.JarvisNative.globalAction('recents');
      return res.startsWith('OK') ? "🗂 **Oxirgi ilovalar ochildi.**" : `⚠️ ${res.replace('ERR: ', '')}`;
    }
    if (/ekranni qulfla|telefonni qulfla|lock screen/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.globalAction) return "Faqat APK v3.0 da ishlaydi.";
      const res = window.JarvisNative.globalAction('lock');
      return res.startsWith('OK') ? "🔒 **Ekran qulflandi.**" : `⚠️ ${res.replace('ERR: ', '')}`;
    }

    // 0c. Swipe / Scroll
    if (/pastga.*(aylantir|sur|tush)|scroll down/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.scrollScreen) return "Faqat APK v3.0 da ishlaydi.";
      return window.JarvisNative.scrollScreen('down').startsWith('OK') ? "⬇️ **Pastga aylantirildi.**" : "⚠️ Avtopilot ruxsatini yoqing.";
    }
    if (/tepaga.*(aylantir|sur|chiq)|scroll up/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.scrollScreen) return "Faqat APK v3.0 da ishlaydi.";
      return window.JarvisNative.scrollScreen('up').startsWith('OK') ? "⬆️ **Tepaga aylantirildi.**" : "⚠️ Avtopilot ruxsatini yoqing.";
    }
    if (/chapga.*sur|swipe left/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.scrollScreen) return "Faqat APK v3.0 da ishlaydi.";
      return window.JarvisNative.scrollScreen('left').startsWith('OK') ? "⬅️ **Chapga surildi.**" : "⚠️ Avtopilot ruxsatini yoqing.";
    }
    if (/o'ngga.*sur|ongga.*sur|swipe right/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.scrollScreen) return "Faqat APK v3.0 da ishlaydi.";
      return window.JarvisNative.scrollScreen('right').startsWith('OK') ? "➡️ **O'ngga surildi.**" : "⚠️ Avtopilot ruxsatini yoqing.";
    }

    // 0d. Click / Type / Read Screen
    const clickMatch = raw.match(/(?:ekranda|tugma)?\s*['"«]([^'"»]+)['"»]\s*(?:ni|tugmasini)?\s*bos/i)
      || raw.match(/^bos\s+(.+)/i);
    if (clickMatch) {
      if (!hasNativeBridge() || !window.JarvisNative.clickOnScreen) return "Faqat APK v3.0 da ishlaydi.";
      const target = clickMatch[1].trim();
      const res = window.JarvisNative.clickOnScreen(target);
      return res.startsWith('OK') ? `👆 **${res.replace('OK: ', '')}**` : `⚠️ ${res.replace('ERR: ', '')}`;
    }
    const typeMatch = raw.match(/^(?:ekranga yoz|yoz)[:\-]\s*(.+)/i);
    if (typeMatch) {
      if (!hasNativeBridge() || !window.JarvisNative.typeOnScreen) return "Faqat APK v3.0 da ishlaydi.";
      const res = window.JarvisNative.typeOnScreen(typeMatch[1].trim());
      return res.startsWith('OK') ? `⌨️ **${res.replace('OK: ', '')}**` : `⚠️ ${res.replace('ERR: ', '')}`;
    }
    if (/ekranni o'qi|ekranda nima bor|ekran matn/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.getScreenText) return "Faqat APK v3.0 da ishlaydi.";
      const data = C.safeJsonParse(window.JarvisNative.getScreenText(), null);
      if (!data || !data.ok) return `⚠️ ${data?.error || "Avtopilot ruxsatini yoqing."}`;
      return `👁 **Ekran (${data.package || 'ilova'}):**\n` + (data.items || []).slice(0, 18).map((x) => `- ${x}`).join('\n');
    }

    // 0e. SMS, Video Camera, Clipboard & Social Profiles
    const smsMatch = raw.match(/^(?:sms yubor|sms)[:\-]?\s*(\+?[0-9]+)\s*[:\-]\s*(.+)/i);
    if (smsMatch) {
      if (!hasNativeBridge() || !window.JarvisNative.sendSms) return "Faqat APK v3.0 da ishlaydi.";
      const res = window.JarvisNative.sendSms(smsMatch[1], smsMatch[2]);
      return res.startsWith('OK') ? `💬 **${res.replace('OK: ', '')}**` : `⚠️ ${res.replace('ERR: ', '')}`;
    }
    if (/video.*kamera|kamera.*video|syomka/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.openVideoCamera) return "Faqat APK v3.0 da ishlaydi.";
      return window.JarvisNative.openVideoCamera().startsWith('OK') ? "🎥 **Video kamera ochildi.**" : "⚠️ Ochib bo'lmadi.";
    }
    const clipSet = raw.match(/^(?:buferga nusxala|nusxala)[:\-]\s*(.+)/i);
    if (clipSet) {
      if (hasNativeBridge() && window.JarvisNative.setClipboard) {
        window.JarvisNative.setClipboard(clipSet[1].trim());
        return "📋 **Android buferiga nusxalandi.**";
      }
      C.copyText(clipSet[1].trim());
      return "📋 **Nusxalandi.**";
    }
    if (/buferni o'qi|buferda nima/.test(low)) {
      if (!hasNativeBridge() || !window.JarvisNative.getClipboard) return "Faqat APK v3.0 da ishlaydi.";
      const t = window.JarvisNative.getClipboard();
      return t ? `📋 **Buferda:** ${t}` : "📋 Bufer bo'sh.";
    }
    const igProf = raw.match(/instagram.*@([a-zA-Z0-9._]+)/i);
    if (igProf && hasNativeBridge() && window.JarvisNative.openSocialProfile) {
      window.JarvisNative.openSocialProfile('instagram', igProf[1]);
      return `📸 Instagram profil ochildi: **@${igProf[1]}**`;
    }
    const tgProf = raw.match(/telegram.*@([a-zA-Z0-9_]+)/i);
    if (tgProf && hasNativeBridge() && window.JarvisNative.openSocialProfile) {
      window.JarvisNative.openSocialProfile('telegram', tgProf[1]);
      return `✈️ Telegram profil ochildi: **@${tgProf[1]}**`;
    }

    // 1. Flashlight / Torch
    if (/fonar|chiroq|flashlight|torch/.test(low)) {
      const turnOff = /o'chir|ochir|yop|off/.test(low);
      if (!hasNativeBridge()) {
        return "🔦 Fonar boshqaruvi faqat **J.A.R.V.I.S. APK v2.5+** ilovasida ishlaydi.";
      }
      const res = window.JarvisNative.setTorch(!turnOff);
      window.JarvisNative.vibrate(40);
      C.emitEvent('native', turnOff ? 'torch_off' : 'torch_on', res.startsWith('OK') ? 'ok' : 'warn', 0, res);
      return res.startsWith('OK') ? `🔦 **${res.replace('OK: ', '')}**` : `⚠️ ${res.replace('ERR: ', '')}`;
    }

    // 2. Battery / Device Status / RAM
    if (/batareya|zaryad|quvvat|telefon holat|qurilma|ram qancha|xotira qancha/.test(low)) {
      if (!hasNativeBridge()) {
        return "🔋 Qurilma holatini o'qish faqat **J.A.R.V.I.S. APK v2.5+** ilovasida ishlaydi.";
      }
      const data = C.safeJsonParse(window.JarvisNative.getDeviceStatus(), null);
      if (!data || !data.ok) return "⚠️ Qurilma holatini o'qib bo'lmadi.";
      const ch = data.charging ? ' (⚡ zaryadlanmoqda)' : '';
      return [
        `📱 **Telefon Holati (Real Telemetriya):**`,
        `- **Model:** ${data.model} (Android ${data.android})`,
        `- **Batareya:** **${data.batteryPct}%**${ch}`,
        `- **Bo'sh RAM:** **${data.ramAvailMb} MB** / ${data.ramTotalMb} MB`
      ].join('\n');
    }

    // 3. Volume control
    if (/ovoz|volume|tovush/.test(low) && /ko'tar|kotar|baland|oshir|pasaytir|kamaytir|tushir|o'chir|ochir|jim|mute|maks|max/.test(low)) {
      if (!hasNativeBridge()) {
        return "🔊 Ovozni boshqarish faqat **J.A.R.V.I.S. APK v2.5+** ilovasida ishlaydi.";
      }
      let mode = 'up';
      if (/o'chir|ochir|jim|mute/.test(low)) mode = 'mute';
      else if (/pasaytir|kamaytir|tushir/.test(low)) mode = 'down';
      else if (/maks|max/.test(low)) mode = 'max';
      const res = window.JarvisNative.adjustVolume(mode);
      window.JarvisNative.vibrate(30);
      C.emitEvent('native', `volume_${mode}`, res.startsWith('OK') ? 'ok' : 'warn', 0, res);
      return res.startsWith('OK') ? `🔊 **${res.replace('OK: ', '')}**` : `⚠️ ${res.replace('ERR: ', '')}`;
    }

    // 4. Alarm clock
    const alarmMatch = raw.match(/(\d{1,2})[:.\s](\d{2}).*(?:budilnik|uyg'ot|alarm)/i)
      || raw.match(/(?:budilnik|alarm)[^\d]*(\d{1,2})[:.\s](\d{2})/i);
    if (alarmMatch) {
      if (!hasNativeBridge()) {
        return "⏰ Budilnik o'rnatish faqat **J.A.R.V.I.S. APK v2.5+** ilovasida ishlaydi.";
      }
      const h = Number(alarmMatch[1]);
      const m = Number(alarmMatch[2]);
      const res = window.JarvisNative.setAlarm(h, m, "J.A.R.V.I.S. budilnik");
      C.emitEvent('native', 'set_alarm', res.startsWith('OK') ? 'ok' : 'warn', 0, `${h}:${m}`);
      return res.startsWith('OK') ? `⏰ **${res.replace('OK: ', '')}**` : `⚠️ ${res.replace('ERR: ', '')}`;
    }

    // 5. Dial phone number
    const dialMatch = raw.match(/(?:qo'ng'iroq|qongiroq|telefon qil|raqam ter|call)\s*[:\-]?\s*(\+?[0-9\s\-]{5,})/i);
    if (dialMatch) {
      const phone = dialMatch[1].trim();
      if (!hasNativeBridge()) {
        return `📞 Raqam terish uchun: \`tel:${phone.replace(/\s+/g, '')}\``;
      }
      const res = window.JarvisNative.dialNumber(phone);
      C.emitEvent('native', 'dial', res.startsWith('OK') ? 'ok' : 'warn', 0, phone);
      return res.startsWith('OK') ? `📞 **${res.replace('OK: ', '')}**` : `⚠️ ${res.replace('ERR: ', '')}`;
    }

    // 6. Search Google / YouTube
    const ytMatch = raw.match(/youtube(?:'?dan|dan|da)?\s+(.+?)\s*(?:qidir|top|ko'rsat)?$/i);
    if (ytMatch && /qidir|top|ko'rsat/i.test(raw)) {
      const q = ytMatch[1].trim();
      if (hasNativeBridge()) {
        window.JarvisNative.openSearch(q, 'youtube');
        return `▶️ YouTube'da qidirildi: **${q}**`;
      }
      window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, '_blank', 'noopener');
      return `▶️ YouTube qidiruvi ochildi: **${q}**`;
    }
    const gMatch = raw.match(/google(?:'?dan|dan|da)?\s+(.+?)\s*(?:qidir|top)?$/i);
    if (gMatch && /qidir|top/i.test(raw)) {
      const q = gMatch[1].trim();
      if (hasNativeBridge()) {
        window.JarvisNative.openSearch(q, 'google');
        return `🔎 Google'da qidirildi: **${q}**`;
      }
      window.open(`https://www.google.com/search?q=${encodeURIComponent(q)}`, '_blank', 'noopener');
      return `🔎 Google qidiruvi ochildi: **${q}**`;
    }

    // 7. Share text directly to Instagram / Telegram / apps
    const shareMatch = raw.match(/^(?:ulash|share)[:\-]?\s+(.+)/i);
    if (shareMatch) {
      const txt = shareMatch[1].trim();
      if (hasNativeBridge()) {
        window.JarvisNative.shareText(txt);
        return `📤 Android ulashish oynasi ochildi (Instagram/Telegram'ga tashlashingiz mumkin).`;
      }
      return `Ulashish oynasi **J.A.R.V.I.S. APK v2.5+** da ishlaydi.`;
    }

    // 8. List installed apps
    if (/ilovalar.*ro'yxat|o'rnatilgan ilova|ilovalarni ko'rsat/.test(low)) {
      if (!hasNativeBridge()) return "Ilovalar ro'yxatini o'qish faqat APK v2.5+ da ishlaydi.";
      const apps = C.safeJsonParse(window.JarvisNative.listApps(), []) || [];
      if (!apps.length) return "Foydalanuvchi ilovalari topilmadi.";
      return `📦 **Topilgan ilovalar (${apps.length} ta):**\n` + apps.slice(0, 20).map((a) => `- ${a.name}`).join('\n');
    }

    // 9. System settings pages
    if (/(wifi|wi-fi|bluetooth|ekran|yorug|batareya|accessibility|maxsus imkoniyat|sozlama).*och/.test(low)) {
      if (!hasNativeBridge()) return "⚙️ Tizim sozlamalarini ochish faqat APK v2.5+ da ishlaydi.";
      const res = window.JarvisNative.openSystemPage(low);
      C.emitEvent('native', 'open_settings', res.startsWith('OK') ? 'ok' : 'warn', 0, low.slice(0, 40));
      return res.startsWith('OK') ? `⚙️ **${res.replace('OK: ', '')}**` : `⚠️ ${res.replace('ERR: ', '')}`;
    }

    // 10. Launch ANY app by name (Instagram, CapCut, YouTube, Telegram, PUBG, TikTok, Kamera, Galereya...)
    const openMatch = low.match(/(instagram|insta|capcut|youtube|telegram|tiktok|pubg|kamera|camera|galereya|gallery|chrome|whatsapp|spotify|play market|play)(?:\w*)\s*(?:ni)?\s*(?:och|ishga tushir|kir)/i)
      || raw.match(/^(?:och|open|ishga tushir)\s+(.+)/i);
    if (openMatch && !/post.*qo'y|montaj.*qil|tahrir.*qil|boshqarib qil/.test(low)) {
      const target = openMatch[1].trim();
      if (!hasNativeBridge()) {
        return `📲 **${target}** ilovasini ochish uchun **J.A.R.V.I.S. APK v2.5+** ni o'rnating.`;
      }
      const res = window.JarvisNative.launchApp(target);
      window.JarvisNative.vibrate(35);
      C.emitEvent('native', 'launch_app', res.startsWith('OK') ? 'ok' : 'warn', 0, target);
      return res.startsWith('OK') ? `📲 **${res.replace('OK: ', '')}**` : `⚠️ ${res.replace('ERR: ', '')}`;
    }

    // 11. Honest cross-app autonomous request handler (e.g., Instagram + CapCut auto-post)
    if (/(instagram|capcut|tiktok|telegram).*?(post|joyla|qo'y|qoy|montaj|o'zgartir|boshqar)|telefonimni boshqar/.test(low)) {
      if (hasNativeBridge()) {
        if (/instagram/.test(low)) window.JarvisNative.launchApp('instagram');
      }
      return [
        `ℹ️ **Rostini aytganda, Ozod:**`,
        `Android xavfsizlik qoidalari sababli men **Instagram yoki CapCut ichiga kirib**, tugmalarni o'zim bosib video tanlab, tahrirlab va avto-post joylay olmayman *(buning uchun maxsus AccessibilityService + server/API kerak)*.`,
        `\n**Lekin hozirning o'zida bajara oladigan REAL buyruqlarim:**`,
        `- \`Instagramni och\` / \`CapCutni och\` / \`Telegramni och\` / \`PUBGni och\``,
        `- \`Fonarni yoq\` / \`Fonarni o'chir\``,
        `- \`Batareya qancha\` (real %, RAM, model)`,
        `- \`Ovozni ko'tar\` / \`pasaytir\` / \`o'chir\``,
        `- \`07:30 ga budilnik qo'y\``,
        `- \`YouTube'dan phonk edit qidir\``,
        `- \`Ulash: mening caption matnim\``,
        `\n💡 **Erkin AI muloqot uchun:** **Tizim → AI API** bo'limida **Google Gemini** (bepul kalit: \`aistudio.google.com\`) ulang!`
      ].join('\n');
    }

    return null;
  }

  /* -----------------------------------------------------------------
     Smart Deterministic Uzbek Fallback Engine
     ----------------------------------------------------------------- */
  function runOfflineFallback(prompt) {
    const s = C.getState();
    const low = String(prompt || '').toLowerCase().trim();
    const openTasks = (s.tasks || []).filter((t) => !t.done);
    const sum = computeAnalyticsSummary();

    // First check REAL native Android commands!
    const nativeReply = tryNativeCommand(prompt);
    if (nativeReply) return nativeReply;

    // Quick task creation
    const taskMatch = prompt.match(/^(?:vazifa qo'sh|vazifa qosh|task)[:\-]?\s+(.+)/i);
    if (taskMatch) {
      const title = taskMatch[1].trim();
      s.tasks.unshift({
        id: C.uid('tsk'),
        title,
        category: s.mode === 'edit' ? 'Montaj' : s.mode === 'study' ? 'Maktab/BSB' : 'Umumiy',
        priority: "O'rta",
        due: C.todayISO(0),
        done: false,
        createdAt: new Date().toISOString()
      });
      C.saveState();
      C.emitEvent('ai', 'auto_create_task', 'ok', 0, title);
      return `✅ Vazifa qo'shildi: **${title}**`;
    }

    // Quick note creation
    const noteMatch = prompt.match(/^(?:qayd saqla|qayd qo'sh|note)[:\-]?\s+(.+)/i);
    if (noteMatch) {
      const body = noteMatch[1].trim();
      s.notes.unshift({
        id: C.uid('note'),
        title: body.slice(0, 42),
        tag: s.mode,
        content: body,
        createdAt: new Date().toISOString()
      });
      C.saveState();
      C.emitEvent('ai', 'auto_create_note', 'ok', 0, body.slice(0, 60));
      return `📝 Qaydlarga saqlandi: **${body.slice(0, 60)}**`;
    }

    // Video ideas
    if (/g'oya|goya|video|reels|shorts|kontent/.test(low)) {
      const concepts = generateVideoConceptsLocal();
      return concepts.map((c) => `### ${c.title}\n- **Hook:** ${c.hook}\n- **Tuzilma:** ${c.pacing}\n- **SFX:** ${c.audio}\n- **Caption:** ${c.caption}`).join('\n\n');
    }

    // Briefing / status
    if (/brifing|holat|status|statistika|analitika/.test(low)) {
      const mode = C.getModeMeta(s.mode);
      const topTaskText = openTasks.slice(0, 3).map((t) => `- [${t.priority}] ${t.title}`).join('\n') || '- Barcha vazifalar bajarilgan 🎉';
      return [
        `📊 **J.A.R.V.I.S. Tizim Brifingi (${s.settings.userName || 'Ozod'})**`,
        `- **Faol rejim:** ${mode.name}`,
        `- **Jami auditoriya:** ${C.formatNumber(sum.totalAudience)} (Eng yaxshi platforma: ${sum.bestPlatform})`,
        `- **O'rtacha jalb qilish (ER):** ${sum.avgEngagement}% | **Retention:** ${sum.avgRetention}%`,
        `- **Faol xotira konteksti:** ${getActiveMemories().length} ta element`,
        `\n**Ochiq vazifalar (${openTasks.length} ta):**\n${topTaskText}`
      ].join('\n');
    }

    // Greeting
    if (/^(salom|assalomu|qalay|hayrli|xayrli)/.test(low)) {
      const mode = C.getModeMeta(s.mode);
      return `Salom, **${s.settings.userName || 'Ozod'}**! Hozir **${mode.name}** faol. Sizda **${openTasks.length}** ta ochiq vazifa va **${getActiveMemories().length}** ta faol xotira konteksti mavjud. Qanday buyruq berasiz?`;
    }

    // Time / date
    if (/soat|vaqt|bugun|sana/.test(low)) {
      return `🕒 Hozir soat **${new Date().toTimeString().slice(0, 5)}**, sana: **${C.formatDateUz(new Date().toISOString())}**.`;
    }

    // Coding / BSB help
    if (/kod|python|html|css|js|javascript|sqlite|bsb|chsb/.test(low)) {
      return [
        `💻 **Texnik maslahat (${s.mode === 'study' ? 'Dars & Kod rejimi' : 'Oflayn dvigatel'}):**`,
        `So'rovingiz bo'yicha to'liq API javobi uchun **Tizim → AI API** bo'limida kalit kiritishingiz mumkin.`,
        `Hozircha **Vositalar → Rejimlar Markazi → Dars & Kod** bo'limidagi jonli HTML/CSS sinov oynasi va **Xotira → Promptlar Ombori**dagi **BSB/CHSB** hamda **Kod Debug** shablonlaridan foydalanishingiz mumkin.`,
        `\`${prompt.slice(0, 80)}\` bo'yicha qadam: 1) maqsadni kichik funksiyalarga bo'ling, 2) kirish/chiqishni tekshiring, 3) natijani sinang.`
      ].join('\n');
    }

    // Helpful command guide (never a dead "qayd etildi" reply!)
    return [
      `🤖 Hozir **Oflayn dvigatel** ishlayapti (*erkin AI suhbat uchun **Tizim → AI API** da bepul Gemini kalit ulang*).`,
      `\n**Hozir bajaradigan REAL buyruqlarim:**`,
      `- \`Instagramni och\` / \`CapCutni och\` / \`YouTubeni och\` / \`PUBGni och\``,
      `- \`Fonarni yoq\` / \`Fonarni o'chir\` / \`Ovozni ko'tar\``,
      `- \`Batareya qancha\` / \`07:30 ga budilnik qo'y\``,
      `- \`YouTube'dan edit qidir\` / \`Google'dan ... qidir\``,
      `- \`Montaj rejimini yoq\` / \`O'yin rejimiga o't\``,
      `- \`Vazifa qo'sh: ...\` / \`Qayd saqla: ...\` / \`15 daqiqa taymer\``,
      `- \`Ertalabki brifing\` / \`Keyingi video uchun g'oya ber\``
    ].join('\n');
  }

  /* -----------------------------------------------------------------
     Main AI Entry Point (API with graceful fallback)
     ----------------------------------------------------------------- */
  async function generateReply(userPrompt, history = []) {
    const start = performance.now();
    const s = C.getState();
    const provider = s.settings.provider || 'offline';
    const apiKey = (s.settings.apiKey || '').trim();

    // Always run real Android native actions immediately if matched
    const nativeHit = tryNativeCommand(userPrompt);
    if (nativeHit) {
      return { text: nativeHit, engine: hasNativeBridge() ? 'android-native' : 'offline', fallback: false };
    }

    if (provider !== 'offline' && apiKey && navigator.onLine) {
      try {
        const sysPrompt = buildSystemPrompt();
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 16000);

        let replyText = '';
        if (provider === 'openai') {
          const endpoint = (s.settings.endpoint || 'https://api.openai.com/v1/chat/completions').trim();
          const messages = [
            { role: 'system', content: sysPrompt },
            ...history.slice(-8).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') })),
            { role: 'user', content: String(userPrompt) }
          ];
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`
            },
            body: JSON.stringify({
              model: (s.settings.model || 'gpt-4o-mini').trim(),
              messages,
              temperature: 0.7
            }),
            signal: controller.signal
          });
          clearTimeout(timeout);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          replyText = data?.choices?.[0]?.message?.content?.trim() || '';
        } else if (provider === 'gemini') {
          const model = encodeURIComponent((s.settings.model || 'gemini-2.0-flash').trim());
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const contents = [
            ...history.slice(-8).map((m) => ({
              role: m.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: String(m.content || '') }]
            })),
            { role: 'user', parts: [{ text: String(userPrompt) }] }
          ];
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: sysPrompt }] },
              contents
            }),
            signal: controller.signal
          });
          clearTimeout(timeout);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          replyText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
        }

        if (replyText) {
          const ms = performance.now() - start;
          C.emitEvent('ai', `reply_${provider}`, 'ok', ms, userPrompt.slice(0, 60));
          return { text: replyText, engine: provider, fallback: false };
        }
        throw new Error("Bo'sh javob");
      } catch (err) {
        const ms = performance.now() - start;
        C.emitEvent('ai', `api_fallback_${provider}`, 'warn', ms, err.message || 'error');
        const local = runOfflineFallback(userPrompt);
        return {
          text: `${local}\n\n*(API ulanmadi: ${err.message || 'xatolik'}. Oflayn aqlli dvigatel ishlatildi.)*`,
          engine: 'offline-fallback',
          fallback: true
        };
      }
    }

    const text = runOfflineFallback(userPrompt);
    const ms = performance.now() - start;
    C.emitEvent('ai', 'reply_offline', 'ok', ms, userPrompt.slice(0, 60));
    return { text, engine: 'offline', fallback: false };
  }

  async function testApiConnection() {
    const s = C.getState();
    const provider = s.settings.provider;
    const apiKey = (s.settings.apiKey || '').trim();
    if (provider === 'offline') {
      return { ok: true, message: "Oflayn aqlli dvigatel faol va API kalitsiz ishlaydi." };
    }
    if (!apiKey) {
      return { ok: false, message: "API kalit kiritilmagan." };
    }
    if (!navigator.onLine) {
      return { ok: false, message: "Qurilma oflayn holatda." };
    }
    const start = performance.now();
    const res = await generateReply("Faqat 'OK' deb javob ber.", []);
    const ms = Math.round(performance.now() - start);
    if (res.fallback) {
      return { ok: false, message: `API sinovi muvaffaqiyatsiz (${ms}ms). Oflayn zaxira ishga tushdi.` };
    }
    return { ok: true, message: `${provider.toUpperCase()} ulanishi muvaffaqiyatli! (${ms}ms)` };
  }

  window.JarvisAI = {
    getActiveMemories,
    buildSystemPrompt,
    getVoicesList,
    findBestVoice,
    speakUz,
    stopSpeaking,
    startVoiceInput,
    computeAnalyticsSummary,
    generateVideoConceptsLocal,
    generateHooksLocal,
    detectModeCommand,
    matchMacroByText,
    hasNativeBridge,
    tryNativeCommand,
    generateReply,
    testApiConnection
  };
})();
