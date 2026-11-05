"""Original REI HUD artwork and local, non-blocking system indicators."""
import math
import time
from pathlib import Path

import psutil
from PySide6.QtCore import Qt, QTimer, QPointF, QRectF, QSize
from PySide6.QtGui import QColor, QPainter, QPainterPath, QPen, QPixmap, QIcon, QFont, QFontMetrics, QLinearGradient
from PySide6.QtWidgets import QWidget, QFrame, QVBoxLayout, QLabel, QProgressBar, QHBoxLayout, QToolButton
from core.resource_manager import ResourceManager

# Shared HUD design tokens: one palette, a 4px spacing scale and fixed type sizes.
TOKENS = {
    'bg': '#030b12', 'surface': 'rgba(3,20,32,224)', 'surface_alt': 'rgba(2,16,27,210)',
    'line': '#245a6e', 'line_strong': '#3f9cb8', 'accent': '#55d9f3', 'accent_soft': '#2f8fac',
    'text': '#e2f6fb', 'text_body': '#c9e9f1', 'text_muted': '#93bfcf', 'text_dim': '#6f9db0',
    'ok': '#62e0c8', 'danger_bg': 'rgba(70,26,46,210)', 'danger_line': '#a65d78', 'danger_text': '#ffdbe7',
    'space_xs': 4, 'space_sm': 8, 'space_md': 12, 'space_lg': 16, 'space_xl': 24,
    'radius': 4, 'font': 'Segoe UI', 'font_display': 'Bahnschrift',
    'size_caption': 11, 'size_body': 12, 'size_display': 42,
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
        p.setRenderHint(QPainter.Antialiasing)
        p.fillRect(self.rect(), QColor('#030b12'))
        if not self.scaled_background.isNull():
            image = self.scaled_background
            p.drawPixmap((self.width()-image.width())//2, (self.height()-image.height())//2, image)
        gradient = QLinearGradient(0, 0, self.width(), 0)
        for position, alpha in ((0, 215),(.22, 105),(.5, 35),(.78, 105),(1, 215)):
            gradient.setColorAt(position, QColor(1, 10, 20, alpha))
        p.fillRect(self.rect(), gradient)
        vignette = QLinearGradient(0, 0, 0, self.height())
        vignette.setColorAt(0, QColor(0, 8, 15, 35))
        vignette.setColorAt(.5, QColor(0, 8, 15, 8))
        vignette.setColorAt(1, QColor(0, 8, 15, 72))
        p.fillRect(self.rect(), vignette)
        p.fillRect(self.rect(), QColor(0, 8, 15, 30))
        w,h=self.width(),self.height()
        p.setPen(QPen(QColor(47,170,207,110),1))
        for direction in (1,-1):
            x = 12 if direction==1 else w-12
            path=QPainterPath(QPointF(x+direction*55,8))
            path.lineTo(x+direction*14,8); path.lineTo(x,26); path.lineTo(x,h-72)
            path.lineTo(x+direction*26,h-18); path.lineTo(x+direction*90,h-18)
            p.drawPath(path)
        p.setPen(QPen(QColor(CYAN),2))
        p.drawLine(w//2-45,h-7,w//2+45,h-7)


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
        corner=QLabel('+')
        corner.setStyleSheet(f"color:{TOKENS['accent_soft']};font-size:15px")
        row.addWidget(corner)
        self.content.addLayout(row)

    def paintEvent(self, event):
        p=QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w,h=self.width()-1,self.height()-1
        path=QPainterPath(QPointF(0,12))
        for x,y in ((12,0),(w-15,0),(w,15),(w,h-12),(w-12,h),(0,h),(0,12)):
            path.lineTo(x,y)
        fill=QLinearGradient(0,0,0,h)
        fill.setColorAt(0,QColor(4,26,40,228));fill.setColorAt(1,QColor(2,15,25,222))
        p.fillPath(path,fill)
        p.setPen(QPen(QColor(48,137,170,140),1))
        p.drawPath(path)
        p.setPen(QPen(QColor(85,217,243,230),2))
        p.drawLine(12,1,min(w-20,88),1)
        p.setPen(QPen(QColor(85,217,243,120),2))
        p.drawLine(w-1,h-32,w-1,h-15)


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
        p.setBrush(QColor(0,21,34,80))
        p.setPen(QPen(QColor(69,169,200,75),1))
        p.drawEllipse(center,radius,radius)
        p.setBrush(Qt.NoBrush)
        for ratio,width,alpha,span in ((1,1,130,310),(.88,2,220,235),(.72,1,170,280),(.52,2,240,110)):
            r=radius*ratio
            p.setPen(QPen(QColor(69,204,238,alpha),width))
            start=self.phase*(1 if ratio>.75 else -1)+ratio*130
            p.drawArc(QRectF(center.x()-r,center.y()-r,r*2,r*2),int(start*16),span*16)
        for degrees in range(0,360,6):
            angle=math.radians(degrees)
            long=degrees%30==0
            p.setPen(QPen(QColor(88,211,239,200 if long else 90),1))
            outer,inner=radius*(1.06 if long else 1.035),radius*.98
            p.drawLine(QPointF(center.x()+math.cos(angle)*inner,center.y()+math.sin(angle)*inner),
                       QPointF(center.x()+math.cos(angle)*outer,center.y()+math.sin(angle)*outer))
        p.setPen(QPen(QColor(75,202,238,100),1))
        for dx,dy in ((-1,0),(1,0),(0,-1),(0,1)):
            p.drawLine(QPointF(center.x()+dx*radius*.56,center.y()+dy*radius*.56),
                       QPointF(center.x()+dx*radius*.66,center.y()+dy*radius*.66))
        inner=radius*.46
        p.setPen(QColor('#d4f6ff'))
        title=QFont(TOKENS['font'],max(10,round(radius*.2)),QFont.Bold)
        title.setLetterSpacing(QFont.AbsoluteSpacing,max(2,radius*.04))
        p.setFont(title)
        p.drawText(QRectF(center.x()-inner,center.y()-inner,inner*2,inner*2),Qt.AlignCenter,'REI')
        width=self.width()-8
        label='GÖREV ETKİN' if self.active else 'KOMUT BEKLENİYOR'
        caption=QFont(TOKENS['font'],9,QFont.DemiBold)
        caption.setLetterSpacing(QFont.AbsoluteSpacing,1)
        while caption.pointSize()>6 and QFontMetrics(caption).horizontalAdvance(label)>width:
            caption.setPointSize(caption.pointSize()-1)
        p.setFont(caption)
        p.setPen(QColor(TOKENS['ok'] if self.active else '#7fd3e6'))
        text=QFontMetrics(caption).elidedText(label,Qt.ElideRight,int(width))
        p.drawText(QRectF(4,self.height()-caption_height,width,caption_height),Qt.AlignCenter,text)


class SystemTelemetry(HudCard):
    def __init__(self):
        super().__init__('SİSTEM DURUMU')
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
                self.network.setText(f'AĞ   ↓ {down:.1f} KB/sn   ↑ {up:.1f} KB/sn')
            self.previous_net,self.previous_time=current,now
            battery=psutil.sensors_battery()
            self.power.setText(f'PİL   %{battery.percent:.0f} · '+('Şarjda' if battery.power_plugged else 'Pil kullanılıyor')
                               if battery else 'GÜÇ   Pil bilgisi bulunmuyor')
        except (OSError,RuntimeError,AttributeError):
            self.network.setText('Sistem ölçümü şu anda kullanılamıyor')


def hud_icon(kind):
    image=QPixmap(34,34);image.fill(Qt.transparent)
    p=QPainter(image);p.setRenderHint(QPainter.Antialiasing)
    p.setPen(QPen(QColor(CYAN),1.6));p.setBrush(Qt.NoBrush)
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
    button.setObjectName('HudQuickAction')
    button.setText(label);button.setIcon(hud_icon(kind));button.setIconSize(QSize(30,30))
    button.setToolButtonStyle(Qt.ToolButtonTextUnderIcon)
    button.setCursor(Qt.PointingHandCursor)
    button.clicked.connect(callback)
    return button
