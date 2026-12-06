/**
 * WhatsAppEX
 * Copyright (c) 2026 AMR AHMED
 *
 * Licensed under the MIT License. See the LICENSE file in the
 * repository root for the full text.
 */
// Content script for web.whatsapp.com (WhatsApp Web only).
// Floating panel: tabbed, scrollable. Scans group IDs, delayed posting to saved
// groups, auto-reply. Extension point: window.WASender.addButton(label, onClick, kind)
(function () {
  if (document.getElementById('wa-sender-panel')) return;
  if (!location.hostname.includes('whatsapp')) return;

  // ================= shared =================
  function makeShell(title, bodyHTML) {
    const panel = document.createElement('div');
    panel.id = 'wa-sender-panel';
    panel.innerHTML = `<div class="wa-head" id="wa-drag"><span class="wa-title">${title}</span><span class="wa-status" id="wa-status">Ready</span><button id="wa-hide" title="Collapse panel">—</button></div>
      <div class="wa-tabs" id="wa-tabs"></div>
      <div class="wa-body" id="wa-scroll">${bodyHTML}</div>
      <div class="wa-foot"><div class="wa-foot-bar"><span>Log</span><button id="wa-log-clear" title="Clear log">Clear</button></div><div id="wa-log">Ready. Stay logged in.\n</div></div>`;
    document.body.appendChild(panel);
    const minBtn = document.createElement('button');
    minBtn.id = 'wa-sender-min'; minBtn.textContent = '📤'; minBtn.title = 'Show Sender';
    minBtn.style.display = 'none';
    document.body.appendChild(minBtn);
    const $ = (id) => document.getElementById(id);
    const log = (m) => {
      const el = $('wa-log'); el.textContent += m + '\n'; el.scrollTop = el.scrollHeight;
      const st = $('wa-status'); if (st) st.textContent = String(m).replace(/^[^\w\[]+/, '').slice(0, 40);
    };
    $('wa-log-clear').onclick = () => { $('wa-log').textContent = ''; };
    $('wa-hide').onclick = () => { panel.style.display = 'none'; minBtn.style.display = 'block'; };
    minBtn.onclick = () => { panel.style.display = 'flex'; minBtn.style.display = 'none'; };
    // tabs: every .wa-section[data-tab] becomes a tab
    const secs = [...panel.querySelectorAll('.wa-section')];
    const tabs = $('wa-tabs');
    const show = (name) => {
      secs.forEach((sc) => sc.classList.toggle('active', sc.dataset.tab === name));
      [...tabs.children].forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
      $('wa-scroll').scrollTop = 0;
    };
    secs.forEach((sc) => {
      const t = document.createElement('button');
      t.className = 'wa-tab'; t.dataset.tab = sc.dataset.tab; t.textContent = sc.dataset.label;
      t.onclick = () => show(sc.dataset.tab);
      tabs.appendChild(t);
    });
    show(secs[0].dataset.tab);
    const head = $('wa-drag');
    let x = 0, y = 0, drag = false;
    head.onmousedown = (e) => { if (e.target.tagName === 'BUTTON') return; drag = true; x = e.clientX - panel.offsetLeft; y = e.clientY - panel.offsetTop; e.preventDefault(); };
    document.addEventListener('mouseup', () => (drag = false));
    document.addEventListener('mousemove', (e) => {
      if (!drag) return;
      const nl = Math.min(Math.max(0, e.clientX - x), window.innerWidth - 80);
      const nt = Math.min(Math.max(0, e.clientY - y), window.innerHeight - 40);
      panel.style.right = 'auto'; panel.style.left = nl + 'px'; panel.style.top = nt + 'px';
    });
    window.WASender = window.WASender || {};
    window.WASender.addButton = (label, onClick, kind = 'secondary') => {
      const b = document.createElement('button');
      b.className = 'wa-btn ' + kind; b.textContent = label; b.onclick = onClick;
      $('wa-future-buttons').appendChild(b); return b;
    };
    return { $, log, show };
  }
  const store = {
    get(k) {
      return new Promise((res) => {
        try {
          if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return res(undefined);
          chrome.storage.local.get(k, (v) => {
            try { res(v ? v[k] : undefined); } catch (_) { res(undefined); }
          });
        } catch (_) { res(undefined); }
      });
    },
    set(o) {
      return new Promise((res) => {
        try {
          if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return res();
          chrome.storage.local.set(o, () => res());
        } catch (_) { res(); }
      });
    },
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);

  // ================= WHATSAPP (unchanged logic) =================
  function runWhatsApp() {
    const { $, log, show } = makeShell('📤 WA Group Sender', `
      <div class="wa-warn">⚠️ Bulk posting and auto-reply break WhatsApp's rules and can get your number <b>banned</b>. Use a spare number and small batches.</div>
      <div class="wa-resume" id="wa-resume-box" style="display:none">
        <div>⏸ An unfinished Auto Post run was found.</div>
        <button class="wa-btn" id="wa-resume">▶️ Resume unfinished run</button>
        <button class="wa-btn secondary" id="wa-discard">🗑 Discard it</button>
      </div>

      <div class="wa-section" data-tab="groups" data-label="Groups">
        <div class="wa-card"><h4>Record groups</h4>
          <button class="wa-btn" id="wa-rec">➕ Record THIS open group</button>
          <button class="wa-btn secondary" id="wa-thisid">🆔 Show THIS group ID only</button>
          <button class="wa-btn secondary" id="wa-clickcopy">📋 Copy-on-click: OFF</button>
          <button class="wa-btn secondary" id="wa-copyname">📝 Copy Groups Name: OFF</button>
          <button class="wa-btn secondary" id="wa-auto">🤖 Auto-record: OFF (just click groups)</button>
          <div class="wa-hint">Copy Groups Name ON: <b>double-click</b> a group row to copy <b>"name": "...",</b>. Single click just opens it.</div>
        </div>
        <div class="wa-card"><h4>Saved list</h4>
          <button class="wa-btn secondary" id="wa-copy">📋 Copy groups JSON</button>
          <button class="wa-btn secondary" id="wa-dl">⬇️ Download groups.json</button>
          <button class="wa-btn secondary" id="wa-names">📝 Copy chat NAMES list (fallback)</button>
          <label>Load groups.json file (saved once, reused)</label>
          <input type="file" id="wa-loadjson" accept=".json" />
        </div>
        <div class="wa-card"><h4>Other tools</h4>
          <button class="wa-btn secondary" id="wa-scan">🔍 Auto-scan all (old method, may give 0)</button>
          <button class="wa-btn secondary" id="wa-diag">🔧 Diagnose page (why 0?)</button>
          <label>📊 Name + phone file → Contacts.vcf + groups.json</label>
          <input type="file" id="wa-excel" accept=".csv,.tsv,.txt,.xlsx,.xls" />
          <div class="wa-hint">Two columns: <b>Name</b> | <b>Phone</b>. Use CSV (Excel → Save As → CSV). Builds Contacts.vcf and merges names into the saved list.</div>
        </div>
      </div>

      <div class="wa-section" data-tab="post" data-label="Post">
        <div class="wa-card"><h4>Message</h4>
          <label>Message file (post.txt)</label>
          <input type="file" id="wa-file" accept=".txt" />
          <div id="wa-post-preview">No file loaded. Choose <b>whatsAppMesseg/post.txt</b></div>
          <label>…or type the text here</label>
          <textarea id="wa-test-msg" rows="4" placeholder="Write post text here..."></textarea>
          <label>…or upload post file (.txt)</label>
          <input type="file" id="wa-test-file" accept=".txt" />
          <label>Image / small video (optional)</label>
          <input type="file" id="wa-test-media" multiple accept="image/*,video/*" />
          <div class="wa-hint" id="wa-test-media-hint">No media attached.</div>
        </div>
        <div class="wa-card"><h4>🧪 Test send (one group)</h4>
          <input type="text" id="wa-test-name" placeholder="Group name" />
          <button class="wa-btn" id="wa-test-send">📤 Test Send to this group</button>
        </div>
        <div class="wa-card"><h4>🚀 Auto Post (all saved groups)</h4>
          <label>↳ Start from this group (optional, starts from the NEXT one)</label>
          <input type="text" id="wa-startfrom" placeholder="Exact group name (empty = first group)" />
          <div class="wa-hint">Uses saved names. Stays on the <b>All</b> tab. Missing or closed chats are removed from the list automatically.</div>
          <button class="wa-btn" id="wa-autopost">🚀 Auto Post: send to all</button>
          <button class="wa-btn warn" id="wa-stop">⏹ Stop</button>
        </div>
      </div>

      <div class="wa-section" data-tab="timing" data-label="Timing">
        <div class="wa-card"><h4>Delay between groups</h4>
          <label>Random delay between each search (seconds), min → max</label>
          <div class="wa-inline">
            <input type="number" id="wa-min" value="8" min="3" title="min seconds" />
            <span>to</span>
            <input type="number" id="wa-max" value="18" min="5" title="max seconds" />
          </div>
        </div>
        <div class="wa-card"><h4>Batch pause</h4>
          <label>Send to N groups (random), then stop for a random time</label>
          <div class="wa-inline">
            <input type="number" id="wa-batch-min" value="20" min="1" title="min groups per batch" />
            <span>to</span>
            <input type="number" id="wa-batch-max" value="30" min="1" title="max groups per batch" />
            <span>groups</span>
          </div>
          <label>Then pause (hours)</label>
          <div class="wa-inline">
            <input type="number" id="wa-pause-min" value="1" min="0" step="0.5" title="min pause (hours)" />
            <span>to</span>
            <input type="number" id="wa-pause-max" value="3.5" min="0" step="0.5" title="max pause (hours)" />
            <span>h</span>
          </div>
          <div class="wa-hint">3.5 = 3:30. Pauses are clock-based, so resizing, another tab or PC sleep will not break them. Longer pauses lower risk but do not remove it.</div>
        </div>
        <div class="wa-card"><h4>🛡️ Media send confirmation</h4>
          <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="wa-continue-unconf" />
          <span>Continue to the next group if a media send cannot be confirmed (off = stop). Send is never clicked twice.</span></label>
        </div>
      </div>

      <div class="wa-section" data-tab="reply" data-label="Auto-Reply">
        <div class="wa-card"><h4>💬 Auto-Reply on keyword</h4>
          <button class="wa-btn secondary" id="wa-autoreply">💬 Auto-Reply: OFF</button>
          <div class="wa-hint">When ON: watches the <b>open chat</b>. If an incoming message contains a trigger word, one random reply is sent. Triggers come from #hashtags in your post (without #) or the box below.</div>
          <label>Triggers (comma-separated, optional)</label>
          <input type="text" id="wa-triggers" placeholder="info, detales, price" />
          <label>Replies (comma-separated, one is picked at random)</label>
          <textarea id="wa-replies" rows="4" placeholder="yes this item still exists, yes explain what you want"></textarea>
          <label>Cooldown between auto-replies (seconds)</label>
          <input type="number" id="wa-reply-cd" value="15" min="5" style="width:80px" />
        </div>
        <div class="wa-card"><h4>➕ Future buttons</h4><div id="wa-future-buttons"></div></div>
      </div>`);
    let stopFlag = false, scannedGroups = [];
    // ---- v1.12.2: Stop is checked before every click/paste/sleep of a running Auto Post / Scan ----
    let runBusy = 0;
    const stopErr = () => { const e = new Error('stopped'); e.isStop = true; return e; };
    const stopping = () => stopFlag && runBusy > 0;
    const checkStop = (what) => { if (stopping()) { log('   ⏹ Stop pressed — skipped: ' + what); throw stopErr(); } };
    const sleep = async (ms) => {
      const end = Date.now() + ms;
      while (true) {
        if (stopping()) throw stopErr();
        const left = end - Date.now();
        if (left <= 0) return;
        await new Promise((r) => setTimeout(r, Math.min(100, left)));
      }
    };
    (async () => {
      try {
        const [mn, mx, msg, grps, replies, triggers, replyCd, bmn, bmx, pmn, pmx, contUnconf] = await Promise.all([
          store.get('wa_min'), store.get('wa_max'), store.get('wa_msg'), store.get('wa_groups'),
          store.get('wa_replies'), store.get('wa_triggers'), store.get('wa_reply_cd'),
          store.get('wa_batch_min'), store.get('wa_batch_max'), store.get('wa_pause_min'), store.get('wa_pause_max'), store.get('wa_cont_unconf'),
        ]);
        if (mn) $('wa-min').value = mn; if (mx) $('wa-max').value = mx;
        if (msg) $('wa-post-preview').textContent = String(msg).slice(0, 800);
        if (grps?.length) { scannedGroups = grps; log(`Loaded ${grps.length} saved groups.`); }
        if (replies) $('wa-replies').value = replies;
        if (triggers) $('wa-triggers').value = triggers;
        if (replyCd) $('wa-reply-cd').value = replyCd;
        if (bmn) $('wa-batch-min').value = bmn; if (bmx) $('wa-batch-max').value = bmx;
        if (pmn) $('wa-pause-min').value = pmn; if (pmx) $('wa-pause-max').value = pmx;
        $('wa-continue-unconf').checked = !!contUnconf;
        $('wa-continue-unconf').onchange = () => store.set({ wa_cont_unconf: $('wa-continue-unconf').checked });
        $('wa-min').onchange = () => store.set({ wa_min: $('wa-min').value });
        $('wa-max').onchange = () => store.set({ wa_max: $('wa-max').value });
        $('wa-replies').onchange = () => store.set({ wa_replies: $('wa-replies').value });
        $('wa-triggers').onchange = () => store.set({ wa_triggers: $('wa-triggers').value });
        $('wa-reply-cd').onchange = () => store.set({ wa_reply_cd: $('wa-reply-cd').value });
        $('wa-batch-min').onchange = () => store.set({ wa_batch_min: $('wa-batch-min').value });
        $('wa-batch-max').onchange = () => store.set({ wa_batch_max: $('wa-batch-max').value });
        $('wa-pause-min').onchange = () => store.set({ wa_pause_min: $('wa-pause-min').value });
        $('wa-pause-max').onchange = () => store.set({ wa_pause_max: $('wa-pause-max').value });
      } catch (e) {
        log('⚠️ storage load skipped: ' + (e && e.message ? e.message : e));
      }
    })();
    // No auto-resume: an interrupted run only shows a Resume button.
    let resumeMode = false;
    const checkUnfinished = async () => {
      try {
        const r = await store.get('wa_run');
        $('wa-resume-box').style.display = (r && r.active && (r.i || r.resumeAt)) ? 'block' : 'none';
      } catch (_) {}
    };
    checkUnfinished();
    $('wa-resume').onclick = async () => {
      const t = (($('wa-test-msg').value || '').trim() || testFileText.trim() || (await store.get('wa_msg')) || '').trim();
      if (!t && !testMediaFiles.length) { log('⚠️ Cannot resume: post text is empty. Load post.txt or type text first.'); show('post'); return; }
      resumeMode = true; $('wa-resume-box').style.display = 'none';
      log('▶️ Resuming unfinished Auto Post…');
      $('wa-autopost').click();
    };
    $('wa-discard').onclick = async () => {
      try { await store.set({ wa_run: { active: false } }); } catch (_) {}
      $('wa-resume-box').style.display = 'none'; log('🗑 Unfinished run discarded.');
    };
    $('wa-file').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const text = await f.text();
      await store.set({ wa_msg: text });
      $('wa-post-preview').textContent = text.slice(0, 800);
      log(`Loaded post.txt: ${f.name} (${text.length} chars)`);
    };
    // ---- TEST SEND state ----
    let testFileText = '', testMediaFiles = [];
    $('wa-test-file').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      testFileText = await f.text();
      if (testFileText.trim() && !$('wa-test-msg').value.trim()) $('wa-test-msg').value = testFileText.slice(0, 2000);
      log(`Test file loaded: ${f.name} (${testFileText.length} chars)`);
    };
    $('wa-test-media').onchange = (e) => {
      testMediaFiles = [...(e.target.files || [])].filter(f => /^(image|video)\//i.test(f.type));
      $('wa-test-media-hint').textContent = testMediaFiles.length
        ? `Attached: ${testMediaFiles.length} media file(s): ${testMediaFiles.map(f => f.name).join(', ')}`
        : 'No media attached.';
      if (testMediaFiles.length) log(`Test media attached: ${testMediaFiles.length} file(s)`);
    };
    async function sendMediaWithCaption(files, caption) {
      const ms = { opened: false, clicked: false };
      try { return await sendMediaWithCaptionInner(files, caption, ms); }
      catch (e) {
        if (e && e.isStop) {
          if (ms.clicked) log('   ⏹ Stopped after Send was already clicked (once). Check this group manually; NOT re-sent.');
          else if (ms.opened) {
            log('   ⏹ Stopped before Send — closing the unsent draft (Send NOT clicked).');
            try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true })); } catch (_) {}
          }
        }
        throw e;
      }
    }
    async function sendMediaWithCaptionInner(files, caption, ms) {
      const mediaFiles = Array.isArray(files) ? files.filter(f => /^(image|video)\//i.test(f.type)) : (files ? [files] : []);
      if (!mediaFiles.length) return false;

      // Open WhatsApp's attachment menu and choose ONLY Photos & videos.
      const attachBtn = document.querySelector('button[aria-label="Attach"], div[aria-label="Attach"], button[data-testid="attach-button"], span[data-icon="attach-menu-plus"]');
      if (!attachBtn) { log('⚠️ Attach button not found.'); return false; }
      checkStop('Attach button click');
      attachBtn.click();
      await sleep(700);

      const candidates = [...document.querySelectorAll('button, li, div[role="button"]')];
      const mediaOpt = candidates.find(el => {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const r = el.getBoundingClientRect();
        return r.width > 30 && r.height > 20 && /photos\s*(?:&|and)\s*videos/.test(t);
      });
      if (mediaOpt) {
        checkStop('Photos & videos click (opens file chooser)');
        mediaOpt.click();
        await sleep(700);
      }

      // Use WhatsApp's own Photos & videos input, never our extension input.
      let fileInput = [...document.querySelectorAll('input[type="file"]')]
        .filter(input => !input.closest('#wa-sender-panel'))
        .find(input => {
          const accept = (input.getAttribute('accept') || '').toLowerCase();
          return accept.includes('image') && accept.includes('video');
        });
      if (!fileInput) fileInput = [...document.querySelectorAll('input[type="file"]')]
        .filter(input => !input.closest('#wa-sender-panel'))
        .find(input => /image|video/i.test(input.getAttribute('accept') || ''));
      if (!fileInput) { log('⚠️ Photos & videos file input not found.'); return false; }

      checkStop('attaching files');
      const dt = new DataTransfer();
      for (const file of mediaFiles) dt.items.add(file);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      ms.opened = true;
      await sleep(3000);

      // Find the media preview/dialog. This is important: do NOT use the normal
      // chat footer Send button while a media draft is open.
      const getMediaRoots = () => [...document.querySelectorAll(
        '[role="dialog"], [data-testid*="media"], [data-testid*="compose"], [data-testid*="media-viewer"]'
      )].filter(el => !el.closest('#wa-sender-panel') && isVisibleEl(el));

      // Media preview caption field. Do not touch the normal chat composer.
      let capRef = null;
      if (caption && caption.trim()) {
        let capBox = [...document.querySelectorAll('div[contenteditable="true"]')]
          .filter(el => !el.closest('#wa-sender-panel'))
          .find(el => {
            const aria = (el.getAttribute('aria-label') || '').toLowerCase();
            const testid = (el.getAttribute('data-testid') || '').toLowerCase();
            return /caption|add a caption/.test(aria) || /caption/.test(testid);
          });
        if (!capBox) capBox = [...document.querySelectorAll('div[contenteditable="true"]')]
          .filter(el => !el.closest('#wa-sender-panel'))
          .find(el => {
            const r = el.getBoundingClientRect();
            return r.width > 150 && r.height > 10 && el.closest('[role="dialog"], [data-testid*="media"], [data-testid*="compose"], [data-testid*="media-viewer"]');
          });
        if (capBox) {
          capRef = capBox;
          checkStop('caption paste');
          const method = await pasteIntoCompose(capBox, caption.trim());
          if (method) log('   media caption set via ' + method);
          await sleep(700);
        } else {
          log('⚠️ Media caption box not found.');
          return false;
        }
      }

      // IMPORTANT: only click Send belonging to the media preview/dialog.
      // Never click the normal chat footer Send here.
      const findMediaSendButton = () => {
        // WhatsApp changes the Send icon's color and internal markup between
        // releases. Identify the media-composer control by semantics first,
        // then by its stable lower-right position inside the media preview.
        const roots = getMediaRoots();
        const semanticSelectors = [
          'button[data-testid="compose-btn-send"]',
          '[role="button"][data-testid="compose-btn-send"]',
          '[data-testid="send"]',
          'button[aria-label*="send" i]',
          'button[aria-label*="إرسال"]',
          '[role="button"][aria-label*="send" i]',
          '[role="button"][aria-label*="إرسال"]',
          'button[title*="send" i]',
          '[role="button"][title*="send" i]',
          '[data-icon*="send" i]',
          'svg[data-icon*="send" i]',
          'span[data-icon*="send" i]',
          'button svg',
          '[role="button"] svg'
        ];

        const pool = [];
        for (const root of roots) {
          for (const sel of semanticSelectors) {
            try { pool.push(...root.querySelectorAll(sel)); } catch (_) {}
          }
        }
        // Search page-level semantics too: some WhatsApp builds place the
        // media composer outside role=dialog and outside data-testid roots.
        for (const sel of semanticSelectors) {
          try { pool.push(...document.querySelectorAll(sel)); } catch (_) {}
        }

        const toButton = (el) => el && (el.closest('button,[role="button"]') || el);
        const visibleButton = (el) => {
          const b = toButton(el);
          if (!b || !isVisibleEl(b) || b.closest('#wa-sender-panel') || b.closest('footer')) return null;
          const r = b.getBoundingClientRect();
          if (r.width < 28 || r.height < 28 || r.width > 110 || r.height > 110) return null;
          if (b.disabled || b.getAttribute('aria-disabled') === 'true') return null;
          return b;
        };

        const semantic = [...new Set(pool.map(visibleButton).filter(Boolean))];
        const score = (b) => {
          const r = b.getBoundingClientRect();
          const label = [
            b.getAttribute('aria-label'), b.getAttribute('title'),
            b.getAttribute('data-testid'), b.getAttribute('data-icon'),
            b.innerText, b.textContent
          ].filter(Boolean).join(' ').toLowerCase();
          let n = 0;
          if (/send|إرسال/.test(label)) n += 10000;
          if (/compose-btn-send/.test(label)) n += 5000;
          n += Math.max(0, window.innerWidth - r.right) * -1;
          n += Math.max(0, window.innerHeight - r.bottom) * -1;
          return n;
        };
        if (semantic.length) {
          semantic.sort((a, b) => score(b) - score(a));
          return semantic[0];
        }

        // Last-resort fallback for the black-icon redesign: while a media
        // preview is open, its Send action remains the prominent round control
        // at the lower-right. Restrict candidates to a visible media-preview
        // root where possible and never consider the normal chat footer.
        const previewRoots = roots.filter(root =>
          root.querySelector('img, video, [data-testid*="media"], [data-testid*="thumbnail"]')
        );
        const searchRoots = previewRoots.length ? previewRoots : roots;
        const fallback = [];
        for (const root of searchRoots) {
          for (const el of root.querySelectorAll('button,[role="button"]')) {
            const b = visibleButton(el);
            if (!b || fallback.includes(b)) continue;
            const r = b.getBoundingClientRect();
            // WhatsApp's media Send button is a compact round control near
            // the bottom-right edge of the media composer.
            if (r.right < window.innerWidth * 0.55 || r.bottom < window.innerHeight * 0.45) continue;
            if (Math.abs(r.width - r.height) > 24) continue;
            fallback.push(b);
          }
        }
        if (!fallback.length) return null;
        fallback.sort((a, b) => {
          const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
          return rb.bottom - ra.bottom || rb.right - ra.right;
        });
        return fallback[0];
      };
      // Give WhatsApp enough time to finish rendering the preview and enable Send.
      let sendBtn = null;
      for (let i = 0; i < 40; i++) {
        sendBtn = findMediaSendButton();
        if (sendBtn) break;
        await sleep(300);
      }
      if (!sendBtn) {
        log('⚠️ Media preview opened but its Send button was not found. Staying on this group.');
        return false;
      }

      // ---- v1.12.1: robust confirmation, ONE click only ----
      const outSel = '#main .message-out, #main [data-id^="true_"]';
      const outCount = () => document.querySelectorAll(outSel).length;
      const lastOutHasClock = () => {
        const all = document.querySelectorAll(outSel);
        const last = all[all.length - 1];
        return !!(last && last.querySelector('[data-icon="msg-time"], [data-icon="status-time"]'));
      };
      // exclude the normal chat composer/footer: it never closes
      const rootsBefore = getMediaRoots().filter(el => !el.closest('footer') && !el.querySelector('footer') && !el.matches('[data-testid="conversation-compose-box-input"]'));
      const outBefore = outCount();
      const gone = (el) => !el || !el.isConnected || !isVisibleEl(el);
      const signals = () => {
        const sendGone = gone(sendBtn);
        const capGone = capRef ? gone(capRef) : true;
        const rootsGone = rootsBefore.length ? rootsBefore.every(gone) : true;
        const outInc = outCount() > outBefore;
        const clock = lastOutHasClock();
        // Draft is closed only when the exact elements we used are gone.
        let closed = sendGone && capGone && rootsGone;
        if (closed && !capRef && !rootsBefore.length && !outInc) closed = false; // too little evidence
        return { sendGone, capGone, rootsGone, outInc, clock, closed };
      };
      const fmt = (g) => `sendBtnGone=${g.sendGone} captionGone=${g.capGone} previewGone=${g.rootsGone} newOutgoingMsg=${g.outInc} clockIcon=${g.clock}`;

      // Click ONCE. We never click Send a second time: if the first click
      // worked, a second click could send the same media twice.
      checkStop('media Send click');
      ms.clicked = true;
      try { sendBtn.click(); } catch (_) { try { realClick(sendBtn); } catch (__) {} }
      log('   📤 clicked media Send (once) — waiting for WhatsApp to finish sending...');

      let last = null, closedSince = 0, sentSince = 0;
      const t0 = Date.now();
      while (Date.now() - t0 < 35000) {
        await sleep(400);
        const g = signals(); last = g;
        // Signal A: preview gone (stable for 1s)
        if (g.closed) { if (!closedSince) closedSince = Date.now(); } else closedSince = 0;
        if (closedSince && Date.now() - closedSince >= 1000) {
          log('   ✅ Media sent: preview closed (' + fmt(g) + ')');
          return true;
        }
        // Signal B: outgoing message appeared and its clock is gone, even if the
        // preview detection looks stale. The message IS sent, so never re-click.
        if (g.outInc && !g.clock) { if (!sentSince) sentSince = Date.now(); } else sentSince = 0;
        if (sentSince && Date.now() - sentSince >= 1500) {
          log('   ✅ Media sent: new outgoing message with no clock icon (' + fmt(g) + ')');
          if (!g.closed) {
            log('   ℹ️ Preview detection looked stale; NOT clicking Send again.');
            try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true })); } catch (_) {}
          }
          return true;
        }
      }
      last = signals();
      log('   ⏱️ Timeout (35s) waiting for send confirmation. Signals: ' + fmt(last));
      if (!last.sendGone) log('   · failed signal: media Send button is still on screen');
      if (!last.capGone) log('   · failed signal: caption input is still on screen');
      if (!last.rootsGone) log('   · failed signal: media preview dialog is still on screen');
      if (!last.outInc) log('   · failed signal: no new outgoing message was seen in the chat');
      if (last.outInc && last.clock) log('   · failed signal: outgoing message still shows the sending clock');
      log('   ℹ️ Send was clicked once and NOT repeated. Check this chat manually: the media may or may not have been sent.');
      return 'unconfirmed';
    }
    $('wa-test-send').onclick = async () => {
      const btn = $('wa-test-send'); btn.disabled = true;
      try {
        const name = ($('wa-test-name').value || '').trim();
        const typed = ($('wa-test-msg').value || '').trim();
        const text = typed || testFileText.trim();
        if (!name) { alert('Write the group name first.'); log('⚠️ Test send: group name empty.'); return; }
        if (!text && !testMediaFiles.length) { alert('The post is empty — write text, upload post file, or attach image/video first.'); log('⚠️ Test send blocked: post is empty.'); return; }
        log(`🧪 Test send → ${name} ...`);
        let opened = await searchOpenTop(name);
        // If open check was strict-fail but chat is actually open with compose — still send
        if (!opened && findComposeBox()) {
          log(`   compose present (header="${chatName()}") — sending anyway`);
          opened = true;
        }
        if (!opened) {
          log('⚠️ Group not found: ' + name + ' (header now="' + chatName() + '")');
          alert('Group not found: ' + name + '\n\nOpen the chat manually, then press Test Send again — or check the log for header vs name.');
          return;
        }
        await sleep(800);
        if (testMediaFiles.length) {
          const ok = await sendMediaWithCaption(testMediaFiles, text);
          log(ok === true ? '✅ Test media sent.' : ok === 'unconfirmed' ? '⚠️ Send clicked once but not confirmed — check the chat manually (not re-sent).' : '⚠️ Media preview open — confirm manually.');
        } else {
          const ok = await sendText(text);
          log(ok ? '✅ Test text sent.' : '❌ Send box not found — press 🔧 Diagnose and copy log.');
        }
      } finally { btn.disabled = false; }
    };
    // ---- AUTO POST: Groups-filter + search-bar loop, JSON saved once ----
    $('wa-loadjson').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const arr = JSON.parse(await f.text());
        const list = (Array.isArray(arr) ? arr : []).map((g) => (typeof g === 'string' ? { name: g } : g)).filter((g) => g && g.name);
        if (!list.length) { log('⚠️ JSON file has no names.'); return; }
        scannedGroups = list;
        await store.set({ wa_groups: scannedGroups });
        log(`📂 Loaded ${list.length} names from ${f.name} — saved, reused every run (no re-record needed).`);
      } catch (_) { log('⚠️ Bad JSON file.'); }
    };
    function parseCsvLine(line) {
      const out = [];
      let cur = '', q = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"') {
          if (q && line[i + 1] === '"') { cur += '"'; i++; }
          else q = !q;
        } else if ((c === ',' || c === '\t' || c === ';') && !q) {
          out.push(cur.trim()); cur = '';
        } else cur += c;
      }
      out.push(cur.trim());
      return out;
    }
    function normalizePhone(p) {
      let s = String(p || '').trim().replace(/[^\d+]/g, '');
      if (!s) return '';
      if (s.startsWith('00')) s = '+' + s.slice(2);
      return s;
    }
    function buildVcf(contacts) {
      return contacts.map((c) => {
        const fn = (c.name || 'Contact').replace(/[\r\n;]/g, ' ');
        const tel = normalizePhone(c.phone);
        return [
          'BEGIN:VCARD',
          'VERSION:3.0',
          'FN:' + fn,
          'N:' + fn + ';;;;',
          tel ? ('TEL;TYPE=CELL:' + tel) : '',
          'END:VCARD',
        ].filter(Boolean).join('\r\n');
      }).join('\r\n') + '\r\n';
    }
    function downloadBlob(filename, text, mime) {
      const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    function parseNamePhoneTable(text) {
      const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return [];
      let rows = lines.map(parseCsvLine);
      // Detect header
      const h0 = (rows[0][0] || '').toLowerCase();
      const h1 = (rows[0][1] || '').toLowerCase();
      if (/name|اسم|names/.test(h0) || /phone|mobile|tel|رقم|number/.test(h1) || /phone|mobile|tel|رقم/.test(h0)) {
        rows = rows.slice(1);
      }
      const contacts = [];
      for (const cols of rows) {
        if (!cols.length) continue;
        let name = '', phone = '';
        if (cols.length >= 2) {
          // Prefer: col0 name, col1 phone — or swap if col0 looks like phone
          const a = cols[0], b = cols[1];
          if (/^\+?[\d\s\-()]{7,}$/.test(a) && !/^\+?[\d\s\-()]{7,}$/.test(b)) {
            phone = a; name = b;
          } else {
            name = a; phone = b;
          }
        } else {
          name = cols[0];
        }
        name = cleanName(name) || String(name || '').trim();
        phone = normalizePhone(phone);
        if (name && name.length >= 1) contacts.push({ name, phone });
      }
      return contacts;
    }
    $('wa-excel').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const lower = (f.name || '').toLowerCase();
        let contacts = [];
        if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
          // Binary Excel needs extra library; ask for CSV (most reliable in extension)
          log('⚠️ .xlsx detected. Please: Excel → File → Save As → CSV (UTF-8), then upload the .csv');
          // Still try reading as text in case it is misnamed
          const asText = await f.text();
          if (asText && (asText.includes(',') || asText.includes('\t')) && !asText.includes('PK')) {
            contacts = parseNamePhoneTable(asText);
          }
          if (!contacts.length) {
            alert('Please save your Excel as CSV (File → Save As → CSV UTF-8) and upload the .csv file.\n\nColumns: Name | Phone');
            return;
          }
        } else {
          const text = await f.text();
          contacts = parseNamePhoneTable(text);
        }
        if (!contacts.length) {
          log('⚠️ No name/phone rows found in ' + f.name);
          return;
        }
        // 1) Contacts.vcf for phone import
        const vcf = buildVcf(contacts);
        downloadBlob('Contacts.vcf', vcf, 'text/vcard;charset=utf-8');
        log(`📇 Contacts.vcf downloaded (${contacts.length} contacts) — import on phone so they appear in WhatsApp`);
        // 2) Merge names into groups.json storage
        const before = scannedGroups.length;
        let added = 0;
        for (const c of contacts) {
          if (!scannedGroups.some((g) => softName(g.name) === softName(c.name) || g.name === c.name)) {
            scannedGroups.push({ name: c.name, id: '', type: 'name-only', phone: c.phone || '' });
            added++;
          }
        }
        await store.set({ wa_groups: scannedGroups });
        // 3) Also download groups.json snapshot
        downloadBlob('groups.json', JSON.stringify(scannedGroups, null, 2), 'application/json;charset=utf-8');
        log(`✅ Auto-update: all groups is ${scannedGroups.length} (${added} new from Excel/CSV). groups.json downloaded.`);
        log(`   Before: ${before} → After: ${scannedGroups.length}. Ready for Auto Post.`);
      } catch (err) {
        log('⚠️ Excel/CSV error: ' + (err && err.message ? err.message : err));
      }
      e.target.value = '';
    };
    function clickGroupsFilter() {
      // Chips: All | Unread | Favorites | Groups 19 — scoped to #side so message text can't match
      const scope = document.querySelector('#side') || document;
      const els = [...scope.querySelectorAll('button, div[role="button"], span[role="button"]')];
      const chip = els.find((el) => {
        const txt = (el.textContent || '').trim();
        return /^groups?\s*\d*$/i.test(txt) || /^المجموعات\s*\d*$/.test(txt) || /المجموعات/.test(txt);
      });
      if (chip) { realClick(chip); return true; }
      // Fallback: data-testid or aria
      const byTest = scope.querySelector('[data-testid*="groups" i], [aria-label*="Groups" i], [aria-label*="المجموعات"]');
      if (byTest) { realClick(byTest); return true; }
      return false;
    }
    function softName(s) {
      // Normalize for fuzzy header compare: drop diacritics, emoji, dates like ٢٩/٣, extra punct
      return normArabic(s)
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
        .replace(/[\d٠-٩]+[\/\-.][\d٠-٩]+/g, ' ')
        .replace(/[\/\\|•·.,،:；;]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    function headerMatches(name) {
      const hRaw = chatName();
      if (!hRaw) return false;
      const t = softName(name);
      const h = softName(hRaw);
      if (!t || !h) return false;
      if (h === t || h.includes(t) || t.includes(h)) return true;
      // First 2–3 significant words (handles extra date/subtitle in one side only)
      const tw = t.split(' ').filter((w) => w.length > 1);
      const hw = h.split(' ').filter((w) => w.length > 1);
      if (tw.length && hw.length) {
        const headT = tw.slice(0, Math.min(3, tw.length)).join(' ');
        const headH = hw.slice(0, Math.min(3, hw.length)).join(' ');
        if (h.includes(headT) || t.includes(headH) || headT === headH) return true;
        // At least 2 shared words
        let shared = 0;
        for (const w of tw.slice(0, 4)) if (hw.some((x) => x === w || x.includes(w) || w.includes(x))) shared++;
        if (shared >= 2) return true;
      }
      return false;
    }
    function matchScore(rowN, targetN) {
      if (!rowN || !targetN) return 0;
      if (rowN === targetN) return 100;
      // Strip common emoji/punct noise for comparison
      const strip = (x) => x.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').replace(/[\/\\|•·]/g, ' ').replace(/\s+/g, ' ').trim();
      const a = strip(rowN), b = strip(targetN);
      if (a === b) return 95;
      if (a.includes(b) || b.includes(a)) return 80;
      if (rowN.includes(targetN) || targetN.includes(rowN)) return 70;
      const words = b.split(' ').filter((x) => x.length > 2);
      if (words.length >= 2) {
        const w2 = words.slice(0, 2).join(' ');
        if (a.includes(w2)) return 55;
      }
      if (words.length >= 1 && a.includes(words[0]) && words[0].length > 3) return 40;
      return 0;
    }
    async function searchOpenTop(name) {
      // 1) click search  2) clear  3) type (short query if long)  4) poll until good match  5) REAL-click  6) verify header
      const t = normArabic(name);
      const s = findSearchBox();
      if (!s) {
        log('   search box hidden — matching visible list instead');
        const rows0 = resultRows();
        let best = null, bs = 0;
        for (const r of rows0) {
          const sc = matchScore(normArabic(rowName(r)), t);
          if (sc > bs) { bs = sc; best = r; }
        }
        if (best && bs >= 45) {
          realClick(best); await sleep(2000);
          if (!headerMatches(name)) { log(`   ⚠️ opened "${chatName()}" ≠ "${name}" — skipped.`); return false; }
          log('   opened from list (score ' + bs + ')');
          return true;
        }
        log('   ⚠️ search bar not found AND no list match. Press 🔧 Diagnose, send me the line.');
        return false;
      }
      try { realClick(s); } catch (_) { try { s.click(); } catch (__) {} }
      await sleep(350);
      clearSearchBox(s);
      await sleep(400);
      const beforeHead = chatName();
      // Long Arabic names / emojis sometimes fail to filter — type a short query then pick best full match
      let query = name.trim();
      const words = t.split(/\s+/).filter((w) => w.length > 1);
      if (query.length > 28 || words.length > 4) {
        query = words.slice(0, 3).join(' ');
        log(`   typing short query: "${query}" (full name is long)`);
      } else {
        log(`   typing: "${query}"`);
      }
      typeIntoSearch(s, query);
      // Poll up to ~9s: stop early when we see a strong match
      let top = null, ts = 0, rows = [];
      for (let w = 0; w < 15; w++) {
        await sleep(600);
        rows = resultRows();
        top = null; ts = 0;
        for (const r of rows) {
          const sc = matchScore(normArabic(rowName(r)), t);
          if (sc > ts) { ts = sc; top = r; }
        }
        if (top && ts >= 70) break; // strong match found
        if (top && ts >= 45 && w >= 5) break;
        if (rows.length === 0 && w >= 8) break;
      }
      if (!rows.length) {
        log('   ⚠️ no results for: ' + name + ' (query="' + query + '")');
        try { clearSearchBox(s); } catch (_) {}
        return false;
      }
      // Log top candidates for debugging (user can copy log now)
      const preview = rows.slice(0, 5).map((r) => {
        const rn = rowName(r);
        return `"${rn}"(${matchScore(normArabic(rn), t)})`;
      }).join(', ');
      log(`   search → ${rows.length} rows: ${preview}`);
      if (!top || ts < 40) {
        log(`   ⚠️ best ≠ "${name}" (score ${ts}) — skipped. Fix name in JSON or use 📝 Copy Groups Name.`);
        try { clearSearchBox(s); } catch (_) {}
        return false;
      }
      log(`   clicking best: "${rowName(top)}" (score ${ts})`);
      // Click the title span inside the row if present (more reliable than whole row)
      const clickTarget = top.querySelector('[data-testid="cell-frame-title"], span[title], div[title], span[dir="auto"]') || top;
      realClick(clickTarget);
      // Wait for header to switch OR compose box to appear (up to ~6s), retry click once
      let opened = false;
      for (let w = 0; w < 12; w++) {
        await sleep(500);
        const hNow = chatName();
        if (headerMatches(name)) { opened = true; break; }
        // Header changed away from previous chat + compose exists → treat as opened
        if (hNow && hNow !== beforeHead && findComposeBox()) { opened = true; break; }
        if (findComposeBox() && softName(hNow).split(' ').slice(0, 2).join(' ') &&
            softName(name).includes(softName(hNow).split(' ').slice(0, 2).join(' '))) {
          opened = true; break;
        }
      }
      if (!opened) {
        log('   retry click…');
        realClick(clickTarget);
        await sleep(2200);
        opened = headerMatches(name) || (!!findComposeBox() && !!chatName() && chatName() !== beforeHead);
      }
      if (!opened) {
        // Last chance: compose is available — send will work even if name string differs slightly
        if (findComposeBox() && chatName()) {
          log(`   ⚠️ name fuzzy: header="${chatName()}" target="${name}" — compose OK, continuing`);
          opened = true;
        } else {
          log(`   ⚠️ opened "${chatName()}" (was "${beforeHead}") ≠ "${name}" — skipped.`);
          return false;
        }
      }
      log('   ✅ opened: ' + chatName());
      // Do NOT press Escape — on WA Web it can close the chat we just opened.
      // Click into main pane so search loses focus (without closing chat)
      await sleep(500);
      try {
        const box = findComposeBox();
        if (box) realClick(box);
        else {
          const main = document.querySelector('#main');
          if (main) main.click();
        }
      } catch (_) {}
      // Poll until compose box is ready
      for (let w = 0; w < 12; w++) {
        await sleep(350);
        if (findComposeBox()) {
          log('   compose ready');
          return true;
        }
      }
      log('   ⚠️ chat open but compose not found yet — will retry on send');
      return true;
    }
    function isContactRow(row, nm) {
      if (/^\+?[\d][\d\s\-()]{6,}$/.test((nm || '').trim())) return true; // phone-number chat
      try {
        if (row.querySelector('span[data-icon="default-user"], span[data-icon="default-contact"]')) return true;
        if (row.querySelector('span[data-icon="default-group"]')) return false;
      } catch (_) {}
      return false;
    }
    function sidebarScroller() {
      return document.querySelector('#pane-side')
        || document.querySelector('div[data-testid="chat-list"]')
        || document.querySelector('#side');
    }
    async function findRowByNameScrolling(target, maxScrolls = 25) {
      const t = normArabic(target);
      const sc = sidebarScroller();
      const seenTops = new Set();
      for (let k = 0; k < maxScrolls; k++) {
        const rows = [...document.querySelectorAll('div[role="listitem"], div[data-testid="cell-frame-container"], div[role="row"]')];
        let exact = null, partial = null;
        for (const r of rows) {
          const n = normArabic(rowName(r));
          if (!n) continue;
          if (n === t) { exact = r; break; }
          if (!partial && (n.includes(t) || t.includes(n))) partial = r;
        }
        if (exact) return { row: exact, score: 100 };
        if (partial && k >= 2) return { row: partial, score: 70 };
        if (!sc) return { row: partial, score: partial ? 70 : 0 };
        sc.scrollTop += 500;
        await sleep(500);
        const key = sc.scrollTop + ':' + rows.length;
        if (seenTops.has(key)) break; // bottom reached, no more loading
        seenTops.add(key);
      }
      const rows = [...document.querySelectorAll('div[role="listitem"], div[data-testid="cell-frame-container"], div[role="row"]')];
      for (const r of rows) {
        const n = normArabic(rowName(r));
        if (n && (n.includes(t) || t.includes(n))) return { row: r, score: 60 };
      }
      return { row: null, score: 0 };
    }
    function isChatSendBlocked() {
      // Closed group / admin only / can't send banners
      const root = document.querySelector('#main') || document.body;
      const txt = (root.innerText || '').slice(0, 4000);
      const patterns = [
        /can'?t\s+send\s+messages/i,
        /only\s+admins?\s+can\s+send/i,
        /you\s+can'?t\s+send/i,
        /messaging\s+unavailable/i,
        /لا\s*يمكن.*إرسال/,
        /لا\s*يمكنك\s*إرسال/,
        /المشرفون\s*فقط/,
        /هذه\s*المجموعة\s*مغلقة/,
      ];
      return patterns.some((re) => re.test(txt));
    }
    async function removeNameFromSaved(nm) {
      const before = scannedGroups.length;
      scannedGroups = scannedGroups.filter((g) => {
        const n = typeof g === 'string' ? g : g.name;
        return softName(n) !== softName(nm) && n !== nm;
      });
      if (scannedGroups.length !== before) {
        await store.set({ wa_groups: scannedGroups });
        log(`   🗑️ removed from JSON (not found / closed). Total now: ${scannedGroups.length}`);
      }
    }
    $('wa-autopost').onclick = async () => {
      const btn = $('wa-autopost'); btn.disabled = true; stopFlag = false; runBusy++;
      const isResume = resumeMode; resumeMode = false;
      try {
        if (!isResume) { try { await store.set({ wa_run: { active: false } }); } catch (_) {} $('wa-resume-box').style.display = 'none'; }
        const typed = ($('wa-test-msg').value || '').trim();
        let text = typed || testFileText.trim();
        if (!text) text = (await store.get('wa_msg')) || '';
        text = (text || '').trim();
        if (!text && !testMediaFiles.length) { alert('The post is empty — write text, upload post file, or attach image/video first.'); log('⚠️ Auto Post blocked: post is empty.'); return; }
        // Load saved JSON once — no need to re-click groups every run
        if (!scannedGroups.length) {
          const saved = (await store.get('wa_groups')) || [];
          if (saved.length) scannedGroups = saved;
        }
        let targets = (scannedGroups.length ? scannedGroups : (await store.get('wa_groups')) || [])
          .map((g) => (typeof g === 'string' ? { name: g } : g))
          .filter((g) => g && g.name);
        if (!targets.length) { alert('No names in list — use Copy-on-click / Record / Load JSON / Excel once.'); log('⚠️ Auto Post: JSON list empty.'); return; }
        const mn = Math.max(3, Number($('wa-min').value) || 8), mx = Math.max(mn, Number($('wa-max').value) || 18);
        try {
          const r = await store.get('wa_run');
          if (r && r.active && r.resumeAt && r.resumeAt > Date.now()) {
            const waitMs = r.resumeAt - Date.now();
            log(`⏸️ Still in batch pause — ${(waitMs / 3600000).toFixed(1)}h left. Safe to switch tabs / resize; it continues by itself.`);
            while (Date.now() < r.resumeAt && !stopFlag) { await sleep(Math.min(30000, r.resumeAt - Date.now())); }
            if (stopFlag) { log('⏹ Stopped during batch pause.'); try { await store.set({ wa_run: { active: false } }); } catch (_) {} return; }
            r.resumeAt = 0; try { await store.set({ wa_run: r }); } catch (_) {}
          }
        } catch (_) {}
        // Stay on All tab — do NOT click Groups filter (search contacts + groups by name)
        let ok = 0, skip = 0, removed = 0, startIdx = 0, sentInBatch = 0, resumedOk = 0;
        log(`🚀 Auto Post (All tab): ${targets.length} name(s) in the list, random delay ${mn}–${mx}s`);
        const batchMin = Math.max(1, Number($('wa-batch-min').value) || 20);
        const batchMax = Math.max(batchMin, Number($('wa-batch-max').value) || 30);
        const pauseMinH = Math.max(0, Number($('wa-pause-min').value) || 1);
        const pauseMaxH = Math.max(pauseMinH, Number($('wa-pause-max').value) || 3.5);
        let batchLimit = Math.floor(rand(batchMin, batchMax + 1));
        try {
          const r = await store.get('wa_run');
          if (r && r.active) {
            startIdx = r.i || 0; ok = r.ok || 0; resumedOk = r.ok || 0; skip = r.skip || 0; removed = r.removed || 0;
            sentInBatch = r.sentInBatch || 0;
            if (r.batchLimit) batchLimit = r.batchLimit;
            if (startIdx > 0) log(`▶️ Resuming Auto Post from [${startIdx + 1}/${targets.length}]. Note: selected media files cannot survive a page reload — text is used if media is not re-attached.`);
          }
        } catch (_) {}

        // ---- "start from" textbox: resume the list right AFTER the name you typed ----
        const fromRaw = ($('wa-startfrom') ? $('wa-startfrom').value : '').trim();
        if (fromRaw && !startIdx) {
          const softKey = (v) => String(v == null ? '' : v)
            .replace(/[\u064B-\u0652\u0670\u0640]/g, '')      // arabic diacritics + tatweel
            .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')  // alef variants -> ا
            .replace(/\u0649/g, '\u064A')                        // ى -> ي
            .replace(/\u0629/g, '\u0647')                        // ة -> ه
            .replace(/[\s\u200E\u200F]+/g, ' ')
            .trim().toLowerCase();
          const want = softKey(fromRaw);
          let hit = -1;
          // 1. exact name match
          for (let i = 0; i < targets.length; i++) {
            if (String(targets[i].name || '').trim() === fromRaw) { hit = i; break; }
          }
          // 2. loose match (ignores spaces / diacritics / alef variants)
          if (hit < 0) {
            for (let i = 0; i < targets.length; i++) {
              if (softKey(targets[i].name) === want) { hit = i; break; }
            }
          }
          // 3. "starts with" match, so a partial name still works
          if (hit < 0 && want.length >= 3) {
            for (let i = 0; i < targets.length; i++) {
              const t = softKey(targets[i].name);
              if (t && (t.indexOf(want) === 0 || t.indexOf(want) >= 0)) { hit = i; break; }
            }
          }
          if (hit < 0) {
            log(`⚠️ "${fromRaw}" was not found in the list — starting from the FIRST group.`);
          } else if (hit >= targets.length - 1) {
            log(`⚠️ "${fromRaw}" is the LAST group — nothing left to send.`);
            try { await store.set({ wa_run: { active: false } }); } catch (_) {}
            return;
          } else {
            startIdx = hit + 1;
            log(`➡️ Starting AFTER "${targets[hit].name}" — first group to send: "${targets[startIdx].name}" ([${startIdx + 1}/${targets.length}]).`);
          }
        }
        for (let i = startIdx; i < targets.length; i++) {
          if (stopFlag) { log('⏹ Stopped.'); break; }
          const nm = targets[i].name;
          log(`[${i + 1}/${targets.length}] search → ${nm}`);
          try {
            const opened = await searchOpenTop(nm);
            if (!opened) {
              skip++;
              log(`   ⚠️ not found / name changed — removing from list`);
              await removeNameFromSaved(nm);
              removed++;
            } else {
              await sleep(1000);
              if (isChatSendBlocked()) {
                log(`   ⚠️ cannot send in this chat (closed / admins only) — removing`);
                await removeNameFromSaved(nm);
                removed++;
                skip++;
              } else if (testMediaFiles.length) {
                const sent = await sendMediaWithCaption(testMediaFiles, text);
                if (sent === true) { ok++; log('   ✅ media+post sent'); }
                else if (sent === 'unconfirmed' && $('wa-continue-unconf').checked) {
                  skip++;
                  log('   ⚠️ media send UNCONFIRMED — continuing to next group because "Continue if unconfirmed" is ON. Verify this group manually (it may have been sent).');
                  try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true })); } catch (_) {}
                  await sleep(800);
                }
                else if (sent === 'unconfirmed') {
                  log('   ❌ media Send was NOT confirmed — STOPPING (no second click made). Tick "Continue if unconfirmed" in the Timing tab to go on to the next group instead.');
                  stopFlag = true;
                  break;
                }
                else {
                  log('   ❌ media could not be prepared/sent (see lines above) — STOPPING before leaving this group.');
                  stopFlag = true;
                  break;
                }
              } else {
                if (await sendText(text)) { ok++; log('   ✅ sent'); }
                else {
                  log('   ❌ failed to paste/send — skip this name');
                  skip++;
                }
              }
            }
          } catch (err) {
            if (err && err.isStop) { log('⏹ Stopped.'); break; }
            log('   ❌ error: ' + (err && err.message ? err.message : err) + ' — skip');
            skip++;
          }
          if (stopFlag) break;
          await sleep(2500);
          try {
            const sb = findSearchBox();
            if (sb) { clearSearchBox(sb); await sleep(500); }
          } catch (_) {}
          sentInBatch++;
          const isLast = (i >= targets.length - 1);
          if (!isLast && sentInBatch >= batchLimit) {
            const pauseMs = rand(pauseMinH, pauseMaxH) * 3600000;
            log(`⏸️ Batch finished: ${sentInBatch} groups sent. Pausing ${(pauseMs / 3600000).toFixed(1)}h (random ${pauseMinH}–${pauseMaxH}h)…`);
            batchLimit = Math.floor(rand(batchMin, batchMax + 1));
            try { await store.set({ wa_run: { active: true, i: i + 1, ok, skip, removed, sentInBatch: 0, batchLimit, resumeAt: Date.now() + pauseMs } }); } catch (_) {}
            const pt = Date.now() + pauseMs;
            while (Date.now() < pt && !stopFlag) { await sleep(Math.min(30000, pt - Date.now())); }
            sentInBatch = 0;
            if (stopFlag) { log('⏹ Stopped during batch pause.'); }
          }
          try { await store.set({ wa_run: { active: true, i: i + 1, ok, skip, removed, sentInBatch, batchLimit, resumeAt: 0 } }); } catch (_) {}
          if (!stopFlag && i < targets.length - 1) {
            const d = rand(mn, mx);
            log(`   ⏳ waiting ${d.toFixed(0)}s (random ${mn}–${mx})…`);
            const t = Date.now() + d * 1000;
            while (Date.now() < t && !stopFlag) { await sleep(Math.min(1000, Math.max(250, t - Date.now()))); }
          }
        }
        try { const sb2 = findSearchBox(); if (sb2) clearSearchBox(sb2); } catch (_) {}
        try { await store.set({ wa_run: { active: false } }); } catch (_) {}
        log(`🏁 Auto Post done. Sent ${ok} (this session ${ok - (resumedOk || 0)}) of ${targets.length - startIdx} to send, skipped ${skip}, removed ${removed}. Saved JSON: ${scannedGroups.length} names.`);
      } catch (e) {
        if (e && e.isStop) { log('⏹ Auto Post stopped. Nothing more will be clicked.'); try { await store.set({ wa_run: { active: false } }); } catch (_) {} }
        else throw e;
      } finally { runBusy--; btn.disabled = false; checkUnfinished(); }
    };
    function extractId() {
      // A: message data-id contains true_<id>_... (most reliable)
      const nodes = document.querySelectorAll('[data-id*="@g.us"]');
      for (const n of nodes) { const m = (n.getAttribute('data-id') || '').match(/([\d-]+\@g\.us)/); if (m) return m[1]; }
      // B: any element with @g.us in text/attributes (header, info drawer)
      const html = document.body.innerHTML;
      const m2 = html.match(/([\d-]{10,}\@g\.us)/);
      if (m2) return m2[1];
      // C: internal Store if exposed
      try {
        const S = window.Store?.Chat?.models || window.require?.('WAWebChatCollection')?.ChatCollection?.models || [];
        const active = document.querySelector('header [title]')?.getAttribute?.('title') || '';
        for (const c of S) {
          const id = c?.attributes?.id?._serialized || c?.id?._serialized || '';
          const nm = c?.attributes?.name || c?.attributes?.formattedTitle || '';
          if (id.endsWith('@g.us') && nm && nm === active) return id;
        }
      } catch (_) {}
      return null;
    }
    function cleanName(s) {
      // drop junk: tooltips ("click here for group info") + member lists (long comma strings with +20 numbers)
      s = (s || '').trim().split('\n')[0].trim();
      if (!s) return '';
      if (/^click here for group info$/i.test(s)) return '';
      const commas = (s.match(/,/g) || []).length;
      if (commas >= 3 || /\+\d[\d\s]{6,}/.test(s)) return ''; // member list, not a group name
      return s.slice(0, 150);
    }
    function chatName() {
      // Prefer #main conversation header (not sidebar)
      const scopes = [
        document.querySelector('#main header'),
        document.querySelector('#main [data-testid="conversation-info-header"]'),
        document.querySelector('header [data-testid="conversation-info-header"]'),
        document.querySelector('#main header [data-testid="conversation-header"]'),
        document.querySelector('header'),
      ].filter(Boolean);
      for (const h of scopes) {
        const t = h.querySelector('[data-testid="conversation-info-header-title"]')
          || h.querySelector('span[dir="auto"][title]')
          || h.querySelector('[title]')
          || h.querySelector('span[dir="auto"]');
        if (t) {
          const nm = cleanName(t.getAttribute?.('title') || t.textContent || '');
          if (nm) return nm;
        }
      }
      return '';
    }
    // names straight from the left list — works even when IDs are hidden
    function listNamesFromSidebar() {
      const rows = [...document.querySelectorAll('div[role="listitem"], div[data-testid="cell-frame-container"], div[role="row"]')];
      const names = [];
      for (const r of rows) {
        const t = r.querySelector('[title]') || r.querySelector('span[dir="auto"]');
        const nm = ((t?.getAttribute?.('title') || t?.textContent || '').trim()).split('\n')[0].trim();
        if (nm && nm.length >= 2 && !names.includes(nm)) names.push(nm);
      }
      return { rows, names };
    }
    $('wa-scan').onclick = async () => {
      const btn = $('wa-scan'); btn.disabled = true; stopFlag = false; scannedGroups = []; runBusy++;
      log('🔍 Scanning… (scroll chat list to bottom FIRST so all rows load)');
      try {
        if (window.WPP?.chat?.list) {
          const chats = await window.WPP.chat.list({ onlyGroups: true });
          scannedGroups = chats.map((c) => ({ name: c.name || c.formattedTitle || c.id.user, id: c.id._serialized || c.id, type: 'group' }));
          log(`✅ Fast path: ${scannedGroups.length} groups.`);
        }
      } catch (_) {}
      if (!scannedGroups.length) {
        // Step 1: names from sidebar ALWAYS work — save them even if ID hidden
        const { rows, names } = listNamesFromSidebar();
        log(`Sidebar: ${rows.length} rows, ${names.length} chat names. Resolving IDs one by one…`);
        names.slice(0, 8).forEach((n) => log('  • ' + n));
        if (names.length > 8) log(`  … +${names.length - 8} more`);
        // Step 2: click each row to resolve @g.us; keep entry even with id=""
        const seen = new Set();
        const liveRows = [...document.querySelectorAll('div[role="listitem"], div[data-testid="cell-frame-container"], div[role="row"]')];
        for (let i = 0; i < liveRows.length; i++) {
          if (stopFlag) break;
          try {
            liveRows[i].scrollIntoView({ block: 'center' }); await sleep(400); liveRows[i].click(); await sleep(1800);
            const id = extractId();
            const name = chatName() || names[i] || `(chat ${i + 1})`;
            const key = id || ('name:' + name);
            if (!seen.has(key)) {
              seen.add(key);
              scannedGroups.push({ name, id: id || '', type: id ? 'group' : 'unknown (no @g.us found — still usable by name)' });
              log(`  [${scannedGroups.length}] ${name} → ${id || '(no id — will send by name)'}`);
            }
          } catch (_) {}
        }
        if (!scannedGroups.length) {
          // total fallback: names only
          scannedGroups = names.map((n) => ({ name: n, id: '', type: 'name-only' }));
          log('⚠️ No IDs resolved. Saved NAME-ONLY list — sending by name still works.');
        }
      }
      await store.set({ wa_groups: scannedGroups });
      const withId = scannedGroups.filter((g) => g.id).length;
      log(`💾 Saved ${scannedGroups.length} (${withId} with @g.us). Download + move to whatsAppMesseg&ID/groups.json`);
      runBusy--; btn.disabled = false;
    };
    const getGroups = async () => scannedGroups.length ? scannedGroups : (await store.get('wa_groups')) || [];
    $('wa-dl').onclick = async () => {
      const g = await getGroups(); if (!g.length) return log('⚠️ Scan first.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(g, null, 2)], { type: 'application/json;charset=utf-8' }));
      a.download = 'groups.json'; a.click(); log('⬇️ groups.json downloaded.');
    };
    $('wa-copy').onclick = async () => {
      const g = await getGroups(); if (!g.length) return log('⚠️ Scan first.');
      await navigator.clipboard.writeText(JSON.stringify(g, null, 2)); log('📋 Copied.');
    };
    $('wa-names').onclick = async () => {
      const { names } = listNamesFromSidebar();
      if (!names.length) return log('⚠️ Sidebar empty — scroll chat list first.');
      await navigator.clipboard.writeText(names.join('\n'));
      log(`📝 Copied ${names.length} chat names. Paste into whatsAppMesseg&ID/groups.txt (one per line).`);
    };
    $('wa-diag').onclick = async () => {
      const side = document.querySelector('#side') ? 'yes' : 'no';
      const allRows = document.querySelectorAll('div[role="listitem"], div[data-testid="cell-frame-container"], div[role="row"]').length;
      const header = document.querySelector('header') ? 'yes' : 'no';
      const dataIds = document.querySelectorAll('[data-id]').length;
      const gids = document.querySelectorAll('[data-id*="@g.us"]').length;
      const wpp = window.WPP ? 'yes' : 'no';
      const hasWAStore = window.Store ? 'yes' : 'no';
      const sb = findSearchBox();
      const rr = resultRows();
      const box = findComposeBox();
      const sendBtn = findSendButton();
      const main = document.querySelector('#main') ? 'yes' : 'no';
      log(`🔧 side:${side} main:${main} rows:${allRows} resultRows:${rr.length} header:${header} data-id:${dataIds} @g.us:${gids} WPP:${wpp} Store:${hasWAStore}`);
      log(`🔧 search:${sb ? (sb.tagName + (sb.isContentEditable ? '[editable]' : '') + ' testid=' + (sb.getAttribute('data-testid') || '') + ' aria=' + (sb.getAttribute('aria-label') || '').slice(0, 30)) : 'NOT-FOUND'}`);
      log(`🔧 open chat header: "${chatName()}"`);
      if (box) {
        log(`🔧 COMPOSE FOUND: tab=${box.getAttribute('data-tab') || ''} testid=${box.getAttribute('data-testid') || ''} role=${box.getAttribute('role') || ''} lexical=${box.getAttribute('data-lexical-editor') || ''} aria=${(box.getAttribute('aria-label') || box.getAttribute('title') || '').slice(0, 40)}`);
        log(`🔧 compose text now: "${(box.innerText || box.textContent || '').slice(0, 50)}"`);
      } else {
        const eds = [...document.querySelectorAll('div[contenteditable="true"]')].filter((e) => !e.closest('#side') && !e.closest('#wa-sender-panel'));
        log(`🔧 COMPOSE NOT FOUND. Other editables (not side): ${eds.length}`);
        eds.slice(0, 5).forEach((e, i) => {
          log(`   editable[${i}] tab=${e.getAttribute('data-tab') || ''} testid=${e.getAttribute('data-testid') || ''} aria=${(e.getAttribute('aria-label') || e.getAttribute('title') || '').slice(0, 30)} visible=${isVisibleEl(e)}`);
        });
      }
      log(`🔧 sendBtn: ${sendBtn ? 'yes' : 'no'}`);
      if (rr.length) {
        const samples = rr.slice(0, 6).map((r) => rowName(r)).filter(Boolean);
        log(`🔧 sample row names: ${samples.map((n) => '"' + n + '"').join(', ')}`);
      }
      if (!allRows) log('→ Chat list not loaded. Click Chats tab + scroll.');
      if (allRows && !gids) log('→ Open any GROUP chat first (click it), then Scan — IDs come from open messages.');
    };
    $('wa-stop').onclick = () => { stopFlag = true; log('⏹ Stop.'); try { store.set({ wa_run: { active: false } }); } catch (_) {} };
    // MANUAL record (reliable): user opens group, we deduct ID from open chat
    function recordCurrent() {
      const nm = chatName();
      if (!nm) { log('⚠️ Junk/empty header (tooltip or member list) — click the group title first, then Record.'); return; }
      const gid = extractId();
      if (scannedGroups.some((g) => (gid && g.id === gid) || softName(g.name) === softName(nm) || g.name === nm)) {
        log('↩️ Already saved: ' + nm + ' — total ' + scannedGroups.length);
        return;
      }
      scannedGroups.push({ name: nm, id: gid || '', type: gid ? 'group' : 'name-only' });
      store.set({ wa_groups: scannedGroups });
      log(`✅ Auto-update: all groups is ${scannedGroups.length} (1 new) — "${nm}"`);
    }
    $('wa-rec').onclick = recordCurrent;
    // Show + copy ONLY the open group's ID (no list, no count)
    $('wa-thisid').onclick = async () => {
      const nameEl = document.querySelector('header [data-testid="conversation-info-header"]') || document.querySelector('header');
      const tt = nameEl?.querySelector?.('[title]') || nameEl?.querySelector?.('span[dir="auto"]') || nameEl;
      const nm = ((tt?.getAttribute?.('title') || tt?.textContent || '').trim().split('\n')[0] || '').trim();
      if (!nm) { log('⚠️ No open chat. Click a group first.'); return; }
      const gid = extractId();
      if (!gid) { log('⚠️ ' + nm + ' → no @g.us found. Wait for messages to load, then press again. (Private chats have no group ID.)'); return; }
      try { await navigator.clipboard.writeText(gid); } catch (_) {}
      log('🆔 ' + nm + ' → ' + gid + ' (copied)');
    };
    let autoRec = false, autoTimer = null, lastHead = '';
    $('wa-auto').onclick = () => {
      autoRec = !autoRec;
      $('wa-auto').textContent = autoRec ? '🤖 Auto-record: ON (click groups slowly…)' : '🤖 Auto-record: OFF (just click groups)';
      if (autoRec) {
        try { lastHead = (document.querySelector('header')?.textContent || '').slice(0, 60); } catch (_) { lastHead = ''; }
        log('🤖 Auto ON — click each group, wait 2s each.');
        autoTimer = setInterval(() => {
          let cur = '';
          try { cur = (document.querySelector('header')?.textContent || '').slice(0, 60); } catch (_) {}
          if (cur && cur !== lastHead) { lastHead = cur; setTimeout(recordCurrent, 1200); }
        }, 800);
      } else { clearInterval(autoTimer); log('🤖 Auto OFF.'); }
    };
    // Copy-on-click: when ON, clicking ANY chat row adds/updates saved JSON automatically
    let clickCopy = false;
    $('wa-clickcopy').onclick = () => {
      clickCopy = !clickCopy;
      $('wa-clickcopy').textContent = clickCopy ? '📋 Copy-on-click: ON (auto-update JSON)' : '📋 Copy-on-click: OFF';
      log(clickCopy
        ? '📋 ON — click any chat once → name saved into JSON (auto-update). First time: click all groups; later only new ones.'
        : '📋 OFF.');
    };
    // 📝 Copy Groups Name: ON → DOUBLE-click any row copies just: "name": "exact name",
    let copyNameMode = false;
    $('wa-copyname').onclick = () => {
      copyNameMode = !copyNameMode;
      $('wa-copyname').textContent = copyNameMode ? '📝 Copy Groups Name: ON (double-click a group)' : '📝 Copy Groups Name: OFF';
      log(copyNameMode ? '📝 ON — double-click any group row → "name": "..." copied. Single click still just opens.' : '📝 OFF.');
    };
    document.addEventListener('dblclick', async (e) => {
      if (!copyNameMode) return;
      if (e.target.closest && e.target.closest('#wa-sender-panel')) return;
      const row = e.target.closest && e.target.closest('div[role="listitem"], div[data-testid="cell-frame-container"], div[role="row"]');
      if (!row) return;
      const t = row.querySelector('[title]') || row.querySelector('span[dir="auto"]');
      const nm = cleanName(t?.getAttribute?.('title') || t?.textContent || '');
      if (!nm) { log('⚠️ Could not read a clean name from that row.'); return; }
      const snippet = `"name": "${nm}",`;
      try { await navigator.clipboard.writeText(snippet); } catch (_) {}
      log(`📝 copied → ${snippet}`);
    }, true);
    document.addEventListener('click', (e) => {
      if (!clickCopy) return;
      if (e.target.closest && e.target.closest('#wa-sender-panel')) return;
      const row = e.target.closest && e.target.closest('div[role="listitem"], div[data-testid="cell-frame-container"], div[role="row"]');
      if (!row) return;
      const t = row.querySelector('[title]') || row.querySelector('span[dir="auto"]');
      const clickedName = cleanName(t?.getAttribute?.('title') || t?.textContent || '');
      if (!clickedName) { log('⚠️ Skipped junk row (tooltip/member list).'); return; }
      setTimeout(async () => {
        const gid = extractId();
        const entry = { name: clickedName, id: gid || '', type: gid ? 'group' : 'name-only' };
        const before = scannedGroups.length;
        const exists = scannedGroups.some((g) =>
          (gid && g.id && g.id === gid) ||
          softName(g.name) === softName(clickedName) ||
          g.name === clickedName
        );
        if (!exists) {
          scannedGroups.push(entry);
          await store.set({ wa_groups: scannedGroups });
          const added = scannedGroups.length - before;
          log(`✅ Auto-update: all groups is ${scannedGroups.length} (${added} new) — "${clickedName}"`);
        } else {
          // Refresh name if ID matches but name changed
          let renamed = false;
          scannedGroups = scannedGroups.map((g) => {
            if (gid && g.id && g.id === gid && g.name !== clickedName) {
              renamed = true;
              return { ...g, name: clickedName };
            }
            return g;
          });
          if (renamed) {
            await store.set({ wa_groups: scannedGroups });
            log(`✅ Auto-update: renamed → "${clickedName}" — total ${scannedGroups.length}`);
          } else {
            log(`↩️ already in JSON (${scannedGroups.length}): "${clickedName}"`);
          }
        }
        try { await navigator.clipboard.writeText(JSON.stringify(entry)); } catch (_) {}
      }, 1200);
    }, true);
    function normArabic(s) {
      return (s || '').replace(/[\u064B-\u0652\u0670]/g, '').replace(/\s+/g, ' ').trim();
    }
    function rowName(row) {
      // Prefer explicit title attributes / cell-frame-title (stable across WA DOM updates)
      const prefer = row.querySelector('[data-testid="cell-frame-title"] span[title], [data-testid="cell-frame-title"] [title], span[title], div[title]');
      if (prefer) {
        const nm = cleanName(prefer.getAttribute('title') || prefer.textContent || '');
        if (nm && nm.length >= 2 && !/wds-ic-|data-icon|statusUpdates|communities-filter/i.test(nm)) return nm;
      }
      const t = row.querySelector('span[dir="auto"][title], span[title], [data-testid="cell-frame-title"] span, span[dir="auto"]');
      let nm = cleanName(t?.getAttribute?.('title') || t?.textContent || '');
      if (nm && /wds-ic-|data-icon|statusUpdates|communities-filter/i.test(nm)) nm = '';
      if (!nm) {
        // Fallback: first meaningful text line that looks like a chat name (not icon classes)
        const lines = (row.textContent || '').split('\n').map((x) => x.trim()).filter((x) => x.length > 1 && !/wds-ic-|data-icon|^\d+$|statusUpdates|communities/i.test(x));
        nm = cleanName(lines[0] || '');
      }
      return nm;
    }
    function realClick(el) {
      if (!el) return;
      try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (_) {}
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const base = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: 1 };
      // Pointer events first (React 17+ / modern WA listens to these)
      try {
        el.dispatchEvent(new PointerEvent('pointerover', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
        el.dispatchEvent(new PointerEvent('pointerenter', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
        el.dispatchEvent(new PointerEvent('pointerdown', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      } catch (_) {}
      try {
        el.dispatchEvent(new MouseEvent('mouseover', base));
        el.dispatchEvent(new MouseEvent('mousedown', base));
      } catch (_) {}
      try { el.focus?.(); } catch (_) {}
      try {
        el.dispatchEvent(new PointerEvent('pointerup', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
        el.dispatchEvent(new MouseEvent('mouseup', base));
        el.dispatchEvent(new MouseEvent('click', base));
      } catch (_) {}
      try { el.click(); } catch (_) {}
    }
    function resultRows() {
      // Prefer search-results / pane-side; fall back to side list. Only return visible rows that have a name.
      const sels = [
        'div[data-testid="search-results"] div[role="listitem"]',
        'div[data-testid="search-results"] div[data-testid="cell-frame-container"]',
        '#pane-side div[role="listitem"]',
        '#pane-side div[data-testid="cell-frame-container"]',
        '#side div[role="listitem"]',
        '#side div[data-testid="cell-frame-container"]',
        'div[role="listitem"]',
        'div[data-testid="cell-frame-container"]',
      ];
      const seen = new Set();
      const out = [];
      for (const sel of sels) {
        for (const el of document.querySelectorAll(sel)) {
          if (seen.has(el)) continue;
          if (!el.offsetParent && el.getBoundingClientRect().height < 2) continue;
          const nm = rowName(el);
          if (!nm || nm.length < 2) continue;
          seen.add(el);
          out.push(el);
        }
        if (out.length) break; // use the most specific container that has rows
      }
      return out;
    }
    function findSearchBox() {
      const sels = [
        'div[contenteditable="true"][data-testid="chat-list-search"]',
        'div[contenteditable="true"][data-tab="3"]',
        '#side div[contenteditable="true"][data-tab]',
        'div[role="textbox"][aria-label*="Search" i]',
        'div[role="textbox"][aria-label*="بحث"]',
        'div[contenteditable="true"][aria-label*="Search" i]',
        'div[contenteditable="true"][aria-label*="بحث"]',
        '#side div[contenteditable="true"]',
        '#side div[role="textbox"]',
        '#side input[type="text"]',
        '#side input[aria-label*="Search" i]',
        '#side input[aria-label*="بحث"]',
        'input[placeholder*="Search" i]',
        'input[placeholder*="بحث"]',
        'div[placeholder*="Search" i]',
        'div[placeholder*="بحث"]',
        '[data-testid*="search" i]',
      ];
      for (const s of sels) {
        const els = document.querySelectorAll(s);
        for (const el of els) {
          if (!el.offsetParent) continue;
          if (el.isContentEditable || el.tagName === 'INPUT' || el.getAttribute('role') === 'textbox') return el;
          const inner = el.querySelector && el.querySelector('div[contenteditable="true"], input, div[role="textbox"]');
          if (inner && inner.offsetParent) return inner;
        }
      }
      const side = document.querySelector('#side');
      if (side) {
        const any = side.querySelector('div[contenteditable="true"], input[type="text"], div[role="textbox"]');
        if (any && any.offsetParent) return any;
      }
      return null;
    }
    function typeIntoSearch(s, text) {
      s.focus();
      if (s.tagName === 'INPUT') {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
          || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(s), 'value')?.set;
        try { setter.call(s, text); } catch (_) { s.value = text; }
        s.dispatchEvent(new Event('input', { bubbles: true }));
        s.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        // ContentEditable: clear then insertText (triggers React controlled input in WA)
        try { document.execCommand('selectAll', false, null); } catch (_) {}
        try { document.execCommand('delete', false, null); } catch (_) { s.textContent = ''; }
        let ok = false;
        try { ok = document.execCommand('insertText', false, text); } catch (_) {}
        if (!ok) {
          s.textContent = text;
          try {
            s.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
          } catch (_) {
            s.dispatchEvent(new Event('input', { bubbles: true }));
          }
        } else {
          try {
            s.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
          } catch (_) {
            s.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }
      }
    }
    function clearSearchBox(s) {
      try {
        s.focus();
        if (s.tagName === 'INPUT') {
          s.value = '';
          s.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          try { document.execCommand('selectAll', false, null); } catch (_) {}
          try { document.execCommand('delete', false, null); } catch (_) { s.textContent = ''; }
          s.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const x = document.querySelector(
          '#side button[aria-label*="Clear" i], #side button[aria-label*="مسح"], ' +
          '#side span[data-icon="x"], span[data-icon="x"], button[aria-label*="Cancel" i]'
        );
        if (x) try { x.click(); } catch (_) {}
        else {
          try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); } catch (_) {}
        }
      } catch (_) {}
    }
    async function openBySearch(name) {
      const target = normArabic(name);
      // PATH 1: sidebar already shows it (no search needed) — most reliable for Arabic
      const rows0 = [...document.querySelectorAll('div[role="listitem"], div[data-testid="cell-frame-container"], div[role="row"]')];
      let best = null, bestScore = 0;
      for (const r of rows0) {
        const n = normArabic(rowName(r));
        if (!n) continue;
        let score = 0;
        if (n === target) score = 100;
        else if (n.includes(target) || target.includes(n)) score = 70;
        else if (target.split(' ').slice(0, 2).join(' ') && n.includes(target.split(' ').slice(0, 2).join(' '))) score = 40;
        if (score > bestScore) { bestScore = score; best = r; }
      }
      if (best && bestScore >= 70) {
        best.scrollIntoView({ block: 'center' }); await sleep(300); best.click(); await sleep(1600);
        log('   opened from list (score ' + bestScore + ')');
        return true;
      }
      // PATH 2: use search box
      const s = findSearchBox();
      if (!s) { log('   ⚠️ search box not found'); return !!best && (best.click(), await sleep(1500), true); }
      if (best && bestScore >= 40) { best.scrollIntoView({ block: 'center' }); await sleep(300); best.click(); await sleep(1600); return true; }
      clearSearchBox(s);
      await sleep(300);
      s.focus();
      document.execCommand('selectAll', false, null);
      // type first 2 Arabic words (full name with emojis often filters everything out)
      const short = target.split(' ').slice(0, 2).join(' ');
      document.execCommand('insertText', false, short);
      s.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(2200);
      const rows = [...document.querySelectorAll('div[role="listitem"], div[data-testid="cell-frame-container"], div[role="row"]')];
      log('   search "' + short + '" → ' + rows.length + ' rows');
      let b2 = null, s2 = 0;
      for (const r of rows) {
        const n = normArabic(rowName(r));
        if (!n) continue;
        let sc = 0;
        if (n === target) sc = 100;
        else if (n.includes(target) || target.includes(n)) sc = 70;
        else if (n.includes(short)) sc = 50;
        if (sc > s2) { s2 = sc; b2 = r; }
      }
      clearSearchBox(s);
      await sleep(400);
      if (b2 && s2 >= 40) { b2.click(); await sleep(1600); log('   opened from search (score ' + s2 + ')'); return true; }
      log('   ⚠️ no match. Tip: use 📝 Copy NAMES → paste exact name, or open group manually then Record.');
      return false;
    }
    function isVisibleEl(el) {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    }
    function findComposeBox() {
      // WhatsApp Web 2024–2026: Lexical editor in #main footer. Never use #side search.
      const sels = [
        '#main footer [data-testid="conversation-compose-box-input"]',
        '#main [data-testid="conversation-compose-box-input"]',
        '[data-testid="conversation-compose-box-input"]',
        '#main footer div[contenteditable="true"][data-tab="10"]',
        '#main div[contenteditable="true"][data-tab="10"]',
        'div[contenteditable="true"][data-tab="10"]',
        '#main footer div[contenteditable="true"][data-lexical-editor="true"]',
        '#main div[contenteditable="true"][data-lexical-editor="true"]',
        '#main footer div[contenteditable="true"][role="textbox"]',
        '#main .copyable-area div[contenteditable="true"][role="textbox"]',
        '#main footer div[contenteditable="true"]',
        'footer div[contenteditable="true"][data-tab="10"]',
        'footer div[contenteditable="true"][role="textbox"]',
        'div[contenteditable="true"][title="Type a message"]',
        'div[contenteditable="true"][aria-label="Type a message"]',
        'div[contenteditable="true"][aria-label="اكتب رسالة"]',
        'div[contenteditable="true"][aria-placeholder*="message" i]',
        'div[contenteditable="true"][aria-placeholder*="رسالة"]',
      ];
      for (const sel of sels) {
        try {
          const nodes = document.querySelectorAll(sel);
          for (const el of nodes) {
            if (el.closest && el.closest('#side')) continue; // never search box
            if (el.closest && el.closest('#wa-sender-panel')) continue;
            if (isVisibleEl(el)) return el;
          }
        } catch (_) {}
      }
      // Broad fallback: contenteditables inside #main only
      const main = document.querySelector('#main');
      if (main) {
        const all = main.querySelectorAll('div[contenteditable="true"]');
        for (const el of all) {
          if (el.closest('#side')) continue;
          // Prefer footer / bottom ones
          if (el.closest('footer') && isVisibleEl(el)) return el;
        }
        for (const el of all) {
          if (!el.closest('#side') && isVisibleEl(el) && (el.getAttribute('data-tab') === '10' || el.getAttribute('role') === 'textbox')) return el;
        }
      }
      return null;
    }
    function findSendButton() {
      const sels = [
        'button[data-testid="compose-btn-send"]',
        'button[data-testid="send"]',
        '[data-testid="send"]',
        'span[data-icon="send"]',
        'span[data-icon="wds-ic-send-filled"]',
        'button[aria-label="Send"]',
        'button[aria-label="إرسال"]',
        '#main footer button[aria-label*="Send" i]',
        '#main footer button[aria-label*="إرسال"]',
        '#main footer span[data-icon="send"]',
        'div[role="button"] span[data-icon="send"]',
      ];
      for (const sel of sels) {
        try {
          const el = document.querySelector(sel);
          if (el && isVisibleEl(el)) return el.closest('button') || el.closest('[role="button"]') || el;
        } catch (_) {}
      }
      return null;
    }
    function boxHasText(box, sample) {
      const t = (box.innerText || box.textContent || '').replace(/\u200B/g, '').trim();
      if (!t) return false;
      if (!sample) return true;
      const s = String(sample).slice(0, Math.min(12, sample.length));
      return t.includes(s) || normArabic(t).includes(normArabic(s));
    }
    async function pasteIntoCompose(box, text) {
      // Method A: ClipboardEvent paste — works best with Lexical editor
      try {
        box.focus();
        await sleep(80);
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        dt.setData('text', text);
        const pasteEv = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
        box.dispatchEvent(pasteEv);
        await sleep(250);
        if (boxHasText(box, text)) return 'paste';
      } catch (_) {}
      // Method B: selectAll + insertText
      try {
        box.focus();
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(box);
        sel.removeAllRanges();
        sel.addRange(range);
        await sleep(50);
        const ok = document.execCommand('insertText', false, text);
        try {
          box.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        } catch (_) {
          box.dispatchEvent(new Event('input', { bubbles: true }));
        }
        await sleep(250);
        if (boxHasText(box, text)) return 'insertText';
        if (ok && boxHasText(box, text)) return 'insertText';
      } catch (_) {}
      // Method C: beforeinput + input events (Lexical listens to these)
      try {
        box.focus();
        try { document.execCommand('selectAll', false, null); } catch (_) {}
        try { document.execCommand('delete', false, null); } catch (_) {}
        await sleep(50);
        try {
          box.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        } catch (_) {}
        const ok2 = document.execCommand('insertText', false, text);
        try {
          box.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        } catch (_) {
          box.dispatchEvent(new Event('input', { bubbles: true }));
        }
        await sleep(250);
        if (boxHasText(box, text)) return 'beforeinput';
        void ok2;
      } catch (_) {}
      // Method D: type character by character via insertText (slow but reliable)
      try {
        box.focus();
        try { document.execCommand('selectAll', false, null); } catch (_) {}
        try { document.execCommand('delete', false, null); } catch (_) {}
        await sleep(50);
        for (const ch of text) {
          document.execCommand('insertText', false, ch);
          try {
            box.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: ch }));
          } catch (_) {}
        }
        await sleep(200);
        if (boxHasText(box, text)) return 'char-by-char';
      } catch (_) {}
      return null;
    }
    async function sendText(text) {
      if (!text || !String(text).trim()) return false;
      text = String(text);
      // Wait up to ~8s for compose box
      let box = null;
      for (let i = 0; i < 20; i++) {
        box = findComposeBox();
        if (box) break;
        await sleep(400);
      }
      if (!box) {
        // Diagnostic dump for user to copy
        const main = document.querySelector('#main') ? 'yes' : 'no';
        const foot = document.querySelector('#main footer, footer') ? 'yes' : 'no';
        const eds = document.querySelectorAll('#main div[contenteditable="true"], footer div[contenteditable="true"]').length;
        log('   ❌ compose box NOT FOUND. main=' + main + ' footer=' + foot + ' editablesInMain=' + eds + ' header="' + chatName() + '"');
        log('   → Press 🔧 Diagnose and copy the log. Open a group manually and try Test Send.');
        return false;
      }
      try {
        // Click into box so WA focuses Lexical editor
        realClick(box);
        await sleep(200);
        box.focus();
        await sleep(150);
        const method = await pasteIntoCompose(box, text);
        if (!method) {
          const preview = (box.innerText || box.textContent || '').slice(0, 40);
          log('   ❌ text did not stick in compose. boxPreview="' + preview + '" data-tab=' + (box.getAttribute('data-tab') || '') + ' testid=' + (box.getAttribute('data-testid') || ''));
          return false;
        }
        log('   pasted via ' + method);
        await sleep(600);
        // Send ONCE only — do not click Send AND press Enter (that duplicates the message)
        let sent = false;
        for (let i = 0; i < 10; i++) {
          const btn = findSendButton();
          if (btn) {
            try { btn.click(); } catch (_) { try { realClick(btn); } catch (__) {} }
            sent = true;
            log('   clicked Send (once)');
            break;
          }
          await sleep(250);
        }
        if (!sent) {
          box.focus();
          const opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
          box.dispatchEvent(new KeyboardEvent('keydown', opts));
          log('   sent via Enter (once)');
        }
        await sleep(1000);
        return true;
      } catch (e) {
        log('   ❌ sendText error: ' + (e && e.message ? e.message : e));
        return false;
      }
    }
    // ---- AUTO-REPLY on keyword (open chat) ----
    let autoReplyOn = false, autoReplyObserver = null, lastAutoReplyAt = 0, repliedMsgIds = new Set();
    function extractHashtagTriggers(text) {
      const set = new Set();
      const re = /#([\w\u0600-\u06FF]+)/g;
      let m;
      while ((m = re.exec(text || ''))) {
        if (m[1] && m[1].length >= 2) set.add(m[1].toLowerCase());
      }
      return [...set];
    }
    function getReplyTriggers() {
      const manual = ($('wa-triggers').value || '').split(/[,،]/).map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 2);
      const post = ($('wa-test-msg').value || '').trim() || testFileText || '';
      const fromHash = extractHashtagTriggers(post);
      const all = [...new Set([...manual, ...fromHash])];
      return all;
    }
    function getReplyList() {
      return ($('wa-replies').value || '')
        .split(/[,،]/)
        .map((x) => x.trim())
        .filter((x) => x.length >= 2);
    }
    function isIncomingMessageNode(node) {
      if (!node || node.nodeType !== 1) return false;
      // Prefer explicit message-in; avoid our own outgoing
      if (node.classList && (node.classList.contains('message-out') || node.querySelector?.('.message-out'))) return false;
      if (node.classList && node.classList.contains('message-in')) return true;
      if (node.querySelector?.('.message-in')) return true;
      // data-id messages that are not from me (heuristic: no "true_" prefix sometimes, or role)
      const dataId = node.getAttribute?.('data-id') || node.closest?.('[data-id]')?.getAttribute?.('data-id') || '';
      if (dataId && /@g\.us|@c\.us|@s\.whatsapp\.net/i.test(dataId)) {
        // message-out usually has different structure; skip if explicitly out
        if (node.closest?.('.message-out')) return false;
        // If it has pre-plain-text and is in main, treat as candidate when class missing
        if (node.querySelector?.('.copyable-text, span.selectable-text, span[dir="auto"]')) {
          // Only if parent chain suggests incoming
          const root = node.closest?.('[data-id]') || node;
          if (root.classList?.contains('message-out')) return false;
          if (root.classList?.contains('message-in')) return true;
        }
      }
      return false;
    }
    function messageTextFromNode(node) {
      const root = node.closest?.('[data-id]') || node;
      const copyable = root.querySelector?.('.copyable-text, span.selectable-text.copyable-text, span[data-testid="msg-text"]');
      if (copyable) return (copyable.innerText || copyable.textContent || '').trim();
      const spans = [...(root.querySelectorAll?.('span.selectable-text, span[dir="auto"]') || [])];
      return spans.map((s) => (s.innerText || s.textContent || '').trim()).filter(Boolean).join(' ').trim();
    }
    function messageIdFromNode(node) {
      return node.getAttribute?.('data-id') || node.closest?.('[data-id]')?.getAttribute?.('data-id') || '';
    }
    async function tryAutoReply(node) {
      if (!autoReplyOn) return;
      const id = messageIdFromNode(node);
      if (id && repliedMsgIds.has(id)) return;
      if (!isIncomingMessageNode(node) && !(node.classList?.contains('message-in') || node.querySelector?.('.message-in'))) {
        // broader: any new data-id in main that is not message-out
        const root = node.closest?.('[data-id]') || (node.getAttribute?.('data-id') ? node : null);
        if (!root || root.closest?.('.message-out')) return;
      }
      const msgText = messageTextFromNode(node);
      if (!msgText || msgText.length < 1) return;
      const triggers = getReplyTriggers();
      if (!triggers.length) return;
      const lower = msgText.toLowerCase();
      const hit = triggers.find((t) => lower.includes(t));
      if (!hit) return;
      const replies = getReplyList();
      if (!replies.length) {
        log('💬 trigger "' + hit + '" but replies box is empty — add comma-separated replies.');
        return;
      }
      const cd = Math.max(5, Number($('wa-reply-cd').value) || 15) * 1000;
      if (Date.now() - lastAutoReplyAt < cd) return;
      if (id) repliedMsgIds.add(id);
      // Keep set bounded
      if (repliedMsgIds.size > 200) {
        const arr = [...repliedMsgIds];
        repliedMsgIds = new Set(arr.slice(-100));
      }
      const reply = replies[Math.floor(Math.random() * replies.length)];
      log(`💬 keyword "${hit}" in: "${msgText.slice(0, 60)}" → reply: "${reply.slice(0, 50)}…"`);
      lastAutoReplyAt = Date.now();
      await sleep(600);
      const ok = await sendText(reply);
      log(ok ? '💬 auto-reply sent' : '💬 auto-reply failed (compose?)');
    }
    function startAutoReplyObserver() {
      stopAutoReplyObserver();
      const target = document.querySelector('#main') || document.body;
      // Seed known messages so we don't reply to history
      try {
        document.querySelectorAll('#main [data-id]').forEach((n) => {
          const id = n.getAttribute('data-id');
          if (id) repliedMsgIds.add(id);
        });
      } catch (_) {}
      autoReplyObserver = new MutationObserver((muts) => {
        if (!autoReplyOn) return;
        for (const m of muts) {
          for (const node of m.addedNodes) {
            if (node.nodeType !== 1) continue;
            // Direct message node or container with messages
            if (node.getAttribute?.('data-id') || node.classList?.contains('message-in') || node.classList?.contains('message-out')) {
              tryAutoReply(node);
            } else {
              const kids = node.querySelectorAll?.('[data-id], .message-in') || [];
              kids.forEach((k) => tryAutoReply(k));
            }
          }
        }
      });
      autoReplyObserver.observe(target, { childList: true, subtree: true });
      log('💬 Auto-Reply watching open chat. Triggers: ' + (getReplyTriggers().join(', ') || '(none — add #hashtag in post or Triggers box)'));
    }
    function stopAutoReplyObserver() {
      if (autoReplyObserver) {
        try { autoReplyObserver.disconnect(); } catch (_) {}
        autoReplyObserver = null;
      }
    }
    $('wa-autoreply').onclick = () => {
      autoReplyOn = !autoReplyOn;
      const btn = $('wa-autoreply');
      btn.textContent = autoReplyOn ? '💬 Auto-Reply: ON' : '💬 Auto-Reply: OFF';
      btn.className = 'wa-btn ' + (autoReplyOn ? '' : 'secondary');
      store.set({ wa_replies: $('wa-replies').value, wa_triggers: $('wa-triggers').value, wa_reply_cd: $('wa-reply-cd').value });
      if (autoReplyOn) {
        const replies = getReplyList();
        if (!replies.length) {
          log('⚠️ Add at least one reply (comma-separated) before enabling.');
          autoReplyOn = false;
          btn.textContent = '💬 Auto-Reply: OFF';
          btn.className = 'wa-btn secondary';
          return;
        }
        startAutoReplyObserver();
      } else {
        stopAutoReplyObserver();
        log('💬 Auto-Reply OFF.');
      }
    };

    log('WA panel loaded. (v1.12.2 — WhatsApp only, tabbed panel, manual resume)');
  }
  // start after store/sleep/rand are defined (const TDZ)
  runWhatsApp();
})();
