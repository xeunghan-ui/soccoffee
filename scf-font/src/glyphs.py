# SCF Display — 싸커피 로고(S·C·F)의 구성 규칙으로 만든 영문 대문자·숫자
# 규칙(로고 실측): 획 굵기 일정(140/700), 끝은 직각으로 자름, 접히는 곳은 좁은 틈(40)과 둥근 안쪽,
#                 사선은 수평에서 약 52.5°, 둥근 글자는 정원.
import math
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union
from shapely import affinity

H = 700          # 대문자 높이
W = 140          # 획 굵기
hw = W / 2
RT = 89          # 접히는 곳의 중심선 반지름(틈 38)
DX, DY = math.cos(math.radians(52.5)), math.sin(math.radians(52.5))   # 사선 방향
QS = 24          # 원 1/4 당 분할 수


def arc(cx, cy, r, a0, a1, n=None):
    """중심 (cx,cy), 반지름 r, a0→a1(도). a1<a0 이면 시계 방향."""
    if n is None:
        n = max(6, int(abs(a1 - a0) / 3))
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def path(*parts):
    pts = []
    for p in parts:
        if isinstance(p, tuple):
            p = [p]
        for q in p:
            if not pts or (abs(pts[-1][0] - q[0]) > 1e-6 or abs(pts[-1][1] - q[1]) > 1e-6):
                pts.append(q)
    return pts


def stroke(pts, w=W, cap='flat', join='round', mitre=8.0):
    return LineString(pts).buffer(w / 2, cap_style=cap, join_style=join, mitre_limit=mitre, quad_segs=QS)


def ring(cx, cy, rc, w=W, sx=1.0):
    o = Point(cx, cy).buffer(rc + w / 2, quad_segs=QS * 2)
    i = Point(cx, cy).buffer(rc - w / 2, quad_segs=QS * 2)
    g = o.difference(i)
    return g


def rect(x0, y0, x1, y1):
    return box(x0, y0, x1, y1)


def clip(g, x0=-5000, y0=0, x1=5000, y1=H):
    return g.intersection(box(x0, y0, x1, y1))


def U(*gs):
    return unary_union([g for g in gs if g is not None and not g.is_empty])


def soften(g, r=13):
    """오목한 모서리만 살짝 둥글게(로고의 틈 끝이 둥근 것처럼)."""
    return g.buffer(r, quad_segs=12).buffer(-r, quad_segs=12)


def wedge(ax, ay, ang=38.7, lower=None):
    """C·G 입 벌어진 곳: 꼭짓점 (ax,ay)에서 오른쪽으로, 아래는 수평, 위는 ang 도 사선."""
    L = 2000
    return Polygon([(ax, ay), (ax + L, ay), (ax + L, ay + L * math.tan(math.radians(ang)))])


G = {}   # name -> (geometry, kind)  kind: 좌우 여백 종류 'ss' 등


def glyph(name, lsb='s', rsb='s'):
    def deco(fn):
        G[name] = (fn, lsb, rsb)
        return fn
    return deco


# ---------- 로고에서 그대로 온 세 글자 ----------
@glyph('S', 'd', 'r')
def _S():
    cx, cy, rc = 273, 260, 192
    ex, ey = cx + rc * math.cos(math.radians(-142)), cy + rc * math.sin(math.radians(-142))
    tx, ty = math.sin(math.radians(-142)), -math.cos(math.radians(-142))   # 시계 방향 접선
    L = 274
    p = path((459, 630), (159, 630), arc(159, 541, RT, 90, 270), (159, 452), (cx, cy + rc),
             arc(cx, cy, rc, 90, -142), (ex + tx * L, ey + ty * L))
    return stroke(p)


@glyph('C', 'r', 'r')
def _C():
    return ring(350, 350, 280).difference(wedge(347, 284))


@glyph('F', 's', 's')
def _F():
    top = stroke(path((470, 630), (159, 630), arc(159, 541, RT, 90, 180), (70, 541), (70, 0)))
    mid = rect(70, 382, 420, 522)
    return U(top, mid)


# ---------- 나머지 ----------
@glyph('A', 's', 's')
def _A():
    rc = 230
    arch = stroke(path((70, 0), (70, 400), arc(70 + rc, 400, rc, 180, 0), (70 + 2 * rc, 0)))
    return U(arch, rect(70, 175, 70 + 2 * rc, 305))


