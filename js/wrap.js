/* 싸커피 연말 결산 — 멤버 앱 '결산' 탭 + SNS 공유 이미지 (2026-12-11)
   · 데이터: 팀빌더 세션 출석(club_settings.teambuilder) · 투표(potm_votes) · 리그(current.league) · 매치(teambuilder.matches)
   · WRAP_CUT(12월 15일)까지의 기록으로 확정한다(이후 세션은 넣지 않음). 내년 결산은 WRAP_YEAR·WRAP_CUT 만 바꾸면 된다.
   · member.js 보다 먼저 로드된다 — 여기서는 함수·상수만 정의하고, member.js 전역(sb·getMe·esc·toast 등)은 호출 시점에 쓴다. */
const WRAP_YEAR = '2026';
const WRAP_CUT = '2026-12-15';   // 멤버 결산 기준일 — 12월 15일까지의 기록으로 고정(2026-12-24 총괄)
const WRAP_SHOW_FROM = '2026-12-01', WRAP_SHOW_TO = '2027-01-31';   // 홈 배너 노출 기간
// 팀빌더·앱 기록에 없는 행사는 여기에 직접 적는다 — { m: 월, name: '이름', date?: 'YYYY-MM-DD', sub?: '덧붙일 설명' }. date 가 있고 그날 세션 기록이 있으면 참석 여부도 표시된다.
const WRAP_EXTRA_EVENTS = [
  { m: 1, name: '신년회' },   // 2026-12-13 총괄 구두 확인 — 날짜 미상(1월로 가정). 날짜를 알면 date: 'YYYY-MM-DD' 추가
  { m: 12, name: 'K리그 어시스트 기부', sub: '50만 원' },   // 2026-12-13 총괄 확인 — 12월, 기부처 K리그 어시스트
];
// 올해 처음 시작한 것 중 데이터로 알 수 없는 항목 — { m: 월, name, sub? }. (리그·투표·정원제 시작은 기록에서 자동으로 찾는다)
const WRAP_FIRSTS = [
  { m: 6, name: '싸커피 앱 오픈', sub: '참석 · 일정 · 투표 · 랭킹을 앱 하나로' },   // 저장소 첫 커밋 2026-06-23, 멤버 앱 2026-06-25
];
// 복귀 회원 — 팀빌더에 재가입일(rejoinDate)이 그해로 적힌 회원, 또는 아래 이름(가입일이 복귀한 날로만 적혀 있어 새 멤버처럼 보이는 경우).
// 새 멤버 집계 · 새싹상에서 빼고 '컴백'으로 다룬다(2027-01-02 총괄: 조지훈은 복귀). 팀빌더에 탈퇴일 · 재가입일을 넣으면 이름은 지워도 된다.
const WRAP_RETURN_NAMES = ['조지훈'];
function wrapRetDate(p){ if ((p.rejoinDate || '').startsWith(WRAP_YEAR) && p.rejoinDate <= WRAP_CUT) return p.rejoinDate;
  return (WRAP_RETURN_NAMES.includes(p.name) && (p.joinDate || '').startsWith(WRAP_YEAR) && p.joinDate <= WRAP_CUT) ? p.joinDate : null; }
function wrapIsNew(p){ return (p.joinDate || '').startsWith(WRAP_YEAR) && p.joinDate <= WRAP_CUT && !wrapRetDate(p); }
let _wrapData = null;
let _wrapTab = 'me';      // 'me' 나의 결산 | 'all' 전체 결산
let _wrapFiles = {};   // { club: {file,url}, me: {file,url} } — 공유 버튼이 누르는 즉시 공유되도록 미리 만들어 둔다

