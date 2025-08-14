// Digital SAT Timer & Question Tracker — fixed logic + responsive UI
(() => {
    const SECOND = 1000;
    const SLOW_THRESHOLD = 90; // 1:30
    const DEFAULT_MODULE_CAP = 22; // per-module question cap for Full/RW/Math
  
    // Modules (seconds)
    const MODULES = {
      rw: [
        { key: 'rw1', label: 'Reading & Writing — Module 1', durationSec: 32 * 60, isBreak: false },
        { key: 'rw2', label: 'Reading & Writing — Module 2', durationSec: 32 * 60, isBreak: false },
      ],
      break15: [{ key: 'break', label: 'Break — 15:00', durationSec: 15 * 60, isBreak: true }],
      math: [
        { key: 'math1', label: 'Math — Module 1', durationSec: 35 * 60, isBreak: false },
        { key: 'math2', label: 'Math — Module 2', durationSec: 35 * 60, isBreak: false },
      ],
    };
  
    function buildSequence(mode, capPerModule, custom) {
      switch (mode) {
        case 'full':
          return [...MODULES.rw, ...MODULES.break15, ...MODULES.math]
            .map(m => m.isBreak ? m : { ...m, questionCap: capPerModule });
        case 'rw':
          return [...MODULES.rw].map(m => ({ ...m, questionCap: capPerModule }));
        case 'math':
          return [...MODULES.math].map(m => ({ ...m, questionCap: capPerModule }));
        case 'custom':
          return [{ key: 'custom', label: `Custom — ${custom.minutes}m / ${custom.questions}Q`, durationSec: custom.minutes * 60, isBreak: false, questionCap: custom.questions, isCustom: true }];
        default:
          return [];
      }
    }
  
    // DOM
    const startScreen = document.getElementById('startScreen');
    const liveScreen = document.getElementById('liveScreen');
    const summaryScreen = document.getElementById('summaryScreen');
    const modulePill = document.getElementById('modulePill');
    const modePill = document.getElementById('modePill');
    const timerDisplay = document.getElementById('timerDisplay');
    const timeUpNote = document.getElementById('timeUpNote');
    const pauseBtn = document.getElementById('pauseBtn');
    const resumeBtn = document.getElementById('resumeBtn');
    const restartTimerBtn = document.getElementById('restartTimerBtn');
    const nextQuestionBtn = document.getElementById('nextQuestionBtn');
    const questionNumEl = document.getElementById('questionNum');
    const moduleNameEl = document.getElementById('moduleName');
    const minimizeBtn = document.getElementById('minimizeBtn');
    const resetBtn = document.getElementById('resetBtn');
    const soundToggle = document.getElementById('soundToggle');
    const persistToggle = document.getElementById('persistToggle');
  
    const openCustom = document.getElementById('openCustom');
    const customSheet = document.getElementById('customSheet');
    const startCustomBtn = document.getElementById('startCustomBtn');
    const customMinutes = document.getElementById('customMinutes');
    const customQuestions = document.getElementById('customQuestions');
    const moduleCapInput = document.getElementById('moduleCap');
  
    // Summary DOM
    const sumMode = document.getElementById('sumMode');
    const sumStarted = document.getElementById('sumStarted');
    const sumCount = document.getElementById('sumCount');
    const sumTime = document.getElementById('sumTime');
    const summaryTbody = document.getElementById('summaryTbody');
    const slowList = document.getElementById('slowList');
    const restartSessionBtn = document.getElementById('restartSessionBtn');
    const exportJsonBtn = document.getElementById('exportJsonBtn');
    const downloadLink = document.getElementById('downloadLink');
  
    // Draggable behavior
    const appWindow = document.getElementById('appWindow');
    const windowHeader = document.getElementById('windowHeader');
    (() => {
      let dragging = false, offsetX = 0, offsetY = 0;
      windowHeader.addEventListener('mousedown', e => {
        dragging = true;
        const rect = appWindow.getBoundingClientRect();
        offsetX = e.clientX - rect.left;
        offsetY = e.clientY - rect.top;
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
      });
      function move(e) {
        if (!dragging) return;
        appWindow.style.left = (e.clientX - offsetX) + 'px';
        appWindow.style.top = (e.clientY - offsetY) + 'px';
        appWindow.style.transform = 'none';
      }
      function up() {
        dragging = false;
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      }
      // Touch
      windowHeader.addEventListener('touchstart', e => {
        const t = e.touches[0];
        const rect = appWindow.getBoundingClientRect();
        offsetX = t.clientX - rect.left;
        offsetY = t.clientY - rect.top;
        dragging = true;
      }, { passive: true });
      window.addEventListener('touchmove', e => {
        if (!dragging) return;
        const t = e.touches[0];
        appWindow.style.left = (t.clientX - offsetX) + 'px';
        appWindow.style.top = (t.clientY - offsetY) + 'px';
        appWindow.style.transform = 'none';
      }, { passive: true });
      window.addEventListener('touchend', () => dragging = false);
    })();
  
    // State
    const STORAGE_KEY = 'satTimerStateV2';
    let state = {
      mode: null,
      sequence: [],
      moduleIndex: 0,
      timer: {
        durationSec: 0,
        remainingSec: 0,
        running: false,
        lastTickMs: null,
        timeUp: false,
        pausedAtMs: null,
      },
      questions: {
        currentNumber: 1,
        lastSignalMs: null,
        pausedMsSinceSignal: 0,
        slowBeeped: false,
      },
      records: [], // {moduleKey,label,moduleIndex,questionNumber,durationSec}
      options: { sound: true, persist: true },
      startedAtISO: null,
      custom: { minutes: null, questions: null },
    };
  
    // Storage
    function saveState() {
      if (!state.options.persist) return;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* ignore */ }
    }
    function loadState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.sequence) return false;
        state = parsed;
        return true;
      } catch { return false; }
    }
    function clearState() {
      try { localStorage.removeItem(STORAGE_KEY); } catch {}
    }
  
    // Utils
    const nowMs = () => performance.now();
    const fmtMMSS = (sec) => {
      const s = Math.max(0, Math.floor(sec));
      const m = Math.floor(s / 60);
      const r = s % 60;
      return `${String(m).padStart(2,'0')}:${String(r).padStart(2,'0')}`;
    };
  
    // Beeps
    function beep({ freq = 880, dur = 0.45, gain = 0.2 } = {}) {
      if (!state.options.sound) return;
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.value = 0;
        o.connect(g); g.connect(ctx.destination);
        const t = ctx.currentTime;
        g.gain.linearRampToValueAtTime(gain, t + 0.02);
        g.gain.linearRampToValueAtTime(0.0001, t + dur);
        o.start();
        o.stop(t + dur + 0.02);
      } catch { /* noop */ }
    }
  
    // Screens
    function showScreen(which) {
      startScreen.classList.add('hidden');
      liveScreen.classList.add('hidden');
      summaryScreen.classList.add('hidden');
      if (which === 'start') startScreen.classList.remove('hidden');
      if (which === 'live') liveScreen.classList.remove('hidden');
      if (which === 'summary') summaryScreen.classList.remove('hidden');
    }
  
    function renderLive() {
      const mod = state.sequence[state.moduleIndex];
      modulePill.textContent = `Module ${state.moduleIndex + 1} of ${state.sequence.length}`;
      modePill.textContent =
        state.mode === 'full' ? 'Mode: Full Test' :
        state.mode === 'rw' ? 'Mode: Reading' :
        state.mode === 'math' ? 'Mode: Math' :
        state.mode === 'custom' ? 'Mode: Custom' : '';
      timerDisplay.textContent = fmtMMSS(state.timer.remainingSec);
      timeUpNote.classList.toggle('hidden', !state.timer.timeUp);
      questionNumEl.textContent = state.questions.currentNumber;
      moduleNameEl.textContent = mod?.label || '—';
      pauseBtn.classList.toggle('hidden', !state.timer.running);
      resumeBtn.classList.toggle('hidden', state.timer.running || state.timer.remainingSec <= 0 && !state.timer.timeUp);
    }
  
    function renderSummary() {
      sumMode.textContent = state.mode;
      sumStarted.textContent = state.startedAtISO ? new Date(state.startedAtISO).toLocaleString() : '—';
      sumCount.textContent = String(state.records.length);
      const totalTime = state.records.reduce((a, r) => a + r.durationSec, 0);
      sumTime.textContent = fmtMMSS(totalTime);
  
      // table
      summaryTbody.innerHTML = '';
      state.records.forEach((r, i) => {
        const tr = document.createElement('tr');
        if (r.durationSec > SLOW_THRESHOLD) tr.classList.add('slow');
        tr.innerHTML = `
          <td>${i + 1}</td>
          <td>${r.moduleLabel}</td>
          <td>${r.questionNumber}</td>
          <td>${fmtMMSS(r.durationSec)}</td>`;
        summaryTbody.appendChild(tr);
      });
  
      // slow list
      slowList.innerHTML = '';
      state.records.filter(r => r.durationSec > SLOW_THRESHOLD).forEach(r => {
        const li = document.createElement('li');
        li.textContent = `${r.moduleLabel} — Q${r.questionNumber} — ${fmtMMSS(r.durationSec)}`;
        slowList.appendChild(li);
      });
    }
  
    // Timer engine
    let rafId = null;
    function tick(ts) {
      // count down only if running and not timeUp
      if (state.timer.running && !state.timer.timeUp) {
        if (!state.timer.lastTickMs) state.timer.lastTickMs = ts;
        const dt = ts - state.timer.lastTickMs;
        state.timer.lastTickMs = ts;
        state.timer.remainingSec -= dt / 1000;
  
        // Per-question 1:30 beep
        if (!state.sequence[state.moduleIndex]?.isBreak && state.questions.lastSignalMs != null) {
          const elapsedMs = nowMs() - state.questions.lastSignalMs - state.questions.pausedMsSinceSignal;
          if (!state.questions.slowBeeped && elapsedMs / 1000 >= SLOW_THRESHOLD) {
            beep({ freq: 680, dur: 0.25, gain: 0.12 }); // quiet single beep
            state.questions.slowBeeped = true;
          }
        }
  
        if (state.timer.remainingSec <= 0) {
          state.timer.remainingSec = 0;
          state.timer.timeUp = true; // DO NOT auto-end; wait for user's next click
          state.timer.running = false; // stop ticking
          beep({ freq: 880, dur: 0.5, gain: 0.18 }); // section end beep
          saveState();
          renderLive();
          rafId = requestAnimationFrame(tick);
          return;
        }
      }
  
      renderLive();
      rafId = requestAnimationFrame(tick);
    }
  
    function startTimer(durationSec) {
      state.timer.durationSec = durationSec;
      state.timer.remainingSec = durationSec;
      state.timer.timeUp = false;
      state.timer.running = true;
      state.timer.lastTickMs = performance.now();
      state.timer.pausedAtMs = null;
      rafId && cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(tick);
    }
  
    function pauseTimer() {
      if (!state.timer.running) return;
      state.timer.running = false;
      state.timer.pausedAtMs = nowMs();
      renderLive(); saveState();
    }
  
    function resumeTimer() {
      if (state.timer.timeUp) {
        // If time is already up, resume means nothing; must finish current question by Next Question
        return;
      }
      if (state.timer.running) return;
      const now = nowMs();
      if (state.timer.pausedAtMs && state.questions.lastSignalMs != null) {
        state.questions.pausedMsSinceSignal += (now - state.timer.pausedAtMs);
      }
      state.timer.pausedAtMs = null;
      state.timer.running = true;
      state.timer.lastTickMs = performance.now();
      renderLive(); saveState();
    }
  
    function restartTimer() {
      state.timer.remainingSec = state.timer.durationSec;
      state.timer.timeUp = false;
      // keep running state as-is; if paused, leave paused; if running, keep running
      renderLive(); saveState();
    }
  
    // Question tracking
    function startQuestionClock() {
      state.questions.lastSignalMs = nowMs();
      state.questions.pausedMsSinceSignal = 0;
      state.questions.slowBeeped = false;
    }
  
    function finalizeCurrentQuestion({ forcedEnd = false } = {}) {
      // Don't track during breaks
      const mod = state.sequence[state.moduleIndex];
      if (!mod || mod.isBreak) return;
      if (state.questions.lastSignalMs == null) return;
  
      let ms = nowMs() - state.questions.lastSignalMs - state.questions.pausedMsSinceSignal;
      let sec = Math.max(0, Math.round(ms / 1000));
      if (!forcedEnd) sec += 0.5; // +1s compensation only on normal next-question
  
      state.records.push({
        moduleKey: mod.key,
        moduleLabel: mod.label,
        moduleIndex: state.moduleIndex,
        questionNumber: state.questions.currentNumber,
        durationSec: sec,
      });
      state.questions.currentNumber += 1;
      startQuestionClock();
    }
  
    function startModule(i) {
      state.moduleIndex = i;
      const mod = state.sequence[state.moduleIndex];
      if (!mod) return showSummary();
  
      startTimer(mod.durationSec);
  
      // Reset per-question clock if not a break
      if (!mod.isBreak) {
        state.questions.currentNumber = 1;
        startQuestionClock();
      } else {
        // breaks don't track questions
        state.questions.lastSignalMs = null;
      }
  
      saveState(); renderLive();
    }
  
    function endModuleAndAdvance() {
      const nextIdx = state.moduleIndex + 1;
      if (nextIdx >= state.sequence.length) {
        showSummary();
      } else {
        startModule(nextIdx);
      }
    }
  
    function onNextQuestionClick() {
      const mod = state.sequence[state.moduleIndex];
      if (!mod) return;
  
      // Ignore clicks during break; just jump to next module
      if (mod.isBreak) { endModuleAndAdvance(); return; }
  
      // 1) If time already up: finalize WITHOUT +1s, then end the module immediately
      if (state.timer.timeUp) {
        finalizeCurrentQuestion({ forcedEnd: true });
        endModuleAndAdvance();
        saveState();
        return;
      }
  
      // 2) If still within time:
      finalizeCurrentQuestion({ forcedEnd: false });
  
      // If we just finished the last allowed question for this module/custom,
      // end the module NOW (summary after finishing the question).
      const cap = mod.questionCap || Infinity;
      if ((state.questions.currentNumber - 1) >= cap) {
        endModuleAndAdvance();
        saveState();
        return;
      }
  
      // Otherwise continue
      renderLive(); saveState();
    }
  
    function showSummary() {
      state.timer.running = false;
      renderSummary();
      showScreen('summary');
      saveState();
    }
  
    // Start handlers
    function startMode(mode) {
      const cap = Math.max(1, parseInt(moduleCapInput.value || DEFAULT_MODULE_CAP, 10));
      state.mode = mode;
      state.sequence = buildSequence(mode, cap, state.custom);
      state.moduleIndex = 0;
      state.records = [];
      state.startedAtISO = new Date().toISOString();
      state.options.sound = !!soundToggle.checked;
      state.options.persist = !!persistToggle.checked;
      showScreen('live');
      startModule(0);
      saveState();
    }
  
    // Bindings
    document.querySelectorAll('.choice[data-mode]').forEach(btn => {
      btn.addEventListener('click', () => startMode(btn.dataset.mode));
    });
  
    openCustom.addEventListener('click', () => {
      customSheet.open = true;
    });
  
    startCustomBtn.addEventListener('click', () => {
      const m = parseInt(customMinutes.value, 10);
      const q = parseInt(customQuestions.value, 10);
      if (!(m > 0 && q > 0)) { alert('Enter valid minutes and question count.'); return; }
      state.custom = { minutes: m, questions: q };
      state.mode = 'custom';
      state.sequence = buildSequence('custom', null, state.custom);
      state.moduleIndex = 0;
      state.records = [];
      state.startedAtISO = new Date().toISOString();
      state.options.sound = !!soundToggle.checked;
      state.options.persist = !!persistToggle.checked;
      showScreen('live');
      startModule(0);
      saveState();
    });
  
    pauseBtn.addEventListener('click', pauseTimer);
    resumeBtn.addEventListener('click', resumeTimer);
    restartTimerBtn.addEventListener('click', restartTimer);
    nextQuestionBtn.addEventListener('click', onNextQuestionClick);
  
    // Keyboard shortcuts
    window.addEventListener('keydown', e => {
      if (liveScreen.classList.contains('hidden')) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        onNextQuestionClick();
      } else if (e.code === 'KeyP') {
        e.preventDefault();
        if (state.timer.running) pauseTimer(); else resumeTimer();
      }
    });
  
    // Window controls
    minimizeBtn.addEventListener('click', () => {
      const body = document.getElementById('windowBody');
      body.classList.toggle('hidden');
    });
    resetBtn.addEventListener('click', () => {
      if (!confirm('Reset and return to Start? This clears current session.')) return;
      clearState();
      // reset state
      state = {
        mode: null, sequence: [], moduleIndex: 0,
        timer: { durationSec:0, remainingSec:0, running:false, lastTickMs:null, timeUp:false, pausedAtMs:null },
        questions: { currentNumber:1, lastSignalMs:null, pausedMsSinceSignal:0, slowBeeped:false },
        records: [], options: { sound:true, persist:true }, startedAtISO: null, custom: { minutes:null, questions:null },
      };
      showScreen('start');
    });
  
    restartSessionBtn.addEventListener('click', () => {
      clearState();
      state = {
        mode: null, sequence: [], moduleIndex: 0,
        timer: { durationSec:0, remainingSec:0, running:false, lastTickMs:null, timeUp:false, pausedAtMs:null },
        questions: { currentNumber:1, lastSignalMs:null, pausedMsSinceSignal:0, slowBeeped:false },
        records: [], options: { sound:true, persist:true }, startedAtISO: null, custom: { minutes:null, questions:null },
      };
      showScreen('start');
    });
  
    exportJsonBtn.addEventListener('click', () => {
      const data = {
        mode: state.mode,
        startedAt: state.startedAtISO,
        records: state.records,
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      downloadLink.href = url;
      downloadLink.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    });
  
    // Restore previous session if any
    if (loadState() && state.sequence.length) {
      showScreen('live');
      rafId && cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(tick);
      renderLive();
    } else {
      showScreen('start');
    }
  })();
  