@glyph('B', 's', 'r')
def _B():
    up = stroke(path((70, 630), (285, 630), arc(285, 497.5, 132.5, 90, -90), (70, 365)))
    lo = stroke(path((70, 365), (300, 365), arc(300, 217.5, 147.5, 90, -90), (70, 70)))
    return U(rect(0, 0, 140, 700), up, lo)


@glyph('D', 's', 'r')
def _D():
    outer = Polygon(path((0, 0), (310, 0), arc(310, 350, 350, -90, 90, 96), (0, 700)))
    inner = Polygon(path((140, 140), (310, 140), arc(310, 350, 210, -90, 90, 96), (140, 560)))
    return outer.difference(inner)


@glyph('E', 's', 's')
def _E():
    body = stroke(path((470, 630), (159, 630), arc(159, 541, RT, 90, 180), (70, 541), (70, 159),
                       arc(159, 159, RT, 180, 270), (470, 70)))
    return U(body, rect(70, 382, 420, 522))


@glyph('G', 'r', 's')
def _G():
    r = ring(350, 350, 280).difference(wedge(330, 372))
    bar = rect(330, 232, 720, 372).intersection(Point(350, 350).buffer(350, quad_segs=QS * 2))
    return U(r, bar)


@glyph('H', 's', 's')
def _H():
    return U(rect(0, 0, 140, 700), rect(450, 0, 590, 700), rect(70, 280, 520, 420))


@glyph('I', 's', 's')
def _I():
    return rect(0, 0, 140, 700)


@glyph('J', 'd', 's')
def _J():
    cx, cy, rc = 273, 260, 192
    ex, ey = cx + rc * math.cos(math.radians(-142)), cy + rc * math.sin(math.radians(-142))
    tx, ty = math.sin(math.radians(-142)), -math.cos(math.radians(-142))
    L = 190
    return stroke(path((cx + rc, 700), (cx + rc, cy), arc(cx, cy, rc, 0, -142), (ex + tx * L, ey + ty * L)))


@glyph('K', 's', 'd')
def _K():
    up = stroke([(80, 287), (80 + DX * 620, 287 + DY * 620)])
    lo = stroke([(196, 438), (196 + DX * 640, 438 - DY * 640)])
    return U(rect(0, 0, 140, 700), clip(U(up, lo), x0=70))


@glyph('L', 's', 's')
def _L():
    return stroke(path((70, 700), (70, 159), arc(159, 159, RT, 180, 270), (440, 70)))


@glyph('M', 's', 's')
def _M():
    wid = 760
    vx, vy = wid / 2, 700 - (wid / 2 - 105) / DX * DY
    v = stroke([(105 - DX * 150, 700 + DY * 150), (vx, vy), (wid - 105 + DX * 150, 700 + DY * 150)], join='mitre')
    return U(rect(0, 0, 140, 700), rect(wid - 140, 0, wid, 700), clip(v, x0=70, x1=wid - 70))


@glyph('N', 's', 's')
def _N():
    wid = 640
    d = Polygon([(0, 700), (176, 700), (wid, 0), (wid - 176, 0)])
    return U(rect(0, 0, 140, 700), rect(wid - 140, 0, wid, 700), d)


@glyph('O', 'r', 'r')
def _O():
    return ring(350, 350, 280)


@glyph('P', 's', 'r')
def _P():
    b = stroke(path((70, 630), (290, 630), arc(290, 457.5, 172.5, 90, -90), (70, 285)))
    return U(rect(0, 0, 140, 700), b)


@glyph('Q', 'r', 'r')
def _Q():
    t = stroke([(350 + DX * 270, 350 - DY * 270), (350 + DX * 500, 350 - DY * 500)])   # -52.5° 방향 바큇살
    return U(ring(350, 350, 280), t)


@glyph('R', 's', 'd')
def _R():
    b = stroke(path((70, 630), (285, 630), arc(285, 470, 160, 90, -90), (70, 310)))
    leg = stroke([(225, 322), (225 + DX * 520, 322 - DY * 520)])
    return U(rect(0, 0, 140, 700), b, clip(leg))


@glyph('T', 'd', 'd')
def _T():
    return U(rect(0, 560, 540, 700), rect(200, 0, 340, 700))


@glyph('U', 's', 's')
def _U():
    rc = 225
    return stroke(path((70, 700), (70, 295), arc(70 + rc, 295, rc, 180, 360), (70 + 2 * rc, 700)))


@glyph('V', 'd', 'd')
def _V():
    k = 2.5
    vx, vy = 330, 75
    dx = (700 - vy) / k
    e = 140
    v = stroke([(vx - dx - e / k, 700 + e), (vx, vy), (vx + dx + e / k, 700 + e)], join='mitre')
    return clip(v)


