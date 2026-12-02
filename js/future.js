'use strict';
// 지도 화면: 지금 ↔ 아주 먼 미래 생태지도, [미래 보기] 연출(교사), 오른쪽 위 알림,
// 시뮬레이터 탐색 (연도 막대 · 시설/생물을 누르면 정보 · 알림 요인을 누르면 관련 생물 강조)

const MS = {
    map: null,
    view: 'now', // 'now' | 'future'
    playing: false,
    alertsShown: false,
    drawnFuture: null,
    year: null, // 연도 막대 (null = 끝 해)
    highlight: null, // { key, label, records: Set(id), facilities: Set(key) | null, newcomers: bool }
    tlTimer: null,
};
const tlEnd = () => TIMELINE.end;
const viewYear = () => (MS.year == null ? tlEnd() : MS.year);

function futureAvailable() {
    return isTeacher() || !!APP.cls.future_open;
}

async function showMapScreen() {
    const token = (MS.token = (MS.token || 0) + 1); // 연달아 불리면 마지막 것만 지도를 만듦
    MS.map = null;
    APP.screen = 'map';
    MS.view = 'now';
    MS.alertsShown = false;
    MS.year = null;
    MS.highlight = null;
    clearInterval(MS.tlTimer);
    const teacher = isTeacher();
    $('app').innerHTML = `
        <div class="screen map-screen">
            <div id="main-map" class="main-map"></div>
            <div class="heat-tint" id="heat-tint"></div>
            <div class="hud-stack">
            <div class="hud-top">
                <div class="hud-tl">${headerHtml()}</div>
                <button class="bell" id="bell" title="알림" hidden>!<span id="bell-count"></span></button>
            </div>
            <div class="hud-row2">
                <div id="view-toggle"></div>
                <button class="btn btn-float btn-small-m" id="btn-keywords">💭 <span class="lbl">키워드</span></button>
                <button class="btn btn-float btn-small-m" id="btn-predict">🔮 <span class="lbl">예측</span></button>
                <button class="btn btn-float btn-small-m" id="btn-notes">📝 <span class="lbl">조사·사슬</span></button>
            </div>
            <div class="alerts collapsed" id="alerts"></div>
            </div>
            <div class="hud-bottom">
                <div class="explore" id="explore" hidden></div>
                <div class="timeline" id="timeline" hidden>
                    <button type="button" class="tl-play" id="tl-play" title="연도 넘기며 보기">▶</button>
                    <b class="tl-year" id="tl-year"></b>
                    <span class="tl-track"><input type="range" id="tl-range" min="${TIMELINE.start}" max="${TIMELINE.end}" step="1" aria-label="연도"><span class="tl-ends"><span>${TIMELINE.start}</span><span>${TIMELINE.end}</span></span></span>
                    <span class="tl-temp" id="tl-temp"></span>
                </div>
                <div class="map-legend" id="map-legend"></div>
                <div class="hud-bar">
                    <button class="btn btn-float btn-big" id="btn-compare">⚖️ <span class="lbl-l">시뮬레이션 전과 비교</span><span class="lbl-s">비교</span></button>
                    ${teacher ? '<button class="btn btn-float btn-big btn-hot" id="btn-play">▶ <span class="lbl-l">미래 보기</span><span class="lbl-s">미래</span></button>' : ''}
                    <button class="btn btn-float btn-big btn-violet" id="btn-gallery">🖼️ 발표</button>
                </div>
            </div>
            <div class="map-status" id="map-status">생태지도 기록을 불러오는 중… 🌿</div>
            <div class="caption" id="caption" hidden></div>
            <div class="subtitle" id="subtitle" aria-live="polite" hidden></div>
            <div class="temp-counter" id="temp-counter" hidden></div>
        </div>`;
    bindHeader();
    $('btn-keywords').addEventListener('click', openKeywordOverlay);
    $('btn-predict').addEventListener('click', openPredict);
    $('btn-notes').addEventListener('click', () => openNotes());
    updatePredictButton();
    bindTimeline();
    $('btn-compare').addEventListener('click', () => {
        if (!futureAvailable()) return toast('선생님이 미래 지도를 열면 볼 수 있어요.', 'info');
        openCompare();
    });
    $('btn-gallery').addEventListener('click', openGallery);
    $('bell').addEventListener('click', toggleAlerts);
    if (teacher) $('btn-play').addEventListener('click', playFuture);

    let d;
    try {
        d = await loadClassData();
    } catch (err) {
        $('map-status').textContent = `기록을 불러오지 못했어요: ${friendlyError(err)}`;
        return;
    }
    if (APP.screen !== 'map' || token !== MS.token) return;
    const map = await createMap($('main-map'), { center: d.center, radius: APP.cls.radius_m, onPick: showPick, onFacility: showFacility });
    if (APP.screen !== 'map' || token !== MS.token) return;
    MS.map = map;
    MS.drawnFuture = null;
    window.onresize = debounce(() => MS.map && MS.map.relayout(), 200);
    $('map-status').textContent = d.records.length ? '' : '이 학반의 생태지도 기록이 아직 없어요. (교사: ⚙️ 관리 → 지도·기록에서 출처 확인)';
    $('map-status').hidden = !!d.records.length;
    await ensureFuture();
    renderViewToggle();
    drawMap(); // 알림은 아주 먼 미래 지도를 볼 때 뜸
}

