"""生成「小成就」全端高颜值图标套件（无旧版“成”字）。

产出：
1. 默认主题 default（星空月壤）：基于 scripts/icon-master.png，自适应图标前景采用平滑边缘延展（无镜像接缝）。
2. 预设主题 sunrise（晨曦暖阳）、aurora（深海极光）、moonlight（极简月光）：4x 超采样渲染高质感玻璃/水晶对勾图标。
3. Android 5 档密度 mipmap（legacy / round / adaptive foreground）+ mipmap-anydpi-v26 XML。
4. Web/PWA 图标（pwa-192x192 / pwa-512x512 / pwa-512x512-maskable / apple-touch-icon）与 public/icons/icon-*.png 预览图。
"""

from __future__ import annotations

import math
import random
from pathlib import Path
from typing import Tuple

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
MASTER_PATH = ROOT / "scripts" / "icon-master.png"
RES_DIR = ROOT / "android" / "app" / "src" / "main" / "res"
PUBLIC_DIR = ROOT / "public"
PREVIEW_DIR = PUBLIC_DIR / "icons"

LEGACY_SIZES = [("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)]
FG_SIZES = [("mdpi", 108), ("hdpi", 162), ("xhdpi", 216), ("xxhdpi", 324), ("xxxhdpi", 432)]

RGBA = Tuple[int, int, int, int]
RGB = Tuple[int, int, int]


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def lerp_rgb(c1: RGB, c2: RGB, t: float) -> RGB:
    return (
        int(round(lerp(c1[0], c2[0], t))),
        int(round(lerp(c1[1], c2[1], t))),
        int(round(lerp(c1[2], c2[2], t))),
    )


def vertical_gradient(size: int, stops: list[Tuple[float, RGB]]) -> Image.Image:
    strip = Image.new("RGB", (1, size))
    px = strip.load()
    for y in range(size):
        t = y / max(1, size - 1)
        for i in range(len(stops) - 1):
            t0, c0 = stops[i]
            t1, c1 = stops[i + 1]
            if t0 <= t <= t1:
                local = (t - t0) / max(1e-6, t1 - t0)
                px[0, y] = lerp_rgb(c0, c1, local)
                break
    return strip.resize((size, size), Image.Resampling.NEAREST).convert("RGBA")


def radial_glow(size: int, cx: float, cy: float, radius: float, color: RGB, alpha: float) -> Image.Image:
    """绘制柔和径向光晕层。"""
    low = max(64, size // 4)
    img = Image.new("RGBA", (low, low), (0, 0, 0, 0))
    px = img.load()
    lx = cx * low / size
    ly = cy * low / size
    lr = max(1.0, radius * low / size)
    for y in range(low):
        dy = y - ly
        for x in range(low):
            dx = x - lx
            d = math.hypot(dx, dy) / lr
            if d < 1.0:
                falloff = (1.0 - d * d) ** 2
                a = int(round(255 * alpha * falloff))
                px[x, y] = (color[0], color[1], color[2], a)
    return img.resize((size, size), Image.Resampling.BICUBIC)


def draw_four_point_star(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, color: RGBA) -> None:
    inner = r * 0.22
    pts = [
        (cx, cy - r),
        (cx + inner, cy - inner),
        (cx + r, cy),
        (cx + inner, cy + inner),
        (cx, cy + r),
        (cx - inner, cy + inner),
        (cx - r, cy),
        (cx - inner, cy - inner),
    ]
    draw.polygon(pts, fill=color)


def draw_crystal_check(
    canvas: Image.Image,
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    p3: Tuple[float, float],
    thickness: float,
    body_top: RGB,
    body_bot: RGB,
    rim_color: RGBA,
    glow_color: RGB,
    shadow_alpha: float = 0.28,
    glow_alpha: float = 0.45,
) -> Image.Image:
    size = canvas.width

    def make_stroke_mask(scale_t: float, offset_y: float = 0.0) -> Image.Image:
        m = Image.new("L", (size, size), 0)
        d = ImageDraw.Draw(m)
        w = max(2, int(round(thickness * scale_t)))
        r = w / 2.0
        q1 = (p1[0], p1[1] + offset_y)
        q2 = (p2[0], p2[1] + offset_y)
        q3 = (p3[0], p3[1] + offset_y)
        d.line([q1, q2, q3], fill=255, width=w, joint="curve")
        for pt in (q1, q2, q3):
            d.ellipse((pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r), fill=255)
        return m

    # 1. 柔和投影
    if shadow_alpha > 0:
        sh_mask = make_stroke_mask(1.02, offset_y=size * 0.022).filter(ImageFilter.GaussianBlur(size * 0.03))
        sh_layer = Image.new("RGBA", (size, size), (0, 0, 0, int(255 * shadow_alpha)))
        canvas.paste(sh_layer, (0, 0), sh_mask)

    # 2. 氛围外发光
    if glow_alpha > 0:
        gl_mask = make_stroke_mask(1.38).filter(ImageFilter.GaussianBlur(size * 0.045))
        gl_layer = Image.new("RGBA", (size, size), (*glow_color, int(255 * glow_alpha)))
        canvas.paste(gl_layer, (0, 0), gl_mask)

    # 3. 渐变主体
    body_mask = make_stroke_mask(1.0)
    grad = vertical_gradient(size, [(0.0, body_top), (1.0, body_bot)])
    body_alpha = body_mask.point(lambda v: int(v * 0.96))
    canvas.paste(grad, (0, 0), body_alpha)

    # 4. 内侧细微高光切面（保留本体色阶与质感，不过曝发白）
    inner_mask = make_stroke_mask(0.28, offset_y=-size * 0.018).filter(ImageFilter.GaussianBlur(size * 0.009))
    spec = Image.new("RGBA", (size, size), (255, 255, 255, 72))
    canvas.paste(spec, (0, 0), inner_mask)

    # 5. 锐利玻璃边缘高光
    edge_outer = make_stroke_mask(1.01)
    edge_inner = make_stroke_mask(0.86)
    eo_px = edge_outer.tobytes()
    ei_px = edge_inner.tobytes()
    ring_bytes = bytes(max(0, a - b) for a, b in zip(eo_px, ei_px))
    edge_ring = Image.frombytes("L", (size, size), ring_bytes).filter(ImageFilter.GaussianBlur(size * 0.0025))
    rim_layer = Image.new("RGBA", (size, size), rim_color)
    canvas.paste(rim_layer, (0, 0), edge_ring)

    return canvas


def build_default_master_and_foreground() -> Tuple[Image.Image, Image.Image]:
    """从 icon-master.png 产出 1024x1024 标准图与无镜像接缝的自适应前景图。"""
    master = Image.open(MASTER_PATH).convert("RGBA")
    if master.size != (1024, 1024):
        master = master.resize((1024, 1024), Image.Resampling.LANCZOS)

    # 自适应图标画布为 108dp（中心 72dp 圆为安全显示区，占 66.7%）
    # 将原图缩放到 82%（840px）居中，并平滑模糊延展背景层填满 1024x1024，彻底消除左右镜像接缝。
    fg_size = 1024
    inner_size = 820
    pad = (fg_size - inner_size) // 2

    bg_ext = master.resize((fg_size, fg_size), Image.Resampling.LANCZOS)
    # 轻微高斯模糊后作为边缘延展底图，色彩与原图地平线/月壤/星空完美无缝衔接
    bg_ext = bg_ext.filter(ImageFilter.GaussianBlur(28))

    # 软羽化遮罩合成中心原图，过渡自然无接缝
    inner_img = master.resize((inner_size, inner_size), Image.Resampling.LANCZOS)
    feather = 64
    mask = Image.new("L", (inner_size, inner_size), 0)
    md = ImageDraw.Draw(mask)
    md.rectangle((feather, feather, inner_size - feather, inner_size - feather), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(feather * 0.55))

    fg = bg_ext.copy()
    fg.paste(inner_img, (pad, pad), mask)
    return master, fg


def build_sunrise_master() -> Image.Image:
    """晨曦暖阳：珊瑚-杏金-蜜桃日出天穹 + 柔和云弧 + 晶莹暖白对勾。"""
    size = 1024
    img = vertical_gradient(
        size,
        [
            (0.0, (124, 48, 72)),
            (0.28, (206, 86, 72)),
            (0.58, (250, 148, 96)),
            (0.80, (255, 214, 158)),
            (1.0, (255, 244, 224)),
        ],
    )
    img = Image.alpha_composite(img, radial_glow(size, size * 0.50, size * 0.72, size * 0.56, (255, 240, 195), 0.72))
    img = Image.alpha_composite(img, radial_glow(size, size * 0.50, size * 0.45, size * 0.42, (255, 190, 130), 0.30))

    # 底部柔光山丘/云弧（营造晨曦地平线层次）
    hill = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hd = ImageDraw.Draw(hill)
    hd.ellipse((-size * 0.35, size * 0.74, size * 1.35, size * 1.55), fill=(255, 248, 238, 238))
    img = Image.alpha_composite(img, hill)

    # 细微晨光星点
    stars = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stars)
    rng = random.Random(202601)
    for _ in range(28):
        sx = rng.uniform(size * 0.08, size * 0.92)
        sy = rng.uniform(size * 0.06, size * 0.42)
        sr = rng.uniform(1.4, 3.2)
        sa = rng.randint(90, 200)
        sd.ellipse((sx - sr, sy - sr, sx + sr, sy + sr), fill=(255, 248, 230, sa))
    draw_four_point_star(sd, size * 0.74, size * 0.23, size * 0.036, (255, 250, 232, 245))
    img = Image.alpha_composite(img, stars)

    # 主角：暖白金边水晶对勾
    draw_crystal_check(
        img,
        p1=(size * 0.29, size * 0.51),
        p2=(size * 0.44, size * 0.65),
        p3=(size * 0.69, size * 0.36),
        thickness=size * 0.092,
        body_top=(255, 250, 242),
        body_bot=(255, 212, 162),
        rim_color=(255, 255, 255, 245),
        glow_color=(255, 188, 108),
        shadow_alpha=0.26,
        glow_alpha=0.42,
    )
    return img


def build_aurora_master() -> Image.Image:
    """深海极光：午夜青蓝星空 + 翡翠紫蓝极光流带 + 冰晶青白对勾。"""
    size = 1024
    img = vertical_gradient(
        size,
        [
            (0.0, (6, 15, 31)),
            (0.45, (10, 38, 64)),
            (0.78, (14, 72, 92)),
            (1.0, (8, 32, 48)),
        ],
    )

    # 多层柔和极光带
    aurora = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ad = ImageDraw.Draw(aurora)
    ad.ellipse((-size * 0.20, size * 0.14, size * 0.92, size * 0.68), fill=(45, 212, 191, 95))
    ad.ellipse((size * 0.16, size * 0.24, size * 1.24, size * 0.80), fill=(56, 189, 248, 88))
    ad.ellipse((size * 0.28, -size * 0.06, size * 1.18, size * 0.48), fill=(129, 140, 248, 72))
    aurora = aurora.filter(ImageFilter.GaussianBlur(size * 0.09))
    img = Image.alpha_composite(img, aurora)

    # 细腻星空
    stars = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stars)
    rng = random.Random(202602)
    for _ in range(54):
        sx = rng.uniform(size * 0.05, size * 0.95)
        sy = rng.uniform(size * 0.05, size * 0.65)
        sr = rng.uniform(1.2, 3.0)
        sa = rng.randint(75, 215)
        sd.ellipse((sx - sr, sy - sr, sx + sr, sy + sr), fill=(224, 248, 255, sa))
    draw_four_point_star(sd, size * 0.74, size * 0.23, size * 0.036, (212, 255, 250, 245))
    img = Image.alpha_composite(img, stars)

    # 底部冰湖弧面与柔和倒影
    lake = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ld = ImageDraw.Draw(lake)
    ld.ellipse((-size * 0.35, size * 0.76, size * 1.35, size * 1.50), fill=(9, 36, 56, 225))
    lake = lake.filter(ImageFilter.GaussianBlur(size * 0.012))
    img = Image.alpha_composite(img, lake)
    img = Image.alpha_composite(img, radial_glow(size, size * 0.48, size * 0.80, size * 0.30, (45, 212, 191), 0.28))

    # 冰晶青白对勾
    draw_crystal_check(
        img,
        p1=(size * 0.29, size * 0.51),
        p2=(size * 0.44, size * 0.65),
        p3=(size * 0.69, size * 0.36),
        thickness=size * 0.092,
        body_top=(236, 254, 255),
        body_bot=(94, 234, 212),
        rim_color=(255, 255, 255, 240),
        glow_color=(45, 212, 191),
        shadow_alpha=0.34,
        glow_alpha=0.44,
    )
    return img


def build_moonlight_master() -> Image.Image:
    """极简月光：珠光雾白高级感底色 + 暖金香槟对勾（浅色桌面百搭神器）。"""
    size = 1024
    img = vertical_gradient(
        size,
        [
            (0.0, (248, 250, 253)),
            (0.55, (233, 239, 248)),
            (1.0, (214, 223, 238)),
        ],
    )
    img = Image.alpha_composite(img, radial_glow(size, size * 0.50, size * 0.48, size * 0.52, (255, 255, 255), 0.75))
    img = Image.alpha_composite(img, radial_glow(size, size * 0.70, size * 0.28, size * 0.28, (245, 200, 128), 0.25))

    # 柔和极简新月光环
    ring = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    rd = ImageDraw.Draw(ring)
    rd.ellipse((size * 0.20, size * 0.20, size * 0.80, size * 0.80), outline=(180, 192, 212, 95), width=int(size * 0.012))
    ring = ring.filter(ImageFilter.GaussianBlur(size * 0.008))
    img = Image.alpha_composite(img, ring)

    # 精致小星芒
    sd = ImageDraw.Draw(img)
    draw_four_point_star(sd, size * 0.74, size * 0.23, size * 0.034, (217, 152, 66, 235))

    # 深午夜曜石/香槟金边对勾（高对比、高级感十足）
    draw_crystal_check(
        img,
        p1=(size * 0.29, size * 0.51),
        p2=(size * 0.44, size * 0.65),
        p3=(size * 0.69, size * 0.36),
        thickness=size * 0.092,
        body_top=(46, 58, 86),
        body_bot=(18, 25, 42),
        rim_color=(236, 190, 118, 235),
        glow_color=(217, 165, 92),
        shadow_alpha=0.20,
        glow_alpha=0.14,
    )
    return img


def make_adaptive_foreground_from_master(master: Image.Image) -> Image.Image:
    """将全画幅 1024x1024 预设图标安全缩放进 Adaptive Icon 66dp 安全区，边缘柔光延展无接缝。"""
    fg_size = 1024
    inner_size = 820
    pad = (fg_size - inner_size) // 2
    bg_ext = master.resize((fg_size, fg_size), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(28))
    inner = master.resize((inner_size, inner_size), Image.Resampling.LANCZOS)
    feather = 64
    mask = Image.new("L", (inner_size, inner_size), 0)
    ImageDraw.Draw(mask).rectangle((feather, feather, inner_size - feather, inner_size - feather), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(feather * 0.55))
    bg_ext.paste(inner, (pad, pad), mask)
    return bg_ext


def make_round_icon(master: Image.Image, size: int) -> Image.Image:
    hi = size * 2
    img = master.resize((hi, hi), Image.Resampling.LANCZOS)
    mask = Image.new("L", (hi, hi), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, hi - 1, hi - 1), fill=255)
    out = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out.resize((size, size), Image.Resampling.LANCZOS)


