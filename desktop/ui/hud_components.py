"""Original REI HUD artwork and local, non-blocking system indicators."""
import math
import time
from pathlib import Path

import psutil
from PySide6.QtCore import Qt, QTimer, QPointF, QRectF, QSize
from PySide6.QtGui import QColor, QPainter, QPainterPath, QPen, QPixmap, QIcon, QFont, QFontMetrics, QLinearGradient
from PySide6.QtWidgets import QWidget, QFrame, QVBoxLayout, QLabel, QProgressBar, QHBoxLayout, QToolButton
from core.resource_manager import ResourceManager

# Shared design tokens: Grok-style monochrome (pure black, white accent, 10% white borders).
TOKENS = {
    'bg': '#000000', 'surface': '#0a0a0a', 'surface_alt': '#141414', 'input_bg': '#141415',
    'line': 'rgba(255,255,255,26)', 'line_subtle': 'rgba(255,255,255,13)', 'line_strong': 'rgba(255,255,255,64)',
    'accent': '#ffffff', 'accent_soft': '#d4d4d8', 'accent_subtle': 'rgba(255,255,255,20)',
    'text': '#f4f4f5', 'text_body': '#e4e4e7', 'text_muted': '#9a9aa0', 'text_dim': '#71717a',
    'ok': '#86efac', 'danger_bg': 'rgba(239,68,68,26)', 'danger_line': 'rgba(239,68,68,90)', 'danger_text': '#fca5a5',
    'space_xs': 4, 'space_sm': 8, 'space_md': 12, 'space_lg': 16, 'space_xl': 24,
    'radius': 12, 'radius_lg': 16, 'radius_pill': 28, 'chat_max_width': 760,
    'font': 'Geist', 'font_fallback': 'Segoe UI', 'font_display': 'Geist',
    'size_caption': 11, 'size_body': 13, 'size_display': 30,
}
CYAN = TOKENS['accent']


class HudBackdrop(QWidget):
    def __init__(self):
        super().__init__()
        self.setObjectName('CommandCenter')
        self.background = QPixmap(ResourceManager.get_bundle_path('resources/hud-city-v1.png'))
        self.scaled_background = QPixmap()

    def resizeEvent(self, event):
        self.scaled_background = self.background.scaled(self.size(), Qt.KeepAspectRatioByExpanding, Qt.SmoothTransformation)
        super().resizeEvent(event)

    def paintEvent(self, event):
        p = QPainter(self)
        p.fillRect(self.rect(), QColor(TOKENS['bg']))


class HudCard(QFrame):
    def __init__(self, title):
        super().__init__()
        self.setObjectName('HudCard')
        self.content = QVBoxLayout(self)
        space=TOKENS['space_lg']
        self.content.setContentsMargins(space,TOKENS['space_md'],space,space)
        self.content.setSpacing(TOKENS['space_sm'])
        row=QHBoxLayout()
        heading=QLabel(title)
        heading.setObjectName('HudHeading')
        row.addWidget(heading)
        row.addStretch()
        self.content.addLayout(row)

    def paintEvent(self, event):
        p=QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        rect=QRectF(.5,.5,self.width()-1,self.height()-1)
        p.setBrush(QColor(TOKENS['surface']))
        p.setPen(QPen(QColor(255,255,255,26),1))
        p.drawRoundedRect(rect,TOKENS['radius_lg'],TOKENS['radius_lg'])


class HudReactor(QWidget):
    def __init__(self):
        super().__init__()
        self.phase=0
        self.active=False
        self.setMinimumSize(200,160)
        self.timer=QTimer(self)
        self.timer.timeout.connect(self.animate)
        self.timer.start(50)

    def animate(self):
        self.phase=(self.phase+(2.6 if self.active else .7))%360
        self.update()

    def paintEvent(self, event):
        p=QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        # Reserve a caption strip under the ring so the status text never overlaps the arcs.
        caption_height=22
        ring_height=max(1,self.height()-caption_height)
        center=QPointF(self.width()/2,ring_height/2)
        radius=min(self.width(),ring_height)*.43
        p.setBrush(QColor(10,10,10))
        p.setPen(QPen(QColor(255,255,255,26),1))
        p.drawEllipse(center,radius,radius)
        p.setBrush(Qt.NoBrush)
        for ratio,width,alpha,span in ((.86,1.5,200,250),(.68,1,90,300),(.52,1.5,160,110)):
            r=radius*ratio
            p.setPen(QPen(QColor(255,255,255,alpha),width,Qt.SolidLine,Qt.RoundCap))
            start=self.phase*(1 if ratio>.75 else -1)+ratio*130
            p.drawArc(QRectF(center.x()-r,center.y()-r,r*2,r*2),int(start*16),span*16)
        inner=radius*.46
        p.setPen(QColor(TOKENS['text']))
        title=QFont(TOKENS['font'],max(9,round(radius*.18)),QFont.DemiBold)
        title.setLetterSpacing(QFont.AbsoluteSpacing,max(2,radius*.04))
        p.setFont(title)
        p.drawText(QRectF(center.x()-inner,center.y()-inner,inner*2,inner*2),Qt.AlignCenter,'REI')
        width=self.width()-8
        label='GÖREV ETKİN' if self.active else 'KOMUT BEKLENİYOR'
        caption=QFont(TOKENS['font'],8,QFont.Medium)
        caption.setLetterSpacing(QFont.AbsoluteSpacing,1)
        while caption.pointSize()>6 and QFontMetrics(caption).horizontalAdvance(label)>width:
            caption.setPointSize(caption.pointSize()-1)
        p.setFont(caption)
        p.setPen(QColor(TOKENS['ok'] if self.active else TOKENS['text_muted']))
        text=QFontMetrics(caption).elidedText(label,Qt.ElideRight,int(width))
        p.drawText(QRectF(4,self.height()-caption_height,width,caption_height),Qt.AlignCenter,text)


