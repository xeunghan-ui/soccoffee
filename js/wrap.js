/* 싸커피 연말 결산 — 멤버 앱 '결산' 탭 + SNS 공유 이미지 (2026-12-11)
   · 데이터: 팀빌더 세션 출석(club_settings.teambuilder) · 투표(potm_votes) · 리그(current.league) · 매치(teambuilder.matches)
   · 기준일(WRAP_CUT)은 '오늘'이다 — 열어 본 날까지의 기록을 보여 준다(2026-12-24 총괄). 해가 바뀌면 그 해 12월 31일에서 멈춘다. 내년 결산은 WRAP_YEAR 만 바꾸면 된다.
   · member.js 보다 먼저 로드된다 — 여기서는 함수·상수만 정의하고, member.js 전역(sb·getMe·esc·toast 등)은 호출 시점에 쓴다. */
const WRAP_YEAR = '2026';
const WRAP_CUT = (() => { const t = new Date(), d = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`, end = `${WRAP_YEAR}-12-31`; return d < end ? d : end; })();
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
let _wrapData = null;
let _wrapTab = 'me';      // 'me' 나의 결산 | 'all' 전체 결산
let _wrapFiles = {};   // { club: {file,url}, me: {file,url} } — 공유 버튼이 누르는 즉시 공유되도록 미리 만들어 둔다

function wrapHomeBanner(){
  const t = new Date(); const d = `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
  if (d < WRAP_SHOW_FROM || d > WRAP_SHOW_TO) return '';
  return `<button type="button" class="wr-banner" onclick="switchTab('wrap')"><span class="wr-banner-y">${WRAP_YEAR}</span><span class="wr-banner-t">싸커피 결산<small>올해 기록 · 롤링 페이퍼 · 공유</small></span><span class="wr-banner-a">→</span></button>`;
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
  const newbies = players.filter(p => (p.joinDate || '').startsWith(WRAP_YEAR) && p.joinDate <= WRAP_CUT).sort((a,b) => a.joinDate.localeCompare(b.joinDate)).map(p => ({ name: p.name, m: Number(p.joinDate.slice(5,7)) }));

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
  const meId = getMe(); const meP = byId[meId]; let me = null;
  if (meP) {
    const dm = meP.dormantMonths || [];
    const myRate = rateAll[meId];
    const myTotal = cnt[meId] || 0, myFutsal = futsal.filter(s => (s.attendees || []).includes(meId)).length;   // 전체 일정 · 풋살 (2026-12-12 총괄: 둘 다 보여준다)
    const myVotes = votes.filter(v => v.candidate_id === meId).length;
    const myWins = []; awards.forEach(a => [['mvp','이달의 선수'],['growth','성장'],['thanks','감사']].forEach(([c, label]) => { if (a[c].includes(meId)) myWins.push(`${a.m}월 ${label}`); }));
    me = { name: meP.name, jersey: meP.jersey, total: myTotal, futsal: myFutsal, events: myTotal - myFutsal, count: myRate.attended, counted: myRate.counted, rank: rateElig.some(p => p.id === meId) ? rateRank(meId) : null, rate: myRate.counted ? myRate.rate : null, votes: myVotes, wins: myWins, isNew: (meP.joinDate || '').startsWith(WRAP_YEAR) ? Number(meP.joinDate.slice(5,7)) : null };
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
  }

  _wrapData = { nSess: sess.length, nFutsal: futsal.length, first: sess[0] ? sess[0].date : null, last: sess.length ? sess[sess.length-1].date : null,
    totalAtt, avg: sess.length ? Math.round(totalAtt / sess.length) : 0, uniq: Object.keys(cnt).length, guests: sess.reduce((a,s) => a + (Number(s.guests) || 0), 0),
    maxS: maxS ? { date: maxS.date, n: att(maxS).length } : null, months, newbies, topRate, rateMin,
    awards, yearTop, lgRows, friendlies, timeline, firsts, me, nameOf: id => (byId[id] || {}).name || '' };
  return _wrapData;
}

// 결산 연도의 뱃지 — member.js badgeCompute/badgeComputeFull 과 같은 규칙이되, 연도(WRAP_YEAR)를 고정하고 기준일(WRAP_CUT, 오늘)까지만 센다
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
  const secs = [['num', '숫자'], d.firsts.length ? ['first', '시작'] : null, ['att', '출석'], d.timeline.length ? ['events', '이벤트'] : null, d.awards.length ? ['awards', '수상'] : null, (d.lgRows.length || d.friendlies.length) ? ['league', '리그'] : null, d.newbies.length ? ['new', '새 멤버'] : null, ['share', '공유']].filter(Boolean);
  // 나의 결산 섹션 칩 — 아래 meHtml 의 섹션 노출 조건과 같게 맞춘다
  const secsMe = me ? [['mcard', '기록'], me.count ? ['myear', '한 해'] : null, (me.badges && typeof BADGE_DEFS !== 'undefined') ? ['mbadge', '뱃지'] : null, (me.count || me.total) ? ['mmonth', '월별'] : null, (me.votes || me.wins.length) ? ['mvote', '받은 표'] : null, ['mshare', '공유']].filter(Boolean) : [];
  html += `
    <div class="wr-tabs">
      <div class="more-tabs" style="margin:0">
        ${me ? `<button type="button" class="more-tab ${_wrapTab === 'me' ? 'on' : ''}" onclick="wrapSetTab('me')">나의 결산</button>` : ''}
        <button type="button" class="more-tab ${_wrapTab === 'all' ? 'on' : ''}" onclick="wrapSetTab('all')">전체 결산</button>
        <button type="button" class="more-tab ${_wrapTab === 'rp' ? 'on' : ''}" onclick="wrapSetTab('rp')">롤링 페이퍼</button>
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
    <div class="wr-tip hidden" id="wrTip-mshare">인스타그램 · 카카오톡에 올릴 수 있는 이미지예요. 내 기록만 들어가요.</div>
    <div class="card">
      <div class="wr-share one">
        <div class="wr-share-i"><div class="wr-thumb" id="wrThumbMe"><span>만드는 중…</span></div><button type="button" class="btn sm" onclick="wrapShare('me')">나의 ${WRAP_YEAR} 공유</button></div>
      </div>
    </div>`;
  }
  let allHtml = '';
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
  el.innerHTML = html + (_wrapTab === 'me' && me ? meHtml : _wrapTab === 'rp' ? rpHtml : allHtml);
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
  [['club', 'wrThumbClub'], ['me', 'wrThumbMe']].forEach(([k, id]) => { const th = document.getElementById(id); if (th && _wrapFiles[k]) th.innerHTML = `<img src="${_wrapFiles[k].url}" alt="공유 이미지 미리보기">`; });
}

