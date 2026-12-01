'use strict';
// 교사용 타이머 (전자칠판): 교사가 시간과 반복 횟수를 넣고 시작. 끝날 때마다 소리, 반복이 남으면 바로 다음 회차.
//   예) 갤러리 워크: 1분 30초 × 4회 → (교대) 1분 × 1회 → 1분 30초 × 4회
//   화면 맨 위에 떠 있고(창을 열어도 보임), 끌어서 옮길 수 있음. 학생 화면에는 보이지 않음.

const TIMER = { el: null, total: 0, left: 0, round: 1, rounds: 1, running: false, endAt: 0, tick: null, audio: null, pos: null };
const TIMER_KEY = 'hb100_timer';

function timerLoad() {
    try {
        return JSON.parse(localStorage.getItem(TIMER_KEY)) || {};
    } catch (_) {
        return {};
    }
}
function timerSave(patch) {
    try {
        localStorage.setItem(TIMER_KEY, JSON.stringify({ ...timerLoad(), ...patch }));
    } catch (_) {
        /* 저장 못 해도 동작 */
    }
}
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.max(0, Math.ceil(sec) % 60)).padStart(2, '0')}`;

// 시간 넣기 창
function openTimerSetup() {
    const last = timerLoad();
    const m = openModal({
        title: '⏱️ 타이머',
        size: 'small',
        body: `<form class="form timer-form" id="timer-form">
            <div class="timer-inputs">
                <label>분<input type="number" name="min" min="0" max="99" value="${last.min ?? 1}" inputmode="numeric"></label>
                <label>초<input type="number" name="sec" min="0" max="59" value="${last.sec ?? 30}" inputmode="numeric"></label>
                <label>반복<input type="number" name="rounds" min="1" max="20" value="${last.rounds ?? 1}" inputmode="numeric"></label>
            </div>
            <p class="muted small">한 번이 끝날 때마다 소리가 나고, 반복이 남아 있으면 바로 다음 회차가 시작돼요.</p>
            <div class="row-end"><button type="submit" class="btn btn-primary btn-lg">시작</button></div>
        </form>`,
    });
    const form = $('timer-form');
    form.min.focus();
    form.min.select();
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const min = Math.max(0, Math.min(99, Math.floor(Number(form.min.value) || 0)));
        const sec = Math.max(0, Math.min(59, Math.floor(Number(form.sec.value) || 0)));
        const rounds = Math.max(1, Math.min(20, Math.floor(Number(form.rounds.value) || 1)));
        if (min * 60 + sec < 1) return toast('시간을 넣어 주세요.', 'error');
        timerSave({ min, sec, rounds });
        m.close();
        startTimer(min * 60 + sec, rounds);
    });
}

function startTimer(seconds, rounds = 1) {
    timerAudio(); // 누른 순간 소리를 켜 둠 (브라우저는 사용자가 누른 뒤에만 소리를 냄)
    Object.assign(TIMER, { total: seconds, left: seconds, round: 1, rounds, running: true, endAt: Date.now() + seconds * 1000 });
    drawTimer();
    clearInterval(TIMER.tick);
    TIMER.tick = setInterval(timerTick, 200);
}

function timerTick() {
    if (!TIMER.running) return;
    TIMER.left = Math.max(0, (TIMER.endAt - Date.now()) / 1000);
    if (TIMER.left <= 0) {
        if (TIMER.round < TIMER.rounds) {
            beep(2);
            TIMER.round++;
            TIMER.left = TIMER.total;
            TIMER.endAt = Date.now() + TIMER.total * 1000;
        } else {
            beep(3, true);
            TIMER.running = false;
            TIMER.left = 0;
            clearInterval(TIMER.tick);
            if (TIMER.el) TIMER.el.classList.add('done');
        }
    }
    updateTimer();
}

function drawTimer() {
    if (!TIMER.el) {
        const el = document.createElement('div');
        el.className = 'timer-widget';
        el.innerHTML = `<div class="tw-grip" title="끌어서 옮기기">⠿</div>
            <div class="tw-main"><b class="tw-time"></b><span class="tw-round"></span></div>
            <div class="tw-bar"><i></i></div>
            <div class="tw-btns">
                <button type="button" data-tw="pause" title="멈춤/계속">⏸</button>
                <button type="button" data-tw="restart" title="처음부터">↺</button>
                <button type="button" data-tw="edit" title="시간 바꾸기">⏱️</button>
                <button type="button" data-tw="close" title="닫기">✕</button>
            </div>`;
        document.body.appendChild(el);
        TIMER.el = el;
        el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-tw]');
            if (!b) return;
            const act = b.dataset.tw;
            if (act === 'pause') toggleTimer();
            if (act === 'restart') startTimer(TIMER.total, TIMER.rounds);
            if (act === 'edit') openTimerSetup();
            if (act === 'close') closeTimer();
        });
        dragTimer(el);
        if (TIMER.pos) Object.assign(el.style, TIMER.pos);
    }
    TIMER.el.classList.remove('done');
    updateTimer();
}

function updateTimer() {
    const el = TIMER.el;
    if (!el) return;
    el.querySelector('.tw-time').textContent = mmss(TIMER.left);
    el.querySelector('.tw-round').textContent = TIMER.rounds > 1 ? `${TIMER.round}/${TIMER.rounds}` : '';
    el.querySelector('.tw-bar i').style.width = `${TIMER.total ? (100 * TIMER.left) / TIMER.total : 0}%`;
    el.querySelector('[data-tw="pause"]').textContent = TIMER.running ? '⏸' : '▶';
    el.classList.toggle('paused', !TIMER.running && TIMER.left > 0);
    el.classList.toggle('last', TIMER.running && TIMER.left <= 10);
}

function toggleTimer() {
    if (TIMER.running) {
        TIMER.running = false;
        TIMER.left = Math.max(0, (TIMER.endAt - Date.now()) / 1000);
    } else if (TIMER.left > 0) {
        timerAudio();
        TIMER.running = true;
        TIMER.endAt = Date.now() + TIMER.left * 1000;
        clearInterval(TIMER.tick);
        TIMER.tick = setInterval(timerTick, 200);
    } else {
        return startTimer(TIMER.total, TIMER.rounds);
    }
    updateTimer();
}

function closeTimer() {
    clearInterval(TIMER.tick);
    TIMER.running = false;
    if (TIMER.el) TIMER.el.remove();
    TIMER.el = null;
}

// 끌어서 옮기기 (전자칠판에서 손가락으로)
function dragTimer(el) {
    const grip = el.querySelector('.tw-grip');
    grip.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const r = el.getBoundingClientRect();
        const dx = e.clientX - r.left;
        const dy = e.clientY - r.top;
        grip.setPointerCapture(e.pointerId);
        const move = (ev) => {
            const x = Math.max(4, Math.min(window.innerWidth - r.width - 4, ev.clientX - dx));
            const y = Math.max(4, Math.min(window.innerHeight - r.height - 4, ev.clientY - dy));
            TIMER.pos = { left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto', transform: 'none' };
            Object.assign(el.style, TIMER.pos);
        };
        const up = () => {
            grip.removeEventListener('pointermove', move);
            grip.removeEventListener('pointerup', up);
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', up);
    });
}

// 소리: 짧은 삐 소리 n번 (마지막은 조금 길게)
function timerAudio() {
    try {
        if (!TIMER.audio) TIMER.audio = new (window.AudioContext || window.webkitAudioContext)();
        if (TIMER.audio.state === 'suspended') TIMER.audio.resume();
    } catch (_) {
        TIMER.audio = null;
    }
    return TIMER.audio;
}
function beep(n = 1, long = false) {
    const ac = timerAudio();
    if (!ac) return;
    for (let i = 0; i < n; i++) {
        const t = ac.currentTime + i * 0.32;
        const len = long && i === n - 1 ? 0.7 : 0.18;
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.type = 'sine';
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(g).connect(ac.destination);
        o.start(t);
        o.stop(t + len + 0.05);
    }
}