def make_rounded_preview(master: Image.Image, size: int) -> Image.Image:
    hi = size * 2
    img = master.resize((hi, hi), Image.Resampling.LANCZOS)
    mask = Image.new("L", (hi, hi), 0)
    r = int(hi * 0.225)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, hi - 1, hi - 1), radius=r, fill=255)
    out = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out.resize((size, size), Image.Resampling.LANCZOS)


def save_android_suite(prefix: str, master: Image.Image, fg: Image.Image) -> None:
    base_name = "ic_launcher" if prefix == "default" else f"ic_launcher_{prefix}"
    for dpi, sz in LEGACY_SIZES:
        d = RES_DIR / f"mipmap-{dpi}"
        d.mkdir(parents=True, exist_ok=True)
        master.resize((sz, sz), Image.Resampling.LANCZOS).save(d / f"{base_name}.png", optimize=True)
        make_round_icon(master, sz).save(d / f"{base_name}_round.png", optimize=True)

    for dpi, sz in FG_SIZES:
        d = RES_DIR / f"mipmap-{dpi}"
        d.mkdir(parents=True, exist_ok=True)
        fg.resize((sz, sz), Image.Resampling.LANCZOS).save(d / f"{base_name}_foreground.png", optimize=True)

    anydpi = RES_DIR / "mipmap-anydpi-v26"
    anydpi.mkdir(parents=True, exist_ok=True)
    bg_name = "ic_launcher_background" if prefix == "default" else f"ic_launcher_{prefix}_background"
    fg_name = f"{base_name}_foreground"
    xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        f'    <background android:drawable="@color/{bg_name}"/>\n'
        f'    <foreground android:drawable="@mipmap/{fg_name}"/>\n'
        '</adaptive-icon>\n'
    )
    (anydpi / f"{base_name}.xml").write_text(xml, encoding="utf-8")
    (anydpi / f"{base_name}_round.xml").write_text(xml, encoding="utf-8")