function renderViewToggle() {
    const el = $('view-toggle');
    if (!el) return;
    if (!futureAvailable()) {
        el.innerHTML = '<div class="pill muted">지금의 우리 학교 생태지도</div>';
        return;
    }
    el.innerHTML = `<div class="seg">
        <button data-v="now" aria-pressed="${MS.view === 'now'}">지금</button>
        <button data-v="future" aria-pressed="${MS.view === 'future'}"><span class="lbl-l">${esc(SCENARIO.short)}</span><span class="lbl-s">${esc(SCENARIO.tiny)}</span></button>
    </div>`;
    el.querySelectorAll('[data-v]').forEach((b) =>
        b.addEventListener('click', () => {
            if (MS.playing) return;
            MS.view = b.dataset.v;
            if (MS.view === 'now') {
                MS.highlight = null;
                hideExplore();
            }
            renderViewToggle();
            drawMap();
            if (MS.view === 'future') showAlerts();
        })
    );
}

// 지금 보여 줄 모습 → 지도
function mapView(stage = null) {
    const f = APP.future;
    const d = APP.data;
    if (!f || !d) return { records: [] };
    const future = MS.view === 'future';
    const fateById = new Map(f.fates.map((x) => [x.rec.id, x]));
    const records = d.records
        .filter((r) => fin(r.lat))
        .map((r) => {
            let state = 'now';
            const x = fateById.get(r.id);
            if (future || stage) {
                const gone = x && (x.fate === 'habitat' || x.fate === 'heat');
                if (stage) state = stage.gone.has(r.id) ? 'gone' : stage.partial.has(r.id) ? 'partial' : 'ok';
                else state = gone ? 'gone' : x && x.partial ? 'partial' : 'ok';
            }
            const hl = hlOf(MS.highlight && MS.highlight.records, r.id);
            return { id: r.id, lat: r.lat, lon: r.lon, type: r.type, name: r.name, state, shape: r.shape, coords: r.coords, cover: x ? x.cover : 0, hl };
        });
    const facilities = f.facilities.map((x) => ({
        key: x.key,
        lat: x.lat,
        lon: x.lon,
        radius: x.radius,
        emoji: KEYWORD_CATEGORIES[x.category].emoji,
        text: x.text,
        count: x.count,
        green: x.category === 'green',
        visible: stage ? stage.facilities.has(x.key) : future,
        hl: hlOf(MS.highlight && MS.highlight.facilities, x.key),
        click: !MS.playing,
    }));
    const newcomers = f.newcomers.map((n) => ({
        ...n,
        visible: stage ? (stage.newcomerIds ? stage.newcomerIds.has(n.id) : stage.newcomers) : future,
        hl: MS.highlight ? (MS.highlight.newcomers ? 'on' : 'dim') : '',
    }));
    return { records, facilities, newcomers, area: { ...f.center, radius: f.radiusM } };
}

// 강조: 강조 중이면 목록에 있으면 'on', 없으면 'dim'
function hlOf(set, id) {
    if (!MS.highlight || !set) return MS.highlight ? 'dim' : '';
    return set.has(id) ? 'on' : 'dim';
}

// 그해의 미래 생태지도 (연도 막대): 그때까지 들어선 시설, 사라진 기록, 일부만 남은 기록, 나타난 생물
function stageAtYear(year) {
    const f = APP.future;
    const stage = { facilities: new Set(), gone: new Set(), partial: new Set(), newcomerIds: new Set(), year };
    if (!f) return stage;
    f.facilities.forEach((x) => x.buildYear <= year && stage.facilities.add(x.key));
    f.fates.forEach((x) => {
        if (x.lossYear && x.lossYear <= year) stage.gone.add(x.rec.id);
        else if (x.cover > 0 && x.facYear && x.facYear <= year) stage.partial.add(x.rec.id);
    });
    f.newcomers.forEach((n) => n.arriveYear <= year && stage.newcomerIds.add(n.id));
    return stage;
}

