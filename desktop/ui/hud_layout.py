"""Functional HUD layout inspired by the user's cinematic desktop reference."""
from PySide6.QtCore import Qt, QTimer, QDateTime, QLocale
from PySide6.QtGui import QPixmap
from PySide6.QtWidgets import (QApplication, QLabel, QPushButton, QVBoxLayout, QHBoxLayout,
    QLineEdit, QPlainTextEdit, QCheckBox, QSlider, QSpinBox, QScrollArea, QWidget, QLayout)
from core.config_manager import ConfigManager
from core.resource_manager import ResourceManager
from rei import __version__
from rei.computer_access import set_full_access
from ui.hud_components import HudBackdrop, HudCard, HudReactor, SystemTelemetry, quick_action

STYLE = '''
QMainWindow {background:#030b12;}
QWidget#CommandCenter {font-family:'Segoe UI';font-size:12px;}
QLabel {color:#c9e9f1;background:transparent;}
QLabel#HudHeading {color:#7cddf1;font-size:11px;font-weight:600;letter-spacing:1px;}
QLabel#Muted {color:#7dabbc;font-size:11px;}
QLabel#MetricValue {color:#6ee5ff;font-size:11px;font-weight:600;}
QLabel#Clock {color:#c4f2ff;font-family:'Bahnschrift','Segoe UI';font-size:42px;font-weight:600;}
QLabel#Brand {color:#a4eaff;font-size:23px;font-weight:600;letter-spacing:8px;}
QPushButton {color:#a6e4f6;background:rgba(5,37,54,190);border:1px solid #28677e;border-radius:3px;padding:8px 11px;}
QPushButton:hover {background:#10475c;border-color:#69d9f2;color:white;}
QPushButton:checked {background:#12546b;border-color:#78eaff;}
QPushButton#Primary {background:#0d5f79;border-color:#59d6f1;color:#effcff;font-weight:600;}
QPushButton#Danger {background:rgba(64,24,43,200);border-color:#99556e;color:#ffd6e4;}
QPushButton:disabled {color:#577c8a;}
QToolButton#HudQuickAction {color:#92d7ed;background:transparent;border:0;border-top:1px solid #1d5267;padding:7px 14px;font-size:10px;}
QToolButton#HudQuickAction:hover {background:rgba(32,115,144,80);color:white;border-top:1px solid #8aeaff;}
QLineEdit,QPlainTextEdit,QSpinBox {background:rgba(2,18,30,205);color:#d8f7ff;border:1px solid #28596d;border-radius:3px;padding:8px;selection-background-color:#17617b;font-size:12px;}
QCheckBox {color:#bee5f0;spacing:7px;font-size:11px;} QCheckBox::indicator {width:16px;height:16px;}
QSlider::groove:horizontal {height:3px;background:#214553;} QSlider::handle:horizontal {width:11px;background:#64d7ed;margin:-4px 0;border-radius:5px;}
QProgressBar {background:#17313e;border:0;} QProgressBar::chunk {background:#42bee2;}
QScrollArea {background:transparent;border:0;}
QScrollBar:vertical {width:9px;background:rgba(2,18,30,180);}
QScrollBar::handle:vertical {background:#285c70;min-height:24px;border-radius:3px;}
'''


def muted(value):
    label=QLabel(value);label.setObjectName('Muted');label.setWordWrap(True)
    return label