/* ---------- 공유 이미지 (1080×1350, 인스타 4:5) ---------- */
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
  for (const kind of (d.me ? ['club', 'me'] : ['club'])) {
    try {
      const toBlob = cv => new Promise(r => { try { cv.toBlob(r, 'image/png'); } catch(e){ r(null); } });
      let blob = await toBlob(wrapDraw(kind, d, logo, bgImg, kind === 'me' ? badgeImgs : []));
      if (!blob && kind === 'me' && badgeImgs.length) blob = await toBlob(wrapDraw(kind, d, logo, bgImg, []));
      if (!blob) continue;
      if (_wrapFiles[kind] && _wrapFiles[kind].url) { try { URL.revokeObjectURL(_wrapFiles[kind].url); } catch(e){} }
      const name = `soccoffee-${WRAP_YEAR}${kind === 'me' ? '-me' : ''}.png`;
      let file = null; try { file = new File([blob], name, { type: 'image/png' }); } catch(e){}
      _wrapFiles[kind] = { file, blob, name, url: URL.createObjectURL(blob) };
      wrapFillThumbs();
    } catch(e){}
  }
}

function wrapDraw(kind, d, logo, bg, badges){
  const W = 1080, H = 1350, M = 84;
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
  if (logo) { const lh = 96, lw = logo.width / logo.height * lh; c.drawImage(logo, W - M - lw, 76, lw, lh); }   // 로고는 오른쪽 위, 영문 클럽명은 넣지 않는다

  if (kind === 'club') {
    // 개인 카드와 같은 글씨 크기·배치(2026-12-13 총괄: 전체 카드 글씨가 너무 크다) — 제목 줄 → 지표 9개 → 월별 평균 참석
    text(`${WRAP_YEAR} 결산`, M + 4, 140, `800 38px ${BODY}`, MINT);
    let y = 300;
    const yw = width(WRAP_YEAR, `108px ${DISP}`);
    text(WRAP_YEAR, M, y, `108px ${DISP}`, CREAM);
    y += 44; line(M, y, W - M, y); y += 10;
    const cells = [[d.nSess + '번', '전체 일정'], [d.nFutsal + '번', '풋살'], [(d.nSess - d.nFutsal) + '번', '모임 · 행사'],
      [d.totalAtt.toLocaleString() + '명', '누적 참석'], [d.avg + '명', '평균 참석'], [d.maxS ? d.maxS.n + '명' : '—', '최다 참석'],
      [d.uniq + '명', '함께한 멤버'], [d.newbies.length + '명', '새 멤버'], [d.guests + '명', '게스트']];
    const rh = 160, gw = (W - M * 2) / 3;
    cells.forEach(([v, l], i) => { const cx = M + (i % 3) * gw + gw / 2, cy = y + Math.floor(i / 3) * rh;
      text(v, cx, cy + 78, `800 50px ${BODY}`, CREAM, 'center'); text(l, cx, cy + 124, `500 28px ${BODY}`, MUTED, 'center'); });
    y += rh * 3 + 6; line(M, y, W - M, y);
    text('월별 평균 참석', M, y + 46, `700 26px ${BODY}`, MUTED);
    bars(d.months.map(x => ({ label: x.m, v: x.n ? x.avg : 0 })), M, y + 96, W - M * 2, 170, true);
  } else {
    const me = d.me, pf = me.profile || {};
    // 홈 '내 프로필' 카드의 글씨 비율(화면 1px ≈ 이미지 2.7px)로, 데이터 중심: 등번호·이름·포지션 → 지표 9개 → 월별 참석 → 뱃지
    text(`${WRAP_YEAR} 결산`, M + 4, 140, `800 38px ${BODY}`, MINT);
    // 등번호 · 이름 · 포지션
    let y = 300;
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
    const rh = 160, gw = (W - M * 2) / 3;
    cells.forEach(([v, l], i) => { const cx = M + (i % 3) * gw + gw / 2, cy = y + Math.floor(i / 3) * rh;
      text(v, cx, cy + 78, `800 50px ${BODY}`, CREAM, 'center'); text(l, cx, cy + 124, `500 28px ${BODY}`, MUTED, 'center'); });
    y += rh * 3 + 6;
    // 월별 참석
    line(M, y, W - M, y);
    text('월별 참석', M, y + 46, `700 26px ${BODY}`, MUTED);
    bars(me.monthly.map(x => ({ label: x.m, v: x.mine, off: x.dorm ? '휴' : '' })), M, y + 88, W - M * 2, 118, false);
    y += 88 + 118 + 62;
    // 획득한 뱃지
    // 아이콘 아래에 짧은 이름 — 무슨 뱃지인지 한눈에(2026-12-13 총괄)
    if (badges && badges.length) { const SHORT = { summer: '여름', winter: '겨울', league: '리그', soccer: '축구', dinner: '회식', outing: '야유회', day: '데이', driver: '카풀' };
      const bs = 62, slot = Math.min(112, Math.floor((W - M * 2 - 200) / badges.length)); line(M, y, W - M, y);
      text(`${WRAP_YEAR} 뱃지`, M, y + 50, `800 28px ${BODY}`, CREAM); text(`${badges.length}개 획득`, M, y + 86, `500 24px ${BODY}`, MUTED);
      let bx = W - M - badges.length * slot;
      badges.forEach(b => { try { c.drawImage(b.im, bx + (slot - bs) / 2, y + 14, bs, bs); } catch(e){} text(SHORT[b.k] || b.nm, bx + slot / 2, y + 104, `600 23px ${BODY}`, MUTED, 'center'); bx += slot; }); }
  }
  text('soccoffee.co.kr', M, H - 66, `600 26px ${BODY}`, MUTED);
  text('@soccoffee__', W - M, H - 66, `600 26px ${BODY}`, MUTED, 'right');
  return cv;
}

async function wrapShare(kind){
  const f = _wrapFiles[kind];
  if (!f) { toast('이미지를 만드는 중이에요. 잠시 뒤 다시 눌러 주세요.'); return; }
  try {
    if (f.file && navigator.canShare && navigator.canShare({ files: [f.file] })) { await navigator.share({ files: [f.file], title: `싸커피 ${WRAP_YEAR} 결산` }); return; }
  } catch(e){ if (e && e.name === 'AbortError') return; }
  // 공유 시트를 못 쓰는 환경(일부 앱 내 브라우저·PC): 미리보기 + 저장
  let h = document.getElementById('mmHost'); if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box">
    <div class="mm-head"><div class="mm-name">이미지 저장</div><button class="mm-x" onclick="closeMemberCard()">×</button></div>
    <img src="${f.url}" alt="공유 이미지" style="width:100%;border-radius:10px;display:block;margin:6px 0 10px">
    <a class="btn" href="${f.url}" download="${f.name}" style="display:block;text-align:center;text-decoration:none">이미지 저장</a>
    <div class="hint" style="margin:8px 0 0">저장이 안 되면 이미지를 길게 눌러 '사진에 저장'을 선택하세요.</div>
  </div></div>`;
}