function wrapHomeBanner(){
  const t = new Date(); const d = `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
  if (d < WRAP_SHOW_FROM || d > WRAP_SHOW_TO) return '';
  return `<button type="button" class="wr-banner" onclick="switchTab('wrap')"><span class="wr-banner-y">${WRAP_YEAR}</span><span class="wr-banner-t">싸커피 결산<small>올해 기록 · 롤링 페이퍼 · 베스트 팀</small></span><span class="wr-banner-a">→</span></button>`;
}

async function wrapLoad(){
  if (_wrapData) return _wrapData;
  const tb = await fetchTeamBuilder();
  if (!tb || !Array.isArray(tb.sessions)) return null;
  const players = (tb.players || []).filter(p => (p.status || 'active') !== 'friends');
  const byId = Object.fromEntries(players.map(p => [p.id, p]));
  const sess = tb.sessions.filter(s => s.date && s.date.startsWith(WRAP_YEAR) && s.date <= WRAP_CUT).sort((a,b) => a.date.localeCompare(b.date));
  const futsal = sess.filter(s => (s.type || '풋살') === '풋살');
  const att = s => (s.attendees || []).filter(id => byId[id]);

  // ⚠️ 출석 순위는 '랭킹 탭 > 출석율'과 똑같은 규칙으로 낸다(2026-12-12 총괄: 결산과 랭킹이 서로 달라 보이면 안 된다).
  //    rkAtt = 모든 모임 포함 · 가입 전/탈퇴 후 제외 · 휴면한 달 제외, 대상 = 전체 모임의 절반 이상이 집계된 회원(부상자·친구·탈퇴 제외)
  const cnt = {}; sess.forEach(s => att(s).forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
  const rateMin = Math.ceil(sess.length * 0.5);
  const rateAll = {}; players.forEach(p => { rateAll[p.id] = rkAtt(p, sess); });
  const rateElig = players.filter(p => (p.status || 'active') !== 'former' && !(typeof INJURED_NAMES !== 'undefined' && INJURED_NAMES.includes(p.name)) && rateAll[p.id].counted >= rateMin);
  const rateRank = id => 1 + rateElig.filter(p => rateAll[p.id].rate > rateAll[id].rate).length;
  const topRate = rateElig.slice().sort((x, y) => rateAll[y.id].rate - rateAll[x.id].rate || rateAll[y.id].attended - rateAll[x.id].attended || x.name.localeCompare(y.name, 'ko')).slice(0, 5)
    .map(p => ({ name: p.name, rate: rateAll[p.id].rate, a: rateAll[p.id].attended, c: rateAll[p.id].counted, rank: rateRank(p.id) }));
  const rankOf = (map, id) => { const v = map[id] || 0; return 1 + Object.values(map).filter(x => x > v).length; };
  const topList = (map, n) => Object.entries(map).filter(([, v]) => v > 0).sort((a,b) => b[1] - a[1] || byId[a[0]].name.localeCompare(byId[b[0]].name, 'ko')).slice(0, n).map(([id, v]) => ({ id: Number(id), name: byId[id].name, v, rank: 1 + Object.values(map).filter(x => x > v).length }));

  // 월별
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0'); const list = sess.filter(s => s.date.slice(5,7) === mm);
    months.push({ m, n: list.length, avg: list.length ? Math.round(list.reduce((a,s) => a + att(s).length, 0) / list.length) : 0 });
  }
  const totalAtt = sess.reduce((a,s) => a + att(s).length, 0);
  const maxS = sess.slice().sort((a,b) => att(b).length - att(a).length)[0] || null;
  const newbies = players.filter(wrapIsNew).sort((a,b) => a.joinDate.localeCompare(b.joinDate)).map(p => ({ name: p.name, m: Number(p.joinDate.slice(5,7)) }));

  // 투표 — 월별 1위(동률은 공동), 연간 득표
  let votes = [];
  try { const { data } = await sb.from('potm_votes').select('month,category,candidate_id').gte('month', WRAP_YEAR + '-01').lte('month', WRAP_YEAR + '-12'); votes = (data || []).filter(v => byId[v.candidate_id]); } catch(e){}
  const tally = {}, yearTally = { mvp: {}, growth: {}, thanks: {} };
  votes.forEach(v => { const k = v.month + '|' + v.category; (tally[k] = tally[k] || {})[v.candidate_id] = (tally[k][v.candidate_id] || 0) + 1; if (yearTally[v.category]) yearTally[v.category][v.candidate_id] = (yearTally[v.category][v.candidate_id] || 0) + 1; });
  const winnersOf = (month, cat) => { const t = tally[month + '|' + cat]; if (!t) return []; const mx = Math.max(...Object.values(t)); return Object.entries(t).filter(([, n]) => n === mx).map(([id]) => Number(id)); };
  const voteMonths = [...new Set(votes.map(v => v.month))].sort();
  const awards = voteMonths.map(month => ({ month, m: Number(month.slice(5)), mvp: winnersOf(month, 'mvp'), growth: winnersOf(month, 'growth'), thanks: winnersOf(month, 'thanks') }));
  const winCount = {}; awards.forEach(a => ['mvp','growth','thanks'].forEach(c => a[c].forEach(id => { winCount[id] = (winCount[id] || 0) + 1; })));
  const yearTop = {}; Object.keys(yearTally).forEach(c => { yearTop[c] = Object.entries(yearTally[c]).sort((a,b) => b[1] - a[1]).slice(0, 3).map(([id]) => byId[id].name); });

  // 리그·매치
  let settings = {}; try { settings = (await fetchSettings()) || {}; } catch(e){}
  const league = settings.league || {};
  const matches = (tb.matches || []).filter(x => x.date && x.date.startsWith(WRAP_YEAR) && x.date <= WRAP_CUT);
  const lgRows = Object.keys(league).filter(m => m.startsWith(WRAP_YEAR)).sort().map(m => {
    const d = league[m] || {}; const mt = matches.find(x => x.leagueMonth === m);
    const capIn = team => (d.captains || []).filter(id => (d[team] || []).includes(id)).map(id => (byId[id] || {}).name).filter(Boolean);
    const capB = capIn('black'), capW = capIn('white');
    // capText: 'BLACK 감독 ○○ · WHITE 감독 ○○' (팀을 못 가리면 '감독 ○○ · ○○')
    const capAll = (d.captains || []).map(id => (byId[id] || {}).name).filter(Boolean);
    const capText = (capB.length || capW.length) ? [capB.length ? 'BLACK 감독 ' + capB.join(' · ') : '', capW.length ? 'WHITE 감독 ' + capW.join(' · ') : ''].filter(Boolean).join(' · ') : (capAll.length ? '감독 ' + capAll.join(' · ') : '');
    return { m: Number(m.slice(5)), date: mt ? mt.date : null, caps: capAll, capText, result: (d.match && d.match.result) || null, score: mt ? { b: mt.blackScore, w: mt.whiteScore } : null };
  });
  const friendlies = matches.filter(x => !x.leagueMonth).map(x => ({ date: x.date, b: x.blackScore, w: x.whiteScore }));

  // 월별 이벤트 — 기록에서 자동으로 뽑는다: 풋살 외 일정·메모가 붙은 세션(매치데이 등)·리그 결과·제도 시작(투표·정원제)·새 멤버
  const appSess = settings.sessions || [];
  const evName = s => { const note = (s.notes || '').trim(); if (note) return note; const ap = appSess.find(x => x.date === s.date && x.label && x.label !== 'EVENT'); if (ap) return ap.label; return s.type === '축구' ? '싸커피 축구' : (s.type || '모임'); };
  const tl = {}; const tlAdd = (date, m, text, sub) => { (tl[m] = tl[m] || []).push({ date, text, sub: sub || '' }); };
  const evRaw = [];   // { m, date, name, lm? } — 행사·리그만(제도 시작·새 멤버 제외)
  const scoreText = (b, w) => `BLACK ${b} : ${w} WHITE`;
  sess.forEach(s => { if ((s.type || '풋살') === '풋살' && !(s.notes || '').trim()) return; if (matches.some(x => x.leagueMonth && x.date === s.date)) return;   // 리그 매치데이는 아래 리그 줄로
    const mt = matches.find(x => x.date === s.date && !x.leagueMonth);
    evRaw.push({ m: Number(s.date.slice(5,7)), date: s.date, name: evName(s) });
    tlAdd(s.date, Number(s.date.slice(5,7)), evName(s), [mt ? scoreText(mt.blackScore, mt.whiteScore) : '', `${att(s).length}명 참석`].filter(Boolean).join(' · ')); });
  lgRows.forEach(r => { const mm = String(r.m).padStart(2, '0'), mt = matches.find(x => x.leagueMonth === `${WRAP_YEAR}-${mm}`);
    const res = r.score ? scoreText(r.score.b, r.score.w) + (r.score.b === r.score.w ? ' 무승부' : '') : (r.result === 'BLACK' ? 'BLACK 승' : r.result === 'WHITE' ? 'WHITE 승' : String(r.result).toLowerCase() === 'draw' ? '무승부' : '');
    const ds = mt ? sess.find(x => x.date === mt.date) : null;
    evRaw.push({ m: r.m, date: mt ? mt.date : null, name: `${r.m}월 리그`, lm: `${WRAP_YEAR}-${mm}` });
    tlAdd(mt ? mt.date : `${WRAP_YEAR}-${mm}-97`, r.m, `${r.m}월 팀 리그`, [res, ds ? `${att(ds).length}명 참석` : '', r.capText].filter(Boolean).join(' · ')); });
  WRAP_EXTRA_EVENTS.forEach(e => { const ds = e.date ? sess.find(x => x.date === e.date) : null; evRaw.push({ m: e.m, date: e.date || null, name: e.name });
    tlAdd(e.date || `${WRAP_YEAR}-${String(e.m).padStart(2, '0')}-96`, e.m, e.name, [e.sub || '', ds ? `${att(ds).length}명 참석` : ''].filter(Boolean).join(' · ')); });
  const firstsRaw = WRAP_FIRSTS.map((f, i) => ({ m: f.m, o: i, text: f.name, sub: f.sub || '' }));
  if (lgRows.length && !Object.keys(league || {}).some(k => k < WRAP_YEAR)) firstsRaw.push({ m: Math.min(...lgRows.map(r => r.m)), o: 10, text: '팀 리그 시작', sub: `BLACK vs WHITE · 올해 ${lgRows.length}번` });
  if (awards.length && awards[0].m > 1) firstsRaw.push({ m: awards[0].m, o: 20, text: '이달의 선수 투표 시작', sub: `올해 ${awards.length}번 진행` });
  { const capKeys = Object.keys(settings.capacity || {}).sort(); const capM = capKeys.find(k => k.startsWith(WRAP_YEAR));
    if (capM && !capKeys.some(k => k < WRAP_YEAR) && Number(capM.slice(5)) > 1) firstsRaw.push({ m: Number(capM.slice(5)), o: 30, text: '활동 정원제 시작', sub: '' }); }
  const firsts = [...new Set(firstsRaw.map(f => f.m))].sort((a, b) => a - b).map(m => ({ m, items: firstsRaw.filter(f => f.m === m).sort((a, b) => a.o - b.o) }));
  [...new Set(newbies.map(x => x.m))].forEach(m => { const who = newbies.filter(x => x.m === m); tlAdd(`${WRAP_YEAR}-${String(m).padStart(2, '0')}-98`, m, `새 멤버 ${who.length}명 합류`, who.map(x => x.name).join(' · ')); });
  const timeline = Object.keys(tl).map(Number).sort((a, b) => a - b).map(m => ({ m, items: tl[m].sort((a, b) => a.date.localeCompare(b.date)).map(i => ({ day: /-\d{2}$/.test(i.date) && Number(i.date.slice(8)) <= 31 && Number(i.date.slice(8)) > 0 ? `${Number(i.date.slice(5,7))}/${Number(i.date.slice(8))}` : '', text: i.text, sub: i.sub })) }));

  // 나의 기록
  const meId = getMe(); const meP = byId[meId]; let me = null, awardAll = null;
  if (meP) {
    const dm = meP.dormantMonths || [];
    const myRate = rateAll[meId];
    const myTotal = cnt[meId] || 0, myFutsal = futsal.filter(s => (s.attendees || []).includes(meId)).length;   // 전체 일정 · 풋살 (2026-12-12 총괄: 둘 다 보여준다)
    const myVotes = votes.filter(v => v.candidate_id === meId).length;
    const myWins = []; awards.forEach(a => [['mvp','이달의 선수'],['growth','성장'],['thanks','감사']].forEach(([c, label]) => { if (a[c].includes(meId)) myWins.push(`${a.m}월 ${label}`); }));
    me = { name: meP.name, jersey: meP.jersey, total: myTotal, futsal: myFutsal, events: myTotal - myFutsal, count: myRate.attended, counted: myRate.counted, rank: rateElig.some(p => p.id === meId) ? rateRank(meId) : null, rate: myRate.counted ? myRate.rate : null, votes: myVotes, wins: myWins, isNew: wrapIsNew(meP) ? Number(meP.joinDate.slice(5,7)) : null };
    { const rd = wrapRetDate(meP); me.retM = rd ? Number(rd.slice(5,7)) : null; me.retAtt = rd ? sess.filter(x => x.date >= rd && (x.attendees || []).includes(meId)).length : 0; }
    // 개인 결산 추가 항목 — 월별 참석, 첫 참석, 가장 자주 함께 뛴 멤버, 부문별 받은 표
    const mine = sess.filter(s => (s.attendees || []).includes(meId));
    me.monthly = months.map(x => { const mm = String(x.m).padStart(2, '0'); return { m: x.m, n: x.n, mine: mine.filter(s => s.date.slice(5,7) === mm).length, dorm: dm.includes(WRAP_YEAR + '-' + mm) }; });
    me.first = mine[0] ? mine[0].date : null;
    me.monthly.forEach(x => { const mk = WRAP_YEAR + '-' + String(x.m).padStart(2, '0');   // 월별 기록 표용 — 받은 표·수상
      x.votes = votes.filter(v => v.candidate_id === meId && v.month === mk).length;
      const aw = awards.find(a => a.month === mk); x.wins = aw ? [['mvp', '이달의 선수'], ['growth', '성장'], ['thanks', '감사']].filter(([c]) => aw[c].includes(meId)).map(([, l]) => l) : []; 
      x.events = evRaw.filter(e => e.m === x.m).sort((p, q) => String(p.date || '9').localeCompare(String(q.date || '9'))).map(e => { const ds = e.date ? sess.find(z => z.date === e.date) : null;
        let res = ''; if (e.lm) { const lg = league[e.lm] || {}, mt = matches.find(z => z.leagueMonth === e.lm); const side = (lg.black || []).includes(meId) ? 'b' : (lg.white || []).includes(meId) ? 'w' : '';
          if (side && mt) res = mt.blackScore === mt.whiteScore ? '무' : ((mt.blackScore > mt.whiteScore) === (side === 'b') ? '승' : '패'); }
        return { name: e.name, went: ds ? (ds.attendees || []).includes(meId) : null, res }; }); });
    const co = {}; mine.forEach(s => att(s).forEach(id => { if (id !== meId) co[id] = (co[id] || 0) + 1; }));
    me.buddies = Object.entries(co).sort((x, y) => y[1] - x[1] || byId[x[0]].name.localeCompare(byId[y[0]].name, 'ko')).slice(0, 3).map(([id, v]) => ({ name: byId[id].name, v }));
    me.votesBy = { mvp: 0, growth: 0, thanks: 0 }; votes.forEach(v => { if (v.candidate_id === meId && me.votesBy[v.category] != null) me.votesBy[v.category]++; });
    { const pm = new Set(sess.filter(s => rkInPool(meP, s.date)).map(s => s.date.slice(0,7))); const dmo = new Set((meP.dormantMonths || []).filter(mo => pm.has(mo)));
      me.dormMonths = dmo.size; me.poolMonths = pm.size; me.dormRate = pm.size ? Math.round(dmo.size / pm.size * 1000) / 10 : null; }   // 랭킹 탭 '휴면율'과 같은 산식
    try { me.profile = await getProfile(meId); } catch(e){ me.profile = null; }   // 홈 '내 프로필'과 같은 내용(포지션·한마디·강점·약점)
    try { me.badges = await wrapBadges(meP, tb); } catch(e){ me.badges = null; }
    me.badgeGot = me.badges ? Object.values(me.badges).filter(b => b && b.got).length : null;
    // 홈 '내 프로필' 지표와 같은 구성 — 가입월·함께한 기간은 memberStats(탈퇴~재가입 공백 제외 규칙 포함)를 그대로 쓴다
    try { const st = await memberStats(meId, meP.joinDate); me.join = st.join || meP.joinDate || null; me.months = st.months; } catch(e){ me.join = meP.joinDate || null; me.months = null; }
    try { const w = computeWinStats(matches)[meId]; me.win = (w && w.played) ? Math.round((w.w + w.d * 0.5) / w.played * 100) : null; } catch(e){ me.win = null; }
    me.bestMonth = me.monthly.filter(x => x.mine).sort((x, y) => y.mine - x.mine || x.m - y.m)[0] || null;
    try { const el = rateElig.map(p => rateAll[p.id].rate); me.traits = wrapMyTraits(me, meP, sess, el.length ? el.reduce((x, y) => x + y, 0) / el.length : null); } catch(e){ me.traits = []; }
    try { let rides = []; try { rides = await fetchRides(); } catch(e){ rides = []; }
      const st = wrapAwardStats({ players, byId, sess, att, rateAll, eligIds: new Set(rateElig.map(p => p.id)), cnt, votes, awards, league, matches, lgRows, rides });
      const awAll = wrapAwardSpecial(wrapAwardPick(st.S, st.ctx), settings);
      me.award = awAll[meId] || null;
      if (isAdmin()) awardAll = st.S.map(x => Object.assign({ id: x.id, name: x.name }, awAll[x.id])).sort((x, y) => x.name.localeCompare(y.name, 'ko')); } catch(e){ me.award = null; }
  }

  // ── 한 해의 특징(2027-01-01 총괄 요청) — 기록에서 뚜렷하게 드러난 것만 문장으로 뽑는다. 기준에 못 미치면 그 줄은 내지 않는다(없는 특징을 지어내지 않게).
  //    풋살 기록만 쓴다(회식·야유회 같은 모임은 인원 규모가 달라 비교에서 뺀다) → '월별 평균 참석' 그래프(모든 일정)와 숫자가 조금 다를 수 있다.
  const traits = [];
  try {
    const n1 = s => att(s).length, r1 = v => Math.round(v * 10) / 10;
    const avgOf = (list, f) => list.length ? list.reduce((a, s) => a + (f || n1)(s), 0) / list.length : 0;
    const isF = id => capGender(byId[id]) === '여', nF = s => att(s).filter(isF).length;
    const fm = []; for (let m = 1; m <= 12; m++) { const mm = String(m).padStart(2, '0'), list = futsal.filter(s => s.date.slice(5,7) === mm); if (list.length >= 2) fm.push({ m, avg: avgOf(list), w: avgOf(list, nF) }); }
    const futTotal = futsal.reduce((a, s) => a + n1(s), 0);
    // ① 수요일 — 첫 수요일 풋살부터 마지막 수요일 풋살까지, 수요일 가운데 몇 번을 했나
    const wed = futsal.filter(s => new Date(s.date + 'T00:00').getDay() === 3);
    if (wed.length >= 20) {
      let all = 0; for (let t = new Date(wed[0].date + 'T00:00'), e = new Date(wed[wed.length - 1].date + 'T00:00'); t <= e; t.setDate(t.getDate() + 7)) all++;
      const fc = {}; futsal.forEach(s => att(s).forEach(id => { fc[id] = (fc[id] || 0) + 1; }));
      const half = Object.values(fc).filter(v => v >= futsal.length / 2).length;
      if (wed.length / all >= 0.9) traits.push({ k: 'wed', tag: '수요일 개근', t: '수요일을 지킨 해', s: `수요일 ${all}번 가운데 ${wed.length}번 풋살을 했어요.${half >= 5 ? ` 그 절반 이상을 나온 멤버가 ${half}명이에요.` : ''}` });
    }
    // ② 규모 — 첫 달과 가장 붐빈 달
    if (fm.length >= 6) {
      const first = fm[0], peak = fm.slice().sort((x, y) => y.avg - x.avg || x.m - y.m)[0];
      if (peak.m > first.m && first.avg > 0 && peak.avg >= first.avg * 1.3) { const dbl = peak.avg >= first.avg * 1.9;
        traits.push({ k: 'grow', tag: dbl ? '두 배 성장' : '규모 성장', t: dbl ? '두 배로 커진 해' : '점점 커진 해', s: `풋살 한 번에 모인 인원이 ${first.m}월 평균 ${r1(first.avg)}명에서 가장 붐빈 ${peak.m}월 ${r1(peak.avg)}명으로 늘었어요.` }); }
    }
    // ③ 리그 — 리그가 있던 달과 없던 달
    if (lgRows.length) {
      const lm = lgRows.map(r => r.m), inLg = s => lm.includes(Number(s.date.slice(5,7)));
      const a1 = futsal.filter(inLg), a0 = futsal.filter(s => !inLg(s));
      if (a1.length >= 3 && a0.length >= 3 && avgOf(a1) >= avgOf(a0) * 1.15) {
        const top3 = futsal.slice().sort((x, y) => n1(y) - n1(x)).slice(0, 3);
        const sc = lgRows.filter(r => r.score), bw = sc.filter(r => r.score.b > r.score.w).length, ww = sc.filter(r => r.score.w > r.score.b).length, dr = sc.length - bw - ww;
        const rec = sc.length >= 2 ? ` 리그 전적은 BLACK ${[bw ? bw + '승' : '', dr ? dr + '무' : '', ww ? ww + '패' : ''].filter(Boolean).join(' ')}.` : '';
        traits.push({ k: 'league', tag: '리그 효과', t: '리그가 불을 붙인 해', s: `리그가 있던 달(${lm.join(' · ')}월)엔 풋살 평균 ${r1(avgOf(a1))}명, 그 밖의 달엔 ${r1(avgOf(a0))}명이 나왔어요.${top3.length === 3 && top3.every(inLg) ? ' 가장 많이 모인 세 번도 모두 리그 달이었어요.' : ''}${rec}` });
      }
    }
    // ④ 새 멤버 — 합류 인원과, 하반기 풋살 참석에서 차지한 몫
    if (newbies.length >= 3) {
      const isNew = id => wrapIsNew(byId[id]), h2 = futsal.filter(s => s.date.slice(5,7) >= '07');
      const h2All = h2.reduce((a, s) => a + n1(s), 0), h2New = h2.reduce((a, s) => a + att(s).filter(isNew).length, 0), share = h2All ? Math.round(h2New / h2All * 100) : 0;
      const nowN = players.filter(p => (p.status || 'active') !== 'former').length;
      traits.push({ k: 'new', tag: `새 멤버 ${newbies.length}명`, t: share >= 10 ? '새 얼굴이 자리 잡은 해' : '새 얼굴이 늘어난 해', s: `지금 회원 ${nowN}명 가운데 ${newbies.length}명이 올해 합류했어요.${share >= 10 ? ` 하반기 풋살 참석의 ${share}%가 새 멤버였어요.` : ''}` });
    }
    // ⑤ 여자 회원 — 한 번에 나온 인원의 변화와 전체 참석에서의 몫
    if (fm.length >= 6 && futTotal) {
      const first = fm[0], peak = fm.slice().sort((x, y) => y.w - x.w || x.m - y.m)[0], share = Math.round(futsal.reduce((a, s) => a + nF(s), 0) / futTotal * 100);
      if (peak.m > first.m && first.w > 0 && peak.w >= first.w * 1.5 && share >= 15)
        traits.push({ k: 'women', tag: '여자 회원 증가', t: '여자 회원이 늘어난 해', s: `풋살 한 번에 나온 여자 회원이 ${first.m}월 평균 ${r1(first.w)}명에서 ${peak.m}월 ${r1(peak.w)}명으로 늘었어요. 올해 풋살 참석의 ${share}%가 여자 회원이었어요.` });
    }
  } catch(e){}

  _wrapData = { traits, awardAll, nSess: sess.length, nFutsal: futsal.length, first: sess[0] ? sess[0].date : null, last: sess.length ? sess[sess.length-1].date : null,
    totalAtt, avg: sess.length ? Math.round(totalAtt / sess.length) : 0, uniq: Object.keys(cnt).length, guests: sess.reduce((a,s) => a + (Number(s.guests) || 0), 0),
    maxS: maxS ? { date: maxS.date, n: att(maxS).length } : null, months, newbies, topRate, rateMin,
    awards, yearTop, lgRows, friendlies, timeline, firsts, me, nameOf: id => (byId[id] || {}).name || '' };
  return _wrapData;
}

/* ---------- 나의 결산 '나의 2026년은 이런 해' (2027-01-01 총괄: 특징은 회원마다 자기 기록을 분석해서) ----------
   내 기록에서 뚜렷하게 드러난 것만 골라 최대 4줄. 기준에 못 미치는 줄은 내지 않고, 깎아내리는 표현은 쓰지 않는다
   (출석이 적은 회원에게 '평균보다 낮아요' 같은 줄을 만들지 않는다). 점수가 높은 것부터 보여 준다.
   me 는 wrapLoad 가 만든 내 기록, sess 는 결산 기간의 모든 모임, clubAvg 는 출석 순위가 매겨진 회원들의 평균 출석률. */
function wrapJosa(word, withJong, noJong){ const h = wrapHan(String(word || '').slice(-1)); return h ? (h.jong ? withJong : noJong) : `${withJong}(${noJong})`; }
function wrapMyTraits(me, meP, sess, clubAvg){
  const out = [], add = (score, k, t, s) => out.push({ score, k, t, s }), r0 = v => Math.round(v);
  // ① 합류
  if (me.isNew) add(95, 'new', '싸커피에 합류한 해', !me.count ? `${me.isNew}월에 합류했어요.`   // 합류 뒤 참석이 적으면 '몇 번 가운데'를 붙이지 않는다
    : me.count * 2 >= me.counted ? `${me.isNew}월에 합류해서 모임 ${me.counted}번 가운데 ${me.count}번 나왔어요.` : `${me.isNew}월에 합류해서 ${me.count}번 함께했어요.`);
  if (me.retM) add(93, 'ret', '싸커피로 돌아온 해', me.retAtt >= 3 ? `${me.retM}월에 돌아와서 ${me.retAtt}번 함께했어요.` : `${me.retM}월에 돌아왔어요.`);
  // ② 출석 — 절반 이상 나온 회원에게만
  if (me.rate != null && me.counted >= 8 && me.rate >= 50) {
    const diff = clubAvg != null ? r0(me.rate) - r0(clubAvg) : 0;
    const t = me.rate >= 90 ? '거의 빠지지 않은 해' : me.rate >= 75 ? '꾸준히 자리를 지킨 해' : '절반 이상 함께한 해';
    add(me.rate >= 90 ? 90 : me.rate >= 75 ? 75 : 55, 'att', t, `집계된 모임 ${me.counted}번 가운데 ${me.count}번 나왔어요(${r0(me.rate)}%).${me.rank && me.rank <= 10 ? ` 출석률 ${me.rank}위예요.` : ''}${diff >= 5 ? ` 회원 평균(${r0(clubAvg)}%)보다 ${diff}%p 높아요.` : ''}`);
  }
  // ③ 흐름 — 상반기와 하반기
  { const h1 = rkAtt(meP, sess.filter(x => x.date.slice(5,7) <= '06')), h2 = rkAtt(meP, sess.filter(x => x.date.slice(5,7) >= '07'));
    if (h1.counted >= 6 && h2.counted >= 6) { const a = r0(h1.rate), b = r0(h2.rate), df = b - a;
      if (df >= 15) add(60 + Math.min(20, df / 2), 'up', '하반기에 더 자주 나온 해', `출석률이 상반기 ${a}%에서 하반기 ${b}%로 올랐어요.`);
      else if (df <= -15) add(60 + Math.min(20, -df / 2), 'down', '상반기에 더 뜨거웠던 해', `출석률이 상반기 ${a}%, 하반기 ${b}%였어요.`); } }
  // ④ 한 번도 안 빠진 달 — 출석이 아주 높은 회원은 ②와 겹치므로 뺀다
  if (me.rate != null && me.rate < 90) { const full = [];
    for (let m = 1; m <= 12; m++) { const mm = String(m).padStart(2, '0'), r = rkAtt(meP, sess.filter(x => x.date.slice(5,7) === mm)); if (r.counted >= 2 && r.attended === r.counted) full.push(m); }
    if (full.length >= 3) add(58 + full.length, 'full', `한 번도 안 빠진 달이 ${full.length}번 있던 해`, `${full.join(' · ')}월엔 그달 모임에 모두 나왔어요.`); }
  // ⑤ 수상 · 받은 표
  if (me.wins && me.wins.length) add(88, 'win', '동료들이 알아본 해', `투표 1위 — ${me.wins.slice(0, 3).join(' · ')}${me.wins.length > 3 ? ` 등 ${me.wins.length}번` : ''}. 올해 받은 표는 모두 ${me.votes}표예요.`);
  else if (me.votes >= 5) { const vb = me.votesBy || {}, cats = [['thanks', '감사', '고마운 사람으로 꼽힌 해'], ['growth', '성장', '성장을 인정받은 해'], ['mvp', '이달의 선수', '이달의 선수 후보로 꼽힌 해']];
    const top = cats.slice().sort((x, y) => (vb[y[0]] || 0) - (vb[x[0]] || 0))[0], n = vb[top[0]] || 0;
    if (n * 2 >= me.votes) add(66, 'vote', top[2], `받은 ${me.votes}표 가운데 ${n}표가 '${top[1]}' 부문이에요.`);
    else add(50, 'vote', '동료들의 표를 받은 해', `올해 ${me.votes}표를 받았어요.`); }
  // ⑥ 리그
  { const lg = [].concat(...(me.monthly || []).map(x => x.events || [])).filter(e => e.res), w = lg.filter(e => e.res === '승').length, dr = lg.filter(e => e.res === '무').length, l = lg.filter(e => e.res === '패').length;
    if (lg.length >= 2) { const rec = [w ? w + '승' : '', dr ? dr + '무' : '', l ? l + '패' : ''].filter(Boolean).join(' ');
      add(!l && w ? 72 : 52, 'league', !l && w ? '리그에서 지지 않은 해' : `리그를 ${lg.length}번 뛴 해`, l > w ? `팀 리그 ${lg.length}번에 나섰어요.` : `팀 리그 ${lg.length}번에서 ${rec}.`); } }   // 진 경기가 더 많으면 전적은 적지 않는다
  // ⑦ 풋살 밖 모임
  { const evAll = sess.filter(x => (x.type || '풋살') !== '풋살').length;
    if (evAll >= 3 && me.events >= 3) add(50 + me.events, 'event', '풋살 밖에서도 함께한 해', `회식 · 야유회 같은 모임 ${evAll}번 가운데 ${me.events}번 함께했어요.`); }
  // ⑧ 가장 자주 함께 뛴 멤버
  if (me.buddies && me.buddies[0] && me.buddies[0].v >= 12) { const b0 = me.buddies[0];
    add(46, 'buddy', `${b0.name}${wrapJosa(b0.name, '과', '와')} 가장 많이 뛴 해`, `내가 나온 ${me.total}번 가운데 ${b0.v}번을 같이 뛰었어요.`); }
  // ⑨ 쉬어 간 달
  if (me.dormMonths >= 2 && me.count >= 5) add(42, 'rest', '쉬어 가며 이어 간 해', `${me.dormMonths}달은 쉬었고, 그 밖의 달엔 모임 ${me.counted}번 가운데 ${me.count}번 함께했어요.`);
  if (!out.length && me.total > 0) add(1, 'base', '싸커피와 함께한 해', `올해 모임에 ${me.total}번 함께했어요.`);
  return out.sort((x, y) => y.score - x.score).slice(0, 4);
}

/* ---------- 상장 — 회원마다 상 하나(2027-01-02 총괄: "상장을 하나씩 준다고 생각하고, 출석 1등은 올해의 출석왕") ----------
   모든 회원의 기록을 같은 기준으로 놓고 본다.
   · '왕' 상: 어떤 기록에서 1등인 사람에게 준다(동률 2명까지 공동, 3명 이상이면 왕을 뽑지 않는다). 여러 개 1등이면 아래 순서에서
     가장 앞의 것이 상 이름이 되고 나머지는 '겸'으로 붙는다. 1등이 아닌 사람에게 왕 이름을 넘기지 않는다.
   · 그 밖의 회원: 자기 기록에서 가장 두드러진 것 하나로 상을 정한다(점수가 가장 높은 후보). 모두 칭찬하는 상만 있다.
   · 상 이름 아래 한 줄(tag)은 이름 없는 '축구 캐릭터'로(2027-01-03 총괄): 두 개의 심장 · 슈퍼 루키 · 즉시 전력감 · 슈퍼 서브 … 실존 인물 · 밈 이름은 쓰지 않는다.
   · 달과 묶인 상은 이름에 그 달을 적는다(2027-01-02 총괄): '7월의 성장상', '2·7·9·12월 개근상', '10월의 새싹상', '6월 리그 감독상'.
   · 새 멤버(2027-01-02 총괄): 합류한 지 석 달 안쪽(앱의 '신규' 기준과 같다)만 새싹 · 기대주 — 2번 이하로 나왔으면 '새싹상', 3번 이상이면 '기대주상'(2027-01-03 총괄: 기대주가 더 쳐주는 느낌). 잘 적응한 새 멤버는 '폭풍 적응상', 복귀 회원은 '컴백상'.
   S = 회원별 기록(wrapAwardStats 가 만든다), ctx = { nSess, evAll, lgAll }.
   돌려주는 값 = { 회원 id: { k, title, tag, cite, also:[겸하는 상 이름], tk } } — tk 는 같은 내용을 담은 '특징' 줄의 종류(겹쳐 보이지 않게). */
function wrapAwardPick(S, ctx){
  const r0 = v => Math.round(v), out = {};
  const top = (list, val, min, maxTie) => { let mx = -Infinity; list.forEach(x => { const v = val(x); if (v != null && v > mx) mx = v; });
    if (!(mx >= min)) return []; const w = list.filter(x => val(x) === mx); return w.length <= (maxTie || 2) ? w.map(x => x.id) : []; };
  const df = x => (x.h1 != null && x.h2 != null) ? r0(x.h2) - r0(x.h1) : null;
  const attC = x => `집계된 모임 ${x.counted}번 가운데 ${x.att}번`;
  const kings = [
    ['k-att',    '올해의 출석왕',   '수요일의 주인',                top(S.filter(x => x.elig), x => x.rate, 50), x => `${attC(x)}을 나와 출석률 1위(${r0(x.rate)}%)에 올랐기에`, 'att'],
    ['k-vote',   '올해의 득표왕',   '모두의 원픽',                  top(S, x => x.votes, 5), x => `동료들에게 가장 많은 ${x.votes}표를 받았기에`, 'win'],
    ['k-mvp',    '올해의 선수상',   '싸커피의 에이스',          top(S, x => x.vb.mvp || 0, 3), x => `'이달의 선수' 부문에서 가장 많은 ${x.vb.mvp}표를 받았기에`, 'win'],
    ['k-thanks', '올해의 감사상',   '싸커피의 언성 히어로', top(S, x => x.vb.thanks || 0, 3), x => `'감사' 부문에서 가장 많은 ${x.vb.thanks}표를 받았기에`, 'win'],
    ['k-growth', '올해의 성장상',   '포텐 폭발',                top(S, x => x.vb.growth || 0, 3), x => `'성장' 부문에서 가장 많은 ${x.vb.growth}표를 받았기에`, 'win'],
    ['k-iron',   '올해의 철인상',   '두 개의 심장',            top(S, x => x.total, 10), x => `모임 ${ctx.nSess}번 가운데 가장 많은 ${x.total}번을 함께했기에`, 'att'],
    ['k-rookie', '올해의 신인상',   '슈퍼 루키',               top(S.filter(x => x.newM), x => x.att, 3), x => `${x.newM}월에 합류해 새 멤버 가운데 가장 많은 ${x.att}번을 나왔기에`, 'new'],
    ['k-surge',  '올해의 역주행상', '후반전의 사나이',           top(S, df, 15), x => `출석률을 상반기 ${r0(x.h1)}%에서 하반기 ${r0(x.h2)}%로 가장 크게 끌어올렸기에`, 'up'],
    ['k-full',   '올해의 개근왕',   '풀타임의 달인',          top(S, x => x.full.length, 3), x => `가장 많은 ${x.full.length}달(${x.full.join(' · ')}월) 동안 그달 모임에 한 번도 빠지지 않았기에`, 'full'],
    ['k-drive',  '올해의 카풀왕',   '싸커피 공식 기사님',           top(S, x => x.drive || 0, 5), x => `카풀 운전대를 가장 많은 ${x.drive}번 잡아 동료들의 발이 되어 주었기에`, 'drive'],
    ['k-event',  '올해의 모임왕',   '풋살장 밖에서도 주전',         top(S, x => x.ev, 3), x => `회식 · 야유회 같은 모임 ${ctx.evAll}번 가운데 ${x.ev}번을 함께해 가장 많이 어울렸기에`, 'event'],
    ['k-buddy',  '올해의 단짝상',   '환상의 투톱',               top(S, x => x.buddy ? x.buddy.v : 0, 12), x => `${x.buddy.name}${wrapJosa(x.buddy.name, '과', '와')} ${x.buddy.v}번을 함께 뛰어 올해 가장 자주 같이 뛴 짝이 되었기에`, 'buddy'],
  ];
  const WIN = { '이달의 선수': ['선수상', '에이스'], '성장': ['성장상', '포텐 폭발'], '감사': ['감사상', '언성 히어로'] };
  S.forEach(x => {
    const held = kings.filter(kg => kg[3].includes(x.id));
    if (held.length) { const kg = held[0], co = kg[3].length > 1 && kg[0] !== 'k-buddy';
      out[x.id] = { k: kg[0], title: kg[1] + (co ? ' (공동)' : ''), tag: kg[2], cite: kg[4](x), also: held.slice(1).map(h => h[1]), tk: kg[5] }; return; }
    const c = [], add = (score, k, title, tag, cite, tk) => c.push({ score, k, title, tag, cite, also: [], tk });
    const d = df(x), vb = x.vb || {}, wl = x.wins.map(w => `${w.m}월 ${w.l}`);
    // 출석
    if (x.elig && x.rate >= 75) add(70 + (x.rate - 75), 'att', '수요일 지킴이상', '부동의 주전', `${attC(x)}(${r0(x.rate)}%)을 나와 자리를 든든히 지켰기에`, 'att');
    if (x.summer && x.summer.c >= 6 && x.summer.a === x.summer.c) add(82, 'season', '한여름 개근상', '폭염 속 풀타임', `7 · 8월 모임 ${x.summer.c}번에 한 번도 빠지지 않았기에`, 'full');
    if (x.winter && x.winter.c >= 6 && x.winter.a === x.winter.c) add(82, 'season', '한겨울 개근상', '한파 속 풀타임', `1 · 2 · 12월 모임 ${x.winter.c}번에 한 번도 빠지지 않았기에`, 'full');
    if (x.full.length >= 3) add(Math.min(81, 55 + 4 * x.full.length), 'full', x.full.length <= 4 ? `${x.full.join('·')}월 개근상` : `${x.full.length}달 개근상`, `${x.full.length}달 풀타임`, `${x.full.length}달(${x.full.join(' · ')}월) 동안 그달 모임에 한 번도 빠지지 않았기에`, 'full');
    if (d != null && d >= 15) add(Math.min(80, 55 + d / 2), 'up', '하반기 질주상', '뒷심의 달인', `출석률을 상반기 ${r0(x.h1)}%에서 하반기 ${r0(x.h2)}%로 끌어올렸기에`, 'up');
    if (d != null && d <= -15) add(Math.min(70, 50 - d / 3), 'down', '상반기 불꽃상', '전반전의 사나이', `상반기 출석률 ${r0(x.h1)}%로 한 해의 시작을 뜨겁게 달궜기에`, 'down');
    if (x.elig && x.rate >= 50 && x.rate < 75) add(45 + (x.rate - 50) / 2, 'att', '든든상', '팀의 살림꾼', `${attC(x)}(${r0(x.rate)}%), 절반 이상을 함께했기에`, 'att');
    // 투표 — 그달 1위를 한 회원은 상 이름에 그 달을 적는다
    if (x.wins.length === 1) { const w = x.wins[0], n = WIN[w.l] || [w.l + '상', '주인공']; add(80, 'win', `${w.m}월의 ${n[0]}`, `${w.m}월의 ${n[1]}`, `${w.m}월 '${w.l}' 투표에서 1위에 올랐기에`, 'win'); }
    else if (x.wins.length > 1) add(84, 'win', `월간 ${x.wins.length}관왕상`, '트로피 수집가', `${wl.slice(0, 4).join(' · ')}${wl.length > 4 ? ' 등' : ''} 투표에서 1위에 올랐기에`, 'win');
    else if (x.votes >= 5) { const cats = [['thanks', '감사', '고마운 사람상', '궂은일 해결사', '고마움을 많이 받았기에'], ['growth', '성장', '쑥쑥 성장상', '물오른 폼', '달라진 모습을 보여 주었기에'], ['mvp', '이달의 선수', '단골 후보상', '시상식 단골 손님', '꾸준히 후보에 올랐기에']];
      const t = cats.slice().sort((a, b) => (vb[b[0]] || 0) - (vb[a[0]] || 0))[0], n = vb[t[0]] || 0;
      if (n * 2 >= x.votes) add(Math.min(78, 60 + x.votes), 'vote', t[2], t[3], `받은 ${x.votes}표 가운데 ${n}표가 '${t[1]}' 부문일 만큼 ${t[4]}`, 'vote');
      else add(Math.min(70, 52 + x.votes), 'vote', '동료들의 한 표상', '숨은 인기 스타', `동료들에게 ${x.votes}표를 고루 받았기에`, 'vote'); }
    // 새 멤버 · 복귀
    if (x.newM && x.counted >= 8 && x.rate >= 60) add(70 + (x.rate - 60) / 2, 'adapt', '폭풍 적응상', '즉시 전력감', `${x.newM}월에 합류해 그 뒤 모임 ${x.counted}번 가운데 ${x.att}번(${r0(x.rate)}%)을 나오며 빠르게 자리를 잡았기에`, 'new');
    if (x.newM && x.fresh) { if (x.att >= 3) add(68, 'new', `${Number(WRAP_YEAR) + 1} 기대주상`, '특급 유망주', `${x.newM}월에 합류해 벌써 ${x.att}번을 함께하며 ${Number(WRAP_YEAR) + 1}년을 기대하게 했기에`, 'new');
      else add(68, 'new', `${x.newM}월의 새싹상`, '따끈따끈한 영입생', `${x.newM}월에 싸커피의 새 식구가 되어 이제 막 싹을 틔웠기에`, 'new'); }
    if (x.ret) add(86, 'ret', `${x.ret.m}월의 컴백상`, '돌아온 에이스', x.ret.att >= 3 ? `${x.ret.m}월에 돌아와 ${x.ret.att}번을 함께하며 다시 자리를 잡았기에` : `${x.ret.m}월에 싸커피로 돌아왔기에`, 'ret');
    // 리그 · 모임 · 카풀 · 단짝
    if (x.cap && x.cap.length) { const cp = x.cap[0]; add(76, 'cap', `${x.cap.map(v => v.m).join('·')}월 리그 감독상`, cp.won ? '명장' : '지략가', `${cp.m}월 팀 리그에서 ${cp.side} 감독을 맡아 ${cp.won ? '팀을 승리로 이끌었기에' : '팀을 이끌었기에'}`, 'league'); }
    if (x.lg.n >= 2 && x.lg.w && !x.lg.l) add(66, 'league', '리그 불패상', '승리 요정', `팀 리그 ${x.lg.n}번에서 ${x.lg.w}승${x.lg.d ? ` ${x.lg.d}무` : ''}로 한 번도 지지 않았기에`, 'league');
    else if (ctx.lgAll >= 2 && x.lg.n === ctx.lgAll) add(48, 'league', '리그 개근상', '리그 전 경기 출전', `올해 열린 팀 리그 ${ctx.lgAll}번에 모두 나섰기에`, 'league');
    if (x.drive >= 5) add(72, 'drive', '든든한 운전대상', '믿고 타는 차', `카풀 운전대를 ${x.drive}번 잡아 동료들의 발이 되어 주었기에`, 'drive');
    if (x.ev >= 3) add(Math.min(75, 50 + 5 * x.ev), 'event', '분위기 메이커상', '회식 MVP', `회식 · 야유회 같은 모임 ${ctx.evAll}번 가운데 ${x.ev}번을 함께했기에`, 'event');
    if (x.buddy && x.buddy.v >= 12) add(Math.min(58, 40 + x.buddy.v / 2), 'buddy', '찰떡 호흡상', '원투 패스 파트너', `${x.buddy.name}${wrapJosa(x.buddy.name, '과', '와')} ${x.buddy.v}번을 함께 뛰며 호흡을 맞췄기에`, 'buddy');
    if (x.dorm >= 2 && x.att >= 5) add(44, 'rest', '재충전상', '슈퍼 서브', `${x.dorm}달을 쉬고도 ${x.att}번을 함께하며 발걸음을 이어 갔기에`, 'rest');
    if (!c.length) add(1, 'base', x.total ? '반가운 얼굴상' : '기다림상', x.total ? '히든 카드' : '복귀가 기다려지는 선수', x.total ? `올해 싸커피 모임에 ${x.total}번 함께했기에` : `${Number(WRAP_YEAR) + 1}년에 다시 함께 뛸 날을 기다리기에`, 'base');
    out[x.id] = c.sort((a, b) => b.score - a.score)[0];
  });
  return out;
}
// 상장에서 크게 보이는 줄(head)과 그 아래 줄(sub). 기록으로 정해진 상은 캐릭터(tag)를 크게, 상 이름을 그 아래에(2027-01-03 총괄: 캐릭터를 메인으로).
// 총괄이 직접 준 특별상은 상 이름이 곧 주인공이라 그대로 상 이름을 크게 둔다.
function wrapAwardFace(aw){
  if (!aw) return { head: '', sub: '' };
  return (aw.special || !aw.tag) ? { head: aw.title, sub: aw.tag || '' } : { head: aw.tag, sub: aw.title };
}
// 특별상 — 기록으로는 알 수 없는 일(부상 · 경사 등)로 총괄이 직접 주는 상. current.wrapAwards[연도][회원 id] = { title, tag, cite }.
// 개인 사정이 담기므로 코드가 아니라 설정에 두고, 나의 결산 아래 '총괄 전용'에서 넣고 지운다(2027-01-02 총괄).
// 특별상이 상 이름이 되고, 그 회원이 기록으로 받은 '왕' 상이 있으면 '겸'으로 남긴다.
function wrapAwardSpecial(awAll, settings){
  const sp = ((settings && settings.wrapAwards) || {})[WRAP_YEAR] || {};
  Object.keys(sp).forEach(id => { const v = sp[id], cur = awAll[id]; if (!cur || !v || typeof v.title !== 'string' || !v.title.trim() || typeof v.cite !== 'string' || !v.cite.trim()) return;
    awAll[id] = { k: 'special', title: v.title.trim().slice(0, 24), tag: String(v.tag || '').trim().slice(0, 30), cite: v.cite.trim().slice(0, 90), also: cur.k.indexOf('k-') === 0 ? [cur.title].concat(cur.also) : [], tk: null, special: true, auto: cur.title }; });
  return awAll;
}
// 총괄 전용 — 특별상 넣기 · 지우기
async function wrapSpSave(){
  if (!isAdmin()) return; const g = id => (document.getElementById(id) || {}).value || '';
  const who = Number(g('wrSpWho')), title = g('wrSpTitle').trim(), tag = g('wrSpTag').trim(), cite = g('wrSpCite').trim();
  if (!who) { toast('회원을 골라 주세요'); return; } if (!title || !cite) { toast('상 이름과 문구를 적어 주세요'); return; }
  const cur = (await fetchSettings()) || {}, all = Object.assign({}, cur.wrapAwards || {}), yr = Object.assign({}, all[WRAP_YEAR] || {});
  yr[who] = { title: title.slice(0, 24), tag: tag.slice(0, 30), cite: cite.slice(0, 90) }; all[WRAP_YEAR] = yr;
  if (!(await saveSettings({ wrapAwards: all }))) return;
  _wrapData = null; _wrapFiles = {}; toast('특별상을 저장했어요'); await rerender(renderWrap);
}
async function wrapSpDel(id){
  if (!isAdmin()) return;
  const cur = (await fetchSettings()) || {}, all = Object.assign({}, cur.wrapAwards || {}), yr = Object.assign({}, all[WRAP_YEAR] || {});
  if (!yr[id]) return; if (!confirm('이 특별상을 지울까요? 기록으로 정해진 상으로 돌아가요.')) return;
  delete yr[id]; all[WRAP_YEAR] = yr;
  if (!(await saveSettings({ wrapAwards: all }))) return;
  _wrapData = null; _wrapFiles = {}; toast('특별상을 지웠어요'); await rerender(renderWrap);
}
function wrapSpPick(){   // 회원을 고르면, 이미 준 특별상이 있을 때 그 내용을 채워 고칠 수 있게
  const d = _wrapData, id = Number((document.getElementById('wrSpWho') || {}).value), a = d && d.awardAll ? d.awardAll.find(x => x.id === id) : null;
  const set = (k, v) => { const el = document.getElementById(k); if (el) el.value = v; };
  set('wrSpTitle', a && a.special ? a.title : ''); set('wrSpTag', a && a.special ? a.tag : ''); set('wrSpCite', a && a.special ? a.cite : '');
  const h = document.getElementById('wrSpNow'); if (h) h.textContent = a ? (a.special ? `지금: ${a.title} (특별상 · 기록으로는 ${a.auto})` : `지금: ${a.title} (기록으로 정해진 상)`) : '';
}
// 회원별 기록 모으기 — wrapLoad 가 이미 계산한 값(출석률 · 순위 대상 · 투표 · 리그)을 그대로 받아 쓴다(기준이 갈리지 않게)
function wrapAwardStats(b){
  const { players, byId, sess, att, rateAll, eligIds, cnt, votes, awards, league, matches, lgRows, rides } = b;
  const inM = list => sess.filter(x => list.includes(x.date.slice(5,7)));
  const h1s = sess.filter(x => x.date.slice(5,7) <= '06'), h2s = sess.filter(x => x.date.slice(5,7) >= '07'), evs = sess.filter(x => (x.type || '풋살') !== '풋살'), sum = inM(['07', '08']), win = inM(['01', '02', '12']);
  const byMonth = {}; sess.forEach(x => { (byMonth[x.date.slice(5,7)] = byMonth[x.date.slice(5,7)] || []).push(x); });
  const pair = {}; sess.forEach(s => { const a = att(s); for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) { const k = a[i] < a[j] ? a[i] + '|' + a[j] : a[j] + '|' + a[i]; pair[k] = (pair[k] || 0) + 1; } });
  const best = {}; Object.keys(pair).forEach(k => { const ids = k.split('|').map(Number), v = pair[k];
    [[ids[0], ids[1]], [ids[1], ids[0]]].forEach(([x, y]) => { const cur = best[x]; if (!cur || v > cur.v || (v === cur.v && byId[y].name.localeCompare(byId[cur.id].name, 'ko') < 0)) best[x] = { id: y, v }; }); });
  const lgPlayed = lgRows.filter(r => r.score);
  const list = players.filter(p => (p.status || 'active') !== 'former');
  // 카풀 — 운전자는 손으로 적은 이름이라, 별명표(DRIVER_ALIAS) → 전체 이름 → 성을 뺀 이름(그 이름이 한 명뿐일 때만) 순으로 회원을 찾는다
  const drive = {}; { const alias = (typeof DRIVER_ALIAS !== 'undefined') ? DRIVER_ALIAS : {}, given = {};
    list.forEach(p => { if (p.name.length >= 3) { const g = p.name.slice(1); (given[g] = given[g] || []).push(p.id); } });
    (rides || []).forEach(r => { const dt = r.date || ''; if (dt.slice(0,4) !== WRAP_YEAR || dt > WRAP_CUT) return; let dv = String(r.driver || '').trim(); dv = alias[dv] || dv; if (!dv) return;
      const p = list.find(v => v.name === dv), id = p ? p.id : ((given[dv] || []).length === 1 ? given[dv][0] : null); if (id != null) drive[id] = (drive[id] || 0) + 1; }); }
  const freshMonth = `${WRAP_CUT.slice(0,7)}`;
  const S = list.map(p => { const id = p.id, ra = rateAll[id];
    const a = rkAtt(p, h1s), z = rkAtt(p, h2s), su = rkAtt(p, sum), wi = rkAtt(p, win), full = [];
    Object.keys(byMonth).sort().forEach(mm => { const r = rkAtt(p, byMonth[mm]); if (r.counted >= 2 && r.attended === r.counted) full.push(Number(mm)); });
    const vb = { mvp: 0, growth: 0, thanks: 0 }; let vn = 0; votes.forEach(v => { if (v.candidate_id !== id) return; vn++; if (vb[v.category] != null) vb[v.category]++; });
    const wins = []; awards.forEach(aw => [['mvp', '이달의 선수'], ['growth', '성장'], ['thanks', '감사']].forEach(([c, l]) => { if (aw[c].includes(id)) wins.push({ m: aw.m, l }); }));
    const lg = { n: 0, w: 0, d: 0, l: 0 }, cap = []; lgPlayed.forEach(r => { const t = league[`${WRAP_YEAR}-${String(r.m).padStart(2, '0')}`] || {}, side = (t.black || []).includes(id) ? 'b' : (t.white || []).includes(id) ? 'w' : ''; if (!side) return;
      const res = r.score.b === r.score.w ? 'd' : ((r.score.b > r.score.w) === (side === 'b') ? 'w' : 'l'); lg.n++; lg[res]++;
      if ((t.captains || []).includes(id)) cap.push({ m: r.m, side: side === 'b' ? 'BLACK' : 'WHITE', won: res === 'w' }); });
    const pm = new Set(sess.filter(x => rkInPool(p, x.date)).map(x => x.date.slice(0,7))), dorm = (p.dormantMonths || []).filter(mo => pm.has(mo)).length;
    const rd = wrapRetDate(p), newM = wrapIsNew(p) ? Number(p.joinDate.slice(5,7)) : null;
    const bd = best[id] ? { name: byId[best[id].id].name, v: best[id].v } : null;
    return { id, name: p.name, elig: eligIds.has(id), rate: ra.rate, att: ra.attended, counted: ra.counted, total: cnt[id] || 0, ev: evs.filter(x => att(x).includes(id)).length, votes: vn, vb, wins,
      h1: a.counted >= 6 ? a.rate : null, h2: z.counted >= 6 ? z.rate : null, full, summer: { c: su.counted, a: su.attended }, winter: { c: wi.counted, a: wi.attended },
      newM, fresh: !!(newM && typeof isNewMember === 'function' && isNewMember(p, freshMonth)), ret: rd ? { m: Number(rd.slice(5,7)), att: sess.filter(x => x.date >= rd && att(x).includes(id)).length } : null,
      lg, cap, drive: drive[id] || 0, buddy: bd, dorm }; });
  return { S, ctx: { nSess: sess.length, evAll: evs.length, lgAll: lgPlayed.length } };
}

// 결산 연도의 뱃지 — member.js badgeCompute/badgeComputeFull 과 같은 규칙이되, 연도(WRAP_YEAR)와 기준일(WRAP_CUT)을 고정한다
// (badgeCompute 는 '올해'를 쓰므로 1월에 결산을 열면 새해 뱃지가 나온다)
async function wrapBadges(tp, tb){
  const Y = Number(WRAP_YEAR), all = (tb.sessions || []).filter(s => s.date && s.date <= WRAP_CUT);
  const S = all.filter(s => s.date.startsWith(WRAP_YEAR)), has = s => Array.isArray(s.attendees) && s.attendees.includes(tp.id), mo = s => Number(s.date.slice(5,7));
  const n = f => S.filter(s => f(s) && has(s)).length, mk = (cnt, need) => ({ n: cnt, need, got: cnt >= need });
  const b = {
    summer: mk(n(s => mo(s) === 7 || mo(s) === 8), 3),
    winter: mk(all.filter(s => (s.date.startsWith(`${Y-1}-12`) || s.date.startsWith(`${Y}-01`)) && has(s)).length, 3),
    league: mk(n(s => [3,5,9,11].includes(mo(s)) && (s.type || '풋살') === '풋살'), 3),
    soccer: mk(n(s => s.type === '축구'), 1), dinner: mk(n(s => s.type === '회식'), 1), outing: mk(n(s => s.type === '야유회'), 1),
    day: mk(n(s => ((s.notes || '') + ' ' + (s.label || '') + ' ' + (s.type || '')).replace(/\s/g, '').includes('싸커피데이')), 1) };
  let drv = 0;
  try { const rides = await fetchRides(); const alias = (typeof DRIVER_ALIAS !== 'undefined') ? DRIVER_ALIAS : {}; const given = tp.name.length >= 2 ? tp.name.slice(1) : tp.name;
    rides.forEach(r => { const dt = r.date || ''; if (dt.slice(0,4) !== WRAP_YEAR || dt > WRAP_CUT) return; let dv = (r.driver || '').trim(); dv = alias[dv] || dv; if (dv === tp.name || dv === given) drv++; }); } catch(e){}
  b.driver = mk(drv, 5);
  return b;
}
const _wrMD = d => d ? `${Number(d.slice(5,7))}월 ${Number(d.slice(8,10))}일` : '';

async function renderWrap(){
  const el = document.getElementById('wrapContent'); if (!el) return;
  if (!el.innerHTML.trim()) el.innerHTML = `<div class="empty">불러오는 중...</div>`;
  let d = null; try { d = await wrapLoad(); } catch(e){}
  if (!d || !d.nSess) { el.innerHTML = `<div class="card"><div class="empty">결산 기록을 불러오지 못했어요.</div></div>`; return; }
  const names = ids => ids.length ? ids.map(id => esc(d.nameOf(id))).join(' · ') : '<span class="wr-dim">—</span>';
  const maxAvg = Math.max(1, ...d.months.map(x => x.avg));
  const me = d.me;
  let html = `
    <div class="wr-hero">
      <div class="wr-year">${WRAP_YEAR}</div>
      <div class="wr-title">싸커피 결산</div>
    </div>`;
  // 탭: 전체 결산 / 나의 결산 (로그인한 회원에게 기록이 있을 때만 '나의 결산')
  if (!me && _wrapTab === 'me') _wrapTab = 'all';
  const showAll = _wrapTab === 'all';
  const secs = [d.traits.length ? ['trait', '특징'] : null, ['num', '숫자'], d.firsts.length ? ['first', '시작'] : null, ['att', '출석'], d.timeline.length ? ['events', '이벤트'] : null, d.awards.length ? ['awards', '수상'] : null, (d.lgRows.length || d.friendlies.length) ? ['league', '리그'] : null, d.newbies.length ? ['new', '새 멤버'] : null, ['share', '공유']].filter(Boolean);
  // 나의 결산 섹션 칩 — 아래 meHtml 의 섹션 노출 조건과 같게 맞춘다
  const secsMe = me ? [['mcard', '기록'], me.award ? ['maward', '상장'] : ((me.traits && me.traits.length) ? ['mtrait', '특징'] : null), me.count ? ['myear', '한 해'] : null, (me.badges && typeof BADGE_DEFS !== 'undefined') ? ['mbadge', '뱃지'] : null, (me.count || me.total) ? ['mmonth', '월별'] : null, (me.votes || me.wins.length) ? ['mvote', '받은 표'] : null, ['mshare', '공유'], (isAdmin() && d.awardAll && d.awardAll.length) ? ['mall', '전 회원 상장'] : null].filter(Boolean) : [];
  html += `
    <div class="wr-tabs">
      <div class="more-tabs" style="margin:0">
        ${me ? `<button type="button" class="more-tab ${_wrapTab === 'me' ? 'on' : ''}" onclick="wrapSetTab('me')">나의 결산</button>` : ''}
        <button type="button" class="more-tab ${_wrapTab === 'all' ? 'on' : ''}" onclick="wrapSetTab('all')">전체 결산</button>
        <button type="button" class="more-tab ${_wrapTab === 'rp' ? 'on' : ''}" onclick="wrapSetTab('rp')">롤링 페이퍼</button>
        <button type="button" class="more-tab ${_wrapTab === 'bt' ? 'on' : ''}" onclick="wrapSetTab('bt')">베스트 팀</button>
      </div>
      ${(showAll || (me && _wrapTab === 'me')) ? `<div class="wr-secnav">${(showAll ? secs : secsMe).map(([k, l]) => `<button type="button" class="wr-sec-btn" data-sec="${k}" onclick="wrapGo('${k}')">${l}</button>`).join('')}</div>` : ''}
    </div>`;
  let meHtml = '';
  if (me) {
    const mxMine = Math.max(1, ...me.monthly.map(x => x.mine));
    meHtml += `
    <div class="card wr-me" id="wrS-mcard" style="padding:16px">
      <div style="display:flex;align-items:center;gap:14px">
        <div class="pc-jersey" style="font-size:38px">${me.jersey != null ? esc(String(me.jersey)) : '–'}</div>
        <div style="min-width:0;flex:1"><div class="pc-name" style="margin:0">${esc(me.name)}${(me.profile && me.profile.pos) ? ` <span class="pf-chip pos" style="font-size:10px;font-weight:800;padding:1px 6px;border-radius:5px;vertical-align:middle">${esc(posLabel(me.profile.pos))}</span>` : ''}</div></div>
        <span style="flex-shrink:0;align-self:flex-start;font-size:11px;font-weight:800;color:var(--win)">${WRAP_YEAR} 결산${wrapQ('mcard')}</span>
      </div>
      <div class="pc-mini">
        <div><div class="v">${me.total}회</div><div class="k">전체 일정 참여</div></div>
        <div><div class="v">${me.futsal}회</div><div class="k">풋살 참여</div></div>
        <div><div class="v">${me.events}회</div><div class="k">모임 · 행사 참여</div></div>
        <div><div class="v">${me.rate == null ? '—' : Math.round(me.rate) + '%'}</div><div class="k">출석률</div></div>
        <div><div class="v">${me.rank ? me.rank + '위' : '—'}</div><div class="k">출석률 순위</div></div>
        <div><div class="v">${me.dormRate == null ? '—' : Math.round(me.dormRate) + '%'}</div><div class="k">휴면율</div></div>
        <div><div class="v">${me.win == null ? '—' : me.win + '%'}</div><div class="k">승률</div></div>
        <div><div class="v">${me.votes}표</div><div class="k">받은 표</div></div>
        <div><div class="v">${me.badgeGot == null ? '—' : me.badgeGot + '개'}</div><div class="k">뱃지</div></div>
      </div>
      <div class="wr-tip in hidden" id="wrTip-mcard">모두 ${WRAP_YEAR}년 기록이에요. 랭킹 탭과 같은 기준이에요. 출석률은 휴면한 달과 가입 전 기간을 빼고 계산하고, 휴면율은 올해 재적한 달 중 휴면한 달의 비율이에요.${me.rank ? '' : ` 순위는 ${d.rateMin}번 이상 집계된 회원만 매겨요.`}</div>
    </div>`;
    { const aw = me.award, more = (me.traits || []).filter(x => !aw || x.k !== aw.tk).slice(0, aw ? 3 : 4);
      const rows = more.map((x, i) => `<div class="wr-tr"><span class="wr-tr-n">${i + 1}</span><div><div class="wr-tr-t">${esc(x.t)}</div><div class="wr-tr-s">${esc(x.s)}</div></div></div>`).join('');
      if (aw) meHtml += `
    <div class="section-title" id="wrS-maward">나의 ${WRAP_YEAR} 상장${wrapQ('maward')}</div>
    <div class="wr-tip hidden" id="wrTip-maward">회원 모두에게 상을 하나씩 드려요. 어떤 기록에서 1등이면 '왕' 상을, 아니면 내 기록에서 가장 두드러진 것으로 상을 정해요. 출석률은 위 카드와 같은 기준이에요.</div>
    <div class="wr-cert">
      <div class="wr-cert-h">상 장</div>
      <div class="wr-cert-t">${esc(wrapAwardFace(aw).head)}</div>
      ${wrapAwardFace(aw).sub ? `<div class="wr-cert-g">${esc(wrapAwardFace(aw).sub)}</div>` : ''}
      ${aw.also.length ? `<div class="wr-cert-also">${aw.also.map(t => `<span>겸 ${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="wr-cert-n">${esc(me.name)}</div>
      <div class="wr-cert-c">위 회원은 ${WRAP_YEAR}년 한 해 동안 ${esc(aw.cite)} 이 상장을 드립니다.</div>
      <div class="wr-cert-f">${WRAP_YEAR}년 12월 31일<img src="scf_logo.png" alt="싸커피 SOCCOFFEE FC" class="wr-cert-logo"></div>
    </div>
    ${rows ? `<div class="wr-cert-more">이런 점도 눈에 띄었어요</div><div class="card">${rows}</div>` : ''}`;
      else if (rows) meHtml += `
    <div class="section-title" id="wrS-mtrait">나의 ${WRAP_YEAR}년은 이런 해${wrapQ('mtrait')}</div>
    <div class="wr-tip hidden" id="wrTip-mtrait">내 기록에서 뚜렷하게 드러난 것만 골랐어요(최대 4가지). 출석률은 위 카드와 같은 기준이고, 회원 평균은 출석 순위가 매겨진 회원들의 평균이에요.</div>
    <div class="card">${rows}</div>`; }
    if (me.count) meHtml += `
    <div class="section-title" id="wrS-myear">나의 한 해</div>
    <div class="card">
      <div class="wr-chart-t" style="margin-top:0">월별 참석 횟수</div>
      <div class="wr-chart">${me.monthly.map(x => `<div class="wr-bar${x.mine ? '' : ' off'}"><em>${x.mine || (x.dorm ? '휴' : '')}</em><i style="height:${x.mine ? Math.max(5, Math.round(x.mine / mxMine * 78)) : 0}px"></i><span>${x.m}</span></div>`).join('')}</div>
      ${me.first ? `<div class="wr-row" style="margin-top:8px"><span class="wr-lb">올해 첫 참석</span><span class="wr-nm">${_wrMD(me.first)}</span></div>` : ''}
      ${me.bestMonth ? `<div class="wr-row"><span class="wr-lb">가장 많이 나온 달</span><span class="wr-nm">${me.bestMonth.m}월 <span class="wr-dim">· ${me.bestMonth.mine}번</span></span></div>` : ''}
      ${me.buddies.length ? `<div class="wr-row"><span class="wr-lb">자주 함께 뛴 멤버</span><span class="wr-nm">${me.buddies.map(x => `${esc(x.name)} <span class="wr-dim">${x.v}번</span>`).join(' · ')}</span></div>` : ''}
    </div>`;
    if (me.badges && typeof BADGE_DEFS !== 'undefined') {
      const got = BADGE_DEFS.filter(([k]) => me.badges[k] && me.badges[k].got).length;
      meHtml += `
    <div class="section-title" id="wrS-mbadge">${WRAP_YEAR} 뱃지</div>
    <div class="card">
      <div class="wr-badges">${BADGE_DEFS.map(([k, nm, , svg]) => { const b = me.badges[k] || { n: 0, need: 1, got: false };
        return `<div class="wr-badge${b.got ? '' : ' off'}"><svg class="bsvg" viewBox="0 0 48 48" width="46" height="46">${svg}</svg><span>${esc(nm)}</span>${b.got ? '' : `<small>${b.n}/${b.need}</small>`}</div>`; }).join('')}</div>
      <div class="hint" style="margin:12px 0 4px">${BADGE_DEFS.length}개 중 <b style="color:var(--text)">${got}개</b>를 모았어요.</div>
      ${BADGE_DEFS.filter(([k]) => me.badges[k] && me.badges[k].got).map(([, nm, desc]) => `<div class="wr-row"><span class="wr-lb">${esc(nm)}</span><span class="wr-nm" style="font-weight:500;font-size:13px">${esc(desc)}</span></div>`).join('')}
    </div>`;
    }
    if (me.count || me.total) meHtml += `
    <div class="section-title" id="wrS-mmonth">월별 기록${wrapQ('mmonth')}</div>
    <div class="wr-tip hidden" id="wrTip-mmonth">참석은 내가 나온 횟수 / 그 달 전체 일정 수예요. 밝게 표시된 이벤트는 내가 참석한 일정이에요.</div>
    <div class="card">
      <div class="wr-mo wr-mo-h"><span>월</span><span>참석</span><span>받은 표</span></div>
      ${me.monthly.map(x => { const chips = [x.dorm ? '<span class="wr-ev">휴면</span>' : '', ...x.wins.map(w => `<span class="wr-ev win">${esc(w)}</span>`),
          ...x.events.map(e => `<span class="wr-ev${e.went ? ' on' : ''}">${esc(e.name)}${e.res ? ` · ${e.res}` : ''}</span>`)].filter(Boolean).join('');
        return `<div class="wr-mob"><div class="wr-mo"><span class="wr-mo-m">${x.m}월</span><span>${x.n ? `<b>${x.mine}</b> / ${x.n}번` : '<span class="wr-dim">일정 없음</span>'}</span><span>${x.votes ? x.votes + '표' : '<span class="wr-dim">—</span>'}</span></div>${chips ? `<div class="wr-mo-ev">${chips}</div>` : ''}</div>`; }).join('')}
    </div>`;
    if (me.votes || me.wins.length) meHtml += `
    <div class="section-title" id="wrS-mvote">동료들이 보낸 표</div>
    <div class="card">
      <div class="wr-grid three">
        <div class="wr-stat"><b>${me.votesBy.mvp}</b><span>이달의 선수</span></div>
        <div class="wr-stat"><b>${me.votesBy.growth}</b><span>성장</span></div>
        <div class="wr-stat"><b>${me.votesBy.thanks}</b><span>감사</span></div>
      </div>
      ${me.wins.length ? `<div class="wr-line">수상 <b>${me.wins.map(esc).join(' · ')}</b></div>` : ''}
    </div>`;
    meHtml += `
    <div class="section-title" id="wrS-mshare">공유하기${wrapQ('mshare')}</div>
    <div class="wr-tip hidden" id="wrTip-mshare">인스타그램 · 카카오톡에 올릴 수 있는 이미지예요(1080×1440). 내 기록만 들어가요.${me.award ? ' 버튼 하나로 결산과 상장 두 장이 함께 나와요.' : ''}</div>
    <div class="card">
      <div class="wr-share${me.award ? '' : ' one'}">
        <div class="wr-share-i"><div class="wr-thumb" id="wrThumbMe"><span>만드는 중…</span></div></div>
        ${me.award ? `<div class="wr-share-i"><div class="wr-thumb" id="wrThumbAward"><span>만드는 중…</span></div></div>` : ''}
      </div>
      <button type="button" class="btn sm wr-save-all" onclick="wrapShare(${me.award ? `['me','award']` : `'me'`})">이미지로 저장</button>
    </div>`;
    if (isAdmin() && d.awardAll && d.awardAll.length) meHtml += `
    <div class="section-title" id="wrS-mall">총괄 전용 · 전 회원 상장${wrapQ('mall')}</div>
    <div class="wr-tip hidden" id="wrTip-mall">이 아래는 총괄에게만 보여요. 회원은 자기 상장만 봐요. 기록으로 알 수 없는 일(부상 · 경사 등)은 아래에서 특별상으로 직접 줄 수 있고, 특별상을 지우면 기록으로 정해진 상으로 돌아가요.</div>
    <div class="card">
      ${d.awardAll.map(a => `<div class="wr-row"><span class="wr-lb">${esc(a.name)}</span><span class="wr-nm">${esc(a.title)}${a.tag ? ` <span class="wr-dim">${esc(a.tag)}</span>` : ''}${a.also && a.also.length ? ` <span class="wr-dim">겸 ${a.also.map(esc).join(' · ')}</span>` : ''}${a.special ? ` <button type="button" class="wr-sp-x" onclick="wrapSpDel(${a.id})">특별상 지우기</button>` : ''}<small>${esc(a.cite)}</small></span></div>`).join('')}
    </div>
    <div class="section-title">총괄 전용 · 특별상 주기</div>
    <div class="card">
      <select id="wrSpWho" class="wr-sp-in" onchange="wrapSpPick()"><option value="">회원 고르기</option>${d.awardAll.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select>
      <div class="hint" id="wrSpNow" style="margin:0 0 8px"></div>
      <input id="wrSpTitle" class="wr-sp-in" maxlength="24" placeholder="상 이름 (예: 위로상)">
      <input id="wrSpTag" class="wr-sp-in" maxlength="30" placeholder="한 줄 별명 (예: 다시 뛸 날을 기다리며)">
      <textarea id="wrSpCite" class="wr-sp-in" rows="3" maxlength="90" placeholder="문구 — '~기에'로 끝나게 (예: 큰 부상을 이겨 내고 돌아왔기에)"></textarea>
      <div class="hint" style="margin:0 0 10px">상장에는 "위 회원은 ${WRAP_YEAR}년 한 해 동안 (문구) 이 상장을 드립니다."로 들어가요.</div>
      <button type="button" class="btn sm" style="width:100%" onclick="wrapSpSave()">특별상 저장</button>
    </div>`;
  }
  let allHtml = '';
  if (d.traits.length) allHtml += `
    <div class="section-title" id="wrS-trait">싸커피의 ${WRAP_YEAR}년은 이런 해${wrapQ('trait')}</div>
    <div class="wr-tip hidden" id="wrTip-trait">기록에서 뚜렷하게 드러난 것만 뽑았어요. 풋살 기록만으로 계산해서(회식 · 야유회 같은 모임 제외), 모든 일정을 합친 아래 '월별 평균 참석'과는 숫자가 조금 달라요.</div>
    <div class="card">
      <div class="wr-chips wr-tr-tags">${d.traits.map(x => `<span class="wr-chip">${esc(x.tag)}</span>`).join('')}</div>
      ${d.traits.map((x, i) => `<div class="wr-tr"><span class="wr-tr-n">${i + 1}</span><div><div class="wr-tr-t">${esc(x.t)}</div><div class="wr-tr-s">${esc(x.s)}</div></div></div>`).join('')}
    </div>`;
  allHtml += `
    <div class="section-title" id="wrS-num">숫자로 본 ${WRAP_YEAR}</div>
    <div class="card">
      <div class="wr-grid three">
        <div class="wr-stat"><b>${d.nSess}</b><span>전체 일정</span></div>
        <div class="wr-stat"><b>${d.nFutsal}</b><span>풋살</span></div>
        <div class="wr-stat"><b>${d.nSess - d.nFutsal}</b><span>모임 · 행사</span></div>
        <div class="wr-stat"><b>${d.totalAtt.toLocaleString()}</b><span>누적 참석</span></div>
        <div class="wr-stat"><b>${d.avg}</b><span>평균 참석</span></div>
        <div class="wr-stat"><b>${d.maxS ? d.maxS.n : '—'}</b><span>최다 참석${d.maxS ? ` · ${Number(d.maxS.date.slice(5,7))}/${Number(d.maxS.date.slice(8,10))}` : ''}</span></div>
        <div class="wr-stat"><b>${d.uniq}</b><span>함께한 멤버</span></div>
        <div class="wr-stat"><b>${d.newbies.length}</b><span>새 멤버</span></div>
        <div class="wr-stat"><b>${d.guests}</b><span>게스트</span></div>
      </div>
      <div class="wr-chart-t">월별 평균 참석</div>
      <div class="wr-chart">${d.months.map(x => `<div class="wr-bar${x.n ? '' : ' off'}"><i style="height:${x.n ? Math.max(5, Math.round(x.avg / maxAvg * 78)) : 0}px"></i><em>${x.n ? x.avg : ''}</em><span>${x.m}</span></div>`).join('')}</div>
    </div>
    ${d.firsts.length ? `<div class="section-title" id="wrS-first">올해 처음 시작한 것</div>
    <div class="card">
      ${d.firsts.map(t => `<div class="wr-tl"><span class="wr-tl-m">${t.m}월</span><div class="wr-tl-b">${t.items.map(i => `<div class="wr-tl-i"><b>${esc(i.text)}</b>${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</div>`).join('')}</div></div>`).join('')}
    </div>` : ''}
    <div class="section-title" id="wrS-att">출석${wrapQ('att')}</div>
    <div class="wr-tip hidden" id="wrTip-att">출석률은 랭킹 탭과 같은 기준이에요(휴면한 달 제외 · ${d.rateMin}번 이상 집계된 회원).</div>
    <div class="card">
      <div class="wr-sec">출석률 TOP 5</div>
      ${d.topRate.map(x => `<div class="wr-row"><span class="wr-rk">${x.rank}</span><span class="wr-nm">${esc(x.name)}</span><span class="wr-v"><b style="color:var(--text)">${x.rate}%</b> · ${x.a}/${x.c}</span></div>`).join('')}
    </div>`;
  if (d.timeline.length) allHtml += `
    <div class="section-title" id="wrS-events">월별 이벤트</div>
    <div class="card">
      ${d.timeline.map(t => `<div class="wr-tl"><span class="wr-tl-m">${t.m}월</span><div class="wr-tl-b">${t.items.map(i => `<div class="wr-tl-i"><b>${esc(i.text)}</b>${i.day ? `<em>${i.day}</em>` : ''}${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</div>`).join('')}</div></div>`).join('')}
    </div>`;
  if (d.awards.length) allHtml += `
    <div class="section-title" id="wrS-awards">이달의 선수들${wrapQ('awards')}</div>
    <div class="wr-tip hidden" id="wrTip-awards">투표는 ${d.awards[0].m}월부터 시작했어요.</div>
    <div class="card">
      <div class="wr-aw wr-aw-h"><span></span><span>이달의 선수</span><span>성장</span><span>감사</span></div>
      ${d.awards.map(a => `<div class="wr-aw"><span class="wr-aw-m">${a.m}월</span><span>${names(a.mvp)}</span><span>${names(a.growth)}</span><span>${names(a.thanks)}</span></div>`).join('')}
      <div class="wr-sec" style="margin-top:14px">올해 가장 많은 표를 받은 멤버</div>
      ${[['mvp','이달의 선수'],['growth','성장'],['thanks','감사']].filter(([c]) => (d.yearTop[c] || []).length).map(([c, label]) => `<div class="wr-row"><span class="wr-lb">${label}</span><span class="wr-nm">${d.yearTop[c].map(esc).join(' · ')}</span></div>`).join('')}
    </div>`;
  if (d.lgRows.length || d.friendlies.length) {
    const resText = r => r.score ? `BLACK ${r.score.b} : ${r.score.w} WHITE` : (r.result === 'BLACK' ? 'BLACK 승' : r.result === 'WHITE' ? 'WHITE 승' : String(r.result).toLowerCase() === 'draw' ? '무승부' : '<span class="wr-dim">결과 기록 없음</span>');
    allHtml += `
    <div class="section-title" id="wrS-league">리그 · 매치</div>
    <div class="card">
      ${d.lgRows.map(r => `<div class="wr-row"><span class="wr-lb">${r.m}월 리그</span><span class="wr-nm">${resText(r)}${r.capText ? `<small>${esc(r.capText)}</small>` : ''}</span></div>`).join('')}
      ${d.friendlies.map(x => `<div class="wr-row"><span class="wr-lb">${Number(x.date.slice(5,7))}/${Number(x.date.slice(8,10))} 매치</span><span class="wr-nm">BLACK ${x.b} : ${x.w} WHITE</span></div>`).join('')}
    </div>`;
  }
  if (d.newbies.length) allHtml += `
    <div class="section-title" id="wrS-new">올해 합류한 멤버 ${d.newbies.length}명</div>
    <div class="card"><div class="wr-chips">${d.newbies.map(x => `<span class="wr-chip">${esc(x.name)}<small>${x.m}월</small></span>`).join('')}</div></div>`;
  allHtml += `
    <div class="section-title" id="wrS-share">공유하기${wrapQ('share')}</div>
    <div class="wr-tip hidden" id="wrTip-share">인스타그램 · 카카오톡에 올릴 수 있는 이미지예요. 회원 이름 없이 숫자만 들어가요.</div>
    <div class="card">
      <div class="wr-share one">
        <div class="wr-share-i"><div class="wr-thumb" id="wrThumbClub"><span>만드는 중…</span></div><button type="button" class="btn sm" onclick="wrapShare('club')">싸커피 ${WRAP_YEAR} 공유</button></div>
      </div>
    </div>`;
  let rpHtml = '';
  if (_wrapTab === 'rp') { try { await wrapRpLoad(); } catch(e){ _wrapRp = null; } rpHtml = wrapRpHtml(); }
  let btHtml = '';
  if (_wrapTab === 'bt') { try { await wrapBtLoad(); } catch(e){ _wrapBt = null; } btHtml = `<div id="wrBt">${wrapBtHtml()}</div>`; }
  // 이미지 저장은 화면 아래 떠 있는 동그란 아이콘 버튼으로(2027-01-03 총괄: 맨 아래 버튼은 잘 안 보인다 → 플로팅, 글자 대신 저장 아이콘) — 나의 결산은 결산 + 상장 두 장, 전체 결산은 한 장
  const fabKinds = (_wrapTab === 'me' && me) ? (me.award ? `['me','award']` : `'me'`) : ((_wrapTab === 'rp' || _wrapTab === 'bt') ? '' : `'club'`);
  el.innerHTML = html + (_wrapTab === 'me' && me ? meHtml : _wrapTab === 'rp' ? rpHtml : _wrapTab === 'bt' ? btHtml : allHtml)
    + (fabKinds ? `<button type="button" class="wr-fab" aria-label="이미지 저장" title="이미지 저장" onclick="wrapShare(${fabKinds})"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M7 10.5l5 5 5-5"/><path d="M5 19.5h14"/></svg></button>` : '');
  wrapStickWatch();
  if (_wrapFiles.club) wrapFillThumbs(); else wrapPrepare();
}
// 설명은 화면에 늘어놓지 않고 '?' 동그라미를 눌렀을 때만 편다(2026-12-13 총괄)
function wrapQ(k){ return `<button type="button" class="wr-q" aria-label="설명 보기" aria-expanded="false" onclick="wrapTip(this,'${k}')">?</button>`; }
function wrapTip(btn, k){ const t = document.getElementById('wrTip-' + k); if (!t) return; const open = t.classList.toggle('hidden') === false; btn.classList.toggle('on', open); btn.setAttribute('aria-expanded', open ? 'true' : 'false'); }
// 탭이 화면 위에 붙었을 때만 탭 위(상태바 영역)를 가린다 — 항상 가리면 페이지 맨 위에서 '싸커피 결산' 제목이 덮인다(2026-12-13 발견)
let _wrapStickOn = false, _wrapSpyHold = 0, _wrapSpyRaf = 0;
function wrapStickWatch(){
  const f = () => { const t = document.querySelector('.wr-tabs'); if (!t) return; const top = parseFloat(getComputedStyle(t).top) || 0;
    t.classList.toggle('stuck', window.scrollY > 0 && t.getBoundingClientRect().top <= top + 0.5);
    if (!_wrapSpyRaf) _wrapSpyRaf = requestAnimationFrame(() => { _wrapSpyRaf = 0; wrapSpy(); }); };
  if (!_wrapStickOn) { _wrapStickOn = true; window.addEventListener('scroll', f, { passive: true }); }
  f();
}
// 나의 결산 · 전체 결산: 스크롤 위치에 맞춰 섹션 칩 선택 표시를 옮긴다(칩을 눌러 이동하는 동안에는 누른 칩을 유지)
function wrapSpy(){
  const btns = [...document.querySelectorAll('.wr-sec-btn')]; if (!btns.length || Date.now() < _wrapSpyHold) return;
  const tabs = document.querySelector('.wr-tabs'); if (!tabs || !tabs.offsetParent) return;
  const line = tabs.getBoundingClientRect().bottom + 24;
  let cur = btns[0].dataset.sec;
  btns.forEach(b => { const t = document.getElementById('wrS-' + b.dataset.sec); if (t && t.getBoundingClientRect().top <= line) cur = b.dataset.sec; });
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) cur = btns[btns.length - 1].dataset.sec;   // 맨 아래면 마지막 섹션
  wrapSecOn(cur);
}
function wrapSecOn(k){
  const nav = document.querySelector('.wr-secnav'); let hit = null;
  document.querySelectorAll('.wr-sec-btn').forEach(b => { const on = b.dataset.sec === k; if (on && !b.classList.contains('on')) hit = b; b.classList.toggle('on', on); });
  if (hit && nav) { const l = hit.offsetLeft - nav.offsetLeft, r = l + hit.offsetWidth;   // 선택된 칩이 가로 목록 밖이면 보이게(페이지 세로 스크롤은 건드리지 않음)
    if (l < nav.scrollLeft + 8) nav.scrollLeft = Math.max(0, l - 16); else if (r > nav.scrollLeft + nav.clientWidth - 8) nav.scrollLeft = r - nav.clientWidth + 16; }
}
function wrapSetTab(t){
  _wrapTab = t; const y = window.scrollY;
  renderWrap().then(() => { try {   // 탭이 위에 붙어 있던 상태면 새 탭 내용의 첫머리부터 보이게
    const tabs = document.querySelector('.wr-tabs'); if (!tabs) return;
    const hero = document.querySelector('.wr-hero'); const top = hero ? hero.getBoundingClientRect().bottom + window.scrollY : 0;
    window.scrollTo(0, Math.min(y, Math.max(0, top - 4)));
  } catch(e){} });
}
/* ---------- 롤링 페이퍼 — 싸커피 팀 전체에게 한 장 (2026-12-13 총괄 요청) ----------
   · 회원 모두가 읽는다. 익명을 고르면 작성자를 아예 저장하지 않는다(화면에서만 가리는 게 아님).
   · 저장: club_settings 에 글 하나당 한 줄(id = rp2026_…) — 여러 명이 동시에 써도 서로 덮어쓰지 않는다.
   · 지우기: 줄 삭제 권한이 없어서 hidden 표시만 하고 내용은 비운다. 실명 글은 본인, 익명 글은 쓴 기기에서, 총괄은 모든 글.
   · 댓글(2026-12-16): 글과 같은 방식으로 한 줄씩 저장하고 data.re 에 원글 id 를 적는다. 익명 선택·지우기 규칙도 글과 같다.
   · 이모지(2026-12-16): 회원마다 한 줄(id = rp2026_react_<회원 id>)에 { map: { 글 id: [이모지…] } } 로 저장 — 자기 줄만 고치므로 서로 덮어쓰지 않는다. */
const WRAP_RP_EMOJI = ['❤️', '👏', '😂', '🔥', '⚽'], WRAP_RPC_MAX = 100;
let _wrapRpC = {}, _wrapRpR = {}, _wrapRpOpen = null, _wrapRpRTimer = 0;
const WRAP_RP_PREFIX = `rp${WRAP_YEAR}_`, WRAP_RP_MAX = 200, WRAP_RP_LIMIT = 5;   // 한 사람이 5개까지(2026-12-13 총괄). 익명 글은 작성자를 모르므로 쓴 기기 기준으로 센다
const WRAP_RP_MINE_KEY = `socoffee_rp_mine_${WRAP_YEAR}`;
let _wrapRp = null, _wrapRpBusy = false, _wrapRpAsk = null;
function wrapRpMine(){ try { const v = JSON.parse(localStorage.getItem(WRAP_RP_MINE_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch(e){ return []; } }
async function wrapRpLoad(){
  if (_wrapRpRTimer) { clearTimeout(_wrapRpRTimer); _wrapRpRTimer = 0; await wrapRpReactSave(); }   // 아직 저장 안 된 내 이모지가 있으면 먼저 저장(새로 불러오면서 사라지지 않게)
  let rows = [];
  for (let from = 0; from < 10000; from += 1000) {   // 한 번에 1000줄까지만 내려오므로 나눠 받는다
    const { data, error } = await sb.from('club_settings').select('id,data').like('id', WRAP_RP_PREFIX + '%').order('id').range(from, from + 999);
    if (error) throw error;
    rows = rows.concat(data || []); if (!data || data.length < 1000) break;
  }
  const all = rows.filter(r => /^[\w-]+$/.test(r.id)).map(r => Object.assign({}, r.data || {}, { id: r.id }));
  const ok = x => typeof x.text === 'string' && x.text.trim() && !x.hidden && x.kind !== 'react';
  const notes = all.filter(x => ok(x) && !x.re).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const ids = new Set(notes.map(x => x.id));
  const cm = {}; all.filter(x => ok(x) && x.re && ids.has(x.re)).sort((a, b) => String(a.at || '').localeCompare(String(b.at || ''))).forEach(x => { (cm[x.re] = cm[x.re] || []).push(x); });
  const rc = {};
  all.filter(x => x.kind === 'react' && x.from != null && x.id === WRAP_RP_PREFIX + 'react_' + x.from && x.map && typeof x.map === 'object').forEach(x => {
    Object.keys(x.map).forEach(nid => { if (!ids.has(nid) || !Array.isArray(x.map[nid])) return;
      [...new Set(x.map[nid])].forEach(e => { if (!WRAP_RP_EMOJI.includes(e)) return; const m = (rc[nid] = rc[nid] || {}); (m[e] = m[e] || []).push(x.from); }); }); });
  _wrapRp = notes; _wrapRpC = cm; _wrapRpR = rc;
  return _wrapRp;
}
function wrapRpIsMine(x){ const me = getMe(); return (x.from != null && me != null && x.from === me) || wrapRpMine().includes(x.id); }
function wrapRpCanDel(x){ return wrapRpIsMine(x) || isAdmin(); }
function wrapRpTitle(){ return _wrapRp && _wrapRp.length ? `남겨진 한마디 ${_wrapRp.length}개` : '남겨진 한마디'; }
function wrapRpDay(x){ const dt = new Date(x.at); return isNaN(dt) ? '' : `${dt.getMonth() + 1}/${dt.getDate()}`; }
function wrapRpWho(x){ if (x.from == null) return '익명'; const p = PLAYERS.find(v => v.id === x.from); return esc(p ? p.name : '멤버'); }
function wrapRpDelBtn(x){ return wrapRpCanDel(x) ? `<button type="button" class="wr-rp-x" onclick="wrapRpDel('${x.id}')">${_wrapRpAsk === x.id ? '한 번 더 누르면 지워져요' : '지우기'}</button>` : ''; }
function wrapRpEmoHtml(nid){
  const me = getMe(), m = (_wrapRpR && _wrapRpR[nid]) || {};
  return WRAP_RP_EMOJI.map((e, i) => { const a = m[e] || [], n = a.length, on = me != null && a.includes(me);
    return `<button type="button" class="wr-emo${on ? ' on' : ''}" onclick="wrapRpReact('${nid}',${i})" aria-label="${e} ${n}명" aria-pressed="${on ? 'true' : 'false'}">${e}${n ? `<i>${n}</i>` : ''}</button>`; }).join('');
}
function wrapRpListHtml(){
  if (!_wrapRp) return `<div class="card"><div class="empty">롤링 페이퍼를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</div></div>`;
  if (!_wrapRp.length) return `<div class="card"><div class="empty">아직 남겨진 글이 없어요. 첫 한마디를 남겨 주세요.</div></div>`;
  return `<div class="wr-rp">${_wrapRp.map(x => { const cn = (_wrapRpC[x.id] || []).length;
    return `<div class="wr-rp-n${x.from == null ? ' anon' : ''}"><p>${esc(String(x.text).slice(0, WRAP_RP_MAX)).replace(/\n/g, '<br>')}</p><div class="wr-rp-by"><b>${wrapRpWho(x)}</b><span>${wrapRpDay(x)}</span>${wrapRpDelBtn(x)}</div>
      <div class="wr-rp-emo">${wrapRpEmoHtml(x.id)}</div>
      <button type="button" class="wr-rp-cm" onclick="wrapRpOpen('${x.id}')">${cn ? `댓글 ${cn}개` : '댓글 달기'}</button></div>`; }).join('')}</div>`;
}
/* 댓글 창 — 글 하나와 그 글의 이모지·댓글. 다시 그릴 때 입력 중인 글이 지워지지 않게 이모지 줄과 댓글 목록만 갈아 끼운다 */
function wrapRpcListHtml(nid){
  const list = _wrapRpC[nid] || [];
  if (!list.length) return `<div class="wr-rpc-empty">아직 댓글이 없어요.</div>`;
  return list.map(c => `<div class="wr-rpc${c.from == null ? ' anon' : ''}"><div class="wr-rpc-h"><b>${wrapRpWho(c)}</b><span>${wrapRpDay(c)}</span>${wrapRpDelBtn(c)}</div><p>${esc(String(c.text).slice(0, WRAP_RPC_MAX))}</p></div>`).join('');
}
function wrapRpOpen(nid){
  const x = (_wrapRp || []).find(v => v.id === nid); if (!x) return;
  _wrapRpOpen = nid;
  let h = document.getElementById('mmHost'); if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)wrapRpClose()"><div class="mm-box" id="wrRpm">
    <div class="mm-head"><div class="mm-name">댓글</div><button class="mm-x" aria-label="닫기" onclick="wrapRpClose()">×</button></div>
    <div class="wr-rpm-note"><p>${esc(String(x.text).slice(0, WRAP_RP_MAX)).replace(/\n/g, '<br>')}</p><div class="wr-rp-by"><b>${wrapRpWho(x)}</b><span>${wrapRpDay(x)}</span></div></div>
    <div class="wr-rp-emo" id="wrRpmEmo">${wrapRpEmoHtml(nid)}</div>
    <div class="wr-rpc-list" id="wrRpmList">${wrapRpcListHtml(nid)}</div>
    ${getMe() != null ? `<div class="wr-rpc-f"><input type="text" id="wrRpcText" class="wr-rpc-in" maxlength="${WRAP_RPC_MAX}" placeholder="댓글 남기기" enterkeyhint="send" onkeydown="if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229){event.preventDefault();wrapRpcSend()}"><button type="button" class="btn sm" id="wrRpcBtn" onclick="wrapRpcSend()">등록</button></div>
    <label class="wr-rp-an" style="margin-top:8px"><input type="checkbox" id="wrRpcAnon"> 익명으로 남기기</label>` : ''}
  </div></div>`;
}
function wrapRpClose(){ _wrapRpOpen = null; closeMemberCard(); }
function wrapRpModalRefresh(){
  if (!_wrapRpOpen || !document.getElementById('wrRpm')) { _wrapRpOpen = null; return; }
  if (!(_wrapRp || []).some(v => v.id === _wrapRpOpen)) { wrapRpClose(); return; }   // 원글이 지워졌으면 닫는다
  const e = document.getElementById('wrRpmEmo'), l = document.getElementById('wrRpmList');
  if (e) e.innerHTML = wrapRpEmoHtml(_wrapRpOpen); if (l) l.innerHTML = wrapRpcListHtml(_wrapRpOpen);
}
let _wrapRpcBusy = false;
async function wrapRpcSend(){
  if (_wrapRpcBusy) return; const me = getMe(), nid = _wrapRpOpen; if (me == null || !nid) return;
  const inp = document.getElementById('wrRpcText'), an = document.getElementById('wrRpcAnon'); if (!inp) return;
  const text = inp.value.replace(/\s+/g, ' ').trim().slice(0, WRAP_RPC_MAX);
  if (!text) { toast('댓글을 적어 주세요'); return; }
  const anon = !!(an && an.checked);
  _wrapRpcBusy = true; const btn = document.getElementById('wrRpcBtn'); if (btn) btn.disabled = true;
  try {
    const id = WRAP_RP_PREFIX + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    const now = new Date().toISOString();
    const data = anon ? { text, at: now, re: nid } : { text, at: now, re: nid, from: me };   // 익명은 작성자를 저장하지 않는다
    const { error } = await sb.from('club_settings').insert({ id, data, updated_at: now });
    if (error) throw error;
    if (anon) { try { localStorage.setItem(WRAP_RP_MINE_KEY, JSON.stringify(wrapRpMine().concat(id).slice(-300))); } catch(e){} }
    inp.value = '';
    try { await wrapRpLoad(); } catch(e){ (_wrapRpC[nid] = _wrapRpC[nid] || []).push(Object.assign({ id }, data)); }
    wrapRpRefresh(); wrapRpModalRefresh();
    try { const l = document.getElementById('wrRpmList'); if (l) l.scrollTop = l.scrollHeight; } catch(e){}
  } catch(e){ toast('댓글을 남기지 못했어요. 잠시 뒤 다시 시도해 주세요'); }
  _wrapRpcBusy = false; const b2 = document.getElementById('wrRpcBtn'); if (b2) b2.disabled = false;
}
// 이모지 — 누르면 바로 표시를 바꾸고, 잠깐 모았다가 내 줄(rp2026_react_<id>)을 통째로 저장한다
function wrapRpReact(nid, i){
  const me = getMe(), e = WRAP_RP_EMOJI[i]; if (me == null || !e || !(_wrapRp || []).some(v => v.id === nid)) return;
  const m = (_wrapRpR[nid] = _wrapRpR[nid] || {}); const a = m[e] || [];
  m[e] = a.includes(me) ? a.filter(v => v !== me) : a.concat(me);
  wrapRpRefresh(); wrapRpModalRefresh();
  clearTimeout(_wrapRpRTimer); _wrapRpRTimer = setTimeout(wrapRpReactSave, 500);
}
async function wrapRpReactSave(){
  _wrapRpRTimer = 0; const me = getMe(); if (me == null) return;
  try {
    const map = {}; Object.keys(_wrapRpR).forEach(k => { const mine = WRAP_RP_EMOJI.filter(e => (_wrapRpR[k][e] || []).includes(me)); if (mine.length) map[k] = mine; });
    const now = new Date().toISOString();
    const { error } = await sb.from('club_settings').upsert({ id: WRAP_RP_PREFIX + 'react_' + me, data: { kind: 'react', from: me, map, at: now }, updated_at: now });
    if (error) throw error;
  } catch(e){ toast('이모지를 저장하지 못했어요'); try { await wrapRpLoad(); } catch(e2){} wrapRpRefresh(); wrapRpModalRefresh(); }
}
function wrapRpHtml(){
  return `
    <div class="section-title">싸커피에게 한마디${wrapQ('rp')}</div>
    <div class="wr-tip hidden" id="wrTip-rp">한 사람이 ${WRAP_RP_LIMIT}개까지 남길 수 있어요. 남긴 글은 회원 모두가 볼 수 있고, 익명을 고르면 누가 썼는지 저장하지 않아요. 글마다 이모지를 누르거나 댓글을 달 수 있어요.</div>
    <div class="card">
      <div class="wr-rp-lead">${WRAP_YEAR}년을 함께한 싸커피에게 한마디 남겨 주세요.</div>
      ${getMe() != null ? `<textarea id="wrRpText" class="wr-rp-ta" rows="3" maxlength="${WRAP_RP_MAX}" placeholder="고마웠던 일, 기억에 남는 순간, 내년에 바라는 것" oninput="wrapRpCount()"></textarea>
      <div class="wr-rp-f">
        <label class="wr-rp-an"><input type="checkbox" id="wrRpAnon"> 익명으로 남기기</label>
        <span class="wr-rp-c" id="wrRpCnt">0/${WRAP_RP_MAX}</span>
        <button type="button" class="btn sm" id="wrRpBtn" onclick="wrapRpSend()">남기기</button>
      </div>` : `<div class="hint" style="margin:0">로그인하면 글을 남길 수 있어요.</div>`}
    </div>
    <div class="section-title" id="wrRpTitle">${wrapRpTitle()}</div>
    <div id="wrRpList">${wrapRpListHtml()}</div>`;
}
function wrapRpCount(){ const t = document.getElementById('wrRpText'), c = document.getElementById('wrRpCnt'); if (t && c) c.textContent = `${t.value.length}/${WRAP_RP_MAX}`; }
function wrapRpRefresh(){ const l = document.getElementById('wrRpList'), t = document.getElementById('wrRpTitle'); if (l) l.innerHTML = wrapRpListHtml(); if (t) t.textContent = wrapRpTitle(); }
async function wrapRpSend(){
  if (_wrapRpBusy) return; const me = getMe(); if (me == null) return;
  const ta = document.getElementById('wrRpText'), an = document.getElementById('wrRpAnon'); if (!ta) return;
  const text = ta.value.trim().replace(/\n{3,}/g, '\n\n').slice(0, WRAP_RP_MAX);
  if (!text) { toast('한마디를 적어 주세요'); return; }
  if ((_wrapRp || []).filter(wrapRpIsMine).length >= WRAP_RP_LIMIT) { toast(`한 사람이 ${WRAP_RP_LIMIT}개까지 남길 수 있어요`); return; }
  const anon = !!(an && an.checked);
  _wrapRpBusy = true; const btn = document.getElementById('wrRpBtn'); if (btn) { btn.disabled = true; btn.textContent = '남기는 중…'; }
  try {
    const id = WRAP_RP_PREFIX + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    const now = new Date().toISOString();
    const data = anon ? { text, at: now } : { text, at: now, from: me };   // 익명은 작성자를 저장하지 않는다
    const { error } = await sb.from('club_settings').insert({ id, data, updated_at: now });
    if (error) throw error;
    if (anon) { try { localStorage.setItem(WRAP_RP_MINE_KEY, JSON.stringify(wrapRpMine().concat(id).slice(-300))); } catch(e){} }
    ta.value = ''; if (an) an.checked = false; wrapRpCount();
    try { await wrapRpLoad(); } catch(e){ _wrapRp = [Object.assign({ id }, data)].concat(_wrapRp || []); }
    wrapRpRefresh(); toast('롤링 페이퍼에 남겼어요');
  } catch(e){ toast('남기지 못했어요. 잠시 뒤 다시 시도해 주세요'); }
  _wrapRpBusy = false; if (btn) { btn.disabled = false; btn.textContent = '남기기'; }
}
// 지우기 — 확인 창 대신 같은 버튼을 한 번 더 누르게 한다(4초 안에)
async function wrapRpDel(id){
  const x = (_wrapRp || []).find(v => v.id === id) || [].concat(...Object.keys(_wrapRpC).map(k => _wrapRpC[k])).find(v => v.id === id);
  if (!x || !wrapRpCanDel(x)) return;
  const redraw = () => { wrapRpRefresh(); wrapRpModalRefresh(); };
  if (_wrapRpAsk !== id) { _wrapRpAsk = id; redraw(); setTimeout(() => { if (_wrapRpAsk === id) { _wrapRpAsk = null; redraw(); } }, 4000); return; }
  _wrapRpAsk = null;
  try {
    const { error } = await sb.from('club_settings').update({ data: { hidden: true, at: x.at || null }, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) throw error;
    if (x.re) _wrapRpC[x.re] = (_wrapRpC[x.re] || []).filter(v => v.id !== id); else _wrapRp = _wrapRp.filter(v => v.id !== id);
    redraw(); toast('지웠어요');
  } catch(e){ redraw(); toast('지우지 못했어요. 잠시 뒤 다시 시도해 주세요'); }
}
/* ---------- 2026 베스트 팀 — 회원이 뽑는 올해의 7명 (2026-12-31 총괄 요청) ----------
   · 각자 고르는 것: 포메이션(수비-미들-공격: 1-2-1 · 1-1-2 · 2-1-1) + 선발 5(키퍼 1 · 필드 4, 성별 무관) + 여자 2명.
     본인은 못 넣고, 한 사람은 한 자리만.
   · 필드 4자리는 o0~o3 — 뒤(수비)에서 앞(공격)으로, 같은 줄은 왼쪽→오른쪽 순서. 어느 자리가 어느 줄인지는 포메이션이 정한다
     (1-2-1: 수비 / 왼쪽 미들 · 오른쪽 미들 / 공격). 포메이션을 바꿔도 고른 사람은 그 순서대로 남는다.
   · 선발 5명이 남자로만 채워지는 쏠림을 줄이려고 '선발에 여자 1명 이상' 규칙을 둔다(총괄이 끌 수 있음: bestTeam.minF).
   · 후보 = 그해 풋살을 한 번이라도 뛴 회원(친구 제외). 이름 일부나 초성(ㅂㅅㅎ)으로 찾는다.
   · 저장: club_settings 에 회원마다 한 줄(id = bt2026_<회원 id>) — 자기 줄만 고치므로 서로 덮어쓰지 않는다(롤링 페이퍼와 같은 방식).
   · 집계는 총괄만 본다. 총괄이 '공개'를 켜면 그때 모두에게 최종 팀이 보인다. 누가 누구를 뽑았는지는 어느 화면에도 표시하지 않는다.
   · 운영값(공개·마감·여자 규칙)은 current.bestTeam — 총괄만 쓴다(이 탭 아래 '총괄 전용'에서 바꾼다). */
const WRAP_BT_PREFIX = `bt${WRAP_YEAR}_`;
const WRAP_BT_FORMS = [['121', [1, 2, 1]], ['112', [1, 1, 2]], ['211', [2, 1, 1]]];   // 수비-미들-공격 인원(키퍼 제외 4명)
const WRAP_BT_LINES = [['d', '수비'], ['m', '미들'], ['a', '공격']];
const WRAP_BT_OUT = ['o0', 'o1', 'o2', 'o3'];
const WRAP_BT_WS = ['w1', 'w2'];
const WRAP_BT_START = ['gk'].concat(WRAP_BT_OUT), WRAP_BT_KEYS = WRAP_BT_START.concat(WRAP_BT_WS);
const WRAP_BT_CFG0 = { reveal: false, closed: false, minF: 1 };
let _wrapBt = null, _wrapBtBusy = false, _wrapBtSlot = null;
function wrapBtFormOf(f){ const x = WRAP_BT_FORMS.find(v => v[0] === f); return x ? x[1] : null; }
function wrapBtFormLabel(f){ return String(f || '').split('').join('-'); }
// 포메이션 → 자리 7개의 { k, line, side, label }. 포메이션을 아직 안 골랐으면 1-2-1 모양으로 보여 준다.
function wrapBtSlots(form){
  const n = wrapBtFormOf(form) || wrapBtFormOf('121'), out = [{ k: 'gk', line: 'gk', side: '', label: '키퍼' }]; let i = 0;
  WRAP_BT_LINES.forEach(([ln, lbl], li) => { for (let j = 0; j < n[li]; j++) out.push({ k: WRAP_BT_OUT[i++], line: ln, side: n[li] === 2 ? (j ? 'r' : 'l') : '', label: n[li] === 2 ? `${j ? '오른쪽' : '왼쪽'} ${lbl}` : lbl }); });
  WRAP_BT_WS.forEach(k => out.push({ k, line: 'w', side: '', label: '여자' }));
  return out;
}

// 이름 찾기 — 이름 일부("승한") · 초성("ㅂㅅㅎ") · 섞어 쓰기("박ㅅ") 모두 된다.
// 한글은 입력 도중 글자가 계속 바뀌므로(박 → 밗 → 박스 → 박승) 마지막 글자는 '치는 중'으로 보고 느슨하게 맞춘다.
const WRAP_CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const WRAP_JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const WRAP_JONG2 = { 'ㄳ': 'ㄱㅅ', 'ㄵ': 'ㄴㅈ', 'ㄶ': 'ㄴㅎ', 'ㄺ': 'ㄹㄱ', 'ㄻ': 'ㄹㅁ', 'ㄼ': 'ㄹㅂ', 'ㄽ': 'ㄹㅅ', 'ㄾ': 'ㄹㅌ', 'ㄿ': 'ㄹㅍ', 'ㅀ': 'ㄹㅎ', 'ㅄ': 'ㅂㅅ' };
function wrapHan(ch){ const c = ch.charCodeAt(0) - 0xAC00; return (c >= 0 && c <= 11171) ? { cho: Math.floor(c / 588), jung: Math.floor((c % 588) / 28), jong: c % 28 } : null; }
function wrapHanMake(cho, jung, jong){ return String.fromCharCode(0xAC00 + cho * 588 + jung * 28 + jong); }
function wrapNameMatch(name, q){
  const n = String(name || '').replace(/\s+/g, '').toLowerCase(), k = String(q || '').replace(/\s+/g, '').toLowerCase();
  if (!k) return true;
  const one = (a, b, last) => { if (a === b) return true; const hb = wrapHan(b); if (!hb) return false;
    if (WRAP_CHO.includes(a)) return WRAP_CHO[hb.cho] === a;                                   // 초성만 친 글자
    const ha = wrapHan(a); return !!(last && ha && ha.jong === 0 && ha.cho === hb.cho && ha.jung === hb.jung); };   // 받침을 아직 안 친 마지막 글자
  const hit = kk => { for (let i = 0; i + kk.length <= n.length; i++) { let ok = true;
      for (let j = 0; j < kk.length; j++) { if (!one(kk[j], n[i + j], j === kk.length - 1)) { ok = false; break; } }
      if (ok) return true; } return false; };
  if (hit(k)) return true;
  const h = wrapHan(k[k.length - 1]);                                                        // 마지막 글자의 받침이 사실은 다음 글자의 첫소리인 경우(밗 = 박 + ㅅ, 밧 = 바 + ㅅ)
  if (h && h.jong) { const j = WRAP_JONG[h.jong], two = WRAP_JONG2[j];
    const alt = two ? wrapHanMake(h.cho, h.jung, WRAP_JONG.indexOf(two[0])) + two[1] : (WRAP_CHO.includes(j) ? wrapHanMake(h.cho, h.jung, 0) + j : '');
    if (alt && hit(k.slice(0, -1) + alt)) return true; }
  return false;
}

async function wrapBtLoad(){
  const me = getMe();
  if (!_wrapBt) {
    const tb = await fetchTeamBuilder();
    if (!tb || !Array.isArray(tb.players)) throw new Error('teambuilder');
    const cnt = {};
    (tb.sessions || []).forEach(s => { if (!s || !s.date || !s.date.startsWith(WRAP_YEAR) || (s.type || '풋살') !== '풋살') return; (s.attendees || []).forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }); });
    const pool = tb.players.filter(p => typeof p.id === 'number' && (p.status || 'active') !== 'friends' && cnt[p.id])
      .map(p => ({ id: p.id, name: p.name, g: capGender(p), n: cnt[p.id] })).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    const meP = me != null ? tb.players.find(p => p.id === me) : null;
    _wrapBt = { pool, byId: Object.fromEntries(pool.map(p => [p.id, p])), canVote: !!(meP && (meP.status || 'active') !== 'friends'),
      draft: {}, form: null, saved: null, savedForm: null, savedAt: null, rows: null, mineLoaded: false, cfg: Object.assign({}, WRAP_BT_CFG0) };
  }
  const b = _wrapBt;
  try { const st = await fetchSettings(); b.cfg = Object.assign({}, WRAP_BT_CFG0, (st && st.bestTeam) || {}); } catch(e){}
  if (me != null && !b.mineLoaded) {   // 내 팀은 처음 한 번만 읽는다 — 탭을 오가도 고치던 내용이 유지되게
    const { data, error } = await sb.from('club_settings').select('id,data').eq('id', WRAP_BT_PREFIX + me).maybeSingle();
    if (error) throw error;
    const r = data ? wrapBtParse(data) : null;
    if (r) { b.saved = r.pick; b.savedForm = r.form; b.savedAt = r.at; b.draft = Object.assign({}, r.pick); b.form = r.form; }
    b.mineLoaded = true;
  }
  b.rows = null;
  if (isAdmin() || b.cfg.reveal) {     // 집계는 총괄, 또는 공개된 뒤에만 읽는다
    let rows = [];
    for (let from = 0; from < 5000; from += 1000) {
      const { data, error } = await sb.from('club_settings').select('id,data').like('id', WRAP_BT_PREFIX + '%').order('id').range(from, from + 999);
      if (error) throw error;
      rows = rows.concat(data || []); if (!data || data.length < 1000) break;
    }
    b.rows = rows.map(wrapBtParse).filter(Boolean);
  }
  return b;
}
// 저장된 줄 → { from, form, pick, at }. 형식·규칙에 안 맞는 줄은 null(집계에서 뺀다 — 누구나 쓸 수 있는 테이블이라 걸러서 읽는다)
function wrapBtParse(r){
  const d = r && r.data; if (!d || d.kind !== 'bt' || typeof d.from !== 'number' || r.id !== WRAP_BT_PREFIX + d.from || !wrapBtFormOf(d.form) || !d.pick || typeof d.pick !== 'object') return null;
  const pick = {};
  for (const k of WRAP_BT_KEYS) { const v = d.pick[k]; if (typeof v !== 'number' || !_wrapBt.byId[v] || v === d.from) return null; pick[k] = v; }
  if (new Set(Object.values(pick)).size !== WRAP_BT_KEYS.length) return null;
  if (WRAP_BT_WS.some(k => _wrapBt.byId[pick[k]].g !== '여')) return null;
  return { from: d.from, form: d.form, pick, at: typeof d.at === 'string' ? d.at : null };
}
// 저장할 수 있는 상태인지 — 문제가 있으면 안내 문구, 없으면 ''
function wrapBtCheck(pick, form, me){
  const b = _wrapBt, ids = WRAP_BT_KEYS.map(k => pick[k]);
  if (!wrapBtFormOf(form)) return '포메이션을 골라 주세요';
  const left = ids.filter(v => v == null).length;
  if (left) return `${left}자리가 비어 있어요`;
  if (new Set(ids).size !== ids.length) return '같은 사람이 두 자리에 있어요';
  if (ids.some(id => id === me || !b.byId[id])) return '고를 수 없는 사람이 들어 있어요';
  if (WRAP_BT_WS.some(k => b.byId[pick[k]].g !== '여')) return '여자 2명 자리에는 여자 회원만 넣을 수 있어요';
  const minF = Number(b.cfg.minF) || 0;
  if (minF && WRAP_BT_START.filter(k => b.byId[pick[k]].g === '여').length < minF) return `선발 5명 안에 여자 회원이 ${minF}명 이상 있어야 해요`;
  return '';
}
// 집계 — 포메이션은 가장 많이 고른 것(동률이면 1-2-1 · 1-1-2 · 2-1-1 순). 사람은 '줄'(키퍼·수비·미들·공격)별 득표로 센다:
// 누가 어떤 포메이션으로 뽑았든 수비 자리에 넣었으면 수비 1표. 득표가 많은 (줄, 사람)부터 그 포메이션의 인원만큼 채우고, 한 사람은 한 자리만.
// 두 명인 줄의 왼쪽·오른쪽은 그 사람이 어느 쪽으로 더 많이 뽑혔는지로 정한다. 여자 2명은 선발에 든 사람을 빼고 뽑는다. 동률은 전체 득표 → 이름순.
function wrapBtTally(rows){
  const b = _wrapBt, line = { gk: {}, d: {}, m: {}, a: {} }, side = {}, w = {}, tot = {}, forms = {};
  WRAP_BT_FORMS.forEach(([f]) => { forms[f] = 0; });
  rows.forEach(r => {
    forms[r.form]++;
    wrapBtSlots(r.form).forEach(s => { const id = r.pick[s.k]; tot[id] = (tot[id] || 0) + 1;
      if (s.line === 'w') { w[id] = (w[id] || 0) + 1; return; }
      line[s.line][id] = (line[s.line][id] || 0) + 1;
      if (s.side) { const sv = (side[s.line + id] = side[s.line + id] || { l: 0, r: 0 }); sv[s.side]++; } });
  });
  const form = WRAP_BT_FORMS.map(([f]) => f).sort((x, y) => forms[y] - forms[x])[0];   // sort 는 순서를 지키므로 동률이면 앞의 것
  const cmp = (x, y) => y.v - x.v || tot[y.id] - tot[x.id] || b.byId[x.id].name.localeCompare(b.byId[y.id].name, 'ko');
  const rank = map => Object.keys(map).map(id => ({ id: Number(id), v: map[id] })).sort(cmp);
  const lineRank = {}; Object.keys(line).forEach(ln => { lineRank[ln] = rank(line[ln]); });
  const wRank = rank(w);
  const n = wrapBtFormOf(form), cap = { gk: 1, d: n[0], m: n[1], a: n[2] }, got = { gk: [], d: [], m: [], a: [] }, used = new Set();
  const cand = []; Object.keys(lineRank).forEach(ln => lineRank[ln].forEach(x => cand.push({ ln, id: x.id, v: x.v })));
  cand.sort(cmp).forEach(c => { if (got[c.ln].length >= cap[c.ln] || used.has(c.id)) return; got[c.ln].push(c); used.add(c.id); });
  const team = {}, votes = {};
  Object.keys(got).forEach(ln => {
    const slots = wrapBtSlots(form).filter(s => s.line === ln); let ps = got[ln].slice();
    if (ps.length === 2) { const lean = c => { const sv = side[ln + c.id] || { l: 0, r: 0 }; return sv.l - sv.r; }; if (lean(ps[1]) > lean(ps[0])) ps.reverse(); }
    slots.forEach((s, i) => { team[s.k] = ps[i] ? ps[i].id : null; votes[s.k] = ps[i] ? ps[i].v : 0; });
  });
  const ws = wRank.filter(x => !used.has(x.id)).slice(0, WRAP_BT_WS.length);
  WRAP_BT_WS.forEach((k, i) => { team[k] = ws[i] ? ws[i].id : null; votes[k] = ws[i] ? ws[i].v : 0; });
  return { n: rows.length, forms, form, lineRank, wRank, team, votes, startF: WRAP_BT_START.filter(k => team[k] != null && b.byId[team[k]].g === '여').length };
}
// 경기장 그림(위가 공격) — edit: 눌러서 고르는 버튼 / votes: 자리 밑에 득표 수(총괄 집계용)
function wrapBtPitchHtml(pick, form, o){
  o = o || {}; const b = _wrapBt, all = wrapBtSlots(form);
  const slot = s => { const id = pick[s.k], p = id != null ? b.byId[id] : null;
    const inner = `<span class="wr-bt-pos">${s.label}</span><span class="wr-bt-nm">${p ? esc(p.name) : (o.edit ? '선택' : '—')}</span>${o.votes && p ? `<span class="wr-bt-v">${o.votes[s.k]}표</span>` : ''}`;
    return o.edit ? `<button type="button" class="wr-bt-slot ${s.k}${p ? ' on' : ''}" onclick="wrapBtPick('${s.k}')">${inner}</button>` : `<div class="wr-bt-slot ${s.k}${p ? ' on' : ''}">${inner}</div>`; };
  const row = ln => { const ss = all.filter(s => s.line === ln); return `<div class="wr-bt-row n${ss.length}">${ss.map(slot).join('')}</div>`; };
  return `<div class="wr-bt-pitch">${row('a')}${row('m')}${row('d')}${row('gk')}</div>
    <div class="wr-bt-fl">여자 2명</div>
    <div class="wr-bt-f">${all.filter(s => s.line === 'w').map(slot).join('')}</div>`;
}
function wrapBtDirty(){ const b = _wrapBt; return (b.form || null) !== (b.savedForm || null) || WRAP_BT_KEYS.some(k => (b.draft[k] == null ? null : b.draft[k]) !== (b.saved && b.saved[k] != null ? b.saved[k] : null)); }
function wrapBtHtml(){
  const b = _wrapBt, me = getMe();
  if (!b) return `<div class="card"><div class="empty">베스트 팀을 불러오지 못했어요.</div></div>`;
  const tal = b.rows ? wrapBtTally(b.rows) : null, minF = Number(b.cfg.minF) || 0;
  let h = '';
  if (b.cfg.reveal && tal && tal.n) h += `
    <div class="section-title">멤버들이 뽑은 ${WRAP_YEAR} 베스트 팀</div>
    <div class="card">${wrapBtPitchHtml(tal.team, tal.form)}<div class="wr-bt-st">포메이션 ${wrapBtFormLabel(tal.form)} · ${tal.n}명이 뽑았어요.</div></div>`;
  h += `
    <div class="section-title">나의 ${WRAP_YEAR} 베스트 팀${wrapQ('bt')}</div>
    <div class="wr-tip hidden" id="wrTip-bt">좋아하는 포메이션(수비-미들-공격)을 고르고, 키퍼와 필드 4명, 여자 2명 — 모두 7명을 뽑아요.${minF ? ` 선발 5명 안에 여자 회원이 ${minF}명 이상 있어야 해요.` : ''} 본인은 넣을 수 없고, 한 사람은 한 자리만 맡아요. 후보는 올해 풋살을 한 번이라도 뛴 회원이에요. 누가 누구를 뽑았는지는 어디에도 표시하지 않고, 결과는 나중에 한꺼번에 공개해요.</div>`;
  if (me == null || !b.canVote) h += `<div class="card"><div class="hint" style="margin:0">${me == null ? '로그인하면 베스트 팀을 뽑을 수 있어요.' : '회원만 뽑을 수 있어요.'}</div></div>`;
  else if (b.cfg.closed) h += `<div class="card">${b.saved ? wrapBtPitchHtml(b.saved, b.savedForm) + `<div class="wr-bt-st">마감됐어요. 내가 뽑은 팀이에요 · 포메이션 ${wrapBtFormLabel(b.savedForm)}</div>` : `<div class="hint" style="margin:0">마감됐어요. 뽑은 팀이 없어요.</div>`}</div>`;
  else {
    const err = wrapBtCheck(b.draft, b.form, me), dirty = wrapBtDirty(), touched = !!b.form || WRAP_BT_KEYS.some(k => b.draft[k] != null);
    const st = err ? (touched ? err : '포메이션을 고르고, 자리를 눌러 이름이나 초성으로 찾아 넣어 주세요.')
      : dirty ? (b.saved ? '바뀐 내용이 있어요. 저장을 눌러야 반영돼요.' : '다 골랐어요. 저장을 눌러 주세요.') : '저장됐어요. 마감 전까지 바꿀 수 있어요.';
    h += `<div class="card">
      <div class="wr-bt-fm"><span class="wr-bt-fml">포메이션<small>수비-미들-공격</small></span><span class="wr-bt-fmb">${WRAP_BT_FORMS.map(([f]) => `<button type="button" class="${b.form === f ? 'on' : ''}" onclick="wrapBtForm('${f}')">${wrapBtFormLabel(f)}</button>`).join('')}</span></div>
      ${wrapBtPitchHtml(b.draft, b.form, { edit: true })}
      <div class="wr-bt-st${!err && dirty ? ' warn' : ''}">${st}</div>
      <div class="wr-bt-act">
        <button type="button" class="btn" ${(err || !dirty || _wrapBtBusy) ? 'disabled' : ''} onclick="wrapBtSave()">${_wrapBtBusy ? '저장 중…' : (b.saved && !dirty ? '저장됨' : '저장')}</button>
        ${dirty && b.saved ? `<button type="button" class="btn ghost sm" onclick="wrapBtReset()">되돌리기</button>` : ''}
      </div></div>`;
  }
  if (isAdmin()) h += wrapBtAdminHtml(tal);
  return h;
}
function wrapBtRefresh(){ const el = document.getElementById('wrBt'); if (el) el.innerHTML = wrapBtHtml(); }
function wrapBtReset(){ const b = _wrapBt; if (!b) return; b.draft = Object.assign({}, b.saved || {}); b.form = b.savedForm || null; wrapBtRefresh(); }
// 포메이션 고르기 — 고른 사람은 뒤→앞, 왼쪽→오른쪽 순서 그대로 새 모양에 놓인다
function wrapBtForm(f){ const b = _wrapBt; if (!b || b.cfg.closed || _wrapBtBusy || !wrapBtFormOf(f)) return; b.form = f; wrapBtRefresh(); }
// 자리 고르기 창 — 화면 위쪽에 띄운다(키보드가 올라와도 목록이 가리지 않게)
function wrapBtPick(k){
  const b = _wrapBt; if (!b || b.cfg.closed || _wrapBtBusy || !WRAP_BT_KEYS.includes(k)) return;
  _wrapBtSlot = k;
  const lbl = wrapBtSlots(b.form).find(s => s.k === k).label, isW = k[0] === 'w';
  let h = document.getElementById('mmHost'); if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  h.innerHTML = `<div class="mm-back wr-bt-back" onclick="if(event.target===this)wrapBtPickClose()"><div class="mm-box">
      <div class="mm-head"><div><div class="mm-name">${lbl} 고르기</div><div class="hint" style="margin:2px 0 0">${isW ? '여자 회원만 나와요.' : '성별 상관없이 고를 수 있어요.'}</div></div><button type="button" class="mm-x" onclick="wrapBtPickClose()">×</button></div>
      <input type="search" id="wrBtQ" class="wr-bt-q" placeholder="이름 또는 초성 (예: ㅂㅅㅎ)" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" oninput="wrapBtFilter()">
      <div id="wrBtList" class="wr-bt-list"></div>
      ${b.draft[k] != null ? `<button type="button" class="btn ghost sm" style="width:100%;margin-top:10px" onclick="wrapBtSet('${k}',null)">이 자리 비우기</button>` : ''}
    </div></div>`;
  wrapBtFilter();
  const q = document.getElementById('wrBtQ'); if (q) { try { q.focus(); } catch(e){} }
}
function wrapBtPickClose(){ _wrapBtSlot = null; closeMemberCard(); }
function wrapBtFilter(){
  const b = _wrapBt, k = _wrapBtSlot, box = document.getElementById('wrBtList'); if (!b || !k || !box) return;
  const qEl = document.getElementById('wrBtQ'), q = qEl ? qEl.value : '', me = getMe(), isW = k[0] === 'w';
  const where = {}; wrapBtSlots(b.form).forEach(s => { if (b.draft[s.k] != null) where[b.draft[s.k]] = s; });
  const qn = q.replace(/\s+/g, '').length;
  const head = p => qn && wrapNameMatch(p.name.replace(/\s+/g, '').slice(0, qn + 1), q) && wrapNameMatch(p.name.replace(/\s+/g, '').slice(0, 1), q.replace(/\s+/g, '').slice(0, 1)) ? 0 : 1;   // 이름 첫머리부터 맞는 사람을 위로
  const list = b.pool.filter(p => p.id !== me && (!isW || p.g === '여') && wrapNameMatch(p.name, q)).sort((x, y) => head(x) - head(y));
  box.innerHTML = list.length ? list.map(p => { const w = where[p.id], cur = !!(w && w.k === k);
      return `<button type="button" class="wr-bt-opt${cur ? ' on' : ''}" onclick="wrapBtSet('${k}',${p.id})"><span class="nm">${esc(p.name)}</span>${p.g === '여' ? '<span class="g">여</span>' : ''}${cur ? '<span class="at">지금 이 자리</span>' : w ? `<span class="at">${w.label} 자리에서 옮기기</span>` : ''}</button>`; }).join('')
    : `<div class="empty" style="padding:18px 0;font-size:13px">찾는 이름이 없어요.</div>`;
}
// 자리에 넣기(id=null 이면 비우기). 다른 자리에 있던 사람을 고르면 두 자리를 맞바꾼다(맞바꿀 수 없으면 그 자리는 비운다).
function wrapBtSet(k, id){
  const b = _wrapBt; if (!b || b.cfg.closed || !WRAP_BT_KEYS.includes(k)) return;
  if (id != null) {
    const p = b.byId[id]; if (!p || id === getMe() || (k[0] === 'w' && p.g !== '여')) return;
    const from = WRAP_BT_KEYS.find(s => s !== k && b.draft[s] === id);
    if (from) { const prev = b.draft[k], pp = prev != null ? b.byId[prev] : null; b.draft[from] = (pp && (from[0] !== 'w' || pp.g === '여')) ? prev : null; }
    b.draft[k] = id;
  } else b.draft[k] = null;
  wrapBtPickClose(); wrapBtRefresh();
}
async function wrapBtSave(){
  const b = _wrapBt, me = getMe(); if (!b || me == null || !b.canVote || _wrapBtBusy || b.cfg.closed) return;
  const err = wrapBtCheck(b.draft, b.form, me); if (err) { toast(err); return; }
  _wrapBtBusy = true; wrapBtRefresh();
  try {
    // 총괄이 방금 마감했거나 규칙을 바꿨을 수 있으니 저장 직전에 운영값을 다시 읽는다
    const { data: row, error: e0 } = await sb.from('club_settings').select('data').eq('id', 'current').maybeSingle();
    if (e0) throw e0;
    b.cfg = Object.assign({}, WRAP_BT_CFG0, (row && row.data && row.data.bestTeam) || {});
    if (b.cfg.closed) { toast('방금 마감됐어요'); _wrapBtBusy = false; wrapBtRefresh(); return; }
    const err2 = wrapBtCheck(b.draft, b.form, me); if (err2) { toast(err2); _wrapBtBusy = false; wrapBtRefresh(); return; }
    const now = new Date().toISOString(), form = b.form, pick = {}; WRAP_BT_KEYS.forEach(k => { pick[k] = b.draft[k]; });
    const { error } = await sb.from('club_settings').upsert({ id: WRAP_BT_PREFIX + me, data: { kind: 'bt', from: me, form, pick, at: now }, updated_at: now });
    if (error) throw error;
    b.saved = pick; b.savedForm = form; b.savedAt = now; b.draft = Object.assign({}, pick);
    if (b.rows) b.rows = b.rows.filter(r => r.from !== me).concat([{ from: me, form, pick: Object.assign({}, pick), at: now }]);
    toast('베스트 팀을 저장했어요');
  } catch(e){ toast('저장하지 못했어요. 잠시 뒤 다시 시도해 주세요'); }
  _wrapBtBusy = false; wrapBtRefresh();
}
// ── 총괄 전용: 집계 + 운영값 ──
function wrapBtAdminHtml(tal){
  const b = _wrapBt, c = b.cfg, minF = Number(c.minF) || 0;
  const tg = (key, onVal, offVal, isOn, lOn, lOff) => `<span class="act-toggle"><button type="button" class="${isOn ? 'on' : ''}" onclick="wrapBtCfg('${key}',${onVal})">${lOn}</button><button type="button" class="${isOn ? '' : 'on'}" onclick="wrapBtCfg('${key}',${offVal})">${lOff}</button></span>`;
  const nm = id => esc((b.byId[id] || {}).name || '');
  const top = list => list.length ? list.slice(0, 5).map(x => `${nm(x.id)} <b>${x.v}</b>`).join(' · ') : '<span class="wr-dim">—</span>';
  const voters = (b.rows || []).map(r => { const p = PLAYERS.find(v => v.id === r.from); return p ? p.name : '회원'; }).sort((x, y) => x.localeCompare(y, 'ko'));
  return `
    <div class="section-title">총괄 전용 · 베스트 팀 집계${wrapQ('bta')}</div>
    <div class="wr-tip hidden" id="wrTip-bta">이 아래는 총괄에게만 보여요. '공개'를 켜면 맨 위에 최종 팀(이름만, 득표 수 없이)이 모든 회원에게 보여요. 포메이션은 가장 많이 고른 것으로 정하고, 사람은 줄(키퍼 · 수비 · 미들 · 공격)별 득표로 세요 — 어떤 포메이션으로 뽑았든 수비 자리에 넣었으면 수비 1표예요. 한 사람은 한 자리만 맡도록 득표가 많은 자리부터 채우고, 여자 2명은 선발에 든 사람을 빼고 뽑아요. 동률은 전체 득표, 그다음 이름순이에요.</div>
    <div class="card">
      <div class="wr-bt-cfg"><span>결과</span>${tg('reveal', 'true', 'false', !!c.reveal, '공개', '비공개')}</div>
      <div class="wr-bt-cfg"><span>받기</span>${tg('closed', 'false', 'true', !c.closed, '받는 중', '마감')}</div>
      <div class="wr-bt-cfg"><span>선발 5명에 여자 1명 이상</span>${tg('minF', '1', '0', !!minF, '필수', '없음')}</div>
      <div class="wr-bt-st">참여 ${tal ? tal.n : 0}명${voters.length ? ` — ${voters.map(esc).join(' · ')}` : ''}</div>
    </div>
    ${tal && tal.n ? `<div class="card">
      ${wrapBtPitchHtml(tal.team, tal.form, { votes: tal.votes })}
      <div class="wr-bt-st">포메이션 ${wrapBtFormLabel(tal.form)}</div>
      ${tal.startF ? '' : `<div class="wr-bt-st warn">지금 집계로는 선발 5명에 여자 회원이 없어요.</div>`}
    </div>
    <div class="card">
      <div class="wr-row"><span class="wr-lb">포메이션</span><span class="wr-nm">${WRAP_BT_FORMS.map(([f]) => f).sort((x, y) => tal.forms[y] - tal.forms[x]).map(f => `${wrapBtFormLabel(f)} <b>${tal.forms[f]}</b>`).join(' · ')}</span></div>
      <div class="wr-row"><span class="wr-lb">키퍼</span><span class="wr-nm">${top(tal.lineRank.gk)}</span></div>
      ${WRAP_BT_LINES.map(([ln, l]) => `<div class="wr-row"><span class="wr-lb">${l}</span><span class="wr-nm">${top(tal.lineRank[ln])}</span></div>`).join('')}
      <div class="wr-row"><span class="wr-lb">여자 2명</span><span class="wr-nm">${top(tal.wRank)}</span></div>
    </div>` : ''}`;
}
async function wrapBtCfg(key, val){
  const b = _wrapBt; if (!isAdmin() || !b || !(key in WRAP_BT_CFG0) || _wrapBtBusy) return;
  if (b.cfg[key] === val) return;
  if (key === 'reveal' && val && !confirm('집계 결과(최종 팀)를 모든 회원에게 공개할까요?')) return;
  _wrapBtBusy = true;
  const next = Object.assign({}, b.cfg, { [key]: val });
  let ok = false; try { ok = await saveSettings({ bestTeam: next }); } catch(e){ ok = false; }   // saveSettings 가 최신값을 다시 읽어 bestTeam 키만 바꾼다
  _wrapBtBusy = false;
  if (!ok) { toast('저장하지 못했어요'); return; }
  b.cfg = next; wrapBtRefresh();
  toast(key === 'reveal' ? (val ? '결과를 공개했어요' : '결과를 비공개로 돌렸어요') : key === 'closed' ? (val ? '마감했어요' : '다시 받기 시작했어요') : (val ? '선발에 여자 1명 이상 필수' : '선발 여자 규칙을 껐어요'));
}
// 전체 결산 섹션 바로가기 — 위에 붙은 탭 높이만큼 비켜서 스크롤
function wrapGo(k){
  const t = document.getElementById('wrS-' + k); if (!t) return;
  const tabs = document.querySelector('.wr-tabs'); const off = tabs ? tabs.getBoundingClientRect().height : 0;
  let safe = 0; try { const p = document.createElement('div'); p.style.cssText = 'position:fixed;top:0;left:-9999px;height:env(safe-area-inset-top)'; document.body.appendChild(p); safe = p.getBoundingClientRect().height; p.remove(); } catch(e){}
  const y = t.getBoundingClientRect().top + window.scrollY - off - safe - 10;
  _wrapSpyHold = Date.now() + 900; setTimeout(wrapSpy, 950);   // 부드럽게 이동하는 동안 지나치는 섹션으로 표시가 튀지 않게
  try { window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' }); } catch(e){ window.scrollTo(0, Math.max(0, y)); }
  wrapSecOn(k);
}
function wrapFillThumbs(){
  [['club', 'wrThumbClub'], ['me', 'wrThumbMe'], ['award', 'wrThumbAward']].forEach(([k, id]) => { const th = document.getElementById(id); if (th && _wrapFiles[k]) th.innerHTML = `<img src="${_wrapFiles[k].url}" alt="공유 이미지 미리보기">`; });
}

/* ---------- 공유 이미지 (1080×1440, 3:4 — 2027-01-03 총괄: 전부 1080×1440으로) ---------- */
async function wrapPrepare(){
  const d = _wrapData; if (!d) return;
  try { if (document.fonts && document.fonts.load) await Promise.race([Promise.all([document.fonts.load('120px Anton'), document.fonts.load('800 40px Pretendard')]), new Promise(r => setTimeout(r, 2500))]); } catch(e){}
  let logo = null;
  try { logo = await new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = 'scf_logo.png'; }); } catch(e){}
  // 획득한 뱃지 아이콘(SVG → 이미지). 일부 브라우저는 SVG를 그린 캔버스를 내보내지 못해서, 실패하면 뱃지 없이 다시 그린다
  let badgeImgs = [];
  try { if (d.me && d.me.badges && typeof BADGE_DEFS !== 'undefined') badgeImgs = (await Promise.all(BADGE_DEFS.filter(([k]) => d.me.badges[k] && d.me.badges[k].got).map(([k, nm, , svg]) => new Promise(res => { const im = new Image(); im.onload = () => res({ im, k, nm }); im.onerror = () => res(null);
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="144" height="144">${svg}</svg>`); })))).filter(Boolean); } catch(e){ badgeImgs = []; }
  let bgImg = null;
  try { bgImg = await new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = 'scf_bg.png'; }); } catch(e){}
  for (const kind of (d.me ? (d.me.award ? ['club', 'me', 'award'] : ['club', 'me']) : ['club'])) {
    try {
      const toBlob = cv => new Promise(r => { try { cv.toBlob(r, 'image/png'); } catch(e){ r(null); } });
      let blob = await toBlob(wrapDraw(kind, d, logo, bgImg, kind === 'me' ? badgeImgs : []));
      if (!blob && kind === 'me' && badgeImgs.length) blob = await toBlob(wrapDraw(kind, d, logo, bgImg, []));
      if (!blob) continue;
      if (_wrapFiles[kind] && _wrapFiles[kind].url) { try { URL.revokeObjectURL(_wrapFiles[kind].url); } catch(e){} }
      const name = `soccoffee-${WRAP_YEAR}${kind === 'me' ? '-me' : kind === 'award' ? '-award' : ''}.png`;
      let file = null; try { file = new File([blob], name, { type: 'image/png' }); } catch(e){}
      _wrapFiles[kind] = { file, blob, name, url: URL.createObjectURL(blob) };
      wrapFillThumbs();
    } catch(e){}
  }
}