def main() -> None:
    if not MASTER_PATH.exists():
        raise FileNotFoundError(f"找不到主图标文件: {MASTER_PATH}")

    default_master, default_fg = build_default_master_and_foreground()
    sunrise_master = build_sunrise_master()
    aurora_master = build_aurora_master()
    moonlight_master = build_moonlight_master()

    themes = [
        ("default", default_master, default_fg),
        ("sunrise", sunrise_master, make_adaptive_foreground_from_master(sunrise_master)),
        ("aurora", aurora_master, make_adaptive_foreground_from_master(aurora_master)),
        ("moonlight", moonlight_master, make_adaptive_foreground_from_master(moonlight_master)),
    ]

    for name, master, fg in themes:
        save_android_suite(name, master, fg)
        print(f"OK android icon suite: {name}")

    # 写入自适应背景色资源
    bg_xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        '    <color name="ic_launcher_background">#12182B</color>\n'
        '    <color name="ic_launcher_sunrise_background">#C85447</color>\n'
        '    <color name="ic_launcher_aurora_background">#081829</color>\n'
        '    <color name="ic_launcher_moonlight_background">#E9EFF8</color>\n'
        "</resources>\n"
    )
    (RES_DIR / "values" / "ic_launcher_background.xml").write_text(bg_xml, encoding="utf-8")

    # 写入 Web/PWA 默认图标
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    default_master.resize((512, 512), Image.Resampling.LANCZOS).save(PUBLIC_DIR / "pwa-512x512.png", optimize=True)
    default_fg.resize((512, 512), Image.Resampling.LANCZOS).save(PUBLIC_DIR / "pwa-512x512-maskable.png", optimize=True)
    default_master.resize((192, 192), Image.Resampling.LANCZOS).save(PUBLIC_DIR / "pwa-192x192.png", optimize=True)
    default_master.resize((180, 180), Image.Resampling.LANCZOS).save(PUBLIC_DIR / "apple-touch-icon.png", optimize=True)

    # 写入应用内预览图标（供 MePage 图标选择器 + 动态 favicon 使用）
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    for name, master, _ in themes:
        make_rounded_preview(master, 256).save(PREVIEW_DIR / f"icon-{name}.png", optimize=True)
        print(f"OK web preview: public/icons/icon-{name}.png")


if __name__ == "__main__":
    main()
