import sys, importlib
from PIL import Image, ImageDraw
import glyphs; importlib.reload(glyphs)
from shapely.geometry import Polygon, MultiPolygon
CH = {**{c: c for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'}, '0':'zero','1':'one','2':'two','3':'three','4':'four','5':'five','6':'six','7':'seven','8':'eight','9':'nine',
      '.':'period',',':'comma',':':'colon','!':'exclam','?':'question','-':'hyphen',"'":'quotesingle','/':'slash','+':'plus','&':'ampersand'}
def polys(g):
    if g.is_empty: return []
    return [g] if isinstance(g, Polygon) else [p for p in g.geoms if isinstance(p, Polygon)]
def sheet(lines, GL, scale=0.22, fg=(21,40,27), bg=(221,214,182), pad=40, lead=1.28, ss=3, track=0):
    S = scale*ss
    widths = []
    for ln in lines:
        w = 0
        for ch in ln:
            if ch == ' ': w += 260; continue
            w += GL[CH[ch.upper()]][1] + track
        widths.append(w)
    Wd = int(max(widths)*S + 2*pad*ss); Ht = int(len(lines)*lead*700*S + 2*pad*ss)
    im = Image.new('RGB', (Wd, Ht), bg); d = ImageDraw.Draw(im)
    for li, ln in enumerate(lines):
        x = pad*ss; base = pad*ss + (li*lead*700 + 700 + 60)*S
        for ch in ln:
            if ch == ' ': x += 260*S; continue
            g, adv = GL[CH[ch.upper()]]
            for p in polys(g):
                d.polygon([(x + px*S, base - py*S) for px,py in p.exterior.coords], fill=fg)
                for h in p.interiors: d.polygon([(x + px*S, base - py*S) for px,py in h.coords], fill=bg)
            x += (adv + track)*S
    return im.resize((Wd//ss, Ht//ss), Image.LANCZOS)
if __name__ == '__main__':
    GL = glyphs.build_all()
    lines = ['ABCDEFGHIJ','KLMNOPQRS','TUVWXYZ','0123456789','.,:!?-\'/+&','SOCCOFFEE FC','COFFEE & FOOTBALL','DRINKICK 2026']
    sheet(lines, GL).save(sys.argv[1] if len(sys.argv) > 1 else 'spec.png')
    print({k: v[1] for k, v in GL.items()})
