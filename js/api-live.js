'use strict';
// 실제 서버(생태지도와 같은 Supabase)와 주고받기
// 예시 모드(api-demo.js)와 똑같은 함수 이름을 씁니다. 화면 코드는 API.함수() 로만 부릅니다.

const LiveAPI = (() => {
    let db = null;
    const PAGE = 1000;

    function must({ data, error }) {
        if (error) throw error;
        return data;
    }

    // 표 전체를 1000줄씩 나눠 끝까지 받기
    async function allRows(table, columns, order, build = (q) => q) {
        const rows = [];
        for (let from = 0; ; from += PAGE) {
            const data = must(await build(db.from(table).select(columns)).order(order, { ascending: true }).range(from, from + PAGE - 1));
            if (!data || !data.length) break;
            rows.push(...data);
            if (data.length < PAGE) break;
        }
        return rows;
    }

    return {
        mode: 'live',

        async init() {
            if (!window.supabase || !window.supabase.createClient) throw new Error('Supabase 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
            db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        },

        // ----- 로그인 -----
        async currentUser() {
            const { data } = await db.auth.getSession();
            return data.session ? data.session.user : null;
        },
        onAuthChange(cb) {
            db.auth.onAuthStateChange((_event, session) => cb(session ? session.user : null));
        },
        async signIn(email, password) {
            must(await db.auth.signInWithPassword({ email, password }));
        },
        async signOut() {
            await db.auth.signOut();
        },
        async profile(user) {
            const { data } = await db.from('profiles').select('nickname, role').eq('id', user.id).maybeSingle();
            return {
                id: user.id,
                nickname: (data && data.nickname) || (user.user_metadata && user.user_metadata.nickname) || '탐험가',
                role: (data && data.role) || 'member',
            };
        },

        // ----- 학반 -----
        async myClassrooms(user) {
            const classes = must(await db.from('classrooms').select('*').order('created_at', { ascending: false }));
            const mine = must(await db.from('classroom_members').select('classroom_id, team').eq('user_id', user.id));
            return classes.map((c) => {
                const m = mine.find((x) => x.classroom_id === c.id);
                return { ...c, isTeacher: c.teacher_id === user.id, isMember: !!m, myTeam: m ? m.team : null };
            });
        },
        async joinClassroom(code) {
            return must(await db.rpc('join_classroom', { p_code: code }));
        },
        async createClassroom({ name, teamCount }) {
            return must(await db.from('classrooms').insert({ name, team_count: teamCount }).select().single());
        },
        async updateClassroom(id, patch) {
            return must(await db.from('classrooms').update(patch).eq('id', id).select().single());
        },
        async deleteClassroom(id) {
            must(await db.from('classrooms').delete().eq('id', id));
        },
        async members(classroomId) {
            return must(await db.from('classroom_members').select('user_id, nickname, team, joined_at').eq('classroom_id', classroomId).order('joined_at'));
        },
        async setTeam(classroomId, userId, team) {
            must(await db.rpc('set_classroom_team', { p_classroom: classroomId, p_user: userId, p_team: team }));
        },
        async removeMember(classroomId, userId) {
            must(await db.from('classroom_members').delete().eq('classroom_id', classroomId).eq('user_id', userId));
        },

        // ----- 키워드 -----
        async keywords(classroomId) {
            return must(await db.from('classroom_keywords').select('id, text, created_at').eq('classroom_id', classroomId).order('id'));
        },
        async addKeyword(classroomId, text) {
            must(await db.from('classroom_keywords').insert({ classroom_id: classroomId, text }));
        },
        async deleteKeywords(ids) {
            if (ids.length) must(await db.from('classroom_keywords').delete().in('id', ids));
        },
        async classifyKeywords(texts) {
            const { data, error } = await db.functions.invoke('gemini', { body: { task: 'classify_keywords', keywords: texts } });
            if (error) {
                let message = error.message;
                try {
                    message = (await error.context.json()).error || message;
                } catch (_) {
                    /* 그대로 */
                }
                throw new Error(message);
            }
            if (data && data.error) throw new Error(data.error);
            return JSON.parse(data.text).items || [];
        },

        // ----- 조별 예측 (미래 보기 전에 사라질 생물 고르기) -----
        async predictions(classroomId) {
            const { data, error } = await db.from('classroom_predictions').select('team, species, reason, updated_at').eq('classroom_id', classroomId).order('team');
            if (error) {
                // supabase/100_update_2.sql 을 아직 실행하지 않았을 때
                console.warn('예측 표를 읽지 못했어요:', error.message || error);
                return null;
            }
            return data;
        },
        async savePrediction(classroomId, team, { species, reason }) {
            must(
                await db
                    .from('classroom_predictions')
                    .upsert({ classroom_id: classroomId, team, species, reason, updated_at: new Date().toISOString() }, { onConflict: 'classroom_id,team' })
            );
        },

        // ----- 포스터·별점 -----
        async posters(classroomId) {
            return must(await db.from('classroom_posters').select('*').eq('classroom_id', classroomId).order('team'));
        },
        // file 이 있으면 새 사진을 올리고 예전 사진은 지움
        async savePoster(classroomId, team, { title, headline = '', description, prompt = '', file, old }) {
            let image_url = old ? old.image_url : '';
            let image_path = old ? old.image_path : null;
            if (file) {
                const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
                const path = `${classroomId}/${team}/${Date.now()}.${ext}`;
                must(await db.storage.from('classroom-posters').upload(path, file, { contentType: file.type, upsert: false }));
                image_url = db.storage.from('classroom-posters').getPublicUrl(path).data.publicUrl;
                if (image_path) await db.storage.from('classroom-posters').remove([image_path]);
                image_path = path;
            }
            const row = { classroom_id: classroomId, team, title, headline, description, prompt, image_url, image_path, updated_at: new Date().toISOString() };
            const up = (r) => db.from('classroom_posters').upsert(r, { onConflict: 'classroom_id,team' }).select().single();
            let res = await up(row);
            // 아직 SQL 을 실행하지 않아 제목(headline, 업데이트 3)·프롬프트(prompt, 업데이트 4) 칸이 없을 때: 그 칸만 빼고 저장
            const missing = [];
            while (res.error && /headline|prompt/.test(res.error.message || '') && missing.length < 2) {
                const col = /prompt/.test(res.error.message) ? 'prompt' : 'headline';
                if (missing.includes(col)) break;
                missing.push(col);
                console.warn(`포스터 ${col} 칸이 없어요. supabase/100_update_${col === 'prompt' ? 4 : 3}.sql 을 실행하세요.`);
                delete row[col];
                res = await up(row);
            }
            if (!res.error && missing.length) return { ...res.data, _missing: missing };
            return must(res);
        },
        async deletePoster(poster) {
            if (poster.image_path) await db.storage.from('classroom-posters').remove([poster.image_path]);
            must(await db.from('classroom_posters').delete().eq('id', poster.id));
        },
        // ----- 포스터 피드백 (생태지도 닉네임과 함께) -----
        async feedback(classroomId) {
            const { data, error } = await db.from('poster_feedback').select('id, poster_id, author_id, nickname, team, body, created_at').eq('classroom_id', classroomId).order('id');
            if (error) {
                console.warn('피드백 표를 읽지 못했어요 (supabase/100_update_4.sql):', error.message || error);
                return null;
            }
            return data;
        },
        async addFeedback(classroomId, posterId, body) {
            must(await db.from('poster_feedback').insert({ classroom_id: classroomId, poster_id: posterId, body }));
        },
        async deleteFeedback(id) {
            must(await db.from('poster_feedback').delete().eq('id', id));
        },

        // ----- 조사 노트 · 인과 사슬 · 조 대표 -----
        async notes(classroomId) {
            const { data, error } = await db.from('classroom_notes').select('user_id, nickname, team, factor, note, chain, updated_at').eq('classroom_id', classroomId).order('updated_at');
            if (error) {
                console.warn('조사 노트 표를 읽지 못했어요 (supabase/100_update_4.sql):', error.message || error);
                return null;
            }
            return data;
        },
        async saveNote(classroomId, userId, { factor, note, chain }) {
            must(await db.from('classroom_notes').upsert({ classroom_id: classroomId, user_id: userId, factor, note, chain }, { onConflict: 'classroom_id,user_id' }));
        },
        async reps(classroomId) {
            const { data, error } = await db.from('classroom_reps').select('team, user_id').eq('classroom_id', classroomId);
            if (error) return [];
            return data;
        },
        async setRep(classroomId, team, userId) {
            if (!userId) must(await db.from('classroom_reps').delete().eq('classroom_id', classroomId).eq('team', team));
            else must(await db.from('classroom_reps').upsert({ classroom_id: classroomId, team, user_id: userId, updated_at: new Date().toISOString() }, { onConflict: 'classroom_id,team' }));
        },

        async myRatings(posterIds) {
            if (!posterIds.length) return [];
            return must(await db.from('poster_ratings').select('poster_id, aesthetic, creativity, solving').in('poster_id', posterIds));
        },
        async rate(posterId, scores) {
            must(await db.from('poster_ratings').upsert({ poster_id: posterId, ...scores, updated_at: new Date().toISOString() }, { onConflict: 'poster_id,rater_id' }));
        },
        async results(classroomId) {
            return must(await db.rpc('classroom_poster_results', { p_classroom: classroomId }));
        },

        // ----- 실시간 -----
        subscribe(classroomId, { onClassroom, onKeywords, onPosters, onMembers, onPredictions, onNotes, onFeedback }) {
            const ch = db
                .channel(`classroom-${classroomId}`)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'classrooms', filter: `id=eq.${classroomId}` }, (p) => onClassroom && onClassroom(p))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'classroom_keywords', filter: `classroom_id=eq.${classroomId}` }, (p) => onKeywords && onKeywords(p))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'classroom_posters', filter: `classroom_id=eq.${classroomId}` }, (p) => onPosters && onPosters(p))
                // 조 배정 (학생은 RLS 때문에 자기 줄의 바뀜만 받음)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'classroom_members', filter: `classroom_id=eq.${classroomId}` }, (p) => onMembers && onMembers(p))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'classroom_predictions', filter: `classroom_id=eq.${classroomId}` }, (p) => onPredictions && onPredictions(p))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'classroom_notes', filter: `classroom_id=eq.${classroomId}` }, (p) => onNotes && onNotes(p))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'classroom_reps', filter: `classroom_id=eq.${classroomId}` }, (p) => onNotes && onNotes(p))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'poster_feedback', filter: `classroom_id=eq.${classroomId}` }, (p) => onFeedback && onFeedback(p))
                .subscribe();
            return () => db.removeChannel(ch);
        },

        // ----- 생태지도 기록 (누구나 볼 수 있는 표만 읽기) -----
        async observations() {
            return allRows('observations', 'id, name, scientificName, type, lat, lon, path, date, yearMonth, user_id, imageUrl', 'id');
        },
        async weather() {
            try {
                return await allRows('observation_weather', 'observation_id, status, tavg, tmax', 'observation_id', (q) => q.eq('status', 'ok'));
            } catch (err) {
                console.warn('날씨 표를 읽지 못했어요:', err.message || err);
                return [];
            }
        },
        async memberIds(classroomId) {
            const rows = must(await db.rpc('classroom_member_ids', { p_classroom: classroomId }));
            return rows.map((r) => (typeof r === 'string' ? r : r.classroom_member_ids || Object.values(r)[0]));
        },
        async clans() {
            return must(await db.from('clans').select('id, name').order('name'));
        },
        async clanMemberIds(clanId) {
            return must(await db.from('clan_members').select('user_id').eq('clan_id', clanId)).map((r) => r.user_id);
        },
    };
})();
