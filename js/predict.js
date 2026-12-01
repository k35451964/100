'use strict';
// 조별 예측 (1차시 전개: 생태지도 분석 및 예측)
//   미래 보기 전에, 조별로 우리 지도의 생물 3종을 골라 아주 먼 미래에 각각 어떻게 될지(사라짐·줄어듦·남음·늘어남)
//   예측하고 한 줄 근거를 적습니다. 미래 지도가 열리면 잠기고, 2차시 '예측 결과 확인'에서 결과와 비교합니다.
//     ✔ 일치 / △ 한 단계 차이 (예: 사라짐 ↔ 줄어듦) / ✘ 다름
//   저장 형식: species 배열의 각 항목 = '이름::변화::근거' (예전 형식 '이름', '이름::gone' 도 읽음)

const PRED_MAX = 3;
const PRED_SHOW = 20; // 처음에 보여 주는 후보 수 (기록 많은 순), [더 보기]로 늘림
// picked: Map(이름 → { guess, why }), page: 미래가 열린 뒤 'pred'(예측만) | 'result'(예측과 결과)
const PRED = { modal: null, picked: null, show: PRED_SHOW, q: '', page: 'pred' };
const GUESS = [
    ['gone', '사라짐', '🥀'],
    ['declined', '줄어듦', '📉'],
    ['survived', '남음', '🌱'],
    ['increased', '늘어남', '📈'],
];
const GUESS_ORDER = GUESS.map(([k]) => k);
const STATUS_LABEL = { gone: '사라짐', declined: '줄어듦', survived: '남음', increased: '늘어남' };
const guessLabel = (g) => (GUESS.find(([k]) => k === g) || [, ''])[1];

function parseEntry(e) {
    const [name, guess, ...rest] = String(e).split('::');
    return { name, guess: GUESS_ORDER.includes(guess) ? guess : 'gone', why: rest.join('::').trim() };
}
const entriesOf = (p) => (p && Array.isArray(p.species) ? p.species.map(parseEntry) : []);

const predictionsReady = () => Array.isArray(APP.predictions);
const predictionOf = (team) => (APP.predictions || []).find((p) => p.team === team) || null;
const predictionsRevealed = () => !!(APP.cls && APP.cls.future_open);

// 우리 기록 속 생물 (기록 많은 순)
function predictCandidates() {
    const d = APP.data;
    if (!d) return [];
    const m = new Map();
    d.records.forEach((r) => {
        const s = m.get(r.name) || { name: r.name, type: r.type, n: 0 };
        s.n++;
        m.set(r.name, s);
    });
    return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'ko'));
}

// 예측이 맞았는가: 사라짐 → 줄어듦 → 남음 → 늘어남 순서에서 같으면 ✔, 한 칸 차이면 △, 그보다 멀면 ✘
function predictVerdict({ name, guess }) {
    const s = APP.future && APP.future.species.find((x) => x.name === name);
    if (!s) return { cls: 'unknown', mark: '?', actual: '기록 없음', hit: false, half: false };
    const actual = STATUS_LABEL[s.status] || s.status;
    const d = Math.abs(GUESS_ORDER.indexOf(guess) - GUESS_ORDER.indexOf(s.status));
    if (d === 0) return { cls: 'right', mark: '✔', actual, hit: true, half: false };
    if (d === 1) return { cls: 'half', mark: '△', actual, hit: false, half: true };
    return { cls: 'no', mark: '✘', actual, hit: false, half: false };
}

async function openPredict() {
    PRED.modal = openModal({
        title: '🔮 조별 예측',
        size: 'wide',
        className: 'predict-modal',
        body: '<div id="predict-body"><p class="muted">불러오는 중…</p></div>',
        onClose: () => {
            PRED.modal = null;
            PRED.picked = null;
            PRED.show = PRED_SHOW;
            PRED.q = '';
            PRED.page = 'pred';
        },
    });
    try {
        await ensureFuture();
    } catch (err) {
        toast(friendlyError(err), 'error');
    }
    predictRefresh();
}

