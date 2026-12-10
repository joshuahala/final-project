"""Builds the home-screen (PWA/iOS) icons from src/assets/time_app_logo_1024.png and the browser-tab
favicon from src/assets/time_logo_black_512.png. Run: python scripts/make-icons.py"""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent.parent
app_logo = Image.open(root / "src/assets/time_app_logo_1024.png").convert("RGBA")
tab_logo = Image.open(root / "src/assets/time_logo_black_512.png").convert("RGBA")
public = root / "public"


def save(img, name):
    path = public / name
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)
    print("wrote", name)


def full_bleed(size):
    return app_logo.resize((size, size), Image.LANCZOS).convert("RGB")


def maskable(size, scale=0.8):
    """Artwork shrunk into the safe zone, on the logo's own background color."""
    canvas = Image.new("RGBA", (size, size), app_logo.getpixel((0, 0)))
    inner = round(size * scale)
    canvas.alpha_composite(app_logo.resize((inner, inner), Image.LANCZOS), ((size - inner) // 2,) * 2)
    return canvas.convert("RGB")


save(full_bleed(192), "icons/icon-192.png")
save(full_bleed(512), "icons/icon-512.png")
save(maskable(512), "icons/icon-maskable-512.png")
save(full_bleed(180), "apple-touch-icon.png")  # iOS rounds the corners itself
save(tab_logo.resize((64, 64), Image.LANCZOS), "favicon.png")
