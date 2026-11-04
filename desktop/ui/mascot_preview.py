"""Local animation preview: no assistant, microphone, camera or model calls."""
from PySide6.QtWidgets import QDialog, QVBoxLayout, QLabel, QComboBox
from PySide6.QtCore import Qt, QTimer
from PySide6.QtGui import QPixmap
from ui.mascot_atlas import default_atlas, frame_image, animation_tokens


class MascotPreview(QDialog):
    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWindowTitle('REI · Maskot animasyonları')
        self.setMinimumSize(340, 400)
        self.spec, path = default_atlas()
        self.frames = animation_tokens(self.spec, path)
        self.index = 0
        layout = QVBoxLayout(self)
        self.selector = QComboBox()
        for label, name in [('Bekleme / göz kırpma','idle'),('Yürüme','walk'),
                            ('Konuşma','talk'),('Düşünme','think'),('Uyku','sleep'),
                            ('Düşme','fall'),('Tırmanma','climb'),('Rüzgâr sıçraması','wind_skill'),('Süzülme','glide'),('Plunge / iniş','plunge'),('Yumuşak iniş','landing'),('Selamlama','greet'),('Başarı','success'),('Hata','error'),('Dinleme','listen'),('Uyanma','wake')]:
            if name in self.frames:`n                self.selector.addItem(label, name)
        layout.addWidget(self.selector)
        self.preview = QLabel()
        self.preview.setAlignment(Qt.AlignCenter)
        self.preview.setMinimumSize(300, 300)
        layout.addWidget(self.preview, 1)
        note = QLabel('Rüzgâr ve gezgin tepkileri\nGörsel önizleme; görev çalıştırmaz.')
        note.setAlignment(Qt.AlignCenter)
        layout.addWidget(note)
        self.timer = QTimer(self)
        self.timer.setSingleShot(True)
        self.timer.timeout.connect(self.advance)
        self.selector.currentIndexChanged.connect(self.reset)
        self.reset()

    def reset(self, *_):
        self.index = 0
        self.render()

    def render(self):
        name = self.selector.currentData()
        self.preview.setPixmap(QPixmap.fromImage(frame_image(self.frames[name][self.index])).scaled(
            300,300,Qt.KeepAspectRatio,Qt.FastTransformation))
        self.timer.start(self.spec.duration(name,self.index))

    def advance(self):
        name = self.selector.currentData()
        self.index = (self.index+1) % len(self.frames[name])
        self.render()

    def done(self, result):
        self.timer.stop()
        super().done(result)