function predictRefresh() {
    updatePredictButton();
    const body = $('predict-body');
    if (!PRED.modal || !body) return;
    if (!predictionsReady()) {
        body.innerHTML = `<p class="muted">예측 기능을 쓰려면 선생님이 Supabase에서 <code>supabase/100_update_2.sql</code>을 한 번 실행해야 해요.</p>`;
        return;
    }
    const c = APP.cls;
    const revealed = predictionsRevealed();
    const myTeam = !isTeacher() ? c.myTeam : null;
    keepPredictDrafts(); // 쓰던 근거는 다시 그려도 그대로
    let html = '';
    if (myTeam && !revealed) html += predictEditorHtml(myTeam);
    else if (!isTeacher() && !myTeam) html += '<p class="muted">조가 정해지면 조별로 예측할 수 있어요.</p>';
    // 미래가 열린 뒤에는 두 쪽으로 나눔: ① 조별 예측(결과 없이) → ② 예측과 결과
    const showResult = revealed && PRED.page === 'result';
    if (revealed)
        html += `<div class="seg pred-pages" role="tablist">
            <button type="button" data-page="pred" aria-pressed="${!showResult}">① 조별 예측</button>
            <button type="button" data-page="result" aria-pressed="${showResult}">② 예측과 결과</button>
        </div>`;
    html += predictBoardHtml({ revealed: showResult });
    if (showResult && APP.future) {
        const by = (st) => APP.future.species.filter((s) => s.status === st).length;
        html += `<p class="pv-legend"><span class="pv-mark pv-right">✔</span> 예측과 같음 <span class="pv-mark pv-half">△</span> 한 단계 차이 (사라짐 ↔ 줄어듦 ↔ 남음 ↔ 늘어남) <span class="pv-mark pv-no">✘</span> 다름</p>`;
        html += `<p class="pred-actual">실제 결과: 사라짐 <b>${by('gone')}종</b> · 줄어듦 <b>${by('declined')}종</b> · 남음 <b>${by('survived')}종</b> · 늘어남 <b>${by('increased')}종</b> · 새로 옴 <b>${APP.future.newcomers.length}종</b></p>`;
        html += `<div class="row-end"><button type="button" class="btn" data-page="pred">← 조별 예측</button></div>`;
    } else if (revealed) {
        html += `<div class="row-end"><button type="button" class="btn btn-primary btn-lg" data-page="result">결과 보기 →</button></div>`;
    }
    body.innerHTML = html;
    body.querySelectorAll('[data-page]').forEach((b) =>
        b.addEventListener('click', () => {
            PRED.page = b.dataset.page;
            predictRefresh();
        })
    );
    bindPredictEditor(myTeam);
}

function predictEditorHtml(team) {
    const saved = predictionOf(team);
    if (!PRED.picked) PRED.picked = new Map(entriesOf(saved).map((e) => [e.name, { guess: saved ? e.guess : '', why: e.why }]));
    const many = predictCandidates().length > PRED_SHOW;
    return `<section class="pred-edit">
        <h3>${team}조 예측 — 우리 지도의 생물 <b>${PRED_MAX}가지</b>는 아주 먼 미래에 어떻게 될까?</h3>
        <p class="muted small">우리가 바란 시설이 모두 생기고 아주 먼 미래가 되면 이 생물들은 어떻게 될까요? 생물을 고르고, 생물마다 변화를 예측한 뒤 지도에서 찾은 근거를 한 줄로 적어요. 조원 누구나 고치고 바꿀 수 있고, 미래 지도가 열리면 잠겨요.</p>
        <div class="pred-rows" id="pred-rows">${predictRowsHtml()}</div>
        ${many ? `<input type="search" class="pred-search" id="pred-search" placeholder="🔍 생물 이름으로 찾기" value="${esc(PRED.q)}">` : ''}
        <div class="pred-chips" id="pred-chips">${predictChipsHtml()}</div>
        <div class="row-end"><span class="muted small" id="pred-count">${PRED.picked.size}/${PRED_MAX}종</span><button class="btn btn-primary btn-lg" id="pred-save">저장</button></div>
    </section>`;
}

// 고른 생물마다: 변화 고르기 + 한 줄 근거
function predictRowsHtml() {
    if (!PRED.picked.size) return '<p class="muted small pred-empty">아래에서 생물을 골라 주세요. (많이 기록된 생물부터 보여요)</p>';
    return [...PRED.picked.entries()]
        .map(
            ([name, v]) => `<div class="pred-row" data-row="${esc(name)}">
            <div class="pred-row-head"><b>${esc(name)}</b><button type="button" class="pred-x" data-unpick="${esc(name)}" aria-label="${esc(name)} 빼기">✕</button></div>
            <div class="seg small pred-guess" role="group" aria-label="${esc(name)}의 변화">${GUESS.map(([k, l, e]) => `<button type="button" data-guess="${k}" aria-pressed="${v.guess === k}">${e} ${l}</button>`).join('')}</div>
            <input class="pred-why" data-why="${esc(name)}" maxlength="140" value="${esc(v.why)}" placeholder="근거: 예) 화단 자리에 상가가 들어설 것 같다 / 그늘진 곳에만 있다">
        </div>`
        )
        .join('');
}

