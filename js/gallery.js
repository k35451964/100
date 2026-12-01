'use strict';
// 발표: 조별 포스터 갤러리, 포스터 올리기(프롬프트 함께), 크게 보기(발표), 포스터 피드백(생태지도 닉네임, 자유 형식)
// 갤러리 워크: 각 조는 태블릿 하나에 우리 조 포스터를 띄워 두고, 다른 조를 돌며 자기 태블릿으로 피드백을 남김
// 정리: 교사가 [조별 피드백 모아 보기]를 전자칠판에 띄우고, 조마다 받은 피드백으로 개선 방향을 말함

// 피드백 관점 = 평가 기준표 '시각화와 소통' 상(3)을 세 가지로 나눈 것 (제작 · 피드백 · 평가가 같은 기준)
const FEEDBACK_VIEWS = [
    { key: 'data', label: '심각성의 근거', q: '우리 지도의 데이터(수치)로 심각성을 보여 주나요?' },
    { key: 'solve', label: '해결 방안', q: '그 원인(서식지 상실·기온 상승)에 맞고, 우리가 실천할 수 있나요?' },
    { key: 'chain', label: '인과 사슬', q: "설명에 '요인 → 기온·환경 변화 → 생물 영향'이 비약 없이 담겼나요?" },
];
// 저장 형식: '[관점 이름] 피드백' (따로 칸을 두지 않고 본문 앞에 붙임)
function fbParse(body) {
    const m = String(body || '').match(/^\[([^\]]+)\]\s*([\s\S]*)$/);
    const v = m && FEEDBACK_VIEWS.find((x) => x.label === m[1]);
    return v ? { view: v, text: m[2] } : { view: null, text: String(body || '') };
}
const fbViewChip = (v) => (v ? `<span class="fb-view fv-${v.key}">${esc(v.label)}</span>` : '');
function fbViewsHtml({ compact = false } = {}) {
    return `<ol class="fb-views${compact ? ' compact' : ''}">${FEEDBACK_VIEWS.map((v) => `<li>${fbViewChip(v)} ${esc(v.q)}</li>`).join('')}</ol>`;
}
const GAL = { modal: null, open: new Set(), board: null, view: new Map() }; // view: 포스터마다 고른 관점
const feedbackReady = () => Array.isArray(APP.feedback);
const feedbackOf = (posterId) => (APP.feedback || []).filter((f) => f.poster_id === posterId);

async function openGallery() {
    GAL.modal = openModal({ title: '🖼️ 포스터 갤러리', size: 'full', className: 'gallery-modal', body: '<div id="gallery-body" class="gallery-body"><p class="muted">불러오는 중…</p></div>', onClose: () => (GAL.modal = null) });
    await galleryRefresh();
}

// 쓰던 피드백은 다시 그려도 그대로 (다른 사람이 피드백을 남기면 실시간으로 다시 그림)
function keepFeedbackDrafts(root) {
    const drafts = new Map();
    let focus = null;
    root.querySelectorAll('[data-fb-input]').forEach((inp) => {
        if (inp.value) drafts.set(inp.dataset.fbInput, inp.value);
        if (document.activeElement === inp) focus = { id: inp.dataset.fbInput, pos: inp.selectionStart };
    });
    return () => {
        drafts.forEach((v, id) => {
            const inp = root.querySelector(`[data-fb-input="${id}"]`);
            if (inp) inp.value = v;
        });
        if (focus) {
            const inp = root.querySelector(`[data-fb-input="${focus.id}"]`);
            if (inp) {
                inp.focus();
                try {
                    inp.setSelectionRange(focus.pos, focus.pos);
                } catch (_) {
                    /* 무시 */
                }
            }
        }
    };
}

