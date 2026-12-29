/* =====================================================================
   J.A.R.V.I.S. v2 — Main Application Controller
   Connects HUD, Chat, Memory/Prompt Vault, Lab Suites, Command Palette,
   Diagnostics, Backup Studio, Timers & Service Worker
   ===================================================================== */
(function () {
  'use strict';

  const C = window.JarvisCore;
  const AI = window.JarvisAI;
  const S = window.JarvisSuites;

  let activeView = 'hud';
  let activeMemoryTab = 'memories';
  let activeLabTab = 'radar';
  let taskFilter = 'ALL';
  let promptCategory = 'ALL';
  let pendingSnapshot = null;

  // Global countdown timer state
  let timerState = { label: '', totalSec: 0, remainingSec: 0, running: false, intervalId: null };

  /* -----------------------------------------------------------------
     Navigation
     ----------------------------------------------------------------- */
  function switchView(viewId) {
    activeView = viewId;
    document.querySelectorAll('.view').forEach((el) => el.classList.toggle('active', el.id === `view-${viewId}`));
    document.querySelectorAll('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === viewId));

    if (viewId === 'hud') renderHud();
    if (viewId === 'chat') renderChat();
    if (viewId === 'memory') renderMemorySection();
    if (viewId === 'lab') renderLabSection();
    if (viewId === 'settings') renderSettingsAndDiagnostics();
  }

  function switchMemoryTab(tabId) {
    activeMemoryTab = tabId;
    document.querySelectorAll('[data-memory-tab]').forEach((b) => {
      if (b.classList.contains('subtab')) b.classList.toggle('active', b.dataset.memoryTab === tabId);
    });
    document.querySelectorAll('#view-memory .subview').forEach((sv) => {
      sv.classList.toggle('active', sv.id === `mem-tab-${tabId}`);
    });
    renderMemorySection();
  }

  function switchLabTab(tabId) {
    activeLabTab = tabId;
    document.querySelectorAll('[data-lab-tab]').forEach((b) => {
      if (b.classList.contains('subtab')) b.classList.toggle('active', b.dataset.labTab === tabId);
    });
    document.querySelectorAll('#view-lab .subview').forEach((sv) => {
      sv.classList.toggle('active', sv.id === `lab-tab-${tabId}`);
    });
    renderLabSection();
  }

  function renderLabSection() {
    if (activeLabTab === 'radar') S.renderRadar();
    if (activeLabTab === 'modes') S.renderModes();
    if (activeLabTab === 'macros') S.renderMacros();
  }

  function renderMemorySection() {
    if (activeMemoryTab === 'memories') renderMemories();
    if (activeMemoryTab === 'tasks') renderTasks();
    if (activeMemoryTab === 'notes') renderNotes();
    if (activeMemoryTab === 'prompts') renderPromptVault();
  }

  /* -----------------------------------------------------------------
     Global Countdown Timer
     ----------------------------------------------------------------- */
  function startTimer(label, minutes) {
    const mins = Math.max(1, Number(minutes) || 1);
    stopTimer(true);
    timerState = {
      label: label || 'Taymer',
      totalSec: mins * 60,
      remainingSec: mins * 60,
      running: true,
      intervalId: null
    };
    timerState.intervalId = setInterval(() => {
      if (!timerState.running) return;
      timerState.remainingSec--;
      updateTimerBar();
      if (timerState.remainingSec <= 0) {
        const doneLabel = timerState.label;
        stopTimer(true);
        C.showToast(`⏰ Taymer tugadi: ${doneLabel}!`, 'ok', 5000);
        AI.speakUz(`${doneLabel} taymeri tugadi!`);
        C.emitEvent('timer', 'completed', 'ok', 0, doneLabel);
      }
    }, 1000);
    updateTimerBar();
    C.emitEvent('timer', 'started', 'ok', 0, `${label} (${mins} daq)`);
    C.showToast(`⏱ ${label}: ${mins} daqiqa boshlandi.`, 'info');
  }

  function toggleTimer() {
    if (timerState.totalSec <= 0) return;
    timerState.running = !timerState.running;
    updateTimerBar();
  }

  function stopTimer(silent = false) {
    if (timerState.intervalId) clearInterval(timerState.intervalId);
    timerState = { label: '', totalSec: 0, remainingSec: 0, running: false, intervalId: null };
    updateTimerBar();
    if (!silent) C.showToast("Taymer to'xtatildi.", 'info');
  }

  function updateTimerBar() {
    const bar = document.getElementById('activeTimerBar');
    if (!bar) return;
    if (timerState.totalSec <= 0) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const m = Math.floor(Math.max(0, timerState.remainingSec) / 60);
    const s = Math.max(0, timerState.remainingSec) % 60;
    document.getElementById('activeTimerLabel').textContent = timerState.label;
    document.getElementById('activeTimerDisplay').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    document.getElementById('btnToggleTimer').textContent = timerState.running ? 'Pauza' : 'Davom';
  }

  /* -----------------------------------------------------------------
     Smart Command Router (Voice / HUD Bar / Chat)
     ----------------------------------------------------------------- */
  async function processUserPrompt(rawText, goToChat = true) {
    const text = String(rawText || '').trim();
    if (!text) return;
    const s = C.getState();

    // 1. Check direct timer command
    const timerMatch = text.match(/(\d+)\s*(?:daqiqa|min|minut)\s*(?:taymer|timer)/i) || text.match(/(?:taymer|timer)\s*(\d+)/i);
    if (timerMatch) {
      startTimer('Tezkor Taymer', Number(timerMatch[1]));
    }

    // 2. Check mode switch voice/text command
    const targetMode = AI.detectModeCommand(text);
    if (targetMode) {
      S.setMode(targetMode, true);
      const mMeta = C.getModeMeta(targetMode);
      C.showToast(`${mMeta.icon} ${mMeta.name} yoqildi!`, 'ok');
      if (s.settings.autoSpeak || !goToChat) AI.speakUz(`${mMeta.name} yoqildi.`);
      if (!goToChat) { renderHud(); return; }
    }

    // 3. Check Macro trigger match
    const matchedMacro = AI.matchMacroByText(text);
    if (matchedMacro && !targetMode) {
      C.showToast(`⚡ Makros topildi: ${matchedMacro.name}`, 'info');
      await S.executeMacro(matchedMacro, false);
      if (!goToChat) { renderHud(); return; }
    }

    // 4. Push to Chat & call AI Engine
    s.chat.push({
      id: C.uid('msg'),
      role: 'user',
      content: text,
      timestamp: new Date().toISOString()
    });
    C.saveState();
    if (goToChat && activeView !== 'chat') switchView('chat');
    renderChat();

    const reactorLabel = document.getElementById('reactorStateLabel');
    if (reactorLabel) reactorLabel.textContent = 'FIKR...';

    const reply = await AI.generateReply(text, s.chat.slice(0, -1));
    s.chat.push({
      id: C.uid('msg'),
      role: 'assistant',
      content: reply.text,
      timestamp: new Date().toISOString(),
      engine: reply.engine
    });
    C.saveState();

    if (reactorLabel) reactorLabel.textContent = 'TAYYOR';
    if (s.settings.autoSpeak) AI.speakUz(reply.text);
    renderChat();
    renderHud();
  }

  /* -----------------------------------------------------------------
     CORE HUD Renderer
     ----------------------------------------------------------------- */
  function updateTopbarAndClock() {
    const s = C.getState();
    const meta = C.getModeMeta(s.mode);
    document.documentElement.setAttribute('data-mode', meta.id);

    const sub = document.getElementById('topbarModeLabel');
    if (sub) sub.textContent = `${meta.name} · ${s.settings.userName || 'Ozod'} AI OS`;

    const netChip = document.getElementById('netStatusChip');
    const netText = document.getElementById('netStatusText');
    if (netChip && netText) {
      const online = navigator.onLine;
      netChip.classList.toggle('online', online);
      netChip.classList.toggle('offline', !online);
      netText.textContent = online ? 'Onlayn' : 'Oflayn';
    }

    const quietBtn = document.getElementById('btnQuietBadge');
    if (quietBtn) quietBtn.hidden = !(s.mode === 'night' || C.isNightQuietNow());

    const clockEl = document.getElementById('hudClockText');
    const dateEl = document.getElementById('hudDateText');
    if (clockEl) clockEl.textContent = new Date().toTimeString().slice(0, 8);
    if (dateEl) dateEl.textContent = C.formatDateUz(new Date().toISOString()).toUpperCase();
  }

  function renderHud() {
    const s = C.getState();
    const meta = C.getModeMeta(s.mode);
    const activeMems = AI.getActiveMemories().length;
    const openTasks = (s.tasks || []).filter((t) => !t.done);
    const sum = AI.computeAnalyticsSummary();

    const greetEl = document.getElementById('hudGreeting');
    const hr = new Date().getHours();
    const period = hr < 12 ? 'Xayrli tong' : hr < 18 ? 'Xayrli kun' : 'Xayrli kech';
    if (greetEl) greetEl.textContent = `${period}, ${s.settings.userName || 'Ozod'}. Tizim tayyor.`;

    const sumEl = document.getElementById('hudModeSummary');
    if (sumEl) sumEl.textContent = meta.summary;

    const pillsEl = document.getElementById('hudStatusPills');
    if (pillsEl) {
      pillsEl.innerHTML = `
        <span class="badge-cyan">${meta.icon} ${C.escapeHtml(meta.short)}</span>
        <span class="badge-gold">Xotira: ${activeMems} faol</span>
        <span class="badge-ok">Ochiq vazifa: ${openTasks.length}</span>
        <span class="badge-cyan">Auditoriya: ${C.formatNumber(sum.totalAudience)}</span>
      `;
    }

    const modeStrip = document.getElementById('hudModeStrip');
    if (modeStrip) {
      modeStrip.innerHTML = C.MODES_META.map((m) => `
        <button class="mode-chip ${s.mode === m.id ? 'active' : ''}" data-hud-mode="${m.id}" type="button">
          <span class="mode-icon">${m.icon}</span>
          <span>
            <span class="mode-name">${C.escapeHtml(m.short)}</span>
            <span class="mode-desc">${C.escapeHtml(m.desc)}</span>
          </span>
        </button>
      `).join('');
      modeStrip.querySelectorAll('[data-hud-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          S.setMode(btn.dataset.hudMode, true);
          C.showToast(`${C.getModeMeta(btn.dataset.hudMode).name} yoqildi.`, 'ok');
          renderHud();
        });
      });
    }

    // v3.0 Autopilot Control Deck
    const apBadge = document.getElementById('autopilotStatusBadge');
    const apEnableBtn = document.getElementById('btnEnableAutopilot');
    const apGrid = document.getElementById('hudAutopilotGrid');
    const hasNative = AI.hasNativeBridge && AI.hasNativeBridge();
    const apOn = hasNative && typeof window.JarvisNative.isAutopilotEnabled === 'function' && window.JarvisNative.isAutopilotEnabled();
    if (apBadge) {
      apBadge.className = apOn ? 'badge-ok' : (hasNative ? 'badge-gold' : 'badge-cyan');
      apBadge.textContent = apOn ? 'Avtopilot: FAOL ✅' : (hasNative ? "Ruxsat kutilmoqda" : 'APK da faollashadi');
    }
    if (apEnableBtn) {
      apEnableBtn.hidden = Boolean(apOn);
      apEnableBtn.onclick = () => {
        if (hasNative && window.JarvisNative.openAutopilotSettings) {
          window.JarvisNative.openAutopilotSettings();
          C.showToast("Ro'yxatdan J.A.R.V.I.S. ni yoqing!", 'info', 4000);
        } else {
          C.showToast('Avtopilot faqat J.A.R.V.I.S. APK v3.0 da ishlaydi.', 'warn');
        }
      };
    }
    if (apGrid) {
      const tiles = [
        { icon: '📸', name: 'Instagram', desc: 'Ilovani ochish', cmd: 'Instagramni och' },
        { icon: '🎬', name: 'CapCut', desc: 'Montaj ochish', cmd: 'CapCutni och' },
        { icon: '✈️', name: 'Telegram', desc: 'Ilovani ochish', cmd: 'Telegramni och' },
        { icon: '▶️', name: 'YouTube', desc: 'Ilovani ochish', cmd: 'YouTubeni och' },
        { icon: '🎮', name: 'PUBG', desc: "O'yinni ochish", cmd: 'PUBGni och' },
        { icon: '🔦', name: 'Fonar Yoq', desc: 'Chiroqni yoq', cmd: 'Fonarni yoq' },
        { icon: '🌑', name: "Fonar O'ch", desc: "Chiroqni o'ch", cmd: "Fonarni o'chir" },
        { icon: '🖼', name: 'Skrenshot', desc: 'Ekranni rasmga', cmd: 'Skrenshot ol' },
        { icon: '🔋', name: 'Batareya', desc: 'Real % va RAM', cmd: 'Batareya qancha' },
        { icon: '🔊', name: 'Ovoz +', desc: 'Balandroq', cmd: "Ovozni ko'tar" },
        { icon: '🎥', name: 'Video Kam', desc: 'Syomka start', cmd: 'Video kamera' },
        { icon: '🔔', name: 'Bildirishnoma', desc: 'Panelni och', cmd: 'Bildirishnomalarni och' }
      ];
      apGrid.innerHTML = tiles.map((t, i) => `
        <button class="mode-chip" data-ap-idx="${i}" type="button">
          <span class="mode-icon">${t.icon}</span>
          <span>
            <span class="mode-name">${C.escapeHtml(t.name)}</span>
            <span class="mode-desc">${C.escapeHtml(t.desc)}</span>
          </span>
        </button>
      `).join('');
      apGrid.querySelectorAll('[data-ap-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tile = tiles[Number(btn.dataset.apIdx)];
          if (!tile) return;
          const reply = AI.tryNativeCommand(tile.cmd);
          if (reply) C.showToast(reply.replace(/[*`]/g, ''), 'ok', 3200);
          else processUserPrompt(tile.cmd, false);
        });
      });
    }

    const tasksEl = document.getElementById('hudTasksList');
    if (tasksEl) {
      const top = openTasks.slice(0, 4);
      tasksEl.innerHTML = top.length
        ? top.map((t) => `
          <div class="telemetry-row">
            <label class="checkbox-row" style="flex:1;min-width:0">
              <input type="checkbox" data-hud-task="${t.id}" />
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${C.escapeHtml(t.title)}</span>
            </label>
            <span class="${t.priority === 'Yuqori' ? 'badge-danger' : 'badge-cyan'}">${C.escapeHtml(t.priority)}</span>
          </div>
        `).join('')
        : '<div class="empty-state">Barcha vazifalar bajarilgan! 🎉</div>';
      tasksEl.querySelectorAll('[data-hud-task]').forEach((chk) => {
        chk.addEventListener('change', () => {
          const item = s.tasks.find((x) => x.id === chk.dataset.hudTask);
          if (item) {
            item.done = true;
            C.saveState();
            C.emitEvent('tasks', 'completed', 'ok', 0, item.title);
            C.showToast('Vazifa bajarildi!', 'ok');
            renderHud();
          }
        });
      });
    }

    const macGrid = document.getElementById('hudMacrosGrid');
    if (macGrid) {
      const quickMacs = (s.macros || []).filter((m) => m.enabled !== false).slice(0, 4);
      macGrid.innerHTML = quickMacs.length
        ? quickMacs.map((m) => `
          <button class="macro-mini-btn" type="button" data-hud-mac="${m.id}">
            <strong>▶ ${C.escapeHtml(m.name)}</strong>
            <span>${(m.steps || []).length} bosqich</span>
          </button>
        `).join('')
        : '<div class="empty-state">Faol makros yo\'q.</div>';
      macGrid.querySelectorAll('[data-hud-mac]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const m = s.macros.find((x) => x.id === btn.dataset.hudMac);
          if (m) S.executeMacro(m, false);
        });
      });
    }

    const telEl = document.getElementById('hudTelemetryFeed');
    if (telEl) {
      const recent = (s.telemetry || []).slice(0, 5);
      telEl.innerHTML = recent.length
        ? recent.map((ev) => `
          <div class="telemetry-row">
            <span><span class="badge-${ev.status === 'err' ? 'danger' : ev.status === 'warn' ? 'gold' : 'ok'}">${C.escapeHtml(ev.module)}</span> ${C.escapeHtml(ev.action)}</span>
            <span class="muted-xs">${C.formatClockTime(ev.timestamp)}</span>
          </div>
        `).join('')
        : '<div class="empty-state">Hali telemetriya yozuvi yo\'q.</div>';
    }
  }

  /* -----------------------------------------------------------------
     CHAT Renderer
     ----------------------------------------------------------------- */
  function renderChat() {
    const s = C.getState();
    const box = document.getElementById('chatMessages');
    if (!box) return;

    const engBadge = document.getElementById('chatEngineBadge');
    if (engBadge) {
      engBadge.textContent = s.settings.provider !== 'offline' && s.settings.apiKey
        ? `${s.settings.provider.toUpperCase()} (${s.settings.model})`
        : "Oflayn aqlli dvigatel (O'zbek)";
    }
    const ctxCount = document.getElementById('chatContextCount');
    if (ctxCount) ctxCount.textContent = String(AI.getActiveMemories().length);
    const ttsEl = document.getElementById('chatTtsState');
    if (ttsEl) ttsEl.textContent = s.settings.autoSpeak ? 'Yoqiq' : "O'chiq";

    box.innerHTML = (s.chat || []).map((m) => `
      <div class="msg ${m.role === 'user' ? 'user' : 'assistant'}">
        <div>${C.sanitizeMarkdown(m.content)}</div>
        <div class="msg-meta">
          <span>${C.formatClockTime(m.timestamp)}${m.engine ? ` · ${C.escapeHtml(m.engine)}` : ''}</span>
          ${m.role === 'assistant' ? `
            <span class="btn-row-tight">
              <button class="btn-xs" type="button" data-msg-speak="${m.id}">🔊</button>
              <button class="btn-xs" type="button" data-msg-copy="${m.id}">Nusxa</button>
            </span>
          ` : ''}
        </div>
      </div>
    `).join('');

    box.querySelectorAll('[data-msg-speak]').forEach((b) => {
      b.addEventListener('click', () => {
        const msg = s.chat.find((x) => x.id === b.dataset.msgSpeak);
        if (msg) {
          const r = AI.speakUz(msg.content, { full: true });
          if (!r.ok) C.showToast(r.reason, 'warn');
        }
      });
    });
    box.querySelectorAll('[data-msg-copy]').forEach((b) => {
      b.addEventListener('click', async () => {
        const msg = s.chat.find((x) => x.id === b.dataset.msgCopy);
        if (msg && await C.copyText(msg.content)) C.showToast('Nusxalandi!', 'ok');
      });
    });
    box.scrollTop = box.scrollHeight;
  }

  /* -----------------------------------------------------------------
     MEMORY INSPECTOR, TASKS, NOTES & PROMPT VAULT
     ----------------------------------------------------------------- */
  function renderMemories() {
    const s = C.getState();
    const listEl = document.getElementById('memoryList');
    const badgeEl = document.getElementById('activeContextBadge');
    if (!listEl) return;

    const q = (document.getElementById('memSearch')?.value || '').toLowerCase().trim();
    const f = document.getElementById('memFilter')?.value || 'ALL';
    const activeCount = (s.memories || []).filter((m) => m.useInContext !== false).length;
    if (badgeEl) badgeEl.textContent = `${activeCount} faol`;

    let items = (s.memories || []).slice();
    if (f === 'ACTIVE') items = items.filter((m) => m.useInContext !== false);
    if (f === 'INACTIVE') items = items.filter((m) => m.useInContext === false);
    if (q) {
      items = items.filter((m) =>
        `${m.title} ${m.content} ${m.category} ${(m.tags || []).join(' ')}`.toLowerCase().includes(q)
      );
    }

    listEl.innerHTML = items.length
      ? items.map((m) => `
        <div class="item-card">
          <div class="item-top">
            <div>
              <div class="item-title">${C.escapeHtml(m.title)}</div>
              <div class="item-meta">
                <span class="badge-cyan">${C.escapeHtml(m.category)}</span>
                <span class="badge-gold">${'★'.repeat(Math.min(5, Math.max(1, Number(m.importance) || 3)))}</span>
                ${(m.tags || []).map((t) => `<code>#${C.escapeHtml(t)}</code>`).join(' ')}
              </div>
            </div>
            <button class="btn-xs danger" data-del-mem="${m.id}" type="button">O'chir</button>
          </div>
          <div class="item-body">${C.escapeHtml(m.content)}</div>
          <label class="checkbox-row">
            <input type="checkbox" data-ctx-mem="${m.id}" ${m.useInContext !== false ? 'checked' : ''} />
            <span class="muted-xs">AI kontekstda ishlatish</span>
          </label>
        </div>
      `).join('')
      : '<div class="empty-state">Filtrga mos xotira topilmadi.</div>';

    listEl.querySelectorAll('[data-ctx-mem]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const mem = s.memories.find((x) => x.id === chk.dataset.ctxMem);
        if (mem) mem.useInContext = chk.checked;
        C.saveState();
        C.emitEvent('memory', 'context_toggle', 'ok', 0, `${mem?.title}: ${chk.checked}`);
        renderMemories();
      });
    });
    listEl.querySelectorAll('[data-del-mem]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.memories = s.memories.filter((x) => x.id !== btn.dataset.delMem);
        C.saveState();
        renderMemories();
        renderHud();
      });
    });
  }

  function renderTasks() {
    const s = C.getState();
    const listEl = document.getElementById('tasksList');
    if (!listEl) return;
    let items = (s.tasks || []).slice();
    if (taskFilter === 'OPEN') items = items.filter((t) => !t.done);
    else if (taskFilter === 'DONE') items = items.filter((t) => t.done);
    else if (taskFilter !== 'ALL') items = items.filter((t) => t.category === taskFilter);

    listEl.innerHTML = items.length
      ? items.map((t) => `
        <div class="item-card">
          <div class="item-top">
            <label class="checkbox-row" style="flex:1">
              <input type="checkbox" data-toggle-task="${t.id}" ${t.done ? 'checked' : ''} />
              <span class="item-title ${t.done ? 'done' : ''}">${C.escapeHtml(t.title)}</span>
            </label>
            <button class="btn-xs danger" data-del-task="${t.id}" type="button">✕</button>
          </div>
          <div class="item-meta">
            <span class="badge-cyan">${C.escapeHtml(t.category)}</span>
            <span class="badge-${t.priority === 'Yuqori' ? 'danger' : t.priority === 'Past' ? 'ok' : 'gold'}">${C.escapeHtml(t.priority)}</span>
            <span>Muddat: ${C.escapeHtml(t.due || '—')}</span>
          </div>
        </div>
      `).join('')
      : '<div class="empty-state">Bu bo\'limda vazifa yo\'q.</div>';

    listEl.querySelectorAll('[data-toggle-task]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const t = s.tasks.find((x) => x.id === chk.dataset.toggleTask);
        if (t) t.done = chk.checked;
        C.saveState();
        renderTasks();
        renderHud();
      });
    });
    listEl.querySelectorAll('[data-del-task]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.tasks = s.tasks.filter((x) => x.id !== btn.dataset.delTask);
        C.saveState();
        renderTasks();
        renderHud();
      });
    });
  }

  function renderNotes() {
    const s = C.getState();
    const listEl = document.getElementById('notesList');
    if (!listEl) return;
    const q = (document.getElementById('noteSearch')?.value || '').toLowerCase().trim();
    const items = (s.notes || []).filter((n) => !q || `${n.title} ${n.tag} ${n.content}`.toLowerCase().includes(q));
    listEl.innerHTML = items.length
      ? items.map((n) => `
        <div class="item-card">
          <div class="item-top">
            <div>
              <div class="item-title">${C.escapeHtml(n.title)}</div>
              <div class="item-meta">
                ${n.tag ? `<span class="badge-gold">#${C.escapeHtml(n.tag)}</span>` : ''}
                <span>${C.formatDateUz(n.createdAt)}</span>
              </div>
            </div>
            <div class="btn-row-tight">
              <button class="btn-xs" data-copy-note="${n.id}" type="button">Nusxa</button>
              <button class="btn-xs danger" data-del-note="${n.id}" type="button">✕</button>
            </div>
          </div>
          <div class="item-body">${C.escapeHtml(n.content)}</div>
        </div>
      `).join('')
      : '<div class="empty-state">Qaydlar topilmadi.</div>';

    listEl.querySelectorAll('[data-copy-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const n = s.notes.find((x) => x.id === btn.dataset.copyNote);
        if (n && await C.copyText(`${n.title}\n${n.content}`)) C.showToast('Qayd nusxalandi!', 'ok');
      });
    });
    listEl.querySelectorAll('[data-del-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.notes = s.notes.filter((x) => x.id !== btn.dataset.delNote);
        C.saveState();
        renderNotes();
      });
    });
  }

  function extractPromptVars(tpl) {
    const vars = [];
    const re = /\{\{([a-zA-Z0-9_]+)\}\}/g;
    let m;
    while ((m = re.exec(tpl)) !== null) {
      if (!vars.includes(m[1])) vars.push(m[1]);
    }
    return vars;
  }

  function openPromptFillModal(promptObj) {
    const vars = extractPromptVars(promptObj.template);
    const html = `
      <div class="form-stack">
        <div class="muted-sm">O'zgaruvchilarni to'ldiring — tayyor promptni nusxalash yoki darhol J.A.R.V.I.S.ga yuborish mumkin.</div>
        ${vars.map((v) => `
          <label class="field">
            <span><code>{{${C.escapeHtml(v)}}}</code></span>
            <input type="text" class="input" data-pvar="${C.escapeHtml(v)}" placeholder="${C.escapeHtml(v)} qiymatini kiriting..." />
          </label>
        `).join('') || '<div class="muted-xs">Bu shablonda o\'zgaruvchi yo\'q.</div>'}
        <label class="field">
          <span>Yakuniy natija</span>
          <textarea id="promptLivePreview" class="input" rows="5">${C.escapeHtml(promptObj.template)}</textarea>
        </label>
        <div class="row-end">
          <button type="button" class="btn-secondary" id="btnPromptCopy">Nusxalash</button>
          <button type="button" class="btn-primary" id="btnPromptSend">J.A.R.V.I.S.ga Yuborish</button>
        </div>
      </div>
    `;
    C.openModal(promptObj.title, html, (body, close) => {
      const preview = body.querySelector('#promptLivePreview');
      const rebuild = () => {
        let out = promptObj.template;
        body.querySelectorAll('[data-pvar]').forEach((inp) => {
          const val = inp.value.trim() || `{{${inp.dataset.pvar}}}`;
          out = out.split(`{{${inp.dataset.pvar}}}`).join(val);
        });
        preview.value = out;
      };
      body.querySelectorAll('[data-pvar]').forEach((inp) => inp.addEventListener('input', rebuild));
      body.querySelector('#btnPromptCopy').addEventListener('click', async () => {
        if (await C.copyText(preview.value)) C.showToast('Prompt nusxalandi!', 'ok');
      });
      body.querySelector('#btnPromptSend').addEventListener('click', () => {
        const text = preview.value.trim();
        close();
        processUserPrompt(text, true);
      });
    });
  }

  function renderPromptVault() {
    const s = C.getState();
    const catsEl = document.getElementById('promptCategoryPills');
    const gridEl = document.getElementById('promptVaultGrid');
    if (!catsEl || !gridEl) return;
    const cats = ['ALL', 'Video Montaj', 'Kod & Bot', 'Maktab / Taqdimot', "Ssenariy & She'r", 'AI Agent'];
    catsEl.innerHTML = cats.map((c) => `<button class="pill ${promptCategory === c ? 'active' : ''}" data-pcat="${C.escapeHtml(c)}" type="button">${c === 'ALL' ? 'Hammasi' : C.escapeHtml(c)}</button>`).join('');
    catsEl.querySelectorAll('[data-pcat]').forEach((b) => {
      b.addEventListener('click', () => { promptCategory = b.dataset.pcat; renderPromptVault(); });
    });

    const q = (document.getElementById('promptSearch')?.value || '').toLowerCase().trim();
    const items = (s.prompts || []).filter((p) =>
      (promptCategory === 'ALL' || p.category === promptCategory) &&
      (!q || `${p.title} ${p.template} ${p.category}`.toLowerCase().includes(q))
    );

    gridEl.innerHTML = items.length
      ? items.map((p) => `
        <div class="prompt-card">
          <div class="item-top">
            <strong>${C.escapeHtml(p.title)}</strong>
            <span class="badge-cyan">${C.escapeHtml(p.category)}</span>
          </div>
          <div class="prompt-tpl-preview">${C.escapeHtml(p.template)}</div>
          <div class="btn-row-tight">
            <button class="btn-xs gold" data-use-prompt="${p.id}" type="button">Ishlatish</button>
            <button class="btn-xs danger" data-del-prompt="${p.id}" type="button">O'chir</button>
          </div>
        </div>
      `).join('')
      : '<div class="empty-state">Shablon topilmadi.</div>';

    gridEl.querySelectorAll('[data-use-prompt]').forEach((b) => {
      b.addEventListener('click', () => {
        const p = s.prompts.find((x) => x.id === b.dataset.usePrompt);
        if (p) openPromptFillModal(p);
      });
    });
    gridEl.querySelectorAll('[data-del-prompt]').forEach((b) => {
      b.addEventListener('click', () => {
        s.prompts = s.prompts.filter((x) => x.id !== b.dataset.delPrompt);
        C.saveState();
        renderPromptVault();
      });
    });
  }

  /* -----------------------------------------------------------------
     Global Command Palette (Ctrl/Cmd + K)
     ----------------------------------------------------------------- */
  function openCommandPalette() {
    const modal = document.getElementById('cmdPaletteModal');
    const inp = document.getElementById('cmdPaletteInput');
    if (!modal || !inp) return;
    modal.hidden = false;
    inp.value = '';
    renderCommandResults('');
    setTimeout(() => inp.focus(), 20);
  }

  function closeCommandPalette() {
    const modal = document.getElementById('cmdPaletteModal');
    if (modal) modal.hidden = true;
  }

  function renderCommandResults(query) {
    const box = document.getElementById('cmdPaletteResults');
    if (!box) return;
    const s = C.getState();
    const q = String(query || '').toLowerCase().trim();

    const pool = [
      { type: 'Buyruq', title: 'ozod_editx Radar (Analitika)', sub: 'Grafik va video strateg', run: () => { switchView('lab'); switchLabTab('radar'); } },
      { type: 'Buyruq', title: 'Makros Konstruktori', sub: 'Avtomatlashtirish yaratish', run: () => { switchView('lab'); switchLabTab('macros'); } },
      { type: 'Buyruq', title: 'Promptlar Ombori', sub: 'Tayyor AI shablonlar', run: () => { switchView('memory'); switchMemoryTab('prompts'); } },
      { type: 'Buyruq', title: 'Tizim Diagnostikasi & Backup', sub: 'Quvvat, ovoz, zaxira', run: () => switchView('settings') },
      { type: 'Buyruq', title: 'Yangi Analitika Snapshot', sub: 'ozod_editx tez kiritish', run: () => { switchView('lab'); switchLabTab('radar'); S.openAnalyticsModal(); } }
    ];

    C.MODES_META.forEach((m) => {
      pool.push({ type: 'Rejim', title: `${m.icon} ${m.name}`, sub: m.summary, run: () => { S.setMode(m.id, true); renderHud(); } });
    });
    (s.macros || []).forEach((m) => {
      pool.push({ type: 'Makros', title: `▶ ${m.name}`, sub: m.description || '', run: () => S.executeMacro(m, false) });
    });
    (s.memories || []).forEach((m) => {
      pool.push({ type: 'Xotira', title: m.title, sub: m.content.slice(0, 70), run: () => { switchView('memory'); switchMemoryTab('memories'); } });
    });
    (s.tasks || []).forEach((t) => {
      pool.push({ type: 'Vazifa', title: t.title, sub: `${t.category} · ${t.priority}`, run: () => { switchView('memory'); switchMemoryTab('tasks'); } });
    });
    (s.notes || []).forEach((n) => {
      pool.push({ type: 'Qayd', title: n.title, sub: n.content.slice(0, 70), run: () => { switchView('memory'); switchMemoryTab('notes'); } });
    });
    (s.chat || []).slice(-12).reverse().forEach((c) => {
      pool.push({ type: 'Suhbat', title: c.content.slice(0, 62), sub: `${c.role} · ${C.formatClockTime(c.timestamp)}`, run: () => switchView('chat') });
    });

    const filtered = !q
      ? pool.slice(0, 18)
      : pool.filter((item) => {
          const hay = `${item.type} ${item.title} ${item.sub}`.toLowerCase();
          return q.split(/\s+/).every((tok) => hay.includes(tok));
        }).slice(0, 24);

    box.innerHTML = filtered.length
      ? filtered.map((it, idx) => `
        <button class="cmd-result-item" type="button" data-cmd-idx="${idx}">
          <div style="min-width:0">
            <div style="font-weight:700;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${C.escapeHtml(it.title)}</div>
            <div class="muted-xs" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${C.escapeHtml(it.sub)}</div>
          </div>
          <span class="badge-cyan">${C.escapeHtml(it.type)}</span>
        </button>
      `).join('')
      : '<div class="empty-state">Hech narsa topilmadi.</div>';

    box.querySelectorAll('[data-cmd-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = filtered[Number(btn.dataset.cmdIdx)];
        closeCommandPalette();
        chosen?.run();
      });
    });
  }

  /* -----------------------------------------------------------------
     SETTINGS, DIAGNOSTICS, BACKUP STUDIO & TELEMETRY
     ----------------------------------------------------------------- */
  function populateVoicesDropdown() {
    const sel = document.getElementById('setVoice');
    if (!sel) return;
    const voices = AI.getVoicesList();
    const saved = C.getState().settings.voiceUri || '';
    if (!voices.length) {
      sel.innerHTML = '<option value="">Ovozlar topilmadi (tizim standarti)</option>';
      return;
    }
    const sorted = voices.slice().sort((a, b) => {
      const score = (v) => (/^uz/i.test(v.lang) ? 0 : /^tr/i.test(v.lang) ? 1 : /^ru/i.test(v.lang) ? 2 : 3);
      return score(a) - score(b);
    });
    sel.innerHTML = `<option value="">Avtomatik (eng mos ovoz)</option>` + sorted.map((v) => {
      const tag = /^uz/i.test(v.lang) ? ' [O\'ZBEK ★]' : (/^tr|^ru/i.test(v.lang) ? ' [yaqin]' : '');
      return `<option value="${C.escapeHtml(v.voiceURI)}" ${saved === v.voiceURI ? 'selected' : ''}>${C.escapeHtml(v.name)} (${C.escapeHtml(v.lang)})${tag}</option>`;
    }).join('');
  }

  async function renderDiagnostics() {
    const el = document.getElementById('diagnosticsPanel');
    if (!el) return;
    const st = C.getStorageStats();
    const usedKB = (st.usedBytes / 1024).toFixed(1);
    const srOk = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    const ttsOk = 'speechSynthesis' in window;
    const voices = AI.getVoicesList();
    const uzVoices = voices.filter((v) => /^uz/i.test(v.lang) || /uzbek/i.test(v.name));

    let swStatus = "Qo'llab-quvvatlanmaydi";
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        swStatus = reg ? (reg.active ? 'Faol (Oflayn tayyor)' : 'Ro\'yxatdan o\'tmoqda') : 'O\'rnatilmagan (file:// bo\'lishi mumkin)';
      } catch { swStatus = 'Cheklangan'; }
    }

    let latencyLabel = navigator.onLine ? 'Tekshirilmoqda...' : 'Oflayn';
    el.innerHTML = `
      <div class="item-card">
        <div class="item-top"><strong>localStorage Xotira</strong><span class="mono">${usedKB} KB / 5120 KB (${st.pct}%)</span></div>
        <div class="quota-bar"><div class="quota-fill" style="width:${Math.max(2, st.pct)}%"></div></div>
      </div>
      <div class="telemetry-row"><span>Ovozli tanish (SpeechRecognition)</span><span class="${srOk ? 'badge-ok' : 'badge-gold'}">${srOk ? 'Mavjud' : 'Cheklangan'}</span></div>
      <div class="telemetry-row"><span>Ovozli o'qish (SpeechSynthesis)</span><span class="${ttsOk ? 'badge-ok' : 'badge-danger'}">${ttsOk ? `${voices.length} ovoz (${uzVoices.length} o'zbek)` : 'Yo\'q'}</span></div>
      <div class="telemetry-row"><span>Service Worker (PWA)</span><span class="badge-cyan">${C.escapeHtml(swStatus)}</span></div>
      <div class="telemetry-row"><span>Tarmoq &amp; Latency</span><span class="badge-${navigator.onLine ? 'ok' : 'danger'}" id="diagLatencyBadge">${latencyLabel}</span></div>
      <div class="telemetry-row"><span>Migratsiya holati</span><span class="muted-xs">${C.escapeHtml(C.getState().migratedFrom || 'Toza v2 baza')}</span></div>
    `;

    if (navigator.onLine) {
      const start = performance.now();
      try {
        await fetch('./manifest.json', { cache: 'no-store' });
        const ms = Math.round(performance.now() - start);
        const lb = document.getElementById('diagLatencyBadge');
        if (lb) lb.textContent = `Onlayn (~${ms}ms lokal)`;
      } catch {
        const lb = document.getElementById('diagLatencyBadge');
        if (lb) lb.textContent = 'Onlayn';
      }
    }
  }

  function renderTelemetryTable() {
    const wrap = document.getElementById('telemetryLogList');
    if (!wrap) return;
    const logs = C.getState().telemetry || [];
    if (!logs.length) {
      wrap.innerHTML = '<div class="empty-state">Telemetriya jurnali bo\'sh.</div>';
      return;
    }
    wrap.innerHTML = `
      <table class="hud-table">
        <thead><tr><th>Vaqt</th><th>Modul</th><th>Harakat</th><th>Holat</th><th>Tafsilot</th></tr></thead>
        <tbody>
          ${logs.slice(0, 60).map((e) => `
            <tr>
              <td class="mono">${C.formatClockTime(e.timestamp)}</td>
              <td>${C.escapeHtml(e.module)}</td>
              <td class="mono">${C.escapeHtml(e.action)}</td>
              <td><span class="badge-${e.status === 'err' ? 'danger' : e.status === 'warn' ? 'gold' : 'ok'}">${C.escapeHtml(e.status)}</span></td>
              <td>${C.escapeHtml(e.payload)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  }

  function renderSettingsAndDiagnostics() {
    const s = C.getState().settings;
    document.getElementById('setProvider').value = s.provider || 'offline';
    document.getElementById('setEndpoint').value = s.endpoint || '';
    document.getElementById('setModel').value = s.model || 'gpt-4o-mini';
    document.getElementById('setApiKey').value = s.apiKey || '';
    document.getElementById('setRate').value = s.ttsRate || 1.0;
    document.getElementById('setRateVal').textContent = String(s.ttsRate || 1.0);
    document.getElementById('setUserName').value = s.userName || 'Ozod';
    document.getElementById('setAutoSpeak').checked = Boolean(s.autoSpeak);
    document.getElementById('setNightQuiet').checked = Boolean(s.nightQuietEnabled);
    populateVoicesDropdown();
    renderDiagnostics();
    renderTelemetryTable();
  }

  /* -----------------------------------------------------------------
     Event Bindings & App Initialization
     ----------------------------------------------------------------- */
  function bindEvents() {
    // Primary Nav
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    document.getElementById('btnBrandHome')?.addEventListener('click', () => switchView('hud'));

    // Jump links
    document.querySelectorAll('[data-jump-lab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchView('lab');
        switchLabTab(btn.dataset.jumpLab);
      });
    });
    document.querySelectorAll('[data-jump-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchView(btn.dataset.jumpView);
        if (btn.dataset.memoryTab) switchMemoryTab(btn.dataset.memoryTab);
      });
    });

    // Subtabs
    document.querySelectorAll('#view-memory .subtab').forEach((btn) => {
      btn.addEventListener('click', () => switchMemoryTab(btn.dataset.memoryTab));
    });
    document.querySelectorAll('#view-lab .subtab').forEach((btn) => {
      btn.addEventListener('click', () => switchLabTab(btn.dataset.labTab));
    });

    // Timer bar
    document.getElementById('btnToggleTimer')?.addEventListener('click', toggleTimer);
    document.getElementById('btnStopTimer')?.addEventListener('click', () => stopTimer(false));

    // Arc Reactor & Voice Buttons
    const attachVoice = (btn, onTranscript) => {
      if (!btn) return;
      btn.addEventListener('click', () => {
        AI.startVoiceInput({
          onStateChange: (listening) => {
            btn.classList.toggle('listening', listening);
            btn.classList.toggle('active', listening);
            const lbl = document.getElementById('reactorStateLabel');
            if (lbl) lbl.textContent = listening ? 'TINGLA...' : 'TAYYOR';
          },
          onResult: onTranscript
        });
      });
    };
    attachVoice(document.getElementById('arcReactorBtn'), (t) => processUserPrompt(t, true));
    attachVoice(document.getElementById('btnHudVoice'), (t) => processUserPrompt(t, true));
    attachVoice(document.getElementById('btnChatVoice'), (t) => processUserPrompt(t, true));

    // HUD Quick Command Form
    document.getElementById('hudQuickForm')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const inp = document.getElementById('hudQuickInput');
      const val = inp.value.trim();
      if (!val) return;
      inp.value = '';
      processUserPrompt(val, true);
    });
    document.getElementById('btnHudOpenVault')?.addEventListener('click', () => {
      switchView('memory');
      switchMemoryTab('prompts');
    });

    // Chat bindings
    document.getElementById('chatForm')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const inp = document.getElementById('chatInput');
      const val = inp.value.trim();
      if (!val) return;
      inp.value = '';
      processUserPrompt(val, true);
    });
    document.getElementById('chatInput')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        document.getElementById('chatForm').requestSubmit();
      }
    });
    document.querySelectorAll('[data-suggest]').forEach((b) => {
      b.addEventListener('click', () => processUserPrompt(b.dataset.suggest, true));
    });
    document.getElementById('btnChatVault')?.addEventListener('click', () => { switchView('memory'); switchMemoryTab('prompts'); });
    document.getElementById('btnChatTtsToggle')?.addEventListener('click', () => {
      const s = C.getState().settings;
      s.autoSpeak = !s.autoSpeak;
      C.saveState();
      renderChat();
      C.showToast(`Avto-TTS: ${s.autoSpeak ? 'yoqildi' : "o'chirildi"}`, 'info');
    });
    document.getElementById('btnChatContextInfo')?.addEventListener('click', () => {
      const active = AI.getActiveMemories();
      const html = active.length
        ? active.map((m) => `<div class="item-card"><strong>${C.escapeHtml(m.title)}</strong><div class="muted-xs">${C.escapeHtml(m.content)}</div></div>`).join('')
        : '<div class="empty-state">Faol xotira konteksti yo\'q.</div>';
      C.openModal('AI Faol Xotira Konteksti', `<div class="stack-list">${html}</div>`);
    });
    document.getElementById('btnChatClear')?.addEventListener('click', async () => {
      const ok = await C.openConfirm({ title: 'Suhbatni tozalash', message: 'Barcha suhbat xabarlarini o\'chirasizmi?', confirmLabel: 'Tozalash' });
      if (!ok) return;
      C.resetSection('chat');
      renderChat();
    });

    // Memory Form
    document.getElementById('memoryForm')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const tags = document.getElementById('memTags').value.split(',').map((t) => t.trim()).filter(Boolean);
      C.getState().memories.unshift({
        id: C.uid('mem'),
        title: document.getElementById('memTitle').value.trim(),
        category: document.getElementById('memCategory').value,
        importance: Number(document.getElementById('memImportance').value) || 3,
        tags,
        content: document.getElementById('memContent').value.trim(),
        useInContext: document.getElementById('memUseInContext').checked,
        createdAt: new Date().toISOString()
      });
      C.saveState();
      ev.target.reset();
      document.getElementById('memUseInContext').checked = true;
      C.emitEvent('memory', 'added', 'ok', 0, 'Yangi xotira');
      C.showToast('Xotira saqlandi!', 'ok');
      renderMemories();
      renderHud();
    });
    document.getElementById('memSearch')?.addEventListener('input', C.debounce(renderMemories, 150));
    document.getElementById('memFilter')?.addEventListener('change', renderMemories);

    // Task Form
    document.getElementById('taskForm')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      C.getState().tasks.unshift({
        id: C.uid('tsk'),
        title: document.getElementById('taskTitle').value.trim(),
        category: document.getElementById('taskCategory').value,
        priority: document.getElementById('taskPriority').value,
        due: document.getElementById('taskDue').value || C.todayISO(0),
        done: false,
        createdAt: new Date().toISOString()
      });
      C.saveState();
      ev.target.reset();
      C.emitEvent('tasks', 'added', 'ok', 0, 'Yangi vazifa');
      C.showToast('Vazifa qo\'shildi!', 'ok');
      renderTasks();
      renderHud();
    });
    document.querySelectorAll('#taskFilterPills .pill').forEach((p) => {
      p.addEventListener('click', () => {
        taskFilter = p.dataset.tfilter;
        document.querySelectorAll('#taskFilterPills .pill').forEach((x) => x.classList.toggle('active', x === p));
        renderTasks();
      });
    });

    // Note Form
    document.getElementById('noteForm')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      C.getState().notes.unshift({
        id: C.uid('note'),
        title: document.getElementById('noteTitle').value.trim(),
        tag: document.getElementById('noteTag').value.trim(),
        content: document.getElementById('noteContent').value.trim(),
        createdAt: new Date().toISOString()
      });
      C.saveState();
      ev.target.reset();
      C.showToast('Qayd saqlandi!', 'ok');
      renderNotes();
    });
    document.getElementById('noteSearch')?.addEventListener('input', C.debounce(renderNotes, 150));

    // Prompt Vault
    document.getElementById('promptSearch')?.addEventListener('input', C.debounce(renderPromptVault, 150));
    document.getElementById('btnAddCustomPrompt')?.addEventListener('click', () => {
      const html = `
        <form id="newPromptForm" class="form-stack">
          <label class="field"><span>Kategoriya</span>
            <select name="category" class="input">
              <option>Video Montaj</option><option>Kod &amp; Bot</option><option>Maktab / Taqdimot</option><option>Ssenariy &amp; She'r</option><option>AI Agent</option>
            </select>
          </label>
          <label class="field"><span>Sarlavha</span><input name="title" class="input" required /></label>
          <label class="field"><span>Shablon ({{mavzu}} kabi o'zgaruvchilar bilan)</span><textarea name="template" class="input" rows="4" required></textarea></label>
          <div class="row-end"><button type="submit" class="btn-primary">Saqlash</button></div>
        </form>
      `;
      C.openModal('Yangi Prompt Shablon', html, (body, close) => {
        body.querySelector('#newPromptForm').addEventListener('submit', (ev) => {
          ev.preventDefault();
          const fd = new FormData(ev.target);
          C.getState().prompts.unshift({
            id: C.uid('pr'),
            category: String(fd.get('category')),
            title: String(fd.get('title')).trim(),
            template: String(fd.get('template')).trim()
          });
          C.saveState();
          close();
          renderPromptVault();
          C.showToast('Shablon qo\'shildi!', 'ok');
        });
      });
    });

    // Settings Form
    document.getElementById('setRate')?.addEventListener('input', (ev) => {
      document.getElementById('setRateVal').textContent = ev.target.value;
    });
    document.getElementById('settingsForm')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const s = C.getState().settings;
      s.provider = document.getElementById('setProvider').value;
      s.endpoint = document.getElementById('setEndpoint').value.trim();
      s.model = document.getElementById('setModel').value.trim() || 'gpt-4o-mini';
      s.apiKey = document.getElementById('setApiKey').value.trim();
      s.voiceUri = document.getElementById('setVoice').value;
      s.ttsRate = Number(document.getElementById('setRate').value) || 1.0;
      s.userName = document.getElementById('setUserName').value.trim() || 'Ozod';
      s.autoSpeak = document.getElementById('setAutoSpeak').checked;
      s.nightQuietEnabled = document.getElementById('setNightQuiet').checked;
      C.saveState();
      C.emitEvent('settings', 'saved', 'ok', 0, `provider:${s.provider}`);
      C.showToast('Sozlamalar saqlandi!', 'ok');
      updateTopbarAndClock();
      renderChat();
    });

    document.getElementById('btnTestApi')?.addEventListener('click', async () => {
      C.showToast('API aloqa tekshirilmoqda...', 'info');
      const res = await AI.testApiConnection();
      C.showToast(res.message, res.ok ? 'ok' : 'warn', 4000);
    });
    document.getElementById('btnRunDiagnostics')?.addEventListener('click', () => {
      renderDiagnostics();
      C.showToast('Diagnostika yangilandi.', 'info');
    });

    // Backup Studio
    document.getElementById('btnExportSnapshot')?.addEventListener('click', () => {
      const snap = C.buildFullSnapshot();
      C.downloadFile(`jarvis_os_snapshot_v2_${C.todayISO(0)}.json`, JSON.stringify(snap, null, 2));
      C.emitEvent('backup', 'snapshot_exported', 'ok', 0, `v2 archive`);
      C.showToast("To'liq OS zaxira fayli yuklab olindi!", 'ok');
    });

    document.getElementById('inputImportSnapshot')?.addEventListener('change', (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const parsed = C.safeJsonParse(reader.result, null);
        const inspected = C.inspectSnapshot(parsed);
        const box = document.getElementById('snapshotPreviewBox');
        if (!inspected.valid) {
          box.hidden = true;
          return C.showToast(inspected.error, 'err');
        }
        pendingSnapshot = inspected;
        box.hidden = false;
        box.innerHTML = `
          <strong>Arxiv tekshirildi (v${inspected.schemaVersion})</strong>
          <div class="muted-xs">Sana: ${C.escapeHtml(inspected.exportedAt)}</div>
          <div class="btn-row-tight" style="margin:8px 0">
            <span class="badge-cyan">Suhbat: ${inspected.counts.chat}</span>
            <span class="badge-cyan">Xotira: ${inspected.counts.memories}</span>
            <span class="badge-cyan">Vazifa: ${inspected.counts.tasks}</span>
            <span class="badge-cyan">Qayd: ${inspected.counts.notes}</span>
            <span class="badge-gold">Analitika: ${inspected.counts.analytics}</span>
            <span class="badge-gold">Makros: ${inspected.counts.macros}</span>
            <span class="badge-ok">Prompt: ${inspected.counts.prompts}</span>
          </div>
          <div class="btn-row">
            <button class="btn-primary" id="btnConfirmRestoreSnap" type="button">Tiklashni Tasdiqlash</button>
            <button class="btn-secondary" id="btnCancelRestoreSnap" type="button">Bekor qilish</button>
          </div>
        `;
        box.querySelector('#btnConfirmRestoreSnap').addEventListener('click', () => {
          C.restoreSnapshot(pendingSnapshot);
          pendingSnapshot = null;
          box.hidden = true;
          updateTopbarAndClock();
          renderHud();
          renderSettingsAndDiagnostics();
          C.showToast("OS arxivi muvaffaqiyatli tiklandi!", 'ok');
        });
        box.querySelector('#btnCancelRestoreSnap').addEventListener('click', () => {
          pendingSnapshot = null;
          box.hidden = true;
        });
      };
      reader.readAsText(file);
      ev.target.value = '';
    });

    // Safe Resets
    document.getElementById('btnResetAnalytics')?.addEventListener('click', async () => {
      if (await C.openConfirm({ title: 'Analitikani tozalash', message: 'Barcha ozod_editx analitika yozuvlari o\'chiriladi.', confirmLabel: 'Tozalash' })) {
        C.resetSection('analytics');
        C.showToast('Analitika tozalandi.', 'info');
      }
    });
    document.getElementById('btnResetChat')?.addEventListener('click', async () => {
      if (await C.openConfirm({ title: 'Suhbatni tozalash', message: 'Barcha suhbat tarixi o\'chiriladi.', confirmLabel: 'Tozalash' })) {
        C.resetSection('chat');
        C.showToast('Suhbat tarixi tozalandi.', 'info');
      }
    });
    document.getElementById('btnFactoryReset')?.addEventListener('click', async () => {
      if (await C.openConfirm({
        title: 'Zavod holatiga qaytarish',
        message: "Barcha v2 ma'lumotlar standart holatga qaytadi. Oldin JSON backup olish tavsiya etiladi.",
        confirmLabel: 'Qaytarish',
        typedWord: 'TOZALASH'
      })) {
        C.resetSection('factory');
        updateTopbarAndClock();
        renderHud();
        renderSettingsAndDiagnostics();
        C.showToast('Tizim zavod holatiga qaytarildi.', 'warn');
      }
    });

    // Telemetry Controls
    document.getElementById('btnExportTelemetry')?.addEventListener('click', () => {
      C.downloadFile(`jarvis_telemetry_${C.todayISO(0)}.json`, JSON.stringify(C.getState().telemetry || [], null, 2));
    });
    document.getElementById('btnClearTelemetry')?.addEventListener('click', () => {
      C.getState().telemetry = [];
      C.saveState();
      renderTelemetryTable();
      renderHud();
    });

    // Command Palette
    document.getElementById('btnOpenCmdPalette')?.addEventListener('click', openCommandPalette);
    document.getElementById('btnCloseCmdPalette')?.addEventListener('click', closeCommandPalette);
    document.getElementById('cmdPaletteInput')?.addEventListener('input', (ev) => renderCommandResults(ev.target.value));
    document.getElementById('cmdPaletteModal')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'cmdPaletteModal') closeCommandPalette();
    });

    // Generic Modal & Drawer
    document.getElementById('btnCloseDynamicModal')?.addEventListener('click', C.closeModal);
    document.getElementById('dynamicModal')?.addEventListener('click', (ev) => {
      if (ev.target.id === 'dynamicModal') C.closeModal();
    });
    document.getElementById('btnCloseAiDrawer')?.addEventListener('click', C.closeAiDrawer);
    document.getElementById('btnAiDrawerCopy')?.addEventListener('click', async () => {
      const { text } = C.getDrawerContent();
      if (await C.copyText(text)) C.showToast('Nusxalandi!', 'ok');
    });
    document.getElementById('btnAiDrawerSaveNote')?.addEventListener('click', () => {
      const { title, text } = C.getDrawerContent();
      C.getState().notes.unshift({ id: C.uid('note'), title, tag: 'ai', content: text, createdAt: new Date().toISOString() });
      C.saveState();
      C.showToast('Qaydlarga saqlandi!', 'ok');
    });

    // Global Keyboard Shortcuts
    document.addEventListener('keydown', (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        openCommandPalette();
      } else if (ev.key === 'Escape') {
        closeCommandPalette();
        C.closeModal();
        C.closeAiDrawer();
      }
    });

    // Network status listeners
    window.addEventListener('online', updateTopbarAndClock);
    window.addEventListener('offline', updateTopbarAndClock);

    // SpeechSynthesis async voice load
    if ('speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', () => {
        if (activeView === 'settings') {
          populateVoicesDropdown();
          renderDiagnostics();
        }
      });
    }
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').then(() => {
        C.emitEvent('pwa', 'sw_registered', 'ok', 0, 'sw.js');
      }).catch((err) => {
        C.emitEvent('pwa', 'sw_register_skip', 'warn', 0, err.message || 'skip');
      });
    }
  }

  function init() {
    S.setHooks({
      onModeChanged: () => {
        updateTopbarAndClock();
        renderHud();
        renderChat();
      },
      onStartTimer: (label, mins) => startTimer(label, mins),
      onDataUpdated: () => {
        renderHud();
        if (activeView === 'memory') renderMemorySection();
      }
    });

    bindEvents();
    updateTopbarAndClock();
    renderHud();
    renderChat();
    setInterval(updateTopbarAndClock, 1000);
    registerServiceWorker();

    // Update live telemetry feed when on HUD
    C.onEvent(() => {
      if (activeView === 'hud') renderHud();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