// 다시 그리기 전에 입력 중인 근거를 기억
function keepPredictDrafts() {
    if (!PRED.picked) return;
    document.querySelectorAll('#pred-rows [data-why]').forEach((inp) => {
        const v = PRED.picked.get(inp.dataset.why);
        if (v) v.why = inp.value;
    });
}

// 후보: 검색어가 있으면 이름에 들어간 것, 없으면 기록 많은 순으로 PRED.show 개
function predictChipsHtml() {
    const all = predictCandidates();
    if (!all.length) return '<p class="muted">아직 생태지도 기록이 없어요.</p>';
    const q = PRED.q.trim();
    const list = q ? all.filter((s) => s.name.includes(q)) : all.slice(0, PRED.show);
    if (!list.length) return `<p class="muted small">'${esc(q)}'${josa(q, '이', '가')} 들어간 생물이 없어요.</p>`;
    const chips = list
        .map((s) => `<button type="button" class="pred-chip${PRED.picked.has(s.name) ? ' on' : ''}" data-name="${esc(s.name)}">${typeEmoji(s.type)} ${esc(s.name)}<small>${s.n}</small></button>`)
        .join('');
    const rest = q ? 0 : all.length - list.length;
    return chips + (rest > 0 ? `<button type="button" class="pred-more" data-more="1">더 보기 (+${Math.min(PRED_SHOW, rest)}종 / 남은 ${rest}종)</button>` : '');
}

function bindPredictEditor(team) {
    const body = $('predict-body');
    const edit = body && body.querySelector('.pred-edit');
    if (!edit) return;
    const redraw = () => {
        keepPredictDrafts();
        $('pred-rows').innerHTML = predictRowsHtml();
        $('pred-chips').innerHTML = predictChipsHtml();
        $('pred-count').textContent = `${PRED.picked.size}/${PRED_MAX}종`;
    };
    edit.addEventListener('click', (e) => {
        if (e.target.closest('[data-more]')) {
            PRED.show += PRED_SHOW;
            return redraw();
        }
        const g = e.target.closest('[data-guess]');
        if (g) {
            const name = g.closest('[data-row]').dataset.row;
            PRED.picked.get(name).guess = g.dataset.guess;
            g.parentElement.querySelectorAll('[data-guess]').forEach((x) => x.setAttribute('aria-pressed', String(x === g)));
            return;
        }
        const un = e.target.closest('[data-unpick]');
        if (un) {
            PRED.picked.delete(un.dataset.unpick);
            return redraw();
        }
        const b = e.target.closest('[data-name]');
        if (!b) return;
        const name = b.dataset.name;
        if (PRED.picked.has(name)) PRED.picked.delete(name);
        else if (PRED.picked.size >= PRED_MAX) return toast(`${PRED_MAX}가지까지 고를 수 있어요. 하나를 빼고 골라 주세요.`, 'info');
        else PRED.picked.set(name, { guess: '', why: '' });
        redraw();
    });
    const search = $('pred-search');
    if (search)
        search.addEventListener('input', () => {
            PRED.q = search.value;
            $('pred-chips').innerHTML = predictChipsHtml();
        });
    $('pred-save').addEventListener('click', async (e) => {
        const save = e.currentTarget;
        keepPredictDrafts();
        const list = [...PRED.picked.entries()];
        if (!list.length) return toast('생물을 하나 이상 골라 주세요.', 'error');
        const noGuess = list.find(([, v]) => !v.guess);
        if (noGuess) return toast(`${noGuess[0]}${josa(noGuess[0], '은', '는')} 어떻게 될까요? 사라짐·줄어듦·남음·늘어남 중에서 골라 주세요.`, 'error');
        const noWhy = list.find(([, v]) => !v.why.trim());
        if (noWhy) return toast(`${noWhy[0]}의 근거도 한 줄 적어 주세요. (지도에서 찾은 것)`, 'error');
        save.disabled = true;
        try {
            const species = list.map(([n, v]) => `${n}::${v.guess}::${v.why.trim().replace(/::/g, ':')}`);
            await API.savePrediction(APP.cls.id, team, { species, reason: '' });
            APP.predictions = await API.predictions(APP.cls.id);
            PRED.picked = null;
            toast(`${team}조 예측을 저장했어요.`, 'ok');
            predictRefresh();
        } catch (err) {
            toast(friendlyError(err), 'error');
            save.disabled = false;
        }
    });
}

