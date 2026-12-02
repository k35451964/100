'use strict';
// 조사 노트(1차시) → 인과 사슬(2차시) · 참고 자료
//   1차시 '요인 나누어 조사하기': 조원이 알림의 요인을 하나씩 맡아 조사 노트를 씀 (조사 내용·출처·증거 생물)
//   2차시 '인과 사슬 잇기': 같은 노트를 불러와 '요인 → 기온·환경 변화 → 생물 영향' 세 칸 + 칸마다 근거로 완성,
//                          조원의 사슬을 읽고 조 대표 사슬 하나를 고름
//   교사 화면: 조사 노트를 요인별로, 인과 사슬을 조별로 모아 봄 (전자칠판)
//   저장: classroom_notes (학생마다 1줄: factor, note{finding, source, species}, chain{cause, causeBasis, change, changeBasis, effect, effectBasis})
//         classroom_reps (조마다 대표 사슬을 쓴 학생)

const NOTES = { modal: null, tab: 'note', factor: null, repOnly: false };
const NOTE_TABS = [
    ['note', '📝 조사 노트', '1차시'],
    ['chain', '🔗 인과 사슬', '2차시'],
    ['refs', '📚 참고 자료', ''],
];
const CHAIN_CELLS = [
    ['cause', 'causeBasis', '① 요인', '무엇이 바뀌었나요?', '예: 아파트·주차장이 녹지를 덮었다', '근거: 수치·출처 (예: 학교 주변 녹지 −17%)'],
    ['change', 'changeBasis', '② 기온·환경 변화', '그래서 기온·환경이 어떻게 바뀌었나요?', '예: 그늘과 증발이 줄어 기온이 오른다', '근거: 수치·출처 (예: 기상청 보고서 +6.4℃)'],
    ['effect', 'effectBasis', '③ 생물 영향', '그래서 우리 지도의 생물은 어떻게 됐나요?', '예: 그 자리의 소나무 기록이 사라졌다', '근거: 증거 생물 (예: 비교 화면의 사라진 종)'],
];

// 조 대표 사슬을 묶는 세 갈래 (지도안 2차시 '예측 결과 확인 및 질의응답'의 정리). 사슬을 쓴 학생이 맡은 요인으로 나눔
const CHAIN_LANES = [
    { key: 'habitat', icon: '🏗️', label: '서식지 상실', desc: '시설이 들어선 자리의 생물, 녹지 감소', factors: ['green', 'impervious'] },
    { key: 'local', icon: '🔥', label: '기온 상승(지역)', desc: '우리 학교 도시 열섬', factors: ['heat'] },
    { key: 'global', icon: '🌍', label: '기온 상승(지구)', desc: '온실가스로 지구 전체 기온 상승', factors: ['emitters', 'global'] },
];
const notesReady = () => Array.isArray(APP.notes);
const myNote = () => (APP.notes || []).find((n) => n.user_id === APP.user.id) || null;
const teamNotes = (team) => (APP.notes || []).filter((n) => n.team === team);
const repOf = (team) => ((APP.reps || []).find((r) => r.team === team) || {}).user_id || null;
const noteOf = (n) => (n && n.note) || {};
const chainOf = (n) => (n && n.chain) || {};
const chainFilled = (c) => CHAIN_CELLS.reduce((a, [k, b]) => a + (String(c[k] || '').trim() ? 1 : 0) + (String(c[b] || '').trim() ? 1 : 0), 0);
const alertValue = (key) => {
    const a = APP.future && APP.future.alerts.find((x) => x.key === key);
    return a ? a.value : '';
};
const factorChip = (key) => {
    const f = factorOf(key);
    return f ? `<span class="factor-chip f-${f.key}">${f.icon} ${esc(f.label)}</span>` : '<span class="factor-chip">요인 고르기 전</span>';
};

function openNotes(tab) {
    if (tab) NOTES.tab = tab;
    NOTES.factor = null;
    NOTES.modal = openModal({
        title: '📝 조사 노트 · 인과 사슬',
        size: 'full',
        className: 'notes-modal',
        body: `<nav class="tabs-row" id="notes-tabs">${NOTE_TABS.map(([k, l, when]) => `<button data-t="${k}">${l}${when ? ` <small>${when}</small>` : ''}</button>`).join('')}</nav>
            <div id="notes-editor"></div><div id="notes-board"></div>`,
        onClose: () => (NOTES.modal = null),
    });
    $('notes-tabs').addEventListener('click', (e) => {
        const b = e.target.closest('[data-t]');
        if (!b) return;
        NOTES.tab = b.dataset.t;
        renderNotes();
    });
    ensureFuture()
        .catch(() => null)
        .then(() => NOTES.modal && renderNotes());
    renderNotes();
}