function drawMap(stage = null) {
    if (!MS.map) return;
    if (!stage && MS.view === 'future' && APP.future) stage = stageAtYear(viewYear()); // 연도 막대
    if (MS.drawnFuture !== APP.future) {
        MS.map.clear(); // 키워드·배치가 바뀌면 지도를 새로 그림
        MS.drawnFuture = APP.future;
    }
    MS.map.render(mapView(stage));
    const future = MS.view === 'future' || !!stage;
    const anyPartial = stage ? stage.partial.size > 0 : APP.future && APP.future.counts.partial > 0;
    $('map-legend').innerHTML = future
        ? `<span><i class="lg lg-ok"></i>남은 생물</span>${anyPartial ? '<span><i class="lg lg-part"></i>일부만 남은 생물</span>' : ''}<span><i class="lg lg-gone">✕</i>사라진 생물</span><span><i class="lg lg-new">★</i>새로 온 생물</span><span><i class="lg lg-fac"></i>새로 생긴 시설</span>`
        : Object.keys(TYPE_COLOR).map((t) => `<span><i class="lg" style="background:${TYPE_COLOR[t]}"></i>${typeEmoji(t)} ${t}</span>`).join('');
    if (!MS.playing) {
        const w = future && APP.future ? warmingAt(viewYear(), APP.future.env.heatIsland) : 0;
        $('heat-tint').style.opacity = String(future ? (0.3 * w) / Math.max(1, APP.future.env.dT) : 0);
    }
    renderTimeline();
}

function showPick(r) {
    const rec = APP.data && APP.data.records.find((x) => x.id === r.id);
    // 미래 지도를 볼 때: 사라진 까닭과 시점 (시뮬레이터 탐색)
    if (MS.view === 'future' && APP.future && !MS.playing) return showExplore(r.state === 'new' ? newcomerInfoHtml(r.id) : recordInfoHtml(r.id));
    const ind = isClimateIndicator(r.name, (rec && rec.sci) || r.sci) ? ' · 🌡️ 기후변화 생물지표종' : '';
    toast(`${typeEmoji(r.type)} ${r.name}${ind}${rec ? ` · ${rec.iso.replace(/-/g, '.')} 기록` : ''}`);
}

// ===== 시뮬레이터 탐색: 정보 창 =====
function showExplore(html) {
    const el = $('explore');
    if (!el || !html) return;
    el.innerHTML = `<button type="button" class="explore-x" aria-label="닫기">✕</button>${html}`;
    el.hidden = false;
    el.querySelector('.explore-x').addEventListener('click', () => {
        hideExplore();
        if (MS.highlight) clearHighlight();
    });
    el.querySelectorAll('[data-year]').forEach((b) => b.addEventListener('click', () => setYear(Number(b.dataset.year))));
    el.querySelectorAll('[data-hl-off]').forEach((b) => b.addEventListener('click', clearHighlight));
}
function hideExplore() {
    const el = $('explore');
    if (el) el.hidden = true;
}
const yearBtn = (y, label = `${y}년`) => `<button type="button" class="year-link" data-year="${y}" title="연도 막대를 ${y}년으로">${label}</button>`;
const facName = (fac) => `${KEYWORD_CATEGORIES[fac.category].emoji} <b>${esc(fac.text)}</b>`;

// 기록 하나: 사라진 까닭(서식지 상실·기온 상승)과 시점
function recordInfoHtml(id) {
    const f = APP.future;
    const x = f.fates.find((y) => y.rec.id === id);
    if (!x) return '';
    const r = x.rec;
    const s = f.species.find((y) => y.name === r.name);
    const fac = x.facKey ? f.facilities.find((y) => y.key === x.facKey) : null;
    const nicheLine =
        x.niche && fin(x.T)
            ? `<li>이 생물이 같은 계절에 관찰된 날의 기온 <b>${fmt1(x.niche.lo)}~${fmt1(x.niche.hi)}℃</b>${x.fromGroup ? ' (같은 종류 평균)' : ''} · 이 자리의 그 계절 기온 지금 ${fmt1(x.T)}℃ → ${TIMELINE.end}년 ${fmt1(x.T + f.env.dT)}℃</li>`
            : '';
    let why = '';
    if (x.fate === 'habitat') why = `<p class="ex-why gone">🏗️ ${fac ? `${facName(fac)}${josa(fac.text, '이', '가')}` : '시설이'} 들어서며 사라짐 <span class="tag">서식지 상실</span></p><ul><li>${yearBtn(x.lossYear, `${x.lossYear}년 무렵`)} 시설이 이 자리를 덮음</li></ul>`;
    else if (x.fate === 'heat')
        why = `<p class="ex-why gone">🥵 기온이 오르며 사라짐 <span class="tag heat">기온 상승</span></p><ul><li>${yearBtn(x.lossYear, `${x.lossYear}년 무렵`)}, 지금보다 <b>+${fmt1(x.lossAt)}℃</b> 올랐을 때</li>${nicheLine}${fac ? `<li>그 전에 ${facName(fac)}${josa(fac.text, '이', '가')} 서식지의 ${Math.round(x.cover * 100)}%를 덮음 (${x.facYear}년)</li>` : ''}</ul>`;
    else if (x.fate === 'up') why = `<p class="ex-why up">📈 기온이 오를수록 늘어남</p><ul><li>따뜻한 곳에 사는 남방계 기후변화 생물지표종</li>${fac ? `<li>${facName(fac)}${josa(fac.text, '이', '가')} 서식지 일부를 덮음 (${x.facYear}년)</li>` : ''}</ul>`;
    else {
        const lines = [];
        if (x.fate === 'weak') lines.push('<p class="ex-why down">📉 기온이 올라 살기 어려워져 줄어듦 <span class="tag heat">기온 상승</span></p>');
        else if (x.partial) lines.push(`<p class="ex-why down">◐ 서식지 일부만 남음 <span class="tag">서식지 상실</span></p>`);
        else if (x.fate === 'unknown') lines.push('<p class="ex-why">❔ 기온 자료가 부족해 판단하지 않았어요 (남음으로 봄)</p>');
        else lines.push('<p class="ex-why ok">🌱 남음: 미래 기온도 견딘 범위 가까이에 있음</p>');
        lines.push(`<ul>${fac ? `<li>${yearBtn(x.facYear, `${x.facYear}년`)} ${facName(fac)}${josa(fac.text, '이', '가')} 서식지의 ${Math.round(x.cover * 100)}%를 덮음</li>` : ''}${nicheLine}</ul>`);
        why = lines.join('');
    }
    const ind = isClimateIndicator(r.name, r.sci) ? ' <span class="ind-badge">🌡️ 기후변화 생물지표종</span>' : '';
    const sp = s ? `<p class="muted small">${esc(r.name)} 기록 ${s.now}건 → ${s.future}건 · 종으로 보면 <b>${STATUS_LABEL[s.status] || s.status}</b></p>` : '';
    return `<h4>${typeEmoji(r.type)} ${esc(r.name)}${ind}</h4><p class="muted small">${esc(r.type)} · ${r.iso.replace(/-/g, '.')} 기록</p>${why}${sp}`;
}