async function galleryRefresh() {
    const body = $('gallery-body');
    if (!GAL.modal || !body) return;
    const c = APP.cls;
    const posters = APP.posters;
    const teams = Array.from({ length: c.team_count }, (_, i) => i + 1);
    const byTeam = new Map(posters.map((p) => [p.team, p]));
    const ready = feedbackReady();
    let head = '';
    if (isTeacher()) {
        head = `<div class="gal-bar">
            <span class="muted">${ready ? `💬 피드백 ${APP.feedback.length}개 · 피드백에는 생태지도 닉네임이 함께 보여요` : '피드백을 쓰려면 <code>supabase/100_update_4.sql</code>을 실행해 주세요'}</span>
            ${ready ? '<button class="btn btn-primary" id="fb-board-btn">📋 조별 피드백 모아 보기</button>' : ''}
        </div>`;
    } else {
        const others = posters.filter((p) => p.team !== c.myTeam);
        const done = others.filter((p) => feedbackOf(p.id).some((f) => f.author_id === APP.user.id)).length;
        const mineP = c.myTeam ? byTeam.get(c.myTeam) : null;
        const progress = !ready
            ? '<span class="muted">피드백 기능 준비 중</span>'
            : others.length
              ? `<span class="rate-progress${done === others.length ? ' done' : ''}">${done === others.length ? '✅ 모든 조에 피드백을 남겼어요' : `💬 피드백 ${done}/${others.length}조`}</span>`
              : '<span class="muted">다른 조 포스터가 올라오면 피드백을 남겨요</span>';
        head = `<div class="gal-bar"><span>${c.myTeam ? `우리 조: <b>${c.myTeam}조</b>` : '조 배정 전이에요'}</span>
            ${progress}
            ${mineP && mineP.image_url ? '<button class="btn btn-small btn-violet" id="show-mine">📺 우리 조 포스터 띄우기</button>' : ''}</div>`;
    }
    const tip = `<div class="fb-tip"><b>💡 피드백 관점 (= 평가 기준)</b> 관점 하나를 고르고, 근거를 묻거나 대안을 제안하는 말로 남겨요.${fbViewsHtml({ compact: true })}</div>`;
    const cards = teams
        .map((team) => {
            const p = byTeam.get(team);
            const mineTeam = !isTeacher() && c.myTeam === team;
            const canEdit = isTeacher() || mineTeam;
            let actions = '';
            if (canEdit) actions += `<button class="btn btn-small" data-edit="${team}">✏️ ${p ? '포스터 바꾸기' : '포스터 올리기'}</button>`;
            if (p && isTeacher()) actions += `<button class="btn btn-small btn-danger" data-del="${p.id}" title="포스터 지우기">🗑</button>`;
            return `<article class="poster-card${mineTeam ? ' mine' : ''}">
                <button class="poster-img" ${p && p.image_url ? `data-show="${team}"` : 'disabled'}>
                    ${p && p.image_url ? `<img src="${esc(p.image_url)}" alt="${team}조 포스터" loading="lazy">` : '<span class="muted">아직 포스터가 없어요</span>'}
                </button>
                <div class="poster-info">
                    <h4>${team}조${p && p.title ? ` · ${esc(p.title)}` : ''}${mineTeam ? ' <span class="tag">우리 조</span>' : ''}</h4>
                    ${p && p.headline ? `<p class="poster-headline">${esc(p.headline)}</p>` : ''}
                    ${p && p.description ? `<p class="poster-desc">${esc(p.description)}</p>` : ''}
                    ${p && p.prompt ? `<details class="poster-prompt"><summary>🪄 사용한 프롬프트</summary><p>${esc(p.prompt)}</p></details>` : ''}
                    <div class="poster-actions">${actions}</div>
                    ${p && ready ? feedbackBoxHtml(p, mineTeam) : ''}
                </div>
            </article>`;
        })
        .join('');
    const restore = keepFeedbackDrafts(body);
    body.innerHTML = `${head}${ready ? tip : ''}<div class="poster-grid">${cards}</div>`;
    restore();
    bindFeedback(body, galleryRefresh);
    body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openPosterEditor(Number(b.dataset.edit))));
    body.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => openPresentation(Number(b.dataset.show))));
    body.querySelectorAll('[data-del]').forEach((b) =>
        b.addEventListener('click', async () => {
            const p = APP.posters.find((x) => x.id === Number(b.dataset.del));
            if (!p || !(await confirmBox(`${p.team}조 포스터를 지울까요? 받은 피드백도 함께 지워져요.`, '지우기'))) return;
            try {
                await API.deletePoster(p);
                APP.posters = await API.posters(APP.cls.id);
                APP.feedback = await API.feedback(APP.cls.id);
                galleryRefresh();
            } catch (err) {
                toast(friendlyError(err), 'error');
            }
        })
    );
    const sm = $('show-mine');
    if (sm) sm.addEventListener('click', () => openPresentation(c.myTeam, { single: true }));
    const fb = $('fb-board-btn');
    if (fb) fb.addEventListener('click', openFeedbackBoard);
}