def build_hud(window):
    w=window
    w.setWindowTitle('REI • Kişisel Asistan')
    w.setStyleSheet(STYLE)
    w.setMinimumSize(1024,700)
    available=QApplication.primaryScreen().availableGeometry()
    w.resize(min(1400,max(1120,available.width()-60)),min(890,max(740,available.height()-70)))
    root=HudBackdrop();w.setCentralWidget(root)
    layout=QVBoxLayout(root);layout.setContentsMargins(25,17,25,18);layout.setSpacing(13)

    header=QHBoxLayout()
    status=muted('KİŞİSEL WINDOWS ASİSTANI\nYEREL KONTROL MERKEZİ')
    status.setMinimumWidth(240);header.addWidget(status)
    brand=QLabel('R E I');brand.setObjectName('Brand');brand.setAlignment(Qt.AlignCenter)
    header.addWidget(brand,1)
    w.badge=QLabel('●  Komut bekleniyor');w.badge.setStyleSheet('color:#60dcd0;font-size:11px')
    header.addWidget(w.badge)
    w.game_button=QPushButton('Oyun modu');w.game_button.setCheckable(True)
    w.game_button.toggled.connect(w.toggle_game_mode);header.addWidget(w.game_button)
    layout.addLayout(header)

    columns=QHBoxLayout();columns.setSpacing(18);layout.addLayout(columns,1)
    left=QVBoxLayout();left.setSpacing(14)
    w.telemetry=SystemTelemetry();w.telemetry.setFixedWidth(246);left.addWidget(w.telemetry)
    model=HudCard('MODEL VE SES')
    w.model_label=QLabel();w.model_label.setWordWrap(True);model.content.addWidget(w.model_label)
    model.content.addWidget(muted('Bağlantını Ayarlar üzerinden yapılandır.'))
    model_button=QPushButton('Model / ses ayarları');model_button.clicked.connect(w.open_settings)
    model.content.addWidget(model_button);left.addWidget(model)
    access=HudCard('BİLGİSAYAR ERİŞİMİ')
    w.full_access=QCheckBox('Tam bilgisayar erişimi')
    w.full_access.setToolTip('Bu oturumda Windows hesabının dosya ve uygulama araçlarını açar. Silme ve gönderme gibi işlemler ayrıca onaylanır.')
    w.full_access.toggled.connect(set_full_access);access.content.addWidget(w.full_access)
    access.content.addWidget(muted('Windows hesabının izinleri geçerlidir.\nSilme ve gönderme ayrıca onaylanır.'))
    left.addWidget(access)
    left.addStretch()
    left_column=QWidget();left_column.setFixedWidth(246);left_column.setLayout(left)
    left_scroll=QScrollArea();left_scroll.setWidgetResizable(True);left_scroll.setWidget(left_column)
    left_scroll.setFixedWidth(257);left_scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
    left_scroll.viewport().setStyleSheet('background:transparent');columns.addWidget(left_scroll)

    middle=QVBoxLayout();middle.setSpacing(6);middle.setSizeConstraint(QLayout.SetMinimumSize)
    w.clock=QLabel();w.clock.setObjectName('Clock');w.clock.setAlignment(Qt.AlignCenter)
    middle.addWidget(w.clock)
    w.date_label=muted('');w.date_label.setAlignment(Qt.AlignCenter);middle.addWidget(w.date_label)
    w.reactor=HudReactor();w.reactor.setMaximumHeight(280);middle.addWidget(w.reactor,1)
    console=HudCard('KOMUT BAĞLANTISI')
    w.console_panel=console
    console.content.setSizeConstraint(QLayout.SetMinimumSize)
    w.transcript=QPlainTextEdit();w.transcript.setReadOnly(True)
    w.transcript.setMinimumHeight(64);w.transcript.setMaximumHeight(145)
    w.transcript.setPlaceholderText('REI ile Türkçe çalış.\n\nYerel komut: kamerayı aç\nYerel komut: not defterini aç\nGelişmiş görevler için modelini Ayarlar’dan bağla.')
    console.content.addWidget(w.transcript,1)
    w.progress=muted('Yerel komutlar hazır · Model bağlantısını Ayarlar’dan yapılandır.')
    console.content.addWidget(w.progress)
    w.read_responses = QCheckBox('Yanıtları sesli oku')
    w.read_responses.setChecked(ConfigManager.get('tts_read_responses', True) is True)
    w.read_responses.toggled.connect(lambda checked: ConfigManager.set_value('tts_read_responses', checked))
    console.content.addWidget(w.read_responses)
    row=QHBoxLayout();row.setSpacing(7)
    w.command=QLineEdit();w.command.setPlaceholderText('REI, komutunu yaz…');w.command.returnPressed.connect(w.send)
    row.addWidget(w.command,1)
    w.send_button=QPushButton('Gönder');w.send_button.setObjectName('Primary');w.send_button.clicked.connect(w.send)
    row.addWidget(w.send_button)
    cancel=QPushButton('Durdur');cancel.clicked.connect(w.cancel_current);row.addWidget(cancel)
    console.content.addLayout(row);middle.addWidget(console)
    middle_widget=QWidget();middle_widget.setLayout(middle);columns.addWidget(middle_widget,1)

    right=QWidget();right_layout=QVBoxLayout(right);right_layout.setContentsMargins(0,0,0,0)
    right_layout.setSpacing(14);right_layout.setSizeConstraint(QLayout.SetMinimumSize)
    camera=HudCard('KAMERA / EL TAKİBİ');camera.content.setSpacing(8)
    w.preview=QLabel('KAMERA KAPALI\n\nGörüntü bekleniyor')
    w.preview.setAlignment(Qt.AlignCenter);w.preview.setMinimumSize(252,146)
    w.preview.setStyleSheet('background:rgba(0,17,29,155);border:1px solid #21546c;color:#5e9bb5;font-size:11px;')
    camera.content.addWidget(w.preview)
    camera_row=QHBoxLayout();camera_row.addWidget(QLabel('Kamera'))
    w.camera_index=QSpinBox();w.camera_index.setRange(0,5);w.camera_index.setMaximumWidth(65)
    camera_row.addWidget(w.camera_index)
    w.camera_button=QPushButton('Kamerayı aç');w.camera_button.clicked.connect(w.toggle_camera)
    camera_row.addWidget(w.camera_button);camera.content.addLayout(camera_row)
    w.gesture_enabled=QCheckBox('El hareketleriyle fareyi kontrol et')
    w.gesture_enabled.toggled.connect(w.set_gesture_control);camera.content.addWidget(w.gesture_enabled)
    camera.content.addWidget(muted('İmleç tepkisi'))
    w.smoothing=QSlider(Qt.Horizontal);w.smoothing.setRange(10,65);w.smoothing.setValue(30)
    w.smoothing.valueChanged.connect(w.set_smoothing);camera.content.addWidget(w.smoothing)
    w.gesture_toggles={}
    for key,label in (('double_v','Çift Tık V'),('double_pinch','Çift Tık Orta Çimdik'),('right_click','Sağ Tık'),
                      ('window','Pencere Taşıma'),('scroll','Scroll'),('combo','İki El Komboları')):
        box=w.gesture_toggles[key]=QCheckBox(label);box.setChecked(ConfigManager.get(f'hand_{key}', True) is True)
        box.toggled.connect(lambda checked,key=key:(ConfigManager.set_value(f'hand_{key}', checked),w.apply_gesture_toggles()))
        camera.content.addWidget(box)
    w.camera_status=muted('Kamera isteğinle açılır. F8: acil durdur.');camera.content.addWidget(w.camera_status)
    w.hand_status=muted('El kontrolü kapalı');camera.content.addWidget(w.hand_status)
    calibrate=QPushButton('El hareket alanını kalibre et (10 sn)')
    def start_calibration():
        if not w.camera:
            w.hand_status.setText('Önce kamerayı aç.')
            return
        w.gesture_enabled.setChecked(False)
        w.camera.calibration_requested.set()
    calibrate.clicked.connect(start_calibration)
    camera.content.addWidget(calibrate)
    camera.content.addWidget(muted('Kalibrasyonda sağ işaret parmağını rahatça eriştiğin dört köşeye götür. Fare kontrolü kapanır.'))
    camera.content.addWidget(muted('Maskot hareket sıklığı: 0 = kendiliğinden hareket kapalı, 1 = sakin, 3 = normal, 5 = sık'))
    frequency=QSpinBox();frequency.setRange(0,5)
    frequency.setValue(int(ConfigManager.get('mascot_activity_level',3)))
    def activity_changed(value):
        ConfigManager.set_value('mascot_activity_level',value)
        if w.character:
            w.character.start_behavior_timer()
    frequency.valueChanged.connect(activity_changed)
    camera.content.addWidget(frequency)

    guide=muted('Sağ İşaret: İmleç\nSağ İki Parmak: Kaydır\nSağ Yumruk: İmleci duraklat (Debriyaj)\nSol Çimdik (Başparmak + İşaret): Sol tık / Basılı tutarak sürükle\nSol V İşareti veya Başparmak + Orta: Çift tık (Ayarlardan seçilebilir)\nSol Yumruk: Sağ tık\nSol İşaret + Serçe (Rock): Pencereyi tut ve taşı (Bırakmak için avucu aç)\nİki El Açık Avuç (1 sn): Sistemi uyut\nİki El Yumruk (1 sn): Sistemi uyandır\nF8: Kamera ve kontrolü kapat')
    guide.hide()
    guide_button=QPushButton('El hareketleri rehberi');guide_button.setCheckable(True)
    guide_button.toggled.connect(guide.setVisible);camera.content.addWidget(guide_button);camera.content.addWidget(guide)
    stop=QPushButton('Kamera ve el kontrolünü durdur');stop.setObjectName('Danger');stop.clicked.connect(w.stop_camera)
    camera.content.addWidget(stop);right_layout.addWidget(camera)

    companion=HudCard('MASAÜSTÜ MASKOTU')
    companion_row=QHBoxLayout()
    robot=QLabel();pixmap=QPixmap(ResourceManager.get_bundle_path('resources/mascot/portrait.png'))
    robot.setPixmap(pixmap.scaled(52,52,Qt.KeepAspectRatio,Qt.FastTransformation));companion_row.addWidget(robot)
    companion_row.addWidget(muted('Senin karakterin.\nBekler, düşünür,\nkonuşur ve yürür.'))
    companion.content.addLayout(companion_row)
    def preview_mascot():
        from ui.mascot_preview import MascotPreview
        dialog = MascotPreview(w)
        dialog.exec()
        dialog.deleteLater()
    animation_button=QPushButton('Animasyonları dene')
    animation_button.clicked.connect(preview_mascot)
    companion.content.addWidget(animation_button)
    right_layout.addWidget(companion)
    right_layout.addStretch()
    w.camera_scroll=QScrollArea();w.camera_scroll.setWidgetResizable(True)
    w.camera_scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
    w.camera_scroll.setMinimumWidth(302);w.camera_scroll.setMaximumWidth(315)
    w.camera_scroll.viewport().setStyleSheet('background:transparent');w.camera_scroll.setWidget(right)
    columns.addWidget(w.camera_scroll)

    footer=QHBoxLayout();footer.addStretch()
    for label,kind,callback in (('Komutlar','commands',lambda:w.command.setFocus()),
                                ('Ses ayarları','voice',w.open_settings),('Dosyalar','files',w.open_files),
                                ('Görevler','tasks',w.open_tasks),('Geçmiş','tasks',w.open_history),('Ayarlar','settings',w.open_settings),
                                ('Maskot görünümü','robot',w.show_robot)):
        footer.addWidget(quick_action(label,kind,callback))
    footer.addStretch();layout.addLayout(footer)
    bottom=QHBoxLayout();bottom.addWidget(muted(f'REI {__version__}'))
    bottom.addStretch();bottom.addWidget(muted('F8 · ACİL DURDUR'))
    layout.addLayout(bottom)
    locale=QLocale(QLocale.Turkish,QLocale.Turkey)
    def refresh():
        now=QDateTime.currentDateTime()
        w.clock.setText(now.toString('HH:mm:ss'))
        w.date_label.setText(locale.toString(now,'dddd, dd MMMM yyyy').upper())
        w.telemetry.refresh()
        w.model_label.setText(f"{str(ConfigManager.get('llm_provider','ollama')).upper()}\n{ConfigManager.get('llm_model','qwen3:8b')}")
    w._hud_timer=QTimer(w);w._hud_timer.setInterval(1000);w._hud_timer.timeout.connect(refresh);w._hud_timer.start()
    refresh()
