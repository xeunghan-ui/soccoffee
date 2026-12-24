# 로고·스티커 PNG → 단색 윤곽(shapely). 어두운 선만 딴다(색 면은 버림).
import numpy as np, cv2
from PIL import Image
from shapely.geometry import Polygon
from shapely.ops import unary_union
from shapely import affinity

def mask_of(path, mode='dark', thr=120):
    a = np.array(Image.open(path).convert('RGBA')).astype(float)
    al = a[..., 3] / 255.0
    lum = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
    if mode == 'alpha':
        m = al
    else:   # 어두운 정도(0..1) × 불투명도
        m = np.clip((thr + 40 - lum) / 80.0, 0, 1) * al
    return m

def trace(path, mode='dark', thr=120, target_h=700, up=None, blur=None, min_area=6.0, simp=0.9):
    m = mask_of(path, mode, thr)
    h, w = m.shape
    if up is None:
        up = max(2, int(round(1400 / max(h, 1))))
    big = cv2.resize(m.astype(np.float32), (w * up, h * up), interpolation=cv2.INTER_CUBIC)
    if blur is None:
        blur = up * 0.45
    if blur > 0:
        big = cv2.GaussianBlur(big, (0, 0), blur)
    b = (big > 0.5).astype(np.uint8)
    cs, hier = cv2.findContours(b, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    polys = []
    if hier is None:
        return None
    hier = hier[0]
    for i, c in enumerate(cs):
        if hier[i][3] != -1 or len(c) < 4:
            continue
        ext = [(p[0][0], p[0][1]) for p in c]
        holes = []
        j = hier[i][2]
        while j != -1:
            if len(cs[j]) >= 4:
                holes.append([(p[0][0], p[0][1]) for p in cs[j]])
            j = hier[j][0]
        try:
            pg = Polygon(ext, holes).buffer(0)
        except Exception:
            continue
        if pg.area >= min_area * up * up:
            polys.append(pg)
    if not polys:
        return None
    g = unary_union(polys).simplify(simp, preserve_topology=True)
    minx, miny, maxx, maxy = g.bounds
    s = target_h / (h * up)
    g = affinity.scale(g, s, -s, origin=(0, 0))          # y 뒤집기
    g = affinity.translate(g, 0, target_h)
    minx, miny, maxx, maxy = g.bounds
    return affinity.translate(g, -minx, 0).buffer(0)