// 포스터 한 장의 피드백 (최근 3개, [모두 보기]) + 남기기 칸
function feedbackBoxHtml(p, mineTeam, { all = false } = {}) {
    const list = feedbackOf(p.id);
    const open = all || GAL.open.has(p.id);
    const shown = open ? list : list.slice(-3);
    const canWrite = isTeacher() || (!mineTeam && APP.cls.myTeam);
    const item = (f) => `<li><b>${esc(f.nickname || '이름 없음')}</b>${f.team ? `<span class="muted small"> ${f.team}조</span>` : ''} ${fbViewChip(fbParse(f.body).view)}<span class="fb-body">${esc(fbParse(f.body).text)}</span>${
        f.author_id === APP.user.id || isTeacher() ? `<button type="button" class="fb-del" data-fb-del="${f.id}" title="지우기">✕</button>` : ''
    }</li>`;
    return `<div class="fb-box">
        <p class="fb-head">💬 ${mineTeam ? '우리 조가 받은 피드백' : '피드백'} <b>${list.length}</b>${!all && list.length > 3 ? ` <button type="button" class="year-link" data-fb-more="${p.id}">${open ? '접기' : `모두 보기`}</button>` : ''}</p>
        ${shown.length ? `<ul class="fb-list">${shown.map(item).join('')}</ul>` : `<p class="muted small">${mineTeam ? '아직 받은 피드백이 없어요' : '첫 피드백을 남겨 보세요'}</p>`}
        ${
            canWrite
                ? `<form class="fb-form" data-fb-form="${p.id}">
                    <div class="fb-pick" role="group" aria-label="피드백 관점">${FEEDBACK_VIEWS.map((v) => `<button type="button" class="fv-${v.key}" data-fb-view="${v.key}" aria-pressed="${GAL.view.get(p.id) === v.key}" title="${esc(v.q)}">${esc(v.label)}</button>`).join('')}</div>
                    <div class="fb-row"><input data-fb-input="${p.id}" maxlength="280" placeholder="${esc(fbPlaceholder(GAL.view.get(p.id)))}" aria-label="${p.team}조 포스터 피드백"><button class="btn btn-small btn-primary" type="submit">남기기</button></div>
                </form>`
                : ''
        }
    </div>`;
}

// 관점마다 피드백 예시 (빈칸 안내)
function fbPlaceholder(key) {
    if (key === 'data') return '예: −17%라는 수치는 어느 화면에서 찾았나요?';
    if (key === 'solve') return '예: 그 해결 방안으로 기온 상승도 막을 수 있나요?';
    if (key === 'chain') return '예: 녹지 감소에서 생물이 사라지기까지 사이에 무엇이 바뀌었나요?';
    return '먼저 위에서 피드백 관점을 골라요';
}

function bindFeedback(root, redraw) {
    root.querySelectorAll('[data-fb-view]').forEach((b) =>
        b.addEventListener('click', () => {
            const form = b.closest('[data-fb-form]');
            const id = Number(form.dataset.fbForm);
            GAL.view.set(id, b.dataset.fbView);
            form.querySelectorAll('[data-fb-view]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
            const inp = form.querySelector('input');
            inp.placeholder = fbPlaceholder(b.dataset.fbView);
            inp.focus();
        })
    );
    root.querySelectorAll('[data-fb-form]').forEach((form) =>
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const inp = form.querySelector('input');
            const text = inp.value.trim();
            if (!text) return;
            const id = Number(form.dataset.fbForm);
            const v = FEEDBACK_VIEWS.find((x) => x.key === GAL.view.get(id));
            if (!v) return toast('어느 관점의 피드백인지 먼저 골라 주세요. (심각성의 근거 · 해결 방안 · 인과 사슬)', 'error');
            const btn = form.querySelector('[type=submit]');
            btn.disabled = true;
            try {
                await API.addFeedback(APP.cls.id, id, `[${v.label}] ${text}`);
                GAL.view.delete(id);
                inp.value = '';
                APP.feedback = await API.feedback(APP.cls.id);
                toast('피드백을 남겼어요.', 'ok');
                redraw();
                if (typeof feedbackBoardRefresh === 'function') feedbackBoardRefresh();
            } catch (err) {
                toast(friendlyError(err), 'error');
            }
            btn.disabled = false;
        })
    );
    root.querySelectorAll('[data-fb-del]').forEach((b) =>
        b.addEventListener('click', async () => {
            if (!(await confirmBox('이 피드백을 지울까요?', '지우기'))) return;
            try {
                await API.deleteFeedback(Number(b.dataset.fbDel));
                APP.feedback = await API.feedback(APP.cls.id);
                redraw();
                if (typeof galleryRefresh === 'function' && redraw !== galleryRefresh) galleryRefresh();
            } catch (err) {
                toast(friendlyError(err), 'error');
            }
        })
    );
    root.querySelectorAll('[data-fb-more]').forEach((b) =>
        b.addEventListener('click', () => {
            const id = Number(b.dataset.fbMore);
            GAL.open.has(id) ? GAL.open.delete(id) : GAL.open.add(id);
            redraw();
        })
    );
}