class SystemTelemetry(HudCard):
    def __init__(self):
        super().__init__('Sistem')
        self.bars={}
        for key,label in (('cpu','İşlemci'),('ram','Bellek'),('disk','Disk')):
            row=QHBoxLayout()
            row.addWidget(QLabel(label));row.addStretch()
            value=QLabel('—');value.setObjectName('MetricValue');row.addWidget(value)
            self.content.addLayout(row)
            bar=QProgressBar();bar.setRange(0,100);bar.setTextVisible(False);bar.setFixedHeight(4)
            self.content.addWidget(bar)
            self.bars[key]=(value,bar)
        self.network=QLabel('Ağ ölçülüyor…');self.network.setObjectName('Muted')
        self.content.addWidget(self.network)
        self.power=QLabel('Güç bilgisi ölçülüyor…');self.power.setObjectName('Muted')
        self.content.addWidget(self.power)
        self.previous_net=None
        self.previous_time=None
        self.refresh()

    def refresh(self):
        try:
            values={'cpu':psutil.cpu_percent(interval=None),'ram':psutil.virtual_memory().percent,
                    'disk':psutil.disk_usage(Path.home().anchor or '/').percent}
            for key,value in values.items():
                label,bar=self.bars[key]
                label.setText(f'%{value:.0f}');bar.setValue(round(value))
            current=psutil.net_io_counters();now=time.monotonic()
            if self.previous_net is not None:
                elapsed=max(.1,now-self.previous_time)
                down=max(0,current.bytes_recv-self.previous_net.bytes_recv)/elapsed/1024
                up=max(0,current.bytes_sent-self.previous_net.bytes_sent)/elapsed/1024
                self.network.setText(f'Ağ  ↓ {down:.1f} KB/sn   ↑ {up:.1f} KB/sn')
            self.previous_net,self.previous_time=current,now
            battery=psutil.sensors_battery()
            self.power.setText(f'Pil  %{battery.percent:.0f} · '+('Şarjda' if battery.power_plugged else 'Pil kullanılıyor')
                               if battery else 'Pil bilgisi yok')
        except (OSError,RuntimeError,AttributeError):
            self.network.setText('Sistem ölçümü şu anda kullanılamıyor')


def hud_icon(kind):
    image=QPixmap(34,34);image.fill(Qt.transparent)
    p=QPainter(image);p.setRenderHint(QPainter.Antialiasing)
    p.setPen(QPen(QColor(TOKENS['text_muted']),1.6));p.setBrush(Qt.NoBrush)
    if kind=='files':
        path=QPainterPath(QPointF(4,11));path.lineTo(4,7);path.lineTo(14,7);path.lineTo(18,11)
        path.lineTo(30,11);path.lineTo(27,27);path.lineTo(5,27);path.closeSubpath();p.drawPath(path)
    elif kind=='tasks':
        p.drawRoundedRect(QRectF(6,6,22,24),2,2)
        for y in (13,19,25):p.drawLine(11,y,23,y)
        p.drawLine(11,3,11,9);p.drawLine(23,3,23,9)
    elif kind=='settings':
        p.drawEllipse(QPointF(17,17),8,8);p.drawEllipse(QPointF(17,17),3,3)
        for degree in range(0,360,45):
            a=math.radians(degree)
            p.drawLine(QPointF(17+math.cos(a)*10,17+math.sin(a)*10),QPointF(17+math.cos(a)*14,17+math.sin(a)*14))
    elif kind=='robot':
        p.drawRoundedRect(QRectF(6,9,22,19),3,3);p.drawLine(17,4,17,9)
        p.drawEllipse(QPointF(12,17),1.5,1.5);p.drawEllipse(QPointF(22,17),1.5,1.5);p.drawLine(12,23,22,23)
    elif kind=='voice':
        p.drawRoundedRect(QRectF(13,4,8,17),4,4)
        p.drawArc(QRectF(8,8,18,18),180*16,180*16);p.drawLine(17,26,17,31);p.drawLine(12,31,22,31)
    else:
        path=QPainterPath(QPointF(4,18));path.lineTo(10,18);path.lineTo(14,8);path.lineTo(19,27)
        path.lineTo(24,14);path.lineTo(28,18);path.lineTo(32,18);p.drawPath(path)
    p.end()
    return QIcon(image)


def quick_action(label,kind,callback):
    button=QToolButton()
    button.setObjectName('SideNavItem')
    button.setText(label);button.setIcon(hud_icon(kind));button.setIconSize(QSize(18,18))
    button.setToolButtonStyle(Qt.ToolButtonTextBesideIcon)
    button.setCursor(Qt.PointingHandCursor)
    button.clicked.connect(callback)
    return button