function newcomerInfoHtml(id) {
    const n = APP.future.newcomers.find((y) => y.id === id);
    if (!n) return '';
    const where = n.fromList ? '지금은 주로 남부 지방에 사는 생물 (남방계 기후변화 생물지표종)' : `다른 지역에서 ${n.month}월 무렵 ${fmt1(n.lo)}~${fmt1(n.hi)}℃일 때 관찰된 생물 (기록 ${n.refs}건)`;
    return `<h4>★ ${esc(n.name)}</h4><p class="muted small">${esc(n.type)}${n.sci ? ` · <i>${esc(n.sci)}</i>` : ''}</p>
        <p class="ex-why up">★ 새로 온 생물 <span class="tag heat">기온 상승</span></p>
        <ul><li>${yearBtn(n.arriveYear, `${n.arriveYear}년 무렵`)}, 지금보다 <b>+${fmt1(n.arriveAt)}℃</b> 올랐을 때 나타남</li><li>${where}</li></ul>`;
}

// 시설: 그 자리에서 사라지거나 일부만 남은 생물
function showFacility(key) {
    const f = APP.future;
    if (!f || MS.playing || MS.view !== 'future') return;
    const fac = f.facilities.find((x) => x.key === key);
    if (!fac) return;
    const cat = KEYWORD_CATEGORIES[fac.category];
    const lost = fac.lostNames || [];
    const part = (fac.partialNames || []).filter((n) => !lost.includes(n));
    const ids = new Set(f.fates.filter((x) => x.facKey === key).map((x) => x.rec.id));
    MS.highlight = { key: `fac:${key}`, records: ids, facilities: new Set([key]), newcomers: false };
    drawMap();
    renderAlertsActive();
    const area = Math.round(Math.PI * fac.radius * fac.radius).toLocaleString();
    const body =
        fac.category === 'green'
            ? '<p class="ex-why ok">🌳 녹지라서 생물을 덮지 않아요.</p>'
            : `${lost.length ? `<p class="ex-why gone">✕ 이 자리에서 사라진 생물 (${lost.length}종)</p><p class="ex-names">${lost.map(esc).join(', ')}</p>` : '<p class="muted small">이 자리에서 모두 사라진 생물은 없어요.</p>'}
               ${part.length ? `<p class="ex-why down">◐ 서식지 일부만 남은 생물 (${part.length}종)</p><p class="ex-names">${part.map(esc).join(', ')}</p>` : ''}`;
    showExplore(`<h4>${cat.emoji} ${esc(fac.text)}${fac.count > 1 ? ` <small>×${fac.count}명</small>` : ''}</h4>
        <p class="muted small">${esc(cat.label)} · 약 ${area}㎡ · ${yearBtn(fac.buildYear, `${fac.buildYear}년`)} 들어섬 · ${fac.emission ? '🏭 온실가스를 냄' : '온실가스를 거의 내지 않음'}</p>
        ${body}<p class="muted small">지도에서 빨갛게 강조했어요. <button type="button" class="year-link" data-hl-off="1">강조 끄기</button></p>`);
}