// 정리: 조별 피드백 모아 보기 (전자칠판). 조마다 받은 피드백 가운데 하나를 골라 어떻게 고칠지 말함
function openFeedbackBoard() {
    GAL.board = openModal({ title: '📋 조별 피드백 모아 보기', size: 'full', className: 'fb-board-modal', body: '<div id="fb-board"></div>', onClose: () => (GAL.board = null) });
    feedbackBoardRefresh();
}
function feedbackBoardRefresh() {
    const el = $('fb-board');
    if (!GAL.board || !el) return;
    const teams = Array.from({ length: APP.cls.team_count }, (_, i) => i + 1);
    const byTeam = new Map(APP.posters.map((p) => [p.team, p]));
    el.innerHTML = `<p class="muted">조마다 받은 피드백 가운데 하나를 골라, 포스터를 어떻게 고칠지 한 문장으로 말해 봐요. 피드백이 적은 관점은 우리 조가 다시 살펴볼 곳이에요.</p>${fbViewsHtml()}<div class="fb-board">${teams
        .map((t) => {
            const p = byTeam.get(t);
            if (!p) return `<section class="fb-team"><h3>${t}조</h3><p class="muted">포스터가 없어요</p></section>`;
            const list = feedbackOf(p.id);
            return `<section class="fb-team">
                <div class="fb-team-head">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : ''}<div><h3>${t}조${p.title ? ` · ${esc(p.title)}` : ''}</h3>${p.headline ? `<p class="poster-headline">${esc(p.headline)}</p>` : ''}<span class="muted small">피드백 ${list.length}개</span>
                    <div class="fb-counts">${FEEDBACK_VIEWS.map((v) => `${fbViewChip(v)}<b>${list.filter((f) => fbParse(f.body).view === v).length}</b>`).join(' ')}</div></div></div>
                ${list.length ? `<ul class="fb-list big">${list.map((f) => `<li><b>${esc(f.nickname || '이름 없음')}</b>${f.team ? `<span class="muted small"> ${f.team}조</span>` : ''} ${fbViewChip(fbParse(f.body).view)}<span class="fb-body">${esc(fbParse(f.body).text)}</span></li>`).join('')}</ul>` : '<p class="muted">아직 받은 피드백이 없어요</p>'}
            </section>`;
        })
        .join('')}</div>`;
}

