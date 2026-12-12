/* 싸커피 연말 결산 — 멤버 앱 '결산' 탭 + SNS 공유 이미지 (2026-12-11)
   · 데이터: 팀빌더 세션 출석(club_settings.teambuilder) · 투표(potm_votes) · 리그(current.league) · 매치(teambuilder.matches)
   · WRAP_CUT 까지의 기록으로 확정한다(이후 세션은 넣지 않음). 내년 결산은 WRAP_YEAR·WRAP_CUT 만 바꾸면 된다.
   · member.js 보다 먼저 로드된다 — 여기서는 함수·상수만 정의하고, member.js 전역(sb·getMe·esc·toast 등)은 호출 시점에 쓴다. */
const WRAP_YEAR = '2026';
const WRAP_CUT = '2026-12-11';
const WRAP_SHOW_FROM = '2026-12-01', WRAP_SHOW_TO = '2027-01-31';   // 홈 배너 노출 기간
let _wrapData = null;
let _wrapTab = 'me';      // 'me' 나의 결산 | 'all' 전체 결산
let _wrapFiles = {};   // { club: {file,url}, me: {file,url} } — 공유 버튼이 누르는 즉시 공유되도록 미리 만들어 둔다

function wrapHomeBanner(){
  const t = new Date(); const d = `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
  if (d < WRAP_SHOW_FROM || d > WRAP_SHOW_TO) return '';
  return `<button type="button" class="wr-banner" onclick="switchTab('wrap')"><span class="wr-banner-y">${WRAP_YEAR}</span><span class="wr-banner-t">싸커피 결산<small>올해 기록 보기 · 공유하기</small></span><span class="wr-banner-a">→</span></button>`;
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

  // 참석 횟수 · 연속 출석(풋살 세션 기준)
  const cnt = {}; sess.forEach(s => att(s).forEach(id => { cnt[id] = (cnt[id] || 0) + 1; }));
  const streak = {};
  players.forEach(p => { let best = 0, cur = 0; futsal.forEach(s => { if ((s.attendees || []).includes(p.id)) { cur++; if (cur > best) best = cur; } else cur = 0; }); streak[p.id] = best; });
  const rankOf = (map, id) => { const v = map[id] || 0; return 1 + Object.values(map).filter(x => x > v).length; };
  const topList = (map, n) => Object.entries(map).filter(([, v]) => v > 0).sort((a,b) => b[1] - a[1] || byId[a[0]].name.localeCompare(byId[b[0]].name, 'ko')).slice(0, n).map(([id, v]) => ({ id: Number(id), name: byId[id].name, v }));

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
  let league = {}; try { const s = await fetchSettings(); league = (s && s.league) || {}; } catch(e){}
  const matches = (tb.matches || []).filter(x => x.date && x.date.startsWith(WRAP_YEAR) && x.date <= WRAP_CUT);
  const lgRows = Object.keys(league).filter(m => m.startsWith(WRAP_YEAR)).sort().map(m => {
    const d = league[m] || {}; const mt = matches.find(x => x.leagueMonth === m);
    return { m: Number(m.slice(5)), caps: (d.captains || []).map(id => (byId[id] || {}).name).filter(Boolean), result: (d.match && d.match.result) || null, score: mt ? { b: mt.blackScore, w: mt.whiteScore } : null };
  });
  const friendlies = matches.filter(x => !x.leagueMonth).map(x => ({ date: x.date, b: x.blackScore, w: x.whiteScore }));

  // 나의 기록
  const meId = getMe(); const meP = byId[meId]; let me = null;
  if (meP) {
    const dm = meP.dormantMonths || [];
    const pool = sess.filter(s => (!meP.joinDate || s.date >= meP.joinDate) && (!meP.leaveDate || meP.rejoinDate || s.date <= meP.leaveDate) && !dm.includes(s.date.slice(0,7)));
    const inPool = pool.filter(s => (s.attendees || []).includes(meId)).length;
    const myVotes = votes.filter(v => v.candidate_id === meId).length;
    const myWins = []; awards.forEach(a => [['mvp','이달의 선수'],['growth','성장'],['thanks','감사']].forEach(([c, label]) => { if (a[c].includes(meId)) myWins.push(`${a.m}월 ${label}`); }));
    me = { name: meP.name, jersey: meP.jersey, count: cnt[meId] || 0, rank: rankOf(cnt, meId), rate: pool.length ? Math.round(inPool / pool.length * 100) : null, streak: streak[meId] || 0, votes: myVotes, wins: myWins, isNew: (meP.joinDate || '').startsWith(WRAP_YEAR) ? Number(meP.joinDate.slice(5,7)) : null };
    // 개인 결산 추가 항목 — 월별 참석, 첫 참석, 가장 자주 함께 뛴 멤버, 부문별 받은 표
    const mine = sess.filter(s => (s.attendees || []).includes(meId));
    me.monthly = months.map(x => { const mm = String(x.m).padStart(2, '0'); return { m: x.m, n: x.n, mine: mine.filter(s => s.date.slice(5,7) === mm).length, dorm: dm.includes(WRAP_YEAR + '-' + mm) }; });
    me.first = mine[0] ? mine[0].date : null;
    const co = {}; mine.forEach(s => att(s).forEach(id => { if (id !== meId) co[id] = (co[id] || 0) + 1; }));
    me.buddies = Object.entries(co).sort((x, y) => y[1] - x[1] || byId[x[0]].name.localeCompare(byId[y[0]].name, 'ko')).slice(0, 3).map(([id, v]) => ({ name: byId[id].name, v }));
    me.votesBy = { mvp: 0, growth: 0, thanks: 0 }; votes.forEach(v => { if (v.candidate_id === meId && me.votesBy[v.category] != null) me.votesBy[v.category]++; });
    me.bestMonth = me.monthly.filter(x => x.mine).sort((x, y) => y.mine - x.mine || x.m - y.m)[0] || null;
  }

  _wrapData = { nSess: sess.length, nFutsal: futsal.length, first: sess[0] ? sess[0].date : null, last: sess.length ? sess[sess.length-1].date : null,
    totalAtt, avg: sess.length ? Math.round(totalAtt / sess.length) : 0, uniq: Object.keys(cnt).length, guests: sess.reduce((a,s) => a + (Number(s.guests) || 0), 0),
    maxS: maxS ? { date: maxS.date, n: att(maxS).length } : null, months, newbies, topAtt: topList(cnt, 5), topStreak: topList(streak, 3),
    awards, yearTop, lgRows, friendlies, me, nameOf: id => (byId[id] || {}).name || '' };
  return _wrapData;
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
      <div class="wr-sub">${_wrMD(d.first)} ~ ${_wrMD(d.last)} 기록 기준</div>
    </div>`;
  // 탭: 전체 결산 / 나의 결산 (로그인한 회원에게 기록이 있을 때만 '나의 결산')
  if (!me) _wrapTab = 'all';
  if (me) html += `
    <div class="more-tabs">
      <button type="button" class="more-tab ${_wrapTab === 'me' ? 'on' : ''}" onclick="wrapSetTab('me')">나의 결산</button>
      <button type="button" class="more-tab ${_wrapTab === 'all' ? 'on' : ''}" onclick="wrapSetTab('all')">전체 결산</button>
    </div>`;
  let meHtml = '';
  if (me) {
    const mxMine = Math.max(1, ...me.monthly.map(x => x.mine));
    meHtml += `
    <div class="card wr-me">
      <div class="wr-me-h"><span class="wr-me-j">${me.jersey != null ? esc(String(me.jersey)) : ''}</span><span class="wr-me-n">${esc(me.name)} 님의 ${WRAP_YEAR}${me.isNew ? `<small>${me.isNew}월에 합류했어요</small>` : ''}</span></div>
      <div class="wr-grid">
        <div class="wr-stat"><b>${me.count}</b><span>참석</span></div>
        <div class="wr-stat"><b>${me.rate == null ? '—' : me.rate + '%'}</b><span>출석률</span></div>
        <div class="wr-stat"><b>${me.streak}</b><span>연속 출석</span></div>
        <div class="wr-stat"><b>${me.count ? me.rank + '<small>위</small>' : '—'}</b><span>참석 순위</span></div>
      </div>
      <div class="hint" style="margin:10px 0 0">출석률은 휴면한 달과 가입 전 기간을 빼고 계산해요.</div>
    </div>`;
    if (me.count) meHtml += `
    <div class="section-title">나의 한 해</div>
    <div class="card">
      <div class="wr-chart-t" style="margin-top:0">월별 참석 횟수</div>
      <div class="wr-chart">${me.monthly.map(x => `<div class="wr-bar${x.mine ? '' : ' off'}"><em>${x.mine || (x.dorm ? '휴' : '')}</em><i style="height:${x.mine ? Math.max(5, Math.round(x.mine / mxMine * 78)) : 0}px"></i><span>${x.m}</span></div>`).join('')}</div>
      ${me.first ? `<div class="wr-row" style="margin-top:8px"><span class="wr-lb">올해 첫 참석</span><span class="wr-nm">${_wrMD(me.first)}</span></div>` : ''}
      ${me.bestMonth ? `<div class="wr-row"><span class="wr-lb">가장 많이 나온 달</span><span class="wr-nm">${me.bestMonth.m}월 <span class="wr-dim">· ${me.bestMonth.mine}번</span></span></div>` : ''}
      ${me.buddies.length ? `<div class="wr-row"><span class="wr-lb">자주 함께 뛴 멤버</span><span class="wr-nm">${me.buddies.map(x => `${esc(x.name)} <span class="wr-dim">${x.v}번</span>`).join(' · ')}</span></div>` : ''}
    </div>`;
    if (me.votes || me.wins.length) meHtml += `
    <div class="section-title">동료들이 보낸 표</div>
    <div class="card">
      <div class="wr-grid three">
        <div class="wr-stat"><b>${me.votesBy.mvp}</b><span>이달의 선수</span></div>
        <div class="wr-stat"><b>${me.votesBy.growth}</b><span>성장</span></div>
        <div class="wr-stat"><b>${me.votesBy.thanks}</b><span>감사</span></div>
      </div>
      ${me.wins.length ? `<div class="wr-line">수상 <b>${me.wins.map(esc).join(' · ')}</b></div>` : ''}
    </div>`;
    meHtml += `
    <div class="section-title">공유하기</div>
    <div class="card">
      <div class="wr-share one">
        <div class="wr-share-i"><div class="wr-thumb" id="wrThumbMe"><span>만드는 중…</span></div><button type="button" class="btn sm" onclick="wrapShare('me')">나의 ${WRAP_YEAR} 공유</button></div>
      </div>
      <div class="hint" style="margin:10px 0 0">인스타그램 · 카카오톡에 올릴 수 있는 이미지예요. 내 기록만 들어가요.</div>
    </div>`;
  }
  let allHtml = '';
  allHtml += `
    <div class="section-title">숫자로 본 ${WRAP_YEAR}</div>
    <div class="card">
      <div class="wr-grid three">
        <div class="wr-stat"><b>${d.nSess}</b><span>모인 날</span></div>
        <div class="wr-stat"><b>${d.totalAtt.toLocaleString()}</b><span>누적 참석</span></div>
        <div class="wr-stat"><b>${d.avg}</b><span>평균 참석</span></div>
        <div class="wr-stat"><b>${d.newbies.length}</b><span>새 멤버</span></div>
        <div class="wr-stat"><b>${d.maxS ? d.maxS.n : '—'}</b><span>최다 참석${d.maxS ? ` · ${Number(d.maxS.date.slice(5,7))}/${Number(d.maxS.date.slice(8,10))}` : ''}</span></div>
        <div class="wr-stat"><b>${d.guests}</b><span>게스트</span></div>
      </div>
      <div class="wr-chart-t">월별 평균 참석</div>
      <div class="wr-chart">${d.months.map(x => `<div class="wr-bar${x.n ? '' : ' off'}"><i style="height:${x.n ? Math.max(5, Math.round(x.avg / maxAvg * 78)) : 0}px"></i><em>${x.n ? x.avg : ''}</em><span>${x.m}</span></div>`).join('')}</div>
    </div>
    <div class="section-title">출석</div>
    <div class="card">
      <div class="wr-sec">가장 많이 나온 멤버</div>
      ${d.topAtt.map((x, i) => `<div class="wr-row"><span class="wr-rk">${i + 1}</span><span class="wr-nm">${esc(x.name)}</span><span class="wr-v">${x.v}회</span></div>`).join('')}
      <div class="wr-sec" style="margin-top:14px">가장 길게 이어 나온 멤버</div>
      ${d.topStreak.map((x, i) => `<div class="wr-row"><span class="wr-rk">${i + 1}</span><span class="wr-nm">${esc(x.name)}</span><span class="wr-v">${x.v}회 연속</span></div>`).join('')}
      <div class="hint" style="margin:10px 0 0">전체 ${d.nSess}번 모임 중 참석 횟수 · 연속 출석은 풋살 ${d.nFutsal}번 기준</div>
    </div>`;
  if (d.awards.length) allHtml += `
    <div class="section-title">이달의 선수들</div>
    <div class="card">
      <div class="wr-aw wr-aw-h"><span></span><span>이달의 선수</span><span>성장</span><span>감사</span></div>
      ${d.awards.map(a => `<div class="wr-aw"><span class="wr-aw-m">${a.m}월</span><span>${names(a.mvp)}</span><span>${names(a.growth)}</span><span>${names(a.thanks)}</span></div>`).join('')}
      <div class="wr-sec" style="margin-top:14px">올해 가장 많은 표를 받은 멤버</div>
      ${[['mvp','이달의 선수'],['growth','성장'],['thanks','감사']].filter(([c]) => (d.yearTop[c] || []).length).map(([c, label]) => `<div class="wr-row"><span class="wr-lb">${label}</span><span class="wr-nm">${d.yearTop[c].map(esc).join(' · ')}</span></div>`).join('')}
      <div class="hint" style="margin:10px 0 0">투표는 ${d.awards[0].m}월부터 시작했어요.</div>
    </div>`;
  if (d.lgRows.length || d.friendlies.length) {
    const resText = r => r.score ? `BLACK ${r.score.b} : ${r.score.w} WHITE` : (r.result === 'BLACK' ? 'BLACK 승' : r.result === 'WHITE' ? 'WHITE 승' : String(r.result).toLowerCase() === 'draw' ? '무승부' : '<span class="wr-dim">결과 기록 없음</span>');
    allHtml += `
    <div class="section-title">리그 · 매치</div>
    <div class="card">
      ${d.lgRows.map(r => `<div class="wr-row"><span class="wr-lb">${r.m}월 리그</span><span class="wr-nm">${resText(r)}${r.caps.length ? `<small>감독 ${r.caps.map(esc).join(' · ')}</small>` : ''}</span></div>`).join('')}
      ${d.friendlies.map(x => `<div class="wr-row"><span class="wr-lb">${Number(x.date.slice(5,7))}/${Number(x.date.slice(8,10))} 매치</span><span class="wr-nm">BLACK ${x.b} : ${x.w} WHITE</span></div>`).join('')}
    </div>`;
  }
  if (d.newbies.length) allHtml += `
    <div class="section-title">올해 합류한 멤버 ${d.newbies.length}명</div>
    <div class="card"><div class="wr-chips">${d.newbies.map(x => `<span class="wr-chip">${esc(x.name)}<small>${x.m}월</small></span>`).join('')}</div></div>`;
  allHtml += `
    <div class="section-title">공유하기</div>
    <div class="card">
      <div class="wr-share one">
        <div class="wr-share-i"><div class="wr-thumb" id="wrThumbClub"><span>만드는 중…</span></div><button type="button" class="btn sm" onclick="wrapShare('club')">싸커피 ${WRAP_YEAR} 공유</button></div>
      </div>
      <div class="hint" style="margin:10px 0 0">인스타그램 · 카카오톡에 올릴 수 있는 이미지예요. 회원 이름 없이 숫자만 들어가요.</div>
    </div>`;
  el.innerHTML = html + (_wrapTab === 'me' && me ? meHtml : allHtml);
  if (_wrapFiles.club) wrapFillThumbs(); else wrapPrepare();
}
function wrapSetTab(t){ _wrapTab = t; const y = window.scrollY; renderWrap().then(() => { try { window.scrollTo(0, y); } catch(e){} }); }
function wrapFillThumbs(){
  [['club', 'wrThumbClub'], ['me', 'wrThumbMe']].forEach(([k, id]) => { const th = document.getElementById(id); if (th && _wrapFiles[k]) th.innerHTML = `<img src="${_wrapFiles[k].url}" alt="공유 이미지 미리보기">`; });
}