function wrapDraw(kind, d, logo, bg, badges){
  const W = 1080, H = 1440, M = 84;   // 나의 · 전체 · 상장 모두 1080×1440(2027-01-03 총괄)
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const DISP = '"Anton", "Pretendard", sans-serif', BODY = '"Pretendard", -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const GOLD = '#ddd6b6', CREAM = '#f1ecdb', MUTED = '#a9b8a0', MINT = '#6fb894', RULE = 'rgba(221,214,182,.22)';
  // 배경: 경기장 사진 + 어두운 그라데이션(글자가 읽히게)
  c.fillStyle = '#0c1811'; c.fillRect(0, 0, W, H);
  if (bg) { const sc = Math.max(W / bg.width, H / bg.height), bw = bg.width * sc, bh = bg.height * sc; c.drawImage(bg, (W - bw) / 2, (H - bh) / 2, bw, bh); }
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(10,22,15,.80)'); g.addColorStop(.5, 'rgba(10,22,15,.88)'); g.addColorStop(1, 'rgba(6,13,9,.97)');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(221,214,182,.28)'; c.lineWidth = 2; c.strokeRect(36, 36, W - 72, H - 72);
  const text = (t, x, y, font, color, align) => { c.font = font; c.fillStyle = color; c.textAlign = align || 'left'; c.textBaseline = 'alphabetic'; c.fillText(String(t), x, y); };
  const width = (t, font) => { c.font = font; return c.measureText(String(t)).width; };
  const rr = (x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
  const line = (x1, y1, x2, y2) => { c.strokeStyle = RULE; c.lineWidth = 2; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  // 숫자(Anton) + 한글 단위(본문 굵게) — Anton엔 한글이 없어 단위는 따로 그린다
  const num = (n, unit, x, y, size, color, align) => {
    const nf = `${size}px ${DISP}`, uf = `800 ${Math.round(size * 0.42)}px ${BODY}`;
    const nw = width(n, nf), uw = unit ? width(unit, uf) + size * 0.06 : 0;
    const sx = align === 'center' ? x - (nw + uw) / 2 : x;
    text(n, sx, y, nf, color, 'left'); if (unit) text(unit, sx + nw + size * 0.06, y, uf, color, 'left');
    return nw + uw;
  };
  const bars = (items, x, y, w, h, hiMax) => {   // items: [{label, v, off}]
    const bw = w / items.length, mx = Math.max(1, ...items.map(i => i.v));
    items.forEach((it, i) => { const bh = it.v ? Math.max(10, it.v / mx * h) : 6, bx = x + i * bw + bw * 0.16, ww = bw * 0.68;
      rr(bx, y + h - bh, ww, bh, Math.min(10, ww / 2)); c.fillStyle = !it.v ? 'rgba(221,214,182,.16)' : (hiMax && it.v === mx ? GOLD : MINT); c.fill();
      if (it.v) text(it.v, bx + ww / 2, y + h - bh - 12, `700 24px ${BODY}`, CREAM, 'center'); else if (it.off) text(it.off, bx + ww / 2, y + h - 18, `600 20px ${BODY}`, MUTED, 'center');
      text(it.label, bx + ww / 2, y + h + 38, `600 24px ${BODY}`, MUTED, 'center'); });
  };
  // 머리
  if (logo && kind !== 'award') { const lh = 96, lw = logo.width / logo.height * lh; c.drawImage(logo, W - M - lw, 76, lw, lh); }   // 로고는 오른쪽 위, 영문 클럽명은 넣지 않는다

  if (kind === 'award') {
    // 상장 — 화면의 상장 카드와 같은 구성(상 이름 · 별명 · 겸하는 상 · 이름 · 문구 · 날짜). 가운데 정렬, 안쪽에 테두리 한 줄 더.
    const aw = d.me.award, cx = W / 2, maxW = W - 2 * M - 60;
    c.strokeStyle = 'rgba(221,214,182,.55)'; c.lineWidth = 3; c.strokeRect(58, 58, W - 116, H - 116);
    const fit = (t, weight, size, min) => { let sz = size; while (sz > min && width(t, `${weight} ${sz}px ${BODY}`) > maxW) sz -= 2; return `${weight} ${sz}px ${BODY}`; };
    const wrap = (t, font, mw) => { const out = []; let cur = ''; String(t).split(' ').forEach(w => { const nx = cur ? cur + ' ' + w : w; if (cur && width(nx, font) > mw) { out.push(cur); cur = w; } else cur = nx; }); if (cur) out.push(cur); return out; };
    text('상      장', cx, 268, `800 40px ${BODY}`, MUTED, 'center');
    const face = wrapAwardFace(aw);
    text(face.head, cx, 416, fit(face.head, 800, 98, 54), GOLD, 'center');
    if (face.sub) text(face.sub, cx, 490, fit(face.sub, 600, 40, 28), CREAM, 'center');
    let y = 490;
    if (aw.also.length) { y += 64; const al = '겸 ' + aw.also.join(' · '); text(al, cx, y, fit(al, 700, 30, 20), MUTED, 'center'); }
    y += 60; line(cx - 90, y, cx + 90, y);
    y += 124; text(d.me.name, cx, y, `800 70px ${BODY}`, CREAM, 'center');
    const cf = `500 38px ${BODY}`, lines = wrap(`위 회원은 ${WRAP_YEAR}년 한 해 동안 ${aw.cite} 이 상장을 드립니다.`, cf, 780);
    y += 48; lines.forEach(l => { y += 64; text(l, cx, y, cf, CREAM, 'center'); });
    text(`${WRAP_YEAR}년 12월 31일`, cx, H - 306, `500 32px ${BODY}`, MUTED, 'center');
    // 수여자 자리에는 글자 대신 싸커피 로고(2027-01-02 총괄). 로고를 못 불러오면 글자로 대신한다.
    if (logo) { const lh = 132, lw = logo.width / logo.height * lh; c.drawImage(logo, cx - lw / 2, H - 278, lw, lh); }
    else text('싸커피 SOCCOFFEE FC', cx, H - 200, `800 38px ${BODY}`, GOLD, 'center');
  } else if (kind === 'club') {
    // 개인 카드와 같은 글씨 크기·배치(2026-12-13 총괄: 전체 카드 글씨가 너무 크다) — 제목 줄 → 지표 9개 → 월별 평균 참석
    text(`${WRAP_YEAR} 결산`, M + 4, 140, `800 38px ${BODY}`, MINT);
    let y = 320;
    const yw = width(WRAP_YEAR, `108px ${DISP}`);
    text(WRAP_YEAR, M, y, `108px ${DISP}`, CREAM);
    y += 44; line(M, y, W - M, y); y += 10;
    const cells = [[d.nSess + '번', '전체 일정'], [d.nFutsal + '번', '풋살'], [(d.nSess - d.nFutsal) + '번', '모임 · 행사'],
      [d.totalAtt.toLocaleString() + '명', '누적 참석'], [d.avg + '명', '평균 참석'], [d.maxS ? d.maxS.n + '명' : '—', '최다 참석'],
      [d.uniq + '명', '함께한 멤버'], [d.newbies.length + '명', '새 멤버'], [d.guests + '명', '게스트']];
    const rh = 175, gw = (W - M * 2) / 3;
    cells.forEach(([v, l], i) => { const cx = M + (i % 3) * gw + gw / 2, cy = y + Math.floor(i / 3) * rh;
      text(v, cx, cy + 78, `800 50px ${BODY}`, CREAM, 'center'); text(l, cx, cy + 124, `500 28px ${BODY}`, MUTED, 'center'); });
    y += rh * 3 + 6; line(M, y, W - M, y);
    text('월별 평균 참석', M, y + 46, `700 26px ${BODY}`, MUTED);
    bars(d.months.map(x => ({ label: x.m, v: x.n ? x.avg : 0 })), M, y + 96, W - M * 2, 195, true);
  } else {
    const me = d.me, pf = me.profile || {};
    // 홈 '내 프로필' 카드의 글씨 비율(화면 1px ≈ 이미지 2.7px)로, 데이터 중심: 등번호·이름·포지션 → 지표 9개 → 월별 참석 → 뱃지
    text(`${WRAP_YEAR} 결산`, M + 4, 140, `800 38px ${BODY}`, MINT);
    // 등번호 · 이름 · 포지션
    let y = 320;
    const jw = me.jersey != null ? width(me.jersey, `108px ${DISP}`) : 0;
    if (me.jersey != null) text(me.jersey, M, y, `108px ${DISP}`, CREAM);
    const nx = M + jw + (jw ? 34 : 0), nf = `800 52px ${BODY}`;
    text(me.name, nx, y - 22, nf, CREAM);
    if (pf.pos && typeof posLabel === 'function') { const pl = posLabel(pf.pos), pfnt = `800 28px ${BODY}`, pw = width(pl, pfnt) + 32, px0 = nx + width(me.name, nf) + 18;
      rr(px0, y - 64, pw, 48, 12); c.fillStyle = GOLD; c.fill(); text(pl, px0 + 16, y - 30, pfnt, '#15281b'); }
    y += 44;
    // 지표 9개 — 전부 올해 기준(가입월·함께한 기간은 뺐다, 2026-12-13 총괄). 홈 카드처럼 굵은 본문 글꼴 값 + 작은 설명
    line(M, y, W - M, y); y += 10;
    const cells = [[me.total + '회', '전체 일정 참여'], [me.futsal + '회', '풋살 참여'], [me.events + '회', '모임 · 행사 참여'],
      [me.rate == null ? '—' : Math.round(me.rate) + '%', '출석률'], [me.rank ? me.rank + '위' : '—', '출석률 순위'], [me.dormRate == null ? '—' : Math.round(me.dormRate) + '%', '휴면율'],
      [me.win == null ? '—' : me.win + '%', '승률'], [me.votes + '표', '받은 표'], [me.badgeGot == null ? '—' : me.badgeGot + '개', '뱃지']];
    const rh = 175, gw = (W - M * 2) / 3;
    cells.forEach(([v, l], i) => { const cx = M + (i % 3) * gw + gw / 2, cy = y + Math.floor(i / 3) * rh;
      text(v, cx, cy + 78, `800 50px ${BODY}`, CREAM, 'center'); text(l, cx, cy + 124, `500 28px ${BODY}`, MUTED, 'center'); });
    y += rh * 3 + 6;
    // 월별 참석
    line(M, y, W - M, y);
    text('월별 참석', M, y + 46, `700 26px ${BODY}`, MUTED);
    bars(me.monthly.map(x => ({ label: x.m, v: x.mine, off: x.dorm ? '휴' : '' })), M, y + 88, W - M * 2, 143, false);
    y += 88 + 143 + 62;
    // 획득한 뱃지
    // 아이콘 아래에 짧은 이름 — 무슨 뱃지인지 한눈에(2026-12-13 총괄)
    if (badges && badges.length) { const SHORT = { summer: '여름', winter: '겨울', league: '리그', soccer: '축구', dinner: '회식', outing: '야유회', day: '데이', driver: '카풀' };
      const bs = 62, slot = Math.min(112, Math.floor((W - M * 2 - 200) / badges.length)); line(M, y, W - M, y);
      text(`${WRAP_YEAR} 뱃지`, M, y + 50, `800 28px ${BODY}`, CREAM); text(`${badges.length}개 획득`, M, y + 86, `500 24px ${BODY}`, MUTED);
      let bx = W - M - badges.length * slot;
      badges.forEach(b => { try { c.drawImage(b.im, bx + (slot - bs) / 2, y + 14, bs, bs); } catch(e){} text(SHORT[b.k] || b.nm, bx + slot / 2, y + 104, `600 23px ${BODY}`, MUTED, 'center'); bx += slot; }); }
  }
  const fy = kind === 'award' ? H - 92 : H - 66;   // 상장은 안쪽 테두리와 겹치지 않게 조금 위로
  text('soccoffee.co.kr', M, fy, `600 26px ${BODY}`, MUTED);
  text('@soccoffee__', W - M, fy, `600 26px ${BODY}`, MUTED, 'right');
  return cv;
}

// kind: 'club' | 'me' | 'award' 또는 배열(['me','award'] — 결산과 상장을 버튼 하나로, 2027-01-03 총괄)
async function wrapShare(kind){
  const kinds = Array.isArray(kind) ? kind : [kind], fs = kinds.map(k => _wrapFiles[k]);
  if (fs.some(f => !f)) { toast('이미지를 만드는 중이에요. 잠시 뒤 다시 눌러 주세요.'); return; }
  try {
    const files = fs.map(f => f.file);
    if (files.every(Boolean) && navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, title: `싸커피 ${WRAP_YEAR} 결산` }); return; }
  } catch(e){ if (e && e.name === 'AbortError') return; }
  // 공유 시트를 못 쓰는 환경(일부 앱 내 브라우저·PC): 미리보기 + 저장
  let h = document.getElementById('mmHost'); if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box">
    <div class="mm-head"><div class="mm-name">이미지 저장</div><button class="mm-x" onclick="closeMemberCard()">×</button></div>
    ${fs.map(f => `<img src="${f.url}" alt="공유 이미지" style="width:100%;border-radius:10px;display:block;margin:6px 0 10px">
    <a class="btn" href="${f.url}" download="${f.name}" style="display:block;text-align:center;text-decoration:none;margin-bottom:14px">이미지 저장</a>`).join('')}
    <div class="hint" style="margin:8px 0 0">저장이 안 되면 이미지를 길게 눌러 '사진에 저장'을 선택하세요.</div>
  </div></div>`;
}