// ===== 알림 요인을 누르면: 관련 생물 강조 =====
function factorHighlight(key) {
    const f = APP.future;
    const e = f.env;
    const all = (pred) => new Set(f.fates.filter(pred).map((x) => x.rec.id));
    const built = new Set(f.facilities.filter((x) => x.category !== 'green').map((x) => x.key));
    const n = (set) => set.size;
    if (key === 'green' || key === 'impervious') {
        const lost = all((x) => x.fate === 'habitat');
        const part = all((x) => x.fate !== 'habitat' && x.cover > 0);
        const records = new Set([...lost, ...part]);
        const msg =
            key === 'green'
                ? `🌳 시설이 생물이 사는 녹지를 <b>${Math.round(e.greenLossPct)}%</b> 덮었어요. 서식지를 잃고 사라진 기록 <b>${n(lost)}건</b>, 일부만 남은 기록 <b>${n(part)}건</b>`
                : `🏗️ 건물·아스팔트로 덮인 땅이 <b>+${e.imperviousPct.toFixed(1)}%p</b> 늘었어요. 그 자리의 기록 <b>${n(lost)}건</b>이 사라지고, 도시 열섬으로 기온이 <b>+${e.heatIsland.toFixed(1)}℃</b> 더 올랐어요`;
        return { key, records, facilities: built, newcomers: false, msg };
    }
    if (key === 'heat') {
        // 열섬이 없었다면 살았을 기록: 사라진 기온 상승 폭이 기후변화만으로는 닿지 않는 경우
        const records = all((x) => x.fate === 'heat' && x.lossAt > SCENARIO.dT + 1e-9);
        return {
            key,
            records,
            facilities: built,
            newcomers: false,
            msg: `🔥 우리 학교 도시 열섬은 기온을 <b>+${e.heatIsland.toFixed(1)}℃</b> 올렸어요. 열섬 때문에 더 사라진 기록은 <b>${n(records)}건</b>이에요. 그렇다면 나머지 <b>+${e.dTClimate.toFixed(1)}℃</b>는 무엇이 올렸을까요?`,
        };
    }
    if (key === 'emitters') {
        const em = new Set(f.facilities.filter((x) => x.emission && x.category !== 'green').map((x) => x.key));
        return { key, records: new Set(), facilities: em, newcomers: false, msg: `🏭 온실가스를 내는 시설 <b>${em.size}곳</b>. 이 시설들이 내는 온실가스는 우리 학교만이 아니라 <b>지구 전체</b>의 기온을 올려요.` };
    }
    // global: 기후변화
    const heat = all((x) => x.fate === 'heat');
    const weak = all((x) => x.fate === 'weak');
    const up = all((x) => x.fate === 'up');
    return {
        key,
        records: new Set([...heat, ...weak, ...up]),
        facilities: new Set(),
        newcomers: true,
        msg: `🌍 온실가스를 계속 많이 내뿜으면 ${TIMELINE.end}년 무렵 기온이 <b>+${e.dTClimate.toFixed(1)}℃</b> 올라요 (기상청 전망). 더위로 사라진 기록 <b>${n(heat)}건</b>, 줄어든 기록 <b>${n(weak)}건</b>${n(up) ? `, 늘어난 기록 <b>${n(up)}건</b>` : ''}, 새로 온 생물 <b>${f.newcomers.length}종</b>`,
    };
}

function toggleFactor(key) {
    if (!APP.future || MS.playing) return;
    if (MS.highlight && MS.highlight.key === key) return clearHighlight();
    if (MS.view !== 'future') {
        MS.view = 'future';
        renderViewToggle();
    }
    const h = factorHighlight(key);
    MS.highlight = h;
    drawMap();
    renderAlertsActive();
    showExplore(`<p class="ex-msg">${h.msg}</p><p class="muted small">관련된 것을 지도에서 빨갛게 강조했어요. 기록이 숫자 동그라미로 묶여 있으면 지도를 확대해 보세요. <button type="button" class="year-link" data-hl-off="1">강조 끄기</button></p>`);
}
function clearHighlight() {
    MS.highlight = null;
    hideExplore();
    drawMap();
    renderAlertsActive();
}
function renderAlertsActive() {
    document.querySelectorAll('#alerts [data-factor]').forEach((el) => el.classList.toggle('active', !!(MS.highlight && MS.highlight.key === el.dataset.factor)));
}