// 포스터 올리기·바꾸기 (조마다 1장)
function openPosterEditor(team) {
    const old = APP.posters.find((p) => p.team === team) || null;
    const m = openModal({
        title: `✏️ ${team}조 포스터`,
        size: 'wide',
        body: `<form class="form poster-form" id="poster-form">
            <div class="fb-tip"><b>✅ 올리기 전에 확인해요 — 평가 기준이자 갤러리 워크의 피드백 관점</b>${fbViewsHtml({ compact: true })}</div>
            <div class="poster-preview" id="poster-preview">${old && old.image_url ? `<img src="${esc(old.image_url)}" alt="">` : '<span class="muted">생성형 AI로 만든 포스터 그림을 골라 주세요</span>'}</div>
            <label>포스터 그림 (png·jpg, 10MB까지)<input type="file" name="file" accept="image/png,image/jpeg,image/webp,image/gif" ${old ? '' : 'required'}></label>
            <label>조 이름<input name="title" maxlength="40" value="${esc(old ? old.title : '')}" placeholder="예: 지구지킴이"></label>
            <label>포스터 제목 <span class="muted small">그림 속 한글이 깨지면 제목·핵심 문구를 여기에 적어요</span><input name="headline" maxlength="60" value="${esc(old && old.headline ? old.headline : '')}" placeholder="예: 선인장도 한 수 접는 더위"></label>
            <label>포스터 설명 <span class="muted small">첫 문장에는 <b>조 대표 인과 사슬</b>을 직접 쓰고, 이어서 심각성(우리 지도의 수치)과 해결 방안을 써요</span><textarea name="description" rows="6" placeholder="예: 아파트·주차장이 녹지를 덮었다 → 학교 주변 녹지 −17% → 그 자리의 소나무 기록이 사라졌다.&#10;심각성: 생물 362종 → 224종&#10;해결 방안: 학교 화단에 자생 초본 심기">${esc(old ? old.description : '')}</textarea></label>
            <label>사용한 프롬프트 <span class="muted small">제미나이에 입력한 문장을 그대로 붙여 넣어요</span><textarea name="prompt" rows="3" maxlength="1500" placeholder="예: 아주 먼 미래 우리 학교에서 (녹지 −17%) 때문에 생긴 모습을 위에, (화단에 자생 초본 심기)를 실천하는 모습을 아래에 그린 포스터">${esc(old && old.prompt ? old.prompt : '')}</textarea></label>
            <div class="row-end"><button type="submit" class="btn btn-primary btn-lg">저장</button></div>
        </form>`,
    });
    const form = $('poster-form');
    form.file.addEventListener('change', () => {
        const f = form.file.files[0];
        if (!f) return;
        if (f.size > 10 * 1024 * 1024) {
            toast('그림이 너무 커요. 10MB 이하로 골라 주세요.', 'error');
            form.file.value = '';
            return;
        }
        $('poster-preview').innerHTML = `<img src="${URL.createObjectURL(f)}" alt="">`;
    });
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = form.querySelector('[type=submit]');
        btn.disabled = true;
        btn.textContent = '올리는 중…';
        try {
            const saved = await API.savePoster(APP.cls.id, team, {
                title: form.title.value.trim(),
                headline: form.headline.value.trim(),
                description: form.description.value.trim(),
                prompt: form.prompt.value.trim(),
                file: form.file.files[0] || null,
                old,
            });
            APP.posters = await API.posters(APP.cls.id);
            m.close();
            if (saved && saved._missing) toast(`포스터를 저장했어요. ${saved._missing.map((k) => (k === 'prompt' ? '프롬프트(100_update_4.sql)' : '제목(100_update_3.sql)')).join('·')} 칸은 선생님이 SQL을 실행하면 저장돼요.`, 'info');
            else toast('포스터를 저장했어요.', 'ok');
            galleryRefresh();
        } catch (err) {
            toast(friendlyError(err), 'error');
            btn.disabled = false;
            btn.textContent = '저장';
        }
    });
}

// 크게 보기 (전자칠판 발표 / 갤러리 워크: single = 우리 조 포스터만, 책상 위 태블릿에 띄워 둠)
function openPresentation(team, { single = false } = {}) {
    const teams = single ? [team] : APP.posters.filter((p) => p.image_url).map((p) => p.team).sort((a, b) => a - b);
    let i = Math.max(0, teams.indexOf(team));
    const wrap = document.createElement('div');
    wrap.className = `present${single ? ' single' : ''}`;
    document.body.appendChild(wrap);
    const draw = () => {
        const p = APP.posters.find((x) => x.team === teams[i]);
        wrap.innerHTML = `<button class="present-x" aria-label="닫기">✕</button>
            <button class="present-nav prev" aria-label="이전">‹</button>
            <div class="present-img"><img src="${esc(p.image_url)}" alt="${p.team}조 포스터"></div>
            <aside class="present-side"><h2>${p.team}조${p.title ? `<br><span>${esc(p.title)}</span>` : ''}</h2>${p.headline ? `<h3 class="present-headline">${esc(p.headline)}</h3>` : ''}<p>${esc(p.description || '')}</p>${p.prompt ? `<details class="poster-prompt"><summary>🪄 사용한 프롬프트</summary><p>${esc(p.prompt)}</p></details>` : ''}</aside>
            <button class="present-nav next" aria-label="다음">›</button>`;
        wrap.querySelector('.present-x').onclick = close;
        wrap.querySelector('.prev').onclick = () => move(-1);
        wrap.querySelector('.next').onclick = () => move(1);
    };
    const move = (d) => {
        i = (i + d + teams.length) % teams.length;
        draw();
    };
    const onKey = (e) => {
        if (['Escape', 'ArrowRight', 'ArrowLeft'].includes(e.key)) e.stopPropagation(); // 뒤의 갤러리 창은 그대로
        if (e.key === 'Escape') close();
        if (e.key === 'ArrowRight') move(1);
        if (e.key === 'ArrowLeft') move(-1);
    };
    function close() {
        wrap.remove();
        document.removeEventListener('keydown', onKey, true);
    }
    document.addEventListener('keydown', onKey, true);
    draw();
}