// 실시간: 다른 사람의 노트가 바뀌면 아래 모아 보기만 다시 그림 (쓰던 글은 그대로)
function notesRefresh() {
    if (!NOTES.modal || !$('notes-board')) return;
    if (!$('notes-editor').innerHTML) return renderNotes();
    renderNotesBoard();
}

function renderNotes() {
    if (!NOTES.modal) return;
    document.querySelectorAll('#notes-tabs [data-t]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === NOTES.tab)));
    const ed = $('notes-editor');
    ed.innerHTML = '';
    if (NOTES.tab === 'refs') {
        ed.innerHTML = `<p class="muted">요약을 먼저 읽고, 더 알고 싶으면 원문을 열어 직접 확인하세요. 조사 노트의 출처에는 자료 이름을 적어요.</p>${referencesHtml()}`;
        $('notes-board').innerHTML = '';
        return;
    }
    if (!notesReady()) {
        ed.innerHTML = '<p class="muted">조사 노트를 쓰려면 선생님이 Supabase에서 <code>supabase/100_update_4.sql</code>을 한 번 실행해야 해요.</p>';
        $('notes-board').innerHTML = '';
        return;
    }
    if (!isTeacher()) {
        if (!APP.cls.myTeam) ed.innerHTML = '<p class="muted">조가 정해지면 쓸 수 있어요.</p>';
        else if (NOTES.tab === 'note') renderNoteEditor(ed);
        else renderChainEditor(ed);
    }
    renderNotesBoard();
}

// ---------- 1차시: 조사 노트 쓰기 ----------
function renderNoteEditor(ed) {
    const mine = myNote();
    const n = noteOf(mine);
    if (!NOTES.factor) NOTES.factor = (mine && mine.factor) || '';
    ed.innerHTML = `<section class="note-edit">
        <h3>📝 내 조사 노트 <span class="muted small">${APP.cls.myTeam}조 · ${esc(APP.profile.nickname)}</span></h3>
        <p class="muted small">화면 오른쪽 위 알림의 요인 가운데 내가 맡은 것을 고르고 조사해요. 참고 자료의 요약을 먼저 읽고, 필요하면 원문을 열어 보세요.</p>
        <div class="factor-pick" id="factor-pick">${FACTORS.map((f) => `<button type="button" data-f="${f.key}" aria-pressed="${NOTES.factor === f.key}">${f.icon} ${esc(f.label)}${alertValue(f.key) ? ` <b>${esc(alertValue(f.key))}</b>` : ''}</button>`).join('')}</div>
        <label>① 이 요인은 기온(기후)·환경을 어떻게 바꾸나요?<textarea id="note-finding" rows="3" maxlength="400" placeholder="예: 녹지가 줄면 그늘과 증발이 줄어 기온이 오른다">${esc(n.finding || '')}</textarea></label>
        <label>출처 <span class="muted small">참고 자료 이름, 교과서 쪽, 누리집</span><input id="note-source" maxlength="200" value="${esc(n.source || '')}" placeholder="예: 참고 자료 ‘도시숲이 기온을 낮춘다’"></label>
        <label>② 그래서 우리 지도의 어떤 생물이 어떻게 됐나요? <span class="muted small">증거 생물 한 종 (비교 화면에서 찾기)</span><input id="note-species" maxlength="200" value="${esc(n.species || '')}" placeholder="예: 소나무 기록이 아파트 자리에서 사라졌다"></label>
        <div class="row-end"><button type="button" class="btn" id="note-compare">⚖️ 비교 화면 열기</button><button type="button" class="btn btn-primary btn-lg" id="note-save">저장</button></div>
        <div id="note-refs"></div>
    </section>`;
    const drawRefs = () => ($('note-refs').innerHTML = NOTES.factor ? `<h4 class="refs-head">📚 이 요인의 참고 자료</h4>${referencesHtml(NOTES.factor)}` : '');
    drawRefs();
    $('factor-pick').addEventListener('click', (e) => {
        const b = e.target.closest('[data-f]');
        if (!b) return;
        NOTES.factor = b.dataset.f;
        $('factor-pick').querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        drawRefs();
    });
    $('note-compare').addEventListener('click', () => {
        if (!futureAvailable()) return toast('선생님이 미래 지도를 열면 볼 수 있어요.', 'info');
        openCompare();
    });
    $('note-save').addEventListener('click', async (e) => {
        if (!NOTES.factor) return toast('맡은 요인을 먼저 골라 주세요.', 'error');
        const note = { finding: $('note-finding').value.trim(), source: $('note-source').value.trim(), species: $('note-species').value.trim() };
        if (!note.finding) return toast('① 조사한 내용을 적어 주세요.', 'error');
        await saveMyNote(e.currentTarget, { factor: NOTES.factor, note, chain: chainOf(myNote()) }, !note.source ? '저장했어요. 출처도 적어 두면 좋아요.' : '조사 노트를 저장했어요.');
    });
}

async function saveMyNote(btn, row, msg) {
    btn.disabled = true;
    try {
        await API.saveNote(APP.cls.id, APP.user.id, row);
        [APP.notes, APP.reps] = await Promise.all([API.notes(APP.cls.id), API.reps(APP.cls.id)]);
        toast(msg, 'ok');
        renderNotesBoard();
    } catch (err) {
        toast(friendlyError(err), 'error');
    }
    btn.disabled = false;
}

// ---------- 2차시: 인과 사슬 쓰기 ----------
function renderChainEditor(ed) {
    const mine = myNote();
    const c = chainOf(mine);
    ed.innerHTML = `<section class="chain-edit">
        <div class="row between"><h3>🔗 내 인과 사슬 <span class="muted small">${APP.cls.myTeam}조 · ${esc(APP.profile.nickname)}</span></h3>
            <button type="button" class="btn" id="chain-load" ${mine && mine.note && mine.note.finding ? '' : 'disabled'}>📝 조사 노트 불러오기</button></div>
        <p class="muted small">내가 맡은 요인으로 세 칸을 채우고, 칸마다 근거(수치·출처·증거 생물)를 적어요. 칸 사이가 건너뛰지 않게 이어 보세요.</p>
        <div class="chain-row">${CHAIN_CELLS.map(
            ([k, b, label, q, ph, bph], i) => `${i ? '<span class="chain-arrow" aria-hidden="true">→</span>' : ''}<div class="chain-cell">
                <b>${label}</b><span class="muted small">${q}</span>
                <textarea data-k="${k}" rows="3" maxlength="300" placeholder="${esc(ph)}">${esc(c[k] || '')}</textarea>
                <input data-k="${b}" maxlength="200" placeholder="${esc(bph)}" value="${esc(c[b] || '')}">
            </div>`
        ).join('')}</div>
        <div class="row-end"><button type="button" class="btn btn-primary btn-lg" id="chain-save">저장</button></div>
    </section>`;
    $('chain-load').addEventListener('click', () => {
        const m = myNote();
        const n = noteOf(m);
        const f = factorOf(m.factor);
        const set = (k, v) => {
            const el = ed.querySelector(`[data-k="${k}"]`);
            if (el && !el.value.trim() && v) el.value = v;
        };
        set('cause', f ? f.label : '');
        set('causeBasis', f && alertValue(f.key) ? `${f.label} ${alertValue(f.key)} (알림)` : '');
        set('change', n.finding);
        set('changeBasis', n.source);
        set('effect', n.species);
        toast('조사 노트를 빈칸에 불러왔어요. 문장을 다듬고 빈칸을 채워 주세요.', 'info');
    });
    $('chain-save').addEventListener('click', async (e) => {
        const chain = {};
        ed.querySelectorAll('[data-k]').forEach((el) => (chain[el.dataset.k] = el.value.trim()));
        if (!chain.cause || !chain.change || !chain.effect) return toast('세 칸(요인 → 기온·환경 변화 → 생물 영향)을 모두 채워 주세요.', 'error');
        const m = myNote();
        const missing = CHAIN_CELLS.filter(([, b]) => !chain[b]).length;
        await saveMyNote(e.currentTarget, { factor: (m && m.factor) || '', note: noteOf(m), chain }, missing ? `저장했어요. 근거가 빈 칸이 ${missing}개 있어요.` : '인과 사슬을 저장했어요.');
    });
}

// ---------- 모아 보기 ----------
function renderNotesBoard() {
    const el = $('notes-board');
    if (!el || !NOTES.modal || NOTES.tab === 'refs' || !notesReady()) return;
    if (isTeacher()) el.innerHTML = NOTES.tab === 'note' ? noteBoardByFactor() : chainBoardByTeam();
    else el.innerHTML = APP.cls.myTeam ? (NOTES.tab === 'note' ? myTeamNotesHtml() : myTeamChainsHtml()) : '';
    el.querySelectorAll('[data-rep]').forEach((b) =>
        b.addEventListener('click', async () => {
            const team = Number(b.dataset.team);
            const uid = b.dataset.rep === repOf(team) ? null : b.dataset.rep;
            try {
                await API.setRep(APP.cls.id, team, uid);
                APP.reps = await API.reps(APP.cls.id);
                toast(uid ? `${team}조 대표 사슬을 골랐어요. 포스터 설명에 이 사슬을 써요.` : '대표 선택을 풀었어요.', 'ok');
                renderNotesBoard();
            } catch (err) {
                toast(friendlyError(err), 'error');
            }
        })
    );
    const ro = $('rep-only');
    if (ro)
        ro.addEventListener('change', () => {
            NOTES.repOnly = ro.checked;
            renderNotesBoard();
        });
}

function noteCard(n, { showTeam = false } = {}) {
    const x = noteOf(n);
    return `<article class="note-card">
        <header><b>${esc(n.nickname || '이름 없음')}</b>${showTeam && n.team ? ` <span class="muted small">${n.team}조</span>` : ''}${showTeam ? '' : ` ${factorChip(n.factor)}`}</header>
        ${x.finding ? `<p>${esc(x.finding)}</p>` : '<p class="muted small">아직 쓰지 않았어요</p>'}
        <p class="note-meta">${x.source ? `📎 ${esc(x.source)}` : '<span class="warn">📎 출처 없음</span>'}</p>
        ${x.species ? `<p class="note-meta">🌿 ${esc(x.species)}</p>` : ''}
    </article>`;
}

// 학생: 우리 조 조사 노트
function myTeamNotesHtml() {
    const list = teamNotes(APP.cls.myTeam).filter((n) => n.user_id !== APP.user.id);
    return `<section class="notes-sec"><h3>👥 우리 조 조사 노트 <span class="muted small">${list.length}명</span></h3>
        ${list.length ? `<div class="note-grid">${list.map((n) => noteCard(n)).join('')}</div>` : '<p class="muted small">조원이 쓴 노트가 여기에 모여요.</p>'}</section>`;
}

// 교사: 요인별로 모아 보기 (1차시 정리: 지역 / 지구 두 갈래)
function noteBoardByFactor() {
    const notes = (APP.notes || []).filter((n) => n.factor || noteOf(n).finding);
    const cols = FACTORS.map((f) => {
        const list = notes.filter((n) => n.factor === f.key);
        return `<section class="factor-col f-${f.key}"><h4>${f.icon} ${esc(f.label)}${alertValue(f.key) ? ` <b>${esc(alertValue(f.key))}</b>` : ''} <span class="muted small">${list.length}명${f.scope ? ` · ${f.scope}` : ''}</span></h4>
            ${list.length ? list.map((n) => noteCard(n, { showTeam: true })).join('') : '<p class="muted small">아직 없어요</p>'}</section>`;
    }).join('');
    const noSource = notes.filter((n) => noteOf(n).finding && !noteOf(n).source).length;
    return `<div class="row between board-head"><h3>📝 요인별 조사 노트 <span class="muted small">${notes.length}명 씀${noSource ? ` · 출처 없음 ${noSource}명` : ''}</span></h3>
        <span class="muted small">지역(녹지·아스팔트·열섬) ↔ 지구(온실가스) 두 갈래로 정리해요</span></div><div class="factor-board">${cols}</div>`;
}

function chainHtml(n, { big = false, stack = false } = {}) {
    const c = chainOf(n);
    return `<div class="chain-view${big ? ' big' : ''}${stack ? ' stack' : ''}">${CHAIN_CELLS.map(
        ([k, b, label], i) => `${i ? `<span class="chain-arrow" aria-hidden="true">${stack ? '↓' : '→'}</span>` : ''}<div class="chain-v-cell${String(c[k] || '').trim() ? '' : ' empty'}">
            <span class="cv-label">${label}</span><span class="cv-text">${c[k] ? esc(c[k]) : '—'}</span>${c[b] ? `<span class="cv-basis">📎 ${esc(c[b])}</span>` : `<span class="cv-basis warn">근거 없음</span>`}</div>`
    ).join('')}</div>`;
}

function chainCard(n, team, canPick) {
    const rep = repOf(team) === n.user_id;
    const filled = chainFilled(chainOf(n));
    return `<article class="chain-card${rep ? ' rep' : ''}">
        <header><b>${esc(n.nickname || '이름 없음')}</b> ${factorChip(n.factor)} <span class="muted small">${filled}/6칸</span>${rep ? ' <span class="tag rep-tag">⭐ 조 대표</span>' : ''}
            ${canPick && filled ? `<button type="button" class="btn btn-small${rep ? '' : ' btn-primary'}" data-rep="${esc(n.user_id)}" data-team="${team}">${rep ? '대표 풀기' : '⭐ 조 대표로'}</button>` : ''}</header>
        ${chainHtml(n)}
    </article>`;
}

// 학생: 우리 조 인과 사슬 + 대표 고르기
function myTeamChainsHtml() {
    const team = APP.cls.myTeam;
    const list = teamNotes(team).filter((n) => chainFilled(chainOf(n)));
    return `<section class="notes-sec"><h3>👥 우리 조 인과 사슬 <span class="muted small">서로 읽고 이어 본 뒤, 가장 중요한 사슬 하나를 조 대표로 골라요 (포스터 설명에 씀)</span></h3>
        ${list.length ? list.map((n) => chainCard(n, team, true)).join('') : '<p class="muted small">저장한 사슬이 여기에 모여요.</p>'}</section>`;
}

// 교사: 조별 인과 사슬 (실시간 작성 현황 / 조 대표 사슬 세 갈래 정리)
function chainBoardByTeam() {
    const teams = Array.from({ length: APP.cls.team_count }, (_, i) => i + 1);
    const head = `<div class="row between board-head"><h3>🔗 조별 인과 사슬</h3>
        <label class="switch"><input type="checkbox" id="rep-only" ${NOTES.repOnly ? 'checked' : ''}> 조 대표 사슬을 세 갈래로 정리</label></div>`;
    if (NOTES.repOnly) {
        // 2차시 예측 결과 확인: 조 대표 사슬을 '서식지 상실', '기온 상승(지역)', '기온 상승(지구)' 세 갈래로 묶어 정리
        const reps = teams.map((t) => {
            const uid = repOf(t);
            return { t, n: uid ? (APP.notes || []).find((x) => x.user_id === uid) : null };
        });
        const lane = (keys) => reps.filter((r) => r.n && keys.includes(r.n.factor));
        const card = (r) => `<article class="lane-card"><h5>${r.t}조 <span class="muted small">${esc(r.n.nickname)}</span> ${factorChip(r.n.factor)}</h5>${chainHtml(r.n, { stack: true })}</article>`;
        const lanes = CHAIN_LANES.map(
            (l) => `<section class="lane lane-${l.key}"><h4>${l.icon} ${l.label}</h4><p class="muted small">${l.desc}</p>${lane(l.factors).map(card).join('') || '<p class="muted small">아직 없어요</p>'}</section>`
        ).join('');
        const other = reps.filter((r) => r.n && !CHAIN_LANES.some((l) => l.factors.includes(r.n.factor)));
        const none = reps.filter((r) => !r.n).map((r) => `${r.t}조`);
        return `${head}<div class="lanes">${lanes}</div>
            ${other.length ? `<section class="lane lane-other"><h4>🔎 그 밖의 사슬</h4>${other.map(card).join('')}</section>` : ''}
            ${none.length ? `<p class="muted small">아직 대표 사슬을 고르지 않은 조: ${none.join(', ')}</p>` : ''}`;
    }
    return `${head}${teams
        .map((t) => {
            const list = teamNotes(t);
            const done = list.filter((n) => chainFilled(chainOf(n)) >= 3).length;
            return `<section class="team-chains"><h4>${t}조 <span class="muted small">사슬 ${done}/${list.length}명${repOf(t) ? ' · ⭐ 대표 고름' : ''}</span></h4>
                ${list.length ? list.map((n) => chainCard(n, t, true)).join('') : '<p class="muted small">아직 없어요</p>'}</section>`;
        })
        .join('')}`;
}

// ---------- 참고 자료 (요약 + 원문 링크) ----------
function referencesHtml(factor = null) {
    const list = factor ? REFERENCES.filter((r) => r.factors.includes(factor)) : REFERENCES;
    if (!list.length) return '<p class="muted small">이 요인의 참고 자료가 따로 없어요. 비교 화면과 교과서를 찾아보세요.</p>';
    return `<div class="ref-list">${list
        .map(
            (r) => `<article class="ref-card">
            <h4>${esc(r.title)}</h4>
            <div class="ref-factors">${r.factors.map((k) => factorChip(k)).join('')}</div>
            <ul>${r.summary.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
            <p class="ref-from"><a href="${esc(r.url)}" target="_blank" rel="noopener">원문 보기 ↗</a> <span class="muted small">${esc(r.from)}</span></p>
        </article>`
        )
        .join('')}</div>`;
}
