"""Procedural Anemo accents; the original sprite pixels are never modified."""
import math
from PySide6.QtCore import Qt, QTimer, QRectF, QPointF
from PySide6.QtGui import QPainter, QColor, QPen, QPolygonF
from PySide6.QtWidgets import QWidget

class WindCompanion(QWidget):
    def __init__(self, character):
        super().__init__(character)
        self.character = character
        self.phase = 0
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
        self.phase = (self.phase + .09) % (math.pi * 2)
        self.update()

    def paintEvent(self, event):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w, h = self.width(), self.height()
        active = self.character.is_falling or self.character.is_climbing or self.character.current_animation == 'walk'
        alpha = 135 if active else 45
        p.setPen(QPen(QColor(94, 235, 200, alpha), 2))
        for index in range(3 if active else 1):
            y = h * (.70 + index * .09)
            p.drawArc(QRectF(w*.08, y, w*.84, h*.15), int((self.phase*57 + index*90)*16), 180*16)
        # Small maple leaves orbit at the margins, keeping the face unobscured.
        for index in range(3):
            angle = self.phase + index * 2.094
            x = w*.5 + math.cos(angle)*w*.43
            y = h*.55 + math.sin(angle)*h*.36
            p.save()
            p.translate(x, y)
            p.rotate(angle*57)
            p.setPen(Qt.NoPen)
            p.setBrush(QColor(205, 73, 43, 170 if active else 85))
            p.drawPolygon(QPolygonF([QPointF(0,-6),QPointF(2,-2),QPointF(5,-3),QPointF(3,1),QPointF(5,3),QPointF(1,3),QPointF(0,6),QPointF(-1,3),QPointF(-5,3),QPointF(-3,0),QPointF(-5,-3),QPointF(-2,-2)]))
            p.restore()
