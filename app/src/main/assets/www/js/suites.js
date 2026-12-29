/* =====================================================================
   J.A.R.V.I.S. v2 — Expansion Suites:
   1. ozod_editx Radar (Analytics, SVG Charts, CSV/JSON, Strategist)
   2. Rejimlar Markazi (Dynamic Operating Modes Workspaces)
   3. Makros Konstruktori (Visual Automation Builder & Runner)
   ===================================================================== */
(function () {
  'use strict';

  const C = window.JarvisCore;
  const AI = window.JarvisAI;

  // Radar UI state
  let radarTimeframe = 'ALL'; // '7', '30', 'ALL'
  let radarChartType = 'line'; // 'line' | 'bar'
  let radarSeries = { views: true, followers: true, engagement: false };
  let radarPlatformFilter = 'ALL';
  let lastConcepts = [];

  // Gaming session stopwatch state
  let gamingSessionStart = null;
  let gamingSessionInterval = null;

  // Macro runner state
  let lastMacroRunLog = [];
  let lastMacroRunName = '';

  // Callback hooks registered by app.js
  let hooks = {
    onModeChanged: () => {},
    onStartTimer: () => {},
    onDataUpdated: () => {}
  };

  function setHooks(newHooks) {
    hooks = { ...hooks, ...newHooks };
  }

  /* =================================================================
     1. OZOD_EDITX RADAR
     ================================================================= */
  function getFilteredAnalytics() {
    const s = C.getState();
    let list = (s.analytics || []).slice();
    if (radarPlatformFilter !== 'ALL') {
      list = list.filter((x) => x.platform === radarPlatformFilter);
    }
    if (radarTimeframe !== 'ALL') {
      const days = Number(radarTimeframe);
      const cutoff = C.todayISO(-days);
      list = list.filter((x) => String(x.date) >= cutoff);
    }
    return list.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }

  function calcEngagement(entry) {
    const v = Math.max(1, Number(entry.views) || 0);
    return Math.round((((Number(entry.likes) || 0) + (Number(entry.shares) || 0) + (Number(entry.comments) || 0)) / v) * 1000) / 10;
  }

  function buildRadarSvgChart(entries) {
    if (!entries.length) {
      return '<div class="empty-state">Tanlangan filtr bo\'yicha ma\'lumot yo\'q. Yangi snapshot qo\'shing.</div>';
    }
    const W = 680;
    const H = 240;
    const padL = 48;
    const padR = 20;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const viewsVals = entries.map((e) => Number(e.views) || 0);
    const folVals = entries.map((e) => Number(e.followers) || 0);
    const engVals = entries.map((e) => calcEngagement(e));

    const activeMaxes = [];
    if (radarSeries.views) activeMaxes.push(Math.max(...viewsVals, 1));
    if (radarSeries.followers) activeMaxes.push(Math.max(...folVals, 1));
    if (radarSeries.engagement && !radarSeries.views && !radarSeries.followers) {
      activeMaxes.push(Math.max(...engVals, 1));
    }
    const maxMain = Math.max(...activeMaxes, 10);
    const maxEng = Math.max(...engVals, 10);

    const xAt = (i) => entries.length === 1 ? padL + plotW / 2 : padL + (i / (entries.length - 1)) * plotW;
    const yMain = (val) => padT + plotH - (val / maxMain) * plotH;
    const yEng = (val) => padT + plotH - (val / maxEng) * plotH;

    // Gridlines
    let grid = '';
    for (let g = 0; g <= 4; g++) {
      const y = padT + (g / 4) * plotH;
      const valLabel = C.formatNumber(Math.round(maxMain * (1 - g / 4)));
      grid += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(0,229,255,0.14)" stroke-dasharray="4 4" />`;
      grid += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#7c96b4" font-size="10" font-family="monospace">${valLabel}</text>`;
    }

    // X labels
    let xLabels = '';
    const step = Math.max(1, Math.ceil(entries.length / 6));
    entries.forEach((e, i) => {
      if (i % step === 0 || i === entries.length - 1) {
        const lbl = String(e.date || '').slice(5) + ' ' + String(e.platform || '').slice(0, 2);
        xLabels += `<text x="${xAt(i)}" y="${H - 10}" text-anchor="middle" fill="#8ca6c6" font-size="9.5" font-family="monospace">${C.escapeHtml(lbl)}</text>`;
      }
    });

    let bodySvg = '';
    if (radarChartType === 'line') {
      if (radarSeries.views) {
        const pts = entries.map((e, i) => `${xAt(i)},${yMain(Number(e.views) || 0)}`).join(' ');
        bodySvg += `<polyline fill="none" stroke="#00e5ff" stroke-width="2.5" points="${pts}" />`;
      }
      if (radarSeries.followers) {
        const pts = entries.map((e, i) => `${xAt(i)},${yMain(Number(e.followers) || 0)}`).join(' ');
        bodySvg += `<polyline fill="none" stroke="#f5c451" stroke-width="2.5" points="${pts}" />`;
      }
      if (radarSeries.engagement) {
        const pts = entries.map((e, i) => `${xAt(i)},${yEng(calcEngagement(e))}`).join(' ');
        bodySvg += `<polyline fill="none" stroke="#ff4769" stroke-width="2" stroke-dasharray="5 3" points="${pts}" />`;
      }
    } else {
      const seriesCount = [radarSeries.views, radarSeries.followers, radarSeries.engagement].filter(Boolean).length || 1;
      const groupW = Math.min(48, Math.max(14, (plotW / Math.max(entries.length, 1)) * 0.68));
      const barW = Math.max(5, groupW / seriesCount - 2);
      entries.forEach((e, i) => {
        let slot = 0;
        const baseX = xAt(i) - groupW / 2;
        if (radarSeries.views) {
          const y = yMain(Number(e.views) || 0);
          bodySvg += `<rect x="${baseX + slot * (barW + 2)}" y="${y}" width="${barW}" height="${Math.max(2, padT + plotH - y)}" rx="2" fill="#00e5ff" opacity="0.88" />`;
          slot++;
        }
        if (radarSeries.followers) {
          const y = yMain(Number(e.followers) || 0);
          bodySvg += `<rect x="${baseX + slot * (barW + 2)}" y="${y}" width="${barW}" height="${Math.max(2, padT + plotH - y)}" rx="2" fill="#f5c451" opacity="0.88" />`;
          slot++;
        }
        if (radarSeries.engagement) {
          const y = yEng(calcEngagement(e));
          bodySvg += `<rect x="${baseX + slot * (barW + 2)}" y="${y}" width="${barW}" height="${Math.max(2, padT + plotH - y)}" rx="2" fill="#ff4769" opacity="0.85" />`;
        }
      });
    }

    // Interactive invisible hit dots & visible points
    let dots = '';
    entries.forEach((e, i) => {
      const cx = xAt(i);
      const cy = radarSeries.views ? yMain(Number(e.views) || 0) : radarSeries.followers ? yMain(Number(e.followers) || 0) : yEng(calcEngagement(e));
      if (radarChartType === 'line') {
        if (radarSeries.views) dots += `<circle cx="${cx}" cy="${yMain(Number(e.views) || 0)}" r="4" fill="#00e5ff" />`;
        if (radarSeries.followers) dots += `<circle cx="${cx}" cy="${yMain(Number(e.followers) || 0)}" r="3.5" fill="#f5c451" />`;
        if (radarSeries.engagement) dots += `<circle cx="${cx}" cy="${yEng(calcEngagement(e))}" r="3.5" fill="#ff4769" />`;
      }
      dots += `<circle class="chart-hit" data-idx="${i}" cx="${cx}" cy="${cy}" r="18" fill="transparent" style="cursor:pointer" />`;
    });

    return `
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="ozod_editx analitika grafigi">
        ${grid}
        ${bodySvg}
        ${dots}
        ${xLabels}
      </svg>
      <div class="chart-tooltip" id="radarChartTooltip" hidden></div>
    `;
  }

  function openAnalyticsModal(existing = null) {
    const isEdit = Boolean(existing);
    const e = existing || {
      platform: 'Instagram',
      handle: '@ozod_editx',
      date: C.todayISO(0),
      followers: '',
      views: '',
      likes: '',
      shares: '',
      comments: '',
      retention: 70,
      topHook: ''
    };
    const html = `
      <form id="analyticsEntryForm" class="form-grid">
        <label class="field">
          <span>Platforma</span>
          <select name="platform" class="input">
            <option value="Instagram" ${e.platform === 'Instagram' ? 'selected' : ''}>Instagram</option>
            <option value="YouTube" ${e.platform === 'YouTube' ? 'selected' : ''}>YouTube</option>
            <option value="Telegram" ${e.platform === 'Telegram' ? 'selected' : ''}>Telegram</option>
          </select>
        </label>
        <label class="field">
          <span>Handle / Kanal tegi</span>
          <input name="handle" class="input" value="${C.escapeHtml(e.handle)}" placeholder="@ozod_editx" required />
        </label>
        <label class="field">
          <span>Sana</span>
          <input name="date" type="date" class="input" value="${C.escapeHtml(e.date)}" required />
        </label>
        <label class="field">
          <span>Obunachilar</span>
          <input name="followers" type="number" min="0" class="input" value="${C.escapeHtml(e.followers)}" required />
        </label>
        <label class="field">
          <span>O'rtacha ko'rishlar (Views)</span>
          <input name="views" type="number" min="0" class="input" value="${C.escapeHtml(e.views)}" required />
        </label>
        <label class="field">
          <span>Layklar / Reaksiyalar</span>
          <input name="likes" type="number" min="0" class="input" value="${C.escapeHtml(e.likes)}" required />
        </label>
        <label class="field">
          <span>Ulashish / Forward</span>
          <input name="shares" type="number" min="0" class="input" value="${C.escapeHtml(e.shares)}" />
        </label>
        <label class="field">
          <span>Kommentlar</span>
          <input name="comments" type="number" min="0" class="input" value="${C.escapeHtml(e.comments)}" />
        </label>
        <label class="field">
          <span>Retention / Tugatish (%)</span>
          <input name="retention" type="number" min="0" max="100" class="input" value="${C.escapeHtml(e.retention)}" />
        </label>
        <label class="field span-full">
          <span>Eng yaxshi Hook / Ovoz</span>
          <input name="topHook" class="input" value="${C.escapeHtml(e.topHook)}" placeholder="Masalan: Flash beat drop + Phonk" />
        </label>
        <div class="span-full row-end">
          <button type="submit" class="btn-primary">${isEdit ? 'Yangilash' : 'Saqlash'}</button>
        </div>
      </form>
    `;
    C.openModal(isEdit ? 'Analitika Yozuvini Tahrirlash' : 'Yangi Analitika Snapshot', html, (body, close) => {
      body.querySelector('#analyticsEntryForm').addEventListener('submit', (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        const entry = {
          id: isEdit ? existing.id : C.uid('an'),
          platform: String(fd.get('platform') || 'Instagram'),
          handle: String(fd.get('handle') || '@ozod_editx').trim(),
          date: String(fd.get('date') || C.todayISO(0)),
          followers: Math.max(0, Number(fd.get('followers')) || 0),
          views: Math.max(0, Number(fd.get('views')) || 0),
          likes: Math.max(0, Number(fd.get('likes')) || 0),
          shares: Math.max(0, Number(fd.get('shares')) || 0),
          comments: Math.max(0, Number(fd.get('comments')) || 0),
          retention: Math.min(100, Math.max(0, Number(fd.get('retention')) || 0)),
          topHook: String(fd.get('topHook') || '').trim()
        };
        const s = C.getState();
        if (isEdit) {
          const idx = s.analytics.findIndex((x) => x.id === existing.id);
          if (idx >= 0) s.analytics[idx] = entry;
          C.emitEvent('radar', 'entry_updated', 'ok', 0, `${entry.platform} ${entry.date}`);
          C.showToast('Snapshot yangilandi.', 'ok');
        } else {
          s.analytics.push(entry);
          C.emitEvent('radar', 'entry_added', 'ok', 0, `${entry.platform} ${entry.date}`);
          C.showToast('Yangi snapshot qo\'shildi.', 'ok');
        }
        C.saveState();
        close();
        renderRadar();
        hooks.onDataUpdated();
      });
    });
  }

  function exportAnalyticsCSV() {
    const rows = C.getState().analytics || [];
    if (!rows.length) return C.showToast("Eksport qilish uchun ma'lumot yo'q.", 'warn');
    const header = ['platform', 'handle', 'date', 'followers', 'views', 'likes', 'shares', 'comments', 'retention', 'engagement_pct', 'topHook'];
    const csvLines = [header.join(',')];
    rows.forEach((r) => {
      const vals = [
        r.platform, r.handle, r.date, r.followers, r.views, r.likes, r.shares, r.comments, r.retention,
        calcEngagement(r),
        `"${String(r.topHook || '').replace(/"/g, '""')}"`
      ];
      csvLines.push(vals.join(','));
    });
    const ok = C.downloadFile(`ozod_editx_analytics_${C.todayISO(0)}.csv`, '\uFEFF' + csvLines.join('\n'), 'text/csv;charset=utf-8');
    if (ok) {
      C.emitEvent('radar', 'export_csv', 'ok', 0, `${rows.length} yozuv`);
      C.showToast('CSV fayl yuklab olindi.', 'ok');
    }
  }

  function exportAnalyticsJSON() {
    const rows = C.getState().analytics || [];
    const ok = C.downloadFile(`ozod_editx_analytics_${C.todayISO(0)}.json`, JSON.stringify(rows, null, 2));
    if (ok) {
      C.emitEvent('radar', 'export_json', 'ok', 0, `${rows.length} yozuv`);
      C.showToast('JSON fayl yuklab olindi.', 'ok');
    }
  }

  function renderRadar() {
    const container = document.getElementById('radarContainer');
    if (!container) return;
    const all = C.getState().analytics || [];
    const filtered = getFilteredAnalytics();
    const sum = AI.computeAnalyticsSummary(all);

    const delta7Sign = sum.delta7Followers >= 0 ? '+' : '';
    const delta30Sign = sum.delta30Followers >= 0 ? '+' : '';

    const conceptsHtml = lastConcepts.length
      ? lastConcepts.map((c, idx) => `
        <div class="concept-card">
          <div class="item-top">
            <strong>${C.escapeHtml(c.title)}</strong>
            <span class="badge-gold">${C.escapeHtml(c.platform)}</span>
          </div>
          <div class="concept-block"><strong>Hook (0–1.5s):</strong> ${C.escapeHtml(c.hook)}</div>
          <div class="concept-block"><strong>Vizual / Kadr:</strong> ${C.escapeHtml(c.framing)}</div>
          <div class="concept-block"><strong>Beat-Sync Tuzilma:</strong> ${C.escapeHtml(c.pacing)}</div>
          <div class="concept-block"><strong>Audio / SFX:</strong> ${C.escapeHtml(c.audio)}</div>
          <div class="concept-block"><strong>Caption:</strong> ${C.escapeHtml(c.caption)}</div>
          <div class="btn-row-tight">
            <button class="btn-xs" type="button" data-copy-concept="${idx}">Caption nusxalash</button>
            <button class="btn-xs gold" type="button" data-note-concept="${idx}">Xotiraga saqlash</button>
            <button class="btn-xs" type="button" data-task-concept="${idx}">Vazifaga qo'shish</button>
          </div>
        </div>
      `).join('')
      : '<div class="empty-state">Mavjud metrikalar asosida 3 ta to\'liq short-form edit g\'oyasini olish uchun <strong>"G\'oya Generatsiya"</strong> tugmasini bosing.</div>';

    const rowsHtml = filtered.length
      ? `
        <div class="table-wrap">
          <table class="hud-table">
            <thead>
              <tr>
                <th>Platforma</th>
                <th>Sana</th>
                <th>Obunachi</th>
                <th>Views</th>
                <th>ER %</th>
                <th>Retention</th>
                <th>Hook / Ovoz</th>
                <th>Amal</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.slice().reverse().map((r) => `
                <tr>
                  <td><span class="badge-cyan">${C.escapeHtml(r.platform)}</span><div class="muted-xs">${C.escapeHtml(r.handle)}</div></td>
                  <td class="mono">${C.escapeHtml(r.date)}</td>
                  <td class="mono">${C.formatNumber(r.followers)}</td>
                  <td class="mono">${C.formatNumber(r.views)}</td>
                  <td class="mono gold-text">${calcEngagement(r)}%</td>
                  <td class="mono">${Number(r.retention) || 0}%</td>
                  <td>${C.escapeHtml(r.topHook || '—')}</td>
                  <td>
                    <div class="btn-row-tight">
                      <button class="btn-xs" type="button" data-edit-an="${r.id}">Tahrir</button>
                      <button class="btn-xs danger" type="button" data-del-an="${r.id}">O'chir</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `
      : '<div class="empty-state">Hali snapshot yozuvlari yo\'q. Yuqoridagi "+ Snapshot" tugmasini bosing.</div>';

    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>ozod_editx Radar — O'sish Nazorati</h2>
          <div class="btn-row-tight">
            <button class="btn-primary" id="btnAddAnalytics" type="button">+ Snapshot</button>
            <button class="btn-xs" id="btnExportAnCsv" type="button">CSV</button>
            <button class="btn-xs" id="btnExportAnJson" type="button">JSON</button>
            <label class="btn-xs file-btn">Import<input type="file" id="inputImportAnJson" accept=".json,application/json" hidden /></label>
          </div>
        </div>
        <div class="kpi-strip">
          <div class="kpi-box">
            <div class="kpi-label">Jami Auditoriya</div>
            <div class="kpi-value">${C.formatNumber(sum.totalAudience)}</div>
            <div class="kpi-sub">7K: <span class="ok-text">${delta7Sign}${sum.delta7Followers}</span> · 30K: ${delta30Sign}${sum.delta30Followers}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">Eng Yaxshi</div>
            <div class="kpi-value" style="font-size:17px">${C.escapeHtml(sum.bestPlatform)}</div>
            <div class="kpi-sub">Ko'rishlar &amp; ER bo'yicha</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">O'rtacha ER</div>
            <div class="kpi-value gold-text">${sum.avgEngagement}%</div>
            <div class="kpi-sub">Layk + ulashish + izoh</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">Retention</div>
            <div class="kpi-value">${sum.avgRetention}%</div>
            <div class="kpi-sub">O'rtacha tugatish</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">Barqarorlik</div>
            <div class="kpi-value ok-text">${sum.streakDays}</div>
            <div class="kpi-sub">ketma-ket qayd seriyasi</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>Interaktiv HUD Grafik</h2>
          <div class="btn-row-tight">
            <button class="pill ${radarTimeframe === '7' ? 'active' : ''}" data-tf="7" type="button">7K</button>
            <button class="pill ${radarTimeframe === '30' ? 'active' : ''}" data-tf="30" type="button">30K</button>
            <button class="pill ${radarTimeframe === 'ALL' ? 'active' : ''}" data-tf="ALL" type="button">Hammasi</button>
            <button class="btn-xs" id="btnToggleChartType" type="button">${radarChartType === 'line' ? 'Bar grafik' : 'Chiziqli grafik'}</button>
          </div>
        </div>
        <div class="toolbar">
          <div class="pill-group" style="margin:0">
            <button class="pill ${radarSeries.views ? 'active' : ''}" data-series="views" type="button">● Ko'rishlar</button>
            <button class="pill ${radarSeries.followers ? 'active' : ''}" data-series="followers" type="button">● Obunachilar</button>
            <button class="pill ${radarSeries.engagement ? 'active' : ''}" data-series="engagement" type="button">● Engagement %</button>
          </div>
          <select id="radarPlatformSelect" class="input compact">
            <option value="ALL" ${radarPlatformFilter === 'ALL' ? 'selected' : ''}>Barcha platforma</option>
            <option value="Instagram" ${radarPlatformFilter === 'Instagram' ? 'selected' : ''}>Instagram</option>
            <option value="YouTube" ${radarPlatformFilter === 'YouTube' ? 'selected' : ''}>YouTube</option>
            <option value="Telegram" ${radarPlatformFilter === 'Telegram' ? 'selected' : ''}>Telegram</option>
          </select>
        </div>
        <div class="chart-wrap" id="radarChartWrap">${buildRadarSvgChart(filtered)}</div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>AI Kontent Strateg ("Keyingi Video G'oyasi")</h2>
          <span class="badge-cyan">Metrikaga asoslangan</span>
        </div>
        <div class="quick-cmd-form" style="margin-bottom:10px">
          <input type="text" id="strategistTopicInput" class="input" placeholder="Mavzu (masalan: PUBG clutch, Neon car edit, Phone setup)..." />
          <button type="button" class="btn-primary" id="btnGenConcepts">G'oya Generatsiya</button>
        </div>
        <div class="stack-list">${conceptsHtml}</div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>Telemetriya Jurnali (${filtered.length})</h2>
        </div>
        ${rowsHtml}
      </div>
    `;

    // Bind Radar events
    container.querySelector('#btnAddAnalytics')?.addEventListener('click', () => openAnalyticsModal(null));
    container.querySelector('#btnExportAnCsv')?.addEventListener('click', exportAnalyticsCSV);
    container.querySelector('#btnExportAnJson')?.addEventListener('click', exportAnalyticsJSON);
    container.querySelector('#inputImportAnJson')?.addEventListener('change', (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const data = C.safeJsonParse(reader.result, null);
        if (!Array.isArray(data)) {
          return C.showToast("JSON formati noto'g'ri: massiv (array) bo'lishi kerak.", 'err');
        }
        const cleaned = data.filter((x) => x && typeof x === 'object' && x.date).map((x) => ({
          id: x.id || C.uid('an'),
          platform: ['Instagram', 'YouTube', 'Telegram'].includes(x.platform) ? x.platform : 'Instagram',
          handle: String(x.handle || '@ozod_editx'),
          date: String(x.date).slice(0, 10),
          followers: Math.max(0, Number(x.followers) || 0),
          views: Math.max(0, Number(x.views) || 0),
          likes: Math.max(0, Number(x.likes) || 0),
          shares: Math.max(0, Number(x.shares) || 0),
          comments: Math.max(0, Number(x.comments) || 0),
          retention: Math.min(100, Math.max(0, Number(x.retention) || 0)),
          topHook: String(x.topHook || '')
        }));
        if (!cleaned.length) return C.showToast("Yaroqli yozuvlar topilmadi.", 'warn');
        C.getState().analytics.push(...cleaned);
        C.saveState();
        C.emitEvent('radar', 'import_json', 'ok', 0, `${cleaned.length} yozuv`);
        C.showToast(`${cleaned.length} ta yozuv import qilindi.`, 'ok');
        renderRadar();
        hooks.onDataUpdated();
      };
      reader.readAsText(file);
      ev.target.value = '';
    });

    container.querySelectorAll('[data-tf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        radarTimeframe = btn.dataset.tf;
        renderRadar();
      });
    });
    container.querySelectorAll('[data-series]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.series;
        const next = { ...radarSeries, [key]: !radarSeries[key] };
        if (!next.views && !next.followers && !next.engagement) return;
        radarSeries = next;
        renderRadar();
      });
    });
    container.querySelector('#btnToggleChartType')?.addEventListener('click', () => {
      radarChartType = radarChartType === 'line' ? 'bar' : 'line';
      renderRadar();
    });
    container.querySelector('#radarPlatformSelect')?.addEventListener('change', (ev) => {
      radarPlatformFilter = ev.target.value;
      renderRadar();
    });

    // Tooltip interaction (mouse + touch)
    const wrap = container.querySelector('#radarChartWrap');
    const tip = container.querySelector('#radarChartTooltip');
    if (wrap && tip) {
      wrap.querySelectorAll('.chart-hit').forEach((dot) => {
        const showTip = (ev) => {
          const item = filtered[Number(dot.dataset.idx)];
          if (!item) return;
          tip.innerHTML = `<strong>${C.escapeHtml(item.platform)} · ${C.escapeHtml(item.date)}</strong><br>Views: ${C.formatNumber(item.views)}<br>Obunachi: ${C.formatNumber(item.followers)}<br>ER: ${calcEngagement(item)}% · Ret: ${item.retention}%`;
          tip.hidden = false;
          const rect = wrap.getBoundingClientRect();
          const cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
          const cy = (ev.touches ? ev.touches[0].clientY : ev.clientY) - rect.top;
          tip.style.left = Math.min(rect.width - 170, Math.max(8, cx + 10)) + 'px';
          tip.style.top = Math.max(8, cy - 68) + 'px';
        };
        dot.addEventListener('mouseenter', showTip);
        dot.addEventListener('click', showTip);
        dot.addEventListener('touchstart', showTip, { passive: true });
        dot.addEventListener('mouseleave', () => { tip.hidden = true; });
      });
    }

    // Concept Generator
    container.querySelector('#btnGenConcepts')?.addEventListener('click', () => {
      const topic = container.querySelector('#strategistTopicInput').value;
      lastConcepts = AI.generateVideoConceptsLocal(topic);
      C.emitEvent('radar', 'generate_concepts', 'ok', 0, topic || 'default');
      C.showToast("3 ta video g'oya yaratildi!", 'ok');
      renderRadar();
    });

    container.querySelectorAll('[data-copy-concept]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const c = lastConcepts[Number(btn.dataset.copyConcept)];
        if (c && await C.copyText(c.caption)) C.showToast('Caption nusxalandi!', 'ok');
      });
    });
    container.querySelectorAll('[data-note-concept]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = lastConcepts[Number(btn.dataset.noteConcept)];
        if (!c) return;
        C.getState().notes.unshift({
          id: C.uid('note'),
          title: c.title,
          tag: 'ozod_editx',
          content: `Hook: ${c.hook}\nKadr: ${c.framing}\nTuzilma: ${c.pacing}\nAudio: ${c.audio}\nCaption: ${c.caption}`,
          createdAt: new Date().toISOString()
        });
        C.saveState();
        C.emitEvent('radar', 'concept_saved_note', 'ok', 0, c.title);
        C.showToast("G'oya Qaydlarga saqlandi!", 'ok');
        hooks.onDataUpdated();
      });
    });
    container.querySelectorAll('[data-task-concept]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = lastConcepts[Number(btn.dataset.taskConcept)];
        if (!c) return;
        C.getState().tasks.unshift({
          id: C.uid('tsk'),
          title: `Montaj: ${c.title}`,
          category: 'Montaj',
          priority: 'Yuqori',
          due: C.todayISO(1),
          done: false,
          createdAt: new Date().toISOString()
        });
        C.saveState();
        C.emitEvent('radar', 'concept_saved_task', 'ok', 0, c.title);
        C.showToast("Montaj vazifasi qo'shildi!", 'ok');
        hooks.onDataUpdated();
      });
    });

    // Edit & Delete
    container.querySelectorAll('[data-edit-an]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = C.getState().analytics.find((x) => x.id === btn.dataset.editAn);
        if (found) openAnalyticsModal(found);
      });
    });
    container.querySelectorAll('[data-del-an]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await C.openConfirm({
          title: "Yozuvni o'chirish",
          message: "Ushbu analitika snapshotini o'chirishni tasdiqlaysizmi?",
          confirmLabel: "O'chirish"
        });
        if (!ok) return;
        const s = C.getState();
        s.analytics = s.analytics.filter((x) => x.id !== btn.dataset.delAn);
        C.saveState();
        C.emitEvent('radar', 'entry_deleted', 'warn', 0, btn.dataset.delAn);
        renderRadar();
        hooks.onDataUpdated();
      });
    });
  }

  /* =================================================================
     2. REJIMLAR MARKAZI (Dynamic Operating Modes)
     ================================================================= */
  function setMode(modeId, triggerMacros = true) {
    const meta = C.getModeMeta(modeId);
    const s = C.getState();
    const prev = s.mode;
    s.mode = meta.id;
    document.documentElement.setAttribute('data-mode', meta.id);
    C.saveState();
    C.emitEvent('modes', 'switch_mode', 'ok', 0, `${prev} -> ${meta.id}`);
    hooks.onModeChanged(meta.id);
    renderModes();

    if (triggerMacros && prev !== meta.id) {
      const autoMacros = (s.macros || []).filter(
        (m) => m.enabled !== false && m.triggerType === 'mode_activated' && m.triggerValue === meta.id
      );
      autoMacros.forEach((m) => executeMacro(m, false));
    }
  }

  function formatDuration(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function renderModes() {
    const container = document.getElementById('modesContainer');
    if (!container) return;
    const s = C.getState();
    const current = C.getModeMeta(s.mode);

    const cardsHtml = C.MODES_META.map((m) => `
      <button class="mode-chip ${s.mode === m.id ? 'active' : ''}" data-select-mode="${m.id}" type="button">
        <span class="mode-icon">${m.icon}</span>
        <span>
          <span class="mode-name">${C.escapeHtml(m.name)}</span>
          <span class="mode-desc">${C.escapeHtml(m.desc)}</span>
        </span>
      </button>
    `).join('');

    let workspaceHtml = '';
    if (s.mode === 'edit') {
      const ed = s.modesData.edit;
      workspaceHtml = `
        <div class="grid-2">
          <div class="card">
            <div class="card-head">
              <h3>🎬 Montaj Cheklisti</h3>
              <button class="btn-xs" id="btnResetEditCheck" type="button">Qayta belgilash</button>
            </div>
            <div class="stack-list">
              ${ed.checklist.map((item) => `
                <label class="check-item ${item.done ? 'checked' : ''}">
                  <input type="checkbox" data-edit-chk="${item.id}" ${item.done ? 'checked' : ''} />
                  <span>${C.escapeHtml(item.label)}</span>
                </label>
              `).join('')}
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h3>⚡ Hook &amp; Sarlavha Laboratoriyasi</h3></div>
            <div class="quick-cmd-form" style="margin-bottom:8px">
              <input type="text" id="hookLabTopic" class="input" placeholder="Video mavzusi (masalan: Phonk edit)..." />
              <button type="button" class="btn-primary" id="btnGenHooks">5 ta Hook</button>
            </div>
            <div class="stack-list">
              ${(ed.lastHooks || []).length
                ? ed.lastHooks.map((h, i) => `
                    <div class="telemetry-row">
                      <span>${C.escapeHtml(h)}</span>
                      <button class="btn-xs" data-copy-hook="${i}" type="button">Nusxa</button>
                    </div>
                  `).join('')
                : '<div class="empty-state">Mavzuni yozib "5 ta Hook" tugmasini bosing.</div>'}
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-head">
            <h3>⏱ Kadr &amp; Timestamp Qaydnomasi</h3>
            <button class="btn-xs" id="btnSaveShotNote" type="button">Saqlash</button>
          </div>
          <textarea id="shotScratchpad" class="input code-area" rows="4">${C.escapeHtml(ed.shotScratchpad || '')}</textarea>
        </div>
      `;
    } else if (s.mode === 'gaming') {
      const gm = s.modesData.gaming;
      const elapsed = gamingSessionStart ? Math.floor((Date.now() - gamingSessionStart) / 1000) : 0;
      workspaceHtml = `
        <div class="grid-2">
          <div class="card">
            <div class="card-head">
              <h3>🎮 O'yin Sessiya &amp; Natijalar</h3>
              <span class="badge-cyan mono" id="gamingSessionClock">${formatDuration(elapsed)}</span>
            </div>
            <div class="btn-row" style="margin-bottom:10px">
              <button class="btn-primary" id="btnGamingTimerToggle" type="button">${gamingSessionStart ? "Sessiyani to'xtatish" : 'Sessiya Taymer Start'}</button>
            </div>
            <form id="gamingMatchForm" class="form-grid" style="margin-bottom:10px">
              <input name="game" class="input" placeholder="O'yin (PUBG Mobile)" value="PUBG Mobile" required />
              <select name="result" class="input">
                <option value="G'alaba">G'alaba</option>
                <option value="MVP">MVP</option>
                <option value="Mag'lubiyat">Mag'lubiyat</option>
              </select>
              <input name="note" class="input span-full" placeholder="Kill, ping, FPS qayd..." required />
              <div class="span-full row-end"><button type="submit" class="btn-xs gold">+ Natija qo'shish</button></div>
            </form>
            <div class="stack-list">
              ${(gm.matches || []).slice(0, 8).map((m) => `
                <div class="item-card">
                  <div class="item-top">
                    <strong>${C.escapeHtml(m.game)} — <span class="${m.result === "Mag'lubiyat" ? 'danger-text' : 'ok-text'}">${C.escapeHtml(m.result)}</span></strong>
                    <button class="btn-xs danger" data-del-match="${m.id}" type="button">✕</button>
                  </div>
                  <div class="muted-xs">${C.escapeHtml(m.note)} · ${m.durationMin || 0} daq · ${C.escapeHtml(m.date)}</div>
                </div>
              `).join('') || '<div class="empty-state">Hali o\'yin natijalari kiritilmagan.</div>'}
            </div>
          </div>
          <div class="card">
            <div class="card-head">
              <h3>🎯 Layout &amp; Sezgirlik Ombori</h3>
              <button class="btn-xs" id="btnSaveSens" type="button">Saqlash</button>
            </div>
            <textarea id="sensVaultArea" class="input code-area" rows="6">${C.escapeHtml(gm.sensitivityVault || '')}</textarea>
            <h3 style="font-size:12.5px;margin:12px 0 6px">O'yin oldi nazorat</h3>
            <div class="stack-list">
              ${gm.preMatchChecklist.map((c) => `
                <label class="check-item ${c.done ? 'checked' : ''}">
                  <input type="checkbox" data-gm-chk="${c.id}" ${c.done ? 'checked' : ''} />
                  <span>${C.escapeHtml(c.label)}</span>
                </label>
              `).join('')}
            </div>
          </div>
        </div>
      `;
    } else if (s.mode === 'study') {
      const st = s.modesData.study;
      const studyTasks = (s.tasks || []).filter((t) => t.category === 'Maktab/BSB' || t.category === 'Kod');
      workspaceHtml = `
        <div class="grid-2">
          <div class="card">
            <div class="card-head"><h3>⏱ Fokus Taymer (Pomodoro)</h3></div>
            <div class="btn-row">
              <button class="btn-primary" data-focus-min="25" type="button">25 daqiqa</button>
              <button class="btn-secondary" data-focus-min="45" type="button">45 daqiqa</button>
              <button class="btn-secondary" data-focus-min="15" type="button">15 daqiqa</button>
            </div>
            <h3 style="font-size:12.5px;margin:14px 0 6px">Maktab / BSB / CHSB &amp; Kod Vazifalari</h3>
            <div class="stack-list">
              ${studyTasks.map((t) => `
                <div class="telemetry-row">
                  <span class="${t.done ? 'item-title done' : ''}">${C.escapeHtml(t.title)}</span>
                  <span class="badge-cyan">${C.escapeHtml(t.category)}</span>
                </div>
              `).join('') || '<div class="empty-state">BSB/CHSB yoki Kod vazifalari yo\'q.</div>'}
            </div>
          </div>
          <div class="card">
            <div class="card-head">
              <h3>💻 Jonli Kod Qaydnomasi (HTML/CSS/Python/SQL)</h3>
              <div class="btn-row-tight">
                <button class="btn-xs" id="btnCopyCode" type="button">Nusxalash</button>
                <button class="btn-xs gold" id="btnPreviewCode" type="button">HTML Sinash</button>
              </div>
            </div>
            <textarea id="studyCodeArea" class="input code-area" rows="10">${C.escapeHtml(st.codeScratchpad || '')}</textarea>
            <div class="row-end" style="margin-top:6px">
              <button class="btn-xs" id="btnSaveCode" type="button">Saqlash</button>
            </div>
          </div>
        </div>
      `;
    } else if (s.mode === 'night') {
      const nt = s.modesData.night;
      workspaceHtml = `
        <div class="card">
          <div class="card-head">
            <h3>🌙 Tungi Sokin Rejim Sozlamalari</h3>
            <span class="badge-cyan">${C.isNightQuietNow() ? 'Sokin soatlar faol' : 'Kunduzgi vaqt'}</span>
          </div>
          <p class="muted-sm">Tungi rejimda yorqin effektlar pasaytiriladi, TTS ovoz javoblari qisqartiriladi va ko'z charchashi kamaytiriladi.</p>
          <div class="form-grid-2">
            <label class="field"><span>Boshlanish</span><input type="time" id="nightStart" class="input" value="${C.escapeHtml(nt.quietStart)}" /></label>
            <label class="field"><span>Tugash</span><input type="time" id="nightEnd" class="input" value="${C.escapeHtml(nt.quietEnd)}" /></label>
          </div>
          <div class="row-end" style="margin-top:10px">
            <button class="btn-primary" id="btnSaveNightCfg" type="button">Saqlash</button>
          </div>
        </div>
      `;
    } else {
      workspaceHtml = `
        <div class="card">
          <div class="card-head"><h3>⚡ Standart HUD Profili</h3></div>
          <p class="muted-sm">Hozir muvozanatli asosiy rejim faol. Maxsus ish qurollarini ochish uchun yuqoridan <strong>Montaj</strong>, <strong>O'yin</strong>, <strong>Dars &amp; Kod</strong> yoki <strong>Tungi Sokin</strong> rejimini tanlang.</p>
          <div class="btn-row">
            <button class="btn-xs" data-select-mode="edit" type="button">🎬 Montaj Rejimi</button>
            <button class="btn-xs" data-select-mode="gaming" type="button">🎮 O'yin Rejimi</button>
            <button class="btn-xs" data-select-mode="study" type="button">💻 Dars &amp; Kod</button>
          </div>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>Rejimlar Markazi</h2>
          <span class="badge-gold">Faol: ${C.escapeHtml(current.name)}</span>
        </div>
        <p class="muted-sm">${C.escapeHtml(current.summary)}</p>
        <div class="mode-strip">${cardsHtml}</div>
      </div>
      ${workspaceHtml}
    `;

    // Bind mode switching
    container.querySelectorAll('[data-select-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setMode(btn.dataset.selectMode, true);
        C.showToast(`${C.getModeMeta(btn.dataset.selectMode).name} yoqildi.`, 'ok');
      });
    });

    // Edit Mode bindings
    container.querySelectorAll('[data-edit-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const item = s.modesData.edit.checklist.find((x) => x.id === chk.dataset.editChk);
        if (item) item.done = chk.checked;
        C.saveState();
        renderModes();
      });
    });
    container.querySelector('#btnResetEditCheck')?.addEventListener('click', () => {
      s.modesData.edit.checklist.forEach((x) => { x.done = false; });
      C.saveState();
      renderModes();
      C.showToast('Cheklist qayta tozalandi.', 'info');
    });
    container.querySelector('#btnGenHooks')?.addEventListener('click', () => {
      const topic = container.querySelector('#hookLabTopic').value;
      s.modesData.edit.lastHooks = AI.generateHooksLocal(topic);
      C.saveState();
      C.emitEvent('modes', 'hook_lab_gen', 'ok', 0, topic || 'montaj');
      renderModes();
    });
    container.querySelectorAll('[data-copy-hook]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const h = s.modesData.edit.lastHooks[Number(btn.dataset.copyHook)];
        if (h && await C.copyText(h)) C.showToast('Hook nusxalandi!', 'ok');
      });
    });
    container.querySelector('#btnSaveShotNote')?.addEventListener('click', () => {
      s.modesData.edit.shotScratchpad = container.querySelector('#shotScratchpad').value;
      C.saveState();
      C.showToast('Kadr qaydnomasi saqlandi.', 'ok');
    });

    // Gaming Mode bindings
    container.querySelector('#btnGamingTimerToggle')?.addEventListener('click', () => {
      if (gamingSessionStart) {
        clearInterval(gamingSessionInterval);
        gamingSessionInterval = null;
        const mins = Math.max(1, Math.round((Date.now() - gamingSessionStart) / 60000));
        gamingSessionStart = null;
        C.showToast(`O'yin sessiyasi tugadi (${mins} daqiqa).`, 'info');
      } else {
        gamingSessionStart = Date.now();
        gamingSessionInterval = setInterval(() => {
          const el = document.getElementById('gamingSessionClock');
          if (el && gamingSessionStart) el.textContent = formatDuration(Math.floor((Date.now() - gamingSessionStart) / 1000));
        }, 1000);
        C.showToast("O'yin sessiya taymeri boshlandi.", 'ok');
      }
      renderModes();
    });
    container.querySelector('#gamingMatchForm')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const mins = gamingSessionStart ? Math.max(1, Math.round((Date.now() - gamingSessionStart) / 60000)) : 20;
      s.modesData.gaming.matches.unshift({
        id: C.uid('gm'),
        game: String(fd.get('game') || 'PUBG Mobile').trim(),
        result: String(fd.get('result') || "G'alaba"),
        note: String(fd.get('note') || '').trim(),
        durationMin: mins,
        date: C.todayISO(0)
      });
      C.saveState();
      C.emitEvent('modes', 'gaming_match_logged', 'ok', 0, String(fd.get('result')));
      renderModes();
    });
    container.querySelectorAll('[data-del-match]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.modesData.gaming.matches = s.modesData.gaming.matches.filter((m) => m.id !== btn.dataset.delMatch);
        C.saveState();
        renderModes();
      });
    });
    container.querySelector('#btnSaveSens')?.addEventListener('click', () => {
      s.modesData.gaming.sensitivityVault = container.querySelector('#sensVaultArea').value;
      C.saveState();
      C.showToast('Sezgirlik profili saqlandi.', 'ok');
    });
    container.querySelectorAll('[data-gm-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const item = s.modesData.gaming.preMatchChecklist.find((x) => x.id === chk.dataset.gmChk);
        if (item) item.done = chk.checked;
        C.saveState();
        renderModes();
      });
    });

    // Study/Dev bindings
    container.querySelectorAll('[data-focus-min]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mins = Number(btn.dataset.focusMin);
        hooks.onStartTimer('Fokus Taymer', mins);
      });
    });
    container.querySelector('#btnSaveCode')?.addEventListener('click', () => {
      s.modesData.study.codeScratchpad = container.querySelector('#studyCodeArea').value;
      C.saveState();
      C.showToast('Kod qaydnomasi saqlandi.', 'ok');
    });
    container.querySelector('#btnCopyCode')?.addEventListener('click', async () => {
      const code = container.querySelector('#studyCodeArea').value;
      if (await C.copyText(code)) C.showToast('Kod nusxalandi!', 'ok');
    });
    container.querySelector('#btnPreviewCode')?.addEventListener('click', () => {
      const code = container.querySelector('#studyCodeArea').value;
      s.modesData.study.codeScratchpad = code;
      C.saveState();
      C.openModal('Jonli HTML/CSS Sinov Oynasi (Sandbox)', `<iframe class="preview-iframe" sandbox="allow-scripts" srcdoc="${C.escapeHtml(code)}"></iframe><div class="muted-xs" style="margin-top:6px">Xavfsiz sandbox rejimida ko'rsatilmoqda.</div>`);
    });

    // Night bindings
    container.querySelector('#btnSaveNightCfg')?.addEventListener('click', () => {
      s.modesData.night.quietStart = container.querySelector('#nightStart').value;
      s.modesData.night.quietEnd = container.querySelector('#nightEnd').value;
      C.saveState();
      C.showToast('Tungi soatlar saqlandi.', 'ok');
    });
  }

  /* =================================================================
     3. MAKROS KONSTRUKTORI (Visual Automation Builder & Runner)
     ================================================================= */
  const ACTION_TYPES = [
    { value: 'SPEAK_UZ', label: "SPEAK_UZ — O'zbekcha ovoz (TTS)" },
    { value: 'SWITCH_MODE', label: "SWITCH_MODE — Rejimga o'tish" },
    { value: 'START_TIMER', label: 'START_TIMER — Taymer (daqiqa)' },
    { value: 'OPEN_URL_OR_APP', label: 'OPEN_URL_OR_APP — Havola / App ochish' },
    { value: 'COPY_CLIPBOARD', label: 'COPY_CLIPBOARD — Buferga nusxalash' },
    { value: 'SAVE_MEMORY', label: 'SAVE_MEMORY — Xotiraga yozish' },
    { value: 'CREATE_TASK', label: 'CREATE_TASK — Vazifa yaratish' },
    { value: 'RUN_AI_PROMPT', label: 'RUN_AI_PROMPT — AI prompt yuborish' }
  ];

  const TRIGGER_LABELS = {
    manual: 'Qo\'lda (1-bosish)',
    phrase: 'Aniq ibora',
    contains_or: 'Kalit so\'z (YOKI)',
    contains_and: 'Kalit so\'z (VA)',
    mode_activated: 'Rejim yoqilganda'
  };

  async function executeMacro(macro, dryRun = false) {
    if (!macro) return;
    const logs = [];
    lastMacroRunName = `${macro.name}${dryRun ? ' (Simulyatsiya)' : ''}`;
    const steps = macro.steps || [];

    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      if (st.enabled === false) {
        logs.push({ status: 'skip', text: `${i + 1}. [${st.type}] O'tkazib yuborildi (o'chirilgan)` });
        continue;
      }
      if (dryRun) {
        logs.push({ status: 'ok', text: `${i + 1}. [TEST ${st.type}] "${st.value || ''}" — bajarilishga tayyor.` });
        continue;
      }
      try {
        switch (st.type) {
          case 'SPEAK_UZ': {
            const res = AI.speakUz(st.value || 'Bajarildi.');
            logs.push({ status: res.ok ? 'ok' : 'skip', text: `${i + 1}. [SPEAK_UZ] ${res.ok ? "O'qildi" : res.reason}` });
            break;
          }
          case 'SWITCH_MODE': {
            setMode(st.value || 'standard', false);
            logs.push({ status: 'ok', text: `${i + 1}. [SWITCH_MODE] ${C.getModeMeta(st.value).name} faollashdi.` });
            break;
          }
          case 'START_TIMER': {
            const mins = Math.max(1, Number(st.value) || 5);
            hooks.onStartTimer(st.label || macro.name, mins);
            logs.push({ status: 'ok', text: `${i + 1}. [START_TIMER] ${mins} daqiqalik taymer boshlandi.` });
            break;
          }
          case 'OPEN_URL_OR_APP': {
            const safe = C.validateSafeUrl(st.value);
            if (!safe) {
              logs.push({ status: 'err', text: `${i + 1}. [OPEN_URL] Xavfsiz bo'lmagan havola rad etildi.` });
            } else {
              window.open(safe, '_blank', 'noopener,noreferrer');
              logs.push({ status: 'ok', text: `${i + 1}. [OPEN_URL] Ochildi: ${safe}` });
            }
            break;
          }
          case 'COPY_CLIPBOARD': {
            const copied = await C.copyText(st.value || '');
            logs.push({ status: copied ? 'ok' : 'err', text: `${i + 1}. [COPY] ${copied ? 'Buferga nusxalandi.' : 'Nusxalab bo\'lmadi.'}` });
            break;
          }
          case 'SAVE_MEMORY': {
            C.getState().memories.unshift({
              id: C.uid('mem'),
              title: `${macro.name} (${C.formatClockTime()})`,
              category: 'Texnik',
              content: String(st.value || ''),
              tags: ['makros', 'avto'],
              importance: 3,
              useInContext: false,
              createdAt: new Date().toISOString()
            });
            C.saveState();
            logs.push({ status: 'ok', text: `${i + 1}. [SAVE_MEMORY] Xotiraga yozildi.` });
            break;
          }
          case 'CREATE_TASK': {
            C.getState().tasks.unshift({
              id: C.uid('tsk'),
              title: String(st.value || macro.name),
              category: 'Umumiy',
              priority: "O'rta",
              due: C.todayISO(0),
              done: false,
              createdAt: new Date().toISOString()
            });
            C.saveState();
            logs.push({ status: 'ok', text: `${i + 1}. [CREATE_TASK] Vazifa yaratildi.` });
            break;
          }
          case 'RUN_AI_PROMPT': {
            const res = await AI.generateReply(String(st.value || ''), C.getState().chat);
            C.openAiDrawer(`Makros: ${macro.name}`, res.text);
            logs.push({ status: res.fallback ? 'skip' : 'ok', text: `${i + 1}. [RUN_AI_PROMPT] Javob olindi (${res.engine}).` });
            break;
          }
          default:
            logs.push({ status: 'skip', text: `${i + 1}. Noma'lum amal turi: ${st.type}` });
        }
      } catch (err) {
        logs.push({ status: 'err', text: `${i + 1}. [${st.type}] Xato: ${err.message}` });
      }
    }

    lastMacroRunLog = logs;
    C.emitEvent('macros', dryRun ? 'dry_run' : 'execute', logs.some((l) => l.status === 'err') ? 'warn' : 'ok', 0, macro.name);
    C.showToast(dryRun ? `Simulyatsiya tugadi: ${macro.name}` : `Makros bajarildi: ${macro.name}`, 'ok');
    hooks.onDataUpdated();
    renderMacros();
    return logs;
  }

  function openMacroEditor(existing = null) {
    const draft = existing
      ? JSON.parse(JSON.stringify(existing))
      : {
          id: C.uid('mac'),
          name: '',
          description: '',
          enabled: true,
          triggerType: 'manual',
          triggerValue: '',
          steps: [{ id: C.uid('st'), type: 'SPEAK_UZ', enabled: true, value: 'Makros bajarildi!', label: '' }]
        };

    const renderModal = (body, close) => {
      const stepsHtml = draft.steps.map((st, idx) => `
        <div class="pipeline-step ${st.enabled === false ? 'disabled' : ''}">
          <div class="pipeline-head">
            <label class="checkbox-row">
              <input type="checkbox" data-st-en="${idx}" ${st.enabled !== false ? 'checked' : ''} />
              <strong class="mono">#${idx + 1}</strong>
            </label>
            <div class="btn-row-tight">
              <button class="btn-xs" type="button" data-st-up="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
              <button class="btn-xs" type="button" data-st-down="${idx}" ${idx === draft.steps.length - 1 ? 'disabled' : ''}>↓</button>
              <button class="btn-xs danger" type="button" data-st-del="${idx}">✕</button>
            </div>
          </div>
          <select class="input" data-st-type="${idx}">
            ${ACTION_TYPES.map((t) => `<option value="${t.value}" ${st.type === t.value ? 'selected' : ''}>${t.label}</option>`).join('')}
          </select>
          ${st.type === 'SWITCH_MODE'
            ? `<select class="input" data-st-val="${idx}">${C.MODES_META.map((m) => `<option value="${m.id}" ${st.value === m.id ? 'selected' : ''}>${m.name}</option>`).join('')}</select>`
            : `<input type="text" class="input" data-st-val="${idx}" value="${C.escapeHtml(st.value || '')}" placeholder="Qiymat (matn, daqiqa, https://..., tg://..., prompt)" />`}
          ${st.type === 'START_TIMER'
            ? `<input type="text" class="input" data-st-label="${idx}" value="${C.escapeHtml(st.label || '')}" placeholder="Taymer nomi" />`
            : ''}
        </div>
      `).join('');

      body.innerHTML = `
        <div class="form-stack">
          <label class="field"><span>Makros nomi</span><input id="macName" class="input" value="${C.escapeHtml(draft.name)}" placeholder="Masalan: Kechki reja" /></label>
          <label class="field"><span>Tavsif</span><input id="macDesc" class="input" value="${C.escapeHtml(draft.description)}" placeholder="Nima bajaradi..." /></label>
          <div class="form-grid-2">
            <label class="field">
              <span>Trigger turi</span>
              <select id="macTrigType" class="input">
                ${Object.entries(TRIGGER_LABELS).map(([k, v]) => `<option value="${k}" ${draft.triggerType === k ? 'selected' : ''}>${v}</option>`).join('')}
              </select>
            </label>
            <label class="field">
              <span>Trigger qiymati</span>
              <input id="macTrigVal" class="input" value="${C.escapeHtml(draft.triggerValue)}" placeholder="ibora / so'zlar / edit" />
            </label>
          </div>
          <label class="checkbox-row"><input type="checkbox" id="macEnabled" ${draft.enabled !== false ? 'checked' : ''} /><span>Makros faol</span></label>
          <div class="card-head" style="margin:6px 0 0">
            <h3>Bosqichlar (${draft.steps.length})</h3>
            <button class="btn-xs gold" id="btnAddStep" type="button">+ Bosqich qo'shish</button>
          </div>
          <div class="stack-list">${stepsHtml}</div>
          <div class="row-end" style="margin-top:8px">
            <button class="btn-secondary" id="btnDryRunDraft" type="button">Test (Simulyatsiya)</button>
            <button class="btn-primary" id="btnSaveMacro" type="button">Saqlash</button>
          </div>
        </div>
      `;

      const syncMeta = () => {
        draft.name = body.querySelector('#macName').value.trim();
        draft.description = body.querySelector('#macDesc').value.trim();
        draft.triggerType = body.querySelector('#macTrigType').value;
        draft.triggerValue = body.querySelector('#macTrigVal').value.trim();
        draft.enabled = body.querySelector('#macEnabled').checked;
      };

      body.querySelectorAll('[data-st-en]').forEach((el) => el.addEventListener('change', () => {
        draft.steps[Number(el.dataset.stEn)].enabled = el.checked;
        syncMeta(); renderModal(body, close);
      }));
      body.querySelectorAll('[data-st-type]').forEach((el) => el.addEventListener('change', () => {
        const st = draft.steps[Number(el.dataset.stType)];
        st.type = el.value;
        if (st.type === 'SWITCH_MODE') st.value = 'edit';
        syncMeta(); renderModal(body, close);
      }));
      body.querySelectorAll('[data-st-val]').forEach((el) => el.addEventListener('input', () => {
        draft.steps[Number(el.dataset.stVal)].value = el.value;
      }));
      body.querySelectorAll('[data-st-label]').forEach((el) => el.addEventListener('input', () => {
        draft.steps[Number(el.dataset.stLabel)].label = el.value;
      }));
      body.querySelectorAll('[data-st-up]').forEach((el) => el.addEventListener('click', () => {
        const i = Number(el.dataset.stUp);
        if (i <= 0) return;
        [draft.steps[i - 1], draft.steps[i]] = [draft.steps[i], draft.steps[i - 1]];
        syncMeta(); renderModal(body, close);
      }));
      body.querySelectorAll('[data-st-down]').forEach((el) => el.addEventListener('click', () => {
        const i = Number(el.dataset.stDown);
        if (i >= draft.steps.length - 1) return;
        [draft.steps[i + 1], draft.steps[i]] = [draft.steps[i], draft.steps[i + 1]];
        syncMeta(); renderModal(body, close);
      }));
      body.querySelectorAll('[data-st-del]').forEach((el) => el.addEventListener('click', () => {
        draft.steps.splice(Number(el.dataset.stDel), 1);
        syncMeta(); renderModal(body, close);
      }));
      body.querySelector('#btnAddStep').addEventListener('click', () => {
        syncMeta();
        draft.steps.push({ id: C.uid('st'), type: 'SPEAK_UZ', enabled: true, value: '', label: '' });
        renderModal(body, close);
      });
      body.querySelector('#btnDryRunDraft').addEventListener('click', () => {
        syncMeta();
        executeMacro({ ...draft, name: draft.name || 'Yangi makros' }, true);
      });
      body.querySelector('#btnSaveMacro').addEventListener('click', () => {
        syncMeta();
        if (!draft.name) return C.showToast('Makros nomini kiriting.', 'warn');
        if (!draft.steps.length) return C.showToast("Kamida 1 ta bosqich qo'shing.", 'warn');
        const s = C.getState();
        const idx = s.macros.findIndex((m) => m.id === draft.id);
        if (idx >= 0) s.macros[idx] = draft;
        else s.macros.unshift(draft);
        C.saveState();
        C.emitEvent('macros', idx >= 0 ? 'macro_updated' : 'macro_created', 'ok', 0, draft.name);
        C.showToast('Makros saqlandi!', 'ok');
        close();
        renderMacros();
        hooks.onDataUpdated();
      });
    };

    C.openModal(existing ? 'Makrosni Tahrirlash' : 'Yangi Makros Yaratish', '', renderModal);
  }

  function renderMacros() {
    const container = document.getElementById('macrosContainer');
    if (!container) return;
    const macros = C.getState().macros || [];

    const logHtml = lastMacroRunLog.length
      ? `
        <div class="card">
          <div class="card-head">
            <h3>So'nggi Ishga Tushish Jurnali — ${C.escapeHtml(lastMacroRunName)}</h3>
            <button class="btn-xs" id="btnClearRunLog" type="button">Tozalash</button>
          </div>
          <div class="stack-list">
            ${lastMacroRunLog.map((l) => `<div class="run-log-item ${l.status}">${C.escapeHtml(l.text)}</div>`).join('')}
          </div>
        </div>
      `
      : '';

    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>Makros Konstruktori (${macros.length})</h2>
          <div class="btn-row-tight">
            <button class="btn-primary" id="btnNewMacro" type="button">+ Yangi Makros</button>
            <button class="btn-xs" id="btnExportMacros" type="button">JSON</button>
            <label class="btn-xs file-btn">Import<input type="file" id="inputImportMacros" accept=".json,application/json" hidden /></label>
          </div>
        </div>
        <p class="muted-sm">Kodsiz ko'p bosqichli avtomatlashtirish. Har bir makrosni test (simulyatsiya) qilish, bosqichlarini yuqori/pastga surish va ovozli ibora bilan ishlatish mumkin.</p>
        <div class="stack-list">
          ${macros.map((m) => `
            <div class="item-card">
              <div class="item-top">
                <div>
                  <div class="item-title">${C.escapeHtml(m.name)} ${m.enabled === false ? '<span class="badge-danger">O\'chiq</span>' : '<span class="badge-ok">Faol</span>'}</div>
                  <div class="muted-xs">${C.escapeHtml(m.description || '')}</div>
                </div>
                <span class="badge-cyan">${C.escapeHtml(TRIGGER_LABELS[m.triggerType] || m.triggerType)}</span>
              </div>
              <div class="item-meta">
                <span>Trigger: <code>${C.escapeHtml(m.triggerValue || '1-bosish')}</code></span>
                <span>•</span>
                <span>${(m.steps || []).length} ta bosqich</span>
              </div>
              <div class="btn-row-tight">
                <button class="btn-xs gold" type="button" data-run-mac="${m.id}">▶ Ishga tushirish</button>
                <button class="btn-xs" type="button" data-dry-mac="${m.id}">Test (Simulyatsiya)</button>
                <button class="btn-xs" type="button" data-edit-mac="${m.id}">Tahrirlash</button>
                <button class="btn-xs danger" type="button" data-del-mac="${m.id}">O'chirish</button>
              </div>
            </div>
          `).join('') || '<div class="empty-state">Makroslar mavjud emas.</div>'}
        </div>
      </div>
      ${logHtml}
    `;

    container.querySelector('#btnNewMacro')?.addEventListener('click', () => openMacroEditor(null));
    container.querySelector('#btnClearRunLog')?.addEventListener('click', () => { lastMacroRunLog = []; renderMacros(); });
    container.querySelector('#btnExportMacros')?.addEventListener('click', () => {
      C.downloadFile(`jarvis_macros_${C.todayISO(0)}.json`, JSON.stringify(macros, null, 2));
      C.showToast('Makroslar JSON eksport qilindi.', 'ok');
    });
    container.querySelector('#inputImportMacros')?.addEventListener('change', (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const data = C.safeJsonParse(reader.result, null);
        if (!Array.isArray(data)) {
          return C.showToast("Makros JSON xatosi: ro'yxat (array) bo'lishi kerak.", 'err');
        }
        const validTypes = ACTION_TYPES.map((a) => a.value);
        const imported = [];
        for (const item of data) {
          if (!item || typeof item !== 'object' || !item.name || !Array.isArray(item.steps)) continue;
          const cleanSteps = item.steps
            .filter((st) => st && validTypes.includes(st.type))
            .map((st) => ({
              id: st.id || C.uid('st'),
              type: st.type,
              enabled: st.enabled !== false,
              value: String(st.value ?? ''),
              label: String(st.label ?? '')
            }));
          if (!cleanSteps.length) continue;
          imported.push({
            id: C.uid('mac'),
            name: String(item.name),
            description: String(item.description || ''),
            enabled: item.enabled !== false,
            triggerType: Object.keys(TRIGGER_LABELS).includes(item.triggerType) ? item.triggerType : 'manual',
            triggerValue: String(item.triggerValue || ''),
            steps: cleanSteps
          });
        }
        if (!imported.length) {
          return C.showToast("Yaroqli makros sxemasi topilmadi.", 'err');
        }
        C.getState().macros.push(...imported);
        C.saveState();
        C.emitEvent('macros', 'import_json', 'ok', 0, `${imported.length} makros`);
        C.showToast(`${imported.length} ta makros import qilindi.`, 'ok');
        renderMacros();
        hooks.onDataUpdated();
      };
      reader.readAsText(file);
      ev.target.value = '';
    });

    container.querySelectorAll('[data-run-mac]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = macros.find((x) => x.id === btn.dataset.runMac);
        if (m) executeMacro(m, false);
      });
    });
    container.querySelectorAll('[data-dry-mac]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = macros.find((x) => x.id === btn.dataset.dryMac);
        if (m) executeMacro(m, true);
      });
    });
    container.querySelectorAll('[data-edit-mac]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = macros.find((x) => x.id === btn.dataset.editMac);
        if (m) openMacroEditor(m);
      });
    });
    container.querySelectorAll('[data-del-mac]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await C.openConfirm({
          title: "Makrosni o'chirish",
          message: "Ushbu makrosni o'chirishni xohlaysizmi?",
          confirmLabel: "O'chirish"
        });
        if (!ok) return;
        const s = C.getState();
        s.macros = s.macros.filter((x) => x.id !== btn.dataset.delMac);
        C.saveState();
        C.emitEvent('macros', 'macro_deleted', 'warn', 0, btn.dataset.delMac);
        renderMacros();
        hooks.onDataUpdated();
      });
    });
  }

  window.JarvisSuites = {
    setHooks,
    renderRadar,
    renderModes,
    renderMacros,
    setMode,
    executeMacro,
    openAnalyticsModal
  };
})();