// ===== 연도 막대 =====
function bindTimeline() {
    const range = $('tl-range');
    if (!range) return;
    range.addEventListener('input', () => {
        stopTimelinePlay();
        setYear(Number(range.value));
    });
    $('tl-play').addEventListener('click', () => {
        if (MS.tlTimer) return stopTimelinePlay();
        let y = viewYear() >= tlEnd() ? TIMELINE.start : viewYear();
        $('tl-play').textContent = '⏸';
        MS.tlTimer = setInterval(() => {
            y = Math.min(tlEnd(), y + 1);
            setYear(y);
            if (y >= tlEnd()) stopTimelinePlay();
        }, 120);
    });
}
function stopTimelinePlay() {
    clearInterval(MS.tlTimer);
    MS.tlTimer = null;
    if ($('tl-play')) $('tl-play').textContent = '▶';
}
function setYear(y) {
    MS.year = Math.max(TIMELINE.start, Math.min(tlEnd(), Math.round(y)));
    if (MS.view !== 'future' && futureAvailable()) {
        MS.view = 'future';
        renderViewToggle();
    }
    drawMap();
}
function renderTimeline() {
    const el = $('timeline');
    if (!el) return;
    const show = MS.view === 'future' && !MS.playing && !!APP.future && futureAvailable();
    el.hidden = !show;
    if (!show) return;
    const y = viewYear();
    const w = warmingAt(y, APP.future.env.heatIsland);
    const L = LOCAL_CLIMATE;
    const hot = Math.round(L.hotDaysNow + ((L.hotDaysFuture - L.hotDaysNow) * climateAt(y)) / SCENARIO.dT);
    const range = $('tl-range');
    range.value = String(y);
    range.style.setProperty('--f', String((y - TIMELINE.start) / (TIMELINE.end - TIMELINE.start))); // 칠한 부분 = 지금 연도까지 (0~1)
    $('tl-year').textContent = `${y}년`;
    $('tl-temp').innerHTML = `🌡️ <b>+${w.toFixed(1)}℃</b> <small>폭염일 약 ${hot}일</small>`;
}

// ===== 미래 보기 연출 (교사 화면, 전자칠판) =====
// 자막 한 줄에 들어갈 생물 이름들: "개망초, 쑥" / "개망초, 쑥, 강아지풀 등 5종" + 조사
function nameList(names, withFinal, withoutFinal) {
    const shown = names.slice(0, 3);
    const more = names.length > 3 ? ` 등 ${names.length}종` : '';
    const last = more ? '종' : shown[shown.length - 1];
    return `<b>${shown.map(esc).join(', ')}${more}</b>${josa(last, withFinal, withoutFinal)}`;
}

// 기온이 오르는 동안 사람들의 삶 (기온 상승 단계마다 한 줄)
function peopleLines(w, hotDays) {
    return [
        `여름이 길어지고, 폭염일이 1년에 약 <b>${hotDays}일</b>로 늘어난다`,
        '밤에도 기온이 떨어지지 않아 잠 못 드는 밤(열대야)이 잦아진다',
        '사람들은 한낮 바깥 활동을 줄이고 에어컨을 더 오래 켠다',
        `봄꽃이 지금보다 약 <b>${Math.round(PHENOLOGY.springDaysPerC * w)}일</b> 빨리 핀다`,
        '더위로 쓰러지는 사람(온열질환자)이 늘어난다',
        '냉방에 쓰는 전기가 늘어, 온실가스도 더 나온다',
    ];
}

const PLAY_ABORT = { abort: true };
async function playFuture() {
    if (MS.playing) return;
    if (!APP.keywords.length) return toast('키워드가 없어요.', 'error');
    MS.playing = true;
    MS.highlight = null;
    MS.year = null;
    stopTimelinePlay();
    hideExplore();
    $('btn-play').disabled = true;
    hideAlerts();
    try {
        await runFuturePlay();
    } catch (err) {
        if (err !== PLAY_ABORT) throw err; // 연출 중 다른 화면으로 나가면 조용히 멈춤
    } finally {
        MS.playing = false;
        if ($('btn-play')) $('btn-play').disabled = false;
    }
}

