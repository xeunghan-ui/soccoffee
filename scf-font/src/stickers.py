import trace
D = '/mnt/user-data/uploads/socoffee/img/day/'
SRC = [  # (글쇠, 이름, 파일, mode, thr, 높이)
 ('A', 'logo',           '/home/claude/mb/scf_logo.png', 'dark', 110, 700),
 ('B', 'partymark',      D + 'day-scf-mark.png', 'alpha', 0, 760),
 ('C', 'playerslogo',    D + '../scf_logo_preview.png', 'dark', 110, 760),
 ('D', 'ballfire',       D + 'doodle/ball-fire.png', 'dark', 120, 700),
 ('E', 'boots',          D + 'doodle/boots.png', 'dark', 110, 700),
 ('F', 'candle',         D + 'doodle/candle.png', 'dark', 120, 760),
 ('G', 'cup',            D + 'doodle/cup.png', 'dark', 120, 560),
 ('H', 'jersey',         D + 'doodle/jersey.png', 'dark', 110, 700),
 ('I', 'lovefootball',   D + 'doodle/love-football.png', 'dark', 120, 620),
 ('J', 'players',        D + 'doodle/players.png', 'dark', 120, 700),
 ('K', 'sccpop',         D + 'doodle/scc-pop.png', 'dark', 110, 640),
 ('L', 'scribble',       D + 'doodle/scf-scribble.png', 'dark', 150, 760),
 ('M', 'shooter',        D + 'doodle/shooter.png', 'dark', 120, 660),
 ('N', 'spark',          D + 'doodle/spark.png', 'dark', 120, 760),
 ('O', 'drinkickbadge',  D + 'doodle/drinkick-badge.png', 'dark', 110, 420),
 ('P', 'drinkickdiag',   D + 'doodle/drinkick-diag.png', 'dark', 110, 700),
 ('Q', 'drinkickround',  D + 'doodle/drinkick-round.png', 'dark', 110, 700),
]
def build():
    out = {}
    for key, name, f, mode, thr, hgt in SRC:
        g = trace.trace(f, mode, thr, target_h=hgt)
        if g is None or g.is_empty: print('EMPTY', name); continue
        from shapely import affinity
        minx, miny, maxx, maxy = g.bounds
        g = affinity.translate(g, 40 - minx, (700 - hgt) / 2 - miny + 0)
        out[name] = (g, round(maxx - minx + 80), key)
    return out
if __name__ == '__main__':
    import render
    from PIL import Image, ImageDraw
    ST = build()
    GL = {k: (v[0], v[1]) for k, v in ST.items()}
    render.CH.update({v[2].lower(): k for k, v in ST.items()})   # 소문자 글쇠로 임시 연결
    names = [v[2].lower() for v in ST.values()]
    rows = [''.join(names[i:i+6]) for i in range(0, len(names), 6)]
    # render.sheet 는 대문자로 바꾸므로 직접 그린다
    ims = []
    for r in rows:
        S = 0.3 * 3; x = 40*3; Wd = int(sum(GL[render.CH[c]][1] for c in r) * S + 240); im = Image.new('RGB', (Wd, int(900*S)), (221,214,182)); d = ImageDraw.Draw(im)
        for c in r:
            g, adv = GL[render.CH[c]]
            for p in render.polys(g):
                d.polygon([(x + px*S, 800*S - py*S) for px, py in p.exterior.coords], fill=(21,40,27))
                for h in p.interiors: d.polygon([(x + px*S, 800*S - py*S) for px, py in h.coords], fill=(221,214,182))
            x += adv * S
        ims.append(im.resize((im.size[0]//3, im.size[1]//3), Image.LANCZOS))
    o = Image.new('RGB', (max(i.size[0] for i in ims), sum(i.size[1] for i in ims)), (221,214,182)); y = 0
    for i in ims: o.paste(i, (0, y)); y += i.size[1]
    o.save('/tmp/claude-0/-home-claude/37bbfba9-ca96-5709-a8b0-0e73ecd79163/scratchpad/stick1.png'); print(o.size, {k: (v[1], sum(len(p.exterior.coords) for p in render.polys(v[0]))) for k, v in ST.items()})