@glyph('W', 'd', 'd')
def _W():
    k = 3.3
    vy = 75
    dx = (700 - vy) / k
    e = 140
    out = []
    for vx in (dx + 75, 3 * dx + 75):
        out.append(stroke([(vx - dx - e / k, 700 + e), (vx, vy), (vx + dx + e / k, 700 + e)], join='mitre'))
    return clip(U(*out))


@glyph('X', 'd', 'd')
def _X():
    k = 1.55
    dx = 700 / k
    a = stroke([(88 - 100 / k, -100), (88 + dx + 100 / k, 800)])
    b = stroke([(88 + dx + 100 / k, -100), (88 - 100 / k, 800)])
    return clip(U(a, b))


@glyph('Y', 'd', 'd')
def _Y():
    k = 1.6
    cx, cy = 300, 330
    t = 520
    v = stroke([(cx - t / math.hypot(1, k), cy + t * k / math.hypot(1, k)), (cx, cy),
                (cx + t / math.hypot(1, k), cy + t * k / math.hypot(1, k))], join='mitre')
    return U(clip(v), rect(cx - 70, 0, cx + 70, cy + 40))


@glyph('Z', 's', 's')
def _Z():
    wid = 540
    z = stroke([(-200, 630), (wid - 62, 630), (62, 70), (wid + 200, 70)], join='mitre', mitre=20)
    return clip(z, x0=0, x1=wid)


# ---------- 숫자: 등번호형 (2026-12-22) ----------
# 원 대신 모서리 둥근 네모 뼈대, 모든 숫자 같은 폭(440), 획 굵기·직각 끝은 글자와 같다.
NW = 440                      # 숫자 폭
NL, NR, NT, NB = 70, NW - 70, 630, 70   # 뼈대(중심선) 왼쪽·오른쪽·위·아래
NRAD = 120                    # 모서리 중심선 반지름


def fillet(pts, rad):
    """꺾은선의 모서리를 둥글게. rad[i] 는 pts[i] 모서리 반지름(0 이면 각지게)."""
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        r = rad[i]
        ax, ay = pts[i - 1]; bx, by = pts[i]; cx_, cy_ = pts[i + 1]
        if not r:
            out.append((bx, by)); continue
        ux, uy = ax - bx, ay - by; lu = math.hypot(ux, uy); ux, uy = ux / lu, uy / lu
        vx, vy = cx_ - bx, cy_ - by; lv = math.hypot(vx, vy); vx, vy = vx / lv, vy / lv
        phi = math.acos(max(-1, min(1, ux * vx + uy * vy)))
        d = r / math.tan(phi / 2)
        p1 = (bx + ux * d, by + uy * d); p2 = (bx + vx * d, by + vy * d)
        wx, wy = ux + vx, uy + vy; lw = math.hypot(wx, wy)
        c = (bx + wx / lw * r / math.sin(phi / 2), by + wy / lw * r / math.sin(phi / 2))
        a1 = math.atan2(p1[1] - c[1], p1[0] - c[0]); a2 = math.atan2(p2[1] - c[1], p2[0] - c[0])
        da = a2 - a1
        while da > math.pi: da -= 2 * math.pi
        while da < -math.pi: da += 2 * math.pi
        n = 14
        out += [(c[0] + r * math.cos(a1 + da * k / n), c[1] + r * math.sin(a1 + da * k / n)) for k in range(n + 1)]
    out.append(pts[-1])
    return out


def nstroke(pts, rad=None):
    rad = rad or [NRAD] * len(pts)
    return stroke(fillet(pts, rad), join='mitre')


def rrect(x0, y0, x1, y1, r):
    return box(x0 + r, y0 + r, x1 - r, y1 - r).buffer(r, quad_segs=QS)


HOOK = NRAD + 45              # 끝이 안으로 말려 내려오는 길이


@glyph('zero', 's', 's')
def _0():
    return rrect(0, 0, NW, 700, NRAD + hw).difference(rrect(W, W, NW - W, 700 - W, NRAD - hw))


@glyph('one', 's', 's')
def _1():
    flag = stroke([(70, 545), (70 + DX * 400, 545 + DY * 400)])
    return U(rect(165, 0, 305, 700), clip(flag, x1=305))


@glyph('two', 's', 's')
def _2():
    return clip(nstroke([(NL, NT - HOOK), (NL, NT), (NR, NT), (NR, 350), (NL, 350), (NL, NB), (NW + 100, NB)],
                        [0, NRAD, NRAD, NRAD, NRAD, 0, 0]), x1=NW)