/* ---------- 공유 이미지 (1080×1350, 인스타 4:5) ---------- */
async function wrapPrepare(){
  const d = _wrapData; if (!d) return;
  try { if (document.fonts && document.fonts.load) await Promise.race([Promise.all([document.fonts.load('120px Anton'), document.fonts.load('800 40px Pretendard')]), new Promise(r => setTimeout(r, 2500))]); } catch(e){}
  let logo = null;
  try { logo = await new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = 'scf_logo.png'; }); } catch(e){}
  for (const kind of (d.me ? ['club', 'me'] : ['club'])) {
    try {
      const cv = wrapDraw(kind, d, logo);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      if (!blob) continue;
      if (_wrapFiles[kind] && _wrapFiles[kind].url) { try { URL.revokeObjectURL(_wrapFiles[kind].url); } catch(e){} }
      const name = `soccoffee-${WRAP_YEAR}${kind === 'me' ? '-me' : ''}.png`;
      let file = null; try { file = new File([blob], name, { type: 'image/png' }); } catch(e){}
      _wrapFiles[kind] = { file, blob, name, url: URL.createObjectURL(blob) };
      wrapFillThumbs();
    } catch(e){}
  }
}

function wrapDraw(kind, d, logo){
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const DISP = '"Anton", "Pretendard", sans-serif', BODY = '"Pretendard", -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const GOLD = '#ddd6b6', CREAM = '#ece6d2', MUTED = '#a4b39a', LINE = '#33492f', CARD = '#1e3526', GREEN = '#5a9277';
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#15281b'); g.addColorStop(1, '#0c1811');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // 경기장 라인 장식
  c.strokeStyle = 'rgba(221,214,182,.07)'; c.lineWidth = 3;
  c.beginPath(); c.arc(W / 2, H + 120, 520, 0, Math.PI * 2); c.stroke();
  c.beginPath(); c.moveTo(0, H - 330); c.lineTo(W, H - 330); c.stroke();
  c.strokeStyle = LINE; c.lineWidth = 2; c.strokeRect(36, 36, W - 72, H - 72);
  const text = (t, x, y, font, color, align) => { c.font = font; c.fillStyle = color; c.textAlign = align || 'left'; c.textBaseline = 'alphabetic'; c.fillText(String(t), x, y); };
  const rr = (x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
  // 큰 숫자는 Anton, 뒤에 붙는 한글 단위(위)는 본문 글꼴 굵게 — Anton엔 한글이 없어 얇은 대체 글꼴로 떨어지기 때문
  const tile = (x, y, w, h, big, label, unit) => { rr(x, y, w, h, 26); c.fillStyle = CARD; c.fill(); c.strokeStyle = LINE; c.lineWidth = 2; c.stroke();
    const fs = Math.round(h * 0.44), by = y + h * 0.60;
    if (unit) { c.font = `${fs}px ${DISP}`; const nw = c.measureText(String(big)).width; c.font = `800 ${Math.round(fs * 0.5)}px ${BODY}`; const uw = c.measureText(unit).width; const sx = x + (w - nw - uw - 6) / 2;
      text(big, sx, by, `${fs}px ${DISP}`, CREAM, 'left'); text(unit, sx + nw + 6, by, `800 ${Math.round(fs * 0.5)}px ${BODY}`, CREAM, 'left'); }
    else text(big, x + w / 2, by, `${fs}px ${DISP}`, CREAM, 'center');
    text(label, x + w / 2, y + h - 30, `600 30px ${BODY}`, MUTED, 'center'); };
  // 머리
  if (logo) { const lh = 92, lw = logo.width / logo.height * lh; c.drawImage(logo, 84, 84, lw, lh); }
  text('SOCCOFFEE FC', W - 84, 128, `44px ${DISP}`, GOLD, 'right');
  text(kind === 'me' ? `나의 ${WRAP_YEAR}` : `${WRAP_YEAR} 결산`, W - 84, 172, `700 30px ${BODY}`, MUTED, 'right');

  if (kind === 'club') {
    text(WRAP_YEAR, 84, 400, `220px ${DISP}`, GOLD);
    text('함께 뛴 한 해', 88, 462, `800 46px ${BODY}`, CREAM);
    const gx = 84, gy = 520, gw = 290, gh = 200, gap = 21;
    const tiles = [[d.nSess, '모인 날'], [d.totalAtt.toLocaleString(), '누적 참석'], [d.avg, '평균 참석'], [d.newbies.length, '새 멤버'], [d.maxS ? d.maxS.n : '-', '최다 참석'], [d.guests, '게스트']];
    tiles.forEach(([b, l], i) => tile(gx + (i % 3) * (gw + gap), gy + Math.floor(i / 3) * (gh + gap), gw, gh, b, l));
    // 월별 평균 참석 막대
    const cy = 1012, ch = 160, cx = 84, cw = W - 168, bw = cw / 12, mx = Math.max(1, ...d.months.map(x => x.avg));
    text('월별 평균 참석', cx, cy - 26, `700 28px ${BODY}`, MUTED);
    d.months.forEach((x, i) => { const h = x.n ? Math.max(8, x.avg / mx * (ch - 40)) : 0; const bx = cx + i * bw + 12, by = cy + ch - h;
      if (h) { rr(bx, by, bw - 24, h, 8); c.fillStyle = GREEN; c.fill(); text(x.avg, bx + (bw - 24) / 2, by - 10, `700 22px ${BODY}`, CREAM, 'center'); }
      text(x.m, bx + (bw - 24) / 2, cy + ch + 34, `600 24px ${BODY}`, MUTED, 'center'); });
  } else {
    const me = d.me;
    if (me.jersey != null) text(me.jersey, 84, 420, `240px ${DISP}`, GOLD);
    text(me.name, 88, 496, `800 64px ${BODY}`, CREAM);
    if (me.isNew) text(`${me.isNew}월에 합류`, 88, 546, `600 30px ${BODY}`, MUTED);
    const gx = 84, gy = 600, gw = 445, gh = 210, gap = 22;
    const tiles = [[me.count, '참석'], [me.rate == null ? '-' : me.rate + '%', '출석률'], [me.streak, '연속 출석'], me.count ? [me.rank, '참석 순위', '위'] : ['-', '참석 순위']];
    tiles.forEach(([b, l, u], i) => tile(gx + (i % 2) * (gw + gap), gy + Math.floor(i / 2) * (gh + gap), gw, gh, b, l, u));
    let y = 1110;
    if (me.votes) { text(`동료들에게 받은 표  ${me.votes}표`, 88, y, `700 36px ${BODY}`, CREAM); y += 56; }
    if (me.wins.length) { const w = me.wins.slice(0, 4).join(' · ') + (me.wins.length > 4 ? ' 외' : ''); text(w, 88, y, `700 32px ${BODY}`, GOLD); }
  }
  text('soccoffee.co.kr', 84, H - 84, `600 28px ${BODY}`, MUTED);
  text('@soccoffee__', W - 84, H - 84, `600 28px ${BODY}`, MUTED, 'right');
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
