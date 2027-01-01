/* ============================================================
    설정 — 여기에 Supabase 정보를 넣으세요 (안내서 참고)
   비워두면 데모 모드(localStorage)로 작동합니다.
   ============================================================ */
const SUPABASE_URL = "https://fjgxhguogsuypcdzcieg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_K7TsALmaFyb2pPOZO-2i2w_UeirVr8l";

const PAGE_PASSWORD = "soccoffee";  // 입장 비밀번호 (바꾸려면 여기만 수정)
const ADMIN_PASSWORD = "soccoffee1234";  // 관리자 비밀번호 (모든 카풀 삭제 권한)
/* ============================================================ */

const TREATS = ['커피 한 잔', '음료수', '과일', '간식', '직접 입력'];
const USE_DB = SUPABASE_URL && SUPABASE_ANON_KEY;
const STORE = 'socoffee_carpool_v1';
let sb = null;

if (USE_DB) {
  // supabase.js 로드 실패 시에도 스크립트 전체가 죽지 않게 — 로그인 게이트(populateGate)는 항상 떠야 한다.
  // (2026-08-26: jsDelivr CDN이 모바일 통신망에서 간헐 실패 → 로그인 이름 목록이 비는 사고. 이후 self-host로 전환)
  try { sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY); }
  catch (e) { console.error('supabase 초기화 실패:', e); }
}

/* ---------- 데이터 계층 (DB 또는 로컬) ---------- */
async function fetchRides() {
  if (USE_DB) {
    const { data, error } = await sb.from('rides').select('*').order('created_at', { ascending: false });
    if (error) { toast('불러오기 오류: ' + error.message); return []; }
    return data.map(r => ({
      id: r.id, driver: r.driver, place: r.place, date: r.ride_date,
      time: r.ride_time, seats: r.seats, dest: r.dest, riders: r.riders || [], created_at: r.created_at
    }));
  }
  try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch (e) { return []; }
}

async function insertRide(r) {
  if (USE_DB) {
    const { data, error } = await sb.from('rides').insert({
      driver: r.driver, place: r.place, ride_date: r.date, ride_time: r.time,
      seats: r.seats, dest: r.dest, riders: []
    }).select('id').single();
    if (error) { toast('등록 오류: ' + error.message); return null; }
    return data.id;
  }
  const local = await fetchRides();
  const id = Date.now();
  local.unshift({ ...r, id, riders: [] });
  localStorage.setItem(STORE, JSON.stringify(local));
  return id;
}

/* ---------- 내가 만든 카풀 (이 브라우저 기준) ---------- */
const MINE_KEY = 'socoffee_my_rides';
function getMyRides() { try { return JSON.parse(localStorage.getItem(MINE_KEY)) || []; } catch (e) { return []; } }
function addMyRide(id) { const a = getMyRides(); a.push(id); localStorage.setItem(MINE_KEY, JSON.stringify(a)); }
function isMine(id) { return getMyRides().map(String).includes(String(id)); }

/* ---------- 내가 신청한 좌석 (이 브라우저 기준) + 취소 규칙 ---------- */
const APPS_KEY = 'socoffee_my_apps';
function getMyApps() { try { return JSON.parse(localStorage.getItem(APPS_KEY)) || []; } catch (e) { return []; } }
function addMyApp(rid) { const a = getMyApps(); a.push(rid); localStorage.setItem(APPS_KEY, JSON.stringify(a)); }
function removeMyApp(rid) { localStorage.setItem(APPS_KEY, JSON.stringify(getMyApps().filter(x => x !== rid))); }
function isMyApp(rid) { return getMyApps().includes(rid); }
function departureMs(r) { return new Date(r.date + 'T' + (r.time || '00:00')).getTime(); }
function cancelable(r) { return Date.now() < departureMs(r) - 30 * 60 * 1000; }  // 출발 30분 전까지

// rid가 있으면 rid로, 없으면 순서(index)로 탑승자 제거
function dropRider(riders, index, target) {
  if (target && target.rid) return riders.filter(x => x.rid !== target.rid);
  return riders.filter((_, i) => i !== index);
}
async function removeRiderByIndex(rideId, index, target) {
  if (USE_DB) {
    const { data, error } = await sb.from('rides').select('riders').eq('id', rideId).single();
    if (error) { toast('오류: ' + error.message); return false; }
    const riders = dropRider(data.riders || [], index, target);
    const { error: e2 } = await sb.from('rides').update({ riders }).eq('id', rideId);
    if (e2) { toast('처리 오류: ' + e2.message); return false; }
    return true;
  }
  const local = await fetchRides();
  const r = local.find(x => x.id === rideId);
  if (!r) return false;
  r.riders = dropRider(r.riders, index, target);
  localStorage.setItem(STORE, JSON.stringify(local));
  return true;
}

/* ---------- 운영진 권한 (로그인한 사람이 운영진 명단에 있으면 자동) ---------- */
const ADMIN_NAMES = ['박승한'];                                  // 총괄관리자 — 전체 편집(최종 수정)
const SUB_ADMIN_NAMES = ['원재식','홍순인','최승호','정희범'];    // 일반 관리자 — 회비 현황 확인(읽기전용)만
const INJURED_NAMES = ['함지상'];   // 부상자 — 랭킹에서 제외
// 멤버 역할(표시용). type:'admin'=운영진 색, 'role'=그외 역할 색
const MEMBER_ROLES = {
  '박승한':{role:'구장 예약 및 총괄',type:'admin'},
  '원재식':{role:'총무',type:'admin'},
  '홍순인':{role:'경기 및 팀 운영',type:'admin'},
  '정희범':{role:'사진',type:'admin'},
  '최승호':{role:'장비',type:'admin'},
  '김이연':{role:'사진',type:'role'},
  '조은애':{role:'브랜드 및 디자인',type:'role'},
  '김균원':{role:'MD',type:'role'},
};
// 멤버 프로필 — club_settings.current.profiles[memberId] = { pos, tags[], bio }
const PROFILE_POS = ['골키퍼','수비수','미드필더','공격수'];   // 포지션 (2026-08-16 총괄 — 풋살 용어에서 일반 용어로)
// 예전 저장값(풋살 용어) 호환 — 표시·수정 화면에서 새 용어로 읽는다
const POS_LEGACY = { '골레이로(GOLEIRO)':'골키퍼', '픽소(FIXO)':'수비수', '아라(ALA)':'미드필더', '피보(PIVO)':'공격수' };
const posLabel = p => POS_LEGACY[p] || p;
// 강점 — 신체 → 공격기술 → 수비·전술 → 정신·분위기 순
const PROFILE_TAGS = [
  '스피드','피지컬','활동량',                                  // 신체
  '드리블','패스','슛','골 결정력','왼발','헤더','세트피스',      // 공격·기술
  '수비력','위치 선정','시야','커버 플레이',                     // 수비·전술
  '뇌지컬','침착함','투지','리더십','분위기 메이커'              // 정신·분위기
];
// 약점(최대 3개, 유머 환영) — 신체 → 기술 → 정신 → 생활·유머 순
const PROFILE_WEAKS = [
  '체력','스피드','유리몸','몸싸움',                    // 신체
  '슛 정확도','수비','왼발','오른발','세모발','헛발질',   // 기술
  '멘탈','집중력','방향감각','백패스 본능','새가슴','뇌지컬', // 정신
  '지각','숙취'                                        // 생활·유머
];
async function getProfile(id){ const s = await fetchSettings(); return ((s.profiles||{})[id]) || null; }
async function saveProfile(id, pf){
  const s = await fetchSettings();
  const profiles = { ...(s.profiles||{}) };
  if (pf && (pf.pos || (pf.tags||[]).length || (pf.weaks||[]).length || (pf.bio||'').trim())) profiles[id] = pf; else delete profiles[id];
  return await saveSettings({ profiles });
}
// 포지션 칩(이름 밑에 표시)
function profilePosHtml(pf, small){
  if (!pf || !pf.pos) return '';
  return `<div style="margin-top:5px"><span class="pf-chip pos${small?' sm':''}">${esc(posLabel(pf.pos))}</span></div>`;
}
// 강점 · 약점 — 한 줄에 반씩 나눠서 표시
function profileSkillsHtml(pf, small){
  if (!pf) return '';
  const cls = 'pf-chip' + (small ? ' sm' : '');
  const tagChips = (pf.tags||[]).map(t=>`<span class="${cls}">${esc(t)}</span>`).join('');
  const weakChips = (pf.weaks||[]).map(t=>`<span class="${cls} weak" title="약점">${esc(t)}</span>`).join('');
  if (!tagChips && !weakChips) return '';
  const dash = '<span style="font-size:12px;color:var(--muted)">—</span>';
  const col = (label, inner, div) => `<div style="flex:1;min-width:0${div?';border-left:1px solid var(--line);padding-left:11px':''}">`
    + `<span style="display:block;font-size:10px;font-weight:800;letter-spacing:.04em;color:var(--muted);margin-bottom:5px">${label}</span>`
    + `<div class="pf-chips" style="margin-top:0">${inner||dash}</div></div>`;
  return `<div style="display:flex;gap:11px;margin-top:9px">${col('강점', tagChips, false)}${col('약점', weakChips, true)}</div>`;
}
function isAdmin() {   // 총괄관리자(전체 편집)
  const p = PLAYERS.find(x => x.id === getMe());
  return !!(p && ADMIN_NAMES.includes(p.name));
}
function isSubAdmin() {   // 일반 관리자 — 회비 현황 확인만
  const p = PLAYERS.find(x => x.id === getMe());
  return !!(p && SUB_ADMIN_NAMES.includes(p.name));
}
function isDuesViewer() { return isAdmin() || isSubAdmin(); }   // 회비 현황 열람 권한
function updateAdminBtn() {
  const opsTab = document.getElementById('opsTab');
  if (opsTab) opsTab.classList.toggle('hidden', !isAdmin());
  const ml = document.getElementById('meLabel');
  if (ml) ml.textContent = (typeof meName === 'function' && getMe()) ? `${meName()} 님${isAdmin() ? ' · 운영진' : ''}` : '';
  const tabOps = document.getElementById('tab-ops');
  if (!isAdmin() && tabOps && !tabOps.classList.contains('hidden')) switchTab('home');
}

// 좌석을 다시 확인하고 탑승자를 추가 (초과 예약 방지)
async function addRider(id, rider) {
  if (USE_DB) {
    const { data, error } = await sb.from('rides').select('seats, riders').eq('id', id).single();
    if (error) { toast('오류: ' + error.message); return false; }
    const riders = data.riders || [];
    if (riders.length >= data.seats) return 'full';
    riders.push(rider);
    const { error: e2 } = await sb.from('rides').update({ riders }).eq('id', id);
    if (e2) { toast('신청 오류: ' + e2.message); return false; }
    return true;
  }
  const local = await fetchRides();
  const r = local.find(x => x.id === id);
  if (!r) return false;
  if (r.riders.length >= r.seats) return 'full';
  r.riders.push(rider);
  localStorage.setItem(STORE, JSON.stringify(local));
  return true;
}

async function deleteRide(id) {
  if (USE_DB) {
    const { error } = await sb.from('rides').delete().eq('id', id);
    if (error) { toast('삭제 오류: ' + error.message); return false; }
    return true;
  }
  const local = (await fetchRides()).filter(r => r.id !== id);
  localStorage.setItem(STORE, JSON.stringify(local));
  return true;
}

/* ---------- UI ---------- */
const ALL_TABS = ['home','att','dues','list','potm','rank','more','mine','faq','squad','ops','draft','wrap'];
const _tabScroll = {};   // 탭별 마지막 스크롤 위치 — 탭을 오가도 보던 자리 유지
function switchTab(tab, mode) {
  if (tab === 'ops' && !isAdmin()) tab = 'home';   // 운영진 전용 탭은 비운영진 직접 접근 차단
  const prevTab = ALL_TABS.find(t => { const el = document.getElementById('tab-' + t); return el && !el.classList.contains('hidden'); });
  if (prevTab) _tabScroll[prevTab] = window.scrollY;
  const memberTabs = ['squad','list','potm','rank'];   // 멤버 탭 묶음(멤버현황·카풀·투표·랭킹)
  const navActive = memberTabs.includes(tab) ? 'member' : (['home','att'].includes(tab) ? tab : 'more');
  document.querySelectorAll('.bnav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === navActive));
  document.querySelectorAll('.fnav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === navActive));   // 브라우저용 본문 메뉴
  ALL_TABS.forEach(t => {
    const el = document.getElementById('tab-' + t);
    if (el) el.classList.toggle('hidden', t !== tab);
  });
  // 멤버 서브탭 바 표시/활성
  const msub = document.getElementById('memberSubnav');
  if (msub) {
    msub.classList.toggle('hidden', !memberTabs.includes(tab));
    msub.querySelectorAll('.msub').forEach(b => b.classList.toggle('on', b.dataset.sub === tab));
  }
  // 히스토리: 기본은 pushState(탭마다 항목 → 뒤로가기로 탭 이동). 'replace'=초기/대체, 'none'=뒤로가기 처리 중(조작 안 함)
  if (mode !== 'none' && location.hash.slice(1) !== tab) {
    try {
      // base href="/" 때문에 '#tab'이 '/#tab'으로 풀림 → 현재 경로(/member/)를 명시 (2026-09-06)
      const _hu = location.pathname + location.search + '#' + tab;
      if (mode === 'replace') history.replaceState(null, '', _hu);
      else { history.pushState(null, '', _hu); _navDepth++; }
    } catch(e){ location.hash = tab; }
  }
  // 하단 왼편 뒤로가기 버튼 — 홈에서만 숨김 (홈 화면 앱엔 브라우저 뒤로가기가 없어서. 2026-08-25 총괄)
  const _bb = document.getElementById('bnavBack');
  if (_bb) _bb.classList.toggle('hidden', tab === 'home');
  // 뒤로가기 버튼이 떠 있는 화면은 맨 아래에 그만큼 여백 — 마지막 버튼(뽑기 시작·저장 등)이 그 밑에 깔리던 문제(2026-11-01 총괄)
  document.body.classList.toggle('has-backfab', tab !== 'home');
  // 스크롤: 같은 탭 재클릭이면 그대로 두고, 다른 탭이면 그 탭에서 마지막 보던 위치 복원(첫 방문은 맨 위)
  if (mode !== 'none' && prevTab !== tab) {
    const _y = _tabScroll[tab] || 0;
    try { window.scrollTo(0, _y); document.scrollingElement.scrollTop = _y; } catch(e){}
  }
  // 렌더 프로미스를 돌려준다 — 탭 전환 뒤 '다 그려진 DOM'이 필요한 곳(opsSwitch 앵커 스크롤)이 기다릴 수 있게(2026-10-02)
  let _rp = null;
  if (tab === 'home') _rp = renderHome();
  if (tab === 'att')  _rp = renderAtt();
  if (tab === 'dues') _rp = renderDues();
  if (tab === 'list') _rp = render();
  if (tab === 'potm') _rp = renderPotm();
  if (tab === 'rank') _rp = renderRank();
  if (tab === 'ops')  _rp = renderOps();
  if (tab === 'more') _rp = renderMore();
  if (tab === 'mine') _rp = renderMine();
  if (tab === 'faq')  _rp = renderFaq();
  if (tab === 'squad') _rp = renderSquad();
  if (tab === 'draft') _rp = draftRender();
  if (tab === 'wrap' && typeof renderWrap === 'function') _rp = renderWrap();   // 연말 결산(js/wrap.js)
  return _rp;
}

// 카풀 등록 패널 펼치기/접기 (등록 탭을 카풀 탭으로 통합)
function toggleCreate(forceClose) {
  const panel = document.getElementById('createPanel');
  const btn = document.getElementById('createToggle');
  if (!panel) return;
  const open = forceClose ? false : panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !open);
  if (btn) btn.textContent = open ? '닫기' : '+ 카풀 등록하기';
  // 차주는 로그인 계정으로 고정 (2026-08-26 총괄) — 표기 통일 + 드라이버 뱃지 집계 정확성
  if (open) { setDefaults(); const f = document.getElementById('f-driver'); if (f) f.value = meName(); const p = document.getElementById('f-place'); if (p) p.focus(); }
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2400);
}

function val(id) { return document.getElementById(id).value.trim(); }

function onDestChange() {
  const custom = document.getElementById('f-dest');
  custom.classList.toggle('hidden', document.getElementById('f-dest-sel').value !== '__custom__');
  if (document.getElementById('f-dest-sel').value === '__custom__') custom.focus();
}

// 기본값: 다음 수요일(오늘이 수요일이면 오늘), 오후 8시
function setDefaults() {
  const now = new Date();
  let diff = (3 - now.getDay() + 7) % 7;            // 3 = 수요일
  if (diff === 0 && now.getHours() >= 21) diff = 7;  // 오늘 수요일이고 밤이면 다음 주
  const wed = new Date(now); wed.setDate(now.getDate() + diff);
  const yyyy = wed.getFullYear(), mm = String(wed.getMonth() + 1).padStart(2, '0'), dd = String(wed.getDate()).padStart(2, '0');
  const dateEl = document.getElementById('f-date'), timeEl = document.getElementById('f-time');
  if (!dateEl.value) dateEl.value = `${yyyy}-${mm}-${dd}`;
  if (!timeEl.value) timeEl.value = '21:00';
}
setDefaults();

async function createRide() {
  const driver = meName() || val('f-driver'), place = val('f-place'),
        date = val('f-date'), time = val('f-time'),
        seats = parseInt(val('f-seats'));
  const destSel = document.getElementById('f-dest-sel').value;
  const dest = destSel === '__custom__' ? val('f-dest') : destSel;
  if (!driver) return toast('이름을 입력해 주세요');
  if (!place)  return toast('출발 장소를 입력해 주세요');
  if (!date || !time) return toast('출발 날짜와 시간을 입력해 주세요');

  const btn = document.getElementById('createBtn');
  btn.disabled = true; btn.textContent = '등록 중...';
  const newId = await insertRide({ driver, place, date, time, seats, dest });
  btn.disabled = false; btn.textContent = '카풀 등록하기';
  if (!newId) return;
  addMyRide(newId);

  ['f-driver','f-place','f-dest'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('f-seats').value = '3';
  document.getElementById('f-dest-sel').value = '상암 풋살장';
  onDestChange();
  setDefaults();
  await rerender(render);
  toggleCreate(true);
  toast('카풀이 등록됐어요');
}

function fmtDate(d, t) {
  if (!d) return '';
  const dt = new Date(d + 'T' + (t || '00:00'));
  const days = ['일','월','화','수','목','금','토'];
  const m = dt.getMonth() + 1, day = dt.getDate(), wd = days[dt.getDay()];
  let hh = dt.getHours(), mm = String(dt.getMinutes()).padStart(2, '0');
  const ampm = hh < 12 ? '오전' : '오후';
  let h12 = hh % 12; if (h12 === 0) h12 = 12;
  return `${m}/${day}(${wd}) ${ampm} ${h12}:${mm}`;
}

function rideCard(r, past) {
  const taken = r.riders.length, left = r.seats - taken, full = left <= 0;
  // 제작자 판별: 로그인 이름(=driver) 일치 or 등록한 기기(isMine). 운영진은 관리 권한으로 삭제 가능.
  const _meNm = (typeof meName==='function') ? (meName()||'') : '';
  const isCreator = isMine(r.id) || (!!_meNm && !!r.driver && _meNm.trim() === String(r.driver).trim());
  const owner = isCreator || isAdmin();
  const ridersHtml = taken === 0
    ? `<div class="empty-riders">${past ? '신청자가 없었어요.' : '아직 신청자가 없어요. 첫 탑승자가 되어보세요!'}</div>`
    : r.riders.map((rd, i) => {
        if (past) return `<span class="rider-chip">${esc(rd.name)}${rd.treat ? ` · <span class="treat">${esc(rd.treat)}</span>` : ''}</span>`;
        const own = !!(rd.rid && isMyApp(rd.rid));
        const canShow = own || isAdmin();
        const canX = isAdmin() || (own && cancelable(r));
        const x = canShow ? `<button class="chip-x" onclick="cancelSeat('${r.id}',${i},${own})" title="${canX ? (isAdmin() && !own ? '탑승자 빼기' : '탑승 취소') : '출발 30분 전이라 취소 불가'}" ${canX ? '' : 'disabled'}>✕</button>` : '';
        return `<span class="rider-chip">${esc(rd.name)}${rd.treat ? ` · <span class="treat">${esc(rd.treat)}</span>` : ''}${x}</span>`;
      }).join('');

  const actions = past
    ? `${owner ? `<button class="btn accent sm" onclick="repostRide('${r.id}')">다시 올리기</button>` : `<span class="past-hint">지난 카풀이에요</span>`}
       ${owner ? `<button class="btn ghost sm" onclick="toggleManage('${r.id}')" title="관리"></button>` : ''}`
    : `${full ? `<button class="btn sm" disabled>좌석 마감</button>`
              : `<button class="btn accent sm" onclick="toggleApply('${r.id}')">탑승 신청</button>`}
       ${owner ? `<button class="btn ghost sm" onclick="toggleManage('${r.id}')" title="관리"></button>` : ''}`;

  return `
    <div class="ride ${(full && !past) ? 'full' : ''} ${past ? 'past' : ''}">
      <div class="ride-top">
        <div class="driver">${esc(r.driver)} 님</div>
        <div class="seats-badge ${past ? 'done' : (full ? 'full' : '')}">${past ? '종료' : (full ? '마감' : `잔여 ${left}석`)}</div>
      </div>
      <div class="ride-meta">
        <div class="meta-line meta-place">${esc(r.place)}${r.dest ? ` <span class="dest-part"><span class="sep">→</span> ${esc(r.dest)}</span>` : ''}</div>
        <div class="meta-line">${fmtDate(r.date, r.time)} <span class="sep">·</span> ${taken}/${r.seats}명</div>
      </div>
      <div class="riders">
        <button class="riders-toggle" onclick="toggleRiders('${r.id}')">
          <span>탑승자 ${taken}명</span><span class="chev" id="chev-${r.id}">▾</span>
        </button>
        <div class="riders-body" id="riders-${r.id}">${ridersHtml}</div>
      </div>
      <div class="ride-actions">${actions}</div>
      ${owner ? `<div class="manage-panel" id="manage-${r.id}">
        <span class="manage-label">${isCreator ? '내가 등록한 카풀이에요' : '관리자 권한으로 삭제'}</span>
        ${past ? '' : `<button class="btn ghost sm" onclick="toggleRideEdit('${r.id}')">시간·장소 수정</button>`}
        <button class="btn ghost sm" onclick="removeRide('${r.id}')" style="color:var(--red)">삭제하기</button>
        ${past ? '' : `<div class="ride-edit hidden" id="redit-${r.id}" style="width:100%;margin-top:10px;display:none;flex-direction:column;gap:8px">
          <div class="field"><label>날짜</label><input type="date" id="re-d-${r.id}" value="${esc(r.date||'')}"></div>
          <div class="field"><label>시간</label><input type="time" id="re-t-${r.id}" value="${esc(r.time||'')}"></div>
          <div class="field"><label>출발지</label><input id="re-p-${r.id}" value="${esc(r.place||'')}" maxlength="40"></div>
          <div class="field"><label>도착지</label><input id="re-dest-${r.id}" value="${esc(r.dest||'')}" maxlength="40"></div>
          <button class="btn accent sm" onclick="saveRideEdit('${r.id}')">저장 · 탑승자에게 알림</button>
        </div>`}
      </div>` : ''}
      ${past ? '' : `<div class="apply-panel" id="apply-${r.id}">
        <p class="apply-note" style="margin-bottom:10px"><b>${esc(meName())}</b> 님으로 신청해요.</p>
        <div class="field">
          <label>답례 <span style="color:var(--muted);font-weight:400">(선택 — 안 골라도 신청 가능)</span></label>
          <div class="treat-chips" id="tc-${r.id}">
            ${TREATS.map(t => `<span class="treat-opt" onclick="pickTreat('${r.id}', this, '${t}')">${t}</span>`).join('')}
          </div>
          <input class="hidden" id="tcustom-${r.id}" placeholder="직접 입력 (예: 아이스아메리카노 살게요)" maxlength="30" style="margin-top:8px">
        </div>
        <p class="apply-note">신청 후 <b>출발 30분 전까지</b> 직접 취소할 수 있어요. (탑승자 목록에서 내 이름 옆 ✕)</p>
        <button class="btn accent sm" onclick="applyRide('${r.id}')">신청 완료</button>
      </div>`}
    </div>`;
}

async function render() {
  const list = document.getElementById('rideList');
  const pastSection = document.getElementById('pastSection');
  const pastList = document.getElementById('pastList');
  if (!list.innerHTML.trim()) list.innerHTML = `<div class="empty">불러오는 중...</div>`;
  const rides = await fetchRides();
  const _lt = document.getElementById('tab-list');
  if (_lt && !_lt.classList.contains('hidden')) markRidesSeen(rides);  // 카풀 탭이 실제로 열려 있을 때만 신규 점 해제
  else refreshNewBadges();
  const now = Date.now();
  // 지난 카풀은 '전월 1일' 이후만 표시(그 이전은 자동 숨김). 데이터는 지우지 않음.
  const _nd = new Date();
  const _cut = `${new Date(_nd.getFullYear(), _nd.getMonth()-1, 1).getFullYear()}-${String(new Date(_nd.getFullYear(), _nd.getMonth()-1, 1).getMonth()+1).padStart(2,'0')}-01`;
  const active = rides.filter(r => departureMs(r) >= now);
  const past = rides.filter(r => departureMs(r) < now && (r.date||'') >= _cut).sort((a, b) => departureMs(b) - departureMs(a));

  list.innerHTML = active.length === 0
    ? `<div class="empty"><div class="big"></div><div>진행 중인 카풀이 없어요.<br>새 카풀을 등록해 보세요!</div></div>`
    : active.map(r => rideCard(r, false)).join('');

  if (past.length === 0) {
    pastSection.classList.add('hidden');
    pastList.innerHTML = '';
  } else {
    pastSection.classList.remove('hidden');
    document.getElementById('pastCount').textContent = `${past.length}건`;
    pastList.innerHTML = past.map(r => rideCard(r, true)).join('');
  }
}

// 같은 요일·시간 그대로, 다음 주(미래)로 날짜만 이동
function nextWeekDate(origDateStr) {
  const d = new Date((origDateStr || '') + 'T00:00');
  if (isNaN(d.getTime())) return origDateStr;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  while (d <= today) d.setDate(d.getDate() + 7);
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

async function repostRide(id) {
  const rides = await fetchRides();
  const r = rides.find(x => String(x.id) === String(id));
  if (!r) return;
  const newDate = nextWeekDate(r.date);
  const newId = await insertRide({ driver: r.driver, place: r.place, date: newDate, time: r.time, seats: r.seats, dest: r.dest });
  if (!newId) return;
  addMyRide(newId);
  await rerender(render);
  toast(`다시 올렸어요 — ${fmtDate(newDate, r.time)} `);
}

function togglePast() {
  document.getElementById('pastList').classList.toggle('open');
  document.getElementById('pastChev').classList.toggle('open');
}

function toggleRideEdit(id){
  const p = document.getElementById('redit-' + id);
  if (!p) return;
  const show = p.style.display === 'none' || !p.style.display;
  p.style.display = show ? 'flex' : 'none';
}

// 드라이버(또는 운영진) 카풀 시간·장소 수정 → 탑승자에게 변경 알림
async function saveRideEdit(id){
  const rides = await fetchRides();
  const r = rides.find(x => String(x.id) === String(id));
  if (!r) return;
  const nd = (document.getElementById('re-d-'+id)||{}).value || r.date;
  const nt = (document.getElementById('re-t-'+id)||{}).value || r.time;
  const np = ((document.getElementById('re-p-'+id)||{}).value || '').trim() || r.place;
  const ndest = ((document.getElementById('re-dest-'+id)||{}).value || '').trim();
  const changed = (nd!==r.date) || (nt!==r.time) || (np!==r.place) || (ndest!==(r.dest||''));
  if (!changed) { toast('바뀐 내용이 없어요'); return; }
  try {
    const { error } = await sb.from('rides').update({ ride_date: nd, ride_time: nt, place: np, dest: ndest }).eq('id', idCast(id));
    if (error) { toast('수정 오류: ' + error.message); return; }
  } catch(e){ toast('수정 오류'); return; }
  // 탑승자에게 알림(신청자만) — 이름→멤버 id 매핑, 본인 제외
  const when = `${(nd||'').slice(5).replace('-','/')} ${nt||''}`.trim();
  const dest = ndest ? ` → ${ndest}` : '';
  const meId = getMe();
  const seen = new Set();
  for (const rd of (r.riders||[])){
    const pl = PLAYERS.find(p => p.name === String(rd.name||'').trim());
    if (!pl || pl.id === meId || seen.has(pl.id)) continue;
    seen.add(pl.id);
    await queuePush(pl.id, '카풀 정보 변경', `${r.driver}님 카풀이 변경됐어요 · ${when} ${np}${dest}`, '/member/#list');
  }
  await rerender(render);
  toast(seen.size ? `수정 완료 · 탑승자 ${seen.size}명에게 알림 보냄` : '수정 완료');
}

function toggleApply(id) {
  const p = document.getElementById('apply-' + id);
  document.querySelectorAll('.apply-panel').forEach(el => { if (el !== p) el.classList.remove('open'); });
  p.classList.toggle('open');
}

function toggleRiders(id) {
  document.getElementById('riders-' + id).classList.toggle('open');
  document.getElementById('chev-' + id).classList.toggle('open');
}

function toggleManage(id) {
  const p = document.getElementById('manage-' + id);
  document.querySelectorAll('.manage-panel').forEach(el => { if (el !== p) el.classList.remove('open'); });
  p.classList.toggle('open');
}

const treatPick = {};
function pickTreat(id, el, label) {
  const box = document.getElementById('tc-' + id);
  box.querySelectorAll('.treat-opt').forEach(o => o.classList.remove('selected'));
  el.classList.add('selected');
  const custom = document.getElementById('tcustom-' + id);
  if (label === '직접 입력') { custom.classList.remove('hidden'); custom.focus(); treatPick[id] = '__custom__'; }
  else { custom.classList.add('hidden'); treatPick[id] = label; }
}

async function applyRide(id) {
  const name = meName();
  if (!name) return toast('로그인이 필요해요');
  // 1인 1신청: 아직 출발 안 한 카풀 중 이미 내 이름으로 신청된 게 있으면 차단(같은 카풀 중복 포함)
  if (!isAdmin()) {
    const _rides = await fetchRides();
    const _dup = _rides.find(x => departureMs(x) > Date.now() && (x.riders||[]).some(rd => (rd.name||'').trim() === name.trim()));
    if (_dup) { toast(`이미 '${_dup.driver} 님' 카풀에 신청돼 있어요. 바꾸려면 먼저 취소해 주세요.`); return; }
  }
  let treat = treatPick[id] || '';
  if (treat === '__custom__') treat = document.getElementById('tcustom-' + id).value.trim();

  const rid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const res = await addRider(idCast(id), { name, treat, rid });
  if (res === 'full') { await render(); return toast('아쉽게도 좌석이 마감됐어요'); }
  if (!res) return;
  addMyApp(rid);
  delete treatPick[id];
  try {
    const _r = (await fetchRides()).find(x => String(x.id) === String(id));
    if (_r) {
      const full = (_r.riders||[]).length >= _r.seats;
      await notifyDriver(_r, '카풀 신청', `${name}님이 {일시} 카풀에 탑승 신청했어요. (${(_r.riders||[]).length}/${_r.seats})${full ? ' — 만석!' : ''}`);
    }
  } catch(e){}
  await rerender(render);
  toast('탑승 신청 완료! ');
}

async function cancelSeat(rideId, index, own) {
  const admin = isAdmin();
  const rides = await fetchRides();
  const r = rides.find(x => String(x.id) === String(rideId));
  if (!r) return;
  if (!admin && !(own && cancelable(r))) return toast('출발 30분 전부터는 취소할 수 없어요');
  const target = r.riders[index];
  const msg = admin && !own ? `'${target ? target.name : ''}' 님을 탑승에서 뺄까요?` : '탑승을 취소할까요?';
  if (!confirm(msg)) return;
  const ok = await removeRiderByIndex(idCast(rideId), index, target);
  if (!ok) return;
  if (target && target.rid) removeMyApp(target.rid);
  try {
    if (own) await notifyDriver(r, '카풀 취소', `${target ? target.name : '탑승자'}님이 {일시} 카풀 탑승을 취소했어요. (${Math.max(0,(r.riders||[]).length-1)}/${r.seats})`);
  } catch(e){}
  await rerender(render);
  toast(admin && !own ? '탑승자를 뺐어요' : '탑승을 취소했어요');
}

async function removeRide(id) {
  if (!confirm('이 카풀을 삭제할까요?')) return;
  const ok = await deleteRide(idCast(id));
  if (!ok) return;
  await rerender(render);
  toast('삭제했어요');
}

// DB는 숫자 id, 로컬은 숫자 id → 문자열로 넘어온 걸 복원
function idCast(id) { return USE_DB ? Number(id) : Number(id); }

function esc(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
// HTML 이스케이프 후 URL을 클릭 가능한 링크로
function linkify(s) {
  return esc(s).replace(/(https?:\/\/[^\s<]+)/g,
    u => `<a href="${u}" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:underline;word-break:break-all">${u}</a>`);
}
// 노출 기간: 시작(publish_at) 전이거나 종료(hide_at) 후면 숨김
function noticeVisible(n){
  const now = new Date();
  if (n.publish_at && new Date(n.publish_at) > now) return false;
  if (n.hide_at && new Date(n.hide_at) < now) return false;
  return true;
}
function toDateInput(iso){ if(!iso) return ''; const d=new Date(iso); if(isNaN(d))return ''; const p=x=>String(x).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`; }
function mdLabel(iso){ const d=new Date(iso); if(isNaN(d))return ''; return `${d.getMonth()+1}/${d.getDate()}`; }
let opsEditNoticeId = null;
let opsEditSessionId = null;
let opsAddSessionOpen = false;

// 실시간 갱신 (DB 모드일 때, 다른 사람의 변경을 자동 반영)
if (USE_DB) {
  sb.channel('rides-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, () => rerender(render))
    .subscribe();
}

/* ============================================================
   이달의 선수 (POTM) 투표
   - 명단 스냅샷: soccoffee-team-builder 기준 (명단 변경 시 ROSTER만 수정)
   - 후보/투표자 = 해당 월 '활동 회원' (휴면·친구등급·미가입 제외)
   - 규칙: 본인 이름 선택 → 1인 1표(엄격), 본인 투표 금지
   - 결과: 본인이 투표한 뒤(또는 관리자)에만 열람
   ============================================================ */
const ROSTER_SEED = [
  {id:1, name:'박승한', tier:1, status:'active', joinDate:'2024-09-04'},
  {id:2, name:'홍순인', tier:1, status:'active', joinDate:'2024-09-04'},
  {id:3, name:'손다희', tier:2, status:'active', joinDate:'2024-09-04'},
  {id:4, name:'정희범', tier:4, status:'active', joinDate:'2024-09-04'},
  {id:5, name:'김이연', tier:2, status:'active', joinDate:'2024-09-25', dormantMonths:["2026-06"]},
  {id:6, name:'원재식', tier:3, status:'active', joinDate:'2024-09-04'},
  {id:7, name:'장세영', tier:3, status:'active', joinDate:'2024-09-04'},
  {id:8, name:'김우경', tier:2, status:'active', joinDate:'2024-09-04'},
  {id:9, name:'최승호', tier:2, status:'active', joinDate:'2024-09-11'},
  {id:10, name:'마상현', tier:3, status:'active', joinDate:'2024-09-11'},
  {id:11, name:'박지원', tier:2, status:'active', joinDate:'2024-09-25'},
  {id:12, name:'신동헌', tier:1, status:'active', joinDate:'2024-09-25'},
  {id:13, name:'정민주', tier:2, status:'friends', joinDate:'2024-09-25', friendsSince:'2026-06', dormantMonths:["2025-11","2025-12","2026-02","2026-03","2026-04","2026-05"]},
  {id:14, name:'임한', tier:2, status:'active', joinDate:'2024-10-24'},
  {id:15, name:'이민국', tier:4, status:'active', joinDate:'2024-10-31'},
  {id:16, name:'정하림', tier:1, status:'active', joinDate:'2024-12-05'},
  {id:17, name:'박원주', tier:2, status:'active', joinDate:'2025-01-02'},
  {id:18, name:'김두은', tier:1, status:'active', joinDate:'2025-04-02'},
  {id:19, name:'표승철', tier:2, status:'active', joinDate:'2025-05-07'},
  {id:20, name:'한승재', tier:2, status:'active', joinDate:'2025-06-04'},
  {id:21, name:'도민환', tier:2, status:'active', joinDate:'2025-06-04', dormantMonths:["2026-05"]},
  {id:22, name:'조수경', tier:1, status:'active', joinDate:'2025-08-06', dormantMonths:["2026-05"]},
  {id:23, name:'안재영', tier:2, status:'active', joinDate:'2025-04-02', dormantMonths:["2026-05"]},
  {id:24, name:'브루노', tier:2, status:'active', joinDate:'2025-08-06'},
  {id:25, name:'박우성', tier:1, status:'active', joinDate:'2024-09-11', dormantMonths:["2026-05"]},
  {id:26, name:'조은애', tier:3, status:'active', joinDate:'2025-09-03'},
  {id:27, name:'함지상', tier:3, status:'dormant', joinDate:'2025-09-10', dormantMonths:["2025-12","2026-01","2026-02","2026-03","2026-04","2026-05","2026-06"]},
  {id:28, name:'조수연', tier:2, status:'active', joinDate:'2025-10-01'},
  {id:29, name:'한재욱', tier:2, status:'active', joinDate:'2025-10-01'},
  {id:30, name:'정은용', tier:2, status:'active', joinDate:'2025-11-05'},
  {id:31, name:'박광우', tier:2, status:'active', joinDate:'2025-03-12'},
  {id:32, name:'이일웅', tier:1, status:'active', joinDate:'2024-10-16'},
  {id:33, name:'허은혜', tier:3, status:'active', joinDate:'2026-03-04'},
  {id:34, name:'심소른', tier:3, status:'active', joinDate:'2026-04-01'},
  {id:35, name:'김균원', tier:3, status:'active', joinDate:'2024-10-16'},
  {id:36, name:'조지훈', tier:3, status:'active', joinDate:'2026-04-01'},
  {id:37, name:'이희성', tier:3, status:'active', joinDate:'2026-04-15'},
  {id:38, name:'김유솔', tier:2, status:'active', joinDate:'2026-05-06'},
  {id:39, name:'김재유', tier:3, status:'active', joinDate:'2026-05-06'},
];

/* 이번 달 팀 시트 (WHITE / BLACK) — 팀 편성이 바뀌면 여기만 수정 */
const TEAM_SHEET_SEED = {
  // WHITE
  '장세영':{jersey:3,  eng:'JANG SAEYOUNG',        team:'WHITE'},
  '한승재':{jersey:6,  eng:'HAN SEUNGJAE',         team:'WHITE'},
  '최승호':{jersey:7,  eng:'CHOI SEUNGHO',         team:'WHITE'},
  '박승한':{jersey:9,  eng:'PARK SEUNGHAN',        team:'WHITE'},
  '조수경':{jersey:12, eng:'CHO SOOKYUNG',         team:'WHITE'},
  '마상현':{jersey:13, eng:'MA SANGHYUN',          team:'WHITE'},
  '김우경':{jersey:14, eng:'KIM WOOKYUNG',         team:'WHITE'},
  '조수연':{jersey:15, eng:'CHO SOOYEON',          team:'WHITE', cap:true},
  '정희범':{jersey:18, eng:'JEONG HEEBEOM',        team:'WHITE'},
  '이일웅':{jersey:21, eng:'LEE ILWOONG',          team:'WHITE'},
  '박우성':{jersey:26, eng:'PARK WOOSUNG',         team:'WHITE'},
  '김두은':{jersey:32, eng:'KIM DOOEUN',           team:'WHITE'},
  '이민국':{jersey:33, eng:'LEE MINKUK',           team:'WHITE'},
  '김유솔':{jersey:55, eng:'KEEMYOU SOL',          team:'WHITE'},
  '조은애':{jersey:89, eng:'CHO EUNAE',            team:'WHITE'},
  '브루노':{jersey:93, eng:'DA CONCEICAO BRUNO',   team:'WHITE'},
  '안재영':{jersey:22, eng:'AN JAEYOUNG',          team:'WHITE'},
  '원재식':{jersey:99, eng:'WON JAESIK',           team:'WHITE'},
  // BLACK
  '박광우':{jersey:4,   eng:'PARK KWANGWOO',        team:'BLACK'},
  '신동헌':{jersey:5,   eng:'SHIN DONGHUN',         team:'BLACK'},
  '홍순인':{jersey:10,  eng:'HONG SUNIN',           team:'BLACK'},
  '정은용':{jersey:11,  eng:'CHUNG EUNYONG',        team:'BLACK'},
  '김균원':{jersey:16,  eng:'KIM KYUNWON',          team:'BLACK'},
  '임한':  {jersey:17,  eng:'LIM HAN',              team:'BLACK', cap:true},
  '심소른':{jersey:19,  eng:'SIM SORUN',            team:'BLACK'},
  '정하림':{jersey:23,  eng:'JEONG HARIM',          team:'BLACK'},
  '박원주':{jersey:25,  eng:'PARK WONJU',           team:'BLACK'},
  '박지원':{jersey:29,  eng:'PARK JIWON',           team:'BLACK'},
  '조지훈':{jersey:37,  eng:'JO JIHOON',            team:'BLACK'},
  '김재유':{jersey:58,  eng:'KIM JAEYU',            team:'BLACK'},
  '한재욱':{jersey:62,  eng:'HAN JAEWOOK',          team:'BLACK'},
  '도민환':{jersey:76,  eng:'DO MINHWAN',           team:'BLACK'},
  '이희성':{jersey:77,  eng:'LEE HEESUNG',          team:'BLACK'},
  '손다희':{jersey:87,  eng:'SON DAHEE',            team:'BLACK'},
  '허은혜':{jersey:88,  eng:'HEO EUNHYE',           team:'BLACK'},
  '표승철':{jersey:328, eng:'PYO SEUNGCHUL',        team:'BLACK'},
};

/* ---------- 명단(players) — 운영진 탭에서 편집, Supabase(club_settings.roster)에 저장 ----------
   ROSTER / TEAM_SHEET 는 players 배열에서 파생됩니다.
   저장된 명단이 없으면 위 SEED로 시작하고, 운영진이 편집하면 그게 source of truth가 됩니다. */
function seedPlayers() {
  return ROSTER_SEED.map(r => {
    const t = TEAM_SHEET_SEED[r.name] || {};
    return { id:r.id, name:r.name, tier:r.tier, status:r.status||'active',
      joinDate:r.joinDate||'', friendsSince:r.friendsSince||null,
      dormantMonths:(r.dormantMonths||[]).slice(),
      jersey:(t.jersey!=null?t.jersey:null), eng:t.eng||'', team:t.team||'기타', cap:!!t.cap };
  });
}
let PLAYERS = seedPlayers();
let ROSTER = [];
let TEAM_SHEET = {};
function applyPlayers(players) {
  PLAYERS = players;
  ROSTER = players.map(p => {
    const o = { id:p.id, name:p.name, tier:p.tier, status:p.status||'active', gender:p.gender||null,
      joinDate:p.joinDate||'', dormantMonths:(p.dormantMonths||[]).slice(), activeMonths:(p.activeMonths||[]).slice() };
    if (p.friendsSince) o.friendsSince = p.friendsSince;
    return o;
  });
  TEAM_SHEET = {};
  players.forEach(p => {
    TEAM_SHEET[p.name] = { jersey:(p.jersey!=null?p.jersey:null), eng:p.eng||'', team:p.team||'기타', cap:!!p.cap };
  });
}
applyPlayers(PLAYERS);   // 초기엔 SEED 기준 (시작 시 Supabase 명단으로 덮어씀)

// 팀빌더에만 있는 멤버를 사이트 명단에 병합 → 로그인·참석·회비 가능
async function mergeTbMembers() {
  let tb = null;
  try { tb = await fetchTeamBuilder(); } catch(e) {}
  if (!tb || !Array.isArray(tb.players)) return;
  // 팀빌더를 명단 단일 출처로: 등번호·티어·상태·휴면을 팀빌더 기준으로 구성(전 멤버 동기화)
  const seen = new Set();
  const players = [];
  tb.players.forEach(tp => {
    if ((tp.status||'active') === 'former') return;   // 탈퇴 제외
    if (seen.has(tp.name)) return;                     // 중복 이름 방지
    seen.add(tp.name);
    const t = TEAM_SHEET[tp.name] || {};               // 팀(WHITE/BLACK)은 사이트 배정 유지
    players.push({ id:tp.id, name:tp.name, tier:tp.tier, status:tp.status||'active', gender:tp.gender||null,
      joinDate:tp.joinDate||'', friendsSince:tp.friendsSince||null,
      dormantMonths:(tp.dormantMonths||[]).slice(), activeMonths:(tp.activeMonths||[]).slice(),
      jersey:(tp.jersey!=null?tp.jersey:null), eng:tp.engName||'',
      team:t.team||'기타', cap:!!t.cap });
  });
  if (players.length) applyPlayers(players);
}

async function fetchRoster() {
  const s = await fetchSettings();
  return Array.isArray(s.roster) && s.roster.length ? s.roster : null;
}

const POTM_STORE = 'socoffee_potm_votes_v1'; // 데모 모드 저장소
const POTM_VOTER_KEY = 'socoffee_potm_voter'; // 이 브라우저의 투표자 이름(편의용)

function potmMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function potmMonthLabel(m) {
  const [y, mo] = m.split('-');
  return `${y}년 ${parseInt(mo)}월`;
}
// 연간 운영 시즌: 팀 리그(3·5·9·11월) vs 일반(그 외 전부 — 혹서기·혹한기 포함). 시간은 공통 21–23시 (2026-08-31 총괄: 리그 20시 시작 폐지).
const LEAGUE_MONTHS = [3, 5, 9, 11];
function monthNumOf(dateOrMonth) {
  if (dateOrMonth == null) return new Date().getMonth() + 1;
  if (typeof dateOrMonth === 'number') return dateOrMonth;
  const s = String(dateOrMonth); const p = s.split('-');
  if (p.length >= 2) return parseInt(p[1], 10);
  const d = new Date(s); return isNaN(d) ? new Date().getMonth() + 1 : d.getMonth() + 1;
}
function isLeague(dateOrMonth) { return LEAGUE_MONTHS.includes(monthNumOf(dateOrMonth)); }
function seasonLabel(dateOrMonth) { return isLeague(dateOrMonth) ? '팀 리그' : '일반'; }
// 시즌별 기본 세션 시간: 팀 리그·일반 모두 21:00–23:00
function seasonDefaultTime(dateOrMonth) { return { start:'21:00', end:'23:00' }; }
// 회비 표시 월: 매월 15일부터 다음 달 회비를 띄움 (활동/휴면 확인·투표와 동일 기준)
function duesMonth() {
  const d = new Date();
  let y = d.getFullYear(), m = d.getMonth(); // 0-indexed
  if (d.getDate() >= 15) { m += 1; if (m > 11) { m = 0; y += 1; } }
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}
// 홈 상태박스 기준월: 매월 15일부터 다음 달
// 다음 달 '활동/휴면 셀프 토글·자동 롤오버' 기능 시작일. 이 날 전에는 토글 대신 상태 뱃지만(저장 없음).
// (월 표시 자체는 기존대로 15일부터 다음 달 — 회비 탭과 일관)
const DORM_FEATURE_START = new Date('2026-07-15T00:00:00');
function dormFeatureOn() { return new Date() >= DORM_FEATURE_START; }
function statusMonth() {
  const d = new Date();
  let y = d.getFullYear(), m = d.getMonth();
  if (d.getDate() >= 15) { m += 1; if (m > 11) { m = 0; y += 1; } }
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}
// 그 달의 마지막 수요일(= 그 달 마지막 정기 세션) — m0는 0-indexed 월
function lastWedOf(y, m0){
  const d = new Date(y, m0 + 1, 0);                      // 그 달 마지막 날
  d.setDate(d.getDate() - ((d.getDay() - 3 + 7) % 7));   // 3 = 수요일
  return d;
}
// 팀 현황 기준월: 그 달 마지막 수요일이 '지나야' 다음 달 명단으로 넘어간다.
// 회비·홈 상태는 15일부터 다음 달(statusMonth)이지만, 팀 현황은 "이번 달에 누가 뛰나"를 보는
// 화면이라 그 달 경기가 남아 있는 15일 전환은 이르다 — 마지막 세션이 끝난 뒤 넘긴다(2026-07-31 결정).
// 마지막 수요일 '당일'은 그날 경기가 남았으므로 아직 이번 달로 본다.
function squadMonth(){
  const n = new Date();
  const y = n.getFullYear(), m = n.getMonth();
  if (n.getDate() > lastWedOf(y, m).getDate()) {
    let ny = y, nm = m + 1; if (nm > 11) { nm = 0; ny += 1; }
    return `${ny}-${String(nm + 1).padStart(2, '0')}`;
  }
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}

// 투표 오픈 시각: 그 달 25일 0시 (= 매월 25일부터 말일까지 그 달 MVP·성장 투표)
function votingOpensAt() {
  const d = new Date();
  d.setDate(25);
  d.setHours(0, 0, 0, 0);
  return d;
}
// 투표 가능: 매월 25일 0시 ~ 말일 끝(1~24일은 잠금). 다음 달 25일 전까지 닫혀 있어 "그 달까지만" 투표됨.
function isVotingOpen() { return Date.now() >= votingOpensAt().getTime(); }
// 투표 결과가 '확정'된 달인지 — 그 달 투표는 25일~말일이라 달이 끝나야 확정된다.
// ⚠️ 진행 중인 달을 집계에 넣으면 중간 1위가 '수상자'로 새어 나가고(결과는 종료 후 공개 원칙 위반)
//    모범생 점수(+수상×2)가 투표 도중 요동친다. 수상 집계는 반드시 이걸 통과한 달만 쓴다.
function voteMonthFinal(m){ return !!m && String(m) < potmMonth(); }
function fmtOpenTime(d) {
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  return `${d.getMonth() + 1}월 ${d.getDate()}일(${days[d.getDay()]})`;
}

// 전 달(확정) MVP·성장 당선자 id (홈·이미지·소개 공용). 캐시.
let _prevWinners = null;
async function getPrevWinners(){
  if (_prevWinners) return _prevWinners;
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth()-1);
  const pm = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  try {
    const [mvp, growth, thanks] = await Promise.all([fetchVotes(pm,'mvp'), fetchVotes(pm,'growth'), fetchVotes(pm,'thanks')]);
    _prevWinners = { mvp: topIds(mvp), growth: topIds(growth), thanks: topIds(thanks), month: pm };
  } catch(e){ _prevWinners = { mvp:[], growth:[], thanks:[], month:pm }; }
  return _prevWinners;
}
// 최다 득표자 — 동점이면 전원(공동 수상). 표가 없으면 빈 배열.
// ⚠️ 예전엔 한 명만 반환했는데 동점 시 사실상 회원 id 순으로 잘려서 임의 선정이었다.
//    발송기(send-push.mjs)는 처음부터 공동 수상으로 알림을 보내고 있어 화면과 어긋났다.
function topIds(votes){
  const t = {};
  (votes||[]).forEach(v => { t[v.candidate_id] = (t[v.candidate_id]||0) + 1; });
  let bc = 0; for (const k in t) { if (t[k] > bc) bc = t[k]; }
  return bc > 0 ? Object.keys(t).filter(k => t[k] === bc).map(Number) : [];
}
// 수상 배지 — w.mvp / w.growth 는 공동 수상을 담는 배열
function myWinTitles(id, w){
  if (id == null || !w) return [];
  return [ (w.mvp||[]).includes(id) ? 'MVP' : '', (w.growth||[]).includes(id) ? '성장' : '', (w.thanks||[]).includes(id) ? 'TX' : '' ].filter(Boolean);
}

// 올해 모범생 랭킹 등수 (renderRank model과 동일 계산) — {rank,total} 또는 null
async function getModelRank(memberId){
  try{
    const tb = await fetchTeamBuilder();
    if(!tb || !Array.isArray(tb.sessions) || !tb.sessions.length) return null;
    const year = String(new Date().getFullYear());
    const sess = tb.sessions.filter(s=>(s.date||'').startsWith(year));
    if(!sess.length) return null;
    const players = (tb.players||[]).filter(p=>{ const st=p.status||'active'; return st!=='former'&&st!=='friends'; });
    const min = Math.ceil(sess.length*0.5);
    const vs = await getVoteStats(year);
    const voteRate = p => { if(!vs.voteMonths.length) return 1; const c=vs.voteMonths.filter(mo=>vs.voterByMonth[mo].has(p.id)).length; return c/vs.voteMonths.length; };
    const data = players.map(p=>{ const r=rkAtt(p,sess); if(r.counted<min) return null; const pm=new Set(sess.filter(s=>rkInPool(p,s.date)).map(s=>s.date.slice(0,7))); const dm=new Set((p.dormantMonths||[]).filter(mo=>pm.has(mo))); const dr=pm.size>0?Math.round(dm.size/pm.size*1000)/10:0; const poolS=sess.filter(s=>rkInPool(p,s.date)&&!rkDormant(p,s.date.slice(0,7))); const lmaCnt=poolS.filter(s=>(s.lastMinuteAbsentIds||[]).includes(p.id)).length; const lmaRate=poolS.length>0?Math.round(lmaCnt/poolS.length*1000)/10:0; const vr=voteRate(p); const win=vs.winsByMember[p.id]||0; const misV=Math.round((1-vr)*100); const s=Math.max(0,Math.round((r.rate - dr*0.3 - lmaRate*MODEL_LMA_PENALTY - misV*0.1 + win*MODEL_WIN_BONUS)*10)/10); return {id:p.id,_ar:r.rate,_s:s}; }).filter(Boolean).sort((a,b)=>b._s-a._s||b._ar-a._ar);
    if(!data.length) return null;
    const ranks = rkRanks(data, x=>String(x._s));
    const idx = data.findIndex(x=>x.id===memberId);
    if(idx<0) return null;
    return { rank: ranks[idx], total: data.length };
  }catch(e){ return null; }
}

// 전체 월 누적 MVP·성장 수상 횟수 (memberId -> 합계). 캐시.
let _winCounts = null;
async function getWinCounts(){
  if (_winCounts) return _winCounts;
  let rows = [];
  try {
    if (typeof USE_DB !== 'undefined' && USE_DB) { const { data } = await sb.from('potm_votes').select('month,category,candidate_id'); rows = data || []; }
    else { rows = JSON.parse(localStorage.getItem(POTM_STORE)) || []; }
  } catch(e) {}
  const top = (m,c) => topIds(rows.filter(v=>v.month===m&&v.category===c));   // 동점이면 공동 수상 전원
  const months = [...new Set(rows.map(v=>v.month))].filter(voteMonthFinal);   // 확정된 달만
  const map = {};
  months.forEach(m => ['mvp','growth'].forEach(c => { top(m,c).forEach(w => { map[w] = (map[w]||0)+1; }); }));
  _winCounts = map;
  return map;
}
const MODEL_WIN_BONUS = 2;    // 모범생: MVP·성장 수상 1회당 +점수(출석율 우선 위해 소폭)
const MODEL_LMA_PENALTY = 0.5; // 모범생: 당일불참율 1%당 −점수
// 투표 통계 (연도 접두어 필터): 투표 참여 월/투표자 + 월별 수상자 집계
async function getVoteStats(yearPrefix){
  let rows = [];
  try {
    if (typeof USE_DB !== 'undefined' && USE_DB) { const { data } = await sb.from('potm_votes').select('voter_id,candidate_id,month,category'); rows = data || []; }
    else { rows = JSON.parse(localStorage.getItem(POTM_STORE)) || []; }
  } catch(e) {}
  if (yearPrefix) rows = rows.filter(v => String(v.month||'').startsWith(yearPrefix));
  rows = rows.filter(v => voteMonthFinal(v.month));   // 진행 중인 달 제외(수상 누출·미투표 조기 감점 방지)
  const voterByMonth = {}, byMC = {};
  rows.forEach(v => {
    (voterByMonth[v.month] = voterByMonth[v.month] || new Set()).add(v.voter_id);
    const key = v.month + '|' + (v.category||'mvp');
    (byMC[key] = byMC[key] || {}); byMC[key][v.candidate_id] = (byMC[key][v.candidate_id]||0) + 1;
  });
  const winsByMember = {};
  Object.keys(byMC).forEach(key => {   // 동점이면 공동 수상 — 전원 1회씩 인정 ('감사한 분'은 수상·점수 제외)
    if (key.endsWith('|thanks')) return;
    const t = byMC[key];
    let bc = 0; for (const k in t) { if (t[k] > bc) bc = t[k]; }
    if (bc > 0) Object.keys(t).filter(k => t[k] === bc).forEach(k => { winsByMember[Number(k)] = (winsByMember[Number(k)]||0) + 1; });
  });
  return { voteMonths: Object.keys(voterByMonth), voterByMonth, winsByMember };
}

// 해당 월 활동 회원 (team-builder 월별 현황과 동일 로직)
// 휴면은 팀빌더에서 읽어 반영 (이름 기준). 팀빌더에 없으면 사이트 명단의 값 사용
let TB_DORMANT = {};
let TB_ACTIVE = {};   // 월별 '활동' 예외(영구 휴면 회원이 특정 달만 활동으로 되돌림)
function dormantMonthsOf(p){
  const tb = TB_DORMANT[p.name];
  const seed = p.dormantMonths || [];
  if (tb === undefined) return seed;
  return Array.from(new Set([...(tb||[]), ...seed]));
}
// 활동 예외 월: 이 달에는 (영구 휴면이라도) 활동으로 간주 — 홈 토글로 멤버가 직접 지정
function activeMonthsOf(p){
  const tb = TB_ACTIVE[p.name];
  const seed = p.activeMonths || [];
  if (tb === undefined) return seed;
  return Array.from(new Set([...(tb||[]), ...seed]));
}
async function loadTbDormant(){
  try {
    const tb = await fetchTeamBuilder();
    const m = {}, am = {};
    if (tb && Array.isArray(tb.players)) tb.players.forEach(p => { m[p.name] = p.dormantMonths || []; am[p.name] = p.activeMonths || []; });
    TB_DORMANT = m; TB_ACTIVE = am;
  } catch(e) {}
}
// 이번(현재) 달 'YYYY-MM'
function nowMonthStr(){ const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; }
// 휴면 판정(회비·출석 공용): ⓪ 활동 예외 월이면 활동 ① 영구 휴면(status:'dormant') ② 대상 월 휴면 ③ 이번 달 휴면.
// ③은 팀빌더가 보통 이번 달까지만 휴면을 갱신하므로, 대상 월이 다음 달일 때 기존 휴면 회원이 누락되지 않게 함.
function isDormantFor(p, monthStr){
  const _cr = capOn(monthStr) ? capResult(monthStr) : null;   // 정원제 확정 결과가 있으면 그게 최종 기준
  if (_cr) return !_cr.active.includes(p.id);
  if (activeMonthsOf(p).includes(monthStr)) return false;   // 멤버가 이 달을 '활동'으로 지정
  if ((p.status||'active')==='dormant') return true;
  const dm = dormantMonthsOf(p);
  if (dm.includes(monthStr)) return true;
  // ③ '이번 달 휴면'을 다음 달로 이어받는 규칙 — 이번 달 상태도 ⓪①②와 같은 정본으로 본다.
  // ⚠️ 예전엔 dm.includes(nowMonth)만 봐서, 이번 달을 활동 예외(activeMonths)나 정원 확정 결과로
  //    '활동' 중인 회원이 dm에 이번 달이 남아 있다는 이유만으로 다음 달 휴면으로 찍혔다
  //    (2026-10 박지원·이민국 — 본인은 아무것도 고르지 않았는데 휴면으로 표시됨).
  const nm = nowMonthStr();
  if (nm === monthStr) return false;
  const _crN = capOn(nm) ? capResult(nm) : null;
  if (_crN) return !_crN.active.includes(p.id);
  if (activeMonthsOf(p).includes(nm)) return false;
  return dm.includes(nm);
}


/* ---------- 활동 정원제 (2026-09분부터) ----------
   ⚠️ 자리 확인(confirm)은 **cap_confirm 테이블(PK: month+member_id)** 에 멤버별 행으로 저장한다.
      예전엔 club_settings.current.capacity.confirm 한 덩어리에 넣었는데, saveSettings가 최상위 키를
      '얕은 병합'으로 통째 교체하기 때문에 15일 알림 직후 여러 명이 동시에 누르면 남의 신청이 조용히
      사라졌다(그리고 26일 롤오버에서 미확인=자동 휴면으로 처리됐다). 멤버별 행이면 서로 덮을 수 없다.
   확정 결과(result)는 발송기(send-push.mjs) 단독 기록이라 current.capacity에 그대로 둔다.
   자리 배정은 저장하지 않고 신청 시각 순으로 매번 계산해 도출한다. */
const CAP_LIMIT = { '남': 24, '여': 12 };
const CAP_START = '2026-09';                 // 이 달(다음 달 기준)부터 정원제 적용
const GENDER_FIX = { '심지수': '여' };        // 명단에 성별 누락 시 보정(팀빌더 값이 생기면 그쪽 우선)
const CAPC_STORE = 'socoffee_capconfirm';     // 로컬(file://) 폴백 저장소
let CAPACITY = {};                            // { 'YYYY-MM': { result:{active:[],finalized} } } — 확정 결과
let CAP_CONFIRM = {};                         // { 'YYYY-MM': { id: {s,at} } } — 자리 확인(cap_confirm 테이블)
function capGender(p){ return p.gender || GENDER_FIX[p.name] || '남'; }
function capOn(m){ return typeof m === 'string' && m >= CAP_START; }
function capMonthData(m){ return CAPACITY[m] || {}; }
function capConfirmOf(m, id){ return (CAP_CONFIRM[m] || {})[String(id)] || null; }
function capResult(m){ const r = capMonthData(m).result; return (r && Array.isArray(r.active)) ? r : null; }
// 정원제 달 세션 응답 자격 게이트 — 그 달 자리 '등록자'만 참석 체크할 수 있다.
// 확정 전: 유지는 자리 확인 '활동' + 총무 입금확인까지 완료해야 응답 가능(정책 v3과 동일 기준, 2026-08-15 총괄).
// 복귀 신청자는 순번 대기라 아직 아니다.
// 확정(26일 롤오버) 후: result.active가 정본 → isDormantFor가 이미 거르므로 여기선 null.
// ⚠️ 호출 전에 loadCapConfirm(m)이 되어 있어야 정확하다(안 됐으면 '확인 안 함'으로 보수 판정).
// 반환: null=응답 가능 | 'unconfirmed'(자리 확인 안 함) | 'unpaid'(입금확인 전) | 'queue'(복귀 순번 대기) | 'optout'(휴면 선택)
function capSeatBlock(p, m){
  if (!p || !capOn(m) || capResult(m)) return null;
  const c = capConfirmOf(m, p.id);
  if (c && c.s === 'dormant') return 'optout';
  const retTrack = isDormantFor(p, nowMonthStr());   // 지금 휴면이면 복귀 트랙(자리 미점유)
  if (c && c.s === 'active') return retTrack ? 'queue' : (isDuesConfirmed(m, p.id) ? null : 'unpaid');
  return retTrack ? 'queue' : 'unconfirmed';
}
// 세션 목록이 걸치는 '확정 전 정원제 달'의 자리 확인을 한 번에 읽는다(응답 자격 게이트용)
async function loadCapConfirmForSessions(sessions){
  const ms = [...new Set((sessions||[]).map(s => ((s.date||'')).slice(0,7)))].filter(m => capOn(m) && !capResult(m));
  try { await Promise.all(ms.map(m => loadCapConfirm(m))); } catch(e){}
}
// 자격 게이트 안내문 — sessAttEligible의 reason('cap-…')을 사람 말로
function capBlockMsg(reason, month){
  const mo = month ? parseInt(month.split('-')[1], 10) : '';
  return reason==='cap-unconfirmed' ? `${mo}월 활동 여부 미선택. 홈에서 <b>'활동'</b> 선택 + <b>회비 납부</b> 후 참석 체크 가능. (25일까지)`
       : reason==='cap-unpaid' ? `활동 신청 완료. <b>회비 입금 확인</b>되면 참석 체크 자동으로 열림. (납부 25일까지)`
       : reason==='cap-queue' ? `복귀 순번 대기 중. 26일 자리 배정 후 참석 체크 가능.`
       : reason==='cap-optout' ? `${mo}월 휴면 선택함. 변경은 25일까지 홈에서.`
       : null;
}
// 자리 확인 읽기 — cap_confirm 테이블. 예전 current.capacity[m].confirm은 읽기 폴백(별도 마이그레이션 불필요)
async function loadCapConfirm(m){
  if (!capOn(m)) return {};
  const map = Object.assign({}, capMonthData(m).confirm || {});   // 레거시 blob(있으면)을 먼저 깔고
  let rows = [];
  if (USE_DB) {
    try { const { data } = await sb.from('cap_confirm').select('member_id,state,at').eq('month', m); rows = data || []; }
    catch(e) { rows = []; }
  } else {
    try { rows = (JSON.parse(localStorage.getItem(CAPC_STORE)) || {})[m] || []; } catch(e) { rows = []; }
  }
  rows.forEach(r => { map[String(r.member_id)] = { s: r.state, at: Date.parse(r.at) || 0 }; });   // 테이블 값이 우선
  CAP_CONFIRM[m] = map;
  return map;
}
// 자리 확인 기록 — 본인 행만 upsert라 다른 멤버 신청과 충돌하지 않는다.
// 같은 상태를 다시 눌러도 at(선착순 시각)은 DB 트리거가 유지한다. 시각은 서버 now() 기준(기기 시계 무관).
// 총괄: 확정된 달의 활동/휴면을 직접 바꾼다 — 세 군데 동시 갱신(2026-09-27 총괄: "25일 지나니까 나도 수정이 불가하더라").
//  ① current.capacity[m].result.active (정본)  ② cap_confirm 행  ③ 팀빌더 dormantMonths/activeMonths(다음 달 롤오버·기록용)
async function capAdminSet(m, id, active){
  if (!isAdmin()) return;
  const p = PLAYERS.find(x => x.id === id); if (!p) return;
  if (active) {   // 정원 초과는 막지 않고 경고만 — 총괄 판단(예: 한 명 빠지는 걸 알고 미리 넣는 경우)
    const r = capResult(m); if (r) {
      const g = capGender(p), n = PLAYERS.filter(x => r.active.includes(x.id) && capGender(x)===g).length;
      if (n >= CAP_LIMIT[g] && !confirm(`${g}자 정원(${CAP_LIMIT[g]})이 이미 찼어요. 그래도 ${p.name}을(를) 활동으로 넣을까요?`)) return;
    }
  } else if (!confirm(`${p.name}을(를) ${parseInt(m.split('-')[1],10)}월 휴면으로 바꿀까요?`)) return;
  if (!(await capApplyActive(m, id, active))) return;
  // 회비 후속 조치를 같이 알려준다 — 활동인데 미납이면 받기, 휴면인데 납부했으면 환불
  let _next = '';
  try { const d = (await fetchDues(m)).find(r => r.member_id === id); const paid = !!(d && d.paid);
    if (active && !paid) _next = ' · 회비 받아야 해요';
    else if (!active && paid) _next = ' · 회비 환불 필요(회비 탭)'; } catch(e){}
  toast(`${p.name} · ${parseInt(m.split('-')[1],10)}월 ${active?'활동':'휴면'}${_next}`);
  await rerender(renderOps);
}
// 확정 명단(result.active) + 자리 확인 기록 + 팀빌더 activeMonths/dormantMonths 를 한 번에 — 확인창 없음.
// 정원 탭(capAdminSet)과 신규 등록(onboardAdd)이 같이 쓴다. 확정 뒤 들어온 신규가 '휴면'으로 보이던 문제(2026-10-03 김우정)
function capFilter(q){ q = (q||'').trim(); document.querySelectorAll('.cap-row').forEach(r => { r.style.display = (!q || (r.dataset.nm||'').includes(q)) ? '' : 'none'; }); }
async function capApplyActive(m, id, active){
  // ① 확정 명단 — 저장 직전 재조회 후 그 달 result만 갱신
  let cur = {};
  try { if (USE_DB){ const {data:row}=await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); cur=(row&&row.data)||{}; } else cur=await fetchSettings(); } catch(e){}
  const cap = Object.assign({}, cur.capacity || {});
  const md = Object.assign({}, cap[m] || {});
  const res = Object.assign({}, md.result || { active: [] });
  res.active = (res.active || []).filter(i => i !== id); if (active) res.active.push(id);
  res.adjustedAt = new Date().toISOString(); res.adjustedBy = meName();
  res.adminSet = Object.assign({}, res.adminSet || {}, { [String(id)]: active ? 'a' : 'd' });   // 휴면 사유 구분용 — 총괄이 바꾼 사람
  md.result = res; cap[m] = md; CAPACITY = cap;
  if (!(await saveSettings({ capacity: cap }))) return false;
  // ② 자리 확인 기록
  await capRecordConfirm(m, id, active ? 'active' : 'dormant');
  // ③ 팀빌더 — 영구 휴면이던 사람을 활동으로 올리면 status 도 active 로(복귀)
  try {
    const tb = await fetchTeamBuilder();
    const tp = tb && (tb.players||[]).find(x => x.id === id);
    if (tp) {
      let dm = (tp.dormantMonths||[]).filter(x => x !== m), am = (tp.activeMonths||[]).filter(x => x !== m);
      if (active) { am.push(m); if ((tp.status||'active')==='dormant') tp.status = 'active'; } else dm.push(m);
      tp.dormantMonths = dm; tp.activeMonths = am;
      if (await saveTeamBuilder(tb)) { await mergeTbMembers(); await loadTbDormant(); }
    }
  } catch(e){}
  return true;
}
async function capRecordConfirm(m, id, state){
  if (!capOn(m)) return true;
  if (USE_DB) {
    const { error } = await sb.from('cap_confirm').upsert({ month: m, member_id: id, state }, { onConflict: 'month,member_id' });
    if (error) { toast('자리 신청 저장 오류: ' + error.message); return false; }
  } else {
    let all = {}; try { all = JSON.parse(localStorage.getItem(CAPC_STORE)) || {}; } catch(e){}
    const list = all[m] || [];
    const prev = list.find(r => r.member_id === id);
    all[m] = list.filter(r => r.member_id !== id)
      .concat([{ member_id: id, state, at: (prev && prev.state === state && prev.at) ? prev.at : new Date().toISOString() }]);
    try { localStorage.setItem(CAPC_STORE, JSON.stringify(all)); } catch(e){}
  }
  await loadCapConfirm(m);   // 방금 쓴 값 + 그 사이 들어온 남의 신청까지 다시 읽어 순번을 맞춘다
  return true;
}
// 잠정 판정(계산형): '확정'을 저장하지 않고 신청 시각 순위로 항상 도출 — 마지막 자리 동시 신청 경합에도 안전
function capCompute(m, duesRows){
  const paid = new Set((duesRows||[]).filter(d=>d.paid).map(d=>d.member_id));
  const conf = CAP_CONFIRM[m] || {};
  const curM = nowMonthStr();
  const states = {}, counts = { '남':{used:0,cap:CAP_LIMIT['남']}, '여':{used:0,cap:CAP_LIMIT['여']} };
  const pool = { '남':[], '여':[] };
  PLAYERS.forEach(p => {
    const st = p.status || 'active';
    if (st === 'former' || st === 'friends') return;
    const c = conf[String(p.id)];
    if (!c || c.s !== 'active') { states[p.id] = (c && c.s === 'dormant') ? 'dormant' : 'unconfirmed'; return; }
    pool[capGender(p)].push({ id:p.id, at:c.at||0, keep: !isDormantFor(p, curM) });
  });
  // 정책(2026-08 확정): 유지는 확인+입금확인 완료 시 정원 점유, 복귀 신청은 자리를 점유하지 않고 순번만 받는다.
  // 자리 배정은 26일 롤오버가 '남은 자리를 복귀 순번대로' 채울 때 확정된다(발송기 capRank와 동일 순서·동일 입금확인 기준).
  const waitRank = {}, retRank = {}, retQueue = { '남':[], '여':[] };
  ['남','여'].forEach(g => {
    let rn = 0;
    pool[g].sort((a,b) => a.at-b.at);
    pool[g].forEach(x => {
      // 정책 v3(2026-08-15): '활동' 클릭만으론 정원 미포함 — 총무 입금확인까지 완료해야 자리를 센다.
      if (x.keep) { states[x.id] = 'kept'; if (isDuesConfirmed(m, x.id)) counts[g].used++; }
      else { rn += 1; states[x.id] = 'queue'; retRank[x.id] = rn; waitRank[x.id] = rn;
             retQueue[g].push({ id:x.id, at:x.at, rank:rn, state:'queue' }); }
    });
  });
  // applied = 성별별 '활동'을 누른 총 인원(자리 확보 + 대기 전부). 아직 안 누른 사람이
  // 지금 누르면 이 뒤에 붙으므로, 예상 순번 계산의 기준이 된다.
  const applied = { '남': pool['남'].length, '여': pool['여'].length };
  return { states, counts, waitRank, retRank, retQueue, applied, paid };
}
// 아직 신청하지 않은 사람이 '지금' 신청하면 자기 성별 안에서 몇 번째가 되는지 — 남/여 정원이 다르므로 성별 기준
function capPreview(info, p){
  const g = capGender(p), cap = CAP_LIMIT[g];
  const used = (info.counts && info.counts[g] ? info.counts[g].used : 0);   // 유지 확인 인원
  const retApplied = ((info.retQueue || {})[g] || []).length;
  return { g, cap, used, left: Math.max(0, cap - used),
           rank: retApplied + 1 };   // 지금 신청하면 받을 복귀 순번
}
/* ---------- 15~25일 '다음 달 활동 여부' 팝업 ----------
   무응답이 자동 휴면이라 응답률이 곧 정원 정확도다. 홈 상태박스 토글만으로는 놓치는 사람이 생기므로
   신청 창(15~25일) 동안 아직 안 누른 사람에게만 띄운다. '오늘은 넘기기'는 그날 하루만 숨긴다. */
const CAPASK_SKIP = 'socoffee_capask_skip';
let capAskM = null;
let capAskDry = false;   // 운영진 미리보기 — 응답을 저장하지 않는다
async function maybeAskCapConfirm(){
  try {
    const me = getMe(); if (me == null) return;
    if (!dormFeatureOn()) return;
    const d = new Date().getDate(); if (d < 15 || d > 25) return;      // 신청 창에만
    const m = statusMonth(); if (!capOn(m)) return;                     // 정원제 달만
    if (capResult(m)) return;                                           // 이미 확정된 달이면 묻지 않음
    const p = PLAYERS.find(x => x.id === me); if (!p) return;
    const st = p.status || 'active'; if (st === 'former' || st === 'friends') return;
    await loadCapConfirm(m);
    if (capConfirmOf(m, me)) return;                                    // 이미 응답함
    const today = new Date().toISOString().slice(0,10);
    if (localStorage.getItem(CAPASK_SKIP) === today) return;             // 오늘은 넘겼음
    let info = null; try { info = capCompute(m, await fetchDues(m)); } catch(e){}
    if (!info) return;
    if (info.paid.has(me)) {   // 이미 납부로 표시돼 있으면 묻지 않고 활동으로 자동 선택(운영진이 대신 표시한 경우 포함)
      const auto = await capAutoActiveOnPaid(me, m);
      if (auto) { toast(`회비가 납부로 표시돼 있어요${capAutoMsg(m, auto)}`); await rerender(renderHome); return; }
    }
    capAskM = m; capAskDry = false;
    renderCapAsk(m, isDormantFor(p, nowMonthStr()), capPreview(info, p));
  } catch(e){}
}
function renderCapAsk(m, dorm, pv){
  let h = document.getElementById('mmHost');
  if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  const moNum = parseInt(m.split('-')[1], 10);
  const gl = pv.g === '여' ? '여성' : '남성';
  const line = t => `<div style="font-size:13px;color:var(--coffee-2);line-height:1.65;margin-top:8px">${t}</div>`;
  const body = dorm
    ? line(`복귀는 <b style="color:#ece6d2">순번제</b>예요 — 지금 신청하면 ${gl} <b style="color:var(--accent)">${pv.rank}번</b>입니다.`)
      + line(`26일에 유지 확인이 끝난 뒤 <b style="color:#ece6d2">남은 자리를 순번대로 배정</b>해요. 신청이 자리를 미리 차지하지는 않습니다.`)
      + line(`회비는 자리가 확정된 뒤(26일) <b style="color:#ece6d2">말일까지</b> 내면 됩니다.`)
    : line(`지금 활동 회원이에요. ${moNum}월 자리를 지키려면 <b style="color:#ece6d2">'활동'을 누르고 25일까지 회비를 납부</b>해 주세요.`)
      + line(`회비를 '납부'로만 표시해도 활동으로 선택돼요. 25일까지 납부하지 않으면 ${moNum}월은 자동 휴면이 됩니다.`);
  const dryTag = capAskDry ? ` <span class="dues-badge" style="margin-left:6px">미리보기</span>` : '';
  const foot = capAskDry
    ? `<div style="display:flex;gap:8px;margin-top:10px">
         <button class="pf-edit-link" style="flex:1;text-align:center" onclick="capAskPreview(${dorm ? 'false' : 'true'})">${dorm ? '활동 회원 문구 보기' : '휴면 회원 문구 보기'}</button>
         <button class="pf-edit-link" style="flex:1;text-align:center" onclick="capAskSkip()">닫기</button>
       </div>
       <p class="hint" style="margin:8px 0 0;text-align:center">미리보기라 어느 버튼을 눌러도 저장되지 않아요.</p>`
    : `<button class="pf-edit-link" style="width:100%;margin-top:10px;text-align:center" onclick="capAskSkip()">오늘은 넘기기</button>`;
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)capAskSkip()"><div class="mm-box">
      <div class="mm-head"><div><div class="mm-name">${moNum}월에 ${dorm ? '복귀하시나요?' : '도 뛰시나요?'}${dryTag}</div></div><button class="mm-x" onclick="capAskSkip()">×</button></div>
      ${body}
      <div style="display:flex;gap:8px;margin-top:16px">
        <button class="btn accent sm" style="flex:1" onclick="capAskAnswer(false)">${dorm ? `${moNum}월에 복귀` : `${moNum}월에도 활동`}</button>
        <button class="btn ghost sm" style="flex:1" onclick="capAskAnswer(true)">${dorm ? '계속 휴면' : `${moNum}월은 휴면`}</button>
      </div>
      ${foot}
    </div></div>`;
}
function capAskClose(){ const h = document.getElementById('mmHost'); if (h) h.innerHTML = ''; }
function capAskSkip(){
  if (capAskDry) { capAskDry = false; capAskClose(); return; }   // 미리보기는 '오늘 넘김'으로 기록하지 않는다
  try { localStorage.setItem(CAPASK_SKIP, new Date().toISOString().slice(0,10)); } catch(e){}
  capAskClose();
}
async function capAskAnswer(dormant){
  if (capAskDry) { capAskDry = false; capAskClose(); toast('미리보기예요 — 저장되지 않았습니다'); return; }
  const m = capAskM; capAskClose();
  if (!m) return;
  await capSetNext(getMe(), m, dormant);
}
// 운영진 전용 미리보기 — 날짜 조건을 풀지 않고 총괄만 열어본다.
// (날짜 가드를 임시로 풀어 배포하면 다른 멤버에게도 떠서, 신청 창이 열리기 전에 선착순이 시작돼버린다)
async function capAskPreview(dorm){
  if (!isAdmin()) return;
  const m = capOn(statusMonth()) ? statusMonth() : CAP_START;   // 정원제 달이 아니면 시작 달로 미리보기
  let info = null;
  try { await loadCapConfirm(m); info = capCompute(m, await fetchDues(m)); } catch(e){}
  if (!info) { toast('정원 데이터를 불러오지 못했어요'); return; }
  const me = PLAYERS.find(x => x.id === getMe()) || { gender: '남' };
  capAskM = m; capAskDry = true;
  renderCapAsk(m, !!dorm, capPreview(info, me));
}

/* ---------- 휴면 사유 구분 — 총괄 화면(운영 > 정원, 회비 > 휴면) (2026-12-26 총괄) ----------
   '휴면을 직접 누른 사람'과 '아무것도 안 골라서 휴면이 된 사람'을 나눠 본다.
     lapsed  = 선택 기록 없음 + 지난달엔 활동  → 무응답으로 휴면이 된(될) 사람
     idle    = 선택 기록 없음 + 지난달에도 휴면 → 계속 휴면
     chose   = 본인이 '휴면'을 누름 (cap_confirm state=dormant)
     pending = '활동'을 눌렀지만 확정 명단에 없음 (미납·입금 미확인·복귀 대기)
     admin   = 총괄이 정원 탭에서 휴면으로 바꿈 (result.adminSet, 또는 확정 시각 뒤에 생긴 휴면 기록)
   근거: 발송기는 무응답자에게 cap_confirm 행을 만들지 않는다(2026-12·2027-01 실데이터 확인) → 행 없음 = 미선택.
         26일 롤오버 뒤엔 회원용 토글이 사라지므로, 그 시각 뒤의 휴면 기록은 총괄 변경으로 본다(capClosedAt).
   ⚠️ 발송기의 최종 확정(매월 5~14일)은 result 를 { active, finalized, at } 로 통째로 새로 쓴다 →
      adminSet·adjustedAt 이 사라지고 at 도 확정 시각으로 바뀐다. 그래서 최종 확정 뒤엔 '전달 26일 0시'를 기준으로 삼는다. */
const CAP_WHY = [
  ['lapsed',  '미선택 (지난달 활동)',     'var(--gold)'],
  ['pending', '활동 신청 · 명단 미포함',  'var(--coffee-2)'],
  ['chose',   '휴면 직접 선택',           '#ece6d2'],
  ['admin',   '총괄이 휴면으로 변경',     '#ece6d2'],
  ['idle',    '미선택 (계속 휴면)',       'var(--muted)'],
];
function capPrevMonth(m){ const a = m.split('-').map(Number); const d = new Date(a[0], a[1] - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function capClosedAt(m){   // 회원이 직접 고를 수 있던 마지막 시각(= 26일 롤오버). 확정 전이면 아직 안 닫힘.
  const r = capResult(m);
  if (!r) return Infinity;
  if (!r.finalized && r.at) return Date.parse(r.at) || Infinity;
  const a = m.split('-').map(Number); return new Date(a[0], a[1] - 2, 26).getTime();
}
function capDormWhy(m, p){
  if (!capOn(m)) return null;
  const r = capResult(m), c = capConfirmOf(m, p.id);
  if (r && r.adminSet && r.adminSet[String(p.id)] === 'd') return 'admin';
  if (c && c.s === 'dormant') return (c.at > capClosedAt(m)) ? 'admin' : 'chose';
  if (c && c.s === 'active') return 'pending';
  return isDormantFor(p, capPrevMonth(m)) ? 'idle' : 'lapsed';
}
// 휴면 명단을 사유별 묶음으로 — head(label, n, color, first) 와 row(p) 는 화면마다 다르다
function capWhyGroups(m, list, head, row, firstUsed){
  let out = '', first = !firstUsed;
  CAP_WHY.forEach(w => {
    const g = list.filter(p => capDormWhy(m, p) === w[0]);
    if (!g.length) return;
    out += head(w[1], g.length, w[2], first) + g.map(row).join(''); first = false;
  });
  return out;
}

/* ---------- 납부만 표시한 회원 → '활동' 자동 선택 (2026-12-26 총괄) ----------
   신청 창(15일~확정 전)에 다음 달 회비를 '납부'로 표시했는데 활동/휴면을 고르지 않은 회원은
   무응답으로 남아 26일 확정 때 자동 휴면이 됐다. 납부 표시 = 뛸 의사로 보고 '활동'을 대신 기록한다.
   - 이미 활동·휴면을 고른 사람은 건드리지 않는다(휴면을 직접 고른 선택이 우선).
   - 기록 내용은 '활동' 버튼을 누른 것과 같다: 유지 회원은 자리 확인 + 팀빌더 활동, 휴면 회원은 복귀 순번만.
   - 납부를 다시 미납으로 돌려도 활동 선택은 그대로 둔다(홈 토글에 보이므로 본인이 휴면으로 바꿀 수 있다).
   반환: false(해당 없음) | { rank }  — rank 는 복귀 신청일 때의 순번(유지 회원이면 null). */
async function capAutoActiveOnPaid(memberId, month){
  try {
    if (!dormFeatureOn() || new Date().getDate() < 15) return false;
    if (month !== statusMonth() || !capOn(month) || capResult(month)) return false;   // 신청 창의 다음 달만(확정 뒤엔 result가 정본)
    const p = PLAYERS.find(x => x.id === memberId); if (!p) return false;
    const st = p.status || 'active'; if (st === 'former' || st === 'friends') return false;
    await loadCapConfirm(month);
    if (capConfirmOf(month, memberId)) return false;                                  // 이미 고른 사람
    if (!(await capRecordConfirm(month, memberId, 'active'))) return false;
    if (isDormantFor(p, nowMonthStr())) {                                             // 복귀 = 순번만(팀빌더 미접촉) — capSetNext와 동일
      let rn = null;
      try { const info = capCompute(month, await fetchDues(month)); rn = (info.retRank && info.retRank[memberId]) || null; } catch(e){}
      return { rank: rn, ret: true };
    }
    await setMyDormancy(memberId, month, false, true);
    return { rank: null, ret: false };
  } catch(e){ return false; }
}
function capAutoMsg(month, r){
  const mo = parseInt(month.split('-')[1], 10);
  return r.ret ? ` — ${mo}월 복귀 신청도 접수했어요${r.rank ? ` (순번 ${r.rank}번)` : ''}` : ` — ${mo}월 활동으로 선택했어요`;
}

// 홈 토글 진입점: 정원제 달이면 신청 기록 후 팀빌더 반영(정원 초과 복귀는 대기만 등록)
async function capSetNext(memberId, month, dormant){
  if (!capOn(month)) { await setMyDormancy(memberId, month, dormant); return; }
  if (!(await capRecordConfirm(month, memberId, dormant ? 'dormant' : 'active'))) { toast('저장 중 오류가 났어요'); return; }
  const meP = PLAYERS.find(x=>x.id===memberId);
  if (!dormant && meP && isDormantFor(meP, nowMonthStr())) {
    // 복귀 신청 = 순번만 부여, 자리는 26일 확정 때 순번대로 배정(팀빌더 활동 예외는 기록하지 않음)
    let info; try { await loadCapConfirm(month); info = capCompute(month, await fetchDues(month)); } catch(e){ info = null; }
    const rn = info && info.retRank ? info.retRank[memberId] : null;
    toast(rn ? ('복귀 순번 ' + rn + '번으로 신청했어요 — 26일에 남은 자리를 순번대로 배정해요') : '복귀 신청을 접수했어요');
    await rerender(renderHome); return;
  }
  await setMyDormancy(memberId, month, dormant);
}


/* ---------- 팀 리그 모드 (3·5·9·11월) — 팀 배정·감독·매치는 current.league 소유(팀빌더 미접촉) ---------- */
let LEAGUE = {};   // { 'YYYY-MM': { white:[id], black:[id], captains:[id], applicants:[{id,at}], match:{result,at} } }
function leagueData(m){ return LEAGUE[m] || {}; }
function leagueTeamOf(m, id){
  const d = leagueData(m);
  if ((d.white||[]).includes(id)) return 'WHITE';
  if ((d.black||[]).includes(id)) return 'BLACK';
  return null;
}
function leagueAssigned(m){ const d = leagueData(m); return (d.white||[]).length + (d.black||[]).length > 0; }
async function saveLeaguePatch(m, patch){   // 병합 저장: 최신값 재조회 후 해당 월만 갱신
  let cur = {};
  try { if (USE_DB){ const {data:row}=await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); cur=(row&&row.data)||{}; } else cur=await fetchSettings(); } catch(e){}
  const lg = Object.assign({}, cur.league || {});
  lg[m] = Object.assign({}, lg[m] || {}, patch);
  LEAGUE = lg;
  return await saveSettings({ league: lg });
}
// 감독 지원/취소 (리그 달 한정) — 2명 초과 지원 시 운영진이 지명
async function leagueApply(){
  const m = statusMonth();
  if (!isLeague(m)) return;
  const me = getMe(); if (!me) return;
  let cur = {};
  try { if (USE_DB){ const {data:row}=await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); cur=(row&&row.data)||{}; } else cur=await fetchSettings(); } catch(e){}
  const lg = Object.assign({}, cur.league || {});
  const d = Object.assign({}, lg[m] || {});
  const apps = (d.applicants || []).slice();
  const mine = apps.some(a => a.id === me);
  d.applicants = mine ? apps.filter(a => a.id !== me) : [...apps, { id: me, at: Date.now() }];
  lg[m] = d; LEAGUE = lg;
  if (!(await saveSettings({ league: lg }))) { toast('저장 중 오류가 났어요'); return; }
  toast(mine ? '감독 지원을 취소했어요' : '감독에 지원했어요');
  await rerender(renderHome);
}
/* ---- 감독 추천제 (2026-08-16 총괄) — 지원자가 없을 때, 그 달 확정(입금확인) 회원이 감독을 추천 ----
   저장: league[월].recs = [{by, to, at}] — by(추천인)당 1건, 다시 누르면 교체·취소.
   운영진은 홈 카드 집계를 보고 지명 판단에 참고한다(자동 지명 없음). */
function _lgRecPool(m){
  const res = capResult(m);
  if (res) return ROSTER.filter(p => res.active.includes(p.id));
  const conf = CAP_CONFIRM[m] || {};
  return ROSTER.filter(p => {
    const st = p.status || 'active';
    if (st === 'former' || st === 'friends') return false;
    const c = conf[String(p.id)];
    return !!(c && c.s === 'active') && !isDormantFor(p, nowMonthStr()) && isDuesConfirmed(m, p.id);
  });
}
// 감독 추천 집계 — 홈(총괄)·운영진 리그 탭·할 일이 같이 쓴다 (2026-10-31 총괄)
//  · 추천 안 한 사람은 '본인에게 1표'로 친다 — 단 신규 회원(가입 3개월, isNewMember)은 제외
//  · pool = 그 달 추천 자격자(_lgRecPool: 확정 명단 또는 자리확인+입금확인)
function lgRecTally(m){
  const d = leagueData(m), pool = _lgRecPool(m), poolIds = new Set(pool.map(p => p.id));
  const recs = (d.recs || []).filter(r => poolIds.has(r.by));
  const voted = new Set(recs.map(r => r.by));
  const notVoted = pool.filter(p => !voted.has(p.id));
  const t = {};   // id -> { rec, self, by:[] }
  const add = id => (t[id] = t[id] || { rec:0, self:0, by:[] });
  recs.forEach(r => { const x = add(r.to); x.rec++; x.by.push(r.by); });
  // 본인 1표는 추천 마감 뒤에만 — 리그 달 1일 낮 12시부터 반영(그 전엔 아직 추천할 수 있으니 집계에 안 넣는다. 2026-10-31 총괄)
  const selfOn = new Date() >= new Date(m + '-01T12:00:00');
  if (selfOn) notVoted.forEach(p => { if (!isNewMember(p, m)) add(p.id).self = 1; });
  const ranked = Object.entries(t).map(([id, x]) => ({ id:Number(id), ...x, total:x.rec + x.self }))
    .sort((a,b) => b.total - a.total || b.rec - a.rec);
  return { pool, recs, voted, notVoted, ranked, selfOn, selfAt: `${parseInt(m.split('-')[1],10)}/1 12:00` };
}
async function lgCopyNotVoted(m){
  const T = lgRecTally(m);
  const txt = `${parseInt(m.split('-')[1],10)}월 감독 추천 아직 안 한 분: ` + T.notVoted.map(p=>p.name).sort((a,b)=>a.localeCompare(b,'ko')).join(', ');
  try { await navigator.clipboard.writeText(txt); toast('복사했어요 — 단톡에 붙여넣기'); } catch(e){ prompt('복사해서 쓰세요', txt); }
}
function lgRecClose(){ const h = document.getElementById('mmHost'); if (h) h.innerHTML = ''; }
async function showLeagueRec(){
  const m = statusMonth(); if (!isLeague(m)) return;
  const me = getMe(); if (!me) return;
  try { await loadCapConfirm(m); } catch(e){}
  const pool = _lgRecPool(m);
  const moN = parseInt(m.split('-')[1], 10);
  if (!pool.some(p => p.id === me)) { toast(`감독 추천은 ${moN}월 확정(입금확인) 회원만 가능`); return; }
  const d = leagueData(m);
  const myRec = (d.recs || []).find(r => r.by === me);
  const rows = pool.filter(p => p.id !== me).sort(byName).map(p =>
    `<div class="dues-row"><span class="nm">${esc(p.name)}</span><button class="btn ${myRec && myRec.to === p.id ? 'accent' : 'ghost'} sm" onclick="leagueRecommend(${p.id})">${myRec && myRec.to === p.id ? '추천함' : '추천'}</button></div>`
  ).join('') || `<p class="hint" style="margin:6px 0 0">추천 가능한 확정 회원이 아직 없어요.</p>`;
  let h = document.getElementById('mmHost');
  if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)lgRecClose()"><div class="mm-box">
      <div class="mm-head"><div><div class="mm-name">${moN}월 감독 추천</div></div><button class="mm-x" onclick="lgRecClose()">×</button></div>
      <div style="font-size:12px;color:var(--muted);margin-top:2px">1인 1추천 · 다시 누르면 변경</div>
      <div style="max-height:55vh;overflow-y:auto;margin-top:10px">${rows}</div>
      ${myRec ? `<button class="pf-edit-link" style="width:100%;margin-top:10px;text-align:center" onclick="leagueRecommend(null)">추천 취소</button>` : ''}
    </div></div>`;
}
async function leagueRecommend(id){
  const m = statusMonth(); if (!isLeague(m)) return;
  const me = getMe(); if (!me) return;
  if (!isDuesConfirmed(m, me)) { toast('감독 추천은 입금확인 완료 회원만 가능'); return; }
  let cur = {};
  try { if (USE_DB){ const {data:row}=await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); cur=(row&&row.data)||{}; } else cur=await fetchSettings(); } catch(e){}
  const lg = Object.assign({}, cur.league || {});
  const d = Object.assign({}, lg[m] || {});
  const recs = (d.recs || []).filter(r => r.by !== me);
  if (id != null) recs.push({ by: me, to: id, at: Date.now() });
  d.recs = recs; lg[m] = d; LEAGUE = lg;
  if (!(await saveSettings({ league: lg }))) { toast('저장 중 오류가 났어요'); return; }
  const nm = id != null ? ((ROSTER.find(x=>x.id===id)||{}).name || '') : '';
  toast(id != null ? `${nm} 감독 추천 완료` : '추천 취소함');
  lgRecClose();
  await rerender(renderHome);
}
/* ---- 감독 결선 투표 (2026-08-30 총괄) — 동률 후보 2명 중 확정(입금확인) 회원이 1인 1표 ----
   저장: league[월].runoff = { cands:[id,id], votes:[{by,to,at}], open:true } — 감독 2명 확정 시 카드 자동 종료 */
async function leagueRunoffVote(id){
  const m = statusMonth(); if (!isLeague(m)) return;
  const me = getMe(); if (!me) return;
  if (!isDuesConfirmed(m, me)) { toast('결선 투표는 입금확인 완료 회원만 가능'); return; }
  let cur = {};
  try { if (USE_DB){ const {data:row}=await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); cur=(row&&row.data)||{}; } else cur=await fetchSettings(); } catch(e){}
  const lg = Object.assign({}, cur.league || {});
  const d = Object.assign({}, lg[m] || {});
  const ro = Object.assign({}, d.runoff || {});
  if (!ro.open || !(ro.cands||[]).includes(id)) { toast('투표가 마감됐어요'); return; }
  if (ro.deadline && Date.now() >= ro.deadline) { toast('투표가 마감됐어요'); return; }
  const mine = (ro.votes || []).find(v => v.by === me);
  const votes = (ro.votes || []).filter(v => v.by !== me);
  if (!(mine && mine.to === id)) votes.push({ by: me, to: id, at: Date.now() });
  ro.votes = votes; d.runoff = ro; lg[m] = d; LEAGUE = lg;
  if (!(await saveSettings({ league: lg }))) { toast('저장 중 오류가 났어요'); return; }
  const nm = (ROSTER.find(x=>x.id===id)||{}).name || '';
  toast(mine && mine.to === id ? '투표 취소함' : `${nm} 투표 완료`);
  await rerender(renderHome);
}
// 팀 리그 안내 팝업 — 시즌 배너 ? 버튼 (2026-08-31 총괄)
function showLeagueInfo(){
  let h = document.getElementById('mmHost');
  if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)lgRecClose()"><div class="mm-box">
    <div class="mm-head"><div><div class="mm-name">팀 리그란?</div></div><button class="mm-x" onclick="lgRecClose()">×</button></div>
    <div style="font-size:13px;color:var(--cream);line-height:1.75;margin-top:8px">
      <b style="color:#ece6d2">3·5·9·11월</b>에 진행하는 시즌이에요. 감독(캡틴) 2명이 팀원을 뽑아 한 달간 <b>WHITE</b>·<b>BLACK</b> 두 팀으로 경기해요.
      <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line)">
        · <b style="color:#ece6d2">시간</b> — 매주 수요일 21–23시 (일반 달과 동일)<br>
        · <b style="color:#ece6d2">감독</b> — 지원자 우선, 없으면 회원 추천·투표로 선발<br>
        · <b style="color:#ece6d2">팀</b> — 감독이 드래프트로 번갈아 팀원 선발<br>
        · <b style="color:#ece6d2">결과</b> — 그 달 매치 결과를 홈 배너에 표시</div>
    </div>
  </div></div>`;
}
// 운영진: 팀 배정 순환 (미정 → WHITE → BLACK → 미정)
async function opsLgSetTeam(m, id){
  if (!isAdmin()) return;
  const cur = leagueTeamOf(m, id);
  const d = leagueData(m);
  let w = (d.white||[]).filter(x=>x!==id), b = (d.black||[]).filter(x=>x!==id);
  if (cur === null) w.push(id);
  else if (cur === 'WHITE') b.push(id);
  if (!(await saveLeaguePatch(m, { white:w, black:b, teamsAt: Date.now() }))) { toast('저장 중 오류가 났어요'); return; }
  await rerender(renderOps);
}
// 운영진: 감독 지명 토글 (최대 2명)
async function opsLgToggleCaptain(m, id){
  if (!isAdmin()) return;
  const d = leagueData(m);
  let caps = (d.captains||[]).slice();
  if (caps.includes(id)) caps = caps.filter(x=>x!==id);
  else { if (caps.length >= 2) { toast('감독은 2명까지예요'); return; } caps.push(id); }
  const _cp = { captains: caps };
  if (caps.length >= 2) _cp.captainsAt = Date.now();   // 확정 시점 — 종 알림 기준 (2026-08-31)
  if (!(await saveLeaguePatch(m, _cp))) { toast('저장 중 오류가 났어요'); return; }
  await rerender(renderOps);
}
// 운영진: 매치 결과 기록 (월 1매치 — 결과만)
async function opsLgResult(m, r){
  if (!isAdmin()) return;
  if (!(await saveLeaguePatch(m, { match: r ? { result: r, at: Date.now() } : null }))) { toast('저장 중 오류가 났어요'); return; }
  await lgTbMatchSync(m, null);   // 승패만 기록하거나 지우면 스코어가 없으니 팀빌더 승률용 매치는 뺀다
  toast(r ? '매치 결과를 기록했어요' : '매치 결과를 지웠어요');
  await rerender(renderOps);
}
// 매치데이 스코어 (2026-11-26 총괄) — WHITE n : n BLACK 을 넣으면
//  ① league[월].match = {white, black, result, date}  (홈 배너·리그 탭 표시)
//  ② 팀빌더 matches 에 그 달 리그 매치 1건(leagueMonth 로 식별)을 넣거나 갈아끼움 → 승률·승률 랭킹에 반영 (6/24 매치와 같은 형식)
async function lgTbMatchSync(m, score){
  try {
    const { data: row } = await sb.from('club_settings').select('data').eq('id','teambuilder').maybeSingle();
    const tb = row && row.data; if (!tb) return false;
    let ms = (tb.matches || []).filter(x => x.leagueMonth !== m);
    if (score) {
      const d = leagueData(m), nm = id => (ROSTER.find(p => p.id === id) || {}).name || '';
      const W = d.white || [], B = d.black || [];
      ms.push({ id: Date.now(), date: score.date, leagueMonth: m, black: B, white: W, blackNames: B.map(nm), whiteNames: W.map(nm), blackScore: score.black, whiteScore: score.white });
    }
    tb.matches = ms;
    return await saveTeamBuilder(tb);
  } catch(e){ return false; }
}
async function lgSaveScore(m, prefix){
  if (!isAdmin()) return;
  const v = id => { const el = document.getElementById(prefix + id); return el ? el.value.trim() : ''; };
  const ws = v('W'), bs = v('B');
  if (!/^\d{1,2}$/.test(ws) || !/^\d{1,2}$/.test(bs)) { toast('두 팀 점수를 숫자로 넣어주세요'); return; }
  const w = Number(ws), b = Number(bs);
  const d = leagueData(m);
  if (!((d.white||[]).length && (d.black||[]).length)) { toast('먼저 리그 팀 배정을 해주세요'); return; }
  const date = (document.getElementById(prefix + 'D') || {}).value || todayStr();
  const result = w > b ? 'WHITE' : (b > w ? 'BLACK' : 'draw');
  if (!(await saveLeaguePatch(m, { match: { result, white: w, black: b, date, at: Date.now() } }))) { toast('저장 중 오류가 났어요'); return; }
  const ok = await lgTbMatchSync(m, { white: w, black: b, date });
  toast(`WHITE ${w} : ${b} BLACK 저장${ok ? ' · 승률 반영' : ' (승률 반영 실패)'}`);
  const opsOpen = !document.getElementById('tab-ops').classList.contains('hidden');
  await rerender(opsOpen ? renderOps : renderHome);
}
function lgScoreText(mt){
  if (!mt) return '';
  if (mt.white != null && mt.black != null) return `WHITE ${mt.white} : ${mt.black} BLACK` + (mt.result === 'draw' ? ' · 무승부' : ` · ${mt.result} 승`);
  return mt.result === 'draw' ? '무승부' : `${mt.result} 승`;
}
// 스코어 입력 칸 (홈·리그 탭 공용)
function lgScoreForm(m, prefix, mt, date){
  const iv = 'width:56px;text-align:center;font-size:20px;font-weight:800;padding:8px 4px';
  return `<div style="display:flex;align-items:center;justify-content:center;gap:8px;margin:8px 0">
      <span style="font-size:12px;font-weight:800;color:#fff">WHITE</span>
      <input id="${prefix}W" type="number" inputmode="numeric" min="0" max="99" value="${mt && mt.white != null ? mt.white : ''}" style="${iv}">
      <b style="color:var(--muted)">:</b>
      <input id="${prefix}B" type="number" inputmode="numeric" min="0" max="99" value="${mt && mt.black != null ? mt.black : ''}" style="${iv}">
      <span style="font-size:12px;font-weight:800;color:var(--gold)">BLACK</span>
    </div>
    <input id="${prefix}D" type="hidden" value="${(mt && mt.date) || date || todayStr()}">
    <button class="btn accent sm" style="width:100%" onclick="lgSaveScore('${m}','${prefix}')">${mt && mt.white != null ? '스코어 수정' : '스코어 저장'}</button>`;
}

function activeMembers(monthStr) {
  const [yN, moN] = monthStr.split('-').map(Number);
  const monthEnd = new Date(yN, moN, 0);
  const relevant = ROSTER.filter(p => {
    const st = p.status || 'active';
    if (st === 'former') return false;
    if (st === 'friends') return p.friendsSince && monthStr < p.friendsSince;
    if (!p.joinDate) return false;
    return new Date(p.joinDate) <= monthEnd;
  });
  const TEAM_ORDER = { 'WHITE': 0, 'BLACK': 1, '기타': 2 };
  const _cr = capOn(monthStr) ? capResult(monthStr) : null;   // 정원제 확정 결과 최우선(회비 탭 isDormantFor와 기준 일치)
  return relevant.filter(p => _cr ? _cr.active.includes(p.id) : !dormantMonthsOf(p).includes(monthStr))
                 .map(p => {
                   const t = TEAM_SHEET[p.name] || { team: '기타' };
                   return { ...p, jersey: t.jersey, eng: t.eng || '', team: t.team, cap: !!t.cap };
                 })
                 .sort((a, b) => (TEAM_ORDER[a.team] - TEAM_ORDER[b.team]) ||
                                 ((a.jersey ?? 999) - (b.jersey ?? 999)) ||
                                 a.name.localeCompare(b.name, 'ko'));
}

// 투표 대상: 가입한 회원 중 해당 월 활동 회원. 탈퇴·싸커피 친구·해당 월 휴면 제외
function votingMembers(monthStr) {
  const [yN, moN] = monthStr.split('-').map(Number);
  const monthEnd = new Date(yN, moN, 0);
  const TEAM_ORDER = { 'WHITE': 0, 'BLACK': 1, '기타': 2 };
  return ROSTER.filter(p => {
      const st = p.status || 'active';
      if (st === 'former' || st === 'friends') return false;
      if (isDormantFor(p, monthStr)) return false;   // 휴면은 투표 불가(후보·투표자 모두 제외)
      return p.joinDate && new Date(p.joinDate) <= monthEnd;
    })
    .map(p => { const t = TEAM_SHEET[p.name] || { team: '기타' }; return { ...p, jersey: t.jersey, eng: t.eng || '', team: t.team, cap: !!t.cap }; })
    .sort((a, b) => (TEAM_ORDER[a.team] - TEAM_ORDER[b.team]) || ((a.jersey ?? 999) - (b.jersey ?? 999)) || a.name.localeCompare(b.name, 'ko'));
}

// 세션 참석 자격: 세션 속성 반영 — duesOnly(그 달 회비 납부자만) · allowDormant(휴면도 허용)
// reason: former | friends | notjoined | dormant | unpaid (month 포함) | none
async function sessAttEligible(sess, memberId){
  const meP = ROSTER.find(x => x.id === memberId);
  if (!meP) return { ok:false, reason:'none' };
  const st = meP.status || 'active';
  if (st === 'former') return { ok:false, reason:'former' };
  if (st === 'friends') return { ok:false, reason:'friends' };
  const sm = ((sess && sess.date) ? sess.date : '').slice(0,7);
  const [yN, moN] = sm.split('-').map(Number);
  const monthEnd = new Date(yN, moN, 0);
  if (!(meP.joinDate && new Date(meP.joinDate) <= monthEnd)) return { ok:false, reason:'notjoined' };
  if (!(sess && sess.allowDormant) && isDormantFor(meP, sm)) return { ok:false, reason:'dormant', month:sm };
  if (!(sess && sess.allowDormant)) {                       // 정원제 달: 그 달 등록자만(확정 전엔 유지 확정자)
    try { await loadCapConfirm(sm); } catch(e){}
    const _blk = capSeatBlock(meP, sm);
    if (_blk) return { ok:false, reason:'cap-'+_blk, month:sm };
  }
  if (sess && sess.duesOnly) {
    const dd = await fetchDues(sm);
    if (!dd.some(d => d.member_id === memberId && d.paid)) return { ok:false, reason:'unpaid', month:sm };
  }
  return { ok:true };
}

/* ---------- 투표 데이터 계층 (Supabase 또는 로컬) — 부문(category)별 ---------- */
const VOTE_CATS = [
  { key:'mvp',    label:'이달의 선수',     pick:'이달의 선수를 골라주세요',      sub:'가장 좋았던 한 명을 선택하세요. (본인 제외)' },
  { key:'growth', label:'가장 성장한 선수', pick:'가장 성장한 선수를 골라주세요',  sub:'이번 달 가장 성장한 한 명을 선택하세요. (본인 제외)' },
  { key:'thanks', label:'감사한 분',       pick:'감사한 분을 골라주세요',        sub:'이번 달 고마웠던 한 명을 선택하세요. (본인 제외)' },
];
let potmCat = 'mvp';        // 현재 보고 있는 부문

async function fetchVotes(month, cat) {
  if (USE_DB) {
    const { data, error } = await sb.from('potm_votes').select('voter_id, candidate_id').eq('month', month).eq('category', cat);
    if (error) { return []; }
    return data;
  }
  try {
    return (JSON.parse(localStorage.getItem(POTM_STORE)) || []).filter(v => v.month === month && (v.category||'mvp') === cat);
  } catch (e) { return []; }
}

async function castVote(month, cat, voterId, candidateId) {
  if (USE_DB) {
    const { error } = await sb.from('potm_votes').insert({ month, category: cat, voter_id: voterId, candidate_id: candidateId });
    if (error) {
      if (error.code === '23505') return 'dup'; // unique 위반 = 이미 투표
      toast('투표 오류: ' + error.message); return false;
    }
    return true;
  }
  const all = JSON.parse(localStorage.getItem(POTM_STORE) || '[]');
  if (all.some(v => v.month === month && (v.category||'mvp') === cat && v.voter_id === voterId)) return 'dup';
  all.push({ month, category: cat, voter_id: voterId, candidate_id: candidateId });
  localStorage.setItem(POTM_STORE, JSON.stringify(all));
  return true;
}

async function resetVotes(month, cat) {
  if (USE_DB) {
    const { error } = await sb.from('potm_votes').delete().eq('month', month).eq('category', cat);
    if (error) { toast('초기화 오류: ' + error.message); return false; }
    return true;
  }
  const all = (JSON.parse(localStorage.getItem(POTM_STORE) || '[]')).filter(v => !(v.month === month && (v.category||'mvp') === cat));
  localStorage.setItem(POTM_STORE, JSON.stringify(all));
  return true;
}

/* ---------- 투표 상태 & 렌더 ---------- */
let potmVoterId = null;     // 로그인한 본인 (getMe)
let potmPick = { mvp:null, growth:null, thanks:null };   // 부문별 선택 (한 번에 제출)

function refreshPotmIfOpen() {
  if (!document.getElementById('tab-potm').classList.contains('hidden')) rerender(renderPotm);
}

async function renderPotm() {
  const el = document.getElementById('potmContent');
  const month = potmMonth();
  const members = votingMembers(month);   // 투표 대상: 그 달 활동 회원(친구·탈퇴·휴면 제외)
  potmVoterId = getMe();   // 로그인한 본인

  // 1~24일(현재 달 투표 잠금 기간) → 전 달 확정 결과를 모두에게 노출 (투표 없음)
  if (!isVotingOpen()) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
    const pMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const pMembers = votingMembers(pMonth);
    if (!el.innerHTML.trim()) el.innerHTML = `<div class="empty">불러오는 중...</div>`;
    const [pMvp, pGrowth, pThanks] = await Promise.all([fetchVotes(pMonth, 'mvp'), fetchVotes(pMonth, 'growth'), fetchVotes(pMonth, 'thanks')]);
    const adminP = isAdmin();
    el.innerHTML = `
      <div class="potm-hero">
        
        <h2>지난 투표 결과</h2>
        <div class="month">${potmMonthLabel(pMonth)} · 참여 ${pMvp.length}명</div>
        <div class="turnout">${parseInt(month.slice(5))}월 투표는 <b>25일</b>부터 열려요</div>
      </div>
      <div class="card"><h2>이달의 선수 결과</h2>${resultsHtml(pMvp, pMembers, adminP)}</div>
      <div class="card"><h2>가장 성장한 선수 결과</h2>${resultsHtml(pGrowth, pMembers, adminP)}</div>
      ${pThanks.length ? `<div class="card"><h2>감사한 분 결과</h2>${resultsHtml(pThanks, pMembers, adminP)}</div>` : ''}`;
    return;
  }

  if (!el.innerHTML.trim()) el.innerHTML = `<div class="empty">불러오는 중...</div>`;
  const [votesMvp, votesGrowth, votesThanks] = await Promise.all([fetchVotes(month,'mvp'), fetchVotes(month,'growth'), fetchVotes(month,'thanks')]);
  const total = members.length;

  let body = `
    <div class="potm-hero">
      <h2>이달의 투표</h2>
      <div class="month">${potmMonthLabel(month)} · 투표 대상 ${total}명</div>
      <div class="turnout"><b>${votesMvp.length}</b>명 참여 · 매월 1일 새 투표</div>
    </div>`;

  if (total === 0) {
    el.innerHTML = body + `<div class="card"><div class="empty">이번 달 활동 회원 정보가 없어요.</div></div>`;
    return;
  }

  const voter = members.find(m => m.id === potmVoterId) || null;
  const admin = isAdmin();

  // 1) 로그인 안 됐거나 이번 달 활동 회원이 아님
  if (!voter) {
    body += potmVoterId
      ? `<div class="card"><h2>${esc(meName())} 님</h2><p class="sub">이번 달 활동 회원이 아니라 투표 대상이 아니에요.</p></div>`
      : `<div class="card"><div class="empty">로그인이 필요해요.</div></div>`;
    el.innerHTML = body;
    return;
  }

  // 투표자 바
  body += `
    <div class="voter-bar">
      <span class="who">투표자: <b>${esc(voter.name)}</b> 님</span>
    </div>`;

  const myMvp = votesMvp.find(v => v.voter_id === voter.id);
  const myGrowth = votesGrowth.find(v => v.voter_id === voter.id);
  const myThanks = votesThanks.find(v => v.voter_id === voter.id);

  // 2) 전 부문 투표함 → 결과 (감사한 분 도입 전 완료자는 두 부문 기준 유지)
  if (myMvp && myGrowth) {
    const pm = members.find(m => m.id === myMvp.candidate_id);
    const pg = members.find(m => m.id === myGrowth.candidate_id);
    const pt = myThanks ? members.find(m => m.id === myThanks.candidate_id) : null;
    body += `<div class="card"><h2>투표 완료</h2>
      <p class="sub">이달의 선수 <b>${pm?esc(pm.name):'-'}</b> · 가장 성장한 선수 <b>${pg?esc(pg.name):'-'}</b>${pt?` · 감사한 분 <b>${esc(pt.name)}</b>`:''}</p>
      <p class="sub" style="margin-top:8px;color:var(--muted)">결과는 <b>투표 종료 후(다음 달 1일)</b> 공개돼요.</p>${admin?`<p class="sub" style="margin-top:4px;color:var(--muted)">운영진은 <b>더보기 › 투표</b>에서 실시간 현황을 볼 수 있어요.</p>`:''}</div>`;
    el.innerHTML = body;
    return;
  }

  // 4) 두 부문 동시 선택 (본인 제외)
  const candidates = members.filter(m => m.id !== voter.id);
  body += `
    <div class="card">
      <h2>이달의 선수</h2>
      <p class="sub">가장 좋았던 한 명 (본인 제외)</p>
      ${candSelect(candidates, 'mvp')}
    </div>
    <div class="card">
      <h2>가장 성장한 선수</h2>
      <p class="sub">이번 달 가장 성장한 한 명 (본인 제외)</p>
      ${candSelect(candidates, 'growth')}
    </div>
    <div class="card">
      <h2>감사한 분</h2>
      <p class="sub">이번 달 고마웠던 한 명 (본인 제외)</p>
      ${candSelect(candidates, 'thanks')}
    </div>
    <div class="vote-cta">
      <button class="btn accent" id="potmVoteBtn" onclick="submitVote()" disabled>세 부문 투표하기</button>
    </div>
    <p class="potm-note">세 부문 모두 선택해야 제출돼요. 투표 후엔 변경할 수 없어요.</p>`;
  el.innerHTML = body;
  syncVoteBtn();
}

const TEAM_BADGE = { 'WHITE': 'WHITE', 'BLACK': 'BLACK', '기타': '기타' };
function voterOptions(members) {
  return [...members].sort(byName)
    .map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
}
function byJersey(a, b) {
  return (a.jersey ?? 9999) - (b.jersey ?? 9999) || a.name.localeCompare(b.name, 'ko');
}
function byName(a, b) { return (a.name||'').localeCompare(b.name||'', 'ko'); }   // 이름순(등번호 불필요한 리스트 기본)
// 명단에서 본인을 맨 위로 (2026-08-16 총괄) — 정렬이 끝난 배열에 마지막으로 적용
function meFirst(arr){ const me = getMe(); if (me == null) return arr; const i = arr.findIndex(x => x && x.id === me); if (i > 0) arr.unshift(arr.splice(i, 1)[0]); return arr; }
// 후보를 드롭다운(스크롤 선택)으로
function candSelect(candidates, cat) {
  const sorted = [...candidates].sort(byName);
  return `<select class="vote-sel" id="voteSel-${cat}" onchange="pickCandSel('${cat}', this.value)">
    <option value="">— 이름 선택 —</option>
    ${sorted.map(m => `<option value="${m.id}" ${potmPick[cat]===m.id?'selected':''}>${m.jersey!=null?m.jersey+' · ':''}${esc(m.name)}${(m.cap&&teamSplitOn)?' (C)':''}</option>`).join('')}
  </select>`;
}
function pickCandSel(cat, val) {
  potmPick[cat] = val ? Number(val) : null;
  syncVoteBtn();
}

function resultsHtml(votes, members, showVoters) {
  const tally = {};
  votes.forEach(v => { tally[v.candidate_id] = (tally[v.candidate_id] || 0) + 1; });
  // 이름/등번호는 전체 명단(ROSTER)에서 찾음 — 투표 당시 활동회원이 지금 휴면이어도 결과엔 표시돼야 함
  const infoOf = id => {
    const m = members.find(x => x.id === id) || ROSTER.find(x => x.id === id);
    if (!m) return { id, name: '#' + id, jersey: null };
    const j = (m.jersey != null) ? m.jersey : (TEAM_SHEET[m.name] ? TEAM_SHEET[m.name].jersey : null);
    return { id, name: m.name, jersey: (j != null ? j : null) };
  };
  const ranked = Object.keys(tally).map(id => { const info = infoOf(Number(id)); return { ...info, c: tally[id] }; })
    .filter(m => m.c > 0)
    .sort((a, b) => b.c - a.c || (a.name || '').localeCompare(b.name || '', 'ko'));
  // 운영진 전용: 누가 누구에게 투표했는지
  const nameOf = id => infoOf(id).name;
  const votersBlock = (showVoters && votes.length)
    ? `<div style="margin-top:14px;padding-top:10px;border-top:1px solid var(--line);font-size:12px;color:var(--muted);line-height:1.7">
         <b style="color:var(--coffee-2)">투표자 ${votes.length}명</b><br>${votes.map(v => esc(nameOf(v.voter_id))).join(', ')}</div>`
    : '';
  if (ranked.length === 0) return `<div class="res-locked"><div class="big"></div>아직 집계된 표가 없어요.</div>${votersBlock}`;
  const max = ranked[0].c;
  let _rk = 0, _prevC = null;
  const _rankOf = (m, i) => { if (m.c !== _prevC) { _rk = i + 1; _prevC = m.c; } return _rk; };
  return `<div style="margin-top:16px">` + ranked.map((m, i) => `
    <div class="res-row">
      <div class="res-rank ${m.c === max ? 'top' : ''}">${_rankOf(m, i)}</div>
      <div class="res-main">
        <div class="res-name"><span>${m.jersey != null ? `<span style="color:var(--muted)">${m.jersey}</span> ` : ''}${esc(m.name)}</span><span class="cnt">${m.c}표</span></div>
        <div class="res-bar"><div style="width:${Math.round(m.c / max * 100)}%"></div></div>
      </div>
    </div>`).join('') + `</div>` + votersBlock;
}

function adminPanel(cat, month, votes, members) {
  return `
    <div class="card" style="border:1.5px dashed var(--accent)">
      <h2>운영진 — ${cat.label} 실시간 결과</h2>
      <p class="sub">${potmMonthLabel(month)} · 총 ${votes.length}표</p>
      ${resultsHtml(votes, members, true)}
      <button class="btn ghost sm" style="color:var(--red);margin-top:14px" onclick="adminResetPotm()">이 부문 투표 초기화</button>
    </div>`;
}

function syncVoteBtn() {
  const btn = document.getElementById('potmVoteBtn');
  if (btn) btn.disabled = !(potmPick.mvp && potmPick.growth && potmPick.thanks);
}
async function submitVote() {
  if (!potmVoterId) return;
  // 투표 대상(그 달 활동 회원, 친구·휴면 제외)만 투표 가능 — UI 우회·명단 변동 대비 제출 시 재검증
  if (!votingMembers(potmMonth()).some(m => m.id === potmVoterId)) { toast('투표 대상이 아니에요'); return rerender(renderPotm); }
  if (!potmPick.mvp || !potmPick.growth || !potmPick.thanks) return toast('세 부문 모두 선택해 주세요');
  if (!isVotingOpen() && !isAdmin()) { toast(`투표는 ${fmtOpenTime(votingOpensAt())}부터 가능해요`); return rerender(renderPotm); }
  const pm = ROSTER.find(m => m.id === potmPick.mvp), pg = ROSTER.find(m => m.id === potmPick.growth), pt = ROSTER.find(m => m.id === potmPick.thanks);
  if (!confirm(`이달의 선수: ${pm?pm.name:''}\n가장 성장한 선수: ${pg?pg.name:''}\n감사한 분: ${pt?pt.name:''}\n\n제출할까요? 투표 후엔 변경할 수 없어요.`)) return;
  const btn = document.getElementById('potmVoteBtn');
  if (btn) { btn.disabled = true; btn.textContent = '투표 중...'; }
  const m = potmMonth();
  const r1 = await castVote(m, 'mvp', potmVoterId, potmPick.mvp);
  const r2 = await castVote(m, 'growth', potmVoterId, potmPick.growth);
  const r3 = await castVote(m, 'thanks', potmVoterId, potmPick.thanks);
  potmPick = { mvp:null, growth:null, thanks:null };
  if (r1 !== 'dup' && r2 !== 'dup' && r1 && r2 && r3) {
    try { const t = await pushTpl('vote_done', {'월':parseInt(m.split('-')[1])}); queuePush(potmVoterId, t.title, t.body, '/member/#potm'); } catch(e){}
  }
  await rerender(renderPotm);
  refreshNewBadges();
  toast((r1 === 'dup' || r2 === 'dup') ? '이미 이번 달 투표를 하셨어요' : '투표 완료!');
}
async function adminResetPotm() {
  if (!isAdmin()) return;
  const cat = VOTE_CATS.find(c=>c.key===potmCat) || VOTE_CATS[0];
  if (!confirm(`[${cat.label}] 이번 달 투표를 모두 초기화할까요? 되돌릴 수 없어요.`)) return;
  const ok = await resetVotes(potmMonth(), potmCat);
  if (!ok) return;
  await rerender(renderPotm);
  toast('이 부문 투표를 초기화했어요');
}

// 실시간 갱신 (DB 모드 + POTM 탭이 열려 있을 때)
if (USE_DB) {
  sb.channel('potm-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'potm_votes' }, () => {
      if (!document.getElementById('tab-potm').classList.contains('hidden')) rerender(renderPotm);
    })
    .subscribe();
}

/* ============================================================
   공지 · 참석 · 회비 · 운영진
   - 멤버: 보기 + 참여(참석/투표). 운영진: 작성/수정/마감
   - 데이터: Supabase (notices / attendance / dues / club_settings)
     데모 모드(키 없음)에선 localStorage로 동작
   ============================================================ */

/* 인별 월 회비(원) — 회비 장부 기준 기본값. 없으면 30000 */
const DUES_DEFAULT = {
  '박승한':10000,'홍순인':10000,'정희범':10000,'김이연':10000,'원재식':10000,'최승호':10000,'조은애':10000,
};
function dueAmount(name){ return DUES_DEFAULT[name] != null ? DUES_DEFAULT[name] : 30000; }
function won(n){ return (n||0).toLocaleString('ko-KR') + '원'; }

/* ---------- 공통: 다음 세션 날짜(다가오는 수요일) ---------- */
const ATTENDANCE_START = '2026-07-01';   // 출석 체크 시작일 (이전엔 첫 세션을 이 날로 고정)
function upcomingSessionDate() {
  const d = new Date(); d.setHours(0,0,0,0);
  let diff = (3 - d.getDay() + 7) % 7;               // 3 = 수요일
  if (diff === 0 && new Date().getHours() >= 23) diff = 7;
  d.setDate(d.getDate() + diff);
  const y=d.getFullYear(), m=String(d.getMonth()+1).padStart(2,'0'), dd=String(d.getDate()).padStart(2,'0');
  const ds = `${y}-${m}-${dd}`;
  return ds < ATTENDANCE_START ? ATTENDANCE_START : ds;   // 시작일 전이면 7/1 세션으로
}
function fmtClock(t){
  if(!t) return '';
  const [h,m] = t.split(':').map(Number);
  return `${String(h).padStart(2,'0')}:${String(m||0).padStart(2,'0')}`;   // 24시간제
}
// 시작 시간 + 2시간 → 종료 입력칸 자동 채움
function endPlus2(startId, endId){
  const v = document.getElementById(startId);
  const e = document.getElementById(endId);
  if(!v || !e || !v.value) return;
  const [h,m] = v.value.split(':').map(Number);
  const eh = (h + 2) % 24;
  e.value = `${String(eh).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
}
// 하루 종일 체크 시 시작·종료 시간 입력 비활성화(구체 시간 없음)
function toggleAllDayInputs(cb, startId, endId){
  const on = !!cb.checked;
  [startId, endId].forEach(id => { const el = document.getElementById(id); if (el) el.disabled = on; });
}
function fmtSessionDate(ds, time, endTime, allDay, endDate) {
  if (!ds) return '';
  const days=['일','월','화','수','목','금','토'];
  const d1 = new Date(ds + 'T12:00');
  const base = `${d1.getMonth()+1}월 ${d1.getDate()}일 (${days[d1.getDay()]})`;
  if (endDate && endDate > ds) {   // 여러 날(1박2일 등)
    const d2 = new Date(endDate + 'T12:00');
    const range = `${base} ~ ${d2.getMonth()+1}월 ${d2.getDate()}일 (${days[d2.getDay()]})`;
    return allDay ? range : `${range} ${fmtClock(time||'21:00')}`;
  }
  if (allDay) return `${base} 하루 종일`;
  const start = fmtClock(time||'21:00');
  const end = endTime ? ' - ' + fmtClock(endTime) : '';
  return `${base} ${start}${end}`;
}

/* ---------- 클럽 설정(이번 세션 등) — jsonb 단일 행 ---------- */
const SETTINGS_STORE = 'socoffee_settings_v1';
let _settingsCache = null;
async function fetchSettings() {
  if (_settingsCache) return _settingsCache;
  let data = {};
  if (USE_DB) {
    const { data: row } = await sb.from('club_settings').select('data').eq('id','current').maybeSingle();
    data = (row && row.data) || {};
  } else {
    try { data = JSON.parse(localStorage.getItem(SETTINGS_STORE)) || {}; } catch(e) { data = {}; }
  }
  _settingsCache = data; return data;
}
async function saveSettings(patch) {
  // ⚠️ 저장 직전 DB 최신값을 다시 읽어 병합(오래된 캐시로 전체를 덮어써 유니폼 확정·사이즈 등이 리셋되던 버그 방지)
  let cur = {};
  if (USE_DB) {
    try { const { data: row } = await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); cur = (row && row.data) || {}; }
    catch(e) { cur = _settingsCache || {}; }
  } else {
    try { cur = JSON.parse(localStorage.getItem(SETTINGS_STORE)) || {}; } catch(e) { cur = {}; }
  }
  const next = { ...cur, ...patch };
  _settingsCache = next;
  if (USE_DB) {
    const { error } = await sb.from('club_settings').upsert({ id:'current', data: next, updated_at: new Date().toISOString() });
    if (error) { toast('설정 저장 오류: ' + error.message); return false; }
  } else {
    localStorage.setItem(SETTINGS_STORE, JSON.stringify(next));
  }
  return true;
}
/* ---------- '미정' 응답 폐지 — 2027년 1월 세션부터 (2026-12-28 총괄) ----------
   날짜가 MAYBE_END 이후인 세션은 참석/불참만 받는다.
   - 버튼·집계 칸·명단에서 '미정'을 뺀다. 저장도 막는다(setAttendance).
   - 이미 '미정'으로 저장돼 있던 응답(1월 세션은 12/15에 자동 등록돼 미리 누른 사람이 있다)은
     읽을 때 걸러서 '미응답'으로 본다(fetchAttendance) → 본인에게 다시 응답하라고 뜬다. DB 행은 건드리지 않는다.
     발송기의 '마감 전날 미응답·미정' 알림은 DB를 직접 읽으므로 그 사람에게도 그대로 간다.
   - 12월까지의 세션은 예전처럼 '미정'이 보인다(기록 유지). */
const MAYBE_END = '2027-01-01';
function maybeOff(s){ const d = typeof s === 'string' ? s : ((s && s.date) || ''); return !!d && d >= MAYBE_END; }
async function sessDateOf(sid){
  sid = String(sid || '');
  if (sid.indexOf('auto-') === 0) return sid.slice(5);
  try { const x = (await getSessions()).find(v => String(v.id) === sid); return x ? (x.date || '') : ''; } catch(e){ return ''; }
}
/* ---------- 세션(여러 개) — club_settings.sessions 배열에 저장 ---------- */
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
async function getSessions() {
  const s = await fetchSettings();
  const list = Array.isArray(s.sessions) ? s.sessions.slice() : [];
  return list.sort((a,b)=> ((a.date||'')+(a.time||'')).localeCompare((b.date||'')+(b.time||'')));
}
// 다가오는(오늘 이후) 세션. 등록된 게 없으면 자동 세션 1개.
async function upcomingSessions() {
  const t = todayStr();
  let list = (await getSessions()).filter(s => (s.date||'') >= t);
  if (!list.length) {
    const d = upcomingSessionDate();
    list = [{ id:'auto-'+d, date:d, time:'21:00', place:'상암 풋살장', label:'', auto:true }];
  }
  return list;
}
// 세션이 끝났는지(종료시간 경과). 종료시간 없으면 시작+2시간, 그것도 없으면 그날 끝.
function sessionEnded(s){
  if(!s || !s.date) return false;
  const endD = (s.endDate && s.endDate > s.date) ? s.endDate : s.date;   // 여러 날 행사는 종료 날짜 기준
  let end = s.endTime;
  if(!s.allDay && !end && s.time){ const [h,m]=s.time.split(':').map(Number); end = String((h+2)%24).padStart(2,'0')+':'+String(m||0).padStart(2,'0'); }
  if(!end) end = '23:59';
  return new Date(endD+'T'+end) < new Date();
}
// 세션 장소 — 링크 있으면 클릭 시 이동
function sessPlaceHtml(s){
  const url = s && s.placeUrl;
  if (url && /^https?:\/\//i.test(url)) return `<a href="${esc(url)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline">${esc(s.place)} ↗</a>`;
  return esc(s.place);
}
async function nearestSession() { return (await upcomingSessions())[0]; }
async function currentSession() { return nearestSession(); }   // 하위호환
function sessChipLabel(s) {
  const [y,m,dd] = (s.date||'').split('-');
  const days=['일','월','화','수','목','금','토'];
  const wd = s.date ? days[new Date(s.date+'T00:00').getDay()] : '';
  const base = `${parseInt(m)}/${parseInt(dd)}(${wd})`;
  return s.label ? `${base} ${s.label}` : base;
}

/* ============================================================
   공지
   ============================================================ */
const NOTICE_STORE = 'socoffee_notices_v1';
async function fetchNotices() {
  if (USE_DB) {
    const { data, error } = await sb.from('notices').select('*').order('pinned',{ascending:false}).order('created_at',{ascending:false});
    if (error) { return []; }   // 테이블 생성 전이면 조용히 빈 목록
    return data;
  }
  let a=[]; try { a = JSON.parse(localStorage.getItem(NOTICE_STORE)) || []; } catch(e){}
  return a.sort((x,y)=> (y.pinned?1:0)-(x.pinned?1:0) || (y.created_at||'').localeCompare(x.created_at||''));
}
async function addNotice(n) {
  if (USE_DB) {
    const { error } = await sb.from('notices').insert({ title:n.title, body:n.body, pinned:!!n.pinned, publish_at:n.publish_at||null, hide_at:n.hide_at||null, link:n.link||null });
    if (error) { toast('등록 오류: ' + error.message); return false; }
    return true;
  }
  const a = await fetchNotices();
  a.unshift({ id:Date.now(), title:n.title, body:n.body, pinned:!!n.pinned, publish_at:n.publish_at||null, hide_at:n.hide_at||null, link:n.link||null, created_at:new Date().toISOString() });
  localStorage.setItem(NOTICE_STORE, JSON.stringify(a)); return true;
}
async function updateNotice(id, fields) {
  if (USE_DB) {
    const { error } = await sb.from('notices').update(fields).eq('id', id);
    if (error) { toast('수정 오류: ' + error.message); return false; }
    return true;
  }
  const a = await fetchNotices(); const n = a.find(x=>String(x.id)===String(id)); if(n) Object.assign(n, fields);
  localStorage.setItem(NOTICE_STORE, JSON.stringify(a)); return true;
}
async function deleteNotice(id) {
  if (USE_DB) { const { error } = await sb.from('notices').delete().eq('id', id); if (error){toast('삭제 오류: '+error.message);return false;} return true; }
  localStorage.setItem(NOTICE_STORE, JSON.stringify((await fetchNotices()).filter(n=>String(n.id)!==String(id)))); return true;
}
async function togglePinNotice(id, pinned) {
  if (USE_DB) { const { error } = await sb.from('notices').update({ pinned }).eq('id', id); if (error){toast('오류: '+error.message);return false;} return true; }
  const a = await fetchNotices(); const n = a.find(x=>String(x.id)===String(id)); if(n) n.pinned=pinned;
  localStorage.setItem(NOTICE_STORE, JSON.stringify(a)); return true;
}
// 공지 클릭 이동: 'tab:KEY'=내부 탭, 'http…'=외부 새 탭
function noticeGo(link){
  if(!link) return;
  if(/^tab:/.test(link)){ switchTab(link.slice(4)); window.scrollTo(0,0); return; }
  if(/^https?:\/\//i.test(link)) window.open(link,'_blank','noopener');
}
// 공지 폼: '외부 링크' 선택 시에만 URL 입력칸 노출
function opsLinkToggle(selId, wrapId){
  const sel=document.getElementById(selId), wrap=document.getElementById(wrapId);
  if(sel&&wrap) wrap.style.display = (sel.value==='url') ? '' : 'none';
}
function noticeDateLabel(iso) {
  const d = new Date(iso); if (isNaN(d)) return '';
  return `${d.getMonth()+1}/${d.getDate()}`;
}
// 공지 표시 날짜: 마감일(hide_at)이 있으면 'M/D 마감'을 우선 표시, 없으면 게시일
function noticeWhenLabel(n) {
  if (n && n.hide_at) {
    const d = new Date(n.hide_at);
    if (!isNaN(d)) return `${d.getMonth()+1}/${d.getDate()}까지`;
  }
  return '';   // 마감(종료일) 없으면 날짜 미표시
}

// 팀 구분 안 하는 달 — 전체 팀원 단일 리스트
function fullSquadBlock(members) {
  const list = [...members].sort(byJersey);
  if (!list.length) return '';
  const row = m => `<div class="sq-row">
      <span class="no">${m.jersey!=null?String(m.jersey).padStart(2,'0'):'—'}</span>
      <span class="kr">${esc(m.name)}</span>
      <span class="en">${esc(m.eng||'')}</span>
    </div>`;
  const half = Math.ceil(list.length/2);
  const col = arr => `<div>${arr.map(row).join('')}</div>`;
  return `<div class="squad white">
    <div class="sq-title">전체 팀원 <span class="sq-n">${list.length}명</span></div>
    <div class="sq-two">${col(list.slice(0,half))}${col(list.slice(half))}</div>
  </div>`;
}

// 세션 캐러셀 — 스크롤 위치에 따라 도트/카운터 갱신
function updateSessDots() {
  const c = document.getElementById('sessCarousel'); if (!c) return;
  const i = Math.round(c.scrollLeft / c.clientWidth);
  document.querySelectorAll('#sessDots .sdot').forEach((d,idx)=> d.classList.toggle('on', idx===i));
  const cnt = document.getElementById('sessCount');
  if (cnt) cnt.textContent = `${i+1} / ${c.children.length}`;
}

// 팀 현황 — WHITE/BLACK 스쿼드 시트(등번호·한글·영문·주장)
function squadBlock(members, team) {
  const list = members.filter(m => m.team === team).sort(byJersey);
  if (!list.length) return '';
  return `<div class="squad ${team.toLowerCase()}">
    <div class="sq-title">${team} <span class="sq-n">${list.length}명</span></div>
    ${list.map(m => `<div class="sq-row">
      <span class="no">${m.jersey != null ? String(m.jersey).padStart(2,'0') : '—'}</span>
      <span class="kr">${esc(m.name)}${(m.cap && teamSplitOn) ? '<span class="sq-cap">C</span>' : ''}</span>
      <span class="en">${esc(m.eng || '')}</span>
    </div>`).join('')}
  </div>`;
}

/* ===== 더보기 메뉴 ===== */
let moreTab = 'use';   // 회원 메뉴 카테고리 탭: 'use'(이용) | 'set'(설정)
function setMoreTab(t){ moreTab = t; rerender(renderMore); }

/* ---------- 웹 푸시 알림 (2026-07) ---------- */
const VAPID_PUBLIC_KEY = 'BFRcgQIzaZzRhMqnEpfaLHEpSaS_0i7Rq-Rc6tQMShJP9_0LdF_veA3SrN1BakQbuNAtW-mzBnwfMyfTU8-a7ms';
const PUSH_SUPPORTED = ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
const IS_IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
const IS_STANDALONE = window.matchMedia && matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function _b64ToU8(s){ const p='='.repeat((4-s.length%4)%4); const b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/')); return Uint8Array.from([...b].map(c=>c.charCodeAt(0))); }
async function _swReg(){ try { return await navigator.serviceWorker.register('sw.js'); } catch(e){ return null; } }
async function getPushSub(){ if(!PUSH_SUPPORTED) return null; const r=await navigator.serviceWorker.getRegistration('sw.js').catch(()=>null)||await _swReg(); if(!r) return null; return await r.pushManager.getSubscription(); }
async function enablePush(){
  if (!PUSH_SUPPORTED) { toast(IS_IOS ? '홈 화면에 추가한 뒤 앱에서 다시 열어 주세요.' : '이 브라우저는 알림을 지원하지 않아요.'); return; }
  if (IS_IOS && !IS_STANDALONE) { showAddHomeGuide && showAddHomeGuide(); toast('아이폰은 먼저 홈 화면에 추가해야 알림을 켤 수 있어요.'); return; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('알림 권한이 거부됐어요. 브라우저 설정에서 허용해 주세요.'); return; }
  const reg = await _swReg();
  if (!reg) { toast('서비스 워커 등록에 실패했어요.'); return; }
  await navigator.serviceWorker.ready;
  let sub;
  try { sub = await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:_b64ToU8(VAPID_PUBLIC_KEY) }); }
  catch(e){ toast('알림 등록에 실패했어요: '+e.message); return; }
  const me = getMe(); const mp = PLAYERS.find(x=>x.id===me);
  try {
    const row = { endpoint: sub.endpoint, data: sub.toJSON(), member_id: me||null, member_name: mp?mp.name:null };
    try { const prev = me ? await getPushPrefs() : null; if (prev && Object.keys(prev).length) row.prefs = prev; } catch(e){}   // 다른 기기에서 정한 계정 설정 승계
    const { error } = await sb.from('push_subs').upsert(row, { onConflict:'endpoint' });
    if (error) { toast('저장 오류: '+error.message); return; }
  } catch(e){ toast('저장 중 오류가 났어요'); return; }
  toast('알림을 켰어요! 공지·세션 소식을 보내드릴게요.');
  rerender(renderMore);
}
// 푸시 문구 템플릿 — 기본값. 운영진 탭 '푸시'에서 수정하면 club_settings.pushTemplates에 저장되어 우선 적용
const PUSH_TPL_DEFAULTS = {
  notice:       { name:'새 공지',            vars:'{제목}',                         title:'새 공지', body:'{제목}' },
  ride:         { name:'새 카풀',            vars:'{운전자} {날짜} {시간} {출발지} {도착지}', title:'새 카풀', body:'{운전자}님 · {날짜} {시간} {출발지} → {도착지}' },
  session_new:  { name:'새 세션 일정',       vars:'{날짜} {시간} {장소}',            title:'새 세션 일정', body:'{날짜} {시간} {장소} — 참석 체크해 주세요' },
  tomorrow:     { name:'내일 세션 리마인드(참석 응답자)', vars:'{날짜} {시간} {장소}',            title:'내일 세션', body:'{날짜} {시간} {장소} — 내일이에요!' },
  deadline:     { name:'참석 마감 임박(미응답·미정)', vars:'{날짜}',                 title:'참석 마감 임박', body:'{날짜} 세션 참석 응답이 내일 마감돼요. 참석/불참을 정해 주세요!' },
  vote:         { name:'투표 시작(25일)',    vars:'',                               title:'이달의 선수 투표 시작', body:'이번 달 MVP와 성장상을 뽑아 주세요!' },
  dues_open:    { name:'다음 달 확인·회비(15일)', vars:'{월}',                      title:'다음 달 활동 확인', body:'{월}월에도 뛰려면 25일까지 활동 확인과 회비 납부를 모두 해주세요. 휴면 회원은 같은 기간에 복귀 신청할 수 있어요.' },
  dues_urge:    { name:'자리 확정 마감(미확인·미납·24일)', vars:'{월}',              title:'자리 확정 마감 임박', body:'{월}월 자리 확정이 내일(25일) 마감돼요. 활동 확인이나 회비 납부가 아직이에요!' },
  dorm_ask:     { name:'휴면 복귀 확인(15일)', vars:'{월}',                          title:'{월}월엔 복귀하시나요?', body:"복귀하려면 홈에서 '활동'을, 계속 쉬려면 '휴면'을 눌러 주세요. 그대로 두면 휴면이 유지돼요." },
  dues_confirm: { name:'입금 확인(개인)',    vars:'{월}',                           title:'입금 확인', body:'{월}월 회비 입금이 확인됐어요. 감사합니다!' },
  att_change:   { name:'참석 상태 변경(개인)', vars:'{세션} {상태}',                 title:'참석 상태 변경', body:"운영진이 {세션} 참석 상태를 '{상태}'(으)로 변경했어요." },
  dues_change:  { name:'회비 상태 변경(개인)', vars:'{월} {상태}',                   title:'회비 상태 변경', body:"운영진이 {월}월 회비를 '{상태}'(으)로 변경했어요." },
  vote_done:    { name:'투표 완료(개인)',      vars:'{월}',                           title:'투표 완료', body:'{월}월 투표가 접수됐어요. 참여 감사합니다!' },
  winner:       { name:'투표 선정(개인)',      vars:'{월} {부문}',                     title:'축하합니다!', body:'{월}월 {부문}에 선정됐어요!' },
};
function pushTplFill(t, vars){ let r=t; for(const k in (vars||{})) r=r.split('{'+k+'}').join(vars[k]); return r; }
async function pushTpl(key, vars){
  let ov = {};
  try { ov = ((await fetchSettings()).pushTemplates || {})[key] || {}; } catch(e){}
  const d = PUSH_TPL_DEFAULTS[key] || { title:'싸커피', body:'' };
  return { title: pushTplFill(ov.title || d.title, vars), body: pushTplFill(ov.body || d.body, vars) };
}

// 카풀 드라이버에게 개인 알림 (드라이버는 이름으로 저장됨 → 명단에서 id 매칭)
async function notifyDriver(ride, title, body){
  if (!ride || !ride.driver) return;
  const drv = PLAYERS.find(p => p.name === String(ride.driver).trim());
  if (!drv || drv.id === getMe()) return;   // 본인 행동은 알림 없음
  const t = `${(ride.date||'').slice(5).replace('-','/')} ${ride.time||''}`.trim();
  queuePush(drv.id, title, body.replace('{일시}', t), '/member/#list');
}

/* ---------- 상단 알림 종(통합 알림함: 공지·카풀·세션) ---------- */
const BELL_READ_KEY = 'socoffee_bell_read';   // 읽은 항목 id 목록 (n공지 / r카풀 / s세션) — 기기 캐시
let _bellSynced = false;   // 세션당 1회 DB(bell_reads)와 동기화
function bellReadIds(){ try { return JSON.parse(localStorage.getItem(BELL_READ_KEY)) || []; } catch(e){ return []; } }
function _bellStore(arr){ try { localStorage.setItem(BELL_READ_KEY, JSON.stringify(arr.slice(-150))); } catch(e){} }
async function bellReadSync(){   // 읽음 상태를 멤버 기준으로 DB와 합침 — 기기·브라우저가 바뀌어도 유지
  const me = getMe();
  if (!USE_DB || !me || _bellSynced) return;
  try {
    const { data } = await sb.from('bell_reads').select('ids').eq('member_id', me).maybeSingle();
    const dbIds = (data && Array.isArray(data.ids)) ? data.ids : [];
    const merged = [...new Set([...dbIds, ...bellReadIds()])];
    _bellStore(merged);
    _bellSynced = true;
    if (merged.length > dbIds.length) await sb.from('bell_reads').upsert({ member_id: me, ids: merged.slice(-150), updated_at: new Date().toISOString() });
    bellDotRefresh();
  } catch(e){}   // bell_reads 테이블이 아직 없으면 기기 저장만으로 동작
}
function bellMarkRead(ids){
  const cur = new Set(bellReadIds());
  (Array.isArray(ids)?ids:[ids]).forEach(x=>cur.add(String(x)));
  const merged = [...cur].slice(-150);
  _bellStore(merged);
  const me = getMe();
  if (USE_DB && me) { try { sb.from('bell_reads').upsert({ member_id: me, ids: merged, updated_at: new Date().toISOString() }).then(()=>{},()=>{}); } catch(e){} }
  bellDotRefresh();
}
function _sessCreatedMs(id){   // 세션 id('s'+ts36+rand)에서 등록 시각 추출
  if (typeof id !== 'string' || !/^s[0-9a-z]{11,}$/.test(id)) return null;
  const ms = parseInt(id.slice(1, 9), 36);
  return (ms > 1.6e12 && ms < 2.2e12) ? ms : null;   // 2020~2039년 범위만 인정
}
async function bellFeed(){
  const items = [];
  const now = new Date(), cutoff = Date.now() - 14 * 86400e3;   // 최근 2주
  try {
    (await fetchNotices()).forEach(n => {
      if (n.publish_at && new Date(n.publish_at) > now) return;
      if (n.hide_at && new Date(n.hide_at) < now) return;
      items.push({ id:'n'+n.id, tag:'공지', title:n.title, at:new Date(n.created_at||0).getTime(), pinned:!!n.pinned, link:String(n.link||''), go:'home' });
    });
  } catch(e){}
  try {
    (await fetchRides()).forEach(r => {
      const at = new Date(r.created_at||0).getTime();
      if (at < cutoff) return;
      items.push({ id:'r'+r.id, tag:'카풀', title:`${r.driver}님 · ${(r.date||'').slice(5).replace('-','/')} ${r.place||''} → ${r.dest||''}`, at, go:'list' });
    });
  } catch(e){}
  try {
    (await getSessions()).forEach(sx => {
      const at = _sessCreatedMs(String(sx.id||''));
      if (!at || at < cutoff) return;
      if ((sx.date||'') < todayStr()) return;
      items.push({ id:'s'+sx.id, tag:'세션', title:`${fmtSessionDate(sx.date, sx.time, sx.endTime, sx.allDay, sx.endDate)} · ${sx.place||''}`, at, go:'att' });
    });
  } catch(e){}
  // 내 뱃지 획득 알림 (2026-08-31 총괄) — 필요 횟수를 채운 세션 날짜 기준, 최근 2주만
  try {
    const meB = getMe();
    if (meB != null) {
      const tbB = await tbForStats();
      const tpB = (tbB && tbB.players || []).find(x => x.id === meB);
      if (tpB) {
        const bb = await badgeComputeFull(tpB, tbB);
        BADGE_DEFS.forEach(([k, nm]) => {
          const st = bb[k];
          if (!st || st.n < st.need || !st.at || st.at < cutoff) return;
          items.push({ id:'b'+bb.year+'-'+k, tag:'뱃지', title:`${nm} 뱃지를 획득했어요!`, at:st.at, go:'home', link:'badges' });
        });
      }
    }
  } catch(e){}
  // 리그 알림 (2026-08-31 총괄) — 감독 결선·확정, 내 팀 배정
  try {
    const meL = getMe();
    const mL = statusMonth();
    const moL = parseInt(mL.split('-')[1], 10);
    if (isLeague(mL) && dormFeatureOn()) {
      let dL = {};
      try { dL = ((await fetchSettings()).league || {})[mL] || {}; } catch(e){}
      const capsL = dL.captains || [];
      const roL = dL.runoff;
      const _lnm = id => (ROSTER.find(x=>x.id===id)||{}).name || '';
      if (capsL.length >= 2) {
        const atC = dL.captainsAt || (roL && roL.deadline) || 0;
        if (atC >= cutoff) items.push({ id:'lgc'+mL, tag:'리그', title:`${moL}월 감독 확정 — ${capsL.map(_lnm).filter(Boolean).join(' · ')}`, at:atC, go:'home' });
      } else if (roL && roL.open && (roL.cands||[]).length === 2) {
        if (roL.deadline && Date.now() >= roL.deadline)
          items.push({ id:'lgrr'+mL, tag:'투표', title:`${moL}월 감독 결선 결과가 나왔어요`, at:roL.deadline, go:'home' });
        else if ((roL.at||0) >= cutoff)
          items.push({ id:'lgro'+mL, tag:'투표', title:`${moL}월 감독 결선 투표 — ${roL.cands.map(_lnm).filter(Boolean).join(' vs ')}`, at:roL.at, go:'home' });
      }
      if (meL != null && (dL.teamsAt||0) >= cutoff) {
        const myT = (dL.white||[]).includes(meL) ? 'WHITE' : (dL.black||[]).includes(meL) ? 'BLACK' : null;
        if (myT) items.push({ id:'lgt'+mL, tag:'리그', title:`${moL}월 팀 배정 — 내 팀 ${myT}`, at:dL.teamsAt, go:'home' });
      }
    }
  } catch(e){}
  // 이달의 선수 (2026-08-31 총괄) — 25일 투표 오픈 · 지난달 내 수상
  try {
    const meP = getMe();
    if (isVotingOpen()) {
      const vm = nowMonthStr();
      items.push({ id:'vo'+vm, tag:'투표', title:`${parseInt(vm.split('-')[1],10)}월 이달의 선수 투표가 열렸어요`, at:votingOpensAt().getTime(), go:'potm' });
    }
    if (meP != null) {
      const w = await getPrevWinners();
      const wAt = new Date(nowMonthStr()+'-01T00:00:00').getTime();
      if (wAt >= cutoff && w.month) {
        const pmN = parseInt(w.month.split('-')[1], 10);
        if ((w.mvp||[]).includes(meP)) items.push({ id:'wm'+w.month, tag:'수상', title:`${pmN}월 MVP 수상을 축하해요!`, at:wAt, go:'home' });
        if ((w.growth||[]).includes(meP)) items.push({ id:'wg'+w.month, tag:'수상', title:`${pmN}월 성장상 수상을 축하해요!`, at:wAt, go:'home' });
      }
    }
  } catch(e){}
  return items.sort((a,b) => (b.pinned?1:0)-(a.pinned?1:0) || b.at - a.at).slice(0, 15);
}
async function bellDotRefresh(){
  try {
    const read = bellReadIds();
    const unread = (await bellFeed()).filter(x => !read.includes(x.id)).length;
    const d = document.getElementById('bellDot');
    if (d) { d.textContent = unread > 9 ? '9+' : String(unread); d.style.display = unread > 0 ? 'flex' : 'none'; }
  } catch(e){}
}
function _bellRow(x, un){
  const when = x.at ? (d => `${d.getMonth()+1}/${d.getDate()}`)(new Date(x.at)) : '';
  return `<button class="bp-row${un?' unread':''}" onclick="bellOpen('${x.id}','${x.go}','${esc(x.link||'')}')">
    <span class="bp-t">${un?'<span class="new"></span>':''}<span class="bp-tag${x.tag==='공지'?' notice':''}">${x.tag}</span>${esc(x.title)}</span>
    <span class="bp-d">${when}</span>
  </button>`;
}
async function toggleBell(){
  const p = document.getElementById('bellPanel');
  if (!p) return;
  await bellReadSync();   // 다른 기기에서 읽은 기록 반영(세션당 1회)
  if (!p.classList.contains('hidden')) { p.classList.add('hidden'); return; }
  p.innerHTML = '<div class="bp-empty">불러오는 중...</div>';
  p.classList.remove('hidden');
  const feed = await bellFeed();
  const read = bellReadIds();
  const unread = feed.filter(x => !read.includes(x.id));
  const done = feed.filter(x => read.includes(x.id));
  let pushLine = '';
  try {
    const on = PUSH_SUPPORTED && !!(await getPushSub()) && Notification.permission === 'granted';
    if (!on) pushLine = `<button class="bp-row" style="border-top:none;padding-top:2px" onclick="document.getElementById('bellPanel').classList.add('hidden');enablePush()"><span class="bp-t" style="color:var(--accent)">푸시 알림이 꺼져 있어요 — 켜기 →</span></button>`;
  } catch(e){}
  p.innerHTML = `<div class="bp-h"><span class="bp-title">알림${unread.length?` <span style="color:var(--alert)">${unread.length}</span>`:''}</span>
      <span style="display:flex;gap:12px;align-items:center">
        ${unread.length ? `<button class="admin-link" onclick="bellReadAll()">모두 읽음</button>` : ''}
        <button class="admin-link" onclick="document.getElementById('bellPanel').classList.add('hidden')">닫기</button>
      </span></div>
    ${pushLine}
    ${feed.length === 0 ? '<div class="bp-empty">새 소식이 없어요.</div>' : ''}
    ${unread.map(x => _bellRow(x, true)).join('')}
    ${done.length ? `<div class="bp-sec">읽음</div>${done.map(x => _bellRow(x, false)).join('')}` : ''}`;
}
async function bellReadAll(){
  bellMarkRead((await bellFeed()).map(x => x.id));
  const p = document.getElementById('bellPanel');
  if (p) { p.classList.add('hidden'); toggleBell(); }
}
function bellOpen(id, go, link){
  bellMarkRead(id);
  document.getElementById('bellPanel').classList.add('hidden');
  if (link === 'badges') { showMyBadges(); return; }   // 뱃지 알림은 팝업만, 페이지 이동 없음 (2026-08-31 총괄)
  if (link && /^tab:/.test(link)) { switchTab(link.slice(4)); return; }
  if (link && /^https?:/i.test(link)) { window.open(link, '_blank', 'noopener'); return; }
  switchTab(go || 'home');
}
// 패널 밖 탭하면 닫기
document.addEventListener('click', e => {
  const p = document.getElementById('bellPanel');
  if (p && !p.classList.contains('hidden') && !e.target.closest('#bellPanel') && !e.target.closest('.bell-btn')) p.classList.add('hidden');
});

// 개인 알림 큐 — 발송기(GitHub Actions)가 매시간 비우며 해당 멤버에게 전송
async function queuePush(targetId, title, body, url){   // targetId 0 = 전체 발송
  if (!USE_DB || targetId == null) return;
  try { await sb.from('push_queue').insert({ target_member_id: targetId, title, body, url: url||'/member/' }); } catch(e){}
}
// 알림 종류(멤버 선택) — 기본 전부 켜짐. 개인 알림·수동 발송·휴면 복귀 확인, 그리고 회비·세션은 항상 감(설정에서 끌 수 없음)
let _notifOpen = false;   // 알림 설정 펼침 상태(재렌더에도 유지)
const PUSH_CATS = [
  ['session_new', '세션 추가',        '세션이 등록될 때'],
  ['dues_open',   '다음 달 활동·회비', '매월 15일'],
  ['dues_urge',   '자리 확정 마감',    '매월 24일 · 미확인·미납'],
  ['vote',        '투표 시작',        '매월 25일'],
  ['vote_close',  '투표 마감',        '말일 · 미투표일 때'],
  // 새 공지·내일 세션·참석 마감·개인·수동 알림은 항상 발송. 카풀 전체 푸시는 제거(드라이버 개인 알림만)
];
async function setPushPref(cat, on){   // 계정(멤버) 기준 — 같은 멤버의 모든 기기 구독에 반영
  const sub = await getPushSub();
  if (!sub) return;
  const me = getMe();
  try {
    const prefs = Object.assign({}, await getPushPrefs());
    prefs[cat] = !!on;
    if (me) await sb.from('push_subs').update({ prefs }).eq('member_id', me);
    await sb.from('push_subs').update({ prefs }).eq('endpoint', sub.endpoint);   // member_id 없는 옛 구독 대비
    toast(on ? '알림을 켰어요' : '이 종류 알림을 껐어요');
  } catch(e){ toast('저장 중 오류가 났어요'); }
}
async function getPushPrefs(){   // 계정 기준 병합 조회 — 어느 기기에서 봐도 같은 설정
  const me = getMe();
  try {
    if (me) {
      const { data } = await sb.from('push_subs').select('prefs').eq('member_id', me);
      return (data || []).reduce((a, r) => Object.assign(a, r.prefs || {}), {});
    }
    const sub = await getPushSub();
    if (!sub) return {};
    const { data } = await sb.from('push_subs').select('prefs').eq('endpoint', sub.endpoint).maybeSingle();
    return (data && data.prefs) || {};
  } catch(e){ return {}; }
}
async function disablePush(){
  const sub = await getPushSub();
  if (sub) {
    try { await sb.from('push_subs').delete().eq('endpoint', sub.endpoint); } catch(e){}
    await sub.unsubscribe().catch(()=>{});
  }
  toast('알림을 껐어요.');
  rerender(renderMore);
}

async function renderMore() {
  const el = document.getElementById('moreContent');
  const admin = isAdmin();
  const memberItems = [
    ['faq', '이용 가이드 / FAQ', '자주 묻는 질문 · 이용 방법'],
    ['wrap', '2026 결산', '올해 기록 · 롤링 페이퍼 · 베스트 팀'],
  ];
  // 운영진 메뉴 = 옛 운영진 탭의 내부 기능들을 개별 항목으로(공지·세션·회비·투표·설정 + 팀빌더)
  const adminItems = [
    ['notice',  '공지',   '공지 작성 · 노출 기간', 'ops'],
    ['session', '세션',   '세션 추가 · 마감 설정', 'ops'],
    ['dues',    '회비',   '납부 현황 · 정원 순번',  'dues'],
    ['vote',    '투표',   '투표 결과 · 투표자',   'ops'],
    ['league',  '리그',   '감독 지원·추천 · 팀 배정', 'ops'],
    ['cap',     '정원',   '확정 후 활동·휴면 바꾸기', 'ops'],
    ['roster',  '설정',   'PIN 관리 · 팀 구분',   'ops'],
  ];
  const btn = ([t, name, desc]) =>
    `<button class="more-item" onclick="switchTab('${t}')"><div class="mi-name">${name}</div><div class="mi-desc">${desc}</div></button>`;
  const adminBtn = ([key, name, desc, kind]) => {
    const click = kind === 'ops' ? `openOps('${key}')` : `switchTab('${key}')`;
    return `<button class="more-item" onclick="${click}"><div class="mi-name">${name}</div><div class="mi-desc">${desc}</div></button>`;
  };
  const teamLink = `<a class="more-item" href="team/" target="_blank" rel="noopener"><div class="mi-name">팀빌더 ↗</div><div class="mi-desc">명단 · 등번호 · 휴면 · 팀 배분</div></a>`;
  const guideBtn = `<button class="more-item" onclick="showAddHomeGuide()"><div class="mi-name">홈 화면에 추가</div><div class="mi-desc">앱처럼 바로 열기 (설치 가이드)</div></button>`;
  const introLink = `<a class="more-item" href="index.html"><div class="mi-name">싸커피 소개</div><div class="mi-desc">소개(랜딩) 페이지로 이동 · 로그인 유지</div></a>`;
  const uniformBtn = isAdmin() ? `<button class="more-item" onclick="showUniform()"><div class="mi-name">유니폼 사이즈 기록</div><div class="mi-desc">2026 SS 주문 확정분 · 열람 전용</div></button>` : '';   // 조사 종료 — 회원 노출 중단(2026-08-15)
  const bankBtn = `<button class="more-item" onclick="showBankInfo()"><div class="mi-name">회비 계좌 안내</div><div class="mi-desc">입금 계좌 확인 · 복사</div></button>`;
  const pinBtn = `<button class="more-item" onclick="changeMyPin()"><div class="mi-name">내 PIN 변경</div><div class="mi-desc">로그인 PIN 4자리 바꾸기</div></button>`;
  let _pushOn = false; try { _pushOn = !!(await getPushSub()) && Notification.permission==='granted'; } catch(e){}
  let _prefs = {}; if (_pushOn) { try { _prefs = await getPushPrefs(); } catch(e){} }
  const _catRows = PUSH_CATS.map(([k,nm,de])=>`
    <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--line);cursor:pointer">
      <span style="min-width:0"><span style="font-size:14px;font-weight:600;color:var(--cream)">${nm}</span><span style="display:block;font-size:11px;color:var(--muted)">${de}</span></span>
      <input type="checkbox" style="width:18px;height:18px;flex-shrink:0;accent-color:var(--accent)" ${_prefs[k]===false?'':'checked'} onchange="setPushPref('${k}', this.checked)">
    </label>`).join('');
  const notifBtn = PUSH_SUPPORTED || IS_IOS
    ? (_pushOn
      ? `<details class="more-item" style="cursor:default" ${_notifOpen?'open':''} ontoggle="_notifOpen=this.open">
          <summary style="cursor:pointer;list-style:none;display:block">
            <div class="mi-name" style="display:flex;align-items:center;justify-content:space-between"><span>알림 <span style="font-size:11px;color:var(--win);font-weight:800">켜짐</span></span><span class="notif-chev" style="font-size:12px;color:var(--muted)">▾</span></div>
            
          </summary>
          <div style="margin-top:8px">
            <div class="mi-desc" style="margin-bottom:6px">마감 임박·내일 세션·개인 알림은 나에게 해당할 때만, 항상 와요</div>${_catRows}
            <button class="btn ghost sm" style="margin-top:10px;width:100%" onclick="disablePush()">알림 전체 끄기</button>
          </div>
        </details>`
      : `<button class="more-item" onclick="enablePush()"><div class="mi-name">알림 받기</div><div class="mi-desc">공지·세션 리마인드를 폰 알림으로${IS_IOS&&!IS_STANDALONE?' (홈 화면 추가 필요)':''}</div></button>`)
    : '';
  const logoutBtn = `<button class="more-item" style="border-color:rgba(189,100,82,.45)" onclick="logout()"><div class="mi-name" style="color:#e08a76">로그아웃</div><div class="mi-desc">이 기기에서 로그아웃</div></button>`;
  const draftBtn = `<button class="more-item" onclick="openDraft()"><div class="mi-name">팀 뽑기 (드래프트)</div><div class="mi-desc">감독 2명이 번갈아 팀원 선발 · 팀 리그 현장용</div></button>`;
  // 회원 메뉴 = 카테고리 탭(이용 / 설정)
  const useGrid = memberItems.map(btn).join('') + draftBtn + bankBtn + introLink;   // 이용: FAQ·팀뽑기·회비계좌·소개
  const passBtn = `<button class="more-item" onclick="showMemberPass()"><div class="mi-name">싸커피 회원증</div><div class="mi-desc">제휴 가게에서 보여주는 회원 카드</div></button>`;
  const setGrid = passBtn + notifBtn + pinBtn + guideBtn + logoutBtn;                           // 설정: 회원증·PIN·홈추가·로그아웃
  const mt = (moreTab === 'set') ? 'set' : 'use';
  const memberTabbed = `<div class="more-tabs">
      <button class="more-tab ${mt==='use'?'on':''}" onclick="setMoreTab('use')">이용</button>
      <button class="more-tab ${mt==='set'?'on':''}" onclick="setMoreTab('set')">설정</button>
    </div>
    <div class="more-grid">${mt==='set'?setGrid:useGrid}</div>`;
  let html = '';
  if (admin) {   // 총괄관리자(박승한) — 전체 운영진 메뉴 (할 일이 맨 위)
    let _todo = ''; try { _todo = await opsTodoHtml(); } catch(e){}
    html += `<div class="more-sec-title">회원 메뉴</div>` + memberTabbed;
    html += `<div class="more-sec-title">운영진 메뉴</div>`;
    html += _todo;
    html += `<div class="more-grid">` + adminItems.map(adminBtn).join('') + teamLink + `</div>`;
  } else if (isSubAdmin()) {   // 일반 관리자 — 회비 현황(읽기전용)만
    html += memberTabbed;
    html += `<div class="more-sec-title">운영진 메뉴</div>`;
    html += `<div class="more-grid"><button class="more-item" onclick="switchTab('dues')"><div class="mi-name">회비 현황</div><div class="mi-desc">이번 달 납부 현황 · 읽기전용</div></button></div>`;
  } else {
    html += memberTabbed;
  }
  // 버전 표시 + 새로고침 — "폰에서 안 된다"일 때 어느 버전을 돌리는지 바로 보고, 홈 화면 앱엔 새로고침 버튼이 없어서(2026-10-02)
  html += `<div class="hint" style="text-align:center;margin:22px 0 4px;font-size:11px">앱 버전 ${esc(APP_VER || '-')} · <button type="button" onclick="forceReload()" style="background:none;border:none;padding:0;font:inherit;color:var(--accent);cursor:pointer;text-decoration:underline">최신 버전으로 새로고침</button> · <button type="button" onclick="showScreenDiag()" style="background:none;border:none;padding:0;font:inherit;color:var(--muted);cursor:pointer;text-decoration:underline">화면 진단</button></div>`;
  el.innerHTML = html;
}

// 일정 하단탭 배지: 내 '미응답(none) 또는 미정(maybe)' 일정 개수 — 참석/불참만 응답 완료로 간주
async function refreshAttBadge(){
  const b = document.getElementById('attBadge'); if (!b) return;
  const me = getMe(); let cnt = 0;
  try{
    const meP = me != null ? PLAYERS.find(x=>x.id===me) : null;
    const st0 = meP ? (meP.status||'active') : null;
    if (meP && st0!=='former' && st0!=='friends'){
      const sess = (await upcomingSessions()).filter(s => !sessionEnded(s));   // 다가오는(안 끝난) 세션
      await loadCapConfirmForSessions(sess);
      const arr = await Promise.all(sess.map(s=>fetchAttendance(s.id)));
      sess.forEach((s,i)=>{
        const sm = (s.date||'').slice(0,7);
        if (!s.allowDormant && isDormantFor(meP, sm)) return;   // 휴면 달 제외(휴면 허용 세션은 포함)
        if (!s.allowDormant && capSeatBlock(meP, sm)) return;   // 정원제 달 미등록(미확인·순번 대기) 제외
        const dl = sessionDeadline(s);
        if (dl && new Date() > dl && !isAdmin()) return;         // 마감된 세션 제외(운영진은 예외)
        const a=(arr[i]||[]).find(x=>x.member_id===me); const st=a?a.status:'none';
        if(st==='none'||st==='maybe') cnt++;                      // 미응답 또는 미정
      });
    }
  }catch(e){}
  b.textContent = cnt>0 ? String(cnt) : '';
  b.style.display = cnt>0 ? '' : 'none';
}

// 신규 콘텐츠 점(dot): 카풀(새 글) · 투표(투표 가능·미투표) → 멤버 탭/서브탭에 표시
// 카풀 점: 아직 출발 전인 카풀 가운데 안 본 글이 있을 때만. 매치(출발 시각)가 지나면 안 봤어도 점이 저절로 꺼진다(2027-01-03 총괄).
// 카풀 목록의 '예정 / 지난 카풀' 구분(departureMs)과 같은 기준.
function ridesHasNew(rides, seen, now){
  return (rides || []).some(r => (r.created_at || '') > (seen || '') && departureMs(r) >= now);
}
async function refreshNewBadges(){
  const me = getMe();
  let ridesNew = false, potmNew = false;
  try {
    const rides = await fetchRides();
    ridesNew = ridesHasNew(rides, localStorage.getItem('seen_rides') || '', Date.now());
  } catch(e){}
  try {
    if (me != null && isVotingOpen() && votingMembers(potmMonth()).some(m=>m.id===me)) {
      const mo = potmMonth();
      const [vm, vg] = await Promise.all([fetchVotes(mo,'mvp'), fetchVotes(mo,'growth')]);
      potmNew = !(vm.some(v=>v.voter_id===me) && vg.some(v=>v.voter_id===me));
    }
  } catch(e){}
  // 회비 미납 점: 표시달(dm) 활동 회원인데 아직 미납이면 표시
  // 홈 회비 행(dormStatus)과 동일하게 '그 달' 휴면만 본다(isDormantFor의 이번달 고정 규칙 제외) → 다음 달 활동 토글 반영
  const set = (id,on)=>{ const e=document.getElementById(id); if(e) e.style.display = on ? 'block' : 'none'; };
  set('dotList', ridesNew); set('dotPotm', potmNew); set('memberDot', ridesNew || potmNew);
}
function markRidesSeen(rides){
  const newest = (rides && rides[0] && rides[0].created_at) || new Date().toISOString();
  localStorage.setItem('seen_rides', newest);
  const e = document.getElementById('dotList'); if(e) e.style.display='none';
  refreshNewBadges();
}

/* ===== 마이페이지 ===== */
async function renderMine() {
  const el = document.getElementById('mineContent');
  if (!el.innerHTML.trim()) el.innerHTML = `<div class="empty">불러오는 중...</div>`;
  const me = getMe();
  const p = PLAYERS.find(x => x.id === me);
  if (!p) { el.innerHTML = `<div class="card"><div class="empty">로그인이 필요해요.</div></div>`; return; }
  const t = TEAM_SHEET[p.name] || {};
  const jersey = (t.jersey != null) ? t.jersey : '–';
  const team = (t.team && t.team !== '기타') ? t.team : '미배정';
  const month = duesMonth();
  const dues = await fetchDues(month);
  const myPaid = dues.some(d => d.member_id === me && d.paid);
  const dorm = isDormantFor(p, month);
  // 뱃지는 홈 스트립 → 팝업(showMyBadges)에서만 — 내 정보 뱃지 카드 삭제 (2026-08-31 총괄)
  el.innerHTML = `
    <div class="mine-hero">
      <div class="num">${jersey === '–' ? '–' : jersey}</div>
      <div class="nm">${esc(p.name)} 님${isAdmin() ? ' · 운영진' : ''}</div>
      <div class="hint" style="margin-top:4px">${team} 팀${dorm ? ' · 이번 달 휴면' : ''}</div>
    </div>
    <div class="mine-stats">
      <div class="mine-stat"><div class="v" style="color:${myPaid ? 'var(--win)' : 'var(--alert)'}">${myPaid ? '납부' : '미납'}</div><div class="k">${potmMonthLabel(month)} 회비</div></div>
      <div class="mine-stat"><div class="v">T${p.tier || '–'}</div><div class="k">티어</div></div>
    </div>
    <button class="btn ghost" style="margin-top:14px" onclick="switchTab('rank')">출석 랭킹에서 내 순위 보기</button>
    <button class="btn ghost" style="margin-top:8px" onclick="switchTab('dues')">회비 화면으로</button>`;
}

/* ===== 회칙 · 안내 (FAQ) ===== */
let faqTab = 'rules';   // 회칙 | ref(참고·안내)
function setFaqTab(t){ faqTab = t; renderFaq(); }
function renderFaq() {
  const el = document.getElementById('faqContent');
  const rules = [
    ['연간 운영 시즌', ['<b>팀 리그</b> — 3·5·9·11월 · <b>21~23시</b> · 감독(캡틴)이 팀원 선발', '<b>일반 경기</b> — 그 외 전부(혹서기 7·8월 · 혹한기 12·1·2월 포함) · <b>21~23시</b>', '홈 배너·세션 카드에 이번 달 시즌 표시']],
    ['회비', ['매월 <b>15일</b>부터 다음 달 회비 표시', (BANK&&BANK.number)?`입금 계좌: <b>${esc(BANK.bank||'')} ${esc(BANK.number)}</b>${BANK.holder?` (${esc(BANK.holder)})`:''}`:'입금 계좌: 운영진에게 문의', '입금 후 회비 화면에서 <b>직접 납부 표시</b>', '전체 금액 비공개 · 납부/미납 인원만 공개']],
    ['참석 신청', ['<b>매치 직전 일요일 23:59</b> 마감', '당일 불참 시 반드시 <b>불참으로 체크</b>', '마감 후 참가는 <b>불참이 생긴 경우에만</b> 가능', '당일 참가도 <b>당일 불참이 생긴 경우에만</b> 가능']],
    ['게스트', ['싸커피 <b>인스타그램 세션 일정 댓글</b> 필히 작성', '게스트 확정은 <b>월요일</b> 인스타그램으로 전달', '확정 후 <b>계좌로 입금</b>']],
    ['휴면', ['한 달 단위로 활동 쉬기', '매월 <b>15일</b>부터 홈에서 다음 달 신청', '휴면 달은 회비 · 참석 · 명단 · 투표 제외', '휴면 중 특정 세션 참여: <b>일정 → 게스트로 신청</b> → 운영진 승인 후 참석 확정']],
    ['멤버 모집', ['현재 <b>신규 회원은 모집하지 않는 중</b>']],
  ];
  const refs = [
    ['로그인 / PIN', ['이름 선택 + <b>PIN 4자리</b>', '첫 로그인 때 PIN 등록', '변경: 더보기 → 내 PIN 변경', '잊으면 운영진에 초기화 요청']],
    ['회원증', ['<b>더보기 &gt; 설정</b>에서 싸커피 회원증 열어 제휴 가게에 보여주기']],
    ['참석 · 일정', [todayStr() >= MAYBE_END ? '홈/일정 탭에서 참석·불참 선택' : '홈/일정 탭에서 참석·불참·미정 선택', '홈에서 <b>미응답 일정 개수</b> 알림']],
    ['MVP · 성장 · 감사 투표', ['매월 <b>25일~말일</b> 진행', '1~24일: 지난달 결과 표시', '대상: 그 달 <b>활동 회원</b> · <b>친구·휴면 제외</b>', '세 부문 1표씩 · 제출 후 변경 불가', '감사한 분 부문은 수상·모범생 점수와 무관']],
    ['WHITE / BLACK 팀', ['경기 밸런스용 두 팀', '<b>팀 리그</b> 달: 감독(캡틴)이 팀원 선발', '팀 구분 켠 달엔 이름 옆 팀 표시']],
    ['카풀', ['운전자가 출발지 · 좌석 등록', '탑승자는 빈 좌석 눌러 신청', '지난 카풀은 접혀서 정리']],
    ['내 프로필 · 기록', ['홈에서 가입월 · 기간 · 참여 · 출석률 · 수상 확인', '포지션·스타일·한 줄 소개로 프로필 꾸미기 (멤버 현황에서 서로 확인)']],
    ['운영진', ['<b>박승한</b> · 팀 운영 · 경기장 예약', '<b>홍순인</b> · 경기 및 리그 운영', '<b>원재식</b> · 총무', '<b>최승호</b> · 장비', '<b>정희범</b> · 사진']],
    ['운영진 외', ['<b>조은애</b> · 브랜드 및 디자인', '<b>김균원</b> · MD', '<b>김이연</b> · 사진']],
  ];
  const render = arr => arr.map(([q, pts]) => `<div class="faq-q"><h4>${q}</h4><ul class="faq-ul">${pts.map(p=>`<li>${p}</li>`).join('')}</ul></div>`).join('');
  const ft = (faqTab === 'ref') ? 'ref' : 'rules';
  const tabBar = `<div class="more-tabs">
      <button class="more-tab ${ft==='rules'?'on':''}" onclick="setFaqTab('rules')">회칙</button>
      <button class="more-tab ${ft==='ref'?'on':''}" onclick="setFaqTab('ref')">참고 · 안내</button>
    </div>`;
  el.innerHTML = tabBar + (ft==='ref' ? render(refs) : render(rules)) +
    `<p class="hint" style="text-align:center;margin-top:12px">더 궁금한 건 인스타 <b style="color:var(--gold)">@soccoffee__</b> 또는 운영진에게 물어봐 주세요.</p>`;
}

// 홈에서 다음 매치 참석을 바로 변경 (마감 후 일반 멤버 차단)
async function homeQuickAtt(sid, status){
  const me = getMe(); if(!me || !sid) return;
  const sess = (await upcomingSessions()).find(s=>s.id===sid);
  if (!isAdmin()) {
    const _el = await sessAttEligible(sess, me);
    if (!_el.ok) {
      toast(capBlockMsg(_el.reason, _el.month)
          || (_el.reason==='unpaid' ? `${parseInt(_el.month.split('-')[1])}월 회비 납부 완료 후 참석 신청할 수 있어요.`
          : _el.reason==='dormant' ? '이번 달 휴면이라 참석 신청 대상이 아니에요.'
          : '참석 신청 대상이 아니에요.'));
      return;
    }
  }
  const dl = sess ? sessionDeadline(sess) : null;
  if (dl && new Date() > dl && !isAdmin()) { toast('신청이 마감됐어요. 운영진에 문의해 주세요.'); return; }
  const ok = await setAttendance(sid, me, status);
  if (!ok) return;
  toast({yes:'참석으로 표시했어요',no:'불참으로 표시했어요',maybe:'미정으로 표시했어요'}[status]);
  await rerender(renderHome);
  refreshAttBadge();
}
// 홈 상태박스: 본인 회비를 해당 월 납부/미납으로 토글 표시 (활동/휴면과 동일한 버튼 방식)
async function homeSetDue(memberId, month, paid){
  if (!getMe() || (memberId !== getMe() && !isAdmin())) return;
  // 총무 입금확인이 끝난 회비는 멤버가 되돌릴 수 없다. 입금확인은 정원제 자리 판정의 최종 근거라
  // 임의 되돌림이 판정을 흔든다. 예외 처리는 총괄(ADMIN_NAMES)이 회비 탭에서 한다.
  if (isDuesConfirmed(month, memberId) && !isAdmin()) {
    toast('입금 확인이 끝난 회비예요 — 변경은 운영진에게 문의해 주세요');
    return;
  }
  const m = ROSTER.find(x=>x.id===memberId);
  const ok = await setDuesPaid(month, memberId, paid, dueAmount(m?m.name:''));
  if (!ok) return;
  const auto = paid ? await capAutoActiveOnPaid(memberId, month) : false;   // 납부만 표시 → 활동 자동 선택
  toast(paid ? ('납부로 표시했어요' + (auto ? capAutoMsg(month, auto) : '')) : '미납으로 바꿨어요');
  await rerender(renderHome);
  refreshNewBadges();
}

async function renderHome() {
  const el = document.getElementById('homeContent');
  if (!el.innerHTML.trim()) el.innerHTML = `<div class="empty">불러오는 중...</div>`;
  const allUpcoming = await upcomingSessions();
  // 홈에서는 이미 끝난(마감) 세션은 숨김
  const sessions = allUpcoming.filter(s => !sessionEnded(s));
  const notices = await fetchNotices();
  const attBySess = {};
  await Promise.all(sessions.map(async s => { attBySess[s.id] = await fetchAttendance(s.id); }));
  const cnt = s => {
    const recs = attBySess[s.id] || [];
    const sMembers = activeMembers((s.date||'').slice(0,7));   // 세션 월 기준 활동 멤버
    const activeIds = new Set(sMembers.map(m=>m.id));
    const aRecs = recs.filter(a => activeIds.has(a.member_id));   // 활동 멤버 응답만 집계
    return {
      yes: aRecs.filter(a=>a.status==='yes').length,
      maybe: aRecs.filter(a=>a.status==='maybe').length,
      no: aRecs.filter(a=>a.status==='no').length,
      responded: aRecs.length,
      total: sMembers.length
    };
  };

  const month = potmMonth();
  const members = activeMembers(month);
  const white = members.filter(m=>m.team==='WHITE').length;
  const black = members.filter(m=>m.team==='BLACK').length;
  const dormant = ROSTER.filter(p=>dormantMonthsOf(p).includes(month)).length;

  // ── 내 현황(개인 대시보드) ──
  const me = getMe();
  // 본인 대시보드는 휴면이어도 노출해야 '휴면 중' 표시가 뜬다 → 활동회원이 아니라 명단 등록(탈퇴 제외) 기준
  const meActive = me != null && ROSTER.some(x => x.id === me && (x.status||'active') !== 'former');
  const dMonth = statusMonth();   // 홈 상태박스: 15일부터 다음 달
  const myDues = meActive ? await fetchDues(dMonth) : [];
  const myPaid = myDues.some(d => d.member_id === me && d.paid);
  const myConfd = isDuesConfirmed(dMonth, me);   // 총무 입금확인 여부
  const myProfile = meActive ? await getProfile(me) : null;
  const myWins = meActive ? myWinTitles(me, await getPrevWinners()) : [];
  // 참여 세션·출석률·최근3개월·수상: 팀빌더 데이터 기반 (사이트 attendance 테이블은 최근분만 있음)
  let myStats = null;
  if (meActive) { try { myStats = await memberStats(me, (PLAYERS.find(x => x.id === me) || {}).joinDate); } catch(e){} }
  const myStatusOf = sid => { const a = (attBySess[sid]||[]).find(x=>x.member_id===me); return a ? a.status : 'none'; };
  const meP0 = me != null ? PLAYERS.find(x => x.id === me) : null;
  await loadCapConfirmForSessions(sessions);   // 정원제 달 응답 자격 게이트용
  const pending = meActive ? sessions.filter(s => {
    if (meP0 && isDormantFor(meP0, (s.date||'').slice(0,7))) return false;   // 휴면 달 일정은 미응답에서 제외
    if (meP0 && !s.allowDormant && capSeatBlock(meP0, (s.date||'').slice(0,7))) return false;   // 정원제 달 미등록 제외
    const st = myStatusOf(s.id); return st === 'none';   // 미정/참석/불참은 응답으로 간주
  }) : [];
  const nextSess = sessions[0];
  let dash = '', dash2 = '';
  if (meActive) {
    const meP = PLAYERS.find(x => x.id === me) || {};
    const meT = TEAM_SHEET[meP.name] || {};
    const jersey = (meP.jersey != null) ? meP.jersey : ((meT.jersey != null) ? meT.jersey : '–');
    // 박스는 '해당 월'만 본다(isDormantFor의 이번달 고정 규칙 제외) — 다음 달 토글이 작동하도록
    const _capRes = capOn(dMonth) ? capResult(dMonth) : null;   // 정원제 확정 결과(26일 롤오버 이후)
    const dormStatus = _capRes ? !_capRes.active.includes(me)
      : (!activeMonthsOf(meP).includes(dMonth) && (((meP.status||'active')==='dormant') || dormantMonthsOf(meP).includes(dMonth)));
    const confirmPhase = dormFeatureOn() && new Date().getDate() >= 15;   // 2026-07-15부터, 매월 15일 이후 다음 달 활동/휴면 확인
    const myTeam = (teamSplitOn && (meT.team === 'WHITE' || meT.team === 'BLACK')) ? meT.team : null;
    const teamPill = myTeam ? ` <span class="team-pill ${myTeam.toLowerCase()}">${myTeam}</span>` : '';
    const subline = [meP.status === 'friends' ? '싸커피 친구' : '', isAdmin() ? '운영진' : ''].filter(Boolean).join(' · ') || '멤버';
    const targetSess = sessions.find(s => { const dl = sessionDeadline(s); return !(dl && new Date() > dl); }) || nextSess;
    const targetSessMonth = targetSess ? (targetSess.date||'').slice(0,7) : null;
    const targetBlockedDorm = targetSess ? (isDormantFor(meP, targetSessMonth) && !targetSess.allowDormant) : false;
    const targetCapBlk = (targetSess && !targetSess.allowDormant && !targetBlockedDorm) ? capSeatBlock(meP, targetSessMonth) : null;   // 정원제 달 미등록
    let targetPaid = true;
    if (targetSess && targetSess.duesOnly) { const _td = await fetchDues(targetSessMonth); targetPaid = _td.some(d => d.member_id === me && d.paid); }
    const targetBlockedDues = targetSess ? (!!targetSess.duesOnly && !targetPaid && !targetBlockedDorm) : false;
    const targetMoNum = targetSessMonth ? parseInt(targetSessMonth.split('-')[1], 10) : '';
    const ns = targetSess ? myStatusOf(targetSess.id) : 'none';
    const qbtn = (st, lbl, bg, fg) => `<button style="flex:1;border-radius:9px;padding:9px;border:1px solid ${ns===st?bg:'var(--line)'};cursor:pointer;font-family:inherit;font-weight:800;font-size:13px;background:${ns===st?bg:'transparent'};color:${ns===st?fg:'var(--muted)'}" onclick="homeQuickAtt('${targetSess?targetSess.id:''}','${st}')">${lbl}</button>`;
    const moNum = parseInt(dMonth.split('-')[1], 10);
    const tp = (targetSess && targetSess.date) ? targetSess.date.split('-') : null;
    const sessLabel = tp ? `${parseInt(tp[1])}월 ${parseInt(tp[2])}일 세션` : '다음 세션';
    const sBadge = (ns === 'yes' || ns === 'no') ? ['done', '완료'] : ['no', '미완'];
    const myYes = sessions.filter(s => myStatusOf(s.id) === 'yes');
    // ── 묶음 ① 신원·스킬 / ② 현황(상태·참석예정·미확정) ──
    const capApplies = confirmPhase && capOn(dMonth) && !_capRes;   // 확정 전(신청 창)에만 신청 UI
    if (capApplies) { try { await loadCapConfirm(dMonth); } catch(e){} }   // 남은 자리·대기 순번은 항상 최신값으로
    const capInfo = capApplies ? capCompute(dMonth, myDues) : null;
    const myCapSt = capInfo ? (capInfo.states[me] || 'unconfirmed') : null;
    const capActOn = capApplies ? (myCapSt==='kept'||myCapSt==='queue') : !dormStatus;
    const capDorOn = capApplies ? (myCapSt==='dormant') : dormStatus;
    const _cn = t => `<div style="font-size:12px;color:var(--muted);line-height:1.6;margin-bottom:6px">${t}</div>`;
    // 유지자와 복귀자의 안내가 다르다. 유지자는 25일까지 확인+회비 납부를 해야 자리를 지키고,
    // 복귀자는 '신청 순서'로 자리를 받은 뒤 26일 확정 후 말일까지 입금한다.
    const capNote = !capApplies ? '' :
      myCapSt==='unconfirmed' ? (dormStatus
          ? _cn(`<b style="color:#ece6d2">${moNum}월 복귀 신청</b> — '활동' 선택 시 순번 부여. 26일 <b style="color:#ece6d2">남은 자리를 순번대로 배정</b>. 회비는 확정 후.`)
          : _cn(`<b style="color:#ece6d2">${moNum}월 자리 확인</b> — 25일까지 '활동' + 회비 납부 시 자리 유지.`)) :
      myCapSt==='kept' ? (isDuesConfirmed(dMonth, me) ? _cn(`${moNum}월 자리 확정 완료.`)
          : capInfo.paid.has(me) ? _cn(`${moNum}월 확인·납부 완료 — <b style="color:#ece6d2">입금 확인 후 확정</b>.`)
          : _cn(`${moNum}월 자리 확인됨 — <b style="color:#ece6d2">25일까지 납부</b> 시 확정.`)) :
      myCapSt==='queue' ? _cn(`복귀 신청 완료 — 순번 <b style="color:#ece6d2">${(capInfo.retRank&&capInfo.retRank[me])||1}번</b>. 26일 순번대로 배정, 확정 후 <b style="color:#ece6d2">말일까지 입금</b>.`) : '';
    // 전체 정원 카운트는 홈에서 노출하지 않는다(2026-08-15 총괄 결정) — 회원에게 필요한 건 자기 상태·순번뿐이고,
    // v3 기준(입금확인 완료) 카운트는 신청 창 중엔 낮게 보여 오해만 부른다. 운영진은 회비판 현황판에서 본다.
    // 이번 달 할 일이 다 끝났으면(활동 + 납부 + 입금확인) 상태 두 줄을 통째로 감춘다 — 볼 것도 누를 것도 없음.
    // 15일부터 다음 달 신청 토글이 뜨면 자연히 다시 나타난다.
    // 미납·확인대기·휴면은 계속 노출한다(각각 조치·상태 확인이 필요하다).
    const _allDone = !confirmPhase && !dormStatus && myPaid && myConfd;
    const statusHtml = _allDone ? '' : `${(confirmPhase && !_capRes)
        ? `${capApplies ? capNote : (dormStatus ? `<div style="font-size:12px;color:var(--muted);line-height:1.6;margin-bottom:6px"><b style="color:#ece6d2">${moNum}월 복귀 여부</b> — 복귀는 '활동', 계속 쉬면 '휴면'.</div>` : '')}<div class="pc-stat"><span class="lbl">${moNum}월</span><span class="act-toggle"><button class="${capActOn?'on':''}" onclick="capSetNext(${me},'${dMonth}',false)">활동</button><button class="${capDorOn?'on':''}" onclick="capSetNext(${me},'${dMonth}',true)">휴면</button></span></div>`
        : `<div class="pc-stat"><span class="lbl">${moNum}월</span><span class="pc-badge ${dormStatus?'neutral':'done'}">${_capRes?(dormStatus?'휴면 확정':'활동 확정'):(dormStatus?'휴면 중':'활동 중')}</span></div>`}
      ${(capApplies ? myCapSt!=='dormant' : !dormStatus)
        ? `<div class="pc-stat"><span class="lbl">${moNum}월 회비${myConfd?' <span style="color:var(--win);font-weight:800;font-size:11px;margin-left:2px">✓ 입금확인</span>':(myPaid?'':' <span class="mini-dot"></span>')}</span>${myConfd
            ? `<button class="pc-badge done" style="border:none;font-family:inherit;cursor:pointer" onclick="toast('입금 확인이 끝난 회비예요 — 변경은 운영진에게 문의해 주세요')">납부 완료</button>`
            : `<span class="act-toggle dues"><button class="paid ${myPaid?'on':''}" onclick="homeSetDue(${me},'${dMonth}',true)">납부</button><button class="unpaid ${!myPaid?'on':''}" onclick="homeSetDue(${me},'${dMonth}',false)">미납</button></span>`}</div>`
        : ''}`;
    const respondHtml = targetSess ? (
      targetBlockedDorm
        ? `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)"><div style="font-size:12px;color:var(--muted);line-height:1.6;margin-bottom:9px">이번 달 휴면이에요. 게스트로 참여하려면 일정에서 신청할 수 있어요.</div><button class="btn accent" style="width:100%" onclick="openAtt('${targetSess.id}')">게스트로 신청 →</button></div>`
      : targetCapBlk
        ? `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)"><div style="font-size:11px;color:var(--muted);font-weight:800;letter-spacing:.04em;margin-bottom:9px">${sessLabel} 참석</div><div style="font-size:12px;color:var(--muted);line-height:1.6">${capBlockMsg('cap-'+targetCapBlk, targetSessMonth)}</div></div>`
      : targetBlockedDues
        ? `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)"><div style="font-size:11px;color:var(--muted);font-weight:800;letter-spacing:.04em;margin-bottom:9px">${sessLabel} 참석</div><div style="font-size:12px;color:var(--muted);line-height:1.6;margin-bottom:9px">${targetMoNum}월 회비를 납부해야 이 세션에 참석 신청할 수 있어요.</div><button class="btn accent" style="width:100%" onclick="switchTab('dues')">회비 납부하러 가기</button></div>`
        : `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)"><div style="font-size:11px;color:var(--muted);font-weight:800;letter-spacing:.04em;margin-bottom:9px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${sessLabel} 참석</div><div style="display:flex;gap:6px">${qbtn('yes','참석','var(--win)','var(--cream)')}${qbtn('no','불참','var(--alert)','var(--cream)')}${maybeOff(targetSess) ? '' : qbtn('maybe','미정','var(--accent)','var(--bg)')}</div></div>`) : '';
    const upcomingHtml = myYes.length ? `<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)"><div style="font-size:11px;color:var(--muted);font-weight:800;letter-spacing:.04em;margin-bottom:4px">참석 예정 ${myYes.length}개</div>${myYes.map(s => `<div style="padding:5px 0;font-size:13px;color:var(--cream)"><div style="display:flex;align-items:center;gap:8px"><span style="color:var(--cream);font-size:7px;opacity:.7">●</span><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(sessChipLabel(s))}</span><span style="margin-left:auto;flex-shrink:0;color:var(--muted);font-size:12px">${s.allDay?'하루 종일':(esc((s.time||'').slice(0,5))+(s.endTime?'–'+esc(s.endTime.slice(0,5)):''))}</span></div>${s.place ? `<div style="margin-left:17px;color:var(--muted);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.place)}</div>` : ''}</div>`).join('')}</div>` : '';
    const pendingHtml = pending.length ? `<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)"><button onclick="openAtt('${pending[0].id}')" style="width:100%;text-align:left;cursor:pointer;font-family:inherit;border:none;background:transparent;padding:0;display:flex;align-items:center;justify-content:space-between;gap:10px"><span style="font-size:13px;font-weight:600;color:#ece6d2">미응답한 일정 ${pending.length}개</span><span style="font-size:12px;font-weight:800;color:var(--accent)">응답하기 →</span></button></div>` : '';
    const profileHtml = myProfile
        ? `${(myProfile.bio||'').trim()?`<div class="pf-bio">"${esc(myProfile.bio.trim())}"</div>`:''}${profileSkillsHtml(myProfile)}`
        : '';
    // 카드 ① 신원 + 스킬
    const miniHtml = memberStatsHtml(myStats);   // 멤버 카드와 동일 지표·마크업
    dash += `<div class="card" style="padding:16px;margin-bottom:12px">
      <div style="display:flex;align-items:center;gap:14px">
        <div class="pc-jersey" style="font-size:38px">${jersey}</div>
        <div style="min-width:0;flex:1"><div class="pc-name" style="margin:0">${esc(meName())}${(myProfile&&myProfile.pos)?` <span class="pf-chip pos" style="font-size:10px;font-weight:800;padding:1px 6px;border-radius:5px;vertical-align:middle">${esc(posLabel(myProfile.pos))}</span>`:''}${myWins.map(t=>` <span class="win-badge ${t==='MVP'?'mvp':t==='TX'?'tx':'grow'}">${t}</span>`).join('')}${teamPill}</div></div>
        <button class="pf-edit-link" style="flex-shrink:0;align-self:flex-start" onclick="openMemberCard(${me}, true)">${myProfile?'수정':'만들기'}</button>
      </div>
      ${profileHtml}
      ${miniHtml}
    </div>`;
    // 카드 ② 현황(상태 · 참석예정 · 미확정) — 뱃지·투표 카드보다 아래에 배치(2026-08-26 총괄: "일정 위로")
    const _c2 = [ statusHtml ? `<div class="pc-right">${statusHtml}</div>` : '', respondHtml, upcomingHtml, pendingHtml ].filter(Boolean);
    if (_c2.length) dash2 = `<div class="card home-c2" style="padding:16px;margin-bottom:12px">${_c2.join('')}</div>`;
  }

  const sessCards = sessions.map((s,i)=>{
    const c = cnt(s);
    return `
    <div class="session-card">
      ${s.label?`<div class="lbl">${esc(s.label)}</div>`:''}
      <div class="when">${fmtSessionDate(s.date, s.time, s.endTime, s.allDay, s.endDate)}</div>
      <div class="where">${sessPlaceHtml(s)}</div>
      <div class="att-mini">
        ${isAdmin()
          ? `<span><b>${c.yes+guestCountOf(s.id)}</b> 참석${guestCountOf(s.id)?` <span style="opacity:.7;font-size:.9em">(게스트 ${guestCountOf(s.id)})</span>`:''}</span><span><b>${c.no}</b> 불참</span>${maybeOff(s) ? '' : `<span><b>${c.maybe}</b> 미정</span>`}<span style="opacity:.6">응답 ${c.responded}/${c.total}</span>`
          : `<span><b>${c.yes+guestCountOf(s.id)}</b> 참석${guestCountOf(s.id)?` <span style="opacity:.7;font-size:.9em">(게스트 ${guestCountOf(s.id)})</span>`:''}</span>${maybeOff(s) ? '' : `<span><b>${c.maybe}</b> 미정</span>`}`}
        <span style="margin-left:auto"><a href="#" onclick="openAtt('${s.id}');return false;" style="color:var(--bg);text-decoration:underline">참석 체크 →</a></span>
      </div>
    </div>`;
  });

  const uniHome = '';   // 유니폼 사이즈 카드 — 주문 확정·조사 종료로 홈 노출 중단(2026-08-15). 기록은 총괄 더보기에서.
  // 투표 기간(25일~말일)이면 홈에 투표 카드 표시
  let voteHome = '';
  if (meActive && me != null && isVotingOpen() && votingMembers(potmMonth()).some(m=>m.id===me)) {
    let voted = false;
    try { const mo=potmMonth(); const [vm,vg]=await Promise.all([fetchVotes(mo,'mvp'),fetchVotes(mo,'growth')]); voted = vm.some(v=>v.voter_id===me) && vg.some(v=>v.voter_id===me); } catch(e){}
    const vmoNum = parseInt(potmMonth().split('-')[1]);
    voteHome = `<button class="card" style="width:100%;box-sizing:border-box;padding:14px 16px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer;font-family:inherit;text-align:left" onclick="switchTab('potm')">
      <span style="min-width:0"><span style="display:block;font-size:14px;font-weight:800;color:#ece6d2">${vmoNum}월 이달의 선수 투표${voted?'':' <span style="font-size:11px;color:var(--alert);font-weight:800">진행중</span>'}</span><span style="display:block;font-size:12px;color:${voted?'var(--muted)':'var(--accent)'};margin-top:2px">${voted?'투표 완료 · 결과는 종료 후 공개':'MVP·성장·감사 세 부문을 뽑아 주세요'}</span></span>
      <span style="font-size:12px;font-weight:800;color:var(--accent);white-space:nowrap">${voted?'확인':'투표'} →</span>
    </button>`;
  }
  const _lgM = squadMonth();   // 시즌 배너 기준월 — 마지막 정기 세션이 지나면 다음 달 시즌으로 (2026-08-31 총괄)
  const _lgNow = isLeague(_lgM);
  const _lgMoN = parseInt(_lgM.split('-')[1], 10);
  const _lgD = _lgNow ? leagueData(_lgM) : {};
  const _lgMy = (_lgNow && me != null) ? leagueTeamOf(_lgM, me) : null;
  const _lgCaps = (_lgD.captains||[]).map(id => { const p = ROSTER.find(x=>x.id===id); return p ? p.name : null; }).filter(Boolean);
  const _lgRes = (_lgD.match && _lgD.match.result) ? _lgD.match.result : null;
  const _lgTxt = _lgNow
    ? `${_lgMoN}월은 <b>팀 리그</b> · 21–23시${_lgMy?` · 내 팀 <b>${_lgMy}</b>`:''}${_lgRes?` · 매치 <b>${lgScoreText(_lgD.match)}</b>`:''}`
    : `${_lgMoN}월은 <b>일반 경기</b> · 21–23시`;
  const seasonBanner = `<div style="display:flex;align-items:center;gap:9px;padding:10px 14px;margin-bottom:12px;border-radius:12px;background:${_lgNow?'rgba(224,165,48,.12)':'transparent'};border:1px solid ${_lgNow?'var(--gold)':'var(--line)'}">
      <span style="flex-shrink:0;font-size:11px;font-weight:800;letter-spacing:.04em;padding:3px 9px;border-radius:999px;background:${_lgNow?'var(--gold)':'var(--muted)'};color:${_lgNow?'var(--bg)':'#0d1420'}">${_lgNow?'팀 리그':'일반'}</span>
      <span style="font-size:12.5px;color:var(--cream);line-height:1.4">${_lgTxt}</span>
      ${_lgNow?`<button onclick="showLeagueInfo()" aria-label="팀 리그 안내" style="flex-shrink:0;margin-left:auto;width:19px;height:19px;border-radius:50%;border:1px solid var(--gold);background:transparent;color:var(--gold);font-size:11px;font-weight:800;line-height:1;cursor:pointer;padding:0;font-family:inherit">?</button>`:''}
    </div>`;
  // 매치데이 스코어 입력 — 리그 달 세션 당일부터 3일 동안, 총괄에게만 (2026-11-26 총괄)
  let lgScoreHome = '';
  if (isAdmin() && _lgNow && ((_lgD.white||[]).length && (_lgD.black||[]).length)) {
    try {
      const _t = todayStr(), _d3 = new Date(); _d3.setDate(_d3.getDate() - 3);
      const _from = `${_d3.getFullYear()}-${String(_d3.getMonth()+1).padStart(2,'0')}-${String(_d3.getDate()).padStart(2,'0')}`;
      const _md = (await getSessions()).filter(s => s.date && s.date.startsWith(_lgM) && s.date <= _t && s.date >= _from).map(s => s.date).sort().pop();
      if (_md) {
        const _mt = _lgD.match || null;
        lgScoreHome = `<div class="card" style="padding:14px 16px;margin-bottom:12px">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><b style="font-size:14px;color:#ece6d2">${_lgMoN}월 매치 스코어</b><span style="font-size:12px;color:var(--muted)">${_md.slice(5).replace('-','/')} 매치 · 총괄만 보여요</span></div>
          ${_mt && _mt.white != null ? `<div style="font-size:12px;color:var(--muted);margin-top:4px">저장됨: ${lgScoreText(_mt)}</div>` : ''}
          ${lgScoreForm(_lgM, 'hmScore', _mt, _md)}
        </div>`;
      }
    } catch(e){}
  }
  let lgApplyHome = '';
  const _lgNext = statusMonth();
  if (isLeague(_lgNext) && dormFeatureOn() && new Date().getDate() >= 15 && meActive) {
    const dN = leagueData(_lgNext);
    if ((dN.captains||[]).length < 2) {
      const apps = dN.applicants || [];
      const mineApp = apps.some(a => a.id === me);
      const nmN = parseInt(_lgNext.split('-')[1], 10);
      // 지원자 이름은 운영진·일반 관리자에게만 (2026-08-15, 홍순인 등 스태프 열람용)
      const appNames = (isAdmin() || isSubAdmin()) && apps.length
        ? ' · ' + apps.slice().sort((a,b)=>(a.at||0)-(b.at||0)).map(a=>{const p=ROSTER.find(x=>x.id===a.id);return p?esc(p.name):'#'+a.id;}).join(', ')
        : '';
      // 서브 텍스트 최소화(2026-08-15 총괄) — 설명문 없이 지원 수(+관리자에겐 이름)만. 내용 없으면 한 줄 카드.
      const _sub = [apps.length ? `지원 ${apps.length}명` : '', appNames.replace(/^ · /,''), mineApp ? '지원 완료' : ''].filter(Boolean).join(' · ');
      const _ro = dN.runoff;
      if (_ro && _ro.open && (_ro.cands||[]).length === 2) {
        // 감독 결선 투표 (2026-08-30 총괄) — 동률 후보 2명 중 1인 1표, 집계는 총괄에게만
        const _rnm = id => (ROSTER.find(x=>x.id===Number(id))||{}).name || '';
        const _rv = _ro.votes || [];
        const _myV = _rv.find(v => v.by === me);
        const _rc = {}; _rv.forEach(v => { _rc[v.to] = (_rc[v.to]||0) + 1; });
        const _aggR = isAdmin()
          ? _ro.cands.map(c => `${esc(_rnm(c))} ${_rc[c]||0}`).join(' · ') + ` · 총 ${_rv.length}표`
          : '';
        const _dlR = _ro.deadline || 0;
        const _overR = !!_dlR && Date.now() >= _dlR;
        if (_overR) {
          // 마감 후 — 결과를 모두에게 노출 (감독 확정 전까지)
          const _resC = _ro.cands.slice().sort((a,b)=>(_rc[b]||0)-(_rc[a]||0));
          const _resTxt = _resC.map(c => `${esc(_rnm(c))} <b style="color:#ece6d2">${_rc[c]||0}표</b>`).join(' · ');
          lgApplyHome = `<div class="card" style="padding:14px 16px;margin-bottom:12px">
            <div style="font-size:14px;font-weight:800;color:#ece6d2">${nmN}월 감독 결선 결과</div>
            <div style="font-size:12px;color:var(--muted);margin-top:6px">${_resTxt} · 총 ${_rv.length}표 · 투표 마감</div>
          </div>`;
        } else {
        const _dlD = _dlR ? new Date(_dlR) : null;
        const _dlTxt = _dlD ? `~${_dlD.getMonth()+1}/${_dlD.getDate()} ${_dlD.getHours()}시` : '';
        const _subR = [_aggR, _myV ? `내 투표 ${esc(_rnm(_myV.to))}` : '', _dlTxt].filter(Boolean).join(' · ');
        const _canV = isDuesConfirmed(_lgNext, me);
        lgApplyHome = `<div class="card" style="padding:14px 16px;margin-bottom:12px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
            <span style="min-width:0;font-size:14px;font-weight:800;color:#ece6d2">${nmN}월 감독 결선 투표</span>
            ${_canV ? `<span style="display:flex;gap:6px;flex-shrink:0">${_ro.cands.map(c =>
              `<button class="btn ${_myV && _myV.to === c ? 'accent' : 'ghost'} sm" onclick="leagueRunoffVote(${c})">${esc(_rnm(c))}</button>`).join('')}</span>` : ''}
          </div>
          ${_subR ? `<div style="font-size:12px;color:var(--muted);margin-top:6px">${_subR}</div>` : ''}
        </div>`;
        }
      } else if (!apps.length) {
        // 지원자가 없으면 추천제 (2026-08-16 총괄) — 확정(입금확인) 회원이 감독을 추천
        const recs = dN.recs || [];
        const cnt = {}; recs.forEach(r => { cnt[r.to] = (cnt[r.to]||0) + 1; });
        const _nm = id => (ROSTER.find(x=>x.id===Number(id))||{}).name || '';
        // 추천 현황은 총괄에게만 (2026-08-16) — 일반 회원·관리자에겐 집계 미노출, 본인 추천만 표시
        const recAgg = isAdmin()
          ? (()=>{ const T = lgRecTally(_lgNext); return `참여 ${T.voted.size}/${T.pool.length} · ` + T.ranked.slice(0,3).map(x=>`${esc(_nm(x.id))} ${x.total}`).join(' · '); })()
          : '';
        const myRecH = recs.find(r => r.by === me);
        const _sub2 = [recAgg, myRecH ? `내 추천 ${esc(_nm(myRecH.to))}` : ''].filter(Boolean).join(' · ');
        const canRec = isDuesConfirmed(_lgNext, me);
        lgApplyHome = `<div class="card" style="padding:14px 16px;margin-bottom:12px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
            <span style="min-width:0;font-size:14px;font-weight:800;color:#ece6d2">${nmN}월 팀 리그 감독</span>
            <span style="display:flex;gap:6px;flex-shrink:0">
              <button class="btn ghost sm" onclick="leagueApply()">지원</button>
              ${canRec ? `<button class="btn accent sm" onclick="showLeagueRec()">추천</button>` : ''}
            </span>
          </div>
          ${_sub2 ? `<div style="font-size:12px;color:var(--muted);margin-top:6px">${_sub2}</div>` : ''}
        </div>`;
      } else {
      lgApplyHome = `<button class="card" style="width:100%;box-sizing:border-box;padding:14px 16px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer;font-family:inherit;text-align:left" onclick="leagueApply()">
        <span style="min-width:0"><span style="display:block;font-size:14px;font-weight:800;color:#ece6d2">${nmN}월 팀 리그 감독 지원</span>${_sub?`<span style="display:block;font-size:12px;color:var(--muted);margin-top:2px">${_sub}</span>`:''}</span>
        <span style="font-size:12px;font-weight:800;color:var(--accent);white-space:nowrap">${mineApp?'지원 취소':'지원하기'} →</span>
      </button>`;
      }
    }
  }
  // 홈 미니 뱃지 스트립 — 아이콘 한 줄, 탭하면 내 정보로 (2026-08-26 총괄)
  let badgeHome = '';
  try {
    const _bm = getMe();
    if (_bm != null) {
      const _btb = await tbForStats();
      const _btp = (_btb && _btb.players || []).find(x => x.id === _bm);
      if (_btp) {
        const b = await badgeComputeFull(_btp, _btb);
        const icons = BADGE_DEFS.map(([k,,,svg]) => { const s = b[k]||{n:0,need:1};
          return `<svg class="bsvg" viewBox="0 0 48 48" width="30" height="30" style="${s.n>=s.need?'':'filter:grayscale(1);opacity:.25'}">${svg}</svg>`; }).join('');
        badgeHome = `<button class="card" style="width:100%;box-sizing:border-box;padding:10px 14px;margin-bottom:12px;display:flex;align-items:center;gap:10px;cursor:pointer;font-family:inherit;border:none;text-align:left" onclick="showMyBadges()">
          <span style="flex-shrink:0;font-size:12px;font-weight:800;color:var(--coffee)">${b.year} 뱃지</span>
          <span style="display:flex;gap:3px;flex:1;justify-content:flex-end">${icons}</span>
        </button>`;
      }
    }
  } catch(e){}
  // 회원증은 홈에 두지 않는다 — 제휴가 아직 확정 전이라 노출 최소화, 더보기 > 설정에만 둔다 (2026-09-18 총괄)
  let html = (typeof wrapHomeBanner === 'function' ? wrapHomeBanner() : '') + seasonBanner + lgScoreHome + lgApplyHome + dash + badgeHome + voteHome + dash2 + uniHome + `<div class="section-title">다가오는 매치</div>`;
  html += sessions.length > 1
    ? `<div class="sess-carousel" id="sessCarousel" onscroll="updateSessDots()">${sessCards.join('')}</div>
       <div class="sess-dots">
         <span class="sess-count" id="sessCount">1 / ${sessions.length}</span>
         <span id="sessDots">${sessions.map((_,i)=>`<span class="sdot ${i===0?'on':''}"></span>`).join('')}</span>
       </div>`
    : sessCards.join('');

  const vnotices = notices.filter(noticeVisible);
  if (vnotices.length > 0) {
    html += `<div class="section-title">공지사항</div>`;
    html += vnotices.map(n => {
      const hasBody = !!(n.body && String(n.body).trim());
      const link = n.link || '';
      if (link) {
        // 링크 공지: 클릭 시 이동(아코디언 대신). 본문 있으면 그냥 보여줌.
        return `<div class="notice ${n.pinned?'pinned':''} has-link" onclick="noticeGo('${esc(link)}')">
          <div class="n-top">
            <div class="n-title">${n.pinned?'<span class="pin-tag">고정</span>':''}${esc(n.title)}</div>
            <div class="n-date">${noticeWhenLabel(n)}</div>
          </div>
          ${hasBody?`<div class="n-body" style="display:block">${linkify(n.body)}</div>`:''}
        </div>`;
      }
      return `<div class="notice ${n.pinned?'pinned':''}${hasBody?' has-body':''}">
        <div class="n-top"${hasBody?` onclick="this.parentNode.classList.toggle('open')"`:''}>
          <div class="n-title">${n.pinned?'<span class="pin-tag">고정</span>':''}${esc(n.title)}</div>
          <div class="n-date">${noticeWhenLabel(n)}</div>
        </div>
        ${hasBody?`<div class="n-body">${linkify(n.body)}</div>`:''}
      </div>`;
    }).join('');
  }

  el.innerHTML = html;
}

/* ===== 팀 현황(팀빌더 명단 연동) — 서브 페이지 ===== */
let squadFilter = 'active';   // 멤버 현황 필터: active(활동)/dormant(휴면)/staff(운영진)
let _squadGroups = null;
function setSquadFilter(f){
  squadFilter = f;
  const b = document.getElementById('squadListBody'); if (b && _squadGroups) b.innerHTML = _squadGroups[f] || '';
  document.querySelectorAll('#squadContent .att-counts .att-cnt').forEach(c=>c.classList.toggle('sel', c.dataset.sf===f));
}
async function renderSquad() {
  const el = document.getElementById('squadContent');
  if (!el.innerHTML.trim()) el.innerHTML = `<div class="empty">불러오는 중...</div>`;
  let tb = null;
  try { tb = await tbForStats(); } catch(e) {}   // 캐시를 채워 카드 클릭 시 지표가 바로 뜨게
  const month = squadMonth();   // 이번 달 마지막 수요일이 지나면 다음 달 명단
  // 가입일이 이 달보다 뒤인 멤버(다음 달 가입 예정)는 이 달 명단에서 제외
  const [_sqY, _sqM] = month.split('-').map(Number);
  const _sqEnd = new Date(_sqY, _sqM, 0);
  const players = (tb && Array.isArray(tb.players) ? tb.players : [])
    .filter(p => (p.status||'active') !== 'former')
    .filter(p => !p.joinDate || new Date(p.joinDate) <= _sqEnd);
  if (!players.length) { el.innerHTML = `<div class="section-title">팀 현황</div><div class="card"><div class="empty">명단을 불러오지 못했어요.</div></div>`; return; }
  // ⚠️ 휴면 판정은 반드시 정본(isDormantFor)을 쓴다. 예전엔 여기서 status/dormantMonths만 보는 자체 판정을
  //    써서, 영구 휴면(status:'dormant') 회원이 홈에서 그 달을 '활동'으로 되돌려도(activeMonths 기록)
  //    팀 현황에서는 계속 휴면 칸에 남았다. 회비·참석·랭킹은 정본을 쓰므로 화면끼리 서로 어긋났다.
  const isDorm = p => isDormantFor(p, month);
  const active = [], friends = [], dormant = [];
  // 친구(friends)는 휴면 판정 대상이 아니다 — 먼저 걸러낸다.
  // (정원제 확정 이후 isDormantFor는 result.active 기준인데 친구는 애초에 그 목록에 없어서, 순서를 안 지키면 휴면으로 밀린다)
  players.forEach(p => {
    if (p.status === 'friends') { friends.push(p); return; }
    isDorm(p) ? dormant.push(p) : active.push(p);
  });
  const sortJ = (a,b) => ((a.jersey==null?999:a.jersey) - (b.jersey==null?999:b.jersey)) || a.name.localeCompare(b.name,'ko');
  [active, friends, dormant].forEach(g => g.sort(sortJ));
  let profMap = {};
  try { profMap = (await fetchSettings()).profiles || {}; } catch(e) {}
  const hasProfile = id => !!profMap[id];
  const w = await getPrevWinners();
  const chip = p => {
    const rc = '';   // 역할 색 구분 제거
    const sk = hasProfile(p.id) ? ' has-skill' : '';
    // 수상은 글자 대신 작은 아이콘(왕관=MVP · 위화살표=성장 · 하트=감사 · 새싹=신규) — 칩이 좁아 글자 뱃지는 이름을 밀었다(2026-10-03 총괄)
    const wb = `${isNewMember(p, month)?SQ_ICON.new:''}${(w.mvp||[]).includes(p.id)?SQ_ICON.mvp:''}${(w.growth||[]).includes(p.id)?SQ_ICON.grow:''}${(w.thanks||[]).includes(p.id)?SQ_ICON.tx:''}`;
    // 수상 뱃지는 오른편에 '세로로 쌓아서' — 2열 그리드(폰에서 칩 폭 ~170px)에서 MVP+성장 두 개가 가로로 붙으면 이름이 '김…'으로 잘렸다(2026-10-02 총괄, 김균원)
    return `<button class="sq-chip${rc}${sk}" onclick="openMemberCard(${p.id})"><span class="sq-no">${p.jersey!=null?p.jersey:'–'}</span><span class="sq-nm">${esc(p.name)}</span>${wb?`<span class="sq-wb">${wb}</span>`:''}<span class="sq-dot" title="${hasProfile(p.id)?'프로필 있음':'프로필 없음'}"></span></button>`;
  };
  const staff = players.filter(p => (MEMBER_ROLES[p.name]||{}).type==='admin').sort(sortJ);   // 운영진 = admin 역할만(김균원·조은애·김이연 제외)
  const gridOf = (arr, dim) => arr.length ? `<div class="sq-grid${dim?' dim':''}">${arr.map(chip).join('')}</div>` : '<div class="empty" style="font-size:13px;padding:20px 0;text-align:center">해당 인원이 없어요.</div>';
  // 리그 달 팀 배정이 있으면 활동 명단을 BLACK·WHITE로 나눠서 노출 (2026-08-31 총괄)
  let activeHtml = gridOf(active, false);
  const _lgSq = isLeague(month) ? leagueData(month) : {};
  if (((_lgSq.white||[]).length + (_lgSq.black||[]).length) > 0) {
    const _caps = _lgSq.captains || [];
    const capFirst = (a,b) => (_caps.includes(b.id)?1:0) - (_caps.includes(a.id)?1:0) || sortJ(a,b);
    const inB = active.filter(p => (_lgSq.black||[]).includes(p.id)).sort(capFirst);
    const inW = active.filter(p => (_lgSq.white||[]).includes(p.id)).sort(capFirst);
    const rest = active.filter(p => !inB.includes(p) && !inW.includes(p));
    // 감독은 각 팀 맨 위 + 감독 뱃지 (2026-08-31 총괄)
    const chipT = p => _caps.includes(p.id)
      ? chip(p).replace('<span class="sq-dot"', '<span class="win-badge" style="flex-shrink:0;background:var(--gold);color:#23180a">감독</span><span class="sq-dot"')
      : chip(p);
    // 한 페이지 좌우 배치: 왼쪽 BLACK · 오른쪽 WHITE (2026-08-31 총괄)
    const col = (title, sw, arr) => `<div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:6px;margin:0 0 8px">
          <span style="width:11px;height:11px;border-radius:3px;background:${sw};border:1px solid var(--line);display:inline-block;flex-shrink:0"></span>
          <b style="font-size:12.5px;color:#ece6d2;letter-spacing:.03em">${title} <span style="color:var(--muted);font-weight:600">${arr.length}</span></b>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px">${arr.map(chipT).join('')}</div>
      </div>`;
    activeHtml = `<div style="display:flex;gap:10px;align-items:flex-start">${col('BLACK', '#20242b', inB)}${col('WHITE', '#f2efe6', inW)}</div>`
      + (rest.length ? `<div style="margin-top:16px"><b style="font-size:12.5px;color:#ece6d2">미배정 <span style="color:var(--muted);font-weight:600">${rest.length}</span></b><div style="margin-top:8px">${gridOf(rest, false)}</div></div>` : '');
  }
  _squadGroups = { active: activeHtml, dormant: gridOf(dormant,true), staff: gridOf(staff,false) };
  if (!['active','dormant','staff'].includes(squadFilter)) squadFilter = 'active';
  const _nextView = month !== nowMonthStr();   // 마지막 세션이 끝나 다음 달을 미리 보는 중
  el.innerHTML = `<div class="section-title">${potmMonthLabel(month)} 팀 현황${_nextView ? ` <span style="font-size:11px;font-weight:800;color:var(--muted);letter-spacing:.02em">다음 달</span>` : ''}</div>
    ${_nextView ? `<div style="font-size:12px;color:var(--muted);margin:0 2px 8px;line-height:1.5">이번 달 마지막 경기가 끝나 <b style="color:#ece6d2">다음 달 명단</b>을 보여드려요. 활동·휴면은 홈에서 바꿀 수 있어요.</div>` : ''}
    <div class="att-counts" style="margin:6px 0 8px">
      <div class="att-cnt yes ${squadFilter==='active'?'sel':''}" data-sf="active" onclick="setSquadFilter('active')"><div class="num">${active.length}</div><div class="cap">활동</div></div>
      <div class="att-cnt none ${squadFilter==='dormant'?'sel':''}" data-sf="dormant" onclick="setSquadFilter('dormant')"><div class="num">${dormant.length}</div><div class="cap">휴면</div></div>
      <div class="att-cnt ${squadFilter==='staff'?'sel':''}" data-sf="staff" onclick="setSquadFilter('staff')"><div class="num">${staff.length}</div><div class="cap">운영진</div></div>
    </div>
    <div style="font-size:11px;color:var(--muted);margin:0 2px 10px;display:flex;align-items:center;gap:5px">
      <span style="width:8px;height:8px;border-radius:50%;background:var(--green);display:inline-block"></span>스킬 입력
      <span style="width:8px;height:8px;border-radius:50%;border:1.5px solid var(--muted);box-sizing:border-box;display:inline-block;margin-left:8px"></span>미입력
    </div>
    <div class="sq-legend">${SQ_ICON.mvp}MVP ${SQ_ICON.grow}성장 ${SQ_ICON.tx}감사 ${SQ_ICON.new}신규(3개월)</div>
    <div id="squadListBody">${_squadGroups[squadFilter]}</div>`;
}

/* ===== 멤버 지표 6종 (가입월·함께한 기간·참여 세션·전체 출석률·최근 3개월·승률) =====
   홈 '내 프로필'과 멤버 현황 카드가 같은 산식·같은 마크업을 쓰도록 공용화.
   팀빌더 블롭은 크니까 60초 캐시 — 멤버를 연달아 눌러도 매번 재조회하지 않는다. */
let _tbStats = null, _tbStatsAt = 0;
async function tbForStats(){
  if (_tbStats && (Date.now() - _tbStatsAt) < 60000) return _tbStats;
  const tb = await fetchTeamBuilder();
  if (tb) { _tbStats = tb; _tbStatsAt = Date.now(); }
  return tb;
}
/* ===== 뱃지 제도 (2026-08-26 총괄) — 매년 1/1 리셋, 팀빌더 세션 기록 기반 자동 계산 =====
   여름(7~8월 3회+) · 겨울(1월+12월 3회+) · 팀 리그(리그 달 3·5·9·11 풋살 3회+, 2026년부터) ·
   축구(축구 세션 1회+) · 회식(회식 세션 1회+) · 싸커피 데이(메모/라벨에 '데이' 포함 세션 1회+) */
function badgeCompute(tp, tb){
  const Y = new Date().getFullYear();
  const S = (tb && tb.sessions || []).filter(s => s.date && s.date.startsWith(String(Y)));
  const att = s => Array.isArray(s.attendees) && s.attendees.includes(tp.id);
  const mo = s => Number(s.date.slice(5,7));
  const dts = f => S.filter(s => f(s) && att(s)).map(s => s.date).sort();
  // 획득 시점(at) = 필요 횟수를 채운 세션 날짜 — 종 알림에 쓴다 (2026-08-31 총괄)
  const mk = (arr, need) => ({ n: arr.length, need, at: arr.length >= need ? new Date(arr[need-1] + 'T12:00:00').getTime() : 0 });
  // 겨울 시즌은 해를 넘긴다 — Y년 겨울 = (Y-1)년 12월 + Y년 1월 (2026-08-26 총괄)
  const winterD = (tb && tb.sessions || []).filter(s => s.date && (s.date.startsWith(`${Y-1}-12`) || s.date.startsWith(`${Y}-01`)) && att(s)).map(s => s.date).sort();
  return { year: Y,
    summer: mk(dts(s => mo(s)===7 || mo(s)===8), 3),
    winter: mk(winterD, 3),
    league: mk(Y >= 2026 ? dts(s => [3,5,9,11].includes(mo(s)) && (s.type||'풋살')==='풋살') : [], 3),
    soccer: mk(dts(s => s.type==='축구'), 1),
    dinner: mk(dts(s => s.type==='회식'), 1),
    outing: mk(dts(s => s.type==='야유회'), 1),
    day:    mk(dts(s => { const t = ((s.notes||'')+' '+(s.label||'')+' '+(s.type||'')).replace(/\s/g,''); return t.includes('싸커피데이'); }), 1) };
}
// 카풀 드라이버 뱃지 — 그 해 운전 5회 이상. 등록 이름이 "희범"처럼 이름만인 경우가 많아
// 전체 이름 + 성 뺀 이름 두 가지로 합산한다(닉네임 등록은 매칭 불가).
const DRIVER_ALIAS = { '방판맨': '최승호', '카쩨쥔장': '한승재' };   // 카풀 닉네임 → 멤버 이름 (총괄 확인)
let _ridesBadgeCache = { at:0, by:{}, dts:{} };
async function ridesDriverCounts(){
  if (Date.now() - _ridesBadgeCache.at < 60000) return _ridesBadgeCache;
  let rides = []; try { rides = await fetchRides(); } catch(e){}
  const Y = String(new Date().getFullYear());
  const by = {}, dts = {};
  rides.forEach(r => { if ((r.date||'').slice(0,4)!==Y) return; let dv=(r.driver||'').trim(); dv=DRIVER_ALIAS[dv]||dv; if (dv){ by[dv]=(by[dv]||0)+1; (dts[dv]=dts[dv]||[]).push(r.date); } });
  _ridesBadgeCache = { at:Date.now(), by, dts };
  return _ridesBadgeCache;
}
async function badgeComputeFull(tp, tb){
  const b = badgeCompute(tp, tb);
  try {
    const { by, dts } = await ridesDriverCounts();
    const given = tp.name.length >= 2 ? tp.name.slice(1) : tp.name;
    const n = (by[tp.name]||0) + (given!==tp.name ? (by[given]||0) : 0);
    const dd = [ ...(dts[tp.name]||[]), ...(given!==tp.name ? (dts[given]||[]) : []) ].sort();
    b.driver = { n, need: 5, at: n >= 5 && dd[4] ? new Date(dd[4] + 'T12:00:00').getTime() : 0 };
  } catch(e){ b.driver = { n: 0, need: 5, at: 0 }; }
  return b;
}
const BADGE_DEFS = [
  ['summer','여름','여름 시즌(7~8월) 3회 이상 참여',
   `<circle cx="24" cy="24" r="22" fill="#FFE8B0"/><circle cx="15.5" cy="13.5" r="7" fill="#F7C948" opacity=".35"/><circle cx="15.5" cy="13.5" r="4.8" fill="#F0A34B"/><circle cx="14.2" cy="12.2" r="1.3" fill="#FBE3A9"/><path d="M31.5 13.5 q2 -2.2 4 0 M35.5 13.5 q2 -2.2 4 0" fill="none" stroke="#9C8767" stroke-width="1.4" stroke-linecap="round"/><path d="M3.15 31 Q9 29 14 30.8 Q19 32.6 24 30.8 Q29 29 34 30.8 Q39 32.6 44.85 31 A 22 22 0 0 1 3.15 31 Z" fill="#6FC3EA"/><path d="M9 35.5 q3 -2.2 6 0 M21 38 q3 -2.2 6 0 M31 34.5 q3 -2.2 6 0" fill="none" stroke="#C9E9F8" stroke-width="1.8" stroke-linecap="round"/>`],
  ['winter','겨울','겨울 시즌(전년 12월~1월) 3회 이상 참여',
   `<circle cx="24" cy="24" r="22" fill="#D3E5F5"/><path d="M4 33 Q13 26.5 24 31 Q35 26.5 44 33 A 22 22 0 0 1 4 33 Z" fill="#FFFFFF"/><path d="M14 19.5 l4.6 9.5 h-9.2 z" fill="#3F8464"/><path d="M14 24 l3.8 7.5 h-7.6 z" fill="#4E9971"/><rect x="13.1" y="29" width="1.8" height="3" fill="#8A6748"/><g fill="#FFFFFF"><circle cx="22" cy="11" r="1.5"/><circle cx="31" cy="14" r="1.3"/><circle cx="38" cy="21" r="1.4"/><circle cx="27" cy="20" r="1.2"/><circle cx="19" cy="15.5" r="1.1"/><circle cx="34" cy="26" r="1.2"/><circle cx="10" cy="22" r="1.3"/><circle cx="24" cy="26.5" r="1"/></g>`],
  ['league','팀 리그','리그 달(3·5·9·11월) 3회 이상 참여',
   `<circle cx="24" cy="24" r="22" fill="#FCE9AC"/><path d="M15 12.5 h18 v8.5 a9 9 0 0 1 -18 0 z" fill="#D99A2B"/><path d="M15 14.5 h-3.6 a5.2 5.2 0 0 0 5.4 6.2 M33 14.5 h3.6 a5.2 5.2 0 0 1 -5.4 6.2" fill="none" stroke="#D99A2B" stroke-width="2.2"/><path d="M18.5 14.5 q0 6.5 3 9.5 l0 -0.5 q-2.2 -3.5 -1.6 -9 z" fill="#F1C463"/><rect x="21.8" y="29.5" width="4.4" height="4" fill="#C9891F"/><rect x="16" y="33.5" width="16" height="4" rx="1.6" fill="#B47A1C"/>`],
  ['soccer','싸커피 축구','싸커피 축구 경기 참여',
   `<defs><clipPath id="scfBallClip"><circle cx="24" cy="24" r="15"/></clipPath></defs><circle cx="24" cy="24" r="22" fill="#D9EEDC"/><circle cx="24" cy="24" r="15" fill="#fff"/><g clip-path="url(#scfBallClip)"><g stroke="#2A3440" stroke-width="1.5"><line x1="24" y1="18.4" x2="24" y2="9"/><line x1="29.3" y1="22.3" x2="38.3" y2="19.4"/><line x1="27.3" y1="28.5" x2="32.8" y2="36.1"/><line x1="20.7" y1="28.5" x2="15.2" y2="36.1"/><line x1="18.7" y1="22.3" x2="9.7" y2="19.4"/></g><path d="M 24 7.5 L 27.7 10.2 L 26.3 14.6 L 21.7 14.6 L 20.3 10.2 Z" fill="#2A3440"/><path d="M 39.7 18.9 L 38.3 23.3 L 33.7 23.3 L 32.3 18.9 L 36 16.2 Z" fill="#2A3440"/><path d="M 33.7 37.3 L 29.1 37.3 L 27.7 33 L 31.4 30.3 L 35.1 33 Z" fill="#2A3440"/><path d="M 14.3 37.3 L 12.9 33 L 16.6 30.3 L 20.3 33 L 18.9 37.3 Z" fill="#2A3440"/><path d="M 8.3 18.9 L 12 16.2 L 15.7 18.9 L 14.3 23.3 L 9.7 23.3 Z" fill="#2A3440"/><path d="M 24 18.4 L 29.3 22.3 L 27.3 28.5 L 20.7 28.5 L 18.7 22.3 Z" fill="#2A3440"/></g><circle cx="24" cy="24" r="15" fill="none" stroke="#2A3440" stroke-width="1.8"/>`],
  ['dinner','회식','회식 참여',
   `<circle cx="24" cy="24" r="22" fill="#FCE3C0"/><g transform="rotate(-9 17.5 27)"><rect x="12.5" y="19.5" width="9.5" height="13.5" rx="2" fill="#E39A3B"/><rect x="12.5" y="19.5" width="9.5" height="4.6" rx="2" fill="#FFF6E6"/><rect x="14.3" y="25" width="1.6" height="6" rx="0.8" fill="#F1BC72"/></g><g transform="rotate(9 30.5 27)"><rect x="26" y="19.5" width="9.5" height="13.5" rx="2" fill="#CE8226"/><rect x="26" y="19.5" width="9.5" height="4.6" rx="2" fill="#FFF6E6"/><rect x="27.8" y="25" width="1.6" height="6" rx="0.8" fill="#E0A653"/></g><g fill="#F1C463"><circle cx="24" cy="12.5" r="1.5"/><circle cx="19.5" cy="15" r="1.1"/><circle cx="28.5" cy="15" r="1.1"/></g>`],
  ['outing','야유회','싸커피 여름 야유회 참여',
   `<circle cx="24" cy="24" r="22" fill="#CDEDE7"/><path d="M4.4 34 Q24 26.5 43.6 34 A 22 22 0 0 1 4.4 34 Z" fill="#F3DCA8"/><path d="M12 22 a14 14 0 0 1 24 0 z" fill="#E8795A"/><path d="M17 22 q3.5 -9 7 -11 q3.5 2 7 11 z" fill="#F7CDBB"/><line x1="24" y1="11" x2="24" y2="36" stroke="#8A6748" stroke-width="2.2" stroke-linecap="round"/><circle cx="24" cy="9.8" r="1.7" fill="#8A6748"/><circle cx="33.5" cy="33.5" r="3" fill="#6FC3EA"/><path d="M33.5 30.5 a3 3 0 0 1 0 6" fill="#FFFFFF" opacity=".85"/>`],
  ['day','싸커피 데이','싸커피 데이 참여',
   `<circle cx="24" cy="24" r="22" fill="#EFE5D2"/><path d="M14 19 h17 v10 a7 7 0 0 1 -7 7 h-3 a7 7 0 0 1 -7 -7 z" fill="#46331F"/><path d="M31 21.5 h3.2 a3.6 3.6 0 0 1 0 7.2 h-3.6" fill="none" stroke="#46331F" stroke-width="2.2"/><path d="M19 15.5 q-1.6 -2 0 -3.8 M24.5 15.5 q-1.6 -2 0 -3.8" fill="none" stroke="#A98F6B" stroke-width="1.8" stroke-linecap="round"/><path d="M36.5 10.5 l1.2 2.6 2.6 1.2 -2.6 1.2 -1.2 2.6 -1.2 -2.6 -2.6 -1.2 2.6 -1.2 z" fill="#D9A441"/>`],
  ['driver','드라이버','카풀 운전 5회 이상',
   `<circle cx="24" cy="24" r="22" fill="#E6E3F8"/><path d="M11.5 27 l3 -7 a3.2 3.2 0 0 1 3 -2 h13 a3.2 3.2 0 0 1 3 2 l3 7 z" fill="#7B6FD0"/><rect x="9" y="26" width="30" height="7.5" rx="2.8" fill="#8A7FDB"/><path d="M15.6 19.6 h7 v6 h-9.2 z" fill="#EFEDFB"/><path d="M24.4 19.6 h7.4 l2.4 6 h-9.8 z" fill="#EFEDFB"/><circle cx="19" cy="23.2" r="2.1" fill="#8A6F4D"/><circle cx="28.6" cy="23.2" r="2.1" fill="#B98A5A"/><circle cx="16.5" cy="34.5" r="3.2" fill="#35304F"/><circle cx="31.5" cy="34.5" r="3.2" fill="#35304F"/><circle cx="16.5" cy="34.5" r="1.3" fill="#fff"/><circle cx="31.5" cy="34.5" r="1.3" fill="#fff"/><circle cx="11.8" cy="29.8" r="1.3" fill="#F1C463"/><circle cx="36.2" cy="29.8" r="1.3" fill="#F1C463"/>`]
];
function badgeItemsHtml(b){
  return `<div class="badge-row">${BADGE_DEFS.map(([k,name,desc,svg]) => {
    const s = b[k] || { n:0, need:1 };
    const got = s.n >= s.need;
    const prog = got ? `<div class="b-prog on">${s.n}회</div>`
                     : `<div class="b-prog">${s.n}/${s.need}</div>`;
    return `<div class="badge ${got?'':'off'}" title="${desc}"><svg class="bsvg" viewBox="0 0 48 48" width="48" height="48">${svg}</svg><div class="b-name">${name}</div>${prog}</div>`;
  }).join('')}</div>`;
}
function badgeRowHtml(b){
  if (!b) return '';
  return `<div class="mm-sec" style="margin-top:14px">${b.year} 뱃지</div>${badgeItemsHtml(b)}`;
}
// 홈 뱃지 스트립 클릭 → 뱃지만 담긴 팝업 (2026-08-26 총괄)
async function showMyBadges(){
  const me = getMe(); if (me == null) return;
  let tb = null; try { tb = await tbForStats(); } catch(e){}
  const tp = (tb && tb.players || []).find(x => x.id === me); if (!tp) return;
  const b = await badgeComputeFull(tp, tb);
  let h = document.getElementById('mmHost'); if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box">
    <div class="mm-head"><div class="mm-name">${b.year} 뱃지</div><button class="mm-x" onclick="closeMemberCard()">×</button></div>
    ${badgeItemsHtml(b)}
  </div></div>`;
}
/* ---------- 회원증 (멤버십 카드) — 제휴 가게에서 보여주는 용도 ----------
   ⚠️ 화면 캡처 위조는 어떤 방법으로도 완전히 막을 수 없다(스크린샷을 남에게 보내면 그만).
      그래서 '차단'이 아니라 '육안 판별'로 설계했다 — 서로 반대 방향으로 계속 흐르는 홀로그램 띠
      두 줄(css .mcard::before/::after) + 1초마다 갱신되는 실시간 시계. 정지 화면이면 둘 다 멈춘다.
      카페 사장님은 앱 설치도 스캔도 필요 없고, 띠가 움직이는지만 보면 된다. (2026-09-18 총괄) */
// ⚠️ 여기는 '제휴를 맺은 가게'만 넣는다. 소개 페이지 CAFES 섹션(멤버들이 운영하는 카페·바)과는 다른 목록이고,
//    멤버 카페라고 전부 참여하는 게 아니다. 혜택도 가게마다 다르므로 benefit에 가게별 문구를 따로 적는다.
//    (혜택을 뭉뚱그리면 "저 카페도 되는 줄 알았다"는 현장 분쟁이 난다 — 2026-09-18 총괄)
//    실제 목록은 club_settings.current.partners에 있고, 운영진 탭 '제휴'에서 편집한다.
//    아래는 설정이 비었을 때만 쓰는 시드다 — 여기를 고쳐 배포하지 말고 운영진 화면에서 바꿀 것.
const PARTNER_SEED = [
  { nm:'뱅가드 레코드바', area:'마포 공덕', addr:'서울 마포구 만리재로 19 1층 3호', url:'https://naver.me/x2jDHprB', benefit:'맥주 7500→6000\n글라스와인 12000→10000' },
];
let PARTNERS = PARTNER_SEED.slice();
function mcClockStr(){
  const d = new Date(), z = n => String(n).padStart(2,'0');
  const w = ['일','월','화','수','목','금','토'][d.getDay()];
  return `${d.getFullYear()}.${z(d.getMonth()+1)}.${z(d.getDate())} (${w}) ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
}
/* 운영진 '제휴' 탭 — 제휴 가게 편집. 화면의 입력값을 원본으로 삼아(_ptDraft) 추가·삭제 시에도 타이핑이 날아가지 않게 한다. */
let _ptDraft = null;
function ptReadInputs(){
  const base = _ptDraft || PARTNERS;
  const out = [];
  for (let i = 0; i < base.length; i++) {
    const nm = document.getElementById('ptNm'+i), ar = document.getElementById('ptAr'+i), bf = document.getElementById('ptBf'+i),
          ad = document.getElementById('ptAd'+i), ur = document.getElementById('ptUr'+i);
    if (!nm) { out.push(Object.assign({}, base[i])); continue; }   // 아직 안 그려졌으면 원본 유지
    out.push({ nm:nm.value.trim(), area:(ar?ar.value:'').trim(), addr:(ad?ad.value:'').trim(), url:(ur?ur.value:'').trim(), benefit:(bf?bf.value:'').trim() });
  }
  return out;
}
async function opsPtAdd(){ if(!isAdmin()) return; _ptDraft = ptReadInputs(); _ptDraft.push({nm:'',area:'',benefit:''}); await rerender(renderOps); }
async function opsPtDel(i){ if(!isAdmin()) return; const l = ptReadInputs(); l.splice(i,1); _ptDraft = l; await rerender(renderOps); }
async function opsPtSave(){
  if(!isAdmin()) return;
  const list = ptReadInputs().filter(c => c.nm);   // 이름 없는 줄은 저장하지 않는다
  if (!(await saveSettings({ partners: list }))) return;
  PARTNERS = list; _ptDraft = null;
  toast('제휴 가게를 저장했어요');
  await rerender(renderOps);
}
// 혜택 문구 파서 — 한 줄에 품목 하나. "맥주 7500→6000" 처럼 화살표(→ ->)가 있으면 정가·할인가로 나눠 보여주고,
// 없으면("음료 1,000원 할인") 문장 그대로. 가게마다 형식이 달라도 되게 느슨하게 둔다.
function mcParseBenefit(txt){
  return String(txt || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^(.*?)\s*([\d,]+)\s*(?:→|->|=>)\s*([\d,]+)\s*원?\s*$/);
    if (!m) return { text: l };
    const won = v => Number(String(v).replace(/,/g,'')).toLocaleString('ko-KR');
    return { name: m[1].trim(), before: won(m[2]), after: won(m[3]) };
  });
}
function mcCafeRow(c, i){
  const items = mcParseBenefit(c.benefit);
  const addrHtml = c.addr
    ? (c.url ? `<a class="mc-addr" href="${esc(c.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(c.addr)} ↗</a>`
             : `<div class="mc-addr">${esc(c.addr)}</div>`)
    : '';
  if (!items.length && !addrHtml) return `<div class="mc-cafe">${esc(c.nm)}<span>${esc(c.area || '')}</span></div>`;
  const body = addrHtml + items.map(it => it.text
    ? `<div class="mc-bf"><span class="mc-bf-nm">${esc(it.text)}</span></div>`
    : `<div class="mc-bf"><span class="mc-bf-nm">${esc(it.name)}</span><span class="mc-bf-pr"><s>${esc(it.before)}</s> <b>${esc(it.after)}원</b></span></div>`).join('');
  // 가게에서 보여주는 화면이라 혜택은 처음부터 펼쳐 둔다(탭하면 접힘). 2026-10-02 총괄: "할인 내용을 회원증에서 바로 확인"
  return `<div class="mc-cafe has-bf open" onclick="this.classList.toggle('open')">
      <div class="mc-cafe-hd">${esc(c.nm)}<span>${esc(c.area || '')} <i class="mc-chev">›</i></span></div>
      <div class="mc-bf-list">${body}</div>
    </div>`;
}
function showMemberPass(){
  const me = getMe(); if (me == null) return;
  const p = PLAYERS.find(x => x.id === me); if (!p) return;
  const cm = nowMonthStr();
  const dorm = isDormantFor(p, cm);
  const eng = (p.eng || (TEAM_SHEET_SEED[p.name]||{}).eng || '').toUpperCase();
  const no = (p.jersey != null) ? p.jersey : '–';
  const since = p.joinDate ? p.joinDate.slice(0,7).replace('-', '.') : '';
  const lgT = leagueTeamOf(squadMonth(), me);
  let h = document.getElementById('mmHost');
  if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box">
    <div class="mm-head"><div class="mm-name">회원증</div><button class="mm-x" onclick="closeMemberCard()">×</button></div>
    <div class="mc-wrap" style="margin-top:10px">
      <div class="mcard">
        <div class="mc-in">
          <div class="mc-top">
            <div>
              <div class="mc-mark">SOCCOFFEE</div>
              <div class="mc-est">MEMBER PASS · EST. 2024</div>
            </div>
            <span class="mc-state${dorm?' off':''}">${dorm?'휴면':'활동 중'}</span>
          </div>
          <div class="mc-body">
            <div class="mc-no">${no}</div>
            <div class="mc-nm">
              <b>${esc(p.name)}</b>
              <span>${esc(eng || '싸커피 멤버')}${lgT?` · ${lgT}`:''}</span>
            </div>
          </div>
          <div class="mc-foot">
            <span class="mc-since">${since?`MEMBER SINCE ${since}`:'SOCCOFFEE MEMBER'}</span>
            <span class="mc-clock" id="mcClock">${mcClockStr()}</span>
          </div>
        </div>
      </div>
      <div class="mc-cafes">
        <b>제휴 가게</b>
        ${PARTNERS.map((c,i)=>mcCafeRow(c,i)).join('')}
      </div>
    </div>
  </div></div>`;
  // 시계는 모달이 사라지면 스스로 멈춘다(닫기 경로가 여러 개라 엘리먼트 존재로 판정)
  const t = setInterval(() => {
    const el = document.getElementById('mcClock');
    if (!el) { clearInterval(t); return; }
    el.textContent = mcClockStr();
  }, 1000);
}
async function memberStats(id, joinDate){
  const st = { join: joinDate || null, months: monthsSince(joinDate), att: 0, rate: null, r3: null, win: null };
  try {
    const tb = await tbForStats();
    const tp = (tb && tb.players || []).find(x => x.id === id);
    if (tp) {
      if (!st.join && tp.joinDate) { st.join = tp.joinDate; st.months = monthsSince(tp.joinDate); }
      // 탈퇴~재가입 공백 제외 — 팀빌더 '가입 개월수'와 동일 규칙 (이일웅·박우성·박광우 등)
      if (tp.leaveDate && tp.rejoinDate) st.months = Math.max(0, st.months - monthsBetween(tp.leaveDate, tp.rejoinDate));
      else if (tp.leaveDate) st.months = monthsBetween(st.join || tp.joinDate, tp.leaveDate);
      st.att  = tp.attCountAll ?? tp.attCount ?? 0;
      st.rate = tp.attendanceAll ?? tp.attendance ?? null;
      st.r3   = recent3Rate(tp, tb.sessions);
      try { st.badges = await badgeComputeFull(tp, tb); } catch(e) {}
    }
    const w = computeWinStats(tb && tb.matches)[id];
    if (w && w.played) st.win = Math.round((w.w + w.d*0.5)/w.played*100);
  } catch(e){}
  return st;
}
function memberStatsHtml(st){
  if (!st) return '';
  const joinFmt = st.join ? st.join.slice(0,7).replace('-','.') : '—';
  const monthsLabel = st.months > 0 ? `${st.months}개월` : '이번 달';
  return `<div class="pc-mini">
        <div><div class="v">${joinFmt}</div><div class="k">가입월</div></div>
        <div><div class="v">${monthsLabel}</div><div class="k">함께한 기간</div></div>
        <div><div class="v">${st.att}회</div><div class="k">참여 세션</div></div>
        <div><div class="v">${st.rate!=null?Math.round(st.rate)+'%':'—'}</div><div class="k">전체 출석률</div></div>
        <div><div class="v">${st.r3!=null?st.r3+'%':'—'}</div><div class="k">최근 3개월</div></div>
        <div><div class="v">${st.win!=null?st.win+'%':'—'}</div><div class="k">승률</div></div>
      </div>`;
}

/* ===== 멤버 카드 모달 (역할 + 프로필 + 지표) ===== */
let mmState = null;
async function openMemberCard(id, startEdit){
  let p = (typeof PLAYERS!=='undefined'?PLAYERS:[]).find(x=>x.id===id);
  if(!p){ try{ const tb=await fetchTeamBuilder(); p=(tb&&tb.players||[]).find(x=>x.id===id); }catch(e){} }
  if(!p) return;
  const pf = await getProfile(id);
  const wins = myWinTitles(id, await getPrevWinners());
  const own = (getMe()===id);
  const edit = !!startEdit && own;
  const stats = await memberStats(id, p.joinDate);
  mmState = { id, name:p.name, jersey:(p.jersey!=null?p.jersey:null), role:(MEMBER_ROLES[p.name]||null),
    wins, pf: pf ? {pos:pf.pos||null, tags:(pf.tags||[]).slice(), weaks:(pf.weaks||[]).slice(), bio:pf.bio||''} : {pos:null, tags:[], weaks:[], bio:''}, hasPf:!!pf, edit, own, stats };
  renderMemberCard();
}
function closeMemberCard(){ mmState=null; const h=document.getElementById('mmHost'); if(h) h.innerHTML=''; }
// 모달(mmHost)이 열려 있으면 배경 스크롤 잠금 — 모든 모달(.mm-back > .mm-box)에 일괄 적용
// ⚠️ 갈아엎음(2026-10-03, 총괄 "하단 공백" 20번째 제보): 예전엔 body{position:fixed}로 잠갔는데, iOS는 문서가 줄어든 뒤에도
//    보이는 뷰포트를 옛 스크롤 위치에 둔 채라 고정된 body가 그만큼 위로 밀려 화면 바닥에 '빈 띠'가 남았다(top:-y, top:0/bottom:0,
//    .wrap margin 등 변형을 다 써봐도 같은 원인). → body를 건드리지 않는다. 문서는 그 자리 그대로 두고,
//    iOS에선 모달 밖 touchmove를 preventDefault 로 막고(모달 박스 안은 박스가 스스로 스크롤, overscroll-behavior:contain 으로
//    체인 차단), iOS 가 아닌 곳은 body{overflow:hidden} 으로 막는다. 레이아웃이 한 픽셀도 안 바뀌므로 띠가 생길 수 없다.
(function(){
  let locked = false;
  function sync(){
    const h = document.getElementById('mmHost');
    const open = !!(h && h.innerHTML.trim());
    if (open && !locked) {
      locked = true;
      document.documentElement.classList.add('modal-lock');
      if (!IS_IOS) document.body.style.overflow = 'hidden';
    } else if (!open && locked) {
      locked = false;
      document.documentElement.classList.remove('modal-lock');
      if (!IS_IOS) document.body.style.overflow = '';
    }
  }
  // 모달 밖 터치 스크롤 차단. 모달 안에서는 '손가락 닿은 곳 ~ .mm-box' 사이에 스크롤되는 영역이 하나라도 있으면 통과.
  // ⚠️ 예전엔 .mm-box 자체만 봤다 → 감독 추천처럼 박스 안 목록(div overflow-y:auto)이 따로 스크롤되는 팝업은
  //    박스가 '스크롤할 게 없다'로 판정돼 목록 스크롤까지 막혔다(2026-10-19 총괄 영상 제보).
  function inScrollable(t){
    const box = t && t.closest ? t.closest('.mm-box') : null;
    if (!box) return false;
    for (let el = t; el && el !== box.parentNode; el = el.parentNode) {
      if (el.nodeType !== 1) continue;
      if (el.scrollHeight > el.clientHeight + 1) {
        const oy = getComputedStyle(el).overflowY;
        if (oy === 'auto' || oy === 'scroll') return true;
      }
      if (el === box) break;
    }
    return false;
  }
  document.addEventListener('touchmove', e => { if (locked && !inScrollable(e.target)) e.preventDefault(); }, { passive: false });
  // 데스크톱 휠도 같은 규칙
  document.addEventListener('wheel', e => { if (locked && !inScrollable(e.target)) e.preventDefault(); }, { passive: false });
  function attach(){ let h=document.getElementById('mmHost'); if(!h){ h=document.createElement('div'); h.id='mmHost'; document.body.appendChild(h); } new MutationObserver(sync).observe(h,{childList:true}); sync(); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',attach); else attach();
})();
// 일정 세션 캐러셀 — 키보드 ←/→ 로도 넘기기 (입력 중이거나 모달 열림 시 무시)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const c = document.getElementById('sessCarousel');
  if (!c || !c.offsetParent) return;                      // 캐러셀 없거나 숨김 상태
  const t = e.target;
  if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
  const h = document.getElementById('mmHost');
  if (h && h.innerHTML.trim()) return;                    // 모달 열려 있으면 무시
  e.preventDefault();
  const w = c.clientWidth, n = c.children.length;
  const i = Math.round(c.scrollLeft / w);
  const next = Math.max(0, Math.min(n - 1, i + (e.key === 'ArrowRight' ? 1 : -1)));
  c.scrollTo({ left: next * w, behavior: 'smooth' });
});
// 홈 화면에 추가 가이드(모달)
function showAddHomeGuide(){
  let h=document.getElementById('mmHost'); if(!h){ h=document.createElement('div'); h.id='mmHost'; document.body.appendChild(h); }
  const ol = `style="margin:6px 0 4px 18px;padding:0;font-size:13px;color:var(--cream);line-height:1.9"`;
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box">
    <div class="mm-head"><div class="mm-name">홈 화면에 추가</div><button class="mm-x" onclick="closeMemberCard()">×</button></div>
    
    <div class="mm-sec">아이폰 · Safari</div>
    <ol ${ol}><li>하단 <b>공유</b> 버튼 탭</li><li><b>홈 화면에 추가</b> 선택</li><li>오른쪽 위 <b>추가</b> 탭</li></ol>
    <div class="mm-sec">안드로이드 · Chrome</div>
    <ol ${ol}><li>오른쪽 위 <b>⋮ 메뉴</b> 탭</li><li><b>홈 화면에 추가</b> 선택</li><li><b>추가</b> 탭</li></ol>
  </div></div>`;
}
function mmEdit(on){ if(!mmState) return; mmState.edit=on; renderMemberCard(); }
function mmSetPos(p){ if(!mmState) return; mmState.pf.pos = (posLabel(mmState.pf.pos)===p) ? null : p; renderMemberCard(); }
function mmToggleTag(t){ if(!mmState) return; const a=mmState.pf.tags; const i=a.indexOf(t);
  if(i>=0) a.splice(i,1); else { if(a.length>=3){ toast('강점은 3개까지만요'); return; } a.push(t); } renderMemberCard(); }
function mmToggleWeak(t){ if(!mmState) return; const a=mmState.pf.weaks; const i=a.indexOf(t);
  if(i>=0) a.splice(i,1); else { if(a.length>=3){ toast('약점은 3개까지만요'); return; } a.push(t); } renderMemberCard(); }
function mmSetBio(v){ if(mmState) mmState.pf.bio = v; }
async function mmSave(){
  if(!mmState) return;
  const pf = { pos:mmState.pf.pos||null, tags:mmState.pf.tags.slice(0,3), weaks:(mmState.pf.weaks||[]).slice(0,3), bio:(mmState.pf.bio||'').trim().slice(0,30) };
  if(!(await saveProfile(mmState.id, pf))){ toast('저장 오류'); return; }
  mmState.pf=pf; mmState.hasPf=!!(pf.pos||pf.tags.length||pf.weaks.length||pf.bio); mmState.edit=false; toast('프로필을 저장했어요'); renderMemberCard();
}
function renderMemberCard(){
  let h=document.getElementById('mmHost'); if(!h){ h=document.createElement('div'); h.id='mmHost'; document.body.appendChild(h); }
  if(!mmState){ h.innerHTML=''; return; }
  const s=mmState;
  const roleHtml = s.role ? `<span class="mm-role" style="font-size:10px;padding:2px 8px;margin-top:0;vertical-align:middle">${esc(s.role.role)}</span>` : '';
  const winHtml = (s.wins && s.wins.length) ? ' ' + s.wins.map(t=>`<span class="win-badge ${t==='MVP'?'mvp':t==='TX'?'tx':'grow'}">${t}</span>`).join(' ') : '';
  const _mp = PLAYERS.find(x => x.id === s.id);
  const newHtml = (_mp && isNewMember(_mp, nowMonthStr())) ? ' <span class="win-badge new">신규</span>' : '';
  let body;
  if(s.edit){
    const posChips = PROFILE_POS.map(p=>`<button class="pf-pick ${posLabel(s.pf.pos)===p?'on':''}" onclick="mmSetPos('${p}')">${p}</button>`).join('');
    const tagChips = PROFILE_TAGS.map(t=>`<button class="pf-pick ${s.pf.tags.includes(t)?'on':''}" onclick="mmToggleTag('${t}')">${t}</button>`).join('');
    const weakChips = PROFILE_WEAKS.map(t=>`<button class="pf-pick ${s.pf.weaks.includes(t)?'on w':''}" onclick="mmToggleWeak('${t}')">${t}</button>`).join('');
    body = `<div class="mm-sec">포지션</div><div class="pf-picks">${posChips}</div>
      <div class="mm-sec">강점 <span style="font-weight:400;color:var(--muted)">최대 3개</span></div><div class="pf-picks">${tagChips}</div>
      <div class="mm-sec">약점 <span style="font-weight:400;color:var(--muted)">최대 3개 · 유머 환영</span></div><div class="pf-picks">${weakChips}</div>
      <div class="mm-sec">한 줄 소개</div><input type="text" maxlength="30" value="${esc(s.pf.bio||'')}" placeholder="예: 왼발은 거들 뿐" oninput="mmSetBio(this.value)">
      <div style="display:flex;gap:8px;margin-top:16px"><button class="btn accent sm" onclick="mmSave()" style="flex:1">저장</button><button class="btn ghost sm" onclick="mmEdit(false)">취소</button></div>`;
  } else {
    const skills = profileSkillsHtml(s.pf);
    const bio = (s.pf.bio||'').trim() ? `<div class="pf-bio">"${esc(s.pf.bio.trim())}"</div>` : '';
    body = (skills || bio) ? bio + skills : `<div class="empty" style="font-size:13px;padding:14px 0">${s.own?'포지션·스타일·한 줄 소개를 채워보세요.':'아직 프로필이 없어요.'}</div>`;
    body += memberStatsHtml(s.stats);   // 가입월·함께한 기간·참여 세션·전체 출석률·최근 3개월·승률
    body += badgeRowHtml(s.stats && s.stats.badges);   // 뱃지 6종 — 획득은 컬러, 미획득은 회색 (매년 리셋)
    if(s.own) body += `<button class="btn ghost sm" onclick="mmEdit(true)" style="margin-top:10px;width:100%">프로필 편집</button>`;
  }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box"><div class="mm-head"><span class="mm-no">${s.jersey!=null?s.jersey:'–'}</span><div><div class="mm-name">${esc(s.name)}${newHtml}${winHtml}${!s.edit&&roleHtml?` ${roleHtml}`:''}</div>${!s.edit?profilePosHtml(s.pf):''}</div><button class="mm-x" onclick="closeMemberCard()">×</button></div>${body}</div></div>`;
}

/* ============================================================
   참석
   ============================================================ */
const ATT_STORE = 'socoffee_attendance_v1';
const ME_KEY = 'socoffee_me';            // 이 브라우저의 '나' (멤버 id)
function getMe(){ const v = localStorage.getItem(ME_KEY); return v?Number(v):null; }
function setMe(id){ localStorage.setItem(ME_KEY, String(id)); }

// ===== PIN 로그인 (등번호 대체) — PIN은 해시로만 저장(평문 미저장) =====
let CLUB_PINS = {};                      // { memberId: sha256hex }
let BANK = null;                         // { bank, number, holder } — 회비 계좌
let SURVEY = null;                        // { title, link, done:[memberId] } — 설문(링크 + 완료 자기보고)
const SURVEY_DEFAULT = { title:'클럽 설문', link:'', done:[] };
function curSurvey(){ return SURVEY ? SURVEY : Object.assign({}, SURVEY_DEFAULT); }
// 2026 SS 유니폼 사이즈 조사
let UNIFORM = null;                       // { sizes: { memberId: '120' } }
const UNIFORM_LOCKED = true;              // 주문 확정 → 사이즈 수정 잠금(읽기전용). 다시 열려면 false.
const UNIFORM_SIZES = ['65','70','75','80','85','90','95','100','105','110','115','120'];
const UNIFORM_SEED = { '손다희':'95','김이연':'105','장세영':'120','박광우':'115','신동헌':'105','한승재':'110','최승호':'105','함지상':'115','박승한':'115','홍순인':'120','정은용':'90','조수경':'100','마상현':'115','김우경':'90','조수연':'95','김균원':'120','임한':'100','정희범':'115','심소른':'90','이일웅':'100','안재영':'110','정하림':'100','심지수':'105','박원주':'100','박우성':'105','박지원':'95','정민주':'110','김두은':'95','이민국':'105','조지훈':'105','김유솔':'80','김재유':'100','한재욱':'105','도민환':'100','이희성':'110','허은혜':'90','조은애':'100','브루노':'105','원재식':'120','표승철':'105' };
function uniformSizeOf(m){ const s=(UNIFORM&&UNIFORM.sizes)||{}; return (s[m.id]!=null) ? s[m.id] : (UNIFORM_SEED[m.name]||null); }
// 유니폼 조사 대상: 전체 회원(탈퇴 제외 · 휴면·친구 포함)
function uniformRoster(){
  return ROSTER.filter(p => (p.status||'active')!=='former')
    .map(p => { const t=TEAM_SHEET[p.name]||{team:'기타'}; return {...p, jersey:t.jersey, eng:t.eng||'', team:t.team, cap:!!t.cap}; })
    .sort((a,b)=>((a.jersey==null?999:a.jersey)-(b.jersey==null?999:b.jersey)) || a.name.localeCompare(b.name,'ko'));
}
// 경기 결과(월별 승리 팀) — 운영진 입력. 멤버의 현재 팀(WHITE/BLACK) 기준으로 승률 계산.
let RESULTS = null;                       // { 'YYYY-MM': 'WHITE'|'BLACK'|'draw' }
const RESULTS_SEED = { '2026-06': 'BLACK' };
// 게스트 신청(휴면 멤버가 세션 게스트 참여 신청 → 운영진 승인). settings.guestReqs = [{sid,mid,name,at,status:'pending'|'approved'}]
let GUEST_REQS = [];
let GUEST_EXTRA = {};   // { sid: n } — 박승한이 직접 정하는 외부 게스트(명단 없는) 인원
async function freshGuestReqs(){
  try{ if(USE_DB){ const {data:row}=await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); if(row&&row.data){ _settingsCache=row.data; GUEST_REQS=row.data.guestReqs||[]; GUEST_EXTRA=row.data.guestExtra||{}; } } else { const s=await fetchSettings(); GUEST_REQS=s.guestReqs||[]; GUEST_EXTRA=s.guestExtra||{}; } }catch(e){}
  return GUEST_REQS;
}
function guestCountOf(sid){ return GUEST_REQS.filter(g=>g.sid===sid&&g.status==='approved').length + (GUEST_EXTRA[sid]||0); }
let _attBase = null;   // renderAtt 카운트 베이스(게스트 즉시 반영용)
function changeGuestExtra(sid, delta){   // 박승한 전용 — 외부 게스트 인원. 즉시 DOM 반영 + 백그라운드 저장(전체 재렌더 X)
  if(!isAdmin()) return;
  const n = Math.max(0, (GUEST_EXTRA[sid]||0) + delta);
  const next = { ...GUEST_EXTRA }; if(n>0) next[sid]=n; else delete next[sid];
  GUEST_EXTRA = next;
  updateGuestDom(sid);
  saveSettings({ guestExtra: next }).then(ok=>{ if(!ok) toast('게스트 저장 중 오류가 났어요'); });
}
function updateGuestDom(sid){
  const b=_attBase; if(!b||b.sid!==sid) return;
  const gx=GUEST_EXTRA[sid]||0, gaCount=b.gaMember+gx;
  const set=(id,v)=>{ const e=document.getElementById(id); if(e) e.textContent=v; };
  set('gxNum', gx);
  set('gHdr', `게스트 ${gaCount}명`);
  set('attGuestNum', gaCount);
  set('attYesNum', b.yesM + gaCount);   // 참석 = 멤버 + 게스트
  if (_attRows) { _attRows.yes = attYesRowsHtml(sid, _attRows.yesM||''); if (attFilter==='yes' && !attTeamView) { const lb=document.getElementById('attListBody'); if(lb) lb.innerHTML = _attRows.yes; } }
  set('attRosterStat', attStatText(attFilter));
  const mn=document.getElementById('gxMinus'); if(mn) mn.disabled = gx<=0;
  if (attFilter==='guest') { if(_attRows) _attRows.guest = guestRowsHtml(sid); const lb=document.getElementById('attListBody'); if(lb) lb.innerHTML = guestRowsHtml(sid); }
}
function guestStatusOf(sid, mid){ const g=GUEST_REQS.find(x=>x.sid===sid&&x.mid===mid); return g?g.status:'none'; }
async function requestGuest(sid){
  const me=getMe(); if(me==null){ toast('로그인이 필요해요'); return; }
  await freshGuestReqs();
  if(GUEST_REQS.some(g=>g.sid===sid&&g.mid===me)){ toast('이미 신청했어요'); await rerender(renderAtt); return; }
  const nm=(ROSTER.find(x=>x.id===me)||{}).name||'';
  GUEST_REQS=[...GUEST_REQS,{sid,mid:me,name:nm,at:new Date().toISOString(),status:'pending'}];
  if(!(await saveSettings({guestReqs:GUEST_REQS}))){ toast('신청 중 오류가 났어요'); return; }
  toast('게스트로 신청했어요. 운영진 승인 후 확정돼요.');
  await rerender(renderAtt);
}
async function cancelGuest(sid, mid){
  const me=getMe(); if(!isAdmin() && mid!==me) return;
  await freshGuestReqs();
  const wasApproved = GUEST_REQS.some(g=>g.sid===sid&&g.mid===mid&&g.status==='approved');
  GUEST_REQS=GUEST_REQS.filter(g=>!(g.sid===sid&&g.mid===mid));
  if(!(await saveSettings({guestReqs:GUEST_REQS}))){ toast('처리 중 오류가 났어요'); return; }
  if(wasApproved){ try{ await setAttendance(sid, mid, 'no'); }catch(e){} }
  toast('게스트 신청을 취소했어요');
  await rerender(renderAtt);
}
async function approveGuest(sid, mid){
  if(!isAdmin()) return;
  await freshGuestReqs();
  GUEST_REQS=GUEST_REQS.map(g=> (g.sid===sid&&g.mid===mid)?{...g,status:'approved'}:g);
  if(!(await saveSettings({guestReqs:GUEST_REQS}))){ toast('승인 중 오류가 났어요'); return; }
  try{ await setAttendance(sid, mid, 'yes'); }catch(e){}   // 게스트 참석 확정
  toast('게스트를 승인했어요');
  await rerender(renderAtt);
}
function curResults(){ return Object.assign({}, RESULTS_SEED, (RESULTS||{})); }
function winRateOf(team){
  if (team!=='WHITE' && team!=='BLACK') return null;
  const res = curResults();
  const decided = Object.keys(res).filter(mo => res[mo]==='WHITE' || res[mo]==='BLACK');
  if (!decided.length) return null;
  const wins = decided.filter(mo => res[mo]===team).length;
  return { rate: Math.round(wins/decided.length*100), wins, total: decided.length };
}
// 팀빌더 matches로 멤버별 승/패 집계 → {id:{w,l,d,played}}
function computeWinStats(matches){
  const map = {};
  (matches||[]).forEach(m=>{
    const bs=Number(m.blackScore), ws=Number(m.whiteScore);
    if(isNaN(bs)||isNaN(ws)) return;
    const res = bs>ws ? ['w','l'] : (ws>bs ? ['l','w'] : ['d','d']);
    (m.black||[]).forEach(id=>{ const e=map[id]=map[id]||{w:0,l:0,d:0,played:0}; e[res[0]]++; e.played++; });
    (m.white||[]).forEach(id=>{ const e=map[id]=map[id]||{w:0,l:0,d:0,played:0}; e[res[1]]++; e.played++; });
  });
  return map;
}
const PIN_SALT = 'scf-pin-v1';
// PIN 저장은 반드시 이걸로 — 최신 pins를 다시 읽어 내 키만 병합한다.
// (통째 저장은 오래된 기기가 남의 PIN을 지우는 사고를 냈다: 마상현·한재욱·조은애 유실, 2026-08-16 확인)
async function savePinPatch(id, hash){
  let latest = null;
  try { if (USE_DB){ const {data:row}=await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); latest=(row&&row.data&&row.data.pins)||{}; } else latest=(await fetchSettings()).pins||{}; } catch(e){}
  const merged = Object.assign({}, latest || CLUB_PINS);
  if (hash == null) delete merged[id]; else merged[id] = hash;
  const ok = await saveSettings({ pins: merged });
  if (ok) CLUB_PINS = merged;
  return ok;
}
async function hashPin(id, pin){
  const data = new TextEncoder().encode(PIN_SALT + ':' + id + ':' + pin);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2,'0')).join('');
}
function gateNameChanged(){
  const id = Number(document.getElementById('gateName').value);
  const h = document.getElementById('gateHint');
  if (!h) return;
  if (!id) { h.textContent = ''; return; }
  h.textContent = CLUB_PINS[id]
    ? '등록된 PIN을 입력하세요.'
    : '처음이에요 — 사용할 PIN 4자리를 정해 입력하면 등록돼요.';
}
// 신규 온보딩 → 팀빌더 명단 추가. 팀빌더가 새 멤버를 만들 때 쓰는 모양(이찬영 2026-09 등록분 기준)을 그대로 따른다.
//  id 는 팀빌더와 같은 Date.now() 방식. joinDate 는 오늘. tier 3 기본. status active.
async function onboardAdd(id){
  if (!isAdmin()) return;
  let q = null;
  try { const { data } = await sb.from('member_onboard').select('*').eq('id', id).maybeSingle(); q = data; } catch(e){}
  if (!q) { toast('신청을 찾을 수 없어요'); return; }
  const tb = await fetchTeamBuilder();
  if (!tb || !Array.isArray(tb.players)) { toast('팀빌더를 불러오지 못했어요'); return; }
  if (tb.players.some(p => p.name === q.name && (p.status||'active') !== 'former')) { toast(`'${q.name}' 이름이 이미 명단에 있어요 — 팀빌더에서 확인해 주세요`); return; }
  let jersey = q.jersey;
  // 등번호는 1~99만 (세 자리·0 불가, 2026-11-26 총괄)
  const _jOk = j => j != null && Number(j) >= 1 && Number(j) <= 99;
  const taken = j => tb.players.some(p => (p.status||'active')!=='former' && p.jersey!=null && Number(p.jersey)===Number(j));
  while (!_jOk(jersey) || taken(jersey)) {
    const why = !_jOk(jersey) ? `${jersey}번은 쓸 수 없어요(1~99만).` : `${jersey}번은 이미 쓰고 있어요.`;
    const alt = prompt(`${why} 다른 번호를 넣어주세요 (비우면 번호 없이 등록)`, '');
    if (alt === null) return;
    if (!alt.trim()) { jersey = null; break; }
    jersey = /^\d{1,2}$/.test(alt.trim()) ? Number(alt.trim()) : alt.trim();
  }
  const today = todayStr();
  tb.players.push({ id: Date.now(), name: q.name, gender: q.gender || '남', tier: 3, status: 'active', joinDate: today,
    jersey, engName: q.eng_name || '', dormantMonths: [], activeMonths: [],
    attCount:0, attCountAll:0, attTotal:0, attTotalAll:0, attendance:0, attendanceAll:0, dormancyRate:0, dormancyRateYr:0, lmaCount:0, lmaRate:0, inBalance:true, inPoolForYear:true });
  if (!(await saveTeamBuilder(tb))) { toast('팀빌더 저장 오류'); return; }
  await mergeTbMembers(); await loadTbDormant();
  // 정원제가 이미 확정된 달(26일 롤오버 뒤)에 들어온 신규는 result.active에 없어서 '휴면'으로 보인다
  // → 이번 달·다음 달(statusMonth) 중 확정된 달에는 활동으로 바로 넣는다(2026-10-03 총괄, 김우정)
  try {
    const np = PLAYERS.find(p => p.name === q.name);
    if (np) for (const m of [...new Set([nowMonthStr(), statusMonth()])]) { if (capOn(m) && capResult(m)) await capApplyActive(m, np.id, true); }
  } catch(e){}
  // 포지션은 프로필(current.profiles)에 미리 넣어둔다 — 본인이 홈에서 바꿀 수 있음
  if (q.position) { try { const st = await fetchSettings(); const prof = Object.assign({}, st.profiles || {}); const me = PLAYERS.find(p => p.name === q.name); if (me) { prof[me.id] = Object.assign({}, prof[me.id] || {}, { pos: q.position }); await saveSettings({ profiles: prof }); } } catch(e){} }
  try { await sb.from('member_onboard').update({ status:'done' }).eq('id', id); } catch(e){}
  toast(`${q.name} 명단에 추가했어요 — 이제 로그인할 수 있어요`);
  await rerender(renderOps);
}
let NEW_CONTACTS = [];
function copyNewContacts(){
  const txt = NEW_CONTACTS.map(c => `${c.name} ${c.phone}`).join('\n');
  (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast(`${NEW_CONTACTS.length}명 연락처를 복사했어요`), () => prompt('복사해서 쓰세요', txt));
}
async function onboardDone(id){
  if (!isAdmin()) return;
  if (!confirm('명단에 추가하지 않고 목록에서만 내릴까요?')) return;
  try { await sb.from('member_onboard').update({ status:'done' }).eq('id', id); } catch(e){ toast('처리 중 오류'); return; }
  rerender(renderOps);
}
// 가입 신청 처리(운영진) — 연락·등록을 마친 신청을 목록에서 내린다
async function joinReqDone(id){
  if (!isAdmin()) return;
  try { if (USE_DB) await sb.from('join_requests').update({ status:'done' }).eq('id', id); } catch(e){ toast('처리 중 오류'); return; }
  toast('처리했어요');
  rerender(renderOps);
}
async function resetPin(id){
  if (!isAdmin()) return;
  const p = PLAYERS.find(x => x.id === id);
  if (!confirm((p ? p.name : '') + ' 님의 PIN을 초기화할까요? 다음 로그인에서 새로 정하게 돼요.')) return;
  const ok = await savePinPatch(id, null);
  if (ok) { toast('초기화했어요 — 다음 로그인 때 새 PIN을 정해요'); rerender(renderOps); }
  else toast('초기화 중 오류가 났어요.');
}

// 본인 PIN 변경 (현재 PIN 확인 후 새 PIN)
async function changeMyPin(){
  const me = getMe(); if (me == null) { toast('로그인이 필요해요'); return; }
  if (CLUB_PINS[me]) {
    const cur = prompt('현재 PIN 4자리'); if (cur == null) return;
    if (await hashPin(me, cur.trim()) !== CLUB_PINS[me]) { toast('현재 PIN이 일치하지 않아요'); return; }
  }
  const np = prompt('새 PIN 4자리'); if (np == null) return;
  const v = np.trim(); if (!/^\d{4}$/.test(v)) { toast('PIN은 숫자 4자리예요'); return; }
  const np2 = prompt('새 PIN 4자리 확인'); if (np2 == null) return;
  if (np2.trim() !== v) { toast('새 PIN이 서로 달라요'); return; }
  const ok = await savePinPatch(me, await hashPin(me, v));
  if (ok) toast('PIN을 변경했어요'); else toast('변경 중 오류가 났어요');
}
// 회비 계좌 안내 모달
function showBankInfo(){
  let h = document.getElementById('mmHost'); if(!h){ h=document.createElement('div'); h.id='mmHost'; document.body.appendChild(h); }
  const admin = isAdmin();
  let body;
  if (BANK && BANK.number) {
    const full = `${BANK.bank||''} ${BANK.number}`.trim();
    body = `<div style="font-size:13px;color:var(--muted);line-height:1.9">
        <div>은행 <b style="color:#ece6d2;float:right">${esc(BANK.bank||'-')}</b></div>
        <div>계좌 <b style="color:#ece6d2;float:right">${esc(BANK.number)}</b></div>
        <div>예금주 <b style="color:#ece6d2;float:right">${esc(BANK.holder||'-')}</b></div>
      </div>
      <button class="btn accent" style="width:100%;margin-top:14px" onclick="copyText('${esc(full)}')">계좌 복사</button>
      ${admin?`<button class="btn ghost sm" style="width:100%;margin-top:6px" onclick="setBankInfo()">계좌 수정</button>`:''}`;
  } else {
    body = `<div class="empty" style="font-size:13px">운영진이 아직 계좌를 등록하지 않았어요.</div>
      ${admin?`<button class="btn accent" style="width:100%;margin-top:12px" onclick="setBankInfo()">계좌 등록</button>`:''}`;
  }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box"><div class="mm-head"><div class="mm-name">회비 계좌</div><button class="mm-x" onclick="closeMemberCard()">×</button></div>${body}</div></div>`;
}
function copyText(t){ try{ navigator.clipboard.writeText(t); toast('복사했어요'); }catch(e){ toast('복사 실패 — 길게 눌러 복사해 주세요'); } }
// 회비 화면 인라인 계좌 카드(복사 버튼 포함)
function bankInlineHtml(){
  if (!(BANK && BANK.number)) return '';
  const full = `${BANK.bank||''} ${BANK.number}`.trim();
  return `<div class="card" style="padding:14px 16px;margin-bottom:12px">
    <div style="font-size:12px;font-weight:800;color:var(--coffee);margin-bottom:8px">입금 계좌</div>
    <div style="font-size:13px;color:var(--muted);line-height:1.9">
      <div>은행 <b style="color:var(--cream);float:right">${esc(BANK.bank||'-')}</b></div>
      <div>계좌 <b style="color:var(--cream);float:right">${esc(BANK.number)}</b></div>
      <div>예금주 <b style="color:var(--cream);float:right">${esc(BANK.holder||'-')}</b></div>
    </div>
    <button class="btn accent" style="width:100%;margin-top:12px" onclick="copyText('${esc(full)}')">계좌 복사</button>
  </div>`;
}
async function setBankInfo(){
  if(!isAdmin()) return;
  const bank = prompt('은행명', BANK?BANK.bank||'':''); if(bank==null) return;
  const number = prompt('계좌번호', BANK?BANK.number||'':''); if(number==null) return;
  const holder = prompt('예금주', BANK?BANK.holder||'':''); if(holder==null) return;
  const val = { bank:bank.trim(), number:number.trim(), holder:holder.trim() };
  const bak = BANK; BANK = val;
  const ok = await saveSettings({ bank: val });
  if(ok){ toast('계좌를 저장했어요'); showBankInfo(); } else { BANK=bak; toast('저장 중 오류가 났어요'); }
}
// 설문조사 (링크 + 완료 자기보고 · 참여자 추적)
function showSurvey(){
  let h = document.getElementById('mmHost'); if(!h){ h=document.createElement('div'); h.id='mmHost'; document.body.appendChild(h); }
  const sv = curSurvey(); const me = getMe(); const admin = isAdmin();
  const done = Array.isArray(sv.done) ? sv.done : [];
  const iDone = me != null && done.includes(me);
  const members = activeMembers(potmMonth());
  const doneCount = members.filter(m => done.includes(m.id)).length;
  const undone = members.filter(m => !done.includes(m.id));
  let body = `<p class="sub" style="margin:0 0 12px">${esc(sv.title||'설문')}</p>`;
  if (sv.link) body += `<a href="${esc(sv.link)}" target="_blank" rel="noopener" class="btn accent" style="display:block;text-align:center;text-decoration:none">설문 열기 ↗</a>`;
  if (me != null) body += `<button class="btn ${iDone?'ghost':'accent'} sm" style="width:100%;margin-top:8px" onclick="toggleSurveyDone()">${iDone?'✓ 완료함 (취소)':'완료로 표시'}</button>`;
  body += `<p class="hint" style="margin-top:10px">참여 <b style="color:#ece6d2">${doneCount}</b> / ${members.length}명</p>`;
  if (admin) {
    body += `<div style="margin-top:8px;border-top:1px solid var(--line);padding-top:10px">
      <div style="font-size:12px;font-weight:800;color:var(--red);margin-bottom:6px">미완료 ${undone.length}명</div>
      <div style="font-size:13px;color:var(--muted);line-height:1.8">${undone.map(m=>esc(m.name)).join(', ') || '모두 완료!'}</div>
      <button class="btn ghost sm" style="width:100%;margin-top:12px" onclick="setSurvey()">설문 설정 (제목 · 링크)</button></div>`;
  }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box"><div class="mm-head"><div class="mm-name">설문조사</div><button class="mm-x" onclick="closeMemberCard()">×</button></div>${body}</div></div>`;
}
async function toggleSurveyDone(){
  const me = getMe(); if(me==null){ toast('로그인이 필요해요'); return; }
  const sv = curSurvey(); const done = Array.isArray(sv.done) ? [...sv.done] : [];
  const i = done.indexOf(me); if(i>=0) done.splice(i,1); else done.push(me);
  const next = { title:sv.title||'', link:sv.link||'', done };
  const bak = SURVEY; SURVEY = next;
  const ok = await saveSettings({ survey: next });
  if(ok){ showSurvey(); } else { SURVEY = bak; toast('저장 중 오류가 났어요'); }
}
async function setSurvey(){
  if(!isAdmin()) return;
  const sv = curSurvey();
  const title = prompt('설문 제목', sv.title||''); if(title==null) return;
  const link = prompt('설문 링크 (구글폼 응답용 viewform 링크)', sv.link||''); if(link==null) return;
  const next = { title:title.trim(), link:link.trim(), done: Array.isArray(sv.done)?sv.done:[] };
  const bak = SURVEY; SURVEY = next;
  const ok = await saveSettings({ survey: next });
  if(ok){ toast('설문을 저장했어요'); showSurvey(); } else { SURVEY = bak; toast('저장 중 오류가 났어요'); }
}
// 2026 SS 유니폼 사이즈 조사 (앱 내 입력·수정 · 미응답 추적)
function _umBox(title, body){
  let h=document.getElementById('mmHost'); if(!h){h=document.createElement('div');h.id='mmHost';document.body.appendChild(h);}
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box"><div class="mm-head"><div class="mm-name">${title}</div><button class="mm-x" onclick="closeMemberCard()">×</button></div>${body}</div></div>`;
}

/* ===== 팀 뽑기(드래프트) — 팀 리그 현장용. 감독 2명이 번갈아 뽑기 1/2/2/…/2/1 스네이크 ===== */
let draftState = null;
async function openDraft(){ try { await loadCapConfirm(statusMonth()); } catch(e){} draftState = null; switchTab('draft'); }   // 전체 화면(탭)으로 열기 — 자리 확인 최신화 후
function _draftInit(){
  const mo = statusMonth();
  let all = activeMembers(mo);
  if (capOn(mo)) {   // 정원제 달: 입금확인까지 마친 확정 회원만 명단에 (2026-08-16 총괄)
    const res = capResult(mo);
    all = res ? all.filter(m => res.active.includes(m.id))
              : all.filter(m => { const c = capConfirmOf(mo, m.id); return !!(c && c.s === 'active') && isDuesConfirmed(mo, m.id); });
  }
  // 이름순(가나다) — 예전엔 옛 팀시트(WHITE/BLACK/기타) 순이라 신규 회원이 맨 끝에 묻혀 '없다'로 보였다(2026-11-01 총괄)
  all = all.slice().sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  // 감독 자동 선택 — 리그 탭에서 지명된 감독(captains) 우선, 없으면 감독 추천 집계 상위 2명 (2026-11-01 총괄). 화면에서 바꿀 수 있음.
  let capA = null, capB = null, capFrom = '';
  try {
    if (isLeague(mo)) {
      const ids = new Set(all.map(m => m.id));
      let c = (leagueData(mo).captains || []).filter(id => ids.has(id));
      if (c.length >= 2) capFrom = '리그 지명 감독';
      else { c = lgRecTally(mo).ranked.map(x => x.id).filter(id => ids.has(id)).slice(0, 2); if (c.length >= 2) capFrom = '감독 추천 상위 2명'; }
      if (c.length >= 2) { capA = c[0]; capB = c[1]; }
    }
  } catch(e){}
  return { step:'setup', month:mo, all, capA, capB, capFrom, absent:new Set(), poolAll:[], turns:[], picks:[] };
}
// 팀 뽑기 전체 화면 렌더 (상단 제목 + 닫기)
function _draftPage(title, body){
  const el = document.getElementById('draftContent'); if(!el) return;
  el.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px">
      <div class="section-title" style="margin:0">${title}</div>
      <button class="btn ghost sm" onclick="switchTab('more')">닫기</button>
    </div>${body}`;
}
function draftMemName(id){ const m=(draftState.all||[]).find(x=>x.id===id); if(!m) return String(id); return `${esc(m.name)}${m.jersey!=null?` <span style="color:var(--muted);font-size:11px">${m.jersey}</span>`:''}`; }
function draftToggleCap(id){ const s=draftState; if(!s||s.step!=='setup')return; if(s.capA===id)s.capA=null; else if(s.capB===id)s.capB=null; else if(s.capA==null)s.capA=id; else if(s.capB==null)s.capB=id; else s.capB=id; s.absent.delete(id); draftRender(); }
function draftTogglePresent(id){ const s=draftState; if(!s||s.step!=='setup')return; if(id===s.capA||id===s.capB)return; if(s.absent.has(id))s.absent.delete(id); else s.absent.add(id); draftRender(); }
function buildDraftTurns(n){ const t=[]; let cap=0,rem=n; if(rem<=0)return t; t.push({cap:0,n:1}); rem--; cap=1; while(rem>0){ if(rem<=2){ t.push({cap,n:1}); rem--; if(rem>0){ cap=1-cap; t.push({cap,n:1}); rem--; } } else { t.push({cap,n:2}); rem-=2; cap=1-cap; } } return t; }
function draftStart(){ const s=draftState; if(!s)return; if(s.capA==null||s.capB==null){ toast('감독 2명을 선택해 주세요'); return; } s.poolAll=s.all.filter(m=>m.id!==s.capA&&m.id!==s.capB&&!s.absent.has(m.id)).map(m=>m.id); if(!s.poolAll.length){ toast('뽑을 인원이 없어요'); return; } s.turns=buildDraftTurns(s.poolAll.length); s.picks=[]; s.step='draft'; draftRender(); }
function draftCurTurn(){ const s=draftState; const k=s.picks.length; let acc=0; for(let i=0;i<s.turns.length;i++){ if(k<acc+s.turns[i].n) return {ti:i,inTurn:k-acc,turn:s.turns[i]}; acc+=s.turns[i].n; } return null; }
function draftPick(id){ const s=draftState; if(!s||s.step!=='draft')return; const c=draftCurTurn(); if(!c)return; s.picks.push({id,cap:c.turn.cap}); draftRender(); }
function draftUndo(){ const s=draftState; if(!s||!s.picks.length)return; s.picks.pop(); if(s.step==='done')s.step='draft'; draftRender(); }
function draftBack(){ const s=draftState; if(!s)return; s.step='setup'; s.picks=[]; draftRender(); }
function draftCopy(){ const s=draftState; if(!s)return; const nm=id=>{const m=s.all.find(x=>x.id===id);return m?m.name:id;}; const A=[s.capA,...s.picks.filter(p=>p.cap===0).map(p=>p.id)].map(nm); const B=[s.capB,...s.picks.filter(p=>p.cap===1).map(p=>p.id)].map(nm); copyText(`[팀 뽑기 · ${potmMonthLabel(s.month)}]\nA팀 (감독 ${nm(s.capA)}) ${A.length}명: ${A.join(', ')}\nB팀 (감독 ${nm(s.capB)}) ${B.length}명: ${B.join(', ')}`); }
function draftRender(){
  if(!draftState) draftState = _draftInit();
  const s=draftState;
  if(s.step==='setup'){
    const capChips = s.all.map(m=>{ const isA=s.capA===m.id,isB=s.capB===m.id; const bg=isA?'var(--win)':(isB?'#6d5db0':'transparent'); return `<button onclick="draftToggleCap(${m.id})" style="border:1px solid ${isA||isB?bg:'var(--line)'};background:${bg};color:${isA||isB?'#fff':'var(--cream)'};border-radius:999px;padding:5px 11px;margin:3px;font-family:inherit;font-size:13px;cursor:pointer">${esc(m.name)}${isA?' · A':isB?' · B':''}</button>`; }).join('');
    const presentList = s.all.filter(m=>m.id!==s.capA&&m.id!==s.capB).map(m=>{ const ob=s.absent.has(m.id); return `<button onclick="draftTogglePresent(${m.id})" style="border:1px solid ${ob?'var(--line)':'var(--accent)'};background:${ob?'transparent':'rgba(224,165,48,.12)'};color:${ob?'var(--muted)':'var(--cream)'};border-radius:999px;padding:5px 11px;margin:3px;font-family:inherit;font-size:13px;cursor:pointer">${esc(m.name)}${ob?' <span style="font-size:10px;opacity:.85">관전</span>':''}</button>`; }).join('');
    const nPresent = s.all.filter(m=>m.id!==s.capA&&m.id!==s.capB&&!s.absent.has(m.id)).length;
    const nObs = s.all.filter(m=>m.id!==s.capA&&m.id!==s.capB&&s.absent.has(m.id)).length;
    _draftPage('팀 뽑기 · 준비', `
      <p class="sub" style="margin:0 0 8px">${potmMonthLabel(s.month)} ${capOn(s.month)?'확정(입금확인 완료) 회원':'활동 회원'} 기준. ${(s.capFrom && s.capA && s.capB && !s.editCaps) ? '' : '감독 2명을 고르고, '}경기 안 하고 <b>구경할 사람은 눌러서 관전자</b>로 빼세요. (감독이 1·2·2·…·2·1 순으로 번갈아 뽑아요)</p>
      ${(capOn(s.month) && !s.all.length) ? '<p class="hint" style="margin:0 0 8px">아직 확정 회원이 없어요 — 회비판에서 입금확인이 진행되면 명단이 채워져요.</p>' : ''}
      ${(s.capFrom && s.capA && s.capB && !s.editCaps)
        // 감독이 정해져 있으면 고르는 단계를 건너뛴다 — 확인만 하고 필요할 때만 '변경' (2026-11-01 총괄: 왜 눌러야 하지?)
        ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:12px 0 4px;padding:10px 12px;border:1px solid var(--line);border-radius:10px">
             <span style="min-width:0;font-size:14px"><b style="color:var(--win)">${esc((s.all.find(m=>m.id===s.capA)||{}).name||'')}</b> <span style="color:var(--muted)">vs</span> <b style="color:#9a8ad6">${esc((s.all.find(m=>m.id===s.capB)||{}).name||'')}</b><span style="display:block;font-size:11px;color:var(--muted);margin-top:2px">${s.capFrom}</span></span>
             <button class="btn ghost sm" style="flex-shrink:0" onclick="draftState.editCaps=true;draftRender()">변경</button>
           </div>`
        : `<div style="font-size:12px;font-weight:800;color:var(--coffee);margin:12px 0 4px">감독 2명 <span style="color:var(--muted);font-weight:600">${(s.capA?1:0)+(s.capB?1:0)}/2</span></div>
      <div>${capChips}</div>`}
      <div style="font-size:12px;font-weight:800;color:var(--coffee);margin:14px 0 4px">참여 인원 <span style="color:var(--muted);font-weight:600">${nPresent}명 · 관전 ${nObs}명 (탭하면 관전자)</span></div>
      <div>${presentList||'<span class="hint">위에서 감독을 먼저 골라주세요</span>'}</div>
      <button class="btn accent" style="width:100%;margin-top:14px" onclick="draftStart()">뽑기 시작 (${nPresent}명)</button>`);
    return;
  }
  const teamA=[s.capA,...s.picks.filter(p=>p.cap===0).map(p=>p.id)];
  const teamB=[s.capB,...s.picks.filter(p=>p.cap===1).map(p=>p.id)];
  const picked=new Set(s.picks.map(p=>p.id));
  const pool=s.poolAll.filter(id=>!picked.has(id));
  const cur=draftCurTurn(); const done=!cur||!pool.length;
  const teamCol=(title,ids,color)=>`<div style="flex:1;min-width:0"><div style="font-size:12px;font-weight:800;color:${color};margin-bottom:6px">${title} <span style="color:var(--muted)">${ids.length}명</span></div>${ids.map((id,i)=>`<div style="font-size:13px;color:var(--cream);padding:3px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${i===0?'<b style="color:'+color+'">[감독]</b> ':''}${draftMemName(id)}</div>`).join('')}</div>`;
  let head;
  if(done){ head=`<div style="text-align:center;padding:9px;background:rgba(224,165,48,.14);border-radius:10px;font-weight:800;color:var(--accent);margin-bottom:12px">뽑기 완료</div>`; }
  else { const capId=(cur.turn.cap===0?s.capA:s.capB); const nm=(s.all.find(x=>x.id===capId)||{}).name||''; const left=cur.turn.n-cur.inTurn; head=`<div style="text-align:center;padding:9px;background:${cur.turn.cap===0?'rgba(70,179,129,.16)':'rgba(109,93,176,.18)'};border-radius:10px;margin-bottom:12px"><b style="color:${cur.turn.cap===0?'var(--win)':'#9a8ad6'}">${esc(nm)} 감독</b> 차례 · <b>${left}명</b> 뽑기 <span style="color:var(--muted);font-size:12px">(이번 턴 ${cur.turn.n}명)</span></div>`; }
  const poolHtml = done? '' : `<div style="font-size:12px;font-weight:800;color:var(--coffee);margin:12px 0 4px">남은 인원 ${pool.length}</div><div>${pool.map(id=>`<button onclick="draftPick(${id})" style="border:1px solid var(--accent);background:rgba(224,165,48,.1);color:var(--cream);border-radius:999px;padding:6px 12px;margin:3px;font-family:inherit;font-size:13px;cursor:pointer">${draftMemName(id)}</button>`).join('')}</div>`;
  _draftPage('팀 뽑기', `
    ${head}
    <div style="display:flex;gap:14px;padding:10px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)">${teamCol('A팀',teamA,'var(--win)')}${teamCol('B팀',teamB,'#9a8ad6')}</div>
    ${poolHtml}
    <div style="display:flex;gap:8px;margin-top:12px">
      <button class="btn ghost sm" style="flex:1" onclick="draftUndo()" ${s.picks.length?'':'disabled'}>되돌리기</button>
      ${done?`<button class="btn accent sm" style="flex:1" onclick="draftCopy()">결과 복사</button>`:''}
      <button class="btn ghost sm" style="flex:1" onclick="draftBack()">처음부터</button>
    </div>
    ${(done && isAdmin() && isLeague(s.month)) ? `
    <div style="margin-top:14px;padding:12px;border:1px solid var(--line);border-radius:12px">
      <b style="font-size:13px;color:#ece6d2">${parseInt(s.month.split('-')[1],10)}월 리그 팀으로 저장</b>
      <div class="hint" style="margin:2px 0 10px">저장하면 홈·참석 명단·소개 페이지가 화이트/블랙으로 나뉘어요. 관전자는 저장하지 않아요.</div>
      <div style="display:flex;gap:8px">
        <button class="btn accent sm" style="flex:1" onclick="draftSaveLeague(0)">A팀 화이트 · B팀 블랙</button>
        <button class="btn accent sm" style="flex:1" onclick="draftSaveLeague(1)">A팀 블랙 · B팀 화이트</button>
      </div>
    </div>` : ''}`);
}
// 팀 뽑기 결과 → 리그 팀 배정(white/black) 저장. 감독도 함께 지명 (2026-11-01 총괄: 결과를 따로 보내지 않아도 되게)
async function draftSaveLeague(aIsBlack){
  const s = draftState; if (!s || !isAdmin() || !isLeague(s.month)) return;
  const A = [s.capA, ...s.picks.filter(p => p.cap === 0).map(p => p.id)];
  const B = [s.capB, ...s.picks.filter(p => p.cap === 1).map(p => p.id)];
  const white = aIsBlack ? B : A, black = aIsBlack ? A : B;
  const nm = id => (s.all.find(x => x.id === id) || {}).name || '';
  const cur = leagueData(s.month);
  if (((cur.white||[]).length + (cur.black||[]).length) && !confirm('이미 저장된 팀 배정이 있어요. 이 결과로 바꿀까요?')) return;
  if (!(await saveLeaguePatch(s.month, { white, black, captains: [s.capA, s.capB], teamsAt: Date.now() }))) { toast('저장 중 오류가 났어요'); return; }
  toast(`저장했어요 — 화이트 ${white.length}명(감독 ${nm(white[0])}) · 블랙 ${black.length}명(감독 ${nm(black[0])})`);
}
async function showUniform(){
  try{ if(USE_DB){ const {data:row}=await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); if(row&&row.data){ _settingsCache=row.data; UNIFORM=row.data.uniform||UNIFORM; } } }catch(e){}
  const me=getMe(); const admin=isAdmin();
  const roster=uniformRoster();
  const meM = me!=null ? roster.find(x=>x.id===me) : null;
  const mySize = meM ? uniformSizeOf(meM) : null;
  const confIds = (UNIFORM && UNIFORM.confirmedIds) || [];
  const myConfirmed = me!=null && confIds.includes(me);
  let body = `<p class="sub" style="margin:0 0 12px">2026 SS 유니폼 사이즈 ${UNIFORM_LOCKED?'— <b>주문 확정으로 마감</b>됨 (수정 불가)':'를 골라주세요. (단위 cm · 상의)'}</p>`;
  if(meM){
    if(UNIFORM_LOCKED){
      body += `<div class="field"><label>내 사이즈 <span style="color:var(--muted);font-weight:400">등번호 ${meM.jersey!=null?meM.jersey:'-'}</span></label>
        <div class="sv-text" style="opacity:.85">${mySize?esc(mySize):'미입력'}</div></div>
        <p class="hint" style="text-align:center;margin-top:6px">유니폼 주문이 확정되어 <b>수정할 수 없어요</b>. 변경이 필요하면 운영진(박승한)에게 문의해 주세요.</p>`;
    } else if(myConfirmed){
      body += `<div class="field"><label>내 사이즈 <span style="color:var(--muted);font-weight:400">등번호 ${meM.jersey!=null?meM.jersey:'-'}</span></label>
        <div class="sv-text" style="opacity:.85">${mySize?esc(mySize):'미입력'} <span style="color:var(--win);font-size:12px;font-weight:800;margin-left:4px">확정됨</span></div></div>
        <p class="hint" style="text-align:center;margin-top:6px">확정됐어요. 수정하려면 운영진(박승한)에게 문의해 주세요.</p>`;
    } else {
      body += `<div class="field"><label>내 사이즈 <span style="color:var(--muted);font-weight:400">등번호 ${meM.jersey!=null?meM.jersey:'-'}</span></label>
        <select id="unifSel" class="sv-text">${['<option value="">사이즈 선택</option>'].concat(UNIFORM_SIZES.map(s=>`<option value="${s}" ${mySize===s?'selected':''}>${s}</option>`)).join('')}</select></div>
        <button class="btn accent" style="width:100%;margin-top:8px" onclick="saveMyUniform()">${mySize?'수정 저장':'제출'}</button>
        ${mySize?`<button class="btn sm" style="width:100%;margin-top:6px;background:var(--win);color:#fff;border:none" onclick="confirmMyUniform()">사이즈 확정</button>`:''}`;
    }
  } else {
    body += `<div class="empty" style="font-size:13px">조사 대상이 아니에요.</div>`;
  }
  const doneCount = roster.filter(m=>uniformSizeOf(m)).length;
  const confCount = roster.filter(m=>confIds.includes(m.id)).length;
  body += `<p class="hint" style="margin-top:10px">응답 <b style="color:#ece6d2">${doneCount}</b> / ${roster.length}명 · 확정 <b style="color:var(--win)">${confCount}</b>명</p>`;
  if(admin && UNIFORM_LOCKED){
    body += `<div style="margin-top:8px;border-top:1px solid var(--line);padding-top:10px"><button class="btn ghost sm" style="width:100%" onclick="showUniformAll()">전체 응답 보기 (읽기전용)</button></div>`;
  } else if(admin){
    const undone = roster.filter(m=>!uniformSizeOf(m));
    body += `<div style="margin-top:8px;border-top:1px solid var(--line);padding-top:10px">
      <div style="font-size:12px;font-weight:800;color:var(--red);margin-bottom:6px">미응답 ${undone.length}명 <span style="color:var(--muted);font-weight:400">· 이름 눌러 대리 입력</span></div>
      <div style="line-height:2.1">${undone.length?undone.map(m=>`<button onclick="pickUniformFor(${m.id})" style="background:none;border:1px solid var(--line);border-radius:6px;color:var(--cream);font-family:inherit;font-size:12px;padding:3px 9px;margin:2px 4px 2px 0;cursor:pointer">${esc(m.name)}</button>`).join(''):'<span style="font-size:13px;color:var(--muted)">모두 완료!</span>'}</div>
      <button class="btn ghost sm" style="width:100%;margin-top:12px" onclick="showUniformAll()">전체 응답 보기</button></div>`;
    if(meName()==='박승한'){
      const confList = roster.filter(m=>confIds.includes(m.id));
      body += `<div style="margin-top:8px;border-top:1px solid var(--line);padding-top:10px">
        <div style="font-size:12px;font-weight:800;color:var(--win);margin-bottom:6px">확정 ${confList.length}명 <span style="color:var(--muted);font-weight:400">· 눌러서 확정 해제</span></div>
        <div style="line-height:2.1">${confList.length?confList.map(m=>`<button onclick="unconfirmUniformFor(${m.id})" style="background:var(--win-bg);border:1px solid var(--win);border-radius:6px;color:var(--win);font-family:inherit;font-size:12px;font-weight:800;padding:3px 9px;margin:2px 4px 2px 0;cursor:pointer">${esc(m.name)} ${esc(uniformSizeOf(m))} ✕</button>`).join(''):'<span style="font-size:13px;color:var(--muted)">아직 없음</span>'}</div></div>`;
    }
  }
  _umBox('유니폼 사이즈 조사', body);
}
// 유니폼 저장: DB 최신값을 다시 읽어 delta만 적용(동시 확정/변경 유실 방지). patchFn이 false 반환 시 중단.
async function saveUniformPatch(patchFn){
  let cur = {};
  try {
    if (USE_DB){ const {data:row}=await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); cur=(row&&row.data)||{}; _settingsCache=cur; }
    else { cur = await fetchSettings(); }
  } catch(e){ try{ cur = await fetchSettings(); }catch(_){ cur={}; } }
  const uni = { sizes: Object.assign({}, (cur.uniform&&cur.uniform.sizes)||{}), confirmedIds: [...((cur.uniform&&cur.uniform.confirmedIds)||[])] };
  if (patchFn(uni) === false) return 'abort';
  UNIFORM = uni;
  return await saveSettings({ uniform: uni });
}
async function saveMyUniform(){
  if(UNIFORM_LOCKED){ toast('유니폼 주문이 확정되어 수정할 수 없어요'); return; }
  const me=getMe(); if(me==null){ toast('로그인이 필요해요'); return; }
  const sel=document.getElementById('unifSel'); const v=sel?sel.value:'';
  if(!v){ toast('사이즈를 선택해 주세요'); return; }
  const res=await saveUniformPatch(u=>{ if(u.confirmedIds.includes(me)) return false; u.sizes[me]=v; });
  if(res==='abort'){ toast('확정된 사이즈예요. 운영진(박승한)에게 문의해 주세요'); showUniform(); return; }
  if(res){ toast('저장했어요'); showUniform(); } else { toast('저장 중 오류가 났어요'); }
}
async function confirmMyUniform(){
  if(UNIFORM_LOCKED){ toast('유니폼 주문이 확정되어 수정할 수 없어요'); return; }
  const me=getMe(); if(me==null){ toast('로그인이 필요해요'); return; }
  const sz = uniformSizeOf(uniformRoster().find(x=>x.id===me)||{});
  if(!sz){ toast('먼저 사이즈를 선택·저장해 주세요'); return; }
  const res=await saveUniformPatch(u=>{ if(!u.confirmedIds.includes(me)) u.confirmedIds.push(me); });
  if(res && res!=='abort'){ toast('사이즈를 확정했어요'); showUniform(); } else if(res!=='abort'){ toast('저장 중 오류가 났어요'); }
}
async function unconfirmUniformFor(id){
  if(UNIFORM_LOCKED){ toast('유니폼 주문이 확정되어 수정할 수 없어요'); return; }
  if(meName()!=='박승한'){ toast('확정 해제는 박승한(운영진)만 가능해요'); return; }
  const res=await saveUniformPatch(u=>{ u.confirmedIds=u.confirmedIds.filter(x=>x!==id); });
  if(res && res!=='abort'){ toast('확정을 해제했어요'); showUniform(); } else if(res!=='abort'){ toast('저장 중 오류가 났어요'); }
}
function showUniformAll(){
  if(!isAdmin()) return;
  const roster=uniformRoster();
  const savedMap = (UNIFORM&&UNIFORM.sizes)||{};
  const rows=roster.map(m=>{
    const sz=uniformSizeOf(m);
    const seedSz=UNIFORM_SEED[m.name];
    const changed = savedMap[m.id]!=null && seedSz!=null && String(savedMap[m.id])!==String(seedSz);
    const tag = changed ? ` <span style="color:var(--win);font-size:11px;font-weight:800">변경</span> <span style="color:var(--muted);font-size:11px;font-weight:400">(${esc(seedSz)}→)</span>` : '';
    return `<div onclick="pickUniformFor(${m.id})" style="display:flex;justify-content:space-between;align-items:center;font-size:13px;padding:8px 0;border-bottom:1px solid var(--line);cursor:pointer"><span style="color:var(--cream)">${m.jersey!=null?`<span style="color:var(--muted)">${m.jersey}</span> `:''}${esc(m.name)}</span><span style="color:${sz?'var(--accent)':'var(--muted)'};font-weight:800;white-space:nowrap">${tag}${sz||'미응답'} ›</span></div>`;
  }).join('');
  const changedCount = roster.filter(m=>{ const seedSz=UNIFORM_SEED[m.name]; return savedMap[m.id]!=null && seedSz!=null && String(savedMap[m.id])!==String(seedSz); }).length;
  _umBox('유니폼 전체 응답', `<p class="hint" style="margin:0 0 8px">${UNIFORM_LOCKED?'주문 확정 · 읽기전용':'이름 눌러 수정'} · 변경 ${changedCount}명</p>${rows}<button class="btn ghost sm" style="width:100%;margin-top:12px" onclick="showUniform()">← 돌아가기</button>`);
}
function pickUniformFor(id){
  if(!isAdmin()) return;
  if(UNIFORM_LOCKED){ toast('유니폼 주문이 확정되어 수정할 수 없어요'); return; }
  const m = uniformRoster().find(x=>x.id===id); if(!m) return;
  const cur = uniformSizeOf(m);
  _umBox('사이즈 대리 입력', `<p class="sub" style="margin:0 0 12px">${esc(m.name)} <span style="color:var(--muted)">등번호 ${m.jersey!=null?m.jersey:'-'}</span></p>
    <select id="unifSelA" class="sv-text">${['<option value="">사이즈 선택</option>'].concat(UNIFORM_SIZES.map(s=>`<option value="${s}" ${cur===s?'selected':''}>${s}</option>`)).join('')}</select>
    <button class="btn accent" style="width:100%;margin-top:10px" onclick="saveUniformFor(${id})">저장</button>
    <button class="btn ghost sm" style="width:100%;margin-top:6px" onclick="showUniform()">← 돌아가기</button>`);
}
async function saveUniformFor(id){
  if(!isAdmin()) return;
  if(UNIFORM_LOCKED){ toast('유니폼 주문이 확정되어 수정할 수 없어요'); return; }
  const sel=document.getElementById('unifSelA'); const v=sel?sel.value:'';
  if(!v){ toast('사이즈를 선택해 주세요'); return; }
  const res=await saveUniformPatch(u=>{ if(u.confirmedIds.includes(id)) return false; u.sizes[id]=v; });
  if(res==='abort'){ toast('확정된 사이즈예요. 확정 해제 후 변경해 주세요'); showUniform(); return; }
  if(res){ toast('저장했어요'); showUniform(); } else { toast('저장 중 오류가 났어요'); }
}
// 경기 결과 관리 (운영진)
function showResults(){
  if(!isAdmin()) return;
  const res = curResults();
  const months = Object.keys(res).sort().reverse();
  const rows = months.map(mo=>{ const w=res[mo]; const col=w==='BLACK'?'#ece6d2':(w==='WHITE'?'#ddd6b6':'var(--muted)'); const lbl=w==='draw'?'무승부':w+' 승'; return `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)"><span style="color:var(--cream);font-size:13px">${potmMonthLabel(mo)}</span><span style="color:${col};font-weight:800;font-size:13px">${lbl}</span></div>`; }).join('');
  _umBox('경기 결과', `<p class="hint" style="margin:0 0 8px">월별 승리 팀</p>${rows||'<div class="empty" style="font-size:13px">기록이 없어요.</div>'}<button class="btn accent sm" style="width:100%;margin-top:12px" onclick="setResult()">결과 입력 / 수정</button>`);
}
async function setResult(){
  if(!isAdmin()) return;
  const mo = prompt('월 (YYYY-MM)', potmMonth()); if(mo==null) return;
  if(!/^\d{4}-\d{2}$/.test(mo.trim())){ toast('YYYY-MM 형식으로 입력해 주세요'); return; }
  const w = prompt('승리 팀 (WHITE / BLACK / draw)', 'BLACK'); if(w==null) return;
  const u = w.trim().toUpperCase(); const val = (u==='WHITE'||u==='BLACK') ? u : (w.trim().toLowerCase()==='draw' ? 'draw' : null);
  if(!val){ toast('WHITE / BLACK / draw 중 입력해 주세요'); return; }
  const results = Object.assign({}, curResults()); results[mo.trim()] = val;
  const bak = RESULTS; RESULTS = results;
  const ok = await saveSettings({ results });
  if(ok){ toast('저장했어요'); showResults(); } else { RESULTS = bak; toast('저장 중 오류가 났어요'); }
}
async function fetchAttendance(sessionId) {
  if (!sessionId) sessionId = (await nearestSession()).id;
  if (USE_DB) {
    const { data, error } = await sb.from('attendance').select('member_id, status').eq('session_id', sessionId);
    if (error) { return []; }
    return maybeOff(await sessDateOf(sessionId)) ? (data||[]).filter(x => x.status !== 'maybe') : data;   // 1월 세션부터 미정 = 미응답
  }
  let a=[]; try { a = JSON.parse(localStorage.getItem(ATT_STORE)) || []; } catch(e){}
  const _off = maybeOff(await sessDateOf(sessionId));
  return a.filter(x=>x.session_id===sessionId && !(_off && x.status === 'maybe'));
}
// 최근 3개월 출석률(%): 팀빌더 sessions(과거 경기 기록) 기준. 가입 전·휴면 달은 분모에서 제외.
function recent3Rate(tp, sessions) {
  if (!tp || !Array.isArray(sessions)) return null;
  const cut = new Date(); cut.setMonth(cut.getMonth() - 3);
  const cutStr = cut.toISOString().slice(0, 10);
  const jd = tp.joinDate || '';
  const dorm = new Set(tp.dormantMonths || []);
  let den = 0, num = 0;
  sessions.forEach(s => {
    const d = s.date || ''; if (!d || d < cutStr) return;
    if (jd && d < jd) return;                 // 가입 전 제외
    if (dorm.has(d.slice(0, 7))) return;      // 휴면 달 제외
    den++;
    if (Array.isArray(s.attendees) && s.attendees.includes(tp.id)) num++;
  });
  return den ? Math.round(num / den * 100) : null;
}
// 두 날짜 사이 개월 수(내림) — 탈퇴~재가입 공백 계산용
function monthsBetween(aIso, bIso) {
  const a = new Date(aIso), b = new Date(bIso);
  if (isNaN(a) || isNaN(b)) return 0;
  let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) m -= 1;
  return Math.max(0, m);
}
// 가입일로부터 함께한 개월 수
// 멤버 현황 칩 아이콘 — 모두 원형 18px, 안쪽 그림은 currentColor(단순 도형: 왕관·위화살표·하트·새싹)
const SQ_ICON = {
  mvp:  `<span class="sq-ic mvp" title="이달의 선수(MVP)"><svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M2 12h12v1.6H2zM2 10.5 1 4l3.6 2.6L8 2.2l3.4 4.4L15 4l-1 6.5z" fill="currentColor"/></svg></span>`,
  grow: `<span class="sq-ic grow" title="성장상"><svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M8 13.5V3.5M3.5 8 8 3.5 12.5 8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg></span>`,
  new:  `<span class="sq-ic new" title="신규 회원(가입 3개월)"><svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M8 14.5V8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><path d="M8 8.6C8 5.4 5.8 3.2 2.2 3.2c0 3.6 2.2 5.6 5.8 5.4zM8 8.6c0-3.2 2.2-5.4 5.8-5.4 0 3.6-2.2 5.6-5.8 5.4z" fill="currentColor"/></svg></span>`,
  tx:   `<span class="sq-ic tx" title="감사한 분"><svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M8 14 2.6 8.7A3.3 3.3 0 0 1 7.3 4l.7.7.7-.7a3.3 3.3 0 0 1 4.7 4.7z" fill="currentColor"/></svg></span>`,
};
// 신규 회원 — 가입한 달부터 3개월(가입 달 + 2개월, 예: 10/3 가입 → 12월 말까지). 멤버 현황 칩엔 이름 뒤 민트 새싹 아이콘,
// 칩을 눌러 연 멤버 카드에 '신규' 뱃지(2026-10-03 총괄)
function isNewMember(p, monthStr){
  const jd = p && p.joinDate; if (!jd || /^(former|friends)$/.test(p.status||'')) return false;
  const [jy, jm] = jd.slice(0,7).split('-').map(Number);
  const [y, m] = (monthStr || nowMonthStr()).split('-').map(Number);
  const diff = (y - jy) * 12 + (m - jm);
  return diff >= 0 && diff <= 2;
}
function monthsSince(iso) {
  if (!iso) return 0;
  const j = new Date(iso); if (isNaN(j)) return 0;
  const n = new Date();
  let m = (n.getFullYear() - j.getFullYear()) * 12 + (n.getMonth() - j.getMonth());
  if (n.getDate() < j.getDate()) m -= 1;
  return Math.max(0, m);
}
async function setAttendance(sessionId, memberId, status) {
  if (status === 'maybe' && maybeOff(await sessDateOf(sessionId))) { toast("이 세션은 참석/불참만 고를 수 있어요"); return false; }
  if (USE_DB) {
    const { error } = await sb.from('attendance').upsert(
      { session_id:sessionId, member_id:memberId, status, updated_at:new Date().toISOString() },
      { onConflict:'session_id,member_id' });
    if (error) { toast('저장 오류: ' + error.message); return false; }
    return true;
  }
  let a=[]; try { a = JSON.parse(localStorage.getItem(ATT_STORE)) || []; } catch(e){}
  a = a.filter(x=>!(x.session_id===sessionId && x.member_id===memberId));
  a.push({ session_id:sessionId, member_id:memberId, status });
  localStorage.setItem(ATT_STORE, JSON.stringify(a)); return true;
}

let attMe = null;
let attSessionId = null;
let attTeamView = false;     // 참석 탭: 팀별 보기 on/off
let _attLgAutoSid = null;    // 리그 세션 팀별 보기 자동 ON 1회 처리(세션별)
let teamSplitOn = true;      // 이번 달 팀 구분(WHITE/BLACK) 사용 여부 (운영진 설정)
let attFilter = 'yes';       // 명단 현황 상태 필터: yes(참석)/no(불참)/maybe(미정)/none(미응답). 기본 참석
let _attRows = null;         // 상태별 명단 행 캐시(필터 즉시 전환용 · 재렌더 없이)
function toggleAttTeam(){ attTeamView = !attTeamView; rerender(renderAtt); }
function setAttFilter(st){
  attFilter = st;
  if (attTeamView) {   // 팀별 보기 유지 — 선택한 상태를 팀별로 보여준다 (2026-08-31 총괄. 게스트만 일반뷰)
    if (st === 'guest') attTeamView = false;
    rerender(renderAtt); return;
  }
  const b = document.getElementById('attListBody'); if (b && _attRows) b.innerHTML = _attRows[st] || '';
  const lbl = document.getElementById('attFilterLabel'); if (lbl) lbl.textContent = ({yes:'참석',no:'불참',maybe:'미정',none:'미응답',guest:'게스트'})[st] || '명단';
  const rs = document.getElementById('attRosterStat'); if (rs) rs.textContent = attStatText(st);
  document.querySelectorAll('.att-counts .att-cnt').forEach(c=>c.classList.toggle('sel', c.classList.contains(st)));
  const gw = document.getElementById('apGuestWrap'); if (gw) gw.style.display = (st==='guest' && isAdmin()) ? 'block' : 'none';   // 게스트는 참석 명단에 합쳐 보여주므로, 취소 버튼 카드는 운영진·게스트 필터에서만
}
// 명단 제목 옆 숫자 — 선택한 칸(참석·불참·미정·미응답·게스트)에 맞춰 'N/전체명' (2026-12-01 총괄)
function attStatText(st){
  const b = _attBase; if (!b) return '';
  const ga = b.gaMember + (GUEST_EXTRA[b.sid]||0);
  if (st === 'guest') return `${ga}명`;
  const n = ({ yes: b.yesM + ga, no: b.no, maybe: b.maybe, none: b.membersLen - b.yesM - b.no - b.maybe })[st];
  return n == null ? '' : `${n}/${b.membersLen}명`;
}
// 참석 명단 행 = 멤버 참석 + (구분선) 게스트. 게스트가 없으면 멤버만
function attYesRowsHtml(sid, memberRows){
  const ga = GUEST_REQS.filter(g=>g.sid===sid&&g.status==='approved').length + (GUEST_EXTRA[sid]||0);
  const empty = '<div class="empty" style="font-size:13px;padding:16px 0;text-align:center">해당 인원이 없어요.</div>';
  if (!ga) return memberRows || empty;
  return (memberRows || '') + `<div style="font-size:11.5px;font-weight:800;color:var(--win);margin:10px 0 2px;padding-top:8px;border-top:1px dashed var(--line)">게스트 ${ga}명</div>` + guestRowsHtml(sid);
}
// 게스트 명단 행(승인된 멤버 게스트 + 외부 게스트) — 게스트 필터 표시용
function guestRowsHtml(sid){
  const ga = GUEST_REQS.filter(g=>g.sid===sid&&g.status==='approved');
  const gx = GUEST_EXTRA[sid]||0;
  const gLabel = `<span class="js" style="width:auto;flex-shrink:0;color:var(--win);font-weight:800;font-size:11px">게스트</span>`;
  let r = ga.map(g=>`<div class="att-row">${gLabel}<span class="nm">${esc(g.name)}</span><span class="st"></span></div>`).join('');
  if (gx>0) r += `<div class="att-row">${gLabel}<span class="nm">외부 게스트</span><span class="st" style="color:var(--win);font-weight:800;font-size:13px">${gx}명</span></div>`;
  return r || '<div class="empty" style="font-size:13px;padding:16px 0;text-align:center">게스트가 없어요.</div>';
}
// 참석 신청 마감: 세션에 deadline이 있으면 그 날 23:59, 없으면 매치일 직전 일요일(전주 일요일)
function autoDeadline(dateStr){
  if(!dateStr) return null;
  const d = new Date(dateStr+'T00:00:00');
  const day = d.getDay();              // 0=일
  const back = day===0 ? 7 : day;      // 직전 일요일까지
  d.setDate(d.getDate()-back);
  d.setHours(23,59,59,999);
  return d;
}
function autoDeadlineStr(dateStr){
  const d = autoDeadline(dateStr);
  if(!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function sessionDeadline(s){
  if(!s) return null;
  if(s.deadline){ const d = new Date(s.deadline+'T23:59:59'); if(!isNaN(d)) return d; }
  return autoDeadline(s.date);
}
function deadlineLabel(dl){
  if(!dl) return '';
  const days=['일','월','화','수','목','금','토'];
  return `${dl.getMonth()+1}/${dl.getDate()}(${days[dl.getDay()]}) 23:59`;
}
// 운영진 일괄 수정용 드래프트 (출석) — 클릭은 로컬에만 반영, 저장 시 일괄 DB 반영
let attDraft = {};      // memberId -> 'yes'|'no'|'maybe'|'none'
let attMapDB = {};      // 현재 DB 상태 스냅샷
let attCollapsed = {};  // 명단 그룹 접힘 상태 (key -> true=접힘)
function toggleAttGrp(k, btn){ attCollapsed[k] = !attCollapsed[k]; if(btn && btn.parentNode) btn.parentNode.classList.toggle('collapsed', attCollapsed[k]); }
async function renderAtt() {
  const el = document.getElementById('attContent');
  if (!el.innerHTML.trim()) el.innerHTML = `<div class="empty">불러오는 중...</div>`;   // 첫 로드만 로딩 표시(세션 전환 시 깜빡임 방지)
  await freshGuestReqs();   // 게스트 신청 최신화
  const sessions = await upcomingSessions();
  await loadCapConfirmForSessions(sessions);   // 정원제 달 응답 자격 게이트용
  if (attSessionId == null || !sessions.some(s=>s.id===attSessionId)) attSessionId = sessions[0].id;
  const sess = sessions.find(s=>s.id===attSessionId);
  const dl = sessionDeadline(sess);
  const closed = dl ? (new Date() > dl) : false;
  const admin = isAdmin();
  const month = potmMonth();
  // 참석 명단 = 세션 월 기준. 세션 속성 반영: allowDormant(휴면 포함) · duesOnly(회비 납부자만)
  if (attFilter === 'maybe' && maybeOff(sess)) attFilter = 'yes';   // 미정 칸이 없는 세션으로 옮겨오면 참석 명단으로
  const sessMonth = (sess.date||'').slice(0,7);
  const [smY, smM] = sessMonth.split('-').map(Number);
  const sessMonthEnd = new Date(smY, smM, 0);
  let members;
  if (sess.allowDormant) {
    // 싸커피 데이 등: 휴면 포함 전원(탈퇴·친구 제외, 가입월 이후)
    members = ROSTER.filter(p => { const st = p.status||'active'; if (st==='former'||st==='friends') return false; return p.joinDate && new Date(p.joinDate) <= sessMonthEnd; })
      .map(p => { const t = TEAM_SHEET[p.name] || { team:'기타' }; return { ...p, jersey:t.jersey, eng:t.eng||'', team:t.team, cap:!!t.cap }; });
  } else {
    // ⚠️ activeMembers()는 dormantMonths 기준이라 '휴면→활동(activeMonths 예외)' 전환자를 놓친다.
    //    가입 조건 명단을 isDormantFor(activeMonths 반영)로 걸러 활동 회원을 산출한다.
    const TEAM_ORDER = { 'WHITE':0, 'BLACK':1, '기타':2 };
    members = ROSTER.filter(p => { const st = p.status||'active'; if (st==='former'||st==='friends') return false; return p.joinDate && new Date(p.joinDate) <= sessMonthEnd; })
      .filter(p => !isDormantFor(p, sessMonth))
      .filter(p => !capSeatBlock(p, sessMonth))   // 정원제 달: 확정 전엔 유지 확정자만 명단에 (확정 후엔 isDormantFor가 result 기준으로 거름)
      .map(p => { const t = TEAM_SHEET[p.name] || { team:'기타' }; return { ...p, jersey:t.jersey, eng:t.eng||'', team:t.team, cap:!!t.cap }; })
      .sort((a,b)=> (TEAM_ORDER[a.team]-TEAM_ORDER[b.team]) || ((a.jersey??999)-(b.jersey??999)) || a.name.localeCompare(b.name,'ko'));
  }
  let duesPaidSet = null;
  if (sess.duesOnly) {
    const _dd = await fetchDues(sessMonth);
    duesPaidSet = new Set(_dd.filter(d => d.paid).map(d => d.member_id));
    members = members.filter(m => duesPaidSet.has(m.id));
  }
  attMe = getMe();
  const att = await fetchAttendance(sess.id);
  const map = {}; att.forEach(a=>{ map[a.member_id]=a.status; });
  attMapDB = map;
  // 운영진 드래프트가 있으면 그 값을 우선 적용해 표시
  const eff = id => (id in attDraft) ? attDraft[id] : (map[id]||'none');
  const gaCount = guestCountOf(sess.id);   // 승인된 멤버 게스트 + 외부 게스트(박승한 지정) — 멤버 참석과 별도 집계
  const yesM = members.filter(m=>eff(m.id)==='yes').length;   // 멤버 참석
  const no  = members.filter(m=>eff(m.id)==='no').length;
  const maybe = members.filter(m=>eff(m.id)==='maybe').length;
  const none = members.length - yesM - no - maybe;   // 미응답(멤버 기준)
  const respondedCnt = yesM + no + maybe;            // 멤버 응답 인원(게스트 제외)
  _attBase = { sid: sess.id, yesM, no, maybe, membersLen: members.length, gaMember: GUEST_REQS.filter(g=>g.sid===sess.id&&g.status==='approved').length };
  const mine = attMe ? map[attMe] : null;
  const nDraft = admin ? Object.keys(attDraft).length : 0;

  // 세션별 내 응답 상태 → 미응답(none)인 세션 칩에 빨간 점 (미정/참석/불참은 '응답함'으로 간주)
  let sessNeedResp = {};
  if (attMe != null) {
    try {
      const _all = await Promise.all(sessions.map(s => fetchAttendance(s.id)));
      const _meP = ROSTER.find(x => x.id === attMe);
      sessions.forEach((s, i) => {
        const a = (_all[i]||[]).find(x => x.member_id === attMe);
        if ((a ? a.status : 'none') !== 'none') return;               // 이미 응답함
        const sm = (s.date||'').slice(0,7);
        if (_meP && !s.allowDormant && isDormantFor(_meP, sm)) return;  // 참여 대상 아님
        if (_meP && !s.allowDormant && capSeatBlock(_meP, sm)) return;  // 정원제 달 미등록 — 응답 못 하니 빨간 점도 안 찍음
        const _dl2 = sessionDeadline(s);
        if (_dl2 && new Date() > _dl2 && !isAdmin()) return;            // 마감됨
        sessNeedResp[s.id] = true;
      });
    } catch(e){}
  }

  let html = '';
  if (sessions.length > 1) {
    html += `<div class="sess-tabs">${sessions.map(s=>`<button class="sess-chip ${s.id===attSessionId?'on':''}" onclick="pickAttSession('${s.id}')">${esc(sessChipLabel(s))}${sessNeedResp[s.id]?'<span class="chip-dot"></span>':''}</button>`).join('')}</div>`;
  }
  const _alg = isLeague(sess.date);
  html += `
    <div class="session-card">
      <span style="display:inline-block;font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;margin-bottom:6px;background:${_alg?'var(--gold)':'rgba(255,255,255,.12)'};color:${_alg?'var(--bg)':'var(--cream)'}">${_alg?'팀 리그':'일반'}</span>
      <div class="lbl">${sess.label?esc(sess.label):'참석 체크'}</div>
      <div class="when">${fmtSessionDate(sess.date, sess.time, sess.endTime, sess.allDay, sess.endDate)}</div>
      <div class="where">${sessPlaceHtml(sess)}</div>
    </div>`;

  const meActive = attMe && members.some(m=>m.id===attMe);
  if (!attMe) {
    html += `<div class="card"><div class="empty">로그인이 필요해요.</div></div>`;
  } else if (!meActive) {
    const _meP = attMe != null ? ROSTER.find(x => x.id === attMe) : null;
    const _st = _meP ? (_meP.status||'active') : 'former';
    const _joined = _meP && _st!=='former' && _st!=='friends' && _meP.joinDate && new Date(_meP.joinDate) <= sessMonthEnd;
    const _dormBlocked = _joined && !sess.allowDormant && isDormantFor(_meP, sessMonth);
    const _baseOK = _joined && (sess.allowDormant || !isDormantFor(_meP, sessMonth));
    const _capBlk = (_joined && !sess.allowDormant && !_dormBlocked) ? capSeatBlock(_meP, sessMonth) : null;
    if (_capBlk) {
      const _cm = capBlockMsg('cap-'+_capBlk, sessMonth);
      const _capBtn = _capBlk==='unconfirmed' ? `<button class="btn accent" style="margin-top:10px;width:100%" onclick="switchTab('home')">활동 선택하기</button>`
        : _capBlk==='unpaid' ? `<button class="btn accent" style="margin-top:10px;width:100%" onclick="switchTab('dues')">회비 내기</button>`
        : _capBlk==='optout' ? `<button class="btn ghost sm" style="margin-top:10px;width:100%" onclick="switchTab('home')">활동으로 변경</button>` : '';
      html += `<div class="card"><h2>${esc(meName())} 님</h2><p class="sub">${_cm}</p>${_capBtn}</div>`;
    } else if (_dormBlocked) {
      const gs = guestStatusOf(sess.id, attMe);
      if (gs === 'approved') html += `<div class="card"><h2>${esc(meName())} 님</h2><p class="sub">게스트 참석이 <b style="color:var(--win)">확정</b>됐어요. 아래 명단 '게스트'에 표시돼요.</p></div>`;
      else if (gs === 'pending') html += `<div class="card"><h2>${esc(meName())} 님</h2><p class="sub">게스트 신청 완료 · <b>운영진 승인 대기중</b>이에요.</p><button class="btn ghost sm" style="margin-top:10px;width:100%" onclick="cancelGuest('${sess.id}',${attMe})">신청 취소</button></div>`;
      else html += `<div class="card"><h2>${esc(meName())} 님</h2><p class="sub">이번 달 휴면이에요. 이 세션에 <b>게스트로 참여</b>하려면 신청하세요. (운영진 승인 후 확정)</p><button class="btn accent" style="margin-top:10px;width:100%" onclick="requestGuest('${sess.id}')">게스트로 신청</button></div>`;
    } else if (sess.duesOnly && _baseOK && duesPaidSet && !duesPaidSet.has(attMe)) {
      html += `<div class="card"><h2>${esc(meName())} 님</h2><p class="sub">${smM}월 회비를 납부해야 참석 신청할 수 있어요.</p><button class="btn accent" style="margin-top:10px;width:100%" onclick="switchTab('dues')">회비 납부하러 가기</button></div>`;
    } else {
      html += `<div class="card"><h2>${esc(meName())} 님</h2><p class="sub">이번 달 활동 회원이 아니라 참석 체크 대상이 아니에요.</p></div>`;
    }
  } else if (!closed) {
    const segDisabled = closed && !admin;
    const seg = ['yes','no','maybe'].filter(k => k !== 'maybe' || !maybeOff(sess)).map(k=>{
      const lbl = {yes:'참석',no:'불참',maybe:'미정'}[k];
      return segDisabled
        ? `<button class="${k} ${mine===k?'on':''}" disabled style="opacity:.5;cursor:default">${lbl}</button>`
        : `<button class="${k} ${mine===k?'on':''}" onclick="markAtt('${k}')">${lbl}</button>`;
    }).join('');
    const hint = segDisabled
      ? `신청이 마감됐어요 (마감 ${deadlineLabel(dl)}). 변경은 운영진에 문의해 주세요.`
      : (closed
          ? ``   // 마감 후(운영진) 안내 노출 안 함
          : `신청 마감 ${deadlineLabel(dl)}`);
    html += `
      <div class="card">
        <h2>${segDisabled ? '참석 신청 마감' : '참석하시나요?'}</h2>
        <div class="att-seg">${seg}</div>
        ${hint ? `<p class="hint">${hint}</p>` : ''}
      </div>`;
  }

  const rosterRow = m => {
    const s = eff(m.id);
    const lbl = {yes:'참석',no:'불참',maybe:'미정',none:'—'}[s];
    const dirty = admin && (m.id in attDraft);
    const st = admin
      ? `<span class="st-set">`
        + `<button class="st yes ${s==='yes'?'on':''}" onclick="attDraftSet(${m.id},'yes')">참석</button>`
        + `<button class="st no ${s==='no'?'on':''}" onclick="attDraftSet(${m.id},'no')">불참</button>`
        + (maybeOff(sess) ? '' : `<button class="st maybe ${s==='maybe'?'on':''}" onclick="attDraftSet(${m.id},'maybe')">미정</button>`)
        + `</span>`
      : `<span class="st ${s}">${lbl}</span>`;
    return `<div class="att-row${dirty?' dirty':''}"><span class="js">${m.jersey!=null?m.jersey:''}</span><span class="nm">${esc(m.name)}${dirty?' <span class="dirty-dot">●</span>':''}</span>${st}</div>`;
  };
  const sortedM = meFirst([...members].sort(byName));
  const _emptyRow = '<div class="empty" style="font-size:13px;padding:16px 0;text-align:center">해당 인원이 없어요.</div>';
  // 상태별 명단 행 미리 생성(카운트 클릭 시 즉시 전환)
  _attRows = {}; ['yes','no','maybe','none'].forEach(st=>{ _attRows[st] = sortedM.filter(m=>eff(m.id)===st).map(rosterRow).join('') || _emptyRow; });
  _attRows.yesM = sortedM.filter(m=>eff(m.id)==='yes').map(rosterRow).join('');   // 멤버 참석 행만(게스트 합치기 전)
  _attRows.yes = attYesRowsHtml(sess.id, _attRows.yesM);   // 참석 명단 = 멤버 + 게스트(게스트 표시) — 2026-12-01 총괄
  _attRows.guest = guestRowsHtml(sess.id);
  const _sm = (sess.date||'').slice(0,7);
  const _lgSess = isLeague(_sm) && leagueAssigned(_sm) && (sess.type||'풋살')==='풋살';   // 팀 구분은 풋살 세션만 — 야유회·회식·데이 등 이벤트 제외 (2026-09-06 총괄)
  const _teamOf = mm => _lgSess ? (leagueTeamOf(_sm, mm.id) || '기타') : (mm.team || '기타');
  if (_lgSess && _attLgAutoSid !== sess.id) { _attLgAutoSid = sess.id; attTeamView = true; }   // 리그 세션은 팀별 보기 기본
  let listHtml;
  if ((teamSplitOn || _lgSess) && attTeamView) {
    // 팀별 보기 = 참석자만, 내 팀이 맨 위 (2026-08-31 총괄)
    const _meM = sortedM.find(m => m.id === getMe());
    const _myT = _meM ? _teamOf(_meM) : null;
    let _grps = [['WHITE','WHITE'],['BLACK','BLACK'],['기타',_lgSess?'팀 미정':'기타']];
    if (_myT === 'BLACK') _grps = [_grps[1], _grps[0], _grps[2]];
    listHtml = _grps.map(([key,label])=>{
      const _stKey = ['yes','no','maybe','none'].includes(attFilter) ? attFilter : 'yes';
      const _stLbl = ({yes:'참석',no:'불참',maybe:'미정',none:'미응답'})[_stKey];
      // 팀별 명단은 본인 우선 없이 등번호순 (2026-08-31 총괄)
      const _byJ = (a,b) => ((a.jersey==null?999:a.jersey)-(b.jersey==null?999:b.jersey)) || a.name.localeCompare(b.name,'ko');
      const gm = sortedM.filter(m=>_teamOf(m)===key && eff(m.id)===_stKey).sort(_byJ);
      if (!gm.length) return '';
      return `<div class="att-grp${attCollapsed[key]?' collapsed':''}"><div class="att-grp-h" onclick="toggleAttGrp('${key}',this)">${label}${_myT===key?' <span style="font-size:10.5px;font-weight:800;color:var(--gold)">내 팀</span>':''} <span>${_stLbl} ${gm.length}명</span><span class="grp-caret"></span></div><div class="att-grp-body">${gm.map(rosterRow).join('')}</div></div>`;
    }).join('') + ((attFilter==='yes' && gaCount>0) ? `<div class="att-grp"><div class="att-grp-h" style="cursor:default">게스트 <span>참석 ${gaCount}명</span></div>${guestRowsHtml(sess.id)}</div>` : '')
      || `<div class="empty" style="font-size:13px;padding:16px 0;text-align:center">해당 인원이 없어요.</div>`;
  } else {
    listHtml = _attRows[attFilter] || _emptyRow;   // 선택된 상태(기본 참석)만 표시
  }

  const lgCntHtml = _lgSess ? (()=>{
    const wy = sortedM.filter(m=>_teamOf(m)==='WHITE'&&eff(m.id)==='yes').length;
    const by = sortedM.filter(m=>_teamOf(m)==='BLACK'&&eff(m.id)==='yes').length;
    return `<div style="display:flex;gap:16px;margin-top:10px;padding:9px 14px;border:1px solid var(--gold);border-radius:12px;background:rgba(224,165,48,.08);font-size:12.5px;color:var(--cream)"><span style="font-weight:800">팀 리그</span><span>WHITE 참석 <b>${wy}</b></span><span>BLACK 참석 <b>${by}</b></span></div>`;
  })() : '';
  html += lgCntHtml + `
    <div class="att-counts">
      <div class="att-cnt yes ${attFilter==='yes'?'sel':''}" onclick="setAttFilter('yes')"><div class="num" id="attYesNum">${yesM+gaCount}</div><div class="cap">참석</div></div>
      <div class="att-cnt no ${attFilter==='no'?'sel':''}" onclick="setAttFilter('no')"><div class="num">${no}</div><div class="cap">불참</div></div>
      ${maybeOff(sess) ? '' : `<div class="att-cnt maybe ${attFilter==='maybe'?'sel':''}" onclick="setAttFilter('maybe')"><div class="num">${maybe}</div><div class="cap">미정</div></div>`}
      <div class="att-cnt none ${attFilter==='none'?'sel':''}" onclick="setAttFilter('none')"><div class="num">${none}</div><div class="cap">미응답</div></div>
      ${gaCount>0 ? `<div class="att-cnt guest ${attFilter==='guest'?'sel':''}" onclick="setAttFilter('guest')"><div class="num" id="attGuestNum" style="color:var(--win)">${gaCount}</div><div class="cap">게스트</div></div>` : ''}
    </div>
    <div class="card" style="margin-top:10px">
      <div class="section-title" style="margin:0 0 8px;display:flex;justify-content:space-between;align-items:center">
        <span><span id="attFilterLabel">${({yes:'참석',no:'불참',maybe:'미정',none:'미응답',guest:'게스트'})[attFilter]||'명단'}</span> 명단 <span id="attRosterStat" style="font-size:12px;color:var(--muted);font-weight: 600">${attStatText(attFilter)}</span></span>
        ${(teamSplitOn||_lgSess)?`<button class="btn ghost sm" onclick="toggleAttTeam()">${attTeamView?'전체 보기':'팀별 보기'}</button>`:''}
      </div>
      <div class="att-list" id="attListBody">${listHtml}</div>
    </div>
    ${(()=>{ const gp=GUEST_REQS.filter(g=>g.sid===sess.id&&g.status==='pending'); const ga=GUEST_REQS.filter(g=>g.sid===sess.id&&g.status==='approved'); const gx=GUEST_EXTRA[sess.id]||0; let s='';
      if(admin&&gp.length) s+=`<div class="card" style="margin-top:12px"><div style="font-size:12px;font-weight:800;color:var(--accent);margin-bottom:8px">게스트 신청 · 승인 대기 ${gp.length}명</div>${gp.map(g=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0"><span style="color:var(--cream);font-size:14px">${esc(g.name)}</span><span style="display:flex;gap:6px"><button class="btn accent sm" onclick="approveGuest('${sess.id}',${g.mid})">승인</button><button class="btn ghost sm" style="color:var(--red)" onclick="cancelGuest('${sess.id}',${g.mid})">거절</button></span></div>`).join('')}</div>`;
      // 게스트 카드는 '참석'·'게스트' 필터에서만 노출(불참·미정·미응답에선 숨김). setAttFilter가 display 토글.
      if(ga.length||gx>0) s+=`<div id="apGuestWrap" style="display:${(attFilter==='guest'&&admin)?'block':'none'}"><div class="card" style="margin-top:12px"><div id="gHdr" style="font-size:12px;font-weight:800;color:var(--win);margin-bottom:8px">게스트 ${ga.length+gx}명</div>${ga.map(g=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0"><span style="color:var(--cream);font-size:14px">${esc(g.name)} <span style="font-size:11px;color:var(--win);font-weight:800">게스트</span></span>${admin?`<button class="btn ghost sm" style="color:var(--red)" onclick="cancelGuest('${sess.id}',${g.mid})">취소</button>`:''}</div>`).join('')}${gx>0?`<div style="padding:5px 0;color:var(--cream);font-size:14px">외부 게스트 <b>${gx}명</b>${admin?' <span style="font-size:11px;color:var(--muted)">(세션 수정에서 조절)</span>':''}</div>`:''}</div></div>`;
      return s; })()}
    ${nDraft ? `<div class="save-bar"><span class="save-n">변경 ${nDraft}건 (미저장)</span><span class="sb-actions"><button class="cancel" onclick="attCancelDraft()">취소</button><button class="ok" onclick="attSaveDraft()">저장</button></span></div>` : ''}`;
  el.innerHTML = html;
  // 선택된 일정 칩을 가장 왼쪽으로 스크롤
  const _tabs = el.querySelector('.sess-tabs');
  const _on = _tabs && _tabs.querySelector('.sess-chip.on');
  if (_tabs && _on) _tabs.scrollLeft = Math.max(0, _on.offsetLeft - _tabs.offsetLeft);
}
function pickAttSession(id){ attSessionId = id; attDraft = {}; rerender(renderAtt); }
// 운영진 출석 일괄: 클릭은 드래프트에만 반영(같은 값 다시 누르면 미응답)
function attDraftSet(id, target){
  if(!isAdmin()) return;
  const cur = (id in attDraft) ? attDraft[id] : (attMapDB[id]||'none');
  const next = (cur===target) ? 'none' : target;
  if (next === (attMapDB[id]||'none')) delete attDraft[id]; else attDraft[id] = next;
  rerender(renderAtt);
}
async function attSaveDraft(){
  if(!isAdmin() || !attSessionId) return;
  const entries = Object.entries(attDraft);
  if(!entries.length) return;
  const _s = (await getSessions()).find(x=>String(x.id)===String(attSessionId));
  const _lbl = _s && _s.date ? `${parseInt(_s.date.split('-')[1])}/${parseInt(_s.date.split('-')[2])} 세션` : '세션';
  for(const [id,st] of entries){
    const mid = Number(id);
    if(st==='none') await clearAttendance(attSessionId, mid);
    else await setAttendance(attSessionId, mid, st);
    if (mid !== getMe() && st !== 'none') {
      const stLbl = ({yes:'참석',no:'불참',maybe:'미정'})[st] || st;
      const t = await pushTpl('att_change', {'세션':_lbl,'상태':stLbl});
      queuePush(mid, t.title, t.body, '/member/#att');
    }
  }
  attDraft = {};
  await rerender(renderAtt);
  toast(`출석 ${entries.length}건 저장했어요`);
  refreshAttBadge();
}
function attCancelDraft(){ attDraft = {}; rerender(renderAtt); }
function openAtt(id){ if(id) attSessionId = id; switchTab('att'); }
async function clearAttendance(sessionId, memberId){
  if (USE_DB) {
    const { error } = await sb.from('attendance').delete().eq('session_id',sessionId).eq('member_id',memberId);
    if (error) { toast('오류: '+error.message); return false; }
    return true;
  }
  let a=[]; try { a = JSON.parse(localStorage.getItem(ATT_STORE)) || []; } catch(e){}
  a = a.filter(x=>!(x.session_id===sessionId && x.member_id===memberId));
  localStorage.setItem(ATT_STORE, JSON.stringify(a)); return true;
}
// 재렌더 시 스크롤 위치 유지 (클릭해도 상단으로 튀지 않게)
async function rerender(fn){ const y=window.scrollY; await fn(); window.scrollTo(0,y); }
// 운영진: 명단에서 다른 멤버 참석을 직접 변경(미응답→참석→미정→불참→미응답 순환, 마감 무관)
async function adminCycleAtt(memberId, cur){
  if(!isAdmin() || !attSessionId) return;
  const order = maybeOff(await sessDateOf(attSessionId)) ? ['none','yes','no'] : ['none','yes','maybe','no'];
  const next=order[(order.indexOf(cur)+1)%order.length];
  const ok = next==='none'
    ? await clearAttendance(attSessionId, memberId)
    : await setAttendance(attSessionId, memberId, next);
  if(ok) await rerender(renderAtt);
}
// 운영진: 참석/미정/불참 직접 선택 (같은 걸 다시 누르면 미응답으로 해제)
async function adminSetAtt(memberId, cur, target){
  if(!isAdmin() || !attSessionId) return;
  const ok = (cur===target)
    ? await clearAttendance(attSessionId, memberId)
    : await setAttendance(attSessionId, memberId, target);
  if(ok){
    if (memberId !== getMe() && cur !== target) {
      const s = (await getSessions()).find(x=>String(x.id)===String(attSessionId));
      const lbl = s && s.date ? `${parseInt(s.date.split('-')[1])}/${parseInt(s.date.split('-')[2])} 세션` : '세션';
      const stLbl = ({yes:'참석',no:'불참',maybe:'미정'})[target] || target;
      const t = await pushTpl('att_change', {'세션':lbl,'상태':stLbl});
      queuePush(memberId, t.title, t.body, '/member/#att');
    }
    await rerender(renderAtt);
  }
}
async function markAtt(status){
  if(!attMe || !attSessionId) return;
  const _sess = (await upcomingSessions()).find(s=>s.id===attSessionId);
  const _dl = sessionDeadline(_sess);
  if (_dl && new Date() > _dl && !isAdmin()) { toast('신청이 마감됐어요. 운영진에 문의해 주세요.'); return; }
  if (!isAdmin()) {
    const _el = await sessAttEligible(_sess, attMe);
    if (!_el.ok) {
      toast(capBlockMsg(_el.reason, _el.month)
          || (_el.reason==='unpaid' ? `${parseInt(_el.month.split('-')[1])}월 회비 납부 완료 후 참석 신청할 수 있어요.`
          : _el.reason==='dormant' ? '이번 달 휴면이라 참석 신청 대상이 아니에요.'
          : '참석 신청 대상이 아니에요.'));
      return;
    }
  }
  const ok = await setAttendance(attSessionId, attMe, status);
  if(!ok) return;
  await rerender(renderAtt);
  toast({yes:'참석으로 표시했어요',no:'불참으로 표시했어요',maybe:'미정으로 표시했어요'}[status]);
  refreshAttBadge();
}

/* ============================================================
   회비 — 이번 달 납부 현황판
   ============================================================ */
const DUES_STORE = 'socoffee_dues_v1';
async function fetchDues(month) {
  if (USE_DB) {
    const { data, error } = await sb.from('dues').select('member_id, paid, amount').eq('month', month);
    if (error) { return []; }
    return data;
  }
  let a=[]; try { a = JSON.parse(localStorage.getItem(DUES_STORE)) || []; } catch(e){}
  return a.filter(x=>x.month===month);
}
async function setDuesPaid(month, memberId, paid, amount) {
  if (USE_DB) {
    // onConflict 유니크 제약에 의존하지 않도록 조회 후 update/insert (제약 없어도 동작)
    const { data: ex, error: selErr } = await sb.from('dues')
      .select('id').eq('month', month).eq('member_id', memberId).limit(1);
    if (selErr) { toast('저장 오류: ' + selErr.message); return false; }
    if (ex && ex.length) {
      const { error } = await sb.from('dues')
        .update({ paid, amount, updated_at:new Date().toISOString() }).eq('id', ex[0].id);
      if (error) { toast('저장 오류: ' + error.message); return false; }
    } else {
      const { error } = await sb.from('dues')
        .insert({ month, member_id:memberId, paid, amount, updated_at:new Date().toISOString() });
      if (error) { toast('저장 오류: ' + error.message); return false; }
    }
    return true;
  }
  let a=[]; try { a = JSON.parse(localStorage.getItem(DUES_STORE)) || []; } catch(e){}
  a = a.filter(x=>!(x.month===month && x.member_id===memberId));
  a.push({ month, member_id:memberId, paid, amount });
  localStorage.setItem(DUES_STORE, JSON.stringify(a)); return true;
}

// 운영진 일괄 수정용 드래프트 (회비)
const DUES_CONFIRM_NAMES = ['박승한','원재식'];   // 회비 입금 확인 권한(총괄 + 총무)
function isDuesConfirmer(){ const p = PLAYERS.find(x=>x.id===getMe()); return !!(p && DUES_CONFIRM_NAMES.includes(p.name)); }
let DUES_CONFIRMED = {};   // { 'YYYY-MM': [memberId] } — 실제 입금 확인(총무/총괄이 계좌 확인 후 체크)
function isDuesConfirmed(month, id){ return (DUES_CONFIRMED[month]||[]).includes(id); }
async function toggleDuesConfirm(month, id){
  if (!isDuesConfirmer()) return;
  let cur = {};
  try { if (USE_DB){ const {data:row}=await sb.from('club_settings').select('data').eq('id','current').maybeSingle(); cur=(row&&row.data)||{}; _settingsCache=cur; } else cur=await fetchSettings(); } catch(e){ cur=_settingsCache||{}; }
  const dc = Object.assign({}, cur.duesConfirmed||{});
  const arr = new Set(dc[month]||[]); if (arr.has(id)) arr.delete(id); else arr.add(id); dc[month] = [...arr];
  DUES_CONFIRMED = dc;
  if (!(await saveSettings({ duesConfirmed: dc }))) { toast('저장 중 오류가 났어요'); return; }
  if ((dc[month]||[]).includes(id)) { const t = await pushTpl('dues_confirm', {'월':parseInt(month.split('-')[1])}); queuePush(id, t.title, t.body, '/member/#dues'); }
  await rerender(renderDues);
}
let duesGrpSel = 'wait';   // 회비 명단 탭 (운영진·총무): wait|noresp|unpaid|done|dorm
function duesGrpSwitch(k){ duesGrpSel = k; rerender(renderDues); }
let duesDraft = {};     // memberId -> bool(paid)
let duesPaidDB = {};
async function renderDues() {
  const el = document.getElementById('duesContent');
  if (!el.innerHTML.trim()) el.innerHTML = `<div class="empty">불러오는 중...</div>`;
  const month = duesMonth();
  // ⚠️ 가입 조건 충족 회원을 공통 산출한 뒤 isDormantFor '하나의 기준'으로 활동/휴면을 분할한다.
  //    (과거 버그: 활동 목록은 activeMembers[dormantMonths 기준], 휴면 목록은 isDormantFor[activeMonths 기준]로
  //     기준이 달라서, 같은 달이 dormantMonths·activeMonths에 함께 있으면 양쪽 어디에도 안 잡혀 회비 화면에서 사라졌음)
  const [dyN, dmoN] = month.split('-').map(Number);
  const dMonthEnd = new Date(dyN, dmoN, 0);
  const eligibleRoster = ROSTER.filter(p => {
    const st = p.status || 'active';
    if (st === 'former') return false;
    if (st === 'friends') return !!(p.friendsSince && month < p.friendsSince);
    if (!p.joinDate) return false;
    return new Date(p.joinDate) <= dMonthEnd;
  }).map(p => {
    const t = TEAM_SHEET[p.name] || { team: '기타' };
    return { ...p, jersey: t.jersey, eng: t.eng || '', team: t.team, cap: !!t.cap };
  });
  const members = eligibleRoster.filter(p => !isDormantFor(p, month));          // 활동(납부 대상)
  const dormantMembers = eligibleRoster.filter(p => isDormantFor(p, month)).sort(byName);   // 휴면(명단 표시)
  const dues = await fetchDues(month);
  const paidMap = {}; dues.forEach(d=>{ paidMap[d.member_id]=d.paid; });
  duesPaidDB = paidMap;
  const admin = isAdmin();
  const me = getMe();
  // 운영진 드래프트 우선 적용 (상태: 'paid' | 'unpaid' | 'dormant')
  const effState = id => (id in duesDraft) ? duesDraft[id] : (paidMap[id] ? 'paid' : 'unpaid');
  const isPaid = id => effState(id) === 'paid';
  const isDraftDormant = id => effState(id) === 'dormant';
  const nDraft = admin ? Object.keys(duesDraft).length : 0;

  // 드래프트로 휴면 처리된 회원은 회비 집계/미납에서 제외
  const payMembers = members.filter(m => !isDraftDormant(m.id));
  const paidCount = payMembers.filter(m=>isPaid(m.id)).length;
  const total = payMembers.length;
  const collected = payMembers.filter(m=>isPaid(m.id)).reduce((s,m)=>s+dueAmount(m.name),0);
  const expected = payMembers.reduce((s,m)=>s+dueAmount(m.name),0);
  const pct = total ? Math.round(paidCount/total*100) : 0;
  const confirmedCount = payMembers.filter(m=>isDuesConfirmed(month, m.id)).length;   // 입금 확인 인원
  const meActive = me != null && members.some(x => x.id === me);
  const myState = effState(me);                  // 드래프트까지 반영
  const myPaid = myState === 'paid';
  const myConfd = isDuesConfirmed(month, me);
  const myName = (ROSTER.find(x=>x.id===me)||{}).name || '';
  const myDirty = admin && (me in duesDraft);    // 저장 전 변경 여부

  const myCard = meActive ? `<div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;margin-bottom:12px">
      <div style="min-width:0">
        <div style="font-size:13px;font-weight:800;color:var(--coffee)">내 회비${myName?` — ${esc(myName)}`:''} · ${potmMonthLabel(month)}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:2px">${myPaid ? (myConfd ? '<b style="color:var(--win)">입금 확인됨</b>' : '납부 표시됨 · 확인 대기중') : '미납 상태예요'}${myDirty?' · 저장 전 (아래 저장 필요)':''}</div>
      </div>
      ${admin
        ? `<button class="dues-badge toggle ${myPaid?'paid':'unpaid'}" style="flex-shrink:0" onclick="duesDraftCardToggle(${me})">${myPaid ? '납부 취소' : '납부 표시'}</button>`
        : isSubAdmin()
          ? `<span class="dues-badge ${myPaid?'paid':'unpaid'}" style="flex-shrink:0;font-weight:800">${myPaid?'납부':'미납'}</span>`
          : `<button class="dues-badge toggle ${myPaid?'paid':'unpaid'}" style="flex-shrink:0" onclick="toggleDue(${me},${myPaid})">${myPaid ? '납부 취소' : '납부 표시'}</button>`}
    </div>` : '';

  // 일반 멤버(총괄·일반관리자 아님): 전체 납부현황 비공개 — 본인 회비만
  if (!isDuesViewer()) {
    el.innerHTML = `<div class="section-title">${potmMonthLabel(month)} 회비</div>${myCard}${bankInlineHtml()}`;
    return;
  }

  // 다음 달(statusMonth) 활동/휴면 셀프 변경 감지 (운영진용)
  const _sMon = statusMonth();
  const _curM = nowMonthStr();
  const _moLbl = parseInt(_sMon.split('-')[1], 10);
  // 변동 = '이번 달 상태'와 '다음 달 상태'를 같은 정본(isDormantFor)으로 비교한 차이.
  // ⚠️ 예전엔 status/dormantMonths/activeMonths를 직접 조합해 판정했는데, 그러면 이번 달을
  //    activeMonths 예외나 정원 확정 결과로 '활동' 중인 회원(영구 휴면 플래그만 남은 경우)이
  //    전부 '휴면→활동'으로 잡혔다(2026-10 김유솔·정하림·한승재). 두 달 모두 정본으로 본다.
  const _chg = ROSTER.filter(p => { const st = p.status||'active'; return st!=='former' && st!=='friends'; });
  const toActive  = _chg.filter(p =>  isDormantFor(p, _curM) && !isDormantFor(p, _sMon));
  const toDormant = _chg.filter(p => !isDormantFor(p, _curM) &&  isDormantFor(p, _sMon));
  // 신규 가입: 가입일이 해당 월인 멤버 (탈퇴·친구 제외)
  const toNew = ROSTER.filter(p => { const st = p.status||'active'; if (st==='former'||st==='friends') return false; return (p.joinDate||'').slice(0,7) === _sMon; });
  const _transLines = [];
  if (toNew.length)     _transLines.push(`<span style="color:var(--accent);font-weight:800">신규 가입</span> <span style="color:var(--muted)">${toNew.length}명</span> · ${[...toNew].sort(byName).map(m=>esc(m.name)).join(', ')}`);
  if (toActive.length)  _transLines.push(`<span style="color:var(--win);font-weight:800">휴면→활동</span> <span style="color:var(--muted)">${toActive.length}명</span> · ${[...toActive].sort(byName).map(m=>esc(m.name)).join(', ')}`);
  if (toDormant.length) _transLines.push(`<span style="color:var(--alert);font-weight:800">활동→휴면</span> <span style="color:var(--muted)">${toDormant.length}명</span> · ${[...toDormant].sort(byName).map(m=>esc(m.name)).join(', ')}`);
  const transCard = _transLines.length ? `<div class="card" style="padding:12px 14px;margin-bottom:12px">
      <div style="font-size:12px;font-weight:800;color:var(--coffee);margin-bottom:8px">${_moLbl}월 멤버 변동</div>
      ${_transLines.map((l,i)=>`<div style="font-size:13px;line-height:1.7${i<_transLines.length-1?';margin-bottom:6px':''}">${l}</div>`).join('')}
    </div>` : '';

  // ---- 명단 렌더 — 운영진·총무는 '할 일' 순 그룹(입금확인 대기 → 미납 → 완료), 멤버는 기존 정렬 (2026-08-15)
  const _rowOf = (m, noConf) => {
    const stt = effState(m.id);
    const isMe = me===m.id;
    const dirty = admin && (m.id in duesDraft);
    const confd = isDuesConfirmed(month, m.id);
    // 입금확인은 멤버가 '납부 표시'를 한 뒤에만 — 계좌에 돈이 먼저 들어와도 자가신고를 기다린다.
    // (총괄 의도: 회원이 직접 표시하는 습관을 학습시키는 설계. 2026-08-15 확인)
    const confChip = (stt==='paid' && !noConf)
      ? (isDuesConfirmer()
          ? `<button class="dues-conf ${confd?'on':''}" onclick="toggleDuesConfirm('${month}',${m.id})">${confd?'✓ 입금확인':'입금확인'}</button>`
          : (confd ? `<span class="dues-conf on ro">✓ 입금확인</span>` : ''))
      : '';
    const statusEl = admin
      ? `<span class="st-set"><button class="st paid ${stt==='paid'?'on':''}" onclick="duesDraftSet(${m.id},'paid')">납부</button><button class="st unpaid ${stt==='unpaid'?'on':''}" onclick="duesDraftSet(${m.id},'unpaid')">미납</button><button class="st dormant ${stt==='dormant'?'on':''}" onclick="duesDraftSet(${m.id},'dormant')">휴면</button></span>`
      : `<span style="flex-shrink:0;font-size:12px;font-weight:800;padding:4px 12px;border-radius:20px;background:${stt==='paid'?'rgba(70,179,129,.92)':'rgba(217,97,74,.92)'};color:#fff">${stt==='paid'?'납부':'미납'}</span>`;
    return `<div class="dues-row ${isMe?'me':''}${dirty?' dirty':''}">
      <span class="nm">${esc(m.name)}${isMe?' <span style="font-size:11px;color:var(--accent)">(나)</span>':''}${dirty?' <span class="dirty-dot">●</span>':''}</span>
      <span style="display:flex;align-items:center;gap:8px;flex-shrink:0">${confChip}${statusEl}</span>
    </div>`;
  };
  const _opsView = admin || isDuesConfirmer();
  // 정원 정보 로드(운영진·총무) — 명단 그룹·상단 타일이 함께 쓴다
  let _ciD = null, _resD = null;
  if (_opsView && capOn(month)) {
    try { await loadCapConfirm(month); } catch(e){}
    _resD = capResult(month);
    if (!_resD) _ciD = capCompute(month, dues);
  }
  const gh = (t, n, color, first) => `<div style="font-size:12px;font-weight:800;color:${color};margin:${first?'0':'14px'} 2px 4px">${t} <span class="cnt-tag">${n}</span></div>`;
  // 상단 요약 타일 — 남/여 정원 충원 (확정 전: 입금확인 완료 기준 / 확정 후: result 기준)
  let _capTiles = '', _capPct = 0;
  if (_opsView && capOn(month)) {
    let _mU, _fU;
    if (_resD) {
      const _ids = new Set(_resD.active);
      _mU = ROSTER.filter(p=>_ids.has(p.id)&&capGender(p)==='남').length;
      _fU = ROSTER.filter(p=>_ids.has(p.id)&&capGender(p)==='여').length;
    } else {
      _mU = _ciD ? _ciD.counts['남'].used : 0; _fU = _ciD ? _ciD.counts['여'].used : 0;
    }
    _capPct = Math.round((_mU+_fU)/(CAP_LIMIT['남']+CAP_LIMIT['여'])*100);
    const _tile = (g,u) => `<div class="dues-stat paid"><div class="num">${u}<span style="font-size:15px;color:var(--muted);font-weight:600">/${CAP_LIMIT[g]}</span></div><div class="cap">${g==='여'?'여성':'남성'} 정원</div></div>`;
    _capTiles = `<div class="dues-summary">${_tile('남',_mU)}${_tile('여',_fU)}</div>`;
  }
  let listHtml, dormListHtml = '';
  if (_opsView) {
    // ── 명단을 5개 탭으로: 입금 확인 → 미응답 → 미납 → 확정 → 휴면 (2026-08-15 총괄 — 스크롤 축소) ──
    const gNo = [], gWait = [], gUnpaid = [], gDone = [], gDormSel = [];
    if (_ciD) {   // 정원제 신청 창: 자리 상태 기준
      const _stC = id => _ciD.states[id] || 'unconfirmed';
      [...members].sort(byName).forEach(m => {
        const cs = _stC(m.id);
        if (cs !== 'kept') { gNo.push(m); return; }
        if (isDuesConfirmed(month, m.id)) gDone.push(m);
        else if (effState(m.id) === 'paid') gWait.push(m);
        else gUnpaid.push(m);
      });
    } else {      // 정원제 아님 or 확정 후: 회비 상태 기준
      [...members].sort(byName).forEach(m => {
        const stt = effState(m.id);
        if (stt === 'paid') (isDuesConfirmed(month, m.id) ? gDone : gWait).push(m);
        else if (stt === 'dormant') gDormSel.push(m);
        else gUnpaid.push(m);
      });
    }
    // 휴면 탭: 복귀 신청(남/여 구분·순번순) + 휴면 전환(저장 전) + 휴면
    const _dRow = (m, right, dim) => {
      const isMe = me===m.id;
      return `<div class="dues-row ${isMe?'me':''}"${dim?' style="opacity:.6"':''}>
        <span class="nm">${esc(m.name)}${isMe?' <span style="font-size:11px;color:var(--accent)">(나)</span>':''}</span>
        <span style="display:flex;align-items:center;gap:8px;flex-shrink:0">${right}</span>
      </div>`;
    };
    let dormBody = '', dormCount = 0, qIds = new Set();
    if (_ciD) {
      ['남','여'].forEach(g => {
        const q = _ciD.retQueue[g] || [];
        if (!q.length) return;
        dormCount += q.length; q.forEach(r=>qIds.add(r.id));
        dormBody += gh(`복귀 신청 · ${g==='여'?'여성':'남성'} — 26일 순번대로 배정`, q.length, 'var(--coffee-2)', !dormBody);
        dormBody += q.map(r => {
          const m = ROSTER.find(x=>x.id===r.id); if (!m) return '';
          const confd = isDuesConfirmed(month, m.id);
          const paidQ = effState(m.id) === 'paid' || !!((dues.find(d=>d.member_id===m.id)||{}).paid);
          // 납부/미납을 명시 — 납부 표시자는 총무가 바로 입금확인 가능(유지자와 동일 흐름)
          const chip = confd ? `<span class="dues-conf on ro">✓ 입금확인</span>`
            : paidQ ? (isDuesConfirmer() ? `<button class="dues-conf" onclick="toggleDuesConfirm('${month}',${m.id})">입금확인</button>` : `<span class="dues-badge paid">납부</span>`)
            : `<span class="dues-badge">미납</span>`;
          return _dRow(m, `<span class="cnt-tag">순번 ${r.rank}</span>${chip}`);
        }).join('');
      });
    }
    if (gDormSel.length) {
      dormCount += gDormSel.length;
      dormBody += gh('휴면 전환 (저장 전)', gDormSel.length, 'var(--muted)', !dormBody) + gDormSel.map(m=>_rowOf(m,true)).join('');
    }
    const restD = dormantMembers.filter(m=>!qIds.has(m.id));
    if (restD.length) {
      dormCount += restD.length;
      const _dormRow = m => _dRow(m, `<span class="dues-badge" style="background:#555;color:#ddd">휴면</span>`, true);
      dormBody += (admin && capOn(month))
        ? capWhyGroups(month, restD, gh, _dormRow, !!dormBody)                     // 총괄: 직접 선택 / 미선택 구분
        : gh('휴면', restD.length, 'var(--muted)', !dormBody) + restD.map(_dormRow).join('');
    }
    const _empty = `<p class="hint" style="margin:6px 0 0">없어요.</p>`;
    const TABS = [
      ['wait',   '입금 확인', gWait.length,  gWait.length ? meFirst(gWait).map(m=>_rowOf(m)).join('') : _empty],
      ['noresp', '미응답',    gNo.length,    gNo.length ? meFirst(gNo).map(m=>_rowOf(m,true)).join('') : _empty],
      ['unpaid', '미납',      gUnpaid.length, gUnpaid.length ? meFirst(gUnpaid).map(m=>_rowOf(m,true)).join('') : _empty],
      ['done',   '확정',      gDone.length,  gDone.length ? meFirst(gDone).map(m=>_rowOf(m)).join('') : _empty],
      ['dorm',   '휴면',      dormCount,     dormBody || _empty],
    ];
    if (!TABS.some(t => t[0] === duesGrpSel)) duesGrpSel = 'wait';
    const sel = TABS.find(t => t[0] === duesGrpSel);
    listHtml = `<div class="ops-subtabs" style="margin:0 0 10px">
        ${TABS.map(t => `<button class="ops-subtab ${t[0]===duesGrpSel?'on':''}" onclick="duesGrpSwitch('${t[0]}')">${t[1]}${t[2]?` <span style="opacity:.75">${t[2]}</span>`:''}</button>`).join('')}
      </div>` + sel[3];
  } else {
    listHtml = meFirst([...members].sort((a,b)=>{ const rk=s=>s==='unpaid'?0:(s==='paid'?1:2); return rk(effState(a.id))-rk(effState(b.id)) || byName(a,b); })).map(m=>_rowOf(m)).join('');
    dormListHtml = dormantMembers.map(m=>{
      const isMe = me===m.id;
      return `<div class="dues-row ${isMe?'me':''}" style="opacity:.55">
        <span class="nm">${esc(m.name)}${isMe?' <span style="font-size:11px;color:var(--accent)">(나)</span>':''}</span>
        <span class="amt">—</span>
        <span class="dues-badge" style="background:#555;color:#ddd">휴면</span>
      </div>`;
    }).join('');
  }

  let html = `
    <div class="potm-hero">
      <div class="trophy"></div>
      <h2>${potmMonthLabel(month)} 회비</h2>
      <div class="month">납부 ${paidCount}/${total}명 · 입금확인 ${confirmedCount}명</div>
    </div>
    <div class="dues-progress"><div style="width:${_capTiles?_capPct:pct}%"></div></div>
    ${_capTiles || `<div class="dues-summary">
      <div class="dues-stat paid"><div class="num">${paidCount}</div><div class="cap">납부</div></div>
      <div class="dues-stat unpaid"><div class="num">${total-paidCount}</div><div class="cap">미납</div></div>
    </div>`}
    ${transCard}
    ${myCard}
    ${((total-paidCount)>0 && !_opsView) ? `<div class="card" style="padding:12px 14px;margin-bottom:12px">
      <div style="font-size:12px;font-weight:800;color:var(--red);margin-bottom:6px">미납 ${total-paidCount}명</div>
      <div style="font-size:14px;line-height:1.7;color:var(--text)">${[...payMembers].filter(m=>effState(m.id)==='unpaid').sort(byName).map(m=>esc(m.name)).join(', ')}</div>
    </div>` : ''}
    <div class="ops-note">${admin ? '운영진 모드 — <b>납부/미납/휴면</b>은 멤버 자가신고 상태, <b>입금확인</b>은 총무가 계좌에서 확인한 표시예요. 변경 후 아래 \'저장\' 필요.' : (isDuesConfirmer() ? '<b>입금확인</b> — 계좌에서 실제 입금 확인 후 눌러주세요. (상태 변경은 총괄만)' : '읽기전용 — 납부는 멤버가 홈에서 직접 표시해요.')}</div>
    <div class="card">
      <div class="att-list dues-grid">
        ${listHtml}
        ${dormListHtml}
      </div>
      ${(admin && _ciD) ? `<div style="display:flex;gap:8px;margin-top:14px"><button class="btn ghost sm" style="flex:1" onclick="capAskPreview(false)">팝업 미리보기 · 활동</button><button class="btn ghost sm" style="flex:1" onclick="capAskPreview(true)">팝업 미리보기 · 휴면</button></div>` : ''}
    </div>
    ${nDraft ? `<div class="save-bar"><span class="save-n">변경 ${nDraft}건 (미저장)</span><span class="sb-actions"><button class="cancel" onclick="duesCancelDraft()">취소</button><button class="ok" onclick="duesSaveDraft()">저장</button></span></div>` : ''}`;
  el.innerHTML = html;
}
// 본인/운영진 단건 즉시 토글 (회원 본인 self-service용)
async function toggleDue(memberId, currentlyPaid) {
  if (!isAdmin() && memberId !== getMe()) return;   // 운영진 or 본인만
  const y = window.scrollY;
  const m = ROSTER.find(x=>x.id===memberId);
  const ok = await setDuesPaid(duesMonth(), memberId, !currentlyPaid, dueAmount(m?m.name:''));
  if (!ok) return;
  if (!currentlyPaid) {   // 납부만 표시 → 활동 자동 선택
    const auto = await capAutoActiveOnPaid(memberId, duesMonth());
    if (auto) toast((memberId === getMe() ? '납부로 표시했어요' : ((m && m.name) || '회원') + ' 납부 표시') + capAutoMsg(duesMonth(), auto));
  }
  if (isAdmin() && memberId !== getMe()) {
    const t = await pushTpl('dues_change', {'월':parseInt(duesMonth().split('-')[1]),'상태':!currentlyPaid?'납부':'미납'});
    queuePush(memberId, t.title, t.body, '/member/#dues');
  }
  await renderDues();
  window.scrollTo(0, y);
}
// 운영진 회비 일괄: 납부/미납/휴면 직접 선택 (드래프트에만 반영, DB 상태와 같으면 드래프트 제거)
function duesDraftSet(id, state){
  if(!isAdmin()) return;
  const base = duesPaidDB[id] ? 'paid' : 'unpaid';
  if (state === base) delete duesDraft[id]; else duesDraft[id] = state;
  rerender(renderDues);
}
// (구) 순환 방식 — 미사용
function duesDraftCycle(id){
  if(!isAdmin()) return;
  const order = ['unpaid','paid','dormant'];
  const base = duesPaidDB[id] ? 'paid' : 'unpaid';
  const cur = (id in duesDraft) ? duesDraft[id] : base;
  const next = order[(order.indexOf(cur)+1) % order.length];
  if (next === base) delete duesDraft[id]; else duesDraft[id] = next;
  rerender(renderDues);
}
// 운영진 '내 회비' 카드: 본인 납부/미납만 드래프트 토글 (휴면 제외)
function duesDraftCardToggle(id){
  if(!isAdmin()) return;
  const base = duesPaidDB[id] ? 'paid' : 'unpaid';
  const cur = (id in duesDraft) ? duesDraft[id] : base;
  const next = cur === 'paid' ? 'unpaid' : 'paid';
  if (next === base) delete duesDraft[id]; else duesDraft[id] = next;
  rerender(renderDues);
}
async function duesSaveDraft(){
  if(!isAdmin()) return;
  const entries = Object.entries(duesDraft);
  if(!entries.length) return;
  const mo = duesMonth();   // 회비 표시월 = 다음달(25일 이후)
  const dormIds = [];
  let anyErr = false;
  for(const [id,st] of entries){
    const mid = Number(id); const m = ROSTER.find(x=>x.id===mid);
    if (st === 'dormant') { dormIds.push(mid); }
    else {
      const ok = await setDuesPaid(mo, mid, st === 'paid', dueAmount(m?m.name:''));
      if(!ok) anyErr = true;
      else if (st === 'paid') await capAutoActiveOnPaid(mid, mo);   // 납부만 표시 → 활동 자동 선택
      if (ok && mid !== getMe()) { const t = await pushTpl('dues_change', {'월':parseInt(mo.split('-')[1]),'상태':st==='paid'?'납부':'미납'}); queuePush(mid, t.title, t.body, '/member/#dues'); }
    }
  }
  // 휴면: 팀빌더 명단에 해당 월 등록(roster에 쓰면 mergeTbMembers가 덮어쓰므로 팀빌더가 단일 출처)
  if (dormIds.length) {
    const tb = await fetchTeamBuilder();
    if (tb && Array.isArray(tb.players)) {
      tb.players.forEach(p => { if (dormIds.includes(p.id)) { const dm = p.dormantMonths || []; if(!dm.includes(mo)) dm.push(mo); p.dormantMonths = dm; } });
      if (await saveTeamBuilder(tb)) { await mergeTbMembers(); await loadTbDormant(); }
      else anyErr = true;
    } else anyErr = true;
  }
  duesDraft = {};
  await rerender(renderDues);
  toast(anyErr ? '일부 저장에 실패했어요' : `회비 ${entries.length}건 저장했어요`);
}
function duesCancelDraft(){ duesDraft = {}; rerender(renderDues); }

/* ============================================================
   운영진 — 관리 통합 (공지작성 · 세션설정 · 회비 · 투표)
   ============================================================ */
// ---- 할 일 요약 (총괄관리자) — 운영진 콘솔 상단 + 더보기 운영진 메뉴 상단 공용 (2026-08-16)
async function opsTodoHtml(){
  if (!isAdmin()) return '';
  const month = potmMonth();
  const [allSessions, votesMvp, votesGrowth, votesThanks] = await Promise.all([
    getSessions(), fetchVotes(month,'mvp'), fetchVotes(month,'growth'), fetchVotes(month,'thanks')
  ]);
  const _next = await nearestSession();
  let _noResp = 0, _nextLbl = '';
  if (_next && _next.date) {
    try {
      const _att = await fetchAttendance(_next.id);
      const _resp = new Set(_att.map(r => r.member_id));
      const _sm = activeMembers(_next.date.slice(0,7));
      _noResp = _sm.filter(m => !_resp.has(m.id)).length;
      const _p = _next.date.split('-');
      _nextLbl = Number(_p[1])+'/'+Number(_p[2]);
    } catch(e) {}
  }
  const _dm = duesMonth();
  const _duesRows = await fetchDues(_dm);
  const _dMembers = activeMembers(_dm);
  const _dMemberIds = new Set(_dMembers.map(m => m.id));
  const _duesUnpaid = _dMembers.filter(m => !_duesRows.find(r => r.member_id === m.id && r.paid)).length;
  await freshGuestReqs();
  const _upIds = new Set(allSessions.filter(x=>(x.date||'')>=todayStr()).map(x=>String(x.id)));
  const _guestPend = GUEST_REQS.filter(g => g.status==='pending' && (_upIds.size===0 || _upIds.has(String(g.sid)))).length;
  const _pinMissing = PLAYERS.filter(p => p.status !== 'former' && !CLUB_PINS[p.id]).length;
  let _joinPend = 0;
  try { if (USE_DB) { const { data } = await sb.from('join_requests').select('id').eq('status','pending'); _joinPend = (data||[]).length; } } catch(e){}
  try { if (USE_DB) { const { data } = await sb.from('member_onboard').select('id').eq('status','pending'); _joinPend += (data||[]).length; } } catch(e){}
  const _vPool = votingMembers(month);
  const _vDone = new Set(votesMvp.concat(votesGrowth, votesThanks).map(v=>v.voter_id));
  const _vMissing = _vPool.filter(m=>!_vDone.has(m.id));
  const _todoItems = [
    { n:_noResp,            label:'다음 세션 미응답'+(_nextLbl?' ('+_nextLbl+')':''), go:"switchTab('att')" },
    { n:_duesUnpaid, label:parseInt(_dm.split('-')[1])+'월 회비 미납', go:"switchTab('dues')" },
    // 입금확인 대기 = 그 달 활동 명단에 있는 사람만. 복귀 신청자의 입금 기간은 26일 배정 후라
    // 확정 전엔 세지 않고, 배정되면 activeMembers가 result 기준이 되면서 자동 포함된다(2026-08-16 총괄).
    { n:_duesRows.filter(r => r.paid && !isDuesConfirmed(_dm, r.member_id) && _dMemberIds.has(r.member_id)).length, label:parseInt(_dm.split('-')[1])+'월 입금확인 대기', go:"switchTab('dues')" },
    { n:isVotingOpen() ? _vMissing.length : 0,   label:'이달 투표 미참여', go:"opsSwitch('vote')" },   // 투표 창(25일~)이 열린 뒤에만 할 일
    { n:_guestPend,         label:'게스트 신청 대기', go:"switchTab('att')" },
    { n:_joinPend,          label:'가입 신청·신규 등록 대기', go:"opsSwitch('roster','opsJoinSec')" },
    // 감독 추천 기간(리그 달 · 지원자 없음 · 감독 미확정) 미참여 인원
    { n:(()=>{ try { const m=statusMonth(); const d=leagueData(m); if(!isLeague(m) || (d.applicants||[]).length || (d.captains||[]).length>=2) return 0; return lgRecTally(m).notVoted.length; } catch(e){ return 0; } })(),
      label:'감독 추천 미참여', go:"opsSwitch('league','opsLgRecSec')" },
    { n:_pinMissing,        label:'PIN 미설정(미로그인)', go:"opsSwitch('roster','opsPinSec')" },
  ].filter(x => x.n > 0);
  const _todoHtml = `
    <div class="card" style="padding:13px 16px;margin-bottom:12px">
      <b style="color:#ece6d2;font-size:13px">할 일</b>
      ${_todoItems.length === 0
        ? `<div class="hint" style="margin:6px 0 0">지금 처리할 일이 없어요.</div>`
        : `<div style="display:grid;gap:6px;margin-top:9px">${_todoItems.map(x=>`
            <button onclick="${x.go}" style="display:flex;justify-content:space-between;align-items:center;gap:10px;width:100%;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--cream);font-family:inherit;font-size:13px;font-weight:600;cursor:pointer;text-align:left">
              <span>${x.label}</span>
              <span style="flex-shrink:0;display:inline-flex;align-items:center;gap:6px"><span class="dues-badge unpaid">${x.n}명</span><span style="color:var(--muted)">→</span></span>
            </button>`).join('')}</div>`}
    </div>`;
  return _todoHtml;
}
async function renderOps() {
  const el = document.getElementById('opsContent');
  if (!isAdmin()) { el.innerHTML = `<div class="card"><div class="empty">운영진 모드에서만 보여요.</div></div>`; return; }
  if (!el.innerHTML.trim()) el.innerHTML = `<div class="empty">불러오는 중...</div>`;
  const month = potmMonth();
  const [allSessions, notices, dues, votesMvp, votesGrowth, votesThanks] = await Promise.all([
    getSessions(), fetchNotices(), fetchDues(month), fetchVotes(month,'mvp'), fetchVotes(month,'growth'), fetchVotes(month,'thanks')
  ]);
  const members = activeMembers(month);
  const paidCount = members.filter(m=>dues.find(d=>d.member_id===m.id && d.paid)).length;
  const defDate = upcomingSessionDate();

  const _todoHtml = await opsTodoHtml();


  const OPS_TABS = [
    { key:'notice',  label:'공지' },
    { key:'session', label:'세션' },
    { key:'dues',    label:'회비' },
    { key:'vote',    label:'투표' },
    { key:'push',    label:'푸시' },
    { key:'league',  label:'리그' },
    { key:'partner', label:'제휴' },
    { key:'cap',     label:'정원' },
    { key:'roster',  label:'설정' },
  ];
  if (!OPS_TABS.some(t => t.key === opsTabSel)) opsTabSel = 'notice';

  const secNotice = `
    ${opsEditNoticeId ? `<p class="hint" style="margin:0 0 12px">공지 <b>수정 중</b>이에요 — 아래 목록에서 내용을 고치고 저장하거나, 취소를 눌러 주세요.</p>` : `
    <div class="field"><label>제목</label><input id="opsNoticeTitle" placeholder="예: 이번 주 우천 시 실내 대체" maxlength="60"></div>
    <div class="field"><label>내용 <span style="color:var(--muted);font-weight:400">(선택 · 링크 자동 연결)</span></label><textarea id="opsNoticeBody" rows="3" placeholder="자세한 내용을 적어주세요"></textarea></div>
    <div class="field"><label>클릭 시 이동 <span style="color:var(--muted);font-weight:400">(선택)</span></label>
      <select id="opsNoticeLinkType" onchange="opsLinkToggle('opsNoticeLinkType','opsNoticeLinkUrlWrap')">
        <option value="">없음 (본문 펼치기)</option>
        <option value="url">외부 링크 (URL)</option>
        <option value="tab:potm">투표 탭으로 이동</option>
        <option value="tab:att">일정 탭으로 이동</option>
        <option value="tab:list">카풀 탭으로 이동</option>
      </select>
    </div>
    <div class="field" id="opsNoticeLinkUrlWrap" style="display:none"><input id="opsNoticeLinkUrl" placeholder="https://..." maxlength="300"></div>
    <div class="row">
      <div class="field"><label>노출 시작</label><input id="opsNoticeFrom" type="date" value="${todayStr()}"></div>
      <div class="field"><label>노출 종료 <span style="color:var(--muted);font-weight:400">(비우면 무기한)</span></label><input id="opsNoticeUntil" type="date"></div>
    </div>
    <label style="display:flex;align-items:center;gap:8px;font-weight:600;margin-bottom:12px"><input type="checkbox" id="opsNoticePin" style="width:auto"> 상단 고정</label>
    <button class="btn accent sm" onclick="opsAddNotice()">공지 등록</button>`}
    <div style="margin-top:16px">
      ${notices.length===0?'<p class="hint">등록된 공지가 없어요.</p>':notices.map(n=>{
        if (String(n.id)===opsEditNoticeId) {
          return `<div class="notice">
            <div class="field"><label>제목</label><input id="opsEditTitle" value="${esc(n.title)}" maxlength="60"></div>
            <div class="field"><label>내용</label><textarea id="opsEditBody" rows="3">${esc(n.body||'')}</textarea></div>
            ${(()=>{ const _lk=n.link||''; const _isUrl=/^https?:\/\//i.test(_lk); const _lt=_isUrl?'url':_lk; const o=(v,t)=>`<option value="${v}" ${(_lt===v)?'selected':''}>${t}</option>`; return `
            <div class="field"><label>클릭 시 이동 <span style="color:var(--muted);font-weight:400">(선택)</span></label>
              <select id="opsEditLinkType" onchange="opsLinkToggle('opsEditLinkType','opsEditLinkUrlWrap')">
                ${o('','없음 (본문 펼치기)')}${o('url','외부 링크 (URL)')}${o('tab:potm','투표 탭으로 이동')}${o('tab:att','일정 탭으로 이동')}${o('tab:list','카풀 탭으로 이동')}
              </select>
            </div>
            <div class="field" id="opsEditLinkUrlWrap" style="display:${_isUrl?'':'none'}"><input id="opsEditLinkUrl" placeholder="https://..." maxlength="300" value="${_isUrl?esc(_lk):''}"></div>`; })()}
            <div class="row">
              <div class="field"><label>노출 시작</label><input id="opsEditFrom" type="date" value="${toDateInput(n.publish_at)||todayStr()}"></div>
              <div class="field"><label>노출 종료 <span style="color:var(--muted);font-weight:400">(비우면 무기한)</span></label><input id="opsEditUntil" type="date" value="${toDateInput(n.hide_at)}"></div>
            </div>
            <label style="display:flex;align-items:center;gap:8px;font-weight:600;margin-bottom:10px"><input type="checkbox" id="opsEditPin" ${n.pinned?'checked':''} style="width:auto"> 상단 고정</label>
            <div class="n-actions">
              <button class="btn accent sm" onclick="opsSaveNotice('${n.id}')">저장</button>
              <button class="btn ghost sm" onclick="opsCancelEdit()">취소</button>
            </div>
          </div>`;
        }
        const _now = new Date();
        let badge = '';
        if (n.publish_at && new Date(n.publish_at) > _now) badge = `<span class="pin-tag" style="background:#7a5b2e;color:#fff">노출예정 ${mdLabel(n.publish_at)}~</span> `;
        else if (n.hide_at && new Date(n.hide_at) < _now) badge = `<span class="pin-tag" style="background:#5b5b5b;color:#fff">노출종료</span> `;
        else if (n.publish_at || n.hide_at) badge = `<span class="pin-tag" style="background:var(--win);color:#fff">노출 ${n.publish_at?mdLabel(n.publish_at):''}~${n.hide_at?mdLabel(n.hide_at):''}</span> `;
        return `<div class="notice ${n.pinned?'pinned':''}">
          <div class="n-top"><div class="n-title">${n.pinned?'<span class="pin-tag">고정</span>':''}${badge}${esc(n.title)}</div><div class="n-date">${noticeWhenLabel(n)}</div></div>
          ${n.body?`<div class="n-body">${linkify(n.body)}</div>`:''}
          <div class="n-actions">
            <button class="btn ghost sm" onclick="opsEditNotice('${n.id}')">수정</button>
            <button class="btn ghost sm" onclick="opsPin('${n.id}',${!n.pinned})">${n.pinned?'고정 해제':'고정'}</button>
            <button class="btn ghost sm" style="color:var(--red)" onclick="opsDelNotice('${n.id}')">삭제</button>
          </div>
        </div>`;
      }).join('')}
    </div>`;

  const _t0 = todayStr();
  const _upSess = allSessions.filter(s=>(s.date||'')>=_t0);
  const _pastSess = allSessions.filter(s=>(s.date||'')<_t0).reverse();   // 최근 것부터
  const _sessRow = (s)=>{
        if (String(s.id)===opsEditSessionId) {
          return `<div class="ops-row" style="flex-direction:column;align-items:stretch;gap:0">
            <div class="field"><label>날짜</label><input id="esD" type="date" value="${s.date||''}"></div>
            <div class="field"><label>종료 날짜 <span style="color:var(--muted);font-weight:400">(여러 날 행사 · 선택)</span></label><input id="esEndDate" type="date" value="${s.endDate||''}"></div>
            <label style="display:flex;align-items:center;gap:8px;font-size:14px;color:var(--cream);margin:0 2px 12px"><input type="checkbox" id="esAllDay" ${s.allDay?'checked':''} onchange="toggleAllDayInputs(this,'esT','esTe')"> 하루 종일 (시간 미정)</label>
            <div class="row"><div class="field"><label>시작</label><input id="esT" type="time" value="${s.time||'21:00'}" onchange="endPlus2('esT','esTe')" ${s.allDay?'disabled':''}></div><div class="field"><label>종료</label><input id="esTe" type="time" value="${s.endTime||''}" ${s.allDay?'disabled':''}></div></div>
            <div class="field"><label>유형</label><select id="esType">${[['풋살','풋살 경기'],['축구','축구 경기'],['회식','회식'],['야유회','야유회'],['기타','기타']].map(([v,l])=>`<option value="${v}"${(s.type||'풋살')===v?' selected':''}>${l}</option>`).join('')}</select></div>
            <div class="field"><label>장소</label><input id="esP" value="${esc(s.place||'')}" maxlength="40" ${(s.place||'')==='미정 (TBD)'?'disabled':''}><label style="display:flex;align-items:center;gap:8px;font-size:14px;color:var(--cream);margin-top:10px"><input type="checkbox" id="esTbd" ${(s.place||'')==='미정 (TBD)'?'checked':''} onchange="var p=document.getElementById('esP');if(this.checked){p.value='미정 (TBD)';p.disabled=true}else{p.disabled=false;if(p.value==='미정 (TBD)')p.value=''}"> 장소 미정(TBD)</label></div>
            <div class="field"><label>장소 링크 <span style="color:var(--muted);font-weight:400">(선택)</span></label><input id="esPu" value="${esc(s.placeUrl||'')}" placeholder="https://naver.me/..." maxlength="300"></div>
            <div class="field"><label>게스트 신청 링크 <span style="color:var(--muted);font-weight:400">(선택 · 소개 페이지 버튼)</span></label><input id="esGu" value="${esc(s.guestUrl||'')}" placeholder="https://forms.gle/..." maxlength="300"></div>
            <div class="field"><label>참석 신청 마감</label><input id="esDl" type="date" value="${s.deadline||autoDeadlineStr(s.date)}"></div>
            <div class="field"><label>이름/메모 <span style="color:var(--muted);font-weight:400">(예: EVENT, A매치)</span></label><input id="esL" value="${esc(s.label||'')}" maxlength="30"></div>
            <div class="field"><label>세부내용 <span style="color:var(--muted);font-weight:400">(클릭 시 펼쳐짐)</span></label><textarea id="esDesc" rows="2">${esc(s.desc||'')}</textarea></div>
            <div class="field"><label>참석 조건 <span style="color:var(--muted);font-weight:400">(선택)</span></label>
              <label style="display:flex;align-items:center;gap:7px;font-size:13px;color:var(--cream);margin-top:2px"><input type="checkbox" id="esDuesOnly" ${s.duesOnly?'checked':''}> 회비 납부자만 참석</label>
              <label style="display:flex;align-items:center;gap:7px;font-size:13px;color:var(--cream);margin-top:6px"><input type="checkbox" id="esAllowDorm" ${s.allowDormant?'checked':''}> 휴면도 참석 가능</label></div>
            <div class="field"><label>외부 게스트 인원 <span style="color:var(--muted);font-weight:400">(명단 외 · 선택)</span></label><input type="number" id="esGuestExtra" value="${GUEST_EXTRA[s.id]||0}" min="0" max="30"></div>
            <div class="n-actions"><button class="btn accent sm" onclick="opsSaveSession('${s.id}')">저장</button><button class="btn ghost sm" onclick="opsCancelSessionEdit()">취소</button></div>
          </div>`;
        }
        return `<div class="ops-row"><div style="min-width:0"><b>${fmtSessionDate(s.date,s.time,s.endTime,s.allDay,s.endDate)}</b>${s.label?` · ${esc(s.label)}`:''}<div class="hint" style="margin:0">${esc(s.place)} · 마감 ${deadlineLabel(sessionDeadline(s))}</div></div><span style="display:flex;gap:6px;flex-shrink:0"><button class="btn ghost sm" onclick="opsSessResp('${s.id}')">응답</button><button class="btn ghost sm" onclick="opsEditSession('${s.id}')">수정</button><button class="btn ghost sm" style="color:var(--red)" onclick="opsDelSession('${s.id}')">삭제</button></span></div>`;
      };
  const secSession = `
    ${opsEditSessionId ? '' : (opsAddSessionOpen ? `
    <div class="field"><label>날짜 <span style="color:var(--muted);font-weight:400">(<span id="opsSessSeasonLbl">${seasonLabel(defDate)} 시즌</span>)</span></label><input id="opsSessDate" type="date" value="${defDate}" onchange="opsSyncDeadline()"></div>
    <div class="field"><label>종료 날짜 <span style="color:var(--muted);font-weight:400">(여러 날 행사 · 선택)</span></label><input id="opsSessEndDate" type="date"></div>
    <label style="display:flex;align-items:center;gap:8px;font-size:14px;color:var(--cream);margin:0 2px 12px"><input type="checkbox" id="opsSessAllDay" onchange="toggleAllDayInputs(this,'opsSessTime','opsSessEnd')"> 하루 종일 (시간 미정)</label>
    <div class="row"><div class="field"><label>시작</label><input id="opsSessTime" type="time" value="${seasonDefaultTime(defDate).start}" onchange="endPlus2('opsSessTime','opsSessEnd')"></div><div class="field"><label>종료</label><input id="opsSessEnd" type="time" value="${seasonDefaultTime(defDate).end}"></div></div>
    <div class="field"><label>유형 <span style="color:var(--muted);font-weight:400">(팀빌더 통계 유형)</span></label><select id="opsSessType">${[['풋살','풋살 경기'],['축구','축구 경기'],['회식','회식'],['야유회','야유회'],['기타','기타']].map(([v,l])=>`<option value="${v}"${v==='풋살'?' selected':''}>${l}</option>`).join('')}</select></div>
    <div class="field"><label>장소</label><input id="opsSessPlace" value="상암 풋살장" maxlength="40"><label style="display:flex;align-items:center;gap:8px;font-size:14px;color:var(--cream);margin-top:10px"><input type="checkbox" id="opsSessTbd" onchange="var p=document.getElementById('opsSessPlace');if(this.checked){p.value='미정 (TBD)';p.disabled=true}else{p.disabled=false;if(p.value==='미정 (TBD)')p.value=''}"> 장소 미정(TBD)</label></div>
    <div class="field"><label>장소 링크 <span style="color:var(--muted);font-weight:400">(지도 URL · 선택)</span></label><input id="opsSessPlaceUrl" placeholder="https://naver.me/..." maxlength="300"></div>
    <div class="field"><label>게스트 신청 링크 <span style="color:var(--muted);font-weight:400">(선택 · 소개 페이지에 '게스트 신청' 버튼 노출)</span></label><input id="opsSessGuestUrl" placeholder="https://forms.gle/..." maxlength="300"></div>
    <div class="field"><label>참석 신청 마감 <span style="color:var(--muted);font-weight:400">(기본: 전주 일요일 23:59)</span></label><input id="opsSessDeadline" type="date" value="${autoDeadlineStr(defDate)}"></div>
    <div class="field"><label>이름/메모 <span style="color:var(--muted);font-weight:400">(선택, 예: EVENT, A매치)</span></label><input id="opsSessLabel" maxlength="30" placeholder="예: EVENT, A매치"></div>
    <div class="field"><label>세부내용 <span style="color:var(--muted);font-weight:400">(선택 · 소개 페이지에서 클릭하면 펼쳐짐 · 링크 자동연결)</span></label><textarea id="opsSessDesc" rows="2" placeholder="행사 안내, 준비물, 링크 등"></textarea></div>
    <div class="field"><label>참석 조건 <span style="color:var(--muted);font-weight:400">(선택)</span></label>
      <label style="display:flex;align-items:center;gap:7px;font-size:13px;color:var(--cream);margin-top:2px"><input type="checkbox" id="opsSessDuesOnly"> 회비 납부자만 참석</label>
      <label style="display:flex;align-items:center;gap:7px;font-size:13px;color:var(--cream);margin-top:6px"><input type="checkbox" id="opsSessAllowDorm"> 휴면도 참석 가능</label></div>
    <div class="n-actions"><button class="btn accent sm" onclick="opsAddSession()">세션 추가</button><button class="btn ghost sm" onclick="opsCloseAddSession()">취소</button></div>` : `
    <div class="n-actions"><button class="btn accent sm" onclick="opsOpenAddSession()">＋ 세션 추가</button><button class="btn ghost sm" onclick="opsAddNextMonth()">다음 달 수요일 일괄 등록</button></div>`)}
    <div style="margin-top:16px">
      ${allSessions.length===0?'<p class="hint">등록된 세션이 없어요 — 비우면 다가오는 수요일로 자동 표시돼요</p>':(_upSess.map(_sessRow).join('')||'<p class="hint">다가오는 세션이 없어요.</p>')+(_pastSess.length?`<details class="ops-past" style="margin-top:14px"><summary style="cursor:pointer;font-size:13px;color:var(--muted);font-weight:600">지난 세션 ${_pastSess.length}개 보기</summary><div style="margin-top:6px">${_pastSess.map(_sessRow).join('')}</div></details>`:'')}
    </div>
`;

  const pinMembers = [...PLAYERS].filter(p => p.status !== 'former').sort((a,b)=>((CLUB_PINS[a.id]?1:0)-(CLUB_PINS[b.id]?1:0)) || a.name.localeCompare(b.name,'ko'));   // 미설정(챙길 사람) 먼저
  const pinDone = pinMembers.filter(p => CLUB_PINS[p.id]).length;
  const pinRows = pinMembers.map(p=>`<div class="dues-row"><span class="nm">${esc(p.name)}</span>${CLUB_PINS[p.id]
      ? `<span class="dues-badge paid">설정됨</span> <button class="btn ghost sm" onclick="resetPin(${p.id})">초기화</button>`
      : `<span class="dues-badge unpaid">미설정</span>`}</div>`).join('');
  // 신규 멤버 온보딩(/welcome/) 제출 — '명단에 추가' 한 번으로 팀빌더 등록까지 (2026-09-29 총괄)
  let _ob = [];
  try { if (USE_DB) { const { data } = await sb.from('member_onboard').select('*').eq('status','pending').order('created_at'); _ob = data||[]; } } catch(e){}
  const _usedJ = new Set(PLAYERS.filter(p => (p.status||'active')!=='former' && p.jersey!=null).map(p => Number(p.jersey)));
  const _obHtml = _ob.length ? `
    <div style="margin:0 0 16px;border-bottom:1px solid var(--line);padding-bottom:14px">
      <b style="color:#ece6d2">신규 등록 대기 <span class="cnt-tag">${_ob.length}</span></b>
      <div class="hint" style="margin:2px 0 8px">환영 페이지(/welcome/)로 들어온 정보예요. '명단에 추가'를 누르면 팀빌더에 바로 올라가고 로그인이 열려요.</div>
      ${_ob.map(q => { const dup = q.jersey!=null && _usedJ.has(Number(q.jersey)); return `<div style="padding:10px 0;border-bottom:1px solid var(--line)">
        <div style="font-size:14px;font-weight:700;color:#ece6d2">${esc(q.name)} <span class="cnt-tag">${esc(q.gender||'?')}</span>${q.jersey!=null?` <span class="cnt-tag" style="${dup?'color:var(--red)':''}">${q.jersey}번${dup?' 중복':''}</span>`:''}</div>
        <div class="hint" style="margin:3px 0 0;line-height:1.6">${esc(q.eng_name||'')}${q.position?` · ${esc(q.position)}`:''} · <a href="tel:${esc(String(q.phone||'').replace(/[^0-9+]/g,''))}" style="color:var(--accent)">${esc(q.phone||'')}</a>${q.note?`<br>${esc(q.note)}`:''}</div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button type="button" class="btn accent sm" style="flex:1" onclick="onboardAdd(${q.id})">명단에 추가</button>
          <button type="button" class="btn ghost sm" style="flex:1" onclick="onboardDone(${q.id})">그냥 처리</button>
        </div></div>`; }).join('')}
    </div>` : '';
  let _jr = [];
  try { if (USE_DB) { const { data } = await sb.from('join_requests').select('*').eq('status','pending').order('created_at'); _jr = data||[]; } } catch(e){}
  const _jrHtml = _jr.length ? `
    <div style="margin:0 0 16px;border-bottom:1px solid var(--line);padding-bottom:14px">
      <b style="color:#ece6d2">가입 신청 <span class="cnt-tag">${_jr.length}</span></b>
      <div class="hint" style="margin:2px 0 8px">연락 후 팀빌더에 등록하고 '처리'를 눌러요.</div>
      ${_jr.map(q => `<div class="dues-row"><span class="nm" style="min-width:0">${esc(q.name)} <span class="cnt-tag">${esc(q.gender||'?')}</span>${q.jersey!=null?` <span class="cnt-tag">희망 ${q.jersey}번</span>`:''}<span class="hint" style="display:block;margin:0">${esc(q.phone||'')}${q.note?` · ${esc(q.note)}`:''}</span></span><button class="btn ghost sm" onclick="joinReqDone(${q.id})">처리</button></div>`).join('')}
    </div>` : '';
  // 신규 회원 연락처 — 처리된 등록도 최근 3개월은 다시 볼 수 있게 (2026-11-27 총괄)
  let _nc = [];
  try { if (USE_DB) {
    const since = new Date(Date.now() - 92*864e5).toISOString();
    const [a, b] = await Promise.all([
      sb.from('member_onboard').select('name,gender,phone,created_at').eq('status','done').gte('created_at', since),
      sb.from('join_requests').select('name,gender,phone,created_at').eq('status','done').gte('created_at', since)]);
    _nc = [...(a.data||[]), ...(b.data||[])].filter(q => q.phone).sort((x,y) => String(y.created_at).localeCompare(String(x.created_at)));
  } } catch(e){}
  const _ncName = n => { const p = PLAYERS.find(x => x.name === n) || PLAYERS.find(x => n && n.length >= 2 && x.name.endsWith(n)); return p ? p.name : n; };
  const _ncFmt = ph => { const d = String(ph||'').replace(/[^0-9]/g,''); return d.length === 11 ? d.replace(/(\d{3})(\d{4})(\d{4})/,'$1-$2-$3') : String(ph||''); };
  NEW_CONTACTS = _nc.map(q => ({ name: _ncName(q.name), phone: _ncFmt(q.phone), gender: q.gender, at: String(q.created_at||'').slice(0,10) }));
  const _ncHtml = NEW_CONTACTS.length ? `
    <details id="opsNewContacts" style="margin:0 0 16px;border-bottom:1px solid var(--line);padding-bottom:12px">
      <summary style="cursor:pointer;font-weight:700;color:#ece6d2">신규 회원 연락처 <span class="cnt-tag">${NEW_CONTACTS.length}</span> <span class="hint" style="font-weight:400">최근 3개월 · 처리 완료</span></summary>
      <div style="margin-top:8px">
      ${NEW_CONTACTS.map(c => `<div class="dues-row"><span class="nm" style="min-width:0">${esc(c.name)} <span class="cnt-tag">${esc(c.gender||'?')}</span><span class="hint" style="display:block;margin:0">${c.at.slice(5).replace('-','/')} 등록</span></span><a href="tel:${esc(c.phone.replace(/[^0-9+]/g,''))}" style="color:var(--accent);font-weight:700;white-space:nowrap">${esc(c.phone)}</a></div>`).join('')}
      <button type="button" class="btn ghost sm" style="width:100%;margin-top:10px" onclick="copyNewContacts()">전체 복사</button>
      </div>
    </details>` : '';
  const secRoster = `
    <div id="opsJoinSec" style="border-radius:12px">${_obHtml}${_jrHtml}${_ncHtml}</div>
    <div class="ops-row" style="border:none;padding:0 0 12px">
      <div style="min-width:0"><b style="color:#ece6d2">이번 달 팀 구분 (WHITE/BLACK)</b><div class="hint" style="margin:0">끄면 홈·참석이 전체 명단으로 표시돼요</div></div>
      <button class="dues-badge toggle ${teamSplitOn?'paid':'unpaid'}" style="flex-shrink:0" onclick="opsToggleTeamSplit()">${teamSplitOn?'사용 중':'미사용'}</button>
    </div>
    <p class="hint" style="margin-top:4px;line-height:1.6">선수 명단·등번호·티어·<b style="color:#ece6d2">휴면</b>은 <b style="color:#ece6d2">팀빌더</b>에서 관리해요(더 자세함).<br>휴면 상태는 팀빌더 데이터를 사이트가 자동으로 읽어 반영합니다.</p>
    <div style="margin-top:16px;border-top:1px solid var(--line);padding-top:14px">
      <b id="opsPinSec" style="color:#ece6d2">PIN 관리 <span class="hint" style="font-weight: 600">(${pinDone}/${pinMembers.length} 설정)</span></b>
      <div class="hint" style="margin:2px 0 10px">초기화하면 그 멤버가 다음 로그인 때 새 PIN을 정해요.</div>
      ${pinRows}
    </div>`;

  // 제휴 가게 — 회원증에 그대로 노출된다. 코드 배포 없이 여기서 고친다.
  const _ptList = _ptDraft || PARTNERS;
  const secPartner = `
    <p class="hint" style="margin:0 0 12px;line-height:1.6">여기 적은 가게가 <b style="color:#ece6d2">회원증</b>에 그대로 나와요.<br>혜택은 가게마다 달라서 한 줄씩 따로 적어요. 비워두면 지역이 대신 표시돼요.</p>
    ${_ptList.length ? _ptList.map((c,i)=>`
      <div style="border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:10px">
        <div class="row">
          <div class="field" style="margin-bottom:8px"><label>가게 이름</label><input id="ptNm${i}" value="${esc(c.nm||'')}" maxlength="30" placeholder="예: 뱅가드 레코드바"></div>
          <div class="field" style="margin-bottom:8px"><label>지역</label><input id="ptAr${i}" value="${esc(c.area||'')}" maxlength="20" placeholder="예: 마포 공덕"></div>
        </div>
        <div class="field" style="margin-bottom:8px"><label>주소 <span style="color:var(--muted);font-weight:400">(선택)</span></label><input id="ptAd${i}" value="${esc(c.addr||'')}" maxlength="60" placeholder="예: 서울 마포구 만리재로 19 1층 3호"></div>
        <div class="field" style="margin-bottom:8px"><label>지도 링크 <span style="color:var(--muted);font-weight:400">(선택 · 네이버 단축 URL)</span></label><input id="ptUr${i}" value="${esc(c.url||'')}" maxlength="120" placeholder="https://naver.me/..."></div>
        <div class="field" style="margin-bottom:8px"><label>혜택 <span style="color:var(--muted);font-weight:400">(선택 · 한 줄에 하나 · "품목 정가→할인가" 또는 문장)</span></label><textarea id="ptBf${i}" rows="3" maxlength="300" placeholder="맥주 7500→6000&#10;글라스와인 12000→10000&#10;또는: 음료 1,000원 할인">${esc(c.benefit||'')}</textarea></div>
        <button class="btn ghost sm" style="color:var(--red)" onclick="opsPtDel(${i})">이 가게 삭제</button>
      </div>`).join('') : `<div class="empty" style="padding:18px 0">등록된 제휴 가게가 없어요.</div>`}
    <div style="display:flex;gap:8px;margin-top:4px">
      <button class="btn ghost sm" onclick="opsPtAdd()">+ 가게 추가</button>
      <button class="btn accent sm" onclick="opsPtSave()">저장</button>
    </div>
    <button class="btn ghost sm" style="margin-top:12px" onclick="showMemberPass()">회원증 미리보기</button>`;

  // 정원 — 확정(26일 롤오버) 뒤에도 총괄이 명단을 직접 고친다.
  // ⚠️ 확정 후엔 isDormantFor 가 result.active 만 보기 때문에 홈 토글·팀빌더 휴면은 그 달에 아무 효과가 없다.
  //    그래서 여기서 바꾸면 result.active + cap_confirm + 팀빌더(dormantMonths/activeMonths) 세 군데를 한 번에 맞춘다(capAdminSet).
  const _capM = statusMonth();
  const _capR = capResult(_capM);
  const _capDues = (capOn(_capM) && _capR && opsTabSel === 'cap') ? await fetchDues(_capM) : [];
  if (capOn(_capM) && _capR && opsTabSel === 'cap') { try { await loadCapConfirm(_capM); } catch(e){} }   // 휴면 사유 구분에 쓴다
  let secCap = '';
  if (!capOn(_capM)) {
    secCap = `<div class="empty" style="padding:18px 0">정원제 달이 아니에요.</div>`;
  } else if (!_capR) {
    secCap = `<p class="hint" style="margin:0 0 10px;line-height:1.6">${parseInt(_capM.split('-')[1],10)}월 명단은 아직 <b style="color:#ece6d2">확정 전</b>이에요(26일 0시 롤오버). 그 전엔 멤버가 홈에서 직접 고르고, 총괄은 팀빌더 휴면으로 조정해요.</p>`;
  } else {
    const _all = PLAYERS.filter(p => (p.status||'active')!=='former' && (p.status||'active')!=='friends').sort((a,b)=>a.name.localeCompare(b.name,'ko'));
    const _in = new Set(_capR.active);
    const _cnt = g => _all.filter(p => _in.has(p.id) && capGender(p)===g).length;
    const _mN=_cnt('남'), _fN=_cnt('여');
    const _over = g => (g==='남'?_mN:_fN) > CAP_LIMIT[g];
    // 회비 상태를 옆에 보여준다 — 바꾼 뒤 '받을 사람/돌려줄 사람'을 바로 알 수 있게 (2026-10-26 총괄: 편하게)
    const _dRow = id => _capDues.find(r => r.member_id === id);
    const _dTag = id => { const r = _dRow(id); if (!r || !r.paid) return `<span class="hint" style="margin:0;color:var(--muted)">미납</span>`;
      return isDuesConfirmed(_capM, id) ? `<span class="hint" style="margin:0;color:var(--green)">입금확인</span>` : `<span class="hint" style="margin:0;color:var(--gold)">납부</span>`; };
    const row = p => { const on=_in.has(p.id); return `<div class="ops-row cap-row" data-nm="${esc(p.name)}" style="padding:8px 0">
        <div style="min-width:0;display:flex;align-items:center;gap:8px"><b style="color:${on?'#ece6d2':'var(--muted)'}">${esc(p.name)}</b><span class="hint" style="margin:0">${capGender(p)}</span>${_dTag(p.id)}</div>
        <button class="dues-badge toggle ${on?'paid':'unpaid'}" style="flex-shrink:0;min-width:56px" onclick="capAdminSet('${_capM}',${p.id},${on?'false':'true'})">${on?'활동':'휴면'}</button>
      </div>`; };
    secCap = `
      <p class="hint" style="margin:0 0 6px;line-height:1.6">${parseInt(_capM.split('-')[1],10)}월 <b style="color:#ece6d2">확정 명단</b> · 활동 ${_in.size}명
        <span style="color:${_over('남')?'var(--red)':'var(--muted)'}">남 ${_mN}/${CAP_LIMIT['남']}</span> ·
        <span style="color:${_over('여')?'var(--red)':'var(--muted)'}">여 ${_fN}/${CAP_LIMIT['여']}</span>${_capR.finalized?' · 최종 확정됨':' · 잠정'}</p>
      <p class="hint" style="margin:0 0 10px;line-height:1.6">이름 옆 버튼을 누르면 바로 바뀌어요. 회비는 자동으로 안 바뀌니, 바꾼 뒤 안내를 확인해 주세요.</p>
      <input type="search" placeholder="이름 검색" oninput="capFilter(this.value)" style="width:100%;margin:0 0 12px">
      <div style="margin-bottom:6px"><b style="font-size:12px;color:#ece6d2">활동 ${_in.size}</b></div>
      ${_all.filter(p=>_in.has(p.id)).map(row).join('')}
      <div style="margin:16px 0 0"><b style="font-size:12px;color:#ece6d2">휴면 ${_all.length-_in.size}</b></div>
      ${capWhyGroups(_capM, _all.filter(p=>!_in.has(p.id)), (t, n, c) => `<div style="margin:10px 0 0;font-size:12px;font-weight:800;color:${c}">${t} <span class="cnt-tag">${n}</span></div>`, row)}`;
  }

  const secDues = `
    <button class="btn sm" onclick="switchTab('dues')">회비 현황판 열기</button>`;

  // 투표 현황 (할 일 함수 분리 때 같이 빠졌던 지역 변수 복원 — 2026-08-16 회귀 수정)
  const _vPool = votingMembers(month);
  const _vDone = new Set(votesMvp.concat(votesGrowth, votesThanks).map(v=>v.voter_id));
  const _vMissing = _vPool.filter(m=>!_vDone.has(m.id));
  const secVote = `
    <p class="hint" style="margin:0 0 10px">투표 대상 ${_vPool.length}명 중 <b style="color:#ece6d2">${_vDone.size}명 참여</b>${_vMissing.length?` · 미투표 ${_vMissing.length}명`:''}</p>
    ${_vMissing.length?`<div style="font-size:12px;color:var(--muted);line-height:1.7;margin:0 0 14px;padding-bottom:12px;border-bottom:1px solid var(--line)"><b style="color:var(--coffee-2)">미투표</b> ${_vMissing.map(m=>esc(m.name)).join(', ')}</div>`:''}
    <p class="hint" style="margin:0 0 6px;font-weight:800;color:#ece6d2">이달의 선수 (${votesMvp.length}표)</p>
    ${resultsHtml(votesMvp, members, true)}
    <button class="btn ghost sm" style="color:var(--red);margin-top:10px" onclick="opsResetVote('mvp')">이달의 선수 초기화</button>
    <p class="hint" style="margin:18px 0 6px;font-weight:800;color:#ece6d2">가장 성장한 선수 (${votesGrowth.length}표)</p>
    ${resultsHtml(votesGrowth, members, true)}
    <button class="btn ghost sm" style="color:var(--red);margin-top:10px" onclick="opsResetVote('growth')">가장 성장한 선수 초기화</button>
    <p class="hint" style="margin:18px 0 6px;font-weight:800;color:#ece6d2">감사한 분 (${votesThanks.length}표)</p>
    ${resultsHtml(votesThanks, members, true)}
    <button class="btn ghost sm" style="color:var(--red);margin-top:10px" onclick="opsResetVote('thanks')">감사한 분 초기화</button>`;

  const _mpMembers = [...PLAYERS].filter(p => p.status !== 'former').sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  const secPush = `
    <div style="border:1.5px dashed var(--accent);border-radius:12px;padding:14px 14px 12px;margin-bottom:14px">
      <b style="color:#ece6d2;font-size:13px">수동 발송</b>
      <div class="hint" style="margin:2px 0 10px">알림 켠 멤버에게 · 15분 내 도착</div>
      <div class="field" style="margin-bottom:8px">
        <select id="mpTarget" onchange="document.getElementById('mpMemberWrap').style.display = this.value==='one' ? '' : 'none'">
          <option value="all">전체</option>
          <option value="active">활동 회원만</option>
          <option value="dormant">휴면 회원만</option>
          <option value="one">개인</option>
        </select>
      </div>
      <div class="field" id="mpMemberWrap" style="display:none;margin-bottom:8px">
        <select id="mpMember">${_mpMembers.map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
      </div>
      <div class="field" style="margin-bottom:8px"><input id="mpTitle" placeholder="제목" maxlength="60"></div>
      <div class="field" style="margin-bottom:10px"><textarea id="mpBody" rows="2" placeholder="내용을 입력하세요" maxlength="300"></textarea></div>
      <button class="btn accent sm" onclick="opsManualPush()">보내기</button>
    </div>
    <p class="hint" style="margin:0">알림 문구 수정은 팀빌더 → 푸시 문구 탭에서 해요.</p>`;
  // ── 리그 관리 (팀 리그 달: 감독 지명 · 팀 배정 · 매치 결과) ──
  const _lgOpsM = isLeague(statusMonth()) ? statusMonth() : (isLeague(nowMonthStr()) ? nowMonthStr() : null);
  let secLeague;
  if (!_lgOpsM) {
    secLeague = `<p class="hint" style="margin:0">지금은 팀 리그 달이 아니에요. 리그 달(3·5·9·11월)이 대상 월이 되면 여기서 감독 지명·팀 배정·매치 결과를 관리해요.</p>`;
  } else {
    const _ld = leagueData(_lgOpsM);
    const _lmo = parseInt(_lgOpsM.split('-')[1], 10);
    const _lCaps = _ld.captains || [];
    const _lApps = (_ld.applicants || []).slice().sort((a,b)=>(a.at||0)-(b.at||0));
    const _nameOf = id => { const p = ROSTER.find(x=>x.id===id); return p ? p.name : ('#'+id); };
    const _lPool = activeMembers(_lgOpsM);
    const _asgn = _lPool.filter(p => leagueTeamOf(_lgOpsM, p.id)).length;
    const _capRows = _lApps.length
      ? _lApps.map(a=>`<div class="dues-row"><span class="nm">${esc(_nameOf(a.id))}${_lCaps.includes(a.id)?' <span class="dues-badge paid" style="margin-left:4px">감독</span>':''}</span><button class="btn ghost sm" onclick="opsLgToggleCaptain('${_lgOpsM}',${a.id})">${_lCaps.includes(a.id)?'지명 해제':'감독 지명'}</button></div>`).join('')
      : `<p class="hint" style="margin:6px 0 0">아직 지원자가 없어요. 지원 없이 직접 지명하려면 아래 팀 배정에서 이름 옆 별표를 눌러요.</p>`;
    const _teamRows = _lPool.map(p => {
      const t = leagueTeamOf(_lgOpsM, p.id);
      const isCap = _lCaps.includes(p.id);
      return `<div class="dues-row"><span class="nm">${esc(p.name)}${isCap?' <span class="dues-badge paid" style="margin-left:4px">감독</span>':''}</span>
        <span style="display:flex;gap:6px;align-items:center">
          <button class="btn ghost sm" style="min-width:64px;${t==='WHITE'?'border-color:var(--cream);color:#fff;font-weight:800':''}${t==='BLACK'?'border-color:var(--gold);color:var(--gold);font-weight:800':''}" onclick="opsLgSetTeam('${_lgOpsM}',${p.id})">${t||'미정'}</button>
          <button class="btn ghost sm" title="감독 지명" onclick="opsLgToggleCaptain('${_lgOpsM}',${p.id})">${isCap?'★':'☆'}</button>
        </span></div>`;
    }).join('');
    // 감독 추천 현황 — 참여 인원 · 순위(추천 + 본인 1표) · 미참여 명단 (2026-10-31 총괄)
    const _T = lgRecTally(_lgOpsM);
    const _lgRecHtml = (_lApps.length && !(_ld.recs||[]).length) ? '' : `
      <div id="opsLgRecSec" style="margin-top:16px;border-top:1px solid var(--line);padding-top:14px;border-radius:12px">
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px">
          <b style="color:#ece6d2;font-size:13px">감독 추천 현황</b>
          <span style="font-size:13px;font-weight:800;color:${_T.notVoted.length?'var(--gold)':'var(--green)'}">참여 ${_T.voted.size}/${_T.pool.length}명</span>
        </div>
        <div style="height:6px;border-radius:3px;background:var(--card-2);margin:8px 0 4px;overflow:hidden"><div style="height:100%;width:${_T.pool.length?Math.round(_T.voted.size/_T.pool.length*100):0}%;background:var(--green)"></div></div>
        <div class="hint" style="margin:0 0 10px">${_T.selfOn ? '추천 안 한 사람은 본인에게 1표로 쳤어요(신규 회원 제외).' : `추천 안 한 사람의 본인 1표는 <b style="color:#ece6d2">${_T.selfAt}</b>부터 반영돼요(신규 회원 제외).`} 지명은 아래 팀 배정의 별표로.</div>
        ${_T.ranked.length ? _T.ranked.map((x,k)=>`<details class="dues-row" style="display:block;padding:8px 0">
          <summary style="list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span style="min-width:0"><b style="color:${k<2?'#ece6d2':'var(--cream)'}">${k+1}. ${esc(_nameOf(x.id))}</b></span>
            <span style="flex-shrink:0;font-size:12px;color:var(--muted)">${x.rec?`추천 ${x.rec}`:''}${x.rec&&x.self?' + ':''}${x.self?'본인 1':''} <b style="color:#ece6d2;font-size:14px;margin-left:4px">${x.total}표</b></span>
          </summary>
          ${x.by.length?`<div class="hint" style="margin:6px 0 0">추천한 사람: ${x.by.map(id=>esc(_nameOf(id))).join(', ')}</div>`:''}
        </details>`).join('') : `<p class="hint" style="margin:0">아직 집계할 표가 없어요.</p>`}
        <div style="margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:8px">
          <b style="color:#ece6d2;font-size:13px">미참여 ${_T.notVoted.length}명</b>
          ${_T.notVoted.length?`<button class="btn ghost sm" onclick="lgCopyNotVoted('${_lgOpsM}')">이름 복사</button>`:''}
        </div>
        <div style="font-size:13px;line-height:1.75;color:var(--cream);margin-top:4px">${_T.notVoted.length ? _T.notVoted.slice().sort((a,b)=>a.name.localeCompare(b.name,'ko')).map(p=>esc(p.name)+(isNewMember(p,_lgOpsM)?' <span style="font-size:11px;color:var(--muted)">(신규)</span>':'')).join(' · ') : '<span style="color:var(--muted)">모두 참여했어요</span>'}</div>
      </div>`;
    const _mr = (_ld.match && _ld.match.result) || null;
    const _mrBtn = (v,l)=>`<button class="btn ghost sm" style="${_mr===v?'border-color:var(--gold);color:var(--gold);font-weight:800':''}" onclick="opsLgResult('${_lgOpsM}','${v}')">${l}</button>`;
    secLeague = `
      <p class="hint" style="margin:0 0 12px"><b style="color:#ece6d2">${_lmo}월 팀 리그</b> — 감독 확정 ${_lCaps.length}/2 · 팀 배정 ${_asgn}/${_lPool.length}명</p>
      <b style="color:#ece6d2;font-size:13px">감독 지원 ${_lApps.length}명</b>
      <div class="hint" style="margin:2px 0 8px">2명 초과 지원 시 여기서 지명해요. 드래프트 캡틴으로 사용.</div>
      ${_capRows}
      ${_lgRecHtml}
      <div style="margin-top:16px;border-top:1px solid var(--line);padding-top:14px">
        <b style="color:#ece6d2;font-size:13px">팀 배정</b>
        <div class="hint" style="margin:2px 0 8px">버튼을 눌러 미정 → WHITE → BLACK 순환. 드래프트 결과를 여기에 입력하고, 중도 변동도 여기서 조정해요.</div>
        ${_teamRows}
      </div>
      <div style="margin-top:16px;border-top:1px solid var(--line);padding-top:14px">
        <b style="color:#ece6d2;font-size:13px">매치 결과 (월 1매치)</b>
        <div class="hint" style="margin:2px 0 8px">스코어를 넣으면 홈 배너에 나오고 승률에도 반영돼요. 스코어 없이 승패만 남기려면 아래 버튼.${_mr?` <b style="color:#ece6d2">현재: ${lgScoreText(_ld.match)}</b>`:''}</div>
        ${lgScoreForm(_lgOpsM, 'opScore', _ld.match || null, null)}
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">${_mrBtn('WHITE','WHITE 승')}${_mrBtn('draw','무승부')}${_mrBtn('BLACK','BLACK 승')}${_mr?`<button class="btn ghost sm" style="color:var(--red)" onclick="opsLgResult('${_lgOpsM}',null)">지우기</button>`:''}</div>
      </div>`;
  }
  const bodyMap = { notice:secNotice, session:secSession, roster:secRoster, dues:secDues, vote:secVote, push:secPush, league:secLeague, partner:secPartner, cap:secCap };

  el.innerHTML = `
    ${_todoHtml}
    <div class="ops-subtabs">
      ${OPS_TABS.map(t => `<button class="ops-subtab ${t.key===opsTabSel?'on':''}" onclick="opsSwitch('${t.key}')">${t.label}</button>`).join('')}
    </div>
    <div class="card">${bodyMap[opsTabSel]}</div>`;
}
async function opsManualPush(){
  if (!isAdmin()) return;
  const t = (document.getElementById('mpTitle')||{}).value?.trim() || '';
  const bd = (document.getElementById('mpBody')||{}).value?.trim() || '';
  if (!t && !bd) return toast('제목이나 내용을 입력해 주세요');
  const mode = (document.getElementById('mpTarget')||{}).value || 'all';
  // 대상 코드: 0=전체, -1=활동 회원, -2=휴면 회원, 그 외=개인 id
  let target = 0, lbl = '전체';
  if (mode === 'active') { target = -1; lbl = '활동 회원'; }
  else if (mode === 'dormant') { target = -2; lbl = '휴면 회원'; }
  else if (mode === 'one') {
    target = Number((document.getElementById('mpMember')||{}).value || 0);
    const m = PLAYERS.find(x=>x.id===target);
    if (!m) return toast('멤버를 선택해 주세요');
    lbl = m.name + ' 님';
  }
  if (!confirm(`${lbl}에게 보낼까요?\n\n${t||'싸커피'}\n${bd}`)) return;
  await queuePush(target, t || '싸커피', bd, '/member/#home');
  document.getElementById('mpTitle').value=''; document.getElementById('mpBody').value='';
  toast(`발송 예약됐어요 (${lbl}) — 15분 내 전송됩니다.`);
}
async function opsResetVote(cat) {
  if (!isAdmin()) return;
  const c = VOTE_CATS.find(x=>x.key===cat) || VOTE_CATS[0];
  if (!confirm(`[${c.label}] 이번 달 투표를 초기화할까요? 되돌릴 수 없어요.`)) return;
  if (await resetVotes(potmMonth(), cat)) { await rerender(renderOps); toast('초기화했어요'); }
}
async function opsToggleTeamSplit() {
  if (!isAdmin()) return;
  const next = !teamSplitOn;
  if (!(await saveSettings({ teamSplit: next }))) return;
  teamSplitOn = next;
  await rerender(renderOps); refreshOpenMemberViews();
  toast(teamSplitOn ? '팀 구분 사용' : '팀 구분 미사용 (전체 명단)');
}

/* ---------- 운영진 내부 서브탭 ---------- */
let opsTabSel = 'notice';
// 운영진 탭 안에서 서브탭 전환. 더보기(할 일)에서도 호출되는데, 거기선 운영진 패널이 숨겨져 있어
// rerender 만 하면 화면상 아무 일도 안 일어난다(2026-10-02 총괄: "할 일에 가입 신청 대기 뜨는데 클릭이 안 됨").
// → 운영진 탭이 열려 있지 않으면 탭 전환까지 한다.
async function opsSwitch(key, anchor){
  opsTabSel = key;
  const opsEl = document.getElementById('tab-ops');
  if (!opsEl || opsEl.classList.contains('hidden')) { try { await switchTab('ops'); } catch(e){} }
  else await rerender(renderOps);
  // 할 일에서 왔으면 그 섹션까지 내려간다 — 서브탭이 이미 열려 있으면 화면이 안 바뀌어 '클릭이 안 된다'로 보였다(2026-10-02)
  // renderOps가 네트워크를 여러 번 타서 폰에선 1~3초 걸린다 → 고정 350ms 대기가 아니라 렌더가 끝난 뒤(위 await) 스크롤한다
  if (anchor) requestAnimationFrame(() => { const a = document.getElementById(anchor); if (!a) return;
    a.scrollIntoView({ behavior:'smooth', block:'start' });
    a.style.transition='box-shadow .3s'; a.style.boxShadow='0 0 0 2px var(--accent)'; setTimeout(()=>{ a.style.boxShadow=''; }, 1600); });
}
// 운영진: 세션별 참석/미정/불참/미응답 명단 — 지난 세션 포함(2026-10-10 총괄). 일정 탭은 다가오는 세션만 보여서 여기서 본다.
async function opsSessResp(sid){
  if (!isAdmin()) return;
  const s = (await getSessions()).find(x => String(x.id) === String(sid)); if (!s) return;
  const rows = await fetchAttendance(s.id);
  const nm = id => { const p = PLAYERS.find(x => x.id === id); return p ? p.name : '(알 수 없음)'; };
  const sm = (s.date || '').slice(0,7); const [y, m] = sm.split('-').map(Number); const mEnd = new Date(y, m, 0);
  const eligible = PLAYERS.filter(p => { const st = p.status || 'active'; if (st === 'former' || st === 'friends') return false;
    if (!(p.joinDate && new Date(p.joinDate) <= mEnd)) return false; return s.allowDormant || !isDormantFor(p, sm); });
  const by = st => rows.filter(r => r.status === st).map(r => nm(r.member_id)).sort((a,b) => a.localeCompare(b,'ko'));
  const resp = new Set(rows.map(r => r.member_id));
  const none = eligible.filter(p => !resp.has(p.id)).map(p => p.name).sort((a,b) => a.localeCompare(b,'ko'));
  const grp = (t, arr, c) => `<div class="mm-sec" style="display:flex;justify-content:space-between"><span style="color:${c}">${t}</span><span style="color:var(--muted)">${arr.length}명</span></div>
    <div style="font-size:13px;line-height:1.75;color:var(--cream)">${arr.length ? arr.map(esc).join(' · ') : '<span style="color:var(--muted)">없음</span>'}</div>`;
  let h = document.getElementById('mmHost'); if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box">
    <div class="mm-head"><div><div class="mm-name">${fmtSessionDate(s.date,s.time,s.endTime,s.allDay,s.endDate)}</div><div class="hint" style="margin:2px 0 0">${s.label?esc(s.label)+' · ':''}응답 명단${sessionEnded(s)?' · 지난 세션':''}</div></div><button class="mm-x" onclick="closeMemberCard()">×</button></div>
    ${grp('참석', by('yes'), 'var(--green)')}${maybeOff(s) ? '' : grp('미정', by('maybe'), 'var(--gold)')}${grp('불참', by('no'), '#e08a76')}${grp('미응답', none, 'var(--muted)')}
    <div class="hint" style="margin:12px 0 0;line-height:1.6">'신청' 기준이에요. 실제 출석은 팀빌더 세션 기록이 기준입니다.${s.allowDormant?'':' 미응답은 그 달 활동 회원 중 응답하지 않은 사람.'}</div>
  </div></div>`;
}
// 더보기에서 특정 운영진 기능으로 바로 진입
function openOps(sub){ if(!isAdmin()) return; if(sub) opsTabSel = sub; switchTab('ops'); }

/* 명단 관리는 팀빌더 단일 출처 — 사이트 측 편집 기능은 제거됨(2026-07-22) */
function refreshOpenMemberViews(){
  const open = id => !document.getElementById(id).classList.contains('hidden');
  if (open('tab-home')) rerender(renderHome);
  if (open('tab-att'))  rerender(renderAtt);
  if (open('tab-dues')) rerender(renderDues);
  if (open('tab-potm')) rerender(renderPotm);
}

async function opsAddNotice() {
  const title = document.getElementById('opsNoticeTitle').value.trim();
  if (!title) return toast('제목을 입력해 주세요');
  const body = document.getElementById('opsNoticeBody').value.trim();
  const pinned = document.getElementById('opsNoticePin').checked;
  const fromV = document.getElementById('opsNoticeFrom').value;
  const untilV = document.getElementById('opsNoticeUntil').value;
  const publish_at = fromV ? new Date(fromV+'T00:00:00').toISOString() : null;
  const hide_at = untilV ? new Date(untilV+'T23:59:59').toISOString() : null;
  const _lt = document.getElementById('opsNoticeLinkType').value;
  const link = _lt==='url' ? document.getElementById('opsNoticeLinkUrl').value.trim() : _lt;
  const ok = await addNotice({ title, body, pinned, publish_at, hide_at, link });
  if (!ok) return;
  await rerender(renderOps); toast('공지를 등록했어요');
}
function opsEditNotice(id){ opsEditNoticeId = String(id); rerender(renderOps); }
function opsCancelEdit(){ opsEditNoticeId = null; rerender(renderOps); }
async function opsSaveNotice(id){
  const title = document.getElementById('opsEditTitle').value.trim();
  if (!title) return toast('제목을 입력해 주세요');
  const body = document.getElementById('opsEditBody').value.trim();
  const pinned = document.getElementById('opsEditPin').checked;
  const fromV = document.getElementById('opsEditFrom').value;
  const untilV = document.getElementById('opsEditUntil').value;
  const publish_at = fromV ? new Date(fromV+'T00:00:00').toISOString() : null;
  const hide_at = untilV ? new Date(untilV+'T23:59:59').toISOString() : null;
  const _lt = document.getElementById('opsEditLinkType').value;
  const link = _lt==='url' ? document.getElementById('opsEditLinkUrl').value.trim() : _lt;
  if (await updateNotice(id, { title, body, pinned, publish_at, hide_at, link: link||null })) { opsEditNoticeId = null; await rerender(renderOps); toast('수정했어요'); }
}
async function opsDelNotice(id){ if(!confirm('이 공지를 삭제할까요?'))return; if(await deleteNotice(id)){ await rerender(renderOps); toast('삭제했어요'); } }
async function opsPin(id, pin){ if(await togglePinNotice(id, pin)){ await rerender(renderOps); } }
function opsSyncDeadline() {
  const dt = document.getElementById('opsSessDate');
  const dd = document.getElementById('opsSessDeadline');
  if (dt && dd) dd.value = autoDeadlineStr(dt.value);
  // 시즌 공통 기본 시간(21–23시)
  const tt = document.getElementById('opsSessTime'), te = document.getElementById('opsSessEnd');
  if (dt && dt.value && tt && te) { const st = seasonDefaultTime(dt.value); tt.value = st.start; te.value = st.end; }
  const lbl = document.getElementById('opsSessSeasonLbl');
  if (dt && lbl) lbl.textContent = `${seasonLabel(dt.value)} 시즌`;
}
function opsOpenAddSession(){ opsAddSessionOpen = true; rerender(renderOps); }
function opsCloseAddSession(){ opsAddSessionOpen = false; rerender(renderOps); }
async function opsAddSession() {
  const date = document.getElementById('opsSessDate').value;
  if (!date) return toast('날짜를 선택해 주세요');
  const time = document.getElementById('opsSessTime').value || seasonDefaultTime(date).start;
  const endTime = document.getElementById('opsSessEnd').value || seasonDefaultTime(date).end;
  const place = document.getElementById('opsSessPlace').value.trim() || '상암 풋살장';
  const placeUrl = document.getElementById('opsSessPlaceUrl').value.trim();
  const guestUrl = document.getElementById('opsSessGuestUrl').value.trim();
  const type = document.getElementById('opsSessType').value || '풋살';
  const deadline = document.getElementById('opsSessDeadline').value || autoDeadlineStr(date);
  const label = document.getElementById('opsSessLabel').value.trim();
  const desc = document.getElementById('opsSessDesc').value.trim();
  const duesOnly = document.getElementById('opsSessDuesOnly').checked;
  const allowDormant = document.getElementById('opsSessAllowDorm').checked;
  const allDay = !!(document.getElementById('opsSessAllDay')||{}).checked;
  const endDate = ((document.getElementById('opsSessEndDate')||{}).value) || '';
  const list = await getSessions();
  list.push({ id:'s'+Date.now().toString(36)+Math.random().toString(36).slice(2,5), date, endDate, time: allDay?'':time, endTime: allDay?'':endTime, allDay, type, place, placeUrl, guestUrl, deadline, label, desc, duesOnly, allowDormant });
  if (!(await saveSettings({ sessions: list }))) return;
  opsAddSessionOpen = false;
  await rerender(renderOps); toast('세션을 추가했어요');
}

// 다음 달 수요일 세션 일괄 등록 — 시즌 규칙(리그 20-23시·일반 21-23시) 자동 적용
async function opsAddNextMonth(){
  if (!isAdmin()) return;
  const now = new Date();
  const ny = now.getMonth()===11 ? now.getFullYear()+1 : now.getFullYear();
  const nm = now.getMonth()===11 ? 1 : now.getMonth()+2;
  const mStr = ny+'-'+String(nm).padStart(2,'0');
  const days = [];
  const d = new Date(ny, nm-1, 1);
  while (d.getMonth() === nm-1) {
    if (d.getDay() === 3) days.push(mStr+'-'+String(d.getDate()).padStart(2,'0'));
    d.setDate(d.getDate()+1);
  }
  const list = await getSessions();
  const exist = new Set(list.map(s=>s.date));
  const targets = days.filter(ds=>!exist.has(ds));
  if (!targets.length) return toast(nm+'월 수요일 세션은 이미 모두 등록돼 있어요');
  const t0 = seasonDefaultTime(mStr);
  const lbl = targets.map(ds=>{const p=ds.split('-');return Number(p[1])+'/'+Number(p[2]);}).join(', ');
  if (!confirm(nm+'월('+(isLeague(mStr)?'팀 리그':'일반')+' 시즌) 수요일 '+targets.length+'개 세션을 등록할까요?\n'+lbl+' · '+t0.start+'-'+t0.end+' · 상암 풋살장')) return;
  targets.forEach(ds=>{
    const t = seasonDefaultTime(ds);
    list.push({ id:'s'+Date.now().toString(36)+Math.random().toString(36).slice(2,5)+ds.slice(-2),
      date:ds, time:t.start, endTime:t.end, type:'풋살', place:'상암 풋살장', placeUrl:'', guestUrl:'',
      deadline:autoDeadlineStr(ds), label:'', desc:'', duesOnly:false, allowDormant:false });
  });
  if (!(await saveSettings({ sessions: list }))) return;
  await rerender(renderOps); toast(targets.length+'개 세션을 등록했어요');
}

async function opsDelSession(id) {
  if (!confirm('이 세션을 삭제할까요? 참석 기록도 더는 표시되지 않아요.')) return;
  const list = (await getSessions()).filter(s=>s.id!==id);
  if (!(await saveSettings({ sessions: list }))) return;
  await rerender(renderOps); toast('세션을 삭제했어요');
}
function opsEditSession(id){ opsEditSessionId = String(id); rerender(renderOps); }
function opsCancelSessionEdit(){ opsEditSessionId = null; rerender(renderOps); }
async function opsSaveSession(id) {
  const list = await getSessions();
  const s = list.find(x=>String(x.id)===String(id));
  if (!s) return;
  const _old = { date:s.date, time:s.time, place:s.place };   // 변경 감지용(신청자 알림)
  const date = document.getElementById('esD').value;
  if (!date) return toast('날짜를 선택해 주세요');
  s.date = date;
  s.endDate = (document.getElementById('esEndDate')||{}).value || '';
  s.allDay = !!(document.getElementById('esAllDay')||{}).checked;
  s.time = s.allDay ? '' : (document.getElementById('esT').value || '21:00');
  s.endTime = s.allDay ? '' : (document.getElementById('esTe').value || '');
  s.type = document.getElementById('esType').value || '풋살';
  s.place = document.getElementById('esP').value.trim() || '상암 풋살장';
  s.placeUrl = document.getElementById('esPu').value.trim();
  s.guestUrl = document.getElementById('esGu').value.trim();
  s.deadline = document.getElementById('esDl').value || autoDeadlineStr(date);
  s.label = document.getElementById('esL').value.trim();
  s.desc = document.getElementById('esDesc').value.trim();
  s.duesOnly = document.getElementById('esDuesOnly').checked;
  s.allowDormant = document.getElementById('esAllowDorm').checked;
  // 외부 게스트 인원(명단 외) — settings.guestExtra 저장
  const _gx = Math.max(0, parseInt((document.getElementById('esGuestExtra')||{}).value) || 0);
  const _nextGx = { ...GUEST_EXTRA }; if (_gx > 0) _nextGx[s.id] = _gx; else delete _nextGx[s.id]; GUEST_EXTRA = _nextGx;
  if (!(await saveSettings({ sessions: list, guestExtra: _nextGx }))) return;
  // 날짜·시간·장소가 바뀌면 신청자(참석/미정 응답자)에게 변경 알림
  const _changed = (_old.date!==s.date) || (_old.time!==s.time) || (_old.place!==s.place);
  if (_changed) {
    try {
      const att = await fetchAttendance(id) || [];   // [{member_id, status}]
      const when = `${(s.date||'').slice(5).replace('-','/')} ${s.time||''}`.trim();
      const meId = getMe();
      const seen = new Set();
      for (const a of att) {
        if (a.status !== 'yes' && a.status !== 'maybe') continue;   // 신청자 = 참석·미정 응답자
        const tid = Number(a.member_id);
        if (tid === meId || seen.has(tid)) continue;
        seen.add(tid);
        await queuePush(tid, '세션 일정 변경', `참석 신청한 세션이 변경됐어요 · ${when} ${s.place||''}`, '/member/#att');
      }
    } catch(e){}
  }
  opsEditSessionId = null;
  await rerender(renderOps); toast(_changed ? '세션 수정 · 신청자에게 알림 보냄' : '세션을 수정했어요');
}

/* ---------- 실시간 갱신 (새 테이블) ---------- */
if (USE_DB) {
  ['notices','attendance','dues','club_settings'].forEach(tbl => {
    sb.channel(tbl+'-rt').on('postgres_changes', { event:'*', schema:'public', table:tbl }, async () => {
      _settingsCache = null;
      if (tbl === 'club_settings') { try { const r = await fetchRoster(); if (r) applyPlayers(r); await mergeTbMembers(); const s = await fetchSettings(); teamSplitOn = s.teamSplit !== false; await loadTbDormant(); } catch (e) {} }
      const open = id => !document.getElementById(id).classList.contains('hidden');
      if (open('tab-home')) rerender(renderHome);
      if (open('tab-att'))  rerender(renderAtt);
      if (open('tab-dues')) rerender(renderDues);
      if (open('tab-ops'))  rerender(renderOps);
      if (tbl === 'notices') bellDotRefresh();
    }).subscribe();
  });
}

/* ============================================================
   랭킹 — 팀빌더 클라우드 데이터(club_settings id='teambuilder')를 읽어 집계
   ============================================================ */
let rankTab = 'att', rankYear = '2026';
function switchRankTab(t){ rankTab = t; rerender(renderRank); }
function changeRankYear(y){ rankYear = y; rerender(renderRank); }

async function fetchTeamBuilder(){
  if (!USE_DB) return null;
  try { const { data } = await sb.from('club_settings').select('data').eq('id','teambuilder').maybeSingle(); return (data && data.data) || null; }
  catch(e){ return null; }
}
async function saveTeamBuilder(data){
  if (!USE_DB) return false;
  try {
    const { error } = await sb.from('club_settings').upsert({ id:'teambuilder', data, updated_at:new Date().toISOString() });
    // ⚠️ 지표용 60초 캐시(tbForStats)를 방금 쓴 값으로 갱신한다. 안 하면 홈에서 활동/휴면을 바꾼 뒤
    //    바로 멤버 탭에 들어갔을 때 최대 60초 동안 예전 명단(=바뀌기 전 상태)이 보인다.
    if (!error) { _tbStats = data; _tbStatsAt = Date.now(); }
    return !error;
  }
  catch(e){ return false; }
}
// 멤버 셀프: 해당 월 휴면 여부를 팀빌더 명단에 직접 반영
async function setMyDormancy(memberId, month, dormant, quiet){   // quiet: 안내·홈 다시 그리기 생략(납부 표시에 따른 자동 선택용)
  if (!getMe() || (memberId !== getMe() && !isAdmin())) return;
  const tb = await fetchTeamBuilder();
  if (!tb || !Array.isArray(tb.players)) { toast('명단을 불러오지 못했어요.'); return; }
  const p = tb.players.find(x => x.id === memberId);
  if (!p) { toast('명단에서 찾을 수 없어요.'); return; }
  let dm = (p.dormantMonths || []).slice();
  let am = (p.activeMonths || []).slice();
  if (dormant) {
    if (!dm.includes(month)) dm.push(month);
    am = am.filter(x => x !== month);
  } else {
    dm = dm.filter(x => x !== month);
    if (!am.includes(month)) am.push(month);   // 영구 휴면(status:'dormant')이어도 이 달만 활동으로 예외 처리
  }
  p.dormantMonths = dm;
  p.activeMonths = am;
  if (!(await saveTeamBuilder(tb))) { toast('저장 중 오류가 났어요.'); return; }
  await mergeTbMembers();
  await loadTbDormant();
  if (quiet) return;
  toast(dormant ? '다음 달 휴면으로 신청했어요' : '다음 달 활동으로 신청했어요');
  await rerender(renderHome);
}
// 15일 이후 '다음 달 휴면 자동추가'를 멤버앱 로드 시에도 1회 처리(누가 앱을 열든 자동).
// dormRollover 마커로 월 1회만 실행 → 멤버가 멤버앱에서 '활동'으로 바꾼 걸 덮어쓰지 않음.
async function rolloverDormancyIfNeeded(){
  if (!USE_DB) return;
  if (!dormFeatureOn()) return;   // 2026-07-15부터 작동
  const now = new Date();
  if (now.getDate() < 15) return;
  let ny = now.getFullYear(), nm = now.getMonth() + 1; if (nm > 11) { nm = 0; ny += 1; }
  const nextMonth = `${ny}-${String(nm + 1).padStart(2, '0')}`;
  let tb;
  try { tb = await fetchTeamBuilder(); } catch(e) { return; }
  if (!tb || !Array.isArray(tb.players)) return;
  if (tb.dormRollover === nextMonth) return;   // 이번 롤오버 이미 처리됨
  const curMonth = nowMonthStr();
  tb.players.forEach(p => {
    if ((p.status || 'active') === 'former') return;
    const dm = p.dormantMonths || [];
    // ⚠️ '이번 달 휴면' 판정은 반드시 정본(isDormantFor)으로. 예전엔 dm/status만 봐서,
    //    영구 휴면이거나 dm에 이번 달이 남아 있어도 activeMonths 예외·정원 확정 결과로
    //    '활동' 중인 회원까지 다음 달 휴면으로 자동 등록해버렸다(2026-09 박지원·이민국·김재유).
    const curDorm = isDormantFor(p, curMonth);
    if (curDorm && !dm.includes(nextMonth) && !(p.activeMonths||[]).includes(nextMonth)) { dm.push(nextMonth); p.dormantMonths = dm; }
  });
  tb.dormRollover = nextMonth;
  if (await saveTeamBuilder(tb)) { await mergeTbMembers(); await loadTbDormant(); }
}
function rkInPool(p, d){
  if (p.joinDate && d < p.joinDate) return false;
  if (p.leaveDate && p.rejoinDate){ if (d >= p.leaveDate && d < p.rejoinDate) return false; }
  else if (p.leaveDate && !p.rejoinDate){ if (d >= p.leaveDate) return false; }
  return true;
}
function rkDormant(p, mo){ return (p.dormantMonths||[]).includes(mo); }
function rkAtt(p, sess){
  let a=0,c=0;
  sess.forEach(s=>{ if(!rkInPool(p,s.date)) return; if(rkDormant(p,s.date.slice(0,7))) return; c++; if((s.attendees||[]).includes(p.id)) a++; });
  return { rate: c>0?Math.round(a/c*1000)/10:0, attended:a, counted:c };
}
// 미응답 집계 — '사이트 일정 응답(attendance 테이블)'에 아무 기록도 없던 비율.
// ⚠️ attendance는 사이트 응답 기능 도입(2026-06) 이후분만 있다. 그 전 세션은 모수에서 빠지므로
//    출석율·승률처럼 전 기간 지표와 나란히 두면 안 되고, 불량배 점수 안에서만 쓴다.
let _noRespCache = null;
async function getNoRespStats(){
  if (_noRespCache) return _noRespCache;
  _noRespCache = { sess: [], resp: {} };
  if (!USE_DB) return _noRespCache;
  try {
    const st = await fetchSettings();
    const today = todayStr();
    const ss = (st.sessions||[]).filter(s => s && s.date && s.id && ((s.deadline || s.date) < today));
    if (!ss.length) return _noRespCache;
    const { data } = await sb.from('attendance').select('session_id, member_id, status').in('session_id', ss.map(s=>s.id));
    const resp = {};
    const _offIds = new Set(ss.filter(maybeOff).map(s => s.id));   // 1월 세션부터 미정 = 미응답
    (data||[]).forEach(r => { if (r.status === 'maybe' && _offIds.has(r.session_id)) return; (resp[r.session_id] = resp[r.session_id] || new Set()).add(r.member_id); });
    _noRespCache = { sess: ss, resp };
  } catch(e) {}
  return _noRespCache;
}
function rkNoResp(p, nr, year){
  const ss = (nr.sess||[]).filter(s => (!year || s.date.startsWith(year)) && rkInPool(p, s.date) && !rkDormant(p, s.date.slice(0,7)));
  const miss = ss.filter(s => !((nr.resp[s.id] || new Set()).has(p.id))).length;
  return { n: miss, t: ss.length, rate: ss.length ? Math.round(miss/ss.length*1000)/10 : 0 };
}
function rkRanks(list, key){ const r=[]; list.forEach((x,i)=>{ if(i===0){r.push(1);return;} r.push(key(x)===key(list[i-1])?r[i-1]:i+1); }); return r; }

async function renderRank(){
  const el = document.getElementById('rankContent');
  if (!el.innerHTML.trim()) el.innerHTML = `<div class="empty">불러오는 중...</div>`;
  const tb = await fetchTeamBuilder();
  const _rkTabs = [['att','출석율'],['winrate','승률'],['model','모범생'],['lma','당일 불참'],['dorm','휴면율']];
  if (meName()==='박승한') _rkTabs.push(['bad','불량배']);   // 불량배는 나만 보기
  if (!_rkTabs.some(t=>t[0]===rankTab)) rankTab='att';
  const tabsHtml = `<div class="rk-tabs">${_rkTabs.map(([k,l])=>`<button class="rk-tab ${k===rankTab?'on':''}" onclick="switchRankTab('${k}')">${l}</button>`).join('')}</div>`;
  const hero = `<div class="potm-hero"><h2>랭킹</h2><div class="month">팀빌더 출석 기록 기준</div></div>`;
  if (!tb || !Array.isArray(tb.sessions) || !tb.sessions.length){
    el.innerHTML = hero + tabsHtml + `<div class="card"><div class="empty">아직 집계할 출석 데이터가 없어요.<br>팀빌더에서 세션 출석을 기록하면 여기에 랭킹이 나와요.</div></div>`;
    return;
  }
  const players = tb.players || [];
  const allSess = [...tb.sessions].sort((a,b)=>a.date.localeCompare(b.date));
  const years = [...new Set(allSess.map(s=>(s.date||'').slice(0,4)).filter(Boolean))].sort();
  if (rankYear && !years.includes(rankYear)) rankYear = '';
  const sess = rankYear ? allSess.filter(s=>(s.date||'').startsWith(rankYear)) : allSess;
  const yearLabel = rankYear ? `${rankYear}년` : '전체';
  const elig = players.filter(p=>{ const st=p.status||'active'; return st!=='former' && st!=='friends' && !INJURED_NAMES.includes(p.name); });

  let data, ranks, valFn, subFn, pctFn, note;
  if (rankTab==='att'){
    const tot=sess.length, min=Math.ceil(tot*0.5);
    data = elig.map(p=>{ const r=rkAtt(p,sess); return {p,_r:r.rate,_a:r.attended,_t:r.counted}; }).filter(x=>x._t>=min).sort((a,b)=>b._r-a._r);
    ranks = rkRanks(data,x=>x._a+'/'+x._t);
    valFn=x=>x._r+'%'; subFn=x=>`${x._a}/${x._t}세션`; pctFn=x=>x._r;
    note=`${yearLabel} · ${data.length}명 · 출석율 (${min}세션↑)`;
  } else if (rankTab==='winrate'){
    const ym = rankYear ? (tb.matches||[]).filter(m=>(m.date||'').startsWith(rankYear)) : (tb.matches||[]);
    const ws = computeWinStats(ym);
    data = elig.map(p=>{ const w=ws[p.id]; if(!w||!w.played) return null; return {p,_w:w.w,_l:w.l,_d:w.d,_pl:w.played,_r:Math.round((w.w + w.d*0.5)/w.played*100)}; }).filter(Boolean).sort((a,b)=>b._r-a._r||b._pl-a._pl);
    ranks = rkRanks(data,x=>x._r+'/'+x._pl);
    valFn=x=>x._r+'%'; subFn=x=>`${x._pl}전 ${x._w}승 ${x._l}패${x._d?` ${x._d}무`:''}`; pctFn=x=>x._r;
    note=`${yearLabel} · ${data.length}명 · 승률 (경기 참여 기준)`;
  } else if (rankTab==='lma'){
    data = elig.map(p=>{ const pool=sess.filter(s=>rkInPool(p,s.date)&&!rkDormant(p,s.date.slice(0,7))); const cnt=pool.filter(s=>(s.lastMinuteAbsentIds||[]).includes(p.id)).length; const rate=pool.length>0?Math.round(cnt/pool.length*1000)/10:0; return {p,_c:cnt,_r:rate,_t:pool.length}; }).filter(x=>x._c>0).sort((a,b)=>b._r-a._r||b._c-a._c);
    ranks = rkRanks(data,x=>x._c+'/'+x._t);
    valFn=x=>x._r+'%'; subFn=x=>`${x._c}회`; pctFn=x=>Math.round(x._r);
    note=`${yearLabel} · ${data.length}명 · 당일 불참율`;
  } else if (rankTab==='dorm'){
    data = elig.map(p=>{ const pm=new Set(sess.filter(s=>rkInPool(p,s.date)).map(s=>s.date.slice(0,7))); const dm=new Set((p.dormantMonths||[]).filter(mo=>pm.has(mo))); const rate=pm.size>0?Math.round(dm.size/pm.size*1000)/10:0; return {p,_r:rate,_d:dm.size,_m:pm.size}; }).filter(x=>x._r>0).sort((a,b)=>b._r-a._r);
    ranks = rkRanks(data,x=>x._d+'/'+x._m);
    valFn=x=>x._r+'%'; subFn=x=>`${x._d}/${x._m}개월`; pctFn=x=>x._r;
    note=`${yearLabel} · ${data.length}명 · 휴면율`;
  } else if (rankTab==='bad'){
    const nr = await getNoRespStats();   // 일정 미응답 (2026-06 응답 기능 도입 이후분)
    data = elig.map(p=>{
      const pool=sess.filter(s=>rkInPool(p,s.date)&&!rkDormant(p,s.date.slice(0,7)));
      const lmaCnt=pool.filter(s=>(s.lastMinuteAbsentIds||[]).includes(p.id)).length;
      const lmaRate=pool.length>0?Math.round(lmaCnt/pool.length*1000)/10:0;
      const pm=new Set(sess.filter(s=>rkInPool(p,s.date)).map(s=>s.date.slice(0,7)));
      const dm=new Set((p.dormantMonths||[]).filter(mo=>pm.has(mo)));
      const dr=pm.size>0?Math.round(dm.size/pm.size*1000)/10:0;
      const nrs=rkNoResp(p, nr, rankYear);
      return {p,_lma:lmaRate,_dr:dr,_c:lmaCnt,_nr:nrs.rate,_nrn:nrs.n,_nrt:nrs.t,_s:Math.round((lmaRate*2+nrs.rate*1.5+dr)*10)/10};
    }).filter(x=>x._s>0).sort((a,b)=>b._s-a._s);
    ranks = rkRanks(data,x=>String(x._s));
    const maxs = data.length?(data[0]._s||1):1;
    valFn=x=>x._s+'점'; subFn=x=>`당일불참 ${x._lma}% · 미응답 ${x._nr}%${x._nrt?`(${x._nrn}/${x._nrt})`:''} · 휴면 ${x._dr}%`; pctFn=x=>Math.round(x._s/maxs*100);
    note=`${yearLabel} · ${data.length}명 · 당일불참율×2 + 미응답율×1.5 + 휴면율 (미응답은 2026-06~ · 나만 보기)`;
  } else {
    const tot=sess.length, min=Math.ceil(tot*0.5);
    const vs = await getVoteStats(rankYear);   // 투표 참여 + 수상 집계
    const voteRate = p => { if(!vs.voteMonths.length) return 1; const c=vs.voteMonths.filter(mo=>vs.voterByMonth[mo].has(p.id)).length; return c/vs.voteMonths.length; };
    data = elig.map(p=>{ const r=rkAtt(p,sess); if(r.counted<min) return null; const pm=new Set(sess.filter(s=>rkInPool(p,s.date)).map(s=>s.date.slice(0,7))); const dm=new Set((p.dormantMonths||[]).filter(mo=>pm.has(mo))); const dr=pm.size>0?Math.round(dm.size/pm.size*1000)/10:0; const poolS=sess.filter(s=>rkInPool(p,s.date)&&!rkDormant(p,s.date.slice(0,7))); const lmaCnt=poolS.filter(s=>(s.lastMinuteAbsentIds||[]).includes(p.id)).length; const lmaRate=poolS.length>0?Math.round(lmaCnt/poolS.length*1000)/10:0; const vr=voteRate(p); const win=vs.winsByMember[p.id]||0; const misV=Math.round((1-vr)*100); const s=Math.max(0,Math.round((r.rate - dr*0.3 - lmaRate*MODEL_LMA_PENALTY - misV*0.1 + win*MODEL_WIN_BONUS)*10)/10); return {p,_ar:r.rate,_a:r.attended,_t:r.counted,_dr:dr,_vr:vr,_win:win,_lma:lmaRate,_s:s}; }).filter(Boolean).sort((a,b)=>b._s-a._s||b._ar-a._ar);
    ranks = rkRanks(data,x=>String(x._s));
    valFn=x=>x._s+'점'; subFn=x=>`출석 ${x._ar}% · 휴면 ${x._dr}% · 투표 ${Math.round(x._vr*100)}%${x._lma?` · 불참 ${x._lma}%`:''}${x._win?` · 수상 ${x._win}`:''}`; pctFn=x=>Math.max(2,Math.min(100,Math.round(x._s)));
    note=`${yearLabel} · ${data.length}명 · 출석 기준 − 휴면×0.3 − 불참×0.5 − 미투표×0.1 + 수상×2 (${min}세션↑)`;
  }

  let html = hero + tabsHtml;
  html += `<div class="rk-years">${['전체',...years].map(y=>{ const v=y==='전체'?'':y; return `<button class="rk-year ${rankYear===v?'on':''}" onclick="changeRankYear('${v}')">${y}</button>`; }).join('')}</div>`;
  const RANK_SHOW = 10;                       // 상위 10명만 노출
  if (data.length > RANK_SHOW) note += ` · 상위 ${RANK_SHOW}명 표시`;
  html += `<div class="rk-note">${note}</div>`;
  if (!data.length){ el.innerHTML = html + `<div class="card"><div class="empty">${yearLabel} 대상이 없어요.</div></div>`; return; }

  const shown = data.slice(0, RANK_SHOW);
  const _me = getMe();
  const rkRowHtml = (x, rk, mine) => `
      <div class="rk-row">
        <div class="rk-main">
          <span class="rkr">${rk}</span>
          <span class="rkn">${esc(x.p.name)}${mine?` <span style="font-size:10px;font-weight:800;color:var(--accent);vertical-align:middle">나</span>`:''}</span>
          <span class="rkbar"><div style="width:${Math.max(2,Math.min(100,pctFn(x)))}%"></div></span>
          <span class="rkv">${valFn(x)}</span>
        </div>
        <div class="rk-sub">${subFn(x)}</div>
      </div>`;
  const top = shown.slice(0,3);
  html += `<div class="rk-podium" style="grid-template-columns:repeat(${top.length},1fr)">` + top.map((x,i)=>`
    <div class="rk-card">
      <div class="rkrank">${ranks[i]}</div>
      <div class="rknm">${esc(x.p.name)}</div>
      <div class="rkval">${valFn(x)}</div>
      <div class="rksub">${subFn(x)}</div>
    </div>`).join('') + `</div>`;
  if (shown.length>3){
    html += shown.slice(3).map((x,i)=>rkRowHtml(x, ranks[i+3], x.p.id===_me)).join('');
  }
  // 내가 상위 10명 밖이면 내 순위만 따로 덧붙인다 — 안 그러면 10위 밖 멤버는 자기 기록을 볼 방법이 없다
  const _meIdx = data.findIndex(x => x.p.id === _me);
  if (_meIdx >= RANK_SHOW) {
    html += `<div style="text-align:center;color:var(--muted);font-size:13px;letter-spacing:3px;padding:8px 0">···</div>`
          + rkRowHtml(data[_meIdx], ranks[_meIdx], true);
  }
  el.innerHTML = html;
}

/* ---------- 비밀번호 게이트 ---------- */
/* ---------- 로그인 (이름 + 등번호) ---------- */
const GATE_KEY = 'socoffee_unlocked';
const IS_LOCAL = location.protocol === 'file:' ||
  ['localhost','127.0.0.1','0.0.0.0',''].includes(location.hostname);

function gateNameOptions() {
  return [...PLAYERS].filter(p => p.status !== 'former')
    .sort((a,b) => a.name.localeCompare(b.name,'ko'))
    .map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
}
function populateGate() {
  const sel = document.getElementById('gateName');
  if (sel) sel.innerHTML = '<option value="">— 이름 선택 —</option>' + gateNameOptions();
}
function showGate(show) { document.getElementById('gate').classList.toggle('hidden', !show); }

async function gateLogin() {
  const err = document.getElementById('gate-err');
  const id = Number(document.getElementById('gateName').value);
  const pin = (document.getElementById('gatePin').value || '').trim();
  if (!id) { err.textContent = '이름을 선택해 주세요.'; return; }
  const p = PLAYERS.find(x => x.id === id);
  if (!p) { err.textContent = '명단에서 찾을 수 없어요.'; return; }
  if (!/^\d{4}$/.test(pin)) { err.textContent = 'PIN은 숫자 4자리예요.'; return; }
  let h;
  try { h = await hashPin(id, pin); }
  catch (e) { err.textContent = '이 환경에서는 로그인할 수 없어요(보안 컨텍스트 필요).'; return; }
  const stored = CLUB_PINS[id];
  if (!stored) {
    const ok = await savePinPatch(id, h);
    if (!ok) { err.textContent = 'PIN 등록 중 오류가 났어요. 다시 시도해 주세요.'; return; }
    toast('PIN이 설정됐어요. 다음부터 이 PIN으로 로그인해요.');
  } else if (stored !== h) {
    err.textContent = 'PIN이 일치하지 않아요.'; document.getElementById('gatePin').value = ''; return;
  }
  setMe(id);
  localStorage.setItem(GATE_KEY, '1');
  attMe = null; potmVoterId = null;
  err.textContent = '';
  showGate(false);
  updateAdminBtn();
  switchTab('home');
  setTimeout(()=>{ try{ preloadTabs(); }catch(e){} }, 300);   // 로그인 후 주요 탭 미리 렌더
}
function logout() {
  if (!confirm('로그아웃할까요?')) return;
  localStorage.removeItem(GATE_KEY);
  localStorage.removeItem(ME_KEY);
  location.reload();
}
function meName() {
  const p = PLAYERS.find(x => x.id === getMe());
  return p ? p.name : '';
}

// 주요 탭을 백그라운드로 미리 렌더 → 탭 전환 시 즉시 표시(깜빡임 없음). 숨겨진 탭 div에 채워둠.
/* ---------- 데이터 새로고침 ----------
   PWA(standalone)에서는 브라우저 기본 '당겨서 새로고침'이 동작하지 않아, 앱을 완전히 닫지 않으면
   낡은 데이터를 계속 보게 된다. 정원제(남은 자리·복귀 순번)·참석·회비는 낡으면 잘못된 판단으로
   이어지므로 ① 앱 복귀 시 자동 갱신 ② 최상단에서 당겨서 새로고침 두 경로를 둔다. */
const TAB_RENDERERS = { home:renderHome, att:renderAtt, dues:renderDues, list:render, potm:renderPotm,
                        rank:renderRank, ops:renderOps, more:renderMore, mine:renderMine, faq:renderFaq,
                        squad:renderSquad };
function currentTab(){
  return ALL_TABS.find(t => { const el = document.getElementById('tab-' + t); return el && !el.classList.contains('hidden'); }) || 'home';
}
function modalOpen(){ const h = document.getElementById('mmHost'); return !!(h && h.innerHTML.trim()); }
let _refreshing = false;
// 현재 탭을 다시 그린다. 캐시(설정·팀빌더 지표)도 비워 실제 최신값을 가져오게 한다.
async function refreshCurrent(){
  if (_refreshing) return;
  _refreshing = true;
  try {
    _settingsCache = null; _tbStats = null; _tbStatsAt = 0; _prevWinners = null; _winCounts = null;
    try { const s = await fetchSettings(); teamSplitOn = s.teamSplit !== false; CLUB_PINS = s.pins || {};
      BANK = s.bank || null; SURVEY = s.survey || null; UNIFORM = s.uniform || null; RESULTS = s.results || null;
      GUEST_REQS = s.guestReqs || []; GUEST_EXTRA = s.guestExtra || {}; DUES_CONFIRMED = s.duesConfirmed || {};
      CAPACITY = s.capacity || {}; LEAGUE = s.league || {}; PARTNERS = Array.isArray(s.partners) ? s.partners : PARTNER_SEED.slice(); } catch(e){}
    try { await loadCapConfirm(statusMonth()); } catch(e){}
    try { await loadTbDormant(); } catch(e){}
    const fn = TAB_RENDERERS[currentTab()];
    if (fn) await rerender(fn);
    try { refreshAttBadge(); refreshNewBadges(); bellDotRefresh(); } catch(e){}
  } finally { _refreshing = false; }
}
// ① 앱 복귀 시 자동 갱신 — 백그라운드에 30초 이상 있었을 때만(잠깐 전환에는 반응 안 함)
// ③ 새 배포 자동 반영 — 홈 화면 앱(iOS 독립 실행)은 index.html을 며칠씩 붙들고 있어서 옛 member.js로 계속 돌았다.
//    그래서 '고쳤는데 폰에선 그대로'가 반복됐다(2026-10-02, 할 일 클릭 건). 돌아올 때마다 index.html을 캐시 없이 받아
//    script의 ?v=가 지금 돌고 있는 것과 다르면 새로고침한다. 같은 버전으로 두 번 reload 하지 않게 sessionStorage에 기록.
const APP_VER = (() => { const sc = [...document.scripts].find(x => /member\.js\?v=/.test(x.src)); const m = sc && sc.src.match(/[?&]v=([^&]+)/); return m ? m[1] : ''; })();
async function checkAppUpdate(){
  if (!APP_VER) return false;
  try {
    const html = await fetch(location.pathname + '?u=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : '');
    const m = html.match(/member\.js\?v=([^"'&]+)/);
    if (!m || m[1] === APP_VER) return false;
    if (sessionStorage.getItem('app_reload_to') === m[1]) return false;   // 이미 시도했는데도 옛 파일이면 반복 안 함
    sessionStorage.setItem('app_reload_to', m[1]);
    forceReload();
    return true;
  } catch(e){ return false; }
}
// 캐시를 비켜 가는 새로고침 — location.reload()는 HTTP 캐시(index.html, 10분)를 그대로 쓸 수 있어 ?r= 를 붙여 새로 받는다
// 하단 고정 요소를 '실제 화면 바닥'에 붙이기 (2026-11-26 갈아엎음, css .bottomnav 주석 참고)
//  · 탐침: fixed bottom:0 요소가 실제로 놓이는 y (= 브라우저가 생각하는 화면 바닥)
//  · 목표: 홈 화면 앱이면 기기 화면 높이(screen), 아니면 visualViewport 바닥. 입력 중(키보드)엔 visualViewport.
//  · 차이를 --vvfix 로 → 하단 바·← 버튼·토스트·저장 바가 그만큼 내려간다. 정상 기기에선 0.
let VVFIX = 0;
// 접속 환경 판별 (2026-12-03)
//  · IOS26_UA: iOS 26 이상 Safari 계열(Safari 탭·앱 안에서 열리는 Safari 화면). iOS 26 UA는 OS를 18_x로 고정하므로 Version/26 으로 판별
//  · INAPP_UA: 카톡·인스타 등 앱 내 브라우저(안드로이드 WebView 포함)
//  · FLOWNAV_ON: 위 환경에서는 fixed 하단 바가 화면 밖으로 밀려 안 보이는 제보가 반복됨(아이폰 15 Pro Max·16, 안드로이드 인앱).
//    측정값(svh·visualViewport)으로 끌어올리는 보정은 실기기에서 효과가 없었다 → 위치 계산에 기대지 않는 '본문 안 메뉴'를 상단에 둔다.
const _UA = navigator.userAgent;
const IS_MOBILE_UA = /iPhone|iPad|iPod|Android/i.test(_UA);
const IOS26_UA = IS_IOS && /Version\/(2[6-9]|[3-9]\d)(\.|\s)/.test(_UA);
const INAPP_UA = /(KAKAOTALK|Instagram|FBAN|FBAV|NAVER|Line\/|DaumApps|; wv\))/i.test(_UA) || (IS_IOS && !/Version\//.test(_UA) && !/(CriOS|FxiOS|EdgiOS)/.test(_UA));
const FLOWNAV_ON = IS_MOBILE_UA && !IS_STANDALONE && (IOS26_UA || INAPP_UA);
// 브라우저·앱 내 브라우저용 본문 메뉴 — fixed 가 아니라 본문 맨 위에 놓여서 화면 계산이 어긋나도 항상 보인다
(function initFlowNav(){
  if (!FLOWNAV_ON) return;
  try {
    const anchor = document.getElementById('memberSubnav'); if (!anchor || document.getElementById('flowNav')) return;
    const cur = (document.querySelector('.bnav-item.active') || {}).dataset;
    const items = [['home','home','홈'],['att','att','일정'],['member','squad','멤버'],['more','more','더보기']];
    const nav = document.createElement('div'); nav.id = 'flowNav'; nav.className = 'flownav';
    nav.innerHTML = items.map(([k, tab, label]) => `<button type="button" class="fnav-item${cur && cur.tab === k ? ' active' : ''}" data-tab="${k}" onclick="switchTab('${tab}')">${label}</button>`).join('');
    anchor.parentNode.insertBefore(nav, anchor);
    let seen = false; try { seen = !!localStorage.getItem('fnav_hint_x'); } catch(e){}
    if (!seen) {
      const hint = document.createElement('div'); hint.id = 'flowNavHint'; hint.className = 'flownav-hint';
      hint.innerHTML = `<span>화면 아래 메뉴가 안 보이면 위 메뉴를 쓰세요. <b>홈 화면에 추가</b>하면 앱처럼 쓸 수 있어요.</span><button type="button" aria-label="닫기" onclick="try{localStorage.setItem('fnav_hint_x','1')}catch(e){};this.parentNode.remove()">×</button>`;
      anchor.parentNode.insertBefore(hint, anchor);
    }
    document.documentElement.classList.add('flownav-on');
  } catch(e){}
})();
const fixBottomBars = (() => {
  let probe = null, raf = 0, later = 0, first = true, pend = null, pendAt = 0, lastMove = 0, touching = false;
  // ⚠️ 2026-12-16: 스크롤하는 동안에는 재지 않는다. 손가락으로 끌거나 끝에서 튕기는 동안(고무줄 스크롤)에는 탐침 위치가
  //    끌린 만큼 어긋나게 읽혀서, 그 값으로 보정하면 하단 바가 스크롤을 따라 오르내렸다(아이폰 홈 화면 앱 실기기 캡처:
  //    위로 66pt 당긴 순간 하단 바·← 버튼이 똑같이 66pt 떠 있었음). → 화면이 멈춘 뒤에만 재고, 같은 값이 두 번 나와야 바꾼다.
  const QUIET = 350;
  const moved = () => { lastMove = Date.now(); if (!later) later = setTimeout(() => { later = 0; go(); }, QUIET + 60); };
  function busy(){
    if (touching || Date.now() - lastMove < QUIET) return true;
    try {
      const sy = window.scrollY || window.pageYOffset || 0;
      const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (sy < -1 || sy > maxY + 1) return true;   // 끝에서 튕기는 중
      const vv = window.visualViewport; if (vv && vv.pageTop < -1) return true;
    } catch(e){}
    return false;
  }
  function run(){
    raf = 0;
    try {
      if (busy()) { if (!later) later = setTimeout(() => { later = 0; go(); }, QUIET + 60); return; }
      if (!probe) { probe = document.createElement('div'); probe.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:0;pointer-events:none;visibility:hidden'; document.body.appendChild(probe); }
      const at = probe.getBoundingClientRect().top;
      const vv = window.visualViewport;
      const ae = document.activeElement;
      const typing = !!(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName));
      let target;
      // ⚠️ 아이폰 홈 화면 앱에서만 보정. 안드로이드는 screen 높이에 상태바·시스템 내비게이션 바까지 포함돼서
      //    그 기준으로 내리면 하단 바가 화면 밖으로 밀려 '안 보였다'(2026-11-27 제보). 안드로이드·일반 브라우저는 보정 안 함.
      const iosApp = IS_IOS && IS_STANDALONE;
      if (iosApp && !typing) {
        const land = window.matchMedia && matchMedia('(orientation: landscape)').matches;
        target = land ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
      } else if (iosApp) target = vv ? vv.offsetTop + vv.height : window.innerHeight;
      else target = at;
      let gap = Math.round(target - at);
      // 그 외 기기(안드로이드·카톡/인스타 인앱 브라우저 등): 하단 바가 '보이는 화면' 아래로 밀려 있을 때만 위로 끌어올린다.
      // 아래로 내리는 보정은 절대 안 함(2026-11-27: 안드로이드 인앱 브라우저에서 하단 바가 안 보인다는 제보)
      if (!iosApp && vv) { const up = Math.round(vv.offsetTop + vv.height - at); gap = (vv.scale && vv.scale > 1.05) ? 0 : Math.min(0, up); }
      if (!isFinite(gap) || Math.abs(gap) < 2 || Math.abs(gap) > 500) gap = 0;   // 오차·이상값은 무시
      if (gap === VVFIX) { pend = null; first = false; return; }
      // 처음 한 번은 바로 반영, 그 뒤로는 멈춘 상태에서 같은 값이 200ms 간격으로 두 번 나와야 바꾼다
      const now = Date.now();
      if (!first && !(pend === gap && now - pendAt >= 200)) { if (pend !== gap) { pend = gap; pendAt = now; } if (!later) later = setTimeout(() => { later = 0; go(); }, 260); return; }
      first = false; pend = null; VVFIX = gap; document.documentElement.style.setProperty('--vvfix', gap + 'px');
    } catch(e){}
  }
  const go = () => { if (!raf) raf = requestAnimationFrame(run); };
  ['resize','orientationchange','pageshow','focusin','focusout'].forEach(ev => window.addEventListener(ev, go, { passive: true }));
  window.addEventListener('scroll', moved, { passive: true });   // 스크롤 중엔 재지 않고, 멈춘 뒤 한 번만 다시 잰다
  window.addEventListener('touchstart', () => { touching = true; lastMove = Date.now(); }, { passive: true });
  window.addEventListener('touchmove', () => { lastMove = Date.now(); }, { passive: true });
  ['touchend','touchcancel'].forEach(ev => window.addEventListener(ev, e => { touching = !!(e.touches && e.touches.length); moved(); }, { passive: true }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { touching = false; go(); setTimeout(go, 300); } });
  if (window.visualViewport) { visualViewport.addEventListener('resize', go); visualViewport.addEventListener('scroll', moved); }
  setInterval(go, 1500);   // 아이폰이 이벤트 없이 높이를 바꾸는 경우 대비(가벼운 측정 1번 — 스크롤 중이면 건너뜀)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { go(); setTimeout(go, 500); }); else { go(); setTimeout(go, 500); }
  return go;
})();
// 화면 진단 — 하단 바가 바닥에서 떠 보이는 문제(아이폰 홈 화면 앱)를 추측 대신 실측으로 잡기 위한 값 모음 (2026-11-01)
function screenDiagData(){
  const px = css => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;top:0;left:-9999px;width:1px;height:' + css; document.body.appendChild(d); const h = d.getBoundingClientRect().height; d.remove(); return Math.round(h); };
  const env = k => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:-9999px;top:0;height:env(' + k + ')'; document.body.appendChild(d); const h = d.getBoundingClientRect().height; d.remove(); return Math.round(h); };
  const nav = document.getElementById('bottomNav'); const nb = nav ? nav.getBoundingClientRect() : null;
  const vv = window.visualViewport;
  const fixB = (() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:0'; document.body.appendChild(d); const y = Math.round(d.getBoundingClientRect().top); d.remove(); return y; })();
  const fixT = (() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:0'; document.body.appendChild(d); const y = Math.round(d.getBoundingClientRect().top); d.remove(); return y; })();
  return { v: APP_VER || '-', sa: IS_STANDALONE, flow: FLOWNAV_ON, dev: (_UA.match(/\(([^)]+)\)/)||[])[1] || '', sw: screen.width, sh: screen.height, iw: innerWidth, ih: innerHeight,
    oh: window.outerHeight, vvh: vv ? Math.round(vv.height) : null, vvt: vv ? Math.round(vv.offsetTop) : null, vvpt: vv ? Math.round(vv.pageTop) : null, vvs: vv ? Math.round(vv.scale*100)/100 : null,
    ch: document.documentElement.clientHeight, vh: px('100vh'), dvh: px('100dvh'), svh: px('100svh'), lvh: px('100lvh'),
    st: env('safe-area-inset-top'), sb: env('safe-area-inset-bottom'), bodyH: Math.round(document.body.getBoundingClientRect().height), docH: document.documentElement.scrollHeight, sy: Math.round(scrollY),
    navT: nb ? Math.round(nb.top) : null, navB: nb ? Math.round(nb.bottom) : null, vvfix: VVFIX, fixB, fixT };
}
// 화면 진단 자동 기록 — 브라우저·앱 내 브라우저로 연 모바일 기기의 화면 값을 기기·버전당 한 번(처음, 스크롤 후) 남긴다.
// 회원에게 캡처를 부탁하지 않고 하단 바 문제를 실측으로 잡기 위함. club_settings(id='diag_log').data.list 최근 60건.
async function sendScreenDiag(tag){
  try {
    if (!USE_DB || !IS_MOBILE_UA || IS_STANDALONE) return;
    const key = 'diag_sent_' + (APP_VER||'') + '_' + tag;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
    const entry = Object.assign({ at: new Date().toISOString(), tag, who: (getMe() && typeof meName === 'function') ? meName() : null, ua: _UA.slice(0, 220) }, screenDiagData());
    const { data: row } = await sb.from('club_settings').select('data').eq('id', 'diag_log').maybeSingle();
    const list = ((row && row.data && row.data.list) || []).concat([entry]).slice(-60);
    await sb.from('club_settings').upsert({ id: 'diag_log', data: { list }, updated_at: new Date().toISOString() });
  } catch(e){}
}
if (IS_MOBILE_UA && !IS_STANDALONE) {
  setTimeout(() => sendScreenDiag('load'), 3500);
  let _dgS = false;
  window.addEventListener('scroll', () => { if (_dgS || scrollY < 250) return; _dgS = true; setTimeout(() => sendScreenDiag('scroll'), 900); }, { passive: true });
}
function showScreenDiag(){
  const d = screenDiagData();
  const rows = [
    ['앱 버전', d.v], ['홈 화면 앱', String(d.sa)], ['본문 메뉴(브라우저용)', String(d.flow)], ['기기', d.dev],
    ['screen w/h', d.sw + ' / ' + d.sh], ['innerHeight', d.ih], ['outerHeight', d.oh], ['visualViewport', d.vvh == null ? '-' : d.vvh], ['vv offsetTop / pageTop', d.vvt + ' / ' + d.vvpt],
    ['clientHeight', d.ch], ['100vh', d.vh], ['100dvh', d.dvh], ['100svh', d.svh], ['100lvh', d.lvh],
    ['safe top', d.st], ['safe bottom', d.sb], ['body 높이', d.bodyH], ['문서 높이', d.docH], ['scrollY', d.sy],
    ['하단바 top/bottom', d.navT == null ? '-' : d.navT + ' / ' + d.navB], ['하단 보정(vvfix)', d.vvfix + 'px'],
    ['고정 위치 top / bottom', d.fixT + ' / ' + d.fixB],
  ];
  let h = document.getElementById('mmHost'); if (!h) { h = document.createElement('div'); h.id = 'mmHost'; document.body.appendChild(h); }
  h.innerHTML = `<div class="mm-back" onclick="if(event.target===this)closeMemberCard()"><div class="mm-box">
    <div class="mm-head"><div class="mm-name">화면 진단</div><button class="mm-x" onclick="closeMemberCard()">×</button></div>
    <div class="hint" style="margin:4px 0 10px">이 화면을 캡처해서 보내주세요.</div>
    ${rows.map(([k,v]) => `<div style="display:flex;justify-content:space-between;gap:10px;font-size:13px;padding:4px 0;border-bottom:1px solid var(--line)"><span style="color:var(--muted)">${k}</span><b style="color:var(--cream);text-align:right;word-break:break-all">${esc(String(v))}</b></div>`).join('')}
  </div></div>`;
}
// 하단 바가 안 보여 더보기에 못 들어갈 때: 주소 뒤에 ?diag 를 붙여 열면 화면 진단이 바로 뜬다 (2026-12-01)
if (/[?&]diag\b/.test(location.search)) setTimeout(() => { try { showScreenDiag(); } catch(e){} }, 1800);
function forceReload(){ try { location.replace(location.pathname + '?r=' + Date.now() + (location.hash || '')); } catch(e){ location.reload(); } }
(function(){
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (!hiddenAt || Date.now() - hiddenAt < 30000) return;
    hiddenAt = 0;
    if (modalOpen()) return;
    if (document.getElementById('gate') && !document.getElementById('gate').classList.contains('hidden')) return;
    if (await checkAppUpdate()) return;   // 새 버전이면 새로고침으로 대체
    refreshCurrent();
  });
  // 켜고 잠시 뒤 한 번 — 홈 화면 앱이 캐시된 index.html로 떴을 때
  setTimeout(() => { if (!modalOpen()) checkAppUpdate(); }, 4000);
})();
// ② 당겨서 새로고침 — 스크롤 최상단에서 아래로 당길 때만. 일반 스크롤을 막지 않으려 preventDefault 안 씀
(function(){
  const TRIG = 70;                   // 이 거리 이상 당기면 발동
  let y0 = -1, pulling = false, bar = null;
  function ind(){
    if (!bar) { bar = document.createElement('div'); bar.id = 'ptrBar'; document.body.appendChild(bar); }
    return bar;
  }
  function set(d){ const b = ind(); b.style.height = Math.min(d, TRIG + 20) + 'px'; b.classList.toggle('ready', d >= TRIG); }
  function clear(){ if (bar) { bar.style.height = '0px'; bar.classList.remove('ready'); } }
  document.addEventListener('touchstart', e => {
    if (modalOpen() || _refreshing || e.touches.length !== 1) { y0 = -1; return; }
    y0 = (window.scrollY <= 0) ? e.touches[0].clientY : -1;
    pulling = false;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (y0 < 0 || e.touches.length !== 1) return;
    const d = e.touches[0].clientY - y0;
    if (d <= 0 || window.scrollY > 0) { if (pulling) { pulling = false; clear(); } return; }
    pulling = true; set(d);
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (y0 < 0 || !pulling) { y0 = -1; clear(); return; }
    const ready = bar && bar.classList.contains('ready');
    y0 = -1; pulling = false; clear();
    if (ready) refreshCurrent();
  }, { passive: true });
})();

function preloadTabs(){
  [renderAtt, renderMine, renderSquad, renderRank, renderPotm, renderFaq, renderMore].forEach(fn=>{ try{ fn(); }catch(e){} });
  if (isDuesViewer()) { try{ renderDues(); }catch(e){} }
  if (isAdmin()) { try{ renderOps(); }catch(e){} }
}
async function initApp() {
  updateAdminBtn();
  try { const r = await fetchRoster(); if (r) applyPlayers(r); } catch (e) {}
  try { await mergeTbMembers(); } catch (e) {}   // 팀빌더 병합 실패해도 로그인 목록은 뜨게
  // ⚠️ 로그인 게이트를 먼저 채운다 — 아래 auxiliary await(설정·휴면·롤오버) 중 하나라도 throw하면
  //    populateGate가 안 돌아 '명단 전체가 안 뜨는' 사고가 났었음(2026-07). 이후 로딩과 무관하게 로그인 가능.
  if (!((IS_LOCAL || localStorage.getItem(GATE_KEY) === '1') && getMe() != null)) {
    try { populateGate(); showGate(true); } catch (e) {}
  }
  try { const s = await fetchSettings(); teamSplitOn = s.teamSplit !== false; CLUB_PINS = s.pins || {}; BANK = s.bank || null; SURVEY = s.survey || null; UNIFORM = s.uniform || null; RESULTS = s.results || null; GUEST_REQS = s.guestReqs || []; GUEST_EXTRA = s.guestExtra || {}; DUES_CONFIRMED = s.duesConfirmed || {}; CAPACITY = s.capacity || {}; LEAGUE = s.league || {}; PARTNERS = Array.isArray(s.partners) ? s.partners : PARTNER_SEED.slice(); } catch (e) {}
  try { await loadCapConfirm(statusMonth()); } catch (e) {}   // 정원제 자리 확인(cap_confirm) — 정원제 달에만 실제 조회
  try { await loadTbDormant(); } catch (e) {}
  try { await rolloverDormancyIfNeeded(); } catch (e) {}   // 15일 이후 다음 달 휴면 자동 롤오버(월 1회)
  // 로컬 미리보기: 첫 활동 회원으로 자동 로그인
  if (IS_LOCAL && getMe() == null) {
    const ms = activeMembers(potmMonth());
    const def = ms.find(m => ADMIN_NAMES.includes(m.name)) || ms[0];
    if (def) setMe(def.id);
  }
  const loggedIn = (IS_LOCAL || localStorage.getItem(GATE_KEY) === '1') && getMe() != null;
  if (loggedIn) { showGate(false); }
  else { populateGate(); showGate(true); }
  updateAdminBtn();
  const start = (location.hash.slice(1) || 'home');
  const ok = ALL_TABS.includes(start) && (start !== 'ops' || isAdmin());
  switchTab(ok ? start : 'home', 'replace');   // 초기 진입은 히스토리 대체(중복 항목 방지)
  render();  // 카풀 데이터 미리 로드(실시간 구독 대비)
  refreshAttBadge();   // 일정 탭 미응답 배지
  refreshNewBadges();  // 신규 콘텐츠 점(카풀·투표)
  bellReadSync();      // 읽음 상태 DB 동기화(기기 간 유지) 후 종 배지 각신
  bellDotRefresh();    // 상단 종 새 공지 점
  if (loggedIn) setTimeout(()=>{ try{ preloadTabs(); }catch(e){} }, 300);   // 주요 탭 미리 렌더
  if (loggedIn) setTimeout(()=>{ maybeAskCapConfirm(); }, 600);   // 15~25일 다음 달 활동 여부 팝업(첫 렌더 후)
}
// 뒤로/앞으로 가기(해시 변경) → 해당 탭으로(히스토리 조작 없이)
window.addEventListener('hashchange', () => {
  _navDepth = Math.max(0, _navDepth - 1);   // 대개 뒤로가기(앞으로 가기는 드묾 — 어긋나도 navBack이 홈으로 폴백)
  const t = location.hash.slice(1) || 'home';
  if (ALL_TABS.includes(t) && (t !== 'ops' || isAdmin())) switchTab(t, 'none');
});
// 하단 왼편 ← 버튼: 앱 안 히스토리가 있으면 이전 화면으로, 없으면 홈으로
let _navDepth = 0;
function navBack(){
  if (_navDepth > 0) { try { history.back(); return; } catch(e){} }
  switchTab('home');
}
initApp();