// 조별 예측 모아 보기 (revealed: 결과 함께) / onlyTeam: 한 조만
function predictBoardHtml({ revealed, onlyTeam = null, compact = false }) {
    const c = APP.cls;
    const teams = onlyTeam ? [onlyTeam] : Array.from({ length: c.team_count }, (_, i) => i + 1);
    const done = teams.filter((t) => predictionOf(t)).length;
    const cards = teams
        .map((t) => {
            const p = predictionOf(t);
            const mine = !isTeacher() && c.myTeam === t;
            const list = entriesOf(p);
            let score = '';
            if (revealed && list.length) {
                const vs = list.map(predictVerdict);
                const half = vs.filter((v) => v.half).length;
                score = `<span class="pred-score">✔ ${vs.filter((v) => v.hit).length}${half ? ` · △ ${half}` : ''} / ${list.length}</span>`;
            }
            return `<article class="pred-card${mine ? ' mine' : ''}">
                <h4>${t}조${mine ? ' <span class="tag">우리 조</span>' : ''}${score}</h4>
                ${
                    list.length
                        ? `<ul class="pred-list">${list
                              .map((e) => {
                                  const v = revealed ? predictVerdict(e) : null;
                                  const line = v
                                      ? `<div class="pv-line result"><span class="pv-mark pv-${v.cls}" aria-label="${v.hit ? '맞음' : v.half ? '한 단계 차이' : '다름'}">${v.mark}</span><b class="pv-name">${esc(e.name)}</b><span class="pv-flow">예측 <em>${guessLabel(e.guess)}</em> → 결과 <em class="pv-res pv-${v.cls}">${esc(v.actual)}</em></span></div>`
                                      : `<div class="pv-line"><span>${esc(e.name)} <span class="pv-guess">${guessLabel(e.guess)}</span></span></div>`;
                                  return `<li>${line}${e.why ? `<p class="pv-why${v ? ' indent' : ''}">💬 ${esc(e.why)}</p>` : ''}</li>`;
                              })
                              .join('')}</ul>${p.reason ? `<p class="pred-why">💬 ${esc(p.reason)}</p>` : ''}`
                        : '<p class="muted small">아직 예측하지 않았어요</p>'
                }
            </article>`;
        })
        .join('');
    const head = onlyTeam ? '' : `<h3 class="pred-board-head">${revealed ? '🔮 예측과 결과' : '🔮 조별 예측 — 아주 먼 미래에 어떻게 될까?'} <span class="muted small">${done}/${teams.length}조 예측함</span></h3>`;
    return `<section class="pred-board${compact ? ' compact' : ''}">${head}<div class="pred-grid">${cards}</div></section>`;
}

// (지금은 쓰지 않음: 비교 화면에서는 조별 예측을 보여 주지 않고, [🔮 예측 결과]에서만 봄)
// 비교 화면 맨 위: 예측과 결과 (학생: 우리 조 / 교사: 모든 조)
function predictCompareHtml() {
    if (!predictionsReady() || !predictionsRevealed() || !(APP.predictions || []).length) return '';
    const team = !isTeacher() ? APP.cls.myTeam : null;
    if (team && !predictionOf(team)) return '';
    return `<section class="cmp-sec"><h3>🔮 ${team ? '우리 조' : '조별'} 예측은 맞았을까?</h3>
        ${predictBoardHtml({ revealed: true, onlyTeam: team, compact: true })}
        <p class="muted small">✔ 예측과 같음 · △ 한 단계 차이 · ✘ 다름. 예측과 다른 생물은 왜 달랐을까요? 서식지가 덮였는지, 일부만 덮였는지, 견딘 기온 범위를 넘었는지 아래에서 찾아보세요.</p></section>`;
}

// 지도 화면의 [🔮 예측] 버튼 글자·강조
function updatePredictButton() {
    const b = $('btn-predict');
    if (!b) return;
    const revealed = predictionsRevealed();
    b.querySelector('.lbl').textContent = revealed ? '예측 결과' : '예측';
    const mine = !isTeacher() && APP.cls.myTeam;
    b.classList.toggle('pulse', !!(mine && !revealed && predictionsReady() && !predictionOf(mine)));
}
