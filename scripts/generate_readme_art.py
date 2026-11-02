"""Generate original, editable SVG documentation artwork without external assets."""
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'docs/assets'
FONT = "font-family='Segoe UI,Arial,sans-serif'"


def text(x, y, value, size=22, color='#dce9f6', weight=400, **extra):
    attrs = ' '.join(f'{key.replace("_", "-")}="{value}"' for key, value in extra.items())
    return f'<text x="{x}" y="{y}" {FONT} font-size="{size}" fill="{color}" font-weight="{weight}" {attrs}>{escape(value)}</text>'


def svg(width, height, title, description, body):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" role="img" aria-labelledby="title desc">
<title id="title">{escape(title)}</title><desc id="desc">{escape(description)}</desc>
<rect width="{width}" height="{height}" rx="24" fill="#080f1c"/>
{body}
</svg>'''


def hero():
    body = '<g fill="none" stroke="#294763">'
    for radius in (110, 135, 159):
        body += f'<circle cx="217" cy="222" r="{radius}" stroke-width="2"/>'
    body += '<path d="M104 171 A124 124 0 0 1 322 155 M320 290 A124 124 0 0 1 123 307" stroke="#43d4e9" stroke-width="8" stroke-linecap="round"/></g>'
    body += text(217, 246, 'REI', 72, '#e9fcff', 700, text_anchor='middle')
    body += text(440, 115, 'Bilgisayarınla Türkçe çalış.', 54, '#ffffff', 700)
    body += text(440, 168, 'JARVIS paneli. Piksel robot. El hareketleri.', 30, '#a9c2d9')
    labels = [('Windows 11', 205), ('Türkçe arayüz', 245), ('Yerel / API', 205)]
    x = 440
    for label, width in labels:
        body += f'<rect x="{x}" y="211" width="{width}" height="54" rx="12" fill="#102b3b" stroke="#24536a"/>'
        body += text(x+width/2, 247, label, 24, '#6de5eb', 600, text_anchor='middle')
        x += width + 16
    body += text(440, 326, 'Kamera isteğinle açılır · F8 ile durdur · Oyun moduna geç', 25)
    body += text(440, 375, 'Modelini sen seç. Büyük model otomatik indirilmez.', 23, '#88a1bc')
    return svg(1400, 455, 'REI — Türkçe kişisel Windows asistanı',
               'JARVIS paneli, özgün piksel robot, yerel kamera ve el kontrolü; isteğe bağlı model/API bağlantısı.', body)


CONNECTIONS = [(0,1),(1,2),(2,3),(3,4),(0,5),(5,6),(6,7),(7,8),(5,9),(9,10),(10,11),(11,12),
               (9,13),(13,14),(14,15),(15,16),(13,17),(0,17),(17,18),(18,19),(19,20)]


def hand(pose, x, y):
    p = [(90,180),(60,149),(44,119),(34,94),(25,75),
         (68,127),(66,85),(65,52),(64,24),
         (92,120),(94,75),(96,40),(98,12),
         (116,129),(124,84),(128,54),(134,31),
         (135,140),(151,110),(159,88),(167,70)]
    extended = {'palm': {8,12,16,20}, 'two': {8,12}, 'right': {8,12}, 'point': {8}, 'pinch': {8}, 'fist': set()}[pose]
    for mcp, pip, dip, tip in ((5,6,7,8),(9,10,11,12),(13,14,15,16),(17,18,19,20)):
        if tip not in extended:
            mx, my = p[mcp]
            p[pip], p[dip], p[tip] = (mx+8,my-22), (mx+16,my-10), (mx+5,my+5)
    if pose == 'pinch':
        p[3], p[4], p[7], p[8] = (40,85),(55,63),(64,61),(55,63)
    if pose == 'right':
        p[3], p[4], p[11], p[12] = (65,90),(94,63),(104,61),(94,63)
    if pose == 'fist':
        p[3], p[4] = (51,103),(44,110)
    body = f'<g transform="translate({x} {y})">'
    for a,b in CONNECTIONS:
        body += f'<path d="M{p[a][0]} {p[a][1]} L{p[b][0]} {p[b][1]}" fill="none" stroke="#46839b" stroke-width="5" stroke-linecap="round"/>'
    for index,(px,py) in enumerate(p):
        color = '#65e3e9' if index in extended or index == 4 else '#789caf'
        body += f'<circle cx="{px}" cy="{py}" r="4.5" fill="{color}"/>'
    if pose in {'pinch','right'}:
        px,py=p[4]
        body += f'<circle cx="{px}" cy="{py}" r="17" fill="none" stroke="#4ee0d0" stroke-width="3"/>'
    return body + '</g>'


def hands():
    body = text(42, 62, 'El hareketleri rehberi', 38, '#ffffff', 700)
    body += text(42, 102, 'Önce kamerayı, sonra el ile fare kontrolünü aç. Çizimler hareketleri anlatmak içindir.', 22, '#9eb5cb')
    cards = [
        ('01','İmleci hareket ettir','point','İşaret parmağını uzat.','Diğer üç parmağı kapat.'),
        ('02','Sol tık','pinch','Başparmak ve işareti kısa kıstır.','Ardından parmaklarını ayır.'),
        ('03','Çift tık','pinch','İki kısa kıstırma yap.','Windows çift tık süresinde tekrarla.'),
        ('04','Sürükle ve bırak','pinch','Kıstırmayı yaklaşık 0,6 sn tut.','Hareket ettir; ayırınca bırakır.'),
        ('05','Sağ tık','right','Başparmak ve orta parmağı kıstır.','Ardından parmaklarını ayır.'),
        ('06','Kaydır','two','İşaret ve orta parmağı uzat.','Elini yukarı / aşağı hareket ettir.'),
        ('07','Duraklat','palm','Açık avucunu yaklaşık 0,8 sn tut.','Fare kontrolü duraklatılır.'),
        ('08','Devam et','fist','Yumruğunu yaklaşık 0,8 sn tut.','Duraklatılmış kontrol devam eder.'),
        ('09','Acil durdur','key','Klavyeden F8 tuşuna bas.','Kamera ve el kontrolü kapatılır.'),
    ]
    for index,(number,title,pose,line1,line2) in enumerate(cards):
        col,row=index%3,index//3
        x,y=32+col*444,140+row*342
        body += f'<rect x="{x}" y="{y}" width="424" height="322" rx="18" fill="#101c2d" stroke="#29415a"/>'
        body += text(x+22,y+36,number,18,'#56d9e6',600)
        body += text(x+66,y+36,title,24,'#edf7ff',600)
        if pose == 'key':
            body += f'<rect x="{x+139}" y="{y+88}" width="146" height="110" rx="16" fill="#3c2437" stroke="#b45c7d" stroke-width="3"/>'
            body += text(x+212,y+160,'F8',48,'#ffcada',700,text_anchor='middle')
        else:
            body += hand(pose,x+118,y+57)
            if index==2:
                body += text(x+316,y+125,'×2',32,'#4ee0d0',700)
            if index in (0,3,5):
                body += f'<path d="M{x+320} {y+110} v65 m-10 -12 l10 12 10 -12 m-20 -41 l10 -12 10 12" fill="none" stroke="#65e3e9" stroke-width="3"/>'
        body += text(x+22,y+269,line1,19)
        body += text(x+22,y+298,line2,18,'#9eb5cb')
    body += text(42,1205,'İpucu: İlk denemede tek el kullan. Oyun modu kamerayı kapatır; kareler kaydedilmez veya yüklenmez.',20,'#9eb5cb')
    return svg(1360,1244,'REI el hareketleri: 9 temel kontrol',
               'İmleç, sol tık, çift tık, sürükleme, sağ tık, kaydırma, açık avuçla duraklatma, yumrukla devam ve F8 acil durdurma.',body)


def main():
    ASSETS.mkdir(parents=True,exist_ok=True)
    (ASSETS/'rei-banner.svg').write_text(hero(),encoding='utf-8')
    (ASSETS/'hand-controls.svg').write_text(hands(),encoding='utf-8')


if __name__ == '__main__':
    main()