async function runFuturePlay() {
    const token = MS.token;
    const f = await ensureFuture();
    const stage = { facilities: new Set(), gone: new Set(), partial: new Set(), newcomers: false };
    const cap = $('caption');
    const sub = $('subtitle');
    const counter = $('temp-counter');
    const tint = $('heat-tint');
    // 화면이 바뀌면(다른 화면, 지도 새로 그림) 연출을 멈춤
    const wait = async (ms) => {
        await sleep(ms / (PLAY_SPEED || 1));
        if (APP.screen !== 'map' || token !== MS.token || !document.body.contains(cap)) throw PLAY_ABORT;
    };
    const pop = (el, html) => {
        el.innerHTML = html;
        el.hidden = false;
        el.classList.remove('show');
        void el.offsetWidth;
        el.classList.add('show');
    };
    const say = async (html, ms) => {
        pop(cap, html);
        await wait(ms);
    };
    // 아래쪽 자막: 버튼 줄 바로 위
    const line = async (html, ms) => {
        const bottom = document.querySelector('.hud-bottom');
        sub.style.bottom = `${(bottom ? bottom.offsetHeight : 100) + 26}px`;
        pop(sub, html);
        await wait(ms);
    };
    MS.view = 'future';
    renderViewToggle();
    tint.style.opacity = '0';
    sub.hidden = true;
    drawMap(stage);
    const hi = f.env.heatIsland;
    const L = LOCAL_CLIMATE;
    const hotAt = (y) => Math.round(L.hotDaysNow + ((L.hotDaysFuture - L.hotDaysNow) * climateAt(y)) / SCENARIO.dT);
    const showYear = (y) => {
        counter.hidden = false;
        counter.innerHTML = `<span class="tc-year">${y}년</span>🌡️ <b>+${warmingAt(y, hi).toFixed(1)}℃</b><small>폭염일 약 ${hotAt(y)}일</small>`;
    };
    showYear(TIMELINE.start);
    await say(`우리가 바랐던 것들이<br><b>학교 주변에 생기면…</b>`, 2000);
    cap.hidden = true;

    // ① 시설이 하나씩 생기며 그 자리 생물이 사라짐 (자막: 이 자리에서 사라진 생물)
    const order = f.facilities.slice().sort((a, b) => a.count - b.count);
    const talks = (fac) => fac.category === 'green' || (fac.lostNames || []).length || (fac.partialNames || []).length;
    const talkStep = Math.max(800, Math.min(1300, 10000 / Math.max(1, order.filter(talks).length)));
    const quietStep = Math.max(150, Math.min(350, 3000 / Math.max(1, order.length)));
    for (const fac of order) {
        stage.facilities.add(fac.key);
        showYear(fac.buildYear);
        f.fates.forEach((x) => {
            if (x.facKey !== fac.key) return;
            if (x.fate === 'habitat') stage.gone.add(x.rec.id);
            else if (x.cover > 0) stage.partial.add(x.rec.id); // 덮이지 않은 부분은 다음 단계(기온)로
        });
        drawMap(stage);
        const emoji = KEYWORD_CATEGORIES[fac.category].emoji;
        const what = `${emoji} <b>${esc(fac.text)}</b>${josa(fac.text, '이', '가')}`;
        const lost = fac.lostNames || [];
        const part = (fac.partialNames || []).filter((n) => !lost.includes(n));
        if (fac.category === 'green') await line(`${what} 생겼습니다`, talkStep);
        else if (lost.length || part.length) {
            const lines = [];
            if (lost.length) lines.push(`${what} 들어서며 이 자리의 ${nameList(lost, '이', '가')} 사라졌습니다`);
            if (part.length) lines.push(`${lost.length ? '' : `${what} 들어서며 `}${nameList(part, '은', '는')} 서식지 일부만 남았습니다`);
            await line(lines.map((t, i) => (i ? `<small>${t}</small>` : t)).join('<br>'), talkStep);
        } else await wait(quietStep);
    }
    f.fates.forEach((x) => x.fate === 'habitat' && stage.gone.add(x.rec.id)); // 혹시 빠진 기록까지
    drawMap(stage);
    await line(`시설이 들어선 자리에서 생물 기록 <b>${f.counts.lostHabitat}건</b>이 사라졌습니다${f.counts.partial ? `<br><small>${f.counts.partial}건은 서식지 일부만 남았습니다</small>` : ''}`, 1800);
    sub.hidden = true;

    // ② 아주 먼 미래까지 기온 상승 (+ 열섬). 연도가 바뀌며 견딘 범위를 먼저 넘는 생물부터 사라짐
    await say(`그리고 ${TIMELINE.build}년부터 ${TIMELINE.end}년까지,<br>온실가스를 계속 많이 내뿜는다면 <b>(고탄소 시나리오)</b>`, 2200);
    cap.hidden = true;
    const dT = f.env.dT;
    const heat = f.fates
        .filter((x) => x.fate === 'heat')
        .map((x) => ({ id: x.rec.id, name: x.rec.name, year: x.lossYear }))
        .sort((a, b) => a.year - b.year);
    const statusOf = new Map(f.species.map((s) => [s.name, s.status]));
    const beats = 6;
    const sub8 = 6;
    const y0 = TIMELINE.build;
    const span = TIMELINE.end - y0;
    const shownNames = new Set();
    for (let b = 1; b <= beats; b++) {
        const newly = [];
        let year = y0;
        for (let i = 1; i <= sub8; i++) {
            year = Math.round(y0 + (span * (b - 1 + i / sub8)) / beats);
            showYear(year);
            tint.style.opacity = String((0.32 * warmingAt(year, hi)) / Math.max(1, dT));
            heat.forEach((h) => {
                if (h.year <= year && !stage.gone.has(h.id)) {
                    stage.gone.add(h.id);
                    newly.push(h.name);
                }
            });
            drawMap(stage);
            await wait(70);
        }
        const people = peopleLines(warmingAt(year, hi), hotAt(year))[b - 1];
        const names = [...new Set(newly)].filter((n) => !shownNames.has(n));
        names.forEach((n) => shownNames.add(n));
        const gone = names.filter((n) => statusOf.get(n) === 'gone');
        const fewer = names.filter((n) => statusOf.get(n) !== 'gone');
        let top = '';
        if (gone.length) top = `🥵 ${year}년 무렵, 더위를 견디지 못한 ${nameList(gone, '이', '가')} 사라졌습니다`;
        else if (fewer.length) top = `🥵 ${year}년 무렵, 더위로 ${nameList(fewer, '이', '가')} 줄어들었습니다`;
        if (gone.length && fewer.length) top += `<br><small>${nameList(fewer, '은', '는')} 줄어들었습니다</small>`;
        await line(top ? `${top}<br><small class="sub-people">👥 ${people}</small>` : `👥 ${people}`, top ? 2300 : 1600);
    }
    sub.hidden = true;
    await wait(300);

    // ②-1 늘어난 생물 (이미 있던 남방계 생물지표종)
    const upNames = f.species.filter((s) => s.status === 'increased').map((s) => s.name);
    if (upNames.length) {
        await line(`🌴 따뜻한 곳에 사는 ${nameList(upNames, '은', '는')} 오히려 늘어났습니다`, 2300);
        sub.hidden = true;
        await wait(200);
    }

    // ③ 새로 온 생물
    if (f.newcomers.length) {
        stage.newcomers = true;
        drawMap(stage);
        await say(`<b>★ 처음 보는 생물</b>이 나타났다`, 1200);
        cap.hidden = true;
        await line(`★ 더 따뜻한 곳에 살던 ${nameList(f.newcomers.map((n) => n.name), '이', '가')} 우리 학교에 나타났습니다`, 2300);
        sub.hidden = true;
    }

    // 정리
    const c = f.counts;
    await say(
        `<div class="sum-title">${TIMELINE.end}년, 우리 학교 생태지도</div>
         <div class="sum-row"><span>생물 종</span><b>${c.speciesNow}종 → ${c.speciesFuture}종</b></div>
         <div class="sum-row"><span>생물 기록</span><b>${c.recordsNow}건 → ${c.recordsFuture}건</b></div>
         <div class="sum-q">무엇이 이런 변화를 일으켰을까?</div>`,
        3600
    );
    cap.hidden = true;
    counter.hidden = true;
    MS.playing = false;
    MS.view = 'future';
    renderViewToggle();
    drawMap();
    showAlerts();
    if (!APP.cls.future_open) {
        try {
            await API.updateClassroom(APP.cls.id, { future_open: true });
            APP.cls.future_open = true;
        } catch (err) {
            toast(friendlyError(err), 'error');
        }
    }
}

