"""Procedural Anemo accents; the original sprite pixels are never modified."""
import math
from PySide6.QtCore import Qt, QTimer, QRectF, QPointF
from PySide6.QtGui import QPainter, QColor, QPen, QPolygonF, QConicalGradient, QBrush
from PySide6.QtWidgets import QWidget

class WindCompanion(QWidget):
    def __init__(self, character):
        super().__init__(character)
        self.character = character
        self.phase = 0
        self.energy = 0.0  # eased 0..1 so accents fade in/out instead of popping
        self.setAttribute(Qt.WA_TransparentForMouseEvents)
        self.setAttribute(Qt.WA_TranslucentBackground)
        self.timer = QTimer(self)
        self.timer.timeout.connect(self.advance)
        self.timer.start(50)
        self.show()

    def advance(self):
        if not self.character.isVisible():
            return
        import sys
        voice = sys.modules.get("core.VoiceCommand") or sys.modules.get("VoiceCommand")
        if voice and voice.is_game_mode():
            self.hide()
            return
        self.show()
        self.setGeometry(self.character.rect())
        self.raise_()
        target = 1.0 if self._active() else 0.0
        self.energy += (target - self.energy) * .12
        self.phase = (self.phase + .06 + .05 * self.energy) % (math.pi * 2)
        self.update()

    def _active(self):
        c = self.character
        return bool(c.is_falling or c.is_climbing or c.current_animation == 'walk')

    def paintEvent(self, event):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w, h = self.width(), self.height()
        energy = self.energy
        # Wind ribbons: tapered with a conical gradient so each arc fades out at its tail.
        for index in range(3):
            visibility = max(0.0, min(1.0, energy * 3 - index)) if index else 1.0
            alpha = int((45 + 95 * energy) * visibility)
            if alpha <= 2:
                continue
            y = h * (.70 + index * .09)
            rect = QRectF(w*.08 + index*w*.03, y, w*(.84 - index*.06), h*.15)
            start = (self.phase*57 + index*90) % 360
            gradient = QConicalGradient(rect.center(), start)
            gradient.setColorAt(0, QColor(94, 235, 200, alpha))
            gradient.setColorAt(.5, QColor(94, 235, 200, 0))
            gradient.setColorAt(1, QColor(94, 235, 200, 0))
            p.setPen(QPen(QBrush(gradient), 2 if index == 0 else 1.6, Qt.SolidLine, Qt.RoundCap))
            p.drawArc(rect, int(start*16), 180*16)
        # Small maple leaves orbit at the margins, keeping the face unobscured.
        leaf = QPolygonF([QPointF(0,-6),QPointF(2,-2),QPointF(5,-3),QPointF(3,1),QPointF(5,3),QPointF(1,3),QPointF(0,6),QPointF(-1,3),QPointF(-5,3),QPointF(-3,0),QPointF(-5,-3),QPointF(-2,-2)])
        for index in range(3):
            angle = self.phase + index * 2.094
            x = w*.5 + math.cos(angle)*w*.43
            y = h*.55 + math.sin(angle)*h*.36 + math.sin(self.phase*3 + index)*2
            p.save()
            p.translate(x, y)
            p.rotate(angle*57 + math.sin(self.phase*4 + index)*18)
            p.scale(1.0, .75 + .25*abs(math.cos(self.phase*2 + index)))  # flutter
            p.setPen(QPen(QColor(120, 32, 18, int(60 + 80*energy)), .8))
            p.setBrush(QColor(205, 73, 43, int(85 + 85*energy)))
            p.drawPolygon(leaf)
            p.restore()