@glyph('three', 's', 's')
def _3():
    body = nstroke([(NL, NT - HOOK), (NL, NT), (NR, NT), (NR, NB), (NL, NB), (NL, NB + HOOK)])
    return U(body, rect(175, 280, NR, 420))


@glyph('four', 's', 's')
def _4():
    left = nstroke([(NL, 760), (NL, 250), (NW + 100, 250)])
    return U(clip(left, x1=NW), rect(NW - W, 0, NW, 700))


@glyph('five', 's', 's')
def _5():
    return nstroke([(NW - 25, NT), (NL, NT), (NL, 370), (NR, 370), (NR, NB), (NL, NB), (NL, NB + HOOK)],
                   [0, 0, 0, NRAD, NRAD, NRAD, 0])


@glyph('six', 's', 's')
def _6():
    return nstroke([(NR, NT - HOOK), (NR, NT), (NL, NT), (NL, NB), (NR, NB), (NR, 350), (NL, 350)])


@glyph('seven', 's', 's')
def _7():
    z = stroke([(-200, NT), (352, NT), (140, -70)], join='mitre', mitre=20)
    return clip(z, x0=0, x1=NW)


@glyph('eight', 's', 's')
def _8():
    return rrect(0, 0, NW, 700, NRAD + hw).difference(rrect(W, W, NW - W, 280, NRAD - hw)).difference(
        rrect(W, 420, NW - W, 700 - W, NRAD - hw))


@glyph('nine', 's', 's')
def _9():
    return affinity.rotate(_6(), 180, origin=(NW / 2, 350))


TABULAR = {'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'}


# ---------- 문장부호 ----------
@glyph('period', 's', 's')
def _period():
    return Point(80, 80).buffer(80, quad_segs=QS)


@glyph('comma', 's', 's')
def _comma():
    return clip(stroke([(150, 200), (150 - DX * 330, 200 - DY * 330)]), y0=-110, y1=150)


@glyph('colon', 's', 's')
def _colon():
    return U(Point(80, 80).buffer(80, quad_segs=QS), Point(80, 440).buffer(80, quad_segs=QS))


@glyph('exclam', 's', 's')
def _exclam():
    return U(rect(10, 245, 150, 700), Point(80, 80).buffer(80, quad_segs=QS))


@glyph('question', 'r', 'r')
def _question():
    cx, cy, rc = 225, 475, 155
    p = path(arc(cx, cy, rc, 165, -90), (cx, 245))
    return U(stroke(p), Point(cx, 80).buffer(80, quad_segs=QS))


@glyph('hyphen', 's', 's')
def _hyphen():
    return rect(0, 280, 300, 420)


@glyph('quotesingle', 's', 's')
def _apos():
    return clip(stroke([(150, 760), (150 - DX * 330, 760 - DY * 330)]), y0=450, y1=700)


@glyph('slash', 'd', 'd')
def _slash():
    return clip(stroke([(40 - DX * 100, -DY * 100), (40 + DX * 1000, DY * 1000)]))


@glyph('plus', 's', 's')
def _plus():
    return U(rect(0, 280, 440, 420), rect(150, 130, 290, 570))


@glyph('ampersand', 'r', 'd')
def _amp():
    # 위 작은 고리 + 아래 큰 고리 + 오른쪽 아래로 빠지는 사선
    up = ring(240, 520, 110)
    lo = ring(250, 215, 145)
    leg = stroke([(300, 395), (300 + DX * 560, 395 - DY * 560)])
    arm = stroke([(408, 250), (408 + DX * 210, 250 + DY * 210)])
    return U(up, lo, clip(leg), clip(arm, y1=430))


SB = {'s': 52, 'r': 34, 'd': 22}


def build_all(softness=13):
    out = {}
    for name, (fn, l, r) in G.items():
        g = fn()
        if softness:
            g = soften(g, softness)
        g = g.buffer(0)
        minx, miny, maxx, maxy = g.bounds
        if name in TABULAR:      # 숫자는 모두 같은 폭 — 좁은 숫자(1 등)는 가운데에 놓는다
            g = affinity.translate(g, 46 + (NW - (maxx - minx)) / 2 - minx, 0)
            out[name] = (g, NW + 92); continue
        g = affinity.translate(g, SB[l] - minx, 0)
        adv = (maxx - minx) + SB[l] + SB[r]
        out[name] = (g, round(adv))
    return out