// ===== 알림 (생태계를 바꾼 요인들, 제목 없이 하나씩) =====
async function showAlerts() {
    const f = APP.future;
    const box = $('alerts');
    if (!f || !box) return;
    $('bell').hidden = false;
    $('bell-count').textContent = f.alerts.length;
    if (MS.alertsShown) {
        box.classList.remove('collapsed');
        renderAlertsActive();
        return;
    }
    MS.alertsShown = true;
    box.innerHTML = '';
    box.classList.remove('collapsed');
    for (const a of f.alerts) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'alert-card';
        el.dataset.factor = a.key;
        el.title = '누르면 관련된 생물을 지도에서 강조해요';
        el.innerHTML = `<span class="alert-icon">${a.icon}</span><span class="alert-text">${esc(a.text)}</span><b class="alert-value">${esc(a.value)}</b>`;
        el.addEventListener('click', () => toggleFactor(a.key));
        box.appendChild(el);
        await sleep(900);
        if (APP.screen !== 'map') return;
    }
    // 좁은 화면에서는 지도를 가리지 않게 잠시 뒤 접음 (! 버튼으로 다시 보기)
    if (window.innerWidth <= 820) setTimeout(() => box.classList.add('collapsed'), 5000);
}
function hideAlerts() {
    const box = $('alerts');
    if (box) box.classList.add('collapsed');
}
function toggleAlerts() {
    const box = $('alerts');
    if (!box) return;
    if (!MS.alertsShown) return showAlerts();
    box.classList.toggle('collapsed');
}

// 학반 설정이 바뀌었을 때 (교사가 미래를 열거나 지도 범위를 바꿈)
async function mapScreenClassroomChanged(before, now) {
    if (!APP.data) return showMapScreen(); // 지도 범위·기록 출처가 바뀜
    await ensureFuture();
    renderViewToggle();
    drawMap();
    if (!before.future_open && now.future_open && !isTeacher()) {
        toast(`선생님이 ${SCENARIO.short} 생태지도를 열었어요!`, 'ok');
        MS.view = 'future';
        renderViewToggle();
        drawMap();
        showAlerts();
    }
}
async function mapScreenKeywordsChanged() {
    MS.alertsShown = false;
    await ensureFuture();
    drawMap();
}

// 지도 화면에서도 키워드 다시 보기
function openKeywordOverlay() {
    const groups = groupKeywords(APP.keywords);
    const m = openModal({
        title: '💭 우리가 바랐던 것들',
        size: 'wide',
        body: groups.length
            ? `<div class="kw-chips">${groups.map((g) => `<span class="kw-chip" style="--b:${bubbleColor(g.key)}">${esc(g.text)}${g.count > 1 ? `<small>${g.count}</small>` : ''}</span>`).join('')}</div>`
            : '<p class="muted">키워드가 없어요.</p>',
    });
    return m;
}
