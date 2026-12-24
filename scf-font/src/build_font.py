import sys, math
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from shapely.geometry import Polygon, box
from shapely.geometry.polygon import orient
from shapely import affinity
import glyphs, stickers, render

UPM, ASC, DESC, CAP = 1000, 820, -180, 700

def to_glyph(g):
    pen = TTGlyphPen(None)
    for p in render.polys(g):
        p = orient(p, sign=-1.0)            # 바깥 윤곽 시계 방향(TrueType)
        for ring in [p.exterior] + list(p.interiors):
            pts = [(round(x), round(y)) for x, y in ring.coords[:-1]]
            out = [pts[0]]
            for q in pts[1:]:
                if q != out[-1]: out.append(q)
            if len(out) > 1 and out[0] == out[-1]: out.pop()
            if len(out) < 3: continue
            pen.moveTo(out[0])
            for q in out[1:]: pen.lineTo(q)
            pen.closePath()
    return pen.glyph()

def profiles(g, adv):
    """높이 띠마다 왼쪽·오른쪽 끝(위아래 45 만큼 넓혀서 본다)."""
    L, R = {}, {}
    for y in range(20, 700, 40):
        b = g.intersection(box(-9999, y - 65, 9999, y + 65))
        if b.is_empty: continue
        L[y], R[y] = b.bounds[0], adv - b.bounds[2]
    return L, R

def kerning(GL, names, target=104, floor=-150, mind=78):
    prof = {n: profiles(GL[n][0], GL[n][1]) for n in names}
    pairs = []
    for a in names:
        for b in names:
            if a in glyphs.TABULAR and b in glyphs.TABULAR: continue      # 숫자끼리는 같은 폭 유지(등번호)
            ys = [y for y in prof[a][1] if y in prof[b][0]]
            if not ys: continue
            gap = min(prof[a][1][y] + prof[b][0][y] for y in ys)
            k = max(min(round(target - gap), 0), floor)
            # 띠로는 안 잡히는 대각선 방향 근접(R 다리 ↔ S 꼬리 등): 실제 최단 거리가 mind 보다 좁으면 벌린다
            ga, gb = GL[a][0], GL[b][0]
            for _ in range(40):
                if ga.distance(affinity.translate(gb, GL[a][1] + k, 0)) >= mind: break
                k += 8
            if k <= -14 or k >= 10: pairs.append((a, b, int(k)))
    return pairs

def make(family, style, glyphmap, cmap, path, kern_names=None, extra_adv=None):
    order = ['.notdef', 'space'] + list(glyphmap.keys())
    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({32: 'space', 160: 'space', **cmap})
    gl = {'.notdef': TTGlyphPen(None).glyph(), 'space': TTGlyphPen(None).glyph()}
    met = {'.notdef': (500, 0), 'space': (250, 0)}
    for n, (g, adv) in glyphmap.items():
        gl[n] = to_glyph(g)
        met[n] = (int(adv), int(round(g.bounds[0])))
    fb.setupGlyf(gl)
    fb.setupHorizontalMetrics(met)
    fb.setupHorizontalHeader(ascent=ASC, descent=DESC)
    fb.setupNameTable({'familyName': family, 'styleName': style, 'uniqueFontIdentifier': f'{family} {style} 0.1',
                       'fullName': f'{family} {style}' if style != 'Regular' else family, 'psName': family.replace(' ', '') + '-' + style,
                       'version': 'Version 0.100', 'designer': 'SOCCOFFEE FC', 'copyright': 'SOCCOFFEE FC. Built from the club logo.'})
    fb.setupOS2(sTypoAscender=ASC, sTypoDescender=DESC, sTypoLineGap=0, usWinAscent=900, usWinDescent=220, sCapHeight=CAP, sxHeight=CAP,
                achVendID='SCF ', usWeightClass=800)
    fb.setupPost()
    if kern_names:
        pairs = kerning(glyphmap, kern_names)
        fea = 'feature kern {\n' + ''.join(f'  pos {a} {b} {k};\n' for a, b, k in pairs) + '} kern;\n'
        addOpenTypeFeaturesFromString(fb.font, fea)
        print(family, 'kern pairs', len(pairs))
    fb.save(path)
    try:
        from fontTools.ttLib import TTFont
        f = TTFont(path); f.flavor = 'woff2'; f.save(path.replace('.ttf', '.woff2'))
    except Exception as e:
        print('woff2 skipped:', e)
    return path

if __name__ == '__main__':
    out = sys.argv[1]
    GL = glyphs.build_all()
    ST = stickers.build()
    DROP = {'drinkickbadge', 'drinkickdiag', 'drinkickround'}     # 원본 해상도가 낮아 윤곽이 깨짐
    ST = {k: v for k, v in ST.items() if k not in DROP}
    # 본문 폰트: 대문자·숫자·부호 + '@' 로고, '*' 반짝이
    disp = dict(GL)
    from shapely import affinity
    lg = ST['logo'][0]; disp['at'] = (lg, ST['logo'][1])
    sp = affinity.scale(ST['spark'][0], 0.62, 0.62, origin=(0, 0)); sp = affinity.translate(sp, 30 - sp.bounds[0], 700 - sp.bounds[3]); disp['asterisk'] = (sp, round(sp.bounds[2] + 30))
    cmap = {}
    for ch, n in render.CH.items():
        if len(ch) == 1 and n in disp:
            cmap[ord(ch)] = n
            if ch.isalpha(): cmap[ord(ch.lower())] = n
    cmap[ord('@')] = 'at'; cmap[ord('*')] = 'asterisk'; cmap[0x2019] = 'quotesingle'; cmap[0x2013] = 'hyphen'
    letters = [n for n in GL if len(n) == 1] + ['zero','one','two','three','four','five','six','seven','eight','nine','period','comma','hyphen','ampersand','exclam','question']
    make('SCF Display', 'Regular', disp, cmap, out + '/SCF-Display.ttf', kern_names=letters)
    # 스티커 폰트: A~N 글쇠(대소문자 같음)
    smap = {k: (v[0], v[1]) for k, v in ST.items()}
    scm = {}
    for k, v in ST.items():
        scm[ord(v[2])] = k; scm[ord(v[2].lower())] = k
    make('SCF Stickers', 'Regular', smap, scm, out + '/SCF-Stickers.ttf')
    print('keys', {v[2]: k for k, v in ST.items()})
